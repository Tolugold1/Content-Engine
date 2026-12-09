import { describe, expect, it, vi } from "vitest";

const news = vi.hoisted(() => ({ searchNews: vi.fn() }));
vi.mock("@content-engine/sources", () => ({
  searchNews: news.searchNews,
  distinctOutlets: (hits: Array<{ outlet: string }>) => [...new Set(hits.map((hit) => hit.outlet))],
}));

const { verificationNote, verifyStory } = await import("../src/pipeline/verify");

const story = (sources: string[], relatedNews: Array<{ url: string; title: string; outlet: string }> = []) => ({
  title: "Fury vs Joshua date confirmed",
  sources,
  summary: "",
  searchQuery: "fury joshua",
  category: "sports" as never,
  isSerious: false,
  score: 8,
  relatedNews,
});

describe("verifyStory", () => {
  it("needs two different publishers, counting feed items and search hits together", async () => {
    news.searchNews.mockResolvedValue([{ outlet: "bbc.com", title: "x", url: "https://n/1" }]);
    const one = await verifyStory(story(["X trends (NG)"]));
    expect(one).toMatchObject({ verified: false, outlets: ["bbc.com"], required: 2 });
    expect(verificationNote(one)).toContain("only 1 outlet reports this (bbc.com)");

    const two = await verifyStory(story(["News RSS"], [{ url: "https://www.punchng.com/a", title: "t", outlet: "punchng.com" }]));
    expect(two.verified).toBe(true);
    expect(two.outlets).toEqual(["punchng.com", "bbc.com"]);
  });

  it("drops an X-only rumour and trusts official fixture data", async () => {
    news.searchNews.mockResolvedValue([]);
    const rumour = await verifyStory(story(["X trends (NG)"]));
    expect(rumour.verified).toBe(false);
    expect(verificationNote(rumour)).toContain("no news outlet reports this");
    expect((await verifyStory(story(["Fixtures feed"]))).verified).toBe(true);
  });
});
