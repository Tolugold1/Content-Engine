"use client";

import { RotateCcw } from "lucide-react";
import { useState, useTransition } from "react";
import { retryDraftAction, type ActionResult } from "@/lib/actions";

/** Reruns voice and video for a draft that failed there, keeping the script already paid for. */
export function RetryButton({ draftId }: { draftId: string }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  return (
    <div className="mt-4">
      <button
        type="button"
        className="btn btn-gold btn-sm"
        disabled={pending}
        onClick={() => startTransition(async () => setResult(await retryDraftAction(draftId)))}
      >
        <RotateCcw className={`h-3.5 w-3.5 ${pending ? "animate-spin" : ""}`} aria-hidden />
        {pending ? "Starting…" : "Retry"}
      </button>
      <p aria-live="polite" className={`mt-2 text-sm ${result?.ok ? "text-ok" : "text-bad"}`}>
        {result ? (result.ok ? result.message : result.error) : ""}
      </p>
    </div>
  );
}
