import { ReviewRuleError } from "@content-engine/core";
import { DraftNotFoundError, MemoryRepository } from "@content-engine/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createReviewService } from "./review-service";

const sendEvent = vi.hoisted(() => vi.fn());
vi.mock("./inngest", () => ({ sendEvent }));

describe("retryDraft", () => {
  let repo: MemoryRepository;
  const failed = async () => {
    const [draft] = await repo.listDrafts({ status: "pending_review", limit: 1 });
    // Fail it the way the pipeline does, after voice or render broke.
    await repo.transitionDraft(draft!.id, { from: ["pending_review"], to: "failed", stage: "failed", note: "storage is not configured" });
    return draft!.id;
  };

  beforeEach(() => {
    repo = new MemoryRepository();
    sendEvent.mockReset();
  });

  it("moves a failed draft back to rendering and sends one event", async () => {
    const id = await failed();
    const draft = await createReviewService(repo).retryDraft(id);
    expect(draft.status).toBe("rendering");
    expect(draft.timeline.at(-1)?.stage).toBe("retried");
    expect(sendEvent).toHaveBeenCalledWith("draft/retry-requested", { draftId: id });
  });

  it("refuses a second retry while the first is running", async () => {
    const id = await failed();
    const service = createReviewService(repo);
    await service.retryDraft(id);
    await expect(service.retryDraft(id)).rejects.toBeInstanceOf(ReviewRuleError);
    expect(sendEvent).toHaveBeenCalledTimes(1);
  });

  it("refuses drafts that are not failed and unknown drafts", async () => {
    const [pending] = await repo.listDrafts({ status: "pending_review", limit: 1 });
    await expect(createReviewService(repo).retryDraft(pending!.id)).rejects.toBeInstanceOf(ReviewRuleError);
    await expect(createReviewService(repo).retryDraft("missing")).rejects.toBeInstanceOf(DraftNotFoundError);
  });

  it("puts the draft back to failed when the event cannot be sent", async () => {
    const id = await failed();
    sendEvent.mockRejectedValueOnce(new Error("inngest down"));
    await expect(createReviewService(repo).retryDraft(id)).rejects.toThrow("inngest down");
    expect((await repo.getDraft(id))?.status).toBe("failed");
  });
});

describe("deleting drafts", () => {
  it("deletes a draft in any finished status and removes its files", async () => {
    const repo = new MemoryRepository();
    const removed: string[] = [];
    const service = createReviewService(repo, { removeMedia: async (id) => void removed.push(id) });
    const [pending] = await repo.listDrafts({ status: "pending_review" });
    const [failed] = await repo.listDrafts({ status: "failed" });
    if (!pending || !failed) throw new Error("sample drafts missing");

    await service.deleteDraft(pending.id);
    await service.deleteDraft(failed.slug);
    expect(await repo.getDraft(pending.id)).toBeNull();
    expect(await repo.getDraft(failed.id)).toBeNull();
    expect(removed).toEqual([pending.id, failed.id]);
    await expect(service.deleteDraft("nope")).rejects.toBeInstanceOf(DraftNotFoundError);
  });

  it("refuses a video that is still rendering", async () => {
    const repo = new MemoryRepository();
    const [rendering] = await repo.listDrafts({ status: "rendering" });
    if (!rendering) throw new Error("sample has no rendering draft");
    await expect(createReviewService(repo).deleteDraft(rendering.id)).rejects.toBeInstanceOf(ReviewRuleError);
    expect(await repo.getDraft(rendering.id)).not.toBeNull();
  });

  it("still deletes when removing the files fails, and clears all failed drafts at once", async () => {
    const repo = new MemoryRepository();
    const service = createReviewService(repo, {
      removeMedia: async () => {
        throw new Error("storage down");
      },
    });
    const failedCount = (await repo.listDrafts({ status: "failed" })).length;
    expect(await service.discardFailedDrafts()).toBe(failedCount);
    expect(await repo.listDrafts({ status: "failed" })).toEqual([]);
  });
});

describe("own footage", () => {
  const upload = { key: "drafts/x/upload-0.mp4", kind: "video" as const, name: "fight.mp4" };

  it("stores the file only for an editable draft, attaches it to a scene and can remove it", async () => {
    const repo = new MemoryRepository();
    const [draft] = await repo.listDrafts({ status: "pending_review" });
    if (!draft) throw new Error("no sample draft");
    const service = createReviewService(repo);

    const store = vi.fn(async () => upload);
    const updated = await service.attachUpload(draft.id, 0, store);
    expect(updated.scenes[0]?.upload).toEqual(upload);
    expect(updated.scenes[1]?.upload).toBeUndefined();
    await expect(service.attachUpload(draft.id, 99, store)).rejects.toBeInstanceOf(ReviewRuleError);
    expect(store).toHaveBeenCalledTimes(1); // nothing stored for a scene that does not exist

    const removed = await service.removeUpload(draft.id, 0);
    expect(removed.scenes[0]?.upload).toBeUndefined();
  });

  it("refuses footage changes once a decision is made, without storing the file", async () => {
    const repo = new MemoryRepository();
    const [approved] = await repo.listDrafts({ status: "approved" });
    if (!approved) throw new Error("no approved sample draft");
    const store = vi.fn(async () => upload);
    await expect(createReviewService(repo).attachUpload(approved.id, 0, store)).rejects.toBeInstanceOf(ReviewRuleError);
    expect(store).not.toHaveBeenCalled();
  });

  it("re-renders a draft waiting for review once, sending a retry event", async () => {
    sendEvent.mockClear();
    const repo = new MemoryRepository();
    const [draft] = await repo.listDrafts({ status: "pending_review" });
    if (!draft) throw new Error("no sample draft");
    const service = createReviewService(repo);

    const rendering = await service.rerenderDraft(draft.id);
    expect(rendering.status).toBe("rendering");
    expect(sendEvent).toHaveBeenCalledWith("draft/retry-requested", { draftId: draft.id });
    await expect(service.rerenderDraft(draft.id)).rejects.toBeInstanceOf(ReviewRuleError); // already rendering
  });
});
