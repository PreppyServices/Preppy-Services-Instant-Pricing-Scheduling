/**
 * Batch-link UTM capture. Values are kept for the tab and placed on the
 * residential booking request. Names, emails, and phones are not stored as
 * UTM values.
 */
import {
  UTM_DURABLE_KEY,
  UTM_DURABLE_MS,
  UTM_KEYS,
  UTM_STORAGE_KEY,
  applyUtmToParams,
  buildResidentialBookQuery,
  captureLandingUtm,
  readUtmSearch,
  sanitizeUtmValue,
  utmSafeForRecord,
  type UtmStorage,
} from "../lib/batchUtm.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const GRAN_PARAISO =
  "https://quote.preppyservices.com/?utm_source=quo_sms&utm_medium=sms&utm_campaign=newsletter_2026_11&utm_content=gran_paraiso&building=Gran%20Paraiso";

const NO_BUILDING =
  "https://quote.preppyservices.com/?utm_source=quo_sms&utm_medium=sms&utm_campaign=newsletter_2026_11&utm_content=no_building_d1";

class MemoryStorage implements UtmStorage {
  values = new Map<string, string>();
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
}

check(sanitizeUtmValue("  quo_sms  ") === "quo_sms", "trim a batch source");
check(sanitizeUtmValue("newsletter_2026_11") === "newsletter_2026_11", "keep the campaign");
check(sanitizeUtmValue("gran_paraiso") === "gran_paraiso", "keep the content slug");
check(sanitizeUtmValue("no_building_d1") === "no_building_d1", "keep the no-building batch");
check(sanitizeUtmValue("resident@example.com") === null, "drop an email");
check(sanitizeUtmValue("305-555-0199") === null, "drop a phone number");
check(sanitizeUtmValue("+1 (305) 555-0199") === null, "drop a formatted phone");
check(sanitizeUtmValue("   ") === null, "drop blank");
check(sanitizeUtmValue(null) === null, "drop null");
check(sanitizeUtmValue("a".repeat(120)) === "a".repeat(80), "limit length to 80");
check(sanitizeUtmValue("quo\u0000sms") === "quosms", "strip control characters");
check(sanitizeUtmValue("gran<script>") === "granscript", "strip markup");
check(sanitizeUtmValue("1000_museum") === "1000_museum", "keep a short numeric slug");

const gran = readUtmSearch(new URL(GRAN_PARAISO).search);
check(gran.utm_source === "quo_sms", "gran source");
check(gran.utm_medium === "sms", "gran medium");
check(gran.utm_campaign === "newsletter_2026_11", "gran campaign");
check(gran.utm_content === "gran_paraiso", "gran content");
check(gran.utm_term === undefined, "gran has no term");
check(!("building" in gran), "building param is not a utm field");

const noBuilding = readUtmSearch(new URL(NO_BUILDING).search);
check(noBuilding.utm_content === "no_building_d1", "no-building batch content");

const mixedCase = readUtmSearch("?UTM_SOURCE=quo_sms&utm_term=balcony%20glass");
check(mixedCase.utm_source === "quo_sms", "utm keys are case insensitive");
check(mixedCase.utm_term === "balcony glass", "term keeps an internal space");

const dirty = readUtmSearch(
  "?utm_source=person@example.com&utm_medium=sms&utm_content=3055550199&utm_campaign=newsletter_2026_11"
);
check(dirty.utm_source === undefined, "email source is omitted");
check(dirty.utm_content === undefined, "phone content is omitted");
check(dirty.utm_medium === "sms", "a clean sibling value is kept");
check(dirty.utm_campaign === "newsletter_2026_11", "campaign survives dirty siblings");

const storage = new MemoryStorage();
const landed = captureLandingUtm(new URL(GRAN_PARAISO).search, storage);
check(landed.utm_content === "gran_paraiso", "landing capture returns the batch");
check(storage.getItem(UTM_STORAGE_KEY)?.includes("gran_paraiso") === true, "session stores the batch");

