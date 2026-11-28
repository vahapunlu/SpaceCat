import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
import {COPY,DATA_COPY,STORES,mount} from '../web/terella/view.mjs';
const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
assert.match(html,/terella:function\(\)\{return terellaStart\(\);\}/);
assert.match(html,/helpPick\(space,\[0,3,9,10,11,12,17\]\)/);
assert.match(html,/function returnHome\(\)\{\s*experienceClear\('terella'\)/);
assert.match(html,/cmd=parts\[0\];\s*experienceClear\('terella'\)/);
assert.match(html,/if\(!active\|\|!host.isConnected\)return/);
assert.doesNotMatch(html.slice(html.indexOf('function homeMount('),html.indexOf('function heroMount(')),/terella/i);
assert.doesNotMatch(html.slice(0,html.indexOf('</head>')),/terella/i);
assert.deepEqual(Object.keys(COPY),['en','tr','es','fr','ja','de','ru','zh']);
for(const c of Object.values(COPY)){assert.equal(c.length,7);assert(c.every(s=>s.length>0));}
assert.deepEqual(Object.keys(DATA_COPY),Object.keys(COPY));
for(const c of Object.values(DATA_COPY)){assert.equal(c.length,3);assert(c.every(s=>s.length>0));assert(c[0].includes('2026'));}
assert.equal(STORES.ios,'https://apps.apple.com/app/id6808062323');
assert.equal(STORES.android,'https://play.google.com/store/apps/details?id=watch.spacecat.gdelt');
assert(statSync(new URL('../web/terella/earth.mp4',import.meta.url)).size<600000);
assert(statSync(new URL('../web/terella/data-world-v1.mp4',import.meta.url)).size<2500000);
const source=readFileSync(new URL('../web/terella/view.mjs',import.meta.url),'utf8');
assert.doesNotMatch(source,/fetch\(|localStorage|setInterval|setTimeout|<iframe/);
class Element {
  listeners=new Map();attrs={};textContent='';hidden=false;paused=true;playCount=0;loads=0;
  addEventListener(t,f){if(!this.listeners.has(t))this.listeners.set(t,new Set());this.listeners.get(t).add(f);}
  removeEventListener(t,f){this.listeners.get(t)?.delete(f);}
  emit(t,arg={}){for(const f of [...(this.listeners.get(t)||[])])f(arg);}
  setAttribute(k,v){this.attrs[k]=v;}getAttribute(k){return this.attrs[k]??null;}removeAttribute(k){delete this.attrs[k];}
  set src(value){this.attrs.src=value;}
  append(...children){this.children=children;}
  play(){this.paused=false;this.playCount++;return Promise.resolve();}pause(){this.paused=true;}load(){this.loads++;}
}
const doc=new Element(),pref=new Element();doc.hidden=false;pref.matches=false;
doc.createElement=()=>new Element();
globalThis.document=doc;globalThis.matchMedia=()=>pref;
Object.defineProperty(globalThis,'navigator',{value:{connection:{saveData:false}},configurable:true});
let observation,disconnected=false;
globalThis.IntersectionObserver=class {constructor(fn){observation=fn;}observe(){}disconnect(){disconnected=true;}};
function harness(locale){const nodes=new Map();return {nodes,host:{innerHTML:'',querySelector(s){if(!nodes.has(s))nodes.set(s,new Element());return nodes.get(s);},replaceChildren(){this.innerHTML='';}},locale};}
let exits=0;const h=harness('tr'),view=mount(h.host,{locale:'tr',onExit:()=>exits++}),video=h.nodes.get('video'),motion=h.nodes.get('[data-motion]');
assert.equal(video.getAttribute('src'),null,'no media load before visibility');
observation([{isIntersecting:true}]);assert.equal(video.paused,false);assert.equal(video.getAttribute('src'),'/terella/data-world-v1.mp4');
assert.equal(h.nodes.get('footer').textContent,DATA_COPY.tr[0]);
doc.hidden=true;doc.emit('visibilitychange');assert(video.paused);doc.hidden=false;doc.emit('visibilitychange');assert(!video.paused);
motion.emit('click');assert(video.paused);observation([{isIntersecting:false}]);observation([{isIntersecting:true}]);assert(video.paused,'manual pause survives visibility changes');
motion.emit('click');assert(!video.paused);pref.matches=true;pref.emit('change');assert(video.paused);
assert.equal(h.nodes.get('.terella-disclosure').textContent,COPY.tr[2]);
h.nodes.get('[data-exit]').emit('click');assert.equal(exits,1);
doc.emit('keydown',{key:'Escape',preventDefault(){}});assert.equal(exits,2);
view.destroy();view.destroy();assert(video.paused);assert.equal(video.getAttribute('src'),null);assert(disconnected);assert.equal(h.host.innerHTML,'');
assert([...doc.listeners.values()].every(s=>s.size===0));assert([...pref.listeners.values()].every(s=>s.size===0));
for(const mode of ['reduced','savedata']){pref.matches=mode==='reduced';navigator.connection.saveData=mode==='savedata';const x=harness();const v=mount(x.host);observation([{isIntersecting:true}]);assert.equal(x.nodes.get('video').getAttribute('src'),null);v.destroy();}
pref.matches=false;navigator.connection.saveData=false;
const x=harness(),v=mount(x.host);observation([{isIntersecting:true}]);x.nodes.get('video').emit('error');assert(x.nodes.get('[data-motion]').hidden);assert(x.nodes.get('video').paused);v.destroy();
console.log('TERELLA: lazy loading, home isolation, all 8 languages, links, lifecycle, pause, visibility, reduced motion, Save-Data, error fallback and cleanup passed.');
