#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),worker=fs.readFileSync(path.join(root,'web/_worker.js'),'utf8');
const client=fs.readFileSync(path.join(root,'web/engagement.js'),'utf8'),html=fs.readFileSync(path.join(root,'web/index.html'),'utf8');
const api=new Function(worker.replace('export default','const worker=')+';return {handleEngagement};')();
let checks=0;const check=(value,label)=>{checks++;assert(value,label);};
function browser(navigator={},hostname='spacecat.watch',transport){
  const calls=[],ctx={window:{},location:{hostname},navigator,fetch:(...args)=>{calls.push(args);return transport?transport(...args):Promise.resolve({status:204});}};
  vm.createContext(ctx);vm.runInContext(client,ctx);return {calls,send:ctx.window.spacecatEngagement};
}
const b=browser();
b.send('first_command');b.send('first_command');b.send('track_started');b.send('library_opened');b.send('start_here');b.send('game_started');
check(b.calls.length===5,'each fixed category is sent once per document');
b.send('transmit secret text');b.send('__proto__');
check(b.calls.length===5,'raw commands and arbitrary categories cannot be sent');
check(b.calls.every(([url,opts])=>url==='/api/engagement'&&opts.credentials==='omit'&&opts.referrerPolicy==='no-referrer'), 'same-origin payloads omit credentials and referrer');
check(b.calls.every(([,opts])=>Object.keys(JSON.parse(opts.body)).join(',')==='event'),'no IDs, paths, arguments, or timestamps enter client payloads');
for(const n of [{doNotTrack:'1'},{globalPrivacyControl:true}]){const x=browser(n);x.send('first_command');check(x.calls.length===0,'privacy preference disables collection');}
const local=browser({},'127.0.0.1');local.send('first_command');check(local.calls.length===0,'local/preview QA never pollutes production counts');
const offline=browser({},'spacecat.watch',()=>Promise.reject(Error('offline')));offline.send('first_command');offline.send('first_command');
check(offline.calls.length===1,'measurement failure never retries or blocks terminal');
const again=browser();again.send('first_command');check(again.calls.length===1,'a new document is a new count, not a persistent person ID');
const points=[],env={ENGAGEMENT:{writeDataPoint:point=>points.push(point)}};
const make=(body,headers={},method='POST')=>new Request('https://spacecat.watch/api/engagement',{
  method,headers:{Origin:'https://spacecat.watch','Content-Type':'application/json','Sec-Fetch-Site':'same-origin',...headers},
  ...(method==='POST'?{body}:{}),
});
async function main(){
  let r=await api.handleEngagement(make('{"event":"start_here"}'),env);
  check(r.status===204&&await r.text()==='','valid category gives a bodyless response');
  check(r.headers.get('Cache-Control')==='no-store','collector cannot be cached');
  check(JSON.stringify(points[0])==='{"indexes":["web"],"blobs":["start_here","v1"],"doubles":[1]}','stored record contains category/version/count only');
  const before=points.length;
  for(const header of [{Origin:'https://other.example'},{Origin:'https://gdelt.spacecat.watch'},{Origin:''},{'Sec-Fetch-Site':'cross-site'}]){
    check((await api.handleEngagement(make('{"event":"start_here"}',header),env)).status===403,'cross-origin submissions are rejected');
  }
  for(const body of ['broken','null','[]','{"event":"cat private.txt"}','{"event":"start_here","text":"private"}']){
    check((await api.handleEngagement(make(body),env)).status===400,'malformed/extra/arbitrary data is rejected');
  }
  check((await api.handleEngagement(make('x'.repeat(97)),env)).status===413,'actual body bytes are bounded even without Content-Length');
  check((await api.handleEngagement(make('{}',{'Content-Type':'text/plain'}),env)).status===415,'unstructured form submissions are rejected');
  for(const h of [{DNT:'1'},{'Sec-GPC':'1'}])check((await api.handleEngagement(make('{"event":"start_here"}',h),env)).status===204,'server also honors privacy headers');
  check(points.length===before,'rejected and opted-out requests store nothing');
  check((await api.handleEngagement(make(null,{},'GET'),env)).status===405,'collector exposes no public report');
  check((await api.handleEngagement(make('{"event":"start_here"}'),{})).status===503,'missing binding cannot claim successful recording');
  check((await api.handleEngagement(make('{"event":"start_here"}'),{ENGAGEMENT:{writeDataPoint(){throw Error('offline');}}})).status===503,'dataset outage is explicit');

  const start=html.indexOf('  function fsCat('),end=html.indexOf('  function fsCollectFiles(',start),events=[];
  const ctx={CMDS:{},fsNormalize:()=>'/home/visitor/START.HERE',clearanceDenied:()=>null,fsIsDir:()=>false,
    fsFile:()=>({content:'Three expeditions',actions:['next','iss','tree /library']}),recordEngagement:e=>events.push(e),
    recordLibraryVisit:()=>{},esc:s=>s,commandButton:cmd=>`<button data-command="${cmd}">${cmd}</button>`};
  vm.createContext(ctx);vm.runInContext(html.slice(start,end),ctx);
  const view=ctx.fsCat(['/home/visitor/START.HERE']);
  check(view.includes('data-command="next"')&&view.includes('data-command="iss"')&&view.includes('data-command="tree /library"'),'START.HERE retains three keyboard-free routes');
  check(events.join(',')==='start_here','successful guide open records only its category');
  ctx.fsFile=()=>null;ctx.fsCat(['/home/visitor/START.HERE']);
  check(events.length===1,'missing guide never records a successful open');
  const libraryEvents=[],libraryContext={recordEngagement:e=>libraryEvents.push(e)};
  vm.createContext(libraryContext);
  const libStart=html.indexOf('  function recordLibraryVisit('),libEnd=html.indexOf('  function localeSwitchHtml(',libStart);
  vm.runInContext(html.slice(libStart,libEnd),libraryContext);
  ['/library','/library/README.TXT','/library-old','/classified','/home/visitor'].forEach(libraryContext.recordLibraryVisit);
  check(libraryEvents.join(',')==='library_opened,library_opened','only actual library paths emit its fixed category');
  check(html.includes('data-command="cat /home/visitor/START.HERE"'),'landing guide button uses an absolute path');
  check(html.includes('run(command,true)')&&html.includes('run(v,true)'),'touch and keyboard operator commands share the parser');
  console.log(`Engagement/discovery checks OK (${checks})`);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
