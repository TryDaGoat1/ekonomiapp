// Webbläsartest av huvudflödet (Playwright). Kräver att `out/` serveras: BASE_URL=http://localhost:4173 node scripts/e2e.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const SHOTS = process.env.SHOTS ?? "test-results";
const errors = [];
const ok = (cond, msg) => { if (!cond) throw new Error("FAIL: " + msg); console.log("ok -", msg); };

const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
for (const vp of [{ name: "desktop", width: 1280, height: 800 }, { name: "mobile", width: 390, height: 844 }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1, hasTouch: vp.name === "mobile" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${vp.name}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${vp.name} console: ${m.text()}`); });
  await page.goto(BASE);
  await page.getByRole("button", { name: /New game/ }).click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${SHOTS}/${vp.name}-1-select.png` });
  await page.getByPlaceholder("Search countries").fill("Swed");
  await page.getByTestId("country-list").getByRole("button", { name: /Sweden/ }).click();
  await page.getByRole("button", { name: "Take command" }).click();
  await page.waitForTimeout(2500);
  ok(await page.getByTestId("game-date").textContent() === "1 Jan 2026", `${vp.name}: game starts 1 Jan 2026`);
  await page.screenshot({ path: `${SHOTS}/${vp.name}-2-game.png` });

  // Klicka på kartan (Norge/Tyskland-området) – ska välja ett land
  const map = page.getByTestId("map");
  const box = await map.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(400);

  // Rådgivare: ge ett beslut
  if (vp.name === "mobile") await page.getByRole("navigation", { name: "Panels" }).getByRole("button", { name: /Advisor/ }).click();
  const panel = page.getByTestId("advisor-panel").filter({ visible: true });
  await panel.getByLabel("Decision").fill("Impose sanctions on Venezuela");
  await panel.getByLabel("Decision").press("Enter");
  await page.waitForTimeout(500);
  ok((await panel.getByTestId("chat-log").textContent()).includes("Sanctions are in force"), `${vp.name}: advisor executes sanctions`);
  await panel.getByLabel("Decision").fill("Propose a defense alliance with Japan");
  await panel.getByLabel("Decision").press("Enter");
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${vp.name}-3-advisor.png` });
  if (vp.name === "mobile") await page.getByRole("button", { name: "Close panel" }).click();

  // Diplomatiskt läge
  await page.getByRole("toolbar", { name: "Map mode" }).getByRole("button", { name: "Diplomatic" }).click();
  await page.waitForTimeout(800);
  if (vp.name === "mobile") await page.getByTestId("legend").getByRole("button").first().click();
  ok((await page.getByTestId("legend").textContent()).includes("Arch enemies"), `${vp.name}: diplomatic legend`);
  await page.screenshot({ path: `${SHOTS}/${vp.name}-4-diplomatic.png` });

  // Tid
  await page.getByRole("button", { name: "Resume time" }).click();
  await page.getByRole("button", { name: /^10x/ }).click({ trial: false }).catch(() => page.getByRole("button", { name: /^2x/ }).click());
  await page.waitForTimeout(6000);
  if (await page.getByRole("button", { name: "Pause time" }).count()) await page.getByRole("button", { name: "Pause time" }).click();
  const date = await page.getByTestId("game-date").textContent();
  ok(date !== "1 Jan 2026", `${vp.name}: time advanced to ${date}`);
  if (vp.name === "mobile") await page.getByRole("navigation", { name: "Panels" }).getByRole("button", { name: /news/i }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/${vp.name}-5-news.png` });
  const news = await page.getByTestId("news-panel").filter({ visible: true }).locator("li button").count();
  ok(news > 0, `${vp.name}: news feed has ${news} items`);

  // Autosparning → fortsätt från startmenyn
  await page.reload();
  await page.waitForTimeout(800);
  ok(await page.getByRole("button", { name: /Continue/ }).count() === 1, `${vp.name}: continue offered after reload`);
  await page.screenshot({ path: `${SHOTS}/${vp.name}-0-menu.png` });
  await page.getByRole("button", { name: /Continue/ }).click();
  await page.waitForTimeout(1500);
  ok(await page.getByTestId("game-date").textContent() !== "1 Jan 2026", `${vp.name}: autosave restored`);
  await ctx.close();
}
await browser.close();
const relevant = errors.filter((e) => !/WebGL|GPU|webgl/i.test(e));
if (relevant.length) { console.log("Errors:\n" + relevant.join("\n")); process.exit(1); }
console.log("All browser checks passed");
