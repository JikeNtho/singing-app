// Checks the MusicXML importer. Every notation editor and sheet-music
// scanner can write this format, so one importer turns all of them into
// input paths - and unlike scanning, nothing here can misread a note,
// because nothing here reads an image.
//
// The cases that matter are the ones where a file holds MORE than the sung
// line: a piano part alongside the voice, chords under the melody, grace
// notes, a second voice. What is wanted is one line, and the rule is the
// same as the scanning prompt's - the part the lyrics are attached to.

global.XmlLite = require('./xml-lite.js');
global.Jianpu = require('./jianpu.js');
const X = global.XmlLite;
const MX = require('./musicxml.js');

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

// --- the xml reader ------------------------------------------------------

console.log('xml reading');
{
  const doc = X.parse('<a><b x="1"/><b x="2"/><c>  text  </c></a>');
  check('children by name', X.children(X.child(doc, 'a'), 'b').map((n) => n.attrs.x), ['1', '2']);
  check('text is trimmed', X.textOf(X.child(doc, 'a'), 'c'), 'text');
  check('a missing child is empty, not a crash', X.textOf(X.child(doc, 'a'), 'zz'), '');
  check('numbers fall back', X.numberOf(X.child(doc, 'a'), 'zz', 7), 7);

  // A DOCTYPE's internal subset can contain '>' - matching brackets, not
  // the next angle bracket, is what gets past it.
  const withDoctype = X.parse('<!DOCTYPE s [ <!ENTITY x "y> "> ]><s><t>ok</t></s>');
  check('a doctype with an internal subset is skipped', X.textOf(X.child(withDoctype, 's'), 't'), 'ok');

  check('cdata is taken literally', X.textOf(X.child(X.parse('<a><![CDATA[<b>]]></a>'), 'a')), '<b>');
  check('numeric entities', X.textOf(X.child(X.parse('<a>&#x4E2D;&#25991;</a>'), 'a')), '中文');

  const malformed = [
    ['<a><b></a>', /xml-mismatched-close/],
    ['<a>', /xml-unclosed/],
    ['</a>', /xml-stray-close/],
  ];
  malformed.forEach(([text, re]) => {
    let message = '';
    try { X.parse(text); } catch (err) { message = err.message; }
    check(`refuses ${JSON.stringify(text)}`, re.test(message), true);
  });
}

// --- a score ------------------------------------------------------------

