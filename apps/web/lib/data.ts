import { computeInsights, type Insights } from "@content-engine/core";
import { getRepository, type DraftFilter } from "@content-engine/db";
import { getSettingsView } from "@content-engine/services";
import { connection } from "next/server";
import { cache } from "react";

/**
 * Read helpers for pages. `connection()` makes each read happen per request,
 * so nothing is baked into the build.
 */
/** Drafts for list pages: without evidence and timeline, which the cards never show. */
export async function listDrafts(filter: DraftFilter = {}) {
  await connection();
  return getRepository().listDrafts({ summary: true, ...filter });
}

/** One full draft. Cached per request, so the page and its metadata share one query. */
export const getDraft = cache(async (idOrSlug: string) => {
  await connection();
  return getRepository().getDraft(idOrSlug);
});

/** Drafts waiting for review, for the header badge. */
export async function countPending() {
  await connection();
  return getRepository().countDrafts("pending_review");
}

export async function getSourceHealth() {
  await connection();
  return getRepository().listSourceHealth();
}

export async function getInsights(days = 30): Promise<Insights & { days: number }> {
  await connection();
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const repo = getRepository();
  const [drafts, usage] = await Promise.all([repo.listDrafts({ limit: 500, summary: true }), repo.listUsage(since)]);
  return {
    ...computeInsights(
      drafts.filter((draft) => draft.createdAt >= since),
      usage,
    ),
    days,
  };
}

export const isSampleMode = () => getRepository().kind === "memory";

export async function getSettings() {
  await connection();
  return getSettingsView();
}

/** Activity from the last 24 hours (running, finished and failed jobs), newest first. */
export async function getJobs() {
  await connection();
  return getRepository().listJobs(new Date(Date.now() - 86_400_000).toISOString(), 30);
}
