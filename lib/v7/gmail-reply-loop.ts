import { PREPPY_SENDERS, coiHoldBody, replyDraftBody } from "./copy";
import { preflightPassed, runPreflight } from "./preflight";
import { mapGuardCode, recordPreflight } from "./rsi-hook";
import { mergeSuppressionReason } from "./suppression";
import type { V7Store } from "./store";
import { isRecord } from "./store";
import type { BuildingRow, ParsedIntent, SafeContact } from "./types";

export type ReplyIntent = Exclude<ParsedIntent, "opt_out">;

export type InboundGmail = {
  mailbox: string;
  messageId: string;
  threadId: string | null;
  labelIds: string[];
  from: string;
  to: string;
  subject: string;
  body: string;
  receivedAt: string;
};

export type ReplyLoopResult =
  | { action: "skipped_self" }
  | { action: "duplicate" }
  | { action: "opt_out"; contactId: string | null }
  | { action: "coi_intake"; contactId: string | null; complianceSubject: string }
  | { action: "draft"; outboxId: string; status: string; intent: ParsedIntent | "coi_hold" }
  | { action: "blocked"; intent: ParsedIntent | "coi_hold" };

const COI_PATTERN = /\b(sample\s+coi|coi\s+requirements?|certificate\s+holder|vendor\s+packet|certificate\s+of\s+insurance)\b/i;

const EXPLICIT_OPT_OUT = [
  "stop texting",
  "stop emailing",
  "unsubscribe me",
  "unsubscribe",
  "remove me",
  "take me off",
  "do not contact",
  "don't contact",
  "dont contact",
  "no me contacten",
  "opt-out",
  "opt out",
];

const SHORT_OPT_OUT = new Set(["stop", "unsubscribe", "optout", "opt-out", "cancel"]);

export function emailAddress(raw: string): string {
  const match = raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return (match ? match[0] : raw).trim().toLowerCase();
}

export function isPreppySender(from: string, labelIds: readonly string[]): boolean {
  const labels = new Set(labelIds.map((label) => label.toUpperCase()));
  if (labels.has("SENT") || labels.has("DRAFT")) return true;
  return (PREPPY_SENDERS as readonly string[]).includes(emailAddress(from));
}

export function detectOptOut(body: string): { optOut: boolean; code: "stop" | "unsubscribe" } {
  const text = body.trim().toLowerCase();
  if (EXPLICIT_OPT_OUT.some((phrase) => text.includes(phrase))) {
    const unsubscribe =
      text.includes("unsubscribe") ||
      text.includes("remove me") ||
      text.includes("take me off") ||
      text.includes("do not contact") ||
      text.includes("don't contact") ||
      text.includes("dont contact") ||
      text.includes("no me contacten") ||
      text.includes("opt out") ||
      text.includes("opt-out");
    return { optOut: true, code: unsubscribe ? "unsubscribe" : "stop" };
  }
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length > 0 && words.length <= 4) {
    const hit = words.some((word) => SHORT_OPT_OUT.has(word.replace(/[^a-z-]/g, "")));
    if (hit) return { optOut: true, code: text.includes("unsubscribe") ? "unsubscribe" : "stop" };
  }
  return { optOut: false, code: "stop" };
}

export function isCoiIntake(subject: string, body: string): boolean {
  return COI_PATTERN.test(`${subject}\n${body}`);
}

export function parseReplyIntent(body: string): ReplyIntent {
  const text = body.trim().toLowerCase();
  if (/\bphotos?\b/.test(text)) return "photos";
  if (/\b(founding|membership|member)\b/.test(text)) return "member";
  if (/\bevery\s+2\s+weeks\b|\bevery\s+two\s+weeks\b/.test(text)) return "every_2_weeks";
  if (/\bweekly\b/.test(text)) return "weekly";
  if (/\bmonthly\b/.test(text)) return "monthly";
  if (/\bwhich\s+unit\b|\bunit\s+number\b|\bwhat\s+unit\b/.test(text)) return "which_unit";
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length > 0 && words.length <= 4 && /^(yes|y|ok|okay|book|confirm|please)\b/.test(text)) return "yes";
  return "needs_human";
}

