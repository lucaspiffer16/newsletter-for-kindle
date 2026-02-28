import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { google, type gmail_v1 } from 'googleapis';
import { createClient, type RedisClientType } from 'redis';
import CaveiraTechFlowService from '../newsletter/caveiratech.flow';
import {
  resolveNewsletterFlow,
  type NewsletterFlowConfig,
} from '../newsletter/flow-router';
import type { NewsletterEpubResult } from '../newsletter/types';

interface GmailConfig {
  clientId: string;
  clientSecret: string;
  userEmail: string;
  newsletterLabelId: string;
  topicName: string;
  labelFilterAction: 'include' | 'exclude';
  oauthRedirectUri: string;
}

export interface GmailPushPayload {
  emailAddress?: string;
  historyId?: string;
}

export interface NormalizedEmail {
  id: string;
  threadId?: string;
  historyId?: string;
  internalDate?: string;
  snippet?: string;
  subject?: string;
  from?: string;
  to?: string;
  date?: string;
  messageId?: string;
  textPlain?: string;
  textHtml?: string;
}

export interface GmailLabel {
  id: string;
  name: string;
  type: 'system' | 'user' | 'unknown';
  messagesTotal: number | null;
}

export interface GmailAuthUrlResponse {
  authUrl: string;
}

interface NewsletterFlowProcessor {
  readonly type: string;
  process(email: NormalizedEmail): Promise<NewsletterEpubResult>;
}

@Injectable()
export class GmailService implements OnModuleDestroy {
  private readonly logger = new Logger(GmailService.name);
  private readonly historyStateKey: string;
  private readonly refreshTokenStateKey: string;
  private readonly oauthStateKey: string;
  private readonly newsletterDedupTtlSeconds: number;
  private readonly nodeEnv: string;
  private readonly newsletterFlows: NewsletterFlowConfig[];
  private redisClient: RedisClientType | null = null;
  private missingConfigLogged = false;
  private missingRefreshTokenLogged = false;

