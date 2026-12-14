/* What chord am I: naming chords from fret shapes.
   Run: node tests/wcai.test.js  */

const { identifyChord } = await import('../js/wcai.js');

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

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if(fail) process.exit(1);
