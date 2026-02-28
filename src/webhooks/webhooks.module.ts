import { Module } from '@nestjs/common';
import { GmailModule } from '../gmail/gmail.module';
import { WebhooksController } from './webhooks.controller';

@Module({
  imports: [GmailModule],
  controllers: [WebhooksController],
})
export class WebhooksModule {}
