import { describe, expect, it } from "vitest";
import { pickPexelsClip, pickPixabayClip } from "./clips";

const file = (width: number, height: number, type = "video/mp4") => ({
  file_type: type,
  width,
  height,
  link: `https://v/${width}x${height}`,
});

describe("pickPexelsClip", () => {
  it("takes the sharpest portrait mp4 up to 1080 wide, and credits the filmmaker", () => {
    const picked = pickPexelsClip([
      {
        duration: 12,
        user: { name: "Ada" },
        video_files: [file(360, 640), file(720, 1280), file(1080, 1920), file(2160, 3840), file(1920, 1080)],
      },
    ]);
    expect(picked).toMatchObject({ url: "https://v/1080x1920", credit: "Video: Ada / Pexels" });
  });

  it("skips clips that are too short or too long, landscape only, or not mp4", () => {
    expect(pickPexelsClip([{ duration: 2, video_files: [file(720, 1280)] }])).toBeNull();
    expect(pickPexelsClip([{ duration: 90, video_files: [file(720, 1280)] }])).toBeNull();
    expect(pickPexelsClip([{ duration: 10, video_files: [file(1920, 1080)] }])).toBeNull();
    expect(pickPexelsClip([{ duration: 10, video_files: [file(720, 1280, "video/webm")] }])).toBeNull();
    expect(pickPexelsClip([])).toBeNull();
  });

  it("only takes clips long enough to cover the scene", () => {
    const videos = [{ duration: 4, video_files: [file(720, 1280)] }];
    expect(pickPexelsClip(videos, 4)).not.toBeNull();
    expect(pickPexelsClip(videos, 6)).toBeNull();
  });
});

describe("pickPixabayClip", () => {
  const sizes = (large: number) => ({
    large: { url: "https://p/large.mp4", width: 1920, height: 1080, size: large },
    medium: { url: "https://p/medium.mp4", width: 1280, height: 720, size: 4_000_000 },
    small: { url: "https://p/small.mp4", width: 960, height: 540, size: 2_000_000 },
    tiny: { url: "https://p/tiny.mp4", width: 640, height: 360, size: 1_000_000 },
  });

  it("takes the 1080p file, or the next size down when it is too big to download", () => {
    expect(pickPixabayClip([{ duration: 10, user: "Sam", videos: sizes(9_000_000) }])).toMatchObject({
      url: "https://p/large.mp4",
      credit: "Video: Sam / Pixabay",
    });
    expect(pickPixabayClip([{ duration: 10, videos: sizes(60_000_000) }])?.url).toBe("https://p/medium.mp4");
  });

  it("skips clips too short for the scene or too long", () => {
    expect(pickPixabayClip([{ duration: 5, videos: sizes(1) }], 8)).toBeNull();
    expect(pickPixabayClip([{ duration: 120, videos: sizes(1) }])).toBeNull();
  });
});
