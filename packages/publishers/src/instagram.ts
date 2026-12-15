import { describeFailure, isRetryableStatus, PublishError, wait, type Publisher } from "./types";

export const INSTAGRAM_GRAPH = "https://graph.instagram.com/v21.0";

/** Instagram captions are capped at 2,200 characters. */
export function instagramCaption(text: string): string {
  return Array.from(text).slice(0, 2200).join("");
}

/**
 * Publishes a Reel with the Instagram API (Instagram Login): Instagram downloads the video from a temporary link,
 * processes it, and then it is published. Needs a Business or Creator account.
 */
export function createInstagramPublisher(fetchImpl: typeof fetch = fetch, sleep: (ms: number) => Promise<void> = wait): Publisher {
  async function call<T>(url: string, init: RequestInit, what: string): Promise<T> {
    const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(60_000) });
    if (!response.ok)
      throw new PublishError("instagram", `${what} failed (${await describeFailure(response)})`, isRetryableStatus(response.status));
    return (await response.json()) as T;
  }

  return {
    platform: "instagram",
    label: "Instagram Reels",
    async publish(request, auth) {
      if (!auth.accountId) throw new PublishError("instagram", "the account id is missing; connect Instagram again", false);
      const form = (fields: Record<string, string>) => ({
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ ...fields, access_token: auth.accessToken }),
      });

      // 1. Create the Reel container from a temporary link to the video.
      const container = await call<{ id?: string }>(
        `${INSTAGRAM_GRAPH}/${auth.accountId}/media`,
        form({ media_type: "REELS", video_url: await request.videoUrl(), caption: instagramCaption(request.text), share_to_feed: "true" }),
        "creating the Reel",
      );
      if (!container.id) throw new PublishError("instagram", "Instagram returned no container id", true);

      // 2. Wait until Instagram has processed the video (usually under a minute).
      for (let attempt = 0; ; attempt += 1) {
        const status = await call<{ status_code?: string; status?: string }>(
          `${INSTAGRAM_GRAPH}/${container.id}?${new URLSearchParams({ fields: "status_code,status", access_token: auth.accessToken })}`,
          {},
          "checking the upload",
        );
        if (status.status_code === "FINISHED") break;
        if (status.status_code === "ERROR" || status.status_code === "EXPIRED") {
          throw new PublishError("instagram", `Instagram could not process the video (${status.status ?? status.status_code})`, false);
        }
        if (attempt >= 60) throw new PublishError("instagram", "Instagram took too long to process the video", true);
        await sleep(5_000);
      }

      // 3. Publish it and fetch its link.
      const published = await call<{ id?: string }>(
        `${INSTAGRAM_GRAPH}/${auth.accountId}/media_publish`,
        form({ creation_id: container.id }),
        "publishing",
      );
      if (!published.id) throw new PublishError("instagram", "Instagram published but returned no id", false);
      const link = await call<{ permalink?: string }>(
        `${INSTAGRAM_GRAPH}/${published.id}?${new URLSearchParams({ fields: "permalink", access_token: auth.accessToken })}`,
        {},
        "reading the post link",
      ).catch(() => ({ permalink: undefined }));
      const profile = auth.accountName ? `https://www.instagram.com/${auth.accountName.replace(/^@/, "")}/` : "https://www.instagram.com/";
      return { externalId: published.id, url: link.permalink ?? profile };
    },
  };
}
