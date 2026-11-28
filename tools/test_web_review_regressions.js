#!/usr/bin/env node
'use strict';
// Behavior tests: execute the production normalizers and command renderers,
// including historical cache shapes, instead of only matching source strings.
const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const src=fs.readFileSync(require('node:path').join(__dirname,'../web/index.html'),'utf8');
let checks=0;
function check(value,message){checks++;assert.ok(value,message);}
function load(ctx,names){
  vm.createContext(ctx);
  for(const name of names){
    const start=src.indexOf('  function '+name+'(');
    assert.notEqual(start,-1,name);
    const end=src.indexOf('\n  function ',start+1);
    vm.runInContext(src.slice(start,end),ctx);
  }
  return ctx;
}
const store=new Map();
let rendered=[],calls=0,response={},failed=false;
const ctx=load({Date,URL,URLSearchParams,Promise,console,
  localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},
  el:s=>rendered.push(s),tMinus:()=>({short:'T+02:00'}),
  LL2_PREVIOUS:'previous',LL2_EVENTS:'events',
  fetchLl2:async()=>{calls++;if(failed)throw Error('offline');return {ok:true,json:async()=>response};}
},['esc','trunc','archiveText','normalizeRecent','normalizeEvents','archiveClock','archiveStamp','recentFetch','eventsFetch',
  'missionKey','sameMissionEntity','findVerificationMatch','stampLaunches','snapshotTime','dataAge','dataIsStale','dataAgeLabel','launchDataLabel','verificationLabel','verificationTone']);
const flush=()=>new Promise(resolve=>setImmediate(resolve));
async function main(){
  response={results:[{name:'Test flight',net:new Date().toISOString(),status:{name:'Launch Successful',abbrev:'Success'},launch_service_provider:{name:'Agency'}}]};
  ctx.recentFetch();await flush();
  check(rendered.join('').includes('Launch Successful'),'raw recent status is rendered as text');
  check(rendered.join('').includes('Agency'),'raw launch service provider is rendered');
  check(!/undefined|\[object Object\]|NaN/.test(rendered.join('')),'recent renderer contains no object leakage');
  check(JSON.parse(store.get('sc_prev')).d[0].agency==='Agency','cache stores normalized records');
  const before=calls;rendered=[];ctx.recentFetch();await flush();
  check(calls===before,'fresh normalized cache makes no network request');
  store.set('sc_prev',JSON.stringify({t:Date.now(),d:response.results}));rendered=[];ctx.recentFetch();await flush();
  check(rendered.join('').includes('Agency'),'historical raw cache migrates on read');
  store.set('sc_prev',JSON.stringify({t:Date.now(),d:[{},null]}));rendered=[];ctx.recentFetch();await flush();
  check(rendered.join('').includes('TIME UNKNOWN'),'invalid archive time has honest fallback');
  check(!/undefined|\[object Object\]|NaN/.test(rendered.join('')),'missing archive fields are safe');
  response={results:[{name:'Docking',type:{name:'Docking event'},location:'ISS',date:new Date().toISOString()}]};
  ctx.eventsFetch();await flush();
  check(rendered.join('').includes('Docking event')&&rendered.join('').includes('ISS'),'raw event type and location render correctly');
  store.set('sc_ev',JSON.stringify({t:Date.now()-13*3600000,d:response.results}));failed=true;rendered=[];
  ctx.eventsFetch();await flush();check(rendered.join('').includes('CACHED · RECHECK FAILED'),'stale archive labels failed recheck');
  store.set('sc_ev',JSON.stringify({t:Date.now()-8*86400000,d:response.results}));rendered=[];
  ctx.eventsFetch();await flush();check(rendered.join('').includes('uplink failed'),'unbounded stale archive is not shown');
  const m={name:'Mission A',net:'2026-09-26T12:00:00Z',rocket:'Falcon 9',pad:'SLC-40',agency:'SpaceX'};
  check(ctx.findVerificationMatch(m,[{...m,name:'Mission B',rocket:'Long March',pad:'Wenchang',agency:'CASC'}])===null,'same T0, different mission cannot match');
  check(ctx.findVerificationMatch(m,[{...m,name:'Mission B'}]).name==='Mission B','time plus vehicle and pad identity permits enrichment');
  check(ctx.findVerificationMatch({...m,name:'USSF-385 (R-3)',pad:'SLC-4E'},[{...m,name:'Falcon 9 Block 5 | USSF-385',pad:'Space Launch Complex 4E',rocket:'Falcon 9 Block 5'}])!==null,'real provider pad abbreviations match with vehicle and agency');
  check(ctx.findVerificationMatch(m,[{...m,name:'Mission B'},{...m,name:'Mission C'}])===null,'ambiguous candidates stay single source');
  check(ctx.findVerificationMatch(m,[m,{...m}])===null,'duplicate exact identities are ambiguous');
  const now=new Date().toISOString();
  const fresh={dataFetchedAt:now,dataTTL:600000,dataStale:false};
  check(ctx.verificationLabel({code:'LOCK',primaryData:fresh,secondaryData:fresh})==='T-0 MATCH · 2/2','fresh clock match label is precise');
  check(ctx.verificationTone({code:'LOCK',primaryData:fresh,secondaryData:{...fresh,dataStale:true}})==='amber','stale match is not green');
  check(ctx.dataIsStale({dataFetchedAt:new Date(Date.now()-3600000).toISOString(),dataTTL:600000}),'age expires even without an API call');
  check(ctx.dataIsStale({}),'unknown age is not fresh');
  check(ctx.snapshotTime('invalid')===null,'invalid cache date cannot throw');
  const stamp=ctx.stampLaunches([m],now,600000,false)[0];
  check(stamp.dataFetchedAt===now&&!m.dataFetchedAt,'stamping never mutates original record');
  // Execute the rate-limit wrapper with a fake clock-safe response.
  let network=0;const rates=new Map();
  const limited=load({Date,Promise,Error,isFinite,localStorage:{getItem:k=>rates.get(k),setItem:(k,v)=>rates.set(k,v)},
    fetchWithTimeout:async()=>{network++;return {status:429,headers:{get:()=> '120'}};}
  },['fetchLl2']);
  await limited.fetchLl2('test').catch(()=>{});await limited.fetchLl2('test').catch(()=>{});
  check(network===1,'429 cooldown prevents a second upstream call');
  check(Number(rates.get('sc_ll2_retry_at'))>Date.now()+110000,'Retry-After is honored');
  check(src.includes("if(e.shiftKey||!input.value.trim())return;"),'blank TAB and Shift+TAB escape completion');
  check(src.includes("r.slice(12,54)"),'portrait crop retains booster and upper-stage columns');
  check(src.includes("'?mission='+encodeURIComponent(m.id)"),'share carries stable source mission identity');
  check(src.includes("'&slug='+encodeURIComponent(m.sourceSlug)"),'share carries provider slug for later exact lookup');
  check((src.match(/missionDeepLink\(m\)/g)||[]).length>=3,'social share and copied flight record use one deep-link builder');
  check(src.includes('No other flight was substituted.'),'expired shared mission never silently opens a different flight');
  console.log(`Review behavior regressions OK (${checks})`);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
