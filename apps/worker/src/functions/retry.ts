import { errorMessage } from "@content-engine/core";
import { events, inngest } from "@content-engine/services";
import { repo } from "../context";
import { finishJob, reportJobFailure, startJob } from "../pipeline/jobs";
import { voiceAndRender } from "../pipeline/render";

/**
 * Retry for a draft that failed in voice or render. The dashboard has already
 * moved it failed -> rendering; this reruns only those steps on the saved
 * script, so nothing already paid for (research, writing, claim check) repeats.
 */
export const retryDraft = inngest.createFunction(
  {
    id: "retry-draft",
    triggers: [events.draftRetryRequested],
    concurrency: 1, // shares the CPU-heavy render with produce-draft's one-at-a-time rule
    retries: 2,
    onFailure: async ({ event, error }) => {
      await repo()
        .transitionDraft(event.data.event.data.draftId, {
          from: ["rendering"],
          to: "failed",
          stage: "failed",
          note: errorMessage(error).slice(0, 300),
        })
        .catch(() => undefined); // already moved on
      await reportJobFailure(event.data.run_id, error);
    },
  },
  async ({ event, step, runId }) => {
    const draft = await step.run("load-draft", async () => {
      const found = await repo().getDraft(event.data.draftId);
      if (!found) throw new Error(`Draft ${event.data.draftId} not found`);
      return found;
    });
    const job = await startJob(step, runId, { kind: "retry", title: draft.title, step: "Starting", draftId: draft.id });
    await voiceAndRender(step, draft, job.id);
    await step.sendEvent("announce-draft", { name: "draft/ready", data: { draftId: draft.id } });
    await finishJob(step, job.id, "Ready for review", draft.id);
    return { draftId: draft.id, status: "pending_review" };
  },
);
