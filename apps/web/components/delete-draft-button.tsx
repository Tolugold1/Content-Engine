"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { deleteDraftAction } from "@/lib/actions";

/**
 * Delete button for a video card. Asks first in a small panel over the card; deleting removes the draft,
 * its timeline and its files. Posts already live on social apps are not touched.
 */
export function DeleteDraftButton({ draftId, title, posted }: { draftId: string; title: string; posted: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const keepRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    keepRef.current?.focus();
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && !pending && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, pending]);

  function remove() {
    startTransition(async () => {
      const outcome = await deleteDraftAction(draftId);
      if (outcome.ok) {
        setOpen(false);
        router.refresh();
      } else {
        setError(outcome.error);
      }
    });
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-sm !min-h-8 !px-2 hover:text-bad"
        aria-label={`Delete ${title}`}
        title="Delete"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        <Trash2 className="h-4 w-4" aria-hidden />
      </button>
      {open && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={`delete-${draftId}`}
          className="absolute inset-0 z-20 flex flex-col justify-end rounded-[24px] bg-black/85 p-4 backdrop-blur-sm"
        >
          <p id={`delete-${draftId}`} className="font-display text-base font-bold text-white">
            Delete this video?
          </p>
          <p className="mt-1 line-clamp-2 text-sm text-cream/80">{title}</p>
          <p className="mt-2 text-xs text-muted">
            The video, its script and its files are removed for good.
            {posted ? " Posts already on YouTube, Instagram or TikTok stay up." : ""}
          </p>
          {error && <p className="mt-2 text-sm text-bad">{error}</p>}
          <div className="mt-4 flex gap-2">
            <button type="button" className="btn btn-sm flex-1 border-bad/50 text-bad" disabled={pending} onClick={remove}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              {pending ? "Deleting…" : "Delete"}
            </button>
            <button ref={keepRef} type="button" className="btn btn-ghost btn-sm flex-1" disabled={pending} onClick={() => setOpen(false)}>
              Keep
            </button>
          </div>
        </div>
      )}
    </>
  );
}
