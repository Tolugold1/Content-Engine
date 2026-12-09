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

/** Finds generic stock footage (a crowd, a stadium, a street) on Pexels. Null when there is no key or no match. */
export async function findClip(query: string, minSeconds = 3): Promise<Clip | null> {
  const key = env().PEXELS_API_KEY;
  if (!key) return null;
  try {
    const search = await fetch(
      `https://api.pexels.com/videos/search?${new URLSearchParams({ query, orientation: "portrait", size: "medium", per_page: "8" })}`,
      {
        headers: { authorization: key },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!search.ok) return null;
    const picked = pickPexelsClip(((await search.json()) as { videos?: PexelsVideo[] }).videos ?? [], minSeconds);
    if (!picked) return null;
    const file = await fetch(picked.url, { signal: AbortSignal.timeout(60_000) });
    if (!file.ok) return null;
    const bytes = Buffer.from(await file.arrayBuffer());
    return bytes.length > MAX_CLIP_BYTES ? null : { bytes, credit: picked.credit };
  } catch {
    return null; // a missing clip never stops a video
  }
}
