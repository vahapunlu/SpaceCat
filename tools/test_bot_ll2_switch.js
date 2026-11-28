#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../bot/src/index.js'),'utf8').replace(/export default[\s\S]*$/,'');
const config=fs.readFileSync(path.join(__dirname,'../bot/wrangler.toml'),'utf8');
const now=Date.now();
const mission={id:'rll-42',name:'Example science mission',net:new Date(now+58*60000).toISOString(),status:'TBC'};
const verification={results:[{...mission,status:{abbrev:'Go',name:'Go for Launch'}}]};
let calls=[],reads=[],writes=[];
const cache=new Map([['ll2:verify:v1',JSON.stringify({t:now,d:verification})]]);
const STATE={async get(key){reads.push(key);return cache.get(key)||null;},async put(key,value){writes.push(key);cache.set(key,value);}};
const api=new Function('fetch',source+';return {ll2VerificationEnabled,getVerificationData,getLaunchData,candidateAlerts};')(
  async url=>{calls.push(url);return {ok:true,status:200,json:async()=>url.includes('ll.thespacedevs.com')?verification:{results:[mission]}};});
async function main(){
  assert(config.includes('LL2_VERIFY_ENABLED = "false"'));
  for(const flag of [undefined,'false','FALSE','TRUE','1','',true]){
    const env={STATE,LL2_VERIFY_ENABLED:flag};
    assert.equal(api.ll2VerificationEnabled(env),false);
    for(const force of [false,true]){
      reads=[];calls=[];writes=[];const log=[];
      const result=await api.getVerificationData(env,{}, {results:[mission]},log,force);
      assert.equal(result,null);assert.deepEqual(reads,[]);assert.deepEqual(calls,[]);assert.deepEqual(writes,[]);
      assert(log.some(line=>line.includes('disabled')));
    }
  }
  // Integration: even a fresh GO cache cannot produce final-count alerts when off.
  calls=[];reads=[];
  const off=await api.getLaunchData({STATE,LL2_VERIFY_ENABLED:'false'},[],true);
  assert.equal(off.source,'rll-primary');assert.equal(off.data.results[0].verifyStatus,undefined);
  assert(!reads.includes('ll2:verify:v1'));assert(!calls.some(url=>url.includes('ll.thespacedevs.com')));
  assert.deepEqual(api.candidateAlerts(off.data.results[0],8),[]);
  assert.equal(api.candidateAlerts(off.data.results[0],58)[0][0],'t60');
  // Re-enable restores original cache, network and backoff behavior without migration.
  const env={STATE,LL2_VERIFY_ENABLED:'true'};
  assert(api.ll2VerificationEnabled(env));calls=[];
  const hit=await api.getVerificationData(env,{}, {results:[mission]},[]);
  assert.equal(hit.source,'ll2-verify-cache');assert.deepEqual(calls,[]);
  const live=await api.getVerificationData(env,{}, {results:[mission]},[],true);
  assert.equal(live.source,'ll2-verify-live');assert.equal(calls.length,1);
  const on=await api.getLaunchData(env,[]);
  assert.equal(on.data.results[0].verifyStatus,'Go');
  assert.equal(api.candidateAlerts(on.data.results[0],8)[0][0],'t10');
  cache.delete('ll2:verify:v1');calls=[];
  assert.equal(await api.getVerificationData(env,{nextLl2AttemptAt:Date.now()+60000},{results:[mission]},[]),null);
  assert.deepEqual(calls,[]);
  console.log('Bot LL2 switch checks OK: default-off, force interlock, ignored GO cache, primary alerts, re-enable and backoff');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
