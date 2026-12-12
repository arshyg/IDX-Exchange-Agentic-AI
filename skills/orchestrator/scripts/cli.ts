/* The command the OpenClaw skill runs. --trace also prints the routing decision. */

import { closePool } from "../../property-search/scripts/db.ts";
import { orchestrate } from "./orchestrate.ts";

const args = process.argv.slice(2);
let userId = "", trace = false;
const words: string[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--user")       userId = args[++i] ?? "";
  else if (args[i] === "--trace") trace = true;
  else words.push(args[i]);
}

const message = words.join(" ").trim();
if (!userId || !message) {
  console.error("Usage: tsx cli.ts --user <id> '<message>' [--trace]");
  process.exit(1);
}

try {
  const result = await orchestrate(message, userId);
  if (trace) console.log(`[intent: ${result.intent} | agents: ${result.agentsUsed.join(" + ") || "none"}]\n`);
  console.log(result.response);
} finally {
  await closePool();
}
