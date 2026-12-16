import { env } from "@content-engine/config";

/** A short stock clip for a scene, with the credit Pexels asks us to show. */
export interface Clip {
  bytes: Buffer;
  credit: string;
}

interface PexelsVideo {
  duration: number;
  image?: string;
  user?: { name?: string };
  video_files: Array<{ file_type?: string; width?: number | null; height?: number | null; link: string }>;
}

const MAX_CLIP_BYTES = 25 * 1024 * 1024;

/** A possible stock clip: a still preview to check it, and the file to download if it fits. */
export interface ClipCandidate {
  url: string;
  credit: string;
  previewUrl: string | null;
}

/**
 * Chooses a portrait MP4 file of 540 to 1080 pixels wide (sharp enough for a phone, small enough to
 * download and render quickly) from a Pexels video search result. Exported for tests.
 */
export function pickPexelsClip(videos: PexelsVideo[], minSeconds = 3): ClipCandidate | null {
  return pexelsClips(videos, minSeconds, 1)[0] ?? null;
}

function pexelsClips(videos: PexelsVideo[], minSeconds: number, max: number): ClipCandidate[] {
  const found: ClipCandidate[] = [];
  for (const video of videos) {
    if (found.length >= max) break;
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
    if (best)
      found.push({
        url: best.link,
        credit: `Video: ${video.user?.name ?? "Pexels contributor"} / Pexels`,
        previewUrl: video.image ?? null,
      });
  }
  return found;
}

interface PixabayHit {
  duration: number;
  user?: string;
  videos: Record<"large" | "medium" | "small" | "tiny", { url: string; width: number; height: number; size: number; thumbnail?: string }>;
}

/** Prefers the large (1080p) file, falling back to smaller ones, within the download size cap. Exported for tests. */
export function pickPixabayClip(hits: PixabayHit[], minSeconds = 3): ClipCandidate | null {
  return pixabayClips(hits, minSeconds, 1)[0] ?? null;
}

function pixabayClips(hits: PixabayHit[], minSeconds: number, max: number): ClipCandidate[] {
  const found: ClipCandidate[] = [];
  for (const hit of hits) {
    if (found.length >= max) break;
    if (hit.duration < Math.max(3, minSeconds) || hit.duration > 40) continue;
    const file = [hit.videos.large, hit.videos.medium, hit.videos.small].find(
      (candidate) => candidate?.url && candidate.size <= MAX_CLIP_BYTES,
    );
    if (file)
      found.push({
        url: file.url,
        credit: `Video: ${hit.user ?? "Pixabay contributor"} / Pixabay`,
        previewUrl: hit.videos.medium?.thumbnail ?? hit.videos.small?.thumbnail ?? null,
      });
  }
  return found;
}

async function download(url: string): Promise<Buffer | null> {
  const file = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!file.ok) return null;
  const bytes = Buffer.from(await file.arrayBuffer());
  return bytes.length > MAX_CLIP_BYTES ? null : bytes;
}

async function pexelsCandidates(query: string, minSeconds: number, max: number): Promise<ClipCandidate[]> {
  const key = env().PEXELS_API_KEY;
  if (!key) return [];
  const search = await fetch(
    `https://api.pexels.com/videos/search?${new URLSearchParams({ query, orientation: "portrait", size: "medium", per_page: "10" })}`,
    { headers: { authorization: key }, signal: AbortSignal.timeout(15_000) },
  );
  if (!search.ok) return [];
  return pexelsClips(((await search.json()) as { videos?: PexelsVideo[] }).videos ?? [], minSeconds, max);
}

async function pixabayCandidates(query: string, minSeconds: number, max: number): Promise<ClipCandidate[]> {
  const key = env().PIXABAY_API_KEY;
  if (!key) return [];
  const search = await fetch(
    `https://pixabay.com/api/videos/?${new URLSearchParams({ key, q: query, per_page: "10", safesearch: "true" })}`,
    {
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!search.ok) return [];
  return pixabayClips(((await search.json()) as { hits?: PixabayHit[] }).hits ?? [], minSeconds, max);
}

/**
 * Possible generic stock clips (a crowd, a stadium, a street): Pexels first, then Pixabay. Empty when no key
 * is set or nothing matches; never throws.
 */
export async function findClipCandidates(query: string, minSeconds = 3, max = 4): Promise<ClipCandidate[]> {
  const found: ClipCandidate[] = [];
  for (const source of [pexelsCandidates, pixabayCandidates]) {
    if (found.length >= max) break;
    try {
      found.push(...(await source(query, minSeconds, max - found.length)));
    } catch {
      // try the next source
    }
  }
  return found.slice(0, max);
}

/** Downloads a chosen clip; null if it fails or is too big. */
export async function downloadClip(candidate: ClipCandidate): Promise<Clip | null> {
  try {
    const bytes = await download(candidate.url);
    return bytes ? { bytes, credit: candidate.credit } : null;
  } catch {
    return null;
  }
}

/** The first matching clip, unchecked. Kept for callers that don't check relevance. */
export async function findClip(query: string, minSeconds = 3): Promise<Clip | null> {
  for (const candidate of await findClipCandidates(query, minSeconds, 2)) {
    const clip = await downloadClip(candidate);
    if (clip) return clip;
  }
  return null;
}
