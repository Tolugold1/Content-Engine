import type { AutoPostPlatform } from "./costs";

/**
 * A social account the app can post to. The app keys (client id and secret) come from the developer app you create
 * on each platform; the tokens come from signing in with "Connect" on the dashboard. Stored only in the database,
 * never sent to the browser.
 */
export interface PlatformConnection {
  platform: AutoPostPlatform;
  /** The developer app's id (YouTube client id, Instagram app id, TikTok client key). */
  clientId: string | null;
  clientSecret: string | null;
  /** Who you signed in as, for the dashboard ("@goldengist"). */
  accountName: string | null;
  /** The platform's id for the account (needed to publish on Instagram). */
  accountId: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  /** When the access token stops working (ISO), if the platform says. */
  expiresAt: string | null;
  connectedAt: string | null;
  updatedAt: string;
}

/** What the dashboard may see about a connection: no secrets or tokens. */
export interface ConnectionStatus {
  platform: AutoPostPlatform;
  /** The developer app's keys are set (here or in .env), so "Connect" can work. */
  hasAppKeys: boolean;
  /** Signed in and ready to post. */
  connected: boolean;
  accountName: string | null;
  connectedAt: string | null;
  /** A short note when something needs attention (e.g. an expired sign-in). */
  note: string | null;
}

export function emptyConnection(platform: AutoPostPlatform, now = new Date().toISOString()): PlatformConnection {
  return {
    platform,
    clientId: null,
    clientSecret: null,
    accountName: null,
    accountId: null,
    accessToken: null,
    refreshToken: null,
    expiresAt: null,
    connectedAt: null,
    updatedAt: now,
  };
}
