import { cronAuthorized } from "./cron-auth";
import type { GmailMailboxClient } from "./gmail-hook";
import { runGmailBackupPoll } from "./gmail-poll";
import { recordOpsEvent } from "./ops-events";
import type { V7Store } from "./store";

export async function handleGmailPoll(
  request: Request,
  deps: { cronSecret?: string; store: V7Store; gmail: GmailMailboxClient; nowMs?: number }
): Promise<Response> {
  if (!cronAuthorized(request, deps.cronSecret)) {
    await recordOpsEvent(deps.store, { source: "gmail-poll", kind: "cron", ok: false, detail: { status: 401 } });
    return json(401, { ok: false, reason: "unauthorized" });
  }
  const nowIso = new Date(deps.nowMs ?? Date.now()).toISOString();
  const result = await runGmailBackupPoll(deps.store, deps.gmail, nowIso);
  await recordOpsEvent(deps.store, { source: "gmail-poll", kind: "cron", ok: true, detail: { status: 200, polled: result.polled, seen: result.seen } });
  return json(200, { ok: true, ...result });
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
