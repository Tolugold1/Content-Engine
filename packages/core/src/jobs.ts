import { z } from "zod";

/**
 * Activity: one row per background job (a scan, a video being made, a retry),
 * updated after every step so the dashboard can show progress and failures
 * without anyone watching a terminal.
 */
export const JobKind = z.enum(["scan", "draft", "retry"]);
export type JobKind = z.infer<typeof JobKind>;

export const JobStatus = z.enum(["running", "succeeded", "failed"]);
export type JobStatus = z.infer<typeof JobStatus>;

export const Job = z.object({
  id: z.string(),
  kind: JobKind,
  /** The story title, or "Scanning sources". */
  title: z.string(),
  status: JobStatus,
  /** What it is doing now (running) or did last (finished), e.g. "Writing the script". */
  step: z.string(),
  /** The outcome, or the reason it failed. */
  note: z.string().nullable(),
  draftId: z.string().nullable(),
  startedAt: z.string(),
  updatedAt: z.string(),
});
export type Job = z.infer<typeof Job>;

export interface NewJob {
  kind: JobKind;
  title: string;
  step: string;
  runId?: string | null;
  draftId?: string | null;
}

export type JobPatch = Partial<Pick<Job, "status" | "step" | "note" | "draftId" | "title">>;

/** A job still "running" after this long lost its worker (crash, restart); it is shown as stalled, not as progress. */
export const JOB_STALLED_AFTER_MS = 20 * 60_000;

export function isStalled(job: Job, now = Date.now()): boolean {
  return job.status === "running" && now - new Date(job.updatedAt).getTime() > JOB_STALLED_AFTER_MS;
}
