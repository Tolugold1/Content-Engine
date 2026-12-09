import { isCaptionWithinLimit, PLATFORM_INFO } from "./platforms";
import type { Draft, Platform, Review, ReviewChannel } from "./schemas";

/**
 * Review rules shared by every channel (web dashboard and Telegram bot).
 *
 * Both channels call these pure functions against the same database row, so:
 * - the first decision wins, whichever channel it came from;
 * - the losing channel gets a ReviewConflictError it can show ("already
 *   approved on Telegram at 10:42") instead of double-posting;
 * - every edit is recorded for the feedback loop.
 */

export class ReviewConflictError extends Error {
  constructor(readonly existing: Review) {
    super(`Already ${existing.decision} via ${existing.channel} at ${existing.at}`);
    this.name = "ReviewConflictError";
  }
}

export class ReviewRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReviewRuleError";
  }
}

export interface ReviewInput {
  decision: "approved" | "rejected";
  channel: ReviewChannel;
  reason?: string;
  at?: string;
}

/** Claims that block approval until the script is fixed or the draft is rejected. */
export function blockingClaims(draft: Draft) {
  return draft.claims.filter((claim) => claim.verdict !== "supported");
}

/**
 * Why a failed draft can't be retried, or null when it can. Drafts the claim
 * check blocked are excluded: only those that failed in voice or render qualify (a missing key, a
 * network error). A draft blocked by the claim check was stopped on purpose.
 */
export function retryBlocker(draft: Draft): string | null {
  if (draft.status !== "failed") return `This draft is ${draft.status.replace("_", " ")}, not failed.`;
  const claimCheckBlocked = draft.timeline.some((event) => event.stage === "failed" && event.note?.startsWith("Claim check failed"));
  if (claimCheckBlocked || blockingClaims(draft).length > 0) {
    return "The claim check blocked this script, so it can't be retried. Run a new scan instead.";
  }
  return null;
}

export function applyReview(draft: Draft, input: ReviewInput): Draft {
  if (draft.review) throw new ReviewConflictError(draft.review);
  if (draft.status !== "pending_review") {
    throw new ReviewRuleError(`This draft is ${draft.status.replace("_", " ")}, not waiting for review.`);
  }
  if (input.decision === "approved" && blockingClaims(draft).length > 0) {
    throw new ReviewRuleError("Some claims are not supported by evidence. Fix the script or reject the draft.");
  }
  if (input.decision === "rejected" && !input.reason?.trim()) {
    throw new ReviewRuleError("Give a reason when rejecting, so the writer can learn from it.");
  }

  const at = input.at ?? new Date().toISOString();
  const review: Review = {
    decision: input.decision,
    channel: input.channel,
    at,
    ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
  };

  return {
    ...draft,
    status: input.decision,
    review,
    timeline: [
      ...draft.timeline,
      {
        stage: "reviewed",
        at,
        note: `${input.decision === "approved" ? "Approved" : "Rejected"} on ${channelLabel(input.channel)}`,
      },
    ],
  };
}

export function editCaption(draft: Draft, platform: Platform, text: string, channel: ReviewChannel, at = new Date().toISOString()): Draft {
  if (!["pending_review", "approved"].includes(draft.status)) {
    throw new ReviewRuleError("Captions can only be edited before the draft is posted.");
  }
  const next = text.trim();
  if (!next) throw new ReviewRuleError("Caption cannot be empty.");
  if (!isCaptionWithinLimit(platform, next)) {
    throw new ReviewRuleError(`${PLATFORM_INFO[platform].label} allows ${PLATFORM_INFO[platform].captionLimit} characters.`);
  }
  const before = draft.captions[platform];
  if (before === next) return draft;

  return {
    ...draft,
    captions: { ...draft.captions, [platform]: next },
    edits: [...draft.edits, { field: `caption.${platform}`, before, after: next, channel, at }],
    timeline: [
      ...draft.timeline,
      { stage: "caption_edited", at, note: `${PLATFORM_INFO[platform].label} caption edited on ${channelLabel(channel)}` },
    ],
  };
}

export function markPosted(
  draft: Draft,
  platform: Platform,
  url: string,
  at = new Date().toISOString(),
  via: "manual" | "api" = "manual",
): Draft {
  if (!["approved", "posted"].includes(draft.status)) {
    throw new ReviewRuleError("Approve the draft before marking it as posted.");
  }
  const normalised = normalisePostUrl(url);
  const posts = [...draft.posts.filter((post) => post.platform !== platform), { platform, url: normalised, postedAt: at, via }];

  return {
    ...draft,
    status: "posted",
    posts,
    timeline: [...draft.timeline, { stage: "posted", at, note: `Posted on ${PLATFORM_INFO[platform].label}` }],
  };
}

/** Share of reviewed drafts approved with no caption edits: the headline quality metric. */
export function firstPassApprovalRate(drafts: Draft[]): number | null {
  const reviewed = drafts.filter((draft) => draft.review);
  if (reviewed.length === 0) return null;
  const clean = reviewed.filter((draft) => draft.review?.decision === "approved" && draft.edits.length === 0);
  return clean.length / reviewed.length;
}

export function channelLabel(channel: ReviewChannel): string {
  return channel === "web" ? "the dashboard" : "Telegram";
}

/** Validates a pasted post link and returns it normalised. */
export function normalisePostUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    throw new ReviewRuleError("Paste the full link to the post.");
  }
  if (parsed.protocol !== "https:") throw new ReviewRuleError("Post links should start with https://");
  return parsed.toString();
}
