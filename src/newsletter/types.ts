export interface ExtractedArticleLink {
  originalUrl: string;
  resolvedUrl: string;
  titleHint?: string;
}

export interface FetchedArticle {
  url: string;
  title: string;
  contentHtml: string;
  publishedAt?: string;
}

export interface FailedArticleLink {
  url: string;
  reason: string;
}

export interface NewsletterEpubResult {
  outputPath?: string;
  totalLinks: number;
  successfulArticles: number;
  failedLinks: FailedArticleLink[];
}
