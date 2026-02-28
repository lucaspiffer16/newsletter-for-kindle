import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { GmailController } from './gmail.controller';
import {
  GmailService,
  type GmailAuthUrlResponse,
  type GmailLabel,
} from './gmail.service';

describe('GmailController', () => {
  let controller: GmailController;
  let gmailService: {
    listLabels: jest.Mock<Promise<GmailLabel[]>>;
    generateAuthUrl: jest.Mock<Promise<GmailAuthUrlResponse>>;
    handleOAuthCallback: jest.Mock<Promise<void>>;
  };
  let configService: { get: jest.Mock<string, [string, string?]> };

  beforeEach(async () => {
    gmailService = {
      listLabels: jest.fn<Promise<GmailLabel[]>, []>(),
      generateAuthUrl: jest.fn<Promise<GmailAuthUrlResponse>, []>(),
      handleOAuthCallback: jest.fn<Promise<void>, [string, string]>(),
    };
    configService = {
      get: jest.fn<string, [string, string?]>(),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [GmailController],
      providers: [
        {
          provide: GmailService,
          useValue: gmailService,
        },
        {
          provide: ConfigService,
          useValue: configService,
        },
      ],
    }).compile();

    controller = moduleRef.get<GmailController>(GmailController);
  });

  it('returns labels in development mode', async () => {
    configService.get.mockImplementation((key: string, fallback?: string) => {
      if (key === 'app.nodeEnv') {
        return 'development';
      }

      return fallback ?? '';
    });
    gmailService.listLabels.mockResolvedValue([
      {
        id: 'Label_1',
        name: 'Newsletter',
        type: 'user',
        messagesTotal: 12,
      },
    ]);

    const response = await controller.getLabels();

    expect(response.count).toBe(1);
    expect(response.labels[0]?.name).toBe('Newsletter');
    expect(gmailService.listLabels).toHaveBeenCalledTimes(1);
  });

  it('throws NotFound outside development mode', async () => {
    configService.get.mockImplementation((key: string, fallback?: string) => {
      if (key === 'app.nodeEnv') {
        return 'production';
      }

      return fallback ?? '';
    });

    await expect(controller.getLabels()).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(gmailService.listLabels).not.toHaveBeenCalled();
  });

  it('returns authUrl in development mode', async () => {
    configService.get.mockImplementation((key: string, fallback?: string) => {
      if (key === 'app.nodeEnv') {
        return 'development';
      }

      return fallback ?? '';
    });
    gmailService.generateAuthUrl.mockResolvedValue({
      authUrl: 'https://accounts.google.com/o/oauth2/v2/auth?...',
    });

    const response = await controller.getAuthUrl();

    expect(response.authUrl).toContain('accounts.google.com');
    expect(gmailService.generateAuthUrl).toHaveBeenCalledTimes(1);
  });

  it('calls OAuth callback handler in development mode', async () => {
    configService.get.mockImplementation((key: string, fallback?: string) => {
      if (key === 'app.nodeEnv') {
        return 'development';
      }

      return fallback ?? '';
    });
    gmailService.handleOAuthCallback.mockResolvedValue();

    const response = await controller.handleOAuthCallback(
      'code123',
      'state123',
    );

    expect(response.success).toBe(true);
    expect(gmailService.handleOAuthCallback).toHaveBeenCalledWith(
      'code123',
      'state123',
    );
  });
});
