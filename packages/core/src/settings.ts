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
