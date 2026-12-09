import { describe, expect, it, vi } from "vitest";
import { retryingFetch } from "./retry-fetch";

const timeout = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "UND_ERR_CONNECT_TIMEOUT" } });
const reset = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } });

describe("retryingFetch", () => {
  it("retries a read after a failed connection and then succeeds", async () => {
    const base = vi.fn().mockRejectedValueOnce(reset()).mockResolvedValueOnce(new Response("ok"));
    const response = await retryingFetch(base as unknown as typeof fetch, { delayMs: 1 })("https://x.test/a");
    expect(await response.text()).toBe("ok");
    expect(base).toHaveBeenCalledTimes(2);
  });

  it("repeats a write only when the request never left the machine", async () => {
    const connect = vi.fn().mockRejectedValueOnce(timeout()).mockResolvedValueOnce(new Response("saved"));
    await retryingFetch(connect as unknown as typeof fetch, { delayMs: 1 })("https://x.test/a", { method: "POST" });
    expect(connect).toHaveBeenCalledTimes(2);

    const dropped = vi.fn().mockRejectedValue(reset());
    await expect(
      retryingFetch(dropped as unknown as typeof fetch, { delayMs: 1 })("https://x.test/a", { method: "POST" }),
    ).rejects.toThrow();
    expect(dropped).toHaveBeenCalledTimes(1); // might have been applied: never repeat
  });

  it("gives up after the attempt limit", async () => {
    const base = vi.fn().mockRejectedValue(timeout());
    await expect(retryingFetch(base as unknown as typeof fetch, { attempts: 3, delayMs: 1 })("https://x.test/a")).rejects.toThrow(
      "fetch failed",
    );
    expect(base).toHaveBeenCalledTimes(3);
  });
});
