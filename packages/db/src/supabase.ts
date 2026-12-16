import {
  applyReview,
  editCaption,
  markPosted,
  ReviewConflictError,
  ReviewRuleError,
  type ChatSession,
  type Draft,
  type DraftStatus,
  type Evidence,
  type AutoPostPlatform,
  type Job,
  type PlatformConnection,
  type JobPatch,
  type NewDraft,
  type NewJob,
  type Scene,
  type Platform,
  type ReviewChannel,
  type ReviewInput,
  type SourceHealth,
  type StoredSettings,
  type UsageRecord,
} from "@content-engine/core";
import { retryingFetch } from "./retry-fetch";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  DRAFT_SELECT,
  DRAFT_SUMMARY_SELECT,
  fromUsage,
  sanitiseSearch,
  toChatSession,
  toDraft,
  toEvidence,
  toJob,
  toSourceHealth,
  toStoredSettings,
  toTrend,
  toUsage,
  type DraftRow,
  type EvidenceRow,
  type TrendRow,
} from "./mappers";
import { DraftNotFoundError, type DraftFilter, type DraftMediaRef, type NewEvidence, type NewTrend, type Repository } from "./repository";

interface PostgrestError {
  message: string;
}

function unwrap<T>(result: { data: T | null; error: PostgrestError | null }, context: string): T {
  if (result.error) throw new Error(`${context}: ${result.error.message}`);
  return result.data as T;
}

function jobColumns(patch: JobPatch): Record<string, unknown> {
  const { draftId, ...rest } = patch;
  return { ...rest, ...(draftId !== undefined ? { draft_id: draftId } : {}) };
}

/** Production repository backed by Supabase Postgres (service role, server-side only). */
export class SupabaseRepository implements Repository {
  readonly kind = "supabase" as const;
  private readonly db: SupabaseClient;

