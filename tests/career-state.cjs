const fs=require('node:fs');const vm=require('node:vm');const assert=require('node:assert/strict');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const code=html.slice(html.indexOf('      // Career is an independent'),html.indexOf('      function loadShopState()'));
const profile={current:'guest'};const map=new Map();
const ctx=vm.createContext({
 best:5000,score:0,coins:0,timeLeft:0,dead:false,currentRunUsedRevive:false,
 stats:{runs:7,powerups:4},walletCoins:117,achievements:{score5000:true},
 GAME_MODES:{classic:{},timeattack:{}},mode:'classic',
 localStorage:{getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)},
 profileStorage:k=>profile.current+':'+k, getCurrentMode:()=>({id:ctx.mode}),
 unlockAchievement:id=>{if(!ctx.achievements[id]){ctx.achievements[id]=true;ctx.walletCoins+=250;}},
 crypto:require('node:crypto'),Date,Math,Number
});
function run(s){return vm.runInContext(s,ctx);}
run(code);run('loadCareer()');assert.equal(run('career.xp'),20);
assert.equal(run('career.completed'),0);assert.equal(run('career.runs.length'),0);
run('beginCareerRun(); activeCareerRun.seconds=35;score=2500;coins=30;finishCareerRun()');
assert.equal(run('career.xp'),43);assert.equal(run('career.completed'),1);
run('finishCareerRun()');assert.equal(run('career.completed'),1);
run('career=null;loadCareer()');assert.equal(run('career.xp'),43);
run('mode="training";beginCareerRun();score=500;finishCareerRun()');assert.equal(run('career.completed'),1);
run('mode="classic";beginCareerRun();activeCareerRun=null;finishCareerRun()');assert.equal(run('career.completed'),1);
run('beginCareerRun();activeCareerRun.seconds=1;score=0;finishCareerRun()');assert.equal(run('career.completed'),1);
run('beginCareerRun();activeCareerRun.seconds=1;score=NaN;finishCareerRun()');assert.equal(run('career.completed'),1);
run('mode="timeattack";beginCareerRun();activeCareerRun.seconds=90;score=7500;coins=12;finishCareerRun()');
assert.equal(run('career.xp'),84);assert.equal(run('career.completed'),2);assert.equal(ctx.achievements.noDamage,true);assert.equal(ctx.walletCoins,367);
run('finishCareerRun()');assert.equal(ctx.walletCoins,367);
run('mode="classic";for(let i=0;i<35;i++){beginCareerRun();activeCareerRun.seconds=1;score=1;coins=0;finishCareerRun()}');
assert.equal(run('career.completed'),37);assert.equal(run('career.runs.length'),30);assert.equal(run('career.xp'),434);
run('beginCareerRun();activeCareerRun.seconds=1;score=1000');profile.current='profile2';ctx.best=0;run('finishCareerRun();loadCareer()');assert.equal(run('career.xp'),0);assert.equal(run('career.completed'),0);
profile.current='guest';ctx.best=5000;run('loadCareer()');assert.equal(run('career.xp'),434);assert.equal(run('career.completed'),37);
console.log('CAREER_STATE_OK legacy, persist/reload, 37 completions, 30 cap, duplicate, invalid score, training, abandonment, noDamage, separate profiles and in-flight switch');
