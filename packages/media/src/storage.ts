import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { requireFeature } from "@content-engine/config";

/** Cloudflare R2 (S3-compatible) object storage for audio, videos and stills. */
export class R2Storage {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string }) {
    this.bucket = config.bucket;
    this.client = new S3Client({
      region: "auto",
      endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
  }

  async put(key: string, body: Uint8Array, contentType: string): Promise<void> {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }));
  }

  async get(key: string): Promise<Buffer> {
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!result.Body) throw new Error(`Object ${key} is empty`);
    return Buffer.from(await result.Body.transformToByteArray());
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  /** Deletes every file under a folder (e.g. `drafts/<id>/`). Returns how many were removed. */
  async deletePrefix(prefix: string): Promise<number> {
    if (!prefix.endsWith("/") || prefix.length < 3) throw new Error(`Refusing to delete "${prefix}": pass a folder ending in /`);
    let removed = 0;
    let token: string | undefined;
    do {
      const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }));
      const keys = (page.Contents ?? []).flatMap((item) => (item.Key ? [{ Key: item.Key }] : []));
      if (keys.length > 0) {
        await this.client.send(new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: keys, Quiet: true } }));
        removed += keys.length;
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    return removed;
  }

  /**
   * Temporary link. Pass `downloadName` to make browsers save the file instead of playing it.
   * Links are signed for a fixed window (`stableFor`), so the same file gets the same link within it
   * and the browser can reuse what it already downloaded.
   */
  signedUrl(key: string, options: { expiresInSeconds?: number; downloadName?: string; stableForSeconds?: number } = {}): Promise<string> {
    const expiresIn = options.expiresInSeconds ?? 3_600;
    const window = options.stableForSeconds;
    const signingDate = window ? new Date(Math.floor(Date.now() / (window * 1000)) * window * 1000) : undefined;
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ...(options.downloadName ? { ResponseContentDisposition: `attachment; filename="${options.downloadName}"` } : {}),
        ...(window ? { ResponseCacheControl: `private, max-age=${expiresIn - window}` } : {}),
      }),
      // A link signed at the start of the window still lasts `expiresIn` from the moment it is handed out.
      { expiresIn: window ? expiresIn + window : expiresIn, ...(signingDate ? { signingDate } : {}) },
    );
  }
}

let storage: R2Storage | undefined;

export function getStorage(): R2Storage {
  if (!storage) {
    const keys = requireFeature("storage");
    storage = new R2Storage({
      accountId: keys.R2_ACCOUNT_ID,
      accessKeyId: keys.R2_ACCESS_KEY_ID,
      secretAccessKey: keys.R2_SECRET_ACCESS_KEY,
      bucket: keys.R2_BUCKET,
    });
  }
  return storage;
}

/** A short, time-ordered id for one render's files. */
export const renderVersion = () => Date.now().toString(36);

/** Storage layout: one folder per draft. */
export const mediaKeys = {
  audio: (draftId: string) => `drafts/${draftId}/voice.mp3`,
  clip: (draftId: string, scene: number) => `drafts/${draftId}/clip-${scene}.mp4`,
  upload: (draftId: string, scene: number, extension: string) => `drafts/${draftId}/upload-${scene}.${extension}`,
  visual: (draftId: string, scene: number, n: number) => `drafts/${draftId}/visual-${scene}-${n}.jpg`,
  /** Each render gets its own name (`version`), so browsers never show a cached older render. */
  video: (draftId: string, version = renderVersion()) => `drafts/${draftId}/video-${version}.mp4`,
  still: (draftId: string, version = renderVersion()) => `drafts/${draftId}/still-${version}.jpg`,
  /** Every file of a draft. */
  folder: (draftId: string) => `drafts/${draftId}/`,
};
