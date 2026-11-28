#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const workerSource = fs.readFileSync(path.join(__dirname, '../web/_worker.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../web/index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, 'terminal script exists');
let checks = 0;
function check(value, label) { checks++; assert.ok(value, label); }

async function main() {
  const edge = new Map();
  const caches = { default: {
    match: async key => edge.get(key.url)?.clone() || null,
    put: async (key, response) => { edge.set(key.url, response.clone()); },
  } };
  let upstreamCalls = 0;
  let upstreamId = 204;
  let upstreamSlug = 'test-flight';
  const fakeFetch = async (url, options) => {
    upstreamCalls++;
    check(url === 'https://fdo.rocketlaunch.live/json/launches/next/5', 'shared mission uses only the free schedule');
    check(!options.headers.Authorization, 'no premium credential is transmitted');
    check(!url.includes('test-secret'), 'unused old credential never enters a URL');
    return new Response(JSON.stringify({ result: [{
      id: upstreamId, name: '<MISSION>', slug: upstreamSlug, t0: '2026-09-01T12:00:00Z',
      result: 1, provider: { name: 'Agency' }, vehicle: { name: 'Rocket' },
      pad: { name: 'Pad 1' }, missions: [{ description: 'A test mission.' }],
    }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const worker = new Function('fetch', 'caches',
    workerSource.replace('export default', 'const __worker =') +
      '\nreturn { handleRocketLaunchMission };')(fakeFetch, caches);
  const base = 'https://spacecat.watch/api/launches/mission/';
  const request = new Request(base + 'test-flight');
  let response = await worker.handleRocketLaunchMission(request,
    { ROCKETLAUNCH_API_KEY: 'test-secret' }, null, '/api/launches/mission/test-flight');
  check(response.status === 200, 'exact mission lookup succeeds');
  let payload = await response.json();
  check(payload.mission.id === 'rll-204', 'public record retains exact ID');
  check(payload.mission.sourceSlug === 'test-flight', 'public record retains exact provider slug');
  check(payload.mission.status === 'Launch Successful', 'published result is preserved');
  check(payload.mission.sourceUrl === 'https://www.rocketlaunch.live/launch/test-flight',
    'provider source record is linked');
  check(response.headers.get('X-Robots-Tag') === 'noindex, nofollow', 'API is not indexed');
  check(upstreamCalls === 1, 'first request uses one public call');
  response = await worker.handleRocketLaunchMission(request,
    { ROCKETLAUNCH_API_KEY: 'test-secret' }, null, '/api/launches/mission/test-flight');
  check(response.headers.get('X-Spacecat-Cache') === 'HIT' && upstreamCalls === 1,
    'repeat lookup is served from edge cache');
  response = await worker.handleRocketLaunchMission(new Request(base + 'test-flight', { method: 'HEAD' }),
    { ROCKETLAUNCH_API_KEY: 'test-secret' }, null, '/api/launches/mission/test-flight');
  check(response.status === 200 && (await response.text()) === '', 'HEAD has no response body');
  response = await worker.handleRocketLaunchMission(new Request(base + 'bad.slug'),
    { ROCKETLAUNCH_API_KEY: 'test-secret' }, null, '/api/launches/mission/bad.slug');
  check(response.status === 400 && upstreamCalls === 1, 'invalid ID never reaches provider');
  response = await worker.handleRocketLaunchMission(new Request(base + 'another-flight', { method: 'POST' }),
    { ROCKETLAUNCH_API_KEY: 'test-secret' }, null, '/api/launches/mission/another-flight');
  check(response.status === 405, 'mutation methods are rejected');
  response = await worker.handleRocketLaunchMission(new Request(base + 'another-flight'),
    {}, null, '/api/launches/mission/another-flight');
  check(response.status === 404, 'without a premium key an absent public mission is honestly unavailable');
  upstreamId = 999;
  upstreamSlug = 'test-flight';
  response = await worker.handleRocketLaunchMission(new Request(base + 'another-flight'),
    { ROCKETLAUNCH_API_KEY: 'test-secret' }, null, '/api/launches/mission/another-flight');
  check(response.status === 404, 'mismatched provider slug is never substituted');

  const ctx = {
    Date, Promise, URL, encodeURIComponent, SITE: 'https://spacecat.watch/',
    discoveryText: () => 'Exact source record. No live countdown.',
    esc: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    fetchWithTimeout: async () => ({ ok: true, json: async () => payload }),
  };
  vm.createContext(ctx);
  const linkStart = script.indexOf('  function missionDeepLink(');
  const linkEnd = script.indexOf('\n  function flightRecordText(', linkStart);
  check(linkStart >= 0 && linkEnd > linkStart, 'single mission deep-link builder exists');
  vm.runInContext(script.slice(linkStart, linkEnd), ctx);
  check(ctx.missionDeepLink(payload.mission) ===
    'https://spacecat.watch/launch?mission=rll-204&slug=test-flight',
  'new shares carry both stable identity and source slug');
  const start = script.indexOf('  function sharedMissionRecord(');
  const end = script.indexOf('\n  /* ── DEEP SPACE', start);
  check(start >= 0 && end > start, 'client archive reader exists');
  vm.runInContext(script.slice(start, end), ctx);
  const view = ctx.sharedMissionRecord(payload.mission, payload.fetchedAt);
  check(view.includes('&lt;MISSION&gt;') && !view.includes('<MISSION>'), 'record escapes provider text');
  check(view.includes('RocketLaunch.Live') && view.includes('No live countdown'), 'record names source and model boundary');
  check((await ctx.findSharedMission('rll-204', 'test-flight')).mission.id === 'rll-204', 'client accepts exact response');
  check(await ctx.findSharedMission('rll-0', 'test-flight') === null, 'client rejects invalid mission ID before fetch');
  check(await ctx.findSharedMission('rll-204', 'bad.slug') === null, 'client rejects invalid slug before fetch');
  ctx.fetchWithTimeout = async () => ({ ok: true, json: async () => ({ mission: { id: 'rll-999', sourceSlug: 'test-flight' } }) });
  check(await ctx.findSharedMission('rll-204', 'test-flight') === null, 'client rejects mismatched response');
  console.log(`Mission archive checks OK (${checks})`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
