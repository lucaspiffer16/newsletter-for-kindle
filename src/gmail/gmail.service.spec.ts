import { ConfigService } from '@nestjs/config';
import type { NewsletterFlowConfig } from '../newsletter/flow-router';
import type { NewsletterEpubResult } from '../newsletter/types';
import CaveiraTechFlowService from '../newsletter/caveiratech.flow';
import { GmailService, type NormalizedEmail } from './gmail.service';

describe('GmailService - processForKindle', () => {
  const TEST_SENDER = 'sender@example.com';

  function createService(
    nodeEnv: string,
    flows: NewsletterFlowConfig[],
  ): {
    service: GmailService;
    caveiraTechFlowService: {
      type: string;
      process: jest.Mock<Promise<NewsletterEpubResult>, [NormalizedEmail]>;
    };
  } {
    const configMap: Record<string, unknown> = {
      'app.nodeEnv': nodeEnv,
      'newsletter.flows': flows,
      'newsletter.dedupTtlSeconds': 2592000,
      'gmail.historyStateKey': 'gmail:watch:lastHistoryId',
      'gmail.refreshTokenRedisKey': 'gmail:oauth:refreshToken',
      'gmail.oauthStateKey': 'gmail:oauth:state',
    };

    const configService = {
      get: jest.fn((key: string, fallback?: unknown) => {
        if (key in configMap) {
          return configMap[key];
        }

        return fallback;
      }),
    } as unknown as ConfigService;

    const caveiraTechFlowService = {
      type: 'caveiratech',
      process: jest.fn<Promise<NewsletterEpubResult>, [NormalizedEmail]>(
        async () => ({
          outputPath: '/tmp/newsletter.epub',
          totalLinks: 1,
          successfulArticles: 1,
          failedLinks: [],
        }),
      ),
    };

    const service = new GmailService(
      configService,
      caveiraTechFlowService as unknown as CaveiraTechFlowService,
    );

    return { service, caveiraTechFlowService };
  }

  const caveiraFlow: NewsletterFlowConfig = {
    id: 'caveiratech',
    enabled: true,
    type: 'caveiratech',
    priority: 100,
    primarySenders: ['newsletter@caveiratech.com'],
    testSenders: [TEST_SENDER],
  };

  it('skips unknown sender', async () => {
    const { service, caveiraTechFlowService } = createService('development', [
      caveiraFlow,
    ]);

    const loggerSpy = jest
      .spyOn((service as any).logger, 'log')
      .mockImplementation(() => undefined);

    await service.processForKindle({
      id: 'msg-1',
      from: 'unknown@example.com',
      messageId: '<unknown-1>',
    });

    expect(caveiraTechFlowService.process).not.toHaveBeenCalled();
    expect(loggerSpy).toHaveBeenCalledWith(
      expect.stringContaining('No sender-specific flow configured'),
    );
  });

  it('accepts configured test sender in development', async () => {
    const { service, caveiraTechFlowService } = createService('development', [
      caveiraFlow,
    ]);
    jest
      .spyOn(service as any, 'wasNewsletterProcessed')
      .mockResolvedValue(false);
    const markProcessedSpy = jest
      .spyOn(service as any, 'markNewsletterAsProcessed')
      .mockResolvedValue(undefined);
    const loggerSpy = jest
      .spyOn((service as any).logger, 'log')
      .mockImplementation(() => undefined);

    await service.processForKindle({
      id: 'msg-2',
      from: `Sender <${TEST_SENDER}>`,
      messageId: '<test-2>',
      textHtml: '<html></html>',
    });

    expect(caveiraTechFlowService.process).toHaveBeenCalledTimes(1);
    expect(markProcessedSpy).toHaveBeenCalledWith('caveiratech', '<test-2>');
    expect(loggerSpy).toHaveBeenCalledWith(
      expect.stringContaining('Sender accepted for flow caveiratech'),
    );
  });

  it('rejects test sender in production', async () => {
    const { service, caveiraTechFlowService } = createService('production', [
      caveiraFlow,
    ]);

    await service.processForKindle({
      id: 'msg-3',
      from: TEST_SENDER,
      messageId: '<test-3>',
    });

    expect(caveiraTechFlowService.process).not.toHaveBeenCalled();
  });

  it('includes flow id in dedup key', () => {
    const { service } = createService('development', [caveiraFlow]);

    const dedupKey = (service as any).getNewsletterDedupKey(
      'caveiratech',
      '<Message-Id-123>',
    );

    expect(dedupKey).toBe('newsletter:processed:caveiratech:message-id-123');
  });
});
