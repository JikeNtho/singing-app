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
  voiceTypes: [
    { key: 'soprano', en: 'Soprano', zh: '女高音', low: 'C4', high: 'C6' },
    { key: 'mezzoAlto', en: 'Mezzo-Soprano / Alto', zh: '女中音/女低音', low: 'A3', high: 'A5' },
    { key: 'tenor', en: 'Tenor', zh: '男高音', low: 'C3', high: 'C5' },
    { key: 'baritone', en: 'Baritone', zh: '男中音', low: 'G2', high: 'G4' },
    { key: 'bass', en: 'Bass', zh: '男低音', low: 'E2', high: 'E4' },
  ],

  // Voice-type options shown when age group is 'child'.
  childVoiceTypes: [
    { key: 'childTypical', en: 'Typical (unchanged voice)', zh: '典型（未变声）', low: 'A3', high: 'A5' },
  ],
};
