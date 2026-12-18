/* Email with an approval gate (Week 11).
 *   draftEmail only builds a draft. approvePendingDraft is the only path that sends,
 *   and only after the user replies "approve". Credentials come from .env and are never logged.
*/

import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";
import { getSession, updateSession } from "../../property-search/scripts/session.ts";

dotenv.config({ path: path.resolve(fs.realpathSync(import.meta.dirname), "../../../.env"), quiet: true });

export interface EmailDraft { to: string; subject: string; body: string }
export type Sender = (draft: EmailDraft) => Promise<void>;

// STEP 1: Draft — never send without approval (handbook)
export async function draftEmail(to: string, subject: string, body: string) {
  return { draft: { to, subject, body }, status: "pending_approval" as const };
}

// STEP 2: Send only after explicit human confirmation (handbook)
export async function sendApprovedEmail(draft: EmailDraft): Promise<void> {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASSWORD) {
    throw new Error("Email is not set up: add EMAIL_USER and EMAIL_PASSWORD to .env");
  }
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASSWORD },
  });
  await transporter.sendMail({ from: process.env.EMAIL_USER, to: draft.to, subject: draft.subject, html: draft.body });
}

// The draft is kept on failure so the user can approve again; cleared on success so it can't be sent twice
export async function approvePendingDraft(userId: string, send: Sender = sendApprovedEmail): Promise<string> {
  const draft = getSession(userId).pendingDraft;
  if (!draft) return "There is no email waiting for approval.";
  try {
    await send(draft);
  } catch (err) {
    const reason = err instanceof Error ? err.message : "unknown error";
    console.error(`Email send failed: ${reason}`);
    return `The email was not sent (${reason}). Reply "approve" to try again or "cancel" to discard it.`;
  }
  updateSession(userId, { pendingDraft: undefined });
  return `Sent "${draft.subject}" to ${draft.to}.`;
}

export function cancelPendingDraft(userId: string): string {
  if (!getSession(userId).pendingDraft) return "There is no email waiting for approval.";
  updateSession(userId, { pendingDraft: undefined });
  return "Draft discarded. Nothing was sent.";
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Email template: a heading, the text from an agent, and where the numbers came from
export function emailTemplate(heading: string, text: string, source: string): string {
  return `<h2>${escapeHtml(heading)}</h2>\n` +
    `<pre style="font-family: inherit; font-size: 14px">${escapeHtml(text)}</pre>\n` +
    `<p style="color: #666; font-size: 12px">${escapeHtml(source)}</p>`;
}

// Weekly market report, populated from california_sold through the Week 5 market-stats skill
export function weeklyMarketReport(city: string, stats: string): string {
  return emailTemplate(`Weekly market report: ${city}`, stats, "Source: closed residential sales in california_sold (last 12 months).");
}
