-- Safe send statuses, the approved-text hash, and a one-time cancel of every
-- approved-but-unsent row. Idempotent. Service role only. Do not apply from the app.
--
-- This cancels the queued test draft to josephlanigan@gmail.com and every other
-- row still sitting in status approved, so turning sending on later cannot
-- release mail that was approved before this migration.

do $$
declare
  r record;
begin
  if to_regclass('public.preppy_outbox') is null then
    raise exception 'public.preppy_outbox is missing';
  end if;

  execute 'alter table public.preppy_outbox add column if not exists approved_hash text';
  execute 'alter table public.preppy_outbox add column if not exists approved_at timestamptz';
  execute 'alter table public.preppy_outbox add column if not exists provider_message_id text';
  execute 'alter table public.preppy_outbox add column if not exists last_error text';

  for r in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'preppy_outbox'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%status%'
  loop
    execute format('alter table public.preppy_outbox drop constraint if exists %I', r.conname);
  end loop;

  execute $constraint$
    alter table public.preppy_outbox
      add constraint preppy_outbox_status_check
      check (status in (
        'draft',
        'preflight_failed',
        'ready_for_joe',
        'approved',
        'sending',
        'sent',
        'failed',
        'canceled'
      ))
  $constraint$;

  -- josephlanigan@gmail.com is included because every approved row is canceled.
  execute $cancel$
    update public.preppy_outbox
    set status = 'canceled',
        last_error = 'canceled_unsent_at_safe_send_migration',
        updated_at = now()
    where status = 'approved'
  $cancel$;
end $$;

comment on column public.preppy_outbox.approved_hash is
  'SHA-256 of the canonical recipient, sender, subject, and body at approval. A send with a different hash is marked failed and is not retried.';
