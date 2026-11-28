#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const worker = fs.readFileSync(path.join(root, 'web', '_worker.js'), 'utf8');

function between(source, start, end) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error(`source segment missing: ${start}`);
  return source.slice(a, b);
}

const cleanTextCode = between(worker, 'function cleanText', 'function rocketLaunchStatus');
const finiteNumberCode = between(worker, 'function finiteNumber', 'function cneosUtc');
const edgeResponseCode = between(worker, 'function edgeCachedResponse', 'async function handleCneosFeed');
const nightwatchCode = between(worker, 'function noaaUtc', 'function stableDailyHash');
const normalizers = new Function(
  `${cleanTextCode}\n${finiteNumberCode}\n${nightwatchCode}\n` +
  'return {normalizeNoaaKp,normalizeNoaaOvation,summarizeAuroraHemisphere};'
)();

let checks = 0;
function ok(condition, label) {
  checks += 1;
  if (!condition) throw new Error(label);
}
function equal(actual, expected, label) {
  checks += 1;
  if (actual !== expected) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const currentKp = normalizers.normalizeNoaaKp([
  { time_tag: '2026-08-06T00:00:00', Kp: 4.33 },
  { time_tag: '2026-08-06T03:00:00', Kp: 5.67 }
]);
equal(currentKp.observedAt, '2026-08-06T03:00:00.000Z', 'timezone-free NOAA timestamp becomes UTC');
equal(currentKp.value, 5.67, 'latest object-style Kp record wins');
equal(currentKp.stormScale, 'G1', 'Kp 5.x maps to NOAA G1 threshold');

const legacyKp = normalizers.normalizeNoaaKp([
  ['time_tag', 'Kp'],
  ['2026-08-06T00:00:00Z', '1.33']
]);
equal(legacyKp.value, 1.33, 'legacy header-array product remains supported');
equal(legacyKp.stormScale, 'G0', 'quiet product remains G0');

const aurora = normalizers.normalizeNoaaOvation({
  'Observation Time': '2026-08-06T07:51:00Z',
  'Forecast Time': '2026-08-06T09:12:00Z',
  coordinates: [
    [0, 72, 18], [1, 63, 12], [2, 52, 9], [3, -70, 31], [4, -58, 11], [5, 0, 1]
  ]
});
equal(aurora.north.maxProbabilityPercent, 18, 'north peak is summarized');
equal(aurora.north.equatorwardLatitudeDeg, 63, 'north ten-percent boundary is derived');
equal(aurora.south.maxProbabilityPercent, 31, 'south peak is summarized');
equal(aurora.south.equatorwardLatitudeDeg, 58, 'south boundary uses absolute latitude');
equal(aurora.thresholdPercent, 10, 'derived oval threshold is explicit');

ok(worker.includes('cleanPath === "/api/nightwatch/global"'), 'same-origin Nightwatch endpoint is routed');
ok(worker.includes('s-maxage=900'), 'shared edge cache is fifteen minutes');
ok(worker.includes('kpAge > 12 * 60 * 60 * 1000'), 'Kp freshness is bounded');
ok(worker.includes('auroraAge > 6 * 60 * 60 * 1000'), 'OVATION freshness is bounded');
ok(worker.includes('cachedAge <= 6 * 60 * 60 * 1000'), 'last-known-good edge fallback is capped');
ok(worker.includes('payload.coordinates.length > 70000'), 'OVATION grid size is bounded');

async function cacheContractChecks() {
  const jsonResponse = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers }
  });
  const handlerFactory = new Function(
    'caches', 'fetch', 'withSecurityHeaders', 'jsonResponse',
    `const NOAA_KP_API=${JSON.stringify('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json')};\n` +
    `const NOAA_OVATION_API=${JSON.stringify('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json')};\n` +
    `const NIGHTWATCH_CACHE_URL=${JSON.stringify('https://spacecat.watch/api/nightwatch/global?schema=1')};\n` +
    `${cleanTextCode}\n${finiteNumberCode}\n${edgeResponseCode}\n${nightwatchCode}\n` +
    'return handleNightwatchGlobal;'
  );
  const security = (response) => response;
  let upstreamCalls = 0;
  let handler = handlerFactory(
    { default: { match: async () => jsonResponse({ fetchedAt: new Date().toISOString() }), put: async () => {} } },
    async () => { upstreamCalls += 1; throw new Error('must not fetch'); },
    security,
    jsonResponse
  );
  let response = await handler(new Request('https://spacecat.watch/api/nightwatch/global'), null);
  equal(response.headers.get('X-Spacecat-Cache'), 'HIT', 'fresh edge brief is reused');
  equal(upstreamCalls, 0, 'fresh edge brief suppresses both NOAA requests');

  const staleBody = { fetchedAt: new Date(Date.now() - 20 * 60 * 1000).toISOString() };
  handler = handlerFactory(
    { default: { match: async () => jsonResponse(staleBody), put: async () => {} } },
    async () => { throw new Error('simulated outage'); },
    security,
    jsonResponse
  );
  response = await handler(new Request('https://spacecat.watch/api/nightwatch/global'), null);
  equal(response.status, 200, 'recent last-known-good survives NOAA outage');
  equal(response.headers.get('X-Spacecat-Cache'), 'STALE', 'outage brief is visibly stale');

  handler = handlerFactory(
    { default: { match: async () => null, put: async () => {} } },
    async () => { throw new Error('cold outage'); },
    security,
    jsonResponse
  );
  response = await handler(new Request('https://spacecat.watch/api/nightwatch/global'), null);
  equal(response.status, 502, 'cold outage fails explicitly');
}

cacheContractChecks().then(() => {
  console.log(`NOAA global Nightwatch checks OK (${checks})`);
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
