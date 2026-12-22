/* What chord am I? Name a chord from where the fingers are.
   Pure: no DOM, so tests/wcai.test.js runs it under node.

   frets[] runs low E (index 0, string 6) to high E (index 5, string 1);
   -1 means the string is not played, 0 open, n the fret held. */

import { STANDARD_STRINGS, CHORD_TAB_PRESETS, getChord, parseChordName } from './chord.js';

/* Spelled the way guitarists usually write them. */
const SPELL = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const spell = pc => SPELL[((pc % 12) + 12) % 12];

/* iv: semitones above the root · d: the degree each one is · opt: intervals a
   guitar voicing often leaves out (the 5th, and the 9th / 3rd in big chords) ·
   c: how unusual the name is, so a simpler name wins a tie. */
const TYPES = [
  { s:'',      n:'major',                 iv:[0,4,7],          d:['R','3','5'],               opt:[7],     c:0 },
  { s:'m',     n:'minor',                 iv:[0,3,7],          d:['R','b3','5'],              opt:[7],     c:0 },
  { s:'7',     n:'dominant 7th',          iv:[0,4,7,10],       d:['R','3','5','b7'],          opt:[7],     c:1 },
  { s:'maj7',  n:'major 7th',             iv:[0,4,7,11],       d:['R','3','5','7'],           opt:[7],     c:1 },
  { s:'m7',    n:'minor 7th',             iv:[0,3,7,10],       d:['R','b3','5','b7'],         opt:[7],     c:1 },
  { s:'sus2',  n:'suspended 2nd',         iv:[0,2,7],          d:['R','2','5'],               opt:[],      c:1 },
  { s:'sus4',  n:'suspended 4th',         iv:[0,5,7],          d:['R','4','5'],               opt:[],      c:1 },
  { s:'6',     n:'major 6th',             iv:[0,4,7,9],        d:['R','3','5','6'],           opt:[7],     c:2 },
  { s:'m6',    n:'minor 6th',             iv:[0,3,7,9],        d:['R','b3','5','6'],          opt:[7],     c:2 },
  { s:'dim',   n:'diminished',            iv:[0,3,6],          d:['R','b3','b5'],             opt:[],      c:2 },
  { s:'aug',   n:'augmented',             iv:[0,4,8],          d:['R','3','#5'],              opt:[],      c:2 },
  { s:'add9',  n:'added 9th',             iv:[0,2,4,7],        d:['R','9','3','5'],           opt:[7],     c:2 },
  { s:'madd9', n:'minor added 9th',       iv:[0,2,3,7],        d:['R','9','b3','5'],          opt:[7],     c:2 },
  { s:'7sus4', n:'7th, suspended 4th',    iv:[0,5,7,10],       d:['R','4','5','b7'],          opt:[7],     c:2 },
  { s:'m7b5',  n:'half-diminished',       iv:[0,3,6,10],       d:['R','b3','b5','b7'],        opt:[],      c:2 },
  { s:'dim7',  n:'diminished 7th',        iv:[0,3,6,9],        d:['R','b3','b5','bb7'],       opt:[],      c:2 },
  { s:'add11', n:'added 11th',            iv:[0,4,5,7],        d:['R','3','11','5'],          opt:[7],     c:3 },
  { s:'mMaj7', n:'minor-major 7th',       iv:[0,3,7,11],       d:['R','b3','5','7'],          opt:[7],     c:3 },
  { s:'aug7',  n:'augmented 7th',         iv:[0,4,8,10],       d:['R','3','#5','b7'],         opt:[],      c:3 },
  { s:'9',     n:'dominant 9th',          iv:[0,2,4,7,10],     d:['R','9','3','5','b7'],      opt:[7],     c:3 },
  { s:'maj9',  n:'major 9th',             iv:[0,2,4,7,11],     d:['R','9','3','5','7'],       opt:[7],     c:3 },
  { s:'m9',    n:'minor 9th',             iv:[0,2,3,7,10],     d:['R','9','b3','5','b7'],     opt:[7],     c:3 },
  { s:'6/9',   n:'6/9',                   iv:[0,2,4,7,9],      d:['R','9','3','5','6'],       opt:[7],     c:3 },
  { s:'7b9',   n:'7th, flat 9',           iv:[0,1,4,7,10],     d:['R','b9','3','5','b7'],     opt:[7],     c:4 },
  { s:'7#9',   n:'7th, sharp 9',          iv:[0,3,4,7,10],     d:['R','#9','3','5','b7'],     opt:[7],     c:4 },
  { s:'11',    n:'dominant 11th',         iv:[0,2,4,5,7,10],   d:['R','9','3','11','5','b7'], opt:[2,4,7], c:4 },
  { s:'m11',   n:'minor 11th',            iv:[0,2,3,5,7,10],   d:['R','9','b3','11','5','b7'],opt:[2,7],   c:4 },
  { s:'13',    n:'dominant 13th',         iv:[0,2,4,7,9,10],   d:['R','9','3','5','13','b7'], opt:[2,7],   c:4 }
];

