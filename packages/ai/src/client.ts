import Anthropic from "@anthropic-ai/sdk";
import { requireFeature } from "@content-engine/config";

/** Models that support server-side refusal fallbacks. */
export const FALLBACK_MODELS: ReadonlySet<string> = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

let client: Anthropic | undefined;

export function getClaude(): Anthropic {
  client ??= new Anthropic({ apiKey: requireFeature("claude").ANTHROPIC_API_KEY, maxRetries: 3 });
  return client;
}
