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
  // Safari's wording. A phone reported only a generic failure because this
  // one was missing, so every browser's phrasing is pinned here.
  check('offline on Safari', OCR.describeError(new Error('Load failed')), 'ocrErrNetwork');
  check('offline on Firefox', OCR.describeError(new Error('NetworkError when attempting to fetch resource.')), 'ocrErrNetwork');
  check('connection dropped', OCR.describeError(new Error('The network connection was lost.')), 'ocrErrNetwork');
  check('request cancelled', OCR.describeError(new TypeError('cancelled')), 'ocrErrNetwork');
  check('sdk could not load', OCR.describeError(new Error('Importing a module script failed.')), 'ocrErrSdk');
  check('a real refusal is not a network error', OCR.describeError(new Error('refused')), null);
  check('unknown passes through', OCR.describeError(new Error('weird')), null);
}


// --- several pages become one song --------------------------------------
console.log('multi-page');
{
  const page = (lyrics, keyMark, degrees) => ({
    key_marking: keyMark,
    key_degree: keyMark ? 1 : 0,
    key_letter: keyMark ? keyMark.replace(/^1=[b#]?/, '') : '',
    key_accidental: keyMark && /1=b/.test(keyMark) ? 'b' : '',
    time_signature: '4/4',
    tempo_bpm: keyMark ? 88 : 0,
    page_notes: '',
    overall_confidence: 'high',
    systems: [{
      lyrics,
      alignment_confidence: 'high',
      notes_to_reviewer: '',
      events: degrees.map((d, i) => ev({
        degree: d,
        lyric_index: i,
        beats: i === degrees.length - 1 ? 4 - (degrees.length - 1) : 1,
        bar_after: i === degrees.length - 1 ? '|' : '',
      })),
    }],
  });

  const merged = OCR.mergePages([
    { data: page('一二三', '1=bE', [1, 2, 3]) },
    { data: page('四五六', '', [4, 5, 6]) },
    { data: page('七八九', '', [7, 1, 2]) },
  ], { title: '三页歌', artist: '某人' });

  check('all pages merged into one song', merged.lines.length, 3);
  check('line ids stay unique', new Set(merged.lines.map((l) => l.id)).size, 3);
  check('key comes from page 1', merged.keyWritten.tonicPc, 3);
  check('tempo comes from page 1', merged.tempo, 88);
  check('page count recorded', merged.source.pages, 3);
  check('raw kept per page', Array.isArray(merged.source.raw) && merged.source.raw.length, 3);
  check('page 3 lyrics present', merged.lines[2].text, '七八九');

  const noKeyFirst = OCR.mergePages([
    { data: page('一二三', '', [1, 2, 3]) },
    { data: page('四五六', '1=G', [4, 5, 6]) },
  ], {});
  check('later key adopted when page 1 had none',
    Jianpu.formatKeyMark(noKeyFirst.keyWritten), '1=G');
}

// --- carry-forward text -------------------------------------------------
console.log('carry-forward');
{
  const text = OCR.carryForwardFor({
    key_marking: '1=bE', time_signature: '4/4', tempo_bpm: 72,
    systems: [{ lyrics: '最后一行' }],
  }, 2);
  check('mentions the key', text.includes('1=bE'), true);
  check('mentions the last line', text.includes('最后一行'), true);
  check('names the page number', text.includes('page 2'), true);
  check('empty when there is nothing to carry', OCR.carryForwardFor({ systems: [] }, 2), '');
}

// --- a page the model could not read ------------------------------------
console.log('empty transcription');
{
  const song = OCR.toSong({
    key_marking: '', key_degree: 0, key_letter: '', key_accidental: '',
    time_signature: '', tempo_bpm: 0,
    page_notes: 'the photo is too blurred to read',
    overall_confidence: 'low',
    systems: [
      { lyrics: '我已經', alignment_confidence: 'low', notes_to_reviewer: 'could not read the numbers', events: [] },
      { lyrics: '', alignment_confidence: 'low', notes_to_reviewer: '', events: [] },
    ],
  }, {});
  check('lyrics survive even with no notes', song.lines[0].text, '我已經');
  check('no notes extracted', song.lines[0].notes.length, 0);
  check('page note kept', song.source.pageNotes.includes('blurred'), true);
  check('per-line note kept', song.lines[0].reviewNote, 'could not read the numbers');
  check('flagged for review', song.lines[0].needsReview, true);
  check('raw response retained for inspection', Boolean(song.source.raw), true);
}


// --- staff notation (五线谱) converted to degrees ------------------------
console.log('staff notation');
{
  // What the model should now return for a page of staff notation in G major
  // (one sharp): degrees against 1=G, with an F natural spelled as b7.
  const data = {
    notation: 'staff', page_number: 1,
    key_marking: '1=G', key_degree: 1, key_letter: 'G', key_accidental: '',
    time_signature: '4/4', tempo_bpm: 0, page_notes: 'chord symbols present',
    overall_confidence: 'medium',
    systems: [{
      lyrics: '天地也',
      alignment_confidence: 'medium',
      notes_to_reviewer: 'assumed 1=G from the one-sharp key signature',
      events: [
        ev({ degree: 1, lyric_index: 0 }),            // G
        ev({ degree: 2, lyric_index: 1 }),            // A
        ev({ degree: 7, accidental: 'b', lyric_index: 2, beats: 2, bar_after: '|' }), // F natural
      ],
    }],
  };
  const song = OCR.toSong(data, { title: '天真有邪' });
  const line = song.lines[0];
  const pitch = (n) => Jianpu.midiToName(Jianpu.noteToMidi(n, song.keyWritten, 0, 0));

  check('key signature became 1=G', Jianpu.formatKeyMark(song.keyWritten), '1=G');
  check('degree 1 in G is G4', pitch(line.notes[0]), 'G4');
  check('degree 2 in G is A4', pitch(line.notes[1]), 'A4');
  check('b7 in G is F natural', pitch(line.notes[2]), 'F5');
  check('notation recorded', data.notation, 'staff');
  check('assumed key noted for the reviewer',
    line.reviewNote.includes('1=G'), true);
  check('notes were produced, not skipped', line.notes.length, 3);
}

// --- pages arriving out of order ----------------------------------------
console.log('page ordering');
{
  const pg = (n, lyrics) => ({
    data: {
      notation: 'staff', page_number: n,
      key_marking: '1=G', key_degree: 1, key_letter: 'G', key_accidental: '',
      time_signature: '4/4', tempo_bpm: 0, page_notes: '', overall_confidence: 'high',
      systems: [{ lyrics, alignment_confidence: 'high', notes_to_reviewer: '',
        events: [ev({ degree: 1, lyric_index: 0, beats: 4, bar_after: '|' })] }],
    },
  });

  // Delivered 3, 1, 2 - the order the file picker actually gave.
  const merged = OCR.mergePages([pg(3, '第三页'), pg(1, '第一页'), pg(2, '第二页')], {});
  check('pages sorted by printed page number',
    merged.lines.map((l) => l.text), ['第一页', '第二页', '第三页']);
  check('reordering recorded', merged.source.reorderedByPageNumber, true);

  // With no page numbers, the given order is kept rather than guessed at.
  const unnumbered = OCR.mergePages([pg(0, 'A'), pg(0, 'B')], {});
  check('unnumbered pages keep their order',
    unnumbered.lines.map((l) => l.text), ['A', 'B']);
  check('no false claim of reordering', unnumbered.source.reorderedByPageNumber, false);
}


// --- the simplified form the scanner returns ----------------------------
console.log('simplified form');
{
  const base = {
    notation: 'staff', page_number: 1,
    key_marking: '1=G', key_degree: 1, key_letter: 'G', key_accidental: '',
    time_signature: '4/4', tempo_bpm: 0, page_notes: '', overall_confidence: 'high',
  };
  const sys = (lyrics, simplified) => ({
    lyrics, lyrics_simplified: simplified,
    alignment_confidence: 'high', notes_to_reviewer: '',
    events: Array.from(lyrics).map((_, i) => ev({
      lyric_index: i, beats: i === lyrics.length - 1 ? 4 - (lyrics.length - 1) : 1,
      bar_after: i === lyrics.length - 1 ? '|' : '',
    })),
  });

  const ok = OCR.toSong({ ...base, systems: [sys('我已經', '我已经')] }, {});
  check('printed text stays as scanned', ok.lines[0].text, '我已經');
  check('simplified kept for matching', ok.lines[0].textSimplified, '我已经');

  // A one-for-one conversion must keep the length; anything else is not
  // trustworthy as an index-aligned stream.
  const bad = OCR.toSong({ ...base, systems: [sys('我已經', '我已经不能用')] }, {});
  check('mismatched length discarded', bad.lines[0].textSimplified, '');

  const already = OCR.toSong({ ...base, systems: [sys('我已经', '我已经')] }, {});
  check('already-simplified passes through', already.lines[0].textSimplified, '我已经');
}

// --- which model reads the score -----------------------------------------
//
// The choice is the user's, so the default must not drift, and the one
// per-model difference that would break a scan is pinned: Claude Haiku 5.5
// has no server-side refusal fallback, and sending that parameter is an
// error.

{
  // The module keeps the choice in localStorage, which node does not have.
  const store = new Map();
  global.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };

  console.log('model choice');
  check('defaults to Opus', OCR.getModel(), 'claude-opus-5-5');
  check('three choices offered', OCR.MODELS.length, 3);
  check('choices are distinct', new Set(OCR.MODELS.map((m) => m.id)).size, 3);
  check('opus sends refusal fallbacks', OCR.modelSpec('claude-opus-5-5').fallbacks, true);
  check('sonnet sends refusal fallbacks', OCR.modelSpec('claude-sonnet-5-5').fallbacks, true);
  check('haiku does NOT send them', OCR.modelSpec('claude-haiku-5-5').fallbacks, false);

  OCR.setModel('claude-haiku-5-5');
  check('a choice sticks', OCR.getModel(), 'claude-haiku-5-5');
  OCR.setModel('claude-not-a-real-model');
  check('a bogus choice is ignored', OCR.getModel(), 'claude-haiku-5-5');
  OCR.setModel('claude-opus-5-5');
  check('back to Opus', OCR.getModel(), 'claude-opus-5-5');

  // Effort is the other half of a scan's cost, and most of its duration -
  // which on a phone decides whether a screen lock kills the request.
  check('defaults to medium', OCR.getEffort(), 'medium');
  check('three levels offered', OCR.EFFORTS, ['low', 'medium', 'high']);
  OCR.setEffort('high');
  check('a level sticks', OCR.getEffort(), 'high');
  OCR.setEffort('ludicrous');
  check('a bogus level is ignored', OCR.getEffort(), 'high');
  OCR.setEffort('medium');
  check('back to medium', OCR.getEffort(), 'medium');
}

// --- the numbers a model comparison is judged on -------------------------
//
// These decide which model the user picks, so they are pinned. The subtle
// one is `uncovered`: a lyric character no note points at. A model that
// quietly skips notes flags nothing else, so this is what catches it.

{
  console.log('comparison metrics');
  const song = {
    keyWritten: { raw: '1=G' },
    timeSig: { num: 4, den: 4 },
    lines: [
      {
        text: '我已经',
        needsReview: true,
        notes: [
          { cs: 0, ce: 1, conf: 'ok', warn: [] },
          { cs: 1, ce: 2, conf: 'low', warn: ['measure'] },
        ],
      },
      { text: '不能', needsReview: false, notes: [{ cs: 0, ce: 2, conf: 'ok', warn: ['range'] }] },
    ],
  };
  const m = OCR.measure(
    song,
    { notation: 'jianpu' },
    { input_tokens: 1000, output_tokens: 500 },
    { inPrice: 4, outPrice: 20 }
  );

  check('key carried through', m.key, '1=G');
  check('time signature', m.timeSig, '4/4');
  check('lines counted', m.lines, 2);
  check('notes counted', m.notes, 3);
  check('lyric characters counted', m.lyricChars, 5);
  check('a character with no note is caught', m.uncovered, 1);
  check('lines needing review', m.needsReview, 1);
  check('low-confidence notes', m.lowConf, 1);
  check('measures that do not add up', m.badMeasures, 1);
  check('notes out of range', m.outOfRange, 1);
  check('tokens in', m.inTokens, 1000);
  check('tokens out', m.outTokens, 500);
  check('cost in cents', Number(m.cents.toFixed(3)), 1.4);

  // Cached input still cost the request something, so it counts.
  const cached = OCR.measure(song, {}, { input_tokens: 10, cache_read_input_tokens: 990, output_tokens: 500 },
    { inPrice: 4, outPrice: 20 });
  check('cached input is counted too', cached.inTokens, 1000);

  // A model that skipped half the page: fewer notes, more uncovered.
  const lazy = {
    keyWritten: { raw: '1=G' }, timeSig: { num: 4, den: 4 },
    lines: [{ text: '我已经', needsReview: false, notes: [{ cs: 0, ce: 1, conf: 'ok', warn: [] }] }],
  };
  const lazyM = OCR.measure(lazy, {}, {}, { inPrice: 1, outPrice: 1 });
  check('skipping shows up as uncovered characters', lazyM.uncovered, 2);
  check('and it flags nothing else', lazyM.needsReview, 0);
}

// --- the prompt covers the hard page shapes ------------------------------
//
// A gap here is invisible: the model answers confidently and the cost is
// only discovered by comparing against the page. The piano case was exactly
// that -- the prompt said "the row of numbers is the melody", written for
// 简谱, and said nothing about which of a grand staff's two staves to read.

{
  console.log('prompt coverage');
  const P = OCR.SYSTEM_PROMPT;
  check('mentions a two-staff piano arrangement', /two staves joined by a brace/i.test(P), true);
  // A published 歌谱 often puts a separate labelled voice staff above the
  // piano pair - three staves, not two. The first version of this rule said
  // only "the upper staff", which is right there by luck rather than by
  // saying why, so the rule is now about which staff carries the lyrics.
  check('mentions a separate voice staff above a piano pair', /Three staves/.test(P), true);
  check('names what such a staff is labelled', /分谱/.test(P), true);
  check('the rule is the staff the lyrics sit under', /whose notes the lyric characters sit under/.test(P), true);
  check('says to take that staff only', /Transcribe ONLY that staff/.test(P), true);
  check('says plainly that only the sung line is wanted', /SUNG LINE ONLY/.test(P), true);
  check('says to ignore every other staff', /NOTHING from any other staff/.test(P), true);
  check('says to take the top notehead of a chord', /TOP notehead only/.test(P), true);
  check('says to keep a lyric-less system rather than drop it', /Do not drop it and do not renumber/.test(P), true);
  check('still covers plain staff notation', /one sharp = 1=G/.test(P), true);
  check('still covers 简谱 octave dots', /Dots ABOVE a number raise it an octave/.test(P), true);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
