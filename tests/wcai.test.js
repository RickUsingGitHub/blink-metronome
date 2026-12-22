/* What chord am I: naming chords from fret shapes.
   Run: node tests/wcai.test.js  */

const { identifyChord, suggestFingering, findVoicings, parseWcaiQuery, lteChordIdFor } = await import('../js/wcai.js');

let pass = 0, fail = 0;
function check(label, ok, detail){
  ok ? pass++ : fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || !detail ? '' : '  — ' + detail));
}
/* 'x32010' → [-1,3,2,0,1,0] */
const shape = s => s.split('').map(ch => ch === 'x' ? -1 : parseInt(ch, 16));
function named(tab, want){
  const r = identifyChord(shape(tab));
  check(tab + ' is ' + want, r.name === want, 'got ' + r.name + ' (' + r.full + ')');
  return r;
}

console.log('\nOpen chords');
named('x32010', 'C');
named('x02210', 'Am');
named('320003', 'G');
named('xx0232', 'D');
named('022000', 'Em');
named('xx0231', 'Dm');
named('133211', 'F');
named('x24432', 'Bm');
named('x35543', 'Cm');

console.log('\nSevenths and colours');
named('020100', 'E7');
named('x32000', 'Cmaj7');
named('xx0211', 'Dm7');
named('022030', 'Em7');
named('x02010', 'Am7');
named('320000', 'G6');
named('x2323x', 'Bm7b5');
named('x32030', 'Cadd9');
named('x32330', 'C9');
named('x02230', 'Asus4');
named('xx0230', 'Dsus2');
named('x32110', 'Caug');

console.log('\nSlash chords and inversions');
let r = named('032010', 'C/E');
check('C/E is called a 1st inversion', /1st inversion/.test(r.full), r.full);
named('x02210'.replace(/^x/, '0'), 'Am/E');

console.log('\nPower chords, intervals, single notes');
named('022xxx', 'E5');
named('x355xx', 'C5');
r = identifyChord(shape('xxxx1x'));
check('one string is a single note', r.kind === 'note' && r.name === 'C', r.name);
r = identifyChord(shape('xxx00x'));                       // G and B
check('G under C is an inverted power chord, C5/G', identifyChord(shape('xxx01x')).name === 'C5/G');
check('two notes a 3rd apart are an interval', r.kind === 'interval', r.kind + ' ' + r.name);
r = identifyChord(shape('xxxxxx'));
check('nothing played is empty', r.kind === 'empty');

console.log('\nDegrees and alternatives');
r = identifyChord(shape('x32010'));
check('C shape degrees run R 3 5 R 3', r.notes.map(n => n.degree).join(' ') === 'R 3 5 R 3', r.notes.map(n => n.degree).join(' '));
r = identifyChord(shape('022030'));
check('Em7 also offers G6/E', r.alternatives.some(a => a.name === 'G6/E'), r.alternatives.map(a => a.name).join(', '));

console.log('\nSuggested fingering');
const fstr = tab => {
  const f = suggestFingering(shape(tab));
  return f ? f.fingers.map(x => x || '-').join('') : 'none';
};
check('C (x32010) -> -32-1-', fstr('x32010') === '-32-1-', fstr('x32010'));
check('Am (x02210) -> --231-', fstr('x02210') === '--231-', fstr('x02210'));
check('D (xx0232) -> ---132', fstr('xx0232') === '---132', fstr('xx0232'));
check('G (320003) -> 21---3', fstr('320003') === '21---3', fstr('320003'));
check('F barre (133211) -> 134211', fstr('133211') === '134211', fstr('133211'));
check('Fm barre (133111) -> 134111', fstr('133111') === '134111', fstr('133111'));
check('Bm barre (x24432) -> -13421', fstr('x24432') === '-13421', fstr('x24432'));
check('Dm7 mini-barre (xx0211) -> ---211', fstr('xx0211') === '---211', fstr('xx0211'));
check('C5 power (x355xx) -> -134--', fstr('x355xx') === '-134--', fstr('x355xx'));
check('B7 (x21202) -> -213-4', fstr('x21202') === '-213-4', fstr('x21202'));
check('empty shape has no fingering', suggestFingering(shape('xxxxxx')) === null);
check('impossible stretch flagged unplayable', suggestFingering([1, 9, -1, -1, -1, -1]).playable === false);
check('non-chord bass C/F# does not double-print (+F#)', identifyChord(shape('232010')).name === 'C/F#', identifyChord(shape('232010')).name);

console.log('\nReverse lookup (name -> voicings)');
const fSharpM7 = findVoicings('F#m7');
check('F#m7 returns playable voicings', fSharpM7.length >= 2 && fSharpM7.every(v => !v.fingering || v.fingering.playable), 'count=' + fSharpM7.length);
check('F#m7 first voicing identifies back as F#m7', identifyChord(fSharpM7[0].frets).name === 'F#m7', fSharpM7[0] && identifyChord(fSharpM7[0].frets).name);

const cadd9 = findVoicings('Cadd9');
check('Cadd9 returns playable voicing', cadd9.length >= 1 && identifyChord(cadd9[0].frets).name === 'Cadd9', cadd9[0] && identifyChord(cadd9[0].frets).name);

const cOverE = findVoicings('C/E');
check('C/E returns playable slash voicing', cOverE.length >= 1 && identifyChord(cOverE[0].frets).name === 'C/E', cOverE[0] && identifyChord(cOverE[0].frets).name);

const bm7b5 = findVoicings('Bm7b5');
check('Bm7b5 returns playable half-dim voicing', bm7b5.length >= 1 && identifyChord(bm7b5[0].frets).name === 'Bm7b5', bm7b5[0] && identifyChord(bm7b5[0].frets).name);

check('LTE mapping for C/E maps to C', lteChordIdFor(shape('032010')).id === 'C');
check('LTE mapping for Am7 is exact Am7', lteChordIdFor(shape('x02010')).id === 'Am7' && lteChordIdFor(shape('x02010')).exact === true);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if(fail) process.exit(1);
