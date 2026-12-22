/* Tab / Riff Trainer — pure parsers (ASCII guitar tab + MusicXML), built-in
   practice tabs, and note/chord matching engine. No DOM or Web Audio, so
   tests/tab.test.js runs everything under node. */

import { STANDARD_STRINGS } from './chord.js';
import { NOTE_NAMES } from './pitch.js';
import { identifyChord } from './wcai.js';

export const BUILTIN_TABS = [
  {
    id: 'pentatonic-am',
    name: 'A Minor Pentatonic Run',
    bpm: 80,
    text:
`e|-------------------------5-8-|
B|---------------------5-8-----|
G|-----------------5-7---------|
D|-------------5-7-------------|
A|---------5-7-----------------|
E|-5-8-------------------------|`
  },
  {
    id: 'blues-turnaround',
    name: 'Blues Turnaround in E',
    bpm: 90,
    text:
`e|-0---0---0---0---|-----0-----------|
B|-----------------|-----0-----------|
G|-4---3---2---1---|-----1-----------|
D|-----------------|-----0-----------|
A|-----------------|-2---2-----------|
E|-----------------|-----0-----------|`
  },
  {
    id: 'arpeggio-study',
    name: 'Open Arpeggio (Am · C · G · D)',
    bpm: 76,
    text:
`e|-------0-------|-------0-------|-------3-------|-------2-------|
B|-----1---1-----|-----1---1-----|-----0---0-----|-----3---3-----|
G|---2-------2---|---0-------0---|---0-------0---|---2-------2---|
D|---------------|---------------|---------------|-0-------------|
A|-0-------------|-3-------------|---------------|---------------|
E|---------------|---------------|-3-------------|---------------|`
  },
  {
    id: 'chord-strums',
    name: 'Open Chord Strums (C · G · Am · F)',
    bpm: 72,
    text:
`e|-0---0---|-3---3---|-0---0---|-1---1---|
B|-1---1---|-0---0---|-1---1---|-1---1---|
G|-0---0---|-0---0---|-2---2---|-2---2---|
D|-2---2---|-0---0---|-2---2---|-3---3---|
A|-3---3---|-2---2---|-0---0---|-3---3---|
E|---------|-3---3---|---------|-1---1---|`
  }
];

const NOTE_PC = {
  C:0, 'C#':1, DB:1, D:2, 'D#':3, EB:3, E:4, F:5,
  'F#':6, GB:6, G:7, 'G#':8, AB:8, A:9, 'A#':10, BB:10, B:11
};

function midiName(midi){
  return NOTE_NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}

function makeEvent(index, bar, beatInBar, beatsPerBar, frets, tuningMidis, a4 = 440){
  const notes = [];
  for(let i = 0; i < 6; i++){
    const f = frets[i];
    if(!(f >= 0)) continue;
    const midi = tuningMidis[i] + f;
    const pc = ((midi % 12) + 12) % 12;
    notes.push({
      idx: i,
      string: 6 - i,
      fret: f,
      midi,
      pc,
      name: midiName(midi),
      hz: a4 * Math.pow(2, (midi - 69) / 12)
    });
  }
  const isChord = notes.length >= 2;
  let label = '';
  if(notes.length === 1){
    label = notes[0].name + ' (str ' + notes[0].string + ' · f' + notes[0].fret + ')';
  }else if(isChord){
    const id = identifyChord(frets);
    label = (id.kind === 'chord' || id.kind === 'power') ? id.name : notes.map(n => n.name).join(' ');
  }
  return { index, bar, beatInBar, beatsPerBar, frets: frets.slice(), notes, isChord, label };
}

