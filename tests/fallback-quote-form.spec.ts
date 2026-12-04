import { expect, test } from "@playwright/test";
import { showFallbackHolidayNote } from "../lib/fallbackQuoteCopy";

const PHONE = "305-414-0305";
const SITE = "quote.preppyservices.com";

test("an unlisted building search shows the fallback quote form", async ({ page }) => {
  await page.goto("/");
  await page.locator("[data-residence-search]").fill("ZZZ Unlisted Tower");
  await expect(page.locator("[data-fallback-quote-form]")).toBeVisible();
  await expect(page.locator("[data-fallback-property]")).toHaveValue("ZZZ Unlisted Tower");
  await expect(page.getByText("Building not found")).toHaveCount(0);
  await expect(page.getByText("Building not verified yet")).toHaveCount(0);
});

test("the custom quote trigger keeps a selected building", async ({ page }) => {
  await page.goto("/");
  const search = page.locator("[data-residence-search]");
  await search.fill("Gran Paraiso");
  await page.getByRole("button", { name: "Gran Paraiso", exact: true }).click();
  await page.locator("[data-fallback-quote-trigger]").click();
  await expect(page.locator("[data-fallback-quote-form]")).toBeVisible();
  await expect(page.locator("[data-fallback-property]")).toHaveValue("Gran Paraiso");
  await expect(page.getByText("Building not found")).toHaveCount(0);
});

test("submitting the fallback form saves the lead before confirming", async ({ page }) => {
  await page.goto("/");
  await page.locator("[data-residence-search]").fill("ZZZ Save First Tower");
  const form = page.locator("[data-fallback-quote-form]");
  await expect(form).toBeVisible();
  await form.getByRole("button", { name: "Balcony glass", exact: true }).click();
  await form.getByRole("button", { name: "Once", exact: true }).click();
  await form.locator("[data-fallback-contact]").fill("3055550144");
  const lead = page.waitForRequest(
    (req) => req.method() === "POST" && req.url().endsWith("/api/quote-request")
  );
  await form.locator("[data-fallback-submit]").click();
  const request = await lead;
  const body = request.postDataJSON() as {
    service_type?: string;
    property_name_or_address?: string;
    lead_id?: string;
  };
  expect(body.service_type).toBe("Balcony glass");
  expect(body.property_name_or_address).toBe("ZZZ Save First Tower");
  expect(body.lead_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  const confirmation = page.locator("[data-fallback-confirmation]");
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toContainText(PHONE);
  await expect(confirmation).toContainText(SITE);
  if (showFallbackHolidayNote(Date.now())) {
    await expect(confirmation).toContainText("January 2");
  } else {
    await expect(confirmation).not.toContainText("January 2");
  }
  await expect(confirmation).not.toContainText("\u2014");
  await expect(confirmation).not.toContainText("\u2013");
});

test("a later visit keeps the first quote lead source", async ({ page }) => {
  await page.goto("/?utm_source=google&utm_medium=cpc&utm_campaign=balcony&utm_content=gran&utm_term=glass&gclid=GCL.test_id&fbclid=IwAR.test_id");
  await expect(page.locator("[data-residence-search]")).toBeVisible();
  await page.goto("/?utm_source=newsletter&utm_campaign=later");
  await page.locator("[data-residence-search]").fill("ZZZ Later Tower");
  const form = page.locator("[data-fallback-quote-form]");
  await expect(form).toBeVisible();
  await form.getByRole("button", { name: "Balcony glass", exact: true }).click();
  await form.getByRole("button", { name: "Once", exact: true }).click();
  await form.locator("[data-fallback-contact]").fill("3055550145");
  const lead = page.waitForRequest(
    (req) => req.method() === "POST" && req.url().endsWith("/api/quote-request")
  );
  await form.locator("[data-fallback-submit]").click();
  const request = await lead;
  const body = request.postDataJSON() as {
    lead_id?: string;
    utm_source?: string;
    utm_campaign?: string;
    gclid?: string;
    utm?: { utm_source?: string; utm_campaign?: string; fbclid?: string };
  };
  expect(body.lead_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  expect(body.utm_source).toBe("google");
  expect(body.utm_campaign).toBe("balcony");
  expect(body.gclid).toBe("GCL.test_id");
  expect(body.utm?.utm_source).toBe("google");
  expect(body.utm?.fbclid).toBe("IwAR.test_id");
  expect(JSON.stringify(body)).not.toContain("newsletter");
  await expect(page.locator("[data-fallback-confirmation]")).toBeVisible();
});

test("a failed photo upload leaves the saved confirmation in place", async ({ page }) => {
  let releaseUpload = () => {};
  const gate = new Promise<void>((resolve) => {
    releaseUpload = resolve;
  });
  await page.route("**/api/quote-request/upload-url", async (route) => {
    await gate;
    await route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ ok: false }),
    });
  });

  await page.goto("/");
  await page.locator("[data-residence-search]").fill("ZZZ Photo Tower");
  const form = page.locator("[data-fallback-quote-form]");
  await expect(form).toBeVisible();
  await form.getByRole("button", { name: "Interior glass only", exact: true }).click();
  await form.getByRole("button", { name: "Monthly", exact: true }).click();
  await form.locator("[data-fallback-contact]").fill("resident@example.com");
  await form.locator("[data-fallback-photos]").setInputFiles({
    name: "balcony.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64"
    ),
  });

  const lead = page.waitForRequest(
    (req) => req.method() === "POST" && req.url().endsWith("/api/quote-request")
  );
  const upload = page.waitForRequest(
    (req) => req.method() === "POST" && req.url().endsWith("/api/quote-request/upload-url")
  );
  await form.locator("[data-fallback-submit]").click();
  const leadRequest = await lead;
  expect(leadRequest.postDataJSON()).toMatchObject({
    service_type: "Interior glass only",
    property_name_or_address: "ZZZ Photo Tower",
  });
  const confirmation = page.locator("[data-fallback-confirmation]");
  try {
    await expect(confirmation).toBeVisible();
    await upload;
  } finally {
    releaseUpload();
  }
  await expect(confirmation).toContainText(PHONE);
  await expect(confirmation).toContainText(SITE);
  if (showFallbackHolidayNote(Date.now())) {
    await expect(confirmation).toContainText("January 2");
  } else {
    await expect(confirmation).not.toContainText("January 2");
  }
  await expect(page.locator("[data-fallback-photo-note]")).toContainText(PHONE);
  await expect(confirmation).toBeVisible();
});
