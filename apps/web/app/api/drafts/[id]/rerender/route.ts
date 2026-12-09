import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { reviews } from "@/lib/service";

/**
 * POST /api/drafts/:id/rerender — renders the video again (new voice, same script) so uploaded footage shows up.
 * 202 (runs in the background); 404 unknown draft; 422 when the draft is not waiting for review or failed.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => NextResponse.json({ data: await reviews().rerenderDraft((await params).id) }, { status: 202 }));
}
