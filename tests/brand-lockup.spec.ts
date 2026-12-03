import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";

const shots = "/opt/cursor/artifacts";

test.beforeAll(() => {
  mkdirSync(shots, { recursive: true });
});

const ASSETS = [
  "/brand/PREPPY-10-navy-horizontal.svg",
  "/brand/PREPPY-10-navy-horizontal.png",
  "/brand/PREPPY-14-navy-square-icon.svg",
  "/brand/PREPPY-14-navy-square-icon.png",
  "/favicon.ico",
  "/favicon.svg",
  "/apple-touch-icon.png",
  "/brand/icon-32.png",
  "/brand/icon-192.png",
  "/brand/icon-512.png",
  "/manifest.webmanifest",
];

test("brand logo, favicon, and manifest assets return 200", async ({ request }) => {
  for (const path of ASSETS) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["content-type"] || "", path).not.toContain("text/html");
  }
});

test("English and Spanish pages show the lockup on a light header", async ({ page }) => {
  await page.addInitScript(() => {
    const target = window as Window & { __cls?: number };
    target.__cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
        if (!shift.hadRecentInput && shift.value) target.__cls = (target.__cls || 0) + shift.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const headerLogo = page.locator("[data-brand-lockup='header']");
  await expect(headerLogo).toBeVisible();
  await expect(headerLogo).toHaveAttribute("alt", "Preppy Services");
  const loaded = await headerLogo.evaluate((node) => {
    const img = node as HTMLImageElement;
    return img.complete && img.naturalWidth > 0;
  });
  expect(loaded).toBeTruthy();
  const box = await headerLogo.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.width / box!.height).toBeGreaterThan(2.1);
  expect(box!.width / box!.height).toBeLessThan(2.55);
  const headerBg = await page.locator("header").evaluate((node) => getComputedStyle(node).backgroundColor);
  expect(headerBg).toBe("rgb(244, 239, 230)");
  await expect(page.locator("meta[name='theme-color']")).toHaveAttribute("content", "#102542");
  const hero = page.locator("[data-brand-lockup='hero']");
  await expect(hero).toBeVisible();
  await expect
    .poll(async () =>
      hero.evaluate((node) => getComputedStyle(node.parentElement || node).opacity)
    )
    .toBe("1");
  await expect(page.locator("[data-brand-lockup='footer']")).toBeVisible();
  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(mobileOverflow).toBeLessThanOrEqual(1);
  const cls = await page.evaluate(() => (window as Window & { __cls?: number }).__cls || 0);
  expect(cls).toBeLessThanOrEqual(0.1);
  await page.screenshot({ path: `${shots}/brand-lockup-mobile-en.png` });
  await page.locator("[data-brand-lockup='footer']").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/brand-lockup-footer-mobile.png` });

  await page.getByRole("button", { name: "ES", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(headerLogo).toBeVisible();
  await expect(hero).toBeVisible();
  await expect(page.locator("[data-residence-search]")).toHaveAttribute("placeholder", "Busque su edificio.");
  const spanishOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(spanishOverflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: `${shots}/brand-lockup-mobile-es.png` });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?lang=es");
  await expect(page.locator("[data-brand-lockup='header']")).toBeVisible();
  await expect(page.locator("[data-brand-lockup='hero']")).toBeVisible();
  const desktopOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(desktopOverflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: `${shots}/brand-lockup-desktop-es.png` });

  await page.goto("/");
  await page.getByRole("button", { name: "EN", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("[data-residence-search]")).toHaveAttribute("placeholder", "Search your building.");
  const desktopHero = page.locator("[data-brand-lockup='hero']");
  await expect(desktopHero).toBeVisible();
  await expect
    .poll(async () => desktopHero.evaluate((node) => getComputedStyle(node.parentElement || node).opacity))
    .toBe("1");
  await page.screenshot({ path: `${shots}/brand-lockup-desktop-en.png` });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?intro=1");
  const mark = page.locator("[data-brand-mark='icon']");
  await expect(mark).toBeVisible();
  const markLoaded = await mark.evaluate((node) => {
    const img = node as HTMLImageElement;
    return img.complete && img.naturalWidth > 0;
  });
  expect(markLoaded).toBeTruthy();
  const onDark = await mark.evaluate((node) => {
    const banner = node.closest("[data-discount-banner]");
    if (!banner) return "";
    return getComputedStyle(banner).backgroundColor;
  });
  expect(onDark).toBe("rgb(12, 30, 48)");
  await expect(page.locator("[data-discount-banner] [data-brand-lockup]")).toHaveCount(0);
  await page.locator("[data-discount-banner]").screenshot({ path: `${shots}/brand-icon-on-dark-banner.png` });
  await page.screenshot({ path: `${shots}/brand-lockup-intro-mobile.png` });

  await page.goto("/november");
  await expect(page.locator("[data-brand-lockup='header']")).toBeVisible();
  await expect(page.locator("[data-brand-lockup='hero']")).toHaveCount(0);

  await page.goto("/favicon.svg");
  await page.screenshot({ path: `${shots}/brand-favicon.svg.png` });

  await page.goto("/storefront");
  await expect(page.locator("[data-brand-lockup='header']")).toBeVisible();
  const storefrontOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(storefrontOverflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: `${shots}/brand-lockup-storefront-mobile.png` });
});
