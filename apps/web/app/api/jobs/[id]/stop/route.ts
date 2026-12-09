import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { jobs } from "@/lib/service";

/**
 * POST /api/jobs/:id/stop — stops a running job. The worker quits at its next step (or mid-render) and a
 * draft that was rendering becomes failed, so it can be retried. 200 with the job; 422 if it is not running.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => NextResponse.json({ data: await jobs().stop((await params).id) }));
}
