/* Shared state, persistence and a tiny event bus. */

export const VERSION = '2.0.0';
export const KOFI_URL = 'https://ko-fi.com/rickapps';
const KEY = 'blink.v1';

/* The tempo range, in one place: the HTML inputs carry the same numbers. */
export const BPM_MIN = 20;
export const BPM_MAX = 500;

/* ---------- event bus ---------- */
const handlers = new Map();
export const bus = {
  on(evt, fn){
    if(!handlers.has(evt)) handlers.set(evt, new Set());
    handlers.get(evt).add(fn);
    return () => handlers.get(evt).delete(fn);
  },
  emit(evt, data){
    const set = handlers.get(evt);
    if(!set) return;
    for(const fn of set){
      try{ fn(data); }catch(err){ console.error('[bus]', evt, err); }
    }
  }
};

/* ---------- splits ----------
   slots: where each note of the pattern falls inside one beat, as a fraction.
          slots[0] is always 0 — it is the beat boundary the scheduler counts on.
   rests: indices into slots that are written but not played, so patterns like
          swing (quaver, rest, quaver) and dotted rhythms keep their real grid. */
function even(n){ return Array.from({ length:n }, (_, i) => i / n); }
const TRIPLET = even(3), SIXTEENTH = even(4);

export const SUBS = [
  { id:'q',   name:'Quarter',                   slots:[0] },
  { id:'8',   name:'Two quavers',               slots:even(2) },
  { id:'8t',  name:'Triplet',                   slots:TRIPLET },
  { id:'sw',  name:'Swing — quaver, rest, quaver', slots:TRIPLET, rests:[1] },
  { id:'t12', name:'Triplet — first two',       slots:TRIPLET, rests:[2] },
  { id:'t23', name:'Triplet — rest, then two',  slots:TRIPLET, rests:[0] },
  { id:'16',  name:'Four semiquavers',          slots:SIXTEENTH },
  { id:'16a', name:'Quaver, two semiquavers',   slots:SIXTEENTH, rests:[1] },
  { id:'16b', name:'Two semiquavers, quaver',   slots:SIXTEENTH, rests:[3] },
  { id:'16r', name:'Semiquaver, quaver, semiquaver', slots:SIXTEENTH, rests:[2] },
  { id:'8d',  name:'Dotted quaver, semiquaver', slots:SIXTEENTH, rests:[1,2] },
  { id:'d8',  name:'Semiquaver, dotted quaver', slots:SIXTEENTH, rests:[2,3] },
  { id:'16o', name:'Rest, three semiquavers',   slots:SIXTEENTH, rests:[0] },
  { id:'5',   name:'Quintuplets',               slots:even(5) },
  { id:'6',   name:'Sextuplets',                slots:even(6) },
  { id:'7',   name:'Septuplets',                slots:even(7) }
];
export const subById = id => SUBS.find(s => s.id === id) || SUBS[0];

/* Splits divide one denominator unit, regardless of the BPM display setting.
   Compound metres still use the app's individual denominator pulses. */
const NOTE_NAMES = {
  1:'semibreve', 2:'minim', 4:'crotchet', 8:'quaver',
  16:'semiquaver', 32:'demisemiquaver', 64:'hemidemisemiquaver'
};
const UNIT_NAMES = {
  1:'Whole note (semibreve)', 2:'Half note (minim)',
  4:'Quarter note (crotchet)', 8:'Eighth note (quaver)',
  16:'Sixteenth note (semiquaver)'
};
export function subName(id, den){
  const sub = subById(id);
  const unit = UNIT_NAMES[den] ? Number(den) : 4;
  if(sub.id === 'q') return UNIT_NAMES[unit];
  if(sub.id === 'sw') return 'Swing — first and last of triplet';
  // Replace once: a quaver can become a semiquaver without being replaced again.
  return sub.name.replace(/semiquavers?|quavers?/gi, word => {
    const divisor = word.toLowerCase().startsWith('semi') ? 4 : 2;
    let name = NOTE_NAMES[unit * divisor] + (word.endsWith('s') ? 's' : '');
    if(word[0] === word[0].toUpperCase()) name = name[0].toUpperCase() + name.slice(1);
    return name;
  });
}

