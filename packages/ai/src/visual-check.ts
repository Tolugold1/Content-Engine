import type { ImageKind } from "@content-engine/core";
import { z } from "zod";
import { modelsFor, runStructured, type AiContext } from "./run";

export const VISUAL_CHECK_PROMPT_VERSION = "visual-check-v2";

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

const SYSTEM = `You pick pictures for one scene of a short news video. You see numbered candidate images, each with a label
saying what its file says it shows.
Never try to recognise anyone from their face. For who is pictured, trust the label: if the label names the person, treat the
photo as that person. Your job is to judge what the picture is, not who.
Mark fits=true when the picture would work behind this scene:
- person: a photo of a person or people (a portrait, a speech, a match, an event) whose label names the subject.
  Not a logo, signature, document, book cover, poster, building, map or cartoon.
- place: a photo of a place, building or institution that matches the label.
- event: the people, place or kind of moment involved (a match for a match, a parliament for a vote).
- generic: matches the scene's topic and mood (a busy market for prices, a stadium crowd for football).
Reject only real problems: the wrong kind of picture (above), a label about something else, images that would mislead
about the story (a protest photo for a celebration, another country's flag or team), heavy text or watermarks,
anything sexual, gory or mocking. Old photos and photos from a different event are fine for a person.
Score the fitting ones 1 to 10 by how well they tell this scene at a glance.`;

export interface VisualBrief {
  story: string;
  sceneText: string;
  subject: string;
  kind: ImageKind;
}

export type CheckImage = { base64: string; mediaType: "image/jpeg" | "image/png" | "image/webp"; label?: string };

/**
 * Looks at candidate pictures for a scene and returns the indexes of the ones that fit, best first.
 * The vision model in Settings does the looking (cheap, small previews).
 */
export async function chooseVisuals(ctx: AiContext, brief: VisualBrief, images: CheckImage[]): Promise<number[]> {
  if (images.length === 0) return [];
  const content = [
    ...images.flatMap((image, index) => [
      { type: "text" as const, text: `Image ${index}. Label: ${image.label?.trim() || "(none)"}` },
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
    .filter((item) => item.fits && item.index >= 0 && item.index < count && item.score >= 4)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.index)
    .filter((index) => !seen.has(index) && seen.add(index));
}
