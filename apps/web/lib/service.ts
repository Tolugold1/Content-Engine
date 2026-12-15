import { isConfigured } from "@content-engine/config";
import { getStorage, mediaKeys } from "@content-engine/media";
import { createJobService, createReviewService, type JobService, type ReviewService } from "@content-engine/services";

let service: ReviewService | undefined;

/** The same review service the Telegram bot uses: one write, one event, shared rules. */
export function reviews(): ReviewService {
  service ??= createReviewService(undefined, {
    // Deleting a draft also frees its video, still, voice and footage in R2.
    removeMedia: (draftId) => (isConfigured("storage") ? getStorage().deletePrefix(mediaKeys.folder(draftId)) : Promise.resolve()),
  });
  return service;
}

let jobService: JobService | undefined;

/** Stop and clear background jobs (Activity panel). */
export function jobs(): JobService {
  jobService ??= createJobService();
  return jobService;
}
