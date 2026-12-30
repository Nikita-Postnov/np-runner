/* NP Runner v2: profile-scoped persistence and optimistic, serialized snapshots.
   Client gameplay is not an authoritative anti-cheat server. */
(function (root) {
  "use strict";
  const API="/api/nprunner/v2";
  const clone=v=>JSON.parse(JSON.stringify(v));
  function id() {
    const b=new Uint8Array(18); root.crypto.getRandomValues(b);
    return Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
  }
  async function request(path, data, timeout=3000) {
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),timeout);
    try {
      const options={credentials:"same-origin",cache:"no-store",signal:controller.signal};
      if(data!==undefined){options.method="POST";options.headers={"Content-Type":"application/json"};options.body=JSON.stringify(data);}
      const r=await fetch(API+path,options);
      let value;try{value=await r.json();}catch(_){value={};}
      return {ok:r.ok,status:r.status,value};
    } finally {clearTimeout(timer);}
  }
  class Progress {
    constructor(opts={}) {
      this.storage=opts.storage||root.localStorage;this.request=opts.request||request;
      this.apply=opts.apply||(()=>{});this.status=opts.status||(()=>{});this.profile="guest";
      this.revision=null;this.pending=null;this.queued=null;this.timer=null;this.busy=null;this.ready=false;
    }
    key(key){return "npr3:"+this.profile+":"+key;}
    read(key){try{return JSON.parse(this.storage.getItem(this.key(key))||"null");}catch(_){return null;}}
    write(key,value){try{if(value==null)this.storage.removeItem(this.key(key));else this.storage.setItem(this.key(key),JSON.stringify(value));return true;}catch(_){this.status("Локальная память недоступна");return false;}}
    legacy(keys){
      // Old localStorage was shared by all visitors and defaulted to the owner.
      // Keep old keys intact; copy once to isolated offline guest only.
      try {
        if(this.storage.getItem(this.key("legacy-copied")))return;
        for(const k of keys){const v=this.storage.getItem(k);if(v!==null&&this.storage.getItem(this.key(k))===null)this.storage.setItem(this.key(k),v);}
        this.storage.setItem(this.key("legacy-copied"),"1");
      } catch(_) {}
    }
    persist(){return this.write("sync-pending",this.pending)&&this.write("sync-queued",this.queued);}
    preserve(state){
      const conflicts=this.read("sync-conflicts")||[];
      conflicts.push({time:new Date().toISOString(),state:clone(state)});
      this.write("sync-conflicts",conflicts.slice(-5));
    }
    async open(){
      try {
        const r=await this.request("/state");
        if(!r.ok||!r.value||!r.value.state||!Number.isInteger(r.value.rev)||! /^[A-Za-z0-9_-]{16,80}$/.test(r.value.profile)){this.ready=true;this.status("Гостевой режим · только это устройство");return false;}
        this.profile=r.value.profile;this.revision=r.value.rev;
        this.pending=this.read("sync-pending");this.queued=this.read("sync-queued");
        this.ready=true;
        if(!this.pending&&this.queued&&this.queued.rev!==this.revision){this.preserve(this.queued.state);this.queued=null;this.persist();this.apply(r.value.state,{reason:"conflict"});this.status("Конфликт устройств · локальная копия сохранена");return true;}
        this.apply((this.queued&&this.queued.state)||(this.pending&&this.pending.state)||r.value.state,{reason:"startup"});
        if(this.pending||this.queued)await this.flush();
        else this.status("Прогресс синхронизирован");
        this.retryResults();
        return true;
      }catch(_){this.ready=true;this.status("Гость · нет связи с сервером");return false;}
    }
    mark(state){
      if(!this.ready||this.profile==="guest")return;
      this.queued={rev:this.pending?this.pending.rev+1:this.revision,state:clone(state)};this.persist();
      clearTimeout(this.timer);this.timer=setTimeout(()=>this.flush(),350);
    }
    flush(){
      if(this.busy)return this.busy;
      if(this.profile==="guest")return Promise.resolve();
      const task=this._flush().finally(()=>{this.busy=null;if(this.queued&&!this.pending){clearTimeout(this.timer);this.timer=setTimeout(()=>this.flush(),350);}});
      this.busy=task;return task;
    }
    async _flush(){
      if(!this.pending){
        if(!this.queued)return;
        this.pending={rev:this.queued.rev,mutation:id(),state:this.queued.state};this.queued=null;
      }
      this.persist();const sent=this.pending;
      try{
        const r=await this.request("/state",sent);
        if(r.status===409&&r.value&&r.value.state&&Number.isInteger(r.value.rev)){
          this.preserve((this.queued&&this.queued.state)||sent.state);this.pending=null;this.queued=null;this.revision=r.value.rev;
          this.persist();this.apply(r.value.state,{reason:"conflict"});this.status("Конфликт устройств · локальная копия сохранена");return;
        }
        if(!r.ok||!r.value||!r.value.state||!Number.isInteger(r.value.rev)){
          this.status(r.status===401?"Вход истёк · изменения сохранены локально":"Ожидание синхронизации · копия на устройстве");return;
        }
        this.pending=null;this.revision=r.value.rev;
        // A replay might be acknowledged after another device changed the
        // revision. Never rebase queued spendables against unknown changes.
        const conflict=r.value.rev!==sent.rev+1&&!!this.queued;
        if(conflict){this.preserve(this.queued.state);this.queued=null;this.status("Конфликт устройств · локальная копия сохранена");}
        else this.status("Прогресс синхронизирован");
        this.persist();
        if(!this.queued)this.apply(r.value.state,{reason:conflict?"conflict":"ack"});
      }catch(_){this.status("Нет связи · изменения сохранены локально");}
    }
    async startDaily(){
      const day=new Date().toISOString().slice(0,10), fallback={day,seed:"nprunner-daily-v1:"+day,runId:null};
      if(this.profile==="guest")return fallback;
      try {const r=await this.request("/run/start",{mode:"daily",nonce:id()});if(r.ok&&r.value.runId&&r.value.seed)return r.value;}catch(_){}
      this.status("Рейтинг недоступен · локальная попытка");return fallback;
    }
    async retryResults(){
      if(this.profile==="guest"||this.resultBusy)return false;
      this.resultBusy=true;let allOk=true;
      try{
        const pending=this.read("rating-pending")||[];
        for(const data of pending){
          try{const r=await this.request("/run/finish",data);if(r.ok){const fresh=(this.read("rating-pending")||[]).filter(x=>x.runId!==data.runId);this.write("rating-pending",fresh);}
          else{allOk=false;if(r.status===400||r.status===404||r.status===409){this.preserve({ratingResult:data});this.write("rating-pending",(this.read("rating-pending")||[]).filter(x=>x.runId!==data.runId));}}}
          catch(_){allOk=false;break;}
        }
        return allOk;
      }finally{this.resultBusy=false;}
    }
    async finishDaily(context,score,coins,durationMs){
      if(!context||!context.runId)return false;
      const data={runId:context.runId,score:Math.max(0,Math.floor(score)),coins:Math.max(0,Math.floor(coins)),durationMs:Math.max(0,Math.floor(durationMs))};
      const pending=this.read("rating-pending")||[];if(!pending.some(x=>x.runId===data.runId)){pending.push(data);this.write("rating-pending",pending.slice(-20));}
      return this.retryResults();
    }
  }
  // Deterministic daily route plan independent of player actions or device RNG.
  function dailyPattern(seed,index,prevLane) {
    let n=2166136261;
    const value=seed+":"+index;
    for(let i=0;i<value.length;i++){n^=value.charCodeAt(i);n=Math.imul(n,16777619)>>>0;}
    const change=[-1,0,1][n%3];
    const safeLane=Math.max(0,Math.min(2,prevLane+change));
    const action=index<2?"open":(["open","open","jump","slide"][(n>>>9)%4]);
    const wall=["tall","train","pillar"][(n>>>16)%3];
    return {safeLane,action,wall,gap:32+((n>>>24)%8)};
  }
  root.NPRProgress={Progress,request,dailyPattern};
  if(typeof module!=="undefined"&&module.exports)module.exports=root.NPRProgress;
})(typeof globalThis!=="undefined"?globalThis:window);
