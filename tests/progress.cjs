const {test}=require("node:test");
const assert=require("node:assert/strict");
const {webcrypto}=require("node:crypto");
if(!global.crypto)global.crypto=webcrypto;
const {Progress,dailyPattern}=require("../js/progress.js");
class Memory{
  constructor(){this.m=new Map();}
  getItem(k){return this.m.has(k)?this.m.get(k):null;}
  setItem(k,v){this.m.set(k,String(v));}
  removeItem(k){this.m.delete(k);}
}
const profile="random_profile_id_123456";
const state={wallet:100,consumables:{revive:3}};
const rsp=(rev,st=state)=>({ok:true,status:200,value:{profile,rev,state:st}});
function clear(p){clearTimeout(p.timer);}
test("guest migration stays scoped, no unauthorized writes",async()=>{
  const storage=new Memory();storage.setItem("npr2_wallet","700");let calls=0;
  const p=new Progress({storage,request:async()=>{calls++;return {ok:false,status:401,value:{}};}});
  p.legacy(["npr2_wallet"]);assert.equal(storage.getItem(p.key("npr2_wallet")),"700");
  assert.equal(await p.open(),false);p.mark({wallet:1});await p.flush();
  assert.equal(calls,1);assert.equal(p.profile,"guest");
});
test("verified state replaces rather than max-merges spendables",async()=>{
  const storage=new Memory(),applied=[];let calls=0;
  const p=new Progress({storage,apply:(st,meta)=>applied.push([st,meta.reason]),request:async(_,data)=>{
    calls++;if(calls===1)return rsp(0);
    assert.equal(data.rev,0);assert.equal(data.state.wallet,70);assert.equal(data.state.consumables.revive,2);
    return rsp(1,data.state);
  }});
  await p.open();p.mark({wallet:70,consumables:{revive:2}});clear(p);await p.flush();
  assert.equal(applied.at(-1)[0].wallet,70);assert.equal(applied.at(-1)[1],"ack");assert.equal(p.revision,1);
});
test("conflict during gameplay passes conflict reason and retains local copy",async()=>{
  const storage=new Memory(),applied=[];let calls=0,mode="playing";
  const p=new Progress({storage,apply:(st,meta)=>{applied.push(st);if(meta.reason==="conflict")mode="menu";},request:async()=>++calls===1?rsp(0):{ok:false,status:409,value:{profile,rev:2,state:{wallet:15,consumables:{revive:0}}}}});
  await p.open();p.mark({wallet:130,consumables:{revive:3}});clear(p);await p.flush();
  assert.equal(mode,"menu");assert.equal(applied.at(-1).wallet,15);assert.equal(p.read("sync-conflicts")[0].state.wallet,130);assert.equal(p.pending,null);
});
test("session expiry retains pending exact mutation for re-login; no fallback owner",async()=>{
  const storage=new Memory();let first=true,submitted;
  const p=new Progress({storage,request:async(_,data)=>{if(first){first=false;return rsp(0);}submitted=data;return {ok:false,status:401,value:{}};}});
  await p.open();p.mark({wallet:25,consumables:{revive:1}});clear(p);await p.flush();
  assert.equal(p.profile,profile);assert.deepEqual(p.read("sync-pending"),submitted);
  const p2=new Progress({storage,request:async(_,data)=>data?rsp(1,data.state):rsp(0)});
  await p2.open();assert.equal(p2.pending,null);assert.equal(p2.revision,1);
});
test("queued stale snapshot on reload is not rebased or sent",async()=>{
  const storage=new Memory();let calls=0;
  storage.setItem("npr3:"+profile+":sync-queued",JSON.stringify({rev:1,state:{wallet:999}}));
  const p=new Progress({storage,request:async()=>{calls++;return rsp(4,{wallet:12});}});
  await p.open();assert.equal(calls,1);assert.equal(p.read("sync-conflicts")[0].state.wallet,999);
});
test("daily route fixed sequence, adjacent safe lane, different seed varies",()=>{
  function route(seed){let lane=1;return Array.from({length:100},(_,i)=>{const a=dailyPattern(seed,i,lane);assert.ok(Math.abs(a.safeLane-lane)<=1);lane=a.safeLane;return a;});}
  const a=route("nprunner-daily-v1:2026-12-30");assert.deepEqual(a,route("nprunner-daily-v1:2026-12-30"));
  assert.notDeepEqual(a,route("nprunner-daily-v1:2026-12-31"));
});
