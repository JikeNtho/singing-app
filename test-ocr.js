// Checks the pure parts of score scanning: turning a model response into a
// song, and the validators that decide what needs human review. Does not
// call the API - that costs money and needs a key.
//
// Run with: node test-ocr.js

global.Jianpu = require('./jianpu.js');
global.SongDB = { generateId: () => 'x', newSong: (f) => ({ lines: [], annotations: [], ...f }) };
const OCR = require('./score-ocr.js');

let passed = 0;
let failed = 0;
function check(label, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) passed++;
  else { failed++; console.log(`  FAIL  ${label}\n        expected ${e}\n        actual   ${a}`); }
}

const ev = (o) => ({
  degree: 1, octave: 0, accidental: '', beats: 1, tie_to_next: false,
  lyric_index: 0, lyric_span: 1, bar_after: '', confidence: 'high', ...o,
});

// --- a clean page -------------------------------------------------------
console.log('conversion');
{
  const data = {
    key_marking: '1=bE', key_degree: 1, key_letter: 'E', key_accidental: 'b',
    time_signature: '4/4', tempo_bpm: 72, page_notes: '', overall_confidence: 'high',
    systems: [{
      lyrics: '一闪一闪',
      alignment_confidence: 'high',
      notes_to_reviewer: '',
      events: [
        ev({ degree: 1, lyric_index: 0 }),
        ev({ degree: 1, lyric_index: 1 }),
        ev({ degree: 5, lyric_index: 2 }),
        ev({ degree: 5, lyric_index: 3, beats: 2, bar_after: '|' }),
      ],
    }],
  };
  const song = OCR.toSong(data, { title: '小星星', artist: '示例' });
  check('key parsed from the marking', song.keyWritten.tonicPc, 3);     // Eb
  check('time signature parsed', song.timeSig, { num: 4, den: 4 });
  check('tempo carried over', song.tempo, 72);
  check('one line', song.lines.length, 1);
  check('four notes', song.lines[0].notes.length, 4);

  const line = song.lines[0];
  check('each note lands on its own character',
    line.notes.map((n) => line.text.slice(n.cs, n.ce)), ['一', '闪', '一', '闪']);
  check('degrees preserved', line.notes.map((n) => n.deg), [1, 1, 5, 5]);

  // 1 + 1 + 1 + 2 = 5 beats in a 4/4 measure, so the measure is flagged.
  check('short/long measure is flagged', line.notes.every((n) => n.warn.includes('measure')), true);
  check('line marked for review', line.needsReview, true);
}

// --- melisma and rests --------------------------------------------------
console.log('melisma and rests');
{
  const data = {
    key_marking: '1=C', key_degree: 1, key_letter: 'C', key_accidental: '',
    time_signature: '4/4', tempo_bpm: 0, page_notes: '', overall_confidence: 'high',
    systems: [{
      lyrics: '我你',
      alignment_confidence: 'high',
      notes_to_reviewer: '',
      events: [
        ev({ degree: 3, lyric_index: 0, beats: 0.5 }),   // two notes on 我
        ev({ degree: 5, lyric_index: 0, beats: 0.5 }),
        ev({ degree: 0, lyric_index: -1, lyric_span: 0, beats: 1 }), // rest
        ev({ degree: 1, lyric_index: 1, beats: 2, bar_after: '|' }),
      ],
    }],
  };
  const song = OCR.toSong(data, {});
  const line = song.lines[0];
  check('melisma: both notes share one character',
    [line.notes[0], line.notes[1]].map((n) => line.text.slice(n.cs, n.ce)), ['我', '我']);
  check('rest covers no character', line.text.slice(line.notes[2].cs, line.notes[2].ce), '');
  check('rest has no pitch', Jianpu.noteToMidi(line.notes[2], song.keyWritten, 0, 0), null);
  check('measure adds to 4, not flagged',
    line.notes.some((n) => n.warn.includes('measure')), false);
}

// --- uncertainty is carried through, not swallowed ----------------------
console.log('uncertainty');
{
  const data = {
    key_marking: '1=C', key_degree: 1, key_letter: 'C', key_accidental: '',
    time_signature: '4/4', tempo_bpm: 0,
    page_notes: 'D.S. al Coda at the end; chord symbols above the staff ignored',
    overall_confidence: 'medium',
    systems: [{
      lyrics: '一二三四',
      alignment_confidence: 'low',
      notes_to_reviewer: 'the third number is smudged',
      events: [
        ev({ lyric_index: 0 }),
        ev({ lyric_index: 1 }),
        ev({ lyric_index: 2, confidence: 'low' }),
        ev({ lyric_index: 3, bar_after: '|' }),
      ],
    }],
  };
  const song = OCR.toSong(data, {});
  check('page notes kept for the reviewer', song.source.pageNotes.includes('D.S.'), true);
  check('per-system note kept', song.lines[0].reviewNote, 'the third number is smudged');
  check('low-confidence note kept as low', song.lines[0].notes[2].conf, 'low');
  check('low alignment forces review', song.lines[0].needsReview, true);
}

// --- a character with no note at all ------------------------------------
console.log('coverage');
{
  const data = {
    key_marking: '1=C', key_degree: 1, key_letter: 'C', key_accidental: '',
    time_signature: '4/4', tempo_bpm: 0, page_notes: '', overall_confidence: 'high',
    systems: [{
      lyrics: '一二三四',
      alignment_confidence: 'high',
      notes_to_reviewer: '',
      events: [ev({ lyric_index: 0 }), ev({ lyric_index: 1 }), ev({ lyric_index: 2, beats: 2, bar_after: '|' })],
    }],
  };
  const song = OCR.toSong(data, {});
  check('uncovered character forces review', song.lines[0].needsReview, true);
}

// --- an implausible octave ----------------------------------------------
console.log('range sanity');
{
  const data = {
    key_marking: '1=C', key_degree: 1, key_letter: 'C', key_accidental: '',
    time_signature: '4/4', tempo_bpm: 0, page_notes: '', overall_confidence: 'high',
    systems: [{
      lyrics: '一',
      alignment_confidence: 'high',
      notes_to_reviewer: '',
      events: [ev({ degree: 1, octave: -2, lyric_index: 0, beats: 4, bar_after: '|' })],
    }],
  };
  const song = OCR.toSong(data, {});
  check('C2 is in range, not flagged', song.lines[0].notes[0].warn.includes('range'), false);
}

// --- error classification -----------------------------------------------
console.log('error messages');
{
  const e = (status, message) => Object.assign(new Error(message || ''), { status });
  check('bad key', OCR.describeError(e(401)), 'ocrErr401');
  check('rate limited', OCR.describeError(e(429)), 'ocrErr429');
  check('workspace required', OCR.describeError(e(400, 'anthropic-workspace-id required')), 'ocrErrWorkspace');
  check('bad image', OCR.describeError(e(400, 'image exceeds maximum size')), 'ocrErrImage');
  check('offline', OCR.describeError(new Error('Failed to fetch')), 'ocrErrNetwork');
  check('unknown passes through', OCR.describeError(new Error('weird')), null);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
