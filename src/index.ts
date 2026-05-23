import express, { Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { randomUUID } from 'crypto';
import { BrowserSessionManager } from './browser.js';
import { registerTools } from './tools.js';

const PORT = parseInt(process.env.PORT ?? '3000', 10);
const SESSION_TIMEOUT = parseInt(process.env.SESSION_TIMEOUT_MINUTES ?? '30', 10);

const app = express();
app.use(express.json({ limit: '10mb' }));

const sessionManager = new BrowserSessionManager(SESSION_TIMEOUT);

// Map of MCP session ID → transport (one per connected AI agent)
const transports = new Map<string, StreamableHTTPServerTransport>();

// POST /mcp — initial connection and all client-to-server messages
app.post('/mcp', async (req: Request, res: Response) => {
  const existingSessionId = req.headers['mcp-session-id'] as string | undefined;

  if (existingSessionId && transports.has(existingSessionId)) {
    // Resume an existing MCP session
    await transports.get(existingSessionId)!.handleRequest(req, res, req.body);
    return;
  }

  // New MCP session — create a dedicated server + transport pair
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
    onsessioninitialized: (sessionId) => {
      transports.set(sessionId, transport);
    },
  });

  transport.onclose = () => {
    if (transport.sessionId) transports.delete(transport.sessionId);
  };

  const server = new McpServer({ name: 'any-website-mcp', version: '1.0.0' });
  registerTools(server, sessionManager);
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

// GET /mcp — SSE stream for server-to-client messages
app.get('/mcp', async (req: Request, res: Response) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  if (!sessionId || !transports.has(sessionId)) {
    res.status(400).json({ error: 'Missing or invalid Mcp-Session-Id header' });
    return;
  }
  await transports.get(sessionId)!.handleRequest(req, res);
});

// DELETE /mcp — client-initiated session teardown
app.delete('/mcp', async (req: Request, res: Response) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  if (!sessionId || !transports.has(sessionId)) {
    res.status(400).json({ error: 'Missing or invalid Mcp-Session-Id header' });
    return;
  }
  await transports.get(sessionId)!.handleRequest(req, res);
});

// Health check
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    mcpSessions: transports.size,
    browserSessions: sessionManager.getSessionIds().length,
  });
});

async function main(): Promise<void> {
  await sessionManager.initialize();

  const httpServer = app.listen(PORT, () => {
    console.log(`any-website-mcp server listening on port ${PORT}`);
    console.log(`MCP endpoint : http://localhost:${PORT}/mcp`);
    console.log(`Health check : http://localhost:${PORT}/health`);
  });

  const shutdown = async (signal: string) => {
    console.log(`\n${signal} received — shutting down`);
    await sessionManager.cleanup();
    httpServer.close(() => process.exit(0));
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
