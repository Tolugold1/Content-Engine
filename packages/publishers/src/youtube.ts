import { describeFailure, isRetryableStatus, PublishError, type Publisher } from "./types";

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

export function createYoutubePublisher(fetchImpl: typeof fetch = fetch): Publisher {
  return {
    platform: "youtube",
    label: "YouTube Shorts",
    async publish(request, auth) {
      // 1. Start a resumable upload with the video's details.
      const start = await fetchImpl(UPLOAD_URL, {
        method: "POST",
        headers: {
          authorization: `Bearer ${auth.accessToken}`,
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
      const body = (await upload.json()) as { id?: string; status?: { privacyStatus?: string } };
      if (!body.id) throw new PublishError("youtube", "YouTube accepted the upload but returned no video id", false);
      const isPrivate = body.status?.privacyStatus && body.status.privacyStatus !== "public";
      return {
        externalId: body.id,
        url: `https://www.youtube.com/shorts/${body.id}`,
        ...(isPrivate ? { note: "Uploaded as private: Google keeps uploads private until your API project passes its audit." } : {}),
      };
    },
  };
}
