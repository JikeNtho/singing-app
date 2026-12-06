// Imports a 简谱 written in jianpu.space's text notation.
//
// That site stores scores as text, not images, so a song from it needs no
// photograph, no vision model, no API key and no money: the notes are
// already written down. This reads that text.
//
// The grammar is ported from the site's own renderer (its javascripts/je.js,
// which is unminified), not guessed from examples. Two rules there are not
// what you would assume, and getting either wrong silently shifts every
// lyric in the song:
//
//   1. Lyrics are ONE flat list for the whole score, not per line. Every
//      "L:" line appends to it, and the list is then handed out in order to
//      the notes. A line whose lyrics run short simply borrows the start of
//      the next line's.
//   2. Only notes with a pitch of 1-7 take a lyric. Rests (0) and
//      continuation dashes are skipped.
//
// Output is the same shape ScoreOCR produces, so ScoreOCR.toSong and
// ScoreOCR.validate handle an imported song exactly as a scanned one.

const JianpuText = (() => {
  // --- the grammar, following je.js ---------------------------------------

  function parsePitch(ctx) {
    const start = ctx.i;
    let ch = ctx.text[ctx.i];
    let accidental = '';

    if (ch === '#') {
      ctx.i++;
      accidental = '#';
      if (ctx.text[ctx.i] === '#') { ctx.i++; accidental = '##'; }
    } else if (ch === 'n') {
      ctx.i++;
      accidental = 'n';
    } else if (ch === 'b') {
      ctx.i++;
      accidental = 'b';
      if (ctx.text[ctx.i] === 'b') { ctx.i++; accidental = 'bb'; }
    }

    const step = ctx.text[ctx.i];
    // '-' is a pitch here, not a duration: a line may OPEN with one, holding
    // the last note of the line before across the break.
    if (step === undefined || ((step > '7' || step < '0') && step !== '-')) {
      ctx.i = start;
      return null;
    }

    ch = ctx.text[++ctx.i];
    let octave = 0;
    if (ch === "'") {
      while (ch === "'") { octave++; ch = ctx.text[++ctx.i]; }
    } else if (ch === ',') {
      while (ch === ',') { octave--; ch = ctx.text[++ctx.i]; }
    }
    return { step, accidental, octave };
  }

  function parseDuration(ctx) {
    let mul = 1;
    let type = 0;          // beams: each level halves the note
    let ch = ctx.text[ctx.i];

    if (ch === '-') {
      while (ch === '-') { mul += 1; ch = ctx.text[++ctx.i]; }
    } else {
      while (ch === '=') { type += 2; ch = ctx.text[++ctx.i]; }
      if (ch === '_') { type += 1; ctx.i++; }
    }

    let dots = 0;
    if (ctx.text[ctx.i] === '.') {
      dots = 1;
      ctx.i++;
      if (ctx.text[ctx.i] === '.') { dots = 2; ctx.i++; }
    }
    return { type, dots, mul };
  }

  // A plain number is one beat; each beam halves it; each dash adds a beat;
  // a dot adds half of what came before it.
  function beatsOf(duration) {
    const base = duration.mul / Math.pow(2, duration.type);
    if (duration.dots === 1) return base * 1.5;
    if (duration.dots === 2) return base * 1.75;
    return base;
  }

  function parseBar(ctx) {
    if (ctx.text[ctx.i] !== '|') return null;
    const next = ctx.text[++ctx.i];
    if (next === '|' || next === ']') { ctx.i++; return { bar: '|' + next }; }
    return { bar: '|' };
  }

  function parseKey(ctx) {
    const match = /^\/key\(([A-Ga-g])([#b]?)([0-9]?)\)/.exec(ctx.text.slice(ctx.i));
    if (!match) return false;
    const letter = match[1].toUpperCase();
    const accidental = match[2];
    // The site's default octave is 3 for G, A and B, 4 otherwise.
    const octave = match[3] ? parseInt(match[3], 10) : (/[GAB]/.test(letter) ? 3 : 4);
    const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    let pc = PC[letter];
    if (accidental === '#') pc++;
    if (accidental === 'b') pc--;

    ctx.key = {
      letter,
      accidental,
      // Semitones from C4, the site's own measure.
      offset: pc + (octave - 4) * 12,
    };
    ctx.i += match[0].length;
    return true;
  }

  // One line of notes, in order, bar marks attached to the note they follow.
  function parseNoteLine(text, ctx) {
    const lineCtx = { text, i: 0 };
    const items = [];
    while (lineCtx.i < text.length) {
      const pitch = parsePitch(lineCtx);
      if (pitch) {
        items.push({ ...pitch, duration: parseDuration(lineCtx) });
        continue;
      }
      const bar = parseBar(lineCtx);
      if (bar) { items.push(bar); continue; }

      const keyCtx = { text, i: lineCtx.i, key: null };
      if (parseKey(keyCtx)) {
        ctx.key = keyCtx.key;
        lineCtx.i = keyCtx.i;
        continue;
      }
      lineCtx.i++;         // anything else is decoration; skip it
    }
    return items;
  }

  // The lyric tokenizer, also from je.js. '*' is a note with no syllable,
  // '_' holds the previous syllable over this note, a '-' joins onto the
  // syllable before it, and "..." is a quoted phrase sung on one note.
  const LYRIC_SPLIT = /(\s+|[-_*]|\p{sc=Han}[^-\s\p{sc=Han}_*]*|"(?:(?:[^"]|"")+)")/u;

  function parseLyrics(text, out) {
    const tokens = text.split(LYRIC_SPLIT);
    const words = [];
    tokens.forEach((token, index) => {
      if (token === undefined) return;
      if (index % 2 === 0) { words.push(token); return; }
      if (token === '*') { words.push('*'); return; }
      if (token === '_') { words.push('_'); return; }
      if (token === '-') {
        if (words.length) words[words.length - 1] += '-';
        return;
      }
      if (/^\s+$/.test(token)) return;
      if (token[0] === '"') { words.push(token.slice(1, -1).replace(/""/g, '"')); return; }
      words.push(token);
    });
    words.forEach((word) => {
      if (word === '*') out.push('');
      else if (word !== '') out.push(word);
    });
  }

  // --- text -> the shape ScoreOCR.toSong consumes --------------------------

  function parse(text) {
    const source = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    if (!/\S/.test(source)) throw new Error('empty-text');

    const ctx = { key: null };
    let bpm = 0;
    const lyrics = [];
    const noteLines = [];

    source.split('\n').forEach((line) => {
      if (line.startsWith('L:')) {
        parseLyrics(line.slice(2), lyrics);
        return;
      }
      if (line.startsWith('ｂｐｍ') || line.startsWith('bpm')) {
        const value = parseFloat(line.replace(/^(ｂｐｍ|bpm)/, '').normalize('NFKC'));
        if (value >= 20 && value <= 500) bpm = value;
        return;
      }
      const items = parseNoteLine(line, ctx);
      if (items.length) noteLines.push(items);
    });

    if (!noteLines.length) throw new Error('no-notes');

    // The flat hand-out: walk every note of the whole score in order, and
    // give a lyric only to a pitched one. This is the step that must match
    // je.js exactly, or every syllable after the first short line is wrong.
    let lyricCursor = 0;
    noteLines.forEach((items) => {
      items.forEach((item) => {
        if (item.bar) return;
        if (item.step >= '1' && item.step <= '7') {
          item.lyric = lyricCursor < lyrics.length ? lyrics[lyricCursor] : '';
          lyricCursor++;
        }
      });
    });

    // A bar can run across a line break, and the next line then OPENS with
    // a continuation dash belonging to the last note of the line before. So
    // the carry crosses systems; resetting it per line silently drops a beat
    // at every such break.
    const carry = { previous: null };
    const systems = noteLines.map((items) => buildSystem(items, carry));
    const key = ctx.key;

    return {
      notation: 'jianpu',
      page_number: 1,
      key_marking: key ? `1=${key.accidental}${key.letter}` : '1=C',
      time_signature: inferTimeSignature(systems),
      tempo_bpm: bpm,
      systems,
      // The site writes the tonic's own octave into the key, and it is often
      // below the reference octave this app assumes. Carried out so the song
      // sounds where it is written instead of an octave high.
      octave_shift: key ? octaveShiftFor(key) : 0,
      page_notes: 'Imported from jianpu.space text notation.',
      overall_confidence: 'high',
      lyricsUsed: lyricCursor,
      lyricsAvailable: lyrics.length,
    };
  }

  function octaveShiftFor(key) {
    const pc = ((key.offset % 12) + 12) % 12;
    return Math.round((key.offset - pc) / 12);
  }

  function buildSystem(items, carry) {
    let text = '';
    const events = [];
    // The last pitched event, for holds and ties. It starts as whatever the
    // previous system ended on, so a dash opening this line lengthens that
    // note instead of being lost.
    let previous = carry.previous;
    let ownPrevious = null;       // only this system's notes can take a lyric hold

    items.forEach((item) => {
      if (item.bar) {
        if (events.length) events[events.length - 1].bar_after = item.bar;
        return;
      }

      const beats = beatsOf(item.duration);

      // A continuation dash holds the previous note on - but its beats
      // belong to the measure IT sits in, which after a bar line or a line
      // break is the next one. Folding them into the previous note would
      // lengthen the measure that already closed and shorten this one, so
      // it becomes its own tied event instead: same pitch, no new syllable.
      if (item.step === '-') {
        if (!previous) return;        // a dash with nothing to hold
        previous.tie_to_next = true;
        const held = {
          degree: previous.degree,
          octave: previous.octave,
          accidental: previous.accidental,
          beats,
          tie_to_next: false,
          bar_after: '',
          lyric_index: -1,
          lyric_span: 0,
          confidence: 'high',
          held: true,
        };
        events.push(held);
        previous = held;
        return;
      }


      const event = {
        degree: item.step === '0' ? 0 : parseInt(item.step, 10),
        octave: item.octave,
        // The song model holds one semitone of alteration, so a double
        // sharp or flat cannot be written exactly. Take the nearest it can
        // hold rather than silently dropping to natural, and flag the note
        // so the difference surfaces in review instead of just sounding
        // wrong. (These are vanishingly rare in 简谱.)
        accidental: item.accidental.startsWith('#') ? '#'
          : item.accidental.startsWith('b') ? 'b' : '',
        beats,
        tie_to_next: false,
        bar_after: '',
        lyric_index: -1,
        lyric_span: 0,
        confidence: item.accidental.length > 1 ? 'low' : 'high',
      };

      if (event.degree === 0) {
        events.push(event);
        previous = null;          // a rest ends any hold
        ownPrevious = null;
        return;
      }

      const syllable = item.lyric == null ? '' : item.lyric;
      if (syllable === '_') {
        // Held over from the note before: same characters, no new text.
        // Only within this system - a lyric index points into THIS line's
        // text, so a hold cannot reach back into the previous one.
        if (ownPrevious) {
          event.lyric_index = ownPrevious.lyric_index;
          event.lyric_span = ownPrevious.lyric_span;
          ownPrevious.tie_to_next = true;
        }
      } else if (syllable !== '') {
        event.lyric_index = Array.from(text).length;
        event.lyric_span = Array.from(syllable).length;
        text += syllable;
      }

      events.push(event);
      previous = event;
      ownPrevious = event;
    });

    carry.previous = previous;
    return {
      lyrics: text,
      // Left empty on purpose: there is no converter here, and toSong
      // ignores a mismatched one. It only feeds lyrics-database matching,
      // which an imported score does not need - it brought its own words.
      lyrics_simplified: '',
      alignment_confidence: 'high',
      notes_to_reviewer: '',
      events,
    };
  }

  // The format carries no time signature, and validate() checks every bar's
  // beats against one. Rather than assume 4/4 and flag a waltz in every bar,
  // take the length most bars actually have.
  function inferTimeSignature(systems) {
    const counts = new Map();
    systems.forEach((system) => {
      let total = 0;
      system.events.forEach((event) => {
        total += event.beats;
        if (event.bar_after) {
          const rounded = Math.round(total * 4) / 4;
          counts.set(rounded, (counts.get(rounded) || 0) + 1);
          total = 0;
        }
      });
    });
    let best = 0;
    let bestCount = 0;
    counts.forEach((count, beats) => {
      if (count > bestCount || (count === bestCount && beats > best)) {
        best = beats;
        bestCount = count;
      }
    });
    const num = [2, 3, 4, 6].includes(best) ? best : 4;
    return `${num}/4`;
  }

  // Recognises the format well enough to tell a paste of it from a paste of
  // something else, before spending the user's time on a confusing failure.
  function looksLikeJianpuText(text) {
    const t = String(text || '');
    return /\/key\([A-Ga-g]/.test(t) || (/^L:/m.test(t) && /[1-7][_'|,-]/.test(t));
  }

  return { parse, looksLikeJianpuText, beatsOf, parseLyrics, octaveShiftFor };
})();

if (typeof module !== 'undefined') module.exports = JianpuText;
