import { draftMetaFrom, readRejectReason, recordDraftFeedback, type DraftFeedbackNote } from "./draft-feedback";
import { collectHealthReport, isUnhandledHumanReply } from "./health-report";
import { clientIp, lockoutMessage, loginLockStatus, recordLoginFailure, recordLoginSuccess, storedLoginLockStatus, storedRecordLoginFailure, storedRecordLoginSuccess } from "./login-lockout";
import { plainTextEmail } from "./plain-text";
import {
  authConfigured,
  clearCookieHeader,
  cookieHeader,
  csrfMatches,
  forgedApprover,
  originAllowed,
  passwordMatches,
  requestSecure,
  sessionFromRequest,
  signSession,
  type OpsAuthEnv,
  type OwnerSession,
} from "./ops-auth";
import { hardBlockCodes, preflightPassed, preflightRefusalMessage, runPreflight, type PreflightReport } from "./preflight";
import {
  APPROVAL_TTL_MS,
  DAILY_SEND_CAP,
  SENDING_ENABLED_AT,
  approvalHash,
  approvalSendWindow,
  nyDayWindow,
  recordSendingEnabledAt,
  sendBlockReason,
} from "./safe-send";
import { mapGuardCode, recordDraftEdit, recordLockout, recordPreflight } from "./rsi-hook";
import { isRecord, scrubTree, type V7Store } from "./store";
import type { ComplianceRow, JsonObject, MessageRow, OutboxRow, SafeContact } from "./types";

export type OpsDeps = {
  env: OpsAuthEnv;
  store: V7Store;
  nowMs?: number;
  gmail: {
    configured: boolean;
    send(input: { from: string; to: string; subject: string; body: string }): Promise<{ id: string }>;
  };
};

export type QueueCard = {
  id: string;
  recipient: string;
  subject: string | null;
  body: string;
  status: string;
  kind: string | null;
  createdAt: string;
  building: { id: string; name: string; vendorStatus: string } | null;
  vendorStatus: string | null;
  preflight: PreflightReport | null;
  contact: SafeContact | null;
  flags: string[];
};

export async function handleOpsLogin(
  request: Request,
  env: OpsAuthEnv,
  nowMs = Date.now(),
  store?: V7Store | null
): Promise<Response> {
  const ip = clientIp(request);
  const locked = store ? await storedLoginLockStatus(store, ip, nowMs) : loginLockStatus(ip, nowMs);
  if (locked.locked) {
    recordLockout(store);
    return lockoutResponse(locked.retryAfter);
  }
  if (!authConfigured(env) || !originAllowed(request)) return json(401, { ok: false, reason: "unauthorized" });
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const password = body && typeof body === "object" && !Array.isArray(body) ? (body as { password?: unknown }).password : null;
  if (typeof password !== "string" || !passwordMatches(password, env.OPS_OWNER_PASSWORD)) {
    const next = store ? await storedRecordLoginFailure(store, ip, nowMs) : recordLoginFailure(ip, nowMs);
    if (next.locked) {
      recordLockout(store);
      return lockoutResponse(next.retryAfter);
    }
    return json(401, { ok: false, reason: "unauthorized" });
  }
  if (store) await storedRecordLoginSuccess(store, ip);
  else recordLoginSuccess(ip);
  const token = signSession(env.OPS_OWNER_SESSION_SECRET?.trim() ?? "", nowMs);
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Set-Cookie": cookieHeader(token, requestSecure(request)),
    },
  });
}

export async function handleOpsLogout(request: Request, env: OpsAuthEnv, nowMs = Date.now()): Promise<Response> {
  if (!sessionFromRequest(request, env, nowMs)) return json(401, { ok: false, reason: "unauthorized" });
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Set-Cookie": clearCookieHeader(requestSecure(request)),
    },
  });
}

