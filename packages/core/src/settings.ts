/**
 * Engine settings for the Golden Gist brand: brand voice, schedule and sources.
 * Settings that change the monthly bill live in costs.ts and are edited from
 * the dashboard's Settings page.
 */
export const BRAND = {
  name: "Tolugold",
  /** What viewers see on videos and posters. The creator's personal name is never shown publicly. */
  handle: "@goldengist",
  series: "Golden Gist",
  hashtag: "#GoldenGist",
  gold: "#D4AF37",
  black: "#0D0D0D",
  /** Short spoken sign-offs. One is picked per video so they don't all end the same way. */
  outros: [
    "Follow Golden Gist so you don't miss the next one.",
    "That's the gist. Follow for more.",
    "Stay informed. Follow for more updates.",
    "Share this with someone who needs to know.",
    "Tell us what you think in the comments.",
    "More updates soon. Follow Golden Gist.",
    "Your thoughts? Comments are open.",
    "Follow for the news in under a minute.",
  ],
  voice: [
    "Nigerian English with light, natural Pidgin where it fits; never forced.",
    "Sounds like a friend who just read the news, not a newsreader quoting it: never name the outlets out loud.",
    "Warm, quick, a little cheeky. Talks to the viewer like a friend sharing gist.",
    "Short sentences written for the ear. No hashtags or emojis in the spoken script.",
  ],
} as const;

/** The sign-off for one video. The same draft always gets the same line, so a re-render matches. */
export function outroFor(seed: string): string {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return BRAND.outros[hash % BRAND.outros.length]!;
}

export const SCHEDULE = {
  timezone: "Africa/Lagos",
  /** Suggested posting times (HH:mm, local). */
  postingSlots: ["12:30", "18:30", "21:00"],
  reviewReminderAfter: "3h",
} as const;

export const SOURCES = {
  /** Nigeria on X / Yahoo WOEID. */
  xWoeid: 23424908,
  /** Countries whose most-popular YouTube videos are scanned. */
  youtubeRegions: ["NG", "US", "GB"],
  /** Countries whose Google Trends are scanned. The first one is also used for hashtags. */
  googleTrendsGeos: ["NG", "US", "GB"],
  /** News feeds used for discovery and as evidence. Edit freely; broken feeds are skipped and reported. */
  feeds: [
    "https://punchng.com/feed/",
    "https://www.vanguardngr.com/feed/",
    "https://www.premiumtimesng.com/feed",
    "https://guardian.ng/feed/",
    "https://www.legit.ng/rss/all.rss",
    "https://feeds.bbci.co.uk/pidgin/rss.xml",
    "https://www.channelstv.com/feed/",
    "https://www.thecable.ng/feed",
    "https://dailytrust.com/feed/",
    "https://thenationonlineng.net/feed/",
    "https://businessday.ng/feed/",
    "https://www.pulse.ng/rss",
    "https://www.bellanaija.com/feed/",
    "https://www.completesports.com/feed/",
    "https://feeds.bbci.co.uk/news/world/africa/rss.xml",
    "https://feeds.bbci.co.uk/sport/football/rss.xml",
    "https://www.aljazeera.com/xml/rss/all.xml",
    /** Google News "Nigeria" top stories: one feed that spans hundreds of publishers. */
    "https://news.google.com/rss/headlines/section/geo/Nigeria?hl=en-NG&gl=NG&ceid=NG:en",
    // International: world news, sport and entertainment, so the channel covers what the whole world is talking about.
    "https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en",
    "https://feeds.bbci.co.uk/news/rss.xml",
    "https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml",
    "https://www.theguardian.com/world/rss",
    "https://feeds.npr.org/1001/rss.xml",
    "http://rss.cnn.com/rss/edition.rss",
    "https://www.skysports.com/rss/12040",
    "https://www.espn.com/espn/rss/soccer/news",
    "https://variety.com/feed/",
    "https://www.tmz.com/rss.xml",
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
