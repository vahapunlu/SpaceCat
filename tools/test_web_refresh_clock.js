#!/usr/bin/env node
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const html=fs.readFileSync(path.join(__dirname,'../web/index.html'),'utf8');
function section(start,end){const a=html.indexOf(start),b=html.indexOf(end,a);assert(a>=0&&b>a);return html.slice(a,b);}
const minute=60000,initial=Date.parse('2026-09-28T12:00:00Z');
let now=initial,checks=0,id=0;
const timers=new Map(),requests=[];
class Clock extends Date {static now(){return now;}}
const ctx={Date:Clock,Math,Promise,document:{hidden:false},d:{isConnected:true},
  setTimeout(fn,delay){const key=++id;timers.set(key,{fn,at:now+delay});return key;},
  clearTimeout(key){timers.delete(key);},
  activeLaunches:list=>list,
  heroPollDelay:()=>6*minute,
  missionDeck:list=>({main:list[0]}),
  getLaunches:async mode=>{requests.push(mode);return ctx.feed;}};
vm.createContext(ctx);
vm.runInContext(section('function heroRefreshDue(', 'function dataAgeLabel('),ctx);
function check(value,label){checks++;assert(value,label);}
function mission(age=0){return {name:'Crew',status:'Go',net:new Date(initial+3*86400000).toISOString(),dataFetchedAt:new Date(now-age).toISOString(),dataTTL:30*minute};}
check(ctx.heroRefreshDue([mission()],now,null,30*minute)===now+29*minute,'refresh one minute before snapshot expiry');
check(ctx.heroRefreshDue([mission(28*minute)],now,null,30*minute)===now+minute,'edge snapshot age is deducted, not restarted');
check(ctx.heroRefreshDue([mission(31*minute)],now,null,30*minute)===now,'already-aged snapshot refreshes immediately');
check(ctx.heroRefreshDue([mission(31*minute)],now,now,30*minute)===now+2*minute,'outage retries are bounded');
check(ctx.heroRefreshDue([mission()],now,null,6*minute)===now+5*minute,'watch cadence tightens before launch');
check(ctx.heroRefreshDue([{...mission(),dataFetchedAt:null}],now,null,30*minute)===now,'unknown age requests a new snapshot');
check(ctx.heroRefreshDue([{...mission(),dataStale:true}],now,null,30*minute)===now,'failed-fetch fallback requests recheck');

// Run the actual production scheduling block with a deterministic clock and timers.
const scheduling=section('      var cadence=watchWindow?', '\n    heroRefreshListener=');
vm.runInContext(`var heroPollTimer=null,pollDue=0,lastPollAttempt=null,pollInFlight=false;
var mounted=[],selectedKey='',m={},off=false,heroNotice='',heroNoticeUntil=0;
function render(list){mounted=list;m=list[0];schedule(false);}
function schedule(watchWindow){${scheduling}
`,ctx);
const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
async function fire(){const [key,timer]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];timers.delete(key);now=Math.max(now,timer.at);timer.fn();await flush();}
async function run(){
  ctx.feed=[mission(28*minute)];ctx.render(ctx.feed);
  const deadline=[...timers.values()][0].at;
  now+=30_000;ctx.render(ctx.feed);
  check(timers.size===1&&[...timers.values()][0].at===deadline,'late verifier/re-render cannot postpone refresh or duplicate timer');
  await fire();
  check(requests[0]==='refresh','quiet refresh bypasses in-memory/local primary cache, not verifier quota');
  ctx.schedule(false);
  check([...timers.values()][0].at===now+2*minute,'same edge snapshot schedules bounded retry, not 30 more minutes');
  ctx.document.hidden=true;await fire();
  check(requests.length===1,'hidden page performs no polling request');
  now+=45*minute;ctx.document.hidden=false;ctx.schedule(false);
  check([...timers.values()][0].at===now,'returning tab rechecks overdue snapshot immediately');
  ctx.feed=[mission()];await fire();ctx.schedule(false);
  check(requests.length===2,'returning tab performs one refresh');
  check([...timers.values()][0].at===now+29*minute,'new snapshot restores normal cadence');
  ctx.d.isConnected=false;await fire();
  check(requests.length===2,'unmounted hero performs no request');
  ctx.d.isConnected=true;ctx.schedule(true);
  await fire();
  check(requests.at(-1)==='watch','near-launch mode uses quota-aware watch fetch');
  ctx.schedule(false);
  ctx.getLaunches=async mode=>{requests.push(mode);throw new Error('offline');};
  await fire();ctx.schedule(false);
  check(timers.size===1&&[...timers.values()][0].at>=now+2*minute,'network rejection preserves bounded retry');
  let resolveFetch;
  ctx.getLaunches=mode=>{requests.push(mode);return new Promise(resolve=>{resolveFetch=resolve;});};
  await fire();ctx.schedule(false);ctx.schedule(true);
  check(timers.size===0,'slow in-flight request cannot start duplicate requests');
  ctx.feed=[mission()];resolveFetch(ctx.feed);await flush();ctx.schedule(false);
  check(timers.size===1&&[...timers.values()][0].at===now+29*minute,'network recovery restores freshness-based deadline');
  const refreshStart=html.indexOf('function getLaunches(force)');
  check(html.slice(refreshStart,refreshStart+650).includes("force==='refresh'"),'quiet refresh reaches primary network while verifier retains normal cache policy');
  check(html.includes("if(dataDot)dataDot.className=stale?'amber':'feed-dot'"),'data indicator updates on every tick rather than only re-render');
  console.log(`PASS ${checks} refresh/clock checks`);
}
run().catch(error=>{console.error(error);process.exitCode=1;});