export const isRest = (sub, i) => !!(sub.rests && sub.rests.indexOf(i) >= 0);

export const SOUNDS = [
  { id:'woodblock', name:'Woodblock' },
  { id:'click',     name:'Click' },
  { id:'beep',      name:'Beep' },
  { id:'clave',     name:'Clave' },
  { id:'cowbell',   name:'Cowbell' },
  { id:'hihat',     name:'Hi-hat' },
  { id:'rim',       name:'Rimshot' },
  { id:'kick',      name:'Kick' },
  { id:'marimba',   name:'Marimba' },
  { id:'glass',     name:'Glass' },
  { id:'tick',      name:'Tick' }
];

/* Italian tempo markings, by lower bound. */
const MARKS = [
  [1,'Larghissimo'],[24,'Grave'],[40,'Largo'],[56,'Adagio'],[66,'Adagietto'],
  [76,'Andante'],[92,'Andante moderato'],[108,'Moderato'],[116,'Allegretto'],
  [120,'Allegro'],[156,'Vivace'],[172,'Presto'],[200,'Prestissimo']
];
export function tempoMark(bpm){
  let out = MARKS[0][1];
  for(const [lo, name] of MARKS){ if(bpm >= lo) out = name; }
  return out;
}

export const TUNINGS = [
  { id:'guitar',   name:'Guitar (standard)', notes:['E2','A2','D3','G3','B3','E4'] },
  { id:'guitar-d', name:'Guitar (drop D)',   notes:['D2','A2','D3','G3','B3','E4'] },
  { id:'guitar-h', name:'Guitar (half step down)', notes:['D#2','G#2','C#3','F#3','A#3','D#4'] },
  { id:'guitar-o', name:'Guitar (open G)',   notes:['D2','G2','D3','G3','B3','D4'] },
  { id:'bass',     name:'Bass (4-string)',   notes:['E1','A1','D2','G2'] },
  { id:'bass5',    name:'Bass (5-string)',   notes:['B0','E1','A1','D2','G2'] },
  { id:'ukulele',  name:'Ukulele',           notes:['G4','C4','E4','A4'] },
  { id:'violin',   name:'Violin',            notes:['G3','D4','A4','E5'] },
  { id:'cello',    name:'Cello',             notes:['C2','G2','D3','A3'] },
  { id:'mandolin', name:'Mandolin',          notes:['G3','D4','A4','E5'] },
  { id:'banjo',    name:'Banjo (open G)',    notes:['G4','D3','G3','B3','D4'] },
  { id:'chromatic',name:'Chromatic',         notes:[] }
];

/* Three sounding tones like the original — high, mid, low — then silent-but-
   flashing, then nothing at all. */
export const MODES = ['accent','on','soft','flash','off'];
export const MODE_LABEL = { accent:'High', on:'Mid', soft:'Low', flash:'Flash', off:'Rest' };

/* ---------- defaults ---------- */
function defaults(){
  return {
    bpm:120, num:4, den:4, sub:'q',
    pattern:['accent','on','on','on'],
    volumes:[100,100,100,100],
    soundOn:true, soundId:'woodblock', vol:85, vibrate:false,
    flashTarget:'screen', bright:85, hold:30,
    colAccent:'#ffc83d', colBeat:'#5fd0ff', subFlash:true,
    countIn:0,
    gapOn:false, gapPlay:2, gapMute:2, gapFlash:false,
    rampOn:false, rampBy:2, rampEvery:4, rampTo:160,
    theme:null, wake:true, quarterBpm:false,
    a4:440, tuning:'guitar', lvCal:0,
    lteMode:'target', lteDuration:60, ltePreset:'A-D',
    lteChords:['A','D'], lteFollowOrder:true, lteChangesOnly:false, lteSens:5,
    lteSyncMetro:false,
    lteShowDetails:false, lteTabShapes:{},
    lteHistory:[],
    lteBests:[],              // personal best per chord set, kept until removed
    lteSaved:[],              // chord sets you typed in, kept for next practice
    lteCheckMode:'strum', lteCheckOpen:true,   // the chord check panel
    lteStrict:3,              // grading strictness, 1 gentle … 5 pitch perfect (strictness.js)
    pocketLatency:25, pocketSens:5,            // silent-flash timing meter
    lists:[{ id:'L1', name:'My setlist', auto:false, bars:8, songs:[] }],
    listIdx:0, songIdx:null,
    wcaiFrets:[-1, -1, -1, -1, -1, -1], wcaiBase:1, wcaiDots:'fingers',   // What chord am I
    tabId:'pentatonic-am', tabMode:'wait', tabBpm:80, tabSpeed:100,
    tabLoopOn:false, tabLoopStart:1, tabLoopEnd:2, tabFlash:true, tabSaved:[],
    stats:{ day:today(), today:0 }
  };
}
export function today(){
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}
export function localTimestamp(){
  const d = new Date();
  return today() + 'T' + String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
}

