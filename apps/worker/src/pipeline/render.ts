import type { Draft } from "@content-engine/core";
import { BRAND } from "@content-engine/core";
import {
  buildNarration,
  findVisuals,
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
import { serveAssets } from "./local-assets";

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
    const found: Array<{ scene: number; n: number; key: string; credit: string }> = [];
    let wanted = 0;
    for (const [index, scene] of draft.scenes.entries()) {
      if (!scene.imageQuery) continue;
      // One photo per ~2.5 seconds of narration (at most 3), so the video keeps cutting.
      const range = voice.scenes[index];
      const seconds = range ? range.end - range.start : scene.durationSec;
      const count = Math.min(3, Math.max(1, Math.round(seconds / 2.5)));
      wanted += 1;
      const visuals = await findVisuals(scene.imageQuery, count);
      for (const [n, visual] of visuals.entries()) {
        const key = mediaKeys.visual(draft.id, index, n);
        await getStorage().put(key, visual.bytes, visual.contentType);
        found.push({ scene: index, n, key, credit: visual.credit });
      }
    }
    const scenesWithPhotos = new Set(found.map((photo) => photo.scene)).size;
    await repo().addTimelineEvent(draft.id, "photos", `${found.length} photos for ${scenesWithPhotos} of ${wanted} scenes`);
    return found;
  });

  /**
   * Props whose audio and photos come from a local server. The files are fetched once through the R2
   * client (which retries), so the renderer never downloads signed links over the internet.
   */
  const buildProps = async () => {
    const storage = getStorage();
    const files: Record<string, Buffer> = { "voice.mp3": await storage.get(voice.key) };
    for (const photo of photos) files[`visual-${photo.scene}-${photo.n}.jpg`] = await storage.get(photo.key);
    const assets = await serveAssets(files);
    const props = buildVideoProps(draft, voice, assets.url("voice.mp3"));
    for (const photo of photos) {
      const scene = props.scenes[photo.scene];
      if (scene)
        scene.images = [...(scene.images ?? []), { url: assets.url(`visual-${photo.scene}-${photo.n}.jpg`), credit: photo.credit }];
    }
    return { props, close: assets.close };
  };

  await progress(step, jobId, "Rendering the video");
  const video = await step.run("render-video", async () => {
    const { props, close } = await buildProps();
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
      await close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  await progress(step, jobId, "Making the cover image");
  const still = await step.run("render-still", async () => {
    const { props, close } = await buildProps();
    const dir = await mkdtemp(path.join(tmpdir(), "golden-gist-"));
    try {
      const stillPath = path.join(dir, "still.png");
      await renderStillFile(props, stillPath, renderOptions());
      await getStorage().put(mediaKeys.still(draft.id), await readFile(stillPath), "image/png");
      return { still: mediaKeys.still(draft.id) };
    } finally {
      await close();
      await rm(dir, { recursive: true, force: true });
    }
  });
  const media = { ...video, ...still };

  await step.run("mark-ready", async () => {
    try {
      await repo().transitionDraft(draft.id, {
        from: ["rendering"],
        to: "pending_review",
        stage: "rendered",
        media: { video: media.video, still: media.still, audio: voice.key },
        durationSec: media.durationSec,
      });
    } catch (error) {
      // A duplicate or replayed run may already have finished this draft; that is success, not a failure.
      const current = await repo().getDraft(draft.id);
      if (current?.status !== "pending_review") throw error;
    }
  });
}
