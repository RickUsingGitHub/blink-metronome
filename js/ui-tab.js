/* Tab / Riff Trainer UI: load built-in riffs, paste ASCII guitar tab, or import
   MusicXML (.xml/.musicxml), and practise in either:
   - Wait for note: pauses on each note/chord until played cleanly into the mic;
   - Play along: timed playhead with count-in, slow-down, A-B bar loop & silent flash. */

import { state, save, clamp, bus, newId } from './store.js';
import { extractChroma, STANDARD_STRINGS } from './chord.js';
import { detectPitch } from './pitch.js';
import { BUILTIN_TABS, parseTabInput, buildRunEvents, matchTabEvent } from './tab.js';
import { acquire, release, micError } from './mic.js';
import { audioCtx, playChordPreview, playChime } from './audio.js';
import { testFlash } from './flash.js';
import { strictProfile } from './strictness.js';
import { gateFromSens } from './ui-lte.js';
import { $, toast, segment, segmentSet } from './ui.js';

const FFT = 4096;

let curTab = null;         // parsed tab object
let run = null;            // buildRunEvents() output
let active = false, starting = false, runSeq = 0;
let analyser = null, buf = null, timer = null, raf = null;
let previewTimers = [];

/* Session state */
let cursor = 0;            // index inside run.events
let results = [];          // 'ok' | 'near' | 'bad' per run.events index
let retries = 0, streak = 0, bestStreak = 0;
let needReleaseMidi = -1;  // prevents one held note from skipping repeated identical notes
let prevRms = 0, wasQuiet = true;
let lastAdvanceAt = 0;
let playStartMs = 0, countInSec = 0, lastBeatIdx = -999;

function allTabs(){
  return state.tabSaved.concat(BUILTIN_TABS);
}

function findTabEntry(id){
  return allTabs().find(t => t.id === id) || BUILTIN_TABS[0];
}

function buildSelector(){
  const sel = $('tabSelect');
  sel.textContent = '';
  if(state.tabSaved.length){
    const g = document.createElement('optgroup');
    g.label = 'My tabs';
    state.tabSaved.forEach(t => {
      const o = document.createElement('option');
      o.value = t.id; o.textContent = t.name;
      g.appendChild(o);
    });
    sel.appendChild(g);
  }
  const g2 = document.createElement('optgroup');
  g2.label = 'Starter riffs';
  BUILTIN_TABS.forEach(t => {
    const o = document.createElement('option');
    o.value = t.id; o.textContent = t.name;
    g2.appendChild(o);
  });
  sel.appendChild(g2);
  const entry = findTabEntry(state.tabId);
  state.tabId = entry.id;
  sel.value = entry.id;
  $('tabDelete').hidden = !state.tabSaved.some(t => t.id === entry.id);
}

function rebuildRun(){
  if(!curTab) return;
  state.tabLoopStart = clamp(state.tabLoopStart, 1, curTab.bars);
  state.tabLoopEnd = clamp(state.tabLoopEnd, state.tabLoopStart, curTab.bars);
  run = buildRunEvents(curTab, {
    loopOn: state.tabLoopOn,
    loopStart: state.tabLoopStart,
    loopEnd: state.tabLoopEnd,
    bpm: state.tabBpm,
    speed: state.tabSpeed
  });
  cursor = 0;
  results = new Array(run.events.length).fill('');
  retries = 0; streak = 0; bestStreak = 0;
  paintControls();
  renderStaff();
  paintCue('Tap Start below to begin.');
  paintKpis();
}

function loadEntry(id){
  stopTab();
  const entry = findTabEntry(id);
  state.tabId = entry.id;
  curTab = parseTabInput(entry.text, { title: entry.name, bpm: entry.bpm });
  if(!curTab){
    toast('Could not parse that tab');
    return;
  }
  state.tabBpm = clamp(entry.bpm || curTab.bpm || 80, 20, 240);
  state.tabLoopStart = 1;
  state.tabLoopEnd = Math.min(2, curTab.bars);
  $('tabEditName').value = entry.name;
  $('tabEditText').value = entry.text;
  buildSelector();
  rebuildRun();
}