function measure(number, body, extra = '') {
  return `<measure number="${number}">${extra}${body}</measure>`;
}
function note(step, octave, duration, lyric, extra = '') {
  const words = lyric
    ? `<lyric number="1"><syllabic>single</syllabic><text>${lyric}</text></lyric>`
    : '';
  return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch>`
    + `<duration>${duration}</duration><voice>1</voice>${extra}${words}</note>`;
}
const ATTRS = '<attributes><divisions>2</divisions>'
  + '<key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';

function score(parts) {
  return '<?xml version="1.0" encoding="UTF-8"?>'
    + '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">'
    + '<score-partwise version="4.0">'
    + '<work><work-title>Test Song</work-title></work>'
    + '<identification><creator type="composer">A Composer</creator></identification>'
    + '<part-list>' + parts.map((p) => `<score-part id="${p.id}"><part-name>${p.name}</part-name></score-part>`).join('') + '</part-list>'
    + parts.map((p) => `<part id="${p.id}">${p.body}</part>`).join('')
    + '</score-partwise>';
}

console.log('reading a simple song');
{
  const body = measure(1, note('G', 4, 2, '一') + note('A', 4, 2, '闪') + note('B', 4, 2, '一') + note('G', 4, 2, '闪'), ATTRS)
    + measure(2, note('C', 5, 4, '亮') + note('B', 4, 4, '晶'));
  const d = MX.parse(score([{ id: 'P1', name: 'Voice', body }]));

  check('key from the fifths', d.key_marking, '1=G');
  check('time signature', d.time_signature, '4/4');
  check('notation is staff', d.notation, 'staff');
  check('title from the file', d.suggestedTitle, 'Test Song');
  check('composer from the file', d.suggestedArtist, 'A Composer');

  const all = d.systems.flatMap((s) => s.events);
  check('six notes', all.length, 6);
  // In G major: G=1, A=2, B=3, C=4.
  check('pitches became degrees', all.map((e) => e.degree), [1, 2, 3, 1, 4, 3]);
  // divisions is 2, so a duration of 2 is one quarter = one beat.
  check('durations became beats', all.map((e) => e.beats), [1, 1, 1, 1, 2, 2]);
  check('lyrics line up', d.systems.map((s) => s.lyrics).join(''), '一闪一闪亮晶');
  check('each syllable claims one character',
    all.map((e) => e.lyric_span), [1, 1, 1, 1, 1, 1]);
  check('bar lines land on the last note of each measure',
    all.map((e) => e.bar_after), ['', '', '', '|', '', '|']);
}

console.log('a file holding more than the sung line');
{
  // The voice part is second and the piano is first, so position cannot be
  // the rule - the lyrics have to be.
  const piano = measure(1, note('C', 3, 8), ATTRS);
  const voice = measure(1, note('G', 4, 8, '啊'), ATTRS);
  const d = MX.parse(score([
    { id: 'P1', name: 'Piano', body: piano },
    { id: 'P2', name: 'Voice', body: voice },
  ]));
  check('the part with lyrics is taken', d.systems[0].lyrics, '啊');
  check('and the piano part is not', d.systems.flatMap((s) => s.events).length, 1);
  check('the report says which part', /Voice/.test(d.page_notes), true);
}

console.log('what is dropped from the chosen part');
{
  const body = measure(1,
    note('G', 4, 2, '一')
    // A chord note sounds with the one before it; the melody is the top of
    // the stack, so the others go.
    + '<note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice></note>'
    // A grace note has no duration and would corrupt every beat sum.
    + '<note><grace/><pitch><step>A</step><octave>4</octave></pitch><voice>1</voice></note>'
    + note('A', 4, 2, '闪')
    // A second voice is accompaniment.
    + '<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice></note>'
    + '<note><rest/><duration>4</duration><voice>1</voice></note>', ATTRS);
  const d = MX.parse(score([{ id: 'P1', name: 'V', body }]));
  const events = d.systems.flatMap((s) => s.events);
  check('chord, grace and second voice are all dropped', events.length, 3);
  check('what is left is melody then rest', events.map((e) => e.degree), [1, 2, 0]);
  check('the rest keeps its length', events[2].beats, 2);
  check('and takes no syllable', events[2].lyric_index, -1);
}

console.log('ties and held syllables');
{
  const body = measure(1,
    note('G', 4, 4, '长', '<tie type="start"/>')
    + note('G', 4, 4, '长', '<tie type="stop"/>'), ATTRS);
  const d = MX.parse(score([{ id: 'P1', name: 'V', body }]));
  const events = d.systems[0].events;
  // The exporter repeated the syllable on the second half of the tie; it
  // must not appear twice on the page.
  check('the syllable is written once', d.systems[0].lyrics, '长');
  check('both notes point at it', events.map((e) => e.lyric_index), [0, 0]);
  check('and the first is tied into the second', events[0].tie_to_next, true);
}

{
  // The same tie tag, but the two notes carry DIFFERENT words. Then it is
  // not one word held: it is two words, and swallowing the second loses a
  // syllable from the song. A scanner that reads a slur, or a plain pair of
  // repeated notes, as a tie lands exactly here -- 修炼爱情 came back from
  // a real scan with 想-念 and 不-了 each tagged as a tie.
  const body = measure(1,
    note('E', 4, 4, '想', '<tie type="start"/>')
    + note('E', 4, 4, '念', '<tie type="stop"/>'), ATTRS);
  const d = MX.parse(score([{ id: 'P1', name: 'V', body }]));
  const events = d.systems[0].events;
  check('both words are kept', d.systems[0].lyrics, '想念');
  check('each note takes its own', events.map((e) => e.lyric_index), [0, 1]);
  check('and each is one character', events.map((e) => e.lyric_span), [1, 1]);
}

{
  // A tied note with no syllable of its own is still a held note.
  const body = measure(1,
    note('G', 4, 4, '长', '<tie type="start"/>')
    + note('G', 4, 4, '', '<tie type="stop"/>'), ATTRS);
  const d = MX.parse(score([{ id: 'P1', name: 'V', body }]));
  check('a bare tied note holds the word', d.systems[0].lyrics, '长');
  check('and points back at it',
    d.systems[0].events.map((e) => e.lyric_index), [0, 0]);
}

console.log('line breaks');
{
  const measures = [1, 2, 3, 4, 5, 6].map((n) => measure(
    n, note('G', 4, 8, '啊'), n === 1 ? ATTRS : (n === 4 ? '<print new-system="yes"/>' : '')
  )).join('');
  const d = MX.parse(score([{ id: 'P1', name: 'V', body: measures }]));
  check('the file\'s own system breaks are used', d.systems.length, 2);
  check('broken where it said', d.systems.map((s) => s.events.length), [3, 3]);

  // Files exported for playback mark none, and one line of forty measures
  // is unreadable, so they are grouped.
  const plain = [1, 2, 3, 4, 5, 6].map((n) => measure(n, note('G', 4, 8, '啊'), n === 1 ? ATTRS : '')).join('');
  const g = MX.parse(score([{ id: 'P1', name: 'V', body: plain }]));
  check('without them, measures are grouped', g.systems.length, 2);
  check('four measures to a line', g.systems.map((s) => s.events.length), [4, 2]);
}

console.log('time signatures other than four-four');
{
  const six8 = '<attributes><divisions>2</divisions><key><fifths>0</fifths></key>'
    + '<time><beats>6</beats><beat-type>8</beat-type></time></attributes>';
  // Six eighth notes: one bar of 6/8. Each must count as one beat, not half.
  const body = measure(1, [1, 2, 3, 4, 5, 6].map(() => note('C', 4, 1, '啊')).join(''), six8);
  const d = MX.parse(score([{ id: 'P1', name: 'V', body }]));
  check('reported as 6/8', d.time_signature, '6/8');
  check('a bar sums to six', d.systems[0].events.reduce((a, e) => a + e.beats, 0), 6);
}

console.log('repeats');
{
  const body = measure(1, note('G', 4, 8, '啊')
    + '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>', ATTRS);
  const d = MX.parse(score([{ id: 'P1', name: 'V', body }]));
  check('a repeat barline is kept', d.systems[0].events[0].bar_after, ':|');
}

console.log('what it refuses');
{
  const cases = [
    ['<score-timewise/>', 'musicxml-timewise'],
    ['<html><body>no</body></html>', 'musicxml-not-a-score'],
    ['<score-partwise><part-list/></score-partwise>', 'musicxml-no-parts'],
  ];
  cases.forEach(([text, expected]) => {
    let message = '';
    try { MX.parse(text); } catch (err) { message = err.message; }
    check(`refuses ${expected}`, message, expected);
  });

  check('recognises a score', MX.looksLikeMusicXml('<?xml version="1.0"?>\n<score-partwise version="4.0">'), true);
  check('recognises one by its doctype',
    MX.looksLikeMusicXml('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN">'), true);
  check('does not claim a 简谱 paste', MX.looksLikeMusicXml('/key(Bb3)\n1_2_|'), false);
  check('spots a zipped .mxl by its header', MX.isCompressed(new Uint8Array([0x50, 0x4b, 3, 4])), true);
  check('and a plain file is not one', MX.isCompressed(new Uint8Array([0x3c, 0x3f, 0x78, 0x6d])), false);
}

// --- .mxl, the zipped form every editor exports by default --------------

async function mxlTests() {
  console.log('zipped .mxl files');
  const body = measure(1, note('G', 4, 8, '啊'), ATTRS);
  const xml = score([{ id: 'P1', name: 'V', body }]);
  const raw = new TextEncoder().encode(xml);

  // A zip entry, built by hand so the reader is tested against real bytes
  // rather than against another copy of my own assumptions.
  async function zipWith(name, method) {
    const data = method === 8
      ? new Uint8Array(await new Response(
          new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())
      : raw;
    const nameBytes = new TextEncoder().encode(name);
    const header = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(8, method, true);
    view.setUint32(18, data.length, true);
    view.setUint32(22, raw.length, true);
    view.setUint16(26, nameBytes.length, true);
    header.set(nameBytes, 30);
    const out = new Uint8Array(header.length + data.length);
    out.set(header, 0);
    out.set(data, header.length);
    return out;
  }

  const stored = await MX.textFrom(await zipWith('score.musicxml', 0));
  check('an uncompressed entry is read', stored.includes('score-partwise'), true);

  const deflated = await MX.textFrom(await zipWith('score.musicxml', 8));
  check('a deflated entry is inflated', deflated === xml, true);

  const parsed = MX.parse(deflated);
  check('and parses the same as the plain file', parsed.systems[0].lyrics, '啊');

  // A container's own metadata is not the score.
  let message = '';
  try { await MX.textFrom(await zipWith('META-INF/container.xml', 0)); } catch (err) { message = err.message; }
  check('META-INF is skipped, not mistaken for the score', message, 'mxl-no-score');

  console.log('');
  console.log(passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
}

mxlTests();
