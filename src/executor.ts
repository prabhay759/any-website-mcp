import { Page } from 'playwright';
import type { ToolAction } from './generator.js';

function interpolate(template: string, params: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key) => encodeURIComponent(params[key] ?? ''));
}

async function extractContent(page: Page, selector?: string, format?: string): Promise<string> {
  if (selector) {
    return format === 'html'
      ? page.innerHTML(selector).catch(() => page.innerText('body'))
      : page.innerText(selector).catch(() => page.innerText('body'));
  }
  return format === 'html' ? page.content() : page.innerText('body');
}

export type ExecuteResult =
  | { type: 'text'; content: string }
  | { type: 'image'; data: string };

export async function executeAction(
  action: ToolAction,
  params: Record<string, string>,
  page: Page
): Promise<ExecuteResult> {
  switch (action.type) {
    case 'navigate_extract': {
      await page.goto(action.url!, { waitUntil: 'load', timeout: 30000 });
      const content = await extractContent(page, action.selector, action.format);
      return { type: 'text', content };
    }

    case 'navigate_dynamic': {
      const url = interpolate(action.urlTemplate!, params);
      await page.goto(url, { waitUntil: 'load', timeout: 30000 });
      const content = await extractContent(page, action.selector, action.format);
      return { type: 'text', content };
    }

    case 'screenshot': {
      const url = action.url ? interpolate(action.url, params) : page.url();
      await page.goto(url, { waitUntil: 'load', timeout: 30000 });
      const buffer = await page.screenshot({ fullPage: false });
      return { type: 'image', data: buffer.toString('base64') };
    }

    default:
      throw new Error(`Unknown action type: ${(action as ToolAction).type}`);
  }
}
