import type { AutoPostPlatform } from "@content-engine/core";

/** What each platform calls its keys, and the one-time steps to create the developer app. */
export interface ConnectionGuide {
  label: string;
  idLabel: string;
  secretLabel: string;
  console: string;
  steps: string[];
  headsUp: string;
}

export const CONNECTION_GUIDES: Record<AutoPostPlatform, ConnectionGuide> = {
  youtube: {
    label: "YouTube Shorts",
    idLabel: "Client ID",
    secretLabel: "Client secret",
    console: "https://console.cloud.google.com/apis/credentials",
    steps: [
      "In Google Cloud Console, create a project and turn on “YouTube Data API v3” (APIs & Services → Library).",
      "OAuth consent screen: choose External, fill in the app name and your email, then press “Publish app” so the sign-in doesn't expire.",
      "Credentials → Create credentials → OAuth client ID → Web application. Under “Authorized redirect URIs” paste the address below.",
      "Copy the Client ID and Client secret here, press Save keys, then Connect and sign in with the account that owns the channel.",
    ],
    headsUp:
      "If the consent screen stays in “Testing”, Google signs you out after 7 days. Until Google audits the project, uploads may stay private; you'll be told when that happens.",
  },
  instagram: {
    label: "Instagram Reels",
    idLabel: "Instagram app ID",
    secretLabel: "Instagram app secret",
    console: "https://developers.facebook.com/apps/",
    steps: [
      "In the Instagram app, switch the account to Professional (Business or Creator): Settings → Account type and tools.",
      "On Meta for Developers, create an app with the use case “Manage messaging & content on Instagram”.",
      "Open Instagram → API setup with Instagram login. Under “Set up Instagram business login” add the address below as the redirect URL.",
      "App roles → Roles → add your Instagram account as an Instagram Tester, then accept the invite in Instagram (Settings → Website permissions → Apps and websites).",
      "Copy the Instagram app ID and Instagram app secret from the API setup page (not the Facebook app ID), Save keys, then Connect.",
    ],
    headsUp: "The sign-in lasts 60 days and the app renews it on its own before it runs out.",
  },
  tiktok: {
    label: "TikTok",
    idLabel: "Client key",
    secretLabel: "Client secret",
    console: "https://developers.tiktok.com/apps/",
    steps: [
      "On TikTok for Developers, create an app (Manage apps → Connect an app).",
      "Add the products Login Kit and Content Posting API, and turn on Direct Post. The scopes needed are user.info.basic and video.publish.",
      "Login Kit → Redirect URI: paste the address below.",
      "In Sandbox, add your TikTok account as a target user (or submit the app for review).",
      "Copy the Client key and Client secret, Save keys, then Connect.",
    ],
    headsUp:
      "Until TikTok approves your app, posts go up as private (only you can see them); you'll be told each time. Submit the app for review to post publicly.",
  },
};
