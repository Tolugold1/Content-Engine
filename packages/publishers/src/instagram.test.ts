import { describe, expect, it } from "vitest";
import { createInstagramPublisher, instagramCaption } from "./instagram";
import { fakeFetch, json, noSleep, sampleRequest } from "./test-helpers";
import { PublishError } from "./types";

const auth = { accessToken: "ig-token", accountId: "17841", accountName: "@goldengist" };

describe("instagram publisher", () => {
  it("creates a Reel from the video link, waits for processing, publishes and returns the permalink", async () => {
    let checks = 0;
    const { fetch, calls } = fakeFetch([
      ["/17841/media_publish", () => json({ id: "POST1" })],
      ["/17841/media", () => json({ id: "CONTAINER1" })],
      ["/CONTAINER1?", () => json({ status_code: (checks += 1) < 2 ? "IN_PROGRESS" : "FINISHED" })],
      ["/POST1?", () => json({ permalink: "https://www.instagram.com/reel/abc/" })],
    ]);
    const result = await createInstagramPublisher(fetch, noSleep).publish(sampleRequest, auth);

    expect(result).toEqual({ externalId: "POST1", url: "https://www.instagram.com/reel/abc/" });
    const created = new URLSearchParams(String(calls[0]!.init!.body));
    expect(created.get("media_type")).toBe("REELS");
    expect(created.get("video_url")).toBe("https://files.example/video.mp4");
    expect(created.get("caption")).toBe("Big fight #GoldenGist");
    expect(created.get("access_token")).toBe("ig-token");
    expect(checks).toBe(2);
  });

  it("stops when Instagram cannot process the video", async () => {
    const { fetch } = fakeFetch([
      ["/17841/media", () => json({ id: "C1" })],
      ["/C1?", () => json({ status_code: "ERROR", status: "bad format" })],
    ]);
    const error = (await createInstagramPublisher(fetch, noSleep)
      .publish(sampleRequest, auth)
      .catch((e: unknown) => e)) as PublishError;
    expect(error).toBeInstanceOf(PublishError);
    expect(error.message).toContain("bad format");
    expect(error.retryable).toBe(false);
  });

  it("needs the account id", async () => {
    const { fetch } = fakeFetch([]);
    await expect(createInstagramPublisher(fetch, noSleep).publish(sampleRequest, { ...auth, accountId: null })).rejects.toThrow(
      "connect Instagram again",
    );
  });

  it("caps captions at 2,200 characters", () => expect(Array.from(instagramCaption("y".repeat(3000)))).toHaveLength(2200));
});
