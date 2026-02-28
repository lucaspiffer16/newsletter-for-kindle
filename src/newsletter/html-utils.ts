import { load } from 'cheerio';
import type { ExtractedArticleLink, FetchedArticle } from './types';

function normalizeUrl(url: string): string {
  const parsed = new URL(url);
  parsed.hash = '';
  parsed.search = '';

  return parsed.toString();
}

export function resolveTrackedUrl(url: string): string | null {
  try {
    const parsed = new URL(url);

    if (!parsed.hostname.endsWith('awstrack.me')) {
      return parsed.toString();
    }

    const match = parsed.pathname.match(/\/L0\/([^/]+)\//);
    if (!match || !match[1]) {
      return parsed.toString();
    }

    const decoded = decodeURIComponent(match[1]);
    if (!decoded.startsWith('http://') && !decoded.startsWith('https://')) {
      return parsed.toString();
    }

    return decoded;
  } catch {
    return null;
  }
}

export function isCaveiraTechArticleUrl(url: string): boolean {
  try {
    const parsed = new URL(url);

    return (
      parsed.hostname === 'caveiratech.com' &&
      parsed.pathname.startsWith('/post/')
    );
  } catch {
    return false;
  }
}

export function extractCaveiraTechLinksFromEmailHtml(
  emailHtml: string,
): ExtractedArticleLink[] {
  const $ = load(emailHtml);
  const unique = new Set<string>();
  const links: ExtractedArticleLink[] = [];

  $('a[href]').each((_, anchor) => {
    const originalHref = ($(anchor).attr('href') ?? '').trim();
    if (!originalHref) {
      return;
    }

    const resolved = resolveTrackedUrl(originalHref);
    if (!resolved || !isCaveiraTechArticleUrl(resolved)) {
      return;
    }

    const normalized = normalizeUrl(resolved);
    if (unique.has(normalized)) {
      return;
    }

    unique.add(normalized);

    const titleHint = $(anchor).text().trim() || undefined;
    links.push({
      originalUrl: originalHref,
      resolvedUrl: normalized,
      titleHint,
    });
  });

  return links;
}

export function extractCaveiraTechArticleFromHtml(
  html: string,
  url: string,
): FetchedArticle {
  const $ = load(html);

  const titleElement = $('.post h1.ui.inverted.header').first();
  const titleClone = titleElement.clone();
  titleClone.find('.sub.header').remove();

  const extractedTitle = titleClone.text().trim();
  const fallbackTitle = $('title').first().text().trim();
  const title = extractedTitle || fallbackTitle || 'Untitled Article';

  const postDetails = $('p.post_details').first();
  if (!postDetails.length) {
    throw new Error('Article body not found in page.');
  }

  const contentHtml = postDetails.html()?.trim();
  if (!contentHtml) {
    throw new Error('Article body is empty.');
  }

  return {
    url,
    title,
    contentHtml,
  };
}
