/**
 * Hard preflight blocks for links, phones, and prices, plus risky word flags.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { pricing } from "../data/buildings.ts";
import { firstServicePrice, interiorTier, lineInteriorQuote } from "../lib/introPricing.ts";
import {
  STOREFRONT_COPY_ES,
  STOREFRONT_DESCRIPTION,
  STOREFRONT_PLAN_FACTS,
  STOREFRONT_TIER_LIST,
  STOREFRONT_TIERS,
} from "../lib/storefrontCopy.ts";
import {
  GOOGLE_REVIEW_URL,
  coiFactsBody,
  coiHoldBody,
  coiHoldBodyEs,
  followupBody,
  foundingMemberBody,
  replyDraftBody,
  replyDraftBodyEs,
  reviewRequestBody,
} from "../lib/v7/copy.ts";
import { processInboundGmail } from "../lib/v7/gmail-reply-loop.ts";
import { handleOpsApprove, handleOpsQueue, handleOpsSend } from "../lib/v7/ops-desk.ts";
import { signSession } from "../lib/v7/ops-auth.ts";
import {
  isPublishedPrice,
  outboxStatusForPreflight,
  preflightPassed,
  runPreflight,
  type PreflightReport,
} from "../lib/v7/preflight.ts";
import { flushRsi } from "../lib/v7/rsi-hook.ts";
import { createMemoryStore } from "../lib/v7/store.ts";

const failures: string[] = [];
function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nowMs = Date.parse("2026-12-04T15:00:00.000Z");
const nowIso = new Date(nowMs).toISOString();
const ownerEnv = { OPS_OWNER_PASSWORD: "owner-password-value", OPS_OWNER_SESSION_SECRET: "session-secret-value" };
const phone = "Call or text 305-414-0305.";

function draft(extra: string, subject = "Preppy Services"): PreflightReport {
  return runPreflight({ body: `${extra} ${phone}`, subject });
}

function codes(report: PreflightReport): string[] {
  return report.violations.map((item) => item.code);
}

check(preflightPassed(draft(`See ${GOOGLE_REVIEW_URL}.`)), "the review URL is allowed");
check(preflightPassed(draft("See https://quote.preppyservices.com/book.")), "quote.preppyservices.com is allowed");
check(preflightPassed(draft("See https://preppyservices.com/faq.")), "preppyservices.com is allowed");
check(preflightPassed(draft("See https://www.preppyservices.com.")), "www.preppyservices.com is allowed");
check(preflightPassed(draft("See quote.preppyservices.com/storefront.")), "a bare Preppy host is allowed");
check(preflightPassed(draft("Email ada@example.com today.")), "an email address is not a URL");

const foreignUrl = draft("See https://evil.example/offer.");
check(!preflightPassed(foreignUrl) && codes(foreignUrl).includes("url_not_allowed"), "a foreign URL is blocked");
check(foreignUrl.status === "BLOCK", "a foreign URL blocks the preflight report");
const bare = draft("See example.com today.");
check(!preflightPassed(bare) && codes(bare).includes("url_not_allowed"), "a bare foreign domain is blocked");
const otherReview = draft("See https://g.page/r/not-ours/review.");
check(!preflightPassed(otherReview) && codes(otherReview).includes("url_not_allowed"), "a different review URL is blocked");

const dots = runPreflight({ body: "Call or text 305.414.0305.", subject: "Preppy Services" });
check(preflightPassed(dots), "305.414.0305 is allowed");
check(preflightPassed(runPreflight({ body: "Call or text (305) 414-0305.", subject: "Preppy Services" })), "the business phone in parentheses is allowed");
check(preflightPassed(runPreflight({ body: "Call or text +1 305-414-0305.", subject: "Preppy Services" })), "the business phone with a country code is allowed");
const otherPhone = runPreflight({ body: "Call or text 786-555-0100.", subject: "Preppy Services" });
check(!preflightPassed(otherPhone) && codes(otherPhone).includes("foreign_phone"), "another phone number is blocked");

const regular = pricing["Gran Paraiso"]?.lines["01"];
check(typeof regular === "number" && isPublishedPrice(regular ?? 0), "a catalog line price is published");
check(preflightPassed(draft(`The visit is $${regular}.`)), "a real published price is allowed");
check(preflightPassed(draft(`The visit is $${regular}.00.`)), "a published price with cents is allowed");
const intro = typeof regular === "number" ? firstServicePrice(regular) : 0;
check(isPublishedPrice(intro) && preflightPassed(draft(`First service is $${intro}.`)), "a computed first service price is allowed");
check(preflightPassed(draft(`The plan is $${STOREFRONT_TIERS.tiny.monthly}.`)), "a storefront V5 tier is allowed");
check(!isPublishedPrice(59), "$59 is not a published price");
const fiftyNine = draft("The visit is $59.");
check(!preflightPassed(fiftyNine) && codes(fiftyNine).includes("price_not_in_table"), "$59 is blocked");
const comma = draft("The visit is $1,234.");
check(!isPublishedPrice(1234) && !preflightPassed(comma) && codes(comma).includes("price_not_in_table"), "$1,234 is blocked");
const sixty = draft("The visit is $60.00.");
check(
  isPublishedPrice(60) ? preflightPassed(sixty) : codes(sixty).includes("price_not_in_table"),
  "$60.00 is allowed only when the published set already contains 60"
);

for (const word of ["refund", "refunds", "refunded", "guaranteed", "free of charge", "reembolso", "gratis", "garantía", "garantia"]) {
  const report = draft(`Note ${word} here.`);
  const flagged = report.violations.find((item) => item.code === "risky_word" && item.word === word.toLowerCase());
  check(preflightPassed(report) && report.status === "PASS" && !!flagged, `${word} is flagged and not blocked`);
}
check(preflightPassed(draft("Your freedom is unchanged.")), "freedom is not a risky word");
const both = draft("See https://evil.example and ask about a refund.");
check(!preflightPassed(both) && codes(both).includes("url_not_allowed") && codes(both).includes("risky_word"), "a hard block still wins when a risky word is present");

const quoted = runPreflight({
  subject: "Preppy Services",
  body: [
    "Hello. Call or text 305-414-0305.",
    "",
    "On Monday, Bea wrote:",
    "> Visit https://evil.example or call 786-555-0100. The price is $59. I want a refund and a guarantee.",
  ].join("\n"),
});
check(preflightPassed(quoted) && quoted.violations.length === 0, "quoted inbound text does not trigger the checks");

const reviewReport = runPreflight({ body: reviewRequestBody(), subject: "Your visit with Preppy Services" });
check(reviewReport.status === "PASS" && reviewReport.violations.length === 0, "reviewRequestBody passes preflight with no violations");

const replyIntents = ["yes", "member", "photos", "weekly", "every_2_weeks", "monthly", "which_unit", "needs_human"] as const;
const followupSlots = ["1h", "24h", "72h"] as const;
const builderBodies: Array<[string, string]> = [
  ["foundingMemberBody", foundingMemberBody()],
  ["coiHoldBody", coiHoldBody()],
  ["coiHoldBodyEs", coiHoldBodyEs()],
  ["coiFactsBody en", coiFactsBody([], "en")],
  ["coiFactsBody es", coiFactsBody([], "es")],
  ["reviewRequestBody", reviewRequestBody()],
];
for (const slot of followupSlots) builderBodies.push([`followupBody ${slot}`, followupBody(slot)]);
for (const intent of replyIntents) {
  builderBodies.push([`replyDraftBody ${intent}`, replyDraftBody(intent)]);
  builderBodies.push([`replyDraftBodyEs ${intent}`, replyDraftBodyEs(intent)]);
}
for (const [name, body] of builderBodies) {
  const report = runPreflight({ body, subject: "Preppy Services" });
  check(preflightPassed(report), `${name} passes preflight with no hard blocks`);
}

const askedStorefront = [60, 75, 100, 125, 160, 200, 115, 240];
const storefrontSources = new Map<number, string[]>();
function noteStorefront(amount: number | null, source: string) {
  if (amount == null || !Number.isFinite(amount)) return;
  const list = storefrontSources.get(amount) ?? [];
  if (!list.includes(source)) list.push(source);
  storefrontSources.set(amount, list);
}
function dollarsIn(text: string): number[] {
  const found: number[] = [];
  for (const match of text.matchAll(/\$\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?/g)) {
    const whole = Number((match[1] ?? "").replace(/,/g, ""));
    const fraction = match[2] ? match[2].slice(1) : "";
    if (!Number.isInteger(whole) || (fraction !== "" && Number(fraction) !== 0)) continue;
    found.push(whole);
  }
  return found;
}
for (const tier of STOREFRONT_TIER_LIST) {
  noteStorefront(tier.monthly, `STOREFRONT_TIER_LIST ${tier.id} monthly`);
  if (tier.priceLabel) {
    for (const amount of dollarsIn(tier.priceLabel)) noteStorefront(amount, `STOREFRONT_TIER_LIST ${tier.id} priceLabel`);
  }
}
for (const amount of dollarsIn(STOREFRONT_DESCRIPTION)) noteStorefront(amount, "STOREFRONT_DESCRIPTION");
for (const amount of dollarsIn(STOREFRONT_PLAN_FACTS)) noteStorefront(amount, "STOREFRONT_PLAN_FACTS");
for (const amount of dollarsIn(STOREFRONT_COPY_ES.planFacts)) noteStorefront(amount, "STOREFRONT_COPY_ES.planFacts");

function otherPriceSource(amount: number): string | null {
  for (const [building, entry] of Object.entries(pricing)) {
    for (const [line, regular] of Object.entries(entry.lines)) {
      if (regular === amount) return `pricing line ${building} ${line}`;
      if (firstServicePrice(regular) === amount) return `firstServicePrice of pricing line ${building} ${line}`;
      const interior = lineInteriorQuote(entry, line, regular, false);
      const introInterior = lineInteriorQuote(entry, line, regular, true);
      if (interior === amount) return `lineInteriorQuote regular ${building} ${line}`;
      if (introInterior === amount) return `lineInteriorQuote intro ${building} ${line}`;
      if (regular + interior === amount) return `line plus interior ${building} ${line}`;
      if (firstServicePrice(regular) + introInterior === amount) return `intro line plus intro interior ${building} ${line}`;
    }
    for (const band of entry.floorBands ?? []) {
      if (band.regular === amount) return `floor band ${building}`;
      if (firstServicePrice(band.regular) === amount) return `firstServicePrice of floor band ${building}`;
    }
    for (const [code, regular] of Object.entries(entry.unitOverrides ?? {})) {
      if (regular === amount) return `unit override ${building} ${code}`;
    }
    if (entry.penthouseDefault?.regular === amount) return `penthouse default ${building}`;
    if (entry.penthouseDefault && firstServicePrice(entry.penthouseDefault.regular) === amount) {
      return `firstServicePrice of penthouse default ${building}`;
    }
    for (const [line, interior] of Object.entries(entry.interiorOverrides ?? {})) {
      if (interior === amount) return `interior override ${building} ${line}`;
      if (firstServicePrice(interior) === amount) return `firstServicePrice of interior override ${building} ${line}`;
    }
  }
  for (const balcony of [150, 250, 365, 550, 850, 851]) {
    const interior = interiorTier(balcony);
    if (interior === amount) return `interiorTier(${balcony})`;
    if (firstServicePrice(interior) === amount) return `firstServicePrice(interiorTier(${balcony}))`;
  }
  return null;
}

for (const amount of askedStorefront) {
  const fromStorefront = storefrontSources.get(amount) ?? [];
  if (fromStorefront.length > 0) {
    check(isPublishedPrice(amount), `$${amount} is produced by storefront copy and is allowed`);
  }
  const where = fromStorefront.length > 0 ? fromStorefront.join("; ") : otherPriceSource(amount);
  console.log(`published $${amount}: ${isPublishedPrice(amount) ? "yes" : "no"} from ${where ?? "not produced by storefront copy or the price tables"}`);
}

const store = createMemoryStore();
const badReport = draft("See https://evil.example.");
const failedStatus = outboxStatusForPreflight("ready_for_joe", badReport);
check(failedStatus === "preflight_failed", "a blocked draft does not stay ready_for_joe");
const failedRow = await store.insertOutbox(
  {
    channel: "gmail",
    recipient: "bea@example.com",
    sender: "info@preppyservices.com",
    subject: "Preppy Services",
    body: "See https://evil.example. Call or text 305-414-0305.",
    status: failedStatus,
    preflight_report_json: badReport,
    created_by: "preflight-test",
    kind: "yes",
    dedupe_key: "blocked-url",
  },
  nowIso
);
check(failedRow !== "duplicate" && failedRow !== "blocked" && failedRow.status === "preflight_failed", "a blocked draft is stored as preflight_failed");
const refusedQueue = await store.insertOutbox(
  {
    channel: "gmail",
    recipient: "bea@example.com",
    sender: "info@preppyservices.com",
    subject: "Preppy Services",
    body: "See https://evil.example. Call or text 305-414-0305.",
    status: "ready_for_joe",
    preflight_report_json: badReport,
    created_by: "preflight-test",
    kind: "yes",
    dedupe_key: "blocked-url-queue",
  },
  nowIso
);
check(refusedQueue === "blocked", "the store refuses to queue a blocked draft for Joe");

const flaggedReport = draft("A refund is not offered.");
const flaggedRow = await store.insertOutbox(
  {
    channel: "gmail",
    recipient: "bea@example.com",
    sender: "info@preppyservices.com",
    subject: "Preppy Services",
    body: "A refund is not offered. Call or text 305-414-0305.",
    status: "ready_for_joe",
    preflight_report_json: flaggedReport,
    created_by: "preflight-test",
    kind: "yes",
    dedupe_key: "flag-refund",
  },
  nowIso
);
check(flaggedRow !== "duplicate" && flaggedRow !== "blocked" && flaggedRow.status === "ready_for_joe", "a risky word still reaches ready_for_joe");

const session = signSession(ownerEnv.OPS_OWNER_SESSION_SECRET, nowMs, "csrf-token-value");
const headers = {
  cookie: `preppy_ops_session=${session}`,
  origin: "https://quote.preppyservices.com",
  host: "quote.preppyservices.com",
  "x-ops-csrf": "csrf-token-value",
  "Content-Type": "application/json",
};
const gmail = { configured: true, async send() { return { id: "should-not-send" }; } };
const queueResponse = await handleOpsQueue(new Request("https://quote.preppyservices.com/api/ops/queue", { headers }), {
  env: ownerEnv,
  store,
  gmail,
  nowMs,
});
const queue = (await queueResponse.json()) as { outbox: Array<{ id: string; preflight: PreflightReport | null }> };
const flagCard = queue.outbox.find((card) => card.id === (flaggedRow !== "duplicate" && flaggedRow !== "blocked" ? flaggedRow.id : ""));
check(flagCard?.preflight?.violations.some((item) => item.code === "risky_word" && item.word === "refund") === true, "the ops card names the risky word");
check(readFileSync(join(root, "app/ops/desk.tsx"), "utf8").includes("Flag:"), "the ops card renders the risky word flag");

const editId = flaggedRow !== "duplicate" && flaggedRow !== "blocked" ? flaggedRow.id : "";
const beforeEdit = store.outbox.get(editId)?.body ?? "";
let sends = 0;
const sendingGmail = { configured: true, async send() { sends += 1; return { id: "sent-1" }; } };
const refused = await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers,
    body: JSON.stringify({
      id: editId,
      action: "approve",
      edited_body: "See https://evil.example for the visit. Call or text 305-414-0305.",
    }),
  }),
  { env: ownerEnv, store, gmail: sendingGmail, nowMs }
);
await flushRsi();
const refusedBody = (await refused.json()) as { message?: string; reason?: string };
check(refused.status === 422 && refusedBody.reason === "preflight", "an edited link is refused at approve time");
check(!!refusedBody.message && refusedBody.message.includes("approved Preppy address"), "the refusal message names the link block");
check(store.outbox.get(editId)?.status === "ready_for_joe" && store.outbox.get(editId)?.body === beforeEdit, "the refused edit is not saved");
const logged = JSON.stringify(store.exceptions.filter((row) => row.category === "rsi_preflight"));
check(logged.includes("url_not_allowed") && !logged.includes("evil.example") && !logged.includes("See https"), "preflight logs the reason code and not the draft body");

const allowedEdit = await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers,
    body: JSON.stringify({
      id: editId,
      action: "approve",
      edited_body: `The visit is $${regular}. Call or text 305-414-0305.`,
    }),
  }),
  { env: ownerEnv, store, gmail: sendingGmail, nowMs }
);
check(allowedEdit.status === 200 && store.outbox.get(editId)?.status === "approved", "an edit with a published price is approved");
check(store.outbox.get(editId)?.body.includes(`$${regular}`) === true, "the approved edit keeps the published price");

const clean = await store.insertOutbox(
  {
    channel: "gmail",
    recipient: "cara@example.com",
    sender: "info@preppyservices.com",
    subject: "Preppy Services",
    body: "Hello. Call or text 305-414-0305.",
    status: "ready_for_joe",
    preflight_report_json: { status: "PASS", violations: [] },
    created_by: "preflight-test",
    kind: "yes",
    dedupe_key: "clean-send",
  },
  nowIso
);
const cleanId = clean !== "duplicate" && clean !== "blocked" ? clean.id : "";
const approved = await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers,
    body: JSON.stringify({ id: cleanId, action: "approve" }),
  }),
  { env: ownerEnv, store, gmail: sendingGmail, nowMs }
);
check(approved.status === 200, "a clean draft still approves");
await store.updateOutbox(cleanId, { body: "The visit is $59. Call or text 305-414-0305." }, "approved");
store.facts.set("ops.sending_enabled", true);
store.facts.set("ops.sending_enabled_at", "2026-12-04T14:00:00.000Z");
const sendRefused = await handleOpsSend(
  new Request("https://quote.preppyservices.com/api/ops/send", {
    method: "POST",
    headers,
    body: JSON.stringify({ id: cleanId }),
  }),
  { env: ownerEnv, store, gmail: sendingGmail, nowMs }
);
await flushRsi();
const sendBody = (await sendRefused.json()) as { message?: string; reason?: string };
check(sendRefused.status === 422 && sendBody.reason === "preflight" && !!sendBody.message?.includes("published Preppy price"), "send checks the body again and refuses an unpublished price");
check(sends === 0 && store.outbox.get(cleanId)?.status === "approved", "a refused send does not leave the mailbox");
const sendLog = JSON.stringify(store.exceptions.filter((row) => row.reason_code === "price_not_in_table"));
check(sendLog.includes("price_not_in_table") && !sendLog.includes("$59"), "the send block logs the reason code only");

const quotedInbound = createMemoryStore();
const inbound = await processInboundGmail(
  quotedInbound,
  {
    mailbox: "info@preppyservices.com",
    messageId: "quote-in-1",
    threadId: "t-quote-in-1",
    labelIds: ["INBOX"],
    from: "Bea <bea@example.com>",
    to: "info@preppyservices.com",
    subject: "Hello",
    body: "yes\n\nOn Monday, Bea wrote:\n> https://evil.example $59 786-555-0100",
    receivedAt: nowIso,
  },
  nowIso
);
const inboundDraft = [...quotedInbound.outbox.values()][0];
check(inbound.action === "draft" && inboundDraft?.status === "ready_for_joe", "a quoted customer message does not block our draft");
check(preflightPassed(inboundDraft?.preflight_report_json as PreflightReport), "the staged draft report passes");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("v7 preflight block tests passed");
