const { chromium } = require("C:/Users/FY/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");

const appUrl = "http://127.0.0.1:4181/";
const mockOrigin = "https://mock.supabase.test";
const ownerId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date());

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await context.addInitScript(({ ownerId }) => {
    localStorage.setItem("jiajia-cloud-config-v1", JSON.stringify({
      url: "https://mock.supabase.test",
      anonKey: "test-anon-key-which-is-long-enough-for-client-validation"
    }));
    localStorage.setItem("jiajia-cloud-session-v1", JSON.stringify({
      accessToken: "owner-token",
      refreshToken: "owner-refresh",
      expiresAt: Date.now() + 3600000,
      updatedAt: Date.now(),
      user: { id: ownerId, email: "owner@example.com" }
    }));
  }, { ownerId });

  let offline = false;
  let transactions = [];
  const posted = [];
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, prefer",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS"
  };
  const json = (route, data, status = 200) => route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(data) });
  await context.route(`${mockOrigin}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers, body: "" });
    if (offline) return route.abort("failed");
    if (url.pathname === "/rest/v1/profiles") {
      return json(route, [{ id: ownerId, display_name: "佳嘉", invite_code: "JIA123", partner_id: null }]);
    }
    if (url.pathname === "/rest/v1/transactions" && request.method() === "GET") return json(route, transactions);
    if (url.pathname === "/rest/v1/transactions" && request.method() === "POST") {
      const body = JSON.parse(request.postData());
      posted.push(body);
      const row = { owner_id: ownerId, ...body, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      transactions = [row, ...transactions];
      return json(route, [row], 201);
    }
    return json(route, []);
  });

  const page = await context.newPage();
  try {
    await page.goto(appUrl, { waitUntil: "networkidle" });
    await page.waitForFunction(() => document.querySelector("#recordSummary").textContent.includes("0 笔"));
    offline = true;
    await page.click("#tabAddButton");
    await page.fill("#amountInput", "8.88");
    await page.fill("#dateInput", today);
    await page.fill("#noteInput", "离线记账测试");
    await page.click("#saveButton");
    await page.waitForFunction(() => document.querySelector("#sheetLayer").hidden);
    await page.waitForFunction(() => document.querySelector("#recentList").textContent.includes("离线记账测试"));
    const queued = await page.evaluate(() => JSON.parse(localStorage.getItem("jiajia-pending-ops-v1") || "[]"));
    assert(queued.length === 1, "断网记账没有进入待同步队列");
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForFunction(() => document.querySelector("#recentList").textContent.includes("离线记账测试"));
    const queuedAfterReload = await page.evaluate(() => JSON.parse(localStorage.getItem("jiajia-pending-ops-v1") || "[]"));
    assert(queuedAfterReload.length === 1, "刷新后被同步账单丢失");
    offline = false;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForFunction(() => {
      const queue = JSON.parse(localStorage.getItem("jiajia-pending-ops-v1") || "[]");
      return queue.length === 0;
    }, null, { timeout: 20000 });
    assert(posted.length === 1, "恢复网络后没有自动补传");
    console.log(JSON.stringify({ ok: true, savedLocally: true, pendingQueue: true, syncedAfterOnline: true }, null, 2));
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
