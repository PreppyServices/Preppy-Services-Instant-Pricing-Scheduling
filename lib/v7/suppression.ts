// Same split as public.preppy_suppression_codes(text): lower case, comma
// separated, trimmed, empty pieces dropped. Existing codes are preserved.

const BLOCKING = new Set([
  "stop",
  "unsubscribe",
  "optout",
  "opt-out",
  "opt_out",
  "blacklist",
  "do_not_contact",
  "donotcontact",
]);

export function suppressionCodes(reason: string | null | undefined): string[] {
  const parts = (reason ?? "").toLowerCase().split(",");
  const codes: string[] = [];
  for (const part of parts) {
    const code = part.trim();
    if (code) codes.push(code);
  }
  return codes;
}

export function mergeSuppressionReason(existing: string | null | undefined, code: string): string {
  const next = code.trim().toLowerCase();
  const codes = suppressionCodes(existing);
  if (next && !codes.includes(next)) codes.push(next);
  return codes.join(",");
}

export function suppressionBlocks(reason: string | null | undefined, codes?: readonly string[] | null): boolean {
  const list = codes && codes.length > 0 ? codes.map((code) => code.toLowerCase().trim()) : suppressionCodes(reason);
  return list.some((code) => BLOCKING.has(code));
}
