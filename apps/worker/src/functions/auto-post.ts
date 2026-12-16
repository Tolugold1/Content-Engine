import { nextPostingSlot, SCHEDULE, type AutoPostPlatform } from "@content-engine/core";
import { getStorage } from "@content-engine/media";
import { authFor, connectedPlatforms, getPublisher } from "@content-engine/publishers";
import { events, inngest, sendEvent } from "@content-engine/services";
import { escapeHtml } from "@content-engine/telegram";
import { activeCosts, localTime, repo, telegramOrNull } from "../context";
import { publishDraft, summariseOutcomes, type AutoPostOutcome } from "../pipeline/auto-post";

/** Platforms to post to right now: the ones switched on in Settings that also have working keys. */
async function platformsToPost(): Promise<AutoPostPlatform[]> {
  const { autoPost } = await activeCosts();
  if (!autoPost.enabled) return [];
  const connected = new Set(
    await connectedPlatforms(repo()).catch((error: unknown) => {
      console.warn("[auto-post] could not read connected accounts:", error);
      return [];
    }),
  );
  return autoPost.platforms.filter((platform) => connected.has(platform));
}

/**
 * After approval, waits for the next posting slot and publishes to every connected platform switched on in Settings.
 * Settings are read again at the slot, so switching auto-post off (or rejecting the draft) before then cancels it.
 */
export const autoPost = inngest.createFunction(
  { id: "auto-post", triggers: [events.draftReviewed], retries: 1 },
  async ({ event, step }) => {
    if (event.data.decision !== "approved") return { skipped: "Not approved" };
    const { draftId } = event.data;

    const plan = await step.run("plan", async () => {
      const platforms = await platformsToPost();
      if (platforms.length === 0) return null;
      const slot = nextPostingSlot(SCHEDULE.postingSlots, SCHEDULE.timezone);
      const labels = platforms.map((platform) => getPublisher(platform)?.label ?? platform).join(", ");
      await repo().addTimelineEvent(draftId, "post_scheduled", `Auto-post to ${labels} at ${localTime(slot)}`);
      return { slot, platforms };
    });
    if (!plan) return { skipped: "Auto-post is off or no platform is connected" };

    await step.sleepUntil("wait-for-slot", plan.slot);

    const platforms = await step.run("recheck-settings", platformsToPost);
    const outcomes: Array<AutoPostOutcome & { label: string }> = [];
    for (const platform of platforms) {
      const publisher = getPublisher(platform);
      if (!publisher) continue;
      const outcome = await step.run(`post-${platform}`, () =>
        publishDraft(draftId, publisher, {
          getDraft: (id) => repo().getDraft(id),
          readVideo: (key) => getStorage().get(key),
          videoUrl: (key) => getStorage().signedUrl(key, { expiresInSeconds: 3600 }),
          getAuth: (target) => authFor(repo(), target),
          recordPost: async (id, target, url) => {
            await repo().recordPost(id, target, url, "api");
            await sendEvent("draft/posted", { draftId: id, platform: target, url });
          },
          addTimelineEvent: (id, stage, note) => repo().addTimelineEvent(id, stage, note),
        }),
      );
      outcomes.push({ ...outcome, label: publisher.label });
    }

    const bot = telegramOrNull();
    if (bot && outcomes.length > 0) {
      await step.run("tell-me", async () => {
        const draft = await repo().getDraft(draftId);
        await bot.client.sendMessage(bot.chatId, escapeHtml(summariseOutcomes(draft?.title ?? "Video", outcomes)));
      });
    }
    return { outcomes };
  },
);
