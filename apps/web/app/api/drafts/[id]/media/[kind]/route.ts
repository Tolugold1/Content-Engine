import { getRepository } from "@content-engine/db";
import { getStorage } from "@content-engine/media";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { handle, problem } from "@/lib/api";
import { renderPosterSvg } from "@/lib/poster";

const Kind = z.enum(["video", "still"]);
const SAMPLE_VIDEO = path.join(process.cwd(), "public", "sample", "golden-gist-sample.mp4");
/** Links are good for 2 hours and identical within each hour, so the browser reuses files it already has. */
const LINK_SECONDS = 7_200;
const STABLE_SECONDS = 3_600;

/**
 * GET /api/drafts/:id/media/:kind[?download=1]
 * Redirects to a signed R2 link (inline, or as a download). Reads only the file keys, not the whole draft,
 * and the redirect itself is cacheable, so cards and the player open quickly.
 * In sample mode it serves the bundled sample clip and a generated still.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; kind: string }> }) {
  return handle(async () => {
    const { id, kind: rawKind } = await params;
    const kind = Kind.parse(rawKind);
    const draft = await getRepository().getDraftMedia(id);
    if (!draft) return problem(404, "Draft not found");
    const key = draft.media[kind];
    if (!key) return problem(409, "Not rendered yet", `This draft has no ${kind} yet.`);

    const download = new URL(request.url).searchParams.get("download") === "1";
    const sample = key.startsWith("sample:");
    const extension = kind === "video" ? "mp4" : sample ? "svg" : key.endsWith(".jpg") ? "jpg" : "png";
    const filename = `golden-gist-${draft.slug}.${extension}`;

    if (sample) {
      const poster = kind === "still" ? await getRepository().getDraft(id) : null;
      const body = poster ? renderPosterSvg(poster) : new Uint8Array(await readFile(SAMPLE_VIDEO));
      return new Response(body, {
        headers: {
          "content-type": kind === "video" ? "video/mp4" : "image/svg+xml; charset=utf-8",
          "content-disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
          "cache-control": "private, max-age=300",
        },
      });
    }

    const url = await getStorage().signedUrl(key, {
      expiresInSeconds: LINK_SECONDS,
      stableForSeconds: STABLE_SECONDS,
      ...(download ? { downloadName: filename } : {}),
    });
    // Cache the redirect for less than the link lives, so a cached redirect never points at an expired link.
    return new Response(null, {
      status: 302,
      headers: { location: url, "cache-control": `private, max-age=${LINK_SECONDS - STABLE_SECONDS - 600}` },
    });
  });
}