const afterSwitch = captureLandingUtm("", storage);
check(afterSwitch.utm_content === "gran_paraiso", "empty url keeps the session batch");
check(afterSwitch.utm_campaign === "newsletter_2026_11", "empty url keeps the campaign");

const nextBatch = captureLandingUtm(new URL(NO_BUILDING).search, storage);
check(nextBatch.utm_content === "no_building_d1", "a new landing replaces the session batch");
check(!JSON.parse(storage.getItem(UTM_STORAGE_KEY) || "{}").name, "session json has no name");

const named = utmSafeForRecord(
  { utm_source: "quo_sms", utm_content: "Alex", utm_term: "alex@example.com" },
  ["Alex", "alex@example.com", "3055550199"]
);
check(named.utm_source === "quo_sms", "safe record keeps the source");
check(named.utm_content === undefined, "safe record drops a value equal to the name");
check(named.utm_term === undefined, "safe record drops a value equal to the email");

const plain = buildResidentialBookQuery({
  start: "2026-11-12T15:00:00.000Z",
  building: "Gran Paraiso",
  name: "Alex",
  email: "alex@example.com",
  phone: "3055550199",
  unitLine: "04",
  unit: "3204",
  total: 280,
  glassIntro: true,
  note: "gate",
  serviceType: "glass",
  leadId: "A1042",
  utm: {},
});
check(plain.get("mode") === "book", "mode stays book");
check(plain.get("type") === "residential", "type stays residential");
check(plain.get("business") === "Gran Paraiso", "business stays the building");
check(plain.get("lead") === "A1042", "lead is unchanged when present");
check(
  plain.get("service") ===
    "Balcony glass cleaning · Gran Paraiso · line 04 · Unit 3204 · $280 first service · Notes: gate",
  "service text is unchanged without a batch"
);
check(plain.get("plan") === plain.get("service"), "plan matches service");
check(plain.get("address") === "Gran Paraiso · Unit 3204", "address stays building and unit");
for (const key of UTM_KEYS) {
  check(!plain.has(key), `no ${key} when the visit has no batch`);
}

const booked = buildResidentialBookQuery({
  start: "2026-11-12T15:00:00.000Z",
  building: "Missoni Baia",
  name: "Alex",
  email: "alex@example.com",
  phone: "3055550199",
  unitLine: "02",
  unit: "1202",
  total: 260,
  glassIntro: false,
  note: "",
  serviceType: "glass",
  leadId: null,
  utm: gran,
});
check(booked.get("utm_source") === "quo_sms", "book request sends source");
check(booked.get("utm_medium") === "sms", "book request sends medium");
check(booked.get("utm_campaign") === "newsletter_2026_11", "book request sends campaign");
check(booked.get("utm_content") === "gran_paraiso", "book request sends the batch");
check(!booked.has("utm_term"), "absent term is omitted");
check(!booked.has("lead"), "absent lead stays absent");
check(booked.get("business") === "Missoni Baia", "building switch does not change the batch params");
const service = booked.get("service") || "";
check(
  service.startsWith("Balcony glass cleaning · Missoni Baia · line 02 · Unit 1202 · $260 · "),
  "price and building stay in front of the batch note"
);
check(service.includes("utm_source quo_sms"), "service note includes source");
check(service.includes("utm_medium sms"), "service note includes medium");
check(service.includes("utm_campaign newsletter_2026_11"), "service note includes campaign");
check(service.includes("utm_content gran_paraiso"), "service note includes the batch");
check(!service.includes("@"), "service note has no email");
check(!service.includes("3055550199"), "service note has no phone");
check(!service.includes("—"), "service note has no em dash");
check(!service.includes(" - "), "service note has no spaced hyphen");
check(booked.get("plan") === service, "plan carries the same batch note");

