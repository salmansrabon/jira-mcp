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
      url: `${JIRA_BASE_URL}/browse/${raw.key}`,
    },
  };
}

/**
 * Common English stop words to exclude from relevance scoring and JQL building.
 * Includes common verbs, adjectives, and modal words that appear in natural
 * language queries but don't help discriminate Jira tickets.
 */
const STOP_WORDS = new Set([
  "the", "and", "for", "are", "but", "not", "you", "all", "can", "her",
  "was", "one", "our", "out", "day", "get", "has", "him", "his", "how",
  "its", "may", "new", "now", "old", "see", "two", "way", "who", "boy",
  "did", "she", "use", "that", "this", "with", "have", "from", "they",
  "will", "been", "more", "when", "what", "your", "said", "each", "which",
  "their", "time", "about", "would", "there", "could", "other", "into",
  "than", "then", "some", "these", "also", "just", "like", "over", "such",
  "very", "even", "most", "make", "after", "also", "back", "only", "come",
  "its", "should", "because", "while", "where", "being", "between",
  // Common query words that don't discriminate ticket content
  "need", "needs", "must", "want", "wants", "certain", "given", "using",
  "used", "find", "ticket", "issue", "task", "implement", "done", "add",
  "show", "allow", "ensure", "check", "able", "type", "set", "value",
]);

/**
 * Returns the base form variants of a word so the local scorer can match
 * inflected forms without a full stemmer.
 * e.g. "deleted" → ["deleted", "delete", "delet"]
 *      "logging"  → ["logging", "log"]
 *      "period"   → ["period"]
 */
function getTermVariants(term) {
  const variants = new Set([term]);
  if (term.endsWith("ing") && term.length > 5) variants.add(term.slice(0, -3));
  if (term.endsWith("ing") && term.length > 5) variants.add(term.slice(0, -3) + "e");
  if (term.endsWith("ed") && term.length > 4)  variants.add(term.slice(0, -2));
  if (term.endsWith("ed") && term.length > 4)  variants.add(term.slice(0, -1)); // "delete" from "deleted"
  if (term.endsWith("tion") && term.length > 6) variants.add(term.slice(0, -4));
  if (term.endsWith("tion") && term.length > 6) variants.add(term.slice(0, -4) + "e");
  if (term.endsWith("s") && term.length > 3)   variants.add(term.slice(0, -1));
  return [...variants];
}

/**
 * Score a ticket's relevance to a query string.
 * Returns a numeric score — higher means more relevant.
 *
 * Scoring weights:
 *  - Each occurrence in full text:  +1
 *  - Term appears in summary:       +10 (title match is strongest signal)
 *  - Term appears in description:   +3  (description match is secondary)
 *  - Term appears in comments:      +2  (comments often contain key details like LOG: false)
 *  - Exact phrase match in summary: +20 (whole query phrase in title)
 *  - Exact phrase match in desc:    +8  (whole query phrase in description)
 *  - Exact phrase match in comments:+5  (whole query phrase in comments)
 *  - All key terms present bonus:   +15 (ticket covers every term — strong holistic match)
 */
function scoreRelevance(ticket, queryTerms, originalQuery) {
  const summaryLower = (ticket.summary ?? "").toLowerCase();
  const descriptionLower = (ticket.description ?? "").toLowerCase();
  const commentsText = (ticket.comments ?? []).map((c) => c.body).join(" ").toLowerCase();
  const fullText = [summaryLower, descriptionLower, commentsText].join(" ");

  let score = 0;

  // Exact phrase bonus (highest weight)
  const phrase = originalQuery.toLowerCase().trim();
  if (phrase.length > 3) {
    if (summaryLower.includes(phrase)) score += 20;
    if (descriptionLower.includes(phrase)) score += 8;
    if (commentsText.includes(phrase)) score += 5;
  }

  let termsMatched = 0;
  for (const term of queryTerms) {
    const variants = getTermVariants(term.toLowerCase());

    // Count occurrences of all variants in full text
    let totalMatches = 0;
    for (const v of variants) totalMatches += fullText.split(v).length - 1;
    score += totalMatches;

    let termFound = false;

    // Bonus for summary match (strongest signal) — check all variants
    if (variants.some((v) => summaryLower.includes(v))) { score += 10; termFound = true; }

    // Bonus for description match — check all variants
    if (variants.some((v) => descriptionLower.includes(v))) { score += 3; termFound = true; }

    // Bonus for comment match — check all variants
    if (variants.some((v) => commentsText.includes(v))) { score += 2; termFound = true; }

    if (termFound) termsMatched++;
  }

  // Bonus when every query term is present somewhere in the ticket
  if (queryTerms.length > 0 && termsMatched === queryTerms.length) {
    score += 15;
  }

  return score;
}

