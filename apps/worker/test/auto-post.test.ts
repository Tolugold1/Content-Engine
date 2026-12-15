import { PublishError, type Publisher, type PublishRequest } from "@content-engine/publishers";
import { createSampleDrafts } from "@content-engine/db";
import type { Draft } from "@content-engine/core";
import { describe, expect, it, vi } from "vitest";
import { publishDraft, summariseOutcomes, type AutoPostDeps } from "../src/pipeline/auto-post";

const approved = (): Draft => {
  const draft = createSampleDrafts().find((item) => item.status === "approved" && item.posts.length === 0);
  if (!draft) throw new Error("sample data has no approved draft without posts");
  return { ...draft, media: { ...draft.media, video: "videos/x.mp4" } };
};

function deps(draft: Draft | null, overrides: Partial<AutoPostDeps> = {}): AutoPostDeps & { recorded: string[]; timeline: string[] } {
  const recorded: string[] = [];
  const timeline: string[] = [];
  return {
    recorded,
    timeline,
    getDraft: async () => draft,
    readVideo: async () => new Uint8Array([1]),
    videoUrl: async () => "https://files.example/x.mp4",
    getAuth: async () => ({ accessToken: "token", accountId: null, accountName: null }),
    recordPost: async (_id, platform, url) => void recorded.push(`${platform} ${url}`),
    addTimelineEvent: async (_id, stage, note) => void timeline.push(`${stage}: ${note}`),
    sleep: async () => {},
    ...overrides,
  };
}

const publisher = (publish: Publisher["publish"]): Publisher => ({
  platform: "youtube",
  label: "YouTube Shorts",
  publish,
});

describe("publishDraft", () => {
  it("publishes an approved draft and records the post", async () => {
    const draft = approved();
    const publish = vi.fn(async (_request: PublishRequest) => ({ url: "https://youtube.com/shorts/abc", externalId: "abc" }));
    const d = deps(draft);
    const outcome = await publishDraft(draft.id, publisher(publish), d);
    expect(outcome).toEqual({ platform: "youtube", status: "posted", url: "https://youtube.com/shorts/abc" });
    expect(d.recorded).toEqual(["youtube https://youtube.com/shorts/abc"]);
    const sent = publish.mock.calls[0]![0];
    expect(sent.title).toBe(draft.captions.youtube);
    expect(sent.text).toContain("#GoldenGist");
  });

  it("does not post a draft that is not approved, or one already posted to that platform", async () => {
    const publish = vi.fn();
    const pending = { ...approved(), status: "pending_review" as const };
    expect((await publishDraft(pending.id, publisher(publish), deps(pending))).status).toBe("skipped");
    const done = approved();
    done.posts = [
      {
        platform: "youtube",
        url: "https://youtube.com/shorts/old",
        postedAt: new Date().toISOString(),
        via: "manual",
      } as Draft["posts"][number],
    ];
    expect(await publishDraft(done.id, publisher(publish), deps(done))).toMatchObject({ status: "skipped", reason: "Already posted" });
    expect(publish).not.toHaveBeenCalled();
  });

  it("retries a temporary failure and then succeeds", async () => {
    const draft = approved();
    const publish = vi
      .fn<Publisher["publish"]>()
      .mockRejectedValueOnce(new PublishError("youtube", "HTTP 503", true))
      .mockResolvedValueOnce({ url: "https://youtube.com/shorts/ok", externalId: "ok" });
    const outcome = await publishDraft(draft.id, publisher(publish), deps(draft));
    expect(outcome.status).toBe("posted");
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it("gives up straight away on a rejected login and records the failure", async () => {
    const draft = approved();
    const publish = vi.fn(async () => {
      throw new PublishError("youtube", "login rejected", false);
    });
    const d = deps(draft);
    const outcome = await publishDraft(draft.id, publisher(publish), d);
    expect(outcome).toMatchObject({ status: "failed" });
    expect(publish).toHaveBeenCalledTimes(1);
    expect(d.timeline[0]).toContain("post_failed: YouTube Shorts");
    expect(d.recorded).toEqual([]);
  });
});

describe("summariseOutcomes", () => {
  it("lists each platform and tells you to post by hand where it failed", () => {
    const text = summariseOutcomes("Title", [
      { platform: "youtube", status: "posted", url: "https://y/1", label: "YouTube Shorts" },
      { platform: "instagram", status: "failed", reason: "token expired", label: "Instagram Reels" },
    ]);
    expect(text).toContain("✅ YouTube Shorts: https://y/1");
    expect(text).toContain("Instagram Reels failed: token expired");
  });
});
