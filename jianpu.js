// 简谱 (numbered notation) maths: key parsing, degree <-> pitch, duration
// glyphs, transposition, and technique zones. Pure functions only - no DOM,
// no storage - so it can be checked in Node.
//
// The core idea: 简谱 is RELATIVE. A number 1-7 is a scale degree against a
// key marking like "1=C". Notes are stored as degrees, never as absolute
// pitches, which is what makes transposition instant.

const Jianpu = (() => {
  const MAJOR = [0, 2, 4, 5, 7, 9, 11];            // semitones above the tonic for degrees 1-7
  const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

  // Reference octave convention, fixed and documented rather than guessed:
  // a bare number with no octave dots is the tonic's pitch class in C4-B4.
  const REFERENCE_OCTAVE_MIDI = 60; // C4

  // --- key markings -------------------------------------------------------

  // Accepts 1=C, 1=bE, 1=#F, 1=Eb, 1=F#, 1 = bB, full-width １＝Ｃ,
  // 1=降E, 1=升F, and minor-style markings like 6=A.
  // Chinese scores put the accidental before the letter, Western after;
  // both slots are accepted, but not both at once.
  const KEY_RE = /^\s*([1-7])\s*=\s*([b#])?\s*([A-G])\s*([b#])?\s*$/;

  function parseKeyMark(raw) {
    if (!raw) return null;
    const normalized = String(raw)
      .normalize('NFKC')          // full-width １＝Ｃ -> 1=C
      .replace(/[♭降]/g, 'b')
      .replace(/[♯升]/g, '#');
    const m = KEY_RE.exec(normalized);
    if (!m) return null;
    const [, degreeStr, accBefore, letter, accAfter] = m;
    if (accBefore && accAfter) return null; // ambiguous: accidental on both sides
    const accidental = accBefore || accAfter || '';
    const accSemis = accidental === '#' ? 1 : accidental === 'b' ? -1 : 0;
    const markDegree = parseInt(degreeStr, 10);

    // Where degree 1 lands, whatever degree the marking names. This one line
    // generalizes 1=C, 5=G and 6=A (relative minor) alike.
    const tonicPc = (((LETTER_PC[letter] + accSemis - MAJOR[markDegree - 1]) % 12) + 12) % 12;

    return { markDegree, letter, accidental, tonicPc, raw: String(raw).trim() };
  }

  function formatKeyMark(key) {
    if (!key) return '';
    return `${key.markDegree}=${key.accidental}${key.letter}`;
  }

  // --- pitch --------------------------------------------------------------

  function midiToHz(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function hzToMidi(hz) {
    return 69 + 12 * Math.log2(hz / 440);
  }

  function midiToName(midi, preferFlats) {
    const names = preferFlats ? FLAT_NAMES : SHARP_NAMES;
    const rounded = Math.round(midi);
    return names[((rounded % 12) + 12) % 12] + (Math.floor(rounded / 12) - 1);
  }

  function tonicMidi(key, octaveShift) {
    return REFERENCE_OCTAVE_MIDI + (key ? key.tonicPc : 0) + 12 * (octaveShift || 0);
  }

  // A note record is { deg, oct, acc } where deg 0 is a rest.
  function noteToMidi(note, key, octaveShift, transposeSemis) {
    if (!note || note.deg === 0) return null; // rests have no pitch
    return tonicMidi(key, octaveShift)
      + MAJOR[note.deg - 1]
      + (note.acc || 0)
      + 12 * (note.oct || 0)
      + (transposeSemis || 0);
  }

  // Inverse, for manual entry and for "what is this note in the new key".
  // Uses the spellings Mandopop lead sheets actually print.
  const CHROMATIC_SPELLING = {
    0: { deg: 1, acc: 0 }, 1: { deg: 1, acc: 1 }, 2: { deg: 2, acc: 0 },
    3: { deg: 3, acc: -1 }, 4: { deg: 3, acc: 0 }, 5: { deg: 4, acc: 0 },
    6: { deg: 4, acc: 1 }, 7: { deg: 5, acc: 0 }, 8: { deg: 5, acc: 1 },
    9: { deg: 6, acc: 0 }, 10: { deg: 7, acc: -1 }, 11: { deg: 7, acc: 0 },
  };

  function midiToNote(midi, key, octaveShift) {
    const rel = Math.round(midi) - tonicMidi(key, octaveShift);
    const oct = Math.floor(rel / 12);
    const semis = ((rel % 12) + 12) % 12;
    const spelling = CHROMATIC_SPELLING[semis];
    return { deg: spelling.deg, oct, acc: spelling.acc };
  }

  // --- transposition ------------------------------------------------------

  // Pick the representative in [-6, +5] so "1=C -> 1=A" reads as -3 (down a
  // minor third), not +9. Without this the melody jumps an octave the wrong
  // way, which is the opposite of what a singer asking to drop the key means.
  function normalizeSigned(semis) {
    let s = ((semis % 12) + 12) % 12;
    if (s > 5) s -= 12;
    return s;
  }

  function transposeSemis(keyWritten, keySounding) {
    if (!keyWritten || !keySounding) return 0;
    return normalizeSigned(keySounding.tonicPc - keyWritten.tonicPc);
  }

  // The key the music actually sounds in, given a semitone offset.
  function soundingKeyFromSemis(keyWritten, semis) {
    const pc = (((keyWritten.tonicPc + semis) % 12) + 12) % 12;
    const preferFlats = keyWritten.accidental === 'b';
    const name = (preferFlats ? FLAT_NAMES : SHARP_NAMES)[pc];
    const letter = name[0];
    const accidental = name.length > 1 ? name[1] : '';
    return { markDegree: 1, letter, accidental, tonicPc: pc, raw: `1=${accidental}${letter}` };
  }

  // --- technique zones ----------------------------------------------------

  // Chest below the primo passaggio, mixed between the two, head above the
  // secondo. Returns null when the profile hasn't got both passaggi set.
  function zoneOf(midi, profile) {
    if (midi == null || !profile) return null;
    const primo = profile.primoFrequency && hzToMidi(profile.primoFrequency);
    const secondo = profile.secondoFrequency && hzToMidi(profile.secondoFrequency);
    if (!primo || !secondo) return null;
    if (midi < primo) return 'chest';
    if (midi < secondo) return 'mixed';
    return 'head';
  }

  // Out-of-range is reported separately, not as a fourth zone: a note can be
  // both "head voice" and "above anything I can actually sing", and the
  // singer needs to see both facts.
  function rangeFlag(midi, profile) {
    if (midi == null || !profile) return null;
    if (profile.lowestFrequency && midi < hzToMidi(profile.lowestFrequency) - 0.5) return 'below';
    if (profile.highestFrequency && midi > hzToMidi(profile.highestFrequency) + 0.5) return 'above';
    return null;
  }

  // --- durations ----------------------------------------------------------

  // Stored only as `beats`; the printed symbols are derived here so the two
  // can never drift apart. A bare number is 1 beat, underlines halve it,
  // trailing dashes add a beat each, a dot adds half.
  const DURATIONS = [
    { beats: 0.25, underlines: 2, dashes: 0, dot: false },
    { beats: 0.375, underlines: 2, dashes: 0, dot: true },
    { beats: 0.5, underlines: 1, dashes: 0, dot: false },
    { beats: 0.75, underlines: 1, dashes: 0, dot: true },
    { beats: 1, underlines: 0, dashes: 0, dot: false },
    { beats: 1.5, underlines: 0, dashes: 0, dot: true },
    { beats: 2, underlines: 0, dashes: 1, dot: false },
    { beats: 3, underlines: 0, dashes: 2, dot: false },
    { beats: 4, underlines: 0, dashes: 3, dot: false },
  ];

  function durationParts(beats) {
    let best = DURATIONS[4];
    let bestDelta = Infinity;
    DURATIONS.forEach((d) => {
      const delta = Math.abs(d.beats - beats);
      if (delta < bestDelta) { bestDelta = delta; best = d; }
    });
    // Triplets and other oddities fall through as a plain number with no marks.
    return bestDelta < 0.01 ? best : { beats, underlines: 0, dashes: 0, dot: false };
  }

  // --- remapping spans when lyric text changes ----------------------------

  // Notes and annotations are anchored to character offsets within a line.
  // When the line's text is edited those offsets have to move with it, or
  // every note silently points at the wrong word. One function does it for
  // both, so the two can never drift apart.
  //
  // Works over code points, not UTF-16 units: Han characters above U+FFFF
  // are real in lyrics and would otherwise shift everything by one.

  function lcsPairs(a, b) {
    const n = a.length;
    const m = b.length;
    const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        table[i][j] = a[i] === b[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
      }
    }
    const pairs = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { pairs.push([i, j]); i++; j++; }
      else if (table[i + 1][j] >= table[i][j + 1]) i++;
      else j++;
    }
    return pairs;
  }

  // Per-character map: new index of each old character, or null if it was
  // deleted. Boundary logic lives in remapSpans, because a span's start and
  // end must anchor in OPPOSITE directions - anchoring both forwards makes
  // an end boundary swallow text inserted just after it.
  function buildIndexMap(oldText, newText) {
    const a = Array.from(oldText);
    const map = new Array(a.length).fill(null);
    lcsPairs(a, Array.from(newText)).forEach(([oi, ni]) => { map[oi] = ni; });
    return map;
  }

  // spans: objects carrying named start/end fields, e.g.
  // remapSpans(old, new, notes, 'cs', 'ce'). Returns new objects; sets
  // `lostAnchor` where every character the span covered was deleted.
  function remapSpans(oldText, newText, spans, startKey, endKey) {
    const oldChars = Array.from(oldText);
    const newChars = Array.from(newText);
    const map = buildIndexMap(oldText, newText);

    const toCp = (utf16Index) => Array.from(oldText.slice(0, utf16Index)).length;
    const fromCp = (cpIndex) => newChars.slice(0, cpIndex).join('').length;

    return spans.map((span) => {
      const startCp = Math.max(0, Math.min(oldChars.length, toCp(span[startKey])));
      const endCp = Math.max(startCp, Math.min(oldChars.length, toCp(span[endKey])));

      // Start anchors forward: the first surviving character at or after it.
      let newStart = null;
      for (let i = startCp; i < oldChars.length && newStart === null; i++) {
        if (map[i] !== null) newStart = map[i];
      }

      // End anchors backward: just past the last surviving character inside
      // the span, so inserted text beyond it is not absorbed.
      let newEnd = null;
      for (let i = endCp - 1; i >= startCp && newEnd === null; i--) {
        if (map[i] !== null) newEnd = map[i] + 1;
      }

      const lost = newEnd === null;
      if (newStart === null) newStart = lost ? newChars.length : newEnd;
      if (lost) newEnd = newStart;

      return {
        ...span,
        [startKey]: fromCp(Math.min(newStart, newEnd)),
        [endKey]: fromCp(Math.max(newStart, newEnd)),
        lostAnchor: lost && endCp > startCp,
      };
    });
  }

  return {
    MAJOR, SHARP_NAMES, FLAT_NAMES, REFERENCE_OCTAVE_MIDI, DURATIONS,
    buildIndexMap, remapSpans,
    parseKeyMark, formatKeyMark,
    midiToHz, hzToMidi, midiToName,
    tonicMidi, noteToMidi, midiToNote,
    normalizeSigned, transposeSemis, soundingKeyFromSemis,
    zoneOf, rangeFlag, durationParts,
  };
})();

if (typeof module !== 'undefined') module.exports = Jianpu;
