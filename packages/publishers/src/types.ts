import type { AutoPostPlatform } from "@content-engine/core";

export interface PublishRequest {
  /** The finished MP4. */
  video: Uint8Array;
  /** Short title (used where the platform has one, such as YouTube). */
  title: string;
  /** Caption / description, hashtags included. */
  text: string;
}

export interface PublishResult {
  /** Public link to the post. */
  url: string;
  /** The platform's own id for it. */
  externalId: string;
}

/** One place the app can publish a video to. */
export interface Publisher {
  platform: AutoPostPlatform;
  label: string;
  /** True when every key this platform needs is set. */
  isConfigured(): boolean;
  publish(request: PublishRequest): Promise<PublishResult>;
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
