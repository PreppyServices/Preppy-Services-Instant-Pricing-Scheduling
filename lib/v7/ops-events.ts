import type { JsonObject } from "./types";
import type { V7Store } from "./store";

export type OpsEventInsert = {
  source: string;
  kind: string;
  ok: boolean;
  detail?: JsonObject;
};

export type OpsEventRow = {
  id: string;
  source: string;
  kind: string;
  ok: boolean;
  detail: JsonObject;
  created_at: string;
};

/** Best effort. A missing table or a write error must not change the caller result. */
export async function recordOpsEvent(store: V7Store | null | undefined, event: OpsEventInsert): Promise<void> {
  if (!store) return;
  try {
    await store.insertOpsEvent(event);
  } catch {
    // The webhook or cron result is already decided.
  }
}
