import { autoPost } from "./auto-post";
import { readScreenshot, trackMetrics } from "./metrics";
import { produceDraft } from "./produce";
import { retryDraft } from "./retry";
import { notifyDraftReady, postingReminderFn, reviewReminderFn, syncReviewDecision } from "./review";
import { trendScout } from "./scout";

export const functions = [
  trendScout,
  produceDraft,
  retryDraft,
  notifyDraftReady,
  syncReviewDecision,
  reviewReminderFn,
  postingReminderFn,
  autoPost,
  trackMetrics,
  readScreenshot,
];
