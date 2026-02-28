import * as Joi from 'joi';
import { type NewsletterFlowConfig } from '../newsletter/flow-router';

const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'local', 'test', 'production')
    .default('development'),
  PORT: Joi.number().port().default(3000),
  CORS_ORIGIN: Joi.string().default('http://localhost:3000'),
  PUBSUB_VERIFICATION_TOKEN: Joi.string().allow('').optional(),
  GMAIL_CLIENT_ID: Joi.string().required(),
  GMAIL_CLIENT_SECRET: Joi.string().required(),
  GMAIL_USER_EMAIL: Joi.string().email().required(),
  GMAIL_NEWSLETTER_LABEL_ID: Joi.string().required(),
  GCP_PUBSUB_TOPIC_NAME: Joi.string().required(),
  GMAIL_OAUTH_REDIRECT_URI: Joi.string()
    .uri()
    .default('http://localhost:3000/gmail/oauth/callback'),
  GMAIL_WATCH_LABEL_FILTER_ACTION: Joi.string()
    .valid('include', 'exclude')
    .default('include'),
  GMAIL_HISTORY_STATE_KEY: Joi.string().default('gmail:watch:lastHistoryId'),
  GMAIL_REFRESH_TOKEN_REDIS_KEY: Joi.string().default(
    'gmail:oauth:refreshToken',
  ),
  GMAIL_OAUTH_STATE_KEY: Joi.string().default('gmail:oauth:state'),
  NEWSLETTER_OUTPUT_DIR: Joi.string().default('output/epub'),
  NEWSLETTER_DEDUP_TTL_SECONDS: Joi.number().integer().min(60).default(2592000),
  NEWSLETTER_FETCH_TIMEOUT_MS: Joi.number().integer().min(1000).default(10000),
  NEWSLETTER_FETCH_RETRIES: Joi.number().integer().min(0).default(1),
  NEWSLETTER_FLOWS_JSON: Joi.string().required(),
  REDIS_URL: Joi.string().required(),
  REDIS_PASSWORD: Joi.string().allow('').optional(),
}).unknown(true);

interface ValidatedEnv {
  NODE_ENV: string;
  PORT: number;
  CORS_ORIGIN: string;
  PUBSUB_VERIFICATION_TOKEN?: string;
  GMAIL_CLIENT_ID: string;
  GMAIL_CLIENT_SECRET: string;
  GMAIL_USER_EMAIL: string;
  GMAIL_NEWSLETTER_LABEL_ID: string;
  GCP_PUBSUB_TOPIC_NAME: string;
  GMAIL_OAUTH_REDIRECT_URI: string;
  GMAIL_WATCH_LABEL_FILTER_ACTION: 'include' | 'exclude';
  GMAIL_HISTORY_STATE_KEY: string;
  GMAIL_REFRESH_TOKEN_REDIS_KEY: string;
  GMAIL_OAUTH_STATE_KEY: string;
  NEWSLETTER_OUTPUT_DIR: string;
  NEWSLETTER_DEDUP_TTL_SECONDS: number;
  NEWSLETTER_FETCH_TIMEOUT_MS: number;
  NEWSLETTER_FETCH_RETRIES: number;
  NEWSLETTER_FLOWS_JSON: string;
  REDIS_URL: string;
  REDIS_PASSWORD?: string;
}

interface ParsedFlowConfigInput {
  id: string;
  enabled?: boolean;
  type: string;
  priority?: number;
  primarySenders?: string[];
  testSenders?: string[];
}

function parseFlowArray(raw: string | undefined): ParsedFlowConfigInput[] {
  if (!raw) {
    throw new Error(
      'Config validation error: NEWSLETTER_FLOWS_JSON is required.',
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `Config validation error: NEWSLETTER_FLOWS_JSON must be valid JSON (${error instanceof Error ? error.message : 'unknown parse error'}).`,
    );
  }

  if (typeof parsed !== 'object' || parsed === null || !('flows' in parsed)) {
    throw new Error(
      'Config validation error: NEWSLETTER_FLOWS_JSON must be an object with a "flows" array.',
    );
  }

  const flows = (parsed as { flows: unknown }).flows;
  if (!Array.isArray(flows)) {
    throw new Error(
      'Config validation error: NEWSLETTER_FLOWS_JSON.flows must be an array.',
    );
  }

  return flows as ParsedFlowConfigInput[];
}

function normalizeFlowSenders(senders: string[] | undefined): string[] {
  return [...new Set((senders ?? []).map((sender) => sender.trim().toLowerCase()))]
    .filter((sender) => sender.length > 0);
}

