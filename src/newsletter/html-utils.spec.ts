import { readFileSync } from 'fs';
import { join } from 'path';
import {
  extractCaveiraTechArticleFromHtml,
  extractCaveiraTechLinksFromEmailHtml,
} from './html-utils';

describe('CaveiraTech HTML utilities', () => {
  it('extracts only CaveiraTech article links from newsletter email HTML', () => {
    const eml = readFileSync(
      join(process.cwd(), '.context/e-mail-example-001.eml'),
      'utf8',
    );

    const links = extractCaveiraTechLinksFromEmailHtml(eml);

    expect(links.length).toBeGreaterThan(0);
    expect(
      links.every((link) =>
        link.resolvedUrl.startsWith('https://caveiratech.com/post/'),
      ),
    ).toBe(true);
    expect(
      links.some((link) =>
        link.resolvedUrl.includes(
          'extensoes-maliciosas-do-chrome-roubaram-dados-empresariais-e-mails-e-historico-de-navegacao',
        ),
      ),
    ).toBe(true);
  });

  it('extracts title and body from CaveiraTech article page', () => {
    const pageHtml = readFileSync(
      join(
        process.cwd(),
        '.context/site-from-the-first-article-from-the-email-example-001.html',
      ),
      'utf8',
    );

    const article = extractCaveiraTechArticleFromHtml(
      pageHtml,
      'https://caveiratech.com/post/extensoes-maliciosas-do-chrome-roubaram-dados-empresariais-e-mails-e-historico-de-navegacao-5665614',
    );

    expect(article.title).toContain('Extensões Maliciosas do Chrome');
    expect(article.contentHtml).toContain('Pesquisadores de cibersegurança');
    expect(article.contentHtml).not.toContain('Anuncie no CaveiraTech');
  });
});
