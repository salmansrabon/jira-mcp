require("dotenv").config();
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const { z } = require("zod");
const { getJiraTicket, searchJiraTickets, searchJiraByJQL, findRelevantTickets } = require("./jira");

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
  "find_relevant_tickets",
  `Given a natural language requirement or feature description, find the top 5 most relevant Jira tickets ranked by relevance score. Best match is always shown first. Returns ticket details and direct Jira URLs.

IMPORTANT — query intent expansion:
Before calling this tool, think about how the concept in the requirement might be written differently in a ticket title or description. Use the optional "extraTerms" field to supply alternative phrasings or related technical terms the ticket author might have used instead.

Examples:
- "pentest" or "security audit" → extraTerms: ["pen test", "penetration test", "vulnerability"]
- "login" → extraTerms: ["authentication", "auth", "sign in"]
- "remove" → extraTerms: ["delete", "cleanup", "purge"]
- "notification" → extraTerms: ["email", "webhook", "alert"]

extraTerms are merged with the extracted terms from the requirement before searching, giving the search a broader and more intent-aware candidate pool.`,
  {
    requirement: z.string().describe("A natural language requirement, feature description, or problem statement to find matching Jira tickets for"),
    extraTerms: z.array(z.string()).optional().describe("Alternative phrasings or related terms the ticket author might have used. Derive these from your understanding of the user's intent — e.g. for 'pentest' add ['pen test', 'penetration test', 'vulnerability']."),
  },
  async ({ requirement, extraTerms = [] }) => {
    const result = await findRelevantTickets(requirement, 5, extraTerms);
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
