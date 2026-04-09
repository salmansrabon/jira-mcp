require("dotenv").config();
const axios = require("axios");

const { JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN } = process.env;

function getAuthHeader() {
  const token = Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString("base64");
  return `Basic ${token}`;
}

async function fetchJiraTicket(taskId) {
  const url = `${JIRA_BASE_URL}/rest/api/3/issue/${taskId}`;

  const response = await axios.get(url, {
    headers: {
      Authorization: getAuthHeader(),
      Accept: "application/json",
    },
  });

  return response.data;
}

function extractTicket(raw) {
  const fields = raw.fields;

  const comments = (fields.comment?.comments ?? []).map((c) => ({
    author: c.author?.displayName ?? "Unknown",
    body: extractTextFromADF(c.body),
    created: c.created,
  }));

  return {
    success: true,
    ticket: {
      key: raw.key,
      summary: fields.summary ?? "",
      description: extractTextFromADF(fields.description),
      status: fields.status?.name ?? "",
      assignee: fields.assignee?.displayName ?? "Unassigned",
      reporter: fields.reporter?.displayName ?? "Unknown",
      priority: fields.priority?.name ?? "None",
      created: fields.created,
      updated: fields.updated,
      project: fields.project?.name ?? "",
      issueType: fields.issuetype?.name ?? "",
      labels: fields.labels ?? [],
      components: (fields.components ?? []).map((c) => c.name),
      comments,
      commentsCount: fields.comment?.total ?? 0,
      url: `${JIRA_BASE_URL}//browse/${raw.key}`,
    },
  };
}

// Converts Atlassian Document Format (ADF) to plain text
function extractTextFromADF(adf) {
  if (!adf || typeof adf !== "object") return String(adf ?? "");

  if (adf.type === "text") return adf.text ?? "";

  if (Array.isArray(adf.content)) {
    return adf.content.map(extractTextFromADF).join("");
  }

  return "";
}

async function getJiraTicket(taskId) {
  const raw = await fetchJiraTicket(taskId);
  return extractTicket(raw);
}

module.exports = { getJiraTicket };
