#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const index = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
const privacy = fs.readFileSync(path.join(__dirname, '..', 'web', 'privacy.html'), 'utf8');
const support = fs.readFileSync(path.join(__dirname, '..', 'web', 'support.html'), 'utf8');

let checks = 0;
function ok(condition, label) {
  checks += 1;
  if (!condition) throw new Error(label);
}

ok(index.includes('width=device-width, initial-scale=1, viewport-fit=cover'), 'main viewport covers safe area');
ok(privacy.includes('width=device-width, initial-scale=1, viewport-fit=cover'), 'privacy viewport covers safe area');
ok(support.includes('width=device-width, initial-scale=1, viewport-fit=cover'), 'support viewport covers safe area');
ok(index.includes('env(safe-area-inset-top,0px)'), 'main top safe area is applied');
ok(index.includes('env(safe-area-inset-right,0px)'), 'main right safe area is applied');
ok(index.includes('env(safe-area-inset-bottom,0px)'), 'main bottom safe area is applied');
ok(index.includes('env(safe-area-inset-left,0px)'), 'main left safe area is applied');
ok(privacy.includes('env(safe-area-inset-top,0px)'), 'privacy safe area is applied');
ok(support.includes('env(safe-area-inset-top,0px)'), 'support safe area is applied');
ok(index.includes('min-height:100vh;min-height:100dvh'), 'vh fallback precedes dynamic viewport height');
ok(index.includes('-webkit-text-size-adjust:100%'), 'iOS text inflation is controlled');
ok(index.includes('@media (max-width:600px)'), 'phone breakpoint exists');
ok(index.includes('.cmdfield{font-size:16px}'), 'terminal input avoids iOS focus zoom');
ok(index.includes('.hero{display:block}'), 'phone hero cannot enter the 430px flex overflow gap');
ok(index.includes('.hero-mobile-brief{display:block') && index.includes('id="heroMobileCd"'),
  'phone T-0 appears ahead of ASCII pad art, above the fixed command dock');
ok(index.includes('.mpanel .cdbig{display:none}'), 'phone hero does not repeat the clock below the mission rows');
ok(index.includes('.mpanel .lbl{flex-basis:8.5ch}'), 'phone mission labels reserve enough width for PLAN EVT');
ok(index.includes('flex:0 0 9ch;white-space:nowrap'), 'mission labels cannot wrap between PLAN and EVT');
ok(index.includes('.mpanel .row{margin:1px 0;display:flex;gap:1ch'), 'mission labels remain separated from values');
ok(index.includes('.mpanel .row[hidden]{display:none}'), 'pending weather cannot render an empty hidden row');
ok(index.includes('text-decoration-style:dotted') && index.includes('text-underline-offset:3px'), 'store-link underline stays attached to its text inside a 44px target');
ok(index.includes('.store-cluster:last-child{white-space:normal;flex-wrap:wrap}'),
  'language links can wrap without widening a narrow phone viewport');
ok(index.includes("var MOBILE_UI=matchMedia('(max-width:600px)').matches"), 'phone behavior uses the same media-query boundary as layout');
ok(index.includes("'<span class=\"kbd\">help</span> · <span class=\"kbd\">sudo launch</span> · <span class=\"kbd\">track</span> ▾'"), 'phone prompt uses a short complete command hint');
ok(index.includes('var boot=MOBILE_UI?['), 'phone boot has a dedicated compact sequence');
ok(index.includes('["RLL primary uplink ....","ready"]'), 'compact boot retains primary-source identity');
ok(index.includes('if(!booting)scroll()'), 'boot output cannot push the first screen away while it is being drawn');
ok(index.includes('class="row hero-wx-row" id="heroWx" hidden'), 'T-0 weather reuses the compact mission row on phones');
ok(index.includes('ACQUIRING FORECAST…') && index.includes('NO T-0 FORECAST'),
  'weather row distinguishes a pending forecast from an unavailable one');
ok(index.includes('.help-screen{max-width:92ch;white-space:normal;word-break:normal'), 'help overrides preformatted line wrapping');
ok(index.includes('.help-row{') && index.includes('grid-template-columns:minmax(18ch,25ch) minmax(0,1fr)'), 'desktop help uses semantic columns');
ok(index.includes('.help-row{display:block;padding:5px 0 4px}'), 'phone help stacks each command and description');
ok(index.includes(".help-desc::before{content:'└─ '"), 'phone descriptions have a terminal continuation marker');
ok(index.includes('.help-screen{font-size:13.5px;line-height:1.38;max-width:none}'), 'phone help has a compact readable rhythm');
ok(index.includes('function helpRow(command,args,description)'), 'help rows are generated semantically');
ok(index.includes("helpTokens('FILESYSTEM',['pwd','cd','ls','tree','cat','man'])"), 'filesystem commands wrap as mobile tokens');
ok((index.match(/helpRow\('solar'/g) || []).length === 1, 'help no longer duplicates the solar command');
ok(index.includes('enterkeyhint="send"'), 'mobile keyboard has an explicit enter action');
ok(index.includes('autocorrect="off"'), 'terminal commands disable mobile autocorrect');
ok(index.includes('.btn{width:100%;justify-content:center}'), 'mobile CTA uses full-width target');
ok(index.includes('min-height:44px'), 'touch targets meet 44px minimum');
ok(index.includes('@media (max-height:450px) and (orientation:landscape)'), 'short landscape layout has an override');
ok(index.includes('pre.screen') && index.includes('max-width:100%;overflow-x:auto'), 'cinema remains bounded and scrollable');

const exits = (index.match(/<button class="term-exit"/g) || []).length;
ok(exits === 8, 'all eight dominant terminal experiences expose a touch exit');
ok(index.includes("experienceOn(experienceId,exit,'click',function(){finish(true);});"), 'live touch exit ends tracking');
ok(index.includes("experienceOn('iss',exit,'click',finish);"), 'ISS touch exit is wired');
ok(index.includes("experienceOn(experienceId,exit,'click',finish);"), 'cinema touch exit is wired');
ok(index.includes("experienceOn('earth',exit,'click',finish);"), 'Earth touch exit is wired');
ok(index.includes("experienceOn('pulsar',exit,'click',finish);"), 'pulsar touch exit is wired');
ok(index.includes("experienceOn('deepspace',exit,'click',finish);"), 'deep-space receiver touch exit is wired');
ok(index.includes("experienceOn('graveyard',replay,'click',restart);experienceOn('graveyard',exit,'click',finish);"), 'orbital graveyard replay and touch exit are wired');
ok(!index.includes("experienceOn(experienceId,wrap,'click'"), 'cinema no longer exits on accidental screen taps');
ok(index.includes('.term-exit:disabled'), 'completed experience controls have an inert visual state');
ok((index.match(/exit\.disabled=true/g) || []).length === 8, 'all eight touch exits retire after cleanup');

const script = index.match(/<script>([\s\S]*?)<\/script>/);
ok(!!script, 'main script exists');
new Function(script[1]);
checks += 1;

console.log(`Mobile release-gate checks OK (${checks})`);
