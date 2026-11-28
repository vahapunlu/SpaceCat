#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const index = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
let checks = 0;
function ok(condition, label) {
  checks += 1;
  if (!condition) throw new Error(label);
}

const dispositionSource = index.match(/function missionDisposition\(status\)\{[\s\S]*?\n  \}\n  function liveGate/);
const phaseSource = index.match(/function heroPhase\(mission,diff,offline\)\{[\s\S]*?\n  \}\n  function heroWeatherNumber/);
const activeSource = index.match(/function missionTemporalState\(m,nowMs\)\{[\s\S]*?\n  \}\n  function activeLaunches\(list,nowMs\)\{[\s\S]*?\n  \}\n\n  var launchPromise/);
const offsetSource = index.match(/function timelineOffset\(value\)\{[\s\S]*?\n  \}/);
const countdownSource = index.match(/function heroCountdown\(m,diff,offline,statusOverride\)\{[\s\S]*?\n  \}/);
const tabSource = index.match(/function titleClock\(diff\)\{[\s\S]*?\n  \}\n  function heroTabClock\(m,diff\)\{[\s\S]*?\n  \}/);
const actionSource = index.match(/function heroTrackAction\(m,diff,phase,priority,offline\)\{[\s\S]*?\n  \}/);
ok(!!dispositionSource, 'mission disposition function is extractable');
ok(!!phaseSource, 'hero phase function is extractable');
ok(!!activeSource, 'active launch retention function is extractable');
ok(!!offsetSource, 'signed timeline formatter is extractable');
ok(!!countdownSource, 'hero countdown formatter is extractable');
ok(!!tabSource && !!actionSource, 'tab and track call-to-action are extractable');

const missionFunction = dispositionSource[0].replace(/\n  function liveGate[\s\S]*$/, '');
const phaseFunction = phaseSource[0].replace(/\n  function heroWeatherNumber[\s\S]*$/, '');
const activeFunction = activeSource[0].replace(/\n\n  var launchPromise[\s\S]*$/, '');
const timelineStubs = `
function timelineNow(){return {current:null,profile:{events:[],end:540},landing:null};}
function timelineEvent(profile,code,fallback){return fallback;}`;
const functions = new Function(`${missionFunction}\n${timelineStubs}\n${phaseFunction}\n${activeFunction}\nreturn {heroPhase,activeLaunches,missionTemporalState};`)();
const heroPhase = functions.heroPhase;
const activeLaunches = functions.activeLaunches;
const missionTemporalState = functions.missionTemporalState;
const timelineOffset = new Function(`function p2(n){return (n<10?'0':'')+n;}\n${offsetSource[0]}\nreturn timelineOffset;`)();
const heroUi = new Function(`${missionFunction}\nfunction tMinus(){return {short:'T-02:14',txt:'T- 00:02:14:59'};}\nfunction dataIsStale(m){return !!m.dataStale;}\nfunction p2(n){return String(n).padStart(2,'0');}\n${countdownSource[0]}\n${tabSource[0]}\n${actionSource[0]}\nreturn {heroCountdown,heroTabClock,heroTrackAction};`)();
const {heroCountdown,heroTabClock,heroTrackAction} = heroUi;

ok(timelineOffset(-2100) === 'T-35:00', 'pre-T0 timeline event uses T-minus without a double sign');
ok(timelineOffset(390) === 'T+6:30', 'post-T0 timeline event uses T-plus');
ok(heroCountdown({status:'TBC'},60_000,false) === '~T-02:14 · TBC',
  'unconfirmed schedule shows only an approximate minute-level clock');
ok(heroCountdown({status:'TBC'},-1,false) === 'T-0 PASSED · TBC',
  'unconfirmed past T-0 never becomes a false T-plus flight clock');
ok(heroCountdown({status:'Hold'},60_000,false) === 'T-0 HOLD · SOURCE WATCH',
  'hold never presents a precise launch-second countdown');
ok(heroCountdown({status:'No Go'},60_000,false) === 'T-0 NO-GO · SOURCE WATCH',
  'No Go cannot present a precise launch countdown');
ok(heroCountdown({status:'Go'},60_000,false) === 'T- 00:02:14:59',
  'confirmed schedule retains the exact local countdown');
ok(heroCountdown({status:'Go'},60_000,true) === 'OFFLINE DEMO',
  'offline mode cannot present the demo T-0 as a real clock');
ok(heroCountdown({status:'Go'},-1,false) === 'T-0 PASSED · AWAIT STATUS',
  'GO after T-0 never becomes a false T-plus flight clock');
ok(heroCountdown({status:'In Flight'},-1,false) === 'T- 00:02:14:59',
  'source-confirmed flight may use the precise mission clock');
