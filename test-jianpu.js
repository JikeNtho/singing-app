// Checks for the 简谱 maths. Run with: node test-jianpu.js
// Pure functions, so this needs no browser and no dependencies.

const J = require('./jianpu.js');

let passed = 0;
let failed = 0;

function check(label, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed++;
  } else {
    failed++;
    console.log(`  FAIL  ${label}\n        expected ${e}\n        actual   ${a}`);
  }
}

function near(label, actual, expected, tolerance) {
  if (Math.abs(actual - expected) <= (tolerance || 0.05)) {
    passed++;
  } else {
    failed++;
    console.log(`  FAIL  ${label}\n        expected ~${expected}, actual ${actual}`);
  }
}

// --- key parsing --------------------------------------------------------
console.log('key markings');
check('1=C tonic', J.parseKeyMark('1=C').tonicPc, 0);
check('1=bE tonic (Eb)', J.parseKeyMark('1=bE').tonicPc, 3);
check('1=Eb, Western order', J.parseKeyMark('1=Eb').tonicPc, 3);
check('1=#F tonic', J.parseKeyMark('1=#F').tonicPc, 6);
check('1=降E same as 1=bE', J.parseKeyMark('1=降E').tonicPc, 3);
check('1=升F same as 1=#F', J.parseKeyMark('1=升F').tonicPc, 6);
check('full-width １＝Ｃ', J.parseKeyMark('１＝Ｃ').tonicPc, 0);
check('spaces tolerated', J.parseKeyMark(' 1 = bB ').tonicPc, 10);
check('5=G normalizes to C', J.parseKeyMark('5=G').tonicPc, 0);
check('6=A (relative minor) -> C', J.parseKeyMark('6=A').tonicPc, 0);
check('accidental on both sides rejected', J.parseKeyMark('1=bEb'), null);
check('garbage rejected', J.parseKeyMark('hello'), null);
check('empty rejected', J.parseKeyMark(''), null);

