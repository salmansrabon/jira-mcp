require("dotenv").config();
const axios = require("axios");
const fs = require("fs");
const path = require("path");

const { JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, JIRA_DEFAULT_PROJECT } = process.env;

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

// Converts markdown into Atlassian Document Format so headings, bold, code, lists, etc. render correctly in Jira
async function textToADF(text) {
  const { markdownToAdf } = await import("marklassian");
  return markdownToAdf(text);
}

async function getJiraTicket(taskId) {
  const raw = await fetchJiraTicket(taskId);
  return extractTicket(raw);
}

async function searchJiraTickets(query, maxResults = 10) {
  const url = `${JIRA_BASE_URL}/rest/api/3/issue/picker`;

  const response = await axios.get(url, {
    headers: {
      Authorization: getAuthHeader(),
      Accept: "application/json",
    },
    params: {
      query,
      currentJQL: `text ~ "${query}" ORDER BY updated DESC`,
      showSubTasks: true,
      showSubTaskParent: true,
    },
  });

  const sections = response.data.sections ?? [];
  const issues = sections.flatMap((s) => s.issues ?? []);

  if (issues.length === 0) {
    return { success: true, total: 0, tickets: [] };
  }

  // Fetch full details for each matched issue
  const ticketDetails = await Promise.all(
    issues.slice(0, maxResults).map(async (issue) => {
      try {
        const raw = await fetchJiraTicket(issue.key);
        return extractTicket(raw).ticket;
      } catch {
        return { key: issue.key, summary: issue.summaryText ?? "" };
      }
    })
  );

  return {
    success: true,
    total: ticketDetails.length,
    tickets: ticketDetails,
  };
}

async function searchJiraByJQL(jql, maxResults = 10) {
  const url = `${JIRA_BASE_URL}/rest/api/3/search/jql`;

  const response = await axios.get(url, {
    headers: {
      Authorization: getAuthHeader(),
      Accept: "application/json",
    },
    params: {
      jql,
      maxResults,
      fields:
        "summary,description,status,assignee,reporter,priority,created,updated,project,issuetype,labels,components,comment",
    },
  });

  const issues = response.data.issues ?? [];

  const tickets = issues.map((raw) => extractTicket(raw).ticket);

  return {
    success: true,
    total: response.data.total ?? tickets.length,
    tickets,
  };
}

async function createJiraTicket({ projectKey, issueType, summary, description }) {
  const url = `${JIRA_BASE_URL}/rest/api/3/issue`;
  const resolvedProjectKey = projectKey || JIRA_DEFAULT_PROJECT;

  const fields = {
    project: { key: resolvedProjectKey },
    issuetype: { name: issueType },
    summary,
  };

  if (description) {
    fields.description = await textToADF(description);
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

async function updateJiraTicket({ taskId, summary, description }) {
  if (!summary && !description) {
    throw new Error("At least one of summary or description must be provided");
  }

  const url = `${JIRA_BASE_URL}/rest/api/3/issue/${taskId}`;

  const fields = {};
  if (summary) fields.summary = summary;
  if (description) fields.description = await textToADF(description);

  await axios.put(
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
      key: taskId,
      url: `${JIRA_BASE_URL}//browse/${taskId}`,
    },
  };
}

async function uploadJiraAttachment({ taskId, filePath, fileName }) {
  let stat;
  try {
    stat = await fs.promises.stat(filePath);
  } catch (err) {
    if (err.code === "ENOENT") throw new Error(`File not found: ${filePath}`);
    throw err;
  }
  if (!stat.isFile()) {
    throw new Error(`Path is not a file: ${filePath}`);
  }

  const url = `${JIRA_BASE_URL}/rest/api/3/issue/${taskId}/attachments`;
  const resolvedName = fileName || path.basename(filePath);

  const form = new FormData();
  form.append("file", new Blob([await fs.promises.readFile(filePath)]), resolvedName);

  const response = await axios.post(url, form, {
    headers: {
      Authorization: getAuthHeader(),
      Accept: "application/json",
      // Jira rejects multipart uploads without this XSRF opt-out
      "X-Atlassian-Token": "no-check",
    },
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
  });

  const uploaded = response.data?.[0] ?? {};

  return {
    success: true,
    attachment: {
      id: uploaded.id,
      filename: uploaded.filename,
      size: uploaded.size,
      mimeType: uploaded.mimeType,
      url: uploaded.content,
    },
    ticket: {
      key: taskId,
      url: `${JIRA_BASE_URL}//browse/${taskId}`,
    },
  };
}

module.exports = {
  getJiraTicket,
  searchJiraTickets,
  searchJiraByJQL,
  createJiraTicket,
  updateJiraTicket,
  uploadJiraAttachment,
};
