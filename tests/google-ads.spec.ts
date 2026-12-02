import { expect, test, type Page } from "@playwright/test";
import { etDateString, etParts, etWallTimeToUtc, isBookableSlot } from "../lib/slotRules";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const GCLID = "GCL.test_id-2";
const UTM = {
  utm_source: "google",
  utm_medium: "cpc",
  utm_campaign: "balcony",
  utm_content: "gran",
  utm_term: "glass",
} as const;

function openingFixture(nowMs: number): { start: string; label: string } | null {
  for (let day = 2; day < 16; day += 1) {
    const ymd = etDateString(nowMs + day * 24 * 60 * 60 * 1000);
    if (!ymd) continue;
    const utc = etWallTimeToUtc(ymd, 8, 0);
    if (utc == null) continue;
    const start = new Date(utc).toISOString();
    if (!isBookableSlot(start, nowMs)) continue;
    const parts = etParts(utc);
    if (!parts) continue;
    const label = `${parts.weekday} ${MONTHS[parts.month - 1]} ${parts.day}, 8:00 AM`;
    return { start, label };
  }
  return null;
}

function jsonp(callback: string | null, payload: unknown): string {
  return `${callback || "cb"}(${JSON.stringify(payload)});`;
}

async function conversionPayloads(page: Page): Promise<Array<Record<string, unknown>>> {
  const layer = await page.evaluate(() => {
    const rows = (window as unknown as { dataLayer?: unknown[] }).dataLayer ?? [];
    return rows.map((entry) => {
      const row = entry as { 0?: unknown; 1?: unknown; 2?: unknown };
      return [row[0], row[1], row[2] ?? null];
    });
  });
  return layer
    .filter((row) => row[0] === "event" && row[1] === "conversion")
    .map((row) => (row[2] && typeof row[2] === "object" ? (row[2] as Record<string, unknown>) : {}));
}

test("gtag loads and a confirmed booking sends the conversion with gclid and utm", async ({ page }) => {
  const label = "Wed Dec 2, 8:00 AM";
  const next = openingFixture(Date.now());
  expect(next).toBeTruthy();
  const books: string[] = [];
  const gtagSrcs: string[] = [];

  page.on("request", (req) => {
    const url = req.url();
    if (url.includes("googletagmanager.com/gtag/js")) gtagSrcs.push(url);
  });
  await page.route("https://www.googletagmanager.com/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: "/* google ads stub */",
    });
  });
  await page.route("**/api/availability/busy", async (route) => {
    await route.fulfill({ status: 204, body: "" });
  });
  await page.route("**/api/booking/jobber", async (route) => {
    await route.fulfill({
      status: 202,
      contentType: "application/json",
      body: JSON.stringify({ synced: false, reason: "disabled" }),
    });
  });
  await page.route(/script\.google\.com/, async (route) => {
    const url = new URL(route.request().url());
    const mode = url.searchParams.get("mode");
    const callback = url.searchParams.get("callback");
    if (mode === "availability" && next) {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: jsonp(callback, {
          ok: true,
          slots: [{ start: next.start, label, afterHours: false }],
        }),
      });
      return;
    }
    if (mode === "book") {
      books.push(url.toString());
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: jsonp(callback, { ok: true, bookingId: "mock-booking", label }),
      });
      return;
    }
    await route.abort();
  });

  const landing = new URLSearchParams({
    b: "Gran Paraiso",
    line: "02",
    unit: "3202",
    name: "Alex",
    gclid: GCLID,
    ...UTM,
  });
  await page.goto(`/quote?${landing.toString()}`);

  const landed = new URL(page.url());
  expect(landed.pathname).toBe("/");
  expect(landed.searchParams.get("gclid")).toBe(GCLID);
  for (const [key, value] of Object.entries(UTM)) {
    expect(landed.searchParams.get(key)).toBe(value);
  }

  await expect
    .poll(async () => page.content())
    .toContain("https://www.googletagmanager.com/gtag/js?id=AW-18609839100");
  const html = await page.content();
  expect(html).toContain("AW-18609839100");
  expect(html).toContain("gtag('config', 'AW-18609839100')");
  await expect.poll(() => gtagSrcs.some((src) => src.includes("id=AW-18609839100"))).toBeTruthy();

  await expect(page.locator("[data-charged-price]")).toHaveAttribute("data-charged-price", "210");
  expect(await conversionPayloads(page)).toEqual([]);

  const slot = page.locator("[data-open-slots] button", { hasText: "8:00 AM" }).first();
  await expect(slot).toBeVisible();
  await slot.click();
  const panel = page.locator("[data-booking-form]");
  await expect(panel).toBeVisible();
  await panel.getByPlaceholder("Phone").fill("3055550199");
  await panel.getByPlaceholder("Email").fill("alex@example.com");
  const unit = panel.getByPlaceholder("Full unit / apt number");
  if ((await unit.count()) > 0 && (await unit.inputValue()) === "") await unit.fill("3202");
  const reserve = panel.getByRole("button", { name: "Confirm & Reserve" });
  await panel.getByRole("checkbox", { name: "I'll notify my building before the visit." }).check();
  await expect(reserve).toBeEnabled();
  await reserve.click();

  await expect(page.locator("[data-booking-receipt]")).toContainText("$210");
  await expect.poll(() => books.length).toBe(1);
  const booked = new URL(books[0] || "http://invalid.local/");
  expect(booked.searchParams.get("mode")).toBe("book");
  expect(booked.searchParams.get("gclid")).toBe(GCLID);
  for (const [key, value] of Object.entries(UTM)) {
    expect(booked.searchParams.get(key)).toBe(value);
  }

  await expect.poll(async () => (await conversionPayloads(page)).length).toBe(1);
  const conversion = (await conversionPayloads(page))[0];
  expect(conversion).toEqual({
    send_to: "AW-18609839100/mY1kCPfE_cMdEPy37qlF",
    value: 210,
    currency: "USD",
    transaction_id: "mock-booking",
  });
  await expect(page.getByText("You're booked")).toBeVisible();
  expect(await conversionPayloads(page)).toHaveLength(1);
});
