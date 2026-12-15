-- Social accounts the app posts to (auto-posting). One row per platform: the developer app's keys and the
-- signed-in account's tokens. Only the server (service role) can read it; the dashboard never sees tokens.
create table platform_connections (
  platform text primary key check (platform in ('youtube', 'instagram', 'tiktok')),
  client_id text,
  client_secret text,
  account_name text,
  account_id text,
  access_token text,
  refresh_token text,
  expires_at timestamptz,
  connected_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table platform_connections enable row level security;
grant all on platform_connections to service_role;
