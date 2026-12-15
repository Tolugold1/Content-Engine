import { startConnection } from "@content-engine/publishers";
import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { assertOwner } from "@/lib/auth/session";
import { appUrl, backToSettings, connectErrorMessage, connectionStore, parsePlatform, stateCookie } from "@/lib/connections";

/** GET /api/connections/:platform/start — sends the browser to the platform's sign-in page. */
export async function GET(_request: Request, { params }: { params: Promise<{ platform: string }> }) {
  try {
    await assertOwner();
    const platform = parsePlatform((await params).platform);
    const state = randomBytes(24).toString("base64url");
    const response = NextResponse.redirect(await startConnection(connectionStore(), platform, appUrl(), state));
    response.cookies.set(stateCookie(platform), state, {
      path: "/api/connections",
      maxAge: 600,
      httpOnly: true,
      sameSite: "lax",
      secure: appUrl().startsWith("https"),
    });
    return response;
  } catch (error) {
    return backToSettings({ error: connectErrorMessage(error) });
  }
}
