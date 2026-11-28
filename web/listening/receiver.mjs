import {clock, spectrumRow, waveform, audioMetrics, GLYPHS} from './signal.mjs';
const $ = id => document.getElementById(id);
const audio = $('audio'), play = $('play'), seek = $('seek');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const narrow = matchMedia('(max-width: 600px)');
const params=new URLSearchParams(location.search), embedded=window.parent!==window && params.get('embed')==='1';
const intro={en:'Real recorded reception. Not a live receiver. Press PLAY to listen.',tr:'Gerçek bir alım kaydı; canlı yayın değil. Dinlemek için PLAY’e bas.',es:'Grabación real de recepción; no es una emisión en directo. Pulsa PLAY.',fr:'Enregistrement réel de réception, pas un direct. Appuyez sur PLAY.',ja:'実際の受信記録です。ライブ受信ではありません。PLAYで再生します。',de:'Echte Empfangsaufnahme, kein Live-Empfang. Zum Anhören PLAY drücken.',ru:'Реальная запись приёма, не прямой эфир. Нажмите PLAY.',zh:'真实接收录音，并非实时接收。按 PLAY 收听。'};
const language=Object.hasOwn(intro,params.get('lang'))?params.get('lang'):'en';
$('intro').textContent=intro[language];document.documentElement.lang=language;
function notify(type,extra={}) {if(embedded)window.parent.postMessage({type,...extra},location.origin);}
function exit(){pause();notify('spacecat:listening:exit');}
if(embedded) {
  document.body.classList.add('embedded');
  $('return').addEventListener('click',event=>{event.preventDefault();exit();});
  if('ResizeObserver' in window)new ResizeObserver(()=>notify('spacecat:listening:resize',{height:Math.ceil(document.querySelector('main').getBoundingClientRect().height)})).observe(document.querySelector('main'));
  window.addEventListener('message',event=>{if(event.origin===location.origin && event.source===window.parent && event.data?.type==='spacecat:listening:stop')pause();});
}
let context, analyser, gain, bins, samples, frame = 0, last = 0, busy = false, history = [], analysisFailed = false, attempt = 0, pendingTicket = 0;
const columns = () => narrow.matches ? 40 : 76;
function blank() { history = Array.from({length:14}, ()=>' '.repeat(columns())); render(); $('waveform').textContent=Array(5).fill(' '.repeat(columns())).join('\n'); $('peak').textContent='— Hz';$('level').textContent='— dBFS'; }
function render() {
  const fragment=document.createDocumentFragment();
  for(const row of history) {
    const line=document.createElement('span');line.className='spectral-row';
    // Group adjacent equal-intensity cells; no HTML from external data.
    const groups=row.match(/(.)\1*/g)||[];
    for(const group of groups) {const span=document.createElement('span');span.className='p'+GLYPHS.indexOf(group[0]);span.textContent=group;line.append(span);}
    line.append(document.createTextNode('\n'));fragment.append(line);
  }
  $('spectrum').replaceChildren(fragment);
}
function status(text, message) { $('state').textContent=text; if(message) $('message').textContent=message; }
function progress() {
  const duration = audio.duration;
  $('clock').textContent = `${clock(audio.currentTime)} / ${Number.isFinite(duration) ? clock(duration) : '--:--'}`;
  if(Number.isFinite(duration)) { seek.disabled=false; seek.max=String(duration); seek.value=String(audio.currentTime); }
  $('utc').textContent = new Date(Date.parse('2021-02-05T17:41:11Z')+audio.currentTime*1000).toISOString().slice(11,19)+' UTC (approx.)';
}
function sample() {
  if(!analyser || audio.paused) return;
  analyser.getFloatFrequencyData(bins);
  analyser.getFloatTimeDomainData(samples);
  history.push(spectrumRow(bins, context.sampleRate, analyser.fftSize, columns()));
  history = history.slice(-14); render();
  $('waveform').textContent=waveform(samples,columns());
  const metrics=audioMetrics(bins,samples,context.sampleRate,analyser.fftSize);
  $('peak').textContent=metrics.frequency?Math.round(metrics.frequency)+' Hz':'— Hz';
  $('level').textContent=Number.isFinite(metrics.level)?metrics.level.toFixed(1)+' dBFS':'−∞ dBFS';
}
function cancel() { cancelAnimationFrame(frame); frame=0; last=0; }
function loop(now) {
  if(audio.paused || document.hidden || reduced.matches) { frame=0; return; }
  if(now-last>=100) { sample(); last=now; }
  frame=requestAnimationFrame(loop);
}
function animate() { cancel(); if(analyser && !reduced.matches && !audio.paused && !document.hidden) frame=requestAnimationFrame(loop); }
function pause() { attempt++; pendingTicket=0; busy=false; play.disabled=false; audio.pause(); cancel(); }
async function start() {
  if(busy) return;
  busy=true; play.disabled=true;
  const ticket=++attempt;
  pendingTicket=ticket;
  const timeout=setTimeout(()=>{ if(ticket!==attempt) return; pause(); busy=false; play.disabled=false; status('TAPE TIMEOUT','Audio took too long to start. Try PLAY again or open the MP3 copy.'); },15000);
  status('LOADING TAPE', 'Opening the archived recording…');
  try {
    const AudioEngine=window.AudioContext || window.webkitAudioContext;
    if(!context && AudioEngine && !analysisFailed) {
      try {
        context=new AudioEngine();
        analyser=context.createAnalyser(); analyser.fftSize=2048; analyser.smoothingTimeConstant=.55;
        gain=context.createGain(); gain.gain.value=Number($('volume').value);
        context.createMediaElementSource(audio).connect(analyser); analyser.connect(gain); gain.connect(context.destination);
        audio.volume=1;
        bins=new Float32Array(analyser.frequencyBinCount);
        samples=new Float32Array(analyser.fftSize);
      } catch(error) { analysisFailed=true; analyser=null; }
    }
    if(context && context.state==='suspended') await context.resume();
    if(ticket!==attempt) return;
    await audio.play();
  } catch(error) {
    if(ticket===attempt) { pause(); status('PLAYBACK UNAVAILABLE', 'Could not start audio. Try PLAY again, or open the MP3 copy in SOURCE LOG.'); }
  } finally { clearTimeout(timeout); if(pendingTicket===ticket) { pendingTicket=0; busy=false; play.disabled=false; } }
}
play.addEventListener('click', ()=> audio.paused ? start() : pause());
$('stop').addEventListener('click', ()=>{ pause(); audio.currentTime=0; blank(); progress(); status('TAPE READY', 'Rewound. Press PLAY to listen again.'); });
$('snapshot').addEventListener('click', ()=>{ if(!analyser || audio.paused) { $('message').textContent='Start playback before sampling the recorded audio.'; return; } sample(); });
$('volume').addEventListener('input', event=>{ const value=Number(event.target.value); if(gain) gain.gain.value=value; else audio.volume=value; });
seek.addEventListener('input', ()=>{ if(Number.isFinite(audio.duration)) { audio.currentTime=Number(seek.value); blank(); progress(); } });
audio.volume=.35;
audio.addEventListener('playing', ()=>{ play.textContent='[ PAUSE ]'; status('PLAYING ARCHIVE', analyser ? (reduced.matches ? 'Reduced motion: press SAMPLE for a single audio-analysis row.' : 'Listening to a recorded ISS pass. No synthetic voices or added ambience.') : 'Audio playing. Spectrum unavailable on this browser.'); animate(); });
audio.addEventListener('pause', ()=>{ play.textContent='[ PLAY TAPE ]'; cancel(); if(!audio.ended) status('PAUSED', 'Tape paused. The spectrum is frozen, not a new reception.'); });
audio.addEventListener('ended', ()=>{ cancel(); status('END OF TAPE', 'End of this archived pass. REWIND to return to the beginning.'); });
audio.addEventListener('waiting', ()=>{ cancel(); status('BUFFERING', 'Waiting for audio data. No signal is being invented.'); });
audio.addEventListener('error', ()=>{ pause(); status('TAPE UNAVAILABLE', 'Audio file could not be read. Check SOURCE LOG for the original archive.'); });
audio.addEventListener('loadedmetadata', progress);
audio.addEventListener('timeupdate', progress);
audio.addEventListener('seeking', blank);
document.addEventListener('visibilitychange', ()=>{ if(document.hidden) pause(); });
document.addEventListener('keydown', event=>{
  if(event.key==='Escape') { if(embedded)exit();else pause(); return; }
  if(event.code==='Space' && !event.repeat && !/INPUT|BUTTON|SUMMARY|A|TEXTAREA/.test(event.target.tagName)) { event.preventDefault(); audio.paused ? start() : pause(); }
});
reduced.addEventListener('change', ()=>{ animate(); if(!audio.paused) $('message').textContent=reduced.matches ? 'Reduced motion: press SAMPLE for a single audio-analysis row.' : 'Analysis follows the recorded audio.'; });
narrow.addEventListener('change', blank);
window.addEventListener('pagehide', event=>{ pause(); if(!event.persisted) context?.close(); });
blank();
