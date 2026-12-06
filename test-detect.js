// Checks that a page is routed to the rules that apply to it, and that a
// PDF is recognised as one.
//
// The point of the first pass is that the transcriber stops having to work
// out which half of the instructions to ignore. So what is pinned here is
// that each kind of page gets its own rules and NOT the other kind's - a
// prompt that quietly grows back into one big everything-prompt would
// still pass a test that only checked the rules were present.

const OCR = require('./score-ocr.js');
const Pdf = require('./pdf-pages.js');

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

const has = (prompt, re) => re.test(prompt);
const JIANPU_RULE = /Dots ABOVE a number raise it an octave/;
const STAFF_RULE = /one sharp = 1=G/;
const MULTI_RULE = /whose notes the lyric characters sit under/;
const COMMON_RULE = /lyrics_simplified/;
const ESCAPE = /If this page is NOT the kind named above/;

console.log('routing a page to its own rules');
{
  const jianpu = OCR.promptFor({ notation: 'jianpu' });
  check('简谱 gets the 简谱 rules', has(jianpu, JIANPU_RULE), true);
  check('and not the staff ones', has(jianpu, STAFF_RULE), false);
  check('and not the multi-staff ones', has(jianpu, MULTI_RULE), false);

  const staff = OCR.promptFor({ notation: 'staff', multiStaff: false });
  check('a lead sheet gets the staff rules', has(staff, STAFF_RULE), true);
  check('and not the 简谱 ones', has(staff, JIANPU_RULE), false);
  // One staff means there is nothing to choose between, so the rules for
  // choosing are dead weight on the page that needs them least.
  check('and not the choose-a-staff rules', has(staff, MULTI_RULE), false);

  const piano = OCR.promptFor({ notation: 'staff', multiStaff: true });
  check('a piano score gets the staff rules', has(piano, STAFF_RULE), true);
  check('and the choose-a-staff rules', has(piano, MULTI_RULE), true);
  check('but still not the 简谱 ones', has(piano, JIANPU_RULE), false);

  check('every routed prompt keeps the shared rules',
    [jianpu, staff, piano].map((p) => has(p, COMMON_RULE)), [true, true, true]);
  check('and every one says what to do if the kind is wrong',
    [jianpu, staff, piano].map((p) => has(p, ESCAPE)), [true, true, true]);
}

console.log('when the kind is unknown');
{
  // No first pass, or it could not tell: send everything, which is what was
  // always sent before this existed. Better a long prompt than a wrong one.
  const unknown = OCR.promptFor(null);
  check('unknown gets the 简谱 rules', has(unknown, JIANPU_RULE), true);
  check('and the staff rules', has(unknown, STAFF_RULE), true);
  check('and the choose-a-staff rules', has(unknown, MULTI_RULE), true);
  check('mixed is treated the same', OCR.promptFor({ notation: 'mixed' }), unknown);
  check('so is an unrecognised value', OCR.promptFor({ notation: 'nonsense' }), unknown);
  check('SYSTEM_PROMPT is that everything prompt', OCR.SYSTEM_PROMPT, unknown);
}

console.log('the routed prompts are materially shorter');
{
  const full = OCR.SYSTEM_PROMPT.length;
  const jianpu = OCR.promptFor({ notation: 'jianpu' }).length;
  // Not a style point: every rule that does not apply is something the model
  // reads and must decide against before it starts.
  check('简谱 drops at least a third of it', jianpu < full * 0.67, true);
  check('a lead sheet too',
    OCR.promptFor({ notation: 'staff', multiStaff: false }).length < full * 0.67, true);
}

console.log('what the first pass is asked');
{
  const required = OCR.SHAPE_SCHEMA.required;
  check('it reports the notation', required.includes('notation'), true);
  check('and how many staves share a system', required.includes('staves_per_system'), true);
  check('and where the voice is', required.includes('voice_staff'), true);
  check('and whether the page is legible', required.includes('legibility'), true);
  check('every property is required',
    Object.keys(OCR.SHAPE_SCHEMA.properties).sort(), [...required].sort());
  // Structured outputs reject a schema that allows extra keys.
  check('the schema is closed', OCR.SHAPE_SCHEMA.additionalProperties, false);
  check('staves are an enum, since the schema language has no ranges',
    Array.isArray(OCR.SHAPE_SCHEMA.properties.staves_per_system.enum), true);
  // A detector that starts transcribing is no longer cheap.
  check('it is told not to transcribe', /Do not transcribe any notes/.test(OCR.DETECT_PROMPT), true);
}

console.log('recognising a PDF');
{
  check('by type', Pdf.isPdf({ type: 'application/pdf', name: 'x' }), true);
  check('by extension when the type is missing', Pdf.isPdf({ type: '', name: 'score.PDF' }), true);
  check('an image is not one', Pdf.isPdf({ type: 'image/jpeg', name: 'p.jpg' }), false);
  check('nothing is not one', Pdf.isPdf(null), false);
  // Pinned: a renderer that changed under the app would be a silent source
  // of wrong pages.
  check('the renderer version is pinned', /pdfjs-dist@\d+\.\d+\.\d+\//.test(Pdf.LIB_URL), true);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
