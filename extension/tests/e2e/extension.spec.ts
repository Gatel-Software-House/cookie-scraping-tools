import { test, expect, chromium } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pathToExtension = path.resolve(__dirname, "../../dist");

test.describe("Cookie Export/Import Extension E2E", () => {
  let browserContext: any;

  test.beforeEach(async () => {
    // Launch Chromium with the unpacked extension loaded
    browserContext = await chromium.launchPersistentContext("", {
      headless: false,
      args: [
        `--disable-extensions-except=${pathToExtension}`,
        `--load-extension=${pathToExtension}`,
      ],
    });
  });

  test.afterEach(async () => {
    await browserContext.close();
  });

  test("should load extension and open manager page", async () => {
    // Get extension ID from service worker or background page
    let [background] = browserContext.serviceWorkers();
    if (!background) {
      background = await browserContext.waitForEvent("serviceworker");
    }

    const extensionId = background.url().split("/")[2];
    expect(extensionId).toBeTruthy();

    // Navigate to Manager page
    const page = await browserContext.newPage();
    await page.goto(`chrome-extension://${extensionId}/src/manager/index.html`);

    // Verify title and steps
    await expect(page).toHaveTitle("Cookie Import Manager");
    await expect(page.locator("h1")).toContainText("Cookie Import Manager");
    await expect(page.locator("#step-upload")).toBeVisible();
    await expect(page.locator("#dropzone")).toBeVisible();
  });

  test("should open popup and display UI elements", async () => {
    let [background] = browserContext.serviceWorkers();
    if (!background) {
      background = await browserContext.waitForEvent("serviceworker");
    }
    const extensionId = background.url().split("/")[2];

    const popupPage = await browserContext.newPage();
    await popupPage.goto(`chrome-extension://${extensionId}/src/popup/index.html`);

    await expect(popupPage.locator("h1")).toContainText("Cookie Manager");
    await expect(popupPage.locator("#export-btn")).toBeVisible();
    await expect(popupPage.locator("#import-btn")).toBeVisible();
  });
});
