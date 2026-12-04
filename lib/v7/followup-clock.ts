import { followupBody } from "./copy";
import { cronAuthorized } from "./cron-auth";
import { preflightPassed, runPreflight } from "./preflight";
import { isRecord, type V7Store } from "./store";
import type { FollowupSlot } from "./quote-pipeline";
import type { MessageRow, SafeContact } from "./types";

export type FollowupDeps = {
  cronSecret?: string;
  store: V7Store;
  nowMs?: number;
};

export async function handleFollowupClock(request: Request, deps: FollowupDeps): Promise<Response> {
  if (!cronAuthorized(request, deps.cronSecret)) {
    return json(401, { ok: false, reason: "unauthorized" });
  }
  const nowMs = deps.nowMs ?? Date.now();
  const result = await runFollowupClock(deps.store, nowMs);
  return json(200, { ok: true, ...result });
}

export async function runFollowupClock(store: V7Store, nowMs: number): Promise<{ drafted: number; canceled: number }> {
  const nowIso = new Date(nowMs).toISOString();
  let drafted = 0;
  let canceled = 0;
  const messages = await store.listMessages();
  for (const message of messages) {
    const clock = readClock(message);
    if (!clock || clock.status !== "scheduled") continue;
    if (clock.due_at > nowIso) continue;
    const contact = message.contact_id ? await store.getSafeContact(message.contact_id) : null;
    if (shouldCancel(contact, messages, message, clock.quoteRequestId)) {
      await store.updateMessage(message.id, {
        handled_at: nowIso,
        parser_json: { ...clock.raw, status: "canceled" },
      });
      canceled += 1;
      continue;
    }
    const body = followupBody(clock.slot);
    const report = runPreflight({
      body,
      subject: "Your Preppy Services quote",
      suppressedReason: contact?.suppressed_reason,
      suppressedCodes: contact?.suppressed_codes,
      suppressedAt: contact?.suppressed_at,
    });
    if (!preflightPassed(report)) {
      await store.updateMessage(message.id, {
        handled_at: nowIso,
        parser_json: { ...clock.raw, status: "canceled" },
      });
      canceled += 1;
      continue;
    }
    const recipient = contact?.email_normalized ?? message.from_handle ?? contact?.phone_e164;
    if (!recipient) {
      await store.updateMessage(message.id, {
        handled_at: nowIso,
        parser_json: { ...clock.raw, status: "canceled" },
      });
      canceled += 1;
      continue;
    }
    const saved = await store.insertOutbox(
      {
        channel: "gmail",
        recipient,
        sender: "info@preppyservices.com",
        subject: "Your Preppy Services quote",
        body,
        status: "ready_for_joe",
        preflight_report_json: report,
        created_by: "v7-followup-clock",
        kind: `followup_${clock.slot}`,
        contact_id: contact?.id ?? null,
        source_message_id: message.provider_message_id,
        dedupe_key: `followup:${clock.quoteRequestId}:${clock.slot}`,
        send_after: clock.due_at,
      },
      nowIso
    );
    await store.updateMessage(message.id, {
      handled_at: nowIso,
      outbox_id: saved !== "duplicate" && saved !== "blocked" ? saved.id : null,
      parser_json: { ...clock.raw, status: "drafted" },
    });
    if (saved !== "duplicate" && saved !== "blocked") drafted += 1;
  }
  return { drafted, canceled };
}

function shouldCancel(contact: SafeContact | null, messages: MessageRow[], current: MessageRow, quoteRequestId: string): boolean {
  if (contact?.suppressed_at) return true;
  if (contact?.is_existing_client) return true;
  return messages.some((message) => {
    if (message.id === current.id) return false;
    if (message.contact_id !== current.contact_id || !message.contact_id) return false;
    if (message.channel !== "gmail" || message.direction !== "inbound") return false;
    if (message.provider_message_id.startsWith(`followup:${quoteRequestId}:`)) return false;
    return true;
  });
}

function readClock(message: MessageRow): { slot: FollowupSlot; due_at: string; status: string; quoteRequestId: string; raw: Record<string, unknown> } | null {
  if (!isRecord(message.parser_json)) return null;
  if (message.parser_json.type !== "followup_clock") return null;
  const slot = message.parser_json.slot;
  const due = message.parser_json.due_at;
  const status = message.parser_json.status;
  const quoteRequestId = message.parser_json.quote_request_id;
  if (slot !== "1h" && slot !== "24h" && slot !== "72h") return null;
  if (typeof due !== "string" || typeof status !== "string" || typeof quoteRequestId !== "string") return null;
  return { slot, due_at: due, status, quoteRequestId, raw: message.parser_json };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
