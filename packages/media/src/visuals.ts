import { env } from "@content-engine/config";

/** A photo found for a scene, with the credit the licence asks us to show. */
export interface Visual {
  bytes: Buffer;
  contentType: string;
  credit: string;
  source: "wikimedia" | "pexels" | "pixabay";
}

const USER_AGENT = "GoldenGistContentEngine/1.0 (automated video tool)";
/** Licences that allow reuse with credit. Anything else (non-commercial, fair use, unknown) is skipped. */
const OPEN_LICENCE = /^(cc0|pd|public domain|cc[- ]by(?![- ]nc)(?![- ]nd)|cc[- ]by[- ]sa)/i;
const MIN_WIDTH = 700;

interface CommonsPage {
  title: string;
  imageinfo?: Array<{
    thumburl?: string;
    url: string;
    mime: string;
    width: number;
    height: number;
    extmetadata?: Record<string, { value?: string } | undefined>;
  }>;
}

const stripTags = (value: string | undefined) =>
  (value ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Words of 3+ letters in a search, lower case. */
const words = (value: string) =>
  value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3);

/**
 * Picks openly licensed, big-enough photos from a Wikimedia Commons search result that really show the
 * subject: every word of the query must appear in the file name or description (a search for "Tyson Fury"
 * can otherwise return a shirt logo). Exported for tests.
 */
export function pickWikimediaImages(pages: CommonsPage[], query: string, limit = 1): Array<{ url: string; credit: string }> {
  const wanted = words(query);
  const picked: Array<{ url: string; credit: string }> = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info || !["image/jpeg", "image/png"].includes(info.mime) || info.width < MIN_WIDTH) continue;
    const meta = info.extmetadata ?? {};
    const licence = stripTags(meta.LicenseShortName?.value);
    if (!OPEN_LICENCE.test(licence) || meta.NonFree?.value === "true") continue;
    const about = `${page.title} ${stripTags(meta.ImageDescription?.value)}`.toLowerCase();
    if (wanted.length > 0 && !wanted.every((word) => about.includes(word))) continue;
    const artist = stripTags(meta.Artist?.value) || "Unknown";
    picked.push({ url: info.thumburl ?? info.url, credit: `Photo: ${artist.slice(0, 40)} / Wikimedia Commons (${licence})` });
    if (picked.length >= limit) break;
  }
  return picked;
}

/** A possible photo for a scene: a small preview to check it, and the full-size file to use if it fits. */
export interface VisualCandidate {
  previewUrl: string;
  url: string;
  credit: string;
  source: Visual["source"];
}

async function download(url: string, headers: Record<string, string> = {}): Promise<{ bytes: Buffer; contentType: string }> {
  const response = await fetch(url, { headers: { "user-agent": USER_AGENT, ...headers }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Image download ${response.status}`);
  return { bytes: Buffer.from(await response.arrayBuffer()), contentType: response.headers.get("content-type") ?? "image/jpeg" };
}

/** Wikimedia thumbnails can be requested at any width by changing the size in their URL. */
export function wikimediaPreview(thumbUrl: string, width = 400): string {
  return thumbUrl.replace(/\/(\d+)px-([^/]+)$/, `/${width}px-$2`);
}

async function wikimediaCandidates(query: string, max: number): Promise<VisualCandidate[]> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrnamespace: "6",
    gsrsearch: `${query} filetype:bitmap`,
    gsrlimit: "30",
    prop: "imageinfo",
    iiprop: "url|mime|size|extmetadata",
    iiurlwidth: "1080",
  });
  const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
    headers: { "user-agent": USER_AGENT },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) return [];
  const body = (await response.json()) as { query?: { pages?: Record<string, CommonsPage & { index?: number }> } };
  const pages = Object.values(body.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return pickWikimediaImages(pages, query, max).map((picked) => ({
    previewUrl: wikimediaPreview(picked.url),
    url: picked.url,
    credit: picked.credit,
    source: "wikimedia" as const,
  }));
}

async function pexelsCandidates(query: string, max: number): Promise<VisualCandidate[]> {
  const key = env().PEXELS_API_KEY;
  if (!key) return [];
  const response = await fetch(
    `https://api.pexels.com/v1/search?${new URLSearchParams({ query, orientation: "portrait", per_page: String(Math.max(3, max)) })}`,
    { headers: { authorization: key }, signal: AbortSignal.timeout(15_000) },
  );
  if (!response.ok) return [];
  const body = (await response.json()) as { photos?: Array<{ photographer: string; src: { large2x: string; medium: string } }> };
  return (body.photos ?? []).slice(0, max).map((photo) => ({
    previewUrl: photo.src.medium,
    url: photo.src.large2x,
    credit: `Photo: ${photo.photographer} / Pexels`,
    source: "pexels" as const,
  }));
}

async function pixabayCandidates(query: string, max: number): Promise<VisualCandidate[]> {
  const key = env().PIXABAY_API_KEY;
  if (!key) return [];
  const response = await fetch(
    `https://pixabay.com/api/?${new URLSearchParams({ key, q: query, image_type: "photo", orientation: "vertical", per_page: String(Math.max(3, max)), safesearch: "true" })}`,
    { signal: AbortSignal.timeout(15_000) },
  );
  if (!response.ok) return [];
  const body = (await response.json()) as { hits?: Array<{ user?: string; largeImageURL: string; webformatURL: string }> };
  return (body.hits ?? []).slice(0, max).map((hit) => ({
    previewUrl: hit.webformatURL,
    url: hit.largeImageURL,
    credit: `Photo: ${hit.user ?? "Pixabay contributor"} / Pixabay`,
    source: "pixabay" as const,
  }));
}

/**
 * Possible photos for a scene, best sources first. Stock libraries (Pexels, Pixabay) are only searched when
 * `allowStock` is set: they never have the real person or place, so for a named subject they would show a stranger.
 * Never throws; a failed source is skipped.
 */
export async function findVisualCandidates(
  query: string,
  options: { max?: number; allowStock?: boolean } = {},
): Promise<VisualCandidate[]> {
  const max = options.max ?? 6;
  const sources = options.allowStock ? [wikimediaCandidates, pexelsCandidates, pixabayCandidates] : [wikimediaCandidates];
  const found: VisualCandidate[] = [];
  for (const source of sources) {
    if (found.length >= max) break;
    try {
      found.push(...(await source(query, max - found.length)));
    } catch {
      // try the next source
    }
  }
  return found.slice(0, max);
}

/** Downloads a small preview for checking; null if it fails or is too big to send for a check. */
export async function downloadPreview(url: string): Promise<{ bytes: Buffer; contentType: string } | null> {
  try {
    const file = await download(url);
    return file.bytes.length > 3_500_000 ? null : file;
  } catch {
    return null;
  }
}

/** Downloads the full-size photo of a candidate that passed the check. */
export async function downloadVisual(candidate: VisualCandidate): Promise<Visual | null> {
  try {
    return { ...(await download(candidate.url)), credit: candidate.credit, source: candidate.source };
  } catch {
    return null;
  }
}