export async function handleOpsQueue(request: Request, deps: OpsDeps): Promise<Response> {
  const session = requireSession(request, deps);
  if (!session) return json(401, { ok: false, reason: "unauthorized" });
  const nowIso = new Date(deps.nowMs ?? Date.now()).toISOString();
  await recordSendingEnabledAt(deps.store, nowIso);
  const sendingEnabled = await deps.store.sendingEnabled();
  const pending = await deps.store.listOutboxByStatus("ready_for_joe");
  const approved = await deps.store.listOutboxByStatus("approved");
  const cards = await Promise.all([...pending, ...approved].map((row) => cardFor(deps.store, row)));
  const compliance = await deps.store.listOpenCompliance();
  const nowMs = deps.nowMs ?? Date.now();
  const health = await collectHealthReport(deps.store, nowMs, deps.env);
  const humanReplies = (await deps.store.listMessages())
    .filter((row) => row.direction === "inbound" && row.is_real_human === true)
    .filter((row) => !isRecord(row.parser_json) || row.parser_json.type !== "followup_clock")
    .map((row) => humanCard(row))
    .sort((a, b) => {
      if (a.handled !== b.handled) return a.handled ? 1 : -1;
      return b.receivedAt.localeCompare(a.receivedAt);
    });
  return json(200, scrubTree({
    ok: true,
    csrf: session.csrf,
    sendingEnabled,
    outbox: cards,
    compliance: compliance.map(complianceCard),
    humanReplies,
    gmailWatch: { daysLeft: health.daysLeft, alert: health.alert },
    jobberConnected: health.jobberConnected,
  }));
}

export async function handleOpsApprove(request: Request, deps: OpsDeps): Promise<Response> {
  const session = requireMutation(request, deps);
  if (session instanceof Response) return session;
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (forgedApprover(body)) {
    recordPreflight(deps.store, { source: "ops_approve", reasonCode: "forged_approver" });
    return json(400, { ok: false, reason: "forged_approver" });
  }
  const id = readId(body);
  const action = readAction(body);
  if (!id || !action) return json(400, { ok: false, reason: "body" });
  let row = await deps.store.getOutbox(id);
  if (!row || row.status !== "ready_for_joe") return json(409, { ok: false, reason: "not_pending" });
  if (action === "reject") {
    const updated = await deps.store.updateOutbox(id, { status: "canceled", approved_by: null, approved_at: null }, "ready_for_joe");
    if (updated) {
      await recordDraftFeedback(deps.store, feedbackNote(row, "rejected", row.subject ?? "", row.subject ?? "", row.body, row.body, readRejectReason(body)));
    }
    return json(updated ? 200 : 409, { ok: !!updated, status: updated?.status ?? row.status });
  }
  if (action === "hold") {
    const updated = await deps.store.updateOutbox(id, { status: "draft", approved_by: null, approved_at: null }, "ready_for_joe");
    if (updated) {
      await recordDraftFeedback(deps.store, feedbackNote(row, "returned", row.subject ?? "", row.subject ?? "", row.body, row.body, null));
    }
    return json(updated ? 200 : 409, { ok: !!updated, status: updated?.status ?? row.status });
  }
  const originalSubject = row.subject ?? "";
  const originalBody = row.body;
  const edited = readEdits(body);
  const nextSubject = edited.subject == null ? row.subject : edited.subject;
  const nextBody = edited.body == null ? row.body : edited.body;
  const subjectChanged = edited.subject != null && edited.subject !== (row.subject ?? "");
  const bodyChanged = edited.body != null && edited.body !== row.body;
  const contact = row.contact_id ? await deps.store.getSafeContact(row.contact_id) : null;
  const report = runPreflight({
    body: nextBody,
    subject: nextSubject,
    suppressedReason: contact?.suppressed_reason,
    suppressedCodes: contact?.suppressed_codes,
    suppressedAt: contact?.suppressed_at,
  });
  if (!preflightPassed(report)) {
    for (const code of hardBlockCodes(report)) {
      recordPreflight(deps.store, { source: "ops_approve", reasonCode: mapGuardCode(code), outboxId: id });
    }
    return json(422, {
      ok: false,
      reason: "preflight",
      message: preflightRefusalMessage(report),
      preflight: report,
    });
  }
  if (subjectChanged || bodyChanged) {
    recordDraftEdit(deps.store, {
      outboxId: row.id,
      template: row.kind,
      before: `${row.subject ?? ""}\n${row.body}`,
      after: `${nextSubject ?? ""}\n${nextBody}`,
    });
    const savedEdit = await deps.store.updateOutbox(
      id,
      {
        ...(bodyChanged ? { body: nextBody } : {}),
        ...(subjectChanged ? { subject: nextSubject } : {}),
      },
      "ready_for_joe"
    );
    if (!savedEdit) return json(409, { ok: false, reason: "not_pending" });
    row = savedEdit;
  }
  const nowIso = new Date(deps.nowMs ?? Date.now()).toISOString();
  const updated = await deps.store.updateOutbox(
    id,
    {
      status: "approved",
      approved_by: "joe",
      approved_at: nowIso,
      approved_hash: approvalHash({
        recipient: row.recipient,
        sender: row.sender,
        subject: row.subject,
        body: row.body,
      }),
      preflight_report_json: report,
    },
    "ready_for_joe"
  );
  if (!updated || updated.approved_by !== "joe") return json(409, { ok: false, reason: "not_approved" });
  const subjectChangedNow = (updated.subject ?? "") !== originalSubject;
  const bodyChangedNow = updated.body !== originalBody;
  await recordDraftFeedback(
    deps.store,
    feedbackNote(
      updated,
      subjectChangedNow || bodyChangedNow ? "edited" : "approved",
      originalSubject,
      updated.subject ?? "",
      originalBody,
      updated.body,
      null
    )
  );
  return json(200, { ok: true, status: updated.status, approvedBy: "joe" });
}

