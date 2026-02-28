import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';

describe('AppController (e2e)', () => {
  let app: INestApplication & NestFastifyApplication;

  beforeAll(async () => {
    process.env.NEWSLETTER_FLOWS_JSON = JSON.stringify({
      flows: [
        {
          id: 'caveiratech',
          enabled: true,
          type: 'caveiratech',
          priority: 100,
          primarySenders: ['newsletter@caveiratech.com'],
          testSenders: [],
        },
      ],
    });
    // ConfigModule validates env at import time via AppModule.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { AppModule } = require('../src/app.module');

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('/ (GET)', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/',
    });

    expect(response.statusCode).toBe(200);
    expect(response.payload).toBe('Hello World!');
  });

  it('/health (GET)', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/health',
    });
    const payload = response.json();

    expect(response.statusCode).toBe(200);
    expect(payload.status).toBe('ok');
    expect(Number.isNaN(Date.parse(payload.timestamp))).toBe(false);
    expect(typeof payload.uptime).toBe('number');
    expect(payload.uptime).toBeGreaterThanOrEqual(0);
  });
});
