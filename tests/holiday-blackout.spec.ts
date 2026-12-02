import { expect, test, type Page } from "@playwright/test";
import { etParts, etWallTimeToUtc } from "../lib/slotRules";

const NOW = "2026-12-15T15:00:00.000Z";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const OFFERED = [
  "2026-12-21",
  "2026-12-22",
  "2026-12-24",
  "2026-12-25",
  "2026-12-28",
  "2026-12-31",
  "2027-01-01",
  "2027-01-02",
];
const OPEN = ["2026-12-21", "2027-01-02"];
const CLOSED = OFFERED.filter((ymd) => !OPEN.includes(ymd));

function slotFor(ymd: string): { start: string; label: string; day: string } {
  const utc = etWallTimeToUtc(ymd, 10, 0);
  if (utc == null) throw new Error(`missing wall time for ${ymd}`);
  const parts = etParts(utc);
  if (!parts) throw new Error(`missing clock for ${ymd}`);
  const day = `${parts.weekday} ${MONTHS[parts.month - 1]} ${parts.day}`;
  return {
    start: new Date(utc).toISOString(),
    label: `${day}, 10:00 AM`,
    day,
  };
}

const SLOTS = OFFERED.map(slotFor);

function jsonp(callback: string | null, payload: unknown): string {
  return `${callback || "cb"}(${JSON.stringify(payload)});`;
}

async function mockScheduler(page: Page) {
  const books: string[] = [];
  await page.route("**/api/availability/busy", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, busy: [] }),
    });
  });
  await page.route(/script\.google\.com/, async (route) => {
    const url = new URL(route.request().url());
    const mode = url.searchParams.get("mode");
    const callback = url.searchParams.get("callback");
    if (mode === "availability") {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: jsonp(callback, {
          ok: true,
          slots: SLOTS.map((slot) => ({ start: slot.start, label: slot.label, afterHours: false })),
        }),
      });
      return;
    }
    if (mode === "book") {
      books.push(url.toString());
      const start = url.searchParams.get("start") || "";
      const matched = SLOTS.find((slot) => slot.start === start);
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: jsonp(callback, {
          ok: true,
          bookingId: "mock-booking",
          label: matched?.label || "",
        }),
      });
      return;
    }
    await route.abort();
  });
  await page.route("**/api/booking/jobber", async (route) => {
    await route.fulfill({
      status: 202,
      contentType: "application/json",
      body: JSON.stringify({ synced: false, reason: "disabled" }),
    });
  });
  return books;
}

async function openQuote(page: Page) {
  await page.clock.install({ time: new Date(NOW) });
  const share = process.env.PREVIEW_SHARE_URL?.trim();
  if (share) await page.goto(share, { waitUntil: "domcontentloaded" });
  await page.goto("/?b=Gran%20Paraiso&line=01&unit=3204&name=Alex");
  await expect(page.locator("[data-locked-building]")).toHaveText("Gran Paraiso");
}

function dayButton(root: ReturnType<Page["locator"]>, day: string) {
  return root.getByText(day, { exact: true }).locator("xpath=..").getByRole("button", { name: "10:00 AM" });
}

test("holiday blackout dates cannot be selected and Jan 2 can be booked", async ({ page }) => {
  const books = await mockScheduler(page);
  await openQuote(page);

  const inline = page.locator("[data-open-slots]");
  await expect(inline).toBeVisible();
  for (const ymd of CLOSED) {
    const slot = SLOTS.find((item) => item.start.startsWith(ymd));
    expect(slot).toBeTruthy();
    await expect(inline.getByText(slot?.day || "", { exact: true })).toHaveCount(0);
  }
  for (const ymd of OPEN) {
    const slot = SLOTS.find((item) => item.start.startsWith(ymd));
    expect(slot).toBeTruthy();
    await expect(dayButton(inline, slot?.day || "")).toBeVisible();
  }

  await page.getByRole("button", { name: "Check Availability" }).click();
  const dialog = page.locator("div.fixed.inset-0");
  await expect(dialog.getByText("Choose your appointment")).toBeVisible();
  for (const ymd of CLOSED) {
    const slot = SLOTS.find((item) => item.start.startsWith(ymd));
    await expect(dialog.getByText(slot?.day || "", { exact: true })).toHaveCount(0);
  }

  const jan2 = SLOTS.find((slot) => slot.start.startsWith("2027-01-02"));
  const dec21 = SLOTS.find((slot) => slot.start.startsWith("2026-12-21"));
  expect(jan2 && dec21).toBeTruthy();
  await dayButton(dialog, jan2?.day || "").click();
  const panel = page.locator("[data-booking-form]");
  await expect(panel).toContainText(jan2?.label || "");
  await panel.getByPlaceholder("Phone").fill("3055550199");
  await panel.getByPlaceholder("Email").fill("alex@example.com");
  await page.getByRole("checkbox", { name: "I'll notify my building before the visit." }).check();
  await page.getByRole("button", { name: "Confirm & Reserve" }).click();
  await expect(page.getByText("You're booked")).toBeVisible();
  expect(books).toHaveLength(1);
  expect(books[0]).toContain(encodeURIComponent(jan2?.start || ""));

  await page.clock.setFixedTime(new Date(NOW));
  await page.reload();
  await expect(page.locator("[data-open-slots]")).toBeVisible();
  await dayButton(page.locator("[data-open-slots]"), dec21?.day || "").click();
  const again = page.locator("[data-booking-form]");
  await expect(again).toContainText(dec21?.label || "");
  await again.getByPlaceholder("Phone").fill("3055550199");
  await again.getByPlaceholder("Email").fill("alex@example.com");
  await page.getByRole("checkbox", { name: "I'll notify my building before the visit." }).check();
  await page.getByRole("button", { name: "Confirm & Reserve" }).click();
  await expect(page.getByText("You're booked")).toBeVisible();
  expect(books).toHaveLength(2);
  expect(books[1]).toContain(encodeURIComponent(dec21?.start || ""));
  for (const ymd of CLOSED) {
    expect(books.join("\n")).not.toContain(ymd);
  }
});

test("a feed of only blackout dates shows the existing empty times message", async ({ page }) => {
  await page.route("**/api/availability/busy", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, busy: [] }),
    });
  });
  await page.route(/script\.google\.com/, async (route) => {
    const url = new URL(route.request().url());
    const callback = url.searchParams.get("callback");
    if (url.searchParams.get("mode") !== "availability") {
      await route.abort();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: jsonp(
        callback,
        {
          ok: true,
          slots: CLOSED.map((ymd) => {
            const slot = slotFor(ymd);
            return { start: slot.start, label: slot.label, afterHours: false };
          }),
        }
      ),
    });
  });
  await openQuote(page);
  await expect(page.locator("[data-open-slots]")).toHaveCount(0);
  await page.getByRole("button", { name: "Check Availability" }).click();
  const empty = page.getByText("No open times in the next two weeks. Email us and we'll place you.");
  await expect(empty).toBeVisible();
  const copy = (await empty.innerText()).replaceAll("'", "");
  expect(copy).not.toMatch(/[—–]/);
  for (const ymd of CLOSED) {
    const slot = SLOTS.find((item) => item.start.startsWith(ymd));
    await expect(page.getByText(slot?.day || "", { exact: true })).toHaveCount(0);
  }
});
