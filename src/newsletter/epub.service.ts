import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Epub from 'epub-gen';
import { mkdir } from 'fs/promises';
import { join } from 'path';
import type { FailedArticleLink, FetchedArticle } from './types';

@Injectable()
export class EpubService {
  constructor(private readonly configService: ConfigService) {}

  async generateCaveiraTechEpub(params: {
    messageId: string;
    subject?: string;
    articles: FetchedArticle[];
    failedLinks: FailedArticleLink[];
  }): Promise<string> {
    const outputDir = this.configService.get<string>(
      'newsletter.outputDir',
      'output/epub',
    );
    await mkdir(outputDir, { recursive: true });

    const sanitizedMessageId = params.messageId
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 96);
    const fileName = `caveiratech-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${sanitizedMessageId}.epub`;
    const outputPath = join(outputDir, fileName);

    const chapters = params.articles.map((article) => ({
      title: article.title,
      data: `<h1>${article.title}</h1><p><a href="${article.url}">${article.url}</a></p>${article.contentHtml}`,
    }));

    if (params.failedLinks.length > 0) {
      const failedHtml = params.failedLinks
        .map(
          (failed) =>
            `<li><a href="${failed.url}">${failed.url}</a> - ${failed.reason}</li>`,
        )
        .join('');

      chapters.push({
        title: 'Falhas de extração',
        data: `<h2>Falhas de extração</h2><ul>${failedHtml}</ul>`,
      });
    }

    const epub = new Epub(
      {
        title: params.subject?.trim() || 'CaveiraTech Newsletter',
        author: 'CaveiraTech',
        publisher: 'newsletters-for-kindle',
        content: chapters,
      },
      outputPath,
    );

    await epub.promise;

    return outputPath;
  }
}
