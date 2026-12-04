/**
 * Offline golden set for the v7 classifier and draft builder.
 * Real scrubbed fixtures can be added under fixtures/golden later.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { classifyAndDraftOffline } from "../lib/v7/golden-draft.ts";

type GoldenFixture = {
  id?: unknown;
  synthetic?: unknown;
  scrubbed?: unknown;
  inbound?: { subject?: unknown; body?: unknown; from?: unknown; headers?: unknown };
  expected?: {
    intent?: unknown;
    must_include?: unknown;
    must_not_include?: unknown;
    preflight?: unknown;
  };
};

const failures: string[] = [];
function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "fixtures", "golden");
const files = readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
const shipped = [
  "synthetic-quote-request",
  "synthetic-booking-question",
  "synthetic-coi-request",
  "synthetic-opt-out",
  "synthetic-dmarc-report",
];

check(files.length >= 5, "the golden directory has at least 5 fixtures");

const seen = new Set<string>();
for (const file of files) {
  const fixture = JSON.parse(readFileSync(join(dir, file), "utf8")) as GoldenFixture;
  const id = typeof fixture.id === "string" ? fixture.id : file;
  seen.add(id);
  const subject = typeof fixture.inbound?.subject === "string" ? fixture.inbound.subject : "";
  const body = typeof fixture.inbound?.body === "string" ? fixture.inbound.body : "";
  const from = typeof fixture.inbound?.from === "string" ? fixture.inbound.from : undefined;
  const headers = fixture.inbound?.headers && typeof fixture.inbound.headers === "object" && !Array.isArray(fixture.inbound.headers)
    ? Object.fromEntries(Object.entries(fixture.inbound.headers as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
    : undefined;
  const expected = fixture.expected;
  const mustInclude = Array.isArray(expected?.must_include) ? expected.must_include.filter((item): item is string => typeof item === "string") : [];
  const mustExclude = Array.isArray(expected?.must_not_include) ? expected.must_not_include.filter((item): item is string => typeof item === "string") : [];
  const intent = typeof expected?.intent === "string" ? expected.intent : "";
  const preflight = expected?.preflight === "PASS" || expected?.preflight === "BLOCK" ? expected.preflight : "";
  check(!!subject && !!body && !!intent && !!preflight, `${id} has an inbound and an expected intent and preflight`);
  const draft = classifyAndDraftOffline({ subject, body, from, headers });
  const text = `${draft.subject ?? ""}\n${draft.body ?? ""}`;
  check(draft.intent === intent, `${id} intent is ${intent}, got ${draft.intent}`);
  check(draft.preflight === preflight, `${id} preflight is ${preflight}, got ${draft.preflight}`);
  for (const phrase of mustInclude) check(text.includes(phrase), `${id} includes ${phrase}`);
  for (const phrase of mustExclude) check(!text.includes(phrase), `${id} excludes ${phrase}`);
  if (draft.body) {
    const withoutPhone = text.split("305-414-0305").join("");
    check(!/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212-]/.test(withoutPhone), `${id} draft has no dash outside the phone number`);
  }
  if (shipped.includes(id)) {
    check(fixture.synthetic === true, `${id} is marked synthetic`);
    check(JSON.stringify(fixture).includes("Sample Resident"), `${id} uses the invented Sample Resident name`);
  }
}

for (const id of shipped) check(seen.has(id), `shipped fixture ${id} is loaded`);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("v7 golden set tests passed");