export async function handleOpsSend(request: Request, deps: OpsDeps): Promise<Response> {
  const session = requireMutation(request, deps);
  if (session instanceof Response) return session;
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (forgedApprover(body)) {
    recordPreflight(deps.store, { source: "ops_send", reasonCode: "forged_approver" });
    return json(400, { ok: false, reason: "forged_approver" });
  }
  const id = readSingleOutboxId(body);
  if (!id) return json(400, { ok: false, reason: "body" });
  const row = await deps.store.getOutbox(id);
  if (!row) return json(404, { ok: false, reason: "missing" });
  if (row.status === "sent") return json(200, { ok: true, alreadySent: true, providerMessageId: row.provider_message_id });
  if (row.status === "failed") return json(409, { ok: false, reason: "send_failed" });
  if (row.status === "sending") return json(409, { ok: false, reason: "send_claimed" });
  if (row.status !== "approved" || row.approved_by !== "joe") return json(409, { ok: false, reason: "not_approved" });
  const sendContact = row.contact_id ? await deps.store.getSafeContact(row.contact_id) : null;
  const sendReport = runPreflight({
    body: row.body,
    subject: row.subject,
    suppressedReason: sendContact?.suppressed_reason,
    suppressedCodes: sendContact?.suppressed_codes,
    suppressedAt: sendContact?.suppressed_at,
  });
  if (!preflightPassed(sendReport)) {
    for (const code of hardBlockCodes(sendReport)) {
      recordPreflight(deps.store, { source: "ops_send", reasonCode: mapGuardCode(code), outboxId: id });
    }
    return json(422, {
      ok: false,
      reason: "preflight",
      message: preflightRefusalMessage(sendReport),
      preflight: sendReport,
    });
  }
  if (!row.recipient.includes("@")) return json(409, { ok: false, reason: "gmail_recipient" });
  if (!(await deps.store.sendingEnabled())) {
    recordPreflight(deps.store, { source: "ops_send", reasonCode: "sending_disabled", outboxId: id });
    return json(409, { ok: false, reason: "sending_disabled" });
  }
  const nowMs = deps.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  await recordSendingEnabledAt(deps.store, nowIso);
  const enabledAtRaw = await deps.store.getFact(SENDING_ENABLED_AT);
  const enabledAt = typeof enabledAtRaw === "string" ? enabledAtRaw : null;
  const window = approvalSendWindow({ approvedAt: row.approved_at, enabledAt, nowMs });
  if (window !== "ok") return json(409, { ok: false, reason: window });
  if (!row.approved_hash) return json(409, { ok: false, reason: "hash_missing" });
  if (await sendBlockReason(deps.store, row)) return json(409, { ok: false, reason: "not_eligible" });
  const day = nyDayWindow(nowMs);
  const sentToday = await deps.store.countSentBetween(day.startIso, day.endIso);
  if (sentToday == null) return json(503, { ok: false, reason: "send_unavailable" });
  if (sentToday >= DAILY_SEND_CAP) return json(409, { ok: false, reason: "daily_cap" });
  const claimed = await deps.store.claimApprovedSend(id, {
    notBeforeIso: enabledAt ?? "",
    withinFromIso: new Date(nowMs - APPROVAL_TTL_MS).toISOString(),
  });
  if (!claimed) {
    const again = await deps.store.getOutbox(id);
    if (again?.status === "sent") return json(200, { ok: true, alreadySent: true, providerMessageId: again.provider_message_id });
    return json(409, { ok: false, reason: "send_claimed" });
  }
  if (approvalHash(claimed) !== claimed.approved_hash) {
    await deps.store.updateOutbox(id, { status: "failed", last_error: "hash_mismatch" }, "sending");
    return json(409, { ok: false, reason: "hash_mismatch" });
  }
  if (!deps.gmail.configured) {
    await deps.store.updateOutbox(id, { status: "failed", last_error: "gmail_unconfigured" }, "sending");
    return json(503, { ok: false, reason: "gmail_unconfigured" });
  }
  try {
    const sent = await deps.gmail.send({
      from: claimed.sender ?? "info@preppyservices.com",
      to: claimed.recipient,
      subject: claimed.subject ?? "Preppy Services",
      body: claimed.body,
    });
    const marked = await deps.store.updateOutbox(
      id,
      { status: "sent", provider_message_id: sent.id, sent_at: nowIso, last_error: null },
      "sending"
    );
    if (!marked) {
      await deps.store.updateOutbox(id, { status: "sent", provider_message_id: sent.id, sent_at: nowIso, last_error: null });
    }
    return json(200, { ok: true, sent: true, providerMessageId: sent.id });
  } catch {
    await deps.store.updateOutbox(id, { status: "failed", provider_message_id: null, last_error: "gmail_failed" }, "sending");
    return json(502, { ok: false, reason: "gmail_failed" });
  }
}

