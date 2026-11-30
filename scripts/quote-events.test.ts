/**
 * Funnel log: quote_start and booking_confirmed write one JSON line and
 * return 204. A thrown writer does not 500. Phone, email, and names stay out.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { handleQuoteEvent, quoteEventLine } from "../lib/quoteEvents.ts";
import { POST } from "../app/api/events/route.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

function eventRequest(body: unknown) {
  return new Request("https://quote.preppyservices.com/api/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const ts = "2026-11-30T16:00:00.000Z";
const lines: string[] = [];
const start = await handleQuoteEvent(
  eventRequest({ event: "quote_start", building: "Gran Paraiso", line: "01", ts }),
  (line) => {
    lines.push(line);
  },
  ts
);
check(start.status === 204, `quote_start status ${start.status}`);
check(lines.length === 1, "quote_start writes one line");
const startRecord = JSON.parse(lines[0] || "{}") as Record<string, unknown>;
check(startRecord.event === "quote_start", "quote_start event name");
check(startRecord.building === "Gran Paraiso", "quote_start building");
check(startRecord.line === "01", "quote_start line");
check(startRecord.ts === ts, "quote_start keeps ts");
check(quoteEventLine(startRecord as never) === lines[0], "the line is the JSON record");

const originalLog = console.log;
const logged: string[] = [];
console.log = (line?: unknown) => {
  logged.push(String(line));
};
try {
  const confirmed = await POST(
    eventRequest({ event: "booking_confirmed", building: "Missoni Baia", line: "03", ts })
  );
  check(confirmed.status === 204, `booking_confirmed status ${confirmed.status}`);
  check(logged.length === 1, "POST writes one stdout line");
  const confirmedRecord = JSON.parse(logged[0] || "{}") as Record<string, unknown>;
  check(confirmedRecord.event === "booking_confirmed", "booking_confirmed event name");
  check(confirmedRecord.building === "Missoni Baia", "booking_confirmed building");
  check(confirmedRecord.line === "03", "booking_confirmed line");
} finally {
  console.log = originalLog;
}

const leaked = ["Ada Lovelace", "resident@example.com", "3055550199", "Joe Resident"];
const privateLines: string[] = [];
const quiet = await handleQuoteEvent(
  eventRequest({
    event: "booking_confirmed",
    building: "Gran Paraiso",
    line: "01",
    name: "Ada Lovelace",
    email: "resident@example.com",
    phone: "3055550199",
    fullName: "Joe Resident",
    ts,
  }),
  (line) => {
    privateLines.push(line);
  },
  ts
);
check(quiet.status === 204, "a body with contact fields still returns 204");
check(privateLines.length === 1, "contact fields do not add a second line");
for (const secret of leaked) {
  check(!privateLines[0]?.includes(secret), `log line contains ${secret}`);
}
const privateRecord = JSON.parse(privateLines[0] || "{}") as Record<string, unknown>;
check(!("name" in privateRecord), "name is not a log field");
check(!("email" in privateRecord), "email is not a log field");
check(!("phone" in privateRecord), "phone is not a log field");

const thrown = await handleQuoteEvent(
  eventRequest({ event: "quote_start", building: "Gran Paraiso", line: "01", ts }),
  () => {
    throw new Error("stdout failed");
  },
  ts
);
check(thrown.status === 204, `a thrown log write returned ${thrown.status}`);

console.log = () => {
  throw new Error("stdout failed");
};
try {
  const thrownPost = await POST(
    eventRequest({ event: "booking_confirmed", building: "Gran Paraiso", line: "01", ts })
  );
  check(thrownPost.status === 204, `POST log failure returned ${thrownPost.status}`);
} finally {
  console.log = originalLog;
}

const rejected = await handleQuoteEvent(
  eventRequest({ event: "page_view", building: "Gran Paraiso" }),
  () => {
    failures.push("an unknown event was written");
  },
  ts
);
check(rejected.status === 400, `unknown event status ${rejected.status}`);

const root = process.cwd();
const robots = readFileSync(join(root, "public/robots.txt"), "utf8");
check(robots.includes("Allow: /"), "robots.txt allows /");
check(
  robots.includes("Sitemap: https://quote.preppyservices.com/sitemap.xml"),
  "robots.txt points at the quote sitemap"
);
check(!robots.includes("<html"), "robots.txt is not an HTML 404");
check(!/insured|insurance|licensed|bonded/i.test(robots), "robots.txt has no insurance wording");

const home = readFileSync(join(root, "app/page.tsx"), "utf8");
check(home.includes('rel="canonical"'), "homepage sets a canonical link");
check(home.includes("href={`${QUOTE_ORIGIN}/`}"), "canonical points at the quote origin");

const widget = readFileSync(join(root, "components/PreppyLuxuryWidget.tsx"), "utf8");
check(widget.includes("reportQuoteEvent("), "widget reports funnel events");
check(widget.includes('"/api/events"'), "widget posts to the events route");
check(widget.includes("A log failure must not block the booking."), "log failures are isolated");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("quote events guard passed");
