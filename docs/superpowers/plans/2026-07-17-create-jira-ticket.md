# Create Jira Ticket Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a `create_jira_ticket` MCP tool that files a new Jira issue (project, issue type, summary, optional description).

**Architecture:** Follow the existing two-file split exactly — Jira REST logic lives in `src/jira.js`, MCP tool registration lives in `src/index.js`. One new exported function (`createJiraTicket`) plus one new internal helper (`textToADF`), and one new `server.tool(...)` block.

**Tech Stack:** Node.js (CommonJS), `@modelcontextprotocol/sdk`, `axios`, `zod`. No test framework is present in this repo (`npm test` is a stub) — verification is manual, matching how the three existing tools were built.

## Global Constraints

- `projectKey`, `issueType`, and `summary` are required parameters; `description` is optional. No env-var defaults (per spec).
- No try/catch added anywhere — axios errors must propagate exactly like the existing three functions/tools do.
- Response shape on success: `{ success: true, ticket: { key, url } }`, matching the `getJiraTicket`-style envelope.
- `url` must be built the same way as `extractTicket` does: `` `${JIRA_BASE_URL}//browse/${key}` `` (double slash — copy the existing convention verbatim, don't "fix" it, so both tools stay consistent).

---

### Task 1: Add `createJiraTicket` and `textToADF` to `src/jira.js`

**Files:**
- Modify: `src/jira.js` (add two functions + extend the `module.exports` at the bottom, currently line 143)

**Interfaces:**
- Produces: `async function createJiraTicket({ projectKey, issueType, summary, description })` → `Promise<{ success: true, ticket: { key: string, url: string } }>`
- Produces: `function textToADF(text)` → ADF document object, internal helper (not exported)
- Consumes: existing `getAuthHeader()`, `JIRA_BASE_URL` (already in file scope)

- [ ] **Step 1: Add `textToADF` helper**

Insert directly above `async function getJiraTicket(taskId) {` (currently line 69):

```js
// Converts plain text into a minimal Atlassian Document Format document
function textToADF(text) {
  return {
    type: "doc",
    version: 1,
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text }],
      },
    ],
  };
}
```

- [ ] **Step 2: Add `createJiraTicket`**

Insert directly below the `searchJiraByJQL` function (currently ends at line 141, before `module.exports`):

```js
async function createJiraTicket({ projectKey, issueType, summary, description }) {
  const url = `${JIRA_BASE_URL}/rest/api/3/issue`;

  const fields = {
    project: { key: projectKey },
    issuetype: { name: issueType },
    summary,
  };

  if (description) {
    fields.description = textToADF(description);
  }

  const response = await axios.post(
    url,
    { fields },
    {
      headers: {
        Authorization: getAuthHeader(),
        Accept: "application/json",
        "Content-Type": "application/json",
      },
    }
  );

  return {
    success: true,
    ticket: {
      key: response.data.key,
      url: `${JIRA_BASE_URL}//browse/${response.data.key}`,
    },
  };
}
```

- [ ] **Step 3: Update `module.exports`**

Change the final line of the file from:

```js
module.exports = { getJiraTicket, searchJiraTickets, searchJiraByJQL };
```

to:

```js
module.exports = { getJiraTicket, searchJiraTickets, searchJiraByJQL, createJiraTicket };
```

- [ ] **Step 4: Verify the file parses and loads cleanly**

Run: `node -e "const j = require('./src/jira.js'); console.log(typeof j.createJiraTicket)"`
Expected output: `function`

- [ ] **Step 5: Commit**

```bash
git add src/jira.js
git commit -m "feat: add createJiraTicket to jira.js"
```

---

### Task 2: Register the `create_jira_ticket` MCP tool in `src/index.js`

**Files:**
- Modify: `src/index.js:5` (import) and after line 69 (new tool block, before `async function main()`)

**Interfaces:**
- Consumes: `createJiraTicket({ projectKey, issueType, summary, description })` from Task 1 — exact signature above

- [ ] **Step 1: Extend the import on line 5**

Change:

```js
const { getJiraTicket, searchJiraTickets, searchJiraByJQL } = require("./jira");
```

to:

```js
const { getJiraTicket, searchJiraTickets, searchJiraByJQL, createJiraTicket } = require("./jira");
```

- [ ] **Step 2: Add the tool registration**

Insert after the `search_jira_by_jql` tool block (currently ends at line 69), before `async function main() {`:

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
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  }
);
```

- [ ] **Step 3: Verify the server still boots**

Run: `node -e "require('./src/index.js')" &` then check it prints `Jira MCP server running on stdio` to stderr and doesn't throw. On Windows/PowerShell use:

`powershell -Command "$p = Start-Process node -ArgumentList 'src/index.js' -PassThru -RedirectStandardError stderr.txt; Start-Sleep -Seconds 2; Stop-Process -Id $p.Id; Get-Content stderr.txt; Remove-Item stderr.txt"`

Expected output: `Jira MCP server running on stdio` with no stack trace.

- [ ] **Step 4: Commit**

```bash
git add src/index.js
git commit -m "feat: register create_jira_ticket MCP tool"
```

---

### Task 3: Document the new tool in `README.md`

**Files:**
- Modify: `README.md:59-63` (tool table) and add a usage example near line 47-55

**Interfaces:**
- None (documentation only)

- [ ] **Step 1: Rename the table heading and add the new row**

Change (lines 59-63):

```md
## Available Tool

| Tool               | Description                                      | Parameter                              |
|--------------------|--------------------------------------------------|----------------------------------------|
| `get_jira_ticket`  | Fetch a Jira ticket by its ID and return details | `taskId` — issue key e.g. `PROJ-123`  |
```

to:

```md
## Available Tools

| Tool                  | Description                                                          | Parameters                                                                 |
|-----------------------|------------------------------------------------------------------------|-----------------------------------------------------------------------------|
| `get_jira_ticket`     | Fetch a Jira ticket by its ID and return details                     | `taskId` — issue key e.g. `PROJ-123`                                       |
| `search_jira_tickets` | Search tickets by natural language/keyword                           | `query`, `maxResults` (optional)                                           |
| `search_jira_by_jql`  | Search tickets using a JQL query                                     | `jql`, `maxResults` (optional)                                             |
| `create_jira_ticket`  | Create a new ticket with a summary and optional description          | `projectKey`, `issueType`, `summary`, `description` (optional)            |
```

- [ ] **Step 2: Add a usage example**

After the existing usage examples (after line 55, `Show me the description and existing comments on TASK-42.`), insert:

```md

```

```
Create a bug ticket in PROJ about the login button not working on mobile.
```
```

(i.e. add one more fenced natural-language example block, same style as the two above it.)

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: document create_jira_ticket tool"
```

---

### Task 4: Manual smoke test against the live Jira instance

**Files:** none (verification only)

**Interfaces:** none

This task creates a **real ticket in the real Jira project** configured in `.env` (`https://roadtocareer.atlassian.net`). This is a side-effecting action against shared infrastructure — **get explicit user confirmation before running it**, including which project key to use for the test.

- [ ] **Step 1: Confirm with the user which project key to test against**

Ask the user for a real, accessible `projectKey` (and confirm they're OK with a real test ticket being created there).

- [ ] **Step 2: Run the smoke test**

```bash
node -e "
require('./src/jira.js').createJiraTicket({
  projectKey: '<CONFIRMED_PROJECT_KEY>',
  issueType: 'Task',
  summary: 'MCP smoke test — safe to delete',
  description: 'Created by jira-mcp create_jira_ticket smoke test.'
}).then(r => console.log(JSON.stringify(r, null, 2))).catch(e => console.error(e.response?.data ?? e.message))
"
```

Expected output: `{ "success": true, "ticket": { "key": "<PROJECT>-<N>", "url": "..." } }`

- [ ] **Step 3: Tell the user the created ticket key/URL so they can verify and delete it if desired**

No commit for this task — it's verification only.
