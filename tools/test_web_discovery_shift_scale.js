#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '../web/index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, 'terminal script exists');
new Function(script);
let checks = 1;
function check(value, label) { checks++; assert.ok(value, label); }
function extractFunction(source, name) {
  const start = source.indexOf(`  function ${name}(`);
  assert.notEqual(start, -1, `${name} exists`);
  const end = source.indexOf('\n  function ', start + 1);
  return source.slice(start, end < 0 ? undefined : end);
}

const copyStart = script.indexOf('  var DISCOVERY_COPY=');
const copyEnd = script.indexOf('  function discoveryText(', copyStart);
check(copyStart >= 0 && copyEnd > copyStart, 'discovery copy is mounted');
const ctx = {
  Date, Number, Array, String, Math, isFinite,
  LOCALE: 'en', state: { launches: [] },
  localStorage: (() => {
    const store = new Map();
    return { getItem: key => store.get(key) || null, setItem: (key, value) => store.set(key, value), store };
  })(),
  dataAge: mission => Date.now() - Date.parse(mission.dataFetchedAt),
  dataIsStale: mission => Date.now() - Date.parse(mission.dataFetchedAt) > 600000,
  esc: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
  commandButton: command => `<button data-command="${command}">${command}</button>`,
};
vm.createContext(ctx);
vm.runInContext(script.slice(copyStart, copyEnd), ctx);
['discoveryText', 'shiftSnapshot', 'shiftPrevious', 'shiftLogText', 'rememberShift', 'scaleView'].forEach(name => {
  vm.runInContext(extractFunction(script, name), ctx);
});
for (const locale of ['en', 'tr', 'es', 'fr', 'ja', 'de', 'ru', 'zh']) {
  ctx.LOCALE = locale;
  for (const key of ['intro', 'launch', 'sky', 'archive', 'first', 'changed', 'moved', 'steady',
    'waiting', 'cached', 'explore', 'scale1', 'scale2', 'scale3', 'scaleNote',
    'scaleIntro', 'scaleReset', 'scaleSource', 'archived', 'archiveMissing']) {
    check(typeof ctx.discoveryText(key) === 'string' && ctx.discoveryText(key).length > 4,
      `${locale}: ${key} is translated`);
  }
}
ctx.LOCALE = 'en';
check(ctx.shiftLogText().includes('Mission carrier not mounted'), 'empty carrier has honest fallback');
check(!ctx.localStorage.store.has('sc_shift_v1'), 'reading a missing carrier does not save a baseline');
const mission = { id: 'rll-204', name: 'Test flight', net: '2026-09-28T12:00:00Z',
  status: 'TBC', dataFetchedAt: new Date().toISOString() };
ctx.state.launches = [mission];
check(ctx.shiftLogText().includes('First shift'), 'first observed mission is identified');
ctx.rememberShift();
check(ctx.shiftLogText().includes('No mission or T-0 change'), 'same mission does not invent a change');
ctx.state.launches = [{ ...mission, net: '2026-09-28T13:00:00Z' }];
check(ctx.shiftLogText().includes('published T-0 changed'), 'real T-0 shift is detected');
ctx.state.launches = [{ ...mission, id: 'rll-205' }];
check(ctx.shiftLogText().includes('different mission'), 'mission replacement is detected');
ctx.state.launches = [{ ...mission, dataFetchedAt: new Date(Date.now() - 3600000).toISOString() }];
check(ctx.shiftLogText().includes('Cached snapshot'), 'stale source is clearly labeled');
ctx.rememberShift();
check(JSON.parse(ctx.localStorage.getItem('sc_shift_v1')).id === 'rll-204', 'stale data cannot replace saved baseline');
for (let stage = 1; stage <= 3; stage++) {
  const view = ctx.scaleView(String(stage));
  check(view.includes(`STAGE ${stage} OF 3`), `scale stage ${stage} renders`);
  check(view.includes('Reference geometry') && view.includes('SOURCE'), `scale stage ${stage} names its limit and source`);
  check((view.match(/-/g) || []).length >= 24, `scale stage ${stage} keeps a bounded strip`);
}
check(ctx.scaleView('4').includes('INVALID STAGE'), 'scale rejects unknown stages');
check(html.includes("fsEntry('START.HERE')"), 'START.HERE appears in home listing');
check(html.includes("fsEntry('SHIFT.LOG')"), 'SHIFT.LOG appears in ops listing');
check(html.includes("fsEntry('scale','dir')"), 'scale instrument appears in observatory');
check(html.includes("actions:['next','iss','tree /library']"), 'first trails have safe touch actions');
check(html.includes('cat \\/ops\\/SHIFT\\.LOG'), 'safe file action is allowed in click handler');
console.log(`Discovery, shift and scale checks OK (${checks})`);
