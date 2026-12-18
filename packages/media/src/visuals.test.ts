import { describe, expect, it } from "vitest";
import { pickWikimediaImages, wikimediaPreview } from "./visuals";

const page = (title: string, licence: string, width = 1200, mime = "image/jpeg", nonFree = false) => ({
  title,
  imageinfo: [
    {
      url: `https://upload.wikimedia.org/${title}`,
      thumburl: `https://upload.wikimedia.org/thumb/${title}`,
      mime,
      width,
      height: 1600,
      extmetadata: {
        LicenseShortName: { value: licence },
        Artist: { value: '<a href="x">Jane  Doe</a>' },
        ...(nonFree ? { NonFree: { value: "true" } } : {}),
      },
    },
  ],
});

describe("pickWikimediaImages", () => {
  it("skips non-commercial, fair-use, tiny and non-photo files and credits the first open one", () => {
    const picked = pickWikimediaImages(
      [
        page("File:Tyson Fury a.jpg", "CC BY-NC 4.0"),
        page("File:Tyson Fury b.jpg", "Fair use", 1200, "image/jpeg", true),
        page("File:Tyson Fury c.jpg", "CC BY 4.0", 300),
        page("File:Tyson Fury d.svg", "CC BY 4.0", 1200, "image/svg+xml"),
        page("File:Tyson Fury e.jpg", "CC BY-SA 4.0"),
      ],
      "Tyson Fury",
    );
    expect(picked).toEqual([
      {
        url: "https://upload.wikimedia.org/thumb/File:Tyson Fury e.jpg",
        credit: "Photo: Jane Doe / Wikimedia Commons (CC BY-SA 4.0)",
        label: "Tyson Fury e.",
      },
    ]);
  });

  it("only returns photos that name the subject, so a search never brings back an unrelated logo", () => {
    const pages = [page("File:Adidas logo on shirt.jpg", "CC BY 4.0"), page("File:Anthony Joshua 2018.jpg", "CC BY 2.0")];
    expect(pickWikimediaImages(pages, "Anthony Joshua").map((item) => item.url)).toEqual([
      "https://upload.wikimedia.org/thumb/File:Anthony Joshua 2018.jpg",
    ]);
    expect(pickWikimediaImages(pages, "Eagles Super")).toEqual([]);
  });

  it("returns several different photos for cuts, up to the limit, and accepts public domain and CC0", () => {
    const pages = [page("File:Joshua 1.jpg", "CC0"), page("File:Joshua 2.jpg", "Public domain"), page("File:Joshua 3.jpg", "CC BY 4.0")];
    expect(pickWikimediaImages(pages, "Joshua", 2)).toHaveLength(2);
    expect(pickWikimediaImages([page("File:Joshua n.jpg", "CC BY-ND 2.0")], "Joshua")).toEqual([]);
    expect(pickWikimediaImages([], "Joshua")).toEqual([]);
  });
});

describe("wikimediaPreview", () => {
  it("asks Commons for a small thumbnail to check before downloading the big one", () => {
    expect(wikimediaPreview("https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Burna_Boy.jpg/1080px-Burna_Boy.jpg")).toBe(
      "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Burna_Boy.jpg/500px-Burna_Boy.jpg",
    );
    expect(wikimediaPreview("https://upload.wikimedia.org/wikipedia/commons/a/ab/Small.jpg")).toBe(
      "https://upload.wikimedia.org/wikipedia/commons/a/ab/Small.jpg",
    );
  });
});

describe("isThrottled", () => {
  it("spots Wikimedia asking us to slow down, including busy-search errors sent with HTTP 200", async () => {
    const { isThrottled } = await import("./visuals");
    expect(isThrottled(429, "")).toBe(true);
    expect(isThrottled(200, "You are making too many requests to the API.")).toBe(true);
    expect(isThrottled(200, '{"error":{"code":"cirrussearch-too-busy-error"}}')).toBe(true);
    expect(isThrottled(200, '{"query":{"pages":{}}}')).toBe(false);
    expect(isThrottled(404, "not found")).toBe(false);
  });
});
