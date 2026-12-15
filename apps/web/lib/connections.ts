import { env } from "@content-engine/config";
import { AUTO_POST_PLATFORMS, type AutoPostPlatform } from "@content-engine/core";
import { getRepository } from "@content-engine/db";
import { ConnectError, isAutoPostPlatform } from "@content-engine/publishers";
import { NextResponse } from "next/server";
import { z } from "zod";

/** The database holds the connections; the publishers package only needs these three methods. */
export const connectionStore = () => getRepository();

/** The public address of the dashboard; the platforms send the browser back here. */
export const appUrl = () => env().APP_URL;

/** Cookie that ties a sign-in to the browser that started it (stops forged callbacks). */
export const stateCookie = (platform: AutoPostPlatform) => `ce_connect_${platform}`;

export function parsePlatform(value: string): AutoPostPlatform {
  if (!isAutoPostPlatform(value))
    throw new z.ZodError([{ code: "custom", path: ["platform"], message: `Use one of ${AUTO_POST_PLATFORMS.join(", ")}`, input: value }]);
  return value;
}

/** Back to Settings with a message, for the browser steps of connecting. */
export function backToSettings(result: { connected?: string; error?: string }): NextResponse {
  const url = new URL("/settings", appUrl());
  if (result.connected) url.searchParams.set("connected", result.connected);
  if (result.error) url.searchParams.set("connectError", result.error.slice(0, 300));
  url.hash = "connected-accounts";
  return NextResponse.redirect(url);
}

export function connectErrorMessage(error: unknown): string {
  if (error instanceof ConnectError) return error.message;
  if (error instanceof z.ZodError) return "That platform isn't supported.";
  console.error("[connect]", error);
  return "Connecting failed. Try again.";
}
