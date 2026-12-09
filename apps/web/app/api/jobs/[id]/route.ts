import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { jobs } from "@/lib/service";

/** DELETE /api/jobs/:id — removes a finished or failed job from the Activity list. 204; 422 if it is still running or gone. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    await jobs().remove((await params).id);
    return new NextResponse(null, { status: 204 });
  });
}
