import type { AutoPostPlatform } from "@content-engine/core";
import { INSTAGRAM_GRAPH } from "./instagram";
import { TIKTOK_API } from "./tiktok";
import { describeFailure } from "./types";

export interface AppKeys {
  clientId: string;
  clientSecret: string;
}

/** What a sign-in or a refresh gives back. */
export interface Tokens {
  accessToken: string;
  /** null = the platform doesn't use one; undefined = keep the one we have. */
  refreshToken?: string | null;
  expiresAt: string | null;
}

export interface Account {
  accountName: string | null;
  accountId: string | null;
}

/** How to sign in to one platform and keep the sign-in fresh. */
export interface OAuthProvider {
  platform: AutoPostPlatform;
  label: string;
  /** Where to create the developer app, shown on the dashboard. */
  developerConsole: string;
  /** The permissions asked for. */
  scopes: string[];
  authorizeUrl(keys: AppKeys, redirectUri: string, state: string): string;
  exchangeCode(keys: AppKeys, code: string, redirectUri: string, fetchImpl: typeof fetch): Promise<Tokens & Account>;
  /** Swaps an old token for a new one. */
  refresh(keys: AppKeys, current: { accessToken: string | null; refreshToken: string | null }, fetchImpl: typeof fetch): Promise<Tokens>;
  /** Refresh when the access token expires within this many milliseconds. */
  refreshWithinMs: number;
}

export class ConnectError extends Error {
  constructor(
    readonly platform: AutoPostPlatform,
    message: string,
  ) {
    super(message);
    this.name = "ConnectError";
  }
}

const expiresIn = (seconds: unknown) =>
  typeof seconds === "number" && seconds > 0 ? new Date(Date.now() + seconds * 1000).toISOString() : null;

async function json<T>(platform: AutoPostPlatform, response: Response, what: string): Promise<T> {
  if (!response.ok) throw new ConnectError(platform, `${what} failed (${await describeFailure(response)})`);
  return (await response.json()) as T;
}

const form = (fields: Record<string, string>): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(fields),
  signal: AbortSignal.timeout(30_000),
});

const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";

export const youtubeOAuth: OAuthProvider = {
  platform: "youtube",
  label: "YouTube",
  developerConsole: "https://console.cloud.google.com/apis/credentials",
  scopes: ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"],
  refreshWithinMs: 5 * 60_000,
  authorizeUrl(keys, redirectUri, state) {
    return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: keys.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: this.scopes.join(" "),
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state,
    })}`;
  },
  async exchangeCode(keys, code, redirectUri, fetchImpl) {
    const token = await json<{ access_token?: string; refresh_token?: string; expires_in?: number }>(
      "youtube",
      await fetchImpl(
        GOOGLE_TOKEN,
        form({
          code,
          client_id: keys.clientId,
          client_secret: keys.clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
      ),
      "Google sign-in",
    );
    if (!token.access_token || !token.refresh_token)
      throw new ConnectError(
        "youtube",
        "Google did not return a long-lived sign-in. Remove the app at myaccount.google.com/permissions and connect again.",
      );
    const channel = await json<{ items?: Array<{ id?: string; snippet?: { title?: string } }> }>(
      "youtube",
      await fetchImpl("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
        headers: { authorization: `Bearer ${token.access_token}` },
      }),
      "Reading your channel",
    );
    const first = channel.items?.[0];
    if (!first)
      throw new ConnectError("youtube", "That Google account has no YouTube channel. Sign in with the account that owns the channel.");
    return {
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      expiresAt: expiresIn(token.expires_in),
      accountName: first.snippet?.title ?? null,
      accountId: first.id ?? null,
    };
  },
  async refresh(keys, current, fetchImpl) {
    if (!current.refreshToken) throw new ConnectError("youtube", "No saved sign-in; connect YouTube again.");
    const token = await json<{ access_token?: string; expires_in?: number }>(
      "youtube",
      await fetchImpl(
        GOOGLE_TOKEN,
        form({
          client_id: keys.clientId,
          client_secret: keys.clientSecret,
          refresh_token: current.refreshToken,
          grant_type: "refresh_token",
        }),
      ),
      "Refreshing the YouTube sign-in",
    );
    if (!token.access_token) throw new ConnectError("youtube", "Google returned no access token");
    return { accessToken: token.access_token, expiresAt: expiresIn(token.expires_in) };
  },
};

export const instagramOAuth: OAuthProvider = {
  platform: "instagram",
  label: "Instagram",
  developerConsole: "https://developers.facebook.com/apps/",
  scopes: ["instagram_business_basic", "instagram_business_content_publish"],
  // Long-lived tokens last 60 days; renew with a week to spare.
  refreshWithinMs: 7 * 86_400_000,
  authorizeUrl(keys, redirectUri, state) {
    return `https://www.instagram.com/oauth/authorize?${new URLSearchParams({
      client_id: keys.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: this.scopes.join(","),
      state,
    })}`;
  },
  async exchangeCode(keys, code, redirectUri, fetchImpl) {
    const short = await json<{
      access_token?: string;
      user_id?: string | number;
      data?: Array<{ access_token?: string; user_id?: string | number }>;
    }>(
      "instagram",
      await fetchImpl(
        "https://api.instagram.com/oauth/access_token",
        form({
          client_id: keys.clientId,
          client_secret: keys.clientSecret,
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
          code,
        }),
      ),
      "Instagram sign-in",
    );
    const shortToken = short.access_token ?? short.data?.[0]?.access_token;
    if (!shortToken) throw new ConnectError("instagram", "Instagram returned no access token");
    const long = await json<{ access_token?: string; expires_in?: number }>(
      "instagram",
      await fetchImpl(
        `https://graph.instagram.com/access_token?${new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: keys.clientSecret, access_token: shortToken })}`,
      ),
      "Getting a long-lived Instagram sign-in",
    );
    if (!long.access_token) throw new ConnectError("instagram", "Instagram returned no long-lived token");
    const me = await json<{ user_id?: string | number; id?: string | number; username?: string }>(
      "instagram",
      await fetchImpl(`${INSTAGRAM_GRAPH}/me?${new URLSearchParams({ fields: "user_id,username", access_token: long.access_token })}`),
      "Reading your Instagram account",
    );
    return {
      accessToken: long.access_token,
      refreshToken: null,
      expiresAt: expiresIn(long.expires_in),
      accountName: me.username ? `@${me.username}` : null,
      accountId: String(me.user_id ?? me.id ?? short.user_id ?? short.data?.[0]?.user_id ?? "") || null,
    };
  },
  async refresh(_keys, current, fetchImpl) {
    if (!current.accessToken) throw new ConnectError("instagram", "No saved sign-in; connect Instagram again.");
    const token = await json<{ access_token?: string; expires_in?: number }>(
      "instagram",
      await fetchImpl(
        `https://graph.instagram.com/refresh_access_token?${new URLSearchParams({ grant_type: "ig_refresh_token", access_token: current.accessToken })}`,
      ),
      "Renewing the Instagram sign-in",
    );
    if (!token.access_token) throw new ConnectError("instagram", "Instagram returned no token");
    return { accessToken: token.access_token, refreshToken: null, expiresAt: expiresIn(token.expires_in) };
  },
};

