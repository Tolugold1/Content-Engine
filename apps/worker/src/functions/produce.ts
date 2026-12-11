import { analyseReactions, checkClaims, researchStory, writeScript, type Dossier } from "@content-engine/ai";
import { errorMessage } from "@content-engine/core";
import { events, inngest } from "@content-engine/services";
import { fetchTrendingTopics, searchReactions } from "@content-engine/sources";
import { activeCosts, aiContext, recordUsage, repo } from "../context";
import { toNewDraft } from "../pipeline/draft";
import { verificationNote, verifyStory } from "../pipeline/verify";
import { finishJob, progress, reportJobFailure, startJob } from "../pipeline/jobs";
import { voiceAndRender } from "../pipeline/render";

/**
 * Draft producer: reactions -> research -> script -> claim check (one revision)
 * -> voice -> render -> ready for review. Each step is retried on its own, so a
 * render hiccup never re-runs (or re-bills) the writing steps.
 */
export const produceDraft = inngest.createFunction(
  {
    id: "produce-draft",
    triggers: [events.storySelected],
    concurrency: 1, // rendering is CPU-heavy; one draft at a time
    retries: 2,
    onFailure: async ({ event, error }) => {
      const title = event.data.event.data.title;
      const stuck = (await repo().listDrafts({ status: "rendering", limit: 20 })).filter((draft) => draft.trend.title === title);
      for (const draft of stuck) {
        await repo().transitionDraft(draft.id, {
          from: ["rendering"],
          to: "failed",
          stage: "failed",
          note: errorMessage(error).slice(0, 300),
        });
      }
      await reportJobFailure(event.data.run_id, error);
    },
  },
  async ({ event, step, runId }) => {
    const story = event.data;
    const job = await startJob(step, runId, { kind: "draft", title: story.title, step: "Starting" });
    const costs = await step.run("load-settings", () => activeCosts());

    // Verify first: an X-only rumour is dropped here, before anything is paid for.
    await progress(step, job.id, "Checking that reputable outlets report this");
    const verification = await step.run("verify-story", () => verifyStory(story));
    if (!verification.verified) {
      await finishJob(step, job.id, verificationNote(verification));
      return { skipped: "not verified", outlets: verification.outlets };
    }

    const trend = await step.run("save-trend", () => {
      const seen = new Set<string>();
      const articles = [
        ...story.relatedNews,
        ...verification.hits.map((hit) => ({ url: hit.url, title: hit.title, outlet: hit.outlet, snippet: hit.title })),
      ].filter((item) => !seen.has(item.url) && seen.add(item.url));
      return repo().saveTrend(
        { title: story.title, sources: story.sources, mood: "debate", reactionSummary: "", topTakes: [], viralityScore: story.score },
        articles.slice(0, 12).map(({ url, title, outlet, snippet }) => ({ url, title, outlet, ...(snippet ? { snippet } : {}) })),
      );
    });

    await progress(step, job.id, "Reading what people say on X");
    const reactions = await step.run("pull-reactions", async () => {
      const result = await searchReactions(story.searchQuery, costs.xReactionsPerStory);
      await recordUsage(trend.id, result.usage);
      return result.reactions;
    });

    await progress(step, job.id, "Summarising the reactions");
    const analysis = await step.run("analyse-reactions", async () => {
      const result = await analyseReactions(aiContext(trend.id, costs), story, reactions);
      await repo().updateTrend(trend.id, {
        mood: result.mood,
        reactionSummary: result.reactionSummary,
        topTakes: result.topTakes,
        viralityScore: result.viralityScore,
      });
      return result;
    });

    await progress(step, job.id, "Researching the story");
    const evidence = await step.run("research", async () => {
      const research = await researchStory(aiContext(trend.id, costs), story);
      await repo().addEvidence(trend.id, research.evidence);
      return repo().listEvidence(trend.id);
    });

    const dossier: Dossier = {
      title: story.title,
      summary: story.summary,
      category: story.category,
      isSerious: story.isSerious,
      tone: analysis.tone,
      mood: analysis.mood,
      reactionSummary: analysis.reactionSummary,
      topTakes: analysis.topTakes,
      angle: analysis.angle,
      evidence,
    };

    await progress(step, job.id, "Writing the script");
    let script = await step.run("write-script", () => writeScript(aiContext(trend.id, costs), dossier));
    await progress(step, job.id, "Checking every claim");
    let check = await step.run("check-claims", () => checkClaims(aiContext(trend.id, costs), script, evidence));
    if (!check.passed) {
      await progress(step, job.id, "Rewriting after the claim check");
      const previous = script;
      const issues = check.issues;
      script = await step.run("revise-script", () => writeScript(aiContext(trend.id, costs), dossier, { previous, issues }));
      check = await step.run("recheck-claims", () => checkClaims(aiContext(trend.id, costs), script, evidence));
    }

    await progress(step, job.id, "Saving the draft");
    const trending = await step.run("trending-topics", () => fetchTrendingTopics());
    const at = new Date().toISOString();
    const draft = await step.run("create-draft", () =>
      repo().createDraft(
        toNewDraft({
          trendId: trend.id,
          category: story.category,
          script,
          check,
          trending,
          status: check.passed ? "rendering" : "failed",
          timeline: [
            { stage: "trend_detected", at: trend.detectedAt, note: story.sources.join(", ") },
            { stage: "reactions_summarised", at, note: `${reactions.length} posts · mood ${analysis.mood}` },
            { stage: "script_written", at, note: `${script.scenes.length} scenes` },
            { stage: "claims_checked", at, note: check.passed ? `${check.claims.length} claims supported` : "Blocked" },
            ...(check.passed
              ? []
              : [{ stage: "failed" as const, at, note: `Claim check failed twice: ${check.issues.join(" ")}`.slice(0, 500) }]),
          ],
        }),
      ),
    );
    if (!check.passed) {
      await step.run("finish-job", () =>
        repo().updateJob(job.id, {
          status: "failed",
          step: "Claim check",
          note: "Blocked: the claim check failed twice",
          draftId: draft.id,
        }),
      );
      return { draftId: draft.id, status: "failed", issues: check.issues };
    }
    await step.run("link-draft", () => repo().updateJob(job.id, { draftId: draft.id }));

    await voiceAndRender(step, draft, job.id);
    await step.sendEvent("announce-draft", { name: "draft/ready", data: { draftId: draft.id } });
    await finishJob(step, job.id, "Ready for review", draft.id);
    return { draftId: draft.id, status: "pending_review" };
  },
);
