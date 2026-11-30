// Turns a photo of a 简谱 into a structured score, using Claude's vision
// API directly from the browser.
//
// This is the first step of two. A human reviews the result in the editor
// afterwards, so honest uncertainty from the model is more useful than a
// confident guess - the prompt and schema are built around that.

const ScoreOCR = (() => {
  // Pinned exactly: with no build step there is nothing to catch a breaking
  // change, and the SDK is only downloaded when a scan actually happens.
  const SDK_URL = 'https://esm.sh/@anthropic-ai/sdk@1.14.0';
  const MODEL = 'claude-opus-5-5';
  const KEY_STORAGE = 'singingAssistant.apiKey';

  // Claude Opus 5.5's high-resolution tier tops out here; anything larger is
  // downscaled server-side anyway, so sending more just costs upload time.
  const MAX_EDGE = 2576;

  // --- the key -------------------------------------------------------------

  function getKey() {
    try { return localStorage.getItem(KEY_STORAGE) || ''; } catch (err) { return ''; }
  }
  function setKey(value) {
    try { localStorage.setItem(KEY_STORAGE, value.trim()); } catch (err) { /* ignore */ }
  }
  function clearKey() {
    try { localStorage.removeItem(KEY_STORAGE); } catch (err) { /* ignore */ }
  }
  function hasKey() { return Boolean(getKey()); }

  // --- image preparation ---------------------------------------------------

  // Downscale on a canvas before upload. Never upscale: a small photo stays
  // small, and the caller warns rather than pretending resolution exists.
  function prepareImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
        resolve({
          base64: dataUrl.split(',')[1],
          mediaType: 'image/jpeg',
          width: w,
          height: h,
          wasSmall: Math.max(img.width, img.height) < 1200,
        });
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image-decode-failed')); };
      img.src = url;
    });
  }

  // --- extraction schema ---------------------------------------------------

  // Structured outputs restrict the schema language: no minimum/maximum, no
  // oneOf, no null. Ranges become enums and absence becomes a sentinel.
  const EVENT = {
    type: 'object',
    additionalProperties: false,
    required: ['degree', 'octave', 'accidental', 'beats', 'tie_to_next',
      'lyric_index', 'lyric_span', 'bar_after', 'confidence'],
    properties: {
      degree: { type: 'integer', enum: [0, 1, 2, 3, 4, 5, 6, 7],
        description: 'scale degree as printed; 0 means a rest (休止符)' },
      octave: { type: 'integer', enum: [-2, -1, 0, 1, 2],
        description: 'octave dots: +1 is one dot above, -2 is two dots below, 0 is none' },
      accidental: { type: 'string', enum: ['', '#', 'b'],
        description: 'accidental printed immediately before this number; empty if none' },
      beats: { type: 'number',
        description: 'duration in beats. bare number = 1. one underline = 0.5, two = 0.25, three = 0.125. each dash "-" after the number adds 1 beat, so "1 - -" is 3. a dot to the right adds half, so bare+dot = 1.5 and one underline+dot = 0.75. inside a triplet use 0.3333' },
      tie_to_next: { type: 'boolean',
        description: 'true if a tie or slur arc joins this note to the next' },
      lyric_index: { type: 'integer',
        description: '0-based index of the character in this system\'s lyrics string that this note is sung on; -1 for a rest or a note with no lyric beneath it' },
      lyric_span: { type: 'integer', enum: [0, 1, 2, 3],
        description: 'how many lyric characters this one note covers; normally 1, 0 for a rest' },
      bar_after: { type: 'string', enum: ['', '|', '||', '|:', ':|', '|]'],
        description: 'barline printed immediately after this note; empty if none' },
      confidence: { type: 'string', enum: ['high', 'low'],
        description: 'low if you are unsure of ANY field of this note' },
    },
  };

  const SYSTEM_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['lyrics', 'events', 'alignment_confidence', 'notes_to_reviewer'],
    properties: {
      lyrics: { type: 'string',
        description: 'the lyric characters printed under this system, in singing order, concatenated with NO spaces and NO punctuation, copied exactly as printed' },
      events: { type: 'array', items: EVENT },
      alignment_confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
      notes_to_reviewer: { type: 'string',
        description: 'anything about THIS system a human should check; empty if nothing' },
    },
  };

  const SCORE_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['key_marking', 'key_degree', 'key_letter', 'key_accidental',
      'time_signature', 'tempo_bpm', 'systems', 'page_notes', 'overall_confidence'],
    properties: {
      key_marking: { type: 'string', description: 'exactly as printed, e.g. "1=bE"; empty if not printed' },
      key_degree: { type: 'integer', enum: [0, 1, 2, 3, 4, 5, 6, 7], description: 'the number left of "="; 0 if not printed' },
      key_letter: { type: 'string', enum: ['C', 'D', 'E', 'F', 'G', 'A', 'B', ''] },
      key_accidental: { type: 'string', enum: ['b', '#', ''] },
      time_signature: { type: 'string', description: 'e.g. "4/4"; empty if absent' },
      tempo_bpm: { type: 'integer', description: '0 if not printed' },
      systems: { type: 'array', items: SYSTEM_SCHEMA },
      page_notes: { type: 'string',
        description: 'anything seen but not encodable: D.S., coda, 1./2. endings, dynamics, a second voice part, chord symbols, handwriting' },
      overall_confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    },
  };

  const SYSTEM_PROMPT = `You transcribe Chinese 简谱 (jianpu / numbered musical notation) from photographs of printed or handwritten sheet music into structured data. You are the first step of a two-step process: a human singer reviews and corrects your output afterwards. Accuracy and honest uncertainty matter far more than completeness. A note you mark "low" confidence is useful. A note you invented is harmful.

简谱 conventions you must follow:

- A number 1-7 is a scale degree, NOT an absolute pitch. 0 is a rest (休止符). Report the printed number. Never convert to letter names, and never transpose.
- Dots ABOVE a number raise it an octave each; dots BELOW lower it an octave each. Report count and direction in "octave". Do not confuse an octave dot (directly above or below the number) with a duration dot (to the RIGHT of the number, on the same line) - the duration dot belongs in "beats".
- An accidental (# or b, sometimes 升 or 降) before a number alters only that one note. Accidentals do NOT carry through the measure.
- Duration: a bare number is one beat. Underlines beneath it halve it per underline. A dash "-" after it adds one beat per dash. A dot to the right adds half its value. Put the total in "beats".
- A tie or slur joining two numbers means one syllable is held or carried across both: set "tie_to_next" on the first.
- Several notes on one lyric character (melisma): give those notes the SAME "lyric_index". One note under several characters: raise its "lyric_span".
- A rest, and any note with no lyric beneath it, gets "lyric_index": -1 and "lyric_span": 0.

Reading order:
- Read systems (行) strictly top to bottom. Within a system, the row of numbers is the melody and the characters immediately below it are its lyrics.
- Put each system in its own entry of "systems", in order. Do not merge two systems.
- If a system has stacked lyric rows (verse 1 / verse 2, 一/二), transcribe only the TOP row and say so in "notes_to_reviewer".

Repeats and jumps:
- Record repeat barlines in "bar_after" ( |: and :| ).
- Do NOT expand or unroll repeated sections. Transcribe the printed music once.
- Mention D.S., D.C., Coda, Fine and 1./2. endings in "page_notes" only.

Ignore but report in "page_notes": chord symbols, a second voice part, guitar tabs, dynamics, breath marks, ornaments (倚音/波音/滑音), page numbers, copyright lines.

When unsure:
- Set that note's "confidence" to "low". Use it freely - a smudged dot, an ambiguous underline count, a digit you are guessing between, an unclear character.
- If unsure which lyric character a note belongs to, keep your best guess and lower the system's "alignment_confidence".
- If part of the image is cut off, blurred or at an unreadable angle, say exactly which system and which part in "notes_to_reviewer". Do NOT fill the gap with plausible notes, and do NOT pad a measure with invented notes or rests to make the beats add up.
- For an unreadable lyric character, write 〇 at its position in "lyrics" and mention it.`;

  // --- the call ------------------------------------------------------------

  function describeError(err) {
    const status = err && err.status;
    const message = String((err && err.message) || err);
    if (status === 401) return 'ocrErr401';
    if (status === 429) return 'ocrErr429';
    if (status === 400 && /workspace/i.test(message)) return 'ocrErrWorkspace';
    if (status === 400 && /image|media|size/i.test(message)) return 'ocrErrImage';
    if (/Failed to fetch|NetworkError|network/i.test(message)) return 'ocrErrNetwork';
    return null;
  }

  async function scanImage(file, { onProgress, carryForward } = {}) {
    const key = getKey();
    if (!key) throw new Error('no-api-key');

    const report = (stage) => { if (onProgress) onProgress(stage); };

    report('preparing');
    const image = await prepareImage(file);

    report('loading');
    const { default: Anthropic } = await import(SDK_URL);
    const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });

    const content = [
      { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.base64 } },
    ];
    if (carryForward) content.push({ type: 'text', text: carryForward });
    content.push({ type: 'text', text: 'Transcribe this page of 简谱 into the required JSON.' });

    report('reading');
    // Streamed because a dense page with a large max_tokens can otherwise hit
    // an HTTP timeout. Thinking is omitted: it is always on for this model,
    // and configuring it explicitly is rejected.
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 32000,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content }],
      output_config: { format: { type: 'json_schema', schema: SCORE_SCHEMA }, effort: 'high' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });

    const message = await stream.finalMessage();
    if (message.stop_reason === 'refusal') throw new Error('refused');

    const textBlock = (message.content || []).find((b) => b.type === 'text');
    if (!textBlock) throw new Error('no-output');
    return { data: JSON.parse(textBlock.text), image };
  }

  // --- response -> song ----------------------------------------------------

  // The model indexes into the lyrics string it wrote itself, in code points.
  // JavaScript string offsets are UTF-16 units, and Han characters above
  // U+FFFF are real in lyrics, so convert rather than assuming they match.
  function toSong(data, { title, artist }) {
    const keyRaw = data.key_marking
      || (data.key_letter ? `${data.key_degree || 1}=${data.key_accidental}${data.key_letter}` : '1=C');
    const key = Jianpu.parseKeyMark(keyRaw) || Jianpu.parseKeyMark('1=C');

    const timeSig = (() => {
      const m = /^(\d+)\s*\/\s*(\d+)$/.exec(data.time_signature || '');
      return m ? { num: parseInt(m[1], 10), den: parseInt(m[2], 10) } : { num: 4, den: 4 };
    })();

    const lines = (data.systems || []).map((system, index) => {
      const text = system.lyrics || '';
      const chars = Array.from(text);
      const toUtf16 = (cp) => chars.slice(0, Math.max(0, Math.min(chars.length, cp))).join('').length;

      const notes = (system.events || []).map((event) => {
        const hasLyric = event.lyric_index >= 0 && event.lyric_span > 0;
        const cs = hasLyric ? toUtf16(event.lyric_index) : toUtf16(Math.max(0, event.lyric_index));
        const ce = hasLyric ? toUtf16(event.lyric_index + event.lyric_span) : cs;
        return {
          deg: event.degree,
          oct: event.octave || 0,
          acc: event.accidental === '#' ? 1 : event.accidental === 'b' ? -1 : 0,
          beats: event.beats > 0 ? event.beats : 1,
          tieNext: Boolean(event.tie_to_next),
          bar: event.bar_after || '',
          cs,
          ce,
          conf: event.confidence === 'low' ? 'low' : 'high',
          warn: [],
        };
      });

      return {
        id: `ln-${index}-${SongDB.generateId()}`,
        text,
        label: '',
        notes,
        alignmentConfidence: system.alignment_confidence || 'medium',
        reviewNote: system.notes_to_reviewer || '',
      };
    });

    const song = SongDB.newSong({
      title: title || '',
      artist: artist || '',
      keyWritten: key,
      timeSig,
      tempo: data.tempo_bpm > 0 ? data.tempo_bpm : 0,
      lines,
      source: {
        type: 'ocr',
        model: MODEL,
        extractedAt: new Date().toISOString(),
        pageNotes: data.page_notes || '',
        overallConfidence: data.overall_confidence || 'medium',
        pages: 1,
        // Kept so a questionable transcription can be inspected, and so
        // "restore what the scanner said" stays possible after editing.
        raw: data,
      },
    });

    return validate(song);
  }

  // --- validation ----------------------------------------------------------

  // Catches more than the model's own confidence does. A measure whose beats
  // don't add up is the signature of a missed underline or dash, which is the
  // most common transcription error by some distance.
  function validate(song) {
    const perMeasure = song.timeSig ? song.timeSig.num : 4;

    song.lines.forEach((line) => {
      const covered = new Set();
      let measure = [];

      line.notes.forEach((note, index) => {
        for (let i = note.cs; i < note.ce; i++) covered.add(i);

        const midi = Jianpu.noteToMidi(note, song.keyWritten, 0, 0);
        if (midi != null && (midi < 36 || midi > 96)) {
          note.warn = [...new Set([...note.warn, 'range'])];
        }
        if (index > 0 && note.cs < line.notes[index - 1].cs) {
          note.warn = [...new Set([...note.warn, 'out-of-order'])];
        }

        measure.push(note);
        if (note.bar && note.bar !== '') {
          const total = measure.reduce((sum, n) => sum + (n.beats || 0), 0);
          if (Math.abs(total - perMeasure) > 0.01) {
            measure.forEach((n) => { n.warn = [...new Set([...n.warn, 'measure'])]; });
          }
          measure = [];
        }
      });

      const uncovered = Array.from(line.text || '').some((_, i) => !covered.has(i));
      line.needsReview = uncovered
        || line.alignmentConfidence === 'low'
        || line.notes.some((n) => n.conf === 'low' || n.warn.length);
    });

    return song;
  }

  // Several pages become one song. Each page is its own request: a failure
  // retries one page instead of the whole score, progress is visible per
  // page, and each page gets the full pixel budget.
  function mergePages(results, { title, artist }) {
    const first = results[0];
    const song = toSong(first.data, { title, artist });

    results.slice(1).forEach((result, index) => {
      const next = toSong(result.data, {});
      next.lines.forEach((line, i) => {
        song.lines.push({ ...line, id: `ln-p${index + 1}-${i}-${SongDB.generateId()}` });
      });
      // A later page's key marking only counts if the first page had none.
      if (!first.data.key_marking && result.data.key_marking && next.keyWritten) {
        song.keyWritten = next.keyWritten;
      }
      if (!song.tempo && next.tempo) song.tempo = next.tempo;
      if (result.data.page_notes) {
        song.source.pageNotes = [song.source.pageNotes, `p${index + 2}: ${result.data.page_notes}`]
          .filter(Boolean).join(' | ');
      }
    });

    song.source.pages = results.length;
    song.source.raw = results.map((r) => r.data);
    return validate(song);
  }

  // Passed to the next page so a score split across pages keeps its key.
  function carryForwardFor(data, pageNumber) {
    const bits = [];
    if (data.key_marking) bits.push(`key marking: ${data.key_marking}`);
    if (data.time_signature) bits.push(`time signature: ${data.time_signature}`);
    if (data.tempo_bpm) bits.push(`tempo: ${data.tempo_bpm}`);
    const systems = data.systems || [];
    const last = systems[systems.length - 1];
    if (last && last.lyrics) bits.push(`last lyric line transcribed: "${last.lyrics}"`);
    if (!bits.length) return '';
    return 'Context from the previous page (do not re-transcribe it):\n'
      + bits.join('\n') + '\n'
      + `This is page ${pageNumber}. If it has no key marking of its own, use the one above.`;
  }

  return {
    getKey, setKey, clearKey, hasKey, mergePages, carryForwardFor,
    prepareImage, scanImage, toSong, validate, describeError,
    SCORE_SCHEMA, SYSTEM_PROMPT, MODEL, SDK_URL,
  };
})();

if (typeof module !== 'undefined') module.exports = ScoreOCR;
