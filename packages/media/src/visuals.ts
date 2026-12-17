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
export function pickWikimediaImages(pages: CommonsPage[], query: string, limit = 1): Array<{ url: string; credit: string; label: string }> {
  const wanted = words(query);
  const picked: Array<{ url: string; credit: string; label: string }> = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info || !["image/jpeg", "image/png"].includes(info.mime) || info.width < MIN_WIDTH) continue;
    const meta = info.extmetadata ?? {};
    const licence = stripTags(meta.LicenseShortName?.value);
    if (!OPEN_LICENCE.test(licence) || meta.NonFree?.value === "true") continue;
    const about = `${page.title} ${stripTags(meta.ImageDescription?.value)}`.toLowerCase();
    if (wanted.length > 0 && !wanted.every((word) => about.includes(word))) continue;
    const artist = stripTags(meta.Artist?.value) || "Unknown";
    const label = `${page.title.replace(/^File:/, "").replace(/\.\w+$/, "")}. ${stripTags(meta.ImageDescription?.value)}`
      .slice(0, 200)
      .trim();
    picked.push({ url: info.thumburl ?? info.url, credit: `Photo: ${artist.slice(0, 40)} / Wikimedia Commons (${licence})`, label });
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
  /** What the file says it shows (Wikimedia title and description, stock alt text). Used to know who is pictured. */
  label: string;
}

/** Wikimedia's "slow down" answers: HTTP 429/503, or a 200 whose body says the search is busy or rate limited. */
export function isThrottled(status: number, body: string): boolean {
  return (
    status === 429 ||
    status === 503 ||
    /too many requests|cirrussearch-too-busy|"code":\s*"(ratelimited|maxlag)"|search is currently too busy/i.test(body.slice(0, 2_000))
  );
}

const WIKIMEDIA = /(^|\.)(wikimedia|wikipedia)\.org$/;
let lastWikimediaCall = 0;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Fetch with Wikimedia's etiquette: one request at a time with a short gap, and patient retries when it asks us to
 * slow down (it rate limits busy servers and treats a burst as abuse). Other hosts are fetched as normal.
 */
async function politeFetch(url: string, init: RequestInit & { timeoutMs: number }, attempts = 4): Promise<Response> {
  const isWikimedia = WIKIMEDIA.test(new URL(url).hostname);
  for (let attempt = 1; ; attempt += 1) {
    if (isWikimedia) {
      const wait = lastWikimediaCall + 400 - Date.now();
      if (wait > 0) await sleep(wait);
      lastWikimediaCall = Date.now();
    }
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(init.timeoutMs) });
    if (!isWikimedia || attempt >= attempts) return response;
    const type = response.headers.get("content-type") ?? "";
    const peek = response.ok && !type.includes("json") && !type.startsWith("text") ? "" : await response.clone().text();
    if (!isThrottled(response.status, peek)) return response;
    const retryAfter = Number(response.headers.get("retry-after"));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 20) * 1000 : 1_500 * 2 ** (attempt - 1));
  }
}

async function download(url: string, headers: Record<string, string> = {}): Promise<{ bytes: Buffer; contentType: string }> {
  const response = await politeFetch(url, { headers: { "user-agent": USER_AGENT, ...headers }, timeoutMs: 30_000 });
  if (!response.ok) throw new Error(`Image download ${response.status}`);
  return { bytes: Buffer.from(await response.arrayBuffer()), contentType: response.headers.get("content-type") ?? "image/jpeg" };
}

/** Wikimedia thumbnails by width; 500 is one of the standard sizes Commons serves without throttling. */
export function wikimediaPreview(thumbUrl: string, width = 500): string {
  return thumbUrl.replace(/\/(\d+)px-([^/]+)$/, `/${width}px-$2`);
}

/**
 * The main photo of the Wikipedia article about the subject ("Bola Tinubu", "Ghana Parliament"): the most on-subject
 * picture there is, found by a direct page lookup rather than a search, so it still works when Commons search is busy.
 * Only used when the file on Commons carries an open licence.
 */