/**
 * Hard filter: returns true only if at least one query term (or its word
 * variants) appears in the ticket's summary, description, or comments.
 * This is an explicit guarantee — tickets matched by Jira via other fields
 * (custom fields, attachments, etc.) are excluded here.
 */
function ticketMatchesQuery(ticket, queryTerms) {
  const summaryLower = (ticket.summary ?? "").toLowerCase();
  const descriptionLower = (ticket.description ?? "").toLowerCase();
  const commentsText = (ticket.comments ?? []).map((c) => c.body).join(" ").toLowerCase();

  return queryTerms.some((t) =>
    getTermVariants(t).some(
      (v) =>
        summaryLower.includes(v) ||
        descriptionLower.includes(v) ||
        commentsText.includes(v)
    )
  );
}

/**
 * Rank tickets by relevance to the query and return top N.
 * Only returns tickets where at least one query term is present in
 * summary, description, or comments (explicit hard filter via ticketMatchesQuery).
 * Best match is always first. Returns at most topN results (max 5).
 *
 * @param {string} query - Original requirement string
 * @param {string[]} [extraTerms=[]] - AI-expanded terms (e.g. "pen test" for "pentest").
 *   These are merged into the scoring so candidates fetched via extraTerms also rank correctly.
 */
function rankTickets(tickets, query, topN = 5, extraTerms = []) {
  const fromQuery = query
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP_WORDS.has(t));

  // Merge AI-supplied extra terms so local scoring is intent-aware
  const queryTerms = [
    ...new Set([
      ...fromQuery,
      ...extraTerms.map((t) => t.toLowerCase().trim()).filter((t) => t.length > 0),
    ]),
  ];

  if (queryTerms.length === 0) {
    // Fallback: use all words longer than 2 chars if all were stop words
    queryTerms.push(
      ...query
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length > 2)
    );
  }

  const scored = tickets
    .filter((ticket) => ticketMatchesQuery(ticket, queryTerms)) // explicit: term must be in title/description/comments
    .map((ticket) => ({
      ticket,
      score: scoreRelevance(ticket, queryTerms, query),
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(topN, 5)); // hard cap at 5

  return scored.map(({ ticket, score }) => ({
    ...ticket,
    relevanceScore: score,
  }));
}

/**
 * Build the ranked URLs array from ranked tickets.
 * Best match is rank 1. Only includes tickets with score > 0.
 */
function buildRankedUrls(rankedTickets) {
  return rankedTickets.map((t, i) => ({
    rank: i + 1,
    key: t.key,
    summary: t.summary,
    status: t.status,
    url: t.url,
    relevanceScore: t.relevanceScore,
  }));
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

async function searchJiraTickets(query, maxResults = 20) {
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
    return { success: true, total: 0, tickets: [], urls: [] };
  }

  // Fetch full details for each matched issue (fetch more candidates, then rank)
  const ticketDetails = await Promise.all(
    issues.slice(0, maxResults).map(async (issue) => {
      try {
        const raw = await fetchJiraTicket(issue.key);
        return extractTicket(raw).ticket;
      } catch {
        return { key: issue.key, summary: issue.summaryText ?? "", description: "", comments: [], url: `${JIRA_BASE_URL}/browse/${issue.key}` };
      }
    })
  );

  // Rank by relevance — best match first, max 5, only truly matched
  const ranked = rankTickets(ticketDetails, query, 5);

  return {
    success: true,
    total: ranked.length,
    tickets: ranked,
    urls: buildRankedUrls(ranked),
  };
}

async function searchJiraByJQL(jql, maxResults = 20) {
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

  // Extract the query keywords from JQL for relevance scoring
  // Use a simple heuristic: grab words after ~ or "text ~" patterns
  const jqlQueryMatch = jql.match(/text\s*~\s*"([^"]+)"/i);
  const queryForRanking = jqlQueryMatch ? jqlQueryMatch[1] : jql;

  // Rank by relevance — best match first, max 5, only truly matched
  const ranked = rankTickets(tickets, queryForRanking, 5);

  return {
    success: true,
    total: ranked.length,
    tickets: ranked,
    urls: buildRankedUrls(ranked),
  };
}

