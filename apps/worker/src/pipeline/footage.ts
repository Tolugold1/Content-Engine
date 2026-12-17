import { chooseVisuals, type AiContext, type CheckImage } from "@content-engine/ai";
import { errorMessage, type Draft, type ImageKind, type Scene } from "@content-engine/core";
import {
  downloadClip,
  downloadPreview,
  downloadVisual,
  findClipCandidates,
  findVisualCandidates,
  type ClipCandidate,
  type VisualCandidate,
} from "@content-engine/media";

export interface FootagePhoto {
  scene: number;
  n: number;
  key: string;
  credit: string;
}
export interface FootageClip {
  scene: number;
  key: string;
  credit: string;
}
export interface Footage {
  photos: FootagePhoto[];
  clips: FootageClip[];
  /** One line for the timeline, e.g. "12 of 31 pictures fit; photos for 5 of 5 scenes". */
  note: string;
}

/** Where footage goes and how it is checked. Replaced in tests. */
export interface FootageDeps {
  ai: AiContext;
  store(key: string, bytes: Buffer, contentType: string): Promise<void>;
  photoKey(scene: number, n: number): string;
  clipKey(scene: number): string;
  /** Seconds of narration for a scene (from the voice timings). */
  secondsFor(scene: number): number;
  findPhotos?: typeof findVisualCandidates;
  findClips?: typeof findClipCandidates;
  choose?: typeof chooseVisuals;
  preview?: typeof downloadPreview;
  getPhoto?: typeof downloadVisual;
  getClip?: typeof downloadClip;
}

const CHECKABLE = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Background footage by topic, used only when no picture fitted any scene. */
const TOPIC_FOOTAGE: Record<string, string> = {
  celebrity: "red carpet lights",
  football: "football stadium crowd",
  news: "city street people",
  culture: "concert crowd lights",
};

/** Older drafts have no imageKind: a clip query meant a generic scene, a photo query a named subject. */
export function kindOf(scene: Scene): ImageKind {
  return scene.imageKind ?? (scene.clipQuery ? "generic" : "person");
}

/**
 * Finds pictures that fit each scene. Candidates are gathered (stock only for generic scenes), small previews
 * are shown to the vision model with the scene's words, and only the ones it says fit are used. A scene left
 * without a picture borrows one that fitted another scene of the same story, never a random stock photo.
 */
