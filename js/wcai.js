/* What chord am I? Name a chord from where the fingers are.
   Pure: no DOM, so tests/wcai.test.js runs it under node.

   frets[] runs low E (index 0, string 6) to high E (index 5, string 1);
   -1 means the string is not played, 0 open, n the fret held. */

import { STANDARD_STRINGS } from './chord.js';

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
    const deg = c.t.d[c.t.iv.indexOf((bassPc - c.root + 12) % 12)];
    parts.push(inversion(deg, spell(bassPc)));
  }
  if(c.missing.length){
    parts.push('no ' + c.missing.map(i => c.t.d[c.t.iv.indexOf(i)]).join(' or ') +
      (c.missing.length === 1 && c.missing[0] === 7 ? ' (often left out)' : ''));
  }
  if(c.extras.length) parts.push('plus an extra ' + c.extras.map(spell).join(', '));
  return { name: c.extras.length ? name + ' (+' + c.extras.map(spell).join(',') + ')' : name, full: parts.join(' · ') };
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
  }
  return { fingers, barre, playable: true, note };
}
