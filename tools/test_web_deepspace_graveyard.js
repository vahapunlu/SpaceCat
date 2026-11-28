#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'web', 'index.html'), 'utf8');

let checks = 0;
function ok(condition, label) {
  checks += 1;
  if (!condition) throw new Error(label);
}

ok(index.includes("deepspace:{lane:'DEEP',mode:'dominant'"), 'deep-space listener is kernel-managed');
ok(index.includes("graveyard:{lane:'ARCHIVE',mode:'dominant'"), 'graveyard is kernel-managed');
ok(index.includes("listen:function(a){return String(a[0]||'').toLowerCase()==='iss'?listeningStart():deepSpaceStart(a);}"), 'listen routes only ISS to real archived audio; deep-space targets retain synthetic receiver');
ok(index.includes('graveyard:function(a){return graveyardStart(a);}'), 'graveyard command is registered');
ok(index.includes('listen:1,graveyard:1'), 'both discoveries stay out of command completion');
ok(!index.includes("helpRow('listen'"), 'listen remains outside the primary help menu');
ok(!index.includes("helpRow('graveyard'"), 'graveyard remains outside the primary help menu');

ok(index.includes("var DEEP_LISTEN_KEYS=['voyager1','voyager2','newhorizons']"), 'receiver target list is bounded');
ok(index.includes('horizonsSnapshotFetch(key)'), 'receiver reuses the cached Horizons path');
ok(index.includes('ONE-WAY LIGHT'), 'receiver exposes derived light time');
ok(index.includes('RF DISPLAY SYNTHESIZED ON THIS DEVICE'), 'synthetic RF boundary is visible');
ok(index.includes('NOT SPACECRAFT TELEMETRY'), 'receiver never claims spacecraft telemetry');
ok(index.includes("if(!reduce)experienceInterval('deepspace',draw,110)"), 'receiver motion respects reduced motion');
ok(index.includes("experienceOn('deepspace',exit,'click',finish)"), 'receiver has a touch-safe exit');

for (const name of ['SPUTNIK-1.REC', 'EXPLORER-1.REC', 'SKYLAB.REC', 'CGRO.REC', 'TIANGONG-1.REC']) {
  ok(index.includes(name), `${name} is mounted`);
}
ok(index.includes("path==='/var/orbits/decayed'"), 'graveyard directory is mounted');
ok(index.includes('OPEN OFFICIAL SOURCE ►'), 'each graveyard record exposes its official source');
ok(index.includes('TRAJECTORY AND ALTITUDE ARE SYMBOLIC LOCAL MODELS'), 'animation truth boundary is visible');
ok(index.includes("if(!reduce)experienceInterval('graveyard',draw,105)"), 'decay motion respects reduced motion');
ok(index.includes("experienceOn('graveyard',replay,'click',restart)"), 'decay sequence is touch-replayable');
ok(index.includes('one default record per UTC day'), 'default archive selection is self-running');

ok(index.includes('.deep-screen{font-size:clamp(5px,2.2vw,9.5px)'), 'phone receiver has a bounded ASCII scale');
ok(index.includes('.deep-metrics{grid-template-columns:1fr'), 'phone metrics collapse to one column');
ok(index.includes('.deep-actions .term-exit,.deep-replay{width:100%'), 'phone actions are full-width touch targets');

const script = index.match(/<script>([\s\S]*?)<\/script>/);
ok(!!script, 'main application script exists');
new Function(script[1]);
checks += 1;

console.log(`Deep-space listener and orbital graveyard checks OK (${checks})`);