async function wikipediaLeadCandidate(query: string): Promise<VisualCandidate[]> {
  const page = await politeFetch(
    `https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: "query", format: "json", redirects: "1", titles: query, prop: "pageimages", piprop: "name" })}`,
    { headers: { "user-agent": USER_AGENT }, timeoutMs: 15_000 },
  );
  if (!page.ok) return [];
  const found = (await page.json()) as { query?: { pages?: Record<string, { title?: string; pageimage?: string; missing?: string }> } };
  const article = Object.values(found.query?.pages ?? {}).find((item) => item.pageimage && item.missing === undefined);
  if (!article?.pageimage) return [];

  const info = await politeFetch(
    `https://commons.wikimedia.org/w/api.php?${new URLSearchParams({
      action: "query",
      format: "json",
      titles: `File:${article.pageimage}`,
      prop: "imageinfo",
      iiprop: "url|mime|size|extmetadata",
      iiurlwidth: "1280",
    })}`,
    { headers: { "user-agent": USER_AGENT }, timeoutMs: 15_000 },
  );
  if (!info.ok) return [];
  const body = (await info.json()) as { query?: { pages?: Record<string, CommonsPage> } };
  // The file belongs to the article, so it shows the subject: no need for its name to repeat the query.
  return pickWikimediaImages(Object.values(body.query?.pages ?? {}), "", 1).map((picked) => ({
    previewUrl: picked.url,
    url: picked.url,
    credit: picked.credit,
    source: "wikimedia" as const,
    label: `${article.title ?? query}: the main photo of the Wikipedia article about ${article.title ?? query}. ${picked.label}`.slice(
      0,
      240,
    ),
  }));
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
    // A standard thumbnail width: Commons serves those from cache and throttles odd sizes.
    iiurlwidth: "1280",
  });
  // Search is the part Commons throttles most; two tries, then move on (the Wikipedia photo usually covers it).
  const response = await politeFetch(
    `https://commons.wikimedia.org/w/api.php?${params}`,
    { headers: { "user-agent": USER_AGENT }, timeoutMs: 20_000 },
    2,
  );
  if (!response.ok) return [];
  const body = (await response.json()) as {
    error?: { code?: string };
    query?: { pages?: Record<string, CommonsPage & { index?: number }> };
  };
  if (body.error) {
    console.warn(`[visuals] Wikimedia search for "${query}" failed: ${body.error.code ?? "unknown error"}`);
    return [];
  }
  const pages = Object.values(body.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return pickWikimediaImages(pages, query, max).map((picked) => ({
    // Checked and used at the same size, so each Commons file is downloaded once (Commons throttles hard).
    previewUrl: picked.url,
    url: picked.url,
    credit: picked.credit,
    source: "wikimedia" as const,
    label: picked.label,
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
  const body = (await response.json()) as {
    photos?: Array<{ photographer: string; alt?: string; src: { large2x: string; medium: string } }>;
  };
  return (body.photos ?? []).slice(0, max).map((photo) => ({
    label: photo.alt ?? "",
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
  const body = (await response.json()) as { hits?: Array<{ user?: string; tags?: string; largeImageURL: string; webformatURL: string }> };
  return (body.hits ?? []).slice(0, max).map((hit) => ({
    label: hit.tags ?? "",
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
  const key = `${query}|${max}|${options.allowStock ? 1 : 0}`;
  const cached = searchCache.get(key);
  if (cached && cached.at > Date.now() - 10 * 60_000) return cached.found;
  const sources = [
    (q: string) => wikipediaLeadCandidate(q),
    wikimediaCandidates,
    ...(options.allowStock ? [pexelsCandidates, pixabayCandidates] : []),
  ];
  const found: VisualCandidate[] = [];
  for (const source of sources) {
    if (found.length >= max) break;
    try {
      for (const candidate of await source(query, max - found.length)) {
        if (!found.some((item) => item.url === candidate.url)) found.push(candidate);
      }
    } catch (error) {
      console.warn(`[visuals] a photo source failed for "${query}":`, error instanceof Error ? error.message : error);
    }
  }
  const result = found.slice(0, max);
  // Scenes often name the same person; ask the sites once per render.
  searchCache.set(key, { at: Date.now(), found: result });
  return result;
}

const searchCache = new Map<string, { at: number; found: VisualCandidate[] }>();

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
