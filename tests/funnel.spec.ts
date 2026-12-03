import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { pricing } from "../data/buildings";
import { etDateString, etParts, etWallTimeToUtc, isBookableSlot } from "../lib/slotRules";

const granLine = pricing["Gran Paraiso"].lines["01"];
const shots = "/opt/cursor/artifacts";

const bookings = new WeakMap<Page, string[]>();

test.beforeAll(() => {
  mkdirSync(shots, { recursive: true });
});

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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

async function mockAvailability(page: Page) {
  const nowMs = Date.now();
  const next = openingFixture(nowMs);
  await page.route(
    (url) => url.searchParams.get("mode") === "availability",
    async (route) => {
      const cb = new URL(route.request().url()).searchParams.get("callback") || "cb";
      const slots = next ? [{ start: next.start, label: next.label, afterHours: false }] : [];
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: `${cb}(${JSON.stringify({ ok: true, slots })});`,
      });
    }
  );
}

test.beforeEach(async ({ page }) => {
  const hits: string[] = [];
  bookings.set(page, hits);
  page.on("request", (req) => {
    const url = req.url();
    if (url.includes("mode=book") || url.includes("/api/booking/jobber")) hits.push(url);
  });
  await mockAvailability(page);
});

test.afterEach(async ({ page }) => {
  expect(bookings.get(page) ?? [], "a test issued a booking request").toEqual([]);
});

test("organic / has an empty search and no 1000 Museum price", async ({ page }) => {
  await page.goto("/");
  const search = page.locator("[data-residence-search]");
  await expect(search).toBeVisible();
  await expect(search).toHaveAttribute("placeholder", "Search your building.");
  await expect(search).toHaveValue("");
  await expect(page.locator("[data-locked-building]")).toHaveCount(0);
  await expect(page.locator("[data-charged-price]")).toHaveCount(0);
  await expect(page.locator("#unit-price")).not.toContainText("1000 Museum");
  await search.focus();
  await expect(page.getByRole("button", { name: "1000 Museum" })).toHaveCount(0);

  const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
  expect(canonical).toBe("https://quote.preppyservices.com/");
  const robots = await page.request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  const robotsText = await robots.text();
  expect(robotsText).toContain("Allow: /");
  expect(robotsText).toContain("Sitemap: https://quote.preppyservices.com/sitemap.xml");
  expect(robotsText.toLowerCase()).not.toContain("<html");
  await page.screenshot({ path: `${shots}/funnel-organic.png`, fullPage: true });
});

test("?b=gran-paraiso&line=01 shows that building price, not 1000 Museum", async ({ page }) => {
  const events: string[] = [];
  const statuses: number[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().includes("/api/events")) {
      events.push(req.postData() || "");
    }
  });
  page.on("response", (res) => {
    if (res.request().method() === "POST" && res.url().includes("/api/events")) {
      statuses.push(res.status());
    }
  });

  await page.goto("/?b=gran-paraiso&line=01");
  await expect(page.locator("[data-locked-building]")).toHaveText("Gran Paraiso");
  await expect(page.locator("[data-charged-price]")).toHaveAttribute("data-charged-price", String(granLine));
  await expect(page.locator("#unit-price")).not.toContainText("1000 Museum");
  await expect(page.locator("[data-open-slots]")).toBeVisible();
  await expect.poll(() => events.some((body) => body.includes("quote_start"))).toBeTruthy();
  const start = events.find((body) => body.includes("quote_start")) || "";
  expect(start).toContain("Gran Paraiso");
  expect(start).not.toContain("@");
  expect(start.toLowerCase()).not.toContain("phone");
  await expect.poll(() => statuses.includes(204)).toBeTruthy();

  await expect(page.getByPlaceholder("Your name")).toHaveCount(0);
  await page.locator("[data-open-slots] button").first().click();
  const panel = page.locator("[data-confirm-panel]");
  await expect(panel.locator("[data-confirm-price]")).toBeVisible();
  const priceBox = await panel.locator("[data-confirm-price]").boundingBox();
  const name = panel.getByPlaceholder("Your name");
  const phone = panel.getByPlaceholder("Phone");
  const email = panel.getByPlaceholder("Email");
  await expect(name).toBeVisible();
  await expect(phone).toBeVisible();
  await expect(email).toBeVisible();
  const nameBox = await name.boundingBox();
  const phoneBox = await phone.boundingBox();
  const emailBox = await email.boundingBox();
  expect(priceBox && nameBox && phoneBox && emailBox).toBeTruthy();
  expect((priceBox?.y ?? 1) < (nameBox?.y ?? 0)).toBeTruthy();
  expect((priceBox?.y ?? 1) < (phoneBox?.y ?? 0)).toBeTruthy();
  expect((priceBox?.y ?? 1) < (emailBox?.y ?? 0)).toBeTruthy();
  await page.screenshot({ path: `${shots}/funnel-gran-paraiso.png`, fullPage: true });
});

