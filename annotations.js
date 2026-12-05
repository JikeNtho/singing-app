// Annotations on a lyric: placement syllables (发声位置辅助音), quick marks
// (换气口, 叹气, ...) and free text notes.
//
// All three anchor to a character range within a line, the same scheme the
// notes use, so Jianpu.remapSpans keeps them attached when lyrics are edited.

const Annotations = (() => {
  const PLACEMENT_KEY = 'singingAssistant.placementSyllables';
  const MARKS_KEY = 'singingAssistant.quickMarks';

  // Starting sets. Both are editable, because which syllables and marks a
  // singer uses is personal and no default list will fit everyone.
  const DEFAULT_PLACEMENT = ['ge', 'gi', 'fu', 'fei', 'na', 'neng', 'mi', 'ma'];

  const DEFAULT_MARKS = [
    { id: 'breath', glyph: 'V', zh: '换气口', en: 'Breath' },
    { id: 'sigh', glyph: '~', zh: '叹气', en: 'Sigh' },
    { id: 'ornament', glyph: '∿', zh: '转音/滑音', en: 'Ornament / slide' },
    { id: 'hold', glyph: '𝄐', zh: '停顿', en: 'Pause / hold' },
    { id: 'accent', glyph: '>', zh: '重音', en: 'Accent' },
    { id: 'dynamics', glyph: '<', zh: '弱起/渐强', en: 'Soft start / crescendo' },
  ];

  function readList(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed) && parsed.length ? parsed : fallback;
    } catch (err) {
      return fallback;
    }
  }

  function writeList(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (err) { /* ignore */ }
  }

  const placementSyllables = () => readList(PLACEMENT_KEY, DEFAULT_PLACEMENT);
  const setPlacementSyllables = (list) => writeList(PLACEMENT_KEY, list);
  const quickMarks = () => readList(MARKS_KEY, DEFAULT_MARKS);
  const setQuickMarks = (list) => writeList(MARKS_KEY, list);

  function markLabel(mark) {
    return I18N.getLang() === 'zh' ? mark.zh : mark.en;
  }

  // --- reading annotations off a song --------------------------------------

  function forLine(song, lineId) {
    return (song.annotations || []).filter((a) => a.lineId === lineId);
  }

  // Which annotations touch a given character range.
  function covering(song, lineId, startChar, endChar) {
    return forLine(song, lineId).filter(
      (a) => a.startChar < endChar && a.endChar > startChar
    );
  }

  function add(song, { lineId, startChar, endChar, type, value }) {
    const annotation = {
      id: `an-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      lineId, startChar, endChar, type, value,
      createdAt: new Date().toISOString(),
    };
    song.annotations = [...(song.annotations || []), annotation];
    return annotation;
  }

  function remove(song, id) {
    song.annotations = (song.annotations || []).filter((a) => a.id !== id);
  }

  return {
    DEFAULT_PLACEMENT, DEFAULT_MARKS,
    placementSyllables, setPlacementSyllables,
    quickMarks, setQuickMarks, markLabel,
    forLine, covering, add, remove,
  };
})();

if (typeof module !== 'undefined') module.exports = Annotations;
