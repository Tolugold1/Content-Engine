import { resetEnvCache } from "@content-engine/config";
import { emptyConnection, type AutoPostPlatform, type PlatformConnection } from "@content-engine/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  authFor,
  completeConnection,
  connectionStatuses,
  disconnect,
  redirectUri,
  saveAppKeys,
  startConnection,
  type ConnectionStore,
} from "./connections";
import { ConnectError } from "./oauth";
import { fakeFetch, json } from "./test-helpers";

function memoryStore(): ConnectionStore & { rows: Map<AutoPostPlatform, PlatformConnection> } {
  const rows = new Map<AutoPostPlatform, PlatformConnection>();
  return {
    rows,
    getConnection: async (platform) => rows.get(platform) ?? null,
    listConnections: async () => [...rows.values()],
    saveConnection: async (platform, patch) => {
      const row = { ...(rows.get(platform) ?? emptyConnection(platform)), ...patch, updatedAt: new Date().toISOString() };
      rows.set(platform, row);
      return row;
    },
  };
}

const KEYS = [
  "YOUTUBE_CLIENT_ID",
  "YOUTUBE_CLIENT_SECRET",
  "YOUTUBE_REFRESH_TOKEN",
  "INSTAGRAM_APP_ID",
  "INSTAGRAM_APP_SECRET",
  "TIKTOK_CLIENT_KEY",
  "TIKTOK_CLIENT_SECRET",
];
const APP = "https://studio.example";
const HOUR = 3_600_000;

beforeEach(() => {
  for (const key of KEYS) delete process.env[key];
  resetEnvCache();
});
afterEach(() => resetEnvCache());

describe("connection statuses", () => {
  it("starts with nothing connected and no app keys", async () => {
    const statuses = await connectionStatuses(memoryStore());
    expect(statuses.map((s) => [s.platform, s.hasAppKeys, s.connected])).toEqual([
      ["youtube", false, false],
      ["instagram", false, false],
      ["tiktok", false, false],
    ]);
  });

  it("uses keys typed on the dashboard, or the ones in .env", async () => {
    const store = memoryStore();
    await saveAppKeys(store, "instagram", { clientId: " 123 ", clientSecret: "s" });
    process.env.TIKTOK_CLIENT_KEY = "k";
    process.env.TIKTOK_CLIENT_SECRET = "s";
    resetEnvCache();
    const statuses = await connectionStatuses(store);
    expect(statuses.find((s) => s.platform === "instagram")).toMatchObject({ hasAppKeys: true, connected: false });
    expect(statuses.find((s) => s.platform === "tiktok")?.hasAppKeys).toBe(true);
    expect(store.rows.get("instagram")?.clientId).toBe("123");
  });

  it("still counts the older .env YouTube refresh token as connected", async () => {
    Object.assign(process.env, { YOUTUBE_CLIENT_ID: "id", YOUTUBE_CLIENT_SECRET: "secret", YOUTUBE_REFRESH_TOKEN: "r" });
    resetEnvCache();
    expect((await connectionStatuses(memoryStore()))[0]).toMatchObject({ platform: "youtube", connected: true });
  });

  it("flags an expired Instagram sign-in", async () => {
    const store = memoryStore();
    await store.saveConnection("instagram", {
      clientId: "a",
      clientSecret: "b",
      accessToken: "t",
      expiresAt: new Date(Date.now() - HOUR).toISOString(),
    });
    const status = (await connectionStatuses(store)).find((s) => s.platform === "instagram");
    expect(status).toMatchObject({ connected: false, note: expect.stringContaining("expired") });
  });
});

