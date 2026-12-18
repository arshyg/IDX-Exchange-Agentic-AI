/* WhatsApp layer (Week 10): every WhatsApp message goes through here.
 *   WhatsApp → OpenClaw → cli.ts → onWhatsAppMessage → orchestrate → agents → reply → WhatsApp
 *   No typing indicator: OpenClaw owns the WhatsApp connection, this script only returns text.
*/

import { agents as realAgents, type AgentResult, type Agents } from "./agents.ts";
import { orchestrate, type OrchestratorResult } from "./orchestrate.ts";

export async function onWhatsAppMessage(message: string, userId: string, agents: Agents = realAgents): Promise<string> {
  try {
    const result = await orchestrate(message, userId, agents);
    return formatForWhatsApp(result);
  } catch (err) {
    console.error("Orchestration error:", err);
    return "Sorry, I hit an issue. Please try again.";
  }
}

// Listing cards are already in the handbook's WhatsApp format (formatListingCard), and kept
// inside `response` so a mixed reply keeps its market half too.
export function formatForWhatsApp(result: AgentResult | OrchestratorResult): string {
  return result.response || "No results found.";
}