function requireSession(request: Request, deps: OpsDeps): OwnerSession | null {
  return sessionFromRequest(request, deps.env, deps.nowMs ?? Date.now());
}

function requireMutation(request: Request, deps: OpsDeps): OwnerSession | Response {
  const session = requireSession(request, deps);
  if (!session) return json(401, { ok: false, reason: "unauthorized" });
  if (!originAllowed(request)) return json(403, { ok: false, reason: "origin" });
  if (!csrfMatches(request.headers.get("x-ops-csrf"), session)) return json(403, { ok: false, reason: "csrf" });
  return session;
}

async function cardFor(store: V7Store, row: OutboxRow): Promise<QueueCard> {
  const contact = row.contact_id ? await store.getSafeContact(row.contact_id) : null;
  const building = contact?.building_id ? await store.getBuilding(contact.building_id) : null;
  const preflight = isReport(row.preflight_report_json) ? row.preflight_report_json : null;
  return {
    id: row.id,
    recipient: row.recipient,
    subject: row.subject,
    body: row.body,
    status: row.status,
    kind: row.kind,
    createdAt: row.created_at,
    building: building ? { id: building.id, name: building.name, vendorStatus: building.vendor_status } : null,
    vendorStatus: building?.vendor_status ?? null,
    preflight,
    contact,
    flags: readFlags(row.meta_json),
  };
}

