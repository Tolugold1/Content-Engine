import type { Draft } from "@content-engine/core";
import { createSampleDrafts } from "@content-engine/db";
import { describe, expect, it, vi } from "vitest";
import { gatherFootage, kindOf, type FootageDeps } from "../src/pipeline/footage";

const jpeg = { bytes: Buffer.from("x"), contentType: "image/jpeg" };

function draftWith(scenes: Draft["scenes"]): Draft {
  const draft = createSampleDrafts()[0]!;
  return { ...draft, scenes };
}

function deps(overrides: Partial<FootageDeps> = {}): FootageDeps & { stored: string[] } {
  const stored: string[] = [];
  return {
    stored,
    ai: { trendId: null, recordUsage: async () => {} },
    store: async (key) => void stored.push(key),
    photoKey: (scene, n) => `p-${scene}-${n}`,
    clipKey: (scene) => `c-${scene}`,
    secondsFor: () => 5,
    preview: async () => jpeg,
    getPhoto: async (candidate) => ({ ...jpeg, credit: candidate.credit, source: candidate.source }),
    getClip: async (candidate) => ({ bytes: Buffer.from("v"), credit: candidate.credit }),
    findClips: async () => [],
    ...overrides,
  };
}

const candidate = (name: string, source: "wikimedia" | "pexels" = "wikimedia") => ({
  previewUrl: `https://img/${name}-small`,
  url: `https://img/${name}`,
  credit: name,
  source,
  label: `${name} photo`,
});

describe("gatherFootage", () => {
  it("uses only the pictures the check says fit, best first, and never stock for a named person", async () => {
    const findPhotos = vi.fn(async () => [candidate("crowd"), candidate("tinubu-1"), candidate("tinubu-2")]);
    const choose = vi.fn<NonNullable<FootageDeps["choose"]>>(async () => [2, 1]);
    const d = deps({ findPhotos, choose });
    const draft = draftWith([
      { index: 0, text: "Tinubu signs the bill.", visual: "Kinetic title", imageQuery: "Bola Tinubu", imageKind: "person", durationSec: 5 },
    ]);

    const footage = await gatherFootage(draft, d);

    expect(findPhotos).toHaveBeenCalledWith("Bola Tinubu", { max: 4, allowStock: false });
    expect(choose.mock.calls[0]![1]).toMatchObject({ sceneText: "Tinubu signs the bill.", subject: "Bola Tinubu", kind: "person" });
    // The file's own label tells the checker who is pictured; it never has to recognise a face.
    expect(choose.mock.calls[0]![2].map((image) => image.label)).toEqual(["crowd photo", "tinubu-1 photo", "tinubu-2 photo"]);
    expect(footage.photos.map((photo) => photo.credit)).toEqual(["tinubu-2", "tinubu-1"]);
    expect(footage.note).toContain("2 of 3 pictures checked fit");
  });

  it("lets a scene with no fitting picture borrow one from the same story instead of showing something unrelated", async () => {
    const d = deps({
      findPhotos: async (query) => (query === "Burna Boy" ? [candidate("burna")] : [candidate("random")]),
      choose: async (_ctx, brief) => (brief.subject === "Burna Boy" ? [0] : []),
    });
    const draft = draftWith([
      {
        index: 0,
        text: "Burna Boy just dropped a new album.",
        visual: "Kinetic title",
        imageQuery: "Burna Boy",
        imageKind: "person",
        durationSec: 3,
      },
      { index: 1, text: "Fans are split.", visual: "Reaction card", imageQuery: "Lagos fans", imageKind: "generic", durationSec: 3 },
    ]);
    const footage = await gatherFootage(draft, d);
    expect(footage.photos).toEqual([
      { scene: 0, n: 0, key: "p-0-0", credit: "burna" },
      { scene: 1, n: 0, key: "p-0-0", credit: "burna" },
    ]);
    expect(footage.note).toContain("1 reused from the same story");
  });

  it("checks stock clips for generic scenes and falls back to Wikimedia only when the check is down", async () => {
    const clipCandidate = { url: "https://v/1", credit: "clip", previewUrl: "https://v/1.jpg" };
    const d = deps({
      findClips: async () => [clipCandidate],
      findPhotos: async () => [candidate("stock", "pexels"), candidate("commons")],
      choose: vi.fn().mockResolvedValueOnce([0]).mockRejectedValueOnce(new Error("vision down")),
    });
    const draft = draftWith([
      {
        index: 0,
        text: "Queues at petrol stations.",
        visual: "Kinetic title",
        imageQuery: "petrol station",
        imageKind: "generic",
        clipQuery: "petrol queue",
        durationSec: 4,
      },
      {
        index: 1,
        text: "The bank raised rates.",
        visual: "Kinetic title",
        imageQuery: "Central Bank of Nigeria",
        imageKind: "place",
        durationSec: 4,
      },
    ]);
    const footage = await gatherFootage(draft, d);
    expect(footage.clips).toEqual([{ scene: 0, key: "c-0", credit: "clip" }]);
    expect(footage.photos.map((photo) => photo.credit)).toEqual(["commons"]);
  });

  it("treats older drafts' scenes by their queries", () => {
    expect(kindOf({ index: 0, text: "", visual: "", clipQuery: "crowd", durationSec: 1 })).toBe("generic");
    expect(kindOf({ index: 0, text: "", visual: "", imageQuery: "Davido", durationSec: 1 })).toBe("person");
  });

  it("plays a background clip for the topic when no picture fits any scene, so a video is never empty", async () => {
    const findClips = vi.fn(async () => [{ url: "https://v/stadium", credit: "stadium", previewUrl: "https://v/stadium.jpg" }]);
    const d = deps({ findPhotos: async () => [candidate("logo")], choose: async () => [], findClips });
    const draft = draftWith([
      {
        index: 0,
        text: "Osimhen scores again.",
        visual: "Kinetic title",
        imageQuery: "Victor Osimhen",
        imageKind: "person",
        durationSec: 3,
      },
      {
        index: 1,
        text: "Fans are going wild.",
        visual: "Reaction card",
        imageQuery: "Victor Osimhen",
        imageKind: "person",
        durationSec: 3,
      },
    ]);
    const footage = await gatherFootage({ ...draft, category: "football" }, d);
    expect(findClips).toHaveBeenCalledWith("football stadium crowd", 5, 4);
    expect(footage.photos).toEqual([]);
    expect(footage.clips).toEqual([
      { scene: 0, key: "c-0", credit: "stadium" },
      { scene: 1, key: "c-0", credit: "stadium" },
    ]);
    expect(footage.note).toContain("background clip");
  });
});
