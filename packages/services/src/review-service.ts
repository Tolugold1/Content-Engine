import {
  retryBlocker,
  ReviewRuleError,
  type Draft,
  type DraftStatus,
  type Scene,
  type Platform,
  type ReviewChannel,
  type ReviewInput,
} from "@content-engine/core";
import { DraftNotFoundError, getRepository, type Repository } from "@content-engine/db";
import { sendEvent } from "./inngest";

/**
 * Review actions shared by the dashboard, the REST API and the Telegram bot.
 * Each one is a single atomic repository write followed by one event, so the
 * pipeline and the other channel always hear about it.
 */
/** Every status a draft can be deleted from. A video mid-render must be stopped first (Activity → Stop). */
export const DELETABLE_STATUSES = ["failed", "rejected", "pending_review", "approved", "posted"] as const satisfies readonly DraftStatus[];

export interface ReviewServiceOptions {
  /** Removes a deleted draft's files from storage. Failures are logged, never shown: the draft is already gone. */
  removeMedia?: (draftId: string) => Promise<unknown>;
}

export function createReviewService(repo: Repository = getRepository(), options: ReviewServiceOptions = {}) {
  async function removeMedia(draftId: string): Promise<void> {
    try {
      await options.removeMedia?.(draftId);
    } catch (error) {
      console.warn(`[review] could not remove the files of draft ${draftId}:`, error);
    }
  }

  /** Footage can be changed only before a decision, or after a failed render. */
  async function editableDraft(draftId: string): Promise<Draft> {
    const draft = await repo.getDraft(draftId);
    if (!draft) throw new DraftNotFoundError(draftId);
    if (draft.status !== "pending_review" && draft.status !== "failed") {
      throw new ReviewRuleError("Footage can only be changed while the video is waiting for review or after it failed.");
    }
    return draft;
  }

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

    /**
     * Deletes a draft with its claims, timeline and files. Any status except mid-render: posts already on
     * YouTube, Instagram or TikTok stay there, and a scheduled auto-post finds nothing and skips.
     */
    async deleteDraft(draftId: string): Promise<void> {
      const draft = await repo.getDraftMedia(draftId);
      if (!draft) throw new DraftNotFoundError(draftId);
      if (!(await repo.deleteDraft(draft.id, DELETABLE_STATUSES))) {
        throw new ReviewRuleError("This video is still rendering. Stop it in Activity first, then delete it.");
      }
      await removeMedia(draft.id);
    },

    /** Deletes every failed draft; returns how many. */
    async discardFailedDrafts(): Promise<number> {
      let count = 0;
      for (const draft of await repo.listDrafts({ status: "failed", limit: 200, summary: true })) {
        if (await repo.deleteDraft(draft.id, ["failed"])) {
          count += 1;
          await removeMedia(draft.id);
        }
      }
      return count;
    },

    /** Stores an uploaded photo or clip (via `store`) and attaches it to a scene of a draft that has not been reviewed yet. */
    async attachUpload(draftId: string, sceneIndex: number, store: () => Promise<NonNullable<Scene["upload"]>>): Promise<Draft> {
      const draft = await editableDraft(draftId);
      if (!draft.scenes.some((scene) => scene.index === sceneIndex)) throw new ReviewRuleError("That scene does not exist.");
      const upload = await store(); // only store the file once we know it can be used
      await repo.setScenes(
        draftId,
        draft.scenes.map((scene) => (scene.index === sceneIndex ? { ...scene, upload } : scene)),
      );
      return (await repo.getDraft(draftId)) as Draft;
    },

    async removeUpload(draftId: string, sceneIndex: number): Promise<Draft> {
      const draft = await editableDraft(draftId);
      await repo.setScenes(
        draftId,
        draft.scenes.map((scene) => {
          if (scene.index !== sceneIndex) return scene;
          const { upload: _removed, ...rest } = scene;
          return rest;
        }),
      );
      return (await repo.getDraft(draftId)) as Draft;
    },

    /**
     * Renders the video again (new voice, same script) so uploaded footage shows up. Allowed while the draft
     * is waiting for review or failed in render; one guarded write, so a double click starts one run.
     */
    async rerenderDraft(draftId: string): Promise<Draft> {
      const draft = await editableDraft(draftId);
      if (draft.status === "failed") {
        const blocker = retryBlocker(draft);
        if (blocker) throw new ReviewRuleError(blocker);
      }
      const rendering = await repo.transitionDraft(draftId, {
        from: ["pending_review", "failed"],
        to: "rendering",
        stage: "retried",
        note: "Re-rendering with updated footage",
      });
      try {
        await sendEvent("draft/retry-requested", { draftId });
      } catch (error) {
        await repo.transitionDraft(draftId, {
          from: ["rendering"],
          to: "failed",
          stage: "failed",
          note: "Could not start the re-render. Try again.",
        });
        throw error;
      }
      return rendering;
    },

    async requestScan(requestedBy: "dashboard" | "cli"): Promise<void> {
      await sendEvent("scout/requested", { requestedBy });
    },
  };
}

export type ReviewService = ReturnType<typeof createReviewService>;
