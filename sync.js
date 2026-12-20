(() => {
'use strict';
// 三方均为 {stats,course,studio,at} 的 JSON 快照，at 是练习发生的毫秒时间。
// base 为上次两端共同确认的版本。没有共同版本的旧记录只能按内容去重。
// 本函数不改输入、不读设备时钟、不联网。无效数据抛错，调用方应保留本机副本。
function mergePractice(base,local,remote){
  const invalid=()=>{throw new Error('同步记录格式异常，已保留本机记录。')};
  const dict=x=>x&&typeof x==='object'&&!Array.isArray(x);
  const n=x=>x==null?0:Number.isSafeInteger(x)&&x>=0?x:invalid();
  const array=x=>x==null?[]:Array.isArray(x)?x:invalid();
  const date=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x);
  const inputs=['piano','screen'],kinds=['solo','listen','phrase','real','mic'];
  const rows=(...xs)=>new Set(xs.flatMap(x=>Object.keys(x||{})));
  const key=x=>JSON.stringify(x,(_,v)=>dict(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
  const same=(a,b)=>a===b||key(a)===key(b);
  const uniq=(xs,fn=key)=>Array.from(new Map(xs.map(v=>[fn(v),v])).values());
  const sig=q=>[q.high?'G':'F',q.notes.join('.'),q.base??'',q.half??2].join('/');
  function read(o){
    if(o==null)return {};
    if(!dict(o))invalid();
    const x=JSON.parse(JSON.stringify(o),(k,v)=>{
      if(['__proto__','constructor','prototype'].includes(k)||/[<>]/.test(k)||
         typeof v==='string'&&/[<>]/.test(v))invalid();
      return v;
    });
    for(const part of [x.stats,x.course,x.studio])if(part!=null&&!dict(part))invalid();
    const s=x.stats,c=x.course;
    for(const d of [s?.days,s?.due,c?.book,c?.barsDone])if(d!=null&&!dict(d))invalid();
    for(const k of kinds)for(const row of array(s?.due?.[k]))if(!date(row?.date)||!validQuestion(row.q))invalid();
    array(s?.recent);
    for(const [day,v] of Object.entries(s?.days||{})){
      if(!date(day)||!dict(v))invalid();
      n(v.total);n(v.right);n(v.best);
      if(!v.parts&&v.total){
        v.parts={solo:{total:v.total,right:v.right||0,help:0,wrong:v.total-(v.right||0),beat:0,
          list:array(v.errors).map(q=>({notes:[q.i],high:q.high})),retest:0,passed:0}};
        v.legacy=true;
      }
      if(v.parts!=null&&!dict(v.parts))invalid();
      for(const p of Object.values(v.parts||{})){
        if(!dict(p)||!array(p.list).every(validQuestion))invalid();
        for(const field of counts)n(p[field]);
      }
    }
    const isNote=i=>Number.isInteger(i)&&i>=0&&i<15;
    if(c?.deck){
      const deck=array(c.deck),answers=array(c.results);
      if(!deck.length||deck.length>=40||n(c.cursor)>deck.length||answers.length<n(c.cursor)||
        answers.length>n(c.cursor)+1||!deck.every(q=>validQuestion(q)&&(!q.pick||
          array(q.choices).length===3&&q.choices.every(isNote))))invalid();
    }
    if(c&&(n(c.level)>6||n(c.run?.best)>15||array(c.run?.keys).length>15||
      !array(c.run?.keys).every(isNote)||c.focus&&!/^(?:G\/(?:[789]|1[0-4])|F\/[0-7])\/$/.test(c.focus)))invalid();
    for(const entry of Object.values(c?.book||{})){
      if(!dict(entry)||entry.due!=null&&!date(entry.due))invalid();
      if(!array(entry.lastPeers).every(isNote))invalid();
      for(const k of [...spotCounts,'passes','width','slowLimit','slowMs'])n(entry[k]);
      for(const k of ['practiced','firstPass','lastPass'])if(entry[k]!=null&&!date(entry[k]))invalid();
      for(const input of inputs)for(const t of array(entry.times?.[input]))n(t);
    }
    const phrase=xs=>Array.isArray(xs)&&xs.every(i=>Number.isInteger(i)&&i>=3&&i<=7);
    if(!array(x.studio?.exposed).every(phrase))invalid();
    for(const input of inputs)for(const r of array(x.studio?.[input])){
      if(!dict(r)||!date(r.date)||r.id!=null&&typeof r.id!=='string')invalid();
      for(const notes of [r.xs,r.ys])if(!phrase(notes)||notes.length!==7)invalid();
      for(const p of [r.focus,r.aim])if(!dict(p)||!phrase([p.a,p.b])||!Math.abs(p.a-p.b)||
        Math.abs(p.a-p.b)>2||![1,2].includes(p.beats))invalid();
      for(const t of [r.bpm,r.next])if(n(t)<40||t>76)invalid();
      n(r.at);n(r.seconds);
    }
    return x;
  }
  function validQuestion(q){
    return dict(q)&&Array.isArray(q.notes)&&[1,3,4].includes(q.notes.length)&&
      q.notes.every(i=>Number.isInteger(i)&&i>=0&&i<15)
  }
  const counts=['total','right','wrong','help','beat','retest','passed'];
  const spotCounts=['attempts','hits','picks','picked'];
  const b=read(base),l=read(local),r=read(remote);
  // 对时间相同的旧档优先保留云端的原有顺序。
  const [old,now]=n(l.at)>n(r.at)?[r,l]:[l,r];
  const delta=(v,a,c)=>n(v)+Math.max(0,n(a)-n(v))+Math.max(0,n(c)-n(v));
  const unchanged=(v,a,c)=>!a?c||v:!c?a:same(v,a)?c:same(v,c)?a:null;
  // 配对后的同一天，首题都答对也可能是两次练习。时间和内容均相同才视为重放。
  const duplicate=(v,a,c)=>same(a,c)&&(!base||l.at===r.at);
  function mergeDay(v,a,c){
    const one=unchanged(v,a,c);
    if(one||duplicate(v,a,c))return one||c;
    const d={...c,parts:{},total:0,right:0,best:Math.max(n(a.best),n(c.best),n(v?.best)),
      errors:uniq([...array(a.errors),...array(c.errors)])};
    if(a.legacy)d.legacy=true;
    for(const k of kinds){
      const prev=v?.parts?.[k],u=a.parts?.[k],w=c.parts?.[k];
      const part=unchanged(prev,u,w);
      if(!part&&!u&&!w)continue;
      if(part||duplicate(v,u,w))d.parts[k]=part||w;
      else{
        const merged={list:uniq([...array(u.list),...array(w.list)],sig)};
        for(const f of counts)merged[f]=delta(prev?.[f],u[f],w[f]);
        d.parts[k]=merged;
      }
      d.total+=n(d.parts[k].total);d.right+=n(d.parts[k].right);
    }
    return d;
  }
  // 队列中已独立复查通过的条目可以被删除。若另一端又答错，保留新错题。
  function mergeQueue(v,a,c){
    const map=xs=>new Map(array(xs).map(e=>[sig(e.q),e]));
    const [prev,u,w]=[v,a,c].map(map),out=[];
    for(const id of new Set([...u.keys(),...w.keys()])){
      const p=prev.get(id),x=u.get(id),y=w.get(id);
      const entry=same(x,p)?y:same(y,p)?x:!y||x&&x.date>y.date?x:y;
      if(entry)out.push(entry);
    }
    return out.sort((i,j)=>i.date.localeCompare(j.date));
  }
  function stats(v,a,c){
    // 旧标签页可能再次保存更早的统计，累计答题数不应随之减少。
    if(v?.days)for(const x of [a,c]){
      if(!x?.days)continue;
      for(const [day,d] of Object.entries(v.days)){
        if(n(x.days[day]?.total)<n(d.total))x.days[day]=d;
      }
    }
    const one=unchanged(v,a,c);
    if(!a||!c||duplicate(v,a,c))return one||c||null;
    if(one&&Object.keys(v?.days||{}).every(k=>one.days?.[k]))return one;
    const out={...a,...c,days:{},due:{}};
    for(const k of rows(v?.days,a.days,c.days))out.days[k]=mergeDay(v?.days?.[k],a.days?.[k],c.days?.[k]);
    for(const k of kinds)out.due[k]=mergeQueue(v?.due?.[k],a.due?.[k],c.due?.[k]);
    out.recent=uniq([...array(c.recent).reverse(),...array(a.recent).reverse()]).slice(0,32).reverse();
    return out;
  }
  // 找出滚动窗口里新增加的后缀，保留时间恰好相同的不同次换键。
  function samples(v,u,w){
    const added=xs=>{
      let i=Math.min(v.length,xs.length);
      while(i&&!same(v.slice(-i),xs.slice(0,i)))i--;
      return xs.slice(i);
    };
    return [...v,...added(u),...added(w)].slice(-5);
  }
  function spot(v,a,c,preferA){
    const one=unchanged(v,a,c);
    if(one||duplicate(v,a,c))return one||c;
    // 熟练状态必须取同一条记录，避免旧的慢答、错题标记复活。
    const status=x=>[x?.passes,x?.checkedFour,x?.fix,x?.slowLimit,x?.compareAgain,x?.due,x?.width];
    const va=same(status(v),status(a)),vc=same(status(v),status(c));
    const winner=va!==vc?(va?c:a):preferA?a:c;
    const out={...winner};
    if(a.seen||c.seen)out.seen=true;
    const first=[v?.firstPass,a.firstPass,c.firstPass].filter(date).sort()[0];
    if(first)out.firstPass=first;
    for(const k of spotCounts)out[k]=delta(v?.[k],a[k],c[k]);
    if(a.times||c.times){
      out.times={};
      for(const k of inputs){
        const prev=array(v?.times?.[k]),u=array(a.times?.[k]),w=array(c.times?.[k]);
        if(u.length||w.length)out.times[k]=same(u,w)&&!v?w:samples(prev,u,w);
      }
    }
    return out;
  }
  function course(v,a,c){
    // 本组的 cursor 会重置，用每音的累计次数判断是否保存了已经落后的旧副本。
    const behind=x=>v&&x&&Object.keys(v.book||{}).some(k=>spotCounts.some(f=>
      n(x.book?.[k]?.[f])<n(v.book[k][f])))&&
      !Object.keys(x.book||{}).some(k=>spotCounts.some(f=>n(x.book[k][f])>n(v.book?.[k]?.[f])));
    if(behind(a))a=v;
    if(behind(c))c=v;
    const one=unchanged(v,a,c);
    if(!a||!c||duplicate(v,a,c))return one||c||null;
    const stage=x=>{
      const book=Object.values(x.book||{});
      const learned=book.filter(s=>s.firstPass||s.passes).length+Object.values(x.barsDone||{}).filter(Boolean).length;
      const trials=book.reduce((total,s)=>total+n(s.attempts)+n(s.picks)+Number(!!s.seen),0);
      return [n(x.run?.best),learned,n(x.level),trials,n(x.cursor),array(x.results).length];
    };
    const score=(x,y)=>{
      const other=stage(y);
      return stage(x).map((v,i)=>v-other[i]).find(k=>k)||0;
    };
    const order=score(a,c);
    // 更新日期、查看题面和后台暂停都不能把未答的新题算作一次练习。
    const active=x=>stage(x).some(Boolean);
    if(active(a)!==active(c))return active(a)?a:c;
    if(one)return one;
    const moved=x=>!v?active(x):score(x,v)||x.assisted!==v.assisted||
      !same(x.results,v.results)||x.settled!==v.settled||x.task!==v.task&&v.settled;
    const sameDeck=a.task===c.task&&a.focus===c.focus&&same(a.deck?.map(sig),c.deck?.map(sig));
    const preferA=!v?order>0:!!moved(a)!==!!moved(c)?!!moved(a):
      a.task==='range'&&c.task==='range'&&a.run?.best!==c.run?.best?order>0:
      sameDeck&&a.cursor!==c.cursor?a.cursor>c.cursor:old.at===now.at&&order>0;
    const owner=preferA?a:c;
    const out={...owner,book:{},barsDone:{...a.barsDone,...c.barsDone}};
    for(const k of rows(a.barsDone,c.barsDone))if(a.barsDone?.[k]||c.barsDone?.[k])out.barsDone[k]=true;
    for(const k of rows(v?.book,a.book,c.book))out.book[k]=spot(v?.book?.[k],a.book?.[k],c.book?.[k],preferA);
    out.turn=Math.max(n(a.turn),n(c.turn));
    if(a.run||c.run)out.run=n(a.run?.best)>n(c.run?.best)?a.run:n(c.run?.best)>n(a.run?.best)?c.run:owner.run||a.run||c.run;
    return out;
  }
  function studio(v,a,c){
    if(!a&&!c&&!v)return null;
    const out={...(c||a||v)};
    for(const k of inputs){
      const bag=new Map();
      for(const e of [...array(c?.[k]),...array(a?.[k]),...array(v?.[k])]){
        const id=e.id?'i'+e.id:'v'+key(e);
        if(!bag.has(id))bag.set(id,e);
      }
      out[k]=[...bag.values()].sort((x,y)=>y.date.localeCompare(x.date)||n(y.at)-n(x.at)).slice(0,80);
    }
    out.exposed=uniq([...array(c?.exposed),...array(a?.exposed),...array(v?.exposed)]).slice(0,80);
    return out;
  }
  return {stats:stats(b.stats,old.stats,now.stats),course:course(b.course,old.course,now.course),
    studio:studio(b.studio,old.studio,now.studio),at:Math.max(n(b.at),n(old.at),n(now.at))};
}

const endpoint='https://piano-practice-sync-mb-574aa6.ripehummingbird.chatgpt.site/v1/sync';
const adapter=window.pianoSyncAdapter;
const keys={stats:'piano.reading.v1',course:'piano.reading.course.v3',studio:'piano-studio-01'};
const metaKey='piano.sync.v1',touchKey='piano.sync.at',backupKey='piano.sync.before.v1';
const read=k=>JSON.parse(localStorage.getItem(k)), write=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
const meta=()=>read(metaKey);
const stamp=()=>Number(localStorage.getItem(touchKey)||0);
const fields=Object.keys(keys);
const error=message=>{throw new Error(message)};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const prefKeys=['mode','sound','labels','bpm'];
function snapshot(){
  const stats=read(keys.stats),studio=read(keys.studio);
  if(stats)for(const k of prefKeys)delete stats[k];
  if(studio)delete studio.input;
  return {stats,course:read(keys.course),studio,at:stamp()};
}
function backup(){
  if(!localStorage.getItem(backupKey)){
    write(backupKey,Object.fromEntries(fields.map(k=>[keys[k],read(keys[k])])));
  }
}
function restorePrefs(k,value){
  const prior=read(keys[k]);
  if(k==='stats'){
    const prefs={mode:'mix',sound:true,labels:true,bpm:50};
    for(const p of prefKeys)if(prior?.[p]!==undefined)prefs[p]=prior[p];
    return {...value,...prefs};
  }
  if(k==='studio')return {...value,input:prior?.input||'piano'};
  return value;
}
// Write the agreed version last. Roll back even on a partial quota error.
function commit(state,local,agreed,version){
  const changed={},undo=new Map();
  function set(key,value){
    undo.set(key,localStorage.getItem(key));
    write(key,value);
  }
  try{
    for(const k of fields){
      changed[k]=!!agreed[k]&&!same(local[k],agreed[k]);
      if(changed[k])set(keys[k],restorePrefs(k,agreed[k]));
    }
    set(touchKey,agreed.at);
    set(metaKey,{secret:state.secret,base:agreed,version,when:Date.now()});
  }catch(e){
    for(const [k,v] of Array.from(undo).reverse()){
      if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v);
    }
    throw e;
  }
  if(fields.some(k=>changed[k]))adapter.apply(changed);
}
const random=n=>crypto.getRandomValues(new Uint8Array(n));
const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
const utf8=new TextEncoder();
async function credentials(secret){
  const hash=async label=>new Uint8Array(await crypto.subtle.digest('SHA-256',utf8.encode(label+secret)));
  const token=hex(await hash('piano-auth-v1:'));
  const key=await crypto.subtle.importKey('raw',await hash('piano-data-v1:'),'AES-GCM',false,['encrypt','decrypt']);
  return {token,key};
}
async function seal(value,key){
  const iv=random(12);
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,utf8.encode(JSON.stringify(value)));
  const data=new Uint8Array(encrypted.byteLength+12);
  data.set(iv);data.set(new Uint8Array(encrypted),12);
  let bytes='';
  for(let i=0;i<data.length;i+=8192)bytes+=String.fromCharCode(...data.subarray(i,i+8192));
  return btoa(bytes);
}
async function openPacket(packet,key){
  try{
    const bytes=Uint8Array.from(atob(packet),c=>c.charCodeAt(0));
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12)},key,bytes.subarray(12));
    return JSON.parse(new TextDecoder().decode(plain));
  }catch{error('无法读取加密存档，已保留本机记录。')}
}
// Only the HTTP exchange races its timer. Late responses cannot resume a merge.
let deadline=0,progress='',retryScan=false,scanConfirmed=false;
function reportSyncStep(text){
  progress=text;
  if(running&&box.open&&page==='joining')$('#pStatus').textContent=text;
}
async function api(op,token,extra={}){
  const body=JSON.stringify({op,token,...extra});
  const phase={claim:'验证二维码',read:'读取云端记录',save:'保存练习记录',offer:'生成二维码'}[op];
  const remaining=deadline&&op!=='cancel'?deadline-Date.now():12000;
  if(remaining<=0)error('同步超时，已保留本机记录。');
  if(running&&phase)reportSyncStep('正在'+phase+'…');
  const control=new AbortController();
  let timer;
  const timeout=new Promise((_,reject)=>{
    timer=setTimeout(()=>{
      reject(new Error((phase||'同步')+'超时。请检查网络，本机记录已保留。'));
      control.abort();
    },Math.min(12000,remaining));
  });
  const request=async()=>{
    const response=await fetch(endpoint,{method:'POST',body,signal:control.signal,
      headers:{'Content-Type':'text/plain'},credentials:'omit',cache:'no-store',
      referrerPolicy:'no-referrer',redirect:'error',keepalive:body.length<58000&&(op==='cancel'||window.document?.hidden===true)});
    if(response.status===409)return {stale:true};
    if(response.status===403)error('同步服务拒绝了这次访问。练习记录保留在本机。');
    if(response.status===404&&op==='claim')return {expired:true};
    if(response.status===413)error('记录较大，暂时无法同步。原记录仍在本机。');
    if(!response.ok)error('暂时连不上同步服务，练习会先保存在本机。');
    return await response.json();
  };
  try{
    return await Promise.race([request(),timeout]);
  }catch(e){
    if(running&&(e?.name==='TypeError'||e?.name==='SyntaxError'))error((phase||'同步')+'失败。请确认当前网络可以访问同步服务。');
    throw e;
  }finally{clearTimeout(timer)}
}
const alphabet='23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
// The fragment is consumed locally. Never put the invitation in a query,
// a remote image request or an analytics event.
function qrUrl(code,studio=false){
  return 'https://lamdba0602.github.io/piano-reading/'+(studio?'studio.html':'')+'?pair=qr&v=5#join='+code;
}
function scanCode(search,hash){
  if(search!=='?pair=qr'&&search!=='?pair=qr&v=5')return null;
  const code=hash.startsWith('#join=')?hash.slice(6):'';
  return code.length===12&&[...code].every(c=>alphabet.includes(c))?code:'';
}
function hasPractice(){
  if(meta()||stamp())return true;
  const {course:c,stats:s,studio:r}=snapshot();
  return !!(c?.cursor||c?.results?.length||c?.assisted||c?.level||c?.run?.best||
    Object.values(c?.book||{}).some(entry=>Object.keys(entry).some(k=>k!=='lastPeers'))||
    Object.values(c?.barsDone||{}).some(Boolean)||
    Object.values(s?.days||{}).some(d=>d.total)||Object.values(s?.due||{}).some(q=>q.length)||
    r?.piano?.length||r?.screen?.length||r?.exposed?.length||
    localStorage.getItem('piano.reading.course.v2')||localStorage.getItem('piano.reading.course.v1'));
}
function drawQr(canvas,url){
  const QR=window.qrcodegen.QrCode;
  const qr=QR.encodeText(url,QR.Ecc.QUARTILE);
  const margin=4,side=qr.size+2*margin,scale=12;
  canvas.width=canvas.height=side*scale;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#000';
  for(let y=0;y<qr.size;y++)for(let x=0;x<qr.size;x++){
    if(qr.getModule(x,y))ctx.fillRect((x+margin)*scale,(y+margin)*scale,scale,scale);
  }
}
const cleanCode=s=>s.normalize('NFKC').toUpperCase().replace(/[\s\u200B\u2010-\u2015-]/g,'');
function validateCode(raw){
  const code=cleanCode(raw);
  if(code.length!==12||[...code].some(c=>!alphabet.includes(c)))error('请输入 12 位配对码，字母不分大小写。');
  if(code===invitation?.code)error('这是本机的配对码，请输入另一台设备显示的码。');
  return code;
}
let invitation;
async function offer(){
  const code=Array.from(random(12),n=>alphabet[n%32]).join('');
  const {secret}=meta(),{token}=await credentials(secret);
  const {token:ticket,key}=await credentials('pair:'+code);
  const ack=hex(random(16)),expires=Date.now()+300000;
  await api('offer',token,{ticket,envelope:await seal({secret,ack},key)});
  invitation={token,ticket,expires,code,ack};
}
function revoke(){
  if(!invitation)return;
  const {token,ticket}=invitation;
  invitation=null;
  api('cancel',token,{ticket}).catch(()=>{});
}
const attemptKey='piano.sync.join-attempt.v1';
async function profileOf(secret){
  const {token}=await credentials(secret);
  return (await credentials('previous:'+token)).token;
}
async function connect(code,confirmed=false){
  let old=meta();
  if(code===undefined){
    if(old)error('这台设备已开启同步。');
    backup();
    write(metaKey,{secret:hex(random(32)),base:null,version:0,create:true});
    return sync();
  }
  code=validateCode(code);
  if(old&&!confirmed)error('本机已开启同步，请确认后再合并。');
  if(adapter.busy())error('请先完成当前练习，再输入配对码。');
  if(old&&dirty(old)){
    await sync();
    old=meta();
    if(!old||dirty(old)||deferred)error('本机还有待同步记录，请稍后再试。');
  }
  backup();
  const {token,key}=await credentials('pair:'+code);
  const res=await api('claim',token);
  retryScan=false;
  if(res.expired)error('配对码无效、已使用或已过期。请在另一台设备上重新生成。');
  const {secret,ack}=await openPacket(res.envelope,key);
  if(!/^[a-f0-9]{32}$/.test(ack)||!/^[a-f0-9]{64}$/.test(secret))error('配对码无效。');
  const profile=await profileOf(secret);
  const last=read('piano.sync.previous'),attempt=read(attemptKey);
  const prior=old?.secret===secret?old:last?.profile===profile?last:null;
  const state={secret,ack,base:prior?.base||null,version:prior?.version||0};
  if(attempt?.profile===profile)state.pending=attempt.pending;
  const previous=old&&old.secret!==secret&&old.base?
    {profile:await profileOf(old.secret),base:old.base,version:old.version}:null;
  // Leave the original connection active until the new profile confirms
  // the merge. A retry after a lost response can verify the write receipt.
  const join={from:old?.secret,state,profile,previous};
  await reconcile(join);
  if(!join.done)error('配对还未完成，请在另一台设备上重新生成配对码。');
  revoke();
  localStorage.removeItem(attemptKey);
}
async function disconnect(){
  const state=meta();
  if(!state)return;
  revoke();
  const profile=await profileOf(state.secret);
  if(state.base)write('piano.sync.previous',{profile,base:state.base,version:state.version});
  localStorage.removeItem(metaKey);
}


