# V7 webhook activation checklist

Nothing in this list sends a customer message by itself. `preppy_facts.ops.sending_enabled` is locked at `false`. `/api/ops/send` stays fail closed until that JSON value is exactly `true`.

## Already true in production

- Supabase project `preppy-crm-prod` has the nine tables and the read views `preppy_contacts_safe` and `preppy_paid_attribution_export`.
- `ops.sending_enabled` exists, is locked, and its `value_json` is `false`.
- Lightweight git tag `pre-v7-webhook-backbone-2026-12-03` points at `7d967b55739ff1889a42fb1c7945ab1867ee1184`.

## Vercel environment

Set these on the quote project for Production. Leave Preview without the owner password if you do not want the desk on preview URLs.

| Name | Used by |
| --- | --- |
| `SUPABASE_URL` | Every writer. Already required for quotes. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only. Never expose it to the browser. |
| `OPS_OWNER_PASSWORD` | `/ops/login` |
| `OPS_OWNER_SESSION_SECRET` | Signed httpOnly owner cookie |
| `CRON_SECRET` | Vercel Cron `Authorization: Bearer` |
| `GMAIL_PUBSUB_WEBHOOK_SECRET` | Shared secret accepted by `POST /api/hooks/gmail` |
| `GMAIL_PUBSUB_AUDIENCE` | OIDC `aud` for the Pub/Sub push token |
| `GMAIL_PUBSUB_SERVICE_ACCOUNT` | Push identity email, must be verified on the token |
| `GMAIL_PUBSUB_TOPIC` | Full topic name `projects/.../topics/preppy-gmail-events` |
| `GMAIL_OAUTH_CLIENT_ID` | Gmail watch, history, and send |
| `GMAIL_OAUTH_CLIENT_SECRET` | Same OAuth client |
| `GMAIL_REFRESH_TOKEN_INFO` | The one Workspace mailbox. Primary address is `info@preprock.com`. `info@preppyservices.com` and `gaby@preppyservices.com` are send-as aliases on that same seat. |
| `JOBBER_WEBHOOK_SECRET` | `X-Jobber-Hmac-SHA256` on `POST /api/hooks/jobber`. This is also the Preppy Jobber Bridge app client secret. Token exchange prefers it, then `JOBBER_CLIENT_SECRET`. |
| `JOBBER_ACCESS_TOKEN` | Optional. When set, invoice reads use it and skip the stored Bridge token. |
| `JOBBER_CLIENT_ID` | Preppy Jobber Bridge app client id. Used by Connect Jobber and token refresh. |
| `JOBBER_CLIENT_SECRET` | Older Jobber developer app. Fallback client secret only when `JOBBER_WEBHOOK_SECRET` is unset. The booking writers still use this with `JOBBER_REFRESH_TOKEN`. |
| `JOBBER_REFRESH_TOKEN` | Optional. Leave unset for the Bridge app. Connect Jobber stores the rotating token in `ops.jobber_oauth`. |
| `GOOGLE_ADS_CUSTOMER_ID` | Data Manager destination account, digits only |
| `GOOGLE_ADS_DATA_MANAGER_TOKEN` | Bearer token for `https://datamanager.googleapis.com/v1/events:ingest` |
| `META_DATASET_ID` | Conversions API dataset |
| `META_CAPI_ACCESS_TOKEN` | Meta dataset token |
| `META_API_VERSION` | Graph version for Conversions API. Optional. Defaults to `v24.0`. Must match `v` plus digits, a dot, and digits, or the code falls back to `v24.0`. `v21.0` retires on January 21, 2027. |

Missing ad tokens keep `/api/cron/attribution-sync` and `/api/ops/attribution` in dry run. They never fall back to the legacy Google Ads offline conversion upload.

## One time clicks

