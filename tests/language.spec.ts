import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { pricing } from "../data/buildings";
import { etDateString, etParts, etWallTimeToUtc, isBookableSlot } from "../lib/slotRules";

const shots = "/opt/cursor/artifacts";
const granLine = String(pricing["Gran Paraiso"].lines["01"]);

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

async function mockScheduler(page: Page) {
  const next = openingFixture(Date.now());
  expect(next).toBeTruthy();
  await page.route(/script\.google\.com/, async (route) => {
    const url = new URL(route.request().url());
    const mode = url.searchParams.get("mode");
    const callback = url.searchParams.get("callback") || "cb";
    if (mode === "availability" && next) {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: `${callback}(${JSON.stringify({
          ok: true,
          slots: [{ start: next.start, label: next.label, afterHours: false }],
        })});`,
      });
      return;
    }
    if (mode === "book" && next) {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: `${callback}(${JSON.stringify({ ok: true, bookingId: "mock-booking", label: next.label })});`,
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
}

test("server HTML includes the EN | ES header on the quote and storefront pages", async ({ page }) => {
  const home = await page.request.get("/");
  const homeHtml = await home.text();
  expect(homeHtml).toContain('data-lang-toggle');
  expect(homeHtml).toContain(">EN<");
  expect(homeHtml).toContain(">ES<");
  expect(homeHtml).toContain('aria-pressed="true"');
  expect(homeHtml).toContain('aria-pressed="false"');

  const storefront = await page.request.get("/storefront?lang=es");
  const storefrontHtml = await storefront.text();
  expect(storefrontHtml).toContain('data-lang-toggle');
  expect(storefrontHtml).toContain('lang="es"');
  expect(storefrontHtml).toContain(">EN<");
  expect(storefrontHtml).toContain(">ES<");
});

test("/quote keeps the query string on a 307", async ({ page }) => {
  const response = await page.request.get("/quote?lang=es&b=Gran%20Paraiso&line=01", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  const location = response.headers().location || "";
  const dest = new URL(location, "http://127.0.0.1:3456");
  expect(dest.pathname).toBe("/");
  expect(dest.searchParams.get("lang")).toBe("es");
  expect(dest.searchParams.get("b")).toBe("Gran Paraiso");
  expect(dest.searchParams.get("line")).toBe("01");
});

test("the header toggle is a 44px control at the top in English and Spanish", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const english = page.getByRole("button", { name: "EN", exact: true });
  const spanish = page.getByRole("button", { name: "ES", exact: true });
  await expect(english).toBeVisible();
  await expect(spanish).toBeVisible();
  await expect(english).toHaveAttribute("aria-pressed", "true");
  await expect(spanish).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("[data-lang-toggle]")).toContainText("|");
  const box = await spanish.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.y).toBeLessThan(20);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(box!.width).toBeGreaterThanOrEqual(44);
  await expect(page.locator("[data-residence-search]")).toHaveAttribute("placeholder", "Search your building.");
  await page.screenshot({ path: `${shots}/lang-en-mobile-home.png` });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: `${shots}/lang-en-desktop-home.png` });

  await page.setViewportSize({ width: 390, height: 844 });
  await spanish.click();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(spanish).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-residence-search]")).toHaveAttribute("placeholder", "Busque su edificio.");
  const stored = await page.evaluate(() => window.localStorage.getItem("preppy.lang"));
  expect(stored).toBe("es");
  await page.screenshot({ path: `${shots}/lang-es-mobile-home.png` });
  await page.goto("/storefront");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.locator("[data-storefront-headline]")).toHaveText(
    "Plan de mantenimiento de vidrio de storefront"
  );
});