describe("connecting", () => {
  it("builds the sign-in link with the callback address and a state", async () => {
    const store = memoryStore();
    await expect(startConnection(store, "tiktok", APP, "st")).rejects.toBeInstanceOf(ConnectError);
    await saveAppKeys(store, "tiktok", { clientId: "ck", clientSecret: "cs" });
    const url = new URL(await startConnection(store, "tiktok", APP, "st"));
    expect(url.searchParams.get("client_key")).toBe("ck");
    expect(url.searchParams.get("state")).toBe("st");
    expect(url.searchParams.get("redirect_uri")).toBe("https://studio.example/api/connections/tiktok/callback");
    expect(redirectUri(`${APP}/`, "youtube")).toBe("https://studio.example/api/connections/youtube/callback");
  });

  it("swaps the code for a long-lived Instagram sign-in and saves the account", async () => {
    const store = memoryStore();
    await saveAppKeys(store, "instagram", { clientId: "app", clientSecret: "secret" });
    const { fetch } = fakeFetch([
      ["api.instagram.com/oauth/access_token", () => json({ access_token: "short", user_id: 9 })],
      ["ig_exchange_token", () => json({ access_token: "long", expires_in: 5_184_000 })],
      ["/me?", () => json({ user_id: "17841", username: "goldengist" })],
    ]);
    expect(await completeConnection(store, "instagram", "code", APP, fetch)).toBe("@goldengist");
    expect(store.rows.get("instagram")).toMatchObject({
      accessToken: "long",
      accountId: "17841",
      accountName: "@goldengist",
      refreshToken: null,
    });
    expect((await connectionStatuses(store)).find((s) => s.platform === "instagram")?.connected).toBe(true);

    await disconnect(store, "instagram");
    expect(store.rows.get("instagram")).toMatchObject({ accessToken: null, clientId: "app" });
  });

  it("rejects a Google sign-in without a refresh token", async () => {
    const store = memoryStore();
    await saveAppKeys(store, "youtube", { clientId: "id", clientSecret: "secret" });
    const { fetch } = fakeFetch([["oauth2.googleapis.com", () => json({ access_token: "a" })]]);
    await expect(completeConnection(store, "youtube", "code", APP, fetch)).rejects.toThrow("long-lived");
  });
});

describe("authFor", () => {
  it("uses a fresh token as it is", async () => {
    const store = memoryStore();
    await store.saveConnection("tiktok", {
      clientId: "k",
      clientSecret: "s",
      accessToken: "a",
      refreshToken: "r",
      expiresAt: new Date(Date.now() + HOUR).toISOString(),
    });
    const { fetch, calls } = fakeFetch([]);
    expect((await authFor(store, "tiktok", fetch)).accessToken).toBe("a");
    expect(calls).toHaveLength(0);
  });

  it("refreshes a TikTok token near expiry and keeps the new refresh token", async () => {
    const store = memoryStore();
    await store.saveConnection("tiktok", {
      clientId: "k",
      clientSecret: "s",
      accessToken: "old",
      refreshToken: "r1",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const { fetch } = fakeFetch([["oauth/token", () => json({ access_token: "new", refresh_token: "r2", expires_in: 86_400 })]]);
    expect((await authFor(store, "tiktok", fetch)).accessToken).toBe("new");
    expect(store.rows.get("tiktok")).toMatchObject({ accessToken: "new", refreshToken: "r2" });
  });

  it("renews an Instagram token with a week left", async () => {
    const store = memoryStore();
    await store.saveConnection("instagram", {
      clientId: "a",
      clientSecret: "b",
      accessToken: "old",
      accountId: "1",
      expiresAt: new Date(Date.now() + 3 * 24 * HOUR).toISOString(),
    });
    const { fetch, calls } = fakeFetch([["refresh_access_token", () => json({ access_token: "new", expires_in: 5_184_000 })]]);
    const auth = await authFor(store, "instagram", fetch);
    expect(auth).toEqual({ accessToken: "new", accountId: "1", accountName: null });
    expect(calls[0]!.url).toContain("ig_refresh_token");
  });

  it("turns the older .env YouTube token into a saved connection", async () => {
    Object.assign(process.env, { YOUTUBE_CLIENT_ID: "id", YOUTUBE_CLIENT_SECRET: "secret", YOUTUBE_REFRESH_TOKEN: "legacy" });
    resetEnvCache();
    const store = memoryStore();
    const { fetch, calls } = fakeFetch([["oauth2.googleapis.com", () => json({ access_token: "a", expires_in: 3600 })]]);
    expect((await authFor(store, "youtube", fetch)).accessToken).toBe("a");
    expect(new URLSearchParams(String(calls[0]!.init!.body)).get("refresh_token")).toBe("legacy");
    expect(store.rows.get("youtube")).toMatchObject({ accessToken: "a", refreshToken: "legacy" });
  });

  it("says to connect when there is no sign-in", async () => {
    await expect(authFor(memoryStore(), "instagram", fakeFetch([]).fetch)).rejects.toThrow("Connect it in Settings");
  });
});