const INTERVALS = ['unison', 'minor 2nd', 'major 2nd', 'minor 3rd', 'major 3rd', 'perfect 4th',
                   'tritone', 'perfect 5th', 'minor 6th', 'major 6th', 'minor 7th', 'major 7th'];

const ORDINAL = { 1:'1st', 2:'2nd', 3:'3rd' };
function inversion(deg, bassName){
  if(deg === '3' || deg === 'b3') return ORDINAL[1] + ' inversion — the 3rd (' + bassName + ') in the bass';
  if(deg === '5' || deg === 'b5' || deg === '#5') return ORDINAL[2] + ' inversion — the 5th (' + bassName + ') in the bass';
  if(deg === 'b7' || deg === '7' || deg === 'bb7') return ORDINAL[3] + ' inversion — the 7th (' + bassName + ') in the bass';
  return bassName + ' in the bass';
}

/* The sounding notes, low to high. */
export function shapeNotes(frets){
  const out = [];
  for(let i = 0; i < 6; i++){
    const f = frets[i];
    if(!(f >= 0)) continue;
    const midi = STANDARD_STRINGS[i].midi + f;
    out.push({ idx: i, string: 6 - i, fret: f, midi, pc: midi % 12, note: spell(midi % 12) });
  }
  return out;
}

/* Every way the set of notes can be named, best first. */
function candidates(pcs, bassPc){
  const list = [];
  for(const root of pcs){
    for(const t of TYPES){
      const set = t.iv.map(i => (root + i) % 12);
      const extras = pcs.filter(pc => !set.includes(pc));
      const missing = t.iv.filter(i => !pcs.includes((root + i) % 12));
      if(missing.some(i => !t.opt.includes(i))) continue;
      if(extras.length > 1) continue;
      const score = 100 - 14 * missing.length - 6 * t.c - 40 * extras.length + (root === bassPc ? 20 : 0);
      list.push({ root, t, missing, extras, score });
    }
  }
  list.sort((a, b) => b.score - a.score);
  return list;
}

function describe(c, bassPc){
  const name = spell(c.root) + c.t.s + (c.root !== bassPc ? '/' + spell(bassPc) : '');
  const parts = [spell(c.root) + ' ' + c.t.n];
  if(c.root !== bassPc){
    const k = c.t.iv.indexOf((bassPc - c.root + 12) % 12);
    const deg = k >= 0 ? c.t.d[k] : '';
    parts.push(inversion(deg, spell(bassPc)));
  }
  if(c.missing.length){
    parts.push('no ' + c.missing.map(i => c.t.d[c.t.iv.indexOf(i)]).join(' or ') +
      (c.missing.length === 1 && c.missing[0] === 7 ? ' (often left out)' : ''));
  }
  const extraOthers = c.extras.filter(pc => pc !== bassPc);
  if(extraOthers.length) parts.push('plus an extra ' + extraOthers.map(spell).join(', '));
  return { name: extraOthers.length ? name + ' (+' + extraOthers.map(spell).join(',') + ')' : name, full: parts.join(' · ') };
}

