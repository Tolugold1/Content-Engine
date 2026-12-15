import { describe, expect, it } from "vitest";
import { fakeFetch, json, noSleep, sampleRequest } from "./test-helpers";
import { createTiktokPublisher } from "./tiktok";
import { PublishError } from "./types";

const auth = { accessToken: "tt-token", accountId: "open1", accountName: "goldengist" };
const ok = (data: unknown) => json({ data, error: { code: "ok", message: "" } });

describe("tiktok publisher", () => {
  it("uploads the file in one piece and returns the video link", async () => {
    const { fetch, calls } = fakeFetch([
      ["creator_info", () => ok({ privacy_level_options: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"], creator_username: "goldengist" })],
      ["video/init", () => ok({ publish_id: "pub1", upload_url: "https://upload.tiktok.example/1" })],
      ["upload.tiktok.example", () => new Response(null, { status: 201 })],
      ["status/fetch", () => ok({ status: "PUBLISH_COMPLETE", publicaly_available_post_id: [7123] })],
    ]);
    const result = await createTiktokPublisher(fetch, noSleep).publish(sampleRequest, auth);

    expect(result).toEqual({ externalId: "7123", url: "https://www.tiktok.com/@goldengist/video/7123" });
    const init = JSON.parse(String(calls[1]!.init!.body)) as { post_info: Record<string, unknown>; source_info: Record<string, unknown> };
    expect(init.post_info).toMatchObject({ privacy_level: "PUBLIC_TO_EVERYONE", is_aigc: true, title: "Big fight #GoldenGist" });
    expect(init.source_info).toMatchObject({ source: "FILE_UPLOAD", video_size: 3, total_chunk_count: 1 });
    expect((calls[2]!.init!.headers as Record<string, string>)["content-range"]).toBe("bytes 0-2/3");
  });

  it("posts privately, with a note, while the developer app is unaudited", async () => {
    const { fetch } = fakeFetch([
      ["creator_info", () => ok({ privacy_level_options: ["SELF_ONLY"] })],
      ["video/init", () => ok({ publish_id: "pub1", upload_url: "https://upload.tiktok.example/1" })],
      ["upload.tiktok.example", () => new Response(null, { status: 201 })],
      ["status/fetch", () => ok({ status: "PUBLISH_COMPLETE" })],
    ]);
    const result = await createTiktokPublisher(fetch, noSleep).publish(sampleRequest, auth);
    expect(result.note).toContain("private");
    expect(result.url).toBe("https://www.tiktok.com/@goldengist");
  });

  it("reports TikTok's error codes", async () => {
    const { fetch } = fakeFetch([["creator_info", () => json({ error: { code: "access_token_invalid", message: "expired" } })]]);
    const error = (await createTiktokPublisher(fetch, noSleep)
      .publish(sampleRequest, auth)
      .catch((e: unknown) => e)) as PublishError;
    expect(error).toBeInstanceOf(PublishError);
    expect(error.message).toContain("access_token_invalid");
    expect(error.retryable).toBe(false);
  });
});
