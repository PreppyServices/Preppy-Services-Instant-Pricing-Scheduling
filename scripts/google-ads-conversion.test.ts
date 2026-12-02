/**
 * Google Ads booking conversion payload and firing guard.
 * This file does not call Google.
 */
import {
  GOOGLE_ADS_BOOKING_SEND_TO,
  GOOGLE_ADS_CONVERSION_ID,
  GOOGLE_ADS_DEFAULT_BOOKING_VALUE,
  GOOGLE_ADS_GTAG_INIT,
  GOOGLE_ADS_GTAG_SRC,
  buildBookingConversionPayload,
  trackBookingConversion,
  type BookingConversionPayload,
  type GoogleAdsHost,
} from "../lib/googleAds.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const EXPECTED_INIT =
  "window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} window.gtag = window.gtag || gtag; gtag('js', new Date()); gtag('config', 'AW-18609839100');";

check(GOOGLE_ADS_CONVERSION_ID === "AW-18609839100", "conversion id");
check(
  GOOGLE_ADS_BOOKING_SEND_TO === "AW-18609839100/mY1kCPfE_cMdEPy37qlF",
  "booking send_to"
);
check(GOOGLE_ADS_DEFAULT_BOOKING_VALUE === 180, "default booking value is 180");
check(GOOGLE_ADS_GTAG_SRC === "https://www.googletagmanager.com/gtag/js?id=AW-18609839100", "gtag src");
check(GOOGLE_ADS_GTAG_INIT === EXPECTED_INIT, "gtag init reuses dataLayer and gtag");
check(GOOGLE_ADS_GTAG_INIT.includes("gtag('config', 'AW-18609839100')"), "gtag init configs the ads id");

function payload(total: number | string | null | undefined, bookingId?: string | null): BookingConversionPayload {
  return buildBookingConversionPayload({ total, bookingId });
}

function expectValue(total: number | string | null | undefined, value: number, label: string) {
  const built = payload(total, "BK-value");
  check(built.send_to === "AW-18609839100/mY1kCPfE_cMdEPy37qlF", `${label} send_to`);
  check(built.currency === "USD", `${label} currency`);
  check(built.value === value, `${label} value ${built.value} !== ${value}`);
  check(typeof built.value === "number", `${label} value is numeric`);
  check(built.transaction_id === "BK-value", `${label} keeps the booking id`);
}

expectValue(272, 272, "number");
expectValue(272.5, 272.5, "decimal number");
expectValue("$272", 272, "dollar string");
expectValue("272.00", 272, "decimal string");
expectValue("  $272.50 ", 272.5, "padded currency string");
expectValue("$1,272.00", 1272, "currency string with commas");

for (const missing of [undefined, null, "", "   ", "nope", "USD", "$0", "0", "0.00", 0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
  const built = payload(missing as number | string | null | undefined);
  check(built.value === 180, `fallback 180 for ${String(missing)}`);
  check(built.send_to === GOOGLE_ADS_BOOKING_SEND_TO, `fallback keeps send_to for ${String(missing)}`);
  check(built.currency === "USD", `fallback currency for ${String(missing)}`);
  check(!("transaction_id" in built), `no transaction id for ${String(missing)}`);
}

const withId = payload("$272", "  BK-100  ");
check(withId.transaction_id === "BK-100", "transaction id is trimmed");
check(withId.value === 272, "trimmed id still sends the parsed total");

for (const blank of [undefined, null, "", "   "]) {
  const built = payload(210, blank);
  check(!("transaction_id" in built), `blank booking id is omitted (${String(blank)})`);
  check(built.value === 210, `blank booking id still sends the total (${String(blank)})`);
}

type Call = unknown[];

function hostOf(calls: Call[], impl?: (...args: unknown[]) => void): GoogleAdsHost {
  return {
    gtag(...args: unknown[]) {
      calls.push(args);
      if (impl) impl(...args);
    },
  };
}

const sent: Call[] = [];
trackBookingConversion({ total: "$272", bookingId: "BK-1" }, hostOf(sent));
check(sent.length === 1, "a booking fires one conversion");
check(sent[0]?.[0] === "event", "conversion command is event");
check(sent[0]?.[1] === "conversion", "conversion event name");
check(
  JSON.stringify(sent[0]?.[2]) ===
    JSON.stringify({
      send_to: "AW-18609839100/mY1kCPfE_cMdEPy37qlF",
      value: 272,
      currency: "USD",
      transaction_id: "BK-1",
    }),
  "conversion payload"
);

trackBookingConversion({ total: 180, bookingId: "BK-1" }, hostOf(sent));
check(sent.length === 1, "the same transaction id does not fire twice");

trackBookingConversion({ total: 210, bookingId: "BK-2" }, hostOf(sent));
check(sent.length === 2, "a different transaction id still fires");
check((sent[1]?.[2] as BookingConversionPayload).transaction_id === "BK-2", "second payload id");
check((sent[1]?.[2] as BookingConversionPayload).value === 210, "second payload value");

const anon: Call[] = [];
trackBookingConversion({ total: 210 }, hostOf(anon));
trackBookingConversion({ total: 210 }, hostOf(anon));
check(anon.length === 2, "bookings without an id are not collapsed into one global fire");

const blocked: Call[] = [];
trackBookingConversion({ total: 210, bookingId: "BK-throw" }, hostOf(blocked, () => {
  throw new Error("blocked");
}));
trackBookingConversion({ total: 210, bookingId: "BK-throw" }, hostOf(blocked, () => {
  throw new Error("blocked");
}));
check(blocked.length === 1, "a throwing gtag fires once and does not throw");

trackBookingConversion({ total: 210, bookingId: "BK-missing" }, {});
trackBookingConversion({ total: 210, bookingId: "BK-missing" }, { gtag: undefined });
const lateCalls: Call[] = [];
const late: GoogleAdsHost = {};
trackBookingConversion({ total: 200, bookingId: "BK-late" }, late);
late.gtag = (...args: unknown[]) => {
  lateCalls.push(args);
};
trackBookingConversion({ total: 200, bookingId: "BK-late" }, late);
check(lateCalls.length === 1, "a missing gtag does not burn the transaction id");

const throwingHost: GoogleAdsHost = {};
Object.defineProperty(throwingHost, "gtag", {
  get() {
    throw new Error("getter blocked");
  },
});
trackBookingConversion({ total: "$272", bookingId: "BK-getter" }, throwingHost);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("google ads conversion guard passed");
