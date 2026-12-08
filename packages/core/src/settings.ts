/**
 * Engine settings for the Golden Gist brand. Everything you may want to tune
 * lives here: brand voice, schedule, running costs and sources.
 */
export const BRAND = {
  name: "Tolugold",
  series: "Golden Gist",
  hashtag: "#GoldenGist",
  gold: "#D4AF37",
  black: "#0D0D0D",
  outro: "That's your Golden Gist. Drop your take below.",
  voice: [
    "Nigerian English with light, natural Pidgin where it fits; never forced.",
    "Warm, quick, a little cheeky. Talks to the viewer like a friend sharing gist.",
    "Short sentences written for the ear. No hashtags or emojis in the spoken script.",
  ],
} as const;

export const SCHEDULE = {
  timezone: "Africa/Lagos",
  /** Suggested posting times (HH:mm, local). */
  postingSlots: ["12:30", "18:30", "21:00"],
  reviewReminderAfter: "3h",
} as const;

/* ----------------------------------------------------------------------------
 * Running costs: every setting that changes the monthly bill lives here.
 *
 * Pick a profile with COST_PROFILE in .env ("standard" or "lean") and restart,
 * or edit a profile's values below and redeploy. docs/COSTS.md has the numbers.
 * ------------------------------------------------------------------------- */

export type CostProfileName = "standard" | "lean";

export interface CostSettings {
  /** Most videos made per day. The biggest lever: every video costs Claude, voice and X reads. */
  videosPerDay: number;
  /** Trend scans: first and last hour (local time) and how many hours apart. */
  scan: { firstHour: number; lastHour: number; everyHours: number };
  /** Minimum first-pass virality score (1-10) for a story to become a video. Higher = fewer, stronger videos. */
  minScore: number;
  /** X posts read per story to summarise reactions ($0.005 each). 0 turns reactions off. */
  xReactionsPerStory: number;
  /** Trend sources on or off. Only X trends cost money ($0.01 per scan); the rest are free. */
  sources: { xTrends: boolean; googleTrends: boolean; youtube: boolean; newsFeeds: boolean; fixtures: boolean };
  /** Claude model per stage. Haiku is cheapest; Sonnet is about half the price of Opus. */
  models: { triage: string; research: string; writer: string; judge: string; vision: string };
  /** Web searches per story during research, 1-5 ($0.01 each plus the tokens they return). */
  researchSearches: number;
  /** Hours after posting when performance is checked (each X post lookup costs $0.005). */
  metricsCheckpointHours: number[];
}

export const COST_PROFILES: Record<CostProfileName, CostSettings> = {
  /** ~$75-90/month: 3 videos a day, hourly scans, Opus for writing and checking. */
  standard: {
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
  },
  /** ~$23-27/month: 1 video a day, scans every 3 hours, Sonnet for writing and checking. */
  lean: {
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
  },
};

/** "lean" when COST_PROFILE says so (any case), otherwise "standard". */
export function resolveCostProfile(value: string | undefined): CostProfileName {
  return value?.trim().toLowerCase() === "lean" ? "lean" : "standard";
}

export const COST_PROFILE: CostProfileName = resolveCostProfile(globalThis.process?.env?.COST_PROFILE);
export const COSTS: CostSettings = COST_PROFILES[COST_PROFILE];

/** Inngest cron for the trend scan, e.g. "TZ=Africa/Lagos 5 7-22/3 * * *" (07:05, 10:05, ... 22:05). */
export function scanCron(scan: CostSettings["scan"], timezone: string = SCHEDULE.timezone): string {
  const { firstHour, lastHour, everyHours } = scan;
  const valid =
    [firstHour, lastHour, everyHours].every(Number.isInteger) &&
    firstHour >= 0 &&
    lastHour <= 23 &&
    firstHour <= lastHour &&
    everyHours >= 1;
  if (!valid) throw new Error(`Invalid scan settings: ${JSON.stringify(scan)}`);
  const hours =
    firstHour === lastHour ? `${firstHour}` : everyHours === 1 ? `${firstHour}-${lastHour}` : `${firstHour}-${lastHour}/${everyHours}`;
  return `TZ=${timezone} 5 ${hours} * * *`;
}

/** Scans per day for a scan setting (used for cost estimates and the dashboard). */
export function scansPerDay(scan: CostSettings["scan"]): number {
  return Math.floor((scan.lastHour - scan.firstHour) / scan.everyHours) + 1;
}

/** One-line summary of what a profile does, for the dashboard and health checks. */
export function describeCosts(costs: CostSettings = COSTS): string {
  const every = costs.scan.everyHours === 1 ? "hourly" : `every ${costs.scan.everyHours} hours`;
  const writer = costs.models.writer.includes("opus") ? "Opus" : costs.models.writer.includes("sonnet") ? "Sonnet" : "Haiku";
  const videos = `${costs.videosPerDay} video${costs.videosPerDay === 1 ? "" : "s"} a day`;
  return `${videos} · scans ${every} (${scansPerDay(costs.scan)}/day) · ${writer} writes and checks · ${costs.xReactionsPerStory} X reactions per story`;
}

export const SOURCES = {
  /** Nigeria on X / Yahoo WOEID. */
  xWoeid: 23424908,
  youtubeRegion: "NG",
  googleTrendsGeo: "NG",
  /** News feeds used for discovery and as evidence. Edit freely; broken feeds are skipped and reported. */
  feeds: [
    "https://punchng.com/feed/",
    "https://www.vanguardngr.com/feed/",
    "https://www.premiumtimesng.com/feed",
    "https://guardian.ng/feed/",
    "https://www.legit.ng/rss/all.rss",
    "https://feeds.bbci.co.uk/pidgin/rss.xml",
  ],
  /** football-data.org competition codes (free tier) and teams worth a Matchday Hype video. */
  footballCompetitions: ["PL", "CL"],
  followedTeams: ["Arsenal", "Chelsea", "Manchester United", "Manchester City", "Liverpool", "Real Madrid", "Barcelona"],
} as const;

/** Quick reasons offered when rejecting, on Telegram and on the dashboard. */
export const QUICK_REJECT_REASONS = ["Only chatter, can't confirm", "Story is already old", "Tone is off", "Not for our audience"] as const;

/** Shown with every posting kit (dashboard and Telegram). */
export const POSTING_CHECKLIST = [
  "Upload the MP4 from the dashboard, not a re-download from another app (watermarks get Reels buried).",
  "Turn on each app's AI-generated content label (cloned voice).",
  "On TikTok, add a trending sound at low volume.",
] as const;
