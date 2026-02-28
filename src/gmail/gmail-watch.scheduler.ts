import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { GmailService } from './gmail.service';

@Injectable()
export class GmailWatchScheduler implements OnModuleInit {
  private readonly logger = new Logger(GmailWatchScheduler.name);

  constructor(
    private readonly gmailService: GmailService,
    private readonly configService: ConfigService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.isTestEnvironment()) {
      return;
    }

    await this.renewWatch('startup');
  }

  @Cron('0 0 * * *', { timeZone: 'UTC' })
  async renewDailyWatch(): Promise<void> {
    if (this.isTestEnvironment()) {
      return;
    }

    await this.renewWatch('daily');
  }

  private async renewWatch(trigger: 'startup' | 'daily'): Promise<void> {
    try {
      await this.gmailService.ensureWatch();
    } catch (error) {
      this.logger.error(`Failed to renew Gmail watch (${trigger}).`, error);
    }
  }

  private isTestEnvironment(): boolean {
    return this.configService.get<string>('app.nodeEnv') === 'test';
  }
}
