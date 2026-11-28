#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(path.join(__dirname,'../web/index.html'),'utf8');
function section(start,end){const a=html.indexOf(start),b=html.indexOf(end,a);assert(a>=0&&b>a);return html.slice(a,b);}
const plan=new Function(section('  function outputScrollDelta(', '  function scroll(')+'return outputScrollDelta;')();
let checks=0;function check(value,label){checks++;assert(value,label);}
check(plan({top:850},{bottom:950},6,590,false)===360,'short result reveals its bottom above the dock');
check(plan({top:850},{bottom:2000},6,590,false)===844,'long help opens at the start rather than skipping to its last lines');
check(plan({top:40},{bottom:280},6,590,false)===0,'already visible short output stays still');
check(plan({top:-40},{bottom:280},6,590,false)===-46,'output above the visible window can be recalled');
check(plan({top:850},{bottom:1150},6,590,true)===844,'dominant ISS scene aligns to the visible top');
check(plan({top:850},{bottom:1150},36,270,true)===814,'mobile scene accounts for visual viewport offsets and keyboard');
check(plan({top:850},{bottom:1150},36,40,true)===0,'nearly closed viewport does not produce erratic scrolling');

// Execute the production append, kernel, ISS entry/exit, and scroll code with
// document geometry. In particular ISS sets busy BEFORE appending its scene.
let scrollY=0,nextTop=1200,focusCalls=0,cursorCalls=0;
const frames=[],timeouts=[],handlers=[],classes=new Set(),moves=[];
function node(top=nextTop,height=30){return {isConnected:true,top,height,
  getBoundingClientRect(){return {top:this.top-scrollY,bottom:this.top+this.height-scrollY,height:this.height};},
  querySelector(){return null;}};}
let latestScene;
const out={children:[],lastElementChild:null,appendChild(n){this.children.push(n);this.lastElementChild=n;nextTop=n.top+n.height;}};
const input={blur(){},focus(options){focusCalls++;check(options.preventScroll===true,'desktop focus cannot undo output alignment');}};
const ctx={console,Date,Math,Promise,out,input,state:{busy:false,radio:false},booting:false,MOBILE_UI:false,
  EXPERIENCE_REGISTRY:{iss:{mode:'dominant'}},experienceKernel:{dominant:null},
  experienceClear(){},experienceInterval(){},experienceOn(id,target,event,fn){handlers.push({id,target,event,fn});},
  setCommandDockBusy(){},setCommandDockReady(){},queueCursor(){cursorCalls++;},trimTerminalBuffer(){},
  worldMapPoint:()=>({x:4,y:2}),W:12,H:6,MAP:['..'],
  blankG:()=>Array.from({length:6},()=>Array(12).fill(' ')),put(){},paint:s=>s,
  fetch:async()=>({ok:true,json:async()=>({latitude:0,longitude:0,altitude:420,velocity:27000,visibility:'daylight'})}),
  requestAnimationFrame:fn=>{frames.push(fn);return frames.length;},setTimeout:fn=>{timeouts.push(fn);return timeouts.length;},
  commandDock:{hidden:false,getBoundingClientRect:()=>({top:590})},
  window:{innerHeight:667,visualViewport:null,scrollBy({top}){moves.push(top);scrollY+=top;}},
  document:{activeElement:null,documentElement:{classList:{contains:name=>classes.has(name)}},createElement(){
    const n=node();n.querySelector=selector=>{
      if(selector!=='.cine,.deep-stage,.sc-vga-stage,.lander-wrap'||!n.innerHTML.includes('class="cine"'))return null;
      const stage=node(n.top+10,300),screen={},telem={},exit={};
      stage.querySelector=s=>s==='.screen'?screen:s==='.telem'?telem:s==='.term-exit'?exit:null;
      n.querySelector=s=>s==='.screen'?screen:s==='.telem'?telem:s==='.term-exit'?exit:stage;
      latestScene={stage,screen,telem,exit};return stage;
    };return n;
  }},commandDockLabel:()=> 'ISS',
};
vm.createContext(ctx);
vm.runInContext(section('  function el(', '  function esc('),ctx);
vm.runInContext(section('  function experienceStart(', '  function experienceCount('),ctx);
vm.runInContext(section('  function issLive(', '\n  /* ══ BOOSTER LANDER'),ctx);
function flushFrames(){while(frames.length)frames.shift()();}
ctx.issLive();
check(ctx.state.busy,'ISS really enters dominant busy state');
check(latestScene.screen.innerHTML.includes(' '),'ISS renders a frame immediately, without waiting for its interval');
flushFrames();
check(moves.length===1&&latestScene.stage.getBoundingClientRect().top===6,'busy ISS scene is brought into view automatically');
const before=moves.length;
vm.runInContext('outputFollow=false;',ctx);latestScene.stage.top+=200;ctx.scroll();flushFrames();
check(moves.length===before,'manual scrollback disables scene-follow');
vm.runInContext('outputFollow=true;',ctx);classes.add('focus-active');ctx.scroll();flushFrames();
check(moves.length===before,'Mission Focus never scrolls its background');classes.clear();
ctx.window.visualViewport={offsetTop:24,height:360};
ctx.commandDock.getBoundingClientRect=()=>({top:310});
ctx.scroll();flushFrames();
check(latestScene.stage.getBoundingClientRect().top===30,'actual scene follows the resized keyboard viewport, not layout height');
ctx.window.visualViewport=null;ctx.commandDock.getBoundingClientRect=()=>({top:590});
ctx.MOBILE_UI=true;
const finish=handlers.find(row=>row.event==='click').fn;finish();flushFrames();
check(!ctx.state.busy&&timeouts.length===0,'mobile exit restores the prompt without summoning the keyboard');
check(out.lastElementChild.innerHTML.includes('ISS tracking closed'),'close result returns to the terminal');
ctx.MOBILE_UI=false;ctx.issLive();flushFrames();
handlers.at(-1).fn();flushFrames();timeouts.forEach(fn=>fn());
check(focusCalls===1&&cursorCalls===1,'desktop exit restores the real insertion cursor');
ctx.experienceStart('iss');
const waiting=ctx.el('Acquiring a delayed uplink…');flushFrames();
check(waiting.getBoundingClientRect().bottom<=582,'busy commands reveal loading feedback before an async scene arrives');
const count=moves.length;ctx.booting=true;ctx.scroll();flushFrames();
check(moves.length===count,'BIOS cannot scroll the landing screen');
check(html.includes('outputFollow=false;outputAnchor=null;outputScene=null;'),'home explicitly releases output following');
console.log(`Output/ISS reveal checks OK (${checks})`);
