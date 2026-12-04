-- First-touch lead id and referrer host on fallback quote leads.
-- Service role only. Idempotent. Do not apply from the app.
-- Apply this before deploying the quote insert that writes lead_id.

alter table public.quote_request_exceptions add column if not exists lead_id text;
alter table public.quote_request_exceptions add column if not exists referrer_host text;

create index if not exists quote_request_exceptions_lead_id_idx
  on public.quote_request_exceptions (lead_id);

comment on column public.quote_request_exceptions.lead_id is
  'First touch lead id from the quote widget. A UUID with no personal data. Null for older leads.';

comment on column public.quote_request_exceptions.referrer_host is
  'Referrer hostname only. No path and no query string.';
