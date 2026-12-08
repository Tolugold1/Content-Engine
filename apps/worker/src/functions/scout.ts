import { triageItems } from "@content-engine/ai";
import { SCHEDULE, startOfLocalDay } from "@content-engine/core";
import { events, inngest } from "@content-engine/services";
import { collectTrends } from "@content-engine/sources";
import { cron } from "inngest";
import { activeCosts, aiContext, recordUsage, repo } from "../context";
import { scanDecision, selectStories, toSelectedEvent } from "../pipeline/select";

/**
 * Trend scout: wakes every hour (or on "Scan now"), checks the dashboard
 * settings, pulls the switched-on sources, clusters and scores them, and hands
 * the best new stories to the draft producer.
 */
export const trendScout = inngest.createFunction(
  {
    id: "trend-scout",
    triggers: [cron(`TZ=${SCHEDULE.timezone} 5 * * * *`), events.scoutRequested],
    concurrency: 1,
    retries: 2,
  },
  async ({ event, step }) => {
    const costs = await step.run("load-settings", () => activeCosts());
    const decision = scanDecision(event.name === "scout/requested" ? "manual" : "schedule", costs, new Date(event.ts ?? Date.now()));
    if (!decision.scan) return { skipped: decision.reason };

    const collected = await step.run("collect-sources", () => collectTrends(costs.sources));

    await step.run("record-source-health", async () => {
      await repo().recordSourceHealth(collected.health);
      for (const usage of collected.usage) await recordUsage(null, usage);
    });

    const remaining = await step.run("check-daily-quota", async () => {
      const made = await repo().countDraftsSince(startOfLocalDay(SCHEDULE.timezone));
      return costs.videosPerDay - made;
    });
    if (remaining <= 0) return { selected: 0, reason: "Daily quota reached" };
    if (collected.items.length === 0) return { selected: 0, reason: "No items from sources" };

    const stories = await step.run("triage-stories", async () => {
      const recent = await repo().recentTrendTitles(new Date(Date.now() - 48 * 3_600_000).toISOString());
      return triageItems(aiContext(null, costs), collected.items, recent);
    });

    const selected = selectStories(stories, remaining, costs.minScore);
    if (selected.length > 0) {
      await step.sendEvent(
        "select-stories",
        selected.map((story) => ({ name: "story/selected" as const, data: toSelectedEvent(story, collected.items) })),
      );
    }
    return { items: collected.items.length, candidates: stories.length, selected: selected.map((story) => story.title) };
  },
);
