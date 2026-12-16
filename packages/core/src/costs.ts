import { z } from "zod";
import { MODEL_PRICES, UNIT_PRICES } from "./pricing";

/**
 * Everything that changes the monthly bill. Edited on the dashboard's Settings
 * page and stored in the database; the worker reads it at the start of every run.
 */

export const CLAUDE_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"] as const;
const Model = z.enum(CLAUDE_MODELS);

/** Platforms the app can publish to by itself. */
export const AUTO_POST_PLATFORMS = ["youtube", "instagram", "tiktok"] as const;
export type AutoPostPlatform = (typeof AUTO_POST_PLATFORMS)[number];

export const SOURCE_KEYS = ["xTrends", "googleTrends", "youtube", "newsFeeds", "fixtures"] as const;
export type SourceKey = (typeof SOURCE_KEYS)[number];

export const CostSettingsSchema = z
  .object({
    /** Stops scheduled scans entirely ("Scan now" still works). */
    paused: z.boolean(),
    /** Most videos made per day. The biggest lever. 0 makes no videos. */
    videosPerDay: z.number().int().min(0).max(10),
    /** Scans between these local hours, this many hours apart. */
    scan: z.object({
      firstHour: z.number().int().min(0).max(23),
      lastHour: z.number().int().min(0).max(23),
      everyHours: z.number().int().min(1).max(12),
    }),
    /** Minimum first-pass virality score (1-10) for a story to become a video. */
    minScore: z.number().min(1).max(10),
    /** X posts read per story for reactions ($0.005 each). 0 turns reactions off. */
    xReactionsPerStory: z.number().int().min(0).max(100),
    sources: z.object({
      xTrends: z.boolean(),
      googleTrends: z.boolean(),
      youtube: z.boolean(),
      newsFeeds: z.boolean(),
      fixtures: z.boolean(),
    }),
    models: z.object({ triage: Model, research: Model, writer: Model, judge: Model, vision: Model }),
    /** Web searches per story during research ($0.01 each plus the tokens they return). */
    researchSearches: z.number().int().min(1).max(5),
    /** Hours after posting when performance is checked. */
    metricsCheckpointHours: z.array(z.number().min(0.05).max(336)).min(1).max(4),
    /** Posts approved videos by itself at the next posting slot. Off by default; turning it on is deliberate. */
    autoPost: z
      .object({
        enabled: z.boolean(),
        platforms: z.array(z.enum(AUTO_POST_PLATFORMS)).max(AUTO_POST_PLATFORMS.length),
      })
      .default({ enabled: false, platforms: [] }),
  })
  .refine((value) => value.scan.firstHour <= value.scan.lastHour, {
    message: "The first scan hour must be before the last one.",
    path: ["scan", "lastHour"],
  });

export type CostSettings = z.infer<typeof CostSettingsSchema>;
export type CostProfileName = "standard" | "lean";

/** What the database keeps: the settings, which preset they match, and when they were saved. */
export interface StoredSettings {
  profile: CostProfileName | "custom";
  costs: CostSettings;
  updatedAt: string;
}

export const COST_PROFILES: Record<CostProfileName, CostSettings> = {
  /** ~$75-90/month: 3 videos a day, hourly scans, Opus for writing and checking. */
  standard: {
    paused: false,
    videosPerDay: 3,
    scan: { firstHour: 7, lastHour: 23, everyHours: 1 },
    minScore: 7,
    xReactionsPerStory: 30,
    sources: { xTrends: true, googleTrends: true, youtube: true, newsFeeds: true, fixtures: true },
    models: {
      triage: "claude-haiku-5-5",
      research: "claude-opus-5-5",
      writer: "claude-opus-5-5",
      judge: "claude-opus-5-5",
      vision: "claude-haiku-5-5",
    },
    researchSearches: 3,
    metricsCheckpointHours: [24, 72],
    autoPost: { enabled: false, platforms: [] },
  },
  /** ~$23-27/month: 1 video a day, scans every 3 hours, Sonnet for writing and checking. */
  lean: {
    paused: false,
    videosPerDay: 1,
    scan: { firstHour: 7, lastHour: 22, everyHours: 3 },
    minScore: 7.5,
    xReactionsPerStory: 20,
    sources: { xTrends: true, googleTrends: true, youtube: true, newsFeeds: true, fixtures: true },
    models: {
      triage: "claude-haiku-5-5",
      research: "claude-sonnet-5-5",
      writer: "claude-sonnet-5-5",
      judge: "claude-sonnet-5-5",
      vision: "claude-haiku-5-5",
    },
    researchSearches: 2,
    metricsCheckpointHours: [24],
    autoPost: { enabled: false, platforms: [] },
  },
};

/** "lean" when COST_PROFILE says so (any case), otherwise "standard". */
export function resolveCostProfile(value: string | undefined): CostProfileName {
  return value?.trim().toLowerCase() === "lean" ? "lean" : "standard";
}

