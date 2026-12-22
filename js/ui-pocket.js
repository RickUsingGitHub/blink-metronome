/* Pocket / Timing trainer on the Metronome tab.
   Uses Blink's silent flash + microphone onset detection to show how many
   milliseconds early or late each strum/note lands — including drift during
   Gap Trainer muted bars. */

import { state, bus, save, clamp } from './store.js';
import { audioCtx, engine } from './audio.js';
import { acquire, release, micError } from './mic.js';
import { createTimingTracker, createOnsetDetector, formatOffsetMs } from './timing.js';
import { $, toast } from './ui.js';

let analyser = null, buf = null, timer = null;
let on = false, starting = false, startSeq = 0;
let tracker = null, detector = null;
let saveTimer = null;
const queueSave = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 300); };

function gateFromSens(sens){
  return 0.024 * Math.pow(0.76, clamp(sens, 1, 10) - 1);
}

function paintStats(lastHit){
  const st = tracker.stats();
  const read = $('pocketRead');
  const needle = $('pocketNeedle');
  if(!lastHit){
    read.textContent = on ? (engine.running ? 'Play along with the flash…' : 'Press Start to run the beat') : 'Off';
    read.dataset.grade = '';
    needle.style.left = '50%';
    needle.dataset.grade = '';
  }else{
    const word = lastHit.grade === 'tight' ? 'Tight'
               : lastHit.grade === 'good' ? (lastHit.deltaMs < 0 ? 'Slightly early' : 'Slightly late')
               : (lastHit.deltaMs < 0 ? 'Early' : 'Late');
    read.textContent = formatOffsetMs(lastHit.deltaMs) + ' · ' + word + (lastHit.muted ? ' (muted bar)' : '');
    read.dataset.grade = lastHit.grade;
    const pct = clamp(50 + (lastHit.deltaMs / 120) * 50, 4, 96);
    needle.style.left = pct.toFixed(1) + '%';
    needle.dataset.grade = lastHit.grade;
  }

  $('pocketBias').textContent = st.hits ? formatOffsetMs(st.avgMs) : '—';
  $('pocketTight').textContent = st.hits ? st.tightPct + '%' : '—';
  $('pocketHits').textContent = String(st.hits);
  const driftWrap = $('pocketDriftWrap');
  driftWrap.hidden = !st.mutedHits;
  if(st.mutedHits) $('pocketDrift').textContent = formatOffsetMs(st.mutedAvgMs);

  const dots = $('pocketDots');
  dots.textContent = '';
  for(const h of st.recent){
    const d = document.createElement('span');
    d.className = 'pocket-dot' + (h.muted ? ' is-muted' : '');
    d.dataset.grade = h.grade;
    d.style.left = clamp(50 + (h.deltaMs / 120) * 50, 4, 96).toFixed(1) + '%';
    dots.appendChild(d);
  }
  $('sumPocket').textContent = on
    ? (st.hits ? st.tightPct + '% tight · ' + formatOffsetMs(st.avgMs) : 'Listening')
    : 'Off';
}

function sample(){
  if(!on || !analyser) return;
  analyser.getFloatTimeDomainData(buf);
  let rms = 0;
  for(let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / buf.length);

  if(detector.step(rms, performance.now()) && engine.running){
    const hit = tracker.recordHit(audioCtx().currentTime);
    if(hit) paintStats(hit);
  }
}

function paintBtn(){
  const b = $('pocketBtn');
  b.textContent = on ? 'Stop listening' : 'Listen for timing';
  b.dataset.on = String(on);
  $('pocketClickHint').hidden = !(on && state.soundOn);
}

async function start(){
  if(on || starting) return;
  starting = true;
  const seq = ++startSeq;
  bus.emit('mic:claim', 'pocket');
  try{
    const a = await acquire(2048);
    if(seq !== startSeq){ release(a); return; }
    analyser = a;
  }catch(err){
    starting = false;
    toast(micError(err));
    return;
  }
  starting = false;
  buf = new Float32Array(analyser.fftSize);
  detector.setGate(gateFromSens(state.pocketSens));
  detector.reset();
  on = true;
  timer = setInterval(sample, 16);
  paintBtn();
  paintStats(null);
}

function stop(){
  if(!on && !starting) return;
  startSeq++;
  starting = false;
  on = false;
  if(timer) clearInterval(timer);
  timer = null;
  release(analyser);
  analyser = null;
  paintBtn();
  paintStats(null);
}

export function stopPocket(){ stop(); }

export function refreshPocket(){
  $('pocketLat').value = state.pocketLatency;
  $('pocketLatVal').textContent = state.pocketLatency + ' ms';
  $('pocketSens').value = state.pocketSens;
  $('pocketSensVal').textContent = state.pocketSens;
  if(tracker) tracker.setLatency(state.pocketLatency);
  if(detector) detector.setGate(gateFromSens(state.pocketSens));
  paintBtn();
}

export function initPocket(){
  tracker = createTimingTracker({ latencyMs: state.pocketLatency });
  detector = createOnsetDetector({ gate: gateFromSens(state.pocketSens) });

  bus.on('beat:sched', b => { if(on) tracker.recordBeat(b); });
  bus.on('start', () => { if(on){ tracker.reset(); paintStats(null); } });
  bus.on('mic:claim', who => { if(who !== 'pocket') stop(); });

  $('pocketBtn').addEventListener('click', () => (on || starting) ? stop() : start());
  $('pocketReset').addEventListener('click', () => { tracker.reset(); paintStats(null); });
  $('pocketMuteClicks').addEventListener('click', () => {
    if(state.soundOn) $('soundSw').click();
    paintBtn();
  });
  $('pocketLat').addEventListener('input', e => {
    state.pocketLatency = clamp(+e.target.value, 0, 150);
    $('pocketLatVal').textContent = state.pocketLatency + ' ms';
    tracker.setLatency(state.pocketLatency);
    queueSave();
  });
  $('pocketSens').addEventListener('input', e => {
    state.pocketSens = clamp(+e.target.value, 1, 10);
    $('pocketSensVal').textContent = state.pocketSens;
    detector.setGate(gateFromSens(state.pocketSens));
    queueSave();
  });
  $('soundSw').addEventListener('click', () => setTimeout(paintBtn, 0));

  refreshPocket();
  paintStats(null);
}
