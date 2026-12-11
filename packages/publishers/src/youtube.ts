import { env, isConfigured } from "@content-engine/config";
import { describeFailure, isRetryableStatus, PublishError, type Publisher, type PublishRequest, type PublishResult } from "./types";

export interface YoutubeCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const UPLOAD_URL = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";
/** Category 24 = Entertainment. */
const CATEGORY_ID = "24";

/** YouTube titles can't exceed 100 characters. */
export function youtubeTitle(title: string): string {
  const clean = title.replace(/\s+/g, " ").trim();
  return Array.from(clean).slice(0, 100).join("");
}

/** Hashtags in the description and "#Shorts" are what mark a vertical video as a Short. */
export function youtubeDescription(text: string): string {
  return /#shorts\b/i.test(text) ? text : `${text}\n\n#Shorts`;
}

export function createYoutubePublisher(credentials: () => YoutubeCredentials, fetchImpl: typeof fetch = fetch): Pick<Publisher, "publish"> {
  async function accessToken(): Promise<string> {
    const { clientId, clientSecret, refreshToken } = credentials();
    const response = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      throw new PublishError(
        "youtube",
        `Google rejected the login (${await describeFailure(response)}). Run pnpm connect:youtube again.`,
        isRetryableStatus(response.status),
      );
    }
    const body = (await response.json()) as { access_token?: string };
    if (!body.access_token) throw new PublishError("youtube", "Google returned no access token", false);
    return body.access_token;
  }

  return {
    async publish(request: PublishRequest): Promise<PublishResult> {
      const token = await accessToken();

      // 1. Start a resumable upload with the video's details.
      const start = await fetchImpl(UPLOAD_URL, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json; charset=UTF-8",
          "x-upload-content-type": "video/mp4",
          "x-upload-content-length": String(request.video.byteLength),
        },
        body: JSON.stringify({
          snippet: { title: youtubeTitle(request.title), description: youtubeDescription(request.text), categoryId: CATEGORY_ID },
          // The narration is an AI voice clone, so the video is declared as altered/synthetic content.
          status: { privacyStatus: "public", selfDeclaredMadeForKids: false, containsSyntheticMedia: true },
        }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!start.ok)
        throw new PublishError("youtube", `could not start the upload (${await describeFailure(start)})`, isRetryableStatus(start.status));
      const uploadUrl = start.headers.get("location");
      if (!uploadUrl) throw new PublishError("youtube", "YouTube gave no upload address", true);

      // 2. Send the bytes.
      const upload = await fetchImpl(uploadUrl, {
        method: "PUT",
        headers: { "content-type": "video/mp4", "content-length": String(request.video.byteLength) },
        body: new Blob([new Uint8Array(request.video)]),
        signal: AbortSignal.timeout(600_000),
      });
      if (!upload.ok)
        throw new PublishError("youtube", `upload failed (${await describeFailure(upload)})`, isRetryableStatus(upload.status));
      const body = (await upload.json()) as { id?: string };
      if (!body.id) throw new PublishError("youtube", "YouTube accepted the upload but returned no video id", false);
      return { externalId: body.id, url: `https://www.youtube.com/shorts/${body.id}` };
    },
  };
}

export const youtubePublisher: Publisher = {
  platform: "youtube",
  label: "YouTube Shorts",
  isConfigured: () => isConfigured("youtubeUpload"),
  publish: (request) =>
    createYoutubePublisher(() => ({
      clientId: env().YOUTUBE_CLIENT_ID ?? "",
      clientSecret: env().YOUTUBE_CLIENT_SECRET ?? "",
      refreshToken: env().YOUTUBE_REFRESH_TOKEN ?? "",
    })).publish(request),
};
