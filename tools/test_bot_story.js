#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '..', 'bot', 'src', 'index.js'), 'utf8');
const body = source.replace(/export default[\s\S]*$/, '');
const api = new Function(`${body}\nreturn {canonicalStatus,effectiveStatus,normalizePrimary,applyVerification,alertText,renderMissionCard,missionCardAlt,missionFingerprint,candidateAlerts,missionTheme,missionHook,scheduleStamp,copyWeight,cardPhase};`)();

let checks = 0;
function ok(condition, label) {
  checks += 1;
  if (!condition) throw new Error(label);
}
function equal(actual, expected, label) {
  ok(actual === expected, `${label}: expected ${expected}, got ${actual}`);
}

async function main() {
  equal(api.canonicalStatus('Launch Successful'), 'Success', 'RLL success maps to canonical status');
  equal(api.canonicalStatus('In Flight'), 'In Flight', 'LL2 flight maps to canonical status');
  equal(api.canonicalStatus('Hold'), 'Hold', 'hold remains explicit');

  const primary = {
    results: [{
      id: 'rll-42', name: 'Aurora Science Mission', net: '2026-09-13T18:49:00.000Z',
      status: 'TBC', agency: 'Example Space', rocket: 'Example 9', pad: 'SLC-40',
      loc: 'Cape Canaveral', desc: 'A science payload.', authority: 'primary',
      t0wx: { kind: 'cloud', wind: 20.8, cloud: 100 },
    }],
  };
  const verification = {
    ageMinutes: 0,
    data: { results: [{
      name: 'Aurora Science Mission', net: '2026-09-13T18:49:40.000Z',
      status: { abbrev: 'Go', name: 'Go for Launch' },
    }] },
  };
  const mission = api.applyVerification(primary, verification).results[0];
  equal(api.normalizePrimary({source:'RocketLaunch.Live',access:'public',...primary}).results[0].source,
    'RocketLaunch.Live', 'public schedule is never mislabeled Premium');
  equal(mission.verifyStatus, 'Go', 'LL2 contributes fresh live status');
  ok(mission.sourceLock, 'two schedules within two minutes form a source lock');
  equal(api.effectiveStatus(mission), 'Go', 'verification status drives final count gate');

  for (const kind of ['t180', 't60', 't10', 'liftoff', 'hold', 'scrubbed', 'success', 'failure']) {
    const text = api.alertText(kind, mission, kind === 't180' ? 180 : 60);
    ok(text && text.length <= 280, `${kind} copy fits the X limit`);
  }
  ok(api.alertText('t60', mission, 58).includes('GO / time may change'), 'honest plain-language status is visible');
  ok(api.alertText('t60', mission, 58).includes('2026-09-13 18:49 UTC'), 'absolute UTC schedule survives later viewing');
  ok(api.alertText('t180', mission, 180).includes('science payload'), 'mission-specific hook is present');

  equal(api.candidateAlerts(mission, 58).map(([kind]) => kind).join(','), 't60', 'T-60 opens one mission alert');
  equal(api.candidateAlerts(mission, 8).map(([kind]) => kind).join(','), 't10', 'fresh GO verification opens final count');
  equal(api.candidateAlerts(mission, 8, true).length, 0, 'degraded standby cannot claim final count');
  equal(api.candidateAlerts({ ...mission, verifyStatus: 'In Flight' }, -4).map(([kind]) => kind).join(','), 'liftoff', 'flight status opens ascent signal');
  equal(api.candidateAlerts({ ...mission, verifyStatus: 'Hold' }, 12).map(([kind]) => kind).join(','), 'hold', 'hold suppresses countdown and opens hold update');

  const png = await api.renderMissionCard(mission, 't60', 58);
  ok(png instanceof Uint8Array, 'mission card renders to bytes');
  equal([...png.slice(0, 8)].join(','), '137,80,78,71,13,10,26,10', 'mission card is a PNG');
  ok(png.length < 5 * 1024 * 1024, 'mission card stays below the X image limit');
  ok(api.missionCardAlt(mission, 't60', 58).includes('not live telemetry'), 'card has honest alt text');
  ok(!api.missionCardAlt(mission, 'success', 0).includes('T-00'), 'result card never presents a countdown');
  equal(api.scheduleStamp({net:'bad'}), 'TIME UNCONFIRMED', 'invalid dates do not crash rendering');
  equal(api.missionTheme({name:'Crew-13',desc:'An uncrewed test flight.'}), 'MISSION', 'uncrewed description blocks crew theme');
  equal(api.missionTheme({name:'Launch',desc:'A cargo mission to the crew aboard the station.'}), 'MISSION', 'cargo is not presented as crew transport');
  equal(api.missionTheme({name:'Starlink 1'}), 'COMMS', 'communications uses its own visual theme');
  equal(api.missionTheme({name:'Lunar probe'}), 'LUNAR', 'lunar uses its own visual theme');
  equal(api.missionTheme({name:'Space telescope'}), 'SCIENCE', 'observatory uses its own visual theme');
  equal(api.missionTheme({name:'Crew-13'}), 'CREW', 'identified crew mission uses capsule theme');
  ok(api.missionHook({name:'Unknown'}).includes('not confirmed'), 'unknown payload gets no invented mission purpose');
  ok(api.missionHook({name:'Aurora',desc:'The observatory will measure solar activity.'}).includes('measure solar activity'), 'source purpose is retained');
  for (const kind of ['t180','t60','t10','liftoff','hold','scrubbed','success','failure']) {
    const long = {...mission,name:'長征🚀'.repeat(80),rocket:'🚀'.repeat(60),pad:'站'.repeat(100),desc:'The payload will study '+ '星'.repeat(100)};
    ok(api.copyWeight(api.alertText(kind,long,10))<=280, `${kind} Unicode copy stays within conservative X budget`);
    ok(!api.alertText(kind,{...mission,name:'@someone https://bad.example #spam'},10).includes('@someone'), `${kind} feed cannot inject mentions`);
  }

  ok(source.includes('payload.reply = { in_reply_to_tweet_id:'), 'later alerts can join the mission thread');
  ok(source.includes('thread:v1:'), 'thread roots are persisted in KV');
  ok(source.includes('media/metadata/create.json'), 'generated media receives alt text');
  ok(source.includes('RLL public primary / LL2 verification'), 'debug surface declares free source authority');

  console.log(`Bot story checks OK (${checks}) · mission card ${png.length} bytes`);
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