const identity = buildResidentialBookQuery({
  start: "2026-11-12T15:00:00.000Z",
  building: "Paraiso Bay",
  name: "Alex",
  email: "alex@example.com",
  phone: "3055550199",
  unitLine: "",
  unit: "10",
  total: null,
  glassIntro: false,
  note: "",
  serviceType: "glass",
  leadId: null,
  utm: { utm_source: "quo_sms", utm_content: "Alex", utm_campaign: "newsletter_2026_11" },
});
check(identity.get("utm_content") == null, "name is not sent as the batch");
check(identity.get("utm_source") === "quo_sms", "source still sends when content matched a name");
check(!(identity.get("service") || "").includes("utm_content"), "name is not written into the service note");
check((identity.get("service") || "").includes("utm_campaign newsletter_2026_11"), "campaign still reaches the note");

const calendar = new URLSearchParams();
applyUtmToParams(calendar, noBuilding);
check(calendar.get("utm_content") === "no_building_d1", "calendar link can carry the batch");
check(!calendar.has("utm_term"), "calendar link omits an empty term");

check(sanitizeUtmValue("IwAR.test_id-9") === "IwAR.test_id-9", "click id keeps dot underscore and hyphen");
check(sanitizeUtmValue("abc123456789") === "abc123456789", "nine digits stay");
check(sanitizeUtmValue("abc1234567890") === null, "ten digits are dropped");
check(sanitizeUtmValue("B".repeat(90)) === "B".repeat(80), "click id length stays at 80");

const clickSearch = readUtmSearch("?FBCLID=IwAR.test_id-9&gclid=GCL.test_id-2&utm_source=meta");
check(clickSearch.fbclid === "IwAR.test_id-9", "fbclid is case insensitive");
check(clickSearch.gclid === "GCL.test_id-2", "gclid is captured");
check(clickSearch.utm_source === "meta", "utm source stays beside the click ids");

const phoneClick = readUtmSearch("?fbclid=3055550199&gclid=resident@example.com&utm_medium=cpc");
check(phoneClick.fbclid === undefined, "a phone shaped click id is dropped");
check(phoneClick.gclid === undefined, "an email shaped click id is dropped");
check(phoneClick.utm_medium === "cpc", "a clean sibling still lands");

const clickNamed = utmSafeForRecord(
  { utm_source: "meta", fbclid: "Alex", gclid: "GCL.test_id-2" },
  ["Alex", "alex@example.com", "3055550199"]
);
check(clickNamed.fbclid === undefined, "fbclid equal to the resident name is dropped");
check(clickNamed.gclid === "GCL.test_id-2", "a different click id is kept");
check(clickNamed.utm_source === "meta", "source stays when a click id matched a name");

const t0 = 1_700_000_000_000;
const sessionClick = new MemoryStorage();
const durableClick = new MemoryStorage();
const landedClick = captureLandingUtm(
  "?utm_source=meta&utm_medium=cpc&fbclid=IwAR.test_id-9&gclid=GCL.test_id-2",
  sessionClick,
  durableClick,
  t0
);
check(landedClick.fbclid === "IwAR.test_id-9", "landing capture returns fbclid");
check(landedClick.gclid === "GCL.test_id-2", "landing capture returns gclid");
const sessionJson = JSON.parse(sessionClick.getItem(UTM_STORAGE_KEY) || "{}") as Record<string, unknown>;
check(sessionJson.fbclid === "IwAR.test_id-9", "session stores fbclid");
check(sessionJson.gclid === "GCL.test_id-2", "session stores gclid");
check(!("name" in sessionJson) && !("email" in sessionJson) && !("phone" in sessionJson), "session json has no identity");
check(!("capturedAt" in sessionJson), "session batch has no capturedAt");
const durableJson = JSON.parse(durableClick.getItem(UTM_DURABLE_KEY) || "{}") as Record<string, unknown>;
check(durableJson.capturedAt === t0, "durable batch records capturedAt");
check(durableJson.fbclid === "IwAR.test_id-9", "durable batch stores fbclid");
check(durableJson.utm_source === "meta", "durable batch stores the source");
check(
  !("name" in durableJson) && !("email" in durableJson) && !("phone" in durableJson),
  "durable batch stores no identity"
);

