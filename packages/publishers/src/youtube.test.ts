import { describe, expect, it, vi } from "vitest";
import { PublishError } from "./types";
import { createYoutubePublisher, youtubeDescription, youtubeTitle } from "./youtube";

const credentials = () => ({ clientId: "id", clientSecret: "secret", refreshToken: "refresh" });
const request = { video: new Uint8Array([1, 2, 3]), title: "Fury vs Joshua", text: "Big fight #GoldenGist" };

function json(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), { status: 200, ...init });
}

describe("youtube helpers", () => {
  it("caps the title at 100 characters", () => expect(Array.from(youtubeTitle("x".repeat(150)))).toHaveLength(100));
  it("marks the description as a Short once", () => {
    expect(youtubeDescription("hello")).toBe("hello\n\n#Shorts");
    expect(youtubeDescription("hello #shorts")).toBe("hello #shorts");
  });
});

describe("youtube publisher", () => {
  it("refreshes the token, starts a resumable upload, sends the bytes and returns the Shorts link", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url).includes("oauth2.googleapis.com")) return json({ access_token: "token" });
      if (String(url).includes("uploadType=resumable"))
        return new Response(null, { status: 200, headers: { location: "https://upload.example/abc" } });
      return json({ id: "VIDEO123456" });
    }) as unknown as typeof fetch;

    const result = await createYoutubePublisher(credentials, fetchMock).publish(request);

    expect(result).toEqual({ externalId: "VIDEO123456", url: "https://www.youtube.com/shorts/VIDEO123456" });
    expect(calls.map((call) => call.url)).toEqual([
      expect.stringContaining("oauth2"),
      expect.stringContaining("resumable"),
      "https://upload.example/abc",
    ]);
    const start = JSON.parse(String(calls[1]!.init!.body)) as {
      snippet: { title: string; description: string };
      status: Record<string, unknown>;
    };
    expect(start.snippet.title).toBe("Fury vs Joshua");
    expect(start.snippet.description).toContain("#Shorts");
    expect(start.status).toMatchObject({ privacyStatus: "public", containsSyntheticMedia: true, selfDeclaredMadeForKids: false });
    expect((calls[1]!.init!.headers as Record<string, string>).authorization).toBe("Bearer token");
  });

  it("says to reconnect when Google rejects the login, and does not retry", async () => {
    const fetchMock = vi.fn(async () => new Response('{"error":"invalid_grant"}', { status: 400 })) as unknown as typeof fetch;
    const error = await createYoutubePublisher(credentials, fetchMock)
      .publish(request)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PublishError);
    expect((error as PublishError).retryable).toBe(false);
    expect((error as PublishError).message).toContain("connect:youtube");
  });

  it("marks server errors as retryable", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) =>
      String(url).includes("oauth2") ? json({ access_token: "t" }) : new Response("boom", { status: 503 }),
    ) as unknown as typeof fetch;
    const error = (await createYoutubePublisher(credentials, fetchMock)
      .publish(request)
      .catch((e: unknown) => e)) as PublishError;
    expect(error.retryable).toBe(true);
  });
});
