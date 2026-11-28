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
const issCode = between(worker, 'function normalizeIssPosition', 'function stableDailyHash');
const normalize = new Function(
  `${cleanTextCode}\n${finiteNumberCode}\n${issCode}\nreturn normalizeIssPosition;`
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

const position = normalize({
  id: 25544,
  latitude: -51.1539,
  longitude: -87.5595,
  altitude: 437.007,
  velocity: 27536.086,
  visibility: 'eclipsed',
  footprint: 4592.996,
  timestamp: 1786000073,
  solar_lat: 16.667,
  solar_lon: 74.512,
  units: 'kilometers'
});
ok(position != null, 'valid ISS payload is normalized');
equal(position.noradId, 25544, 'NORAD identity is pinned');
equal(position.visibility, 'eclipsed', 'source visibility survives normalization');
equal(position.observedAt, '2026-08-06T07:07:53.000Z', 'epoch becomes explicit UTC');
equal(position.units, 'kilometers', 'units remain explicit');
equal(normalize({ ...position, id: 1, timestamp: 1786000073 }), null, 'wrong NORAD object is rejected');
equal(normalize({ ...position, id: 25544, timestamp: 1786000073, latitude: 91 }), null, 'invalid latitude is rejected');
equal(normalize({ ...position, id: 25544, timestamp: 1786000073, altitude: 120 }), null, 'implausible altitude is rejected');

ok(worker.includes('cleanPath === "/api/iss/position"'), 'same-origin ISS endpoint is routed');
ok(worker.includes('fetchedAge < 10000'), 'edge freshness is bounded to ten seconds');
ok(worker.includes('positionAge > 10 * 60 * 1000'), 'fresh upstream position age is validated');
ok(worker.includes('cachedPositionAge <= 30 * 60 * 1000'), 'edge stale fallback is capped');
ok(worker.includes('signal: AbortSignal.timeout(6000)'), 'upstream request has a hard deadline');
ok(worker.includes('max-age=2, s-maxage=10'), 'browser and edge cache windows are explicit');

async function cacheContractChecks() {
  const jsonResponse = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers }
  });
  const handlerFactory = new Function(
    'caches', 'fetch', 'withSecurityHeaders', 'jsonResponse',
    `const ISS_POSITION_API=${JSON.stringify('https://api.wheretheiss.at/v1/satellites/25544')};\n` +
    `const ISS_POSITION_CACHE_URL=${JSON.stringify('https://spacecat.watch/api/iss/position?schema=1')};\n` +
    `${cleanTextCode}\n${finiteNumberCode}\n${edgeResponseCode}\n${issCode}\nreturn handleIssPosition;`
  );
  const security = (response) => response;
  const currentBody = {
    schema: 1,
    fetchedAt: new Date().toISOString(),
    position: { observedAt: new Date().toISOString() }
  };
  let upstreamCalls = 0;
  let handler = handlerFactory(
    { default: { match: async () => jsonResponse(currentBody), put: async () => {} } },
    async () => { upstreamCalls += 1; throw new Error('must not fetch'); },
    security,
    jsonResponse
  );
  let response = await handler(new Request('https://spacecat.watch/api/iss/position'), null);
  equal(response.headers.get('X-Spacecat-Cache'), 'HIT', 'fresh edge position suppresses upstream');
  equal(upstreamCalls, 0, 'fresh edge position makes zero upstream calls');

  const staleBody = {
    schema: 1,
    fetchedAt: new Date(Date.now() - 15000).toISOString(),
    position: { observedAt: new Date(Date.now() - 20000).toISOString() }
  };
  handler = handlerFactory(
    { default: { match: async () => jsonResponse(staleBody), put: async () => {} } },
    async () => { throw new Error('simulated outage'); },
    security,
    jsonResponse
  );
  response = await handler(new Request('https://spacecat.watch/api/iss/position'), null);
  equal(response.status, 200, 'recent last-known-good survives upstream outage');
  equal(response.headers.get('X-Spacecat-Cache'), 'STALE', 'fallback is visibly stale');

  handler = handlerFactory(
    { default: { match: async () => null, put: async () => {} } },
    async () => { throw new Error('cold outage'); },
    security,
    jsonResponse
  );
  response = await handler(new Request('https://spacecat.watch/api/iss/position'), null);
  equal(response.status, 502, 'cold outage fails explicitly');
}

cacheContractChecks().then(() => {
  console.log(`ISS position edge checks OK (${checks})`);
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