export const state = defaults();

/* ---------- validation helpers ---------- */
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const int = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? clamp(n, lo, hi) : dflt;
};
const hex = (v, dflt) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) ? v : dflt;

export function fixPattern(){
  const p = state.pattern.slice(0, state.num);
  while(p.length < state.num) p.push('on');
  state.pattern = p.map(m => MODES.includes(m) ? m : 'on');
  if(state.num > 0 && state.pattern[0] === 'on' && state.pattern.every(m => m === 'on')) state.pattern[0] = 'accent';

  const v = (Array.isArray(state.volumes) ? state.volumes : []).slice(0, state.num);
  while(v.length < state.num) v.push(100);
  state.volumes = v.map(x => {
    const n = Math.round(Number(x));
    return Number.isFinite(n) ? clamp(n, 0, 150) : 100;
  });
}

/* Volume of one beat as a 0–1.5 multiplier. */
export function beatGain(i){
  const v = state.volumes[i];
  return (Number.isFinite(v) ? v : 100) / 100;
}

/* ---------- LTE personal bests ---------- */
/* One best per chord set; the order of the chords does not matter. The timer\n   length is not part of it, so changing the timer never hides your best. */
export function bestKey(mode, chords){
  return mode === 'guess' ? 'free play' : (chords || []).slice().sort().join(' ');
}
/* more chords wins; the same count is settled by accuracy */
export function isBetter(a, b){
  return a.count > b.count || (a.count === b.count && a.avgAcc > b.avgAcc);
}

/* ---------- persistence ---------- */
export function save(){
  try{ localStorage.setItem(KEY, JSON.stringify(state)); }
  catch(err){ /* private mode or full quota — the app still works, just forgets */ }
}

