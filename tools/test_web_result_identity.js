#!/usr/bin/env node
'use strict';
// Execute production code with fixed clocks and no network or external writes.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
const worker=fs.readFileSync(path.join(root,'web/_worker.js'),'utf8');
const web=fs.readFileSync(path.join(root,'web/index.html'),'utf8');
const bot=fs.readFileSync(path.join(root,'bot/src/index.js'),'utf8');
const api=new Function(worker.replace('export default','const worker =')+';return {rocketLaunchStatus,normalizeRocketLaunchData};')();
const botApi=new Function(bot.replace(/export default[\s\S]*$/,'')+';return {missionFingerprint,normalizePrimary,candidateAlerts};')();
let checks=0;
function check(value,label){checks++;assert.ok(value,label);}
const now=Date.parse('2026-11-28T12:00:00Z');
for(const result of [null,undefined,'',' ',false,true,-1,'-1',NaN,Infinity,0.5,4,{},[],'0x0','1e0']){
  check(api.rocketLaunchStatus(result)==='TBC','only explicit result codes count: '+String(result));
  for(const minutes of [60,5,3,0,-3,-10]){
    const rows=api.normalizeRocketLaunchData({result:[{id:42,name:'TBD',result,t0:new Date(now+minutes*60000).toISOString()}]},now);
    check(rows[0].status==='TBC'&&rows[0].sourceResult===null&&rows[0].statusGuard===null,'missing result stays unknown across T0');
    const m=botApi.normalizePrimary({results:rows}).results[0];
    check(!botApi.candidateAlerts(m,minutes).some(([type])=>['failure','success','liftoff'].includes(type)), 'missing result cannot publish a false outcome');
  }
}
['Launch Failure','Launch Successful','Partial Failure','In-Flight Abort'].forEach((status,code)=>{
  check(api.rocketLaunchStatus(code)===status,'explicit numeric result retained');
  check(api.rocketLaunchStatus(String(code))===status,'explicit numeric string retained');
});
for(const name of ['TBD','TBC','Unknown mission','Unknown payload','TBD payload','Unnamed mission']){
  const a=botApi.missionFingerprint({id:'rll-42',name}),b=botApi.missionFingerprint({id:'rll-43',name});
  check(a!==b&&a!=='tbd','anonymous source IDs isolate thread and sent keys');
  check(a===botApi.missionFingerprint({id:'rll-42',name,net:'changed'}),'schedule change does not change anonymous identity');
}
check(botApi.missionFingerprint({id:'rll-42',name:'USSF-380'})==='ussf-380','existing named threads are not migrated');
check(worker.includes('fields=public-v2')&&worker.includes('?normalizer=2'),'bad edge snapshots are bypassed');
check(web.includes('sc_rll_v5')&&!web.includes('sc_rll_v4'),'bad browser snapshots are bypassed');
check(bot.includes('rll:primary:v4'),'bad bot snapshots are bypassed');