/* frets → { kind, name, full, notes, alternatives }
   kind: empty · note · interval · power · chord · unknown */
export function identifyChord(frets){
  const notes = shapeNotes(frets);
  if(!notes.length){
    return { kind:'empty', name:'—', full:'Tap the frets below to build a shape.', notes, alternatives:[] };
  }
  const bassPc = notes[0].pc;
  const pcs = [...new Set(notes.map(n => n.pc))];

  if(pcs.length === 1){
    notes.forEach(n => { n.degree = 'R'; });
    return { kind:'note', name: spell(bassPc), full:'A single note — ' + spell(bassPc) +
      (notes.length > 1 ? ', in octaves' : '') + '. Add more strings to make a chord.', notes, alternatives:[] };
  }

  if(pcs.length === 2){
    const other = pcs.find(pc => pc !== bassPc);
    const up = (other - bassPc + 12) % 12;
    if(up === 7 || up === 5){
      const root = up === 7 ? bassPc : other;
      notes.forEach(n => { n.degree = n.pc === root ? 'R' : '5'; });
      return {
        kind:'power',
        name: spell(root) + '5' + (root !== bassPc ? '/' + spell(bassPc) : ''),
        full: spell(root) + ' power chord — root and 5th, no 3rd, so it is neither major nor minor' +
          (root !== bassPc ? ' · the 5th (' + spell(bassPc) + ') in the bass' : ''),
        notes, alternatives:[]
      };
    }
    notes.forEach(n => { n.degree = n.pc === bassPc ? 'R' : ''; });
    return { kind:'interval', name: spell(bassPc) + ' + ' + spell(other),
      full:'Two notes, a ' + INTERVALS[up] + ' apart — not enough to name a chord.', notes, alternatives:[] };
  }

  const list = candidates(pcs, bassPc);
  if(!list.length){
    notes.forEach(n => { n.degree = ''; });
    return { kind:'unknown', name:'?', full:'No common chord name for ' +
      pcs.map(spell).join(' ') + '.', notes, alternatives:[] };
  }

  const best = list[0];
  notes.forEach(n => {
    const k = best.t.iv.indexOf((n.pc - best.root + 12) % 12);
    n.degree = k >= 0 ? best.t.d[k] : '+';
  });
  const main = describe(best, bassPc);
  const seen = new Set([main.name]);
  const alternatives = [];
  for(const c of list.slice(1)){
    if(c.extras.length && !best.extras.length) break;   // a cleaner name already exists
    const d = describe(c, bassPc);
    if(seen.has(d.name)) continue;
    seen.add(d.name);
    alternatives.push(d);
    if(alternatives.length >= 3) break;
  }
  return { kind: best.extras.length ? 'unknown' : 'chord', name: main.name, full: main.full, notes, alternatives };
}

/* Suggested left-hand fingering for a shape: 1=index, 2=middle, 3=ring, 4=pinky.
   Returns null when no frets are pressed (empty or all open), otherwise
   { fingers: number[6] (0 = open/muted), barre: { fret, from, to } | null, playable, note }. */
