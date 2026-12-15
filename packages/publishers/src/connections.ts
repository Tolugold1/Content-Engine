import { env } from "@content-engine/config";
import {
  AUTO_POST_PLATFORMS,
  emptyConnection,
  type AutoPostPlatform,
  type ConnectionStatus,
  type PlatformConnection,
} from "@content-engine/core";
import { OAUTH, ConnectError, type AppKeys } from "./oauth";
import type { PublishAuth } from "./types";

/** The slice of the repository the connections need. */
export interface ConnectionStore {
  getConnection(platform: AutoPostPlatform): Promise<PlatformConnection | null>;
  listConnections(): Promise<PlatformConnection[]>;
  saveConnection(
    platform: AutoPostPlatform,
    patch: Partial<Omit<PlatformConnection, "platform" | "updatedAt">>,
  ): Promise<PlatformConnection>;
}

export function isAutoPostPlatform(value: string): value is AutoPostPlatform {
  return (AUTO_POST_PLATFORMS as readonly string[]).includes(value);
}

/** App keys from .env, for anyone who prefers setting them there. */
function envKeys(platform: AutoPostPlatform): AppKeys | null {
  const e = env();
  const pairs: Record<AutoPostPlatform, [string | undefined, string | undefined]> = {
    youtube: [e.YOUTUBE_CLIENT_ID, e.YOUTUBE_CLIENT_SECRET],
    instagram: [e.INSTAGRAM_APP_ID, e.INSTAGRAM_APP_SECRET],
    tiktok: [e.TIKTOK_CLIENT_KEY, e.TIKTOK_CLIENT_SECRET],
  };
  const [clientId, clientSecret] = pairs[platform];
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** Keys saved on the dashboard win over .env. */
export function appKeysFor(platform: AutoPostPlatform, row: PlatformConnection | null): AppKeys | null {
  if (row?.clientId && row.clientSecret) return { clientId: row.clientId, clientSecret: row.clientSecret };
  return envKeys(platform);
}

/** The older setup: a YouTube refresh token in .env from `pnpm connect:youtube`. Still honoured. */
function legacyYoutube(platform: AutoPostPlatform, row: PlatformConnection | null): PlatformConnection | null {
  const refreshToken = env().YOUTUBE_REFRESH_TOKEN;
  if (platform !== "youtube" || row?.refreshToken || !refreshToken) return null;
  return { ...(row ?? emptyConnection("youtube")), refreshToken, accountName: row?.accountName ?? "Set in .env" };
}

function isSignedIn(row: PlatformConnection | null): row is PlatformConnection {
  return Boolean(row && (row.accessToken || row.refreshToken));
}

/** Where each platform sends you back after sign-in. Must match the developer app exactly. */
export function redirectUri(appUrl: string, platform: AutoPostPlatform): string {
  return `${appUrl.replace(/\/$/, "")}/api/connections/${platform}/callback`;
}

/** What the dashboard shows: no secrets. */
export async function connectionStatuses(store: ConnectionStore, now = Date.now()): Promise<ConnectionStatus[]> {
  const rows = new Map((await store.listConnections()).map((row) => [row.platform, row]));
  return AUTO_POST_PLATFORMS.map((platform) => {
    const saved = rows.get(platform) ?? null;
    const row = legacyYoutube(platform, saved) ?? saved;
    const hasAppKeys = appKeysFor(platform, row) !== null;
    const connected = isSignedIn(row) && hasAppKeys;
    let note: string | null = null;
    if (isSignedIn(row) && !hasAppKeys) note = "The app keys are missing; add them and connect again.";
    else if (connected && !row.refreshToken && row.expiresAt && Date.parse(row.expiresAt) < now) {
      note = "The sign-in has expired. Connect again.";
    }
    return {
      platform,
      hasAppKeys,
      connected: connected && note === null,
      accountName: row?.accountName ?? null,
      connectedAt: row?.connectedAt ?? null,
      note,
    };
  });
}

/** Platforms ready to post to right now. */
export async function connectedPlatforms(store: ConnectionStore): Promise<AutoPostPlatform[]> {
  return (await connectionStatuses(store)).filter((status) => status.connected).map((status) => status.platform);
}

/** Saves the developer app's keys typed on the dashboard. Blank fields keep what is saved. */
export async function saveAppKeys(
  store: ConnectionStore,
  platform: AutoPostPlatform,
  keys: { clientId?: string; clientSecret?: string },
): Promise<void> {
  const patch: { clientId?: string; clientSecret?: string } = {};
  if (keys.clientId?.trim()) patch.clientId = keys.clientId.trim();
  if (keys.clientSecret?.trim()) patch.clientSecret = keys.clientSecret.trim();
  if (Object.keys(patch).length > 0) await store.saveConnection(platform, patch);
}

/** The sign-in page to send the browser to. Throws if the app keys are missing. */
export async function startConnection(store: ConnectionStore, platform: AutoPostPlatform, appUrl: string, state: string): Promise<string> {
  const keys = appKeysFor(platform, await store.getConnection(platform));
  if (!keys) throw new ConnectError(platform, `Add the ${OAUTH[platform].label} app keys first.`);
  return OAUTH[platform].authorizeUrl(keys, redirectUri(appUrl, platform), state);
}

/** Finishes sign-in: swaps the code for tokens and saves them. Returns the account name. */
export async function completeConnection(
  store: ConnectionStore,
  platform: AutoPostPlatform,
  code: string,
  appUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  const keys = appKeysFor(platform, await store.getConnection(platform));
  if (!keys) throw new ConnectError(platform, `Add the ${OAUTH[platform].label} app keys first.`);
  const result = await OAUTH[platform].exchangeCode(keys, code, redirectUri(appUrl, platform), fetchImpl);
  await store.saveConnection(platform, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken ?? null,
    expiresAt: result.expiresAt,
    accountName: result.accountName,
    accountId: result.accountId,
    connectedAt: new Date().toISOString(),
  });
  return result.accountName;
}

