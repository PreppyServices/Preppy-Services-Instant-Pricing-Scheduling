import { mkdirSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";

const shots = "/opt/cursor/artifacts";

const EN = [
  "$2M Umbrella, General Liability & Workers' Comp Insured",
  "24 Years Serving Miami Luxury Buildings & Local Museums",
  "Building COIs Ready",
] as const;

const ES = [
  "Cobertura de $2M Umbrella, Responsabilidad Civil y Compensación Laboral",
  "24 Años Sirviendo Edificios de Lujo y Museos Locales en Miami",
  "COIs Listos para Su Edificio",
] as const;

const DASH = /[\u002D\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/;

test.beforeAll(() => {
  mkdirSync(shots, { recursive: true });
});

async function assertStrip(page: Page, lines: readonly string[]) {
  const strip = page.locator("[data-trust-strip]");
  await expect(strip).toBeVisible();
  const items = strip.locator("[data-trust-item]");
  await expect(items).toHaveCount(3);
  for (let index = 0; index < lines.length; index += 1) {
    await expect(items.nth(index)).toHaveText(lines[index]);
    await expect(items.nth(index)).toBeVisible();
  }
  const text = await strip.innerText();
  expect(text, "trust strip contains a hyphen or dash").not.toMatch(DASH);
  for (const line of lines) {
    expect(line).not.toMatch(DASH);
  }
}

async function assertNoHorizontalOverflow(page: Page, viewportWidth: number) {
  const strip = page.locator("[data-trust-strip]");
  const box = await strip.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.x).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewportWidth + 1);

  const items = strip.locator("[data-trust-item]");
  const count = await items.count();
  for (let index = 0; index < count; index += 1) {
    const item = items.nth(index);
    const itemBox = await item.boundingBox();
    expect(itemBox).toBeTruthy();
    expect(itemBox!.x).toBeGreaterThanOrEqual(-1);
    expect(itemBox!.x + itemBox!.width).toBeLessThanOrEqual(viewportWidth + 1);
    const overflow = await item.evaluate((node) => node.scrollWidth - node.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  }

  const pageOverflow = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(pageOverflow).toBeLessThanOrEqual(1);
}

async function assertStripBelowCta(page: Page, strip: Locator) {
  const cta = page.locator("[data-homepage-cta='primary']");
  await expect(cta).toBeVisible();
  const ctaBox = await cta.boundingBox();
  const stripBox = await strip.boundingBox();
  expect(ctaBox).toBeTruthy();
  expect(stripBox).toBeTruthy();
  expect(ctaBox!.y + ctaBox!.height).toBeLessThanOrEqual(stripBox!.y + 1);
}

test("trust strip renders in English and Spanish without dashes or overflow", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await assertStrip(page, EN);
  const strip = page.locator("[data-trust-strip]");
  await assertStripBelowCta(page, strip);
  await assertNoHorizontalOverflow(page, 1280);
  await strip.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/trust-strip-en-desktop.png` });

  await page.setViewportSize({ width: 390, height: 844 });
  await assertStrip(page, EN);
  await assertNoHorizontalOverflow(page, 390);
  await strip.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/trust-strip-en-mobile.png` });

  await page.goto("/?lang=es");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await assertStrip(page, ES);
  await assertNoHorizontalOverflow(page, 390);
  await page.locator("[data-trust-strip]").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/trust-strip-es-mobile.png` });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.getByRole("button", { name: "ES", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await assertStrip(page, ES);
  await assertStripBelowCta(page, page.locator("[data-trust-strip]"));
  await assertNoHorizontalOverflow(page, 1280);
  await page.locator("[data-trust-strip]").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/trust-strip-es-desktop.png` });
});
