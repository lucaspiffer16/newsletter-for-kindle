import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Query,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  GmailService,
  type GmailAuthUrlResponse,
  type GmailLabel,
} from './gmail.service';

interface GmailLabelsResponse {
  count: number;
  labels: GmailLabel[];
}

@Controller('gmail')
export class GmailController {
  constructor(
    private readonly gmailService: GmailService,
    private readonly configService: ConfigService,
  ) {}

  @Get('auth-url')
  async getAuthUrl(): Promise<GmailAuthUrlResponse> {
    this.ensureDevEnvironment();

    return this.gmailService.generateAuthUrl();
  }

  @Get('oauth/callback')
  async handleOAuthCallback(
    @Query('code') code?: string,
    @Query('state') state?: string,
  ): Promise<{ success: true; message: string }> {
    this.ensureDevEnvironment();

    if (!code || !state) {
      throw new BadRequestException('Missing OAuth callback code/state.');
    }

    await this.gmailService.handleOAuthCallback(code, state);

    return {
      success: true,
      message: 'Refresh token saved.',
    };
  }

  @Get('labels')
  async getLabels(): Promise<GmailLabelsResponse> {
    this.ensureDevEnvironment();

    const labels = await this.gmailService.listLabels();

    return {
      count: labels.length,
      labels,
    };
  }

  private ensureDevEnvironment(): void {
    const env = this.configService.get<string>('app.nodeEnv', 'development');
    if (env !== 'development' && env !== 'local') {
      throw new NotFoundException();
    }
  }
}