test("marketing ?building=gran-paraiso keeps the slug and the price", async ({ page }) => {
  await page.goto("/?building=gran-paraiso&line=01&source=web&campaign=building-page");
  await expect(page.locator("[data-locked-building]")).toHaveText("Gran Paraiso");
  await expect(page.locator("[data-charged-price]")).toHaveAttribute("data-charged-price", String(granLine));
  await expect(page.locator("#unit-price")).not.toContainText("1000 Museum");
});

test("empty or unknown ?b= keeps the empty search", async ({ page }) => {
  await page.goto("/?b=");
  await expect(page.locator("[data-residence-search]")).toHaveValue("");
  await expect(page.locator("[data-locked-building]")).toHaveCount(0);
  await expect(page.locator("[data-charged-price]")).toHaveCount(0);
  await expect(page.locator("#unit-price")).not.toContainText("1000 Museum");

  await page.goto("/?b=not-a-tower");
  await expect(page.locator("[data-residence-search]")).toHaveValue("");
  await expect(page.locator("[data-landing-mode]")).toHaveAttribute("data-landing-mode", "landing");
  await expect(page.locator("[data-charged-price]")).toHaveCount(0);
  await expect(page.locator("#unit-price")).not.toContainText("1000 Museum");
  await expect(page.locator("[data-fallback-quote-form]")).toBeVisible();
  await expect(page.locator("[data-fallback-property]")).toHaveValue("not-a-tower");
  await expect(page.getByText("Building not verified yet")).toHaveCount(0);
  await expect(page.getByText("Building not found")).toHaveCount(0);
  await page.screenshot({ path: `${shots}/funnel-unknown-building.png`, fullPage: true });
});

