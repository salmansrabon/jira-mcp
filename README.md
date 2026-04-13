# Jira MCP

A [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server that lets Claude fetch, search, and find relevant Jira tickets directly from your Jira instance — with intelligent relevance ranking.

## Prerequisites

- [Node.js](https://nodejs.org) v18 or later
- A Jira Cloud account with API access
- [Claude Code](https://claude.ai/code) CLI installed

## Setup

### 1. Clone and install dependencies

```bash
git clone https://github.com/salmansrabon/jira-mcp.git ~/jira-mcp
cd ~/jira-mcp
npm install
```

### 2. Configure environment variables

Create a `.env` file in the project root:

```env
JIRA_BASE_URL=https://your-domain.atlassian.net
JIRA_EMAIL=your-email@example.com
JIRA_API_TOKEN=your_jira_api_token
```

| Variable         | Description                                                                 |
|------------------|-----------------------------------------------------------------------------|
| `JIRA_BASE_URL`  | Your Jira Cloud base URL (e.g. `https://mycompany.atlassian.net`)           |
| `JIRA_EMAIL`     | The email address associated with your Jira account                         |
| `JIRA_API_TOKEN` | API token generated from [Atlassian account settings](https://id.atlassian.com/manage-profile/security/api-tokens) |

### 3. Register with Claude MCP

```bash
claude mcp add --scope user jira-mcp node ~/jira-mcp/src/index.js
```

This registers the server globally for your user so it is available in all Claude Code sessions.

## Usage

Once registered, Claude can fetch any Jira ticket by its issue key, search by keyword, or find the most relevant tickets for a requirement. Just ask naturally:

```
What are the details of ticket PROJ-123?
```

```
Search for Jira tickets related to login authentication.
```

```
Find the most relevant Jira tickets for: user should be able to reset their password via email.
```

Claude will automatically call the appropriate tool and return results ranked by relevance.

## Available Tools

| Tool                   | Description                                                                                     | Parameters                                                                 |
|------------------------|-------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------|
| `get_jira_ticket`      | Fetch a Jira ticket by its ID and return full details                                           | `taskId` — issue key e.g. `PROJ-123`                                       |
| `search_jira_tickets`  | Search Jira tickets by a natural language keyword or requirement                                | `query` — keyword or phrase; `maxResults` (optional, default 10)           |
| `search_jira_by_jql`   | Search Jira tickets using a JQL query string for advanced filtering                             | `jql` — valid JQL string; `maxResults` (optional, default 10)              |
| `find_relevant_tickets`| Find the top 5 most relevant Jira tickets for a natural language requirement, ranked by match   | `requirement` — natural language feature description or problem statement  |

## Relevance Ranking & Jira URLs

All search tools (`search_jira_tickets`, `search_jira_by_jql`, `find_relevant_tickets`) return results **ranked by relevance** — the best match is always shown first.

The relevance scoring is implemented **in the codebase** (`src/jira.js`) using a multi-signal scoring algorithm:

| Signal                                  | Score Bonus |
|-----------------------------------------|-------------|
| Exact phrase match in ticket **title**  | +20         |
| Exact phrase match in **description**   | +8          |
| Term found in ticket **title**          | +10 per term|
| Term found in **description**           | +3 per term |
| Each occurrence in full text            | +1 per hit  |

- **Stop words** (e.g. "the", "and", "for") are excluded from scoring to focus on meaningful keywords.
- Tickets with a score of **0** (no match) are **never returned**.
- Results are capped at **max 5** — if only 1 ticket truly matches, only 1 is returned.

Each result includes a `urls` array with direct Jira links:

```json
"urls": [
  { "rank": 1, "key": "PROJ-42", "summary": "...", "status": "In Progress", "url": "https://...", "relevanceScore": 34 },
  { "rank": 2, "key": "PROJ-17", "summary": "...", "status": "Done",        "url": "https://...", "relevanceScore": 18 }
]
```

## Verify the server is registered

```bash
claude mcp list
```

You should see `jira-mcp` in the list of registered MCP servers.

## Remove the server

```bash
claude mcp remove --scope user jira-mcp
```
