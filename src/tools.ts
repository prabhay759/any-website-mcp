import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import { BrowserSessionManager } from './browser.js';

type TextContent = { type: 'text'; text: string };
type ImageContent = { type: 'image'; data: string; mimeType: string };
type ToolResult = { content: Array<TextContent | ImageContent>; isError?: boolean };

function ok(data: unknown): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify({ success: true, data }) }] };
}

function fail(error: unknown): ToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify({ success: false, error: String(error) }) }],
    isError: true,
  };
}

const DEFAULT_SESSION = 'default';

export function registerTools(server: McpServer, sessions: BrowserSessionManager): void {
  server.tool(
    'new_session',
    'Create a new isolated browser session. Returns the session ID to use in subsequent tool calls.',
    {
      sessionId: z.string().optional().describe('Custom session ID (UUID auto-generated if omitted)'),
      viewportWidth: z.number().int().optional().describe('Viewport width in pixels (default: 1280)'),
      viewportHeight: z.number().int().optional().describe('Viewport height in pixels (default: 720)'),
    },
    async ({ sessionId, viewportWidth, viewportHeight }) => {
      try {
        const id = sessionId ?? randomUUID();
        const viewport =
          viewportWidth && viewportHeight ? { width: viewportWidth, height: viewportHeight } : undefined;
        await sessions.getOrCreateSession(id, viewport);
        return ok({ sessionId: id });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.tool(
    'close_session',
    'Close and destroy a browser session, freeing all associated resources.',
    { sessionId: z.string().describe('Session ID to close') },
    async ({ sessionId }) => {
      try {
        const closed = await sessions.closeSession(sessionId);
        return ok({ sessionId, closed });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.tool(
    'navigate',
    'Navigate the browser to a URL. Returns the page title, final URL, and HTTP status.',
    {
      url: z.string().describe('URL to navigate to (include https://)'),
      sessionId: z.string().optional().describe('Session ID (uses "default" session if omitted)'),
      waitUntil: z
        .enum(['load', 'domcontentloaded', 'networkidle'])
        .optional()
        .describe('Navigation wait condition (default: load)'),
    },
    async ({ url, sessionId, waitUntil }) => {
      try {
        const { page } = await sessions.getOrCreateSession(sessionId ?? DEFAULT_SESSION);
        const response = await page.goto(url, {
          waitUntil: waitUntil ?? 'load',
          timeout: 30000,
        });
        return ok({ url: page.url(), title: await page.title(), status: response?.status() ?? null });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.tool(
    'get_page_content',
    'Get the HTML or plain text content of the current page, optionally scoped to a CSS selector.',
    {
      sessionId: z.string().optional().describe('Session ID (uses "default" session if omitted)'),
      selector: z.string().optional().describe('CSS selector to scope content (entire page if omitted)'),
      format: z.enum(['html', 'text']).optional().describe('Return format — "html" (default) or "text"'),
    },
    async ({ sessionId, selector, format }) => {
      try {
        const { page } = await sessions.getOrCreateSession(sessionId ?? DEFAULT_SESSION);
        let content: string;
        if (selector) {
          const el = await page.$(selector);
          if (!el) return fail(`Element not found: ${selector}`);
          content = format === 'text' ? await el.innerText() : await el.innerHTML();
        } else {
          content = format === 'text' ? await page.innerText('body') : await page.content();
        }
        return ok({ content, url: page.url() });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.tool(
    'screenshot',
    'Take a screenshot of the current page or a specific element. Returns a base64-encoded PNG image.',
    {
      sessionId: z.string().optional().describe('Session ID (uses "default" session if omitted)'),
      selector: z.string().optional().describe('CSS selector of element to capture (full page if omitted)'),
      fullPage: z.boolean().optional().describe('Capture the full scrollable page (default: false)'),
    },
    async ({ sessionId, selector, fullPage }) => {
      try {
        const { page } = await sessions.getOrCreateSession(sessionId ?? DEFAULT_SESSION);
        let buffer: Buffer;
        if (selector) {
          const el = await page.$(selector);
          if (!el) return fail(`Element not found: ${selector}`);
          buffer = await el.screenshot();
        } else {
          buffer = await page.screenshot({ fullPage: fullPage ?? false });
        }
        return { content: [{ type: 'image', data: buffer.toString('base64'), mimeType: 'image/png' }] };
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.tool(
    'click',
    'Click an element on the page identified by a CSS selector.',
    {
      selector: z.string().describe('CSS selector of the element to click'),
      sessionId: z.string().optional().describe('Session ID (uses "default" session if omitted)'),
      timeout: z.number().optional().describe('Timeout in ms while waiting for element (default: 5000)'),
    },
    async ({ selector, sessionId, timeout }) => {
      try {
        const { page } = await sessions.getOrCreateSession(sessionId ?? DEFAULT_SESSION);
        await page.click(selector, { timeout: timeout ?? 5000 });
        return ok({ clicked: selector, url: page.url() });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.tool(
    'type_text',
    'Type text into an input element. Clears existing content by default.',
    {
      selector: z.string().describe('CSS selector of the input element'),
      text: z.string().describe('Text to type'),
      sessionId: z.string().optional().describe('Session ID (uses "default" session if omitted)'),
      clear: z.boolean().optional().describe('Clear existing content before typing (default: true)'),
    },
    async ({ selector, text, sessionId, clear }) => {
      try {
        const { page } = await sessions.getOrCreateSession(sessionId ?? DEFAULT_SESSION);
        if (clear !== false) await page.fill(selector, '');
        await page.type(selector, text, { delay: 20 });
        return ok({ typed: text, selector });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.tool(
    'scroll',
    'Scroll the page in a direction or scroll a specific element into view.',
    {
      sessionId: z.string().optional().describe('Session ID (uses "default" session if omitted)'),
      direction: z
        .enum(['up', 'down', 'top', 'bottom'])
        .optional()
        .describe('Scroll direction (default: down). Ignored if selector is provided.'),
      pixels: z.number().optional().describe('Number of pixels to scroll (default: 500)'),
      selector: z.string().optional().describe('CSS selector of element to scroll into view'),
    },
    async ({ sessionId, direction, pixels, selector }) => {
      try {
        const { page } = await sessions.getOrCreateSession(sessionId ?? DEFAULT_SESSION);
        if (selector) {
          await page.locator(selector).scrollIntoViewIfNeeded();
          return ok({ scrolledTo: selector });
        }
        const scripts: Record<string, string> = {
          up: `window.scrollBy(0, -${pixels ?? 500})`,
          down: `window.scrollBy(0, ${pixels ?? 500})`,
          top: 'window.scrollTo(0, 0)',
          bottom: 'window.scrollTo(0, document.body.scrollHeight)',
        };
        await page.evaluate(scripts[direction ?? 'down']);
        return ok({ direction: direction ?? 'down', pixels: pixels ?? 500 });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.tool(
    'evaluate_script',
    'Execute a JavaScript expression in the browser page context and return the result.',
    {
      script: z.string().describe('JavaScript expression to evaluate (return value is captured)'),
      sessionId: z.string().optional().describe('Session ID (uses "default" session if omitted)'),
    },
    async ({ script, sessionId }) => {
      try {
        const { page } = await sessions.getOrCreateSession(sessionId ?? DEFAULT_SESSION);
        const result = await page.evaluate(script);
        return ok({ result });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.tool(
    'extract_links',
    'Extract all hyperlinks from the current page, optionally scoped to a CSS selector.',
    {
      sessionId: z.string().optional().describe('Session ID (uses "default" session if omitted)'),
      selector: z.string().optional().describe('CSS selector to scope link extraction (entire page if omitted)'),
    },
    async ({ sessionId, selector }) => {
      try {
        const { page } = await sessions.getOrCreateSession(sessionId ?? DEFAULT_SESSION);
        const links = await page.evaluate((scope: string) => {
          const container = document.querySelector(scope) ?? document.body;
          return Array.from(container.querySelectorAll('a[href]')).map((a) => ({
            href: (a as HTMLAnchorElement).href,
            text: (a as HTMLAnchorElement).innerText.trim(),
          }));
        }, selector ?? 'body');
        return ok({ links, count: links.length, url: page.url() });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.tool(
    'wait_for_element',
    'Wait until a CSS selector appears (or reaches a given state) on the page.',
    {
      selector: z.string().describe('CSS selector to wait for'),
      sessionId: z.string().optional().describe('Session ID (uses "default" session if omitted)'),
      timeout: z.number().optional().describe('Max wait time in ms (default: 10000)'),
      state: z
        .enum(['visible', 'hidden', 'attached', 'detached'])
        .optional()
        .describe('Element state to wait for (default: visible)'),
    },
    async ({ selector, sessionId, timeout, state }) => {
      try {
        const { page } = await sessions.getOrCreateSession(sessionId ?? DEFAULT_SESSION);
        await page.waitForSelector(selector, { timeout: timeout ?? 10000, state: state ?? 'visible' });
        return ok({ found: selector });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.tool(
    'get_page_info',
    'Get metadata about the current page: URL, title, and meta description.',
    {
      sessionId: z.string().optional().describe('Session ID (uses "default" session if omitted)'),
    },
    async ({ sessionId }) => {
      try {
        const { page } = await sessions.getOrCreateSession(sessionId ?? DEFAULT_SESSION);
        const [title, description] = await Promise.all([
          page.title(),
          page.evaluate(() => {
            const meta = document.querySelector('meta[name="description"]');
            return meta ? meta.getAttribute('content') : null;
          }),
        ]);
        return ok({ url: page.url(), title, description });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.tool(
    'fill_form',
    'Fill multiple form fields by CSS selector and optionally submit the form.',
    {
      fields: z
        .array(
          z.object({
            selector: z.string().describe('CSS selector of the input field'),
            value: z.string().describe('Value to fill in'),
          })
        )
        .describe('Array of {selector, value} pairs to fill'),
      submitSelector: z
        .string()
        .optional()
        .describe('CSS selector of the submit button (no submit if omitted)'),
      sessionId: z.string().optional().describe('Session ID (uses "default" session if omitted)'),
    },
    async ({ fields, submitSelector, sessionId }) => {
      try {
        const { page } = await sessions.getOrCreateSession(sessionId ?? DEFAULT_SESSION);
        for (const field of fields) {
          await page.fill(field.selector, field.value);
        }
        if (submitSelector) {
          await page.click(submitSelector);
          await page.waitForLoadState('load').catch(() => {});
        }
        return ok({ filled: fields.length, submitted: !!submitSelector, url: page.url() });
      } catch (e) {
        return fail(e);
      }
    }
  );
}