export function suggestFingering(frets){
  const fretted = [];
  for(let i = 0; i < 6; i++){
    if(frets[i] > 0) fretted.push({ idx: i, fret: frets[i] });
  }
  if(!fretted.length) return null;

  const minFret = Math.min(...fretted.map(n => n.fret));
  const maxFret = Math.max(...fretted.map(n => n.fret));
  const span = maxFret - minFret;
  if(span > 5){
    return { fingers: [0, 0, 0, 0, 0, 0], barre: null, playable: false, note: 'Stretch is too wide for one hand' };
  }

  const atMin = fretted.filter(n => n.fret === minFret);
  const above = fretted.filter(n => n.fret > minFret);
  const openBetween = (a, b) => {
    for(let i = a + 1; i < b; i++) if(frets[i] === 0) return true;
    return false;
  };

  /* Decide whether finger 1 barres minFret:
     - required whenever more than 4 strings are fretted;
     - also used for a mini-barre on adjacent treble strings (e.g. Dm7 xx0211)
       when higher frets are also played. */
  let barre = null;
  let barredIdxs = new Set();
  const adjacentTreble = atMin.length >= 2 && above.length >= 1 &&
    atMin[0].idx >= 3 && atMin[atMin.length - 1].idx - atMin[0].idx === atMin.length - 1;

  if(atMin.length >= 2 && (fretted.length > 4 || adjacentTreble)){
    const from = atMin[0].idx, to = atMin[atMin.length - 1].idx;
    if(!openBetween(from, to)){
      barre = { fret: minFret, from, to };
      atMin.forEach(n => barredIdxs.add(n.idx));
    }else if(fretted.length > 4){
      // try a partial treble barre if an open bass/middle string blocks a full barre
      const treble = atMin.filter(n => n.idx >= 3);
      if(treble.length >= 2 && !openBetween(treble[0].idx, treble[treble.length - 1].idx)){
        barre = { fret: minFret, from: treble[0].idx, to: treble[treble.length - 1].idx };
        treble.forEach(n => barredIdxs.add(n.idx));
      }
    }
  }

  const rest = fretted.filter(n => !barredIdxs.has(n.idx))
    .sort((a, b) => a.fret - b.fret || a.idx - b.idx);

  const fingers = [0, 0, 0, 0, 0, 0];
  barredIdxs.forEach(i => { fingers[i] = 1; });

  const firstFree = barre ? 2 : 1;
  const slots = 4 - firstFree + 1;
  if(rest.length > slots){
    return { fingers: [0, 0, 0, 0, 0, 0], barre: null, playable: false, note: 'Needs more than 4 fingers' };
  }

  let next = firstFree;
  for(let k = 0; k < rest.length; k++){
    const n = rest[k];
    const left = rest.length - k;
    /* One-finger-per-fret preference: if there is a fret gap (e.g. power chords
       or Fm barre) and enough fingers remain, skip ahead to the natural finger. */
    const ideal = 1 + (n.fret - minFret);
    if(ideal > next && ideal + left - 1 <= 4) next = ideal;
    fingers[n.idx] = next++;
  }

  let note = '';
  if(barre){
    const sFrom = 6 - barre.from, sTo = 6 - barre.to;
    note = 'Barre fret ' + barre.fret + ' (strings ' + sFrom + '–' + sTo + ') with finger 1';
    if(barre.to < 5 && frets[barre.to + 1] === 0){
      note += ' · keep string ' + (6 - (barre.to + 1)) + ' open';
    }
  }
  return { fingers, barre, playable: true, note };
}

/* ---------- reverse lookup: chord name → playable guitar voicings ---------- */
const NOTE_PC = {
  C:0, 'B#':0, 'C#':1, DB:1, D:2, 'D#':3, EB:3, E:4, FB:4,
  F:5, 'E#':5, 'F#':6, GB:6, G:7, 'G#':8, AB:8, A:9, 'A#':10, BB:10, B:11, CB:11
};
const POWER_TYPE = { s:'5', n:'power chord', iv:[0,7], d:['R','5'], opt:[], c:0 };