export async function processInboundGmail(store: V7Store, message: InboundGmail, nowIso: string): Promise<ReplyLoopResult> {
  if (isPreppySender(message.from, message.labelIds)) return { action: "skipped_self" };
  const from = emailAddress(message.from);
  const inserted = await store.insertMessage({
    channel: "gmail",
    direction: "inbound",
    provider_message_id: message.messageId,
    thread_key: message.threadId,
    mailbox: message.mailbox,
    contact_id: null,
    from_handle: from,
    to_handle: emailAddress(message.to),
    body_text: message.body,
    received_at: message.receivedAt,
    is_real_human: true,
    parsed_intent: null,
    parser_json: { labels: message.labelIds },
  });
  if (inserted === "duplicate") {
    recordPreflight(store, { source: "gmail", reasonCode: "duplicate_event" });
    return { action: "duplicate" };
  }

  const contact = await store.findContactByEmail(from);
  const optOut = detectOptOut(message.body);
  if (optOut.optOut) {
    const contactId = await suppressContact(store, contact, from, optOut.code, nowIso);
    await markLatestMessage(store, message.messageId, {
      contact_id: contactId,
      parsed_intent: "opt_out",
      is_real_human: true,
      handled_at: nowIso,
    });
    return { action: "opt_out", contactId };
  }

  if (isCoiIntake(message.subject, message.body)) {
    const building = await buildingFor(store, contact, `${message.subject}\n${message.body}`);
    const subject = `gmail:${message.messageId}`;
    await store.upsertCompliance(
      {
        item_type: "building_coi",
        subject,
        building_id: building?.id ?? contact?.building_id ?? null,
        vendor_name: from,
        status: "requested",
        owner_agent: "geoffrey",
        notes: JSON.stringify({
          sender: from,
          subject: message.subject,
          gmail_message_id: message.messageId,
          gmail_thread_id: message.threadId,
          mailbox: message.mailbox,
        }),
      },
      nowIso
    );
    await markLatestMessage(store, message.messageId, {
      contact_id: contact?.id ?? null,
      parser_json: {
        tag: "coi_intake",
        labels: message.labelIds,
        gmail_message_id: message.messageId,
        gmail_thread_id: message.threadId,
        sender: from,
        subject: message.subject,
      },
      handled_at: nowIso,
    });
    return { action: "coi_intake", contactId: contact?.id ?? null, complianceSubject: subject };
  }

  const intent = parseReplyIntent(message.body);
  const building = contact?.building_id ? await store.getBuilding(contact.building_id) : null;
  const hold = building != null && building.vendor_status !== "approved";
  const draftIntent = hold ? "coi_hold" : intent;
  const body = hold ? coiHoldBody() : replyDraftBody(intent);
  const report = runPreflight({
    body,
    subject: hold ? "Building access" : "Preppy Services",
    suppressedReason: contact?.suppressed_reason,
    suppressedCodes: contact?.suppressed_codes,
    suppressedAt: contact?.suppressed_at,
  });
  if (!preflightPassed(report) || contact?.suppressed_at) {
    const code = contact?.suppressed_at || report.violations.some((item) => item.code === "suppressed")
      ? "suppression_block"
      : mapGuardCode(report.violations[0]?.code ?? "preflight_block");
    recordPreflight(store, { source: "gmail", reasonCode: code });
    await markLatestMessage(store, message.messageId, { contact_id: contact?.id ?? null, parsed_intent: intent });
    return { action: "blocked", intent: draftIntent };
  }
  const drafted = await store.insertOutbox(
    {
      channel: "gmail",
      recipient: from,
      sender: "info@preppyservices.com",
      subject: hold ? "Building access" : "Preppy Services",
      body,
      status: "ready_for_joe",
      preflight_report_json: report,
      created_by: "v7-gmail-reply-loop",
      kind: hold ? "coi_hold" : intent,
      contact_id: contact?.id ?? null,
      source_message_id: message.messageId,
      dedupe_key: `gmail:${message.messageId}`,
    },
    nowIso
  );
  await markLatestMessage(store, message.messageId, {
    contact_id: contact?.id ?? null,
    parsed_intent: intent,
    outbox_id: drafted !== "duplicate" && drafted !== "blocked" ? drafted.id : null,
  });
  if (drafted === "duplicate" || drafted === "blocked") {
    if (drafted === "duplicate") recordPreflight(store, { source: "gmail", reasonCode: "duplicate_event" });
    return { action: "blocked", intent: draftIntent };
  }
  if (hold) recordPreflight(store, { source: "gmail", reasonCode: "coi_hold", outboxId: drafted.id });
  return { action: "draft", outboxId: drafted.id, status: drafted.status, intent: draftIntent };
}

async function suppressContact(
  store: V7Store,
  contact: SafeContact | null,
  email: string,
  code: "stop" | "unsubscribe",
  nowIso: string
): Promise<string | null> {
  if (!contact) {
    const created = await store.insertContact({
      kind: "other",
      email_normalized: email,
      lang: "en",
      suppressed_at: nowIso,
      suppressed_reason: code,
    });
    return created.id;
  }
  await store.updateContact(contact.id, {
    suppressed_at: contact.suppressed_at ?? nowIso,
    suppressed_reason: mergeSuppressionReason(contact.suppressed_reason, code),
  });
  return contact.id;
}

async function buildingFor(store: V7Store, contact: SafeContact | null, text: string): Promise<BuildingRow | null> {
  if (contact?.building_id) {
    const linked = await store.getBuilding(contact.building_id);
    if (linked) return linked;
  }
  const named = text.match(/building:\s*([^\n]{2,80})/i);
  if (!named) return null;
  return store.findBuildingByName(named[1].trim());
}

async function markLatestMessage(
  store: V7Store,
  providerMessageId: string,
  patch: {
    contact_id?: string | null;
    parsed_intent?: ParsedIntent | null;
    parser_json?: Record<string, unknown>;
    handled_at?: string | null;
    is_real_human?: boolean | null;
    outbox_id?: string | null;
  }
): Promise<void> {
  const rows = await store.listMessages();
  const row = rows.find((item) => item.channel === "gmail" && item.provider_message_id === providerMessageId);
  if (!row) return;
  const parser = isRecord(row.parser_json) ? row.parser_json : {};
  await store.updateMessage(row.id, {
    ...patch,
    parser_json: patch.parser_json ? { ...parser, ...patch.parser_json } : row.parser_json,
  });
}
