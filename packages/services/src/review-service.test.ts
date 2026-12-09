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

describe("discarding failed drafts", () => {
  it("deletes only failed drafts, and reports unknown ones", async () => {
    const repo = new MemoryRepository();
    const [pending] = await repo.listDrafts({ status: "pending_review" });
    const [failed] = await repo.listDrafts({ status: "failed" });
    if (!pending || !failed) throw new Error("sample drafts missing");
    const service = createReviewService(repo);

    await expect(service.discardDraft(pending.id)).rejects.toBeInstanceOf(ReviewRuleError);
    await expect(service.discardDraft("nope")).rejects.toBeInstanceOf(DraftNotFoundError);
    await service.discardDraft(failed.id);
    expect(await repo.getDraft(failed.id)).toBeNull();
    expect(await service.discardFailedDrafts()).toBe((await repo.listDrafts({ status: "failed" })).length + 0);
  });
});
