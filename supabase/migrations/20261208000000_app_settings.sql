-- Dashboard-editable settings (running costs). One row; the worker reads it at the start of every run.
create table app_settings (
  id smallint primary key default 1 check (id = 1),
  profile text not null check (profile in ('standard', 'lean', 'custom')),
  costs jsonb not null,
  updated_at timestamptz not null default now()
);

alter table app_settings enable row level security;
