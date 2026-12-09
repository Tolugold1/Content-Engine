"use client";

import { isStalled, type Job } from "@content-engine/core";
import { AlertTriangle, CheckCircle2, Loader2, Square, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { timeAgo } from "@/lib/format";
import { useActivity } from "./activity-provider";

const KIND_LABEL: Record<Job["kind"], string> = { scan: "Scan", draft: "Video", retry: "Retry" };

/** What the engine is doing right now and what just happened, live. */
export function ActivityPanel() {
  const { jobs, nudge } = useActivity();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Stop (POST) or clear (DELETE) a job, then refresh the list straight away. */
  async function act(job: Job, action: "stop" | "remove") {
    setBusy(job.id);
    setError(null);
    try {
      const response =
        action === "stop"
          ? await fetch(`/api/jobs/${job.id}/stop`, { method: "POST" })
          : await fetch(`/api/jobs/${job.id}`, { method: "DELETE" });
      if (!response.ok)
        setError(((await response.json().catch(() => ({}))) as { detail?: string }).detail ?? "That did not work. Try again.");
    } catch {
      setError("Could not reach the dashboard. Try again.");
    } finally {
      setBusy(null);
      nudge();
    }
  }
  const shown = jobs.slice(0, 8);

  return (
    <section id="activity" className="glass rounded-[24px] p-5 sm:p-6" aria-labelledby="activity-heading">
      <h2 id="activity-heading" className="font-display text-xl font-bold text-white">
        Activity
      </h2>
      {error && (
        <p role="alert" className="mt-3 text-sm text-bad">
          {error}
        </p>
      )}
      {shown.length === 0 ? (
        <p className="mt-3 text-sm text-muted">Nothing has run in the last 24 hours. Press Scan now to start one.</p>
      ) : (
        <ul className="mt-4 divide-y divide-white/5">
          {shown.map((job) => (
            <li key={job.id} className="flex items-start gap-3 py-3">
              <JobIcon job={job} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-cream">
                  <span className="mr-2 text-xs uppercase tracking-wider text-faint">{KIND_LABEL[job.kind]}</span>
                  {job.title}
                </p>
                <p className={`text-xs ${job.status === "failed" || isStalled(job) ? "text-bad" : "text-muted"}`}>{describe(job)}</p>
              </div>
              <div className="shrink-0 text-right text-xs text-faint">
                <p>{timeAgo(job.updatedAt)}</p>
                <div className="mt-0.5 flex items-center justify-end gap-3">
                  {job.draftId && (
                    <Link href={`/drafts/${job.draftId}`} className="text-gold hover:underline">
                      {job.status === "failed" ? "Open to retry" : "Open"}
                    </Link>
                  )}
                  {job.status === "running" ? (
                    <button
                      type="button"
                      disabled={busy === job.id}
                      onClick={() => void act(job, "stop")}
                      className="inline-flex items-center gap-1 text-bad hover:underline disabled:opacity-50"
                    >
                      <Square className="h-3 w-3" aria-hidden />
                      Stop
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy === job.id}
                      onClick={() => void act(job, "remove")}
                      aria-label={`Delete ${job.title}`}
                      className="inline-flex items-center gap-1 text-muted hover:text-bad disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden />
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function describe(job: Job): string {
  if (isStalled(job)) return `Stalled at "${job.step}". The worker may have stopped; check its terminal.`;
  if (job.status === "running") return `${job.step}…`;
  if (job.status === "failed") return `Failed at "${job.step}": ${job.note ?? "unknown reason"}`;
  return job.note ?? "Done";
}

function JobIcon({ job }: { job: Job }) {
  if (job.status === "running" && !isStalled(job))
    return <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-gold" aria-label="Running" />;
  if (job.status === "succeeded") return <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" aria-label="Done" />;
  return <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-bad" aria-label="Failed" />;
}
