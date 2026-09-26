# Jira MCP

A [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server that lets Claude fetch Jira ticket details directly from your Jira instance.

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
JIRA_DEFAULT_PROJECT=your_default_project_key
```

| Variable                | Description                                                                 |
|-------------------------|-----------------------------------------------------------------------------|
| `JIRA_BASE_URL`         | Your Jira Cloud base URL (e.g. `https://mycompany.atlassian.net`)           |
| `JIRA_EMAIL`            | The email address associated with your Jira account                         |
| `JIRA_API_TOKEN`        | API token generated from [Atlassian account settings](https://id.atlassian.com/manage-profile/security/api-tokens) |
| `JIRA_DEFAULT_PROJECT`  | Optional. Project key used by `create_jira_ticket` when `projectKey` isn't passed |

### 3. Register with Claude MCP

```bash
claude mcp add --scope user jira-mcp node ~/jira-mcp/src/index.js
```

This registers the server globally for your user so it is available in all Claude Code sessions.

## Usage

Once registered, Claude can fetch any Jira ticket by its issue key. Just ask naturally:

```
What are the details of ticket PROJ-123?
```

```
Show me the description and existing comments on TASK-42.
```

```
Create a bug ticket in PROJ about the login button not working on mobile.
```

```
Update PROJ-123's summary to "Fix login redirect bug".
```

Claude will call the `get_jira_ticket` tool automatically and return the ticket's summary, description, status, assignee, reporter, priority, labels, components, and comments.

## Available Tools

| Tool                  | Description                                                   | Parameters                                                      |
|-----------------------|-----------------------------------------------------------------|-------------------------------------------------------------------|
| `get_jira_ticket`     | Fetch a Jira ticket by its ID and return details               | `taskId` — issue key e.g. `PROJ-123`                              |
| `search_jira_tickets` | Search tickets by natural language/keyword                     | `query`, `maxResults` (optional)                                  |
| `search_jira_by_jql`  | Search tickets using a JQL query                                | `jql`, `maxResults` (optional)                                    |
| `create_jira_ticket`  | Create a new ticket with a summary and optional description    | `projectKey` (optional, falls back to `JIRA_DEFAULT_PROJECT`), `issueType`, `summary`, `description` (optional) |
| `update_jira_ticket`  | Update an existing ticket's summary and/or description          | `taskId`, `summary` (optional), `description` (optional) — at least one of `summary`/`description` required |
| `upload_jira_attachment` | Attach a local file to an existing ticket                    | `taskId`, `filePath`, `fileName` (optional) |

`upload_jira_attachment` uploads one local file per call to an existing ticket (`taskId`, `filePath`, `fileName` optional — defaults to the file's own name). The Jira user needs the "Create attachments" permission on the project. Call it once per file to attach several.

Descriptions passed to `create_jira_ticket` and `update_jira_ticket` support Markdown (headings, bold/italic, code blocks, lists, links, blockquotes, tables, etc.) — it's converted to Jira's native rich-text format so it renders properly instead of as raw Markdown syntax.

## Verify the server is registered

```bash
claude mcp list
```

You should see `jira-mcp` in the list of registered MCP servers.

## Remove the server

```bash
claude mcp remove --scope user jira-mcp
```
