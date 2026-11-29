import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { open } from "@vscode/test-web";
import { chromium, expect } from "playwright/test";

const extensionPath = fileURLToPath(new URL("../", import.meta.url));

test("VS Code previews and generates using the existing UI", { timeout: 120000 }, async (t) => {
  const server = await open({
    browserType: "none",
    extensionDevelopmentPath: extensionPath,
    folderPath: path.join(extensionPath, "test/fixture"),
    commit: "ece165ef0878f6e663a4dd0f1ef99fd318f64443",
    testRunnerDataDir: path.join(extensionPath, ".vscode-test-web"),
    coi: true,
  });
  let browser;
  t.after(async () => {
    await browser?.close();
    server.dispose();
  });
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  await page.goto("http://localhost:3000");
  await page.locator(".monaco-workbench").waitFor();
  await page.keyboard.press("F1");
  await page.locator(".quick-input-widget input").fill(">mastro: Preview and Generate Website");
  await page
    .locator(".quick-input-list")
    .getByText("Preview and Generate Website", { exact: false })
    .first()
    .waitFor();
  await page.keyboard.press("Enter");

  const container = await page.locator("iframe.webview").elementHandle();
  const inner = await (await container.contentFrame()).waitForSelector("#active-frame");
  const webview = await inner.contentFrame();
  const content = webview.frameLocator("iframe").locator("body");
  await expect(content).toContainText("Hello from the filesystem bridge!");
  await expect(webview.locator("iframe")).toHaveAttribute("srcdoc", /data:text\/css;base64,/);
  await content.getByRole("link", { name: "Dynamic route" }).click();
  await expect(content).toContainText("Hello Mastro");
  await expect(content.locator("p")).toHaveText("preview");

  const generate = webview.locator("#generateBtn");
  await generate.click();
  await expect(generate).toBeEnabled();
  const generated = await webview.evaluate(async () => {
    const read = (file) => globalThis._fs.readFile("generated/" + file, { encoding: "utf8" });
    return {
      index: await read("index.html"),
      dynamic: await read("hello/Mastro/index.html"),
      css: await read("styles.css"),
    };
  });
  assert.match(generated.index, /Hello from the filesystem bridge!/);
  assert.match(generated.dynamic, /Hello Mastro/);
  assert.match(generated.css, /[{}]/);
});
