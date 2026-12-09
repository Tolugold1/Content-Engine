"use client";

import type { Scene } from "@content-engine/core";
import { Film, ImagePlus, RotateCcw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { rerenderDraftAction, type ActionResult } from "@/lib/actions";

/** Put your own photo or clip behind any scene, then render the video again. */
export function FootagePanel({ draftId, scenes }: { draftId: string; scenes: Scene[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<number | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const hasUploads = scenes.some((scene) => scene.upload);

  async function send(scene: Scene, file: File | null) {
    if (!file) return;
    setBusy(scene.index);
    setMessage(null);
    const form = new FormData();
    form.set("file", file);
    const response = await fetch(`/api/drafts/${draftId}/uploads?scene=${scene.index}`, { method: "POST", body: form }).catch(() => null);
    await finish(response, "Added. Render again to see it.");
  }

  async function remove(scene: Scene) {
    setBusy(scene.index);
    setMessage(null);
    await finish(await fetch(`/api/drafts/${draftId}/uploads?scene=${scene.index}`, { method: "DELETE" }).catch(() => null), "Removed.");
  }

  async function finish(response: Response | null, success: string) {
    if (response?.ok) setMessage({ ok: true, text: success });
    else
      setMessage({
        ok: false,
        text: response
          ? (((await response.json().catch(() => ({}))) as { detail?: string }).detail ?? "That did not work.")
          : "Could not reach the dashboard.",
      });
    setBusy(null);
    router.refresh();
  }

  function rerender() {
    startTransition(async () => {
      const result: ActionResult = await rerenderDraftAction(draftId);
      setMessage({ ok: result.ok, text: result.ok ? result.message : result.error });
      router.refresh();
    });
  }

  return (
    <div>
      <p className="text-sm text-muted">
        Add a photo (JPEG, PNG, WebP) or a clip (MP4, up to 50 MB) to any scene. Yours replaces whatever the engine found. Clips play muted
        behind the scene, so use ones that are at least as long as the scene.
      </p>
      <ul className="mt-4 space-y-3">
        {scenes.map((scene) => (
          <li key={scene.index} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/5 bg-white/[0.02] p-3">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-line bg-gold/10 text-xs font-bold text-gold">
              {scene.index + 1}
            </span>
            <p className="min-w-0 flex-1 truncate text-sm text-cream/90">{scene.text}</p>
            {scene.upload ? (
              <span className="inline-flex items-center gap-2 text-xs text-ok">
                {scene.upload.kind === "video" ? (
                  <Film className="h-3.5 w-3.5" aria-hidden />
                ) : (
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden />
                )}
                <span className="max-w-[10rem] truncate">{scene.upload.name}</span>
                <button
                  type="button"
                  disabled={busy === scene.index}
                  onClick={() => void remove(scene)}
                  aria-label={`Remove upload from scene ${scene.index + 1}`}
                  className="text-muted hover:text-bad"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </button>
              </span>
            ) : (
              <label className="btn btn-sm cursor-pointer">
                <ImagePlus className="h-3.5 w-3.5" aria-hidden />
                {busy === scene.index ? "Uploading…" : "Add photo or clip"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4"
                  className="sr-only"
                  disabled={busy !== null}
                  onChange={(event) => {
                    void send(scene, event.target.files?.[0] ?? null);
                    event.target.value = "";
                  }}
                />
              </label>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-gold btn-sm" disabled={pending || !hasUploads} onClick={rerender}>
          <RotateCcw className={`h-3.5 w-3.5 ${pending ? "animate-spin" : ""}`} aria-hidden />
          {pending ? "Starting…" : "Render again with my footage"}
        </button>
        <span className="text-xs text-muted">Records the voice again (a cent or two of ElevenLabs credit) and takes a few minutes.</span>
      </div>
      <p aria-live="polite" className={`mt-2 text-sm ${message?.ok ? "text-ok" : "text-bad"}`}>
        {message?.text ?? ""}
      </p>
    </div>
  );
}
