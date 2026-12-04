import { GMAIL_CURSOR_KEY, GMAIL_HISTORY_FACT, readHistoryCursor, readHistoryState, tagInboundMailbox, type GmailMailboxClient } from "./gmail-hook";
import { processInboundGmail } from "./gmail-reply-loop";
import type { V7Store } from "./store";

/** Backup history.list from the saved cursor. Message ids are deduped in the reply loop. */
export async function runGmailBackupPoll(
  store: V7Store,
  gmail: GmailMailboxClient,
  nowIso: string
): Promise<{ polled: boolean; seen: number }> {
  const state = await readHistoryState(store);
  const cursor = readHistoryCursor(state);
  if (!cursor?.historyId || !gmail.configured) return { polled: false, seen: 0 };
  const page = await gmail.listHistory(GMAIL_CURSOR_KEY, cursor.historyId);
  let seen = 0;
  for (const message of page.messages) {
    seen += 1;
    await processInboundGmail(store, { ...message, mailbox: tagInboundMailbox(message) }, nowIso);
  }
  const nextId = page.historyId || cursor.historyId;
  await store.upsertUnlockedFact(
    GMAIL_HISTORY_FACT,
    "ops",
    { [GMAIL_CURSOR_KEY]: { historyId: nextId, expiration: state[GMAIL_CURSOR_KEY]?.expiration ?? cursor.expiration ?? null } },
    "v7 gmail backup poll"
  );
  return { polled: true, seen };
}
