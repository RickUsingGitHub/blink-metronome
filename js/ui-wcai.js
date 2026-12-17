/* WCAI — What chord am I: tap a shape on a blank fretboard, get its name. */

import { state, save, clamp } from './store.js';
import { STANDARD_STRINGS, fretsToVoicing } from './chord.js';
import { identifyChord, suggestFingering } from './wcai.js';
import { playChordPreview } from './audio.js';
import { $, segment, segmentSet } from './ui.js';

const ROWS = 12;           // frets shown at once (one full octave)
const TOP_BASE = 11;       // highest first fret the window can start at (shows up to fret 22)
const MARKERS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21]);

function frets(){ return state.wcaiFrets; }

function setFrets(next){
  state.wcaiFrets = next;
  save();
  paint();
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
      setFrets(next);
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
        setFrets(next);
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
  segmentSet($('wcaiDotsSeg'), 'wcaidots', state.wcaiDots);
  paintBoard(res, fing);
}

function moveWindow(delta){
  state.wcaiBase = clamp(state.wcaiBase + delta, 1, TOP_BASE);
  save();
  paint();
}

export function initWcai(){
  $('wcaiClear').addEventListener('click', () => setFrets([-1, -1, -1, -1, -1, -1]));
  $('wcaiPlay').addEventListener('click', () => playChordPreview(fretsToVoicing(frets(), state.a4)));
  $('wcaiDown').addEventListener('click', () => moveWindow(-1));
  $('wcaiUp').addEventListener('click', () => moveWindow(1));
  segment($('wcaiDotsSeg'), 'wcaidots', v => {
    state.wcaiDots = v === 'degrees' ? 'degrees' : 'fingers';
    save();
    paint();
  });
  paint();
}
