import type {
  AutoPostPlatform,
  ChatSession,
  PlatformConnection,
  Draft,
  DraftMedia,
  DraftStatus,
  Evidence,
  Job,
  JobPatch,
  Metrics,
  NewDraft,
  NewJob,
  Platform,
  Scene,
  ReviewChannel,
  ReviewInput,
  SourceHealth,
  StoredSettings,
  Tone,
  Trend,
  UsageRecord,
} from "@content-engine/core";

export interface DraftFilter {
  status?: DraftStatus;
  tone?: Tone;
  q?: string;
  limit?: number;
  /**
   * Leave out the trend's evidence and the pipeline timeline (the bulk of a draft) for list pages.
   * Those fields come back as empty arrays.
   */
  summary?: boolean;
}

/** Where a draft's files are, without loading the whole draft. */
export interface DraftMediaRef {
  id: string;
  slug: string;
  media: Draft["media"];
}

export type NewTrend = Omit<Trend, "id" | "detectedAt">;
export type NewEvidence = Omit<Evidence, "id" | "fetchedAt">;

export class DraftNotFoundError extends Error {
  constructor(readonly draftId: string) {
    super(`Draft ${draftId} not found`);
    this.name = "DraftNotFoundError";
  }
}

/**
 * Storage for everything the engine knows. Two implementations share this
 * contract: Supabase (production) and in-memory (sample mode and tests).
 *
 * Review mutations validate with the shared rules in @content-engine/core and
 * then write atomically, so the first decision wins across channels.
 */
export interface Repository {
  readonly kind: "supabase" | "memory";

  // Reads
  listDrafts(filter?: DraftFilter): Promise<Draft[]>;
  getDraft(idOrSlug: string): Promise<Draft | null>;
  /** Replaces a draft's scenes (used to attach or remove an uploaded photo or clip). */
  setScenes(id: string, scenes: Scene[]): Promise<void>;
  /** Just the file keys, for serving media quickly. */
  getDraftMedia(idOrSlug: string): Promise<DraftMediaRef | null>;
  /** How many drafts have this status. */
  countDrafts(status: DraftStatus): Promise<number>;
  /**
   * Deletes a draft and everything attached to it, but only while its status is one of `statuses`
   * (checked in the same write). False when it is missing or in another status.
   */
  deleteDraft(id: string, statuses: readonly DraftStatus[]): Promise<boolean>;
  /** Stories seen since then, except one whose only video failed (it gets one more try). */
  recentTrendTitles(sinceIso: string): Promise<string[]>;
  countDraftsSince(sinceIso: string): Promise<number>;
  listUsage(sinceIso: string): Promise<UsageRecord[]>;
  listSourceHealth(): Promise<SourceHealth[]>;

  // Pipeline writes
  saveTrend(trend: NewTrend, evidence: NewEvidence[]): Promise<Trend & { evidence: Evidence[] }>;
  updateTrend(trendId: string, patch: Partial<NewTrend>): Promise<void>;
  addEvidence(trendId: string, evidence: NewEvidence[]): Promise<Evidence[]>;
  listEvidence(trendId: string): Promise<Evidence[]>;
  createDraft(input: NewDraft): Promise<Draft>;
  /** Moves a draft between statuses (e.g. rendering -> pending_review with media) and logs the step. */
  transitionDraft(
    id: string,
    change: { from: DraftStatus[]; to: DraftStatus; stage: string; note?: string; media?: Partial<DraftMedia>; durationSec?: number },
  ): Promise<Draft>;
  addTimelineEvent(draftId: string, stage: string, note?: string): Promise<void>;
  setTelegramMessage(draftId: string, chatId: string, messageId: number): Promise<void>;
  addMetrics(draftId: string, metrics: Omit<Metrics, "checkedAt">[]): Promise<void>;
  recordUsage(record: UsageRecord): Promise<void>;
  recordSourceHealth(health: Omit<SourceHealth, "checkedAt">[]): Promise<void>;

  // Review (atomic, shared rules)
  reviewDraft(id: string, input: ReviewInput): Promise<Draft>;
  editCaption(id: string, platform: Platform, text: string, channel: ReviewChannel): Promise<Draft>;
  recordPost(id: string, platform: Platform, url: string, via?: "manual" | "api"): Promise<Draft>;

  // Dashboard settings (single row; null until first saved)
  getSettings(): Promise<StoredSettings | null>;
  saveSettings(settings: Omit<StoredSettings, "updatedAt">): Promise<StoredSettings>;

  // Social accounts for auto-posting (contain secrets: server-side only)
  getConnection(platform: AutoPostPlatform): Promise<PlatformConnection | null>;
  listConnections(): Promise<PlatformConnection[]>;
  /** Creates or updates the row; fields left out keep their value. */
  saveConnection(
    platform: AutoPostPlatform,
    patch: Partial<Omit<PlatformConnection, "platform" | "updatedAt">>,
  ): Promise<PlatformConnection>;

  // Activity (progress and failures of background jobs)
  startJob(job: NewJob): Promise<Job>;
  updateJob(id: string, patch: JobPatch): Promise<void>;
  /** Marks the job started by this Inngest run as failed; null when no such running job exists. */
  failJobByRun(runId: string, note: string): Promise<Job | null>;
  getJob(id: string): Promise<Job | null>;
  /** Marks a running job failed with `note` (a stop request); null when it is not running. */
  stopJob(id: string, note: string): Promise<Job | null>;
  /** Removes a finished or failed job from the activity list; false when missing or still running. */
  deleteJob(id: string): Promise<boolean>;
  /** Newest first, only jobs started at or after `since`. */
  listJobs(since: string, limit?: number): Promise<Job[]>;

  // Telegram conversation state
  getChatSession(chatId: string): Promise<ChatSession | null>;
  setChatSession(session: ChatSession): Promise<void>;
  clearChatSession(chatId: string): Promise<void>;
}
