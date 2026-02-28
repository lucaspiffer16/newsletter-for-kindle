import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GmailService, type GmailPushPayload } from '../gmail/gmail.service';

interface PubSubPushMessage {
  data?: string;
  messageId?: string;
  publishTime?: string;
}

interface PubSubPushBody {
  message?: PubSubPushMessage;
  subscription?: string;
}

@Controller('webhooks')
export class WebhooksController {
  private readonly logger = new Logger(WebhooksController.name);
  private missingTokenWarningLogged = false;

  constructor(
    private readonly gmailService: GmailService,
    private readonly configService: ConfigService,
  ) {}

  @Post('gmail')
  @HttpCode(HttpStatus.OK)
  receiveGmailPush(
    @Body() body: PubSubPushBody,
    @Query('token') queryToken?: string,
    @Headers('x-webhook-token') headerToken?: string,
  ): { status: 'ok' } {
    const expectedToken = this.configService.get<string>(
      'webhook.pubsubVerificationToken',
    );
    const providedToken = queryToken ?? headerToken;
    if (expectedToken && providedToken !== expectedToken) {
      throw new UnauthorizedException('Invalid webhook token');
    }
    if (!expectedToken && !this.missingTokenWarningLogged) {
      this.logger.warn(
        'PUBSUB_VERIFICATION_TOKEN is not configured. Webhook token validation is disabled.',
      );
      this.missingTokenWarningLogged = true;
    }

    this.logger.log(
      `Received Gmail Pub/Sub push (messageId=${body?.message?.messageId ?? 'unknown'}, subscription=${body?.subscription ?? 'unknown'}, tokenValidation=${expectedToken ? 'enabled' : 'disabled'}).`,
    );

    const encodedData = body?.message?.data;
    if (!encodedData) {
      throw new BadRequestException('Missing Pub/Sub message.data');
    }

    const payload = this.decodePayload(encodedData);
    this.logger.log(
      `Decoded Gmail push payload (emailAddress=${payload.emailAddress ?? 'unknown'}, historyId=${payload.historyId ?? 'missing'}).`,
    );

    void this.gmailService.handlePushNotification(payload).catch((error) => {
      this.logger.error('Failed to process Gmail Pub/Sub notification', error);
    });

    return { status: 'ok' };
  }

  private decodePayload(encodedData: string): GmailPushPayload {
    try {
      const json = Buffer.from(encodedData, 'base64').toString('utf8');
      const parsed = JSON.parse(json) as GmailPushPayload;

      if (!parsed || typeof parsed !== 'object') {
        throw new Error('Invalid payload');
      }

      return parsed;
    } catch {
      throw new BadRequestException('Invalid Pub/Sub message.data payload');
    }
  }
}
