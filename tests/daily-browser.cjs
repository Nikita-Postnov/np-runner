"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.join(__dirname, "..");
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || undefined,
    args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  try {
    const page = await browser.newPage({viewport:{width:360,height:720},isMobile:true,hasTouch:true});
    const errors=[],posts=[];
    page.on("pageerror", e=>errors.push(String(e)));
    page.on("console", m=>{if(/GAME ERROR:|animate:|Unhandled promise:/.test(m.text())) errors.push(m.text());});
    await page.route("**/*",route=>{
      const u=new URL(route.request().url());
      if(u.hostname!=="runner.test")return route.abort();
      if(u.pathname==="/")return route.fulfill({contentType:"text/html",body:fs.readFileSync(path.join(root,"index.html"))});
      if(["/js/three.min.js","/js/progress.js"].includes(u.pathname))return route.fulfill({contentType:"application/javascript",body:fs.readFileSync(path.join(root,u.pathname.slice(1)))});
      if(route.request().method()==="POST")posts.push(u.pathname);
      return route.fulfill({status:401,contentType:"application/json",body:"{}"});
    });
    await page.addInitScript(()=>{window.requestIdleCallback=()=>0;window.requestAnimationFrame=()=>0;});
    await page.goto("http://runner.test/",{waitUntil:"domcontentloaded"});
    await page.waitForFunction(()=>runnerProgress.ready,null,{polling:50});
    await page.locator("#runner-world-select").selectOption("winter");
    await page.locator("#runner-friends-btn").tap();
    assert.equal(await page.locator("#runner-friends-panel").isVisible(),true);
    assert.equal(await page.locator("#runner-friends-controls").isVisible(),false);
    assert.match(await page.locator("#runner-friends-status").innerText(),/Гость/);
    await page.locator("#runner-daily-play").tap();
    await page.waitForFunction(()=>running && isGameInitialized && selectedMode==="daily",null,{timeout:60000,polling:50}).catch(async e=>{console.error("Daily start diagnostics",await page.evaluate(()=>({gameState,running,isGameInitialized,selectedMode,subtitle:document.getElementById("subtitle").textContent})),errors);throw e;});
    const first = await page.evaluate(()=>{
      renderer.render=()=>{};
      simulateFrame(1/60);
      return {context:dailyRouteContext,patterns:upcomingPatterns.map(x=>[x.safeLane,x.safeAction]),world:getRunnerWorld(),
        speed,coinValue:getCoinValue(),powerups:shouldSpawnPowerups(),revive:canUseRevive()};
    });
    assert.ok(first.patterns.length>0);
    assert.equal(first.context.runId,null);assert.equal(first.world,"neon");assert.equal(first.speed,0.42);
    assert.equal(first.coinValue,1);assert.equal(first.powerups,false);assert.equal(first.revive,false);
    await page.evaluate(()=>showMainMenu());
    await page.locator("#pbtn").tap();
    await page.waitForFunction(()=>running && selectedMode==="daily",null,{polling:50});
    const second=await page.evaluate(()=>{simulateFrame(1/60);return {seed:dailyRouteContext.seed,patterns:upcomingPatterns.map(x=>[x.safeLane,x.safeAction])};});
    assert.equal(second.seed,first.context.seed);assert.deepEqual(second.patterns,first.patterns);
    assert.equal(posts.length,0); assert.deepEqual(errors,[]);
    console.log("DAILY_BROWSER_OK: guest profile isolated, friends view, same daily route, fixed world and rules");
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
