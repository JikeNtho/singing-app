// Checks the jianpu.space text importer against the grammar in that site's
// own renderer (je.js). The cases are written by hand rather than taken
// from a real song, so each rule is exercised on its own and no song's
// lyrics live in this repo.
//
// The two rules worth the most attention are the ones that are not what you
// would guess, and that silently shift every syllable in the song when
// wrong: lyrics are ONE flat list for the whole score rather than per line,
// and only notes pitched 1-7 take one.

const JT = require('./jianpu-text.js');

let passed = 0;
let failed = 0;
function check(label, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { passed++; } else {
    failed++;
    console.log(`  FAIL  ${label}\n        expected ${e}\n        actual   ${a}`);
  }
}
const beatsOf = (system) => system.events.map((e) => e.beats);
const degreesOf = (system) => system.events.map((e) => e.degree);

// --- the header ----------------------------------------------------------

console.log('key and tempo');
{
  const d = JT.parse('/key(Bb3)\nｂｐｍ85\n1|');
  check('flat key in Chinese order', d.key_marking, '1=bB');
  check('tempo read', d.tempo_bpm, 85);
  // Bb3 sits below this app's reference octave, so the song must be shifted
  // down or it plays back a register high.
  check('octave shift from an explicit octave', d.octave_shift, -1);

  check('sharp key', JT.parse('/key(F#4)\n1|').key_marking, '1=#F');
  check('plain C needs no shift', JT.parse('/key(C)\n1|').octave_shift, 0);
  // The site defaults G, A and B to octave 3 and everything else to 4.
  check('G defaults to octave 3', JT.parse('/key(G)\n1|').octave_shift, -1);
  check('D defaults to octave 4', JT.parse('/key(D)\n1|').octave_shift, 0);
  check('no key at all falls back', JT.parse('1|').key_marking, '1=C');
  check('an absurd tempo is ignored', JT.parse('ｂｐｍ9000\n1|').tempo_bpm, 0);
}

// --- pitch ---------------------------------------------------------------

console.log('pitch');
{
  const d = JT.parse("/key(C)\n1 2 3 4 5 6 7 0|");
  check('degrees', degreesOf(d.systems[0]), [1, 2, 3, 4, 5, 6, 7, 0]);

  const o = JT.parse("/key(C)\n1 1' 1'' 1, 1,,|");
  check('octave marks stack', o.systems[0].events.map((e) => e.octave), [0, 1, 2, -1, -2]);

  const a = JT.parse('/key(C)\n#1 b2 n3 ##4 bb5 6|');
  check('accidentals', a.systems[0].events.map((e) => e.accidental), ['#', 'b', '', '#', 'b', '']);
}

// --- duration ------------------------------------------------------------

console.log('duration');
{
  const d = JT.parse('/key(C)\n1 1_ 1= 1=_ 1. 1.. 1- 1---|');
  check('beam and dash and dot',
    beatsOf(d.systems[0]),
    [1, 0.5, 0.25, 0.125, 1.5, 1.75, 2, 4]);
  check('a beamed note can be dotted too', beatsOf(JT.parse('/key(C)\n1_.|').systems[0]), [0.75]);
}

// --- bars ----------------------------------------------------------------

console.log('bars');
{
  const d = JT.parse('/key(C)\n1|2||3|]');
  check('bar marks land on the note they follow',
    d.systems[0].events.map((e) => e.bar_after), ['|', '||', '|]']);
}

// --- the flat lyric hand-out --------------------------------------------

