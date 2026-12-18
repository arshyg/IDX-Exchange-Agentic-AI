/* The five agents the orchestrator can call (Week 9).
 *   propertySearchAgent (Weeks 2-4) runs here; semanticSearchAgent runs the Week 6 skill. marketStatsAgent (Week 5), recommendationAgent (Week 7)
 *   and ragAgent (Week 8) run the Python skills. emailDraftAgent only drafts; email.ts sends after approval (Week 11).
*/

import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { searchActiveListings } from "../../property-search/scripts/search.ts";
import { formatListingCard } from "../../property-search/scripts/format.ts";
import { emptySearch, getSession, updateSession, type UserSession } from "../../property-search/scripts/session.ts";
import type { ListingRow } from "../../property-search/scripts/types.ts";
import { extractCity, parseFilters } from "./classifyIntent.ts";
import { draftEmail, emailTemplate, weeklyMarketReport, type EmailDraft } from "./email.ts";

const run = promisify(execFile);
const SKILLS = path.resolve(fs.realpathSync(import.meta.dirname), "../..");
const PYTHON = process.env.PYTHON_BIN ?? path.join(os.homedir(), "venv/bin/python");

// Runs another skill's Python script and returns what it prints
async function runSkill(script: string, input: string): Promise<AgentResult> {
  const { stdout } = await run(PYTHON, [path.join(SKILLS, script), input]);
  return { response: stdout.trim() };
}

export interface AgentResult {
  response: string;
  listings?: ListingRow[];
  draft?: EmailDraft & { status: "pending_approval" };
}

export interface Agents {
  propertySearchAgent(query: string, userId: string, options?: { askFollowUps?: boolean }): Promise<AgentResult>;
  semanticSearchAgent(query: string, userId: string): Promise<AgentResult>;
  marketStatsAgent(query: string, userId: string): Promise<AgentResult>;
  recommendationAgent(listing?: ListingRow): Promise<AgentResult>;
  ragAgent(query: string): Promise<AgentResult>;
  emailDraftAgent(query: string, userId: string): Promise<AgentResult>;
}

async function propertySearchAgent(query: string, userId: string, { askFollowUps = true } = {}): Promise<AgentResult> {
  const more = /\b(show|see) more\b|^more\b/i.test(query);
  const filters = await parseFilters(query);
  const previous = getSession(userId);
  // Naming a city starts a fresh search; a message without one refines the current search
  const newSearch = filters.city !== null;
  const updates: Partial<UserSession> = { conversationStep: previous.conversationStep + 1, ...(newSearch ? emptySearch() : {}) };
  for (const [key, value] of Object.entries(filters)) {
    if (value !== null) (updates as Record<string, unknown>)[key] = value;
  }
  const session = updateSession(userId, updates);

  if (!session.city) return { response: "Which city are you looking in?" };
  const refining = !newSearch && previous.page !== undefined; // results already shown: don't ask setup questions again
  if (askFollowUps && !more && !refining) {
    if (!session.maxPrice) return { response: "What is your budget?" };
    if (!session.type) return { response: "Any preferences: condo, townhome, or single family?" };
  }

  const page = more ? (session.page ?? 0) + 1 : 1;
  const listings = await searchActiveListings({
    city: session.city, maxPrice: session.maxPrice ?? null, beds: session.beds ?? null,
    baths: session.baths ?? null, sqft: session.sqft ?? null, type: session.type ?? null,
    pool: session.pool ?? null, hasView: session.hasView ?? null,
  }, page, 5);
  if (listings.length === 0) {
    return { response: page > 1 ? "No more listings match this search." : `No active listings match in ${session.city}.`, listings };
  }
  updateSession(userId, { page, lastResults: listings });

  // filters saved from earlier messages still apply, so always show them
  const applied = [
    session.maxPrice && `under $${session.maxPrice.toLocaleString("en-US")}`,
    session.type, session.beds && `${session.beds}+ beds`, session.baths && `${session.baths}+ baths`,
    session.sqft && `${session.sqft}+ sqft`, session.pool && "pool", session.hasView && "view",
  ].filter(Boolean);
  const heading = `Active listings in ${[session.city, ...applied].join(", ")} (lowest price first):`;
  return { response: [heading, ...listings.map(formatListingCard)].join("\n\n"), listings };
}

// Week 6 semantic search. Results are saved so "show me similar homes" can follow.
async function semanticSearchAgent(query: string, userId: string): Promise<AgentResult> {
  const { stdout } = await run(PYTHON, [path.join(SKILLS, "semantic-search/scripts/semantic.py"), query, "--json"]);
  const listings: ListingRow[] = JSON.parse(stdout);
  if (listings.length === 0) return { response: "No active listings match that description.", listings };
  updateSession(userId, { lastResults: listings });
  const cards = listings.map((l) => {
    const remarks = (l.L_Remarks ?? "").replace(/\s+/g, " ").trim();
    return remarks ? `${formatListingCard(l)}\n_${remarks.slice(0, 150)}${remarks.length > 150 ? "..." : ""}_` : formatListingCard(l);
  });
  return { response: [`Closest matches for "${query}":`, ...cards].join("\n\n"), listings };
}

async function marketStatsAgent(query: string, userId: string): Promise<AgentResult> {
  const city = extractCity(query) ?? getSession(userId).city;
  if (!city) return { response: "Which city's market would you like to know about?" };
  return runSkill("market-stats/scripts/market.py", city);
}

async function recommendationAgent(listing?: ListingRow): Promise<AgentResult> {
  if (!listing) return { response: "Search for homes first, then I can look for similar ones." };
  return runSkill("recommendation/scripts/recommend.py", String(listing.L_ListingID));
}

async function ragAgent(query: string): Promise<AgentResult> {
  return runSkill("rag-knowledge/scripts/rag.py", query);
}

// Only composes a draft and saves it as pending. Sending happens in email.ts after the user replies "approve".
async function emailDraftAgent(query: string, userId: string): Promise<AgentResult> {
  const to = query.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0];
  if (!to) return { response: "Who should I send it to? Include their email address, for example: email the Irvine market report to jane@example.com" };

  const session = getSession(userId);
  let subject: string, text: string, html: string;
  if (/\b(market|trends?|stats|prices?|report)\b/i.test(query)) {
    const city = extractCity(query) ?? session.city;
    if (!city) return { response: "Which city should the market email cover?" };
    subject = `Weekly market report: ${city}`;
    text = (await marketStatsAgent(query, userId)).response;
    html = weeklyMarketReport(city, text);
  } else {
    if (!session.lastResults?.length) return { response: "Search for homes first, then I can draft an email with the results." };
    subject = `Homes in ${session.lastResults[0].L_City}`;
    text = session.lastResults.map(formatListingCard).join("\n\n");
    html = emailTemplate(subject, text, "Source: active listings in rets_property.");
  }

  const { draft, status } = await draftEmail(to, subject, html);
  updateSession(userId, { pendingDraft: draft });
  return {
    response: `Draft email (pending approval, not sent)\nTo: ${to}\nSubject: ${subject}\n\n${text}\n\nReply "approve" to send it or "cancel" to discard it.`,
    draft: { ...draft, status },
  };
}

export const agents: Agents = { propertySearchAgent, semanticSearchAgent, marketStatsAgent, recommendationAgent, ragAgent, emailDraftAgent };