/**
 * Search Jira by a natural language requirement and return top 5 most relevant tickets.
 * This is the primary function for AI-driven requirement-to-ticket matching.
 * Best match is always shown first. Only returns tickets that truly match (score > 0).
 * Returns at most 5 results.
 */
async function findRelevantTickets(requirement, topN = 5, extraTerms = []) {
  // Extract meaningful terms — remove stop words and very short words.
  // We build the JQL from individual terms (OR logic) instead of using the full
  // phrase as a quoted string. Jira's phrase search is too strict: a query like
  // "event log should be false" will miss tickets that say "logging of events"
  // and have "LOG: false" in comments. OR-term JQL casts a wide net; local
  // rankTickets() then does the accurate relevance scoring.
  //
  // extraTerms: AI-supplied alternative phrasings derived from understanding the
  // user's intent (e.g. "pentest" → "pen test", "penetration test"). These are
  // merged into the JQL so the search is intent-aware without hardcoded synonyms.
  const baseTerms = requirement
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP_WORDS.has(t));

  const keyTerms = [
    ...new Set([
      ...baseTerms,
      ...extraTerms.map((t) => t.toLowerCase().trim()).filter((t) => t.length > 0),
    ]),
  ];

  const jiraUrl = `${JIRA_BASE_URL}/rest/api/3/search/jql`;
  const fields =
    "summary,description,status,assignee,reporter,priority,created,updated,project,issuetype,labels,components,comment";

  async function fetchByJql(jql) {
    const res = await axios.get(jiraUrl, {
      headers: { Authorization: getAuthHeader(), Accept: "application/json" },
      params: { jql, maxResults: 50, fields },
    });
    return res.data.issues ?? [];
  }

  const seen = new Set();
  let issues = [];

  function mergeIssues(newIssues) {
    for (const issue of newIssues) {
      if (!seen.has(issue.key)) {
        seen.add(issue.key);
        issues.push(issue);
      }
    }
  }

  // Phase 0a: Verbatim phrase search — searches the requirement as a quoted phrase.
  // Jira returns very few results for a specific phrase, so even old tickets surface
  // here regardless of when they were last updated. This catches near-exact matches
  // like "filtering is not working" matching a ticket titled
  // "In cabinet overview page, filtering is not working".
  if (requirement.trim().length > 0) {
    mergeIssues(await fetchByJql(`text ~ "${requirement.trim()}" ORDER BY updated DESC`));
  }

  if (keyTerms.length > 0) {
    // Phase 0b: AI extra terms OR search — uses only the AI-supplied distinctive
    // terms (e.g. "pen test", "scytale"). These are rare/specific so the result
    // set is small and highly targeted, surfacing old tickets that a broad OR
    // query sorted by updated DESC would miss.
    if (extraTerms.length > 0) {
      const cleanExtra = extraTerms.map((t) => t.toLowerCase().trim()).filter((t) => t.length > 0);
      const extraOrJql = `(${cleanExtra.map((t) => `text ~ "${t}"`).join(" OR ")}) ORDER BY updated DESC`;
      mergeIssues(await fetchByJql(extraOrJql));
    }

    // Phase 1: AND of all key terms — precise, finds tickets containing every term.
    // Avoids noisy OR matches for common words like "data" or "security".
    const andJql = `(${keyTerms.map((t) => `text ~ "${t}"`).join(" AND ")}) ORDER BY updated DESC`;
    mergeIssues(await fetchByJql(andJql));

    // Phase 2: OR fallback — if still too few candidates, broaden the search.
    // Local rankTickets() filters and sorts by actual relevance.
    if (issues.length < topN) {
      const orJql = `(${keyTerms.map((t) => `text ~ "${t}"`).join(" OR ")}) ORDER BY updated DESC`;
      mergeIssues(await fetchByJql(orJql));
    }
  }

  const tickets = issues.map((raw) => extractTicket(raw).ticket);

  if (tickets.length === 0) {
    return { success: true, total: 0, tickets: [], urls: [] };
  }

  // Rank by relevance — pass extraTerms so the local ranker is as intent-aware
  // as the JQL that fetched the candidates
  const ranked = rankTickets(tickets, requirement, Math.min(topN, 5), extraTerms);

  return {
    success: true,
    total: ranked.length,
    tickets: ranked,
    urls: buildRankedUrls(ranked),
  };
}

module.exports = { getJiraTicket, searchJiraTickets, searchJiraByJQL, findRelevantTickets };
