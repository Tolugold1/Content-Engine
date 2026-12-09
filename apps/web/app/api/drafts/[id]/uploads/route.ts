import { UPLOAD_LIMITS } from "@content-engine/core";
import { getStorage, mediaKeys } from "@content-engine/media";
import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, problem } from "@/lib/api";
import { reviews } from "@/lib/service";

const Scene = z.coerce.number().int().min(0).max(20);
const EXTENSION = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4" } as const;

/**
 * POST /api/drafts/:id/uploads?scene=N — multipart form with one `file` (JPEG, PNG, WebP or MP4, up to 50 MB).
 * Your own photo or clip then plays behind that scene the next time the video is rendered.
 * 201 with the draft; 400 bad input; 413 too large; 415 wrong type; 422 when the draft can no longer change.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const id = (await params).id;
    const scene = Scene.parse(new URL(request.url).searchParams.get("scene"));
    const file = (await request.formData()).get("file");
    if (!(file instanceof File)) return problem(400, "Invalid request", "Send the photo or clip as a form field named file.");
    const kind = UPLOAD_LIMITS.types[file.type as keyof typeof UPLOAD_LIMITS.types];
    if (!kind) return problem(415, "Unsupported file", "Use a JPEG, PNG, WebP photo or an MP4 clip.");
    if (file.size > UPLOAD_LIMITS.maxBytes) return problem(413, "File too large", "The limit is 50 MB.");

    const draft = await reviews().attachUpload(id, scene, async () => {
      const key = mediaKeys.upload(id, scene, EXTENSION[file.type as keyof typeof EXTENSION]);
      await getStorage().put(key, new Uint8Array(await file.arrayBuffer()), file.type);
      return { key, kind, name: file.name.slice(0, 120) };
    });
    return NextResponse.json({ data: draft }, { status: 201 });
  });
}

/** DELETE /api/drafts/:id/uploads?scene=N — removes your upload from that scene. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const scene = Scene.parse(new URL(request.url).searchParams.get("scene"));
    return NextResponse.json({ data: await reviews().removeUpload((await params).id, scene) });
  });
}
