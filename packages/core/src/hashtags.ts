import { BRAND } from "./settings";
import type { Category, Captions, Platform } from "./schemas";

const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "have",
  "has",
  "had",
  "was",
  "were",
  "are",
  "will",
  "its",
  "his",
  "her",
  "their",
  "over",
  "after",
  "before",
  "into",
  "about",
  "than",
  "then",
  "they",
  "them",
  "who",
  "what",
  "when",
  "where",
  "why",
  "how",
  "new",
  "says",
  "said",
  "just",
  "now",
  "out",
  "all",
  "can",
  "could",
  "would",
  "should",
  "not",
  "but",
  "you",
  "your",
]);

/** Always-fitting tags for each kind of story: broad reach, steady audience. */
const EVERGREEN: Record<Category, string[]> = {
  celebrity: ["#NaijaCelebrity", "#Naija"],
  football: ["#Football", "#NaijaFootball"],
  news: ["#NigeriaNews", "#Naija"],
  culture: ["#NaijaCulture", "#Naija"],
};

/** Words in a phrase that carry meaning (3+ letters, not filler). */
export function significantWords(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => word.length >= 3 && !STOPWORDS.has(word));
}

/** "Fury vs Joshua" -> "#FuryVsJoshua". Returns null for phrases that make a poor tag. */
export function toHashtag(phrase: string): string | null {
  const words = phrase.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length === 0 || words.length > 4) return null;
  const tag = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("");
  if (tag.length < 3 || tag.length > 30 || /^\d+$/.test(tag)) return null;
  return `#${tag}`;
}

export interface HashtagInput {
  title: string;
  hook: string;
  category: Category;
  /** Tags the writer suggested. */
  scriptTags: string[];
  /** Topics trending in Nigeria right now (Google Trends). */
  trending: string[];
}

/**
 * Picks up to `max` hashtags: the brand tag, then topics that are trending right now AND about this story,
 * then the writer's story-specific tags, then one or two broad tags for the category. Tags are
 * de-duplicated ignoring case. Platforms reward a few relevant tags over a pile of unrelated ones.
 */
export function pickHashtags(input: HashtagInput, max = 6): string[] {
  const story = new Set(significantWords(`${input.title} ${input.hook}`));
  const picked: string[] = [BRAND.hashtag];
  const seen = new Set([BRAND.hashtag.toLowerCase()]);
  const add = (tag: string | null | undefined) => {
    if (!tag || picked.length >= max) return;
    const normal = tag.startsWith("#") ? tag : `#${tag}`;
    const key = normal.toLowerCase();
    if (normal.length < 3 || /\s/.test(normal) || seen.has(key)) return;
    seen.add(key);
    picked.push(normal);
  };

  const trendingMatches = input.trending
    .map((topic) => ({ topic, overlap: significantWords(topic).filter((word) => story.has(word)).length }))
    .filter((match) => match.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, 2);
  for (const match of trendingMatches) add(toHashtag(match.topic));

  const evergreen = EVERGREEN[input.category];
  const reserved = Math.min(evergreen.length, 2);
  const room = () => max - picked.length - reserved;
  for (const tag of input.scriptTags) {
    if (room() <= 0) break;
    add(tag);
  }
  for (const tag of evergreen) add(tag);
  return picked;
}

/** The text to publish on one platform: the caption plus any hashtags it doesn't already contain. */
export function composePostText(captions: Captions, hashtags: string[], platform: Platform): string {
  const caption = captions[platform].trim();
  if (platform === "youtube") return caption;
  const have = new Set((caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((tag) => tag.toLowerCase()));
  const missing = hashtags.filter((tag) => !have.has(tag.toLowerCase()));
  return missing.length ? `${caption}\n\n${missing.join(" ")}` : caption;
}
