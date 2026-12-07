// Imports MusicXML.
//
// This is the format every notation editor and every sheet-music scanner
// can write - MuseScore, Audiveris, Dolce, ScanScore, Finale, Sibelius. So
// one importer turns all of them into input paths for this app, instead of
// binding it to any single tool, and the conversion is arithmetic rather
// than recognition: nothing here can misread a note, because nothing here
// is reading an image.
//
// What is wanted out of a score is one sung line. A MusicXML file usually
// holds more than that - a piano part, inner voices, chords - so the same
// rule the scanning prompt uses applies here: the part the LYRICS are
// attached to is the voice. Everything else is accompaniment.
//
// Output is the shape ScoreOCR.toSong consumes, so an imported score is
// handled downstream exactly like a scanned or pasted one.

const MusicXml = (() => {
  // How many measures go on one line when the file does not say. Printed
  // scores mark their own system breaks; files exported for playback often
  // do not, and one line of forty measures is unreadable.
  const FALLBACK_MEASURES_PER_LINE = 4;

  const STEP_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

  // fifths -> the major key it names, spelled the way a 简谱 marking is.
  const FIFTHS = {
    '-7': 'bC', '-6': 'bG', '-5': 'bD', '-4': 'bA', '-3': 'bE', '-2': 'bB', '-1': 'F',
    0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: '#F', 7: '#C',
  };

  function isCompressed(bytes) {
    return bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  }

  // A .mxl is a zip holding the real file. Unpacked here rather than with a
  // library: one entry is needed, and the browser can already inflate.
  async function fromZip(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const decoder = new TextDecoder();
    let best = null;

    // Walk the local file headers. Good enough for the archives these tools
    // write, which are small and not spanned.
    let i = 0;
    while (i + 30 <= bytes.length && view.getUint32(i, true) === 0x04034b50) {
      const method = view.getUint16(i + 8, true);
      const compressed = view.getUint32(i + 18, true);
      const uncompressed = view.getUint32(i + 22, true);
      const nameLength = view.getUint16(i + 26, true);
      const extraLength = view.getUint16(i + 28, true);
      const name = decoder.decode(bytes.subarray(i + 30, i + 30 + nameLength));
      const dataAt = i + 30 + nameLength + extraLength;

      const usable = /\.(musicxml|xml)$/i.test(name) && !/^META-INF\//i.test(name);
      if (usable && (compressed > 0 || uncompressed > 0)) {
        const entry = { name, method, data: bytes.subarray(dataAt, dataAt + compressed) };
        // Prefer a .musicxml over a container's other xml, else the first.
        if (!best || /\.musicxml$/i.test(name)) best = best && /\.musicxml$/i.test(best.name) ? best : entry;
      }
      if (compressed === 0 && uncompressed === 0) break;   // streamed entry; sizes live in the trailer
      i = dataAt + compressed;
    }

    if (!best) throw new Error('mxl-no-score');
    if (best.method === 0) return decoder.decode(best.data);
    if (best.method !== 8) throw new Error('mxl-unsupported-compression');
    if (typeof DecompressionStream === 'undefined') throw new Error('mxl-cannot-decompress');

    const stream = new Blob([best.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).text();
  }

  async function textFrom(input) {
    if (typeof input === 'string') return input;
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(await input.arrayBuffer());
    if (isCompressed(bytes)) return fromZip(bytes);
    return new TextDecoder().decode(bytes);
  }

  // --- choosing what to read ----------------------------------------------

  // The part with lyrics is the voice. Where several have them, the one with
  // the most - a chorus part beats a cue line. Where none do, the first,
  // which at least gives the melody for a wordless score.
  function pickPart(score) {
    const parts = XmlLite.children(score, 'part');
    if (!parts.length) throw new Error('musicxml-no-parts');
    let best = parts[0];
    let bestCount = -1;
    parts.forEach((part) => {
      const count = XmlLite.descendants(part, 'lyric').length;
      if (count > bestCount) { best = part; bestCount = count; }
    });
    return { part: best, lyricCount: Math.max(0, bestCount) };
  }

  function partName(score, part) {
    const id = part.attrs['id'];
    const list = XmlLite.child(score, 'part-list');
    const entry = XmlLite.children(list, 'score-part').find((p) => p.attrs['id'] === id);
    return entry ? XmlLite.textOf(entry, 'part-name') : '';
  }

  // --- reading one part ----------------------------------------------------

  function syllableOf(note) {
    const lyrics = XmlLite.children(note, 'lyric');
    if (!lyrics.length) return null;
    // Verse 1 where numbered, else the first given - the same choice the
    // scanning prompt makes for stacked lyric rows.
    const chosen = lyrics.find((l) => (l.attrs['number'] || '1') === '1') || lyrics[0];
    const text = XmlLite.children(chosen, 'text').map((t) => t.text.trim()).join('');
    if (!text) return null;
    return { text, syllabic: XmlLite.textOf(chosen, 'syllabic') || 'single' };
  }

  function readPart(part) {
    const measures = XmlLite.children(part, 'measure');
    if (!measures.length) throw new Error('musicxml-no-measures');

    let divisions = 1;          // ticks per quarter note
    let fifths = 0;
    let beats = 4;
    let beatType = 4;
    let sawKey = false;
    let sawTime = false;
    // A song that modulates carries several <key> and <time> elements, and
    // the app's record holds one of each. It is the FIRST that belongs
    // there: it is the marking printed at the top of the page, and it is
    // right for the stretch of the song before any change. Letting the
    // running value fall through would label the whole song with whatever
    // the last few bars happen to say -- a real score that ends "转1=E调"
    // would come in labelled 1=E from its first note.
    //
    // Pitch is unaffected either way: notes are carried as MIDI and spelled
    // against the song key, so a passage in another key still sounds right,
    // just written with accidentals.
    let firstFifths = null;
    let firstTime = null;
    let keyChanges = 0;
    let timeChanges = 0;
    let voice = null;           // the first voice seen; the rest is accompaniment
    let staff = null;

    const out = [];             // { newSystem, events: [...] }
    let current = { newSystem: true, events: [] };
    out.push(current);

    measures.forEach((measure, index) => {
      // A print element can ask for a new system; honour it, except for the
      // very first measure, which is already one.
      const print = XmlLite.child(measure, 'print');
      if (print && print.attrs['new-system'] === 'yes' && index > 0) {
        current = { newSystem: true, events: [] };
        out.push(current);
      }

      const attributes = XmlLite.child(measure, 'attributes');
      if (attributes) {
        divisions = XmlLite.numberOf(attributes, 'divisions', divisions);
        const key = XmlLite.child(attributes, 'key');
        if (key) {
          fifths = XmlLite.numberOf(key, 'fifths', fifths);
          sawKey = true;
          if (firstFifths === null) firstFifths = fifths;
          else if (fifths !== firstFifths) keyChanges++;
        }
        const time = XmlLite.child(attributes, 'time');
        if (time) {
          beats = XmlLite.numberOf(time, 'beats', beats);
          beatType = XmlLite.numberOf(time, 'beat-type', beatType);
          sawTime = true;
          const sig = `${beats}/${beatType}`;
          if (firstTime === null) firstTime = sig;
          else if (sig !== firstTime) timeChanges++;
        }
      }

      let last = null;
      XmlLite.children(measure, 'note').forEach((note) => {
        // A grace note has no duration and would corrupt the beat sums.
        if (XmlLite.child(note, 'grace')) return;
        // A chord note sounds with the one before it: the melody is the
        // first of the stack, so the rest are dropped.
        if (XmlLite.child(note, 'chord')) return;

        const noteVoice = XmlLite.textOf(note, 'voice');
        const noteStaff = XmlLite.textOf(note, 'staff');
        if (voice === null && noteVoice) voice = noteVoice;
        if (staff === null && noteStaff) staff = noteStaff;
        if (noteVoice && voice && noteVoice !== voice) return;
        if (noteStaff && staff && noteStaff !== staff) return;

        const ticks = XmlLite.numberOf(note, 'duration', 0);
        if (!(ticks > 0)) return;
        // Beats are counted in the time signature's own unit, so a bar of
        // 6/8 sums to six rather than to three.
        const inBeats = (ticks / divisions) * (beatType / 4);

        const pitch = XmlLite.child(note, 'pitch');
        const rest = XmlLite.child(note, 'rest');

        if (rest || !pitch) {
          current.events.push({ rest: true, beats: inBeats });
          last = null;
          return;
        }

        const step = XmlLite.textOf(pitch, 'step').toUpperCase();
        const alter = XmlLite.numberOf(pitch, 'alter', 0);
        const octave = XmlLite.numberOf(pitch, 'octave', 4);
        if (!(step in STEP_PC)) return;
        const midi = (octave + 1) * 12 + STEP_PC[step] + alter;

        const tie = XmlLite.children(note, 'tie').some((t) => t.attrs['type'] === 'start');
        const event = { midi, beats: inBeats, tie, lyric: syllableOf(note) };

        // A note tied FROM the one before continues it, so it takes no new
        // syllable where the exporter repeated one -- but only then. Two
        // notes of the same pitch carrying DIFFERENT words are two words,
        // whatever the file says about a tie, and a scanner that reads a
        // slur or a pair of repeated notes as a tie would otherwise have
        // its second syllable silently swallowed. Seen on a real scan of
        // 修炼爱情, where 想-念 and 不-了 each sat on a tagged tie.
        const tiedFrom = XmlLite.children(note, 'tie').some((t) => t.attrs['type'] === 'stop');
        const sameWord = !event.lyric
          || (last && last.lyric && last.lyric.text === event.lyric.text);
        if (tiedFrom && last && sameWord) event.heldFrom = true;

        current.events.push(event);
        last = event;
      });

      const barline = XmlLite.children(measure, 'barline').find(
        (b) => XmlLite.child(b, 'repeat') || XmlLite.textOf(b, 'bar-style')
      );
      let mark = '|';
      if (barline) {
        const repeat = XmlLite.child(barline, 'repeat');
        const direction = repeat ? repeat.attrs['direction'] : '';
        if (direction === 'backward') mark = ':|';
        else if (direction === 'forward') mark = '|:';
        else if (XmlLite.textOf(barline, 'bar-style') === 'light-heavy') mark = '||';
      }
      if (current.events.length) {
        current.events[current.events.length - 1].bar = mark;
      }
    });

    return {
      lines: out.filter((line) => line.events.length),
      key: FIFTHS[String(firstFifths === null ? fifths : firstFifths)] || 'C',
      sawKey,
      timeSignature: firstTime || `${beats}/${beatType}`,
      sawTime,
      keyChanges,
      timeChanges,
      explicitSystems: out.some((line, i) => i > 0 && line.newSystem),
    };
  }

  // --- to the app's shape --------------------------------------------------

  function parse(xmlText, { title, artist } = {}) {
    const doc = XmlLite.parse(xmlText);
    const score = XmlLite.child(doc, 'score-partwise');
    if (!score) {
      if (XmlLite.child(doc, 'score-timewise')) throw new Error('musicxml-timewise');
      throw new Error('musicxml-not-a-score');
    }

    const { part, lyricCount } = pickPart(score);
    const read = readPart(part);

    const keyMark = `1=${read.key}`;
    const parsedKey = Jianpu.parseKeyMark(keyMark) || Jianpu.parseKeyMark('1=C');

    // Where the file marks no systems, group measures so a line is readable.
    const grouped = read.explicitSystems ? read.lines : regroup(read.lines);

    // The tonic's octave: every sung line should land near where it is
    // written, so the reference octave is chosen from the music's own range
    // rather than assumed.
    const pitched = [];
    grouped.forEach((line) => line.events.forEach((e) => { if (!e.rest) pitched.push(e.midi); }));
    const octaveShift = pitched.length ? shiftFor(pitched, parsedKey) : 0;

    const systems = grouped.map((line) => buildSystem(line, parsedKey, octaveShift));

    const work = XmlLite.child(score, 'work');
    const identification = XmlLite.child(score, 'identification');
    const composer = XmlLite.children(identification, 'creator')
      .find((c) => c.attrs['type'] === 'composer');

    return {
      notation: 'staff',
      page_number: 1,
      key_marking: keyMark,
      time_signature: read.timeSignature,
      tempo_bpm: 0,
      systems,
      octave_shift: octaveShift,
      page_notes: `Imported from MusicXML, part "${partName(score, part) || '?'}"`
        + (lyricCount ? '' : ' (no lyrics in the file)')
        + (read.keyChanges ? ` (the file changes key ${read.keyChanges}x; `
          + `${keyMark} is the opening marking)` : '')
        + (read.timeChanges ? ` (the file changes time signature ${read.timeChanges}x)` : ''),
      overall_confidence: 'high',
      suggestedTitle: title || XmlLite.textOf(work, 'work-title') || XmlLite.textOf(score, 'movement-title'),
      suggestedArtist: artist || (composer ? composer.text.trim() : ''),
      sawKey: read.sawKey,
      sawTime: read.sawTime,
      lyricCount,
    };
  }

  function regroup(lines) {
    const flat = [];
    lines.forEach((line) => flat.push(...line.events));
    const out = [];
    let current = { newSystem: true, events: [] };
    let bars = 0;
    flat.forEach((event) => {
      current.events.push(event);
      if (event.bar) {
        bars++;
        if (bars >= FALLBACK_MEASURES_PER_LINE) {
          out.push(current);
          current = { newSystem: true, events: [] };
          bars = 0;
        }
      }
    });
    if (current.events.length) out.push(current);
    return out;
  }

  // Picks the octave offset that puts the written music closest to where
  // this app's reference octave sits, so playback does not land a register
  // out from the page.
  function shiftFor(midis, key) {
    const middle = midis.slice().sort((a, b) => a - b)[Math.floor(midis.length / 2)];
    let best = 0;
    let bestDistance = Infinity;
    for (let shift = -3; shift <= 3; shift++) {
      const reference = Jianpu.noteToMidi({ deg: 1, oct: 0, acc: 0 }, key, shift, 0);
      const distance = Math.abs(middle - (reference + 5));   // aim mid-scale, not the tonic itself
      if (distance < bestDistance) { bestDistance = distance; best = shift; }
    }
    return best;
  }

  function buildSystem(line, key, octaveShift) {
    let text = '';
    const events = [];
    let previous = null;

    line.events.forEach((event) => {
      if (event.rest) {
        events.push(blank(0, event.beats, event.bar));
        previous = null;
        return;
      }

      const note = Jianpu.midiToNote(event.midi, key, octaveShift);
      const out = {
        degree: note.deg,
        octave: note.oct,
        accidental: note.acc > 0 ? '#' : note.acc < 0 ? 'b' : '',
        beats: event.beats,
        tie_to_next: Boolean(event.tie),
        bar_after: event.bar || '',
        lyric_index: -1,
        lyric_span: 0,
        confidence: 'high',
      };

      if (event.lyric && !event.heldFrom) {
        out.lyric_index = Array.from(text).length;
        out.lyric_span = Array.from(event.lyric.text).length;
        text += event.lyric.text;
      } else if (event.heldFrom && previous) {
        // Held on from the previous note: same characters, no new text.
        out.lyric_index = previous.lyric_index;
        out.lyric_span = previous.lyric_span;
        previous.tie_to_next = true;
      }

      events.push(out);
      previous = out;
    });

    return {
      lyrics: text,
      lyrics_simplified: '',
      alignment_confidence: 'high',
      notes_to_reviewer: '',
      events,
    };
  }

  function blank(degree, beats, bar) {
    return {
      degree, octave: 0, accidental: '', beats,
      tie_to_next: false, bar_after: bar || '',
      lyric_index: -1, lyric_span: 0, confidence: 'high',
    };
  }

  function looksLikeMusicXml(text) {
    const head = String(text || '').slice(0, 4000);
    return /<score-partwise|<score-timewise|-\/\/Recordare\/\/DTD MusicXML/.test(head);
  }

  async function parseFile(file, meta) {
    return parse(await textFrom(file), meta);
  }

  return { parse, parseFile, textFrom, looksLikeMusicXml, isCompressed, FIFTHS };
})();

if (typeof module !== 'undefined') module.exports = MusicXml;
