#!/usr/bin/env node
'use strict';
const fs=require('fs');
const path=require('path');
const root=path.join(__dirname,'..');
const index=fs.readFileSync(path.join(root,'web','index.html'),'utf8');
const js=fs.readFileSync(path.join(root,'web','vga-instrument.js'),'utf8');
const css=fs.readFileSync(path.join(root,'web','vga-instrument.css'),'utf8');
let checks=0;
function ok(value,label){checks++;if(!value)throw new Error(label)}

ok(index.includes('<link rel="stylesheet" href="/vga-instrument.css">'),'VGA stylesheet is not mounted');
ok(index.includes('<script src="/vga-instrument.js" defer></script>'),'VGA driver is not mounted');
ok(index.includes("vga:{lane:'ANALYSIS',mode:'dominant'"),'Experience Kernel VGA lane missing');
ok(index.includes("vga:'VGA ANALYSIS ADAPTER ACTIVE'"),'Command Deck VGA state missing');
ok(index.includes("fsEntry('vga','dir')"),'observatory VGA directory missing');
ok(index.includes("if(path==='/observatory/vga')"),'VGA filesystem mount missing');
ok(index.includes("fsEntry('ORBITMAP.EXE','file','-r-xr-xr-x')"),'ORBITMAP executable missing');
ok(index.includes("fsEntry('SIGNAL.EXE','file','-r-xr-xr-x')"),'SIGNAL executable missing');
ok(index.includes("fsEntry('REENTRY.EXE','file','-r-xr-xr-x')"),'REENTRY executable missing');
ok(index.includes("if(path==='/observatory/vga/README.TXT')"),'VGA operator manual missing');
ok(index.includes("if(path==='/observatory/vga/SOURCES.TXT')"),'VGA source contract missing');
ok(index.includes("'orbitmap.exe':function(){return vgaStart('map');}"),'ORBITMAP command missing');
ok(index.includes("'signal.exe':function(){return vgaStart('signal');}"),'SIGNAL command missing');
ok(index.includes("'reentry.exe':function(){return vgaStart('decay');}"),'REENTRY command missing');
ok(!index.includes("helpRow('vga'"),'VGA must remain filesystem-discovered, not a main help advertisement');
ok(index.includes("getLaunches().then(function(list){vgaMount('map',list&&list[0]);})"),'ORBITMAP does not reuse mounted launch data');
ok(index.includes("experienceResource('vga',function(){if(instrument)instrument.destroy();});"),'VGA cleanup is not registered');
ok(index.includes("experienceEnd('vga')"),'VGA exit does not release dominant mode');

ok(/global\.SpaceCatVGA=\{mount:mount\}/.test(js),'VGA driver export missing');
ok(/width="640" height="400"/.test(js),'desktop VESA display missing');
ok(/W=portrait\?400:640;H=portrait\?500:400/.test(js),'dedicated portrait buffer missing');
ok(/innerWidth<=600&&matchMedia\('\(orientation: portrait\)'\)\.matches/.test(js),'portrait selection missing');
ok(/var cap=innerWidth<=860\?33:24/.test(js),'mobile frame-rate cap missing');
ok(/if\(hidden\)\{raf=requestAnimationFrame\(render\);return\}/.test(js),'hidden-tab pause missing');
ok(/document\.addEventListener\('visibilitychange',onVisibility\)/.test(js),'visibility lifecycle missing');
ok(/document\.removeEventListener\('visibilitychange',onVisibility\)/.test(js),'visibility cleanup missing');
ok(/global\.removeEventListener\('resize',resize\)/.test(js),'resize cleanup missing');
ok(/if\(audio\)\{try\{audio\.close\(\)\}/.test(js),'audio cleanup missing');
ok(/if\(!sound\)return/.test(js),'audio is not user-opt-in');
ok(/fetch\('\/api\/horizons\/observer\?schema=1&target='/.test(js),'SIGNAL does not reuse same-origin Horizons cache');
ok(/encodeURIComponent\(key\)/.test(js),'probe target is not encoded');
ok(/voyager1/.test(js)&&/voyager2/.test(js)&&/newhorizons/.test(js),'deep-space allowlist incomplete');
ok(/LIVE EDGE VECTOR/.test(js)&&/DATED FALLBACK/.test(js),'live/fallback vector provenance missing');
ok(/MISSION DATA \+ MODEL CARTOGRAPHY · NOT GUIDANCE/.test(js),'ORBITMAP truth boundary missing');
ok(/JPL HORIZONS VECTOR · SYNTHETIC RF · NOT LIVE RADIO/.test(js),'SIGNAL truth boundary missing');
ok(/VERIFIED RECORD · SYMBOLIC TRAJECTORY · NOT TELEMETRY/.test(js),'REENTRY truth boundary missing');
ok(!/localStorage|sessionStorage/.test(js),'VGA driver must not create storage state');
ok(!/WebGL|webgl/.test(js),'VGA driver must remain lightweight Canvas 2D');

ok(css.includes('inset:0 0 var(--dock-space) 0'),'VGA stage must preserve the terminal Command Deck');
ok(css.includes('env(safe-area-inset-top,0px)'),'VGA stage top safe area missing');
ok(css.includes('min-height:50px'),'VGA touch target contract missing');
ok(css.includes('@media(max-width:600px)'),'VGA phone layout missing');
ok(css.includes('@media(max-width:600px) and (orientation:landscape)'),'VGA phone landscape layout missing');
ok(css.includes('grid-template-columns:repeat(2,minmax(0,1fr))'),'portrait control layout missing');
ok(css.includes('image-rendering:pixelated'),'VGA palette scaling missing');

new Function(js);checks++;
console.log(`Production VGA analysis checks OK (${checks})`);
