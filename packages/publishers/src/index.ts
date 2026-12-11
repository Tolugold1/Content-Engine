import type { AutoPostPlatform } from "@content-engine/core";
import type { Publisher } from "./types";
import { youtubePublisher } from "./youtube";

export { PublishError, type Publisher, type PublishRequest, type PublishResult } from "./types";
export { createYoutubePublisher, youtubeDescription, youtubeTitle } from "./youtube";

/** Every platform the app can publish to. Others are added here as they are built. */
export const PUBLISHERS: Publisher[] = [youtubePublisher];

export function getPublisher(platform: AutoPostPlatform): Publisher | undefined {
  return PUBLISHERS.find((publisher) => publisher.platform === platform);
}

/** Platforms with a publisher and all their keys set. */
export function connectedPlatforms(): AutoPostPlatform[] {
  return PUBLISHERS.filter((publisher) => publisher.isConfigured()).map((publisher) => publisher.platform);
}
