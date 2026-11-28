#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'web', 'index.html'), 'utf8');

function between(source, start, end) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error(`source segment missing: ${start}`);
  return source.slice(a, b);
}

const parseKp = new Function(
  `${between(index, 'function parseKp', 'function kpState')}\nreturn parseKp;`
)();
let checks = 0;
function equal(actual, expected, label) {
  checks += 1;
  if (actual !== expected) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

let parsed = parseKp([
  {time_tag:'2026-08-06T00:00:00',Kp:1.33},
  {time_tag:'2026-08-06T03:00:00',Kp:2.67}
]);
equal(parsed.time, '2026-08-06T03:00:00', 'current NOAA object product selects latest time');
equal(parsed.kp, 2.67, 'current NOAA object product preserves Kp');

parsed = parseKp([
  ['time_tag','Kp'],
  ['2026-08-06T00:00:00Z','1.33']
]);
equal(parsed.time, '2026-08-06T00:00:00Z', 'legacy NOAA table time remains supported');
equal(parsed.kp, 1.33, 'legacy NOAA table Kp remains supported');

console.log(`Web solar Kp compatibility checks OK (${checks})`);
