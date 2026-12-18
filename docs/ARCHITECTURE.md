# Content Engine: architecture

A pipeline that finds what Nigerian social media is talking about, writes short scripts in the Golden Gist style, checks
every factual claim against sources, voices the script in a cloned voice, renders a vertical video and hands it to a
human for approval on Telegram or the web dashboard. Nothing is posted without that approval. Posting is manual by default; with auto-posting switched on in Settings, an approved video is published to the connected platforms at the next posting slot.

The engine is generic; **Golden Gist by Tolugold** is its first brand (`packages/core/src/settings.ts`).

## Components

```mermaid
flowchart LR
  subgraph Sources
    X[X trends + search]
    GT[Google Trends NG, US, GB]
    YT[YouTube popular NG]
    RSS[News feeds]
    FX[Fixtures]
  end
  Sources --> Scout
  subgraph Worker["apps/worker (Inngest functions)"]
    Scout[trend-scout] -->|story/selected| Produce[produce-draft]
    Produce -->|draft/ready| Notify[notify-draft-ready]
    Produce -->|draft/ready| Remind[review-reminder]
    Sync[sync-review-decision]
    PostRemind[posting-reminder]
    Track[track-metrics]
    Shot[read-analytics-screenshot]
  end
  Produce --> Claude[(Claude)]
  Produce --> Eleven[(ElevenLabs)]
  Produce --> R2[(R2)]
  Notify --> TG[Telegram]
  TG -->|webhook| Web
  Web["apps/web (dashboard + REST API)"] -->|draft/reviewed, draft/posted| Sync & PostRemind & Track
  Web & Worker --> DB[(Supabase Postgres)]
```

| Package             | Responsibility                                                                                 |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| `packages/core`     | Domain types (zod), review rules, platform limits, settings, pricing, insights. No I/O.        |
| `packages/config`   | Validated environment; per-feature key checks with clear errors                                |
| `packages/db`       | `Repository` contract with Supabase and in-memory implementations; sample data                 |
| `packages/services` | Inngest client, typed events, review service shared by web and bot                             |
| `packages/telegram` | Bot API client, message builders, update handler, webhook/poll scripts                         |
| `packages/ai`       | Claude tasks: triage, reactions, research (web search), writer, claim judge, screenshot reader |
| `packages/sources`  | Trend source adapters, reactions search, X/YouTube metrics                                     |
| `packages/media`    | R2 storage, ElevenLabs voice with timestamps, narration timing                                 |
| `packages/video`    | Remotion templates (one composition themed per tone) and render functions                      |
| `apps/worker`       | Inngest functions + HTTP server; renders videos                                                |
| `apps/web`          | Dashboard, REST API, Telegram webhook, media links                                             |
| `evals`             | Golden set, graders and runner for prompt regressions                                          |

## Pipeline (`produce-draft`)

1. **Save trend** with the scout's news items as evidence (every later cost is tied to this trend).
2. **Pull reactions** from X search; **analyse** them with Haiku: mood, tone, top takes, refined score, angle.
3. **Research** with Claude's web search; each cited passage becomes evidence (URL, outlet, snippet).
4. **Write** the script (Opus, structured output): scenes, captions per platform, hashtags, question, claims with evidence IDs.
5. **Check claims.** Status is computed from evidence (2+ outlets confirmed, 1 reported, 0 chatter); the judge checks
   support and wording. One revision with the judge's issues; if it still fails, the draft is stored as _failed_ and never voiced.
6. **Voice** the narration (scenes + outro) in one ElevenLabs call with character timings.
7. **Render** the MP4 and still with Remotion, upload to R2, mark the draft _pending review_, emit `draft/ready`.

Each step is retried on its own, so a render hiccup never re-runs (or re-bills) the writing steps.

## Two review channels, one source of truth

- `draft/ready` always triggers the Telegram preview. The dashboard reads the same row and refreshes every 30 seconds.
- Dashboard actions, the REST API and the Telegram handler all call `createReviewService()` (`packages/services`), which
  validates with the shared rules in `packages/core/src/review.ts` and writes through one SQL function per action.
- `reviews.draft_id` is a primary key and `review_draft()` locks the draft row, so when both channels answer at once
  exactly one wins and the other gets "already approved/rejected".
- `draft/reviewed` updates the Telegram preview, sends the posting kit and schedules a posting-time reminder.

## REST API (owner session required)

