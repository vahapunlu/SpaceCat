#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../web/_worker.js'),'utf8');
let checks=0;
function check(value,label){checks++;assert(value,label);}
const flight={id:42,slug:'test-flight',name:'Test flight',t0:new Date(Date.now()+3600000).toISOString(),result:-1,
  provider:{name:'Agency'},vehicle:{name:'Rocket'},pad:{name:'Pad',location:{name:'Spaceport',country:'NZ'}}};
let calls=0,failed=false,invalid=false;
const edge=new Map(),caches={default:{match:async key=>edge.get(key.url)?.clone(),put:async(key,response)=>edge.set(key.url,response.clone())}};
const fakeFetch=async(url,options)=>{
  calls++;check(url==='https://fdo.rocketlaunch.live/json/launches/next/5','only public origin is called; missing coordinates never trigger an ocean forecast');
  check(!options.headers.Authorization,'old secret is not sent');
  if(failed)throw Error('offline');
  return new Response(invalid?'broken JSON':JSON.stringify({valid_auth:false,result:[flight]}),{headers:{'content-type':'application/json'}});
};
const api=new Function('fetch','caches',source.replace('export default','const worker =')+'\nreturn {handleRocketLaunchPrimary,enrichLaunchT0Weather};')(fakeFetch,caches);
const request=new Request('https://spacecat.watch/api/launches/upcoming?schema=3');
async function main(){
  const response=await api.handleRocketLaunchPrimary(request,{},null),body=await response.json();
  check(response.status===200&&body.schema===3,'existing phone schema works without any secret');
  check(body.source==='RocketLaunch.Live'&&body.role==='primary'&&body.access==='public','source and access mode are truthful');
  check(body.results[0].id==='rll-42'&&body.results[0].status==='TBC','identity is stable and unknown launch state is not invented');
  check(body.results[0].lat===null&&!body.results[0].t0wx,'missing coordinates have no fabricated weather');
  check(!JSON.stringify(body).includes('secret'),'no secret in response');
  check(calls===1,'one upstream request per cold cache');
  const cached=await api.handleRocketLaunchPrimary(request,{ROCKETLAUNCH_API_KEY:'expired-secret'},null);
  check(cached.status===200&&cached.headers.get('X-Spacecat-Cache')==='HIT'&&calls===1,'expired old key has no effect and repeated reads use cache');
  const head=await api.handleRocketLaunchPrimary(new Request(request,{method:'HEAD'}),{},null);
  check(head.status===200&&(await head.text())==='','HEAD stays bodyless');
  const post=await api.handleRocketLaunchPrimary(new Request(request,{method:'POST'}),{},null);
  check(post.status===405&&calls===1,'mutation never reaches source');
  edge.clear();failed=true;
  const unavailable=await api.handleRocketLaunchPrimary(request,{},null);
  check(unavailable.status===502&&edge.size===0,'outage is not cached as a healthy schedule');
  failed=false;invalid=true;
  check((await api.handleRocketLaunchPrimary(request,{},null)).status===502,'malformed upstream fails explicitly');
  invalid=false;
  check((await api.handleRocketLaunchPrimary(request,{},null)).status===200,'recovery needs no subscription');
  console.log(`Public schedule checks OK (${checks})`);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
