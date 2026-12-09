import { describe, expect, it } from "vitest";
import { pickPexelsClip } from "./clips";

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
    expect(picked).toEqual({ url: "https://v/1080x1920", credit: "Video: Ada / Pexels" });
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