/* ---------- render 6-string visual tab staff ---------- */
function renderStaff(){
  const wrap = $('tabStaff');
  wrap.textContent = '';
  if(!run || !run.events.length) return;

  // Group events by bar so barlines show naturally
  const byBar = new Map();
  run.events.forEach((ev, idx) => {
    if(!byBar.has(ev.bar)) byBar.set(ev.bar, []);
    byBar.get(ev.bar).push({ ev, idx });
  });

  // Left tuning labels column
  const labels = document.createElement('div');
  labels.className = 'tab-labels';
  for(let row = 0; row < 6; row++){
    const sp = document.createElement('span');
    sp.textContent = STANDARD_STRINGS[5 - row].label;
    labels.appendChild(sp);
  }
  wrap.appendChild(labels);

  for(const [bar, items] of byBar){
    const barEl = document.createElement('div');
    barEl.className = 'tab-bar';
    const bNum = document.createElement('div');
    bNum.className = 'tab-barnum';
    bNum.textContent = 'Bar ' + bar;
    barEl.appendChild(bNum);

    const cols = document.createElement('div');
    cols.className = 'tab-cols';

    items.forEach(({ ev, idx }) => {
      const col = document.createElement('button');
      col.type = 'button';
      col.className = 'tab-col';
      col.dataset.idx = String(idx);
      if(idx === cursor) col.classList.add('is-cur');
      if(results[idx]) col.dataset.st = results[idx];
      col.title = ev.label + ' — tap to jump & hear';
      for(let row = 0; row < 6; row++){
        const f = ev.frets[5 - row];
        const cell = document.createElement('span');
        cell.className = 'tab-cell' + (f >= 0 ? ' has' : '');
        cell.textContent = f >= 0 ? String(f) : '';
        col.appendChild(cell);
      }
      col.addEventListener('click', () => {
        if(!active){
          cursor = idx;
          updateCursorHighlight();
          paintCue('Ready at ' + ev.label);
        }
        playChordPreview(ev.notes);
      });
      cols.appendChild(col);
    });

    barEl.appendChild(cols);
    wrap.appendChild(barEl);
  }
  updateCursorHighlight();
}

function updateCursorHighlight(){
  const cols = $('tabStaff').querySelectorAll('.tab-col');
  cols.forEach(col => {
    const i = +col.dataset.idx;
    col.classList.toggle('is-cur', i === cursor);
    if(results[i]) col.dataset.st = results[i];
    else delete col.dataset.st;
  });
  const curEl = $('tabStaff').querySelector('.tab-col.is-cur');
  if(curEl && curEl.scrollIntoView){
    curEl.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }
}

function paintCue(feedback, tone){
  const ev = run && run.events[cursor];
  $('tabTarget').textContent = ev ? ev.label : (run && run.events.length ? 'Done!' : '—');
  const fb = $('tabFeedback');
  fb.textContent = feedback || '';
  fb.dataset.tone = tone || '';
}

function paintKpis(){
  const total = run ? run.events.length : 0;
  const done = results.filter(Boolean).length;
  const good = results.filter(x => x === 'ok' || x === 'near').length;
  $('tabProg').textContent = Math.min(cursor + (done === total ? 0 : 1), total) + ' / ' + total;
  $('tabAcc').textContent = done ? Math.round((good / done) * 100) + '%' : '—';
  $('tabStreak').textContent = String(streak);
}

function paintControls(){
  segmentSet($('tabModeSeg'), 'tabmode', state.tabMode);
  segmentSet($('tabSpeedSeg'), 'tabspeed', state.tabSpeed);
  $('tabBpmVal').textContent = String(state.tabBpm);
  $('tabEffBpm').textContent = run ? Math.round(run.effBpm) + ' BPM' : '';
  $('tabLoopChk').checked = state.tabLoopOn;
  $('tabLoopStart').textContent = String(state.tabLoopStart);
  $('tabLoopEnd').textContent = String(state.tabLoopEnd);
  $('tabFlashChk').checked = state.tabFlash;
  $('tabPlayOpts').hidden = state.tabMode !== 'play';

  const b = $('tabStartBtn');
  b.textContent = active ? 'Stop practice' : (state.tabMode === 'wait' ? 'Start step-through' : 'Start play-along');
  b.dataset.on = String(active);
  b.disabled = !(run && run.events.length);
}

/* ---------- audio preview of the current tab ---------- */
function stopPreview(){
  previewTimers.forEach(clearTimeout);
  previewTimers = [];
  const b = $('tabPreviewBtn');
  if(b){ b.textContent = 'Preview'; b.dataset.on = 'false'; }
}

