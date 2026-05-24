import express, { Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { randomUUID } from 'crypto';
import { chromium, Browser, Page } from 'playwright';
import { z, ZodRawShape } from 'zod';
import { analyzeSite } from './analyzer.js';
import { generateTools, GeneratedTool } from './generator.js';
import { executeAction } from './executor.js';

const PORT = parseInt(process.env.PORT ?? '3000', 10);
const WEBSITE_URL = process.env.WEBSITE_URL?.trim();

if (!WEBSITE_URL) {
  console.error('ERROR: WEBSITE_URL environment variable is required');
  console.error('Example: docker run -e WEBSITE_URL=https://example.com ...');
  process.exit(1);
}
if (!process.env.ANTHROPIC_API_KEY) {
  console.error('ERROR: ANTHROPIC_API_KEY environment variable is required');
  process.exit(1);
}

// --- Browser session management ---

let sharedBrowser: Browser;
const pages = new Map<string, Page>();

async function getPage(sessionId: string): Promise<Page> {
  if (!pages.has(sessionId)) {
    const ctx = await sharedBrowser.newContext({ viewport: { width: 1280, height: 720 } });
    pages.set(sessionId, await ctx.newPage());
  }
  return pages.get(sessionId)!;
}

// --- Dynamic tool registration ---

function zodShapeFromParams(params: GeneratedTool['parameters']): ZodRawShape {
  const shape: ZodRawShape = {};
  for (const [key, val] of Object.entries(params.properties)) {
    const field = z.string().describe(val.description);
    shape[key] = params.required.includes(key) ? field : field.optional();
  }
  shape['sessionId'] = z.string().optional().describe('Browser session ID for isolation');
  return shape;
}

function registerTools(server: McpServer, tools: GeneratedTool[]): void {
  for (const tool of tools) {
    const shape = zodShapeFromParams(tool.parameters);

    server.tool(tool.name, tool.description, shape, async (rawParams) => {
      try {
        const params = rawParams as Record<string, string | undefined>;
        const sessionId = params['sessionId'] ?? 'default';
        const page = await getPage(sessionId);
        const stringParams: Record<string, string> = {};
        for (const [k, v] of Object.entries(params)) {
          if (v !== undefined) stringParams[k] = v;
        }
        const result = await executeAction(tool.action, stringParams, page);
        if (result.type === 'image') {
          return { content: [{ type: 'image', data: result.data, mimeType: 'image/png' }] };
        }
        return { content: [{ type: 'text', text: result.content }] };
      } catch (e) {
        return {
          content: [{ type: 'text', text: JSON.stringify({ error: String(e) }) }],
          isError: true,
        };
      }
    });
  }
}

// --- HTTP / MCP server ---

function buildHttpServer(tools: GeneratedTool[]) {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  const transports = new Map<string, StreamableHTTPServerTransport>();

  app.post('/mcp', async (req: Request, res: Response) => {
    const existingId = req.headers['mcp-session-id'] as string | undefined;
    if (existingId && transports.has(existingId)) {
      await transports.get(existingId)!.handleRequest(req, res, req.body);
      return;
    }

    const transport: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (id: string) => { transports.set(id, transport); },
    });
    transport.onclose = () => { if (transport.sessionId) transports.delete(transport.sessionId); };

    const server = new McpServer({ name: 'any-website-mcp', version: '1.0.0' });
    registerTools(server, tools);
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  app.get('/mcp', async (req: Request, res: Response) => {
    const id = req.headers['mcp-session-id'] as string | undefined;
    if (!id || !transports.has(id)) {
      res.status(400).json({ error: 'Missing or invalid Mcp-Session-Id header' });
      return;
    }
    await transports.get(id)!.handleRequest(req, res);
  });

  app.delete('/mcp', async (req: Request, res: Response) => {
    const id = req.headers['mcp-session-id'] as string | undefined;
    if (!id || !transports.has(id)) {
      res.status(400).json({ error: 'Missing or invalid Mcp-Session-Id header' });
      return;
    }
    await transports.get(id)!.handleRequest(req, res);
  });

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      website: WEBSITE_URL,
      tools: tools.map((t) => ({ name: t.name, description: t.description })),
    });
  });

  return app;
}

// --- Startup ---

async function main(): Promise<void> {
  console.log(`\nStarting any-website-mcp for: ${WEBSITE_URL}\n`);

  sharedBrowser = await chromium.launch({
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--no-zygote',
      '--disable-gpu',
    ],
  });

  console.log('Step 1/2 — Analyzing website structure...');
  const analysis = await analyzeSite(WEBSITE_URL!, sharedBrowser);
  console.log(`  Detected type : ${analysis.detectedType}`);
  console.log(`  Nav links     : ${analysis.navLinks.length}`);
  console.log(`  Sitemap pages : ${analysis.sitemapUrls.length}`);
  console.log(`  Has search    : ${analysis.hasSearchBox}`);

  console.log('\nStep 2/2 — Generating MCP tools with Claude...');
  const tools = await generateTools(analysis);
  console.log(`  Generated ${tools.length} tools:`);
  tools.forEach((t) => console.log(`    • ${t.name} — ${t.description}`));

  const app = buildHttpServer(tools);
  const httpServer = app.listen(PORT, () => {
    console.log(`\nMCP server ready:`);
    console.log(`  Endpoint : http://localhost:${PORT}/mcp`);
    console.log(`  Health   : http://localhost:${PORT}/health`);
    console.log(`  Website  : ${WEBSITE_URL}\n`);
  });

  const shutdown = async (sig: string) => {
    console.log(`\n${sig} — shutting down`);
    for (const page of pages.values()) await page.context().close().catch(() => {});
    await sharedBrowser.close().catch(() => {});
    httpServer.close(() => process.exit(0));
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