test("a typed unit maps the line and the price stays above contact fields", async ({ page }) => {
  await page.goto("/");
  const search = page.locator("[data-residence-search]");
  await search.fill("Gran Paraiso");
  await page.getByRole("button", { name: "Gran Paraiso", exact: true }).click();
  await expect(search).toHaveValue("Gran Paraiso");
  await expect(page.getByPlaceholder("Your name")).toHaveCount(0);
  await page.locator("[data-unit-entry]").fill("3201");
  await expect(page.locator("[data-charged-price]")).toHaveAttribute("data-charged-price", String(granLine));
  await expect(page.locator("[data-quote-line]")).toHaveAttribute("data-quote-line", "01");
  await expect(page.locator("#unit-price")).not.toContainText("1000 Museum");
  await expect(page.getByPlaceholder("Your name")).toHaveCount(0);
  await expect(page.getByPlaceholder("Phone")).toHaveCount(0);
  await expect(page.getByPlaceholder("Email")).toHaveCount(0);

  await expect(page.locator("[data-open-slots]")).toBeVisible();
  await page.locator("[data-open-slots] button").first().click();
  const panel = page.locator("[data-confirm-panel]");
  await expect(panel).toBeVisible();
  const priceBox = await panel.locator("[data-confirm-price]").boundingBox();
  const name = panel.getByPlaceholder("Your name");
  const phone = panel.getByPlaceholder("Phone");
  const email = panel.getByPlaceholder("Email");
  await expect(name).toBeVisible();
  await expect(phone).toBeVisible();
  await expect(email).toBeVisible();
  const nameBox = await name.boundingBox();
  const phoneBox = await phone.boundingBox();
  const emailBox = await email.boundingBox();
  expect(priceBox && nameBox && phoneBox && emailBox).toBeTruthy();
  expect((priceBox?.y ?? 0) < (nameBox?.y ?? 0)).toBeTruthy();
  expect((priceBox?.y ?? 0) < (phoneBox?.y ?? 0)).toBeTruthy();
  expect((priceBox?.y ?? 0) < (emailBox?.y ?? 0)).toBeTruthy();

  await expect(panel.getByPlaceholder("Full unit / apt number")).toHaveCount(0);
  await name.fill("Joe");
  await phone.fill("3055550199");
  await email.fill("resident@example.com");
  const reserve = panel.getByRole("button", { name: "Confirm & Reserve" });
  await expect(reserve).toBeDisabled();
  await panel.getByRole("checkbox", { name: "I'll notify my building before the visit." }).check();
  await expect(reserve).toBeEnabled();
  await page.screenshot({ path: `${shots}/funnel-confirm.png`, fullPage: true });
});

test("a deep link asks only for the contact fields it does not already have", async ({ page }) => {
  await page.goto("/?b=gran-paraiso&line=01&unit=3201&name=Joe");
  await expect(page.locator("[data-charged-price]")).toBeVisible();
  await expect(page.getByPlaceholder("Your name")).toHaveCount(0);
  await page.locator("[data-open-slots] button").first().click();
  const panel = page.locator("[data-confirm-panel]");
  await expect(panel.locator("[data-confirm-price]")).toBeVisible();
  await expect(panel.getByPlaceholder("Your name")).toHaveCount(0);
  await expect(panel.getByPlaceholder("Full unit / apt number")).toHaveCount(0);
  await expect(panel.getByPlaceholder("Phone")).toBeVisible();
  await expect(panel.getByPlaceholder("Email")).toBeVisible();
  const priceBox = await panel.locator("[data-confirm-price]").boundingBox();
  const phoneBox = await panel.getByPlaceholder("Phone").boundingBox();
  expect(priceBox && phoneBox && priceBox.y < phoneBox.y).toBeTruthy();
  await panel.getByPlaceholder("Phone").fill("3055550199");
  await panel.getByPlaceholder("Email").fill("resident@example.com");
  const reserve = panel.getByRole("button", { name: "Confirm & Reserve" });
  await expect(reserve).toBeDisabled();
  await panel.getByRole("checkbox", { name: "I'll notify my building before the visit." }).check();
  await expect(reserve).toBeEnabled();
});

test("building access checkbox still blocks confirm when unchecked", async ({ page }) => {
  await page.goto("/?b=gran-paraiso&line=01");
  await expect(page.locator("[data-open-slots]")).toBeVisible();
  await page.locator("[data-open-slots] button").first().click();
  const panel = page.locator("[data-confirm-panel]");
  const box = panel.getByRole("checkbox", { name: /notify my building before the visit/i });
  await expect(box).toBeVisible();
  await expect(panel).toHaveAttribute("data-booking-form", "true");
  await expect(panel).toHaveAttribute("data-confirm-panel", "true");
  await panel.getByPlaceholder("Your name").fill("Joe");
  await panel.getByPlaceholder("Phone").fill("3055550199");
  await panel.getByPlaceholder("Email").fill("resident@example.com");
  await panel.getByPlaceholder("Full unit / apt number").fill("3201");
  const reserve = panel.getByRole("button", { name: "Confirm & Reserve" });
  await expect(reserve).toBeDisabled();
  await box.check();
  await expect(reserve).toBeEnabled();
});
