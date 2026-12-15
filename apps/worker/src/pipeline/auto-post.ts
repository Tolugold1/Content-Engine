import { composePostText, errorMessage, type AutoPostPlatform, type Draft } from "@content-engine/core";
import { ConnectError, PublishError, type PublishAuth, type Publisher } from "@content-engine/publishers";

export interface AutoPostDeps {
  getDraft(id: string): Promise<Draft | null>;
  readVideo(key: string): Promise<Uint8Array>;
  /** A temporary public link to the video (Instagram fetches the file itself). */
  videoUrl(key: string): Promise<string>;
  /** A working sign-in for the platform, refreshed if needed. */
  getAuth(platform: AutoPostPlatform): Promise<PublishAuth>;
  recordPost(draftId: string, platform: AutoPostPlatform, url: string): Promise<void>;
  addTimelineEvent(draftId: string, stage: string, note: string): Promise<void>;
  /** Waits between attempts; replaced in tests. */
  sleep?: (ms: number) => Promise<void>;
}

export type AutoPostOutcome =
  | { platform: AutoPostPlatform; status: "posted"; url: string; note?: string }
  | { platform: AutoPostPlatform; status: "skipped"; reason: string }
  | { platform: AutoPostPlatform; status: "failed"; reason: string };

const ATTEMPTS = 3;

/**
 * Publishes one approved draft to one platform. Safe to run twice: a platform that already has a post
 * is skipped, and a draft that was rejected or removed in the meantime is never posted.
 */
export async function publishDraft(draftId: string, publisher: Publisher, deps: AutoPostDeps): Promise<AutoPostOutcome> {
  const { platform } = publisher;
  const draft = await deps.getDraft(draftId);
  if (!draft) return { platform, status: "skipped", reason: "Draft no longer exists" };
  if (draft.status !== "approved" && draft.status !== "posted")
    return { platform, status: "skipped", reason: `Draft is ${draft.status}, not approved` };
  if (draft.posts.some((post) => post.platform === platform)) return { platform, status: "skipped", reason: "Already posted" };
  if (!draft.media.video) return { platform, status: "skipped", reason: "Draft has no video" };

  const videoKey = draft.media.video;
  const video = await deps.readVideo(videoKey);
  // YouTube has a title (the caption) and a description (your question and the hashtags); other apps take one caption.
  const text =
    platform === "youtube"
      ? [draft.engagementQuestion, draft.hashtags.join(" ")].filter(Boolean).join("\n\n")
      : composePostText(draft.captions, draft.hashtags, platform);
  const request = { video, videoUrl: () => deps.videoUrl(videoKey), title: draft.captions.youtube || draft.title, text };
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let lastError = "Unknown error";
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      const auth = await deps.getAuth(platform);
      const result = await publisher.publish(request, auth);
      await deps.recordPost(draftId, platform, result.url);
      if (result.note) await deps.addTimelineEvent(draftId, "posted", `${publisher.label}: ${result.note}`.slice(0, 500));
      return { platform, status: "posted", url: result.url, ...(result.note ? { note: result.note } : {}) };
    } catch (error) {
      lastError = errorMessage(error);
      // A missing or refused sign-in won't fix itself by waiting.
      const retryable = error instanceof ConnectError ? false : error instanceof PublishError ? error.retryable : true;
      if (!retryable || attempt === ATTEMPTS) break;
      await sleep(attempt * 5_000);
    }
  }
  await deps.addTimelineEvent(draftId, "post_failed", `${publisher.label}: ${lastError}`.slice(0, 500));
  return { platform, status: "failed", reason: lastError };
}

/** One line per platform for the Telegram summary. */
export function summariseOutcomes(title: string, outcomes: Array<AutoPostOutcome & { label: string }>): string {
  const lines = outcomes.map((outcome) => {
    if (outcome.status === "posted") return `✅ ${outcome.label}: ${outcome.url}${outcome.note ? ` (${outcome.note})` : ""}`;
    if (outcome.status === "failed") return `⚠️ ${outcome.label} failed: ${outcome.reason}. Post it by hand from the posting kit.`;
    return `• ${outcome.label}: skipped (${outcome.reason})`;
  });
  return [`🚀 Auto-post: ${title}`, ...lines].join("\n");
}
