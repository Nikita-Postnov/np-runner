const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
(async()=>{
 console.log('launch'); const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 console.log('launched'); try {
 const context=await browser.newContext({viewport:{width:320,height:630},isMobile:true,hasTouch:true});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.route('**/*',async r=>{
 const u=new URL(r.request().url());
 if(u.hostname!=='runner.test')return r.abort();
 if(u.pathname==='/')return r.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(__dirname,'../index.html'))});
 if(u.pathname==='/js/progress.js')return r.fulfill({contentType:'application/javascript',body:fs.readFileSync(path.join(__dirname,'../js/progress.js'))});
 if(u.pathname==='/js/three.min.js')return r.fulfill({contentType:'application/javascript',body:fs.readFileSync(path.join(__dirname,'../js/three.min.js'))});
 return r.fulfill({contentType:'application/json',body:'{}'});
 });
 await page.addInitScript(()=>{
   if (!localStorage.getItem('npr2_b')) {
      localStorage.setItem('npr2_b','5000');
      localStorage.setItem('npr2_stats',JSON.stringify({runs:7,totalCoins:99,powerups:4,bestDifficulty:3}));
      localStorage.setItem('npr2_achievements',JSON.stringify({score5000:true}));
      localStorage.setItem('npr2_wallet','117');
   }
   window.requestIdleCallback=()=>0;
   window.requestAnimationFrame=()=>0; // simulated frame results, no continuous SwiftShader rendering
 });
 console.log('navigate'); await page.goto('http://runner.test/', {waitUntil:'domcontentloaded'}); console.log('loaded'); await page.waitForFunction(()=>runnerProgress.ready,null,{polling:50});
 await page.locator('#career-details summary').click();
 await page.waitForFunction(()=>document.querySelectorAll('#career-achievements .career-row').length===12,null,{polling:50});
 assert.match(await page.locator('#career-xp-label').textContent(),/20 \/ 100 XP/);
 assert.equal(await page.locator('#career-achievements .career-row').count(),12);
 assert.equal(await page.locator('#career-achievements .unlocked').count(),1);
 assert.match(await page.locator('#career-history').textContent(),/История появится/);
 const legacy=await page.evaluate(()=>({career,stats,walletCoins,achievements}));
 assert.equal(legacy.walletCoins,117); assert.equal(legacy.stats.runs,7);assert.equal(legacy.career.completed,0);
 assert.equal(legacy.career.xp,20);assert.equal(legacy.achievements.score5000,true);
 // Test real boot/entry point and game lifecycle. Simulated final run results avoid slow real-time waits.
 console.log('migration/UI passed'); console.log('boot'); await page.evaluate(async()=>{await ensureGameReady({silent:true});}); console.log('booted');
 console.log('start'); await page.evaluate(()=>{startGame(); activeCareerRun.seconds=35; score=2500; coins=30; endGame();});
 console.log('run check'); assert.equal(await page.evaluate(()=>career.completed),1);
 assert.equal(await page.evaluate(()=>career.xp),43);
 assert.equal(await page.evaluate(()=>career.maxSeconds),35);
 assert.equal(await page.evaluate(()=>career.maxCoins),30);
 await page.evaluate(()=>{finishCareerRun();});
 assert.equal(await page.evaluate(()=>career.completed),1);
 await page.waitForTimeout(1400);
 await page.evaluate(()=>showMainMenu());
 await page.evaluate(()=>{startGame(); activeCareerRun.seconds=2; score=500; showMainMenu(); finishCareerRun();});
 assert.equal(await page.evaluate(()=>career.completed),1);
 // Training exclusion independent of other module; integration will add real mode.
 await page.evaluate(()=>{let original=getCurrentMode;getCurrentMode=()=>({id:'training'});beginCareerRun();score=1000;finishCareerRun();getCurrentMode=original;});
 assert.equal(await page.evaluate(()=>career.completed),1);
 // Timed no-loss achievement and its reward only once.
 await page.evaluate(()=>{selectedMode='timeattack';startGame();activeCareerRun.seconds=90;score=7500;coins=12;timeLeft=0;dead=false;currentRunUsedRevive=false;endGame();});
 assert.equal(await page.evaluate(()=>career.completed),2);
 assert.equal(await page.evaluate(()=>achievements.noDamage),true);
 const wallet=await page.evaluate(()=>walletCoins);
 await page.evaluate(()=>finishCareerRun());
 assert.equal(await page.evaluate(()=>walletCoins),wallet);
 await page.waitForTimeout(1400);
 await page.evaluate(()=>showMainMenu());
 if(!(await page.locator('#career-details').evaluate(e=>e.open)))await page.locator('#career-details summary').click();
 await page.waitForFunction(()=>document.querySelectorAll('#career-history .career-row').length===2,null,{polling:50});
 assert.equal(await page.locator('#career-history .career-row').count(),2);
 assert.equal(await page.locator('#career-trend circle').count(),2);
 assert.match(await page.locator('#career-trend-label').textContent(),/первый: 2500.*последний: 7500/);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
 assert.equal(await page.locator('#career-details').evaluate(e=>e.scrollWidth<=e.clientWidth),true);
 console.log('real lifecycle, training, graph and 320px passed');
 // Reinitialise from actual browser localStorage without a second slow GPU navigation;
 // this uses the same loadCareer() path invoked by application boot.
 await page.evaluate(()=>{career=null;loadCareer();renderCareerDetails();});
 assert.equal(await page.evaluate(()=>career.completed),2);
 assert.equal(await page.evaluate(()=>career.xp),84);
 assert.equal(await page.locator('#career-history .career-row').count(),2);
 // Keep bounded recent log while cumulative XP and counts continue.
 await page.evaluate(()=>{selectedMode='classic';for(let i=0;i<35;i++){beginCareerRun();activeCareerRun.seconds=1;score=1;coins=0;finishCareerRun();}});
 assert.equal(await page.evaluate(()=>career.completed),37);assert.equal(await page.evaluate(()=>career.runs.length),30);
 assert.equal(await page.evaluate(()=>career.xp),434);
 // Empty runs and impossible values not awarded.
 await page.evaluate(()=>{beginCareerRun();activeCareerRun.seconds=1;score=0;finishCareerRun();beginCareerRun();activeCareerRun.seconds=1;score=NaN;finishCareerRun();});
 assert.equal(await page.evaluate(()=>career.completed),37);
 assert.deepEqual(errors,[]);
 console.log('CAREER_BROWSER_OK legacy migration, 12 achievements, real start/end, duplicate completion, abandon, synthetic training, noDamage, trend, mobile 320px, storage reinitialisation, 30 cap, invalid scores');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