function readFlags(meta: JsonObject | null | undefined): string[] {
  if (!meta || !Array.isArray(meta.ops_flags)) return [];
  const flags: string[] = [];
  for (const item of meta.ops_flags) {
    if (typeof item === "string" && item && !flags.includes(item)) flags.push(item);
  }
  return flags;
}

function humanCard(row: MessageRow) {
  const subject = isRecord(row.parser_json) && typeof row.parser_json.subject === "string" ? row.parser_json.subject : "";
  return {
    id: row.id,
    from: row.from_handle ?? "",
    subject,
    body: plainTextEmail(row.body_text ?? ""),
    receivedAt: row.received_at,
    handled: !isUnhandledHumanReply(row),
    needsJoe: isRecord(row.parser_json) && row.parser_json.needs_joe === true,
  };
}

function complianceCard(row: ComplianceRow) {
  return {
    id: row.id,
    itemType: row.item_type,
    subject: row.subject,
    buildingId: row.building_id,
    vendorName: row.vendor_name,
    status: row.status,
    ownerAgent: row.owner_agent,
    notes: row.notes,
    createdAt: row.created_at,
  };
}

function isReport(value: unknown): value is PreflightReport {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const status = (value as { status?: unknown }).status;
  const violations = (value as { violations?: unknown }).violations;
  return (status === "PASS" || status === "BLOCK") && Array.isArray(violations);
}

function readId(body: unknown): string | null {
  return readSingleOutboxId(body);
}

function readSingleOutboxId(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const record = body as { id?: unknown; outbox_id?: unknown; ids?: unknown };
  if (Array.isArray(record.id) || Array.isArray(record.outbox_id) || Array.isArray(record.ids)) return null;
  const id = typeof record.id === "string" ? record.id.trim() : "";
  const outboxId = typeof record.outbox_id === "string" ? record.outbox_id.trim() : "";
  if (id && outboxId && id !== outboxId) return null;
  return outboxId || id || null;
}

function feedbackNote(
  row: OutboxRow,
  action: DraftFeedbackNote["action"],
  originalSubject: string,
  finalSubject: string,
  originalBody: string,
  finalBody: string,
  rejectReason: DraftFeedbackNote["rejectReason"]
): DraftFeedbackNote {
  const meta = draftMetaFrom(row);
  return {
    outboxId: row.id,
    kind: row.kind,
    action,
    originalSubject,
    finalSubject,
    originalBody,
    finalBody,
    intent: meta.intent,
    templateId: meta.templateId,
    templateVersion: meta.templateVersion,
    rejectReason,
  };
}

function readEdits(body: unknown): { body: string | null; subject: string | null } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { body: null, subject: null };
  const record = body as { edited_body?: unknown; edited_subject?: unknown };
  return {
    body: typeof record.edited_body === "string" ? record.edited_body : null,
    subject: typeof record.edited_subject === "string" ? record.edited_subject : null,
  };
}

function lockoutResponse(retryAfter: number): Response {
  const seconds = Math.max(1, retryAfter);
  return new Response(JSON.stringify({ ok: false, reason: "login_lockout", message: lockoutMessage() }), {
    status: 429,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Retry-After": String(seconds),
    },
  });
}

function readAction(body: unknown): "approve" | "reject" | "hold" | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const action = (body as { action?: unknown }).action;
  if (action == null) return "approve";
  if (action === "approve" || action === "reject" || action === "hold") return action;
  return null;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
