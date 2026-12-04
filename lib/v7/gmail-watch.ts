import { WATCH_MAILBOXES } from "./copy";
import { cronAuthorized } from "./cron-auth";
import { processGmailNotification, readHistoryState, type GmailMailboxClient } from "./gmail-hook";
import type { V7Store } from "./store";

export type GmailWatchDeps = {
  cronSecret?: string;
  store: V7Store;
  gmail: GmailMailboxClient;
  nowMs?: number;
};

export async function handleGmailWatch(request: Request, deps: GmailWatchDeps): Promise<Response> {
  if (!cronAuthorized(request, deps.cronSecret)) return json(401, { ok: false, reason: "unauthorized" });
  if (!deps.gmail.configured) return json(503, { ok: false, reason: "gmail_unconfigured" });
  const nowIso = new Date(deps.nowMs ?? Date.now()).toISOString();
  const renewed: Array<{ mailbox: string; historyId: string; expiration: string }> = [];
  for (const mailbox of WATCH_MAILBOXES) {
    const watch = await deps.gmail.watch(mailbox);
    const state = await readHistoryState(deps.store);
    const previous = state[mailbox]?.historyId ?? watch.historyId;
    state[mailbox] = { historyId: previous, expiration: watch.expiration };
    await deps.store.upsertUnlockedFact("ops.gmail_history", "ops", state, "v7 gmail watch renewal");
    await processGmailNotification(deps.store, deps.gmail, { emailAddress: mailbox, historyId: watch.historyId }, nowIso);
    renewed.push({ mailbox, historyId: watch.historyId, expiration: watch.expiration });
  }
  return json(200, { ok: true, renewed });
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