export async function gatherFootage(draft: Draft, deps: FootageDeps): Promise<Footage> {
  const findPhotos = deps.findPhotos ?? findVisualCandidates;
  const findClips = deps.findClips ?? findClipCandidates;
  const choose = deps.choose ?? chooseVisuals;
  const preview = deps.preview ?? downloadPreview;
  const getPhoto = deps.getPhoto ?? downloadVisual;
  const getClip = deps.getClip ?? downloadClip;

  // Previews already downloaded, by URL. A Wikimedia candidate is checked at full size, so its preview is the photo.
  const previews = new Map<string, { bytes: Buffer; contentType: string }>();
  const photos: FootagePhoto[] = [];
  const clips: FootageClip[] = [];
  let checked = 0;
  let fitted = 0;
  const wanted = draft.scenes.filter((scene) => !scene.upload && (scene.imageQuery || scene.clipQuery));

  /** Shows the candidates' previews to the vision model; returns the fitting ones, best first. */
  async function pick<T extends { previewUrl: string | null; label?: string; credit: string }>(
    scene: Pick<Scene, "text" | "imageKind" | "clipQuery">,
    subject: string,
    candidates: T[],
  ): Promise<T[]> {
    const shown: Array<{ candidate: T; image: CheckImage }> = [];
    for (const candidate of candidates) {
      if (!candidate.previewUrl) continue;
      const file = await preview(candidate.previewUrl);
      if (file) previews.set(candidate.previewUrl, file);
      const type = file?.contentType.split(";")[0]?.trim() ?? "";
      if (!file || !CHECKABLE.has(type)) continue;
      shown.push({
        candidate,
        image: { base64: file.bytes.toString("base64"), mediaType: type as CheckImage["mediaType"], label: candidate.label ?? "" },
      });
    }
    if (shown.length === 0) return [];
    checked += shown.length;
    const brief = { story: `${draft.title}. ${draft.hook}`, sceneText: scene.text, subject, kind: kindOf(scene as Scene) };
    try {
      const order = await choose(
        deps.ai,
        brief,
        shown.map((item) => item.image),
      );
      fitted += order.length;
      return order.map((index) => shown[index]!.candidate);
    } catch (error) {
      // The check is down: keep only Wikimedia photos whose file name matched the subject, never unchecked stock.
      console.warn(`[footage] picture check failed: ${errorMessage(error)}`);
      return shown.map((item) => item.candidate).filter((candidate) => (candidate as Partial<VisualCandidate>).source === "wikimedia");
    }
  }

  for (const scene of wanted) {
    const index = scene.index;
    const kind = kindOf(scene);
    const seconds = deps.secondsFor(index);

    if (scene.clipQuery && kind === "generic") {
      const candidates: ClipCandidate[] = await findClips(scene.clipQuery, Math.ceil(seconds), 4);
      let placed = false;
      for (const candidate of await pick(scene, scene.clipQuery, candidates)) {
        const clip = await getClip(candidate);
        if (!clip) continue;
        const key = deps.clipKey(index);
        await deps.store(key, clip.bytes, "video/mp4");
        clips.push({ scene: index, key, credit: clip.credit });
        placed = true;
        break;
      }
      if (placed || !scene.imageQuery) continue;
    }

    if (!scene.imageQuery) continue;
    // One photo per ~2.5 seconds of narration (at most 3), so the video keeps cutting.
    const count = Math.min(3, Math.max(1, Math.round(seconds / 2.5)));
    const candidates = await findPhotos(scene.imageQuery, { max: 4, allowStock: kind === "generic" });
    let n = 0;
    for (const candidate of await pick(scene, scene.imageQuery, candidates)) {
      if (n >= count) break;
      const ready = candidate.previewUrl === candidate.url ? previews.get(candidate.url) : undefined;
      const photo = ready ? { ...ready, credit: candidate.credit, source: candidate.source } : await getPhoto(candidate);
      if (!photo) continue;
      const key = deps.photoKey(index, n);
      await deps.store(key, photo.bytes, photo.contentType);
      photos.push({ scene: index, n, key, credit: photo.credit });
      n += 1;
    }
  }

  // Scenes still without a picture borrow ones that fitted other scenes, so nothing unrelated is shown.
  const covered = () => new Set([...photos.map((photo) => photo.scene), ...clips.map((clip) => clip.scene)]);
  const pool = [...photos];
  let borrowed = 0;
  if (pool.length > 0) {
    for (const scene of wanted) {
      if (covered().has(scene.index)) continue;
      const donor = pool[borrowed % pool.length]!;
      photos.push({ scene: scene.index, n: 0, key: donor.key, credit: donor.credit });
      borrowed += 1;
    }
  }

  // Nothing fitted anywhere: play one background clip for the story's topic rather than an empty video.
  let background = 0;
  const bare = draft.scenes.filter((scene) => !scene.upload && !covered().has(scene.index));
  if (photos.length === 0 && clips.length === 0 && bare.length > 0) {
    const query = draft.scenes.find((scene) => scene.clipQuery)?.clipQuery ?? TOPIC_FOOTAGE[draft.category] ?? TOPIC_FOOTAGE.news!;
    const seconds = Math.max(...bare.map((scene) => deps.secondsFor(scene.index)), 3);
    const candidates = await findClips(query, Math.ceil(seconds), 4);
    const checkedClips = await pick({ text: draft.hook, imageKind: "generic" }, query, candidates);
    for (const candidate of [...checkedClips, ...candidates.filter((item) => !checkedClips.includes(item))]) {
      const clip = await getClip(candidate);
      if (!clip) continue;
      const key = deps.clipKey(bare[0]!.index);
      await deps.store(key, clip.bytes, "video/mp4");
      for (const scene of bare) clips.push({ scene: scene.index, key, credit: clip.credit });
      background = bare.length;
      break;
    }
  }

  const note = [
    checked > 0 ? `${fitted} of ${checked} pictures checked fit their scene` : "No pictures to check",
    `${photos.length - borrowed} photos and ${clips.length - background} clips for ${covered().size} of ${wanted.length} scenes`,
    borrowed ? `${borrowed} reused from the same story` : "",
    background ? `no picture fitted, so a background clip plays behind ${background} scenes` : "",
  ]
    .filter(Boolean)
    .join("; ");
  return { photos, clips, note };
}
