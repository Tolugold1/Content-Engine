import { createJobService, createReviewService, type JobService, type ReviewService } from "@content-engine/services";

let service: ReviewService | undefined;

/** The same review service the Telegram bot uses: one write, one event, shared rules. */
export function reviews(): ReviewService {
  service ??= createReviewService();
  return service;
}

let jobService: JobService | undefined;

/** Stop and clear background jobs (Activity panel). */
export function jobs(): JobService {
  jobService ??= createJobService();
  return jobService;
}
