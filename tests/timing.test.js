/* Timing / pocket tracker and onset detector tests.
   Run: node tests/timing.test.js */

const { createTimingTracker, createOnsetDetector, formatOffsetMs } = await import('../js/timing.js');

let pass = 0, fail = 0;
function check(label, ok, detail){
  ok ? pass++ : fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || !detail ? '' : '  — ' + detail));
}

console.log('\nFormatting');
check('near zero formats as 0 ms', formatOffsetMs(-1) === '0 ms' && formatOffsetMs(2) === '0 ms');
check('early shows minus', formatOffsetMs(-14) === '-14 ms');
check('late shows plus', formatOffsetMs(22) === '+22 ms');

console.log('\nBeat offset & latency compensation');
{
  const tr = createTimingTracker({ latencyMs: 25, tightMs: 25, goodMs: 60 });
  tr.recordBeat({ t: 1.0, beat: 0, bar: 0, muted: false });
  tr.recordBeat({ t: 1.5, beat: 1, bar: 0, muted: false });
  tr.recordBeat({ t: 2.0, beat: 2, bar: 1, muted: true });

  const h1 = tr.recordHit(1.025);     // exactly on beat 1.0 after 25ms latency
  check('latency-compensated hit is 0 ms and tight', h1 && h1.deltaMs === 0 && h1.grade === 'tight', h1 && `${h1.deltaMs} ${h1.grade}`);

  const h2 = tr.recordHit(1.5 + 0.025 - 0.040);   // 40 ms early
  check('40ms early is -40 ms and good', h2 && h2.deltaMs === -40 && h2.grade === 'good', h2 && `${h2.deltaMs} ${h2.grade}`);

  const h3 = tr.recordHit(2.0 + 0.025 + 0.080);   // 80 ms late in muted bar
  check('80ms late in muted bar is late + muted', h3 && h3.deltaMs === 80 && h3.grade === 'late' && h3.muted === true, h3 && `${h3.deltaMs} ${h3.grade}`);

  const far = tr.recordHit(4.0);
  check('hit far from any beat is ignored', far === null);

  const st = tr.stats();
  check('tracks total hits and muted-bar drift separately',
    st.hits === 3 && st.mutedHits === 1 && st.mutedAvgMs === 80 && st.tightPct === 33,
    JSON.stringify(st));
}

console.log('\nCount-in beats ignored');
{
  const tr = createTimingTracker({ latencyMs: 0 });
  tr.recordBeat({ t: 1.0, beat: 0, bar: -1, countingIn: true });
  check('no beat recorded during count-in', tr.recordHit(1.0) === null);
}

console.log('\nOnset detector');
{
  const det = createOnsetDetector({ gate: 0.01, cooldownMs: 150 });
  check('silence does not trigger', det.step(0.002, 0) === false);
  check('sharp attack triggers', det.step(0.05, 100) === true);
  check('decay does not double-trigger', det.step(0.04, 140) === false && det.step(0.03, 280) === false);
  check('restrike after dip triggers after cooldown', det.step(0.015, 300) === false && det.step(0.06, 330) === true);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if(fail) process.exit(1);
