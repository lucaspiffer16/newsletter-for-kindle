import { validateConfig } from './config.validation';

describe('config.validation', () => {
  function createBaseEnv(): Record<string, unknown> {
    return {
      NODE_ENV: 'development',
      PORT: 3000,
      CORS_ORIGIN: 'http://localhost:3000',
      GMAIL_CLIENT_ID: 'client-id',
      GMAIL_CLIENT_SECRET: 'client-secret',
      GMAIL_USER_EMAIL: 'user@example.com',
      GMAIL_NEWSLETTER_LABEL_ID: 'Label_123',
      GCP_PUBSUB_TOPIC_NAME: 'projects/x/topics/y',
      GMAIL_OAUTH_REDIRECT_URI: 'http://localhost:3000/gmail/oauth/callback',
      GMAIL_WATCH_LABEL_FILTER_ACTION: 'include',
      GMAIL_HISTORY_STATE_KEY: 'gmail:watch:lastHistoryId',
      GMAIL_REFRESH_TOKEN_REDIS_KEY: 'gmail:oauth:refreshToken',
      GMAIL_OAUTH_STATE_KEY: 'gmail:oauth:state',
      NEWSLETTER_OUTPUT_DIR: 'output/epub',
      NEWSLETTER_DEDUP_TTL_SECONDS: 2592000,
      NEWSLETTER_FETCH_TIMEOUT_MS: 10000,
      NEWSLETTER_FETCH_RETRIES: 1,
      NEWSLETTER_FLOWS_JSON: JSON.stringify({
        flows: [
          {
            id: 'caveira-primary',
            enabled: true,
            type: 'caveiratech',
            priority: 10,
            primarySenders: ['newsletter@caveiratech.com'],
            testSenders: ['sender@example.com'],
          },
        ],
      }),
      REDIS_URL: 'redis://localhost:6379',
      REDIS_PASSWORD: '',
    };
  }

  it('parses NEWSLETTER_FLOWS_JSON when provided', () => {
    const env = createBaseEnv();

    const config = validateConfig(env) as {
      newsletter: {
        flows: Array<{ id: string; priority: number; type: string }>;
      };
    };

    expect(config.newsletter.flows).toHaveLength(1);
    expect(config.newsletter.flows[0]).toEqual({
      id: 'caveira-primary',
      enabled: true,
      type: 'caveiratech',
      priority: 10,
      primarySenders: ['newsletter@caveiratech.com'],
      testSenders: ['sender@example.com'],
    });
  });

  it('throws when NEWSLETTER_FLOWS_JSON has duplicate flow ids', () => {
    const env = createBaseEnv();
    env.NEWSLETTER_FLOWS_JSON = JSON.stringify({
      flows: [
        {
          id: 'dup',
          type: 'caveiratech',
          primarySenders: ['a@example.com'],
        },
        {
          id: 'dup',
          type: 'caveiratech',
          primarySenders: ['b@example.com'],
        },
      ],
    });

    expect(() => validateConfig(env)).toThrow('duplicate flow id');
  });

  it('throws when NEWSLETTER_FLOWS_JSON is missing', () => {
    const env = createBaseEnv();
    delete env.NEWSLETTER_FLOWS_JSON;

    expect(() => validateConfig(env)).toThrow('NEWSLETTER_FLOWS_JSON');
  });

  it('throws when NEWSLETTER_FLOWS_JSON has empty flows array', () => {
    const env = createBaseEnv();
    env.NEWSLETTER_FLOWS_JSON = JSON.stringify({ flows: [] });

    expect(() => validateConfig(env)).toThrow('must contain at least one flow');
  });
});
