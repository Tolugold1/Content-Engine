import { describe, expect, it } from "vitest";
import { fakeFetch, json, sampleRequest } from "./test-helpers";
import { PublishError } from "./types";
import { createYoutubePublisher, youtubeDescription, youtubeTitle } from "./youtube";

const auth = { accessToken: "token", accountId: "UC1", accountName: "Golden Gist" };

describe("youtube helpers", () => {
  it("caps the title at 100 characters", () => expect(Array.from(youtubeTitle("x".repeat(150)))).toHaveLength(100));
  it("marks the description as a Short once", () => {
    expect(youtubeDescription("hello")).toBe("hello\n\n#Shorts");
    expect(youtubeDescription("hello #shorts")).toBe("hello #shorts");
  });
});

describe("youtube publisher", () => {
  it("starts a resumable upload, sends the bytes and returns the Shorts link", async () => {
    const { fetch, calls } = fakeFetch([
      ["uploadType=resumable", () => new Response(null, { status: 200, headers: { location: "https://upload.example/abc" } })],
      ["upload.example", () => json({ id: "VIDEO123456", status: { privacyStatus: "public" } })],
    ]);
    const result = await createYoutubePublisher(fetch).publish(sampleRequest, auth);

    expect(result).toEqual({ externalId: "VIDEO123456", url: "https://www.youtube.com/shorts/VIDEO123456" });
    const start = JSON.parse(String(calls[0]!.init!.body)) as {
      snippet: { title: string; description: string };
      status: Record<string, unknown>;
    };
    expect(start.snippet.title).toBe("Fury vs Joshua");
    expect(start.snippet.description).toContain("#Shorts");
    expect(start.status).toMatchObject({ privacyStatus: "public", containsSyntheticMedia: true, selfDeclaredMadeForKids: false });
    expect((calls[0]!.init!.headers as Record<string, string>).authorization).toBe("Bearer token");
  });

  it("notes when Google keeps the upload private", async () => {
    const { fetch } = fakeFetch([
      ["uploadType=resumable", () => new Response(null, { status: 200, headers: { location: "https://upload.example/abc" } })],
      ["upload.example", () => json({ id: "V1", status: { privacyStatus: "private" } })],
    ]);
    const result = await createYoutubePublisher(fetch).publish(sampleRequest, auth);
    expect(result.note).toContain("private");
  });

  it("does not retry a refused sign-in but retries server errors", async () => {
    const refused = fakeFetch([["resumable", () => new Response('{"error":"unauthorized"}', { status: 401 })]]);
    const error = (await createYoutubePublisher(refused.fetch)
      .publish(sampleRequest, auth)
      .catch((e: unknown) => e)) as PublishError;
    expect(error).toBeInstanceOf(PublishError);
    expect(error.retryable).toBe(false);

    const down = fakeFetch([["resumable", () => new Response("boom", { status: 503 })]]);
    const retry = (await createYoutubePublisher(down.fetch)
      .publish(sampleRequest, auth)
      .catch((e: unknown) => e)) as PublishError;
    expect(retry.retryable).toBe(true);
  });
});
