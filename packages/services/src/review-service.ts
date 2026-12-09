import { retryBlocker, ReviewRuleError, type Draft, type Platform, type ReviewChannel, type ReviewInput } from "@content-engine/core";
import { DraftNotFoundError, getRepository, type Repository } from "@content-engine/db";
import { sendEvent } from "./inngest";

/**
 * Review actions shared by the dashboard, the REST API and the Telegram bot.
 * Each one is a single atomic repository write followed by one event, so the
 * pipeline and the other channel always hear about it.
 */
export function createReviewService(repo: Repository = getRepository()) {
  return {
    async review(draftId: string, input: ReviewInput): Promise<Draft> {
      const draft = await repo.reviewDraft(draftId, input);
      await sendEvent("draft/reviewed", { draftId, decision: input.decision, channel: input.channel });
      return draft;
    },

    async editCaption(draftId: string, platform: Platform, text: string, channel: ReviewChannel): Promise<Draft> {
      const draft = await repo.editCaption(draftId, platform, text, channel);
      await sendEvent("draft/caption-edited", { draftId, platform, channel });
      return draft;
    },

    async recordPost(draftId: string, platform: Platform, url: string): Promise<Draft> {
      const draft = await repo.recordPost(draftId, platform, url, "manual");
      const post = draft.posts.find((item) => item.platform === platform);
      await sendEvent("draft/posted", { draftId, platform, url: post?.url ?? url });
      return draft;
    },

    /**
     * Retries a draft that failed in voice or render. The failed -> rendering move is one guarded
     * write, so a double click retries once; if the event can't be sent the draft goes back to failed.
     */
    async retryDraft(draftId: string): Promise<Draft> {
      const draft = await repo.getDraft(draftId);
      if (!draft) throw new DraftNotFoundError(draftId);
      const blocker = retryBlocker(draft);
      if (blocker) throw new ReviewRuleError(blocker);
      const rendering = await repo.transitionDraft(draftId, {
        from: ["failed"],
        to: "rendering",
        stage: "retried",
        note: "Retry requested",
      });
      try {
        await sendEvent("draft/retry-requested", { draftId });
      } catch (error) {
        await repo.transitionDraft(draftId, {
          from: ["rendering"],
          to: "failed",
          stage: "failed",
          note: "Could not start the retry. Try again.",
        });
        throw error;
      }
      return rendering;
    },

    /** Deletes a failed draft (and its claims, events and job links). Only failed drafts can be discarded. */
    async discardDraft(draftId: string): Promise<void> {
      if (await repo.deleteFailedDraft(draftId)) return;
      if (!(await repo.getDraft(draftId))) throw new DraftNotFoundError(draftId);
      throw new ReviewRuleError("Only failed drafts can be discarded.");
    },

    /** Deletes every failed draft; returns how many. */
    async discardFailedDrafts(): Promise<number> {
      let count = 0;
      for (const draft of await repo.listDrafts({ status: "failed", limit: 200 })) {
        if (await repo.deleteFailedDraft(draft.id)) count += 1;
      }
      return count;
    },

    async requestScan(requestedBy: "dashboard" | "cli"): Promise<void> {
      await sendEvent("scout/requested", { requestedBy });
    },
  };
}

export type ReviewService = ReturnType<typeof createReviewService>;