const sameTab = captureLandingUtm("", sessionClick, durableClick, t0 + 60_000);
check(sameTab.fbclid === "IwAR.test_id-9", "an empty url in the same tab keeps fbclid");
check(sameTab.utm_medium === "cpc", "an empty url in the same tab keeps the medium");

const restored = captureLandingUtm("", new MemoryStorage(), durableClick, t0 + 60_000);
check(restored.fbclid === "IwAR.test_id-9", "a new tab restores fbclid within 14 days");
check(restored.gclid === "GCL.test_id-2", "a new tab restores gclid within 14 days");
check(restored.utm_source === "meta", "a new tab restores the source");

const atEdge = captureLandingUtm("", new MemoryStorage(), durableClick, t0 + UTM_DURABLE_MS);
check(atEdge.utm_source === "meta", "a batch at exactly 14 days is still used");
check(atEdge.fbclid === "IwAR.test_id-9", "fbclid is still used at exactly 14 days");

const expired = captureLandingUtm("", new MemoryStorage(), durableClick, t0 + UTM_DURABLE_MS + 1000);
check(expired.utm_source === undefined, "a batch at 14 days plus one second is dropped");
check(expired.fbclid === undefined, "an expired batch does not restore fbclid");
check(expired.gclid === undefined, "an expired batch does not restore gclid");
check(durableClick.getItem(UTM_DURABLE_KEY) == null, "an expired batch is removed");

const replaceSession = new MemoryStorage();
const replaceDurable = new MemoryStorage();
captureLandingUtm("?utm_source=quo_sms&fbclid=IwAR.test_id-9", replaceSession, replaceDurable, t0);
const replaced = captureLandingUtm("?gclid=GCL.test_id-2", replaceSession, replaceDurable, t0 + 5000);
check(replaced.gclid === "GCL.test_id-2", "a new landing click id replaces the batch");
check(replaced.fbclid === undefined, "a replaced batch drops the previous click id");
check(replaced.utm_source === undefined, "a replaced batch drops the previous source");
const replacedJson = JSON.parse(replaceDurable.getItem(UTM_DURABLE_KEY) || "{}") as Record<string, unknown>;
check(replacedJson.capturedAt === t0 + 5000, "a new landing refreshes capturedAt");
check(replacedJson.gclid === "GCL.test_id-2", "durable store keeps the new click id");
check(replacedJson.fbclid === undefined, "durable store drops the old click id");
const replacedSession = JSON.parse(replaceSession.getItem(UTM_STORAGE_KEY) || "{}") as Record<string, unknown>;
check(replacedSession.gclid === "GCL.test_id-2", "session store keeps the new click id");
check(replacedSession.utm_source === undefined, "session store drops the old source");

const dirtyDurable = new MemoryStorage();
dirtyDurable.setItem(
  UTM_DURABLE_KEY,
  JSON.stringify({
    utm_source: "meta",
    fbclid: "IwAR.test_id-9",
    phone: "3055550199",
    email: "resident@example.com",
    name: "Alex",
    capturedAt: t0,
  })
);
const cleaned = captureLandingUtm("", new MemoryStorage(), dirtyDurable, t0 + 1000);
check(cleaned.utm_source === "meta", "durable restore keeps the source");
check(cleaned.fbclid === "IwAR.test_id-9", "durable restore keeps fbclid");
check(!("phone" in cleaned), "durable restore has no phone");
check(!("email" in cleaned), "durable restore has no email");
check(!("name" in cleaned), "durable restore has no name");

