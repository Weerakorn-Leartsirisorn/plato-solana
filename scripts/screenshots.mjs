import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const outDir = path.resolve("docs/screenshots");
const heroPath = path.join(outDir, "hero.png");
const resultsPath = path.join(outDir, "results.png");
const rowsPath = path.join(outDir, "rows.png");
const address = "1nc1nerator11111111111111111111111111111111";
const progress = /Appraising\s+\d+\s+of\s+\d+/;

await mkdir(outDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1600, height: 1000 },
  deviceScaleFactor: 1,
});

try {
  await page.goto("http://localhost:3000/", { waitUntil: "load", timeout: 60_000 });
  await page.waitForTimeout(2000);
  await page.mouse.move(1100, 250);
  // The page eases the light toward the pointer. Let that settle before the shot.
  await page.waitForTimeout(700);
  await page.screenshot({ path: heroPath });

  await page.getByLabel("Wallet address").fill(address);
  await page.getByRole("button", { name: "Appraise" }).click();
  await waitUntilAppraisalDone(page);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: resultsPath });

  const list = page.locator(".list");
  await list.evaluate((el) => {
    if (el.scrollHeight <= el.clientHeight) return;
    const rows = [...el.querySelectorAll(".row")];
    const place = (row) => {
      const top = row.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
      return { top, bottom: top + row.getBoundingClientRect().height };
    };
    const burn = rows.find((row) => row.innerText.includes("Burn (no buyers)"));
    const parts = rows.find((row) => row.innerText.includes("Sell in parts"));
    if (burn && parts) {
      const burnBox = place(burn);
      const partsBox = place(parts);
      const start = Math.min(burnBox.top, partsBox.top);
      const end = Math.max(burnBox.bottom, partsBox.bottom);
      if (end - start <= el.clientHeight) {
        el.scrollTop = Math.max(0, start);
        return;
      }
    }
    const target = burn ?? parts;
    if (!target) return;
    el.scrollTop = Math.max(0, place(target).top);
  });
  await list.screenshot({ path: rowsPath, animations: "disabled" });
} finally {
  await browser.close();
}

console.log(heroPath);
console.log(resultsPath);
console.log(rowsPath);

async function waitUntilAppraisalDone(page) {
  const deadline = Date.now() + 120_000;
  let seen = false;
  while (Date.now() < deadline) {
    const visible = await page.getByText(progress).isVisible().catch(() => false);
    if (visible) seen = true;
    else if (seen) return;
    await page.waitForTimeout(200);
  }
  throw new Error('Timed out after 120s waiting for "Appraising X of Y…" to finish');
}
