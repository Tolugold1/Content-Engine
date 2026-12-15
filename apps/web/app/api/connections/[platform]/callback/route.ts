import { completeConnection, OAUTH } from "@content-engine/publishers";
import { cookies } from "next/headers";
import { timingSafeEqual } from "node:crypto";
import { assertOwner } from "@/lib/auth/session";
import { appUrl, backToSettings, connectErrorMessage, connectionStore, parsePlatform, stateCookie } from "@/lib/connections";

function sameState(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** GET /api/connections/:platform/callback — where the platform sends you back after you allow access. */
export async function GET(request: Request, { params }: { params: Promise<{ platform: string }> }) {
  try {
    await assertOwner();
    const platform = parsePlatform((await params).platform);
    const label = OAUTH[platform].label;
    const query = new URL(request.url).searchParams;
    const jar = await cookies();
    const expected = jar.get(stateCookie(platform))?.value;
    jar.delete({ name: stateCookie(platform), path: "/api/connections" });

    const denied = query.get("error_description") ?? query.get("error");
    if (denied) return backToSettings({ error: `${label} said: ${denied}` });
    const state = query.get("state") ?? "";
    if (!expected || !sameState(state, expected))
      return backToSettings({ error: `The ${label} sign-in expired or came from elsewhere. Press Connect again.` });
    const code = query.get("code");
    if (!code) return backToSettings({ error: `${label} sent no sign-in code. Press Connect again.` });

    // Instagram adds "#_" to the code; it is not part of it.
    const account = await completeConnection(connectionStore(), platform, code.replace(/#_$/, ""), appUrl());
    return backToSettings({ connected: account ? `${label} (${account})` : label });
  } catch (error) {
    return backToSettings({ error: connectErrorMessage(error) });
  }
}
