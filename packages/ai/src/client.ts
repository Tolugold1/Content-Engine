import Anthropic from "@anthropic-ai/sdk";
import { requireFeature } from "@content-engine/config";
import { COSTS } from "@content-engine/core";

/**
 * Model per stage, from the active cost profile (packages/core/src/settings.ts):
 * Haiku for high-volume triage and screenshots; Opus or Sonnet for research,
 * scripts and the claim check.
 */
export const MODELS = COSTS.models;

/** Web searches per research call, kept between 1 and 5. */
export const RESEARCH_SEARCHES = Math.min(5, Math.max(1, Math.round(COSTS.researchSearches)));

/** Models that support server-side refusal fallbacks. */
export const FALLBACK_MODELS: ReadonlySet<string> = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

let client: Anthropic | undefined;

export function getClaude(): Anthropic {
  client ??= new Anthropic({ apiKey: requireFeature("claude").ANTHROPIC_API_KEY, maxRetries: 3 });
  return client;
}
