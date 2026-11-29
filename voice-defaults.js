// Reference starting points for the manual voice-profile picker.
// These are typical published vocal ranges, not a measurement of any
// individual — always just a starting point for the user to adjust.
//
// Adult voice-type (fach) ranges: pitchdetector.com/vocal-range-chart,
// zoundroom.com/en/blog/voice-types-and-vocal-range, Wikipedia "Bass (voice type)".
// Child range: singing-bell.com/frequency-ranges-of-human-singing-voices
// (younger children ~D4-D5; older/trained children commonly cited as
// A3-A5 for boys and C4-C6 for girls pre-voice-change, which overlaps
// adult mezzo-soprano/soprano — used here as a single "unchanged voice"
// default since this is only a rough starting point).

const VOICE_DEFAULTS = {
  ageGroups: [
    { key: 'child', en: 'Child (before voice change)', zh: '儿童（变声前）' },
    { key: 'teen', en: 'Teen', zh: '青少年' },
    { key: 'adult', en: 'Adult', zh: '成人' },
  ],

  // Voice-type options shown when age group is 'teen' or 'adult'.
  //
  // primo/secondo are the two passaggi (换声点): chest voice below the primo,
  // mixed between the two, head above the secondo. The zone between them is
  // what "mixed voice" actually denotes.
  //
  // Sources: soprano, tenor and baritone from a voice-teacher passaggio chart
  // (yonamariemusic.com/yona/blog/291), with tenor cross-checked against a
  // choral handout giving primo C#4-E4 by subtype - that blog prints "D3" for
  // the tenor primo, which is implausibly low and contradicts its own handout,
  // so D4 is used here. Bass A3/D4 from Miller-derived pedagogy discussion
  // (csmusic.net/content/articles/pedagogy-101-5). Mezzo/alto is INTERPOLATED:
  // sources say lower voices sit one to two steps below the higher type, and
  // Miller's female charts weren't retrievable - treat it as the roughest row.
  voiceTypes: [
    { key: 'soprano', en: 'Soprano', zh: '女高音', low: 'C4', high: 'C6', primo: 'E4', secondo: 'F#5' },
    { key: 'mezzoAlto', en: 'Mezzo-Soprano / Alto', zh: '女中音/女低音', low: 'A3', high: 'A5', primo: 'D4', secondo: 'E5' },
    { key: 'tenor', en: 'Tenor', zh: '男高音', low: 'C3', high: 'C5', primo: 'D4', secondo: 'G4' },
    { key: 'baritone', en: 'Baritone', zh: '男中音', low: 'G2', high: 'G4', primo: 'B3', secondo: 'E4' },
    { key: 'bass', en: 'Bass', zh: '男低音', low: 'E2', high: 'E4', primo: 'A3', secondo: 'D4' },
  ],

  // Voice-type options shown when age group is 'child'.
  // No passaggio presets: an unchanged voice has no settled adult-style
  // passaggio, so leave these unset and let the mic test find them.
  childVoiceTypes: [
    { key: 'childTypical', en: 'Typical (unchanged voice)', zh: '典型（未变声）', low: 'A3', high: 'A5', primo: null, secondo: null },
  ],
};