ok(heroCountdown({status:'In Flight'},60_000,false) === 'T-0 CHECK · FLIGHT REPORTED',
  'future published T-0 and reported flight expose their contradiction');
ok(heroCountdown({status:'Success'},-1,false) === 'SUCCESS CONFIRMED',
  'final status replaces the clock');
ok(heroCountdown({status:'Go',dataStale:true},60_000,false) === 'T- 00:02:14:59',
  'snapshot age does not stop the clock to the last published T-0; DATA carries freshness');
ok(heroCountdown({status:'Go',verification:{code:'DIVERGENCE'}},60_000,false) === '~T-02:14 · T-0 CHECK',
  'divergent providers cannot claim second precision');
ok(heroCountdown({status:'mystery'},60_000,false) === '~T-02:14 · STATUS ?',
  'unknown status is visibly uncertain');
ok(heroTabClock({status:'TBC'},60_000) === 'T-0 TBC', 'browser tab does not suggest precise TBC countdown');
ok(heroTabClock({status:'No Go'},60_000) === 'T-0 NO-GO', 'browser tab shows no-go explicitly');
ok(heroTabClock({status:'In Flight'},60_000) === 'T-0 / FLIGHT CHECK', 'tab flags future T-0 versus flight status');
ok(heroTabClock({status:'Go'},-1) === 'T-0 STATUS PENDING', 'browser tab does not invent post-T0 flight');
ok(heroTabClock({status:'Go',dataStale:true},60_000) === 'T-00:01:00', 'browser tab preserves the last published countdown');
const priority={final:false};
ok(heroTrackAction({status:'TBC'},60_000,'pad',priority,false).tone === 'watch', 'TBC action is a watch, not live flight');
ok(heroTrackAction({status:'Hold'},60_000,'pad',priority,false).text === 'MONITOR HOLD ►', 'hold action is explicit');
ok(heroTrackAction({status:'No Go'},60_000,'pad',priority,false).text === 'MONITOR NO-GO ►', 'no-go action is explicit');
ok(heroTrackAction({status:'Go'},-1,'awaiting',priority,false).tone === 'watch', 'past-T0 GO action remains a watch');
ok(heroTrackAction({status:'In Flight'},-1,'ascent',priority,false).tone === 'live', 'flight action is source-gated');
ok(heroTrackAction({status:'Success'},-1,'success',{final:true},false) === null, 'final result removes track action');

ok(heroPhase('Go', 60_000, false) === 'pad', 'future GO mission stays on pad');
ok(heroPhase('Go', 5_000, false) === 'pad', 'GO near T-0 does not imply ignition');
ok(heroPhase('Go', -5_000, false) === 'awaiting', 'past T-0 without flight confirmation stays conservative');
ok(heroPhase('Hold', -5_000, false) === 'pad', 'hold never launches the hero rocket');
ok(heroPhase('No Go', -5_000, false) === 'pad', 'no-go never launches the hero rocket');
ok(heroPhase('TBC', -5_000, false) === 'pad', 'unconfirmed status never launches the hero rocket');
ok(heroPhase('In Flight', -5_000, false) === 'ignition', 'early confirmed flight shows ignition');
ok(heroPhase('In Flight', 5_000, false) === 'pad', 'future T-0 with flight status does not infer ignition');
ok(heroPhase('Launch in Flight', -60_000, false) === 'ascent', 'confirmed T+60 flight shows ascent');
ok(heroPhase('In Flight', -300_000, false) === 'upper', 'confirmed T+5m flight shows upper stage');
ok(heroPhase('In Flight', -1_200_000, false) === 'orbit', 'confirmed T+20m flight shows orbit watch');
ok(heroPhase('Success', -1_200_000, false) === 'success', 'confirmed success shows completion state');
ok(heroPhase('Payload Deployed', -1_200_000, false) === 'deployed', 'confirmed payload deployment has a distinct completion state');
ok(heroPhase('Failure', -60_000, false) === 'anomaly', 'failure shows anomaly without inferred path');
ok(heroPhase('Partial Failure', -60_000, false) === 'anomaly', 'partial failure shows anomaly without inferred path');
ok(heroPhase('In Flight', -60_000, true) === 'pad', 'offline demo never masquerades as live flight');

const NOW = Date.parse('2026-08-01T06:00:00Z');
const mission = (ageMs, status) => ({name:status, status, net:new Date(NOW-ageMs).toISOString()});
ok(activeLaunches([mission(2*60*60*1000, 'In Flight')], NOW).length === 1, 'confirmed flight remains primary for three hours');
ok(activeLaunches([mission(4*60*60*1000, 'In Flight')], NOW).length === 0, 'stale flight cannot pin the hero forever');
ok(activeLaunches([mission(75*60*1000, 'Success')], NOW).length === 1, 'recent final result remains visible');
ok(activeLaunches([mission(2*60*60*1000, 'TBC')], NOW).length === 0, 'stale unconfirmed schedule keeps the one-hour cutoff');
const future = mission(-2*60*60*1000, 'Go');
ok(activeLaunches([mission(75*60*1000, 'Success'), future], NOW)[0] === future,
  'an older final result cannot pin the hero ahead of the next launch');
