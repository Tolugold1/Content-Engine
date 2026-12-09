"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useActivity } from "./activity-provider";

/** Header badge: how many jobs are running, linking to the Activity panel. Hidden when idle. */
export function ActivityPill() {
  const running = useActivity().jobs.filter((job) => job.status === "running").length;
  if (running === 0) return null;
  return (
    <Link
      href="/#activity"
      className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/10 px-2.5 py-1 text-[11px] font-medium text-gold-light"
    >
      <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
      {running} running
    </Link>
  );
}
