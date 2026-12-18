// Week 10 tests. No database, API key or WhatsApp needed: the agents are faked.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { Agents } from "../skills/orchestrator/scripts/agents.ts";

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "whatsapp-"));
process.env.SESSIONS_DIR = folder; // must be set before session.ts loads
const { onWhatsAppMessage, formatForWhatsApp } = await import("../skills/orchestrator/scripts/whatsapp.ts");
const { agents: realAgents } = await import("../skills/orchestrator/scripts/agents.ts");
const { formatListingCard } = await import("../skills/property-search/scripts/format.ts");
after(() => fs.rmSync(folder, { recursive: true }));

function fakeAgents(overrides: Partial<Agents> = {}): Agents {
  const fake = (name: string) => async () => ({ response: `${name} reply` });
  return { ...Object.fromEntries(Object.keys(realAgents).map((n) => [n, fake(n)])), ...overrides } as unknown as Agents;
}

test("listing card uses the handbook's WhatsApp format", () => {
  const card = formatListingCard({
    L_Address: "1 Main St", L_City: "Irvine", price: "1250000", beds: 3, baths: 2, sqft: 1600, DaysOnMarket: 12, PhotoCount: 26,
  } as any);
  assert.equal(card,
    "🏠 *1 Main St, Irvine*\n" +
    "💰 $1,250,000 | 🛏 3bd/2ba | 📐 1600 sqft\n" +
    "📅 12 days on market | 📸 26 photos");
});

test("mixed reply keeps both the listings and the market half", async () => {
  const reply = await onWhatsAppMessage("Find me affordable homes in Pasadena and tell me whether prices are rising.", "u1", fakeAgents());
  assert.match(reply, /propertySearchAgent reply/);
  assert.match(reply, /marketStatsAgent reply/);
});

test("an error becomes a friendly message instead of a crash", async (t) => {
  t.mock.method(console, "error", () => {});
  // orchestrate itself throws (not just one agent, which orchestrate already handles)
  const broken = Object.defineProperty(fakeAgents(), "ragAgent", { get() { throw new Error("boom"); } });
  const reply = await onWhatsAppMessage("What does DOM mean?", "u2", broken);
  assert.equal(reply, "Sorry, I hit an issue. Please try again.");
});

test("empty reply falls back to 'No results found.'", () => {
  assert.equal(formatForWhatsApp({ response: "" }), "No results found.");
});
