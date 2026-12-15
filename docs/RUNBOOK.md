# Runbook: from zero to live

One path from an empty laptop to the engine running on your own server, in order. Each step says where to click, what
to copy and which `.env` line it goes into. The detailed reference for each service is in [SETUP.md](SETUP.md); costs
are in [COSTS.md](COSTS.md).

**Time:** about 2–3 hours the first time, most of it waiting for accounts and recording your voice.

**What you end up with**

```
               ┌───────────────────── your VPS (docker compose) ─────────────────────┐
 you ──https──▶│ caddy (HTTPS) ─▶ web (dashboard, API, Telegram webhook)             │
 Telegram ────▶│                    │ events                                         │
               │                inngest (schedules, retries) ─▶ worker (AI, voice,   │
               │                                                  render)            │
               └──────────────────────────────────────────────────────────────────────┘
                  │ Supabase (database + sign-in)   │ Cloudflare R2 (videos)
                  │ Claude · ElevenLabs · X · YouTube · football-data (APIs)
```

---

## 1. Accounts to open

| Service           | Needed?         | Sign up at               | Plan to pick                        |
| ----------------- | --------------- | ------------------------ | ----------------------------------- |
| Supabase          | Yes             | supabase.com             | Free                                |
| Claude Console    | Yes             | platform.claude.com      | Pay as you go (buy credits)         |
| ElevenLabs        | Yes             | elevenlabs.io            | Starter ($6) for 1 video a day      |
| Cloudflare        | Yes             | dash.cloudflare.com      | Free (R2 needs a card on file)      |
| Telegram          | Yes             | Telegram app             | Free                                |
| VPS               | Yes, to go live | e.g. hetzner.com         | 2 vCPU / 4 GB, Ubuntu 24.04 (~$6–8) |
| Domain            | Yes, to go live | any registrar            | ~$1/month                           |
| X developer       | Optional        | developer.x.com          | Pay per use, with a spending cap    |
| Google Cloud      | Optional        | console.cloud.google.com | Free (YouTube Data API)             |
| football-data.org | Optional        | football-data.org        | Free tier                           |

Optional services are skipped when their key is empty; the scout then uses the free sources (Google Trends, news
feeds).

## 2. Tools on your laptop