/** Forgets the sign-in. The app keys stay, so connecting again is one click. */
export async function disconnect(store: ConnectionStore, platform: AutoPostPlatform): Promise<void> {
  await store.saveConnection(platform, {
    accessToken: null,
    refreshToken: null,
    expiresAt: null,
    accountName: null,
    accountId: null,
    connectedAt: null,
  });
}

/**
 * A working access token for posting. Refreshes it when it is close to expiring and saves the new one,
 * so the account stays connected without signing in again.
 */
export async function authFor(
  store: ConnectionStore,
  platform: AutoPostPlatform,
  fetchImpl: typeof fetch = fetch,
  now = Date.now(),
): Promise<PublishAuth> {
  const saved = await store.getConnection(platform);
  const row = legacyYoutube(platform, saved) ?? saved;
  const keys = appKeysFor(platform, row);
  const provider = OAUTH[platform];
  if (!isSignedIn(row) || !keys) throw new ConnectError(platform, `${provider.label} is not connected. Connect it in Settings.`);

  const expiresAt = row.expiresAt ? Date.parse(row.expiresAt) : null;
  const fresh = row.accessToken && expiresAt !== null && expiresAt - now > provider.refreshWithinMs;
  if (fresh) return { accessToken: row.accessToken!, accountId: row.accountId, accountName: row.accountName };

  const tokens = await provider.refresh(keys, { accessToken: row.accessToken, refreshToken: row.refreshToken }, fetchImpl);
  const patch: Partial<PlatformConnection> = { accessToken: tokens.accessToken, expiresAt: tokens.expiresAt };
  if (tokens.refreshToken !== undefined) patch.refreshToken = tokens.refreshToken;
  // A legacy .env sign-in becomes a saved one, so the dashboard shows it.
  if (row !== saved) Object.assign(patch, { refreshToken: row.refreshToken, connectedAt: new Date(now).toISOString() });
  await store.saveConnection(platform, patch);
  return { accessToken: tokens.accessToken, accountId: row.accountId, accountName: row.accountName };
}
