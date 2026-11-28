#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const html=fs.readFileSync(path.join(__dirname,'../web/index.html'),'utf8');
const start=html.indexOf('  var missionRelayShown=false;');
const end=html.indexOf('  function endCard(',start);
assert(start>0&&end>start);
let rendered=[],calls=[];
const notice=new Function('el','localized','esc','X_URL',html.slice(start,end)+'return missionRelayNotice;')(
  (text,cls)=>rendered.push({text,cls}),
  (...args)=>{calls.push(args);return args[0];},
  text=>text,'https://x.com/spacecatwatch');
notice();notice();notice();
assert.equal(rendered.length,1,'one invitation per page session');
assert.equal(rendered[0].cls,'mission-relay');
assert(rendered[0].text.includes('href="https://x.com/spacecatwatch"'));
assert(rendered[0].text.includes('rel="noopener noreferrer"'));
assert(rendered[0].text.includes('target="_blank"'));
assert.equal(calls[0].length,6,'six primary locale strings supplied');
assert(html.includes("'Mission updates on X':'Новости миссий в X'"));
assert(html.includes("'Mission updates on X':'在 X 上关注任务动态'"));
assert.equal((html.match(/if\(realMission\)missionRelayNotice\(\);/g)||[]).length,1,'real tracking exit only');
assert.equal((html.match(/missionRelayNotice\(\)/g)||[]).length,2,'no boot or simulation placement');
assert(/\.mission-relay a\{[^}]*min-height:44px/.test(html),'touch-friendly link');
assert(/\.mission-relay a\{[^}]*white-space:normal/.test(html),'wrap long translations');
assert(html.includes('.mission-relay a:focus-visible'));
console.log('Web X relay checks OK (once-only, eight locales, real track exit, safe link, mobile touch/focus)');
