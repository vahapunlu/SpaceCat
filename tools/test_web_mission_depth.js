#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'web', 'index.html'), 'utf8');
const worker = fs.readFileSync(path.join(root, 'web', '_worker.js'), 'utf8');
const crewSeed = JSON.parse(fs.readFileSync(path.join(root, 'web', 'crew-snapshot.json'), 'utf8'));

let checks = 0;
function ok(condition, label) {
  checks += 1;
  if (!condition) throw new Error(label);
}
function equal(actual, expected, label) {
  checks += 1;
  if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`);
}
function between(source, start, end) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error(`source segment missing: ${start}`);
  return source.slice(a, b);
}

const script = index.match(/<script>([\s\S]*?)<\/script>/);
ok(!!script, 'main application script exists');
new Function(script[1]);
checks += 1;

const crewCode = between(worker, 'function cleanText', 'async function handleLaunchCrew');
const crewApi = new Function(
  'const BROADCAST_HOSTS=new Set(["youtube.com","www.youtube.com","youtu.be","x.com"]);\n' +
  `${crewCode}\nreturn {durationText,normalizeCrewManifest};`
)();
const now = Date.parse('2026-08-04T00:00:00Z');
const manifest = crewApi.normalizeCrewManifest({ results: [{
  id: 912,
  destination: 'Low Earth Orbit',
  spacecraft: { name: 'Test Capsule' },
  launch: { id: 'launch-crew-1', name: 'Crew Test', net: '2026-08-05T12:00:00Z' },
  launch_crew: [{
    role: { role: 'Commander' },
    astronaut: {
      id: 7, name: 'Test Astronaut', in_space: true,
      agency: { abbrev: 'TSA' }, status: { name: 'Active' },
      nationality: [{ name: 'Earth' }], time_in_space: 'P12DT3H4M5S', eva_time: 'PT2H',
      first_flight: '2020-01-01T00:00:00Z', last_flight: '2026-08-05T12:00:00Z'
    }
  }],
  onboard_crew: [{
    role: { role: 'Passenger' },
    astronaut: { id: 7, name: 'Test Astronaut' }
  }]
}] }, now);
equal(manifest.length, 1, 'a linked crewed flight is retained');
equal(manifest[0].crew.length, 1, 'crew members are deduplicated across roles');
equal(manifest[0].crew[0].timeInSpace, '12d 3h 4m 5s', 'ISO duration is reduced for terminal display');
equal(manifest[0].crew[0].inSpace, true, 'in-space state survives normalization');

ok(worker.includes('const LL2_CREW_API ='), 'crew source is kept behind the worker');
ok(worker.includes('ordering=-id&mode=detailed'), 'crew query is bounded to recent records');
ok(worker.includes('limit=8&ordering=-id'), 'crew query avoids oversized LL2 detailed payloads');
ok(worker.includes('s-maxage=43200'), 'crew manifest receives a twelve-hour edge cache');
ok(worker.includes('role: "edge-normalized crew manifest"'), 'crew graph is reduced to a bounded edge manifest');
ok(worker.includes('return crewSeedFallback(request, env'), 'crew endpoint falls back to the static verified seed');
ok(worker.includes('"X-Spacecat-Cache": "FALLBACK"'), 'crew fallback is disclosed in response headers');
ok(worker.includes('"X-Spacecat-Schema": "2"'), 'compact crew manifest carries the current schema header');
ok(index.includes('var CREW_MANIFEST="/api/launches/crew?schema=2"'), 'browser uses only the current same-origin crew manifest');
ok(!index.includes('CREW_DIRECT'), 'browser cannot bypass the cached crew manifest');
ok(index.includes("var CREW_SEED=\"/crew-snapshot.json\""), 'a static last-known-good crew seed is mounted');
ok(index.includes("source='EDGE CACHE'"), 'same-origin crew cache stays first choice');
ok(!index.includes("source='DEVICE DIRECT'"), 'crew source labels cannot imply a direct browser LL2 request');
ok(index.includes("source='STATIC LAST-KNOWN-GOOD'"), 'static seed is the final crew layer');
ok(index.includes("if(j&&j.fallback===true)source='STATIC LAST-KNOWN-GOOD'"), 'edge fallback is disclosed in the terminal source line');
ok(index.includes('function normalizeCrewManifestPayload(payload)'), 'crew manifest parser keeps the compact schema boundary explicit');
ok(index.includes('Number(j.schema)>=1') && index.includes('Array.isArray(record.crew)'), 'browser accepts compact live and seed manifests');
ok(index.includes('filter(Boolean).slice(0,12)'), 'device crew manifest is capped');
equal(crewSeed.schema, 1, 'crew seed schema is explicit');
equal(crewSeed.role, 'last-known-good crew seed', 'crew seed cannot masquerade as live data');
ok(Array.isArray(crewSeed.results) && crewSeed.results.length > 0, 'crew seed contains a usable verified snapshot');
ok(index.includes("SNAPSHOT '+String(state.crewSnapshotAt).slice(0,10)"), 'terminal discloses the seed snapshot date');

[
  "fsEntry('cadence.map')",
  "fsEntry('T0.LOG')",
  "fsEntry('WINDOW.DAT')",
  "fsEntry('WATCH.STATUS')",
  "fsEntry('CREW.TXT')",
  "fsEntry('FLIGHT.LOG')",
  "fsEntry('WATCH.LST')"
].forEach((needle) => ok(index.includes(needle), `${needle} is mounted`));

ok(index.includes('function observeScheduleHistory(list)'), 'device-local T0 history is observed');
ok(index.includes("localStorage.setItem(T0_HISTORY_KEY"), 'T0 shifts persist only on device');
ok(index.includes('reasons are never invented'), 'T0 journal states its truth policy');
ok(index.includes('function launchWindowText(m)'), 'launch window renderer exists');
ok(index.includes("mobileWindow?20:42"), 'window rail is mobile-aware');
ok(index.includes('function cadenceText(list)'), 'cadence map is derived locally');
ok(index.includes("function terminalRule(){return '─'.repeat(innerWidth<=600?24:40);}"), 'deep-file separators fit mobile terminals');
ok(index.includes('not a complete global census'), 'cadence scope is disclosed');
ok(index.includes('function watchCommand(args)'), 'local watch command exists');
ok(index.includes('NETWORK      NONE · ACCOUNT NONE · SYNC NONE'), 'watch privacy boundary is explicit');
ok(index.includes('function crewFlightText(m,index)'), 'crew flight history file exists');
ok(index.includes("watch:1,window:1,t0log:1,crew:1,cadence:1"), 'deep commands stay out of main help and TAB index');

const help = between(index, 'help:function()', 'about:function()');
['cadence', 't0log', 'crew', 'watch spacex'].forEach((word) =>
  ok(!help.includes(word), `${word} does not bloat main help`)
);

console.log(`Mission-depth checks OK (${checks})`);
