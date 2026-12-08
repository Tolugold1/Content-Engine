# Running costs and how to control them

Prices checked in December 2026; providers change them, so confirm on their pricing pages before budgeting.
The Insights page shows what you actually spend per stage and per posted video once the app is running.

## What to subscribe to

### Paid

| Service                        | For                                                 | Plan                                                    | Standard profile  | Lean profile      |
| ------------------------------ | --------------------------------------------------- | ------------------------------------------------------- | ----------------- | ----------------- |
| Claude API (Anthropic Console) | Triage, research, scripts, claim check, screenshots | Pay as you go                                           | ~$25–40           | ~$5–7             |
| ElevenLabs                     | Your cloned voice                                   | Creator ($22, 121k credits) / Starter ($6, 30k credits) | $22 (Creator)     | $6 (Starter)      |
| X API                          | Nigeria trends and reactions                        | Pay per use                                             | ~$19              | ~$5               |
| Server (VPS, e.g. Hetzner)     | Dashboard, rendering, workflows                     | 2 vCPU / 4 GB minimum; 8 GB renders faster              | ~$6–8             | ~$6–8             |
| Domain                         | HTTPS + Telegram webhook                            | Any registrar                                           | ~$1               | ~$1               |
| **Total**                      |                                                     |                                                         | **~$75–90/month** | **~$23–27/month** |

Where the numbers come from:

- **Claude:** about $0.25–0.40 per video on Opus (research with web search and the claim check are the biggest parts),
  about half that on Sonnet, plus about $0.002 per trend scan on Haiku.
- **ElevenLabs:** about 600 characters of narration per video (1 credit per character on the default model). Starter
  covers about 1 video a day; 3 a day needs Creator.
- **X API:** trends $0.010 per request (once per scan); reactions $0.005 per post read; metrics $0.005 per lookup of your
  own X posts. Set a spending cap in the X developer console.
- **Server:** Hetzner raised prices in June 2026; check the current price for a 4 GB or 8 GB plan.

### Free at this volume

| Service                   | Free plan covers                                                               | Upgrade when                                     |
| ------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------ |
| Supabase                  | Database (500 MB) and sign-in. The hourly scan keeps the project from pausing. | Pro ($25/month) for daily backups and more space |
| Cloudflare R2             | 10 GB storage, free downloads; ~10 MB per video                                | Past ~10 GB (or add an auto-delete rule)         |
| Telegram                  | Review bot                                                                     | Never                                            |
| YouTube Data API          | Trending chart, Shorts view counts                                             | Never at this volume                             |
| football-data.org         | 12 competitions incl. Premier League and Champions League, 10 requests/minute  | More leagues or live scores                      |
| Inngest                   | Runs inside your server (docker-compose)                                       | Never                                            |
| GitHub, GitGuardian       | Code, CI, secret scanning                                                      | Never at this volume                             |
| Remotion                  | Free for individuals and companies of up to 3 people                           | Company grows past 3                             |
| Google Trends, news feeds | No account needed                                                              | —                                                |

## Controlling costs from the dashboard

Open **Settings** in the dashboard (`/settings`). Pick **Standard** or **Lean**, then fine-tune anything you like; the
panel beside the form estimates the monthly bill as you change things. Press **Save settings**. The worker reads the
settings at the start of every run, so the next scan uses them: no restart, no redeploy.

- **Pause the engine** stops scheduled scans, so nothing is spent until you turn it back on. **Scan now** on the Studio
  page still works while paused.
- The settings are stored in the `app_settings` table (migration `20261208000000_app_settings.sql`).
- Until you save for the first time, the app uses the preset named by `COST_PROFILE` in `.env` (`standard` by default).
- The same settings are available to scripts through `GET /api/settings` and `PUT /api/settings` (owner sign-in
  required; invalid values get a 400 listing what is wrong).
- The Insights page shows the active settings under its title; click them to open Settings.

## Every setting that changes the bill

| Setting (Settings page)                               | Standard                     | Lean                               | What it changes                                                                                              |
| ----------------------------------------------------- | ---------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Videos per day                                        | 3                            | 1                                  | Most videos made per day. The biggest lever: each video costs Claude, voice and X reads                      |
| Scan from / until / every                             | 07:00–23:00, hourly (17/day) | 07:00–22:00, every 3 hours (6/day) | How often trends are checked (Lagos time, at 5 past the hour). Each scan is one X request and one Haiku call |
| Minimum score                                         | 7                            | 7.5                                | Minimum virality score for a story to become a video. Higher = fewer, stronger videos                        |
| X reactions per story                                 | 30                           | 20                                 | X posts read per story for "what people are saying". `0` turns reactions off                                 |
| Sources: X trends                                     | on                           | on                                 | X trends ($0.01 per scan). The other sources are free                                                        |
| Sources: Google Trends, YouTube, news feeds, fixtures | on                           | on                                 | Free sources; turn off only to reduce noise                                                                  |
| Models: research, script writer, claim check          | Opus 5.5                     | Sonnet 5.5                         | Model for research, scripts and the claim check. Sonnet is about half the price                              |
| Models: trend triage, screenshot reading              | Haiku 5.5                    | Haiku 5.5                          | Trend triage, reactions and reading analytics screenshots (already the cheapest)                             |
| Searches per story                                    | 3                            | 2                                  | Web searches per story during research (1–5, $0.01 each plus tokens)                                         |
| Metrics checks                                        | after 1 and 3 days           | after 1 day                        | When performance is checked after posting (X lookups cost $0.005 each)                                       |

The two presets are `COST_PROFILES` in `packages/core/src/costs.ts`, next to the estimator the Settings page uses.

Before switching the writer or judge to a cheaper model for good, run `pnpm eval` (about $1) to check that script
quality and the claim check still pass.

## Savings outside the app

- **No X at all:** leave `X_BEARER_TOKEN` empty. Trends, reactions and X metrics are skipped and the scout uses the free
  sources. Saves ~$5 (lean) to ~$19 (standard) a month; scripts lose the "what people on X are saying" angle.
- **ElevenLabs plan:** Starter is enough for about 1 video a day; move to Creator before going to 3 a day.
- **Spending caps:** set a monthly limit in the Anthropic Console and in the X developer console.
- **Supabase Free and R2 free tier** cover this volume; upgrade only when you need backups or more storage.

## Sources

- [X API pricing](https://docs.x.com/x-api/getting-started/pricing)
- [ElevenLabs pricing](https://www.elevenlabs.io/pricing)
- [Supabase pricing](https://supabase.com/pricing)
- [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/)
- [Hetzner cost-optimized plans](https://www.hetzner.com/cloud/cost-optimized) and [the 2026 price change](https://northflank.com/blog/hetzner-cloud-server-price-increases)
- [football-data.org API policies](https://docs.football-data.org/general/v4/policies.html)