/** Used until you save settings on the dashboard: the profile named by COST_PROFILE in .env. */
export function defaultCosts(): CostSettings {
  return structuredClone(COST_PROFILES[resolveCostProfile(globalThis.process?.env?.COST_PROFILE)]);
}

/** "standard" or "lean" when the settings match a preset (paused or not), otherwise "custom". */
export function matchProfile(costs: CostSettings): CostProfileName | "custom" {
  const json = JSON.stringify({ ...costs, paused: false, autoPost: { enabled: false, platforms: [] } });
  return (Object.keys(COST_PROFILES) as CostProfileName[]).find((name) => JSON.stringify(COST_PROFILES[name]) === json) ?? "custom";
}

/** The worker wakes every hour; this decides whether that hour is a scan hour. */
export function isScanDue(scan: CostSettings["scan"], now: Date, timeZone: string): boolean {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(now));
  return hour >= scan.firstHour && hour <= scan.lastHour && (hour - scan.firstHour) % scan.everyHours === 0;
}

export function scansPerDay(scan: CostSettings["scan"]): number {
  return Math.floor((scan.lastHour - scan.firstHour) / scan.everyHours) + 1;
}

export function modelLabel(model: string): string {
  if (model.includes("opus")) return "Opus";
  if (model.includes("sonnet")) return "Sonnet";
  return "Haiku";
}

/** One-line summary for the dashboard. */
export function describeCosts(costs: CostSettings): string {
  if (costs.paused) return "Paused: no scheduled scans";
  const every = costs.scan.everyHours === 1 ? "hourly" : `every ${costs.scan.everyHours} hours`;
  const videos = `${costs.videosPerDay} video${costs.videosPerDay === 1 ? "" : "s"} a day`;
  return `${videos} · scans ${every} (${scansPerDay(costs.scan)}/day) · ${modelLabel(costs.models.writer)} writes and checks · ${costs.xReactionsPerStory} X reactions per story`;
}

/* --- Monthly estimate -------------------------------------------------------
 * Rough token counts per call, calibrated on the pipeline's prompts. The real
 * figures appear on the Insights page once the app has run for a while.
 * ------------------------------------------------------------------------- */

const DAYS = 30;
const NARRATION_CHARACTERS = 600;
const REVISION_RATE = 0.3;
/** Voice plans in order; the cheapest that covers the month is suggested. */
const VOICE_PLANS = [
  { plan: "Starter", credits: 30_000, usd: 6 },
  { plan: "Creator", credits: 121_000, usd: 22 },
] as const;
const FIXED_USD = { server: [6, 8], domain: 1 } as const;

function callCost(model: string, inputTokens: number, outputTokens: number): number {
  const price = MODEL_PRICES[model];
  return price ? (inputTokens * price.input + outputTokens * price.output) / 1_000_000 : 0;
}

export interface CostEstimate {
  claude: number;
  x: number;
  voice: { plan: string; usd: number; creditsNeeded: number };
  fixed: [number, number];
  total: [number, number];
  perVideo: number;
}

export function estimateMonthlyCost(costs: CostSettings, options: { xConfigured?: boolean } = {}): CostEstimate {
  const scans = costs.paused ? 0 : scansPerDay(costs.scan) * DAYS;
  const videos = costs.paused ? 0 : costs.videosPerDay * DAYS;
  const { models } = costs;

  const research =
    callCost(models.research, 5_000 + 5_000 * costs.researchSearches, 1_500) + costs.researchSearches * UNIT_PRICES.webSearch;
  const writer = callCost(models.writer, 7_000, 3_500);
  const judge = callCost(models.judge, 6_000, 4_000);
  const reactions = callCost(models.triage, 4_000, 1_000);
  // Picture check: ~5 scenes, each showing ~6 small previews (~300 tokens each) to the vision model.
  const pictures = callCost(models.vision, 12_500, 1_500);
  const perVideo = research + writer + judge + reactions + pictures + REVISION_RATE * (writer + judge);
  const triage = callCost(models.triage, 8_000, 2_000);
  const claude = videos * perVideo + scans * triage;

  const xEnabled = options.xConfigured ?? true;
  const x = xEnabled
    ? (costs.sources.xTrends ? scans * UNIT_PRICES.xTrendsRequest : 0) +
      videos * costs.xReactionsPerStory * UNIT_PRICES.xPostRead +
      videos * costs.metricsCheckpointHours.length * UNIT_PRICES.xPostRead
    : 0;

  const creditsNeeded = videos * NARRATION_CHARACTERS;
  const voicePlan = VOICE_PLANS.find((plan) => creditsNeeded <= plan.credits) ?? VOICE_PLANS[VOICE_PLANS.length - 1]!;
  const voice = { plan: videos === 0 ? "none needed" : voicePlan.plan, usd: videos === 0 ? 0 : voicePlan.usd, creditsNeeded };

  const fixed: [number, number] = [FIXED_USD.server[0] + FIXED_USD.domain, FIXED_USD.server[1] + FIXED_USD.domain];
  const variable = claude + x + voice.usd;
  return { claude, x, voice, fixed, total: [variable + fixed[0], variable + fixed[1]], perVideo };
}
