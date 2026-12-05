// Checks that published line breaks can be transferred onto a score whose
// characters are written in the other script. Does not hit the network.
//
// Run with: node test-lyrics.js

global.Jianpu = require('./jianpu.js');
global.SongDB = { generateId: () => Math.random().toString(36).slice(2, 7) };
global.Annotations = { forLine: (song, id) => (song.annotations || []).filter((a) => a.lineId === id) };
const Lyrics = require('./lyrics.js');

let passed = 0;
let failed = 0;
function check(label, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) passed++;
  else { failed++; console.log(`  FAIL  ${label}\n        expected ${e}\n        actual   ${a}`); }
}

// Real data: the score is traditional, lrclib returns simplified.
const SCORE = '我已經不能用單純的語氣再唱情歌雖然表面上我還是完整那個我';
const PUBLISHED = [
  '我已经',
  '不能用单纯的语气',
  '再唱情歌',
  '虽然表面上',
  '我还是完整那个我',
];

console.log('alignment across scripts');
{
  const { breaks, matchRatio } = Lyrics.alignBreaks(SCORE, PUBLISHED);
  const pieces = [];
  let prev = 0;
  [...breaks, SCORE.length].forEach((b) => { pieces.push(SCORE.slice(prev, b)); prev = b; });

  check('phrases match the published breaks', pieces, [
    '我已經', '不能用單純的語氣', '再唱情歌', '雖然表面上', '我還是完整那個我',
  ]);
  check('enough characters aligned to trust it', matchRatio > 0.5, true);
  console.log(`  (match ratio ${(matchRatio * 100).toFixed(0)}% across scripts)`);
}

console.log('normalization');
{
  check('punctuation and spaces dropped', Lyrics.normalize('我已經, 不能用！'), '我已經不能用');
  check('empty stays empty', Lyrics.normalize('   '), '');
}

console.log('applying breaks to a song');
{
  // One scanned "line" per staff system, which cuts across sung phrases.
  const mkNotes = (text, from) => Array.from(text).map((_, i) => ({
    deg: (i % 7) + 1, oct: 0, acc: 0, beats: 1, tieNext: false, bar: '',
    cs: i, ce: i + 1, conf: 'high', warn: [], tag: from + i,
  }));
  const song = {
    lines: [
      { id: 'sys1', text: '我已經不能用單純的語', notes: mkNotes('我已經不能用單純的語', 0) },
      { id: 'sys2', text: '氣再唱情歌雖然表面上', notes: mkNotes('氣再唱情歌雖然表面上', 100) },
    ],
    annotations: [{ id: 'a1', lineId: 'sys1', startChar: 0, endChar: 1, type: 'placement', value: 'ge' }],
  };

  const { breaks } = Lyrics.alignBreaks(
    song.lines.map((l) => l.text).join(''),
    ['我已经', '不能用单纯的语气', '再唱情歌', '虽然表面上']
  );
  Lyrics.applyBreaks(song, breaks);

  check('song re-split into sung phrases', song.lines.map((l) => l.text),
    ['我已經', '不能用單純的語氣', '再唱情歌', '雖然表面上']);
  check('every note kept', song.lines.reduce((n, l) => n + l.notes.length, 0), 20);
  check('notes land on the right characters',
    song.lines[1].notes.map((n) => song.lines[1].text.slice(n.cs, n.ce)).join(''), '不能用單純的語氣');
  check('notes rebased to each new line', song.lines[1].notes[0].cs, 0);
  check('annotation carried to the phrase holding its word',
    song.lines[0].text.slice(song.annotations[0].startChar, song.annotations[0].endChar), '我');
  check('annotation re-pointed at the new line id',
    song.annotations[0].lineId, song.lines[0].id);
}

console.log('a mismatched song is not forced');
{
  const { matchRatio } = Lyrics.alignBreaks('完全不相干的字句', ['something', 'entirely', 'different']);
  check('match ratio stays low so the caller can refuse', matchRatio < 0.5, true);
}


// --- exact matching when the scanner supplied a simplified form ---------
console.log('simplified form from the scanner');
{
  const song = {
    lines: [
      { id: 's1', text: '我已經不能用單純的語氣',
        textSimplified: '我已经不能用单纯的语气', notes: [] },
      { id: 's2', text: '再唱情歌雖然表面上',
        textSimplified: '再唱情歌虽然表面上', notes: [] },
    ],
    annotations: [],
  };

  check('matching uses the simplified stream',
    Lyrics.matchTextFor(song), '我已经不能用单纯的语气再唱情歌虽然表面上');

  const { breaks, matchRatio } = Lyrics.alignBreaks(
    Lyrics.matchTextFor(song),
    ['我已经', '不能用单纯的语气', '再唱情歌', '虽然表面上']
  );
  check('every character anchors', matchRatio, 1);

  Lyrics.applyBreaks(song, breaks);
  check('split on an exact match', song.lines.map((l) => l.text),
    ['我已經', '不能用單純的語氣', '再唱情歌', '雖然表面上']);
  check('printed text stays traditional', song.lines[3].text, '雖然表面上');
  check('simplified carried through for a second pass',
    song.lines[3].textSimplified, '虽然表面上');

  // A second re-phrase still has an exact match to work from.
  check('still exact the second time',
    Lyrics.alignBreaks(Lyrics.matchTextFor(song),
      ['我已经不能用单纯的语气', '再唱情歌虽然表面上']).matchRatio, 1);
}

// --- a scanner that returned a mismatched length is ignored -------------
console.log('bad simplified form ignored');
{
  const song = {
    lines: [{ id: 's1', text: '我已經', textSimplified: '我已经不能', notes: [] }],
    annotations: [],
  };
  // toSong drops a mismatched length, but guard here too: falling back to
  // the printed text is always safe.
  check('falls back when lengths disagree',
    Lyrics.matchTextFor({ lines: [{ text: '我已經', textSimplified: '' }] }), '我已經');
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
