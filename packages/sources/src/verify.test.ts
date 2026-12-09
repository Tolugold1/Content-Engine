import { describe, expect, it } from "vitest";
import { distinctOutlets, parseGoogleNews, relevantHits } from "./verify";

const xml = `<?xml version="1.0"?><rss><channel>
<item><title>Fury and Joshua agree Wembley date - Punch Newspapers</title><link>https://news.google.com/rss/articles/a</link><pubDate>Tue, 08 Dec 2026 10:00:00 GMT</pubDate><source url="https://punchng.com">Punch Newspapers</source></item>
<item><title>Joshua vs Fury: fight date confirmed - BBC Sport</title><link>https://news.google.com/rss/articles/b</link><pubDate>Tue, 08 Dec 2026 11:00:00 GMT</pubDate><source url="https://www.bbc.com">BBC Sport</source></item>
<item><title>Best jollof rice recipes - Some Blog</title><link>https://news.google.com/rss/articles/c</link><source url="https://someblog.example">Some Blog</source></item>
<item><title>No source element</title><link>https://news.google.com/rss/articles/d</link></item>
</channel></rss>`;

describe("news verification", () => {
  it("reads publishers from Google News and strips the appended outlet name", () => {
    const hits = parseGoogleNews(xml);
    expect(hits).toHaveLength(3);
    expect(hits[0]).toMatchObject({ outlet: "punchng.com", title: "Fury and Joshua agree Wembley date" });
    expect(hits[1]?.outlet).toBe("bbc.com");
  });

  it("counts only articles about the story, and each publisher once", () => {
    const relevant = relevantHits(parseGoogleNews(xml), "Fury vs Joshua fight date confirmed");
    expect(relevant.map((hit) => hit.outlet)).toEqual(["punchng.com", "bbc.com"]);
    expect(distinctOutlets([...relevant, ...relevant])).toEqual(["punchng.com", "bbc.com"]);
    expect(relevantHits(parseGoogleNews(xml), "")).toEqual([]);
  });
});
