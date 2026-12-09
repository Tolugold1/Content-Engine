import type { Job, JobKind } from "@content-engine/core";
import { errorMessage } from "@content-engine/core";
import { env } from "@content-engine/config";
import { STOPPED_NOTE, type inngest } from "@content-engine/services";
import { NonRetriableError } from "inngest";
import { jobFailedMessage } from "@content-engine/telegram";
import { repo, telegramOrNull } from "../context";

/** The slice of Inngest's `step` the pipeline helpers use; each call is retried on its own. */
export type Step = Pick<Parameters<Parameters<typeof inngest.createFunction>[1]>[0]["step"], "run">;

/**
 * Activity tracking. Every write happens inside a step, so a replayed run
 * never creates a second job or repeats an update.
 */
export function startJob(step: Step, runId: string, job: { kind: JobKind; title: string; step: string; draftId?: string }): Promise<Job> {
  return step.run("start-job", () => repo().startJob({ ...job, runId })) as Promise<Job>;
}

/** Records what the job is about to do; `label` doubles as the step id, so keep it unique within a run. */
export function progress(step: Step, jobId: string, label: string, extra: { title?: string; draftId?: string } = {}) {
  return step.run(`progress: ${label}`, async () => {
    // Stopping a job marks it failed; quit here instead of starting the next stage.
    if ((await repo().getJob(jobId))?.status === "failed") throw new NonRetriableError(STOPPED_NOTE);
    await repo().updateJob(jobId, { step: label, ...extra });
  });
}

export function finishJob(step: Step, jobId: string, note: string, draftId?: string) {
  return step.run("finish-job", () =>
    repo().updateJob(jobId, { status: "succeeded", step: "Done", note, ...(draftId ? { draftId } : {}) }),
  );
}

/**
 * Called from a function's onFailure: marks the run's job failed and tells you
 * on Telegram. Never throws, so a notification problem can't hide the failure.
 */
export async function reportJobFailure(runId: string, error: unknown): Promise<void> {
  try {
    const job = await repo().failJobByRun(runId, errorMessage(error).slice(0, 300));
    const bot = telegramOrNull();
    if (!job || !bot) return;
    const message = jobFailedMessage(job, env().APP_URL);
    await bot.client.sendMessage(bot.chatId, message.html, message.replyMarkup ? { replyMarkup: message.replyMarkup } : {});
  } catch (reportError) {
    console.error("[worker] could not report a job failure", reportError);
  }
}
