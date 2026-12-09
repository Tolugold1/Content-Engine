import { describe, expect, it } from "vitest";
import { serveAssets } from "../src/pipeline/local-assets";

describe("serveAssets", () => {
  it("serves the files it was given with the right type, 404s anything else, and closes", async () => {
    const assets = await serveAssets({ "voice.mp3": Buffer.from("audio-bytes"), "visual-0.jpg": Buffer.from("jpg") });
    const voice = await fetch(assets.url("voice.mp3"));
    expect(voice.headers.get("content-type")).toBe("audio/mpeg");
    expect(await voice.text()).toBe("audio-bytes");
    expect((await fetch(assets.url("visual-0.jpg"))).headers.get("content-type")).toBe("image/jpeg");
    expect((await fetch(assets.url("missing.png"))).status).toBe(404);
    const partial = await fetch(assets.url("voice.mp3"), { headers: { range: "bytes=2-5" } });
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe("bytes 2-5/11");
    expect(await partial.text()).toBe("dio-");
    await assets.close();
    await expect(fetch(assets.url("voice.mp3"))).rejects.toThrow();
  });
});
