import Anthropic from '@anthropic-ai/sdk';
import type { SiteAnalysis } from './analyzer.js';

export interface ToolAction {
  type: 'navigate_extract' | 'navigate_dynamic' | 'screenshot';
  url?: string;
  urlTemplate?: string;
  selector?: string;
  format?: 'text' | 'html';
}

export interface GeneratedTool {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description: string }>;
    required: string[];
  };
  action: ToolAction;
}

export async function generateTools(analysis: SiteAnalysis): Promise<GeneratedTool[]> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  const navSummary = analysis.navLinks
    .slice(0, 12)
    .map((l) => `"${l.text}" → ${l.href}`)
    .join('\n');

  const prompt = `You are generating MCP (Model Context Protocol) tool definitions so an AI agent can interact with a specific website.

Website: ${analysis.baseUrl}
Title: ${analysis.title}
Description: ${analysis.description}
Detected type: ${analysis.detectedType}
Navigation links:
${navSummary}
Has search box: ${analysis.hasSearchBox}
Content sample:
${analysis.mainContentSample.slice(0, 800)}
${analysis.sitemapUrls.length ? `Sample pages from sitemap: ${analysis.sitemapUrls.slice(0, 8).join(', ')}` : ''}

Generate 6-10 MCP tool definitions tailored specifically to THIS website. Make them genuinely useful.

Available action types:
- navigate_extract: Go to a fixed URL, extract content
  {"type":"navigate_extract","url":"https://...","selector":"css-selector-optional","format":"text"}
- navigate_dynamic: URL with {paramName} placeholders filled from tool params
  {"type":"navigate_dynamic","urlTemplate":"https://...?q={query}","selector":"css","format":"text"}
- screenshot: Navigate to URL and take a screenshot
  {"type":"screenshot","url":"https://..."}

Rules:
- Use real URLs from the site (not invented ones)
- Always include: get_homepage (navigate_extract, no params) and get_page (navigate_dynamic, "url" param)
- If the site has search, include a search tool using the real search URL pattern
- Tool names: snake_case, descriptive (e.g. get_latest_news, search_docs, get_product)
- Selector should target the main content area (avoid header/footer noise)

Return ONLY a valid JSON array, no markdown fences, no explanation:
[{"name":"...","description":"...","parameters":{"type":"object","properties":{"param":{"type":"string","description":"..."}},"required":["param"]},"action":{...}}]`;

  const response = await client.messages.create({
    model: 'claude-opus-4-7',
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  });

  const block = response.content[0];
  if (block.type !== 'text') throw new Error('Unexpected Claude response type');

  const jsonMatch = block.text.match(/\[[\s\S]*\]/);
  if (!jsonMatch) throw new Error(`No JSON array in Claude response:\n${block.text}`);

  return JSON.parse(jsonMatch[0]) as GeneratedTool[];
}
