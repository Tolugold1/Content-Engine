import { getRepository } from "@content-engine/db";
import { reviews } from "@/lib/service";
import { NextResponse } from "next/server";
import { handle, problem } from "@/lib/api";

/** GET /api/drafts/:id — one draft with claims, evidence, review, posts, metrics and timeline. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const draft = await getRepository().getDraft((await params).id);
    return draft ? NextResponse.json({ data: draft }) : problem(404, "Draft not found");
  });
}

/** DELETE /api/drafts/:id — discards a failed draft. 204; 404 unknown; 422 when the draft is not failed. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    await reviews().discardDraft((await params).id);
    return new NextResponse(null, { status: 204 });
  });
}
