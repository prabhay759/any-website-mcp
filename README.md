# any-website-mcp

Pass any public website URL and get a custom MCP server for it — AI agents connect and get tools auto-generated specifically for that site.

## How it works

1. **You provide** a `WEBSITE_URL` and your `ANTHROPIC_API_KEY`
2. **On startup**, the container crawls the site structure (navigation, content, search, sitemap)
3. **Claude analyzes** the site and generates 6–10 custom MCP tools tailored to it
4. **AI agents connect** and use those tools to interact with the site on-demand

```
docker run \
  -e WEBSITE_URL=https://news.ycombinator.com \
  -e ANTHROPIC_API_KEY=sk-ant-... \
  -p 3000:3000 \
  any-website-mcp
```

Startup logs will show the generated tools, e.g.:

```
Step 1/2 — Analyzing website structure...
  Detected type : news
  Nav links     : 8
  Has search    : true

Step 2/2 — Generating MCP tools with Claude...
  Generated 7 tools:
    • get_homepage       — Get the current Hacker News front page
    • get_newest         — Get newest submissions
    • get_story          — Get a story and its comments by ID
    • get_ask_hn         — Get Ask HN posts
    • get_show_hn        — Get Show HN posts
    • search_stories     — Search Hacker News
    • get_page           — Fetch any page on the site

MCP server ready:
  Endpoint : http://localhost:3000/mcp
```

## Quick start

```bash
cp .env.example .env
# Edit .env — set WEBSITE_URL and ANTHROPIC_API_KEY

docker-compose up --build
```

## Connect an AI agent

### Claude Desktop / claude-code

```json
{
  "mcpServers": {
    "my-site": {
      "url": "http://localhost:3000/mcp"
    }
  }
}
```

### Railway (public deployment)

```bash
# Set env vars in Railway dashboard, then:
railway up
```

Point agents at `https://your-app.up.railway.app/mcp`.

## Examples

| Website | What gets generated |
|---------|---------------------|
| `https://news.ycombinator.com` | get_frontpage, get_story, get_ask_hn, search_stories |
| `https://docs.anthropic.com` | search_docs, get_api_reference, get_models, get_guide |
| `https://github.com` | search_repos, get_readme, get_issues |
| `https://shop.example.com` | search_products, get_product, get_category |

## Health check

```bash
curl http://localhost:3000/health
# Returns: {"status":"ok","website":"...","tools":[{"name":"...","description":"..."},...]}
```

## Environment variables

| Variable | Required | Description |
|----------|----------|-------------|
| `WEBSITE_URL` | Yes | Public website to convert into an MCP server |
| `ANTHROPIC_API_KEY` | Yes | Used to generate site-specific tools on startup |
| `PORT` | No | HTTP port (default: 3000) |

## Sessions

Every tool accepts an optional `sessionId` parameter. Use different session IDs to maintain separate browser state (e.g. logged-in as different users):

```
get_story { id: "12345678", sessionId: "alice" }
get_story { id: "87654321", sessionId: "bob" }
```

## Local development (without Docker)

```bash
npm install
npx playwright install chromium
npm run build
WEBSITE_URL=https://example.com ANTHROPIC_API_KEY=sk-ant-... npm start
```