// A lost response does not tell us whether the server committed the write.
// Keep the local side of the merge until its receipt is acknowledged.
const dirty=m=>!m.base||m.pending||m.ack||stamp()!==m.base.at;
let deferred=false;
async function sync(){return reconcile(null)}
async function reconcile(join){
  const current=()=>join?(meta()?.secret===join.from?join.state:null):meta();
  for(let attempt=0;attempt<5;attempt++){
    const m=current();
    if(!m)return;
    const {token,key}=await credentials(m.secret);
    let base=m.base,version=m.version,remote=base;
    let mustSave=!!m.create,ack=m.ack;
    if(m.pending||(!m.create&&(!dirty(m)||!base||ack))){
      const cloud=await api('read',token,{version});
      if(!Number.isSafeInteger(cloud.version)||(!cloud.version&&!m.create)||cloud.version<version)error('云端存档暂不可用，已保留本机记录。');
      if(!join&&invitation&&cloud.receipts.includes(invitation.ack))invitation.paired=true;
      if(ack&&cloud.receipts.includes(ack))ack=null;
      if(cloud.version===version&&!dirty(m)){
        if(meta()?.secret===m.secret)write(metaKey,{...m,when:Date.now()});
        deferred=false;
        return;
      }
      if(cloud.version!==version){
        mustSave=false;
        version=cloud.version;
        remote=await openPacket(cloud.packet,key);
        if(!remote||!Number.isSafeInteger(remote.at))error('同步记录格式异常，已保留本机记录。');
      }
      if(m.pending&&cloud.receipts.includes(m.pending.id))base=m.pending.local;
    }
    if(current()?.secret!==m.secret)return;
    const local=snapshot();
    const hasChanges=!base||local.at!==base.at;
    let agreed;
    if(!hasChanges){
      agreed=mergePractice(null,null,remote);
    }else{
      agreed=mergePractice(base,local,remote);
      mustSave=mustSave||!same(agreed,remote);
    }
    const incoming=fields.some(k=>agreed[k]&&!same(local[k],agreed[k]));
    if(incoming&&adapter.busy()){deferred=true;return}
    if(mustSave||ack){
      mustSave=true;
      const id=ack||hex(random(16)),packet=await seal(agreed,key);
      if(current()?.secret!==m.secret)return;
      const pending={id,local};
      if(join){
        write(attemptKey,{profile:join.profile,pending});
        join.state={...m,pending};
      }else write(metaKey,{...m,pending});
      const saved=await api('save',token,{version,id,packet});
      if(saved.stale||saved.duplicate)continue;
      if(saved.version!==version+1)error('云端尚未确认这次保存，请稍后重试。');
      version=saved.version;
    }
    if(current()?.secret!==m.secret)return;
    if(stamp()!==local.at){
      // More answers arrived while saving. Keep them on screen and use the
      // acknowledged snapshot as the next base, or reconcile via its receipt.
      if(!join&&mustSave&&!incoming){
        write(metaKey,{secret:m.secret,base:agreed,version,when:Date.now()});
        queue(200);return;
      }
      continue;
    }
    if(incoming&&adapter.busy()){deferred=true;return}
    if(join?.previous)write('piano.sync.previous',join.previous);
    commit(m,local,agreed,version);
    if(join)join.done=true;
    deferred=false;return;
  }
  error('两台设备正在同时保存，稍后会自动重试。');
}
let checked=false,running=false,queued,again=false,message='',lastAction=0,failed=false;
function queue(ms=350){
  clearTimeout(queued);
  queued=setTimeout(auto,ms);
}
function edited(){
  try{
    write(touchKey,Math.max(Date.now(),stamp()+1));
    if(!localStorage.getItem(metaKey))return;
    lastAction=Date.now();
    queue();
    if(!document.hidden&&button.dataset.state!=='wait'){
      button.dataset.state='wait';
      button.querySelector('span').textContent='同步中';
    }
  }catch{failed=true}
}
// Input mode belongs to this browser, not to the shared practice snapshot.
function preferInput(mode){
  if(mode!=='screen'&&mode!=='piano')return;
  try{localStorage.setItem('piano.input.v1',mode)}catch{}
}
window.PianoSync={edited,preferInput};
function describe(e){
  if(e?.name==='QuotaExceededError')return '浏览器的存储空间不足，请保留本机的网站数据。';
  if(e?.name==='SecurityError')return '浏览器未允许保存数据，请使用普通窗口打开。';
  if(e?.name==='Error'&&/[\u4e00-\u9fa5]/.test(e.message))return e.message;
  return '同步暂时中断。记录保留在本机，联网后会自动重试。';
}
async function withSyncLock(action){
  if(!navigator.locks?.request)return action();
  const control=new AbortController();
  let timer;
  const timeout=new Promise((_,reject)=>{
    timer=setTimeout(()=>{
      reject(new Error('等待本机同步超时。请关闭这台设备上其他识谱和视奏标签页，再试一次。'));
      control.abort();
    },4000);
  });
  try{
    const request=navigator.locks.request('piano-records-sync',{signal:control.signal},()=>{
      clearTimeout(timer);
      if(!control.signal.aborted)return action();
    });
    return await Promise.race([request,timeout]);
  }finally{clearTimeout(timer)}
}
async function run(action,done){
  if(running){again=true;return}
  running=true;failed=false;message='';
  deadline=Date.now()+25000;
  progress='正在等待本机其他练习页完成同步…';
  paint();
  try{
    if(!window.crypto?.subtle)error('请通过 HTTPS 在新版浏览器里打开练习网页。');
    await withSyncLock(async()=>{
      reportSyncStep('正在准备本机记录…');
      await action();
    });
    checked=true;
    if(invitation?.paired&&!deferred){
      invitation=null;
      paired(true);
    }else done?.();
  }catch(e){
    failed=true;message=describe(e);
    try{
      if(box.open&&page==='joining'){
        if(!retryScan)pendingScan=null;
        render(retryScan?'retry-scan':'scan-error');
      }else if(box.open&&meta()&&$('#pCreate')&&!invitation)render();
    }catch{}
  }finally{
    running=false;deadline=0;progress='';
    paint();
    if(again){again=false;queue(100)}
  }
}
async function auto(){
  try{if(!meta()||(box.open&&(input.value||pendingScan||page==='probe')))return}catch{return}
  if(running){again=true;return}
  await run(sync);
}