export function load(){
  let raw = null;
  try{ raw = localStorage.getItem(KEY); }catch(err){ return; }
  if(!raw) return;
  let o;
  try{ o = JSON.parse(raw); }catch(err){ return; }
  if(!o || typeof o !== 'object') return;

  state.bpm   = int(o.bpm, BPM_MIN, BPM_MAX, 120);
  state.num   = int(o.num, 1, 32, 4);
  state.den   = [1,2,4,8,16].includes(+o.den) ? +o.den : 4;
  state.sub   = SUBS.some(s => s.id === o.sub) ? o.sub : 'q';
  if(Array.isArray(o.pattern)) state.pattern = o.pattern.filter(m => MODES.includes(m));
  if(Array.isArray(o.volumes)) state.volumes = o.volumes.slice(0, 32);
  fixPattern();

  state.soundOn = o.soundOn !== false;
  state.soundId = SOUNDS.some(s => s.id === o.soundId) ? o.soundId : 'woodblock';
  state.vol     = int(o.vol, 0, 100, 85);
  state.vibrate = !!o.vibrate;

  state.flashTarget = ['screen','dial','off'].includes(o.flashTarget) ? o.flashTarget : 'screen';
  state.bright  = int(o.bright, 5, 100, 85);
  state.hold    = int(o.hold, 10, 60, 30);
  state.colAccent = hex(o.colAccent, '#ffc83d');
  state.colBeat   = hex(o.colBeat, '#5fd0ff');
  state.subFlash  = o.subFlash !== false;

  state.countIn = int(o.countIn, 0, 2, 0);
  state.gapOn   = !!o.gapOn;
  state.gapPlay = int(o.gapPlay, 1, 16, 2);
  state.gapMute = int(o.gapMute, 1, 16, 2);
  state.gapFlash= !!o.gapFlash;
  state.rampOn  = !!o.rampOn;
  state.rampBy  = int(o.rampBy, 1, 20, 2);
  state.rampEvery = int(o.rampEvery, 1, 32, 4);
  state.rampTo  = int(o.rampTo, BPM_MIN, BPM_MAX, 160);

  state.theme = ['dark','black','light'].includes(o.theme) ? o.theme : null;
  state.wake  = o.wake !== false;
  state.quarterBpm = !!o.quarterBpm;

  state.a4    = int(o.a4, 415, 465, 440);
  state.tuning= TUNINGS.some(t => t.id === o.tuning) ? o.tuning : 'guitar';
  state.lvCal = int(o.lvCal, -20, 40, 0);

  state.lteMode        = o.lteMode === 'guess' ? 'guess' : 'target';
  state.lteDuration    = int(o.lteDuration, 0, 600, 60);
  state.ltePreset      = typeof o.ltePreset === 'string' ? o.ltePreset.slice(0, 32) : 'A-D';
  state.lteChords      = Array.isArray(o.lteChords) && o.lteChords.length
                       ? o.lteChords.filter(x => typeof x === 'string').slice(0, 12)
                       : ['A', 'D'];
  state.lteFollowOrder = o.lteFollowOrder !== false;
  state.lteChangesOnly = !!o.lteChangesOnly;
  state.lteSens        = int(o.lteSens, 1, 10, 5);
  state.lteSyncMetro   = !!o.lteSyncMetro;
  state.lteShowDetails = !!o.lteShowDetails;
  state.lteCheckMode   = 'strum';      // the chord check is the whole strum only; it also reads a single plucked string
  state.lteCheckOpen   = o.lteCheckOpen !== false;
  state.lteStrict      = int(o.lteStrict, 1, 5, 3);
  state.pocketLatency  = int(o.pocketLatency, 0, 150, 25);
  state.pocketSens     = int(o.pocketSens, 1, 10, 5);
  state.wcaiFrets      = Array.isArray(o.wcaiFrets) && o.wcaiFrets.length === 6
                       ? o.wcaiFrets.map(f => int(f, -1, 22, -1))
                       : [-1, -1, -1, -1, -1, -1];
  state.wcaiBase       = int(o.wcaiBase, 1, 11, 1);
  state.wcaiDots       = o.wcaiDots === 'degrees' ? 'degrees' : 'fingers';
  state.tabId          = typeof o.tabId === 'string' && o.tabId ? o.tabId.slice(0, 40) : 'pentatonic-am';
  state.tabMode        = o.tabMode === 'play' ? 'play' : 'wait';
  state.tabBpm         = int(o.tabBpm, 20, 240, 80);
  state.tabSpeed       = [50, 75, 100].includes(+o.tabSpeed) ? +o.tabSpeed : 100;
  state.tabLoopOn      = !!o.tabLoopOn;
  state.tabLoopStart   = int(o.tabLoopStart, 1, 999, 1);
  state.tabLoopEnd     = int(o.tabLoopEnd, 1, 999, 2);
  state.tabFlash       = o.tabFlash !== false;
  state.tabSaved       = Array.isArray(o.tabSaved)
                       ? o.tabSaved
                           .filter(t => t && typeof t === 'object' && typeof t.text === 'string' && t.text.trim())
                           .slice(0, 20)
                           .map(t => ({
                             id: typeof t.id === 'string' && t.id ? t.id.slice(0, 24) : newId('tab'),
                             name: (typeof t.name === 'string' && t.name.trim() ? t.name.trim() : 'Untitled tab').slice(0, 60),
                             bpm: int(t.bpm, 20, 240, 80),
                             text: t.text.slice(0, 32000)
                           }))
                       : [];
  state.lteTabShapes   = {};
  if(o.lteTabShapes && typeof o.lteTabShapes === 'object'){
    for(const [k, v] of Object.entries(o.lteTabShapes)){
      if(typeof k === 'string' && Array.isArray(v) && v.length === 6){
        state.lteTabShapes[k.slice(0, 12)] = v.map(f => int(f, -1, 15, -1));
      }
    }
  }
  state.lteHistory     = Array.isArray(o.lteHistory)
                       ? o.lteHistory.slice(0, 20).filter(h => h && typeof h === 'object').map(h => ({
                           at: typeof h.at === 'string' ? h.at.slice(0, 32) : '',
                           mode: h.mode === 'guess' ? 'guess' : 'target',
                           duration: int(h.duration, 0, 600, 60),
                           count: int(h.count, 0, 9999, 0),
                           avgAcc: int(h.avgAcc, 0, 100, 0),
                           cleanCount: int(h.cleanCount, 0, 9999, 0),
                           strict: int(h.strict, 1, 5, 3),
                           chords: Array.isArray(h.chords) ? h.chords.filter(x => typeof x === 'string').slice(0, 12) : []
                         }))
                       : [];
  state.lteBests       = Array.isArray(o.lteBests)
                       ? o.lteBests.filter(h => h && typeof h === 'object' && typeof h.key === 'string').slice(0, 60).map(h => ({
                           key: h.key.slice(0, 160),
                           at: typeof h.at === 'string' ? h.at.slice(0, 32) : '',
                           mode: h.mode === 'guess' ? 'guess' : 'target',
                           duration: int(h.duration, 0, 600, 60),
                           count: int(h.count, 0, 9999, 0),
                           avgAcc: int(h.avgAcc, 0, 100, 0),
                           cleanCount: int(h.cleanCount, 0, 9999, 0),
                           strict: int(h.strict, 1, 5, 3),
                           chords: Array.isArray(h.chords) ? h.chords.filter(x => typeof x === 'string').slice(0, 12) : []
                         }))
                       : [];
  // bests saved by 1.9.0 were split by timer length: merge them into one per set
  {
    const merged = [];
    for(const b of state.lteBests){
      const key = bestKey(b.mode, b.chords);
      const cur = merged.find(x => x.key === key);
      if(!cur) merged.push({ ...b, key });
      else if(isBetter(b, cur)) Object.assign(cur, b, { key });
    }
    state.lteBests = merged;
  }
  // first load with bests: build them from the sessions already on record
  if(!Array.isArray(o.lteBests)){
    for(const h of state.lteHistory){
      const key = bestKey(h.mode, h.chords);
      const cur = state.lteBests.find(b => b.key === key);
      if(!cur) state.lteBests.push({ ...h, key });
      else if(isBetter(h, cur)) Object.assign(cur, h, { key });
    }
  }
  state.lteSaved       = Array.isArray(o.lteSaved)
                       ? o.lteSaved
                           .filter(s => s && typeof s === 'object' && Array.isArray(s.chords))
                           .map(s => ({
                             id: typeof s.id === 'string' && s.id ? s.id.slice(0, 16) : newId('my'),
                             chords: s.chords.filter(x => typeof x === 'string' && x)
                                             .map(x => x.slice(0, 12)).slice(0, 12)
                           }))
                           .filter(s => s.chords.length)
                           .slice(0, MAX_SAVED_SETS)
                       : [];
  // Before sets were kept, custom chords were simply replaced by the next ones.
  // The first time this version loads, keep whatever custom set was in use so
  // it is already in the list. Runs once: after that lteSaved is always stored.
  if(!Array.isArray(o.lteSaved) && state.ltePreset === 'custom' && state.lteChords.length){
    state.lteSaved = [{ id: newId('my'), chords: state.lteChords.slice() }];
  }

  if(Array.isArray(o.lists) && o.lists.length){
    state.lists = o.lists.map((l, i) => ({
      id: typeof l.id === 'string' ? l.id : 'L' + (i+1),
      name: typeof l.name === 'string' ? l.name.slice(0,60) : 'Setlist ' + (i+1),
      auto: !!l.auto,
      bars: int(l.bars, 1, 64, 8),
      songs: Array.isArray(l.songs) ? l.songs.map(cleanSong).filter(Boolean) : []
    }));
  }
  state.listIdx = int(o.listIdx, 0, state.lists.length - 1, 0);
  state.songIdx = (o.songIdx === null || o.songIdx === undefined) ? null
                : int(o.songIdx, 0, Math.max(0, currentList().songs.length - 1), null);

  const st = o.stats && typeof o.stats === 'object' ? o.stats : {};
  state.stats = {
    day: typeof st.day === 'string' ? st.day : today(),
    today: Math.max(0, Number(st.today) || 0)
  };
  if(state.stats.day !== today()){ state.stats.day = today(); state.stats.today = 0; }
}