- **Node.js 22 or newer** (`node -v`) and **pnpm 10**: `corepack enable` (pnpm then matches the repo's version).
- **git** and **openssl** (macOS and Linux have both; on Windows use Git Bash).
- Docker is only needed on the server.

```bash
git clone https://github.com/Tolugold1/Content-Engine.git
cd Content-Engine
pnpm install
DASHBOARD_DEMO=1 pnpm dev   # optional preview: sample data, sign-in off (skip this if you will use real keys)
```

If the dashboard opens with sample drafts, the code works. Stop it (Ctrl+C) and continue.

## 3. Create your `.env` files

```bash
cp .env.example .env                    # worker, Telegram scripts, evals, Docker
cp .env.example apps/web/.env.local     # the dashboard when run with pnpm dev
```

On the server there is only `.env`. Locally, keep both files the same; on macOS/Linux you can link them instead of
copying: `ln -sf ../../.env apps/web/.env.local`.

Generate the four secrets you make yourself now, and paste each into its line:

```bash
openssl rand -hex 16   # SIGNUP_CODE
openssl rand -hex 24   # TELEGRAM_WEBHOOK_SECRET
openssl rand -hex 32   # INNGEST_EVENT_KEY   (production)
openssl rand -hex 32   # INNGEST_SIGNING_KEY (production, a different value)
```

## 4. Supabase: database and sign-in

1. **New project.** Pick the region closest to your server (Frankfurt pairs well with a Hetzner server in Germany).
   Save the database password somewhere safe; you only need it for backups.
2. **Create the tables.** Open **SQL Editor → New query**, paste the whole of
   `supabase/migrations/20261121000000_init.sql`, press **Run**. Then do the same with
   `supabase/migrations/20261208000000_app_settings.sql`, then `20261209000000_grant_service_role.sql` and
   `20261210000000_jobs.sql` (live progress), `20261215000000_platform_connections.sql` (connected accounts) and `20261216000000_join_indexes.sql` (speed). Each must say "Success. No rows returned".
3. **Copy the keys** from **Project Settings → API Keys**:
   - Project URL → `SUPABASE_URL` (looks like `https://abcd1234.supabase.co`)
   - Publishable key (`sb_publishable_…`, or the legacy **anon** key) → `SUPABASE_ANON_KEY`
   - Secret key (`sb_secret_…`, or the legacy **service_role** key) → `SUPABASE_SERVICE_ROLE_KEY`. Server only: never
     paste it anywhere else.
4. **Lock sign-up.** **Authentication → Sign In / Providers**: keep **Email** on, turn **off** "Allow new users to sign
   up". The app creates your single account itself.
5. **Site URL.** **Authentication → URL Configuration → Site URL**: `http://localhost:3000` for now; change it to your
   domain when you deploy (step 11).
6. Set `OWNER_EMAIL` to your email address. Only this address can ever sign in.

## 5. Claude

1. platform.claude.com (the Claude Console, formerly console.anthropic.com) → **Billing**: add credits ($20 is plenty to start) and set a **monthly spend limit**.
2. **Settings → API keys → Create key** → `ANTHROPIC_API_KEY`.

Which model runs each step is chosen on the dashboard's Settings page later, not here.

## 6. ElevenLabs: your voice

1. Subscribe to **Starter** (instant clone, enough for about 1 video a day) or **Creator** (3 a day).
2. **Voices → Add a new voice → Instant voice clone.** Upload 1–2 minutes of clean audio: quiet room, mic close, your
   natural "gist" delivery, no music.
3. Open the new voice and copy its **Voice ID** → `ELEVENLABS_VOICE_ID`.
4. **Developers → API keys → Create** (give it Text to Speech access) → `ELEVENLABS_API_KEY`.
5. Leave `ELEVENLABS_MODEL_ID=eleven_multilingual_v2`.

## 7. Cloudflare R2: video storage

1. Cloudflare dashboard → **R2 Object Storage → Create bucket**, name it e.g. `golden-gist`, leave it private →
   `R2_BUCKET`.
2. The **Account ID** shown on the R2 overview page → `R2_ACCOUNT_ID`.
3. **Manage API tokens → Create API token**: permission **Object Read & Write**, limited to that bucket. Copy the
   **Access Key ID** → `R2_ACCESS_KEY_ID` and **Secret Access Key** → `R2_SECRET_ACCESS_KEY` (shown once).
4. Optional: bucket **Settings → Object lifecycle rules**: delete objects with prefix `drafts/` after 60 days.

## 8. Telegram: review on your phone

1. In Telegram, message **@BotFather** → `/newbot` → pick a name and username → copy the token →
   `TELEGRAM_BOT_TOKEN`.
2. Open your new bot and send it any message (e.g. "hi").
3. In a browser open `https://api.telegram.org/bot<TOKEN>/getUpdates` (your token in place of `<TOKEN>`) and copy
   `"chat":{"id": …}` → `TELEGRAM_CHAT_ID`. Only this chat can control the bot.
4. `TELEGRAM_WEBHOOK_SECRET` is the random string from step 3.

## 9. Optional trend sources

- **X:** developer.x.com → project and app on **pay per use**, set a monthly cap → app **Keys and tokens → Bearer
  token** → `X_BEARER_TOKEN`.
- **YouTube:** Google Cloud console → new project → **APIs & Services → Library → YouTube Data API v3 → Enable** →
  **Credentials → Create credentials → API key** (restrict it to that API) → `YOUTUBE_API_KEY`.
- **Football:** register at football-data.org, the token arrives by email → `FOOTBALL_DATA_API_KEY`.

## 10. Every `.env` value

| Variable                      | Local (your laptop)      | Production (server)                | Notes                                                  |
| ----------------------------- | ------------------------ | ---------------------------------- | ------------------------------------------------------ |
| `APP_URL`                     | `http://localhost:3000`  | `https://studio.yourdomain.com`    | Telegram buttons and the webhook use it                |
| `DOMAIN`                      | empty                    | `studio.yourdomain.com`            | Caddy gets the HTTPS certificate for it                |
| `DASHBOARD_TIMEZONE`          | `Africa/Lagos`           | `Africa/Lagos`                     | Dates on the dashboard                                 |
| `WORKER_PORT`                 | `3001`                   | `3001`                             | Keep 3001 in production (compose expects it)           |
| `COST_PROFILE`                | `lean`                   | `lean` or `standard`               | Only the starting preset; change it later on /settings |
| `SUPABASE_URL`                | step 4                   | same                               | Required                                               |
| `SUPABASE_ANON_KEY`           | step 4                   | same                               | Required for sign-in                                   |
| `SUPABASE_SERVICE_ROLE_KEY`   | step 4                   | same                               | Required; secret                                       |
| `OWNER_EMAIL`                 | your email               | same                               | The only account                                       |
| `SIGNUP_CODE`                 | step 3                   | same                               | Delete after you have signed up                        |
| `INNGEST_DEV`                 | `1`                      | **empty**                          | Local workflow server switch                           |
| `INNGEST_EVENT_KEY`           | empty                    | step 3                             | Production only                                        |
| `INNGEST_SIGNING_KEY`         | empty                    | step 3                             | Production only, different from the event key          |
| `INNGEST_BASE_URL`            | `http://localhost:8288`  | **empty** (docker compose sets it) |                                                        |
| `ANTHROPIC_API_KEY`           | step 5                   | same                               | Required                                               |
| `ELEVENLABS_API_KEY`          | step 6                   | same                               | Required                                               |
| `ELEVENLABS_VOICE_ID`         | step 6                   | same                               | Required                                               |
| `ELEVENLABS_MODEL_ID`         | `eleven_multilingual_v2` | same                               |                                                        |
| `R2_ACCOUNT_ID`               | step 7                   | same                               | Required                                               |
| `R2_ACCESS_KEY_ID`            | step 7                   | same                               | Required                                               |
| `R2_SECRET_ACCESS_KEY`        | step 7                   | same                               | Required; secret                                       |
| `R2_BUCKET`                   | step 7                   | same                               | Required                                               |
| `TELEGRAM_BOT_TOKEN`          | step 8                   | same                               | Required                                               |
| `TELEGRAM_CHAT_ID`            | step 8                   | same                               | Required                                               |
| `TELEGRAM_WEBHOOK_SECRET`     | step 3                   | same                               | Required                                               |
| `X_BEARER_TOKEN`              | step 9 or empty          | same                               | Optional, paid                                         |
| `YOUTUBE_API_KEY`             | step 9 or empty          | same                               | Optional, free                                         |
| `FOOTBALL_DATA_API_KEY`       | step 9 or empty          | same                               | Optional, free                                         |
| `YOUTUBE_CLIENT_ID`           | empty (use Settings)     | same                               | Optional; can be pasted in Settings instead            |
| `YOUTUBE_CLIENT_SECRET`       | empty (use Settings)     | same                               | Optional                                               |
| `YOUTUBE_REFRESH_TOKEN`       | empty                    | same                               | Older setup only; the Connect button replaces it       |
| `INSTAGRAM_APP_ID`            | empty (use Settings)     | same                               | Optional; can be pasted in Settings instead            |
| `INSTAGRAM_APP_SECRET`        | empty (use Settings)     | same                               | Optional                                               |
| `TIKTOK_CLIENT_KEY`           | empty (use Settings)     | same                               | Optional; can be pasted in Settings instead            |
| `TIKTOK_CLIENT_SECRET`        | empty (use Settings)     | same                               | Optional                                               |
| `REMOTION_BROWSER_EXECUTABLE` | empty                    | empty                              | Remotion brings its own browser                        |
| `MIN_VERIFIED_OUTLETS`        | 2                        | 2                                  | Publishers that must report a story before a video     |
| `PIXABAY_API_KEY`             | empty                    | optional                           | Free stock photos and clips if Pexels has no key       |
| `PEXELS_API_KEY`              | empty                    | optional                           | Free stock photos and clips for generic scenes         |
| `ELEVENLABS_STABILITY`        | 0.65                     | 0.65                               | Higher is steadier; lower drifts between accents       |
| `ELEVENLABS_STYLE`            | 0.1                      | 0.1                                | Keep low for an even delivery                          |
| `RENDER_CONCURRENCY`          | 2                        | half the CPU cores                 | Frames rendered at once, about 0.5 GB RAM each         |
| `REMOTION_LICENSE_KEY`        | empty                    | empty                              | Only for companies over 3 people                       |

Never commit `.env` or `apps/web/.env.local`; both are git-ignored.

## 11. Run the whole pipeline locally (recommended before deploying)

Four terminals from the repository root:

```bash
npx inngest-cli@latest dev -u http://localhost:3001/api/inngest   # 1: workflow server + UI on :8288
pnpm dev:worker                                                    # 2: pipeline + rendering on :3001
pnpm dev                                                           # 3: dashboard on :3000
pnpm telegram:poll                                                 # 4: Telegram without a public URL
```

1. Open http://localhost:3000/signup, enter `OWNER_EMAIL`, a password of 12+ characters and `SIGNUP_CODE`. You land in
   the Studio. From now on use `/login`.
2. **Settings:** pick **Lean**, press **Save settings**.
3. **Studio → Scan now.** In the Inngest UI (http://localhost:8288) watch `trend-scout`, then `produce-draft`
   (2–5 minutes per story).
4. Your phone buzzes with the video and Approve / Reject / Edit buttons; the draft is also under **Review**.

The full checklist (rejecting, captions, posting, metrics, settings) is in [TESTING.md](TESTING.md#checklist).
`http://localhost:3001/health` and `http://localhost:3000/api/health` list which keys each side sees.

## 12. Deploy to the server

**a. Server and domain**

1. Create the VPS: Ubuntu 24.04, 2 vCPU / 4 GB (8 GB renders faster), add your SSH key.
2. At your DNS provider add an **A record**: `studio` → the server's IPv4 address. Wait until
   `ping studio.yourdomain.com` shows that address.

**b. Prepare the server**

```bash
ssh root@<server-ip>
apt update && apt upgrade -y
curl -fsSL https://get.docker.com | sh
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

**c. Get the code.** If the repository is private, add a read-only deploy key first:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/github_deploy -N ""
cat ~/.ssh/github_deploy.pub      # GitHub → repo Settings → Deploy keys → Add key (read-only)
GIT_SSH_COMMAND="ssh -i ~/.ssh/github_deploy" git clone git@github.com:Tolugold1/Content-Engine.git /opt/content-engine
cd /opt/content-engine
git config core.sshCommand "ssh -i ~/.ssh/github_deploy"   # so later git pulls use the key
```

**d. Create the production `.env`.** `cp .env.example .env && nano .env`, then fill it with the **Production** column of
step 10. Check these lines especially:

```bash
APP_URL=https://studio.yourdomain.com
DOMAIN=studio.yourdomain.com
INNGEST_DEV=
INNGEST_BASE_URL=
INNGEST_EVENT_KEY=<64 hex characters>
INNGEST_SIGNING_KEY=<a different 64 hex characters>
```

Then `chmod 600 .env`.

**e. Start everything**

```bash
docker compose up -d --build                         # first build takes 5–10 minutes
docker compose ps                                    # web, worker, inngest, caddy all "running"/"healthy"
curl https://studio.yourdomain.com/api/health        # {"ok":true,...,"features":{...}} with true for each key you set
docker compose exec worker pnpm telegram:webhook     # "Webhook set to https://studio.yourdomain.com/api/telegram/webhook"
```

**f. Finish in Supabase and the dashboard**

1. Supabase **Authentication → URL Configuration → Site URL** → `https://studio.yourdomain.com`.
2. Open `https://studio.yourdomain.com/signup` and create your account (if you already did it locally against the same
   Supabase project, the account exists: use `/login`).
3. Optional: remove `SIGNUP_CODE` from `.env` and run `docker compose up -d --force-recreate web`.
4. **Settings:** choose your preset, scan hours and sources, then **Save settings**. Scheduled scans start at 5 past
   the next allowed hour (Lagos time).
5. **Studio → Scan now** for the first video right away.

The Inngest UI on the server is reachable only through an SSH tunnel: `ssh -L 8288:localhost:8288 root@<server-ip>`,
then open http://localhost:8288.

### Auto-deploy (optional)

After CI passes on `main`, GitHub can update the server by itself (`.github/workflows/deploy.yml`). It uses a
separate SSH key that can run **only** `deploy/deploy.sh`, nothing else.

1. **On the server**, create the key and lock it to the deploy script:

   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/gh_deploy -N "" -C github-deploy
   echo "command=\"/opt/content-engine/deploy/deploy.sh\",restrict $(cat ~/.ssh/gh_deploy.pub)" >> ~/.ssh/authorized_keys
   cat ~/.ssh/gh_deploy                      # the PRIVATE key: copy all of it, including the BEGIN/END lines
   ssh-keyscan -t ed25519 <server-ip>        # the server's host key line
   ```

2. **In GitHub** → repo **Settings → Secrets and variables → Actions → New repository secret**, add:

   | Secret               | Value                                       |
   | -------------------- | ------------------------------------------- |
   | `DEPLOY_HOST`        | the server's IPv4 address                   |
   | `DEPLOY_SSH_KEY`     | the private key from `cat ~/.ssh/gh_deploy` |
   | `DEPLOY_KNOWN_HOSTS` | the `ssh-keyscan` line                      |

3. Delete the private key file from the server once it is saved in GitHub: `shred -u ~/.ssh/gh_deploy`.
4. Test it: **Actions → Deploy → Run workflow**. Later merges to `main` deploy on their own.

Deploys restart the containers, so a render in progress is interrupted and can be retried from the dashboard.

## 13. Auto-posting (optional)

With auto-posting on, an approved video is published by the app at the next posting slot
(12:30, 18:30 or 21:00 Lagos time) instead of you posting it by hand. You still approve every video first.
Switching it off in Settings before the slot cancels the post; if a post fails you get a Telegram message and
can post by hand from the posting kit.

**Connect your accounts from the dashboard (one time per platform)**

0. Once only: Supabase → **SQL Editor** → run `supabase/migrations/20261215000000_platform_connections.sql`.
   Check that `APP_URL` in the server's `.env` is your dashboard address (`https://studio.tolugold.live`): the
   sign-in pages send you back there.
1. Dashboard → **Settings → Connected accounts**. Each platform has its own card with the steps, a link to the
   developer console and the **redirect address** to copy (a copy button is next to it).
2. Create the free developer app on the platform (steps below and on the card), paste the address as its redirect URL,
   and copy its two keys into the card. Press **Save keys**.
3. Press **Connect**, sign in with the account you post from and allow access. You land back on Settings with
   "Connected …". The app renews the sign-in on its own; if a platform ever revokes it the card says **Needs attention**
   and you press **Reconnect**.
4. In **Settings → Auto-posting** switch it on, tick the connected platforms and **Save settings**.

The keys can also go in `.env` instead (`YOUTUBE_CLIENT_ID/SECRET`, `INSTAGRAM_APP_ID/SECRET`,
`TIKTOK_CLIENT_KEY/SECRET`); keys saved on the dashboard win. Keys and sign-ins are stored only in your database and
never sent to the browser. A `YOUTUBE_REFRESH_TOKEN` from the old `pnpm connect:youtube` setup still works.

**YouTube Shorts:** Google Cloud console → enable **YouTube Data API v3** → **OAuth consent screen** (External; press
**Publish app**, otherwise Google signs you out every 7 days) → **Credentials → OAuth client ID → Web application** with
the redirect address under **Authorized redirect URIs**. Google keeps uploads from a new API project **private** until it
passes the "YouTube API Services audit" (a short form); the Telegram summary tells you when that happens.

**Instagram Reels:** the Instagram account must be **Professional** (Business or Creator). On developers.facebook.com
create an app with the use case **Manage messaging & content on Instagram** → **API setup with Instagram login** → add the
redirect address under **Set up Instagram business login**. Add your account under **App roles → Instagram Testers** and
accept the invite in the Instagram app. Use the **Instagram app ID and secret** from that page (not the Facebook app ID).
Instagram downloads the video from a one-hour private link to your R2 bucket, so nothing has to be public.

**TikTok:** on developers.tiktok.com create an app, add **Login Kit** and **Content Posting API** (Direct Post on), scopes
`user.info.basic` and `video.publish`, and put the redirect address under Login Kit. Add your account as a Sandbox target
user. Until TikTok approves the app, posts are **private** (only you can see them) and the Telegram summary says so;
submit the app for review to post publicly.

Every upload is labelled as AI-generated or AI-altered content, because the voice is a clone.

**Hashtags.** Each video gets up to six: `#GoldenGist`, up to two topics that are trending in Nigeria right now (Google Trends)
and also about the story, the writer's story-specific tags, and one or two broad tags for the category. Nobody can promise a
video will trend; this picks tags people are actually searching today and keeps them relevant, which is what the platforms reward.

## 14. Day to day

| Task                       | How                                                                                                                                 |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Review videos              | Telegram buttons, or the dashboard's Review page                                                                                    |
| Spend less, or pause       | Dashboard → Settings (applies from the next scan, no restart)                                                                       |
| See what it costs          | Dashboard → Insights                                                                                                                |
| Logs                       | `docker compose logs -f worker` (or `web`, `inngest`, `caddy`)                                                                      |
| Update to the latest code  | Automatic if you set up auto-deploy; otherwise `cd /opt/content-engine && git pull && docker compose up -d --build`                 |
| Apply a new migration      | Run the new file from `supabase/migrations/` in the SQL Editor                                                                      |
| Change a key in `.env`     | Edit `.env`, then `docker compose up -d --force-recreate web worker`                                                                |
| Restart one service        | `docker compose restart worker`                                                                                                     |
| Back up the database       | Supabase **Connect** → copy the **Session pooler** URI, then `docker run --rm postgres:17 pg_dump "<uri>" > backup-$(date +%F).sql` |
| Free up disk after updates | `docker image prune -f`                                                                                                             |

## 15. When something goes wrong

| Symptom                                                       | Likely cause                                                                                | Fix                                                                                                                                                  |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every page answers 503 "Sign-in is not configured"            | Production without the sign-in keys                                                         | Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `OWNER_EMAIL`; recreate `web`                                                                               |
| `/signup` says sign-up is closed                              | Your account already exists                                                                 | Use `/login`; reset the password in Supabase **Authentication → Users**                                                                              |
| `/signup` says the code is wrong                              | `SIGNUP_CODE` differs or the web container has the old `.env`                               | Check the value; `docker compose up -d --force-recreate web`                                                                                         |
| No HTTPS / browser warns about the certificate                | DNS not pointing at the server yet, or ports 80/443 closed                                  | Check the A record and `ufw status`; `docker compose logs caddy`                                                                                     |
| Telegram buttons do nothing                                   | Webhook not set, `APP_URL` not https, or secret mismatch                                    | Rerun `docker compose exec worker pnpm telegram:webhook`; check `https://api.telegram.org/bot<TOKEN>/getWebhookInfo`                                 |
| The bot ignores you                                           | Wrong `TELEGRAM_CHAT_ID`                                                                    | Repeat step 8.3 and recreate the containers                                                                                                          |
| Scan now does nothing                                         | Inngest keys missing/different, or `INNGEST_DEV` set in production                          | Both keys set, `INNGEST_DEV` empty; `docker compose logs inngest worker`                                                                             |
| `trend-scout` ends with "Paused in Settings"                  | The engine is paused                                                                        | Settings → turn off Pause                                                                                                                            |
| `trend-scout` ends with "Not a scan hour in Settings"         | Outside your scan hours (normal)                                                            | Nothing, or widen the hours on Settings                                                                                                              |
| `trend-scout` ends with "Daily quota reached"                 | Videos per day already made today                                                           | Raise Videos per day on Settings, or wait for tomorrow                                                                                               |
| A draft failed at voice or render                             | A missing key or a network error (the draft page says which)                                | Fix it, then open the draft and press **Retry**: only voice and video rerun, the paid script is kept                                                 |
| A draft is marked failed                                      | Claims weren't supported by evidence after one rewrite (by design)                          | Nothing to fix; check its timeline on the draft page                                                                                                 |
| A step fails naming a missing key                             | That key is empty in `.env`                                                                 | Fill it in (the message links the SETUP.md section) and recreate the containers                                                                      |
| Rendering fails or the worker restarts                        | Not enough memory                                                                           | Use an 8 GB server                                                                                                                                   |
| Supabase says the project is paused                           | Free projects pause after a week without traffic                                            | Restore it in the Supabase dashboard; hourly scans keep it awake                                                                                     |
| Claude Console sign-in says "We couldn't verify your browser" | The sign-in page's automated browser check failed (blocked by an extension, VPN or network) | Try a private window, turn off ad/privacy extensions and VPN, switch network (e.g. phone hotspot) or browser; then contact support from that message |
