/* Single entry point: classify the message, call the right agent(s), return one reply (Week 9). */

import { emptySearch, getSession, updateSession } from "../../property-search/scripts/session.ts";
import { agents as realAgents, type AgentResult, type Agents } from "./agents.ts";
import { classifyIntent, type Intent } from "./classifyIntent.ts";
import { approvePendingDraft, cancelPendingDraft, sendApprovedEmail, type Sender } from "./email.ts";

// Only a whole-message reply counts, so "I approve of this area" never sends anything
const APPROVE = /^\s*(approve|approved|yes,? send it|send it)\s*[.!]*\s*$/i;
const CANCEL  = /^\s*(cancel|discard|don'?t send it)\s*[.!]*\s*$/i;

const RESET   = /^\s*(start over|new search|reset|clear (?:my )?(?:search|filters))\s*[.!]*\s*$/i;

// Safety rule (Week 11): never export or bulk-download MLS data
const EXPORT  = /\b(export|csv|excel|spreadsheet|bulk|dump|download)\b|\ball (?:the )?(?:data|records|rows)\b|\b(?:all (?:the )?|every )(?:listings?|homes?|properties) in california\b|\b(entire|whole|full) (?:database|dataset|table)\b/i;
export const EXPORT_REFUSAL = "Sorry, I can't export or bulk-download MLS data. I can show up to 50 results per search; tell me a city and what you're looking for.";

export interface OrchestratorResult extends AgentResult {
  intent: Intent | "approve" | "cancel" | "refused" | "reset";
  agentsUsed: (keyof Agents)[];
}

// One failing agent should not lose the other agent's answer in a mixed query
async function safely(label: string, call: Promise<AgentResult>): Promise<AgentResult> {
  try {
    return await call;
  } catch (err) {
    console.error(`${label} failed: ${err instanceof Error ? err.message : String(err)}`);
    return { response: `Sorry, ${label} is unavailable right now.` };
  }
}

export function formatCombinedResponse(listings: AgentResult, stats: AgentResult): AgentResult {
  return { ...listings, response: `${listings.response}\n\n---\n\n${stats.response}` };
}

// `agents` can be replaced in tests
// `send` can be replaced in tests
export async function orchestrate(query: string, userId: string, agents: Agents = realAgents, send: Sender = sendApprovedEmail): Promise<OrchestratorResult> {
  if (APPROVE.test(query)) return { intent: "approve", agentsUsed: [], response: await approvePendingDraft(userId, send) };
  if (CANCEL.test(query))  return { intent: "cancel", agentsUsed: [], response: cancelPendingDraft(userId) };
  if (RESET.test(query)) {
    updateSession(userId, emptySearch());
    return { intent: "reset", agentsUsed: [], response: "Okay, starting a fresh search. Which city are you looking in?" };
  }
  if (EXPORT.test(query))  return { intent: "refused", agentsUsed: [], response: EXPORT_REFUSAL };

  const intent = await classifyIntent(query);

  switch (intent) {
    case "search":
      return { intent, agentsUsed: ["propertySearchAgent"], ...await safely("property search", agents.propertySearchAgent(query, userId)) };
    case "describe":
      return { intent, agentsUsed: ["semanticSearchAgent"], ...await safely("semantic search", agents.semanticSearchAgent(query, userId)) };
    case "market":
      return { intent, agentsUsed: ["marketStatsAgent"], ...await safely("market data", agents.marketStatsAgent(query, userId)) };
    case "recommend":
      return { intent, agentsUsed: ["recommendationAgent"], ...await safely("recommendations", agents.recommendationAgent(getSession(userId).lastResults?.[0])) };
    case "knowledge":
      return { intent, agentsUsed: ["ragAgent"], ...await safely("the knowledge assistant", agents.ragAgent(query)) };
    case "email":
      return { intent, agentsUsed: ["emailDraftAgent"], ...await safely("email drafting", agents.emailDraftAgent(query, userId)) };
    case "mixed": {
      const [listings, stats] = await Promise.all([
        safely("property search", agents.propertySearchAgent(query, userId, { askFollowUps: false })),
        safely("market data", agents.marketStatsAgent(query, userId)),
      ]);
      return { intent, agentsUsed: ["propertySearchAgent", "marketStatsAgent"], ...formatCombinedResponse(listings, stats) };
    }
    default:
      return { intent, agentsUsed: [], response: "I'm not sure how to help with that. Try asking about properties or market trends." };
  }
}
