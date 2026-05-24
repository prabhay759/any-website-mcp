import { Browser, Page } from 'playwright';

export interface SiteAnalysis {
  baseUrl: string;
  title: string;
  description: string;
  navLinks: Array<{ text: string; href: string }>;
  hasSearchBox: boolean;
  mainContentSample: string;
  sitemapUrls: string[];
  detectedType: 'docs' | 'news' | 'ecommerce' | 'blog' | 'general';
}

export async function analyzeSite(url: string, browser: Browser): Promise<SiteAnalysis> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();

  try {
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });

    const scraped = await page.evaluate((baseUrl: string) => {
      const navEls = Array.from(
        document.querySelectorAll('nav a, header a, [role="navigation"] a')
      ).slice(0, 20);

      const navLinks = navEls
        .map((a) => ({
          text: (a as HTMLAnchorElement).innerText.trim(),
          href: (a as HTMLAnchorElement).href,
        }))
        .filter((l) => l.text.length > 0 && l.href.startsWith(baseUrl));

      const searchEl = document.querySelector(
        'input[type="search"], input[name="q"], input[name="s"], [role="search"] input'
      );

      const desc =
        document.querySelector('meta[name="description"]')?.getAttribute('content') ?? '';

      const main = document.querySelector('main, article, [role="main"], .content, #content');
      const contentSample = ((main ?? document.body) as HTMLElement).innerText.slice(0, 2000);

      return {
        title: document.title,
        description: desc,
        navLinks,
        hasSearchBox: !!searchEl,
        mainContentSample: contentSample,
      };
    }, url);

    // Try sitemap.xml (best-effort)
    const sitemapUrls: string[] = [];
    try {
      const sitemapPage = await context.newPage();
      const sitemapRes = await sitemapPage.goto(new URL('/sitemap.xml', url).toString(), {
        timeout: 8000,
      });
      if (sitemapRes?.ok()) {
        const body = await sitemapPage.content();
        const matches = body.match(/<loc>(.*?)<\/loc>/g) ?? [];
        sitemapUrls.push(...matches.slice(0, 20).map((m) => m.replace(/<\/?loc>/g, '')));
      }
      await sitemapPage.close();
    } catch {
      // sitemap unavailable — not a problem
    }

    const combined = (scraped.title + scraped.description + scraped.mainContentSample).toLowerCase();
    let detectedType: SiteAnalysis['detectedType'] = 'general';
    if (/docs|documentation|api reference|reference/.test(combined)) detectedType = 'docs';
    else if (/news|article|headline|story/.test(combined)) detectedType = 'news';
    else if (/shop|cart|product|price|\$|buy/.test(combined)) detectedType = 'ecommerce';
    else if (/blog|post|author|published/.test(combined)) detectedType = 'blog';

    return { baseUrl: url, ...scraped, sitemapUrls, detectedType };
  } finally {
    await context.close();
  }
}
