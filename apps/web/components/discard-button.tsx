"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { discardDraftAction, discardFailedDraftsAction, type ActionResult } from "@/lib/actions";

/** Deletes one failed draft (pass `draftId`, then returns to the library) or all of them (omit it). Asks first. */
export function DiscardButton({ draftId, count }: { draftId?: string; count?: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);

  const label = draftId ? "Discard" : `Discard all failed (${count ?? 0})`;

  function confirm() {
    startTransition(async () => {
      const outcome = draftId ? await discardDraftAction(draftId) : await discardFailedDraftsAction();
      setResult(outcome);
      setConfirming(false);
      if (outcome.ok) router.push("/library");
    });
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {confirming ? (
        <>
          <span className="text-sm text-muted">Delete for good?</span>
          <button type="button" className="btn btn-sm text-bad" disabled={pending} onClick={confirm}>
            {pending ? "Deleting…" : "Yes, delete"}
          </button>
          <button type="button" className="btn btn-sm" disabled={pending} onClick={() => setConfirming(false)}>
            Keep
          </button>
        </>
      ) : (
        <button type="button" className="btn btn-sm" onClick={() => setConfirming(true)}>
          <Trash2 className="h-3.5 w-3.5" aria-hidden />
          {label}
        </button>
      )}
      <span aria-live="polite" className={`text-sm ${result?.ok ? "text-ok" : "text-bad"}`}>
        {result && !result.ok ? result.error : ""}
      </span>
    </span>
  );
}
