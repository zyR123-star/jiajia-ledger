const { chromium } = require("C:/Users/FY/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");

const appUrl = "http://127.0.0.1:4181/";
const dbName = "jiajia-ledger-local";
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date());

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });

  try {
    await page.goto(appUrl, { waitUntil: "networkidle" });
    const versioned = await page.evaluate(() => document.querySelector('script[src*="app.js?v="]') !== null);
    assert(versioned, "页面脚本没有使用版本化地址");
    await page.evaluate(({ dbName, today }) => new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("transactions", { keyPath: "id" });
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("transactions", "readwrite");
        tx.objectStore("transactions").put({
          id: "legacy-category-test",
          type: "expense",
          amount: 1234,
          categoryId: "food",
          account: "现金",
          date: today,
          note: "旧分类测试",
          visibility: "private",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      request.onerror = () => reject(request.error);
    }), { dbName, today });
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForFunction(() => document.querySelector("#recentList").textContent.includes("旧分类测试"));
    const recent = await page.locator("#recentList").textContent();
    assert(recent.includes("餐饮"), "旧分类 ID 没有映射到餐饮");
    await page.click("#tabAddButton");
    assert(await page.locator("#categoryGrid .category-option").count() === 10, "新账分类没有完整显示");
    await page.fill("#amountInput", "5.67");
    await page.fill("#noteInput", "旧账本继续使用");
    await page.click("#saveButton");
    await page.waitForFunction(() => document.querySelector("#sheetLayer").hidden);
    await page.waitForFunction(() => document.querySelector("#recentList").textContent.includes("旧账本继续使用"));
    assert(errors.length === 0, `浏览器错误：${errors.join("\n")}`);
    console.log(JSON.stringify({ ok: true, legacyCategoryMapped: true, categoryCount: 10, canContinue: true }, null, 2));
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
