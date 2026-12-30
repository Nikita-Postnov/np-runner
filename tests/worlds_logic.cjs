"use strict";
// No browser or extra dependencies required: node tests/worlds_logic.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const worldCode = source.slice(source.indexOf("const RUNNER_WORLDS ="), source.indexOf("// ═══ State ═══"));
const pattern = source.slice(source.indexOf("function createPattern("), source.indexOf("// ═══ Gate Pattern"));
function environment(saved, unavailable = false) {
  const select = { value: "", disabled: false, addEventListener(_, cb) { this.change = cb; } };
  const desc = {textContent: ""};
  const storage = {};
  if (saved !== null) storage.npr2_world = saved;
  const C = {sky1:0x0a0a1a, sky2:0x1a0a2e, player:0x7c4dff,
    ground:0x1a1a2e, ground2:0x16213e, wall:0x0f3460, glow:0x00e5ff};
  const MathMock = Object.create(Math);
  const items = [];
  const ctx = vm.createContext({ C, Math:MathMock, selectedMode:"classic", gameState:"menu", isGameInitialized:false,
    localStorage: {getItem: key => { if(unavailable) throw Error("blocked"); return storage[key] ?? null; },
      setItem: (key,v) => {if(unavailable) throw Error("blocked"); storage[key]=v; }},
    document: {getElementById: id => id === "runner-world-select" ? select : desc},
    getCurrentMode:()=>({id:ctx.selectedMode}), getEffectiveDifficulty:()=>ctx.difficultyLevel,
    difficultyLevel:0, chooseSpawnLane:()=>1, milestoneState:null,
    createObstacleForLane:(lane,z,type)=>items.push({lane,type}), upcomingPatterns:[], LANES:[-2,0,2],
    spawnCoin:()=>{}, spawnPowerup:()=>{}, getPowerupChance:()=>0
  });
  vm.runInContext(worldCode + "\n" + pattern + "\nupdateRunnerWorldUI();",ctx);
  return { ctx, select, storage, items, MathMock,
    world:()=>vm.runInContext("getRunnerWorld()",ctx),
    choose:(world)=>select.change({target:{value:world}}),
    update:()=>vm.runInContext("updateRunnerWorldUI()",ctx),
    weights:()=>Array.from(vm.runInContext("RUNNER_WORLDS[getRunnerWorld()].blocks",ctx)),
    pattern:(roll,level=0,forbidAction=null)=>{
      ctx.difficultyLevel=level;
      items.length=0;
      const rolls=[roll,.15,1,1];
      MathMock.random=()=>rolls.shift() ?? 1;
      vm.runInContext(`createPattern(30, 1, ${JSON.stringify(forbidAction)})`,ctx);
      return items.slice();
    }
  };
}
for(const saved of [null,"__proto__","constructor","not-a-world"]) assert.equal(environment(saved).world(),"neon");
assert.equal(environment("winter").world(),"winter");
let e=environment("space");
assert.equal(e.select.value,"space");
e.choose("winter"); assert.equal(e.world(),"winter"); assert.equal(e.storage.npr2_world,"winter");
e.ctx.selectedMode="daily"; e.update(); assert.equal(e.world(),"neon"); assert.equal(e.select.disabled,true);
e.choose("space"); assert.equal(e.storage.npr2_world,"winter"); assert.equal(e.world(),"neon");
assert.deepEqual(e.weights(),[1,1,1,1,1]);
e.ctx.selectedMode="classic"; e.update(); assert.equal(e.world(),"winter"); assert.equal(e.select.disabled,false);
e.ctx.gameState="playing"; e.choose("space"); assert.equal(e.world(),"winter");
e=environment(null,true); e.choose("winter"); assert.equal(e.world(),"winter"); // storage blocked, still usable
// Every world keeps the same safe lane/action even though blocked lane obstacles vary.
// Laser stays unavailable at level 0; level 2 introduces it via existing difficulty gate.
for(const world of ["neon","space","winter"]) {
  e=environment(world);
  for(const roll of [0,.31,.52,.71,.86,.999999]) {
    const wave=e.pattern(roll);
    assert.deepEqual(wave.map(x=>x.lane),[0,2]);
    assert.ok(wave.every(x=>x.type!=="laser"));
    const jump=e.pattern(roll,2);
    assert.equal(jump.at(-1).lane,1); assert.equal(jump.at(-1).type,"low");
    const noJump=e.pattern(roll,2,"jump");
    assert.ok(!noJump.some(x=>x.lane===1&&x.type==="low"));
  }
}
console.log("WORLD_LOGIC_OK: persistence, corrupt storage, daily parity, no unavailable obstacle, safe lane preserved");