export function parseWcaiQuery(raw){
  if(!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if(!trimmed) return null;
  const slashIdx = trimmed.indexOf('/');
  let mainPart = trimmed, bassPc = null;
  // distinguish slash bass (C/E, D/F#) from 6/9
  if(slashIdx > 0 && !/6\/9$/i.test(trimmed)){
    mainPart = trimmed.slice(0, slashIdx).trim();
    const bm = /^([A-Ga-g])([#b♯♭]?)$/.exec(trimmed.slice(slashIdx + 1).trim());
    if(!bm) return null;
    const bAcc = bm[2] === '♯' ? '#' : (bm[2] === '♭' || bm[2] === 'b') ? 'B' : bm[2].toUpperCase();
    bassPc = NOTE_PC[bm[1].toUpperCase() + bAcc];
    if(bassPc === undefined) return null;
  }
  const m = /^([A-Ga-g])([#b♯♭]?)\s*(.*)$/.exec(mainPart);
  if(!m) return null;
  const acc = m[2] === '♯' ? '#' : (m[2] === '♭' || m[2] === 'b') ? 'B' : m[2].toUpperCase();
  const root = NOTE_PC[m[1].toUpperCase() + acc];
  if(root === undefined) return null;

  let q = m[3].trim();
  const ql = q.toLowerCase();
  let type = null;
  if(ql === '5' || ql === 'power'){
    type = POWER_TYPE;
  }else{
    const alias = ql
      .replace(/^(?:major|maj)$/, '')
      .replace(/^(?:minor|min|-)$/, 'm')
      .replace(/^(?:major7|Δ7|Δ)$/, 'maj7')
      .replace(/^(?:minor7|min7|-7)$/, 'm7')
      .replace(/^(?:minmaj7|m\(maj7\)|mmaj7)$/, 'mMaj7')
      .replace(/^(?:dom7|7th)$/, '7')
      .replace(/^(?:sus)$/, 'sus4')
      .replace(/^(?:o|°|diminished)$/, 'dim')
      .replace(/^(?:o7|°7)$/, 'dim7')
      .replace(/^(?:ø|ø7|min7b5|m7-5)$/, 'm7b5')
      .replace(/^(?:\+|augmented)$/, 'aug')
      .replace(/^(?:\+7|7#5)$/, 'aug7')
      .replace(/^(?:min6|minor6)$/, 'm6')
      .replace(/^(?:min9|minor9)$/, 'm9')
      .replace(/^(?:min11|minor11)$/, 'm11')
      .replace(/^(?:major9|Δ9)$/, 'maj9')
      .replace(/^(?:minadd9|m\(add9\))$/, 'madd9');
    if(q === 'M') type = TYPES[0];
    else type = TYPES.find(t => t.s.toLowerCase() === alias.toLowerCase());
  }
  if(!type) return null;

  const bass = bassPc !== null ? bassPc : root;
  const name = spell(root) + type.s + (bass !== root ? '/' + spell(bass) : '');
  const pcs = type.iv.map(i => (root + i) % 12);
  if(!pcs.includes(bass)) pcs.push(bass);
  const req = type.iv.filter(i => !type.opt.includes(i)).map(i => (root + i) % 12);
  if(!req.includes(bass)) req.push(bass);
  return { root, bass, type, name, pcs, req };
}

function voicingScore(frets, q, fing){
  const active = frets.filter(f => f >= 0);
  const pos = frets.filter(f => f > 0);
  const minF = pos.length ? Math.min(...pos) : 0;
  const maxF = pos.length ? Math.max(...pos) : 0;
  const span = pos.length ? maxF - minF : 0;
  const opens = frets.filter(f => f === 0).length;

  // count internal muted strings (awkward to strum)
  let first = frets.findIndex(f => f >= 0);
  let last = 5; while(last >= 0 && frets[last] < 0) last--;
  let innerMutes = 0;
  for(let i = first + 1; i < last; i++) if(frets[i] < 0) innerMutes++;

  // check how many chord intervals are present
  const hitPcs = new Set();
  for(let i = 0; i < 6; i++) if(frets[i] >= 0) hitPcs.add((STANDARD_STRINGS[i].midi + frets[i]) % 12);
  const fullBonus = q.type.iv.every(iv => hitPcs.has((q.root + iv) % 12)) ? 18 : 0;

  let sc = 100 + fullBonus + active.length * 5 + opens * 6;
  sc -= minF * 3.5 + span * 5 + innerMutes * 35;
  if(fing.barre) sc -= 8;
  return sc;
}

export function findVoicings(query, limit = 6){
  const q = typeof query === 'string' ? parseWcaiQuery(query) : query;
  if(!q) return [];

  const seen = new Set();
  const out = [];
  const addCandidate = (frets, label, bonus = 0) => {
    const key = frets.join(',');
    if(seen.has(key)) return;
    const notes = shapeNotes(frets);
    if(!notes.length || notes[0].pc !== q.bass) return;
    const hitPcs = new Set(notes.map(n => n.pc));
    if(!q.req.every(pc => hitPcs.has(pc))) return;
    if(notes.some(n => !q.pcs.includes(n.pc))) return;
    const fing = suggestFingering(frets);
    if(fing && !fing.playable) return;
    seen.add(key);
    const pos = frets.filter(f => f > 0);
    const minF = pos.length ? Math.min(...pos) : 0;
    const autoLabel = label || (minF <= 1 && frets.includes(0) ? 'Open' : 'Fret ' + Math.max(1, minF));
    out.push({
      name: q.name,
      label: autoLabel,
      frets: frets.slice(),
      fingering: fing,
      score: voicingScore(frets, q, fing || { barre: null }) + bonus
    });
  };

  /* 1. Prefer Blink's curated presets when available. */
  const cKey = (getChord(q.name) || {}).id;
  if(cKey && CHORD_TAB_PRESETS[cKey] && q.bass === q.root){
    CHORD_TAB_PRESETS[cKey].forEach((p, idx) => addCandidate(p.frets, p.name, 45 - idx * 4));
  }

  /* 2. Search compact playable shapes across positions 0..10. */
  const pcSet = new Set(q.pcs);
  for(let win = 0; win <= 10; win++){
    const lo = win === 0 ? 1 : win;
    const hi = lo + 3;
    // valid fret options per string within this 4-fret window (+ open when win === 0)
    const opts = [];
    for(let s = 0; s < 6; s++){
      const o = [-1];
      if(win === 0 && pcSet.has(STANDARD_STRINGS[s].midi % 12)) o.push(0);
      for(let f = lo; f <= hi; f++){
        if(pcSet.has((STANDARD_STRINGS[s].midi + f) % 12)) o.push(f);
      }
      opts.push(o);
    }

    // Try bass on string 6 (idx 0), 5 (idx 1), or 4 (idx 2), contiguous upper strings
    for(let bassStr = 0; bassStr <= 2; bassStr++){
      const bassFrets = opts[bassStr].filter(f => f >= 0 && (STANDARD_STRINGS[bassStr].midi + f) % 12 === q.bass);
      for(const bf of bassFrets){
        const cur = [-1, -1, -1, -1, -1, -1];
        cur[bassStr] = bf;
        const fill = s => {
          if(s === 6){
            addCandidate(cur, null, 0);
            return;
          }
          // keep upper strings contiguous (or allow muting high strings for power/4-str shapes)
          for(const f of opts[s]){
            if(f < 0 && s < 4 && q.type !== POWER_TYPE) continue;   // avoid awkward middle-string gaps
            cur[s] = f;
            fill(s + 1);
          }
        };
        fill(bassStr + 1);
      }
    }
  }

  out.sort((a, b) => b.score - a.score);
  // keep distinct positions so the user sees varied shapes up the neck
  const picked = [];
  for(const v of out){
    if(picked.length >= limit) break;
    const pos = v.frets.filter(f => f > 0);
    const minF = pos.length ? Math.min(...pos) : 0;
    const samePos = picked.filter(p => {
      const pp = p.frets.filter(f => f > 0);
      return (pp.length ? Math.min(...pp) : 0) === minF;
    }).length;
    if(samePos >= 2 && out.length > limit) continue;
    picked.push(v);
  }
  return picked.map(({ name, label, frets, fingering }) => ({ name, label, frets, fingering }));
}

/* Map any WCAI shape to a chord ID that LTE's detector understands. */
export function lteChordIdFor(frets){
  const res = identifyChord(frets);
  if(res.kind !== 'chord' && res.kind !== 'power') return null;
  const baseName = res.name.split('/')[0].replace(/\s*\(.*/, '');
  const exact = parseChordName(baseName);
  if(exact) return { id: exact.id, exact: exact.id === res.name, label: res.name };
  // Fall back to major/minor triad of the detected root so custom frets still grade cleanly in LTE
  const m = /^([A-G][#b]?)(m?)/.exec(baseName);
  if(!m) return null;
  const fb = parseChordName(m[1] + (m[2] === 'm' && !/^maj/i.test(baseName.slice(m[1].length)) ? 'm' : ''));
  return fb ? { id: fb.id, exact: false, label: res.name } : null;
}
