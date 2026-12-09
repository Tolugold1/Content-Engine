import { domainOf } from "@content-engine/core";
import { XMLParser } from "fast-xml-parser";
import { fetchText } from "./http";

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", textNodeName: "#text" });

/** One article about a story, found by searching Google News (which indexes thousands of publishers). */
export interface NewsHit {
  /** Publisher domain, e.g. "punchng.com". */
  outlet: string;
  title: string;
  url: string;
  publishedAt?: string;
}

type Node = Record<string, unknown>;
const asArray = <T>(value: T | T[] | undefined): T[] => (value === undefined ? [] : Array.isArray(value) ? value : [value]);
const text = (value: unknown): string | undefined =>
  typeof value === "string" ? value : value && typeof value === "object" && "#text" in value ? String((value as Node)["#text"]) : undefined;

/** Parses a Google News RSS search result. Each item names its real publisher in `<source url="…">`. */
export function parseGoogleNews(xml: string): NewsHit[] {
  const doc = parser.parse(xml) as Node;
  const items = asArray(((doc.rss as Node | undefined)?.channel as Node | undefined)?.item as Node[]);
  return items.flatMap((item) => {
    const source = item.source as Node | undefined;
    const sourceUrl = source ? (source["@url"] as string | undefined) : undefined;
    const outlet = sourceUrl ? domainOf(sourceUrl) : null;
    const rawTitle = text(item.title)?.trim();
    const url = text(item.link)?.trim();
    if (!outlet || !rawTitle || !url) return [];
    // Google appends " - Publisher" to every headline.
    const publisherName = text(source);
    const title = publisherName && rawTitle.endsWith(` - ${publisherName}`) ? rawTitle.slice(0, -(publisherName.length + 3)) : rawTitle;
    const published = text(item.pubDate);
    return [
      {
        outlet,
        title,
        url,
        ...(published && !Number.isNaN(Date.parse(published)) ? { publishedAt: new Date(published).toISOString() } : {}),
      },
    ];
  });
}

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "after",
  "over",
  "about",
  "says",
  "said",
  "into",
  "have",
  "will",
  "what",
  "when",
]);

function keywords(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((word) => word.length >= 3 && !STOP_WORDS.has(word)),
  );
}

/** Keeps only articles that really are about the story: they must share most of its key words. */
export function relevantHits(hits: NewsHit[], storyTitle: string): NewsHit[] {
  const wanted = keywords(storyTitle);
  if (wanted.size === 0) return [];
  const needed = Math.min(2, wanted.size) === 1 ? 1 : Math.max(2, Math.ceil(wanted.size * 0.4));
  return hits.filter((hit) => {
    const have = keywords(hit.title);
    let shared = 0;
    for (const word of wanted) if (have.has(word)) shared += 1;
    return shared >= needed;
  });
}

/** Publishers (distinct domains) behind a set of articles. */
export function distinctOutlets(hits: Array<{ outlet: string }>): string[] {
  return [...new Set(hits.map((hit) => hit.outlet))];
}

/**
 * Looks for independent reporting on a story across publishers, free of charge. Used to decide whether
 * a story is verified before any money is spent on reactions, voice or video.
 */
export async function searchNews(storyTitle: string, options: { sinceHours?: number; max?: number } = {}): Promise<NewsHit[]> {
  const since = Date.now() - (options.sinceHours ?? 72) * 3_600_000;
  const query = `${storyTitle} when:${Math.ceil((options.sinceHours ?? 72) / 24)}d`;
  const url = `https://news.google.com/rss/search?${new URLSearchParams({ q: query, hl: "en-NG", gl: "NG", ceid: "NG:en" })}`;
  const hits = parseGoogleNews(await fetchText("Google News", url));
  return relevantHits(hits, storyTitle)
    .filter((hit) => !hit.publishedAt || Date.parse(hit.publishedAt) >= since)
    .slice(0, options.max ?? 12);
}
