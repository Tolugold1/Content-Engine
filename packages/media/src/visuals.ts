import { env } from "@content-engine/config";

/** A photo found for a scene, with the credit the licence asks us to show. */
export interface Visual {
  bytes: Buffer;
  contentType: string;
  credit: string;
  source: "wikimedia" | "pexels";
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

/** Chooses the first openly licensed, big-enough photo from a Wikimedia Commons search result. Exported for tests. */
export function pickWikimediaImage(pages: CommonsPage[]): { url: string; credit: string } | null {
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info || !["image/jpeg", "image/png"].includes(info.mime) || info.width < MIN_WIDTH) continue;
    const meta = info.extmetadata ?? {};
    const licence = stripTags(meta.LicenseShortName?.value);
    if (!OPEN_LICENCE.test(licence) || meta.NonFree?.value === "true") continue;
    const artist = stripTags(meta.Artist?.value) || "Unknown";
    return { url: info.thumburl ?? info.url, credit: `Photo: ${artist.slice(0, 40)} / Wikimedia Commons (${licence})` };
  }
  return null;
}

async function download(url: string, headers: Record<string, string> = {}): Promise<{ bytes: Buffer; contentType: string }> {
  const response = await fetch(url, { headers: { "user-agent": USER_AGENT, ...headers }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Image download ${response.status}`);
  return { bytes: Buffer.from(await response.arrayBuffer()), contentType: response.headers.get("content-type") ?? "image/jpeg" };
}

async function fromWikimedia(query: string): Promise<Visual | null> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrnamespace: "6",
    gsrsearch: `${query} filetype:bitmap`,
    gsrlimit: "12",
    prop: "imageinfo",
    iiprop: "url|mime|size|extmetadata",
    iiurlwidth: "1080",
  });
  const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
    headers: { "user-agent": USER_AGENT },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { query?: { pages?: Record<string, CommonsPage & { index?: number }> } };
  const pages = Object.values(body.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const picked = pickWikimediaImage(pages);
  if (!picked) return null;
  return { ...(await download(picked.url)), credit: picked.credit, source: "wikimedia" };
}

async function fromPexels(query: string): Promise<Visual | null> {
  const key = env().PEXELS_API_KEY;
  if (!key) return null;
  const response = await fetch(
    `https://api.pexels.com/v1/search?${new URLSearchParams({ query, orientation: "portrait", per_page: "3" })}`,
    {
      headers: { authorization: key },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) return null;
  const body = (await response.json()) as { photos?: Array<{ photographer: string; src: { large2x: string } }> };
  const photo = body.photos?.[0];
  if (!photo) return null;
  return { ...(await download(photo.src.large2x)), credit: `Photo: ${photo.photographer} / Pexels`, source: "pexels" };
}

/**
 * Finds a photo for a scene: Wikimedia Commons first (real people and places),
 * then Pexels stock if a key is set. Returns null rather than throwing, so a
 * missing photo never stops a video.
 */
export async function findVisual(query: string): Promise<Visual | null> {
  for (const source of [fromWikimedia, fromPexels]) {
    try {
      const found = await source(query);
      if (found) return found;
    } catch {
      // try the next source
    }
  }
  return null;
}