1. Google Cloud: create topic `preppy-gmail-events` and a push subscription to `https://quote.preppyservices.com/api/hooks/gmail`. Grant the Pub/Sub push service account `roles/iam.serviceAccountTokenCreator` if you use OIDC. Put the same audience on the subscription and in `GMAIL_PUBSUB_AUDIENCE`.
2. Google Cloud: enable the Gmail API. Create an OAuth client. Mint one refresh token for the Workspace user, primary `info@preprock.com`, with `https://www.googleapis.com/auth/gmail.modify`. Store it as `GMAIL_REFRESH_TOKEN_INFO`. `gaby@preppyservices.com` is a free alias on that same seat, not its own Google account, so Google cannot mint a refresh token for it. Gmail API calls use `users/me`. Call `users.watch` once for that mailbox. Do not watch `gaby@` or `info@preprock.com` as extra mailboxes. In Gmail settings, `gaby@preppyservices.com` must be an accepted send-as address before any mail is sent from it. The daily watch route reports that readiness and does not send.
3. Deploy this branch. Vercel Cron registers `vercel.json`: Gmail watch daily at 07:30 UTC, follow ups every 15 minutes, attribution at 09:30 UTC.
4. Open the first cron URL once with `Authorization: Bearer $CRON_SECRET`, or wait for the daily run. That calls `users.watch` once and stores one history cursor on `ops.gmail_history` under `info@preppyservices.com`. A cursor already stored under `info@preppyservices.com`, `info@preprock.com`, or `gaby@preppyservices.com` is kept. Leave that fact unlocked so the cursor can move. Do not lock it. The JSON lists each address: the info mailbox is `watched: true` with `historyId` and `expiration`; `info@preprock.com` is `primary: true` and not watched again; `gaby@preppyservices.com` is `watched: false` with `sendAs` of `accepted`, `pending`, `missing`, or `unconfigured`. The body has no tokens.
5. Jobber Developer Center, on the Preppy Jobber Bridge app: add redirect URI `https://quote.preppyservices.com/api/ops/jobber/callback`. Subscribe `INVOICE_UPDATE`, `PAYMENT_CREATE`, `PAYMENT_UPDATE`, and the job update topic Jobber actually lists. Point them at `https://quote.preppyservices.com/api/hooks/jobber`. Copy the Bridge app client secret into `JOBBER_WEBHOOK_SECRET`. There is no `INVOICE_PAID` topic. A cash or manual payment fires `INVOICE_UPDATE` and can also fire `PAYMENT_CREATE`. Then log in at `/ops` and click Connect Jobber. Do not put the Bridge refresh token in `JOBBER_REFRESH_TOKEN`.
6. Google Ads: create a Data Manager destination for the customer id. This path is `events:ingest`, not the offline conversion job API that blocks new uploads after June 15, 2026.
7. Meta Events Manager: create the dataset and a Conversions API token. The export uses `hashed_email_meta` and `hashed_phone_meta` from the view. Set `META_API_VERSION` only when you want a version other than `v24.0`. Do not point new traffic at `v21.0`.
8. Log in at `https://quote.preppyservices.com/ops/login` from the phone. Confirm the banner says sending is off. Approve a draft and confirm it does not leave the building.
9. Only after that check, unlock `ops.sending_enabled` in SQL with `set local preppy.fact_unlock` to a reason of at least 12 characters and `set local preppy.actor` to `joe`, then set `value_json` to boolean `true`. The sender accepts nothing else.

## Routes

- `POST /api/hooks/gmail`
- `GET /api/cron/gmail-watch`
- `POST /api/hooks/jobber`
- `GET /api/ops/jobber/connect` and `GET /api/ops/jobber/callback`
- `POST /api/ops/jobber/replay`
- `POST /api/quote-request` (existing behavior kept, backbone runs after a new save)
- `GET /api/cron/followup-clock`
- `GET /ops/login` and `/ops`
- `POST /api/ops/login` and `POST /api/ops/logout`
- `GET /api/ops/queue`
- `POST /api/ops/approve`
- `POST /api/ops/send`
- `GET /api/cron/attribution-sync`
- `GET /api/ops/attribution` and `POST /api/ops/attribution`
