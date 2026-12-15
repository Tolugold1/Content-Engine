import { describeFailure, isRetryableStatus, PublishError, wait, type Publisher } from "./types";

export const TIKTOK_API = "https://open.tiktokapis.com/v2";

type TikTokBody<T> = { data?: T; error?: { code?: string; message?: string } };

/** TikTok captions (the post "title") are capped at 2,200 characters. */
export function tiktokCaption(text: string): string {
  return Array.from(text).slice(0, 2200).join("");
}

/**
 * Posts with TikTok's Content Posting API: ask which privacy levels the account allows, upload the file in one piece,
 * then wait for TikTok to finish. Until TikTok audits your developer app it only allows private ("only me") posts.
 */
export function createTiktokPublisher(fetchImpl: typeof fetch = fetch, sleep: (ms: number) => Promise<void> = wait): Publisher {
  async function call<T>(path: string, token: string, body: unknown, what: string): Promise<T> {
    const response = await fetchImpl(`${TIKTOK_API}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok)
      throw new PublishError("tiktok", `${what} failed (${await describeFailure(response)})`, isRetryableStatus(response.status));
    const json = (await response.json()) as TikTokBody<T>;
    if (json.error?.code && json.error.code !== "ok") {
      const retryable = json.error.code === "rate_limit_exceeded" || json.error.code === "internal_error";
      throw new PublishError("tiktok", `${what} failed (${json.error.code}: ${json.error.message ?? ""})`, retryable);
    }
    return (json.data ?? {}) as T;
  }

  return {
    platform: "tiktok",
    label: "TikTok",
    async publish(request, auth) {
      const creator = await call<{ privacy_level_options?: string[]; creator_username?: string }>(
        "/post/publish/creator_info/query/",
        auth.accessToken,
        {},
        "reading your TikTok account",
      );
      const options = creator.privacy_level_options ?? [];
      const privacy = options.includes("PUBLIC_TO_EVERYONE")
        ? "PUBLIC_TO_EVERYONE"
        : options.includes("SELF_ONLY")
          ? "SELF_ONLY"
          : (options[0] ?? "SELF_ONLY");

      const size = request.video.byteLength;
      const init = await call<{ publish_id?: string; upload_url?: string }>(
        "/post/publish/video/init/",
        auth.accessToken,
        {
          post_info: {
            title: tiktokCaption(request.text),
            privacy_level: privacy,
            disable_comment: false,
            disable_duet: false,
            disable_stitch: false,
            is_aigc: true,
          },
          source_info: { source: "FILE_UPLOAD", video_size: size, chunk_size: size, total_chunk_count: 1 },
        },
        "starting the upload",
      );
      if (!init.publish_id || !init.upload_url) throw new PublishError("tiktok", "TikTok gave no upload address", true);

      const upload = await fetchImpl(init.upload_url, {
        method: "PUT",
        headers: { "content-type": "video/mp4", "content-length": String(size), "content-range": `bytes 0-${size - 1}/${size}` },
        body: new Blob([new Uint8Array(request.video)]),
        signal: AbortSignal.timeout(600_000),
      });
      if (!upload.ok)
        throw new PublishError("tiktok", `upload failed (${await describeFailure(upload)})`, isRetryableStatus(upload.status));

      let postId: string | undefined;
      for (let attempt = 0; ; attempt += 1) {
        const status = await call<{ status?: string; fail_reason?: string; publicaly_available_post_id?: Array<string | number> }>(
          "/post/publish/status/fetch/",
          auth.accessToken,
          { publish_id: init.publish_id },
          "checking the post",
        );
        if (status.status === "PUBLISH_COMPLETE") {
          postId = status.publicaly_available_post_id?.[0]?.toString();
          break;
        }
        if (status.status === "FAILED")
          throw new PublishError("tiktok", `TikTok rejected the video (${status.fail_reason ?? "no reason given"})`, false);
        if (attempt >= 36) break; // Still processing after 3 minutes: TikTok finishes on its own.
        await sleep(5_000);
      }

      const username = creator.creator_username ?? auth.accountName?.replace(/^@/, "") ?? "";
      const profile = username ? `https://www.tiktok.com/@${username}` : "https://www.tiktok.com/";
      return {
        externalId: postId ?? init.publish_id,
        url: postId && username ? `${profile}/video/${postId}` : profile,
        ...(privacy === "SELF_ONLY"
          ? { note: "Posted as private (only you can see it). TikTok allows public posts once your developer app passes its audit." }
          : postId
            ? {}
            : { note: "TikTok is still processing it; it will appear on your profile shortly." }),
      };
    },
  };
}
