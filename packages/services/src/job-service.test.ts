import { ReviewRuleError } from "@content-engine/core";
import { MemoryRepository } from "@content-engine/db";
import { describe, expect, it } from "vitest";
import { createJobService, STOPPED_NOTE } from "./job-service";

describe("job service", () => {
  it("stops a running job, frees its rendering draft for retry, and refuses a second stop", async () => {
    const repo = new MemoryRepository();
    const [draft] = await repo.listDrafts({ status: "pending_review" });
    if (!draft) throw new Error("no sample draft");
    await repo.transitionDraft(draft.id, { from: ["pending_review"], to: "rendering", stage: "retried" });
    const job = await repo.startJob({ kind: "retry", title: draft.title, step: "Rendering the video", draftId: draft.id });
    const jobs = createJobService(repo);

    const stopped = await jobs.stop(job.id);
    expect(stopped).toMatchObject({ status: "failed", note: STOPPED_NOTE });
    expect((await repo.getDraft(draft.id))?.status).toBe("failed");
    await expect(jobs.stop(job.id)).rejects.toBeInstanceOf(ReviewRuleError);
  });

  it("deletes finished jobs only, never a running one", async () => {
    const repo = new MemoryRepository();
    const jobs = createJobService(repo);
    const running = await repo.startJob({ kind: "scan", title: "Scan", step: "Scanning" });
    await expect(jobs.remove(running.id)).rejects.toBeInstanceOf(ReviewRuleError);

    await jobs.stop(running.id);
    await jobs.remove(running.id);
    expect(await repo.getJob(running.id)).toBeNull();
    await expect(jobs.remove(running.id)).rejects.toBeInstanceOf(ReviewRuleError);
  });
});