| Method | Path                                  | Result                                                                                                            |
| ------ | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/drafts?status=&tone=&q=&limit=` | Drafts, newest first                                                                                              |
| GET    | `/api/drafts/:id`                     | One draft with claims, evidence, review, posts, metrics, timeline                                                 |
| POST   | `/api/drafts/:id/review`              | `{decision:"approved"}` or `{decision:"rejected", reason}`; 409 if already decided                                |
| PUT    | `/api/drafts/:id/captions/:platform`  | `{text}`; idempotent; 422 over the platform limit                                                                 |
| PUT    | `/api/drafts/:id/posts/:platform`     | `{url}`; idempotent per platform                                                                                  |
| GET    | `/api/drafts/:id/media/:kind`         | Video or still via a signed link; `?download=1` to save                                                           |
| POST   | `/api/drafts/:id/retry`               | 202, reruns voice and render for a draft that failed there; 422 if not failed or blocked by the claim check       |
| POST   | `/api/scans`                          | 202, asks the scout to run now                                                                                    |
| GET    | `/api/settings`                       | Cost settings in force, their preset (`standard`, `lean` or `custom`), last saved                                 |
| GET    | `/api/jobs`                           | Scans and videos running, finished or failed in the last 24 hours (the dashboard polls this)                      |
| POST   | `/api/drafts/:id/uploads?scene=N`     | Multipart `file` (JPEG/PNG/WebP/MP4, 50 MB) attached to a scene; 415 wrong type, 413 too large, 422 once reviewed |
| DELETE | `/api/drafts/:id/uploads?scene=N`     | Removes your upload from a scene                                                                                  |
| POST   | `/api/drafts/:id/rerender`            | Renders again (new voice, same script) so uploads show; 202, 422 unless waiting for review or failed              |
| DELETE | `/api/drafts/:id`                     | Deletes a draft, everything attached to it and its files (404 unknown, 422 while it is still rendering)           |
| POST   | `/api/jobs/:id/stop`                  | Stops a running job; the worker quits at its next step (or mid-render) and a rendering draft becomes failed       |
| DELETE | `/api/jobs/:id`                       | Removes a finished or failed job from the Activity list (422 while it is still running)                           |
| PUT    | `/api/settings`                       | Replaces every cost setting in one write; 400 with the issues when invalid                                        |
| GET    | `/api/connections`                    | YouTube, Instagram and TikTok: connected or not, account name, redirect address (never keys or tokens)            |
| PUT    | `/api/connections/:platform`          | `{clientId, clientSecret}` of the developer app; blank fields keep what is saved                                  |
| DELETE | `/api/connections/:platform`          | Signs the account out; the app keys stay                                                                          |
| GET    | `/api/connections/:platform/start`    | Browser only: sets a state cookie and redirects to the platform's sign-in page                                    |
| GET    | `/api/connections/:platform/callback` | Browser only: checks the state, swaps the code for tokens, saves them, back to Settings                           |
| GET    | `/api/health`                         | Which integrations are configured (public)                                                                        |
| POST   | `/api/telegram/webhook`               | Telegram updates (secret-token verified)                                                                          |

Errors use RFC 9457 problem details (`{type, title, status, detail}`). Without a session the API answers 401, and
cross-site writes are refused with 403.

## Authentication

Single-owner sign-in on Supabase Auth. `OWNER_EMAIL` is the only account; it is created once through `/signup` with the
server's `SIGNUP_CODE` (via the admin API, so public sign-ups stay disabled in Supabase), and sign-up then closes. The
proxy (`apps/web/proxy.ts`) refreshes and verifies the session on every request; pages, server actions and API routes
check it again (`apps/web/lib/auth`). The rules are pure functions with unit tests (`lib/auth/rules.ts`).

## Data model

`supabase/migrations/20261121000000_init.sql`: `trends`, `evidence`, `drafts`, `claims`, `reviews`, `edits`, `posts`,
`metrics`, `pipeline_events`, `usage`, `telegram_sessions`, `source_health`, plus the transactional functions
`create_draft`, `transition_draft`, `review_draft`, `edit_caption`, `record_post`.
`supabase/migrations/20261208000000_app_settings.sql`: `app_settings`, a single row (`id = 1`, enforced by a check)
holding the cost settings as validated JSON. RLS is on everywhere; only the server-side service role reads or writes.
`supabase/migrations/20261210000000_jobs.sql`: `jobs`, one row per scan, video or retry with its current step. The worker
updates it inside Inngest steps; on failure the worker marks it failed and sends a Telegram alert. The dashboard polls
`/api/jobs` (3s while something runs, 15s idle), shows the Activity panel and raises a toast when a job finishes or fails.
`supabase/migrations/20261215000000_platform_connections.sql`: `platform_connections`, one row per social platform with the
developer app's keys and the sign-in tokens. The worker refreshes tokens before they expire (`authFor` in
`packages/publishers`) and saves TikTok's rotating refresh token each time.

## Cost settings

Everything that changes the bill is one validated object (`CostSettingsSchema` in `packages/core/src/costs.ts`):
pause, videos per day, scan hours, minimum score, sources, X reactions, the model per stage, web searches and metrics
checkpoints. The dashboard's Settings page edits it (with a live monthly estimate from the same module) and saves it
through `saveCosts()` in `packages/services`; until the first save, the `COST_PROFILE` preset from `.env` is used.

The worker loads the settings as the first step of every run (`activeCosts()`), so changes apply from the next run
without a restart, and a replayed run keeps the settings it started with. The scout's cron wakes it at 5 past every
hour; `scanDecision()` (`apps/worker/src/pipeline/select.ts`) ends the run before any paid call when the engine is
paused or the hour is outside the scan window. "Scan now" always scans.

## Observability and cost

Every paid call (Claude tokens and web searches, ElevenLabs characters, X reads) is written to `usage` with its trend,
stage, model and prompt version. The Insights page shows spend by stage, cost per posted video, first-pass approval
rate, your edits (feedback for prompt tuning) and predicted virality against actual views. Inngest's UI shows each run
step by step.

## Decisions worth knowing

| Decision                                                 | Why                                                                                                                                                                              |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workflow, not an autonomous agent                        | Fixed steps are cheaper, testable and predictable; only research uses a tool loop (web search)                                                                                   |
| Claim status computed in code                            | "Confirmed" must mean two outlets, not the model's opinion                                                                                                                       |
| Manual posting with a posting kit, or optional auto-post | Manual needs no platform audits. Auto-post (`packages/publishers`, function `auto-post`) uploads at the posting slot once a platform is connected; failures fall back to the kit |
| Usage table instead of an external LLM-ops tool          | One less service and key; cost per video comes from the same database                                                                                                            |
| One Remotion composition themed per tone                 | Three templates without three copies of the code                                                                                                                                 |
| Self-hosted Inngest                                      | Durable waits (review, posting time, 24/72h metrics) with no extra account                                                                                                       |

## Photos in videos

The writer gives each scene an `imageQuery` (what that scene talks about, named the way Wikipedia names it) and an
`imageKind`: `person`, `place`, `event` or `generic`. The worker's `footage` step (`apps/worker/src/pipeline/footage.ts`):

1. Gathers up to four candidates. Named subjects (person, place, event) come only from Wikimedia: first the main photo
   of the subject's Wikipedia article (a direct lookup, so it works when Commons search is busy), then a Commons search
   where a file must name the subject. Only open licences (CC0, public domain, CC BY, CC BY-SA). Stock libraries (Pexels,
   Pixabay) are searched only for `generic` scenes, because a stock photo can never show the real person. Commons
   rate-limits hard, so requests go one at a time, retry patiently when told to slow down, and each file is downloaded once.
2. Shows the candidates to the vision model in Settings (Haiku by default) with each file's own label, the story and the
   scene's words. The model never identifies faces; it trusts the label for who is pictured and judges whether the picture
   is the right kind (a photo of the person, not a logo or document) and fits the scene. Fitting ones are used best first:
   one per ~2.5 seconds of narration (at most 3), so the video cuts between them.
3. Generic scenes with a `clipQuery` get stock footage the same way, checked by its preview frame.
4. A scene with nothing that fits borrows a picture that fitted another scene of the same story. If no scene has anything,
   one background clip for the story's topic plays behind them, so a video is never empty. If the check itself is down,
   only Wikimedia photos are used, never unchecked stock.

Pictures are stored in R2 under `drafts/<id>/visual-<scene>-<n>.jpg` and clips under `drafts/<id>/clip-<scene>.mp4`.
Footage and photos are fetched once through the R2 client and served to the renderer from `127.0.0.1` (with byte-range
support for video), so the renderer never downloads from the internet. Each photo gets a slow zoom, dark gradients so text
stays readable, and its licence credit on screen. The timeline notes how many pictures were checked and kept.

**Your own footage.** On a draft waiting for review (or one that failed), the "Your own footage" panel uploads a JPEG,
PNG, WebP or MP4 (up to 50 MB) per scene. The file goes to R2 under `drafts/<id>/upload-<scene>.<ext>` and is recorded on
the scene; it overrides anything searched for. "Render again" runs the retry worker (new voice, same script), which
picks the uploads up. Not automated, on purpose: news-agency photos and broadcast fight footage. Their licences do not
allow it, and platforms mute or strike videos that use them. Use the upload panel for footage you have the right to use.

## Verification before spending

The scout reads about eighteen news feeds (Nigerian outlets, BBC, Al Jazeera, Google News Nigeria) alongside X trends,
Google Trends and YouTube. X is a signal and a source of reactions, never proof. Before a story gets reactions, research,
voice or video, `produce-draft` runs a `verify-story` step: it searches Google News (free) for the story, counts the
distinct publishers across the scout's own feed items and the search results, and stops the run when fewer than
`MIN_VERIFIED_OUTLETS` (default 2) report it. Scheduled fixtures from the official football feed are exempt. A skipped
story shows in the Activity panel as "Skipped, not verified" with the outlets found, and costs nothing. The articles
found become evidence for the claim checker.
