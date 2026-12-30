"use strict";
// Run: CHROMIUM=/path/to/chromium node tests/worlds.cjs (Playwright required).
// Routes serve the exact local game files; no production API or network.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const path = require("node:path");

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined,
    args: ["--no-sandbox", "--no-zygote", "--in-process-gpu", "--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  console.log("Chromium launched");
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => {
      if (m.type() === "error" && /GAME ERROR|animate:|Unhandled promise/i.test(m.text())) errors.push(m.text());
    });
    await page.route("http://runner.test/**", route => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
      if (url.pathname === "/" || url.pathname === "/index.html")
        return route.fulfill({ path: path.join(__dirname, "../index.html"), contentType: "text/html" });
      if (url.pathname === "/js/progress.js") return route.fulfill({path:path.join(__dirname,"../js/progress.js"),contentType:"application/javascript"});
      if (url.pathname === "/js/three.min.js")
        return route.fulfill({ path: path.join(__dirname, "../js/three.min.js"), contentType: "text/javascript" });
      return route.fulfill({ status: 404, body: "" });
    });
    await page.goto("http://runner.test/");
    console.log("Game loaded");
    await page.waitForFunction(() => isGameInitialized && runnerProgress.ready, null, { timeout: 90000 });
    console.log("3D ready");
    const select = page.locator("#runner-world-select");
    assert.equal(await select.inputValue(), "neon");
    assert.equal(await page.evaluate(() => getRunnerWorld()), "neon");
    const result = () => page.evaluate(() => ({
      id: appliedRunnerWorld, grounds: gTiles.map(t => t.material.color.getHex()),
      visible: buildings.filter(b => b.visible).length,
      props: Object.fromEntries(Object.entries(runnerWorldScenery).map(([id, g]) => [id, g.visible])),
      stars: scene.getObjectByName("stars").material.size, children: scene.children.length,
      weight: RUNNER_WORLDS[getRunnerWorld()].blocks.slice(),
    }));
    const baseline = await result();
    assert.equal(baseline.visible, 18);
    assert.deepEqual(baseline.grounds, Array.from({length: 8}, (_,i) => i%2 ? 0x16213e : 0x1a1a2e));
    assert.deepEqual(baseline.weight, [1,1,1,1,1]);
    await select.selectOption("space");
    console.log("Space selected");
    const space = await result();
    assert.equal(space.id, "space"); assert.equal(space.visible, 0); assert.equal(space.props.space, true);
    assert.notDeepEqual(space.grounds, baseline.grounds);
    assert.notDeepEqual(space.weight, baseline.weight);
    assert.equal(await page.evaluate(() => localStorage.getItem("npr2_world")), "space");
    await page.locator("#pbtn").tap();
    await page.waitForFunction(() => running && score > 0);
    assert.equal(await page.evaluate(() => appliedRunnerWorld), "space");
    assert.equal(await page.locator("#runner-world-select").isVisible(), false);
    await page.evaluate(() => showMainMenu());
    await select.selectOption("winter");
    const winter = await result();
    assert.equal(winter.id, "winter"); assert.equal(winter.visible, 0);
    assert.equal(winter.props.space, false); assert.equal(winter.props.winter, true);
    assert.notDeepEqual(winter.grounds, space.grounds);
    await select.selectOption("space");
    const repeated = await result();
    assert.equal(repeated.children, winter.children); // no duplicate geometry after switches
    await select.selectOption("winter");
    await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
    await page.reload({waitUntil:"domcontentloaded",timeout:90000});
    await page.evaluate(async()=>{ await ensureGameReady({silent:true}); });
    await page.waitForFunction(() => isGameInitialized && runnerProgress.ready, null, { timeout: 90000 });
    assert.equal(await select.inputValue(), "winter");
    assert.equal((await result()).id, "winter");
    // Simulate the daily mode being selected (daily mode backend is separate patch).
    await page.evaluate(() => { selectedMode = "daily"; updateRunnerWorldUI(); });
    assert.equal(await select.inputValue(), "neon");
    assert.equal(await select.isDisabled(), true);
    assert.equal((await result()).id, "neon");
    assert.deepEqual((await result()).weight, [1,1,1,1,1]);
    assert.equal(await page.evaluate(() => localStorage.getItem("npr2_world")), "winter");
    await page.evaluate(() => { selectedMode = "classic"; updateRunnerWorldUI(); });
    assert.equal(await select.inputValue(), "winter");
    assert.equal(await select.isDisabled(), false);
    await select.selectOption("neon");
    assert.deepEqual((await result()).grounds, baseline.grounds);
    assert.equal((await result()).visible, 18);
    assert.equal(await page.evaluate(() => hasShield || hasMagnet || hasBoost), false);
    assert.deepEqual(errors, []);
    console.log("WORLD_MOBILE_OK: select, 3D scenery, run, persistence, no duplicate meshes, daily fixed world");
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
