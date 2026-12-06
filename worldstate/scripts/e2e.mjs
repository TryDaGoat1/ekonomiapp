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
  ok(await page.getByTestId("intro").isVisible(), `${vp.name}: intro shown to new players`);
  await page.getByTestId("intro").getByRole("button", { name: "Skip" }).click();
  ok(!(await page.getByTestId("intro").isVisible()), `${vp.name}: intro can be skipped`);
  await page.getByTestId("home-button").click();
  ok(await page.getByTestId("home-affairs").isVisible(), `${vp.name}: home affairs opens`);
  await page.getByLabel("Close home affairs").click();
  // Handel: Sverige säljer industrivaror direkt till en köpare.
  await page.getByTestId("trade-button").click();
  await page.getByTestId("good-goods").click();
  await page.getByTestId("buyers").getByRole("button", { name: /Sell now/ }).first().click();
  ok(/GDP \+/.test(await page.getByTestId("change-chips").textContent()), `${vp.name}: selling goods shows GDP going up`);
  await page.getByRole("tab", { name: /Contracts/ }).click();
  ok(/Industrial goods to/.test(await page.getByTestId("contracts").textContent()), `${vp.name}: trade contract signed`);
  await page.getByLabel("Close trade").click();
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

  // Fritext med stavfel tolkas i stället för att avvisas
  if (vp.name === "mobile") await page.getByRole("navigation", { name: "Panels" }).getByRole("button", { name: /Advisor/ }).click();
  await panel.getByLabel("Decision").fill("Improv our relationship with Canda");
  await panel.getByLabel("Decision").press("Enter");
  await page.waitForTimeout(400);
  ok(!(await panel.getByTestId("chat-log").textContent()).includes("could not map"), `${vp.name}: typo-tolerant advisor`);
  // Allianser: fritext om "vår allians" öppnar alliansfliken med en omröstning
  await panel.getByLabel("Decision").fill("Ask our alliance to sanction Iran");
  await panel.getByLabel("Decision").press("Enter");
  await page.waitForTimeout(500);
  ok(await panel.getByTestId("alliances-panel").count() === 1, `${vp.name}: advisor opens alliance tab`);
  ok(await panel.getByTestId("vote-card").count() > 0, `${vp.name}: alliance vote listed`);
  await panel.getByRole("button", { name: "Found new alliance" }).click();
  await panel.getByLabel("Alliance name").fill("Nordic Shield Alliance");
  await panel.getByLabel("Search countries").fill("Norw");
  await panel.getByTestId("create-alliance").getByRole("button", { name: /Norway/ }).click();
  await panel.getByRole("button", { name: /Send invitations/ }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${vp.name}-9-alliances.png` });
  await panel.getByRole("tab", { name: /Talks/ }).click();
  ok((await panel.textContent()).includes("Nordic Shield Alliance (NSA)"), `${vp.name}: own alliance negotiation started`);
  await panel.getByRole("tab", { name: /Advisor/ }).click();
  // Krig: fronten och krigsläget visas
  await panel.getByLabel("Decision").fill("/confirm Declare war on Russia");
  await panel.getByLabel("Decision").press("Enter");
  await page.waitForTimeout(400);
  // Krigsfliken och arméer
  await panel.getByRole("tab", { name: /^War/ }).click();
  ok(await panel.getByTestId("war-panel").count() === 1, `${vp.name}: war tab shown while at war`);
  await panel.getByTestId("war-army").first().click();
  await page.waitForTimeout(200);
  ok(await page.getByTestId("army-modal").count() === 1, `${vp.name}: army window opens`);
  await page.getByLabel("Army name").fill("Northern Shield");
  await page.getByRole("button", { name: "Rename" }).click();
  await page.waitForTimeout(300);
  ok((await page.getByTestId("army-modal").textContent()).includes("Northern Shield"), `${vp.name}: army renamed`);
  await page.screenshot({ path: `${SHOTS}/${vp.name}-10-army.png` });
  await page.getByRole("button", { name: "Move (click map)" }).click();
  ok(await page.getByTestId("move-hint").count() === 1, `${vp.name}: click-map move mode`);
  const mb = await page.getByTestId("map").boundingBox();
  await page.mouse.click(mb.x + mb.width / 2, mb.y + mb.height / 2);
  await page.waitForTimeout(300);
  if (await page.getByTestId("army-modal").count()) await page.getByRole("button", { name: "Close" }).click();
  if (vp.name === "mobile") await page.getByRole("navigation", { name: "Panels" }).getByRole("button", { name: /Advisor/ }).click();
  await panel.getByRole("tab", { name: /^War/ }).click();
  await page.screenshot({ path: `${SHOTS}/${vp.name}-11-war-tab.png` });
  {
    // Militärfliken i husknappen: köp utrustning, sätt upp en armé med två reglage, se siffrorna ändras.
    await panel.getByRole("button", { name: /^Raise or equip armies/ }).click();
    const home = page.getByTestId("home-affairs");
    ok(await page.getByTestId("home-military").count() === 1, `${vp.name}: war tab button opens Home → Military`);
    const ars0 = await page.getByTestId("arsenal-units").textContent();
    const order = home.getByRole("button", { name: /^Order \d+ units/ });
    if (await order.count()) {
      await order.click();
      await page.waitForTimeout(200);
      ok(await page.getByTestId("arsenal-units").textContent() !== ars0, `${vp.name}: buying equipment fills the arsenal`);
      ok(/Arsenal \+/.test(await page.getByTestId("change-chips").textContent()), `${vp.name}: change chips show the arsenal going up`);
    }
    const rec = page.getByTestId("recruit");
    ok(/GDP/.test(await rec.textContent()), `${vp.name}: raising an army shows costs and consequences`);
    const cost0 = await rec.textContent();
    await rec.getByLabel("Equipment").fill("0");
    ok(await rec.textContent() !== cost0, `${vp.name}: equipment slider changes the price`);
    await rec.getByLabel("Soldiers").fill("5");
    await rec.getByLabel("Army name").fill("Home Guard");
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${SHOTS}/${vp.name}-12-recruit.png` });
    await rec.getByRole("button", { name: /^Raise 5k soldiers/ }).click();
    await page.waitForTimeout(300);
    ok((await page.getByTestId("military-armies").textContent()).includes("Home Guard"), `${vp.name}: army raised from Home → Military`);
    ok(/Soldiers \+5k/.test(await page.getByTestId("change-chips").textContent()), `${vp.name}: change chips show soldiers going up`);
    await home.getByRole("tab", { name: "Overview" }).click();
    ok((await page.getByTestId("change-log").textContent()).includes("Home Guard"), `${vp.name}: overview lists what the decision changed`);
    ok(/\$/.test(await page.getByTestId("net-flow").textContent()), `${vp.name}: overview shows treasury flows`);
    await page.screenshot({ path: `${SHOTS}/${vp.name}-12b-overview.png` });
    await home.getByRole("button", { name: "Close home affairs" }).click();
    const armies0 = await panel.getByTestId("war-army").count();
    await panel.getByRole("button", { name: /^Air strike/ }).click();
    ok(/Are you sure/.test(await page.getByTestId("confirm-action").textContent()), `${vp.name}: air strike asks "are you sure"`);
    await page.getByTestId("confirm-action").getByRole("button", { name: "Cancel" }).click();
    ok(await panel.getByTestId("war-army").count() === armies0, `${vp.name}: cancel changes nothing`);
  }
  await panel.getByRole("tab", { name: /Advisor/ }).click();
  ok(await page.getByTestId("army-marker").count() > 0, `${vp.name}: army markers on map`);
  if (vp.name === "mobile") await page.getByRole("button", { name: "Close panel" }).click();
  {
    // Arméer sitter fast på kartan: knappen ritas exakt där MapLibre placerar markören, även under drag.
    const lag = () => page.evaluate(() => {
      const c = document.querySelector(".maplibregl-canvas").getBoundingClientRect(); let mx = 0;
      for (const r of document.querySelectorAll(".army-pin")) {
        const m = r.style.transform.match(/\) translate\(([-\d.]+)px, ([-\d.]+)px\)/); if (!m) continue;
        const b = r.firstChild.getBoundingClientRect(); mx = Math.max(mx, Math.hypot(b.x + b.width / 2 - c.x - +m[1], b.y + b.height / 2 - c.y - +m[2]));
      }
      return mx;
    });
    const mb = await page.getByTestId("map").boundingBox();
    const x0 = mb.x + mb.width / 2, y0 = mb.y + mb.height * 0.7;
    await page.mouse.move(x0, y0); await page.mouse.down();
    let worst = 0;
    for (let s = 1; s <= 5; s++) { await page.mouse.move(x0 + s * 15, y0 - s * 5, { steps: 2 }); worst = Math.max(worst, await lag()); }
    await page.mouse.up();
    ok(worst < 1.5, `${vp.name}: army markers stay fixed to the map while panning (${worst.toFixed(1)} px)`);
  }

  // Tid (stora nyheter och beslut stänger vi när de dyker upp)
  const dismiss = async () => {
    for (let i = 0; i < 6; i++) {
      if (await page.getByTestId("breaking-news").count()) { await page.screenshot({ path: `${SHOTS}/${vp.name}-6-breaking.png` }); await page.getByTestId("breaking-news").getByRole("button", { name: "Continue" }).click(); continue; }
      if (await page.getByTestId("dilemma").count()) { await page.screenshot({ path: `${SHOTS}/${vp.name}-7-dilemma.png` }); await page.getByTestId("dilemma").getByRole("button", { name: "Decide later" }).click(); continue; }
      break;
    }
  };
  await dismiss();
  await page.getByRole("button", { name: /^10x/ }).click({ timeout: 3000 }).catch(() => page.getByRole("button", { name: /^2x/ }).click());
  await page.getByRole("button", { name: "Resume time" }).click();
  for (let i = 0; i < 8; i++) { await page.waitForTimeout(1000); await dismiss(); if (await page.getByRole("button", { name: "Resume time" }).count()) await page.getByRole("button", { name: "Resume time" }).click(); }
  if (await page.getByRole("button", { name: "Pause time" }).count()) await page.getByRole("button", { name: "Pause time" }).click();
  await dismiss();
  await page.getByRole("toolbar", { name: "Map mode" }).getByRole("button", { name: "Conflicts" }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/${vp.name}-8-war.png` });
  if (vp.name === "mobile") await page.getByRole("navigation", { name: "Panels" }).getByRole("button", { name: /Country/ }).click();
  ok(await page.getByTestId("war-status").filter({ visible: true }).count() > 0 || !(await page.getByTestId("country-panel").filter({ visible: true }).textContent()).includes("At war") , `${vp.name}: war status shown while at war`);
  if (vp.name === "mobile") await page.getByRole("button", { name: "Close panel" }).click();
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
