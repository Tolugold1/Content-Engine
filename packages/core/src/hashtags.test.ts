import { describe, expect, it } from "vitest";
import { composePostText, pickHashtags, toHashtag } from "./hashtags";

describe("toHashtag", () => {
  it("camel-cases a topic", () => expect(toHashtag("fury vs joshua")).toBe("#FuryVsJoshua"));
  it("rejects long phrases, numbers and single letters", () => {
    expect(toHashtag("a very long trending phrase indeed")).toBeNull();
    expect(toHashtag("2026")).toBeNull();
    expect(toHashtag("a")).toBeNull();
  });
});

describe("pickHashtags", () => {
  const base = { title: "Fury vs Joshua heavyweight fight this weekend", hook: "It is finally happening", category: "news" as const };

  it("always starts with the brand tag", () => {
    expect(pickHashtags({ ...base, scriptTags: [], trending: [] })[0]).toBe("#GoldenGist");
  });

  it("uses trending topics that are about the story and ignores unrelated ones", () => {
    const tags = pickHashtags({ ...base, scriptTags: [], trending: ["Fury Joshua", "Davido concert", "Lagos traffic"] });
    expect(tags).toContain("#FuryJoshua");
    expect(tags).not.toContain("#DavidoConcert");
    expect(tags).not.toContain("#LagosTraffic");
  });

  it("keeps the writer's tags, drops duplicates ignoring case, and adds a broad category tag", () => {
    const tags = pickHashtags({ ...base, scriptTags: ["#boxing", "#Boxing", "goldengist"], trending: [] });
    expect(tags.filter((tag) => tag.toLowerCase() === "#boxing")).toHaveLength(1);
    expect(tags.filter((tag) => tag.toLowerCase() === "#goldengist")).toHaveLength(1);
    expect(tags).toContain("#NigeriaNews");
  });

  it("never returns more than the maximum, and leaves room for the broad tags", () => {
    const tags = pickHashtags({ ...base, scriptTags: ["#a1b", "#b2c", "#c3d", "#d4e", "#e5f", "#f6g", "#g7h"], trending: ["Fury Joshua"] });
    expect(tags.length).toBeLessThanOrEqual(6);
    expect(tags).toContain("#NigeriaNews");
  });
});

describe("composePostText", () => {
  const captions = {
    tiktok: "Big fight! #boxing",
    instagram: "Big fight!",
    youtube: "Fury vs Joshua",
    x: "Big fight",
    facebook: "Big fight",
  };
  it("adds hashtags the caption lacks, skipping ones it already has", () => {
    expect(composePostText(captions, ["#Boxing", "#GoldenGist"], "tiktok")).toBe("Big fight! #boxing\n\n#GoldenGist");
    expect(composePostText(captions, ["#Boxing", "#GoldenGist"], "instagram")).toBe("Big fight!\n\n#Boxing #GoldenGist");
  });
  it("leaves a YouTube title alone", () => expect(composePostText(captions, ["#GoldenGist"], "youtube")).toBe("Fury vs Joshua"));
});
