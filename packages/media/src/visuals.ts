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

async function download(url: string, headers: Record<string, string> = {}): Promise<{ bytes: Buffer; contentType: string }> {
  const response = await fetch(url, { headers: { "user-agent": USER_AGENT, ...headers }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Image download ${response.status}`);
  return { bytes: Buffer.from(await response.arrayBuffer()), contentType: response.headers.get("content-type") ?? "image/jpeg" };
}

async function fromWikimedia(query: string, count: number): Promise<Visual[]> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrnamespace: "6",
    gsrsearch: `${query} filetype:bitmap`,
    gsrlimit: "20",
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
  const found: Visual[] = [];
  for (const picked of pickWikimediaImages(pages, query, count)) {
    try {
      found.push({ ...(await download(picked.url)), credit: picked.credit, source: "wikimedia" });
    } catch {
      // skip a file that will not download
    }
  }
  return found;
}

async function fromPexels(query: string, count: number): Promise<Visual[]> {
  const key = env().PEXELS_API_KEY;
  if (!key) return [];
  const response = await fetch(
    `https://api.pexels.com/v1/search?${new URLSearchParams({ query, orientation: "portrait", per_page: String(Math.max(3, count)) })}`,
    {
      headers: { authorization: key },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) return [];
  const body = (await response.json()) as { photos?: Array<{ photographer: string; src: { large2x: string } }> };
  const found: Visual[] = [];
  for (const photo of (body.photos ?? []).slice(0, count)) {
    try {
      found.push({ ...(await download(photo.src.large2x)), credit: `Photo: ${photo.photographer} / Pexels`, source: "pexels" });
    } catch {
      // skip a photo that will not download
    }
  }
  return found;
}

async function fromPixabay(query: string, count: number): Promise<Visual[]> {
  const key = env().PIXABAY_API_KEY;
  if (!key) return [];
  const response = await fetch(
    `https://pixabay.com/api/?${new URLSearchParams({ key, q: query, image_type: "photo", orientation: "vertical", per_page: String(Math.max(3, count)), safesearch: "true" })}`,
    { signal: AbortSignal.timeout(15_000) },
  );
  if (!response.ok) return [];
  const body = (await response.json()) as { hits?: Array<{ user?: string; largeImageURL: string }> };
  const found: Visual[] = [];
  for (const hit of (body.hits ?? []).slice(0, count)) {
    try {
      found.push({
        ...(await download(hit.largeImageURL)),
        credit: `Photo: ${hit.user ?? "Pixabay contributor"} / Pixabay`,
        source: "pixabay",
      });
    } catch {
      // skip a photo that will not download
    }
  }
  return found;
}

/**
 * Finds up to `count` different photos for a scene so the video can cut between them: Wikimedia Commons
 * first (real people and places), then Pexels and Pixabay stock if keys are set. Returns fewer, or none, rather than
 * throwing, so a missing photo never stops a video.
 */
export async function findVisuals(query: string, count = 1): Promise<Visual[]> {
  const found: Visual[] = [];
  for (const source of [fromWikimedia, fromPexels, fromPixabay]) {
    if (found.length >= count) break;
    try {
      found.push(...(await source(query, count - found.length)));
    } catch {
      // try the next source
    }
  }
  return found.slice(0, count);
}
