import type { Draft } from "@content-engine/core";

export type MediaKind = "video" | "still";

/** A short tag that changes whenever the file does, so a re-render never shows a cached copy. */
function version(key: string): string {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return (hash >>> 0).toString(36);
}

/** Dashboard URL for a draft's video or still, or null if it has not been rendered. */
export function mediaUrl(draft: Pick<Draft, "id" | "media">, kind: MediaKind, download = false): string | null {
  const key = draft.media[kind];
  if (!key) return null;
  const query = new URLSearchParams({ v: version(key), ...(download ? { download: "1" } : {}) });
  return `/api/drafts/${draft.id}/media/${kind}?${query}`;
}