function parseNewsletterFlowsFromJson(
  raw: string | undefined,
): NewsletterFlowConfig[] {
  const inputFlows = parseFlowArray(raw);
  if (inputFlows.length === 0) {
    throw new Error(
      'Config validation error: NEWSLETTER_FLOWS_JSON.flows must contain at least one flow.',
    );
  }

  const seenIds = new Set<string>();
  const normalizedFlows = inputFlows.map((flow, index): NewsletterFlowConfig => {
    if (!flow || typeof flow !== 'object') {
      throw new Error(
        `Config validation error: NEWSLETTER_FLOWS_JSON.flows[${index}] must be an object.`,
      );
    }

    const id = flow.id?.trim();
    const type = flow.type?.trim();
    const priority =
      typeof flow.priority === 'number' && Number.isFinite(flow.priority)
        ? flow.priority
        : index;
    const enabled = flow.enabled ?? true;
    const primarySenders = normalizeFlowSenders(flow.primarySenders);
    const testSenders = normalizeFlowSenders(flow.testSenders);

    if (!id) {
      throw new Error(
        `Config validation error: NEWSLETTER_FLOWS_JSON.flows[${index}].id is required.`,
      );
    }
    if (seenIds.has(id)) {
      throw new Error(
        `Config validation error: NEWSLETTER_FLOWS_JSON has duplicate flow id "${id}".`,
      );
    }
    seenIds.add(id);

    if (!type) {
      throw new Error(
        `Config validation error: NEWSLETTER_FLOWS_JSON.flows[${index}].type is required.`,
      );
    }
    if (!Number.isInteger(priority)) {
      throw new Error(
        `Config validation error: NEWSLETTER_FLOWS_JSON.flows[${index}].priority must be an integer.`,
      );
    }
    if (typeof enabled !== 'boolean') {
      throw new Error(
        `Config validation error: NEWSLETTER_FLOWS_JSON.flows[${index}].enabled must be boolean.`,
      );
    }
    if (enabled && primarySenders.length === 0 && testSenders.length === 0) {
      throw new Error(
        `Config validation error: NEWSLETTER_FLOWS_JSON.flows[${index}] must include at least one sender when enabled=true.`,
      );
    }

    return {
      id,
      enabled,
      type,
      priority,
      primarySenders,
      testSenders,
    };
  });

  return normalizedFlows;
}

export function validateConfig(
  env: Record<string, unknown>,
): Record<string, unknown> {
  const { value, error } = envValidationSchema.validate(env, {
    abortEarly: false,
    allowUnknown: true,
  });

  if (error) {
    throw new Error(`Config validation error: ${error.message}`);
  }

  const validated = value as ValidatedEnv;
  const newsletterFlows = parseNewsletterFlowsFromJson(
    validated.NEWSLETTER_FLOWS_JSON,
  );

  return {
    app: {
      nodeEnv: validated.NODE_ENV,
      port: validated.PORT,
      corsOrigin: validated.CORS_ORIGIN,
    },
    webhook: {
      pubsubVerificationToken: validated.PUBSUB_VERIFICATION_TOKEN,
    },
    gmail: {
      clientId: validated.GMAIL_CLIENT_ID,
      clientSecret: validated.GMAIL_CLIENT_SECRET,
      userEmail: validated.GMAIL_USER_EMAIL,
      newsletterLabelId: validated.GMAIL_NEWSLETTER_LABEL_ID,
      topicName: validated.GCP_PUBSUB_TOPIC_NAME,
      oauthRedirectUri: validated.GMAIL_OAUTH_REDIRECT_URI,
      watchLabelFilterAction: validated.GMAIL_WATCH_LABEL_FILTER_ACTION,
      historyStateKey: validated.GMAIL_HISTORY_STATE_KEY,
      refreshTokenRedisKey: validated.GMAIL_REFRESH_TOKEN_REDIS_KEY,
      oauthStateKey: validated.GMAIL_OAUTH_STATE_KEY,
    },
    newsletter: {
      outputDir: validated.NEWSLETTER_OUTPUT_DIR,
      dedupTtlSeconds: validated.NEWSLETTER_DEDUP_TTL_SECONDS,
      fetchTimeoutMs: validated.NEWSLETTER_FETCH_TIMEOUT_MS,
      fetchRetries: validated.NEWSLETTER_FETCH_RETRIES,
      flows: newsletterFlows,
    },
    redis: {
      url: validated.REDIS_URL,
      password: validated.REDIS_PASSWORD,
    },
  };
}
