-- Indexes for foreign keys that had none. They speed up loading a draft (edits) and deleting one
-- (Postgres must find the jobs and Telegram sessions that point at it). Safe to run more than once.
create index if not exists edits_draft_idx on edits (draft_id);
create index if not exists jobs_draft_idx on jobs (draft_id);
create index if not exists telegram_sessions_draft_idx on telegram_sessions (draft_id);
create index if not exists drafts_trend_idx on drafts (trend_id);