// Shared controls for both practice pages. Nothing is sent before opt-in.
const $=selector=>document.querySelector(selector);
const style=document.createElement('style');
style.textContent=`
#pSync{padding:0;display:inline-flex;align-items:center;justify-content:center;position:relative;gap:6px;height:44px;min-width:34px;font-size:15px;font-weight:560;color:#514d48;white-space:nowrap}
#pSync svg,#pBox svg{width:23px;height:23px;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;fill:none}
#pSync[data-state="ok"]{color:#15745c}
#pSync[data-state="wait"]{color:#ab4f16}
#pSync[data-state="wait"]:after{content:"";position:absolute;width:7px;height:7px;border-radius:50%;background:currentColor;top:7px;left:17px}
#pBox{width:min(418px,93vw);padding:26px 26px 20px;text-align:left;border:1px solid #e6e3db;border-radius:24px;background:#fffefa;color:#292c33;box-shadow:0 18px 75px #15162422;max-height:90vh;max-height:90svh;line-height:1.6}
#pBox::backdrop{background:#21212b70}
#pBox h2{font-size:22px;font-weight:720;line-height:1.4;text-align:left;display:flex;gap:10px;align-items:center;margin:0 0 14px;padding-right:24px;letter-spacing:0}
#pBox h2 svg{color:#3059ca;width:28px;height:28px}
#pBox p{font-size:15px;color:#565a64;margin:0 0 17px;text-align:left}
#pBox p.psNote{font-size:13px;color:#676b73;margin:14px 0 0}
#pBox button{border-radius:13px;width:100%;padding:11px;min-height:46px;font-size:16px;font-weight:620;background:#eef2ff;color:#294ba6;display:flex;justify-content:center;align-items:center;margin-top:10px}
#pBox button.psMain{color:white;background:#2e56d2}
#pBox button.psLink{background:transparent;color:#636873;font-size:14px;min-height:38px}
#pBox button.psClose{background:transparent;position:absolute;top:14px;right:10px;width:44px;color:#5c606c;margin:0}
#pBox button:disabled{opacity:.62}
#pBox input,#pBox output{display:block;text-align:center;width:100%;padding:13px 4px;border-radius:12px;font:bold clamp(19px,5vw,26px)/1.4 ui-monospace,monospace;letter-spacing:.04em;background:#f1f4ff;color:#2346aa;border:1px solid #d5dff8;user-select:text;-webkit-user-select:text;text-transform:uppercase}
#pBox #pForm{margin:0}
#pBox #pForm label{display:block;font-size:15px;font-weight:620;margin:0 0 7px;cursor:text}
#pBox input{appearance:none;-webkit-appearance:none;background:white;border:1.5px solid #879eda;caret-color:#1d3f9c;min-height:54px;touch-action:manipulation}
#pBox input:focus{outline:2px solid #335dee;outline-offset:1px}
#pBox input::placeholder{color:#6f7689;font-weight:400;font-size:17px}
#pBox #pConfirm{margin:12px 0 0;font-size:14px;color:#8b441f}
#pBox #pOptions:not(:empty){border-top:1px solid #e6e3db;margin-top:18px;padding-top:5px}
#pBox #pWhen{margin:0 0 12px;font-size:14px}
#pBox #pIntro:not(:empty){margin-bottom:14px}
#pBox .psRow{display:flex;gap:10px}
#pBox .psRow button{font-size:14px;margin-top:4px}
#pBox button.psLink{padding:6px;margin-top:5px}
#pBox #pExpiry{margin-top:8px}
#pBox #pIntro output{padding-block:10px}
#pBox #pIntro button{margin-top:2px}
#pBox #pIntro .psMain{margin:0 0 18px}
#pBox #pIntro .psScan{font-size:15px;text-align:center;line-height:1.55;margin:0 0 14px}
#pBox #pQr{display:block;width:min(256px,100%);height:auto;background:white;margin:0 auto;image-rendering:pixelated;box-shadow:0 0 0 1px #e5e7ed;border-radius:10px}
#pBox #pIntro .psFallback{text-align:center;font-size:13px;color:#656875;margin:15px 0 8px}
#pBox #pIntro .psFallback output{display:inline;width:auto;padding:0 0 0 8px;border:0;background:none;font-size:17px;white-space:nowrap}
#pBox #pExpiry{text-align:center;color:#525967;font-size:14px;font-variant-numeric:tabular-nums}
#pBox .psExpired{border-radius:15px;background:#f2f3f7;text-align:center;padding:28px 0;font-size:17px}
#pBox #pIntro .psRow button{padding-inline:5px}
@media(max-height:610px){#pBox #pQr{width:min(205px,100%)}}
#pBox #pOptions a{display:block;margin:12px 0}
#pBox{overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
@media(max-height:600px){#pBox{padding-block:14px}#pBox h2{margin-bottom:8px}}
#pBox #pStatus{margin:12px 0 0;color:#147359;font-size:14px}
#pBox #pStatus:empty{display:none}
#pBox #pStatus.psWarn{color:#a74418}
@media(max-width:920px){#settings{gap:12px}#settings #history span{display:none}#app header nav{gap:11px}}
@media(max-width:810px){#app:not(.guided) #pSync span{display:none}#pSync{font-size:14px}}
@media(max-width:740px){
  #settings #pSync,#app #pSync{flex-direction:column;gap:1px;min-width:44px;font-size:11px;line-height:1.15}
  #app:not(.guided) header #pSync span{display:inline}
  #pSync svg{width:21px;height:21px}
  #pSync[data-state="wait"]:after{left:29px;top:4px}
}
@media(max-width:695px){#app header nav,#settings{gap:6px}#settings #history{padding:0 2px}}
@media(max-width:460px){#settings{gap:4px}#pBox{padding:22px 18px 16px}#app header nav{gap:4px}#app header{gap:5px}}
@media(max-width:380px){#app header h1 .logo{display:none}#app header h1{white-space:nowrap}#app header #more{padding-inline:8px}}
@media(max-width:369px){#settings .switch button{padding-inline:6px}body:not(.compact) #backReading{min-width:26px}#app header #more{padding-inline:10px}#app header #more svg{display:none}}
`;
document.head.append(style);
const cloud='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18H6a5 5 0 0 1-1-9.9 7.2 7.2 0 0 1 13.6.5A4.8 4.8 0 0 1 18 18h-1"/><path d="M9 14l3-3 3 3m-3-3v10"/></svg>';
const button=document.createElement('button'),box=document.createElement('dialog');
button.id='pSync';button.innerHTML=cloud+'<span>同步</span>';button.setAttribute('aria-haspopup','dialog');
const before=$('#openHistory')||$('#history');
before.before(button);
box.id='pBox';box.setAttribute('aria-labelledby','pTitle');
box.innerHTML='<button type="button" class="psClose" aria-label="关闭同步窗口"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12m0-12L6 18"/></svg></button><h2 id="pTitle">'+cloud+'<span>同步练习记录</span></h2>'+
  '<div id="pIntro"></div>'+
  '<form id="pForm" autocomplete="off">'+
  '<label for="pCode">输入另一台设备的配对码</label>'+
  '<input id="pCode" type="text" inputmode="text" enterkeyhint="go" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="24" placeholder="点这里输入 12 位配对码">'+
  '<p id="pConfirm" hidden>本机已开启同步。继续后，本机的识谱和视奏记录会合并到对方的存档，以后跟随对方同步。请确认是你自己的设备。</p>'+
  '<button type="submit" class="psMain">配对并合并记录</button></form>'+
  '<p id="pStatus" role="status"></p><div id="pOptions"></div>';