function load(ctx,name){
  const start=web.indexOf('  function '+name+'('),end=web.indexOf('\n  function ',start+5);
  assert(start>=0&&end>start,name);vm.runInContext(web.slice(start,end),ctx);
}
const a={id:'rll-1',source:'RocketLaunch.Live',name:'TBD'},b={id:'rll-2',source:'RocketLaunch.Live',name:'Featured mission'};
const key=m=>m.source+':'+m.id;
async function acquisitionTest(){
  const catalog=vm.createContext({Date,isFinite});
  ['missionKey','sameMissionEntity','findVerificationMatch','dataAge','dataIsStale','enrichPrimaryLaunches','launchCatalog','missionDisposition','missionTemporalState','activeLaunches','mergeBroadcasts'].forEach(name=>load(catalog,name));
  catalog.normalizeBroadcasts=x=>x||[];
  const stamp={dataFetchedAt:new Date().toISOString(),dataTTL:600000};
  const p={...a,...stamp,net:new Date(Date.now()+3600000).toISOString(),status:'TBC',agency:'Agency A',rocket:'Unknown',pad:'LC-9'};
  const extra={...b,...stamp,id:'ll2-b',source:'Launch Library 2',net:new Date(Date.now()+7200000).toISOString(),status:'Go',agency:'Agency B'};
  let list=catalog.launchCatalog([p],[extra]);
  check(list.length===2&&list[0].id===extra.id,'fresh LL2-only GO record is included and sorted');
  check(list[0].verification.code==='SUPPLEMENTAL','additional record never claims dual-source lock');
  check(catalog.launchCatalog([p],[{...extra,dataStale:true}]).length===1,'stale LL2-only records are not added');
  check(catalog.launchCatalog([p],[{...extra,dataFetchedAt:null}]).length===1,'unknown age is not fresh');
  check(catalog.launchCatalog([p],[{...extra,id:null}]).length===1,'no ID is not safe supplemental identity');
  check(catalog.launchCatalog([p],[extra,extra]).length===2,'duplicate supplemental ID appears once');
  check(catalog.launchCatalog([p],[{...extra,net:p.net,agency:p.agency,pad:'9A'}]).length===1,'uncertain LC-9/9A identity is neither merged nor duplicated');
  check(catalog.launchCatalog([{...p,agency:'CASC'}],[{...extra,net:p.net,agency:'China Aerospace Science and Technology Corporation',pad:'9A'}]).length===1,'agency abbreviations cannot duplicate an anonymous nearby mission');
  list=catalog.launchCatalog([{...p,name:'Named mission',rocket:'Vehicle'}],[{...extra,name:'Named mission',rocket:'Vehicle',agency:p.agency,net:p.net}]);
  check(list.length===1&&list[0].ll2Id===extra.id,'verified identity enriches once');
  check(web.includes('generation===launchGeneration'),'late old verification cannot replace a newer generation');
  let resolve,selected,closed=0,cleanup,messages=[];
  const ctx=vm.createContext({state:{launches:[a,b],heroMissionKey:key(b),missionBoardKeys:[key(b),key(a)]},
    launchSelectionKey:key,experienceStart:()=>true,experienceResource:(_,fn)=>{cleanup=fn;},
    experienceEnd:()=>closed++,el:x=>messages.push(x),getLaunches:()=>new Promise(r=>{resolve=r;}),
    primePadWeather:()=>{},esc:x=>x,trunc:x=>x,reduce:false,DEMO:{name:'demo'},
    runCinema:m=>{selected=m;},setCommandDockBusy:()=>{},runLive:m=>{selected=m;}});
  load(ctx,'liftoff');load(ctx,'liveTrack');
  for(const command of ['liftoff','liveTrack']){
    selected=null;ctx[command](null);resolve([a,b]);await Promise.resolve();
    check(selected===b,command+' defaults to featured mission, not provider index zero');
    selected=null;ctx[command](1);resolve([a,b]);await Promise.resolve();
    check(selected===b,command+' respects displayed board identity');
    selected=null;ctx[command](2);resolve([b,a]);await Promise.resolve();
    check(selected===a,command+' survives provider reordering');
    selected=null;ctx[command](null);resolve([a]);await Promise.resolve();
    check(selected===null&&closed>0,command+' does not substitute a missing mission');
    selected=null;ctx[command](null);cleanup();resolve([b]);await Promise.resolve();
    check(selected===null,command+' ignores data arriving after exit');
  }
  // Execute the actual refresh predicate; duplicate names cannot hijack track.
  const line=web.match(/var f=\(fresh\|\|\[\]\)\.filter\(function\(x\)\{return m\.id[^\n]+/)[0];
  const refresh=new Function('m','fresh','launchSelectionKey',line+';return f;');
  const first={...a,name:'TBD'},second={...b,name:'TBD'};
  check(refresh(second,[first,second],key)===second,'ID beats duplicate name on refresh');
  check(refresh(second,[first],key)===undefined,'missing ID does not fall back to name');
  check(refresh(second,[{...second,source:'Other'}],key)===undefined,'provider namespace is preserved');
  const clear=web.match(/clear:function\(\)\{([^}]+)\}/)[1];
  const clearCtx=vm.createContext({heroUnmount:()=>closed++,out:{innerHTML:'panel'},bufferTrimmed:2});
  const before=closed;vm.runInContext('(function(){'+clear+'})()',clearCtx);
  check(closed===before+1&&clearCtx.out.innerHTML===''&&clearCtx.bufferTrimmed===0,'clear unmounts timers before removing output');
  check(web.includes('.live-track.compact-focus pre.screen')&&!web.includes('var compactFocus=focusMode&&'),'inline mobile track uses readable portrait frame');
  check(web.includes("new MutationObserver(decorateHintCommands)")&&web.includes("button.dataset.command=command"),'dynamic dock hints remain semantic command buttons');
  for(const forbidden of ['ateşleme gerçek T-0','ignición comienza en el T-0','allumage commence au véritable','真のT-0で点火','Zündung beginnt beim tatsächlichen','зажигание начинается в фактический','在实际 T-0 时开始点火'])check(!web.includes(forbidden),'old ignition promise removed: '+forbidden);
  console.log('Result/identity regressions OK ('+checks+')');
}
acquisitionTest().catch(e=>{console.error(e);process.exitCode=1;});
