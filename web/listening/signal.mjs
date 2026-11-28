export const GLYPHS = ' .:-=+*#%@';
export function waveform(samples, columns, rows = 5) {
  const grid=Array.from({length:rows},()=>Array(columns).fill(' '));
  const middle=Math.floor(rows/2);
  grid[middle].fill('·');
  for(let x=0;x<columns;x++) {
    const start=Math.floor(x*samples.length/columns);
    const end=Math.max(start+1,Math.floor((x+1)*samples.length/columns));
    let low=0,high=0;
    for(let i=start;i<end;i++) {const value=Number.isFinite(samples[i])?samples[i]:0;low=Math.min(low,value);high=Math.max(high,value);}
    const top=Math.max(0,Math.round(middle-high*middle));
    const bottom=Math.min(rows-1,Math.round(middle-low*middle));
    for(let y=top;y<=bottom;y++) grid[y][x]=y===middle?'+':'|';
  }
  return grid.map(row=>row.join('')).join('\n');
}
export function audioMetrics(db,samples,sampleRate,fftSize) {
  let power=0,peak=-Infinity,index=0;
  for(const s of samples) if(Number.isFinite(s)) power+=s*s;
  for(let i=Math.ceil(80*fftSize/sampleRate);i<Math.min(db.length,Math.floor(6000*fftSize/sampleRate));i++) if(db[i]>peak){peak=db[i];index=i;}
  const rms=Math.sqrt(power/Math.max(1,samples.length));
  return {level:rms>0?20*Math.log10(rms):-Infinity,frequency:Number.isFinite(peak)?index*sampleRate/fftSize:0};
}
export function clock(seconds) {
  const n = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
}
// Logarithmic AUDIO-frequency bins. These values are never RF telemetry.
export function spectrumRow(db, sampleRate, fftSize, columns) {
  const high = Math.min(6000, sampleRate / 2);
  const low = Math.min(80, high);
  return Array.from({length: columns}, (_, x) => {
    const a = low * (high / low) ** (x / columns);
    const b = low * (high / low) ** ((x + 1) / columns);
    const start = Math.min(db.length - 1, Math.floor(a * fftSize / sampleRate));
    const end = Math.min(db.length, Math.max(start + 1, Math.ceil(b * fftSize / sampleRate)));
    let peak = -100;
    for (let i = start; i < end; i++) if (Number.isFinite(db[i])) peak = Math.max(peak, db[i]);
    const intensity = Math.max(0, Math.min(1, (peak + 90) / 65));
    return GLYPHS[Math.floor(intensity * (GLYPHS.length - 1))];
  }).join('');
}