function togglePreview(){
  if(previewTimers.length){ stopPreview(); return; }
  if(!run || !run.events.length) return;
  const b = $('tabPreviewBtn');
  b.textContent = 'Stop';
  b.dataset.on = 'true';
  run.events.forEach((ev, idx) => {
    const id = setTimeout(() => {
      cursor = idx;
      updateCursorHighlight();
      paintCue('Preview: ' + ev.label);
      playChordPreview(ev.notes);
    }, Math.round(ev.timeSec * 1000));
    previewTimers.push(id);
  });
  const endId = setTimeout(() => {
    stopPreview();
    cursor = 0;
    updateCursorHighlight();
    paintCue('Preview finished.');
  }, Math.round(run.totalDurationSec * 1000) + 350);
  previewTimers.push(endId);
}

/* ---------- mic listening & assessment ---------- */
function finishRun(completed){
  const total = run ? run.events.length : 0;
  const hits = results.filter(x => x === 'ok' || x === 'near').length;
  const pct = total ? Math.round((hits / total) * 100) : 0;
  stopTab();
  if(completed){
    playChime();
    const box = $('tabSummary');
    box.hidden = false;
    $('tabSummaryBody').innerHTML =
      '<div class="lte-sum-grid">' +
        '<div><span>Accuracy</span><b>' + pct + '%</b></div>' +
        '<div><span>Clean hits</span><b>' + hits + '/' + total + '</b></div>' +
        '<div><span>Best streak</span><b>' + bestStreak + '</b></div>' +
        '<div><span>Speed</span><b>' + Math.round(run.effBpm) + ' BPM</b></div>' +
      '</div>';
    toast('Tab complete! ' + pct + '% (' + hits + '/' + total + ')');
  }
}

