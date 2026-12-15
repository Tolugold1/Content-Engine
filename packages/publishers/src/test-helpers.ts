import { vi } from "vitest";

export function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), { status: 200, ...init });
}

export interface Call {
  url: string;
  init?: RequestInit;
}

/** A fake fetch that answers each call with the first route whose text appears in the URL. */
export function fakeFetch(routes: Array<[string, (call: Call) => Response]>): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(url), init };
    calls.push(call);
    const route = routes.find(([match]) => call.url.includes(match));
    if (!route) throw new Error(`unexpected request to ${call.url}`);
    return route[1](call);
  });
  return { fetch: fn as unknown as typeof fetch, calls };
}

export const sampleRequest = {
  video: new Uint8Array([1, 2, 3]),
  videoUrl: async () => "https://files.example/video.mp4",
  title: "Fury vs Joshua",
  text: "Big fight #GoldenGist",
};

export const noSleep = async () => {};
