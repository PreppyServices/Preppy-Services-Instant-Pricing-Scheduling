/**
 * V7 Gmail reply loop: automated mail is skipped before any draft.
 */
import { gmailClientFromEnv } from "../lib/v7/gmail-client.ts";
import { processInboundGmail, type InboundGmail } from "../lib/v7/gmail-reply-loop.ts";
import { automatedSkipReason, isAutoReply } from "../lib/v7/inbound-guard.ts";
import { flushRsi } from "../lib/v7/rsi-hook.ts";
import { createMemoryStore } from "../lib/v7/store.ts";

const failures: string[] = [];
function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const nowIso = "2026-12-04T15:00:00.000Z";

function reason(from: string, subject: string, headers?: Record<string, string>): string | null {
  return automatedSkipReason({ from, subject, headers });
}

check(reason("dmarcreport@microsoft.com", "Hello") === "dmarc_report", "dmarcreport@microsoft.com is a dmarc report");
check(reason("Microsoft <dmarcreport@microsoft.com>", "Hello") === "dmarc_report", "a display name around dmarcreport@microsoft.com is still a dmarc report");
check(reason("noreply-dmarc-support@google.com", "Hello") === "dmarc_report", "noreply-dmarc-support@google.com is a dmarc report");
check(reason("Google <noreply-dmarc-support@google.com>", "Aggregate report") === "dmarc_report", "a display name around noreply-dmarc-support@google.com is still a dmarc report");
check(reason("reports@example.com", "Report domain: preppyservices.com Submitter: microsoft.com") === "dmarc_report", "a Report domain subject is a dmarc report");
check(reason("reports@example.com", "DMARC Aggregate Report") === "dmarc_report", "a DMARC Aggregate Report subject is a dmarc report");
check(reason("Dmarc Team <jamie@gmail.com>", "Balcony quote") === null, "dmarc in a display name does not skip a resident");

for (const local of ["noreply", "no-reply", "no_reply", "donotreply", "do-not-reply"]) {
  check(reason(`${local}@hotel.example`, "Question") === "noreply_sender", `${local} is a noreply sender`);
}
check(reason("No Reply <no-reply@hotel.example>", "Question") === "noreply_sender", "a display name around no-reply is a noreply sender");
check(reason("No Reply <jamie@gmail.com>", "Can I get a quote?") === null, "noreply in a display name does not skip a resident");

check(reason("Mailer-Daemon <mailer-daemon@microsoft.com>", "Undeliverable") === "bounce", "mailer-daemon is a bounce");
check(reason("postmaster@example.com", "Delivery status") === "bounce", "postmaster is a bounce");

check(reason("Ada <ada@example.com>", "Hello", { "auto-submitted": "auto-replied" }) === "auto_submitted", "auto-submitted other than no is automated");
check(reason("Ada <ada@example.com>", "Hello", { "AUTO-SUBMITTED": "auto-generated" }) === "auto_submitted", "an uppercase Auto-Submitted header is automated");
check(reason("Ada <ada@example.com>", "Hello", { "Auto-Submitted": "no" }) === null, "Auto-Submitted no is not automated");
check(reason("Ada <ada@example.com>", "Hello", { "Auto-Submitted": "No" }) === null, "Auto-Submitted No is not automated");

check(reason("Ada <ada@example.com>", "Hello", { "List-Id": "<news.example.com>" }) === "list_mail", "List-Id is list mail");
check(reason("Ada <ada@example.com>", "Hello", { "LIST-UNSUBSCRIBE": "<mailto:leave@example.com>" }) === "list_mail", "List-Unsubscribe is list mail");

for (const value of ["bulk", "list", "junk"]) {
  check(reason("Ada <ada@example.com>", "Hello", { Precedence: value }) === "bulk_precedence", `precedence ${value} is bulk mail`);
}

