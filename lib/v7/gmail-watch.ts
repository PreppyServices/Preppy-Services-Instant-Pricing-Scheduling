import { GMAIL_GABY_ALIAS, GMAIL_INFO_MAILBOX, GMAIL_PRIMARY_ADDRESS, WATCH_MAILBOXES } from "./copy";
import { recordOpsEvent } from "./ops-events";
import { cronAuthorized } from "./cron-auth";
import {
  GMAIL_CURSOR_KEY,
  GMAIL_HISTORY_FACT,
  processGmailNotification,
  readHistoryCursor,
  readHistoryState,
  type GmailMailboxClient,
  type GmailSendAsState,
} from "./gmail-hook";
import type { V7Store } from "./store";

export type GmailWatchDeps = {
  cronSecret?: string;
  store: V7Store;
  gmail: GmailMailboxClient;
  nowMs?: number;
};

export type GmailWatchMailboxStatus = {
  mailbox: string;
  watched: boolean;
  historyId?: string;
  expiration?: string;
  primary?: boolean;
  sendAs?: GmailSendAsState;
};

export async function handleGmailWatch(request: Request, deps: GmailWatchDeps): Promise<Response> {
  if (!cronAuthorized(request, deps.cronSecret)) {
    await recordOpsEvent(deps.store, { source: "gmail-watch", kind: "cron", ok: false, detail: { status: 401 } });
    return json(401, { ok: false, reason: "unauthorized" });
  }
  if (!deps.gmail.configured) {
    await recordOpsEvent(deps.store, { source: "gmail-watch", kind: "cron", ok: false, detail: { status: 503 } });
    return json(503, { ok: false, reason: "gmail_unconfigured" });
  }
  const nowIso = new Date(deps.nowMs ?? Date.now()).toISOString();
  const mailbox = WATCH_MAILBOXES[0];
  const watch = await deps.gmail.watch(mailbox);
  const state = await readHistoryState(deps.store);
  const existing = readHistoryCursor(state);
  const previous = existing?.historyId ?? watch.historyId;
  await deps.store.upsertUnlockedFact(
    GMAIL_HISTORY_FACT,
    "ops",
    { [GMAIL_CURSOR_KEY]: { historyId: previous, expiration: watch.expiration } },
    "v7 gmail watch renewal"
  );
  await processGmailNotification(deps.store, deps.gmail, { emailAddress: mailbox, historyId: watch.historyId }, nowIso);
  const cursor = readHistoryCursor(await readHistoryState(deps.store));
  const sendAs = await readSendAsStatus(deps.gmail);
  const mailboxes: GmailWatchMailboxStatus[] = [
    {
      mailbox: GMAIL_INFO_MAILBOX,
      watched: true,
      historyId: cursor?.historyId ?? previous,
      expiration: watch.expiration,
    },
    {
      mailbox: GMAIL_PRIMARY_ADDRESS,
      watched: false,
      primary: true,
    },
    {
      mailbox: GMAIL_GABY_ALIAS,
      watched: false,
      sendAs: sendAs.status,
    },
  ];
  const response = json(200, { ok: true, mailboxes });
  await recordOpsEvent(deps.store, { source: "gmail-watch", kind: "cron", ok: true, detail: { status: 200 } });
  return response;
}

async function readSendAsStatus(gmail: GmailMailboxClient): Promise<{ address: string; status: GmailSendAsState }> {
  if (!gmail.sendAsReadiness) return { address: GMAIL_GABY_ALIAS, status: "unknown" };
  try {
    return await gmail.sendAsReadiness();
  } catch {
    return { address: GMAIL_GABY_ALIAS, status: "unconfigured" };
  }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
