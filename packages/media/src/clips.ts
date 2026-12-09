import { env } from "@content-engine/config";

/** A short stock clip for a scene, with the credit Pexels asks us to show. */
export interface Clip {
  bytes: Buffer;
  credit: string;
}

interface PexelsVideo {
  duration: number;
  user?: { name?: string };
  video_files: Array<{ file_type?: string; width?: number | null; height?: number | null; link: string }>;
}

const MAX_CLIP_BYTES = 25 * 1024 * 1024;

/**
 * Chooses a portrait MP4 file of 540 to 1080 pixels wide (sharp enough for a phone, small enough to
 * download and render quickly) from a Pexels video search result. Exported for tests.
 */
export function pickPexelsClip(videos: PexelsVideo[], minSeconds = 3): { url: string; credit: string } | null {
  for (const video of videos) {
    if (video.duration < Math.max(3, minSeconds) || video.duration > 40) continue;
    const files = video.video_files
      .filter(
        (file) =>
          file.file_type === "video/mp4" &&
          file.width &&
          file.height &&
          file.height >= file.width &&
          file.width >= 540 &&
          file.width <= 1080,
      )
      .sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
    const best = files[0];
    if (best) return { url: best.link, credit: `Video: ${video.user?.name ?? "Pexels contributor"} / Pexels` };
  }
  return null;
}

interface PixabayHit {
  duration: number;
  user?: string;
  videos: Record<"large" | "medium" | "small" | "tiny", { url: string; width: number; height: number; size: number }>;
}

/** Prefers the large (1080p) file, falling back to smaller ones, within the download size cap. Exported for tests. */
export function pickPixabayClip(hits: PixabayHit[], minSeconds = 3): { url: string; credit: string } | null {
  for (const hit of hits) {
    if (hit.duration < Math.max(3, minSeconds) || hit.duration > 40) continue;
    const file = [hit.videos.large, hit.videos.medium, hit.videos.small].find(
      (candidate) => candidate?.url && candidate.size <= MAX_CLIP_BYTES,
    );
    if (file) return { url: file.url, credit: `Video: ${hit.user ?? "Pixabay contributor"} / Pixabay` };
  }
  return null;
}

async function download(url: string): Promise<Buffer | null> {
  const file = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!file.ok) return null;
  const bytes = Buffer.from(await file.arrayBuffer());
  return bytes.length > MAX_CLIP_BYTES ? null : bytes;
}

async function fromPexels(query: string, minSeconds: number): Promise<Clip | null> {
  const key = env().PEXELS_API_KEY;
  if (!key) return null;
  const search = await fetch(
    `https://api.pexels.com/videos/search?${new URLSearchParams({ query, orientation: "portrait", size: "medium", per_page: "8" })}`,
    {
      headers: { authorization: key },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!search.ok) return null;
  const picked = pickPexelsClip(((await search.json()) as { videos?: PexelsVideo[] }).videos ?? [], minSeconds);
  const bytes = picked ? await download(picked.url) : null;
  return picked && bytes ? { bytes, credit: picked.credit } : null;
}

async function fromPixabay(query: string, minSeconds: number): Promise<Clip | null> {
  const key = env().PIXABAY_API_KEY;
  if (!key) return null;
  const search = await fetch(
    `https://pixabay.com/api/videos/?${new URLSearchParams({ key, q: query, per_page: "10", safesearch: "true" })}`,
    {
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!search.ok) return null;
  const picked = pickPixabayClip(((await search.json()) as { hits?: PixabayHit[] }).hits ?? [], minSeconds);
  const bytes = picked ? await download(picked.url) : null;
  return picked && bytes ? { bytes, credit: picked.credit } : null;
}

/**
 * Finds generic stock footage (a crowd, a stadium, a street): Pexels first (portrait clips), then Pixabay.
 * Null when no key is set or nothing matches. A missing clip never stops a video.
 */
export async function findClip(query: string, minSeconds = 3): Promise<Clip | null> {
  for (const source of [fromPexels, fromPixabay]) {
    try {
      const clip = await source(query, minSeconds);
      if (clip) return clip;
    } catch {
      // try the next source
    }
  }
  return null;
}
