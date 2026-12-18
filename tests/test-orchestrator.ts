// Week 9 tests. No database or API key needed: the agents are faked and sessions go to a temp folder.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { Agents } from "../skills/orchestrator/scripts/agents.ts";

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "orchestrator-"));
process.env.SESSIONS_DIR = folder; // must be set before session.ts loads
// Fake "python" for the semantic search agent: prints one listing as the --json output would
const fakePython = path.join(folder, "fake-python.sh");
fs.writeFileSync(fakePython, `#!/bin/sh\necho '[{"L_ListingID":"42","L_Address":"9 Elm St","L_City":"Pasadena","price":"1000000","beds":3,"baths":"2.0","sqft":1500,"DaysOnMarket":8,"L_Remarks":"Charming craftsman with mountain views"}]'\n`, { mode: 0o755 });
process.env.PYTHON_BIN = fakePython; // must be set before agents.ts loads
const { classifyIntent, extractCity } = await import("../skills/orchestrator/scripts/classifyIntent.ts");
const { orchestrate } = await import("../skills/orchestrator/scripts/orchestrate.ts");
const { agents: realAgents } = await import("../skills/orchestrator/scripts/agents.ts");
const { updateSession } = await import("../skills/property-search/scripts/session.ts");
after(() => fs.rmSync(folder, { recursive: true }));

const MIXED = "Find me affordable homes in Pasadena and tell me whether prices are rising.";
const listing = { L_Address: "1 Main St", L_City: "Irvine", price: 900000 } as any;

function fakeAgents(overrides: Partial<Agents> = {}) {
  const calls: { name: string; args: unknown[] }[] = [];
  const fake = (name: string) => async (...args: unknown[]) => {
    calls.push({ name, args });
    return { response: `${name} reply` };
  };
  const agents = {
    ...Object.fromEntries(Object.keys(realAgents).map((name) => [name, fake(name)])), ...overrides,
  } as unknown as Agents;
  return { agents, calls };
}

const routes: [string, string, string[]][] = [
  ["Show me 3-bedroom condos in Irvine under $1.5M with a pool.", "search", ["propertySearchAgent"]],
  ["under 1.2m", "search", ["propertySearchAgent"]],
  ["show more", "search", ["propertySearchAgent"]],
  ["charming craftsman with mountain views", "describe", ["semanticSearchAgent"]],
  ["Cozy modern home in Pasadena with natural light", "describe", ["semanticSearchAgent"]],
  ["condo in Laguna Beach with a view", "search", ["propertySearchAgent"]],
  ["Renovated 3 bed in Irvine under 1.5m", "search", ["propertySearchAgent"]],
  ["Is now a good time to buy in San Diego?", "market", ["marketStatsAgent"]],
  ["What is the average price per sq ft in Pasadena?", "market", ["marketStatsAgent"]],
  ["Show me market trends in Irvine", "market", ["marketStatsAgent"]],
  ["Show me similar homes", "recommend", ["recommendationAgent"]],
  ["What does DOM mean?", "knowledge", ["ragAgent"]],
  ["What columns are in california_sold?", "knowledge", ["ragAgent"]],
  ["What is a list-to-close ratio?", "knowledge", ["ragAgent"]],
  ["Draft an email with the Irvine market summary", "email", ["emailDraftAgent"]],
  [MIXED, "mixed", ["propertySearchAgent", "marketStatsAgent"]],
  ["Condos in Irvine under 900k, and how is the market?", "mixed", ["propertySearchAgent", "marketStatsAgent"]],
  ["Tell me a joke", "unknown", []],
];
for (const [query, intent, expected] of routes) {
  test(`${intent}: ${query}`, async () => {
    const { agents, calls } = fakeAgents();
    assert.equal(await classifyIntent(query), intent);
    const result = await orchestrate(query, "router", agents);
    assert.deepEqual(calls.map((call) => call.name), expected);
    assert.deepEqual(result.agentsUsed, expected);
  });
}

test("city is found mid-sentence and before punctuation", () => {
  assert.equal(extractCity(MIXED), "Pasadena");
  assert.equal(extractCity("Is now a good time to buy in San Diego?"), "San Diego");
  assert.equal(extractCity("How is the Irvine market?"), "Irvine");
  assert.equal(extractCity("What columns are in california_sold?"), null);
});

test("mixed query runs both agents in parallel and merges the replies", async () => {
  let marketStarted = false;
  const { agents } = fakeAgents({
    propertySearchAgent: async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.ok(marketStarted, "market agent should start before search finishes");
      return { response: "LISTINGS", listings: [listing] };
    },
    marketStatsAgent: async () => { marketStarted = true; return { response: "STATS" }; },
  });
  const result = await orchestrate(MIXED, "mixed", agents);
  assert.equal(result.response, "LISTINGS\n\n---\n\nSTATS");
  assert.deepEqual(result.listings, [listing]);
});

test("mixed query keeps one answer when the other agent fails", async (t) => {
  t.mock.method(console, "error", () => {});
  const { agents } = fakeAgents({ marketStatsAgent: async () => { throw new Error("db down"); } });
  const { response } = await orchestrate(MIXED, "failure", agents);
  assert.match(response, /propertySearchAgent reply/);
  assert.match(response, /market data is unavailable/);
  assert.doesNotMatch(response, /db down/);
});

test("recommend passes the user's top saved result", async () => {
  updateSession("buyer", { lastResults: [listing] });
  const { agents, calls } = fakeAgents();
  await orchestrate("Show me similar homes", "buyer", agents);
  assert.deepEqual(calls[0].args, [listing]);
});

test("email agent only returns a pending draft", async () => {
  updateSession("writer", { lastResults: [listing] });
  const result = await realAgents.emailDraftAgent("Email these homes to me@example.com", "writer");
  assert.equal(result.draft?.status, "pending_approval");
  assert.match(result.response, /not sent/);
  assert.match(result.response, /1 Main St/);
});

test("semantic search results are saved, so 'similar homes' can follow", async () => {
  const result = await realAgents.semanticSearchAgent("charming craftsman with mountain views", "describer");
  assert.match(result.response, /9 Elm St, Pasadena/);
  assert.match(result.response, /Charming craftsman/);
  const { agents, calls } = fakeAgents();
  await orchestrate("Show me similar homes", "describer", agents);
  assert.equal((calls[0].args[0] as any).L_ListingID, "42");
});

test("naming a city starts a fresh search instead of stacking old filters", async () => {
  updateSession("stuck", { city: "Pasadena", maxPrice: 900000, type: "Condominium", pool: "True", page: 1 });
  const result = await realAgents.propertySearchAgent("homes in Irvine", "stuck");
  assert.equal(result.response, "What is your budget?"); // asked before any database call
  const { getSession } = await import("../skills/property-search/scripts/session.ts");
  const session = getSession("stuck");
  assert.equal(session.city, "Irvine");
  assert.equal(session.pool, undefined);
  assert.equal(session.type, undefined);
  assert.equal(session.maxPrice, undefined);
});

test("'start over' clears saved filters but keeps the last results", async () => {
  updateSession("resetter", { city: "Pasadena", maxPrice: 900000, pool: "True", page: 2, lastResults: [listing] });
  const { agents, calls } = fakeAgents();
  const result = await orchestrate("start over", "resetter", agents);
  assert.equal(result.intent, "reset");
  assert.equal(calls.length, 0);
  const { getSession } = await import("../skills/property-search/scripts/session.ts");
  const session = getSession("resetter");
  assert.equal(session.city, undefined);
  assert.equal(session.pool, undefined);
  assert.equal(session.page, undefined);
  assert.equal(session.lastResults?.length, 1);
});
