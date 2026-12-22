/* Check a chord, before practising: strum the chord or pluck a single string
   and see what is wrong with the shape and how to fix it.

   The analysis lives in check.js (pure and tested); this file is the panel:
   the chord picker, the microphone loop, and the read-out. */

import { state, save, bus } from './store.js';
import { extractChroma, rateChordAccuracy, buildCustomChord, STANDARD_STRINGS } from './chord.js';
import { acquire, release, micError } from './mic.js';
import {
  chordStrings, noteName, stringLabel,
  diagnoseStrum, summariseStrum, createStrumListener
} from './check.js';
import { gateFromSens, activeFretsFor } from './ui-lte.js';
import { strictProfile } from './strictness.js';
import { $, toast } from './ui.js';

const FFT = 4096;

let analyser = null, buf = null, timer = null, t0 = 0;
let checking = false, starting = false, startSeq = 0;
let chord = null;               // chord being checked
let strumResults = [];          // per string, from the last strum
let strumRaw = null;
let strumL = null;
let signature = '';

/* What each verdict means at a glance: the mark on the string, the colour. */
const TONE = {
  ok: 'ok', quiet: 'ok',
  tune: 'warn', dull: 'warn',
  unsure: 'unsure', range: 'unsure',
  fret: 'bad', open: 'bad', silent: 'bad', rings: 'bad', muffled: 'bad',
  string: 'bad', octave: 'bad', wrong: 'bad'
};
const MARK = { ok: '✓', warn: '!', bad: '✕', unsure: '?' };
const tone = status => TONE[status] || 'unsure';
const prof = () => strictProfile(state.lteStrict);

function fretsFor(ch){ return activeFretsFor(ch); }
function chordsToCheck(){ return state.lteChords.length ? state.lteChords : []; }

/* ---------------- painting ---------------- */
function paintChords(){
  const box = $('lteCheckChords');
  box.textContent = '';
  chordsToCheck().forEach(ch => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lte-pill';
    b.textContent = ch;
    b.setAttribute('aria-pressed', String(ch === chord));
    b.addEventListener('click', () => {
      if(ch === chord) return;
      chord = ch;
      resetResults();
      paintAll();
    });
    box.appendChild(b);
  });
}

function paintBoard(){
  const board = $('lteCheckBoard');
  board.textContent = '';
  if(!chord) return;
  const strs = chordStrings(fretsFor(chord));
  strs.forEach(s => {
    const r = strumResults[s.idx];
    const t = r ? tone(r.status) : '';
    const b = document.createElement('div');
    b.className = 'lte-check-str' + (s.muted ? ' muted' : '');
    if(t) b.dataset.st = t;
    b.innerHTML = '<span class="st"></span><span class="lab"></span><span class="frt"></span><span class="nt"></span>';
    b.querySelector('.st').textContent = t ? MARK[t] : '';
    b.querySelector('.lab').textContent = STANDARD_STRINGS[s.idx].label;
    b.querySelector('.frt').textContent = s.muted ? 'x' : String(s.fret);
    b.querySelector('.nt').textContent = s.muted ? '—' : noteName(s.midi);
    b.setAttribute('aria-label',
      stringLabel(s.idx) + ', ' + (s.muted ? 'muted' : (s.fret === 0 ? 'open' : 'fret ' + s.fret) + ', ' + noteName(s.midi)) +
      (r ? ' — ' + r.title : '') + '.');
    board.appendChild(b);
  });
}

function paintPrompt(live){
  const el = $('lteCheckPrompt');
  el.classList.toggle('live', !!live);
  if(live){ el.textContent = live; return; }
  if(!chord){ el.textContent = 'Set some chords above to check them.'; return; }

  el.innerHTML = checking
    ? 'Strum <b></b> or pluck one string and let it ring.'
    : 'Tap Start, then strum <b></b> or pluck one string.';
  el.querySelector('b').textContent = chord;
}

function showStrum(info, strings){
  const panel = $('lteCheckStrum');
  panel.hidden = false;

  const m = rateChordAccuracy(buildCustomChord(chord, fretsFor(chord)), info, prof());
  $('lteCheckPurity').textContent = m.purity + '%';
  $('lteCheckFull').textContent = m.completeness + '%';
  $('lteCheckTune').textContent = m.tuning + '%';

  const sum = summariseStrum(strings);
  const head = $('lteCheckHeadline');
  head.textContent = sum.headline;
  head.dataset.st = sum.issues.length ? 'bad' : 'ok';

  const ul = $('lteCheckIssues');
  ul.textContent = '';
  sum.issues.concat(sum.unsure).forEach(s => {
    const li = document.createElement('li');
    li.dataset.st = tone(s.status);
    const b = document.createElement('b');
    b.textContent = s.title;
    const span = document.createElement('span');
    span.textContent = s.detail;
    li.appendChild(b);
    li.appendChild(span);
    if(s.tip){
      const em = document.createElement('em');
      em.textContent = s.tip;
      li.appendChild(em);
    }
    ul.appendChild(li);
  });
  paintSummary(sum.issues.length ? sum.issues.length + ' ' + (sum.issues.length === 1 ? 'string needs' : 'strings need') + ' work' : 'rang clean');
}

