import { env } from "@content-engine/config";
import { domainOf, type EventPayloads } from "@content-engine/core";
import { distinctOutlets, searchNews, type NewsHit } from "@content-engine/sources";

type Story = EventPayloads["story/selected"];

export interface Verification {
  verified: boolean;
  /** Distinct publishers that report the story. */
  outlets: string[];
  required: number;
  /** Extra articles found by searching, kept as evidence. */
  hits: NewsHit[];
}

/** Scheduled facts (fixtures) come from an official feed, not from reporters, so they need no corroboration. */
const isOfficialData = (story: Story) => story.sources.includes("Fixtures feed");

/**
 * Decides whether a story is reported by enough independent publishers to be worth a video. Runs before any
 * paid step (reactions, research, voice, render), so an X-only rumour costs nothing.
 */
export async function verifyStory(story: Story): Promise<Verification> {
  const required = env().MIN_VERIFIED_OUTLETS;
  const hits = await searchNews(story.title);
  const known = story.relatedNews.map((item) => domainOf(item.url) ?? item.outlet);
  const outlets = [...new Set([...known, ...distinctOutlets(hits)])];
  return { verified: isOfficialData(story) || outlets.length >= required, outlets, required, hits };
}

/** One sentence for the Activity panel. */
export function verificationNote(verification: Verification): string {
  const { outlets, required } = verification;
  const found =
    outlets.length === 0
      ? "no news outlet reports this"
      : `only ${outlets.length} outlet${outlets.length === 1 ? "" : "s"} report${outlets.length === 1 ? "s" : ""} this (${outlets.slice(0, 3).join(", ")})`;
  return `Skipped, not verified: ${found}; ${required} are needed. Nothing was spent on voice or video.`;
}
