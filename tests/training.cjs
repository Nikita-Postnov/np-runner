const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const server = http.createServer((req,res)=>{
 if(req.url==='/'||req.url==='/index.html'){res.setHeader('content-type','text/html'); return res.end(fs.readFileSync('index.html'));}
 if(req.url.startsWith('/js/progress.js')){res.setHeader('content-type','application/javascript');return res.end(fs.readFileSync('js/progress.js'));}
 if(req.url==='/js/three.min.js'){res.setHeader('content-type','application/javascript');return res.end(fs.readFileSync('js/three.min.js'));}
 res.writeHead(404);res.end();
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try {
   browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
   const context=await browser.newContext({viewport:{width:360,height:800},isMobile:true,hasTouch:true});
   const page=await context.newPage();
   const errors=[], externalWrites=[];
   page.on('pageerror', e=>errors.push(String(e)));
   const origin='http://127.0.0.1:'+server.address().port;
   await page.route('**/*',r=>{
     if(r.request().url().startsWith(origin))return r.continue();
     if(r.request().method()==='POST') externalWrites.push(r.request().url());
     return r.abort();
   });
   await page.goto(origin);
   await page.waitForFunction(()=>isGameInitialized,undefined,{polling:50});
   console.log('initialized');
   await page.evaluate(()=>{
     // Keep the genuine frame loop, physics, collision and input code.
     // Advance frames explicitly for deterministic timing and disable only
     // GPU draw calls during the exhaustive action sequences.
     const originalAnimate=animate;
     animate=()=>{};
     window.trainingFrame=originalAnimate;
     clock.getDelta=()=>1/60;
     renderer.render=()=>{};
   });
   const baseline=await page.evaluate(()=>JSON.stringify({storage:{...localStorage},stats,achievements,walletCoins,modeRecords,activeMission,selectedMode}));
   const writes=externalWrites.length;
   await page.locator('#trainingBtn').tap();
   console.log('training clicked');
   await page.waitForFunction(()=>trainingRun && running,undefined,{polling:50});
   assert.equal(await page.locator('#training-title').innerText(),'Тренировка 1/6 · Смена полосы');
   async function state(){return page.evaluate(()=>({trainingRun,trainingStep,trainingTargetIndex,running,gameState,score,coins,pLane,obs:obs.length,target:trainingTargets[trainingTargetIndex]?.z,subtitle:document.getElementById('subtitle').textContent}));}
   async function frames(n){await page.evaluate(n=>{for(let i=0;i<n;i++)trainingFrame()},n);}
   async function advanceUntil(z){await page.evaluate(z=>{let i=0;while(running&&trainingTargets[trainingTargetIndex]?.z>z){trainingFrame();if(++i>500)throw Error('timeout target');}},z);}
   async function playNext(){await page.locator('#pbtn').tap();await page.waitForFunction(()=>running,undefined,{polling:50});}
   // Intentional failure, retry keeps same stage and no scores.
   await frames(100);assert.equal((await state()).running,false);assert.equal((await state()).trainingStep,0);assert.match((await state()).subtitle,/Столкновение|светящуюся/);
   console.log('stage', (await state()).trainingStep); await playNext();
   // Tap existing control, same touchstart path as mobile.
   await page.locator('#btnL').tap();
   await frames(100);assert.equal((await state()).trainingStep,1);
   // Retry and progression use normal keyboard & touch paths.
   console.log('stage', (await state()).trainingStep); await playNext();
   await advanceUntil(2.7);await page.keyboard.press('ArrowUp');await frames(20);assert.equal((await state()).trainingStep,2);
   console.log('stage', (await state()).trainingStep); await playNext();
   await advanceUntil(2.7);await page.locator('#btnS').tap();await frames(20);assert.equal((await state()).trainingStep,3);
   console.log('stage', (await state()).trainingStep); await playNext();
   await advanceUntil(2.7);await page.keyboard.press('ArrowUp');await frames(20);assert.equal((await state()).trainingStep,4);
   console.log('stage', (await state()).trainingStep); await playNext();
   // High beam must require active slide rather than simply walking under.
   await frames(100);assert.equal((await state()).trainingStep,4);assert.equal((await state()).running,false);
   console.log('stage', (await state()).trainingStep); await playNext();
   await advanceUntil(2.7);await page.keyboard.press('ArrowDown');await frames(20);assert.equal((await state()).trainingStep,5);
   console.log('stage', (await state()).trainingStep); await playNext();
   await page.keyboard.press('ArrowLeft');await advanceUntil(2.7);await page.keyboard.press('ArrowUp');await frames(20);
   assert.equal((await state()).trainingTargetIndex,1);
   await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');
   await advanceUntil(2.7);await page.keyboard.press('ArrowDown');await frames(20);
   assert.equal((await state()).trainingTargetIndex,2);
   await page.keyboard.press('ArrowLeft');await advanceUntil(2.7);await page.keyboard.press('ArrowUp');await frames(20);
   assert.equal((await state()).trainingStep,6);
   assert.match(await page.locator('#title').innerText(),/ТРЕНИРОВКА ПРОЙДЕНА/);
   await page.locator('#pbtn').tap(); await page.waitForFunction(()=>gameState==='menu'&&!trainingRun,undefined,{polling:50});
   assert.equal(await page.evaluate(()=>JSON.stringify({storage:{...localStorage},stats,achievements,walletCoins,modeRecords,activeMission,selectedMode})),baseline);
   assert.equal(externalWrites.length,writes);
   assert.equal(errors.length,0,errors.join('\n'));
   await page.locator('#trainingBtn').tap();await page.waitForFunction(()=>running&&trainingRun,undefined,{polling:50});
   await page.locator('#pauseBtn').tap();assert.equal((await state()).gameState,'paused');
   assert.equal(await page.locator('#training-hud').isVisible(),false);
   await page.locator('#pbtn').tap();assert.equal((await state()).gameState,'playing');
   await page.keyboard.press('Escape');assert.equal((await state()).trainingRun,false);
   assert.equal(await page.evaluate(()=>JSON.stringify({storage:{...localStorage},stats,achievements,walletCoins,modeRecords,activeMission,selectedMode})),baseline);
   await page.locator('#pbtn').tap();await page.waitForFunction(()=>running&&!trainingRun,undefined,{polling:50});
   assert.equal(await page.evaluate(()=>stats.runs),JSON.parse(baseline).stats.runs+1);
   console.log('PASS: 6 stages, retry including high laser, mobile touch/keyboard, complete isolation, pause/resume, exit, regular run');
 } finally {if(browser)await browser.close();server.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
