import type { AutoPostPlatform } from "@content-engine/core";
import { createInstagramPublisher } from "./instagram";
import { createTiktokPublisher } from "./tiktok";
import type { Publisher } from "./types";
import { createYoutubePublisher } from "./youtube";

export { PublishError, type PublishAuth, type Publisher, type PublishRequest, type PublishResult } from "./types";
export { createYoutubePublisher, youtubeDescription, youtubeTitle } from "./youtube";
export { createInstagramPublisher, instagramCaption } from "./instagram";
export { createTiktokPublisher, tiktokCaption } from "./tiktok";
export { OAUTH, ConnectError, type OAuthProvider } from "./oauth";
export {
  appKeysFor,
  authFor,
  completeConnection,
  connectedPlatforms,
  connectionStatuses,
  disconnect,
  isAutoPostPlatform,
  redirectUri,
  saveAppKeys,
  startConnection,
  type ConnectionStore,
} from "./connections";

/** Every platform the app can publish to. */
export const PUBLISHERS: Publisher[] = [createYoutubePublisher(), createInstagramPublisher(), createTiktokPublisher()];

export function getPublisher(platform: AutoPostPlatform): Publisher | undefined {
  return PUBLISHERS.find((publisher) => publisher.platform === platform);
}
