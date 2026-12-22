/* WCAI — What chord am I: two-way fretboard chord identifier & finder.
   - Tap frets to name a chord + see suggested fingering & degrees;
   - Search any chord name to browse playable voicings up the neck;
   - Listen with the mic to identify a chord you strum;
   - Send any custom shape straight to LTE to practise & check it. */

import { state, save, clamp, bus } from './store.js';
import { STANDARD_STRINGS, fretsToVoicing, extractChroma, detectChord } from './chord.js';
import { identifyChord, suggestFingering, findVoicings, lteChordIdFor } from './wcai.js';
import { createStrumListener } from './check.js';
import { acquire, release, micError } from './mic.js';
import { playChordPreview } from './audio.js';
import { gateFromSens, addChordFromWcai } from './ui-lte.js';
import { $, toast, segment, segmentSet } from './ui.js';

const ROWS = 12;           // frets shown at once (one full octave)
const TOP_BASE = 11;       // highest first fret the window can start at (shows up to fret 22)
const MARKERS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21]);
const FFT = 4096;

let voicings = [];         // results of the latest chord search or mic detection
let voicingIdx = 0;
let micOn = false, micStarting = false, micSeq = 0;
let analyser = null, buf = null, timer = null, t0 = 0, strumL = null;

function frets(){ return state.wcaiFrets; }

function fitWindowTo(f){
  const pos = f.filter(x => x > 0);
  if(!pos.length) return;
  const lo = Math.min(...pos), hi = Math.max(...pos);
  if(lo < state.wcaiBase || hi >= state.wcaiBase + ROWS){
    state.wcaiBase = clamp(hi <= ROWS ? 1 : lo, 1, TOP_BASE);
  }
}

function setFrets(next, keepVoicings){
  state.wcaiFrets = next;
  if(!keepVoicings){ voicings = []; voicingIdx = 0; }
  fitWindowTo(next);
  save();
  paint();
}