test("Spanish keeps the same balcony price through slot pick and confirmation", async ({ page }) => {
  await mockScheduler(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?b=gran-paraiso&line=01");
  await expect(page.locator("[data-charged-price]")).toHaveAttribute("data-charged-price", granLine);
  const englishPrice = await page.locator("[data-charged-price]").getAttribute("data-charged-price");

  await page.goto("/?lang=es&b=gran-paraiso&line=01");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.locator("[data-charged-price]")).toHaveAttribute("data-charged-price", englishPrice || "");
  await expect(page.locator("[data-charged-price]")).toContainText(`$${granLine}`);
  await expect(page.getByText("Horarios libres")).toBeVisible();
  await page.screenshot({ path: `${shots}/lang-es-mobile-quote.png` });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: `${shots}/lang-es-desktop-quote.png` });
  await page.setViewportSize({ width: 390, height: 844 });

  await page.locator("[data-open-slots] button", { hasText: "8:00 AM" }).first().click();
  const panel = page.locator("[data-confirm-panel]");
  await expect(panel).toBeVisible();
  await expect(panel.locator("[data-confirm-price]")).toContainText(`$${granLine}`);
  await panel.getByPlaceholder("Su nombre").fill("Joe");
  await panel.getByPlaceholder("Teléfono").fill("3055550199");
  await panel.getByPlaceholder("Correo").fill("resident@example.com");
  const unit = panel.getByPlaceholder("Unidad / número de apto");
  if ((await unit.count()) > 0 && (await unit.inputValue()) === "") await unit.fill("3201");
  const reserve = panel.getByRole("button", { name: "Confirmar y Reservar" });
  await expect(reserve).toBeDisabled();
  await panel.getByRole("checkbox", { name: "Avisaré a mi edificio antes de la visita." }).check();
  await expect(reserve).toBeEnabled();
  await reserve.click();

  const card = page.locator("[data-building-access-card]");
  await expect(card).toBeVisible();
  await expect(card).toContainText("Acceso al edificio, hágalo ahora");
  await expect(card).toContainText("Las llegadas son a las 9 AM o más tarde.");
  await expect(card).toContainText("elevador de servicio");
  await expect(card).toContainText("Joe Lanigan");
  await expect(card).toContainText("305-414-0305");
  const receipt = page.locator("[data-booking-receipt]");
  await expect(receipt).toContainText(`$${granLine}`);
  await expect(receipt).toContainText("Para cambios, llame al 305-414-0305.");
  await expect(receipt).toContainText("Detallado exterior");
  await receipt.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/lang-es-mobile-confirm.png` });
});

test("storefront Spanish keeps the plan, the visit mix, and the same prices", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/storefront");
  await expect(page.locator("[data-storefront-headline]")).toHaveText("Storefront Glass Maintenance Plan");
  await expect(page.locator("[data-storefront-callout]")).toHaveText(
    "4 visits a month, 3 exterior only and 1 inside and out"
  );
  await expect(page.locator("[data-storefront-price]").nth(0)).toContainText("$240");
  await page.screenshot({ path: `${shots}/lang-en-mobile-storefront.png` });

  await page.goto("/storefront?lang=es");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.locator("[data-storefront-headline]")).toHaveText(
    "Plan de mantenimiento de vidrio de storefront"
  );
  await expect(page.locator("[data-storefront-callout]")).toHaveText(
    "4 visitas al mes, 3 solo exteriores y 1 por dentro y por fuera"
  );
  const prices = page.locator("[data-storefront-price]");
  await expect(prices.nth(0)).toContainText("$240");
  await expect(prices.nth(1)).toContainText("$360");
  await expect(prices.nth(2)).toContainText("$400");
  await expect(prices.nth(3)).toContainText("$600");
  await expect(page.locator("[data-storefront-facts]")).toContainText(
    "Los storefronts mini son $240 al mes cerca de una cuenta Preppy existente, o $360 al mes más lejos."
  );
  await expect(page.locator("[data-storefront-facts]")).not.toContainText(/12 ft|22 ft|45 ft|200 metro/i);
  await expect(page.getByText("Cerca de una cuenta Preppy existente", { exact: true })).toBeVisible();
  await expect(page.getByText("Storefront mediano")).toBeVisible();
  await page.locator("#storefront-booking button[type='submit']").click();
  await expect(page.getByText("Elija el tamaño del storefront.")).toBeVisible();
  await expect(page.getByText("Elija un horario de la mañana.")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${shots}/lang-es-mobile-storefront.png` });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${shots}/lang-es-desktop-storefront.png` });

  await page.getByRole("button", { name: "EN", exact: true }).click();
  await expect(page.locator("[data-storefront-headline]")).toHaveText("Storefront Glass Maintenance Plan");
  await page.goto("/?lang=es");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.locator("[data-residence-search]")).toHaveAttribute("placeholder", "Busque su edificio.");
});

test("public pages have no footage or 200 meter wording", async ({ page }) => {
  const forbidden = /12 ft|22 ft|45 ft|200 meter/i;
  for (const path of ["/", "/storefront", "/storefront?lang=es", "/llms.txt"]) {
    const response = await page.request.get(path);
    expect(response.ok(), path).toBeTruthy();
    expect(await response.text(), path).not.toMatch(forbidden);
  }
});
