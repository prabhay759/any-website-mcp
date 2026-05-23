# any-website-mcp

A Dockerized **MCP (Model Context Protocol) server** that gives AI agents a full browser — navigate, click, screenshot, scrape, and interact with any website.

## Quick start

```bash
docker-compose up --build
```

The MCP endpoint is now available at `http://localhost:3000/mcp`.

## Connecting an AI agent

### Claude Desktop / claude-code

Add to your MCP config:

```json
{
  "mcpServers": {
    "any-website": {
      "url": "http://localhost:3000/mcp"
    }
  }
}
```

### Anthropic SDK (Python)

```python
import anthropic

client = anthropic.Anthropic()
# Point your MCP client at http://localhost:3000/mcp
```

## Available tools

| Tool | Description |
|------|-------------|
| `new_session` | Create an isolated browser session |
| `close_session` | Destroy a session and free resources |
| `navigate` | Navigate to a URL; returns title + status |
| `get_page_content` | Get HTML or text of the page (or a selector) |
| `screenshot` | Take a screenshot; returns base64 PNG |
| `click` | Click an element by CSS selector |
| `type_text` | Type into an input field |
| `scroll` | Scroll up/down/to element |
| `evaluate_script` | Run JavaScript and return result |
| `extract_links` | Get all `<a>` links on the page |
| `wait_for_element` | Wait for a CSS selector to appear |
| `get_page_info` | Get current URL, title, meta description |
| `fill_form` | Fill multiple fields and optionally submit |

## Sessions

Every tool accepts an optional `sessionId` parameter. If omitted, a `"default"` session is used automatically. Create named sessions when you need multiple independent browser contexts (e.g. different logged-in users):

```
new_session { sessionId: "user-alice" }
navigate    { url: "https://example.com", sessionId: "user-alice" }
screenshot  { sessionId: "user-alice" }
```

Sessions auto-expire after 30 minutes of inactivity.

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | HTTP port |
| `SESSION_TIMEOUT_MINUTES` | `30` | Browser session idle timeout |
| `DEFAULT_VIEWPORT_WIDTH` | `1280` | Default browser viewport width |
| `DEFAULT_VIEWPORT_HEIGHT` | `720` | Default browser viewport height |

Copy `.env.example` to `.env` to override defaults locally.

## Health check

```bash
curl http://localhost:3000/health
# {"status":"ok","mcpSessions":1,"browserSessions":2}
```

## Local development (without Docker)

```bash
npm install
npx playwright install chromium
npm run build
npm start
```
