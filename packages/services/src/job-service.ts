import { ReviewRuleError, type Job } from "@content-engine/core";
import { getRepository, type Repository } from "@content-engine/db";

export const STOPPED_NOTE = "Stopped by you";

/** Stop and clear background jobs from the dashboard's Activity list. */
export function createJobService(repo: Repository = getRepository()) {
  return {
    /**
     * Marks a running job stopped. The worker notices at its next step (and during a render)
     * and quits; a draft left in "rendering" becomes "failed" so it can be retried.
     */
    async stop(jobId: string): Promise<Job> {
      const job = await repo.stopJob(jobId, STOPPED_NOTE);
      if (!job) throw new ReviewRuleError("That job is not running.");
      if (job.draftId) {
        await repo
          .transitionDraft(job.draftId, { from: ["rendering"], to: "failed", stage: "failed", note: STOPPED_NOTE })
          .catch(() => undefined); // not rendering any more
      }
      return job;
    },

    /** Removes a finished or failed job from the list. A running job must be stopped first. */
    async remove(jobId: string): Promise<void> {
      if (!(await repo.deleteJob(jobId))) throw new ReviewRuleError("That job is still running or no longer exists.");
    },
  };
}

export type JobService = ReturnType<typeof createJobService>;
