/* Decides which agent(s) a message needs (Week 9).
 *   Keyword rules, so routing is free, instant and testable without an API key.
 *   "email" is added to the handbook's intents so the fifth agent can be reached.
*/

import { parsePropertyQuery } from "../../property-search/scripts/parsePropertyQuery.ts";

export type Intent = "search" | "describe" | "market" | "recommend" | "knowledge" | "email" | "mixed" | "unknown";

const EMAIL     = /\be-?mail\b|\bdraft\b/i;
const RECOMMEND = /\bsimilar\b|\bcomparable\b|\brecommend|\blike (this|that|the first)\b/i;
const KNOWLEDGE = /\bwhat does\b.*\bmean\b|\bdefine\b|\bdefinition\b|\bexplain\b|\bwhat(?: is|'s) an? |\b(what|which) (columns|fields)\b/i;
// Style and feel words that structured filters can't capture, so they go to semantic search
const DESCRIBE  = /\b(charming|cozy|craftsman|spanish|victorian|mid-century|modern|rustic|farmhouse|quiet|walkable|renovated|remodeled|natural light|open (?:floor )?plan|vaulted|historic|character|(?:ocean|mountain|city|canyon) views?|big (?:back)?yard|garden)\b/i;
const MARKET    = /\bmarket\b|\btrends?\b|\bprices? (?:are |is )?(?:rising|falling|going|increasing|dropping)|\bgood time to buy\b|\b(average|median)\b|\bprice per\b|\blist-to-close\b/i;
const FIND_HOMES = /\b(find|show|search|looking for|want|need)\b.*\b(homes|houses|condos?|town(?:home|house)s?|listings|properties|land|an? (?:\w+ )?(?:home|house)|\d+[\s-]*bed\w*)\b/i;
const SEARCH    = /\b(homes|houses|condos?|town(?:home|house)s?|listings|properties)\b|\b(show|see) more\b|^more\b/i;

// parsePropertyQuery only finds a city at the end of a message or before under/with/at.
// This also stops at punctuation and joining words: "homes in Pasadena and tell me ..."
export function extractCity(query: string): string | null {
  const match =
    query.match(/\bin (?:the )?([a-z][a-z\s]*?)(?=\s+(?:under|with|at|and|or|but|that|right|now|below|for|market)\b|\s*[?.!,;]|\s*$)/i) ??
    query.match(/\b([A-Z][a-z]+(?: [A-Z][a-z]+)*) (?:housing |real estate )?market\b/);
  return match?.[1].trim() || null;
}

export async function parseFilters(query: string) {
  return { ...(await parsePropertyQuery(query)), city: extractCity(query) };
}

export async function classifyIntent(query: string): Promise<Intent> {
  const filters = await parseFilters(query);
  const hasFilter = Object.values(filters).some((value) => value !== null);
  const asksMarket = MARKET.test(query);

  if (EMAIL.test(query)) return "email";
  if (RECOMMEND.test(query) && !filters.city) return "recommend";
  if (KNOWLEDGE.test(query) && !filters.city) return "knowledge";
  if (DESCRIBE.test(query) && !filters.maxPrice && !filters.beds && !filters.baths && !filters.sqft) return "describe";
  if (asksMarket && (FIND_HOMES.test(query) || filters.maxPrice)) return "mixed";
  if (asksMarket) return "market";
  if (hasFilter || SEARCH.test(query)) return "search";
  return "unknown";
}
