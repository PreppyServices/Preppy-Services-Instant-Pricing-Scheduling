-- Joe's draft-card actions, for weekly edit learning. Service role only.
-- Idempotent. No anon or authenticated policies. Do not apply from the app.
-- Apply this migration before merge. Existing outbox drafts are not rewritten.

create table if not exists public.preppy_draft_feedback (
  id uuid primary key default gen_random_uuid(),
  outbox_id text,
  kind text,
  action text check (action in ('approved', 'edited', 'rejected', 'returned')),
  subject_changed boolean,
  body_changed boolean,
  original_body text,
  final_body text,
  diff text,
  chars_added int,
  chars_removed int,
  created_at timestamptz default now()
);

create index if not exists preppy_draft_feedback_created_at_idx
  on public.preppy_draft_feedback (created_at desc);

alter table public.preppy_draft_feedback enable row level security;

revoke all on table public.preppy_draft_feedback from public;
revoke all on table public.preppy_draft_feedback from anon;
revoke all on table public.preppy_draft_feedback from authenticated;
grant select, insert, update, delete on table public.preppy_draft_feedback to service_role;

-- No anon or authenticated policies on purpose. The service role bypasses RLS.

comment on table public.preppy_draft_feedback is
  'One row per ops draft action. Service role only. Weekly ops_events summaries must not copy bodies or diffs.';
