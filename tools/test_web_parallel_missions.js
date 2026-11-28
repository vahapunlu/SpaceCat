#!/usr/bin/env node
'use strict';
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../web/index.html'),'utf8');
function section(start,end){const a=source.indexOf(start),b=source.indexOf(end,a);assert(a>=0&&b>a);return source.slice(a,b);}
const disposition=section('function missionDisposition(', 'function liveGate(');
const selection=section('function missionTemporalState(', 'var launchPromise=');
const {missionDeck,launchSelectionKey}=new Function(disposition+selection+'return {missionDeck,launchSelectionKey};')();
const now=Date.parse('2026-09-28T12:00:00Z');
const mission=(id,seconds,status='Go')=>({id,name:id,source:'RocketLaunch.Live',status,net:new Date(now+seconds*1000).toISOString(),rocket:'Falcon 9',agency:'SpaceX'});
const a=mission('A',60),b=mission('B',120),late=mission('LATE',-300,'TBC');
let checks=0;
function check(value,label){checks++;assert(value,label);}
let deck=missionDeck([late,b,a],null,now);
check(deck.main.id==='A','expired TBC cannot hide earliest running GO countdown');
check(deck.others[0].id==='B'&&deck.pending[0].id==='LATE','second countdown and pending mission occupy distinct rows');
check(missionDeck([mission('UNCERTAIN',30,'TBC'),b],null,now).main.id==='B','GO countdown outranks earlier TBC schedule');
check(missionDeck([a,mission('HOLD',10,'Hold')],null,now).main.id==='A','hold cannot block running countdown');
check(missionDeck([a,mission('NO-GO',10,'No Go')],null,now).pending.length===1,'no-go is a waiting row');
check(missionDeck([a,mission('DONE',-60,'Success')],null,now).main.id==='A','results cannot hide running countdown');
check(missionDeck([a,mission('FLYING',-60,'In Flight')],null,now).main.id==='FLYING','source-confirmed flight takes the featured scene');
check(missionDeck([late,a,b],null,now+61_000).main.id==='B','time crossing alone advances to next countdown without a fetch');
check(missionDeck([a,b],launchSelectionKey(b),now).main.id==='B','manual mission choice is respected');
check(missionDeck([a,b],launchSelectionKey(b),now).selected,'manual mode is reported for AUTO control');
check(missionDeck([a],launchSelectionKey(b),now).main.id==='A','removed selection safely returns to automatic selection');
check(!missionDeck([a],launchSelectionKey(b),now).selected,'removed selection does not leave manual mode stuck');
check(launchSelectionKey({...b,ll2Id:'new-verifier-id'})===launchSelectionKey(b),'late verification cannot change selection identity');
check(missionDeck([late],null,now).main.id==='LATE','a pending-only feed stays inspectable');
check(missionDeck([],null,now).main===null,'empty feed has no featured mission');
check(missionDeck([mission('OLD',-7200,'TBC'),a],null,now).total===1,'expired records leave the deck');
check(missionDeck([a,b,mission('C',180),mission('D',240),mission('E',300)],null,now).others.length===3,'secondary scene list stays bounded');
check(missionDeck([a,{...b,net:'invalid'}],null,now).total===1,'invalid dates never render a NaN countdown');

const tracking=section('function liveTrack(n,options)', 'function runLive(m,realMission,options)');
const runTracking=new Function(disposition+selection+`return async function(state,list,n,options){
  const calls=[],DEMO={status:'Go',net:'2026-09-28T14:00:00Z'};
  const getLaunches=()=>Promise.resolve(list),experienceStart=()=>true,experienceResource=()=>{};
  const experienceEnd=()=>calls.push('end'),setCommandDockBusy=()=>{},primePadWeather=()=>{};
  const esc=x=>String(x),trunc=x=>x,el=x=>calls.push(x),runLive=m=>calls.push({id:m.id});
  ${tracking}
  liveTrack(n,options);await Promise.resolve();return calls;
}`)();
(async()=>{
  let result=await runTracking({launches:[a,b]},[b,a],2,{});
  check(result.some(x=>x.id==='B'),'track 2 follows identity after refresh reverses ordering');
  result=await runTracking({launches:[a,b],heroMissionKey:launchSelectionKey(b)},[b,a],null,{});
  check(result.some(x=>x.id==='B'),'bare track follows selected hero mission');
  result=await runTracking({launches:[b,a],missionBoardKeys:[launchSelectionKey(a),launchSelectionKey(b)]},[b,a],2,{});
  check(result.some(x=>x.id==='B'),'track number follows the last displayed board after background refresh');
  result=await runTracking({launches:[a,b]},[a],2,{});
  check(result.includes('end')&&!result.some(x=>x&&typeof x==='object'),'removed mission never silently launches another scene');
  console.log('Parallel mission checks OK ('+checks+')');
})().catch(error=>{console.error(error);process.exitCode=1;});