function cleanSong(s){
  if(!s || typeof s !== 'object') return null;
  const num = int(s.num, 1, 32, 4);
  let pattern = Array.isArray(s.pattern) ? s.pattern.filter(m => MODES.includes(m)).slice(0, num) : [];
  while(pattern.length < num) pattern.push(pattern.length === 0 ? 'accent' : 'on');
  const volumes = (Array.isArray(s.volumes) ? s.volumes : []).slice(0, num)
    .map(x => { const n = Math.round(Number(x)); return Number.isFinite(n) ? clamp(n, 0, 150) : 100; });
  while(volumes.length < num) volumes.push(100);
  return {
    id: typeof s.id === 'string' ? s.id : 'S' + Math.random().toString(36).slice(2,9),
    name: typeof s.name === 'string' ? s.name.slice(0,80) : 'Untitled',
    bpm: int(s.bpm, BPM_MIN, BPM_MAX, 120),
    num, den: [1,2,4,8,16].includes(+s.den) ? +s.den : 4,
    sub: SUBS.some(x => x.id === s.sub) ? s.sub : 'q',
    soundId: SOUNDS.some(x => x.id === s.soundId) ? s.soundId : 'woodblock',
    pattern, volumes,
    notes: typeof s.notes === 'string' ? s.notes.slice(0,200) : ''
  };
}
export { cleanSong };

