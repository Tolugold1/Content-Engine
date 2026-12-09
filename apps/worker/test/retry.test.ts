import { MemoryRepository, setRepository } from "@content-engine/db";
import { InngestTestEngine } from "@inngest/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@content-engine/media", () => ({
  getStorage: vi.fn(),
  mediaKeys: {},
  buildNarration: vi.fn(),
  rangeTimings: vi.fn(),
  synthesizeVoice: vi.fn(),
  wordsFromAlignment: vi.fn(),
  findVisuals: vi.fn(),
  findClip: vi.fn(),
}));
vi.mock("@content-engine/video", () => ({ renderVideoFile: vi.fn(), renderStillFile: vi.fn() }));

const { retryDraft } = await import("../src/functions/retry");

describe("retry-draft workflow", () => {
  let repo: MemoryRepository;
  let draftId: string;
  beforeEach(async () => {
    repo = new MemoryRepository();
    setRepository(repo);
    const [draft] = await repo.listDrafts({ status: "pending_review", limit: 1 });
    draftId = draft!.id;
    // Failed in voice or render, then the dashboard moved it back to rendering.
    await repo.transitionDraft(draftId, { from: ["pending_review"], to: "failed", stage: "failed", note: "storage is not configured" });
    await repo.transitionDraft(draftId, { from: ["failed"], to: "rendering", stage: "retried" });
  });

  it("reruns voice and render only, then marks the draft ready for review", async () => {
    const t = new InngestTestEngine({ function: retryDraft, events: [{ name: "draft/retry-requested", data: { draftId } }] });
    const { result } = await t.execute({
      steps: [
        { id: "voice", handler: () => ({ key: "drafts/x/voice.mp3", scenes: [], outro: { start: 7, end: 9 }, words: [] }) },
        { id: "footage", handler: () => ({ photos: [], clips: [] }) },
        { id: "render-video", handler: () => ({ video: "drafts/x/video.mp4", durationSec: 10.5 }) },
        { id: "render-still", handler: () => ({ still: "drafts/x/still.png" }) },
        { id: "announce-draft", handler: () => ({ ids: ["evt"] }) },
      ],
    });

    expect(result).toMatchObject({ draftId, status: "pending_review" });
    const draft = await repo.getDraft(draftId);
    expect(draft?.status).toBe("pending_review");
    expect(draft?.media).toEqual({ video: "drafts/x/video.mp4", still: "drafts/x/still.png", audio: "drafts/x/voice.mp3" });
    const [job] = await repo.listJobs(new Date(Date.now() - 60_000).toISOString());
    expect(job).toMatchObject({ kind: "retry", status: "succeeded", draftId });
  });
});
