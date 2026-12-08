import { getSettingsView, saveCosts } from "@content-engine/services";
import { NextResponse } from "next/server";
import { handle } from "@/lib/api";

/** GET /api/settings — the cost settings in force, and when they were last saved (null = .env default). */
export async function GET() {
  return handle(async () => NextResponse.json({ data: await getSettingsView() }));
}

/** PUT /api/settings — replaces every cost setting in one write. 400 with the issues when invalid. */
export async function PUT(request: Request) {
  return handle(async () => NextResponse.json({ data: await saveCosts(await request.json()) }));
}