const undated = new MemoryStorage();
undated.setItem(UTM_DURABLE_KEY, JSON.stringify({ utm_source: "quo_sms", fbclid: "IwAR.test_id-9" }));
const undatedRead = captureLandingUtm("", new MemoryStorage(), undated, t0);
check(undatedRead.utm_source === undefined, "a durable batch without capturedAt is dropped");
check(undated.getItem(UTM_DURABLE_KEY) == null, "an undated durable batch is removed");

const blocked: UtmStorage = {
  getItem() {
    throw new Error("blocked");
  },
  setItem() {
    throw new Error("blocked");
  },
  removeItem() {
    throw new Error("blocked");
  },
};
let blockedThrew = false;
let blockedResult: ReturnType<typeof captureLandingUtm> = {};
try {
  blockedResult = captureLandingUtm(new URL(GRAN_PARAISO).search, blocked, blocked, t0);
} catch {
  blockedThrew = true;
}
check(blockedThrew === false, "blocked storage does not throw");
check(blockedResult.utm_content === "gran_paraiso", "blocked storage still returns the landing batch");
let blockedEmpty: ReturnType<typeof captureLandingUtm> = { utm_source: "leftover" };
try {
  blockedEmpty = captureLandingUtm("", blocked, blocked, t0);
} catch {
  blockedThrew = true;
}
check(blockedThrew === false, "blocked storage with an empty url does not throw");
check(blockedEmpty.utm_source === undefined, "blocked storage with an empty url returns an empty batch");

const withClick = buildResidentialBookQuery({
  start: "2026-11-12T15:00:00.000Z",
  building: "Missoni Baia",
  name: "Alex",
  email: "alex@example.com",
  phone: "3055550199",
  unitLine: "02",
  unit: "1202",
  total: 260,
  glassIntro: false,
  note: "",
  serviceType: "glass",
  leadId: "A1042",
  utm: { ...gran, fbclid: "IwAR.test_id-9", gclid: "GCL.test_id-2" },
});
check(withClick.get("fbclid") === "IwAR.test_id-9", "book request sends fbclid");
check(withClick.get("gclid") === "GCL.test_id-2", "book request sends gclid");
check(withClick.get("utm_content") === "gran_paraiso", "book request still sends the batch");
check(withClick.get("lead") === "A1042", "lead stays on a click id booking");
const clickService = withClick.get("service") || "";
check(clickService.includes("fbclid IwAR.test_id-9"), "service note includes fbclid");
check(clickService.includes("gclid GCL.test_id-2"), "service note includes gclid");
check(withClick.get("plan") === clickService, "plan carries the click ids");
check(!clickService.includes("3055550199"), "click id service note has no phone");
check(!clickService.includes("@"), "click id service note has no email");

const restoredBook = buildResidentialBookQuery({
  start: "2026-11-12T15:00:00.000Z",
  building: "Gran Paraiso",
  name: "Alex",
  email: "alex@example.com",
  phone: "3055550199",
  unitLine: "04",
  unit: "3204",
  total: 280,
  glassIntro: false,
  note: "",
  serviceType: "glass",
  leadId: null,
  utm: cleaned,
});
check(restoredBook.get("fbclid") === "IwAR.test_id-9", "a restored 14 day batch is sent on the book request");
check((restoredBook.get("service") || "").includes("fbclid IwAR.test_id-9"), "a restored 14 day batch is on the service line");
check((restoredBook.get("plan") || "").includes("utm_source meta"), "a restored 14 day batch is on the plan line");

const calendarClick = new URLSearchParams();
applyUtmToParams(calendarClick, { ...noBuilding, fbclid: "IwAR.test_id-9", gclid: "GCL.test_id-2" });
check(calendarClick.get("fbclid") === "IwAR.test_id-9", "calendar link can carry fbclid");
check(calendarClick.get("gclid") === "GCL.test_id-2", "calendar link can carry gclid");
check(calendarClick.get("utm_content") === "no_building_d1", "calendar link still carries the batch");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("batch utm guard passed");
