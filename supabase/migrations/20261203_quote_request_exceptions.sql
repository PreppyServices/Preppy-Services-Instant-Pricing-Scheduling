-- Fallback quote leads for buildings, units, penthouses, and interiors the
-- widget does not price. Service role only. Idempotent.
--
-- Private Storage bucket (one-time, dashboard or SQL editor, not part of the
-- table migration below):
--   Name: quote-request-photos
--   Public: false
--   No anon or authenticated policies.
--   The app asks Supabase for a signed upload URL with the service role, so
--   the service-role key never reaches the browser.
-- Example, run manually if you create the bucket from SQL:
-- insert into storage.buckets (id, name, public)
-- values ('quote-request-photos', 'quote-request-photos', false)
-- on conflict (id) do update set public = false;

create table if not exists public.quote_request_exceptions (
  id text primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  dedupe_key text not null,
  service_type text not null,
  property_name_or_address text not null,
  unit_number text,
  cadence text not null,
  contact_value text not null,
  contact_kind text not null,
  contact_normalized text,
  photo_paths jsonb not null default '[]'::jsonb,
  photo_status text not null default 'none',
  sync_status text not null default 'pending_sync',
  notification_status text not null default 'unconfigured',
  notification_error text,
  similar_lead_flag boolean not null default false,
  related_request_id text,
  gaby_notified_at timestamptz,
  source_path text,
  utm_json jsonb,
  lang text
);

alter table public.quote_request_exceptions add column if not exists created_at timestamptz not null default now();
alter table public.quote_request_exceptions add column if not exists updated_at timestamptz not null default now();
alter table public.quote_request_exceptions add column if not exists dedupe_key text;
alter table public.quote_request_exceptions add column if not exists service_type text;
alter table public.quote_request_exceptions add column if not exists property_name_or_address text;
alter table public.quote_request_exceptions add column if not exists unit_number text;
alter table public.quote_request_exceptions add column if not exists cadence text;
alter table public.quote_request_exceptions add column if not exists contact_value text;
alter table public.quote_request_exceptions add column if not exists contact_kind text;
alter table public.quote_request_exceptions add column if not exists contact_normalized text;
alter table public.quote_request_exceptions add column if not exists photo_paths jsonb not null default '[]'::jsonb;
alter table public.quote_request_exceptions add column if not exists photo_status text not null default 'none';
alter table public.quote_request_exceptions add column if not exists sync_status text not null default 'pending_sync';
alter table public.quote_request_exceptions add column if not exists notification_status text not null default 'unconfigured';
alter table public.quote_request_exceptions add column if not exists notification_error text;
alter table public.quote_request_exceptions add column if not exists similar_lead_flag boolean not null default false;
alter table public.quote_request_exceptions add column if not exists related_request_id text;
alter table public.quote_request_exceptions add column if not exists gaby_notified_at timestamptz;
alter table public.quote_request_exceptions add column if not exists source_path text;
alter table public.quote_request_exceptions add column if not exists utm_json jsonb;
alter table public.quote_request_exceptions add column if not exists lang text;

create unique index if not exists quote_request_exceptions_dedupe_key_idx
  on public.quote_request_exceptions (dedupe_key);

create index if not exists quote_request_exceptions_sync_status_created_at_idx
  on public.quote_request_exceptions (sync_status, created_at);

create index if not exists quote_request_exceptions_gaby_notified_at_idx
  on public.quote_request_exceptions (gaby_notified_at);

create index if not exists quote_request_exceptions_contact_normalized_created_at_idx
  on public.quote_request_exceptions (contact_normalized, created_at);

alter table public.quote_request_exceptions drop constraint if exists quote_request_exceptions_sync_status_check;
alter table public.quote_request_exceptions add constraint quote_request_exceptions_sync_status_check
  check (sync_status in ('pending_sync', 'synced', 'sync_failed'));

alter table public.quote_request_exceptions drop constraint if exists quote_request_exceptions_contact_kind_check;
alter table public.quote_request_exceptions add constraint quote_request_exceptions_contact_kind_check
  check (contact_kind in ('phone', 'email'));

alter table public.quote_request_exceptions drop constraint if exists quote_request_exceptions_notification_status_check;
alter table public.quote_request_exceptions add constraint quote_request_exceptions_notification_status_check
  check (notification_status in ('sent', 'failed', 'unconfigured', 'skipped_dedupe'));

alter table public.quote_request_exceptions drop constraint if exists quote_request_exceptions_photo_status_check;
alter table public.quote_request_exceptions add constraint quote_request_exceptions_photo_status_check
  check (photo_status in ('none', 'photos_pending', 'uploaded'));

alter table public.quote_request_exceptions enable row level security;

revoke all on table public.quote_request_exceptions from public;
revoke all on table public.quote_request_exceptions from anon;
revoke all on table public.quote_request_exceptions from authenticated;
grant select, insert, update, delete on table public.quote_request_exceptions to service_role;

-- No anon or authenticated policies on purpose. The service role bypasses RLS.
-- Do not add a public read or write policy.

create or replace function public.quote_request_exceptions_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists quote_request_exceptions_set_updated_at on public.quote_request_exceptions;
create trigger quote_request_exceptions_set_updated_at
before update on public.quote_request_exceptions
for each row execute function public.quote_request_exceptions_set_updated_at();

revoke all on function public.quote_request_exceptions_set_updated_at() from public;
revoke all on function public.quote_request_exceptions_set_updated_at() from anon;
revoke all on function public.quote_request_exceptions_set_updated_at() from authenticated;

comment on table public.quote_request_exceptions is
  'Fallback quote leads. Photos live in the private Storage bucket quote-request-photos (public false, no anon policies). Service role only.';

comment on column public.quote_request_exceptions.dedupe_key is
  'SHA-256 of normalized contact, property, unit, and the America/New_York calendar day. A different unit or building is a new lead.';

comment on column public.quote_request_exceptions.notification_status is
  'Email alert result: sent, failed, unconfigured, or skipped_dedupe. A failed alert does not undo the saved lead.';

comment on column public.quote_request_exceptions.notification_error is
  'Short alert failure code. Null when the alert was sent, skipped, or not configured.';

comment on column public.quote_request_exceptions.similar_lead_flag is
  'True when the same contact already requested a different unit or building on the same ET day.';

comment on column public.quote_request_exceptions.related_request_id is
  'Earlier same-day lead id for the same contact when similar_lead_flag is true.';

comment on column public.quote_request_exceptions.photo_status is
  'none, photos_pending when an upload failed or storage was not ready, or uploaded.';

comment on column public.quote_request_exceptions.sync_status is
  'pending_sync until a later sync marks the row synced or sync_failed. Morning Brief flags pending_sync older than 15 minutes.';

comment on column public.quote_request_exceptions.gaby_notified_at is
  'Set when a Grok wake is sent. Daily wakes are capped at 20 in America/New_York.';

comment on column public.quote_request_exceptions.photo_paths is
  'Object paths inside the private quote-request-photos bucket. Not public URLs.';
