import type { Draft } from "@content-engine/core";
import { BRAND } from "@content-engine/core";
import {
  buildNarration,
  findVisual,
  getStorage,
  mediaKeys,
  rangeTimings,
  synthesizeVoice,
  wordsFromAlignment,
} from "@content-engine/media";
import { makeCancelSignal, renderStillFile, renderVideoFile } from "@content-engine/video";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { recordUsage, renderOptions, repo } from "../context";
import { buildVideoProps } from "./draft";
import { progress, type Step } from "./jobs";

/**
 * Voice then render then mark ready, shared by the draft producer and by Retry
 * so both run exactly the same steps (and bill the same way).
 */
export async function voiceAndRender(step: Step, draft: Draft, jobId: string): Promise<void> {
  const trendId = draft.trend.id;
  await progress(step, jobId, "Recording your voice");

  const voice = await step.run("voice", async () => {
    const narration = buildNarration([...draft.scenes.map((scene) => scene.text), BRAND.outro]);
    const result = await synthesizeVoice(narration.text);
    const key = mediaKeys.audio(draft.id);
    await getStorage().put(key, result.audio, "audio/mpeg");
    await recordUsage(trendId, result.usage);
    await repo().addTimelineEvent(draft.id, "voiced", `${result.durationSec.toFixed(1)}s`);
    const timings = rangeTimings(narration, result.alignment);
    return { key, scenes: timings.slice(0, -1), outro: timings.at(-1)!, words: wordsFromAlignment(result.alignment) };
  });

  await progress(step, jobId, "Finding photos for each scene");
  const photos = await step.run("photos", async () => {
    const found: Array<{ scene: number; key: string; credit: string }> = [];
    for (const [index, scene] of draft.scenes.entries()) {
      if (!scene.imageQuery) continue;
      const visual = await findVisual(scene.imageQuery);
      if (!visual) continue;
      const key = mediaKeys.visual(draft.id, index);
      await getStorage().put(key, visual.bytes, visual.contentType);
      found.push({ scene: index, key, credit: visual.credit });
    }
    await repo().addTimelineEvent(
      draft.id,
      "photos",
      `${found.length} of ${draft.scenes.filter((scene) => scene.imageQuery).length} found`,
    );
    return found;
  });

  /** Props with fresh signed links; long renders on a slow machine can outlive a short link. */
  const buildProps = async () => {
    const storage = getStorage();
    const expiresInSeconds = 6 * 3_600;
    const props = buildVideoProps(draft, voice, await storage.signedUrl(voice.key, { expiresInSeconds }));
    for (const photo of photos) {
      const scene = props.scenes[photo.scene];
      if (scene) scene.image = { url: await storage.signedUrl(photo.key, { expiresInSeconds }), credit: photo.credit };
    }
    return props;
  };

  await progress(step, jobId, "Rendering the video");
  const video = await step.run("render-video", async () => {
    const props = await buildProps();
    const dir = await mkdtemp(path.join(tmpdir(), "golden-gist-"));
    let watcher: ReturnType<typeof setInterval> | undefined;
    try {
      const videoPath = path.join(dir, "video.mp4");
      let reported = 0;
      // "Stop" on the dashboard marks the job failed; abort the render when we see it.
      const { cancelSignal, cancel } = makeCancelSignal();
      watcher = setInterval(() => {
        void repo()
          .getJob(jobId)
          .then((job) => job?.status === "failed" && cancel())
          .catch(() => undefined);
      }, 5_000);
      await renderVideoFile(props, videoPath, {
        ...renderOptions(),
        cancelSignal,
        onProgress: (fraction) => {
          const percent = Math.floor((fraction * 100) / 10) * 10; // every 10%
          if (percent <= reported) return;
          reported = percent;
          void repo()
            .updateJob(jobId, { step: `Rendering the video (${percent}%)` })
            .catch(() => undefined);
        },
      });
      clearInterval(watcher);
      await getStorage().put(mediaKeys.video(draft.id), await readFile(videoPath), "video/mp4");
      return { video: mediaKeys.video(draft.id), durationSec: props.durationSec };
    } finally {
      clearInterval(watcher);
      await rm(dir, { recursive: true, force: true });
    }
  });

  await progress(step, jobId, "Making the cover image");
  const still = await step.run("render-still", async () => {
    const props = await buildProps();
    const dir = await mkdtemp(path.join(tmpdir(), "golden-gist-"));
    try {
      const stillPath = path.join(dir, "still.png");
      await renderStillFile(props, stillPath, renderOptions());
      await getStorage().put(mediaKeys.still(draft.id), await readFile(stillPath), "image/png");
      return { still: mediaKeys.still(draft.id) };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  const media = { ...video, ...still };

  await step.run("mark-ready", () =>
    repo().transitionDraft(draft.id, {
      from: ["rendering"],
      to: "pending_review",
      stage: "rendered",
      media: { video: media.video, still: media.still, audio: voice.key },
      durationSec: media.durationSec,
    }),
  );
}
