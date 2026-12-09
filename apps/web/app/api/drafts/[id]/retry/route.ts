import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { reviews } from "@/lib/service";

/**
 * POST /api/drafts/:id/retry — reruns voice and render for a draft that failed there.
 * 202 (runs in the background), 404 unknown draft, 422 when it isn't retryable
 * (not failed, or blocked by the claim check). A second call while it runs gets 422.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const draft = await reviews().retryDraft((await params).id);
    return NextResponse.json({ data: draft }, { status: 202 });
  });
}
