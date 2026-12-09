import type { Draft } from "@content-engine/core";
import { BRAND } from "@content-engine/core";
import { buildNarration, getStorage, mediaKeys, rangeTimings, synthesizeVoice, wordsFromAlignment } from "@content-engine/media";
import { renderStillFile, renderVideoFile } from "@content-engine/video";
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

  await progress(step, jobId, "Rendering the video");
  const media = await step.run("render", async () => {
    const storage = getStorage();
    const audioUrl = await storage.signedUrl(voice.key, { expiresInSeconds: 3_600 });
    const props = buildVideoProps(draft, voice, audioUrl);
    const dir = await mkdtemp(path.join(tmpdir(), "golden-gist-"));
    try {
      const videoPath = path.join(dir, "video.mp4");
      const stillPath = path.join(dir, "still.png");
      let reported = 0;
      await renderVideoFile(props, videoPath, {
        ...renderOptions(),
        onProgress: (fraction) => {
          const percent = Math.floor((fraction * 100) / 10) * 10; // every 10%
          if (percent <= reported) return;
          reported = percent;
          void repo()
            .updateJob(jobId, { step: `Rendering the video (${percent}%)` })
            .catch(() => undefined);
        },
      });
      await renderStillFile(props, stillPath, renderOptions());
      await storage.put(mediaKeys.video(draft.id), await readFile(videoPath), "video/mp4");
      await storage.put(mediaKeys.still(draft.id), await readFile(stillPath), "image/png");
      return { video: mediaKeys.video(draft.id), still: mediaKeys.still(draft.id), durationSec: props.durationSec };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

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