type TikTokToken = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  open_id?: string;
  error?: string;
  error_description?: string;
};

export const tiktokOAuth: OAuthProvider = {
  platform: "tiktok",
  label: "TikTok",
  developerConsole: "https://developers.tiktok.com/apps/",
  scopes: ["user.info.basic", "video.publish"],
  // Access tokens last 24 hours.
  refreshWithinMs: 10 * 60_000,
  authorizeUrl(keys, redirectUri, state) {
    return `https://www.tiktok.com/v2/auth/authorize/?${new URLSearchParams({
      client_key: keys.clientId,
      response_type: "code",
      scope: this.scopes.join(","),
      redirect_uri: redirectUri,
      state,
    })}`;
  },
  async exchangeCode(keys, code, redirectUri, fetchImpl) {
    const token = await json<TikTokToken>(
      "tiktok",
      await fetchImpl(
        `${TIKTOK_API}/oauth/token/`,
        form({
          client_key: keys.clientId,
          client_secret: keys.clientSecret,
          code,
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
        }),
      ),
      "TikTok sign-in",
    );
    if (!token.access_token)
      throw new ConnectError("tiktok", `TikTok sign-in failed (${token.error_description ?? token.error ?? "no token"})`);
    const info = await json<{ data?: { user?: { display_name?: string; open_id?: string } } }>(
      "tiktok",
      await fetchImpl(`${TIKTOK_API}/user/info/?fields=open_id,display_name`, {
        headers: { authorization: `Bearer ${token.access_token}` },
      }),
      "Reading your TikTok account",
    );
    return {
      accessToken: token.access_token,
      refreshToken: token.refresh_token ?? null,
      expiresAt: expiresIn(token.expires_in),
      accountName: info.data?.user?.display_name ?? null,
      accountId: info.data?.user?.open_id ?? token.open_id ?? null,
    };
  },
  async refresh(keys, current, fetchImpl) {
    if (!current.refreshToken) throw new ConnectError("tiktok", "No saved sign-in; connect TikTok again.");
    const token = await json<TikTokToken>(
      "tiktok",
      await fetchImpl(
        `${TIKTOK_API}/oauth/token/`,
        form({
          client_key: keys.clientId,
          client_secret: keys.clientSecret,
          grant_type: "refresh_token",
          refresh_token: current.refreshToken,
        }),
      ),
      "Refreshing the TikTok sign-in",
    );
    if (!token.access_token)
      throw new ConnectError("tiktok", `TikTok refresh failed (${token.error_description ?? token.error ?? "no token"})`);
    // TikTok may hand out a new refresh token; it must replace the old one.
    return { accessToken: token.access_token, refreshToken: token.refresh_token ?? undefined, expiresAt: expiresIn(token.expires_in) };
  },
};

export const OAUTH: Record<AutoPostPlatform, OAuthProvider> = { youtube: youtubeOAuth, instagram: instagramOAuth, tiktok: tiktokOAuth };
