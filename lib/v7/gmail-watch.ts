import { GMAIL_GABY_ALIAS, GMAIL_INFO_MAILBOX, GMAIL_PRIMARY_ADDRESS, WATCH_MAILBOXES } from "./copy";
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
  if (!cronAuthorized(request, deps.cronSecret)) return json(401, { ok: false, reason: "unauthorized" });
  if (!deps.gmail.configured) return json(503, { ok: false, reason: "gmail_unconfigured" });
  const nowIso = new Date(deps.nowMs ?? Date.now()).toISOString();
  const mailbox = WATCH_MAILBOXES[0];
  const watch = await deps.gmail.watch(mailbox);
  const state = await readHistoryState(deps.store);
  const existing = readHistoryCursor(state);
  const previous = existing?.historyId ?? watch.historyId;
  state[GMAIL_CURSOR_KEY] = { historyId: previous, expiration: watch.expiration };
  await deps.store.upsertUnlockedFact(GMAIL_HISTORY_FACT, "ops", state, "v7 gmail watch renewal");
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
  return json(200, { ok: true, mailboxes });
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