function sample(){
  if(!active || !analyser || !run) return;
  try{
    analyser.getFloatTimeDomainData(buf);
    const sr = analyser.context.sampleRate;
    const now = performance.now();
    const g = gateFromSens(state.lteSens);

    let rms = 0;
    for(let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
    rms = Math.sqrt(rms / buf.length);
    const attack = (wasQuiet && rms >= g * 1.6) || (rms >= g * 1.8 && rms > prevRms * 1.45);
    if(rms < g) wasQuiet = true;
    else if(attack) wasQuiet = false;
    prevRms = rms;

    const lv = strictProfile(state.lteStrict);
    const centsTol = Math.max(22, lv.strumTuneOk + 18);

    if(state.tabMode === 'wait'){
      const ev = run.events[cursor];
      if(!ev) return;

      // Require brief quiet or fresh attack before matching an identical repeated note
      if(needReleaseMidi >= 0){
        if(wasQuiet || attack){
          needReleaseMidi = -1;
        }else{
          return;
        }
      }
      if(now - lastAdvanceAt < 140) return;

      let reading;
      if(ev.notes.length === 1){
        const p = detectPitch(buf, sr, { gate: g * 0.7 });
        reading = { hz: p.hz, clarity: p.clarity };
      }else{
        const info = extractChroma(buf, sr, { a4: state.a4, gate: g });
        reading = { chromaInfo: info };
      }

      const m = matchTabEvent(ev, reading, { a4: state.a4, centsTol });
      if(m.hit){
        results[cursor] = retries === 0 ? 'ok' : 'near';
        streak++;
        if(streak > bestStreak) bestStreak = streak;
        needReleaseMidi = ev.notes.length === 1 ? ev.notes[0].midi : 999;
        retries = 0;
        lastAdvanceAt = now;
        cursor++;
        paintKpis();
        if(cursor >= run.events.length){
          if(state.tabLoopOn){
            cursor = 0;
            results.fill('');
            updateCursorHighlight();
            paintCue('Looping bars ' + run.startBar + '–' + run.endBar + '…', 'ok');
          }else{
            updateCursorHighlight();
            finishRun(true);
          }
          return;
        }
        updateCursorHighlight();
        paintCue(m.feedback + ' — next: ' + run.events[cursor].label, 'ok');
      }else if(m.wrong && attack){
        retries++;
        streak = 0;
        paintCue(m.feedback, 'bad');
        paintKpis();
      }
      return;
    }

    /* Timed play-along mode */
    const elapsedSec = (now - playStartMs) / 1000 - countInSec;
    const secPerBeat = 60 / run.effBpm;

    // Beat flash / visual metronome pulse during count-in and playback
    const beatNum = Math.floor(elapsedSec / secPerBeat);
    if(beatNum !== lastBeatIdx){
      lastBeatIdx = beatNum;
      const bpb = curTab.beatsPerBar || 4;
      const inBar = ((beatNum % bpb) + bpb) % bpb;
      if(state.tabFlash) testFlash(inBar === 0 ? 'accent' : 'on');
      if(elapsedSec < 0){
        const left = Math.ceil(-elapsedSec / secPerBeat);
        paintCue('Count-in: ' + left + '…', '');
      }
    }
    if(elapsedSec < 0) return;

    // Advance past events whose timing window has passed without a hit
    const winSec = Math.min(0.32, secPerBeat * 0.48);
    while(cursor < run.events.length && elapsedSec > run.events[cursor].timeSec + winSec){
      if(!results[cursor]){
        results[cursor] = 'bad';
        streak = 0;
      }
      cursor++;
      updateCursorHighlight();
      paintKpis();
    }

    if(cursor >= run.events.length){
      if(elapsedSec >= run.totalDurationSec){
        if(state.tabLoopOn){
          cursor = 0;
          results.fill('');
          playStartMs = now;
          countInSec = 0;
          lastBeatIdx = -999;
          updateCursorHighlight();
          paintKpis();
          paintCue('Looping bars ' + run.startBar + '–' + run.endBar + '…');
        }else{
          finishRun(true);
        }
      }
      return;
    }

    const ev = run.events[cursor];
    if(!results[cursor] && Math.abs(elapsedSec - ev.timeSec) <= winSec){
      let reading;
      if(ev.notes.length === 1){
        const p = detectPitch(buf, sr, { gate: g * 0.7 });
        reading = { hz: p.hz, clarity: p.clarity };
      }else{
        const info = extractChroma(buf, sr, { a4: state.a4, gate: g });
        reading = { chromaInfo: info };
      }
      const m = matchTabEvent(ev, reading, { a4: state.a4, centsTol });
      if(m.hit){
        const deltaMs = Math.round((elapsedSec - ev.timeSec) * 1000);
        results[cursor] = Math.abs(deltaMs) <= 85 ? 'ok' : 'near';
        streak++;
        if(streak > bestStreak) bestStreak = streak;
        const tWord = Math.abs(deltaMs) <= 40 ? 'on time' : (deltaMs < 0 ? Math.abs(deltaMs) + 'ms early' : '+' + deltaMs + 'ms late');
        paintCue(ev.label + ' · ' + tWord, results[cursor] === 'ok' ? 'ok' : 'near');
        cursor++;
        updateCursorHighlight();
        paintKpis();
      }
    }
  }catch(err){
    console.error('[tab]', err);
  }
}

async function startTab(){
  if(active || starting || !run || !run.events.length) return;
  stopPreview();
  starting = true;
  const seq = ++runSeq;
  bus.emit('mic:claim', 'tab');
  try{
    const a = await acquire(FFT);
    if(seq !== runSeq){ release(a); return; }
    analyser = a;
  }catch(err){
    starting = false;
    toast(micError(err));
    return;
  }
  starting = false;
  buf = new Float32Array(analyser.fftSize);
  if(cursor >= run.events.length){ cursor = 0; results.fill(''); }
  retries = 0; streak = 0; bestStreak = 0;
  needReleaseMidi = -1; prevRms = 0; wasQuiet = true; lastAdvanceAt = 0;
  countInSec = state.tabMode === 'play' ? (curTab.beatsPerBar || 4) * (60 / run.effBpm) : 0;
  playStartMs = performance.now();
  lastBeatIdx = -999;
  $('tabSummary').hidden = true;
  active = true;
  timer = setInterval(sample, 25);
  paintControls();
  updateCursorHighlight();
  paintKpis();
  paintCue(state.tabMode === 'wait'
    ? 'Play ' + run.events[cursor].label
    : 'Count-in starting…');
}

export function stopTab(){
  stopPreview();
  if(!active && !starting) return;
  runSeq++;
  starting = false;
  active = false;
  if(timer) clearInterval(timer);
  timer = null;
  if(raf) cancelAnimationFrame(raf);
  raf = null;
  release(analyser);
  analyser = null;
  paintControls();
}

export function refreshTab(){
  stopTab();
  buildSelector();
  loadEntry(state.tabId);
}

export function initTab(){
  $('tabSelect').addEventListener('change', e => {
    loadEntry(e.target.value);
    save();
  });

  $('tabDelete').addEventListener('click', () => {
    const entry = state.tabSaved.find(t => t.id === state.tabId);
    if(!entry || !confirm('Remove "' + entry.name + '" from your saved tabs?')) return;
    state.tabSaved = state.tabSaved.filter(t => t.id !== entry.id);
    state.tabId = BUILTIN_TABS[0].id;
    save();
    loadEntry(state.tabId);
    toast('Removed tab');
  });

  $('tabSaveBtn').addEventListener('click', () => {
    const text = $('tabEditText').value.trim();
    const parsed = parseTabInput(text, { bpm: state.tabBpm });
    if(!parsed){
      toast('Could not find a 6-line ASCII tab or MusicXML in that text');
      return;
    }
    const name = ($('tabEditName').value.trim() || parsed.title || 'My tab').slice(0, 60);
    const id = newId('tab');
    state.tabSaved.unshift({ id, name, bpm: parsed.bpm || state.tabBpm, text });
    if(state.tabSaved.length > 20) state.tabSaved.length = 20;
    state.tabId = id;
    save();
    $('tabEditor').open = false;
    loadEntry(id);
    toast('Saved "' + name + '" (' + parsed.events.length + ' notes/chords)');
  });

  $('tabFileBtn').addEventListener('click', () => $('tabFileInput').click());
  $('tabFileInput').addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    if(!f) return;
    const r = new FileReader();
    r.onload = () => {
      const text = String(r.result || '');
      const parsed = parseTabInput(text);
      if(!parsed){
        toast('Could not read guitar tab or MusicXML from that file');
        return;
      }
      const name = (parsed.title !== 'Custom Tab' ? parsed.title : f.name.replace(/\.[^.]+$/, '')).slice(0, 60);
      const id = newId('tab');
      state.tabSaved.unshift({ id, name, bpm: parsed.bpm || 80, text: text.slice(0, 32000) });
      if(state.tabSaved.length > 20) state.tabSaved.length = 20;
      state.tabId = id;
      save();
      loadEntry(id);
      toast('Loaded "' + name + '" (' + parsed.events.length + ' notes/chords)');
    };
    r.readAsText(f);
    e.target.value = '';
  });

  segment($('tabModeSeg'), 'tabmode', v => {
    stopTab();
    state.tabMode = v === 'play' ? 'play' : 'wait';
    paintControls();
    save();
  });

  segment($('tabSpeedSeg'), 'tabspeed', v => {
    stopTab();
    state.tabSpeed = +v;
    rebuildRun();
    save();
  });

  const stepBpm = d => {
    stopTab();
    state.tabBpm = clamp(state.tabBpm + d, 20, 240);
    rebuildRun();
    save();
  };
  $('tabBpmMinus').addEventListener('click', () => stepBpm(-5));
  $('tabBpmPlus').addEventListener('click', () => stepBpm(5));

  $('tabLoopChk').addEventListener('change', e => {
    stopTab();
    state.tabLoopOn = e.target.checked;
    rebuildRun();
    save();
  });
  $('tabLoopSMinus').addEventListener('click', () => { stopTab(); state.tabLoopStart = Math.max(1, state.tabLoopStart - 1); rebuildRun(); save(); });
  $('tabLoopSPlus').addEventListener('click', () => { stopTab(); state.tabLoopStart = Math.min(curTab ? curTab.bars : 1, state.tabLoopStart + 1); rebuildRun(); save(); });
  $('tabLoopEMinus').addEventListener('click', () => { stopTab(); state.tabLoopEnd = Math.max(state.tabLoopStart, state.tabLoopEnd - 1); rebuildRun(); save(); });
  $('tabLoopEPlus').addEventListener('click', () => { stopTab(); state.tabLoopEnd = Math.min(curTab ? curTab.bars : 1, state.tabLoopEnd + 1); rebuildRun(); save(); });
  $('tabFlashChk').addEventListener('change', e => { state.tabFlash = e.target.checked; save(); });

  $('tabStartBtn').addEventListener('click', () => (active || starting) ? stopTab() : startTab());
  $('tabResetBtn').addEventListener('click', () => {
    stopTab();
    $('tabSummary').hidden = true;
    rebuildRun();
  });
  $('tabPreviewBtn').addEventListener('click', togglePreview);

  bus.on('mic:claim', who => { if(who !== 'tab') stopTab(); });

  loadEntry(state.tabId);
}