check(reason("Ada <ada@example.com>", "Out of office") === "auto_reply", "an out of office subject is an auto reply");
check(reason("Ada <ada@example.com>", "Automatic reply: away") === "auto_reply", "an automatic reply subject is an auto reply");
check(reason("Ada <ada@example.com>", "Hello", { "x-autoreply": "yes" }) === "auto_reply", "x-autoreply is an auto reply");
check(reason("Ada <ada@example.com>", "Hello", { "x-autorespond": "yes" }) === "auto_reply", "x-autorespond is an auto reply");
check(reason("Ada <ada@example.com>", "Hello", { precedence: "auto_reply" }) === "auto_reply", "precedence auto_reply is an auto reply");
check(isAutoReply({ subject: "Out of office" }) === true, "isAutoReply still catches an out of office subject");
check(isAutoReply({ subject: "Hello", headers: { "auto-submitted": "auto-replied" } }) === true, "isAutoReply still catches auto-submitted");
check(isAutoReply({ subject: "Hello", headers: { precedence: "bulk" } }) === true, "isAutoReply still catches bulk precedence");
check(isAutoReply({ subject: "Hello", headers: { precedence: "list" } }) === false, "precedence list stays off the old auto reply check");
check(reason("Jamie Resident <jamie@gmail.com>", "Balcony quote") === null, "a resident asking for a quote is not automated");

function inbound(messageId: string, from: string, body: string, extra: { subject?: string; headers?: Record<string, string> } = {}): InboundGmail {
  return {
    mailbox: "info@preppyservices.com",
    messageId,
    threadId: `t-${messageId}`,
    labelIds: ["INBOX"],
    from,
    to: "info@preppyservices.com",
    subject: extra.subject ?? "Hello",
    body,
    receivedAt: nowIso,
    headers: extra.headers,
  };
}

const quoteStore = createMemoryStore();
const quote = await processInboundGmail(
  quoteStore,
  inbound("quote-1", "Jamie Resident <jamie@gmail.com>", "Can I get a quote for balcony cleaning?", { subject: "Balcony quote" }),
  nowIso
);
check(quote.action === "draft" && quoteStore.outbox.size === 1, "a gmail.com resident asking for a quote is drafted");
check((await quoteStore.listOpsEvents()).length === 0, "a customer draft writes no skip event");

const keptStore = createMemoryStore();
const kept = await processInboundGmail(
  keptStore,
  inbound("kept-1", "Jamie Resident <jamie@gmail.com>", "Can I get a quote for balcony cleaning?", {
    subject: "Balcony quote",
    headers: { "Auto-Submitted": "no" },
  }),
  nowIso
);
check(kept.action === "draft" && keptStore.outbox.size === 1, "a customer mail with Auto-Submitted no is still drafted");

const dmarcStore = createMemoryStore();
let lookups = 0;
const findContact = dmarcStore.findContactByEmail.bind(dmarcStore);
dmarcStore.findContactByEmail = async (email: string) => {
  lookups += 1;
  return findContact(email);
};
const dmarcMessage = inbound(
  "dmarc-1",
  "Microsoft <dmarcreport@microsoft.com>",
  "<?xml version=\"1.0\"?><feedback></feedback>",
  { subject: "Report domain: preppyservices.com Submitter: microsoft.com" }
);
const dmarc = await processInboundGmail(dmarcStore, dmarcMessage, nowIso);
await flushRsi();
const skipEvents = await dmarcStore.listOpsEvents();
const saved = [...dmarcStore.messages.values()].find((row) => row.provider_message_id === "dmarc-1");
const detail = skipEvents[0]?.detail ?? {};
const detailText = JSON.stringify(detail);
check(dmarc.action === "skipped_auto", "a dmarc report is skipped");
check(dmarcStore.outbox.size === 0, "a dmarc report creates zero outbox rows");
check(skipEvents.length === 1, "a dmarc report writes one ops event");
check(
  skipEvents[0]?.source === "gmail" && skipEvents[0]?.kind === "skip" && skipEvents[0]?.ok === false,
  "the dmarc ops event is a gmail skip"
);
check(detail.reason === "dmarc_report" && detail.gmailMessageId === "dmarc-1", "the skip detail is the reason and the gmail message id");
check(Object.keys(detail).sort().join(",") === "gmailMessageId,reason", "the skip detail has no other fields");
check(!detailText.includes("@") && !detailText.includes("Report domain") && !detailText.includes("feedback"), "the skip detail has no sender, subject, or body");
check(saved?.handled_at === nowIso && saved?.is_real_human === false, "the dmarc message is marked processed");
check(lookups === 0 && dmarcStore.exceptions.length === 0 && dmarcStore.contacts.size === 0, "a skip happens before contact matching and preflight");

