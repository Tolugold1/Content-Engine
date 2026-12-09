-- Activity: one row per background job (scan, video, retry) so the dashboard can show progress and failures.
create table jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('scan', 'draft', 'retry')),
  title text not null,
  status text not null default 'running' check (status in ('running', 'succeeded', 'failed')),
  step text not null,
  note text,
  draft_id uuid references drafts (id) on delete set null,
  run_id text unique,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jobs_started_idx on jobs (started_at desc);
alter table jobs enable row level security;
grant all on jobs to service_role;
