import type { TriagedStory } from "@content-engine/ai";
import { domainOf, isScanDue, SCHEDULE, type CostSettings, type EventPayloads, type RawItem } from "@content-engine/core";

/**
 * The scout wakes every hour; this decides whether to scan. "Scan now" always
 * runs. Scheduled runs respect Pause and the scan hours from Settings, and a
 * skipped run makes no paid calls.
 */
export function scanDecision(trigger: "schedule" | "manual", costs: CostSettings, now: Date): { scan: boolean; reason: string } {
  if (trigger === "manual") return { scan: true, reason: "Requested from the dashboard" };
  if (costs.paused) return { scan: false, reason: "Paused in Settings" };
  if (!isScanDue(costs.scan, now, SCHEDULE.timezone)) return { scan: false, reason: "Not a scan hour in Settings" };
  return { scan: true, reason: "Scheduled scan" };
}

/** Picks the stories worth a draft: new, above the score threshold, within today's remaining quota. */
export function selectStories(stories: TriagedStory[], remaining: number, minScore: number): TriagedStory[] {
  if (remaining <= 0) return [];
  return stories
    .filter((story) => !story.alreadyCovered && story.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, remaining);
}

/**
 * One sentence for the Activity panel saying what the scan found and, when nothing started, exactly why:
 * no stories, all already covered, or the best score below the minimum from Settings.
 */
export function scanSummary(itemCount: number, stories: TriagedStory[], selected: TriagedStory[], minScore: number): string {
  if (selected.length > 0) return `Found ${itemCount} items, started ${selected.length} video${selected.length === 1 ? "" : "s"}`;
  if (stories.length === 0) return `Found ${itemCount} items but none made a real story.`;
  const fresh = stories.filter((story) => !story.alreadyCovered).sort((a, b) => b.score - a.score);
  if (fresh.length === 0)
    return `Found ${itemCount} items and ${stories.length} stories, but all were already covered in the last 48 hours.`;
  const top = fresh
    .slice(0, 3)
    .map((story) => `${story.title} (${story.score.toFixed(1)})`)
    .join("; ");
  return `Found ${itemCount} items and ${fresh.length} new stor${fresh.length === 1 ? "y" : "ies"}, but none scored ${minScore} or more. Best: ${top}. Lower the minimum score in Settings to make videos from these.`;
}

/** Builds the story/selected payload, carrying the scout's news items forward as evidence. */
export function toSelectedEvent(story: TriagedStory, items: RawItem[]): EventPayloads["story/selected"] {
  const related = story.itemIndexes.map((index) => items[index]).filter((item): item is RawItem => Boolean(item));
  return {
    title: story.title,
    sources: [...new Set(related.map((item) => item.source))],
    summary: story.summary,
    searchQuery: story.searchQuery,
    category: story.category,
    isSerious: story.isSerious,
    score: story.score,
    relatedNews: related
      .filter((item) => item.kind === "news" && item.url)
      .slice(0, 8)
      .map((item) => ({
        url: item.url!,
        title: item.title,
        outlet: domainOf(item.url!) ?? item.source,
        ...(item.summary ? { snippet: item.summary } : {}),
      })),
  };
}
