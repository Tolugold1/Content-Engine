import { AbsoluteFill, Img, interpolate, OffthreadVideo, useCurrentFrame } from "remotion";
import type { SceneImage } from "../props";
import { CREAM, FONT } from "./theme";

/**
 * A real photo behind a scene: slow zoom and drift, fade in, dark gradients so the
 * brand bar, captions and cards stay readable, and the licence credit in the corner.
 */
export function ScenePhoto({ image, frames, index }: { image: SceneImage; frames: number; index: number }) {
  const frame = useCurrentFrame();
  const progress = interpolate(frame, [0, Math.max(1, frames)], [0, 1], { extrapolateRight: "clamp" });
  const direction = index % 2 === 0 ? 1 : -1;
  const fade = frames <= 1 ? 1 : interpolate(frame, [0, 8], [0, 1], { extrapolateRight: "clamp" }); // a still has no fade
  return (
    <AbsoluteFill style={{ opacity: fade }}>
      <AbsoluteFill style={{ overflow: "hidden" }}>
        <Img
          src={image.url}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            transform: `scale(${1.04 + progress * 0.12}) translateX(${direction * progress * -24}px)`,
          }}
        />
      </AbsoluteFill>
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(to bottom, rgba(10,8,4,0.85) 0%, rgba(10,8,4,0.15) 22%, rgba(10,8,4,0.1) 45%, rgba(10,8,4,0.8) 100%)",
        }}
      />
      <div
        style={{ position: "absolute", left: 48, bottom: 64, maxWidth: 640, fontFamily: FONT, fontSize: 24, color: CREAM, opacity: 0.75 }}
      >
        {image.credit}
      </div>
    </AbsoluteFill>
  );
}

/** Footage playing behind a scene (a stock clip or the owner's upload): muted, looped, same readable overlay as photos. */
export function SceneClip({ clip }: { clip: SceneImage }) {
  const frame = useCurrentFrame();
  const fade = interpolate(frame, [0, 8], [0, 1], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ opacity: fade }}>
      <AbsoluteFill style={{ overflow: "hidden" }}>
        <OffthreadVideo src={clip.url} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      </AbsoluteFill>
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(to bottom, rgba(10,8,4,0.85) 0%, rgba(10,8,4,0.15) 22%, rgba(10,8,4,0.1) 45%, rgba(10,8,4,0.8) 100%)",
        }}
      />
      {clip.credit ? (
        <div
          style={{ position: "absolute", left: 48, bottom: 64, maxWidth: 640, fontFamily: FONT, fontSize: 24, color: CREAM, opacity: 0.75 }}
        >
          {clip.credit}
        </div>
      ) : null}
    </AbsoluteFill>
  );
}