  constructor(url: string, serviceRoleKey: string) {
    this.db = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: retryingFetch() },
    });
  }

  async listDrafts(filter: DraftFilter = {}): Promise<Draft[]> {
    let query = this.db
      .from("drafts")
      .select(filter.summary ? DRAFT_SUMMARY_SELECT : DRAFT_SELECT)
      .order("created_at", { ascending: false })
      .limit(filter.limit ?? 200);
    if (filter.status) query = query.eq("status", filter.status);
    if (filter.tone) query = query.eq("tone", filter.tone);
    const q = filter.q ? sanitiseSearch(filter.q) : "";
    if (q) query = query.or(`title.ilike.*${q}*,slug.ilike.*${q}*`);
    return unwrap(await query, "listDrafts").map((row) => toDraft(row as unknown as DraftRow));
  }

  async getDraft(idOrSlug: string): Promise<Draft | null> {
    const column = /^[0-9a-f-]{36}$/i.test(idOrSlug) ? "id" : "slug";
    const row = unwrap(await this.db.from("drafts").select(DRAFT_SELECT).eq(column, idOrSlug).maybeSingle(), "getDraft");
    return row ? toDraft(row as unknown as DraftRow) : null;
  }

  async setScenes(id: string, scenes: Scene[]): Promise<void> {
    unwrap(await this.db.from("drafts").update({ scenes }).eq("id", id), "setScenes");
  }

  async getDraftMedia(idOrSlug: string): Promise<DraftMediaRef | null> {
    const column = /^[0-9a-f-]{36}$/i.test(idOrSlug) ? "id" : "slug";
    const row = unwrap(
      await this.db.from("drafts").select("id, slug, video_key, still_key, audio_key").eq(column, idOrSlug).maybeSingle(),
      "getDraftMedia",
    ) as { id: string; slug: string; video_key: string | null; still_key: string | null; audio_key: string | null } | null;
    return row ? { id: row.id, slug: row.slug, media: { video: row.video_key, still: row.still_key, audio: row.audio_key } } : null;
  }

  async countDrafts(status: DraftStatus): Promise<number> {
    const result = await this.db.from("drafts").select("id", { count: "exact", head: true }).eq("status", status);
    if (result.error) throw new Error(`countDrafts: ${result.error.message}`);
    return result.count ?? 0;
  }

  async deleteDraft(id: string, statuses: readonly DraftStatus[]): Promise<boolean> {
    const rows = unwrap(
      await this.db
        .from("drafts")
        .delete()
        .eq("id", id)
        .in("status", [...statuses])
        .select("id"),
      "deleteDraft",
    );
    return (rows ?? []).length > 0;
  }

  async recentTrendTitles(sinceIso: string): Promise<string[]> {
    const rows = unwrap(
      await this.db.from("trends").select("title, drafts(status)").gte("detected_at", sinceIso),
      "recentTrendTitles",
    ) as Array<{
      title: string;
      drafts: Array<{ status: string }> | null;
    }>;
    return rows.filter((row) => !onlyFailed(row.drafts ?? [])).map((row) => String(row.title));
  }

  async countDraftsSince(sinceIso: string): Promise<number> {
    const result = await this.db
      .from("drafts")
      .select("id", { count: "exact", head: true })
      .gte("created_at", sinceIso)
      .neq("status", "failed");
    if (result.error) throw new Error(`countDraftsSince: ${result.error.message}`);
    return result.count ?? 0;
  }

  async listUsage(sinceIso: string): Promise<UsageRecord[]> {
    const rows = unwrap(await this.db.from("usage").select("*").gte("created_at", sinceIso).limit(10_000), "listUsage");
    return rows.map(toUsage);
  }

  async listSourceHealth(): Promise<SourceHealth[]> {
    return unwrap(await this.db.from("source_health").select("*").order("name"), "listSourceHealth").map(toSourceHealth);
  }

  async saveTrend(trend: NewTrend, evidence: NewEvidence[]) {
    const row = unwrap(
      await this.db
        .from("trends")
        .insert({
          title: trend.title,
          sources: trend.sources,
          mood: trend.mood,
          reaction_summary: trend.reactionSummary,
          top_takes: trend.topTakes,
          virality_score: trend.viralityScore,
        })
        .select()
        .single(),
      "saveTrend",
    ) as TrendRow;
    const saved = await this.addEvidence(row.id, evidence);
    return { ...toTrend(row), evidence: saved };
  }

  async updateTrend(trendId: string, patch: Partial<NewTrend>): Promise<void> {
    const row = {
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.sources !== undefined ? { sources: patch.sources } : {}),
      ...(patch.mood !== undefined ? { mood: patch.mood } : {}),
      ...(patch.reactionSummary !== undefined ? { reaction_summary: patch.reactionSummary } : {}),
      ...(patch.topTakes !== undefined ? { top_takes: patch.topTakes } : {}),
      ...(patch.viralityScore !== undefined ? { virality_score: patch.viralityScore } : {}),
    };
    unwrap(await this.db.from("trends").update(row).eq("id", trendId), "updateTrend");
  }

  async addEvidence(trendId: string, evidence: NewEvidence[]): Promise<Evidence[]> {
    if (evidence.length === 0) return [];
    const rows = unwrap(
      await this.db
        .from("evidence")
        .upsert(
          evidence.map((item) => ({
            trend_id: trendId,
            outlet: item.outlet,
            title: item.title,
            url: item.url,
            snippet: item.snippet ?? null,
          })),
          { onConflict: "trend_id,url", ignoreDuplicates: true },
        )
        .select(),
      "addEvidence",
    ) as EvidenceRow[];
    return rows.map(toEvidence);
  }

  async listEvidence(trendId: string): Promise<Evidence[]> {
    const rows = unwrap(await this.db.from("evidence").select("*").eq("trend_id", trendId).order("fetched_at"), "listEvidence");
    return (rows as EvidenceRow[]).map(toEvidence);
  }

  async createDraft(input: NewDraft): Promise<Draft> {
    const id = unwrap(
      await this.db.rpc("create_draft", {
        p_draft: {
          trend_id: input.trendId,
          slug: input.slug,
          title: input.title,
          hook: input.hook,
          tone: input.tone,
          category: input.category,
          status: input.status,
          scenes: input.scenes,
          captions: input.captions,
          hashtags: input.hashtags,
          engagement_question: input.engagementQuestion,
          duration_sec: input.durationSec,
          video_key: input.media.video,
          still_key: input.media.still,
          audio_key: input.media.audio,
        },
        p_claims: input.claims.map((claim) => ({
          text: claim.text,
          status: claim.status,
          evidence_ids: claim.evidenceIds,
          verdict: claim.verdict,
          note: claim.note ?? null,
        })),
        p_events: input.timeline ?? [],
      }),
      "createDraft",
    ) as string;
    return this.require(id);
  }

  async transitionDraft(id: string, change: Parameters<Repository["transitionDraft"]>[1]): Promise<Draft> {
    await this.rpc("transition_draft", {
      p_draft_id: id,
      p_from: change.from,
      p_to: change.to,
      p_stage: change.stage,
      p_note: change.note ?? null,
      p_media: change.media || change.durationSec ? { ...change.media, duration_sec: change.durationSec } : null,
    });
    return this.require(id);
  }

  async addTimelineEvent(draftId: string, stage: string, note?: string): Promise<void> {
    unwrap(await this.db.from("pipeline_events").insert({ draft_id: draftId, stage, note: note ?? null }), "addTimelineEvent");
  }

  async setTelegramMessage(draftId: string, chatId: string, messageId: number): Promise<void> {
    unwrap(
      await this.db.from("drafts").update({ telegram_chat_id: chatId, telegram_message_id: messageId }).eq("id", draftId),
      "setTelegramMessage",
    );
  }

  async addMetrics(draftId: string, metrics: Parameters<Repository["addMetrics"]>[1]): Promise<void> {
    if (metrics.length === 0) return;
    unwrap(await this.db.from("metrics").insert(metrics.map((metric) => ({ ...metric, draft_id: draftId }))), "addMetrics");
    await this.addTimelineEvent(draftId, "metrics_pulled", `${metrics.length} platform(s)`);
  }

  async recordUsage(record: UsageRecord): Promise<void> {
    unwrap(await this.db.from("usage").insert(fromUsage(record)), "recordUsage");
  }

  async recordSourceHealth(health: Parameters<Repository["recordSourceHealth"]>[0]): Promise<void> {
    const checkedAt = new Date().toISOString();
    unwrap(await this.db.from("source_health").upsert(health.map((item) => ({ ...item, checked_at: checkedAt }))), "recordSourceHealth");
  }

  async reviewDraft(id: string, input: ReviewInput): Promise<Draft> {
    applyReview(await this.require(id), input); // shared validation; the RPC enforces atomicity
    try {
      await this.rpc("review_draft", {
        p_draft_id: id,
        p_decision: input.decision,
        p_channel: input.channel,
        p_reason: input.reason?.trim() || null,
      });
    } catch (error) {
      if (error instanceof ReviewRuleError) {
        const latest = await this.require(id);
        if (latest.review) throw new ReviewConflictError(latest.review);
      }
      throw error;
    }
    return this.require(id);
  }

  async editCaption(id: string, platform: Platform, text: string, channel: ReviewChannel): Promise<Draft> {
    const next = editCaption(await this.require(id), platform, text, channel);
    await this.rpc("edit_caption", { p_draft_id: id, p_platform: platform, p_text: next.captions[platform], p_channel: channel });
    return this.require(id);
  }

  async recordPost(id: string, platform: Platform, url: string, via: "manual" | "api" = "manual"): Promise<Draft> {
    const next = markPosted(await this.require(id), platform, url, undefined, via);
    const post = next.posts.find((item) => item.platform === platform);
    await this.rpc("record_post", { p_draft_id: id, p_platform: platform, p_url: post?.url ?? url, p_via: via });
    return this.require(id);
  }

  async getSettings(): Promise<StoredSettings | null> {
    const row = unwrap(await this.db.from("app_settings").select("*").eq("id", 1).maybeSingle(), "getSettings");
    return row ? toStoredSettings(row) : null;
  }

  async saveSettings(settings: Omit<StoredSettings, "updatedAt">): Promise<StoredSettings> {
    const row = unwrap(
      await this.db
        .from("app_settings")
        .upsert({ id: 1, profile: settings.profile, costs: settings.costs, updated_at: new Date().toISOString() })
        .select()
        .single(),
      "saveSettings",
    ) as Record<string, unknown>;
    return toStoredSettings(row);
  }

  async getConnection(platform: AutoPostPlatform): Promise<PlatformConnection | null> {
    const row = unwrap(await this.db.from("platform_connections").select("*").eq("platform", platform).maybeSingle(), "getConnection");
    return row ? toConnection(row as Record<string, unknown>) : null;
  }

  async listConnections(): Promise<PlatformConnection[]> {
    const rows = unwrap(await this.db.from("platform_connections").select("*"), "listConnections") as Record<string, unknown>[];
    return rows.map(toConnection);
  }

  async saveConnection(
    platform: AutoPostPlatform,
    patch: Partial<Omit<PlatformConnection, "platform" | "updatedAt">>,
  ): Promise<PlatformConnection> {
    const columns: Record<string, unknown> = { platform, updated_at: new Date().toISOString() };
    const map: Record<string, string> = {
      clientId: "client_id",
      clientSecret: "client_secret",
      accountName: "account_name",
      accountId: "account_id",
      accessToken: "access_token",
      refreshToken: "refresh_token",
      expiresAt: "expires_at",
      connectedAt: "connected_at",
    };
    for (const [key, value] of Object.entries(patch)) if (key in map && value !== undefined) columns[map[key]!] = value;
    const row = unwrap(
      await this.db.from("platform_connections").upsert(columns, { onConflict: "platform" }).select().single(),
      "saveConnection",
    ) as Record<string, unknown>;
    return toConnection(row);
  }

  async startJob(job: NewJob): Promise<Job> {
    const row = unwrap(
      await this.db
        .from("jobs")
        .insert({ kind: job.kind, title: job.title, step: job.step, run_id: job.runId ?? null, draft_id: job.draftId ?? null })
        .select()
        .single(),
      "startJob",
    ) as Record<string, unknown>;
    return toJob(row);
  }

  async updateJob(id: string, patch: JobPatch): Promise<void> {
    unwrap(
      await this.db
        .from("jobs")
        .update({ ...jobColumns(patch), updated_at: new Date().toISOString() })
        .eq("id", id),
      "updateJob",
    );
  }

  async failJobByRun(runId: string, note: string): Promise<Job | null> {
    const row = unwrap(
      await this.db
        .from("jobs")
        .update({ status: "failed", note, updated_at: new Date().toISOString() })
        .eq("run_id", runId)
        .eq("status", "running")
        .select()
        .maybeSingle(),
      "failJobByRun",
    );
    return row ? toJob(row as Record<string, unknown>) : null;
  }

  async getJob(id: string): Promise<Job | null> {
    const row = unwrap(await this.db.from("jobs").select("*").eq("id", id).maybeSingle(), "getJob");
    return row ? toJob(row as Record<string, unknown>) : null;
  }

  async stopJob(id: string, note: string): Promise<Job | null> {
    const row = unwrap(
      await this.db
        .from("jobs")
        .update({ status: "failed", note, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("status", "running")
        .select()
        .maybeSingle(),
      "stopJob",
    );
    return row ? toJob(row as Record<string, unknown>) : null;
  }

  async deleteJob(id: string): Promise<boolean> {
    const rows = unwrap(await this.db.from("jobs").delete().eq("id", id).neq("status", "running").select("id"), "deleteJob");
    return (rows ?? []).length > 0;
  }

  async listJobs(since: string, limit = 30): Promise<Job[]> {
    const rows = unwrap(
      await this.db.from("jobs").select("*").gte("started_at", since).order("started_at", { ascending: false }).limit(limit),
      "listJobs",
    );
    return (rows ?? []).map((row) => toJob(row as Record<string, unknown>));
  }

  async getChatSession(chatId: string): Promise<ChatSession | null> {
    const row = unwrap(
      await this.db.from("telegram_sessions").select("*").eq("chat_id", chatId).gt("expires_at", new Date().toISOString()).maybeSingle(),
      "getChatSession",
    );
    return row ? toChatSession(row) : null;
  }

  async setChatSession(session: ChatSession): Promise<void> {
    unwrap(
      await this.db.from("telegram_sessions").upsert({
        chat_id: session.chatId,
        action: session.action,
        draft_id: session.draftId,
        platform: session.platform,
        expires_at: session.expiresAt,
      }),
      "setChatSession",
    );
  }

  async clearChatSession(chatId: string): Promise<void> {
    unwrap(await this.db.from("telegram_sessions").delete().eq("chat_id", chatId), "clearChatSession");
  }

  private async require(id: string): Promise<Draft> {
    const draft = await this.getDraft(id);
    if (!draft) throw new DraftNotFoundError(id);
    return draft;
  }

  /** Calls a SQL function, turning its domain exceptions into the shared error types. */
  private async rpc(name: string, args: Record<string, unknown>): Promise<void> {
    const { error } = await this.db.rpc(name, args);
    if (!error) return;
    if (error.message.includes("review_conflict") || error.message.includes("invalid_transition")) {
      throw new ReviewRuleError("This draft has already moved on. Refresh to see its current state.");
    }
    throw new Error(`${name}: ${error.message}`);
  }
}

function toConnection(row: Record<string, unknown>): PlatformConnection {
  const text = (key: string) => (typeof row[key] === "string" && row[key] !== "" ? (row[key] as string) : null);
  const time = (key: string) => (row[key] ? new Date(row[key] as string).toISOString() : null);
  return {
    platform: row.platform as AutoPostPlatform,
    clientId: text("client_id"),
    clientSecret: text("client_secret"),
    accountName: text("account_name"),
    accountId: text("account_id"),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    expiresAt: time("expires_at"),
    connectedAt: time("connected_at"),
    updatedAt: time("updated_at") ?? new Date().toISOString(),
  };
}

/** A story whose one video failed was never covered, so it gets one more try (not endless paid retries). */
function onlyFailed(drafts: Array<{ status: string }>): boolean {
  return drafts.length === 1 && drafts[0]!.status === "failed";
}