document.body.append(box);
const form=$('#pForm'),input=$('#pCode'),submit=$('#pForm button'),warning=$('#pConfirm');
const intro=$('#pIntro'),options=$('#pOptions');
let page='',info='',ticker,pendingScan=null;
const action=(id,text,cls='')=>'<button type="button" class="'+cls+'" data-task="'+id+'">'+text+'</button>';
const help='<p class="psNote">手机和 iPad 配对一次就能同步识谱和视奏。琴声只在本机分析。</p>';
function resetConfirmation(){
  warning.hidden=true;
  submit.textContent='配对并合并记录';
}
function render(next=''){
  page=next;info='';
  const m=meta();
  let title='同步练习记录',top='',bottom='';
  clearInterval(ticker);
  resetConfirmation();
  form.hidden=['leave','success','sent','code','scan','joining','retry-scan','probe'].includes(next);
  if(next==='probe'){
    title='检测同步连接';
    top='<p>正在检查这台设备能否连接同步服务…</p><p class="psNote">无需配对码，不会上传或修改练习记录。</p>';
  }else if(next==='code'&&invitation){
    title='用另一台设备扫码';
    top='<p class="psScan">用手机或 iPad 的相机扫码，点弹出的链接。<br>再连接一台设备时，请生成新码。</p>'+
      '<canvas id="pQr" role="img" aria-label="识谱与视奏的一次性配对二维码"></canvas>'+
      '<p id="pExpiry" class="psNote"></p>'+
      '<p class="psFallback">手动配对码<output aria-label="本机配对码">'+invitation.code.match(/.{4}/g).join(' ')+'</output></p>'+
      '<div class="psRow">'+action('renew','刷新二维码')+action('back','输入另一台的码','psLink')+'</div>';
  }else if(next==='scan'){
    title='合并两台设备的记录？';
    top='<p>本机已保存练习记录或开启过同步。确认后，识谱和视奏记录会合并到显示二维码的设备所用的存档。</p><p>请确认二维码来自你自己的设备。</p>'+
      action('accept','确认配对并合并','psMain')+action('done','取消','psLink');
  }else if(next==='joining'){
    title='正在配对';
    top='<p>正在连接识谱和视奏，请保持页面打开。</p>';
  }else if(next==='retry-scan'){
    title='配对还没完成';
    top='<p>请先查看下方提示。二维码仍有效时，可以直接重试。</p>'+
      action('retry-scan','重试配对','psMain')+action('done','先在本机练习','psLink');
    bottom=action('probe','检测同步连接','psLink');
  }else if(next==='scan-error'){
    title='配对未完成';
    top='<p>请在原设备上点「刷新二维码」，再用相机扫描新码。也可以在下方输入手动配对码。</p>';
  }else if(next==='success'||next==='sent'){
    title=next==='sent'?'记录已合并':'配对成功';
    top=(next==='sent'?'<p>请在另一台设备上确认已经显示「配对成功」。</p>':'<p>识谱和视奏记录已合并。以后打开练习网页就会自动同步，不用重复扫码。</p>')+action('done','继续练习','psMain')+action('renew','再连接一台设备','psLink');
  }else if(next==='leave'&&m){
    title='断开本机同步？';
    top='<p>本机和云端的记录都会保留。以后重新连接，需要另一台已连接的设备提供配对码。</p><p>如果这是最后一台设备，请先连接另一台，以免失去云端存档的访问权限。</p>'+
      action('back','继续同步','psMain')+action('disconnect','确认断开本机','psLink');
  }else{
    const generate=m?action('renew','生成配对二维码','psMain'):'<button type="button" class="psMain" id="pCreate" data-task="create">生成配对二维码</button>';
    const settings=m?'<div class="psRow">'+action('refresh','立即同步','psLink')+action('leave','断开本机','psLink')+'</div>':help;
    top=(m?'<p id="pWhen"></p>':'')+(next==='manual'?'':generate);
    bottom=(next==='manual'?generate:'')+settings+action('probe','检测同步连接','psLink');
  }
  $('#pTitle span').textContent=title;
  intro.innerHTML=top;
  options.innerHTML=bottom;
  if($('#pExpiry')){
    const qr=$('#pQr');
    try{drawQr(qr,qrUrl(invitation.code,!!$('#settings')))}
    catch{
      qr.hidden=true;
      $('#pTitle span').textContent='手动配对';
      $('#pIntro .psScan').textContent='二维码暂时无法显示，请在另一台设备的「同步」中输入下方配对码。';
    }
    const tick=()=>{
      if(!invitation)return;
      const t=Math.max(0,Math.ceil((invitation.expires-Date.now())/1000));
      $('#pExpiry').textContent=t?Math.floor(t/60)+':'+String(t%60).padStart(2,'0')+' 后失效 · 仅限一次，请保持窗口打开':'请点「刷新二维码」再扫码。';
      if(!t){
        clearInterval(ticker);
        qr.width=0;qr.hidden=true;
        $('#pIntro .psFallback').hidden=true;
        $('#pIntro .psScan').textContent='二维码已过期';
        $('#pIntro .psScan').className='psExpired';
      }
    };
    let ticks=0;
    tick();ticker=setInterval(()=>{
      tick();
      if(invitation&&!document.hidden&&++ticks%3===0&&!running&&!input.value)auto();
    },1000);
  }
  paint();
}
function paint(){
  let m,waiting;
  try{m=meta();waiting=m&&(failed||dirty(m)||deferred)}catch{waiting=true}
  const label=!m?'同步':failed?'待同步':!checked||running&&waiting?'同步中':waiting?'待同步':'已同步';
  button.dataset.state=waiting?'wait':m?'ok':'';
  button.querySelector('span').textContent=label;
  button.setAttribute('aria-label',label+' · 练习记录');
  button.title=message||label+' · 识谱与视奏';
  if(!box.open)return;
  if($('#pWhen'))$('#pWhen').textContent=m?.when?'上次同步  '+new Date(m.when).toLocaleString('zh-CN',{hour12:false}):'正在等待首次同步';
  box.querySelectorAll('[data-task]').forEach(b=>b.disabled=running);
  submit.disabled=running;
  const status=$('#pStatus');
  status.className=failed?'psWarn':'';
  status.textContent=page==='probe'?'':message||(invitation&&page==='code'?'':running?(page==='joining'?progress:'正在同步…'):deferred?'当前练习结束后会自动合并。':info);
}