console.log('lyrics');
{
  // Three notes, two syllables. The third note must take the FIRST syllable
  // of the next line, not be left empty: the list is one queue for the whole
  // score. Getting this wrong shifts everything after it.
  const d = JT.parse('/key(C)\n1 2 3|\nL:你好\n4 5|\nL:世界朋');
  check('first line takes what it needs', d.systems[0].lyrics, '你好世');
  check('and the next line starts where that left off', d.systems[1].lyrics, '界朋');

  const r = JT.parse('/key(C)\n1 0 2|\nL:你好');
  check('a rest takes no syllable', r.systems[0].lyrics, '你好');
  check('and is still a rest', degreesOf(r.systems[0]), [1, 0, 2]);
  check('the syllables land on the pitched notes',
    r.systems[0].events.map((e) => e.lyric_index), [0, -1, 1]);

  const star = JT.parse('/key(C)\n1 2 3|\nL:*你*');
  check('a star is a note with no syllable', star.systems[0].lyrics, '你');
  check('and it claims no characters',
    star.systems[0].events.map((e) => e.lyric_index), [-1, 0, -1]);

  const hold = JT.parse('/key(C)\n1 2 3|\nL:你_好');
  check('an underscore holds the syllable before it', hold.systems[0].lyrics, '你好');
  check('the held note points at the same character',
    hold.systems[0].events.map((e) => [e.lyric_index, e.lyric_span]), [[0, 1], [0, 1], [1, 1]]);
  check('and the first note is tied into it',
    hold.systems[0].events.map((e) => e.tie_to_next), [true, false, false]);

  // A dash in a lyric line becomes a slot of its OWN rather than joining
  // the syllable before it. je.js means to append it, but its tokenizer
  // emits an empty string between tokens and the dash lands on that - so
  // the site renders 你 / - / 好 under three notes. Reproduced deliberately:
  // matching what the reader actually sees beats the tidier reading.
  const dash = JT.parse('/key(C)\n1 2 3|\nL:你- 好');
  check('a dash takes a note of its own', dash.systems[0].lyrics, '你-好');
  check('one character each',
    dash.systems[0].events.map((e) => [e.lyric_index, e.lyric_span]), [[0, 1], [1, 1], [2, 1]]);

  const quoted = JT.parse('/key(C)\n1 2|\nL:"(前奏)"好');
  check('a quoted phrase sits on one note', quoted.systems[0].lyrics, '(前奏)好');
  check('and claims all of its characters',
    quoted.systems[0].events.map((e) => [e.lyric_index, e.lyric_span]), [[0, 4], [4, 1]]);

  check('every syllable was used', JT.parse('/key(C)\n1 2|\nL:你好').lyricsUsed, 2);
}

// --- the continuation dash ----------------------------------------------

console.log('continuation dashes');
{
  // The dash holds the note on, but its beats belong to the measure it sits
  // in. After a bar line that is the NEXT measure, so folding it into the
  // previous note would lengthen a measure that has already closed.
  const d = JT.parse('/key(C)\n1 1 1 1|--1 1|');
  check('both measures add up', (() => {
    const beats = [];
    let total = 0;
    d.systems[0].events.forEach((e) => {
      total += e.beats;
      if (e.bar_after) { beats.push(total); total = 0; }
    });
    return beats;
  })(), [4, 4]);
  check('the held note keeps the pitch it holds',
    d.systems[0].events.map((e) => e.degree), [1, 1, 1, 1, 1, 1, 1]);
  check('and takes no syllable of its own',
    d.systems[0].events[4].lyric_index, -1);

  // A line may OPEN with a dash, holding the last note of the line before.
  const across = JT.parse('/key(C)\n1 1 1 5|\nL:一二三四\n-0 1 1|\nL:五六');
  check('a dash opening a line holds the previous line\'s note',
    across.systems[1].events[0].degree, 5);
  check('the previous note is marked as tied',
    across.systems[0].events[3].tie_to_next, true);
  check('the second line starts at four beats', (() => {
    let total = 0;
    across.systems[1].events.forEach((e) => { if (!e.bar_after) total += e.beats; else total += e.beats; });
    return total;
  })(), 4);
  check('the held note takes no syllable, so the words do not shift',
    across.systems[1].lyrics, '五六');
}

// --- time signature ------------------------------------------------------

console.log('time signature');
{
  // The format carries none, and validate() checks every bar against one,
  // so it is taken from the length most bars actually have.
  check('four-four', JT.parse('/key(C)\n1 1 1 1|1 1 1 1|1 1 1|').time_signature, '4/4');
  check('three-four', JT.parse('/key(C)\n1 1 1|1 1 1|1 1 1 1|').time_signature, '3/4');
  check('something odd falls back to four', JT.parse('/key(C)\n1 1 1 1 1|').time_signature, '4/4');
}

// --- refusing what it cannot read ---------------------------------------

console.log('bad input');
{
  let threw = '';
  try { JT.parse('   '); } catch (err) { threw = err.message; }
  check('empty text is refused', threw, 'empty-text');

  threw = '';
  try { JT.parse('just some prose with no notes at all'); } catch (err) { threw = err.message; }
  check('prose with no notes is refused', threw, 'no-notes');

  check('recognises the format', JT.looksLikeJianpuText('/key(Bb3)\nｂｐｍ85\n1_2_|'), true);
  check('and does not claim prose', JT.looksLikeJianpuText('亲爱的你躲在哪里发呆'), false);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