  constructor(
    private readonly configService: ConfigService,
    private readonly caveiraTechFlowService: CaveiraTechFlowService,
  ) {
    this.historyStateKey = this.configService.get<string>(
      'gmail.historyStateKey',
      'gmail:watch:lastHistoryId',
    );
    this.refreshTokenStateKey = this.configService.get<string>(
      'gmail.refreshTokenRedisKey',
      'gmail:oauth:refreshToken',
    );
    this.oauthStateKey = this.configService.get<string>(
      'gmail.oauthStateKey',
      'gmail:oauth:state',
    );
    this.newsletterDedupTtlSeconds = this.configService.get<number>(
      'newsletter.dedupTtlSeconds',
      2592000,
    );
    this.nodeEnv = this.configService.get<string>('app.nodeEnv', 'development');
    this.newsletterFlows = this.configService.get<NewsletterFlowConfig[]>(
      'newsletter.flows',
      [],
    );
    if (this.newsletterFlows.length > 0) {
      this.logger.log(
        `Configured ${this.newsletterFlows.length} newsletter flow(s): ${this.newsletterFlows.map((flow) => flow.id).join(', ')}.`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redisClient?.isOpen) {
      await this.redisClient.quit();
    }
  }

  async ensureWatch(): Promise<void> {
    const config = this.getConfig();
    if (!config) {
      return;
    }

    const refreshToken = await this.readRefreshTokenFromRedis();
    if (!refreshToken) {
      return;
    }

    const gmail = this.createGmailClient(config, refreshToken);
    const response = await gmail.users.watch({
      userId: config.userEmail,
      requestBody: {
        topicName: config.topicName,
        labelIds: [config.newsletterLabelId],
        labelFilterAction: config.labelFilterAction,
      },
    });

    if (response.data.historyId) {
      await this.saveHistoryId(response.data.historyId);
    }

    this.logger.log(
      `Gmail watch renewed for label ${config.newsletterLabelId}.`,
    );
  }

  async handlePushNotification(payload: GmailPushPayload): Promise<void> {
    const config = this.getConfig();
    if (!config) {
      return;
    }

    const refreshToken = await this.readRefreshTokenFromRedis();
    if (!refreshToken) {
      return;
    }

    if (!payload.historyId) {
      this.logger.warn('Ignoring Gmail push without historyId.');
      return;
    }

    const incomingHistoryId = payload.historyId;
    this.logger.log(
      `Processing Gmail push notification with historyId=${incomingHistoryId}.`,
    );
    const lastHistoryId = await this.readHistoryId();

    if (!lastHistoryId) {
      await this.saveHistoryId(incomingHistoryId);
      this.logger.log('Initialized Gmail history checkpoint from push event.');
      return;
    }

    if (BigInt(incomingHistoryId) <= BigInt(lastHistoryId)) {
      this.logger.log(
        `Ignoring stale Gmail push event (incoming=${incomingHistoryId}, last=${lastHistoryId}).`,
      );
      return;
    }

    const gmail = this.createGmailClient(config, refreshToken);

    try {
      const messageIds = await this.listNewMessageIds(
        gmail,
        config.userEmail,
        lastHistoryId,
      );
      this.logger.log(
        `Gmail history delta returned ${messageIds.length} new message(s).`,
      );

      for (const messageId of messageIds) {
        this.logger.log(`Fetching Gmail message ${messageId} for processing.`);
        const message = await gmail.users.messages.get({
          userId: config.userEmail,
          id: messageId,
          format: 'full',
        });

        if (!message.data.id) {
          continue;
        }

        const normalized = this.normalizeMessage(message.data);
        await this.processForKindle(normalized);
      }
    } catch (error) {
      if (this.isHistoryOutOfRangeError(error)) {
        this.logger.warn(
          'Gmail history checkpoint expired. Resetting to latest push historyId.',
        );
        await this.saveHistoryId(incomingHistoryId);
        return;
      }

      throw error;
    }

    await this.saveHistoryId(incomingHistoryId);
  }

  async processForKindle(email: NormalizedEmail): Promise<void> {
    const flowMatch = resolveNewsletterFlow(
      email.from,
      this.nodeEnv,
      this.newsletterFlows,
    );
    if (!flowMatch) {
      this.logger.log(
        `No sender-specific flow configured for message ${email.id} (${email.from ?? 'unknown sender'}).`,
      );
      return;
    }

    const processor = this.getFlowProcessor(flowMatch.flowType);
    if (!processor) {
      this.logger.warn(
        `Matched flow "${flowMatch.flowId}" with unsupported type "${flowMatch.flowType}". Skipping message ${email.id}.`,
      );
      return;
    }

    this.logger.log(
      `Sender accepted for flow ${flowMatch.flowId} (type=${flowMatch.flowType}, senderType=${flowMatch.senderType}, message=${email.id}).`,
    );

    const messageId = email.messageId;
    if (!messageId) {
      this.logger.warn(
        `Skipping flow ${flowMatch.flowId} processing for ${email.id}: missing Message-ID header.`,
      );
      return;
    }

    if (await this.wasNewsletterProcessed(flowMatch.flowId, messageId)) {
      this.logger.debug(
        `Skipping already processed newsletter ${messageId} for flow ${flowMatch.flowId}.`,
      );
      return;
    }

    const result = await processor.process(email);

    if (!result.outputPath) {
      this.logger.warn(
        `Flow ${flowMatch.flowId} produced no EPUB for ${messageId}. Successful articles: ${result.successfulArticles}/${result.totalLinks}.`,
      );
      return;
    }

    await this.markNewsletterAsProcessed(flowMatch.flowId, messageId);

    this.logger.log(
      `Flow ${flowMatch.flowId} generated EPUB at ${result.outputPath}. Sender type: ${flowMatch.senderType}. Articles: ${result.successfulArticles}/${result.totalLinks}.`,
    );
  }

  async listLabels(): Promise<GmailLabel[]> {
    const config = this.getConfig();
    if (!config) {
      throw new ServiceUnavailableException(
        'Gmail integration is not configured.',
      );
    }

    const refreshToken = await this.readRefreshTokenFromRedis();
    if (!refreshToken) {
      throw new ConflictException(
        'Gmail not authenticated yet. Call GET /gmail/auth-url and complete GET /gmail/oauth/callback first.',
      );
    }

    const gmail = this.createGmailClient(config, refreshToken);

    try {
      const response = await gmail.users.labels.list({
        userId: config.userEmail,
      });
      const labels = response.data.labels ?? [];

      const normalizedLabels = await Promise.all(
        labels.map((label) =>
          this.getNormalizedLabel(gmail, config.userEmail, label),
        ),
      );

      return normalizedLabels.filter((label) => label !== null);
    } catch (error) {
      this.logger.error('Failed to fetch Gmail labels', error);
      throw new BadGatewayException('Failed to fetch Gmail labels.');
    }
  }

  async generateAuthUrl(): Promise<GmailAuthUrlResponse> {
    const config = this.getConfig();
    if (!config) {
      throw new ServiceUnavailableException(
        'Gmail integration is not configured.',
      );
    }

    const oauthClient = this.createOAuthClient(config);
    const state = this.generateOAuthState();

    await this.saveOAuthState(state);

    return {
      authUrl: oauthClient.generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent',
        scope: ['https://www.googleapis.com/auth/gmail.readonly'],
        state,
      }),
    };
  }

  async handleOAuthCallback(code: string, state: string): Promise<void> {
    const config = this.getConfig();
    if (!config) {
      throw new ServiceUnavailableException(
        'Gmail integration is not configured.',
      );
    }

    const expectedState = await this.readOAuthState();
    if (!expectedState || state !== expectedState) {
      throw new BadRequestException('Invalid or expired OAuth state.');
    }

    const oauthClient = this.createOAuthClient(config);
    const tokenResponse = await oauthClient.getToken(code);
    const refreshToken = tokenResponse.tokens.refresh_token;

    if (!refreshToken) {
      throw new BadRequestException(
        'No refresh token returned by Google. Retry consent with prompt=consent.',
      );
    }

    await this.saveRefreshToken(refreshToken);
    await this.clearOAuthState();
  }

  private getConfig(): GmailConfig | null {
    const clientId = this.configService.get<string>('gmail.clientId');
    const clientSecret = this.configService.get<string>('gmail.clientSecret');
    const userEmail = this.configService.get<string>('gmail.userEmail');
    const newsletterLabelId = this.configService.get<string>(
      'gmail.newsletterLabelId',
    );
    const topicName = this.configService.get<string>('gmail.topicName');
    const oauthRedirectUri = this.configService.get<string>(
      'gmail.oauthRedirectUri',
    );

    if (
      !clientId ||
      !clientSecret ||
      !userEmail ||
      !newsletterLabelId ||
      !topicName ||
      !oauthRedirectUri
    ) {
      if (!this.missingConfigLogged) {
        this.logger.warn(
          'Gmail integration disabled: required env vars are missing.',
        );
        this.missingConfigLogged = true;
      }

      return null;
    }

    const rawFilterAction = this.configService.get<string>(
      'gmail.watchLabelFilterAction',
      'include',
    );
    const labelFilterAction =
      rawFilterAction === 'exclude' ? 'exclude' : 'include';

    return {
      clientId,
      clientSecret,
      userEmail,
      newsletterLabelId,
      topicName,
      labelFilterAction,
      oauthRedirectUri,
    };
  }

  private createGmailClient(
    config: GmailConfig,
    refreshToken: string,
  ): gmail_v1.Gmail {
    const oauth2Client = this.createOAuthClient(config);
    oauth2Client.setCredentials({
      refresh_token: refreshToken,
    });

    return google.gmail({
      version: 'v1',
      auth: oauth2Client,
    });
  }

  private createOAuthClient(
    config: GmailConfig,
  ): InstanceType<typeof google.auth.OAuth2> {
    return new google.auth.OAuth2(
      config.clientId,
      config.clientSecret,
      config.oauthRedirectUri,
    );
  }

  private async getRedisClient(): Promise<RedisClientType | null> {
    const redisUrl = this.configService.get<string>('redis.url');
    if (!redisUrl) {
      this.logger.warn('REDIS_URL is missing; cannot persist Gmail historyId.');
      return null;
    }

    if (!this.redisClient) {
      const redisPassword = this.configService.get<string>('redis.password');
      this.redisClient = createClient({
        url: redisUrl,
        password: redisPassword || undefined,
      });
      this.redisClient.on('error', (error) => {
        this.logger.error('Redis client error', error);
      });
    }

    if (!this.redisClient.isOpen) {
      await this.redisClient.connect();
    }

    return this.redisClient;
  }

  private async readHistoryId(): Promise<string | null> {
    const redis = await this.getRedisClient();
    if (!redis) {
      return null;
    }

    return redis.get(this.historyStateKey);
  }

  private async saveHistoryId(historyId: string): Promise<void> {
    const redis = await this.getRedisClient();
    if (!redis) {
      return;
    }

    await redis.set(this.historyStateKey, historyId);
  }

  private getNewsletterDedupKey(flowId: string, messageId: string): string {
    const sanitizedMessageId = messageId
      .replace(/[<>]/g, '')
      .trim()
      .toLowerCase();

    return `newsletter:processed:${flowId}:${sanitizedMessageId}`;
  }

  private async wasNewsletterProcessed(
    flowId: string,
    messageId: string,
  ): Promise<boolean> {
    const redis = await this.getRedisClient();
    if (!redis) {
      return false;
    }

    const dedupKey = this.getNewsletterDedupKey(flowId, messageId);
    const value = await redis.get(dedupKey);

    return value === '1';
  }

  private async markNewsletterAsProcessed(
    flowId: string,
    messageId: string,
  ): Promise<void> {
    const redis = await this.getRedisClient();
    if (!redis) {
      return;
    }

    const dedupKey = this.getNewsletterDedupKey(flowId, messageId);
    await redis.set(dedupKey, '1', {
      EX: this.newsletterDedupTtlSeconds,
    });
  }

  private getFlowProcessor(flowType: string): NewsletterFlowProcessor | null {
    if (flowType === this.caveiraTechFlowService.type) {
      return this.caveiraTechFlowService;
    }

    return null;
  }

  private async readRefreshTokenFromRedis(): Promise<string | null> {
    const redis = await this.getRedisClient();
    if (!redis) {
      return null;
    }

    const refreshToken = await redis.get(this.refreshTokenStateKey);
    if (!refreshToken) {
      if (!this.missingRefreshTokenLogged) {
        this.logger.error(
          `Missing Gmail refresh token in Redis key "${this.refreshTokenStateKey}".`,
        );
        this.missingRefreshTokenLogged = true;
      }

      return null;
    }

    this.missingRefreshTokenLogged = false;
    return refreshToken;
  }

  private async saveRefreshToken(refreshToken: string): Promise<void> {
    const redis = await this.getRedisClient();
    if (!redis) {
      throw new ServiceUnavailableException('Redis is not available.');
    }

    await redis.set(this.refreshTokenStateKey, refreshToken);
  }

  private async saveOAuthState(state: string): Promise<void> {
    const redis = await this.getRedisClient();
    if (!redis) {
      throw new ServiceUnavailableException('Redis is not available.');
    }

    await redis.set(this.oauthStateKey, state, {
      EX: 600,
    });
  }

  private async readOAuthState(): Promise<string | null> {
    const redis = await this.getRedisClient();
    if (!redis) {
      throw new ServiceUnavailableException('Redis is not available.');
    }

    return redis.get(this.oauthStateKey);
  }

  private async clearOAuthState(): Promise<void> {
    const redis = await this.getRedisClient();
    if (!redis) {
      return;
    }

    await redis.del(this.oauthStateKey);
  }

  private generateOAuthState(): string {
    return randomUUID();
  }

  private async getNormalizedLabel(
    gmail: gmail_v1.Gmail,
    userEmail: string,
    label: gmail_v1.Schema$Label,
  ): Promise<GmailLabel | null> {
    const id = label.id;
    if (!id) {
      return null;
    }

    let detailedLabel = label;

    try {
      const labelDetailsResponse = await gmail.users.labels.get({
        userId: userEmail,
        id,
      });
      detailedLabel = labelDetailsResponse.data;
    } catch (error) {
      this.logger.warn(
        `Failed to enrich label ${id}. Returning partial data.`,
        error,
      );
    }

    return {
      id,
      name: detailedLabel.name ?? id,
      type: this.normalizeLabelType(detailedLabel.type),
      messagesTotal:
        typeof detailedLabel.messagesTotal === 'number'
          ? detailedLabel.messagesTotal
          : null,
    };
  }

  private normalizeLabelType(
    type: string | null | undefined,
  ): 'system' | 'user' | 'unknown' {
    if (type === 'system' || type === 'user') {
      return type;
    }

    return 'unknown';
  }

  private async listNewMessageIds(
    gmail: gmail_v1.Gmail,
    userEmail: string,
    startHistoryId: string,
  ): Promise<string[]> {
    const messageIds = new Set<string>();
    let pageToken: string | undefined;

    do {
      const response = await gmail.users.history.list({
        userId: userEmail,
        startHistoryId,
        historyTypes: ['messageAdded'],
        pageToken,
      });

      for (const historyRecord of response.data.history ?? []) {
        for (const messageAdded of historyRecord.messagesAdded ?? []) {
          const messageId = messageAdded.message?.id;
          if (messageId) {
            messageIds.add(messageId);
          }
        }
      }

      pageToken = response.data.nextPageToken ?? undefined;
    } while (pageToken);

    return [...messageIds];
  }

  private normalizeMessage(message: gmail_v1.Schema$Message): NormalizedEmail {
    const payload = message.payload;
    const headers = new Map<string, string>();

    for (const header of payload?.headers ?? []) {
      if (header.name && header.value) {
        headers.set(header.name.toLowerCase(), header.value);
      }
    }

    const textPlainParts: string[] = [];
    const textHtmlParts: string[] = [];
    this.collectBodyParts(payload, textPlainParts, textHtmlParts);

    return {
      id: message.id ?? 'unknown',
      threadId: message.threadId ?? undefined,
      historyId: message.historyId ?? undefined,
      internalDate: message.internalDate ?? undefined,
      snippet: message.snippet ?? undefined,
      subject: headers.get('subject'),
      from: headers.get('from'),
      to: headers.get('to'),
      date: headers.get('date'),
      messageId: headers.get('message-id'),
      textPlain: textPlainParts.join('\n').trim() || undefined,
      textHtml: textHtmlParts.join('\n').trim() || undefined,
    };
  }

  private collectBodyParts(
    part: gmail_v1.Schema$MessagePart | undefined,
    textPlainParts: string[],
    textHtmlParts: string[],
  ): void {
    if (!part) {
      return;
    }

    if (part.mimeType === 'text/plain' && part.body?.data) {
      textPlainParts.push(this.decodeBase64Url(part.body.data));
    }

    if (part.mimeType === 'text/html' && part.body?.data) {
      textHtmlParts.push(this.decodeBase64Url(part.body.data));
    }

    if (!part.parts?.length && part.body?.data && !part.mimeType) {
      textPlainParts.push(this.decodeBase64Url(part.body.data));
    }

    for (const childPart of part.parts ?? []) {
      this.collectBodyParts(childPart, textPlainParts, textHtmlParts);
    }
  }

  private decodeBase64Url(input: string): string {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);

    return Buffer.from(padded, 'base64').toString('utf8');
  }

  private isHistoryOutOfRangeError(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
      return false;
    }

    const maybeError = error as {
      code?: number;
      response?: { status?: number };
    };

    return maybeError.code === 404 || maybeError.response?.status === 404;
  }
}
