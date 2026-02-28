import { Module } from '@nestjs/common';
import { GmailController } from './gmail.controller';
import { GmailWatchScheduler } from './gmail-watch.scheduler';
import { GmailService } from './gmail.service';
import CaveiraTechFlowService from '../newsletter/caveiratech.flow';
import { EpubService } from '../newsletter/epub.service';

@Module({
  controllers: [GmailController],
  providers: [
    GmailService,
    GmailWatchScheduler,
    CaveiraTechFlowService,
    EpubService,
  ],
  exports: [GmailService],
})
export class GmailModule {}
