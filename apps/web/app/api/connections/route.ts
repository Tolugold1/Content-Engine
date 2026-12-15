import { connectionStatuses, redirectUri } from "@content-engine/publishers";
import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { appUrl, connectionStore } from "@/lib/connections";

/** GET /api/connections — each platform's connection status and the callback address to register. No secrets. */
export async function GET() {
  return handle(async () => {
    const statuses = await connectionStatuses(connectionStore());
    return NextResponse.json({ data: statuses.map((status) => ({ ...status, redirectUri: redirectUri(appUrl(), status.platform) })) });
  });
}
