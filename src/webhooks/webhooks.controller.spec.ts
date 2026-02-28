import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { GmailService } from '../gmail/gmail.service';
import { WebhooksController } from './webhooks.controller';

describe('WebhooksController', () => {
  let controller: WebhooksController;
  let gmailService: {
    handlePushNotification: jest.Mock<Promise<void>, [unknown]>;
  };
  let configService: { get: jest.Mock<string | undefined, [string]> };

  beforeEach(async () => {
    gmailService = {
      handlePushNotification: jest.fn<Promise<void>, [unknown]>(
        async () => undefined,
      ),
    };
    configService = {
      get: jest.fn<string | undefined, [string]>(),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [WebhooksController],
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

    controller = moduleRef.get<WebhooksController>(WebhooksController);
  });

  it('accepts valid Pub/Sub payload and dispatches async processing', () => {
    configService.get.mockReturnValue(undefined);
    const payload = { emailAddress: 'user@gmail.com', historyId: '123' };
    const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');

    const response = controller.receiveGmailPush({
      message: {
        data,
        messageId: 'pubsub-msg-1',
      },
      subscription: 'projects/x/subscriptions/y',
    });

    expect(response).toEqual({ status: 'ok' });
    expect(gmailService.handlePushNotification).toHaveBeenCalledTimes(1);
    expect(gmailService.handlePushNotification).toHaveBeenCalledWith(payload);
  });

  it('rejects request with invalid verification token when configured', () => {
    configService.get.mockReturnValue('expected-token');
    const data = Buffer.from(
      JSON.stringify({ emailAddress: 'user@gmail.com', historyId: '123' }),
      'utf8',
    ).toString('base64');

    expect(() =>
      controller.receiveGmailPush(
        {
          message: { data },
        },
        'wrong-token',
      ),
    ).toThrow(UnauthorizedException);
  });

  it('rejects request without message.data', () => {
    configService.get.mockReturnValue(undefined);

    expect(() =>
      controller.receiveGmailPush({
        message: {},
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects request with invalid message.data payload', () => {
    configService.get.mockReturnValue(undefined);

    expect(() =>
      controller.receiveGmailPush({
        message: {
          data: Buffer.from('not-json', 'utf8').toString('base64'),
        },
      }),
    ).toThrow(BadRequestException);
  });
});