function paintVoicingBar(){
  const bar = $('wcaiVoicings');
  if(!bar) return;
  if(!voicings.length){
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  const v = voicings[voicingIdx];
  $('wcaiVoicingLbl').textContent = (voicingIdx + 1) + ' / ' + voicings.length + ' · ' + v.label;
  $('wcaiPrevV').disabled = voicings.length < 2;
  $('wcaiNextV').disabled = voicings.length < 2;
}

function paintBoard(res, fing){
  const board = $('wcaiBoard');
  board.textContent = '';
  const base = state.wcaiBase;
  const f = frets();
  const degreeAt = new Map(res.notes.map(n => [n.idx, n.degree]));
  const noteAt = new Map(res.notes.map(n => [n.idx, n.note]));
  const showFingers = state.wcaiDots === 'fingers';

  const numCol = document.createElement('div');
  numCol.className = 'lte-tab-col wcai-num-col';
  const numTop = document.createElement('div');
  numTop.className = 'lte-tab-topcell wcai-num-spacer';
  numCol.appendChild(numTop);
  const numNut = document.createElement('div');
  numNut.className = 'lte-tab-nut wcai-num-nut' + (base > 1 ? ' is-up' : '');
  numCol.appendChild(numNut);
  for(let r = 0; r < ROWS; r++){
    const fretNum = base + r;
    const lbl = document.createElement('div');
    lbl.className = 'wcai-fret-num' + (MARKERS.has(fretNum) ? ' is-mark' : '');
    lbl.textContent = String(fretNum);
    numCol.appendChild(lbl);
  }
  const numFoot = document.createElement('div');
  numFoot.className = 'lte-tab-foot';
  numCol.appendChild(numFoot);
  board.appendChild(numCol);

  for(let s = 0; s < 6; s++){
    const cur = f[s];
    const info = STANDARD_STRINGS[s];
    const col = document.createElement('div');
    col.className = 'lte-tab-col';

    const top = document.createElement('button');
    top.type = 'button';
    top.className = 'lte-tab-topcell ' + (cur < 0 ? 'is-mute' : cur === 0 ? 'is-open' : 'is-fret');
    top.textContent = cur < 0 ? 'x' : String(cur);
    top.setAttribute('aria-label', 'String ' + info.string + ' (' + info.label + '): ' +
      (cur < 0 ? 'not played' : cur === 0 ? 'open' : 'fret ' + cur) + '. Tap to switch open or not played.');
    top.addEventListener('click', () => {
      const next = f.slice();
      next[s] = cur === 0 ? -1 : 0;
      setFrets(next, false);
    });
    col.appendChild(top);

    const nut = document.createElement('div');
    nut.className = 'lte-tab-nut' + (base > 1 ? ' is-up' : '');
    col.appendChild(nut);

    for(let r = 0; r < ROWS; r++){
      const fretNum = base + r;
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'lte-tab-fretcell';
      cell.setAttribute('aria-label', 'String ' + info.string + ', fret ' + fretNum);
      if(cur === fretNum){
        const dot = document.createElement('span');
        const fin = fing && fing.playable ? fing.fingers[s] : 0;
        const isBarre = !!(showFingers && fing && fing.barre && cur === fing.barre.fret && fin === 1);
        dot.className = 'lte-tab-dot' + (isBarre ? ' is-barre' : '');
        dot.textContent = (showFingers && fin) ? String(fin) : (degreeAt.get(s) || String(fretNum));
        cell.appendChild(dot);
      }
      cell.addEventListener('click', () => {
        const next = f.slice();
        next[s] = cur === fretNum ? -1 : fretNum;
        setFrets(next, false);
      });
      col.appendChild(cell);
    }

    const foot = document.createElement('div');
    foot.className = 'lte-tab-foot';
    const b = document.createElement('b');
    b.textContent = noteAt.get(s) || '—';
    foot.appendChild(b);
    foot.appendChild(document.createTextNode(info.label));
    col.appendChild(foot);

    board.appendChild(col);
  }
  $('wcaiPos').textContent = 'frets ' + base + '–' + (base + ROWS - 1);
  $('wcaiDown').disabled = base <= 1;
  $('wcaiUp').disabled = base >= TOP_BASE;
}

function paint(){
  const f = frets();
  const res = identifyChord(f);
  const fing = suggestFingering(f);
  $('wcaiName').textContent = res.name;
  $('wcaiName').dataset.kind = res.kind;
  $('wcaiFull').textContent = res.full;
  $('wcaiTab').textContent = f.map(x => x < 0 ? 'x' : x > 9 ? '(' + x + ')' : String(x)).join('');
  const fel = $('wcaiFingers');
  if(!fing){
    fel.textContent = '';
  }else if(!fing.playable){
    fel.textContent = 'Fingering: ' + fing.note;
  }else{
    const seq = fing.fingers.map(x => x ? String(x) : '—').join(' ');
    fel.textContent = 'Suggested fingering: ' + seq + (fing.note ? ' · ' + fing.note : '');
  }
  const alt = $('wcaiAlt');
  alt.textContent = res.alternatives.length
    ? 'Can also be named: ' + res.alternatives.map(a => a.name).join(' · ')
    : '';
  alt.title = res.alternatives.map(a => a.name + ' — ' + a.full).join('\n');
  $('wcaiPlay').disabled = !res.notes.length;
  const lteMap = lteChordIdFor(f);
  $('wcaiSendLte').disabled = !lteMap;
  segmentSet($('wcaiDotsSeg'), 'wcaidots', state.wcaiDots);
  paintVoicingBar();
  paintBoard(res, fing);
}

function moveWindow(delta){
  state.wcaiBase = clamp(state.wcaiBase + delta, 1, TOP_BASE);
  save();
  paint();
}

/* ---------- reverse lookup ---------- */
function searchChord(raw, silent){
  const list = findVoicings(raw, 6);
  if(!list.length){
    if(!silent) toast('No playable shapes found for "' + raw.trim() + '"');
    return false;
  }
  voicings = list;
  voicingIdx = 0;
  setFrets(list[0].frets.slice(), true);
  if(!silent) playChordPreview(fretsToVoicing(list[0].frets, state.a4));
  return true;
}

function stepVoicing(delta){
  if(voicings.length < 2) return;
  voicingIdx = (voicingIdx + delta + voicings.length) % voicings.length;
  setFrets(voicings[voicingIdx].frets.slice(), true);
  playChordPreview(fretsToVoicing(voicings[voicingIdx].frets, state.a4));
}

/* ---------- listen with mic ---------- */
function paintMicBtn(){
  const b = $('wcaiMicBtn');
  if(!b) return;
  b.textContent = micOn ? 'Stop mic' : 'Listen';
  b.dataset.on = String(micOn);
}

function sampleMic(){
  if(!micOn || !analyser) return;
  try{
    analyser.getFloatTimeDomainData(buf);
    const sr = analyser.context.sampleRate;
    const g = gateFromSens(state.lteSens);
    const info = extractChroma(buf, sr, { a4: state.a4, gate: g });
    const t = (performance.now() - t0) / 1000;
    const avg = strumL.step({ t, info, gate: g });
    if(avg){
      const det = detectChord(null, sr, { chromaInfo: avg });
      if(det && det.chord){
        const found = searchChord(det.chord, true);
        $('wcaiMicStatus').textContent = 'Heard ' + det.label + ' (' + det.accuracy + '%) — strum another or tap frets to adjust';
        if(!found) $('wcaiName').textContent = det.chord;
      }else{
        $('wcaiMicStatus').textContent = 'Could not recognise that strum — try ringing all strings cleanly';
      }
    }else if(strumL.listening){
      $('wcaiMicStatus').textContent = 'Listening to strum…';
    }
  }catch(err){
    console.error('[wcai]', err);
  }
}

async function startMic(){
  if(micOn || micStarting) return;
  micStarting = true;
  const seq = ++micSeq;
  bus.emit('mic:claim', 'wcai');
  try{
    const a = await acquire(FFT);
    if(seq !== micSeq){ release(a); return; }
    analyser = a;
  }catch(err){
    micStarting = false;
    toast(micError(err));
    return;
  }
  micStarting = false;
  buf = new Float32Array(analyser.fftSize);
  strumL = createStrumListener({ gate: gateFromSens(state.lteSens) });
  t0 = performance.now();
  micOn = true;
  timer = setInterval(sampleMic, 33);
  paintMicBtn();
  $('wcaiMicStatus').hidden = false;
  $('wcaiMicStatus').textContent = 'Listening… strum any chord on your guitar';
}

export function stopWcai(){
  if(!micOn && !micStarting) return;
  micSeq++;
  micStarting = false;
  micOn = false;
  if(timer) clearInterval(timer);
  timer = null;
  release(analyser);
  analyser = null;
  paintMicBtn();
  $('wcaiMicStatus').hidden = true;
}

export function refreshWcai(){
  voicings = [];
  voicingIdx = 0;
  if($('wcaiSearch')) $('wcaiSearch').value = '';
  paint();
}

export function initWcai(){
  $('wcaiClear').addEventListener('click', () => {
    $('wcaiSearch').value = '';
    setFrets([-1, -1, -1, -1, -1, -1], false);
  });
  $('wcaiPlay').addEventListener('click', () => playChordPreview(fretsToVoicing(frets(), state.a4)));
  $('wcaiDown').addEventListener('click', () => moveWindow(-1));
  $('wcaiUp').addEventListener('click', () => moveWindow(1));
  $('wcaiMicBtn').addEventListener('click', () => (micOn || micStarting) ? stopWcai() : startMic());

  const runSearch = () => {
    const q = $('wcaiSearch').value.trim();
    if(!q) return;
    searchChord(q, false);
  };
  $('wcaiFindBtn').addEventListener('click', runSearch);
  $('wcaiSearch').addEventListener('keydown', ev => {
    if(ev.key === 'Enter'){ ev.preventDefault(); runSearch(); }
  });
  $('wcaiPrevV').addEventListener('click', () => stepVoicing(-1));
  $('wcaiNextV').addEventListener('click', () => stepVoicing(1));

  $('wcaiSendLte').addEventListener('click', () => {
    const f = frets();
    const map = lteChordIdFor(f);
    if(!map) return;
    addChordFromWcai(map.id, f);
    bus.emit('tab:show', 'lte');
    toast(map.exact
      ? 'Added ' + map.id + ' shape to LTE'
      : 'Added ' + map.label + ' shape to LTE as ' + map.id);
  });

  segment($('wcaiDotsSeg'), 'wcaidots', v => {
    state.wcaiDots = v === 'degrees' ? 'degrees' : 'fingers';
    save();
    paint();
  });

  bus.on('mic:claim', who => { if(who !== 'wcai') stopWcai(); });

  paintMicBtn();
  paint();
}