export function currentList(){
  if(!state.lists.length) state.lists.push({ id:'L1', name:'My setlist', auto:false, bars:8, songs:[] });
  state.listIdx = clamp(state.listIdx, 0, state.lists.length - 1);
  return state.lists[state.listIdx];
}

export function resetAll(){
  try{ localStorage.removeItem(KEY); }catch(err){}
  Object.assign(state, defaults());
}

export function newId(prefix){ return prefix + Math.random().toString(36).slice(2,9); }

/* ---------- saved LTE chord sets ----------
   Pure list functions, so they can be tested under node. A set is an ordered
   list of chord ids: order matters, because "follow order" drills them in
   sequence, so C G Am F and Am F C G are two different sets. */
export const MAX_SAVED_SETS = 30;

export function sameChords(a, b){
  return a.length === b.length && a.every((c, i) => c === b[i]);
}

/* Matches the built-in drills' naming: a pair swaps, a longer set runs on. */
export function chordSetLabel(chords){
  return chords.length === 2 ? chords[0] + ' ↔ ' + chords[1] : chords.join(' → ');
}

/* Put a set at the top of the list — adding it if it is new, moving it up if
   it is already there — and keep the list to MAX_SAVED_SETS, dropping the
   least recently used. */
export function rememberChordSet(list, chords, makeId){
  const found = list.find(s => sameChords(s.chords, chords));
  const set = found || { id: (makeId || (() => newId('my')))(), chords: chords.slice() };
  const next = [set].concat(list.filter(s => s !== set)).slice(0, MAX_SAVED_SETS);
  return { list: next, set, added: !found };
}

export function forgetChordSet(list, id){
  return list.filter(s => s.id !== id);
}

export function fmtTime(sec){
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec/3600), m = Math.floor((sec%3600)/60), s = sec%60;
  return h ? h + ':' + String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0')
           : m + ':' + String(s).padStart(2,'0');
}
