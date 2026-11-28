#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../bot/src/index.js'),'utf8').replace(/export default[\s\S]*$/,'');
let clock=Date.parse('2026-11-20T12:00:00Z'), sent=[], writes=[], response={status:201,id:'reply-1'};
class Clock extends Date {static now(){return clock;}}
const api=new Function('Date','send',source+';postTweet=send;return {updateThreadSchedule,rememberPublishedSchedule,scheduleRecordKey,missionFingerprint,scheduleUpdateText,copyWeight};')(
  Clock,async(env,text,options)=>{sent.push({text,options});return response;});
const cache=new Map();
const env={STATE:{async get(k){return cache.get(k)||null;},async put(k,v){writes.push(k);cache.set(k,v);}}};
const feed={source:'rll-primary',degraded:false};
const original={id:'rll-42',name:'Example mission',net:'2026-11-21T00:00:00Z',status:'TBC'};
const changed={...original,net:'2026-11-21T03:00:00Z'};
const thread='thread:v1:'+api.missionFingerprint(original),key=api.scheduleRecordKey(original);
const run=(m=changed,dry=false,src=feed)=>api.updateThreadSchedule(env,m,src,dry,[]);
async function reset(){cache.clear();sent=[];writes=[];clock=Date.parse('2026-11-20T12:00:00Z');response={status:201,id:'reply-1'};cache.set(thread,'root-1');await api.rememberPublishedSchedule(env,original,'root-1');writes=[];}
async function main(){
  await reset();cache.delete(thread);assert.equal(await run(),false);assert.equal(sent.length,0);
  await reset();assert.equal(await run(original),false);assert.equal(writes.length,0);
  assert.equal(await run({...original,net:'2026-11-21T00:14:00Z'}),false);
  for(const m of [{...changed,net:'bad'},{...changed,net:'2026-11-19T12:00:00Z'},...['Success','Failure','Partial Failure','In Flight','Scrubbed'].map(status=>({...changed,status}))]){
    await reset();assert.equal(await run(m),false);assert.equal(writes.length,0);
  }
  for(const src of [{source:'rll-primary-cache'},{source:'rll-standby'},{source:'rll-primary',degraded:true}]){
    await reset();assert.equal(await run(changed,false,src),false);assert.equal(writes.length,0);
  }
  await reset();await run(changed,true);assert.equal(writes.length,0,'dry first observation cannot set pending');
  await run();assert.equal(sent.length,0,'first observation never posts');
  clock+=9*60000;await run();assert.equal(sent.length,0,'too-early repeat cannot confirm');
  clock+=60000;writes=[];await run(changed,true);assert.equal(sent.length,0);assert.equal(writes.length,0,'dry confirmed observation cannot mutate state');
  assert.equal(await run(),true);assert.equal(sent.length,1);assert.equal(sent[0].options.replyTo,'root-1');
  assert(sent[0].text.includes('Previously: 2026-11-21 00:00 UTC'));
  assert(sent[0].text.includes('Now scheduled: 2026-11-21 03:00 UTC'));
  await run();clock+=7*3600000;await run();assert.equal(sent.length,1,'same new schedule never repeats');
  const next={...changed,net:'2026-11-21T04:00:00Z'};
  await reset();await run();clock+=15*60000;await run();await run(next);clock+=15*60000;await run(next);
  assert.equal(sent.length,1,'six-hour cap prevents update storm');clock+=6*3600000;await run(next);assert.equal(sent.length,2);
  await reset();await run();await run(original);clock+=15*60000;await run(changed);assert.equal(sent.length,0,'reversion clears pending confirmation');
  await reset();await run();clock+=15*60000;await run(next);assert.equal(sent.length,0,'new time resets confirmation');
  clock+=15*60000;await run(next);assert.equal(sent.length,1);
  await reset();const earlier={...original,net:'2026-11-20T23:00:00Z'};await run(earlier);clock+=15*60000;await run(earlier);assert.equal(sent.length,1,'earlier schedules are also corrected');
  await reset();cache.delete(key);await run();clock+=15*60000;await run();assert(sent[0].text.startsWith('LATEST SCHEDULE'));assert(!sent[0].text.includes('Previously'),'legacy threads never invent old time');
  await reset();response={status:429};await run();clock+=15*60000;await run();assert.equal(JSON.parse(cache.get(key)).announcedNet,original.net,'failure does not acknowledge change');
  clock+=15*60000;await run();assert.equal(sent.length,1,'failed request does not retry every tick');
  clock+=60*60000;response={status:201,id:'retry-ok'};await run();assert.equal(sent.length,2);
  await reset();for(const name of ['TBD','TBD payload','Unknown Payload','Unnamed mission']){await run({...changed,name});}assert.equal(writes.length,0,'anonymous names cannot cross-post into shared TBD thread');
  await reset();await run(changed,false,{source:'rll-primary+ll2-verify-live'});assert(writes.length>0,'future opt-in verification preserves schedule updates');
  await api.rememberPublishedSchedule(env,changed,'root-1');assert(!JSON.parse(cache.get(key)).pendingNet,'normal timed post also records published schedule');
  assert(api.copyWeight(api.scheduleUpdateText({...changed,name:'🚀長'.repeat(200)},original.net))<=280);
  console.log('Schedule update checks OK: threshold, confirmation, cooldown, reversion, earlier/later times, legacy bootstrap, dry-run, retry, thread isolation and Unicode');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
