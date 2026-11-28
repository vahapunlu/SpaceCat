#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const worker = fs.readFileSync(path.join(root, 'web', '_worker.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'web', 'index.html'), 'utf8');
const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');

function between(source, start, end) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error(`source segment missing: ${start}`);
  return source.slice(a, b);
}

const normalizerCode = between(
  worker,
  'function cleanText',
  'async function handleRocketLaunchPrimary'
);
const api = new Function(
  `const BROADCAST_HOSTS=new Set(["youtube.com","www.youtube.com","youtu.be","x.com","www.x.com","twitter.com","www.twitter.com","bilibili.com","www.bilibili.com","live.bilibili.com"]);\n`+
  `${normalizerCode}\nreturn {rocketLaunchStatus,normalizeRocketLaunchBroadcasts,normalizeRocketLaunchData};`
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

const sample = {
  valid_auth: true,
  result: [
    {
      id: 6098,
      name: 'MISSION B',
      t0: '2026-08-02T10:00:00Z',
      result: -1,
      provider: { name: 'Agency B' },
      vehicle: { name: 'Rocket B' },
      pad: {
        name: 'PAD B',
        location: { name: 'Base B', state: 'CA', country: 'United States' }
      },
      missions: [{ description: 'Second mission' }]
    },
    {
      id: 6097,
      name: 'MISSION\u0000 A',
      slug: 'mission-a',
      t0: '2026-08-01T10:00:00Z',
      result: 1,
      provider: { name: 'Agency A' },
      vehicle: { name: 'Rocket A' },
      pad: {
        name: 'PAD A',
        location: { name: 'Base A', country: 'New Zealand', latitude: '-39.2615', longitude: '177.8649' }
      },
      missions: [{ description: 'First mission' }],
      media: [
        {
          media_url: 'https://x.com/i/broadcasts/1AxRnnrObgzxl',
          live_status: true,
          approved: true,
          featured: true
        },
        {
          media_url: 'https://x.com/i/broadcasts/1AxRnnrObgzxl',
          approved: true
        },
        {
          media_url: 'https://evil.example/watch/secret',
          approved: true
        },
        {
          media_url: 'http://www.youtube.com/watch?v=unsafe',
          approved: true
        },
        {
          youtube_vidid: 'SAFE123',
          approved: true
        }
      ]
    },
    {
      id: 6099,
      name: 'NO EXACT T0',
      t0: null,
      result: -1
    }
  ]
};

const normalized = api.normalizeRocketLaunchData(sample);
equal(normalized.length, 2, 'launches without exact T0 are excluded');
equal(normalized[0].id, 'rll-6097', 'records are sorted by exact T0');
equal(normalized[0].sourceSlug, 'mission-a', 'canonical slug is retained for durable mission links');
equal(normalized[0].sourceUrl, 'https://www.rocketlaunch.live/launch/mission-a', 'source record URL is safe');
equal(normalized[0].status, 'Launch Successful', 'result code maps to confirmed success');
equal(normalized[1].status, 'TBC', 'unset result stays conservative');
equal(normalized[0].source, 'RocketLaunch.Live', 'source attribution survives normalization');
equal(normalized[0].name, 'MISSION A', 'control characters are removed');
equal(normalized[0].lat, -39.2615, 'valid RLL location latitude is retained');
equal(normalized[0].lng, 177.8649, 'valid RLL location longitude is retained');
equal(normalized[1].loc, 'Base B, CA, United States', 'location is normalized');
equal(normalized[0].broadcasts.length, 2, 'safe webcast signals are deduplicated');
equal(normalized[0].broadcasts[0].platform, 'X', 'live X carrier keeps its platform');
equal(normalized[0].broadcasts[0].live, true, 'live signal is prioritized');
equal(normalized[0].broadcasts[1].platform, 'YouTube', 'video id becomes a safe YouTube URL');
ok(!JSON.stringify(normalized).includes('evil.example'), 'unapproved webcast hosts are discarded');
ok(!JSON.stringify(normalized).includes('http://'), 'non-HTTPS webcast URLs are discarded');
equal(api.rocketLaunchStatus(0), 'Launch Failure', 'failure result maps safely');
equal(api.rocketLaunchStatus(2), 'Partial Failure', 'partial failure maps safely');
equal(api.rocketLaunchStatus(3), 'In-Flight Abort', 'abort result is preserved');
equal(
  api.normalizeRocketLaunchData({ response: sample }).length,
  2,
  'premium response envelope is accepted'
);
const guardedFuture = api.normalizeRocketLaunchData({ result: [{
  id: 7000,
  name: 'FUTURE OUTCOME CONFLICT',
  t0: '2026-08-10T12:00:00Z',
  result: 0
}] }, Date.parse('2026-08-03T00:00:00Z'))[0];
equal(guardedFuture.status, 'TBC', 'a contradictory final result before T-0 is never presented as flight truth');
equal(guardedFuture.sourceResult, 'Launch Failure', 'suppressed provider result remains available for diagnostics');
equal(guardedFuture.statusGuard, 'PRE-T0 OUTCOME SUPPRESSED', 'pre-T-0 outcome conflict is explicitly tagged');

ok(worker.includes('https://fdo.rocketlaunch.live/json/launches/next/5'), 'primary uses the free public feed');
ok(!worker.includes('env.ROCKETLAUNCH_API_KEY'), 'live and shared mission endpoints require no paid key');
ok(worker.includes('access: "public"'), 'public access is disclosed in the API envelope');
ok(worker.includes('signal: AbortSignal.timeout(8000)'), 'public upstream has a hard deadline');
ok(worker.includes('caches.default'), 'public schedule is edge cached');
ok(worker.includes('upcoming?schema=3'), 'schema-v3 cache key cannot reuse the former standby payload');
ok(worker.includes('schema: 3'), 'public endpoint announces the primary-source schema');
ok(worker.includes('role: "primary"'), 'public endpoint declares RocketLaunch.Live as primary');
ok(worker.includes('slice(0, 5)'), 'public response is limited to five exact launches');
ok(worker.includes('"X-Robots-Tag": "noindex, nofollow"'), 'API response stays out of search');
ok(index.includes('var RLL_PRIMARY="/api/launches/upcoming?schema=3"'), 'browser calls only the same-origin primary vault');
ok(index.includes('fetchWithTimeout(RLL_PRIMARY') && index.includes('},4000)'), 'browser primary request is bounded');
ok(index.includes('var LL2="https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=12&mode=detailed"'), 'browser verification uses the current detailed LL2 feed');
ok(index.includes('fetchLl2(LL2)') && index.includes("fetchWithTimeout(url,{headers:{Accept:'application/json'}},8000)"), 'browser enrichment request is bounded through shared rate-limit guard');
ok(index.includes('activeLaunches((j.results||[]).map(slim))'), 'detailed LL2 verification is normalized before enrichment');
ok(index.includes('Date.now()-cached.t<6*60*60*1000'), 'explicit recent-launch reads keep a six-hour device cache');
ok(index.includes('Date.now()-cached.t<12*60*60*1000'), 'explicit space-event reads keep a twelve-hour device cache');
ok(worker.includes("connect-src 'self' https://ll.thespacedevs.com"), 'CSP permits the bounded per-device verification channel');
ok(!index.includes('CREW_DIRECT'), 'crew fallback cannot bypass the edge manifest');
ok(!index.includes('fdo.rocketlaunch.live'), 'premium origin and key path stay out of the browser bundle');
ok(index.includes('function enrichPrimaryLaunches(primary,verification)'), 'RLL-first enrichment boundary is explicit');
ok(index.includes("source: \"RocketLaunch.Live\"") || worker.includes('source: "RocketLaunch.Live"'), 'primary source attribution is explicit');
ok(index.includes('Data by RocketLaunch.Live (primary)'), 'required attribution and primary role are visible');
ok(index.includes('Launch Library 2 (verification + enrichment)'), 'LL2 role is disclosed');
ok(!worker.includes('handleLl2Feed'), 'Pages does not centralize the IP-scoped LL2 quota');
ok(index.includes('var freshFor=(watchForce||nearMission)?6*60*1000:30*60*1000'), 'verification refresh is adaptive and remains under the per-device hourly quota');
ok(index.includes('if(primary&&primary.length){') && index.includes('enrichPrimaryLaunches(primary,verification||[])'), 'RLL wins whenever primary records exist');
ok(index.includes('verification&&verification.length?fallbackVerification(verification):null'), 'LL2 is a declared fallback only when RLL is unavailable');
ok(index.includes('softDeadline(verificationPromise,2500)'), 'LL2 enrichment cannot block a healthy RLL primary beyond the soft deadline');
ok(worker.includes('const OPEN_METEO_FORECAST_API'), 'T-0 pad weather has one server-owned forecast origin');
ok(worker.includes('results.map(enrichLaunchT0Weather)'), 'normalized primary missions receive optional T-0 weather enrichment');
ok(worker.includes('/api/internal/t0wx/'), 'T-0 weather uses a deterministic shared edge-cache key');
ok(worker.includes('s-maxage=1800, stale-while-revalidate=21600'), 'T-0 weather cache protects the upstream forecast service');
ok(worker.includes('source: "Open-Meteo"'), 'weather provenance remains explicit in the public envelope');
ok(index.includes("m&&m.t0wx&&m.t0wx.source==='Open-Meteo'"), 'browser reuses server weather instead of duplicating the provider request');
ok(gitignore.split(/\r?\n/).includes('keystore/'), 'local secret directory is ignored');
ok(worker.includes('Strict-Transport-Security'), 'all worker responses receive HSTS');
ok(!/return Response\.redirect\(/.test(worker), 'redirect responses pass through the security-header boundary');
ok(index.includes('/[&<>"\']/g'), 'HTML escaping covers text and attribute quotes');

const script = index.match(/<script>([\s\S]*?)<\/script>/);
ok(!!script, 'main application script exists');
new Function(script[1]);
checks += 1;

console.log(`RocketLaunch.Live primary checks OK (${checks})`);