function paintSummary(text){
  $('lteCheckSum').textContent = chord && text ? chord + ' — ' + text : 'before you practise';
}

function paintButton(){
  const b = $('lteCheckBtn');
  b.textContent = checking ? 'Stop checking' : 'Start checking';
  b.dataset.on = String(checking);
  b.disabled = !chord;
}

function paintLevel(){
  const el = $('lteCheckLevel');
  el.innerHTML = 'Graded as <b></b> — change Strictness in the settings below.';
  el.querySelector('b').textContent = prof().short;
}

/* Strictness moved: judge what was already heard again, at the new level. */
function regrade(){
  if(!chord) return;
  if(strumRaw){
    const strings = diagnoseStrum(strumRaw, fretsFor(chord), prof());
    strumResults = [];
    strings.forEach(s => { strumResults[s.idx] = s; });
    showStrum(strumRaw, strings);
  }
  paintAll();
}

function paintAll(){
  paintLevel();
  paintChords();
  paintBoard();
  paintPrompt();
  paintButton();
  $('lteCheckStrum').hidden = !strumResults.length;
}

/* ---------------- listening ---------------- */
function gate(){ return gateFromSens(state.lteSens); }

function makeListener(){
  strumL = createStrumListener({ gate: gate() });
}

function onStrum(info){
  strumRaw = info;
  const strings = diagnoseStrum(info, fretsFor(chord), prof());
  strumResults = [];
  strings.forEach(s => { strumResults[s.idx] = s; });
  showStrum(info, strings);
  paintBoard();
  paintPrompt();
}

function sample(){
  if(!checking || !analyser) return;
  try{
    analyser.getFloatTimeDomainData(buf);
    const sr = analyser.context.sampleRate;
    const t = (performance.now() - t0) / 1000;
    const g = gate();
    const info = extractChroma(buf, sr, { a4: state.a4, gate: g });
    const r = strumL.step({ t, info, gate: g });
    if(r) onStrum(r);
    else if(strumL.listening) paintPrompt('Listening to the strum…');
  }catch(err){
    console.error('[check]', err);     // one bad frame must not stop the check
  }
}

async function start(){
  if(checking || starting || !chord) return;
  starting = true;
  const seq = ++startSeq;
  bus.emit('mic:claim', 'check');      // stops LTE listening or a session
  try{
    const a = await acquire(FFT);
    if(seq !== startSeq){ release(a); return; }
    analyser = a;
  }catch(err){
    starting = false;
    toast(micError(err));
    return;
  }
  starting = false;
  buf = new Float32Array(analyser.fftSize);
  checking = true;
  t0 = performance.now();
  makeListener();
  timer = setInterval(sample, 33);
  paintButton();
  paintPrompt();
}

export function stopCheck(){
  if(!checking && !starting) return;
  startSeq++;
  starting = false;
  checking = false;
  if(timer) clearInterval(timer);
  timer = null;
  release(analyser);
  analyser = null;
  paintButton();
  paintPrompt();
}

function resetResults(){
  strumResults = [];
  strumRaw = null;
  $('lteCheckStrum').hidden = true;
  paintSummary('');
}

/* The chord list or a shape changed in the LTE panel above: follow it. */
function onChordsChanged(){
  const list = chordsToCheck();
  const sig = list.map(ch => ch + ':' + fretsFor(ch).join(',')).join('|');
  if(sig === signature) return;
  signature = sig;
  if(!list.includes(chord)) chord = list[0] || null;
  resetResults();
  if(strumL) makeListener();
  paintAll();
}

export function refreshCheck(){
  stopCheck();
  $('lteCheckPanel').open = state.lteCheckOpen;
  signature = '';
  onChordsChanged();
}

export function initCheck(){
  const panel = $('lteCheckPanel');
  panel.open = state.lteCheckOpen;
  panel.addEventListener('toggle', () => {
    state.lteCheckOpen = panel.open;
    if(!panel.open) stopCheck();
    save();
  });

  $('lteCheckBtn').addEventListener('click', () => (checking || starting) ? stopCheck() : start());

  bus.on('mic:claim', who => { if(who !== 'check') stopCheck(); });
  bus.on('lte:chords', onChordsChanged);
  bus.on('lte:strict', regrade);
  bus.on('lte:sens', () => { if(strumL) strumL.setGate(gate()); });

  chord = chordsToCheck()[0] || null;
  onChordsChanged();
  paintAll();
}
