require("dotenv").config();
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const { z } = require("zod");
const { getJiraTicket } = require("./jira");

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

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Jira MCP server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