const again = await processInboundGmail(dmarcStore, dmarcMessage, nowIso);
check(
  again.action === "duplicate" && dmarcStore.outbox.size === 0 && (await dmarcStore.listOpsEvents()).length === 1,
  "a processed dmarc message is not retried into another draft or skip event"
);

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

const fetchImpl: typeof fetch = async (input, init) => {
  const url = input instanceof URL ? input.href : String(input);
  const method = init?.method ?? "GET";
  if (url.includes("oauth2.googleapis.com/token")) return jsonResponse({ access_token: "ya29.test" });
  if (url.includes("/users/me/history")) {
    return jsonResponse({
      historyId: "2",
      history: [{ messagesAdded: [{ message: { id: "list-1" } }] }, { messagesAdded: [{ message: { id: "human-1" } }] }],
    });
  }
  if (url.includes("/users/me/messages/") && method !== "POST") {
    const id = decodeURIComponent(url.split("/messages/")[1]?.split("?")[0] ?? "");
    const listMail = id === "list-1";
    const headers = [
      { name: "From", value: listMail ? "News <news@example.com>" : "Jamie Resident <jamie@gmail.com>" },
      { name: "To", value: "info@preppyservices.com" },
      { name: "Subject", value: listMail ? "Weekly" : "Balcony quote" },
    ];
    if (listMail) {
      headers.push({ name: "List-ID", value: "<news.example.com>" });
      headers.push({ name: "List-Unsubscribe", value: "<mailto:leave@example.com>" });
    }
    return jsonResponse({
      id,
      threadId: `t-${id}`,
      labelIds: ["INBOX"],
      internalDate: String(Date.parse(nowIso)),
      payload: {
        headers,
        mimeType: "text/plain",
        body: { data: Buffer.from(listMail ? "weekly note" : "Can I get a quote for balcony cleaning?").toString("base64url") },
      },
    });
  }
  return new Response("unexpected", { status: 500 });
};

const client = gmailClientFromEnv(
  {
    GMAIL_OAUTH_CLIENT_ID: "client-id",
    GMAIL_OAUTH_CLIENT_SECRET: "client-secret",
    GMAIL_REFRESH_TOKEN_INFO: "info-refresh-token",
  },
  fetchImpl
);
const page = await client.listHistory("info@preppyservices.com", "1");
const listed = page.messages.find((message) => message.messageId === "list-1");
const human = page.messages.find((message) => message.messageId === "human-1");
check(listed?.headers?.["list-id"] === "<news.example.com>", "the gmail client fetches list-id");
check(listed?.headers?.["list-unsubscribe"] === "<mailto:leave@example.com>", "the gmail client fetches list-unsubscribe");
check(human?.headers?.["list-id"] === "" && human?.headers?.["list-unsubscribe"] === "", "a customer message stores empty list headers");

const listedStore = createMemoryStore();
const listedResult = listed ? await processInboundGmail(listedStore, listed, nowIso) : { action: "missing" };
check(listedResult.action === "skipped_auto" && listedStore.outbox.size === 0, "fetched list mail creates no draft");

const humanStore = createMemoryStore();
const humanResult = human ? await processInboundGmail(humanStore, human, nowIso) : { action: "missing" };
check(humanResult.action === "draft" && humanStore.outbox.size === 1, "a fetched customer message with empty list headers is still drafted");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("v7 gmail automated skip tests passed");