/* Detect whether a line looks like one string of an ASCII guitar tab. */
const TAB_LINE_RE = /^\s*(?:([A-Ga-g][#b]?)\s*)?\|([-\d|hHpPbBrRsS/\\~^xX()vVtT*.\s]+)\|?\s*$/;

function parseTuningLabel(lbl, rowFromTop){
  const std = STANDARD_STRINGS[5 - rowFromTop].midi;
  if(!lbl) return std;
  const key = lbl.toUpperCase();
  const pc = NOTE_PC[key];
  if(pc === undefined) return std;
  // pick the octave nearest the standard string pitch
  const diff = ((pc - (std % 12) + 18) % 12) - 6;
  return std + diff;
}

/* Parse standard 6-line ASCII guitar tab (supports multi-system songs,
   two-digit frets, simultaneous chords, barlines, and alternate string labels). */
export function parseAsciiTab(rawText, opts){
  if(!rawText || typeof rawText !== 'string') return null;
  const o = opts || {};
  const beatsPerBar = o.beatsPerBar || 4;
  const lines = rawText.replace(/\r\n?/g, '\n').split('\n');

  const systems = [];
  let i = 0;
  while(i < lines.length){
    if(TAB_LINE_RE.test(lines[i])){
      const block = [];
      let j = i;
      while(j < lines.length && block.length < 6){
        const m = TAB_LINE_RE.exec(lines[j]);
        if(!m) break;
        block.push({ label: m[1] || '', body: m[2] });
        j++;
      }
      if(block.length === 6){
        systems.push(block);
        i = j;
        continue;
      }
    }
    i++;
  }
  if(!systems.length) return null;

  const events = [];
  let barNum = 1;

  for(const sys of systems){
    const tuningMidis = [0, 0, 0, 0, 0, 0];
    for(let row = 0; row < 6; row++){
      tuningMidis[5 - row] = parseTuningLabel(sys[row].label, row);
    }

    const maxLen = Math.max(...sys.map(r => r.body.length));
    // Split each system into measures at columns where >= 4 rows have '|'
    const splitCols = [-1];
    for(let c = 0; c < maxLen; c++){
      let pipes = 0;
      for(let row = 0; row < 6; row++) if(sys[row].body[c] === '|') pipes++;
      if(pipes >= 4) splitCols.push(c);
    }
    splitCols.push(maxLen);

    for(let m = 0; m < splitCols.length - 1; m++){
      const cStart = splitCols[m] + 1;
      const cEnd = splitCols[m + 1];
      if(cEnd <= cStart) continue;

      // Scan columns inside this measure for fret numbers (handling 2-digit frets)
      const cols = [];
      let c = cStart;
      while(c < cEnd){
        const frets = [-1, -1, -1, -1, -1, -1];
        let any = false, width = 1;
        for(let row = 0; row < 6; row++){
          const ch = sys[row].body[c] || '-';
          if(ch >= '0' && ch <= '9'){
            const nextCh = (c + 1 < cEnd) ? (sys[row].body[c + 1] || '-') : '-';
            let val = parseInt(ch, 10);
            if(nextCh >= '0' && nextCh <= '9' && val <= 2){
              const two = val * 10 + parseInt(nextCh, 10);
              if(two <= 24){ val = two; width = 2; }
            }
            frets[5 - row] = val;
            any = true;
          }
        }
        if(any){
          cols.push({ col: c - cStart, frets });
          c += width;
        }else{
          c++;
        }
      }

      if(!cols.length) continue;
      const span = Math.max(1, cEnd - cStart);
      for(let k = 0; k < cols.length; k++){
        // Snap proportional column timing to a musical 16th-note grid when cleanly spaced
        const rawBeat = (cols[k].col / span) * beatsPerBar;
        const beatInBar = Math.min(beatsPerBar - 0.125, Math.round(rawBeat * 4) / 4);
        // Ensure strictly non-decreasing beat within bar
        const prev = events.length && events[events.length - 1].bar === barNum ? events[events.length - 1] : null;
        const beat = prev && beatInBar <= prev.beatInBar ? Math.min(beatsPerBar - 0.05, prev.beatInBar + 0.25) : beatInBar;
        events.push(makeEvent(events.length, barNum, beat, beatsPerBar, cols[k].frets, tuningMidis));
      }
      barNum++;
    }
  }

  if(!events.length) return null;
  return {
    title: o.title || 'Custom Tab',
    bpm: o.bpm || 80,
    bars: barNum - 1,
    beatsPerBar,
    events
  };
}

/* Assign a sensible guitar string/fret for a MIDI note when MusicXML lacks <technical> tab tags. */
function midiToGuitarPos(midi, prefFret){
  let best = null, bestScore = Infinity;
  for(let i = 0; i < 6; i++){
    const f = midi - STANDARD_STRINGS[i].midi;
    if(f < 0 || f > 22) continue;
    const sc = (f === 0 ? 1 : Math.abs(f - (prefFret || 3))) + f * 0.15;
    if(sc < bestScore){ bestScore = sc; best = { idx: i, fret: f }; }
  }
  return best;
}

function tagText(xml, tag){
  const m = new RegExp('<' + tag + '(?:\\s[^>]*)?>([^<]*)</' + tag + '>', 'i').exec(xml);
  return m ? m[1].trim() : '';
}

/* Pure JS MusicXML parser (supports uncompressed .xml / .musicxml with or without tab <technical> tags). */
export function parseMusicXml(xmlText){
  if(!xmlText || typeof xmlText !== 'string' || !/<measure\b/i.test(xmlText)) return null;
  const title = tagText(xmlText, 'work-title') || tagText(xmlText, 'movement-title') || 'MusicXML Song';
  const tempoM = /tempo\s*=\s*"(\d+(?:\.\d+)?)"/i.exec(xmlText);
  const bpm = tempoM ? Math.max(20, Math.min(240, Math.round(parseFloat(tempoM[1])))) : 80;

  // Use first <part> only so multi-instrument scores pick the lead/guitar part
  const partM = /<part\b[^>]*>([\s\S]*?)<\/part>/i.exec(xmlText);
  const partXml = partM ? partM[1] : xmlText;

  const tuningMidis = STANDARD_STRINGS.map(s => s.midi);
  let divisions = 1, beatsPerBar = 4;
  const events = [];
  let barNum = 0, lastFret = 3;

  const measureRe = /<measure\b[^>]*>([\s\S]*?)<\/measure>/gi;
  let mm;
  while((mm = measureRe.exec(partXml)) !== null){
    barNum++;
    const body = mm[1];
    const divStr = tagText(body, 'divisions');
    if(divStr && +divStr > 0) divisions = +divStr;
    const beatsStr = tagText(body, 'beats');
    if(beatsStr && +beatsStr > 0) beatsPerBar = +beatsStr;

    let cursorDiv = 0;
    let lastEvent = null;
    const noteRe = /<note\b[^>]*>([\s\S]*?)<\/note>/gi;
    let nm;
    while((nm = noteRe.exec(body)) !== null){
      const nXml = nm[1];
      const dur = Math.max(0, parseInt(tagText(nXml, 'duration') || '0', 10));
      const isChord = /<chord\b/i.test(nXml);
      const isRest = /<rest\b/i.test(nXml);
      const isGrace = /<grace\b/i.test(nXml);
      if(isGrace) continue;

      if(isRest){
        if(!isChord) cursorDiv += dur;
        continue;
      }

      const step = tagText(nXml, 'step').toUpperCase();
      const alter = parseInt(tagText(nXml, 'alter') || '0', 10);
      const oct = parseInt(tagText(nXml, 'octave') || '4', 10);
      const basePc = NOTE_PC[step];
      if(basePc === undefined){
        if(!isChord) cursorDiv += dur;
        continue;
      }
      // Guitar MusicXML is commonly notated an octave higher (written vs sounding)
      const hasTransposeDown = /<octave-change>\s*-1\s*<\/octave-change>/i.test(partXml);
      const midi = (oct + 1 + (hasTransposeDown ? -1 : 0)) * 12 + basePc + alter;

      let strIdx = -1, fret = -1;
      const strNum = parseInt(tagText(nXml, 'string') || '0', 10);
      const fretStr = tagText(nXml, 'fret');
      if(strNum >= 1 && strNum <= 6 && fretStr !== ''){
        strIdx = 6 - strNum;
        fret = Math.max(0, Math.min(24, parseInt(fretStr, 10)));
      }else{
        const pos = midiToGuitarPos(midi, lastFret);
        if(pos){ strIdx = pos.idx; fret = pos.fret; }
      }
      if(fret > 0) lastFret = fret;

      if(isChord && lastEvent && strIdx >= 0){
        const nextFrets = lastEvent.frets.slice();
        nextFrets[strIdx] = fret;
        const updated = makeEvent(lastEvent.index, lastEvent.bar, lastEvent.beatInBar, beatsPerBar, nextFrets, tuningMidis);
        events[lastEvent.index] = updated;
        lastEvent = updated;
      }else{
        if(strIdx >= 0){
          const frets = [-1, -1, -1, -1, -1, -1];
          frets[strIdx] = fret;
          const beatInBar = divisions > 0 ? cursorDiv / divisions : 0;
          lastEvent = makeEvent(events.length, barNum, beatInBar, beatsPerBar, frets, tuningMidis);
          events.push(lastEvent);
        }
        cursorDiv += dur;
      }
    }
  }

  if(!events.length) return null;
  return { title, bpm, bars: barNum, beatsPerBar, events };
}

export function parseTabInput(text, opts){
  if(!text || typeof text !== 'string') return null;
  const trimmed = text.trim();
  if(trimmed.startsWith('<') && /<measure\b/i.test(trimmed)) return parseMusicXml(trimmed);
  return parseAsciiTab(trimmed, opts);
}

/* Filter events for an A–B bar loop (inclusive) and compute event timestamps in seconds. */
export function buildRunEvents(tab, opts){
  const o = opts || {};
  const loopOn = !!o.loopOn;
  const startBar = loopOn ? Math.max(1, Math.min(tab.bars, o.loopStart || 1)) : 1;
  const endBar = loopOn ? Math.max(startBar, Math.min(tab.bars, o.loopEnd || tab.bars)) : tab.bars;
  const effBpm = Math.max(15, (o.bpm || tab.bpm || 80) * ((o.speed || 100) / 100));
  const secPerBeat = 60 / effBpm;

  const list = tab.events.filter(ev => ev.bar >= startBar && ev.bar <= endBar);
  const totalBeats = (endBar - startBar + 1) * (tab.beatsPerBar || 4);
  return {
    effBpm,
    startBar,
    endBar,
    totalDurationSec: totalBeats * secPerBeat,
    events: list.map(ev => ({
      ...ev,
      timeSec: ((ev.bar - startBar) * (ev.beatsPerBar || 4) + ev.beatInBar) * secPerBeat
    }))
  };
}

/* Match a live mic reading against a single tab event (single note or chord).
   reading: { hz, clarity, chromaInfo } */
export function matchTabEvent(event, reading, opts){
  if(!event || !event.notes.length || !reading) return { hit: false, feedback: '' };
  const o = opts || {};
  const a4 = o.a4 || 440;
  const centsTol = o.centsTol === undefined ? 45 : o.centsTol;

  if(event.notes.length === 1){
    const target = event.notes[0];
    const hz = reading.hz || 0;
    const clarity = reading.clarity || 0;
    if(!(hz > 0) || clarity < 0.45) return { hit: false, feedback: '' };

    const v = 69 + 12 * Math.log2(hz / a4);
    const heardMidi = Math.round(v);
    const cents = Math.round((v - target.midi) * 100);
    if(Math.abs(cents) <= centsTol){
      return { hit: true, cents, heardMidi, heardName: midiName(heardMidi), feedback: 'Clean! ' + (Math.abs(cents) <= 5 ? 'bang on' : (cents > 0 ? '+' : '') + cents + '¢') };
    }
    const diff = heardMidi - target.midi;
    const heardName = midiName(heardMidi);
    let hint = 'Heard ' + heardName + ' — want ' + target.name + ' (fret ' + target.fret + ')';
    if(Math.abs(diff) >= 1 && Math.abs(diff) <= 4){
      const playedFret = target.fret + diff;
      if(playedFret >= 0){
        hint = 'Heard ' + heardName + ' (fret ' + playedFret + ') — move ' + Math.abs(diff) +
          (Math.abs(diff) === 1 ? ' fret ' : ' frets ') + (diff > 0 ? 'down toward headstock' : 'up toward body');
      }
    }
    return { hit: false, wrong: true, cents, heardMidi, heardName, feedback: hint };
  }

  /* Polyphonic event (double-stop or full chord): evaluate via extractChroma. */
  const info = reading.chromaInfo;
  if(!info || !(info.clarity > 0) || !info.chroma) return { hit: false, feedback: '' };
  const reqPcs = [...new Set(event.notes.map(n => n.pc))];
  const minNoteLevel = o.minChordNote === undefined ? 0.22 : o.minChordNote;
  const minPurity = o.minPurity === undefined ? 0.55 : o.minPurity;

  let inE = 0, totE = 0;
  for(let pc = 0; pc < 12; pc++){
    const e = info.chroma[pc] * info.chroma[pc];
    totE += e;
    if(reqPcs.includes(pc)) inE += e;
  }
  const missing = reqPcs.filter(pc => info.chroma[pc] < minNoteLevel);
  const purity = totE > 0 ? inE / totE : 0;

  if(!missing.length && purity >= minPurity){
    return { hit: true, purity: Math.round(purity * 100), feedback: 'Clean! (' + Math.round(purity * 100) + '% pure)' };
  }
  if(missing.length < reqPcs.length){
    return {
      hit: false,
      wrong: true,
      missing: missing.map(pc => NOTE_NAMES[pc]),
      feedback: missing.length ? 'Missing ' + missing.map(pc => NOTE_NAMES[pc]).join(', ') : 'Stray strings ringing'
    };
  }
  return { hit: false, feedback: '' };
}
