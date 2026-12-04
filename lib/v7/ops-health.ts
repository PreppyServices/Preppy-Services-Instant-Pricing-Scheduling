import { cronAuthorized } from "./cron-auth";
import { recordDraftOutcomes, recordWeeklyDraftFeedback } from "./draft-feedback";
import type { GmailMailboxClient } from "./gmail-hook";
import { collectHealthReport, HEALTH_SENDER, lockHealthRecipient } from "./health-report";
import { loadJobberVisits, type JobberClientEnv } from "./jobber-client";
import { recordOpsEvent } from "./ops-events";
import type { V7Store } from "./store";

export type HealthDeps = {
  cronSecret?: string;
  store: V7Store;
  gmail: GmailMailboxClient;
  env?: JobberClientEnv;
  nowMs?: number;
};

/** Owner health mail. It does not read ops.sending_enabled and cannot be redirected. */
export async function handleOpsHealth(request: Request, deps: HealthDeps): Promise<Response> {
  if (!cronAuthorized(request, deps.cronSecret)) {
    await recordOpsEvent(deps.store, { source: "ops-health", kind: "cron", ok: false, detail: { status: 401 } });
    return json(401, { ok: false, reason: "unauthorized" });
  }
  const requested = new URL(request.url).searchParams.get("to");
  let to = "";
  try {
    to = lockHealthRecipient(requested);
  } catch {
    await recordOpsEvent(deps.store, { source: "ops-health", kind: "cron", ok: false, detail: { status: 400, reason: "health_recipient_locked" } });
    return json(400, { ok: false, reason: "health_recipient_locked" });
  }
  const nowMs = deps.nowMs ?? Date.now();
  const localVisits = await deps.store.listJobberVisits();
  const visits = localVisits.length > 0 ? localVisits : await loadJobberVisits(deps.env, fetch, deps.store);
  await recordDraftOutcomes(deps.store, visits);
  await recordWeeklyDraftFeedback(deps.store, nowMs);
  const report = await collectHealthReport(deps.store, nowMs, deps.env);
  if (!deps.gmail.configured) {
    await recordOpsEvent(deps.store, { source: "ops-health", kind: "cron", ok: false, detail: { status: 503 } });
    return json(503, { ok: false, reason: "gmail_unconfigured" });
  }
  await deps.gmail.send({
    from: HEALTH_SENDER,
    to,
    subject: "Preppy ops health",
    body: report.text,
  });
  await recordOpsEvent(deps.store, { source: "ops-health", kind: "cron", ok: true, detail: { status: 200, alert: report.alert } });
  return json(200, { ok: true, to, alert: report.alert, unhandled: report.unhandled });
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
