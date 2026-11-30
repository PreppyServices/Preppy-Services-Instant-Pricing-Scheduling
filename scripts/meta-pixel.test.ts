/**
 * Meta pixel stays off unless a numeric id is set. A fake id checks event
 * timing. This file does not contain a real pixel id and does not call Meta.
 */
import {
  META_PIXEL_SCRIPT_SRC,
  emitQuotePixel,
  newPixelEventId,
  type PixelHost,
} from "../lib/metaPixel.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const requested: string[] = [];
const previousFetch = globalThis.fetch;
globalThis.fetch = (async (input: unknown) => {
  requested.push(String(input));
  return new Response("", { status: 599 });
}) as typeof fetch;

type ScriptNode = { async: boolean; src: string; id: string };

class FakeDoc {
  scripts: ScriptNode[] = [];
  head = {
    appendChild: (node: ScriptNode) => {
      this.scripts.push(node);
    },
  };
  createElement(tag: string): ScriptNode {
    if (tag !== "script") throw new Error(`unexpected element ${tag}`);
    return { async: false, src: "", id: "" };
  }
  getElementsByTagName(): Array<{ parentNode: null }> {
    return [];
  }
}

function trackArgs(win: PixelHost): unknown[][] {
  const queue = (win.fbq as { queue?: unknown[][] } | undefined)?.queue ?? [];
  return queue.filter((args) => args[0] === "track");
}

let injected = false;
const blockedDoc = {
  createElement() {
    injected = true;
    throw new Error("script injected");
  },
  getElementsByTagName() {
    return [];
  },
  head: {
    appendChild() {
      injected = true;
      throw new Error("script injected");
    },
  },
};

const offFbq = () => {
  failures.push("unset pixel id called fbq");
};
const offHost: PixelHost = {
  fbq: offFbq,
};

for (const rawId of [undefined, null, "", "   ", "not-a-pixel"]) {
  emitQuotePixel(offHost, rawId, "page_load", null, blockedDoc, "evt-off");
  emitQuotePixel(offHost, rawId, "price_shown", 280, blockedDoc, "evt-off");
  emitQuotePixel(offHost, rawId, "book_sent", null, blockedDoc, "evt-off");
  emitQuotePixel(offHost, rawId, "book_confirmed", 280, blockedDoc, "evt-off");
}

check(injected === false, "unset pixel id injects no script");
check(offHost.fbq === offFbq, "the off path does not replace a pre-existing fbq");
const blankHost: PixelHost = {};
emitQuotePixel(blankHost, "   ", "page_load", null, blockedDoc, "evt-blank");
check(blankHost.fbq === undefined, "a whitespace pixel id creates no fbq");
check(requested.length === 0, "unset pixel id requests no url");

const FAKE_PIXEL_ID = "1";
const doc = new FakeDoc();
const win: PixelHost = {};
emitQuotePixel(win, FAKE_PIXEL_ID, "page_load", null, doc, "evt-page");
emitQuotePixel(win, FAKE_PIXEL_ID, "price_shown", 280, doc, "evt-price");
const afterPrice = trackArgs(win).map((args) => args[1]);
check(afterPrice.join(",") === "PageView,ViewContent", "price view fires PageView and ViewContent");
check(!afterPrice.includes("Lead"), "Lead does not fire on price view");
check(!afterPrice.includes("Schedule"), "Schedule does not fire on price view");
check(!afterPrice.includes("Purchase"), "Purchase is not a quote event");

emitQuotePixel(win, FAKE_PIXEL_ID, "book_sent", 280, doc, "evt-lead");
emitQuotePixel(win, FAKE_PIXEL_ID, "book_confirmed", 260, doc, "evt-schedule");

const tracks = trackArgs(win);
check(
  tracks.map((args) => args[1]).join(",") === "PageView,ViewContent,Lead,Schedule",
  "events fire in page, price, lead, schedule order"
);
check(doc.scripts.length === 1, "the pixel script is injected once");
check(doc.scripts[0]?.src === META_PIXEL_SCRIPT_SRC, "the pixel script src is the Meta library");
check(doc.scripts[0]?.async === true, "the pixel script is async");
check(
  doc.scripts.every((script) => !script.src.includes("facebook.com/tr")),
  "the page does not request the Meta tracking url itself"
);
check(requested.length === 0, "the pixel helper does not fetch a Meta url");

const page = tracks[0];
const price = tracks[1];
const lead = tracks[2];
const schedule = tracks[3];
check(JSON.stringify(page?.[2]) === "{}", "PageView has no value");
check(
  JSON.stringify(price?.[2]) === JSON.stringify({ value: 280, currency: "USD" }),
  "ViewContent sends the quoted amount"
);
check(JSON.stringify(lead?.[2]) === "{}", "Lead has no value");
check(
  JSON.stringify(schedule?.[2]) === JSON.stringify({ value: 260, currency: "USD" }),
  "Schedule sends the booked amount in USD"
);
const eventIds = tracks.map((args) => (args[3] as { eventID?: string } | undefined)?.eventID);
check(eventIds.join(",") === "evt-page,evt-price,evt-lead,evt-schedule", "each event keeps its event id");
check(new Set(eventIds).size === 4, "event ids are unique");

const firstId = newPixelEventId();
const secondId = newPixelEventId();
check(firstId !== secondId, "generated event ids differ");
check(firstId.length > 0 && secondId.length > 0, "generated event ids are not blank");

const unbooted: PixelHost = {};
const unbootedDoc = new FakeDoc();
emitQuotePixel(unbooted, FAKE_PIXEL_ID, "price_shown", 280, unbootedDoc, "evt-late");
check(unbooted.fbq === undefined, "a price view does not boot the pixel by itself");
check(unbootedDoc.scripts.length === 0, "a price view does not inject the pixel script");

emitQuotePixel(win, FAKE_PIXEL_ID, "page_load", null, doc, "evt-page-2");
check(doc.scripts.length === 1, "a second page load does not inject another script");

globalThis.fetch = previousFetch;

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("meta pixel guard passed");
