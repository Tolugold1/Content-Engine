import { describe, expect, it } from "vitest";
import { pickWikimediaImage } from "./visuals";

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

describe("pickWikimediaImage", () => {
  it("skips non-commercial, fair-use, tiny and non-photo files and credits the first open one", () => {
    const picked = pickWikimediaImage([
      page("a.jpg", "CC BY-NC 4.0"),
      page("b.jpg", "Fair use", 1200, "image/jpeg", true),
      page("c.jpg", "CC BY 4.0", 300),
      page("d.svg", "CC BY 4.0", 1200, "image/svg+xml"),
      page("e.jpg", "CC BY-SA 4.0"),
    ]);
    expect(picked).toEqual({
      url: "https://upload.wikimedia.org/thumb/e.jpg",
      credit: "Photo: Jane Doe / Wikimedia Commons (CC BY-SA 4.0)",
    });
  });

  it("accepts public domain and CC0, and returns null when nothing qualifies", () => {
    expect(pickWikimediaImage([page("p.jpg", "Public domain")])).not.toBeNull();
    expect(pickWikimediaImage([page("z.jpg", "CC0")])).not.toBeNull();
    expect(pickWikimediaImage([page("n.jpg", "CC BY-ND 2.0")])).toBeNull();
    expect(pickWikimediaImage([])).toBeNull();
  });
});