// Exercise the same cross-origin POST as pairing, without sending an invitation
// or any account identifier. A read of a fresh random profile creates no row.
let probeId=0;
async function checkConnection(){
  const id=++probeId;
  render('probe');
  let title,text,ok=false;
  try{
    const reply=await api('read',hex(random(32)),{version:0});
    if(reply.version!==0||!Array.isArray(reply.receipts))error('服务返回异常');
    ok=true;
    title='能连接同步服务';
    text=pendingScan?'请在二维码有效期内重试配对。':'这台设备能访问同步服务。检测不会建立配对。';
  }catch(e){
    title='暂时连不上同步服务';
    text=(e?.message?.includes('拒绝')?'服务拒绝了这次访问。':'请检查网络或网站访问限制。')+
      '连通前，扫码和手动输入都无法配对。你可以先在本机练习，记录会保留。';
  }
  if(!box.open||page!=='probe'||probeId!==id)return;
  $('#pTitle span').textContent=title;
  intro.innerHTML='<p>'+text+'</p>'+(ok
    ?action(pendingScan?'retry-scan':'settings',pendingScan?'重试配对':'返回同步设置','psMain')
    :action('probe','重新检测','psMain'))+action('done',ok?'继续练习':'先在本机练习','psLink');
}

function openSync(next=''){
  if(box.open)return;
  adapter.pause?.();
  if(location.origin!=='https://lamdba0602.github.io'){
    form.hidden=true;
    intro.innerHTML='<p>跨设备同步需要使用 GitHub 上的练习网页。本地版的练习记录仍保存在当前浏览器。</p>';
    options.innerHTML='<a href="https://lamdba0602.github.io/piano-reading/'+($('#settings')?'studio.html':'')+'?pair=1'+(location.hash==='#mic'?'#mic':'#screen')+'">打开在线配对页面</a>';
    box.showModal();return;
  }
  try{render(next)}catch(e){message=describe(e);failed=true}
  box.showModal();
  paint();
}
button.onclick=()=>openSync();
$('#pBox .psClose').onclick=()=>box.close();
box.addEventListener('close',()=>{
  pendingScan=null;revoke();clearInterval(ticker);
  form.reset();resetConfirmation();
  intro.replaceChildren();options.replaceChildren();
  adapter.resume?.();
  if(deferred||page==='probe')queue();
});
function complete(text){
  if(!box.open){revoke();return}
  form.reset();
  render();info=text;
}
function paired(sender=false){
  pendingScan=null;
  preferInput(adapter.input?.());
  if(!box.open)return;
  form.reset();render(sender?'sent':'success');
}
async function newCode(){
  revoke();
  if(page==='code')render();
  await sync();
  if(!meta()?.base||deferred)error('请先完成首次同步。');
  if(box.open)await offer();
}
function handleAction(e){
  const task=e.target.closest('button')?.dataset.task;
  if(!task||running)return;
  if(task==='probe'){checkConnection();return}
  if(task==='settings'){render();return}
  message='';failed=false;
  if(task==='done'){box.close();return}
  if(task==='back'){revoke();render('manual')}
  if(task==='accept'){joinScan(true);return}
  if(task==='retry-scan'){joinScan(scanConfirmed);return}
  if(task==='leave')render('leave');
  if(task==='disconnect')run(disconnect,()=>complete('已断开，练习记录保留在本机。'));
  if(task==='refresh')run(sync,()=>{if(!deferred)complete('两种练习的记录都已同步。')});
  if(task==='create'||task==='renew')run(async()=>{
    if(task==='create'){await connect();if(box.open)await offer()}
    else if(box.open)await newCode();
  },()=>{if(box.open){form.reset();render('code')}else revoke()});
}
options.addEventListener('click',handleAction);
intro.addEventListener('click',handleAction);
input.addEventListener('input',()=>{
  resetConfirmation();message='';info='';paint();
});
form.addEventListener('submit',e=>{
  e.preventDefault();
  if(running){message='正在同步，请稍后再点配对。';paint();return}
  try{
    const code=validateCode(input.value);
    if(meta()&&warning.hidden){
      message='';info='';warning.hidden=false;
      submit.textContent='确认合并并连接';
      input.blur();paint();submit.focus();return;
    }
    const confirmed=!warning.hidden;
    input.blur();
    run(()=>connect(code,confirmed),paired);
  }catch(err){
    message=describe(err);failed=true;paint();input.focus();
  }
});
function joinScan(confirmed){
  if(!pendingScan||!box.open||running)return;
  const code=pendingScan;
  retryScan=true;scanConfirmed=confirmed;
  render('joining');
  run(async()=>{
    // Recheck under the per-browser lock in case another tab just saved.
    if(!confirmed&&hasPractice()){
      if(box.open)render('scan');
      return;
    }
    await connect(code,confirmed);
    paired();
  });
}
function receiveScan(code){
  // Keep the short-lived invitation out of the address bar and reloads.
  const inputMode=adapter.input?.();
  try{history.replaceState(history.state,'',location.pathname+(inputMode==='screen'?'#screen':'#mic'))}catch{}
  if(window.top!==window.self)return;
  if(!code){
    message='二维码不完整，未连接任何设备。';failed=true;openSync('scan-error');return;
  }
  pendingScan=code;
  openSync('scan');
  if(!box.open||form.hidden===false||page!=='scan')return;
  try{
    if(hasPractice()||document.referrer)return;
  }catch(e){message=describe(e);failed=true;paint();return}
  if(document.hidden){
    const active=()=>{
      if(document.hidden)return;
      document.removeEventListener('visibilitychange',active);
      joinScan(false);
    };
    document.addEventListener('visibilitychange',active);
  }else joinScan(false);
}
function refresh(){if(!document.hidden)queue(70)}
function flush(){
  clearTimeout(queued);
  try{const m=meta();if(m&&dirty(m))auto()}catch{}
}
window.addEventListener('online',refresh);
window.addEventListener('focus',refresh);
window.addEventListener('pageshow',refresh);
window.addEventListener('pagehide',flush);
document.addEventListener('visibilitychange',()=>document.hidden?flush():refresh());
let updated={};
function applyOtherTab(){
  if(!fields.some(k=>updated[k])||adapter.busy())return;
  adapter.apply(updated);updated={};
}
window.addEventListener('storage',e=>{
  if(e.key===metaKey){
    paint();
    if(box.open&&!running&&!!e.oldValue!==!!e.newValue)render();
  }
  const k=fields.find(k=>keys[k]===e.key);
  if(k&&localStorage.getItem(metaKey)){
    updated[k]=true;
    if(!document.hidden)setTimeout(applyOtherTab,40);
  }
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)applyOtherTab()});
setInterval(()=>{
  if(!document.hidden){
    applyOtherTab();
    if(deferred&&!adapter.busy()&&!running)queue(0);
  }
},2000);
setInterval(()=>{if(!document.hidden&&!running&&Date.now()-lastAction>4000)auto()},45000);
paint();
const scanned=scanCode(location.search,location.hash);
if(scanned!==null&&location.origin==='https://lamdba0602.github.io'){
  receiveScan(scanned);
}else if(location.search==='?pair=check'&&location.origin==='https://lamdba0602.github.io'){
  openSync('probe');
  checkConnection();
}else if(new URLSearchParams(location.search).get('pair')==='1'){
  openSync('manual');
  try{history.replaceState(history.state,'',location.pathname+location.hash)}catch{}
}
refresh();
})();
