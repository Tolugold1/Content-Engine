import { SOURCES } from "@content-engine/core";
import { parseGoogleTrends } from "./feeds";
import { fetchText } from "./http";

/**
 * What Nigeria is searching for right now (Google Trends, free). Used to pick hashtags that are
 * both trending and about the story. Never throws: with no trends, hashtags fall back to the story's own tags.
 */
export async function fetchTrendingTopics(): Promise<string[]> {
  try {
    const xml = await fetchText("Google Trends", `https://trends.google.com/trending/rss?geo=${SOURCES.googleTrendsGeos[0]}`, {}, 8_000);
    return parseGoogleTrends(xml, SOURCES.googleTrendsGeos[0])
      .map((item) => item.title)
      .slice(0, 40);
  } catch {
    return [];
  }
}
