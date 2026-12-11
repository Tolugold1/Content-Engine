/**
 * One-time setup: signs in to Google in your browser and prints the refresh token the app uses to upload to your channel.
 * Needs YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET (Google Cloud Console, OAuth client of type "Web application"
 * with the redirect URI http://localhost:8765/callback). See docs/RUNBOOK.md, "Auto-posting".
 */
import "@content-engine/config/load-env";
import { createServer } from "node:http";

const clientId = process.env.YOUTUBE_CLIENT_ID;
const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error("Set YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET in .env first.");
  process.exit(1);
}

const REDIRECT = "http://localhost:8765/callback";
const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
  client_id: clientId,
  redirect_uri: REDIRECT,
  response_type: "code",
  scope: "https://www.googleapis.com/auth/youtube.upload",
  access_type: "offline",
  prompt: "consent",
})}`;

console.log("\nOpen this link in your browser, sign in with the Google account that owns the channel, and allow access:\n");
console.log(authUrl, "\n");

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost:8765");
  if (url.pathname !== "/callback") {
    res.writeHead(404).end();
    return;
  }
  const code = url.searchParams.get("code");
  if (!code) {
    res.writeHead(400).end("No code in the link. Try again.");
    return;
  }
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: REDIRECT,
      grant_type: "authorization_code",
    }),
  });
  const body = (await response.json()) as { refresh_token?: string; error_description?: string };
  if (!body.refresh_token) {
    res.writeHead(500).end(`Google did not return a refresh token: ${body.error_description ?? "unknown error"}`);
    console.error("No refresh token returned. Remove the app's access at myaccount.google.com/permissions and run this again.");
  } else {
    res.writeHead(200, { "content-type": "text/plain" }).end("Connected. You can close this tab and go back to the terminal.");
    console.log("\nAdd this to your .env (keep it private):\n");
    console.log(`YOUTUBE_REFRESH_TOKEN=${body.refresh_token}\n`);
  }
  server.close();
});
server.listen(8765, () => console.log("Waiting for Google to send you back here (port 8765)..."));
