"use client";

import type { Job } from "@content-engine/core";
import { AlertTriangle, CheckCircle2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

interface Toast {
  id: string;
  tone: "ok" | "bad";
  title: string;
  body: string;
  href?: string;
}

interface Activity {
  jobs: Job[];
  /** Poll quickly for a minute, e.g. right after "Scan now". */
  nudge: () => void;
}

const ActivityContext = createContext<Activity>({ jobs: [], nudge: () => undefined });
export const useActivity = () => useContext(ActivityContext);

const FAST_MS = 3_000;
const IDLE_MS = 15_000;

const label = (job: Job) => (job.kind === "scan" ? "Trend scan" : job.kind === "retry" ? "Retry" : "Video");

/**
 * Keeps the studio's view of background jobs fresh and announces the moment one
 * finishes or fails (toast + page refresh), so nobody has to watch a terminal.
 */
export function ActivityProvider({ initial, children }: { initial: Job[]; children: ReactNode }) {
  const router = useRouter();
  const [jobs, setJobs] = useState(initial);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seen = useRef(new Map(initial.map((job) => [job.id, job.status])));
  const fastUntil = useRef(0);

  const announce = useCallback((job: Job) => {
    const failed = job.status === "failed";
    const toast: Toast = {
      id: `${job.id}-${job.status}`,
      tone: failed ? "bad" : "ok",
      title: `${label(job)} ${failed ? "failed" : "finished"}`,
      body: failed ? `${job.title}: ${job.note ?? job.step}` : `${job.title}: ${job.note ?? "Done"}`,
      ...(job.draftId ? { href: `/drafts/${job.draftId}` } : {}),
    };
    setToasts((current) => [...current.filter((item) => item.id !== toast.id), toast]);
    if (!failed) setTimeout(() => setToasts((current) => current.filter((item) => item.id !== toast.id)), 9_000);
  }, []);

  const poll = useCallback(async () => {
    try {
      const response = await fetch("/api/jobs", { cache: "no-store" });
      if (!response.ok) return;
      const next = ((await response.json()) as { data: Job[] }).data;
      let changed = false;
      for (const job of next) {
        const before = seen.current.get(job.id);
        if (before === "running" && job.status !== "running") {
          announce(job);
          changed = true;
        }
        if (before === undefined && job.status === "failed") announce(job); // started and failed between polls
        seen.current.set(job.id, job.status);
      }
      setJobs(next);
      if (changed) router.refresh(); // new drafts and counts
    } catch {
      // offline or restarting: try again on the next tick
    }
  }, [announce, router]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (document.visibilityState === "visible") await poll();
      const fast = Date.now() < fastUntil.current || (seen.current.size > 0 && [...seen.current.values()].includes("running"));
      timer = setTimeout(tick, fast ? FAST_MS : IDLE_MS);
    };
    timer = setTimeout(tick, IDLE_MS);
    const onVisible = () => document.visibilityState === "visible" && void poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [poll]);

  const nudge = useCallback(() => {
    fastUntil.current = Date.now() + 60_000;
    void poll();
    setTimeout(poll, 2_000);
  }, [poll]);

  const value = useMemo(() => ({ jobs, nudge }), [jobs, nudge]);

  return (
    <ActivityContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
        aria-live="polite"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === "bad" ? "alert" : "status"}
            className={`glass pointer-events-auto flex gap-3 rounded-2xl border p-4 shadow-xl ${toast.tone === "bad" ? "border-bad/40" : "border-ok/30"}`}
          >
            {toast.tone === "bad" ? (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-bad" aria-hidden />
            ) : (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-ok" aria-hidden />
            )}
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-semibold text-white">{toast.title}</p>
              <p className="mt-0.5 break-words text-muted">{toast.body}</p>
              {toast.href && (
                <Link href={toast.href} className="mt-1.5 inline-block text-gold hover:underline">
                  {toast.tone === "bad" ? "Open draft" : "Review it"}
                </Link>
              )}
            </div>
            <button
              type="button"
              aria-label="Dismiss"
              className="h-6 w-6 shrink-0 text-muted hover:text-cream"
              onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))}
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </ActivityContext.Provider>
  );
}
