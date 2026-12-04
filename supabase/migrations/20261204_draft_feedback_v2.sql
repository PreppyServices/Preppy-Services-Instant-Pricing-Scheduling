-- Draft feedback v2: which drafts work.
-- Idempotent. New columns are nullable. Do not apply from the app.
-- Apply this migration before merge. Existing feedback rows stay null.

alter table public.preppy_draft_feedback add column if not exists intent text;
alter table public.preppy_draft_feedback add column if not exists template_id text;
alter table public.preppy_draft_feedback add column if not exists template_version text;
alter table public.preppy_draft_feedback add column if not exists reject_reason text;
alter table public.preppy_draft_feedback add column if not exists edit_type text;

-- preppy_outbox has no json/meta column. Classifier intent and template identity live here.
-- No message body. Existing drafts stay null.
do $$
begin
  if to_regclass('public.preppy_outbox') is null then
    raise exception 'public.preppy_outbox is missing';
  end if;
  execute 'alter table public.preppy_outbox add column if not exists meta_json jsonb';
end $$;

comment on column public.preppy_outbox.meta_json is
  'Classifier intent plus template_id and template_version. No message body and no recipient.';

create table if not exists public.preppy_draft_outcomes (
  id uuid primary key default gen_random_uuid(),
  outbox_id text,
  outcome text,
  amount_cents int,
  occurred_at timestamptz,
  source text
);

alter table public.preppy_draft_outcomes drop constraint if exists preppy_draft_outcomes_outcome_check;
alter table public.preppy_draft_outcomes
  add constraint preppy_draft_outcomes_outcome_check
  check (outcome in ('replied', 'quote_started', 'booked', 'revenue'));

alter table public.preppy_draft_outcomes drop constraint if exists preppy_draft_outcomes_outbox_id_outcome_key;
alter table public.preppy_draft_outcomes
  add constraint preppy_draft_outcomes_outbox_id_outcome_key
  unique (outbox_id, outcome);

create index if not exists preppy_draft_outcomes_occurred_at_idx
  on public.preppy_draft_outcomes (occurred_at desc);

alter table public.preppy_draft_outcomes enable row level security;

revoke all on table public.preppy_draft_outcomes from public;
revoke all on table public.preppy_draft_outcomes from anon;
revoke all on table public.preppy_draft_outcomes from authenticated;
grant select, insert, update, delete on table public.preppy_draft_outcomes to service_role;

-- No anon or authenticated policies on purpose. The service role bypasses RLS.

comment on table public.preppy_draft_outcomes is
  'One outcome per sent draft. Service role only. Weekly summaries store counts, never bodies or recipients.';
