import { connectionStatuses, disconnect, saveAppKeys } from "@content-engine/publishers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, readJson } from "@/lib/api";
import { connectionStore, parsePlatform } from "@/lib/connections";

const Keys = z.object({ clientId: z.string().max(500).optional(), clientSecret: z.string().max(500).optional() });
type Params = { params: Promise<{ platform: string }> };

async function statusOf(platform: string) {
  return (await connectionStatuses(connectionStore())).find((status) => status.platform === platform);
}

/** PUT /api/connections/:platform — saves the developer app's keys. Blank fields keep what is saved. */
export async function PUT(request: Request, { params }: Params) {
  return handle(async () => {
    const platform = parsePlatform((await params).platform);
    await saveAppKeys(connectionStore(), platform, await readJson(request, Keys));
    return NextResponse.json({ data: await statusOf(platform) });
  });
}

/** DELETE /api/connections/:platform — signs the account out. The app keys stay. */
export async function DELETE(_request: Request, { params }: Params) {
  return handle(async () => {
    const platform = parsePlatform((await params).platform);
    await disconnect(connectionStore(), platform);
    return NextResponse.json({ data: await statusOf(platform) });
  });
}
