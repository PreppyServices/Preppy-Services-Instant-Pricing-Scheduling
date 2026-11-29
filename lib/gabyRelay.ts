// Best-effort notify for Gaby's routine. The bearer secret is read by the
// caller from the server environment. An unset secret skips the request.

export const GABY_ROUTINE_WEBHOOK_URL_DEFAULT =
  "https://api2.cursor.sh/automations/webhook/64a6f7c2-ce75-5c1b-b156-612f10b594a7";

const DEFAULT_TIMEOUT_MS = 3000;

export type GabyRelayEnv = {
  GABY_ROUTINE_WEBHOOK_SECRET?: string;
  GABY_ROUTINE_WEBHOOK_URL?: string;
};

export async function relayToGaby(
  fetchImpl: typeof fetch,
  env: GabyRelayEnv,
  payload: Record<string, unknown>,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<void> {
  const secret = env.GABY_ROUTINE_WEBHOOK_SECRET?.trim() ?? "";
  if (!secret) return;
  const url = env.GABY_ROUTINE_WEBHOOK_URL?.trim() || GABY_ROUTINE_WEBHOOK_URL_DEFAULT;
  try {
    await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    // A missed notify must not change the caller response.
  }
}

export function scheduleRelay(
  waitUntil: ((promise: Promise<unknown>) => void) | undefined,
  task: Promise<void>
): Promise<void> | undefined {
  if (!waitUntil) return task;
  try {
    waitUntil(task);
    return undefined;
  } catch {
    return task;
  }
}
