const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const { z } = require("zod");
const {
  getJiraTicket,
  searchJiraTickets,
  searchJiraByJQL,
  createJiraTicket,
  updateJiraTicket,
  uploadJiraAttachment,
} = require("./jira");

const server = new McpServer({
  name: "jira-mcp",
  version: "1.0.0",
});

server.tool(
  "get_jira_ticket",
  "Fetch a Jira ticket by its ID (e.g. TASK-5) and return its details",
  {
    taskId: z.string().describe("The Jira issue key, e.g. TASK-5 or PROJ-123"),
  },
  async ({ taskId }) => {
    const result = await getJiraTicket(taskId);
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

server.tool(
  "search_jira_tickets",
  "Search Jira tickets by a natural language requirement or keyword. Returns relevant tickets matching the query.",
  {
    query: z.string().describe("A natural language requirement or keyword to search for relevant Jira tickets"),
    maxResults: z.number().optional().describe("Maximum number of results to return (default: 10)"),
  },
  async ({ query, maxResults = 10 }) => {
    const result = await searchJiraTickets(query, maxResults);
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

server.tool(
  "search_jira_by_jql",
  "Search Jira tickets using a JQL (Jira Query Language) query string. Use this for advanced filtering by status, assignee, project, date, etc.",
  {
    jql: z.string().describe("A valid JQL query string, e.g. 'project = MYPROJ AND status = \"In Progress\" ORDER BY updated DESC'"),
    maxResults: z.number().optional().describe("Maximum number of results to return (default: 10)"),
  },
  async ({ jql, maxResults = 10 }) => {
    const result = await searchJiraByJQL(jql, maxResults);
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

server.tool(
  "create_jira_ticket",
  "Create a new Jira ticket in a given project with a summary and optional description",
  {
    projectKey: z.string().optional().describe("The Jira project key, e.g. PROJ. Falls back to JIRA_DEFAULT_PROJECT env var if omitted"),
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

server.tool(
  "update_jira_ticket",
  "Update an existing Jira ticket's summary and/or description",
  {
    taskId: z.string().describe("The Jira issue key, e.g. TASK-5 or PROJ-123"),
    summary: z.string().optional().describe("New summary/title for the ticket"),
    description: z.string().optional().describe("New plain-text description for the ticket"),
  },
  async ({ taskId, summary, description }) => {
    const result = await updateJiraTicket({ taskId, summary, description });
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

server.tool(
  "upload_jira_attachment",
  "Upload a local file (image, PDF, log, document, etc.) as an attachment to an existing Jira ticket",
  {
    taskId: z.string().describe("The Jira issue key, e.g. TASK-5 or PROJ-123"),
    filePath: z.string().describe("Absolute path to the local file to upload"),
    fileName: z.string().optional().describe("Name to show in Jira. Defaults to the file's own name"),
  },
  async ({ taskId, filePath, fileName }) => {
    const result = await uploadJiraAttachment({ taskId, filePath, fileName });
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

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Jira MCP server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