// --- degree to pitch ----------------------------------------------------
console.log('degree -> pitch');
const C = J.parseKeyMark('1=C');
const scale = [1, 2, 3, 4, 5, 6, 7].map((deg) => J.midiToName(J.noteToMidi({ deg }, C, 0, 0)));
check('1=C major scale', scale, ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4']);
near('1=C degree 6 is A4 = 440Hz', J.midiToHz(J.noteToMidi({ deg: 6 }, C, 0, 0)), 440);
check('rest has no pitch', J.noteToMidi({ deg: 0 }, C, 0, 0), null);
check('octave dot above', J.midiToName(J.noteToMidi({ deg: 1, oct: 1 }, C, 0, 0)), 'C5');
check('two dots below', J.midiToName(J.noteToMidi({ deg: 1, oct: -2 }, C, 0, 0)), 'C2');
check('sharp accidental', J.midiToName(J.noteToMidi({ deg: 4, acc: 1 }, C, 0, 0)), 'F#4');
check('flat accidental', J.midiToName(J.noteToMidi({ deg: 3, acc: -1 }, C, 0, 0), true), 'Eb4');

const Eb = J.parseKeyMark('1=bE');
check('1=bE degree 5 is Bb4', J.midiToName(J.noteToMidi({ deg: 5 }, Eb, 0, 0), true), 'Bb4');
check('octaveShift -1 drops a register', J.midiToName(J.noteToMidi({ deg: 1 }, C, -1, 0)), 'C3');

// --- inverse ------------------------------------------------------------
console.log('pitch -> degree (inverse)');
[1, 2, 3, 4, 5, 6, 7].forEach((deg) => {
  const midi = J.noteToMidi({ deg }, C, 0, 0);
  check(`round-trip degree ${deg}`, J.midiToNote(midi, C, 0), { deg, oct: 0, acc: 0 });
});
check('round-trip with octave dot', J.midiToNote(J.noteToMidi({ deg: 5, oct: 1 }, C, 0, 0), C, 0),
  { deg: 5, oct: 1, acc: 0 });
check('chromatic spelled as #4', J.midiToNote(J.noteToMidi({ deg: 4, acc: 1 }, C, 0, 0), C, 0),
  { deg: 4, oct: 0, acc: 1 });

// --- transposition ------------------------------------------------------
console.log('transposition');
check('C -> A is down 3, not up 9', J.transposeSemis(C, J.parseKeyMark('1=A')), -3);
check('C -> D is up 2', J.transposeSemis(C, J.parseKeyMark('1=D')), 2);
// A tritone is ambiguous; normalizeSigned's [-6,+5] window resolves it downward.
check('C -> F# resolves to -6', J.transposeSemis(C, J.parseKeyMark('1=#F')), -6);
check('C -> C is zero', J.transposeSemis(C, C), 0);
check('transposing down 3 moves G4 to E4',
  J.midiToName(J.noteToMidi({ deg: 5 }, C, 0, -3)), 'E4');
check('sounding key after -3 from C is A',
  J.formatKeyMark(J.soundingKeyFromSemis(C, -3)), '1=A');
// Chinese scores print the accidental before the letter (1=bE, not 1=Eb).
check('sounding key keeps flat spelling in flat keys',
  J.formatKeyMark(J.soundingKeyFromSemis(Eb, -2)), '1=bD');

// --- zones --------------------------------------------------------------
console.log('technique zones');
const baritone = {
  lowestFrequency: J.midiToHz(43),   // G2
  highestFrequency: J.midiToHz(67),  // G4
  primoFrequency: J.midiToHz(59),    // B3
  secondoFrequency: J.midiToHz(64),  // E4
};
const zoneAt = (name) => {
  const midi = { G3: 55, A3: 57, B3: 59, C4: 60, D4: 62, E4: 64, G4: 67 }[name];
  return J.zoneOf(midi, baritone);
};
check('G3 chest', zoneAt('G3'), 'chest');
check('A3 chest', zoneAt('A3'), 'chest');
check('B3 is the primo boundary -> mixed', zoneAt('B3'), 'mixed');
check('D4 mixed', zoneAt('D4'), 'mixed');
check('E4 is the secondo boundary -> head', zoneAt('E4'), 'head');
check('G4 head', zoneAt('G4'), 'head');
check('no passaggi -> no zone', J.zoneOf(60, { lowestFrequency: 100 }), null);

check('below range flagged', J.rangeFlag(40, baritone), 'below');
check('above range flagged', J.rangeFlag(72, baritone), 'above');
check('in range unflagged', J.rangeFlag(60, baritone), null);

// --- durations ----------------------------------------------------------
console.log('durations');
check('1 beat is a bare number', J.durationParts(1), { beats: 1, underlines: 0, dashes: 0, dot: false });
check('half beat is one underline', J.durationParts(0.5).underlines, 1);
check('quarter beat is two underlines', J.durationParts(0.25).underlines, 2);
check('1.5 beats is a dot', J.durationParts(1.5).dot, true);
check('3 beats is two dashes', J.durationParts(3).dashes, 2);
check('triplet falls through unmarked', J.durationParts(1 / 3).underlines, 0);


// --- span remapping when lyrics change ---------------------------------
console.log('span remapping');
{
  const notes = (text) => Array.from(text).map((_, i) => ({ cs: i, ce: i + 1, deg: 1 }));
  const chars = (text, spans) => spans.map((s) => text.slice(s.cs, s.ce)).join('|');

  // Inserting a character in the middle pushes later notes along.
  let before = '我已經不能';
  let after = '我已經真不能';
  let out = J.remapSpans(before, after, notes(before), 'cs', 'ce');
  check('insert shifts later anchors', chars(after, out), '我|已|經|不|能');

  // Deleting a character pulls them back.
  before = '我已經不能';
  after = '我已不能';
  out = J.remapSpans(before, after, notes(before), 'cs', 'ce');
  check('delete keeps surviving anchors', chars(after, out).replace(/\|+/g, '|'), '我|已|不|能');

  // Replacing the whole line leaves notes parked, not scrambled.
  out = J.remapSpans('我已經', '完全不同', notes('我已經'), 'cs', 'ce');
  check('full replacement stays in bounds',
    out.every((s) => s.cs >= 0 && s.ce <= '完全不同'.length), true);

  // Appending leaves every existing anchor untouched.
  before = '小星星';
  after = '小星星亮';
  out = J.remapSpans(before, after, notes(before), 'cs', 'ce');
  check('append leaves anchors put', chars(after, out), '小|星|星');

  // Annotations use different field names but the same function.
  const ann = [{ startChar: 1, endChar: 3 }];
  out = J.remapSpans('我已經不能', '我真已經不能', ann, 'startChar', 'endChar');
  check('annotation span follows its text',
    '我真已經不能'.slice(out[0].startChar, out[0].endChar), '已經');

  // A span whose characters are all deleted must be flagged, not silently
  // re-pointed at someone else's word - the editor uses this to ask.
  out = J.remapSpans('我已經不能', '我不能',
    [{ cs: 1, ce: 3 }, { cs: 3, ce: 4 }], 'cs', 'ce');
  check('deleted span is flagged', out[0].lostAnchor, true);
  check('surviving span is not flagged', out[1].lostAnchor, false);
  check('surviving span still points at the right word',
    '我不能'.slice(out[1].cs, out[1].ce), '不');
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
