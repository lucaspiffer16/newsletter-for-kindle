import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NormalizedEmail } from '../gmail/gmail.service';
import { EpubService } from './epub.service';
import {
  extractCaveiraTechArticleFromHtml,
  extractCaveiraTechLinksFromEmailHtml,
} from './html-utils';
import type {
  FailedArticleLink,
  FetchedArticle,
  NewsletterEpubResult,
} from './types';

@Injectable()
class CaveiraTechFlowService {
  readonly type = 'caveiratech';
  private readonly logger = new Logger(CaveiraTechFlowService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly epubService: EpubService,
  ) {}

  async process(email: NormalizedEmail): Promise<NewsletterEpubResult> {
    if (!email.textHtml) {
      return {
        outputPath: undefined,
        totalLinks: 0,
        successfulArticles: 0,
        failedLinks: [],
      };
    }

    const links = extractCaveiraTechLinksFromEmailHtml(email.textHtml);
    if (links.length === 0) {
      return {
        outputPath: undefined,
        totalLinks: 0,
        successfulArticles: 0,
        failedLinks: [],
      };
    }

    const articles: FetchedArticle[] = [];
    const failedLinks: FailedArticleLink[] = [];

    for (const link of links) {
      try {
        const articleHtml = await this.fetchPage(link.resolvedUrl);
        const article = extractCaveiraTechArticleFromHtml(
          articleHtml,
          link.resolvedUrl,
        );
        articles.push(article);
      } catch (error) {
        failedLinks.push({
          url: link.resolvedUrl,
          reason: this.getErrorMessage(error),
        });
      }
    }

    if (articles.length === 0) {
      this.logger.warn('No CaveiraTech article was extracted from newsletter.');

      return {
        outputPath: undefined,
        totalLinks: links.length,
        successfulArticles: 0,
        failedLinks,
      };
    }

    const outputPath = await this.epubService.generateCaveiraTechEpub({
      messageId: email.messageId ?? email.id,
      subject: email.subject,
      articles,
      failedLinks,
    });

    return {
      outputPath,
      totalLinks: links.length,
      successfulArticles: articles.length,
      failedLinks,
    };
  }

  private async fetchPage(url: string): Promise<string> {
    const timeoutMs = this.configService.get<number>(
      'newsletter.fetchTimeoutMs',
      10000,
    );
    const retries = this.configService.get<number>(
      'newsletter.fetchRetries',
      1,
    );

    let lastError: unknown;

    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetch(url, {
          signal: controller.signal,
          redirect: 'follow',
        });

        if (!response.ok) {
          throw new Error(`Unexpected status ${response.status}`);
        }

        return await response.text();
      } catch (error) {
        lastError = error;
      } finally {
        clearTimeout(timeout);
      }
    }

    throw lastError ?? new Error('Failed to fetch article page.');
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof Error) {
      return error.message;
    }

    return 'Unknown error';
  }
}

export default CaveiraTechFlowService;
