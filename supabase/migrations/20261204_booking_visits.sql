-- Booked visits for the confirmation desk and the day-before reminder.
-- Ids and the visit time only. No email, phone, name, or unit.
-- Idempotent. Service role only. Do not apply from the app.

create table if not exists public.booking_visits (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null,
  jobber_visit_id text,
  jobber_job_id text,
  contact_id uuid,
  building_id text,
  visit_on date not null,
  slot_start timestamptz,
  access_cleared boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.booking_visits add column if not exists dedupe_key text;
alter table public.booking_visits add column if not exists jobber_visit_id text;
alter table public.booking_visits add column if not exists jobber_job_id text;
alter table public.booking_visits add column if not exists contact_id uuid;
alter table public.booking_visits add column if not exists building_id text;
alter table public.booking_visits add column if not exists visit_on date;
alter table public.booking_visits add column if not exists slot_start timestamptz;
alter table public.booking_visits add column if not exists access_cleared boolean not null default false;
alter table public.booking_visits add column if not exists created_at timestamptz not null default now();

create unique index if not exists booking_visits_dedupe_key_idx
  on public.booking_visits (dedupe_key);

create index if not exists booking_visits_visit_on_idx
  on public.booking_visits (visit_on);

alter table public.booking_visits enable row level security;

revoke all on table public.booking_visits from public;
revoke all on table public.booking_visits from anon;
revoke all on table public.booking_visits from authenticated;
grant select, insert, update, delete on table public.booking_visits to service_role;

comment on table public.booking_visits is
  'One row per confirmed booking. Service role only. No customer name, email, phone, or unit.';
