-- Watchdog log for webhooks and crons. Service role only. Idempotent.
-- No anon or authenticated policies. Do not apply from the app.

create table if not exists public.ops_events (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  kind text not null,
  ok boolean not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.ops_events add column if not exists source text;
alter table public.ops_events add column if not exists kind text;
alter table public.ops_events add column if not exists ok boolean;
alter table public.ops_events add column if not exists detail jsonb not null default '{}'::jsonb;
alter table public.ops_events add column if not exists created_at timestamptz not null default now();

create index if not exists ops_events_source_created_at_idx
  on public.ops_events (source, created_at desc);

create index if not exists ops_events_created_at_idx
  on public.ops_events (created_at desc);

alter table public.ops_events enable row level security;

revoke all on table public.ops_events from public;
revoke all on table public.ops_events from anon;
revoke all on table public.ops_events from authenticated;
grant select, insert, update, delete on table public.ops_events to service_role;

-- No anon or authenticated policies on purpose. The service role bypasses RLS.

comment on table public.ops_events is
  'One row per webhook or cron run. Service role only. Detail must not contain tokens, secrets, or full email bodies.';
