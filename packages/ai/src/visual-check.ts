import type { ImageKind } from "@content-engine/core";
import { z } from "zod";
import { modelsFor, runStructured, type AiContext } from "./run";

export const VISUAL_CHECK_PROMPT_VERSION = "visual-check-v1";

const CheckSchema = z.object({
  images: z.array(
    z.object({
      index: z.number().int(),
      fits: z.boolean(),
      score: z.number().describe("How well it fits this scene, 1 to 10"),
      reason: z.string().describe("A few words"),
    }),
  ),
});

const SYSTEM = `You pick pictures for one scene of a short news video. You see numbered candidate images.
Mark an image fits=true only if a viewer would see it as clearly about what this scene says:
- person: it shows that person (a portrait, or them at work or an event). A different person, a crowd without them,
  a poster, a logo, a book cover or a document is not a fit. If you can't tell it is them, it does not fit.
- place: it shows that place or building recognisably.
- event: it shows the people, place or kind of moment involved (a match for a match, a courtroom for a ruling).
- generic: it matches the scene's topic and mood (a busy market for prices, a stadium crowd for football).
Always reject: images that would mislead about the story (a protest photo for a celebration, a different country's
flag or team), heavy text or watermarks, charts and maps unless the scene is about them, anything sexual, gory or
mocking. Score the fitting ones by how well they tell this scene at a glance. Be strict: no picture beats a wrong one.`;

export interface VisualBrief {
  story: string;
  sceneText: string;
  subject: string;
  kind: ImageKind;
}

export type CheckImage = { base64: string; mediaType: "image/jpeg" | "image/png" | "image/webp" };

/**
 * Looks at candidate pictures for a scene and returns the indexes of the ones that fit, best first.
 * The vision model in Settings does the looking (cheap, small previews).
 */
export async function chooseVisuals(ctx: AiContext, brief: VisualBrief, images: CheckImage[]): Promise<number[]> {
  if (images.length === 0) return [];
  const content = [
    ...images.flatMap((image, index) => [
      { type: "text" as const, text: `Image ${index}:` },
      { type: "image" as const, source: { type: "base64" as const, media_type: image.mediaType, data: image.base64 } },
    ]),
    {
      type: "text" as const,
      text: `Story: ${brief.story}\nThis scene says: "${brief.sceneText}"\nThe picture should show (${brief.kind}): ${brief.subject}\nJudge every image.`,
    },
  ];
  const result = await runStructured(ctx, {
    stage: "visual_check",
    model: modelsFor(ctx).vision,
    promptVersion: VISUAL_CHECK_PROMPT_VERSION,
    effort: "low",
    system: SYSTEM,
    content,
    schema: CheckSchema,
    maxTokens: 2_000,
  });
  return rankFits(result.images, images.length);
}

/** Keeps fitting images with a valid index, best score first, no duplicates. Exported for tests. */
export function rankFits(verdicts: Array<{ index: number; fits: boolean; score: number }>, count: number): number[] {
  const seen = new Set<number>();
  return verdicts
    .filter((item) => item.fits && item.index >= 0 && item.index < count && item.score >= 5)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.index)
    .filter((index) => !seen.has(index) && seen.add(index));
}
