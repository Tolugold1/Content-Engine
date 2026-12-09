import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { getJobs } from "@/lib/data";

/** GET /api/jobs — scans and videos in progress or finished in the last 24 hours, newest first. */
export async function GET() {
  return handle(async () => NextResponse.json({ data: await getJobs() }));
}
