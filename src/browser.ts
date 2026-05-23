import { chromium, Browser, BrowserContext, Page } from 'playwright';

interface SessionEntry {
  context: BrowserContext;
  page: Page;
  lastUsed: Date;
}

export class BrowserSessionManager {
  private browser: Browser | null = null;
  private sessions: Map<string, SessionEntry> = new Map();
  private cleanupInterval: ReturnType<typeof setInterval>;
  private sessionTimeoutMs: number;

  constructor(sessionTimeoutMinutes = 30) {
    this.sessionTimeoutMs = sessionTimeoutMinutes * 60 * 1000;
    this.cleanupInterval = setInterval(() => this.cleanupExpiredSessions(), 5 * 60 * 1000);
  }

  async initialize(): Promise<void> {
    this.browser = await chromium.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote',
        '--disable-gpu',
      ],
    });
    console.log('Chromium browser launched');
  }

  async getOrCreateSession(
    sessionId: string,
    viewport?: { width: number; height: number }
  ): Promise<SessionEntry> {
    if (!this.browser) throw new Error('Browser not initialized. Call initialize() first.');

    const existing = this.sessions.get(sessionId);
    if (existing) {
      existing.lastUsed = new Date();
      return existing;
    }

    const context = await this.browser.newContext({
      viewport: viewport ?? {
        width: parseInt(process.env.DEFAULT_VIEWPORT_WIDTH ?? '1280', 10),
        height: parseInt(process.env.DEFAULT_VIEWPORT_HEIGHT ?? '720', 10),
      },
    });
    const page = await context.newPage();
    const entry: SessionEntry = { context, page, lastUsed: new Date() };
    this.sessions.set(sessionId, entry);
    return entry;
  }

  async closeSession(sessionId: string): Promise<boolean> {
    const entry = this.sessions.get(sessionId);
    if (!entry) return false;
    await entry.context.close().catch(() => {});
    this.sessions.delete(sessionId);
    return true;
  }

  getSessionIds(): string[] {
    return Array.from(this.sessions.keys());
  }

  private async cleanupExpiredSessions(): Promise<void> {
    const now = Date.now();
    for (const [id, entry] of this.sessions.entries()) {
      if (now - entry.lastUsed.getTime() > this.sessionTimeoutMs) {
        await entry.context.close().catch(() => {});
        this.sessions.delete(id);
        console.log(`Session "${id}" expired and cleaned up`);
      }
    }
  }

  async cleanup(): Promise<void> {
    clearInterval(this.cleanupInterval);
    for (const entry of this.sessions.values()) {
      await entry.context.close().catch(() => {});
    }
    this.sessions.clear();
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }
}
