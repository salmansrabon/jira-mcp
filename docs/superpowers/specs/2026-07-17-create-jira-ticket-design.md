# Create Jira Ticket — Design

## Context

`jira-mcp` currently exposes three read-only MCP tools (`get_jira_ticket`, `search_jira_tickets`, `search_jira_by_jql`), all backed by `src/jira.js` calling the Jira Cloud REST API. There is no way to create a ticket. This spec adds a `create_jira_ticket` tool, following the existing code patterns exactly.

## Tool: `create_jira_ticket`

### Parameters

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `projectKey` | string | yes | Jira project key, e.g. `PROJ` |
| `issueType` | string | yes | Issue type name, e.g. `Task`, `Bug`, `Story` |
| `summary` | string | yes | Ticket title/summary |
| `description` | string | no | Plain-text description |

No env-based defaults for project or issue type — every call is explicit, matching how the caller must already supply `taskId`/`query`/`jql` for the existing tools.

### `src/jira.js` changes

- **`createJiraTicket({ projectKey, issueType, summary, description })`**
  - POSTs to `${JIRA_BASE_URL}/rest/api/3/issue`
  - Body:
    ```json
    {
      "fields": {
        "project": { "key": projectKey },
        "issuetype": { "name": issueType },
        "summary": summary,
        "description": textToADF(description)   // omitted if description not provided
      }
    }
    ```
  - Jira's create response is `{ id, key, self }`. Shape the return value as:
    ```json
    { "success": true, "ticket": { "key": "PROJ-124", "url": "<JIRA_BASE_URL>/browse/PROJ-124" } }
    ```
- **`textToADF(text)`** — the inverse of the existing `extractTextFromADF`. Wraps plain text into a minimal valid ADF document (one paragraph node):
  ```json
  { "type": "doc", "version": 1, "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": text }] }] }
  ```
- Export `createJiraTicket` alongside the existing exports.

### `src/index.js` changes

Add a fourth `server.tool(...)` block, same shape as the others:

```js
server.tool(
  "create_jira_ticket",
  "Create a new Jira ticket in a given project with a summary and optional description",
  {
    projectKey: z.string().describe("The Jira project key, e.g. PROJ"),
    issueType: z.string().describe("The issue type name, e.g. Task, Bug, Story"),
    summary: z.string().describe("The ticket summary/title"),
    description: z.string().optional().describe("Plain-text description of the ticket"),
  },
  async ({ projectKey, issueType, summary, description }) => {
    const result = await createJiraTicket({ projectKey, issueType, summary, description });
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);
```

### Error handling

No try/catch is added — consistent with the existing three tools. Axios errors (e.g. invalid `projectKey`, `issueType` not valid for the project's issue-type scheme, missing required custom fields) throw naturally, and the MCP SDK surfaces them as a tool error to the caller. This matches the current codebase's error-handling posture exactly; no new pattern is introduced.

### Documentation

Update `README.md`:
- Add `create_jira_ticket` to the "Available Tool" table (rename table to "Available Tools" — plural is already inaccurate with 3 tools, but out of scope to fix broader wording beyond adding the row... actually since we're touching it, rename to plural for accuracy).
- Add a short natural-language usage example, e.g. "Create a bug ticket in PROJ about the login button not working."

## Out of scope

- Assignee, priority, labels, components, parent/subtask linking, due dates — deferred; can be added as additional optional params later if needed.
- Env-var default project/issue type — deferred.
- Custom error message extraction from Jira's `errorMessages`/`errors` response body — deferred, matches existing no-try/catch posture.
