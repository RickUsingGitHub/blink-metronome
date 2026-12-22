/* Tab / Riff Trainer tests: ASCII tab parsing, MusicXML parsing, bar loops,
   and single-note / chord matching. Run: node tests/tab.test.js */

const {
  BUILTIN_TABS, parseAsciiTab, parseMusicXml, parseTabInput,
  buildRunEvents, matchTabEvent
} = await import('../js/tab.js');

let pass = 0, fail = 0;
function check(label, ok, detail){
  ok ? pass++ : fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || !detail ? '' : '  — ' + detail));
}

console.log('\nBuilt-in tabs');
for(const b of BUILTIN_TABS){
  const t = parseTabInput(b.text, { title: b.name, bpm: b.bpm });
  check('built-in "' + b.name + '" parses cleanly', t && t.events.length >= 4 && t.bars >= 1, t && `bars=${t.bars} events=${t.events.length}`);
}

console.log('\nASCII tab parsing');
{
  const twoDigit = `
e|---10-12---|
B|-----------|
G|-----------|
D|-----------|
A|-----------|
E|-0---------|`;
  const t = parseAsciiTab(twoDigit);
  check('parses 2-digit frets (10, 12) without splitting', t && t.events.length === 3 && t.events[1].notes[0].fret === 10 && t.events[2].notes[0].fret === 12,
    t && t.events.map(e => e.notes[0].fret).join(','));
  check('open low E is MIDI 40 (E2)', t && t.events[0].notes[0].midi === 40 && t.events[0].notes[0].name === 'E2');
}

{
  const chordTab = parseAsciiTab(BUILTIN_TABS[3].text);
  check('open chord strums identifies C, G, Am, F',
    chordTab && chordTab.events[0].label === 'C' && chordTab.events[2].label === 'G' &&
    chordTab.events[4].label === 'Am' && chordTab.events[6].label === 'F',
    chordTab && [0,2,4,6].map(i => chordTab.events[i] && chordTab.events[i].label).join(','));
}

{
  const dropD = `
e|-----|
B|-----|
G|-----|
D|-----|
A|-----|
D|-0-2-|`;
  const t = parseAsciiTab(dropD);
  check('Drop D string label tunes string 6 to D2 (MIDI 38)', t && t.events[0].notes[0].midi === 38 && t.events[0].notes[0].name === 'D2',
    t && t.events[0].notes[0].name);
}

console.log('\nMusicXML parsing');
{
  const xml = `<?xml version="1.0"?>
<score-partwise>
  <work><work-title>Mini Riff</work-title></work>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <direction><sound tempo="110"/></direction>
      <note><pitch><step>A</step><octave>2</octave></pitch><duration>2</duration><notations><technical><string>6</string><fret>5</fret></technical></notations></note>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><notations><technical><string>6</string><fret>8</fret></technical></notations></note>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><notations><technical><string>5</string><fret>3</fret></technical></notations></note>
      <note><chord/><pitch><step>E</step><octave>3</octave></pitch><duration>4</duration><notations><technical><string>4</string><fret>2</fret></technical></notations></note>
      <note><chord/><pitch><step>G</step><octave>3</octave></pitch><duration>4</duration><notations><technical><string>3</string><fret>0</fret></technical></notations></note>
    </measure>
  </part>
</score-partwise>`;
  const t = parseTabInput(xml);
  check('MusicXML reads title and tempo', t && t.title === 'Mini Riff' && t.bpm === 110, t && `${t.title} ${t.bpm}`);
  check('MusicXML groups <chord/> into one chord event', t && t.events.length === 3 && t.events[2].isChord && t.events[2].label === 'C',
    t && `len=${t.events.length} last=${t.events[2] && t.events[2].label}`);
}

console.log('\nA-B Bar Loop & Slow-down');
{
  const t = parseAsciiTab(BUILTIN_TABS[3].text, { bpm: 100 });
  const run = buildRunEvents(t, { loopOn: true, loopStart: 2, loopEnd: 3, bpm: 100, speed: 50 });
  check('50% speed halves effective BPM to 50', run.effBpm === 50);
  check('loop bars 2-3 filters to bars 2 and 3 only', run.events.every(e => e.bar === 2 || e.bar === 3) && run.events.length === 4);
}

console.log('\nNote & Chord Matching');
{
  const t = parseAsciiTab(BUILTIN_TABS[0].text);
  const evA2 = t.events[0]; // string 6 fret 5 = A2 (110 Hz)
  const hit = matchTabEvent(evA2, { hz: 110.2, clarity: 0.9 });
  check('A2 matches 110.2 Hz', hit.hit === true, hit.feedback);

  const wrong = matchTabEvent(evA2, { hz: 116.54, clarity: 0.9 }); // Bb2, fret 6
  check('Bb2 reports wrong fret with direction hint', wrong.hit === false && wrong.wrong && /fret 6/.test(wrong.feedback), wrong.feedback);

  const cTab = parseAsciiTab(BUILTIN_TABS[3].text);
  const evC = cTab.events[0]; // C major: C(0), E(4), G(7)
  const ch = new Float32Array(12); ch[0] = 1; ch[4] = 0.8; ch[7] = 0.7;
  const cHit = matchTabEvent(evC, { chromaInfo: { chroma: ch, clarity: 0.8 } });
  check('C chord matches clean C-E-G chroma', cHit.hit === true, cHit.feedback);

  ch[4] = 0; // missing E
  const cMiss = matchTabEvent(evC, { chromaInfo: { chroma: ch, clarity: 0.8 } });
  check('C chord missing E fails and names missing E', cMiss.hit === false && /Missing E/.test(cMiss.feedback), cMiss.feedback);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if(fail) process.exit(1);