const freshResult = mission(10*60*1000, 'Failure');
ok(activeLaunches([future, freshResult], NOW)[0] === future,
  'a running countdown takes priority over a completed result');
const flying = mission(30*60*1000, 'In Flight');
ok(activeLaunches([future, flying], NOW)[0] === flying, 'a confirmed flight outranks the future schedule');
ok(missionTemporalState(future, NOW).label === 'NEXT MISSION', 'future mission gets a truthful next-mission label');
ok(missionTemporalState(freshResult, NOW).label === 'MISSION RESULT', 'fresh final gets a truthful result label');
ok(missionTemporalState(mission(5*60*1000, 'Go'), NOW).code === 'PENDING', 'past T-0 GO is pending, not current flight');

ok(index.includes('STATUS-DRIVEN · NOT TELEMETRY'), 'orbit art discloses symbolic status-driven rendering');
ok(index.includes('NO FLIGHT PATH INFERRED'), 'anomaly art refuses to invent a trajectory');
ok(index.includes("SOURCE CONFIRMS '+disposition.label.replace"), 'final anomaly copy identifies the mission source rather than a site error');
ok(index.includes("var channelLabel=off?'MISSION CHANNEL':missionTemporalState(m).label"), 'hero heading follows temporal mission state');
ok(index.includes('T-0 PASSED · AWAIT STATUS'), 'source-lag state remains visibly conservative');
ok(index.includes("art.dataset.phase=phase"), 'rendered hero exposes its phase for deterministic QA');
ok(index.includes("role=\"img\" aria-label=\"Symbolic launch pad status\""), 'ASCII hero has an accessible image label');
ok(index.includes('source status + real clock drive this symbolic ignition frame'), 'ignition disclosure is visible');
ok(index.includes('upper-stage watch follows the mounted mission profile · not telemetry'), 'upper-stage profile disclosure is visible');
ok(index.includes('var trackAction=heroTrackAction(m,diff,phase,priority,off)'), 'track action is status-aware');
ok(index.includes("(stale?'CACHED DATA':'DATA LINK')"), 'hero distinguishes fresh data link from cached data');
ok(index.includes('document.title=heroTabClock(m,diff)'),
  'browser tab uses status-aware clock formatting');
ok(index.includes('animation:signalPulse') && index.includes('@keyframes signalPulse{50%{opacity:.62}}'),
  'priority track call remains visible at the dimmest pulse');
ok(index.includes("d.code==='FLIGHT'&&diff<=0&&diff>-3*60*60*1000"), 'watchstander follows confirmed flight beyond the old one-hour cutoff');
ok(index.includes("flightActive=missionDisposition(m.status).code==='FLIGHT'"), 'hero polling remains active while the source reports flight');
ok(index.includes("var watchForce=force==='watch', hardForce=force===true"), 'watch refresh is distinct from a hard manual refresh');
ok(index.includes("var freshFor=(watchForce||nearMission)?6*60*1000:30*60*1000"), 'near-launch cache tightens to six minutes');
ok(index.includes("getLaunches('watch')"), 'hero uses quota-aware watch refreshes');
ok(index.includes("if(disposition.code==='FLIGHT')return 6*60*1000"), 'confirmed flight refreshes at six-minute cadence');
ok(index.includes('return 10*60*1000'), 'quiet watch retains ten-minute cadence');
ok((index.match(/getLaunches\(true\)\.then\(function\(fresh\)/g) || []).length === 1,
  'only the user-engaged live tracker retains a hard refresh');
ok(index.includes("new CustomEvent('spacecat:launches-refreshed'"), 'late verification publishes one shared refresh signal');
ok(index.includes("window.addEventListener('spacecat:launches-refreshed',heroRefreshListener)"), 'hero listens for late verification refreshes');
ok(index.includes("window.removeEventListener('spacecat:launches-refreshed',heroRefreshListener)"), 'hero refresh listener is cleaned up');
ok(!index.includes("esc(tl.next.label)+' · T+'"), 'planned-event renderer never hard-codes T-plus');

const script = index.match(/<script>([\s\S]*?)<\/script>/);
ok(!!script, 'main script exists');
new Function(script[1]);
checks += 1;

console.log(`Status-driven hero checks OK (${checks})`);
