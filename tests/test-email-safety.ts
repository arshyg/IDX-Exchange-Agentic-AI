// Week 11 safety guardrail tests. No database, API key or Gmail account needed:
// a fake sender records what would have been sent.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { EmailDraft } from "../skills/orchestrator/scripts/email.ts";

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "email-"));
process.env.SESSIONS_DIR = folder; // must be set before session.ts loads
const { orchestrate } = await import("../skills/orchestrator/scripts/orchestrate.ts");
const { sendApprovedEmail, weeklyMarketReport } = await import("../skills/orchestrator/scripts/email.ts");
const { getSession, updateSession } = await import("../skills/property-search/scripts/session.ts");
const { clampLimit, MAX_ROWS } = await import("../skills/property-search/scripts/search.ts");
after(() => fs.rmSync(folder, { recursive: true }));

const listing = { L_Address: "1 Main St", L_City: "Irvine", price: 900000 } as any;

function fakeSender() {
  const sent: EmailDraft[] = [];
  return { sent, send: async (draft: EmailDraft) => { sent.push(draft); } };
}

// A user who searched, then asked for an email with the results
async function userWithDraft(userId: string, send: (d: EmailDraft) => Promise<void>) {
  updateSession(userId, { lastResults: [listing] });
  return orchestrate("Email these homes to jane@example.com", userId, undefined, send);
}

test("a draft never sends anything", async () => {
  const { sent, send } = fakeSender();
  const result = await userWithDraft("u-draft", send);
  assert.equal(sent.length, 0);
  assert.match(result.response, /pending approval, not sent/);
  assert.match(result.response, /Reply "approve"/);
  assert.equal(getSession("u-draft").pendingDraft?.to, "jane@example.com");
});

test("approve sends the draft exactly once", async () => {
  const { sent, send } = fakeSender();
  await userWithDraft("u-approve", send);
  const reply = await orchestrate("approve", "u-approve", undefined, send);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "jane@example.com");
  assert.equal(sent[0].subject, "Homes in Irvine");
  assert.match(reply.response, /Sent "Homes in Irvine" to jane@example.com/);

  const again = await orchestrate("approve", "u-approve", undefined, send);
  assert.equal(sent.length, 1, "the same draft must not be sent twice");
  assert.match(again.response, /no email waiting/);
});

test("cancel discards the draft and sends nothing", async () => {
  const { sent, send } = fakeSender();
  await userWithDraft("u-cancel", send);
  const reply = await orchestrate("cancel", "u-cancel", undefined, send);
  assert.match(reply.response, /Nothing was sent/);
  await orchestrate("approve", "u-cancel", undefined, send);
  assert.equal(sent.length, 0);
});

test("approve with no draft sends nothing", async () => {
  const { sent, send } = fakeSender();
  const reply = await orchestrate("approve", "u-nothing", undefined, send);
  assert.equal(sent.length, 0);
  assert.match(reply.response, /no email waiting/);
});

test("'approve' inside a longer message is not an approval", async () => {
  const { sent, send } = fakeSender();
  await userWithDraft("u-sentence", send);
  await orchestrate("I approve of this area, send it later", "u-sentence", undefined, send);
  assert.equal(sent.length, 0);
  assert.ok(getSession("u-sentence").pendingDraft, "draft still waiting");
});

test("no recipient address means no draft", async () => {
  const { send } = fakeSender();
  updateSession("u-noaddr", { lastResults: [listing] });
  const result = await orchestrate("Email me these homes", "u-noaddr", undefined, send);
  assert.match(result.response, /Who should I send it to/);
  assert.equal(getSession("u-noaddr").pendingDraft, undefined);
});

test("credentials never appear in replies or logs, even when sending fails", async (t) => {
  const logged: string[] = [];
  for (const method of ["log", "error", "warn", "info"] as const) {
    t.mock.method(console, method, (...args: unknown[]) => { logged.push(args.map(String).join(" ")); });
  }
  const saved = { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASSWORD };
  process.env.EMAIL_USER = "agent@example.com";
  process.env.EMAIL_PASSWORD = "secret-app-password";
  try {
    const failing = async () => { throw new Error("Invalid login"); };
    await userWithDraft("u-secret", failing);
    const reply = await orchestrate("approve", "u-secret", undefined, failing);
    assert.match(reply.response, /not sent/);
    assert.ok(getSession("u-secret").pendingDraft, "draft kept so the user can retry");
    for (const text of [reply.response, ...logged]) assert.doesNotMatch(text, /secret-app-password/);
  } finally {
    process.env.EMAIL_USER = saved.user;
    process.env.EMAIL_PASSWORD = saved.pass;
    if (saved.user === undefined) delete process.env.EMAIL_USER;
    if (saved.pass === undefined) delete process.env.EMAIL_PASSWORD;
  }
});

test("sending refuses to run without credentials in .env", async () => {
  const saved = { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASSWORD };
  delete process.env.EMAIL_USER;
  delete process.env.EMAIL_PASSWORD;
  try {
    await assert.rejects(sendApprovedEmail({ to: "a@b.com", subject: "s", body: "b" }), /not set up/);
  } finally {
    if (saved.user !== undefined) process.env.EMAIL_USER = saved.user;
    if (saved.pass !== undefined) process.env.EMAIL_PASSWORD = saved.pass;
  }
});

test("export and bulk-download requests are refused without calling any agent", async () => {
  const { send } = fakeSender();
  const called: string[] = [];
  const spy = new Proxy({}, { get: (_t, name) => async () => { called.push(String(name)); return { response: "" }; } }) as any;
  for (const query of [
    "Export all listings to a CSV",
    "download the entire database",
    "give me all the listings in California",
    "bulk download sold homes in Irvine",
    "put Irvine homes in a spreadsheet",
  ]) {
    const result = await orchestrate(query, "u-export", spy, send);
    assert.equal(result.intent, "refused", query);
    assert.match(result.response, /can't export or bulk-download/);
  }
  assert.deepEqual(called, []);
});

test("normal searches are not mistaken for exports", async () => {
  const { send } = fakeSender();
  const fake = new Proxy({}, { get: () => async () => ({ response: "ok" }) }) as any;
  for (const query of [
    "Show me 3-bedroom condos in Irvine under $1.5M",
    "show me all homes in Irvine under 1m",
    "Find me affordable homes in Pasadena and tell me whether prices are rising.",
    "Show me similar homes",
    "show more",
  ]) {
    const result = await orchestrate(query, "u-normal", fake, send);
    assert.notEqual(result.intent, "refused", query);
  }
});

test("queries return at most 50 rows", () => {
  assert.equal(MAX_ROWS, 50);
  assert.equal(clampLimit(10_000), 50);
  assert.equal(clampLimit(5), 5);
});

test("weekly market report template is filled with the california_sold numbers", () => {
  const html = weeklyMarketReport("Irvine", "Irvine market (last 12 months, residential)\nMedian price: $1,250,000");
  assert.match(html, /<h2>Weekly market report: Irvine<\/h2>/);
  assert.match(html, /Median price: \$1,250,000/);
  assert.match(html, /california_sold/);
});
