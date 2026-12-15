import type { AutoPostPlatform } from "@content-engine/core";

export interface PublishRequest {
  /** The finished MP4. */
  video: Uint8Array;
  /** A temporary public link to the same MP4, for platforms that fetch the file themselves (Instagram). */
  videoUrl: () => Promise<string>;
  /** Short title (used where the platform has one, such as YouTube). */
  title: string;
  /** Caption / description, hashtags included. */
  text: string;
}

export interface PublishResult {
  /** Public link to the post (or to the profile when the post itself has no public link yet). */
  url: string;
  /** The platform's own id for it. */
  externalId: string;
  /** Something worth telling you, e.g. "posted privately". */
  note?: string;
}

/** A valid sign-in for one account, fetched (and refreshed if needed) just before publishing. */
export interface PublishAuth {
  accessToken: string;
  accountId: string | null;
  accountName: string | null;
}

/** One place the app can publish a video to. */
export interface Publisher {
  platform: AutoPostPlatform;
  label: string;
  publish(request: PublishRequest, auth: PublishAuth): Promise<PublishResult>;
}

/** A failed publish. `retryable` says whether trying again might work (network or server errors), as opposed to rejected credentials or content. */
export class PublishError extends Error {
  constructor(
    readonly platform: AutoPostPlatform,
    message: string,
    readonly retryable: boolean,
  ) {
    super(`${platform}: ${message}`);
    this.name = "PublishError";
  }
}

/** Reads an API error body into one short line. */
export async function describeFailure(response: Response): Promise<string> {
  const body = (await response.text()).replace(/\s+/g, " ").trim().slice(0, 300);
  return `HTTP ${response.status}${body ? `: ${body}` : ""}`;
}

/** Server errors and rate limits can clear up on their own; anything else needs a human. */
export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
