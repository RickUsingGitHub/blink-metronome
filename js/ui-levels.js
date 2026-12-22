/* Sound level meter: RMS in dB with peak hold, running stats and a scrolling
   graph. Phone mics are not calibrated instruments, so an offset slider lets
   you line it up against a real meter. */

import { state, save, bus } from './store.js';
import { acquire, release, micError } from './mic.js';
import { $, toast } from './ui.js';

const FLOOR = 25, CEIL = 120;      // display range in dB
const MAX_HIST = 240;

let analyser = null, buf = null, raf = null, on = false, starting = false, startSeq = 0;
let min = Infinity, max = -Infinity, sum = 0, count = 0;
let peak = -Infinity, peakAt = 0;
let history = new Float32Array(MAX_HIST), histLen = 0, histHead = 0;
let cv = null, cx = null, cssW = 600, cssH = 110;
let col = { line:'#2a323e', faint:'#5b6878', beat:'#5fd0ff' };
let lastNow = '', lastMin = '', lastMax = '', lastAvg = '';
let saveTimer = null;
const queueSave = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 300); };

function readThemeColors(){
  const css = getComputedStyle(document.documentElement);
  col.line  = css.getPropertyValue('--line').trim()  || '#2a323e';
  col.faint = css.getPropertyValue('--faint').trim() || '#5b6878';
  col.beat  = css.getPropertyValue('--beat').trim()  || '#5fd0ff';
}

function dbFromRms(rms){
  if(rms <= 0) return FLOOR;
  // 94 dB SPL is the usual reference for full-scale on a phone capsule
  return 20 * Math.log10(rms) + 94 + state.lvCal;
}

function paint(db){
  const shown = Math.max(FLOOR, Math.min(CEIL, db));
  const nowStr = String(Math.round(shown));
  if(nowStr !== lastNow){ lastNow = nowStr; $('lvNow').textContent = nowStr; }
  const pct = (shown - FLOOR) / (CEIL - FLOOR);
  $('lvFill').style.right = ((1 - pct) * 100).toFixed(1) + '%';

  const now = performance.now();
  if(db > peak || now - peakAt > 1500){
    if(db > peak || db > FLOOR){ peak = Math.max(db, FLOOR); peakAt = now; }
  }
  const ppct = (Math.max(FLOOR, Math.min(CEIL, peak)) - FLOOR) / (CEIL - FLOOR);
  $('lvPeak').style.left = (ppct * 100).toFixed(1) + '%';

  const sMin = min === Infinity ? '—' : String(Math.round(min));
  const sMax = max === -Infinity ? '—' : String(Math.round(max));
  const sAvg = count ? String(Math.round(sum / count)) : '—';
  if(sMin !== lastMin){ lastMin = sMin; $('lvMin').textContent = sMin; }
  if(sMax !== lastMax){ lastMax = sMax; $('lvMax').textContent = sMax; }
  if(sAvg !== lastAvg){ lastAvg = sAvg; $('lvAvg').textContent = sAvg; }
}

function drawGraph(){
  if(!cx) return;
  const w = cssW, h = cssH;
  cx.clearRect(0, 0, w, h);

  cx.strokeStyle = col.line;
  cx.fillStyle = col.faint;
  cx.font = '11px system-ui, sans-serif';
  cx.lineWidth = 1;
  for(let db = 40; db <= 110; db += 20){
    const y = h - ((db - FLOOR) / (CEIL - FLOOR)) * h;
    cx.beginPath(); cx.moveTo(0, y); cx.lineTo(w, y); cx.stroke();
    cx.fillText(db + '', 4, y - 3);
  }

  if(histLen > 1){
    cx.strokeStyle = col.beat;
    cx.lineWidth = 2;
    cx.beginPath();
    const startIdx = histLen < MAX_HIST ? 0 : histHead;
    for(let i = 0; i < histLen; i++){
      const db = history[(startIdx + i) % MAX_HIST];
      const x = (i / (histLen - 1)) * w;
      const y = h - ((Math.max(FLOOR, Math.min(CEIL, db)) - FLOOR) / (CEIL - FLOOR)) * h;
      i ? cx.lineTo(x, y) : cx.moveTo(x, y);
    }
    cx.stroke();
  }
}

let frames = 0;
function loop(){
  if(!on){ raf = null; return; }
  analyser.getFloatTimeDomainData(buf);
  let rms = 0;
  for(let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / buf.length);
  const db = dbFromRms(rms);

  if(db > FLOOR + 0.5){
    min = Math.min(min, db);
    max = Math.max(max, db);
    sum += db; count++;
  }
  paint(db);

  if(++frames % 6 === 0){
    history[histHead] = db;
    histHead = (histHead + 1) % MAX_HIST;
    if(histLen < MAX_HIST) histLen++;
    drawGraph();
  }
  raf = requestAnimationFrame(loop);
}

async function start(){
  if(on || starting) return;
  starting = true;
  const seq = ++startSeq;
  bus.emit('mic:claim', 'levels');
  try{
    const a = await acquire(2048);
    if(seq !== startSeq){ release(a); return; }
    analyser = a;
    buf = new Float32Array(analyser.fftSize);
    starting = false;
    on = true;
    $('levelsBtn').textContent = 'Stop mic';
    $('levelsBtn').dataset.on = 'true';
    raf = requestAnimationFrame(loop);
  }catch(err){
    starting = false;
    toast(micError(err));
  }
}
function stop(){
  startSeq++;
  starting = false;
  on = false;
  if(raf) cancelAnimationFrame(raf);
  raf = null;
  release(analyser);
  analyser = null;
  $('levelsBtn').textContent = 'Start mic';
  $('levelsBtn').dataset.on = 'false';
}
export function stopLevels(){ if(on || starting) stop(); }

function fit(){
  if(!cv || !cx) return;
  const r = cv.getBoundingClientRect();
  if(r.width && r.height){
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cssW = r.width;
    cssH = r.height;
    cv.width = Math.round(r.width * dpr);
    cv.height = Math.round(r.height * dpr);
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  drawGraph();
}
export function levelsShown(){ fit(); }

export function refreshLevels(){
  $('lvCal').value = state.lvCal;
  $('lvCalVal').textContent = state.lvCal;
  readThemeColors();
  drawGraph();
}

function reset(){
  min = Infinity; max = -Infinity; sum = 0; count = 0;
  peak = -Infinity; histLen = 0; histHead = 0;
  lastNow = '—'; lastMin = '—'; lastMax = '—'; lastAvg = '—';
  $('lvNow').textContent = '—';
  $('lvFill').style.right = '100%';
  $('lvPeak').style.left = '0%';
  $('lvMin').textContent = '—';
  $('lvMax').textContent = '—';
  $('lvAvg').textContent = '—';
  drawGraph();
}

export function initLevels(){
  cv = $('lvGraph');
  cx = cv.getContext('2d');
  readThemeColors();
  window.addEventListener('resize', fit);
  bus.on('theme', () => { readThemeColors(); drawGraph(); });
  bus.on('mic:claim', who => { if(who !== 'levels') stopLevels(); });
  setTimeout(fit, 60);

  $('levelsBtn').addEventListener('click', () => (on || starting) ? stop() : start());
  $('lvReset').addEventListener('click', reset);
  $('lvCal').value = state.lvCal;
  $('lvCalVal').textContent = state.lvCal;
  $('lvCal').addEventListener('input', e => {
    state.lvCal = +e.target.value;
    $('lvCalVal').textContent = state.lvCal;
    queueSave();
  });
  reset();
}
