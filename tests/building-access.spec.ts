import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { etDateString, etParts, etWallTimeToUtc, isBookableSlot } from "../lib/slotRules";

const shots = "/opt/cursor/artifacts";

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

function jsonp(callback: string | null, payload: unknown): string {
  return `${callback || "cb"}(${JSON.stringify(payload)});`;
}

async function mockScheduler(page: Page, label: string) {
  const books: string[] = [];
  const jobber: string[] = [];
  const next = openingFixture(Date.now());
  expect(next).toBeTruthy();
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
  await page.route("**/api/booking/jobber", async (route) => {
    jobber.push(route.request().postData() || "");
    await route.fulfill({
      status: 202,
      contentType: "application/json",
      body: JSON.stringify({ synced: false, reason: "disabled" }),
    });
  });
  return { books, jobber, label };
}

async function openConfirm(page: Page, path: string) {
  await page.goto(path);
  const slot = page.locator("[data-open-slots] button", { hasText: "8:00 AM" }).first();
  await expect(slot).toBeVisible();
  await slot.click();
  const panel = page.locator("[data-booking-form]");
  await expect(panel).toBeVisible();
  const name = panel.getByPlaceholder("Your name");
  if ((await name.count()) > 0) await name.fill("Alex");
  await panel.getByPlaceholder("Phone").fill("3055550199");
  await panel.getByPlaceholder("Email").fill("alex@example.com");
  const unit = panel.getByPlaceholder("Full unit / apt number");
  if ((await unit.count()) > 0 && (await unit.inputValue()) === "") await unit.fill("3204");
}

test.beforeAll(() => {
  mkdirSync(shots, { recursive: true });
});

test.beforeEach(async ({ page }) => {
  const share = process.env.PREVIEW_SHARE_URL?.trim();
  if (!share) return;
  await page.goto(share, { waitUntil: "domcontentloaded" });
});

test("checkbox blocks booking, then the access card uses a known building email", async ({ page }) => {
  const label = "Wed Dec 2, 8:00 AM";
  const mocked = await mockScheduler(page, label);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await openConfirm(page, "/?b=Gran%20Paraiso&line=01&unit=3204&name=Alex");

  const reserve = page.getByRole("button", { name: "Confirm & Reserve" });
  const notify = page.getByRole("checkbox", { name: "I'll notify my building before the visit." });
  await expect(reserve).toBeDisabled();
  await expect(notify).not.toBeChecked();
  await notify.scrollIntoViewIfNeeded();
  await page.locator("[data-booking-form]").screenshot({
    path: `${shots}/building-access-checkbox.png`,
  });

  await notify.check();
  await expect(reserve).toBeEnabled();
  await reserve.click();

  const card = page.locator("[data-building-access-card]");
  await expect(card).toBeVisible();
  await expect(card).toContainText("Building access, please do this now");
  await expect(card).toContainText(
    "Email building management or the front desk before the visit to clear Preppy Services and technician Joe Lanigan for the booked date and time."
  );
  const rules = page.locator("[data-building-access-rules]");
  const arrival = "Arrivals are 9 AM or later.";
  const clearance =
    "We send Joe's ID anytime your building asks for it. Clearing him ahead of time lets him go straight to receiving and the service elevator.";
  await expect(rules).toContainText(arrival);
  await expect(rules).toContainText(clearance);
  const ruleText = await rules.innerText();
  expect(ruleText).not.toMatch(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212-]/);
  const message = page.locator("[data-building-access-message]");
  await expect(message).toContainText("Gran Paraiso");
  await expect(message).toContainText("unit 3204");
  await expect(message).toContainText("Wed Dec 2");
  await expect(message).toContainText("8:00 AM");
  await expect(message).toContainText("Joe Lanigan");
  await expect(message).toContainText("305-414-0305");
  await expect(message).toContainText("Thank you, Alex");
  await expect(message).toContainText("unit 3204");
  await expect(page.getByText("Wed Dec 2, 8:00 AM", { exact: true })).toBeVisible();

  const receipt = page.locator("[data-booking-receipt]");
  await expect(receipt).toContainText("Exterior detailing");
  await expect(receipt).toContainText("$210");
  await expect(receipt).toContainText("For changes, call 305-414-0305.");
  const receiptText = await receipt.innerText();
  expect(receiptText).not.toContain("Wed Dec 2");
  expect(receiptText).not.toContain("3204");
  expect(receiptText.replaceAll("305-414-0305", "")).not.toMatch(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212-]/);

  const mailto = page.locator("[data-building-access-mailto]");
  await expect(mailto).toHaveAttribute(
    "href",
    /^mailto:manager@granparaiso\.com\?subject=/
  );
  const href = await mailto.getAttribute("href");
  expect(href).toBeTruthy();
  const params = new URLSearchParams((href ?? "").slice((href ?? "").indexOf("?") + 1));
  expect(params.get("subject")).toBe("Vendor access: Preppy Services, Unit 3204, Wed Dec 2");
  expect(params.get("body")).toContain("Gran Paraiso");
  expect(params.get("body")).toContain("Joe Lanigan");
  expect(href).toContain("%20");
  expect(href).not.toContain("+");
  await page.setViewportSize({ width: 390, height: 1800 });
  await page.locator("div.fixed.inset-0 div.max-w-sm").screenshot({
    path: `${shots}/building-access-card.png`,
  });

  await page.getByRole("button", { name: "Copy message" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("unit 3204");
  expect(copied).toContain("Thank you, Alex");

  await page.evaluate(() => {
    const clipboard = navigator.clipboard as { writeText: (value: string) => Promise<void> };
    clipboard.writeText = () => Promise.reject(new Error("denied"));
  });
  await page.getByRole("button", { name: "Copied" }).click();
  await expect
    .poll(async () => page.evaluate(() => window.getSelection()?.toString() ?? ""))
    .toContain("Joe Lanigan");

  expect(mocked.books.length).toBe(1);
  expect(mocked.books[0]).not.toContain("buildingNotifyAck");
  expect(mocked.jobber.length).toBe(1);
  const posted = JSON.parse(mocked.jobber[0]) as { buildingNotifyAck?: boolean };
  expect(posted.buildingNotifyAck).toBe(true);
});

test("a building without a management email shows the message and no mailto", async ({ page }) => {
  const label = "Wed Dec 2, 8:00 AM";
  await mockScheduler(page, label);
  await openConfirm(page, "/?building=missoni-baia&line=03&unit=1203&name=Alex");
  const reserve = page.getByRole("button", { name: "Confirm & Reserve" });
  await expect(reserve).toBeDisabled();
  await page.getByRole("checkbox", { name: "I'll notify my building before the visit." }).check();
  await reserve.click();
  const card = page.locator("[data-building-access-card]");
  await expect(card).toBeVisible();
  await expect(page.locator("[data-building-access-mailto]")).toHaveCount(0);
  await expect(page.locator("[data-building-access-message]")).toContainText("Missoni Baia");
  await expect(page.locator("[data-building-access-message]")).toContainText("unit 1203");
  await expect(page.getByRole("button", { name: "Copy message" })).toBeVisible();
});
