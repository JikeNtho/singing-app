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
  const MODEL_STORAGE = 'singingAssistant.scanModel';

  // Which model reads the score is the user's call, not the app's, so it is
  // offered rather than decided. Opus stays the default: reading a 简谱 is a
  // dense-document task plus arithmetic (key signature to scale degree) plus
  // pairing every note with its lyric character, which is where the more
  // capable model earns its price. The cheaper ones are here because the only
  // honest way to know whether they are good enough for THESE scores is to
  // run the same page through them and compare.
  //
  // Every one of these is on the high-resolution image tier (Claude 4.7 and
  // later), so the choice changes the per-token price and nothing about the
  // image's token count.
  //
  // `fallbacks` is per-model on purpose: Claude Haiku 5.5 has no server-side
  // refusal fallback, and sending the parameter anyway is an error.
  const MODELS = [
    { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', fallbacks: true, inPrice: 4, outPrice: 20 },
    { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', fallbacks: true, inPrice: 2, outPrice: 10 },
    { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', fallbacks: false, inPrice: 0.10, outPrice: 0.50 },
  ];

  function getModel() {
    try {
      const saved = localStorage.getItem(MODEL_STORAGE);
      if (saved && MODELS.some((m) => m.id === saved)) return saved;
    } catch (err) { /* fall through to the default */ }
    return MODEL;
  }

  function setModel(id) {
    if (!MODELS.some((m) => m.id === id)) return;
    try { localStorage.setItem(MODEL_STORAGE, id); } catch (err) { /* ignore */ }
  }

  function modelSpec(id) {
    return MODELS.find((m) => m.id === (id || getModel())) || MODELS[0];
  }

  // How hard the model works before answering. This is the other half of
  // what a scan costs, and most of what it costs in TIME -- which matters
  // on a phone, where a long request is the one the screen lock kills.
  //
  // medium is the default because it is also the model's own default on
  // Claude Opus 5.5, and because at high a page took 143 seconds and 18,000
  // output tokens. Whether high buys enough accuracy to be worth that is a
  // question the comparison answers with numbers, so it is left switchable.
  const EFFORT_STORAGE = 'singingAssistant.scanEffort';
  const EFFORTS = ['low', 'medium', 'high'];

  function getEffort() {
    try {
      const saved = localStorage.getItem(EFFORT_STORAGE);
      if (EFFORTS.includes(saved)) return saved;
    } catch (err) { /* fall through */ }
    return 'medium';
  }

  function setEffort(value) {
    if (!EFFORTS.includes(value)) return;
    try { localStorage.setItem(EFFORT_STORAGE, value); } catch (err) { /* ignore */ }
  }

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

  // Whether scanning is possible at all: either the runtime can ask Claude,
  // or a key has been saved.
  async function canScan() {
    if (typeof Cloud !== 'undefined' && (await Cloud.sample())) return true;
    return hasKey();
  }

  // --- image preparation ---------------------------------------------------

  // Downscale on a canvas before upload. Never upscale: a small photo stays
  // small, and the caller warns rather than pretending resolution exists.
  function prepareImage(file, { maxEdge = MAX_EDGE } = {}) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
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
    required: ['lyrics', 'lyrics_simplified', 'events', 'alignment_confidence', 'notes_to_reviewer'],
    properties: {
      lyrics: { type: 'string',
        description: 'the lyric characters printed under this system, in singing order, concatenated with NO spaces and NO punctuation, copied exactly as printed' },
      lyrics_simplified: { type: 'string',
        description: 'the same characters converted to simplified Chinese, one for one, in the same order and the SAME LENGTH as "lyrics". If "lyrics" is already simplified, repeat it unchanged. This is used only to match against lyrics databases; the printed form above is what gets displayed.' },
      events: { type: 'array', items: EVENT },
      alignment_confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
      notes_to_reviewer: { type: 'string',
        description: 'anything about THIS system a human should check; empty if nothing' },
    },
  };

  const SCORE_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['notation', 'page_number', 'key_marking', 'key_degree', 'key_letter',
      'key_accidental', 'time_signature', 'tempo_bpm', 'systems', 'page_notes',
      'overall_confidence'],
    properties: {
      notation: { type: 'string', enum: ['jianpu', 'staff', 'mixed', 'unclear'],
        description: 'jianpu = numbered notation (简谱); staff = Western five-line staff (五线谱)' },
      page_number: { type: 'integer',
        description: 'the page number printed on the page, or the first measure number if numbered; 0 if neither is printed' },
      key_marking: { type: 'string',
        description: 'for 简谱, exactly as printed, e.g. "1=bE". For staff notation there is usually none printed: give the equivalent derived from the key signature, e.g. one sharp is "1=G". Empty only if you genuinely cannot tell.' },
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

  // The prompt is assembled for the page in hand rather than sent whole.
  // A cheap first pass says what kind of score this is, and only the rules
  // for that kind go in: a page of 简谱 should not arrive carrying two
  // screens of staff-notation instructions that it must first work out do
  // not apply. Deciding which rules apply is work taken off the model.

  const PROMPT_PREAMBLE = `
You transcribe Chinese 简谱 (jianpu / numbered musical notation) from photographs of printed or handwritten sheet music into structured data. You are the first step of a two-step process: a human singer reviews and corrects your output afterwards. Accuracy and honest uncertainty matter far more than completeness. A note you mark "low" confidence is useful. A note you invented is harmful.
`.trim();

  const PROMPT_STAFF = `
IF THE PAGE IS WESTERN STAFF NOTATION (五线谱):

Transcribe it anyway. Converting staff pitches to scale degrees against a known
key signature is arithmetic, not interpretation, and it is exactly what is
wanted here - do NOT return an empty events list because the page is not 简谱.

- Read the key signature and give the equivalent 简谱 marking in "key_marking":
  no sharps or flats = 1=C, one sharp = 1=G, two sharps = 1=D, three sharps = 1=A,
  four sharps = 1=E, one flat = 1=F, two flats = 1=bB, three flats = 1=bE,
  four flats = 1=bA. Use the major reading even if the piece sounds minor.
- For each note, the degree is its position in that major scale: with 1=G,
  G is 1, A is 2, B is 3, C is 4, D is 5, E is 6, F# is 7.
- "octave": 0 for the octave starting at the tonic at or above middle C; +1 for
  the octave above it, -1 for the one below.
- An accidental printed in the bar that is NOT in the key signature goes in
  "accidental" for that note. On a staff an accidental carries to the end of the
  bar, so apply it to every later note on that line in the same bar - but in
  简谱 each note carries its own, so set "accidental" on each of them.
  A natural sign cancelling a key-signature sharp or flat is an accidental too:
  with 1=G, an F natural is degree 7 with accidental "b".
- "beats": a quarter note is 1 beat in 4/4, a half note 2, a dotted half 3, a
  whole note 4, an eighth 0.5, a sixteenth 0.25. Rests are degree 0.
- Say in "notes_to_reviewer" which key you assumed, so it can be checked.
`.trim();

  const PROMPT_MULTISTAFF = `
IF A SYSTEM HAS MORE THAN ONE STAFF:

This is the common case for a published 钢琴谱 or 歌谱, and getting it wrong is
the main way a transcription goes bad. What is wanted is the SUNG LINE ONLY.

First decide WHICH STAFF IS THE VOICE. The rule is the same whatever the
layout: it is the staff whose notes the lyric characters sit under. Common
layouts:
- Two staves joined by a brace, treble over bass: a piano arrangement. The
  voice is the TOP staff; its top voice is the melody.
- Three staves: a single voice staff (often labelled 分谱, 歌声, Voice or
  the singer's name) ABOVE a braced piano pair. Read the labelled voice
  staff and ignore both piano staves entirely.
- A system where only one staff has lyrics under it: that is the one.

Then:
- Transcribe ONLY that staff. That single line is the whole output.
- Transcribe NOTHING from any other staff, labelled or not. The piano is
  accompaniment even where it doubles the tune.
- Where the upper staff has a chord (several noteheads on one stem), take the
  TOP notehead only and ignore the rest: those are accompaniment, not melody.
- Do not merge the two staves, do not interleave them, and do not transcribe
  the same bar twice.
- A system with no lyrics is an intro or interlude. Still give it its own
  entry, in order, with "lyrics": "" and its melody from the upper staff's top
  voice, every note "lyric_index": -1. Do not drop it and do not renumber.
- Say in "page_notes" how many staves each system had and which one you read.
`.trim();

  const PROMPT_JIANPU = `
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
`.trim();

  const PROMPT_COMMON = `
Repeats and jumps:
- Record repeat barlines in "bar_after" ( |: and :| ).
- Do NOT expand or unroll repeated sections. Transcribe the printed music once.
- Mention D.S., D.C., Coda, Fine and 1./2. endings in "page_notes" only.

Ignore but report in "page_notes": chord symbols, a second voice part, guitar tabs, dynamics, breath marks, ornaments (倚音/波音/滑音), page numbers, copyright lines.

When unsure:
- Set that note's "confidence" to "low". Use it freely - a smudged dot, an ambiguous underline count, a digit you are guessing between, an unclear character.
- If unsure which lyric character a note belongs to, keep your best guess and lower the system's "alignment_confidence".
- If part of the image is cut off, blurred or at an unreadable angle, say exactly which system and which part in "notes_to_reviewer". Do NOT fill the gap with plausible notes, and do NOT pad a measure with invented notes or rests to make the beats add up.
- For an unreadable lyric character, write 〇 at its position in "lyrics" and mention it.

Always fill "lyrics_simplified" with the same characters converted to simplified
Chinese, one for one, keeping the same order and the same length. It is matched
against lyrics databases, which are usually simplified, while the printed form
stays what the singer sees.
`.trim();

  // Detection can be wrong, so every assembled prompt carries the way out:
  // say so, rather than forcing the page into the wrong set of rules.
  const PROMPT_WRONG_KIND = 'If this page is NOT the kind named above, do not '
    + 'force it: put what it actually is in "notation", set '
    + '"overall_confidence" to "low", say so in "page_notes", and transcribe '
    + 'only what you are sure of.';

  // shape: { notation: 'jianpu' | 'staff' | 'mixed' | 'unclear',
  //          multiStaff: boolean }
  function promptFor(shape) {
    const notation = (shape && shape.notation) || 'unclear';
    const multiStaff = Boolean(shape && shape.multiStaff);
    const parts = [PROMPT_PREAMBLE];

    if (notation === 'jianpu') {
      parts.push('This page is 简谱 (numbered notation).', PROMPT_JIANPU, PROMPT_WRONG_KIND);
    } else if (notation === 'staff') {
      parts.push('This page is Western staff notation (五线谱).', PROMPT_STAFF);
      if (multiStaff) parts.push(PROMPT_MULTISTAFF);
      parts.push(PROMPT_WRONG_KIND);
    } else {
      // Unknown or mixed: everything, which is what was always sent before
      // a first pass existed.
      parts.push(
        'This app stores music as 简谱 scale degrees. Scores come in two forms',
        'and you must handle both. State which one this page is in "notation".',
        PROMPT_STAFF, PROMPT_MULTISTAFF, PROMPT_JIANPU
      );
    }

    parts.push(PROMPT_COMMON);
    return parts.join('\n\n');
  }

  // Kept as the everything-at-once prompt, for a page whose kind is unknown
  // and for the tests that pin the rules.
  const SYSTEM_PROMPT = promptFor({ notation: 'unclear', multiStaff: true });


  // --- the call ------------------------------------------------------------

  function describeError(err) {
    const status = err && err.status;
    const message = String((err && err.message) || err);
    if (status === 401) return 'ocrErr401';
    if (status === 429) return 'ocrErr429';
    if (status === 400 && /workspace/i.test(message)) return 'ocrErrWorkspace';
    if (status === 400 && /image|media|size/i.test(message)) return 'ocrErrImage';
    // Every browser words a failed fetch differently, and the wording is all
    // we get -- there is no error code. Safari says "Load failed", Chrome
    // "Failed to fetch", Firefox "NetworkError". Missing Safari's is why a
    // phone reported only a generic failure.
    if (/Load failed|Failed to fetch|NetworkError|network error|connection (was )?lost|cancelled|timed out/i.test(message)) {
      return 'ocrErrNetwork';
    }
    if (/importing a module|module script|dynamically imported module/i.test(message)) return 'ocrErrSdk';
    return null;
  }

  // Describes the JSON shape in words, for the runtime path, which has no
  // schema parameter the way the API does.
  function shapeDescription() {
    return `Reply with ONLY one JSON object, no prose around it, of exactly this shape:
{"notation":"jianpu|staff|mixed|unclear","page_number":<int, 0 if none printed>,
 "key_marking":"<e.g. 1=bE, or the staff key signature's equivalent>",
 "key_degree":<1-7, 0 if none>,"key_letter":"C|D|E|F|G|A|B|","key_accidental":"b|#|",
 "time_signature":"<e.g. 4/4, empty if absent>","tempo_bpm":<int, 0 if none>,
 "page_notes":"<anything seen but not encodable>","overall_confidence":"high|medium|low",
 "systems":[{"lyrics":"<characters as printed, no spaces or punctuation>",
   "lyrics_simplified":"<the same characters in simplified Chinese, SAME LENGTH>",
   "alignment_confidence":"high|medium|low","notes_to_reviewer":"<what to check, or empty>",
   "events":[{"degree":<0-7, 0 = rest>,"octave":<-2..2>,"accidental":"#|b|",
     "beats":<number>,"tie_to_next":<bool>,
     "lyric_index":<0-based index into this system's lyrics, -1 if none>,
     "lyric_span":<0-3>,"bar_after":"|,||,|:,:|,|] or empty","confidence":"high|low"}]}]}`;
  }

  async function scanViaRuntime(file, report, carryForward) {
    const sample = await Cloud.sample();
    if (!sample) return null;

    const limits = await sample.limits().catch(() => null);
    if (!limits || !limits.images) return null;

    report('preparing');
    const image = await prepareImage(file);
    const blob = await (await fetch(`data:${image.mediaType};base64,${image.base64}`)).blob();

    report('reading');
    const prompt = [SYSTEM_PROMPT, carryForward || '', shapeDescription(),
      'Transcribe this page of sheet music into that JSON.']
      .filter(Boolean).join('\n\n');
    const data = await sample.json(prompt, { images: [blob], modelTier: 'complex' });
    return { data, image };
  }

  async function scanImage(file, { onProgress, carryForward } = {}) {
    const report = (stage) => { if (onProgress) onProgress(stage); };

    // Published, this runs on the viewer's own Claude - nothing to set up,
    // which is what makes the page shareable. Locally it falls back to the
    // user's API key.
    if (typeof Cloud !== 'undefined') {
      const viaRuntime = await scanViaRuntime(file, report, carryForward);
      if (viaRuntime) return viaRuntime;
    }

    const key = getKey();
    if (!key) throw new Error('no-api-key');

    report('preparing');
    const image = await prepareImage(file);

    report('loading');
    let Anthropic;
    try {
      ({ default: Anthropic } = await import(SDK_URL));
    } catch (err) {
      // Distinguishable on purpose: fetching the SDK and calling the API
      // fail with the same browser message, and they need different fixes.
      const wrapped = new Error('sdk-load-failed');
      wrapped.cause = err;
      throw wrapped;
    }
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
    const { data, usage, ms } = await transcribe(client, content, modelSpec());
    return { data, image, usage, ms };
  }

  // --- what kind of page is this? -----------------------------------------
  //
  // A first pass that only looks at the LAYOUT: numbered or staff notation,
  // how many staves share a system, where the voice is, whether there are
  // lyrics at all. It costs almost nothing - a small image, the cheapest
  // model, the least thinking, and a handful of output tokens - and it buys
  // a second pass whose instructions are only the ones that apply.
  //
  // Deliberately NOT asked to transcribe anything: a detector that starts
  // reading notes stops being cheap.

  const DETECT_MODEL = 'claude-haiku-5-5';
  const DETECT_EDGE = 1000;        // enough for layout, far too coarse for octave dots

  const SHAPE_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['notation', 'staves_per_system', 'voice_staff', 'lyrics', 'legibility', 'note'],
    properties: {
      notation: {
        type: 'string',
        enum: ['jianpu', 'staff', 'mixed', 'unclear'],
        description: 'jianpu = rows of numbers 1-7; staff = five-line staves with noteheads',
      },
      staves_per_system: {
        type: 'string',
        enum: ['1', '2', '3', 'more', 'unclear'],
        description: 'how many staves are braced or bracketed together as one system',
      },
      voice_staff: {
        type: 'string',
        enum: ['only_staff', 'top_of_pair', 'separate_labelled', 'none', 'unclear'],
        description: 'where the sung line is: the only staff, the top of a piano pair, a separate labelled voice staff, or absent',
      },
      lyrics: { type: 'string', enum: ['yes', 'no', 'some'] },
      legibility: { type: 'string', enum: ['good', 'marginal', 'poor'] },
      note: { type: 'string', description: 'one short sentence on anything unusual about the layout' },
    },
  };

  const DETECT_PROMPT = [
    'You are looking at one page of sheet music. Describe only its LAYOUT.',
    'Do not transcribe any notes, pitches or lyrics - that is a later step,',
    'and reading them here wastes the point of this one.',
    '',
    '- "notation": 简谱 is rows of the digits 1-7 with marks above and below.',
    '  Staff notation is five-line staves with round noteheads. "mixed" only',
    '  if the page genuinely has both.',
    '- "staves_per_system": how many staves are joined as one system - one for',
    '  a lead sheet, two for a piano grand staff, three for a voice line above',
    '  a piano pair.',
    '- "voice_staff": where the sung line is. A staff with lyric characters',
    '  under it is the voice.',
    '- "legibility": "poor" if the page is skewed, shadowed, blurred or cut off',
    '  enough that small marks could be misread.',
  ].join('\n');

  async function detectShape(client, image) {
    const response = await client.beta.messages.create({
      model: DETECT_MODEL,
      max_tokens: 1000,
      system: DETECT_PROMPT,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.base64 } },
        { type: 'text', text: 'Describe this page\'s layout as the required JSON.' },
      ] }],
      output_config: { format: { type: 'json_schema', schema: SHAPE_SCHEMA }, effort: 'low' },
    });
    if (response.stop_reason === 'refusal') throw new Error('refused');
    const block = (response.content || []).find((b) => b.type === 'text');
    if (!block) throw new Error('no-output');
    const shape = JSON.parse(block.text);
    shape.multiStaff = shape.staves_per_system !== '1' && shape.staves_per_system !== 'unclear';
    shape.usage = response.usage || {};
    return shape;
  }

  // One page, one model. Split out of scanImage so the same page can be sent
  // to several models on identical pixels -- comparing models on differently
  // resized images would measure the resizing, not the models.
  async function transcribe(client, content, spec) {
    const started = Date.now();
    const request = {
      model: spec.id,
      max_tokens: 32000,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content }],
      output_config: { format: { type: 'json_schema', schema: SCORE_SCHEMA }, effort: getEffort() },
    };
    if (spec.fallbacks) {
      request.betas = ['server-side-fallback-2026-07-01'];
      request.fallbacks = 'default';
    }
    const message = await client.beta.messages.stream(request).finalMessage();
    if (message.stop_reason === 'refusal') throw new Error('refused');

    const textBlock = (message.content || []).find((b) => b.type === 'text');
    if (!textBlock) throw new Error('no-output');
    return {
      data: JSON.parse(textBlock.text),
      usage: message.usage || {},
      ms: Date.now() - started,
    };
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

      // Kept only for matching against lyrics databases; `text` is what is
      // displayed. Ignored if the model returned a different length, since
      // the conversion is one character for one.
      const simplified = system.lyrics_simplified || '';
      const textSimplified = Array.from(simplified).length === Array.from(text).length
        ? simplified
        : '';

      return {
        id: `ln-${index}-${SongDB.generateId()}`,
        text,
        textSimplified,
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
      // A source that names the tonic's own octave (jianpu.space writes
      // "Bb3") can sit a register below this app's reference octave. Carried
      // through, or the song plays back an octave high.
      octaveShift: Number.isFinite(data.octave_shift) ? data.octave_shift : 0,
      timeSig,
      tempo: data.tempo_bpm > 0 ? data.tempo_bpm : 0,
      lines,
      source: {
        type: 'ocr',
        model: getModel(),
        effort: getEffort(),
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

    // A measure runs across a line break whenever a line ends without a bar
    // mark - printed scores break lines where they fit, not where the music
    // does. Resetting the running measure at each line therefore reported
    // the two halves as two short measures, and flagged a correct score.
    let measure = [];

    song.lines.forEach((line) => {
      const covered = new Set();
      let lastSung = null;

      line.notes.forEach((note) => {
        for (let i = note.cs; i < note.ce; i++) covered.add(i);

        const midi = Jianpu.noteToMidi(note, song.keyWritten, song.octaveShift || 0, 0);
        if (midi != null && (midi < 36 || midi > 96)) {
          note.warn = [...new Set([...note.warn, 'range'])];
        }
        // Only notes that CARRY a lyric can be out of order. One that does
        // not (a rest, or an instrumental passage) is parked at character 0,
        // so comparing it against its neighbour flagged every rest that
        // followed a sung syllable.
        if (note.ce > note.cs) {
          if (lastSung != null && note.cs < lastSung) {
            note.warn = [...new Set([...note.warn, 'out-of-order'])];
          }
          lastSung = note.cs;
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
  function mergePages(inputResults, { title, artist }) {
    // Put the pages in musical order before merging. The file picker returns
    // whatever order the OS gives, which on the first real three-page score
    // put measures 61-70 first - so the carry-forward context was wrong and
    // the model said so. If every page reported a printed page number, trust
    // that; otherwise keep the order given.
    const numbered = inputResults.every((r) => r.data && r.data.page_number > 0);
    const results = numbered
      ? [...inputResults].sort((a, b) => a.data.page_number - b.data.page_number)
      : inputResults;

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
    song.source.reorderedByPageNumber = numbered;
    song.source.notation = first.data.notation || 'unclear';
    // What the first pass made of the page, kept so the report can say what
    // the transcriber was told it was looking at - and so a wrong call is
    // visible rather than just producing a puzzling transcription.
    if (first.shape) {
      song.source.detected = {
        notation: first.shape.notation,
        staves: first.shape.staves_per_system,
        voice: first.shape.voice_staff,
        legibility: first.shape.legibility,
        note: first.shape.note || '',
      };
    }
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

  // Holds the screen on for the length of a scan, and remembers if it went
  // away anyway.
  //
  // A page of this score takes Claude a minute or more to read. When an
  // iPhone locks its screen, Safari suspends the tab and the request in
  // flight simply dies -- which surfaces as the same "Load failed" as a
  // network problem, with nothing to tell them apart. So: ask for a wake
  // lock, and separately record whether the page was ever hidden, because
  // the lock is not available everywhere (iOS before 16.4) and the user can
  // still switch apps or press the side button.
  function keepAwake() {
    let sentinel = null;
    let wentHidden = false;

    async function acquire() {
      try {
        if (typeof navigator !== 'undefined' && navigator.wakeLock) {
          sentinel = await navigator.wakeLock.request('screen');
        }
      } catch (err) {
        sentinel = null;        // refused or unavailable; the scan still runs
      }
    }

    function onVisibility() {
      if (document.hidden) { wentHidden = true; return; }
      // A wake lock is dropped whenever the page hides, so take it again.
      acquire();
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    acquire();

    return {
      supported: typeof navigator !== 'undefined' && Boolean(navigator.wakeLock),
      wasHidden: () => wentHidden,
      async release() {
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', onVisibility);
        }
        try { if (sentinel) await sentinel.release(); } catch (err) { /* already gone */ }
        sentinel = null;
      },
    };
  }

  // Sends ONE page to every model and reports what each made of it, so the
  // question "is the cheap one good enough for my scores?" is answered by
  // measurement rather than by my opinion of the task.
  //
  // The metrics are the app's own: validate() already flags a note whose
  // measure does not add up, a note out of singable range, notes that went
  // backwards, and a lyric character no note covers. Those are objective and
  // need no answer key. Where the models disagree about the key signature or
  // the note count, that is worth a look at the page itself.
  //
  // Every model sees the same prepared image, so this measures the models
  // and not the resizing.
  async function compareModels(file, onUpdate) {
    const key = getKey();
    if (!key) throw new Error('no-api-key');

    const image = await prepareImage(file);
    let Anthropic;
    try {
      ({ default: Anthropic } = await import(SDK_URL));
    } catch (err) {
      const wrapped = new Error('sdk-load-failed');
      wrapped.cause = err;
      throw wrapped;
    }
    const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
    const content = [
      { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.base64 } },
      { type: 'text', text: 'Transcribe this page of 简谱 into the required JSON.' },
    ];

    const rows = [];
    const awake = keepAwake();
    try {
      for (const spec of MODELS) {
        const row = { model: spec.id, label: spec.label, state: 'running' };
        rows.push(row);
        if (onUpdate) onUpdate(rows.slice());
        const hiddenBefore = awake.wasHidden();
        try {
          const { data, usage, ms } = await transcribe(client, content, spec);
          const song = validate(toSong(data, { title: 'comparison', artist: '' }));
          Object.assign(row, { state: 'done', ms }, measure(song, data, usage, spec));
        } catch (err) {
          row.state = 'failed';
          row.error = `${err.name}: ${err.message}`;
          row.errorKey = describeError(err);
          // The screen going off during THIS model's turn explains the
          // failure, and is a different fix from a network problem.
          if (row.errorKey === 'ocrErrNetwork' && awake.wasHidden() && !hiddenBefore) {
            row.errorKey = 'ocrErrScreenOff';
          }
        }
        if (onUpdate) onUpdate(rows.slice());
      }
    } finally {
      await awake.release();
    }
    return rows;
  }

  // Turns one transcription into the numbers worth comparing.
  function measure(song, data, usage, spec) {
    const lines = song.lines || [];
    const notes = lines.reduce((n, line) => n + (line.notes || []).length, 0);
    const lyricChars = lines.reduce((n, line) => n + Array.from(line.text || '').length, 0);

    let uncovered = 0;
    const warns = { range: 0, 'out-of-order': 0 };
    let lowConf = 0;
    // Counted as measures, not as the notes inside them: validate() marks
    // every note of a measure that does not add up, so counting notes
    // reports a 4-note bar as four problems.
    let badMeasures = 0;
    lines.forEach((line) => {
      const covered = new Set();
      let measureBad = false;
      (line.notes || []).forEach((note) => {
        for (let i = note.cs; i < note.ce; i++) covered.add(i);
        if (note.conf === 'low') lowConf++;
        (note.warn || []).forEach((w) => { if (w in warns) warns[w]++; });
        if ((note.warn || []).includes('measure')) measureBad = true;
        if (note.bar) {
          if (measureBad) badMeasures++;
          measureBad = false;
        }
      });
      if (measureBad) badMeasures++;
      Array.from(line.text || '').forEach((_, i) => { if (!covered.has(i)) uncovered++; });
    });

    const inTokens = (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0);
    const outTokens = usage.output_tokens || 0;
    return {
      key: song.keyWritten ? song.keyWritten.raw : '(none)',
      timeSig: song.timeSig ? `${song.timeSig.num}/${song.timeSig.den}` : '?',
      notation: data.notation || 'unclear',
      lines: lines.length,
      notes,
      lyricChars,
      uncovered,
      needsReview: lines.filter((l) => l.needsReview).length,
      lowConf,
      badMeasures,
      outOfRange: warns.range,
      outOfOrder: warns['out-of-order'],
      effort: getEffort(),
      inTokens,
      outTokens,
      cents: ((inTokens * spec.inPrice + outTokens * spec.outPrice) / 1e6) * 100,
    };
  }

  // Walks the scan path one step at a time and says where it breaks. Built
  // because a phone reported only "Load failed" -- which is how Safari words
  // every failed request, so on its own it does not say whether the CDN, the
  // network, the key or the image upload was the problem.
  //
  // Steps 1-3 cost nothing: token counting is free. Step 4 sends a 16x16
  // image and caps the reply at a few tokens, so a run costs a fraction of
  // a cent and proves the part a photo actually exercises.
  async function diagnose(onUpdate) {
    const lines = [];
    const log = (line) => { lines.push(line); if (onUpdate) onUpdate(lines.join('\n')); };
    const since = (t) => `${Date.now() - t}ms`;

    log(`where: ${typeof location !== 'undefined' ? location.origin : '?'}`);
    log(`model: ${getModel()}`);

    const key = getKey();
    if (!key) {
      log('1. api key ...... MISSING - paste one above, scanning needs it');
      return lines.join('\n');
    }
    log(`1. api key ...... present (${key.slice(0, 11)}..., ${key.length} chars)`);

    let Anthropic;
    let t = Date.now();
    try {
      ({ default: Anthropic } = await import(SDK_URL));
      log(`2. sdk download . ok (${since(t)})`);
    } catch (err) {
      log(`2. sdk download . FAILED ${err.name}: ${err.message}`);
      log(`   from ${SDK_URL}`);
      log('   the page could not fetch the Anthropic SDK. A blocker, a');
      log('   restricted network or Lockdown Mode would do this.');
      return lines.join('\n');
    }

    // Step 2 proved a cross-origin request works in general, since the SDK
    // itself came from a CDN. This asks the plainest possible question of
    // the API's own host: if the SDK can be fetched but this cannot, the
    // problem is specific to api.anthropic.com from this network, not to
    // the app, the key or the image.
    t = Date.now();
    try {
      const probe = await fetch('https://api.anthropic.com/v1/models?limit=1', {
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01',
                   'anthropic-dangerous-direct-browser-access': 'true' },
      });
      log(`3. api host ..... reachable (http ${probe.status}, ${since(t)})`);
      if (probe.status === 401) log('   the host answered, but rejected the key.');
    } catch (err) {
      log(`3. api host ..... FAILED ${err.name}: ${err.message}`);
      log('   the SDK downloaded fine in step 2, so this browser can make');
      log('   cross-origin requests - but it cannot reach api.anthropic.com.');
      log('   Likely: a blocker or VPN, a network that filters it, iCloud');
      log('   Private Relay, or Lockdown Mode. Try mobile data instead of');
      log('   wifi: if it works there, the wifi network is the cause.');
      return lines.join('\n');
    }

    const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });

    t = Date.now();
    try {
      const counted = await client.messages.countTokens({
        model: getModel(), messages: [{ role: 'user', content: 'hi' }],
      });
      log(`4. sdk request .. ok (${counted.input_tokens} tokens, ${since(t)})`);
    } catch (err) {
      log(`4. sdk request .. FAILED ${err.name}: ${err.message}`);
      if (err.status) log(`   http status ${err.status}`);
      log(describeError(err) === 'ocrErrNetwork'
        ? '   the request never reached the API: network, or something blocking it.'
        : '   the API answered and refused. The status above says why.');
      return lines.join('\n');
    }

    t = Date.now();
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = '#000';
      ctx.fillRect(4, 4, 8, 8);
      const base64 = canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
      const reply = await client.messages.create({
        model: getModel(), max_tokens: 16,
        messages: [{ role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: base64 } },
          { type: 'text', text: 'Reply with the single word: ok' },
        ] }],
      });
      const text = (reply.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
      log(`5. image upload . ok (${since(t)}, replied ${JSON.stringify(text.slice(0, 20))})`);
      log('');
      log('All five steps passed, so scanning should work. If a photo still');
      log('fails, it is about that photo - size or format - not the setup.');
    } catch (err) {
      log(`5. image upload . FAILED ${err.name}: ${err.message}`);
      if (err.status) log(`   http status ${err.status}`);
      log('   steps 1-4 passed, so the key and the network are fine and it is');
      log('   sending the image that breaks.');
    }
    return lines.join('\n');
  }

  return {
    getKey, setKey, clearKey, hasKey, canScan, mergePages, carryForwardFor,
    prepareImage, scanImage, toSong, validate, describeError, diagnose,
    getModel, setModel, modelSpec, MODELS, compareModels, measure, keepAwake,
    promptFor, detectShape, SHAPE_SCHEMA, DETECT_PROMPT,
    getEffort, setEffort, EFFORTS,
    SCORE_SCHEMA, SYSTEM_PROMPT, MODEL, SDK_URL,
  };
})();

if (typeof module !== 'undefined') module.exports = ScoreOCR;
