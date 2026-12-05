// Published lyrics, used only for their line breaks.
//
// A score's "lines" come from staff systems, which have nothing to do with
// sung phrases, and the score's own signals (printed spaces, rests) only go
// so far. Published lyrics are already broken where the singer phrases, so
// they are the better source - but only for the breaks. The words shown
// always stay the ones printed on the score, which matters because the
// score here is traditional and the lyrics database is simplified.

const Lyrics = (() => {
  const API = 'https://lrclib.net/api';

  async function fetchLines(title, artist) {
    const params = new URLSearchParams({ track_name: title, artist_name: artist });
    let data = null;

    try {
      const exact = await fetch(`${API}/get?${params}`);
      if (exact.ok) data = await exact.json();
    } catch (err) { /* fall through to search */ }

    if (!data) {
      const search = await fetch(`${API}/search?${new URLSearchParams({ q: `${title} ${artist}`.trim() })}`);
      if (!search.ok) throw new Error('lyrics-lookup-failed');
      const results = await search.json();
      data = (results || []).find((r) => r.plainLyrics) || null;
    }

    if (!data || !data.plainLyrics) throw new Error('lyrics-not-found');

    return {
      title: data.trackName || title,
      artist: data.artistName || artist,
      lines: data.plainLyrics
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
    };
  }

  // Strip anything that is not a sung character, so the two sides compare
  // like with like.
  function normalize(text) {
    return Array.from(String(text || ''))
      .filter((ch) => !/[\s\p{P}\p{S}]/u.test(ch))
      .join('');
  }

  // The score's characters in the form used for matching. The scanner
  // returns a simplified version alongside the printed one, so a
  // traditional score can be matched against a simplified lyrics database
  // character for character. Falls back to the printed text for songs
  // scanned before that existed, or entered by hand.
  function matchTextFor(song) {
    const lines = song.lines || [];
    const hasAll = lines.length && lines.every((l) => l.textSimplified);
    return lines.map((l) => (hasAll ? l.textSimplified : l.text) || '').join('');
  }

  // Where each published line starts, as an index into the score's own
  // character stream. With a simplified form on both sides this is an exact
  // match; without one it falls back to a longest common subsequence, where
  // characters written the same in both scripts act as anchors.
  function alignBreaks(scoreText, publishedLines) {
    const score = normalize(scoreText);
    const normalizedLines = publishedLines.map(normalize).filter(Boolean);
    const published = normalizedLines.join('');
    if (!score || !published) return { breaks: [], matchRatio: 0, lineTexts: normalizedLines };

    // published index -> score index, or null where that character has no
    // counterpart (a simplified/traditional difference, or an OCR slip).
    const map = Jianpu.buildIndexMap(published, score);
    const matched = map.filter((v) => v !== null).length;

    const breaks = [];
    let cursor = 0;
    normalizedLines.forEach((line, index) => {
      if (index > 0) {
        // Anchor to the END of the previous phrase rather than the start of
        // this one. The first character of a new line is often exactly the
        // one that differs between scripts (雖 vs 虽) and so has no anchor;
        // walking forward past it would leave it on the previous line.
        let lastMatched = -1;
        for (let i = cursor - 1; i >= 0 && lastMatched === -1; i--) {
          if (map[i] !== null) lastMatched = i;
        }

        let at;
        if (lastMatched === -1) {
          at = 0;
        } else {
          // Characters between the last anchor and this boundary are
          // unmatched; they correspond one-for-one, so carry that many
          // across before breaking.
          at = map[lastMatched] + 1 + (cursor - lastMatched - 1);
        }

        const previous = breaks.length ? breaks[breaks.length - 1] : 0;
        if (at > previous && at < score.length) breaks.push(at);
      }
      cursor += line.length;
    });

    return {
      breaks,
      matchRatio: matched / Math.max(1, Math.min(published.length, score.length)),
      lineTexts: normalizedLines,
    };
  }

  // Flattens every line of a song into one stream, so breaks computed
  // against the whole lyric can be applied regardless of how the scan
  // happened to divide it into staff systems.
  function flatten(song) {
    let text = '';
    // The simplified stream is built in step with the printed one, so the
    // two stay index-for-index aligned through a re-phrase and a second
    // re-phrase still has something to match on.
    let simplified = '';
    const notes = [];
    const annotations = [];

    (song.lines || []).forEach((line) => {
      const base = text.length;
      const lineText = line.text || '';
      const lineSimplified = Array.from(line.textSimplified || '');
      // Offsets are tracked against the normalized stream, since that is
      // what the alignment works in.
      const keptIndex = [];
      Array.from(lineText).forEach((ch, i) => {
        if (!/[\s\p{P}\p{S}]/u.test(ch)) {
          keptIndex[i] = text.length - base;
          text += ch;
          simplified += lineSimplified[i] || ch;
        } else keptIndex[i] = null;
      });

      const mapOffset = (utf16) => {
        const cp = Array.from(lineText.slice(0, utf16)).length;
        for (let i = cp; i < keptIndex.length; i++) if (keptIndex[i] != null) return base + keptIndex[i];
        return text.length;
      };

      (line.notes || []).forEach((note) => {
        notes.push({ ...note, gStart: mapOffset(note.cs), gEnd: Math.max(mapOffset(note.cs), mapOffset(note.ce)) });
      });
      Annotations.forLine(song, line.id).forEach((a) => {
        annotations.push({ ...a, gStart: mapOffset(a.startChar), gEnd: Math.max(mapOffset(a.startChar), mapOffset(a.endChar)) });
      });
    });

    return { text, simplified, notes, annotations };
  }

  // Rebuilds song.lines so each one is a sung phrase, carrying notes and
  // annotations across to whichever phrase holds their characters.
  function applyBreaks(song, breaks) {
    const flat = flatten(song);
    const bounds = [0, ...breaks.filter((b) => b > 0 && b < flat.text.length), flat.text.length];
    const unique = [...new Set(bounds)].sort((a, b) => a - b);

    const lines = [];
    const annotations = [];

    for (let i = 0; i < unique.length - 1; i++) {
      const start = unique[i];
      const end = unique[i + 1];
      const id = `ln-${i}-${SongDB.generateId()}`;
      const text = flat.text.slice(start, end);
      const textSimplified = flat.simplified.slice(start, end);

      const notes = flat.notes
        .filter((n) => (n.gStart < end && n.gEnd > start) || (n.gStart === n.gEnd && n.gStart >= start && n.gStart < end))
        .map(({ gStart, gEnd, ...note }) => ({
          ...note,
          cs: Math.max(0, Math.min(text.length, gStart - start)),
          ce: Math.max(0, Math.min(text.length, gEnd - start)),
        }));

      flat.annotations
        .filter((a) => a.gStart < end && a.gEnd > start)
        .forEach(({ gStart, gEnd, ...a }) => {
          annotations.push({
            ...a,
            lineId: id,
            startChar: Math.max(0, Math.min(text.length, gStart - start)),
            endChar: Math.max(0, Math.min(text.length, gEnd - start)),
          });
        });

      lines.push({ id, text, textSimplified, label: '', notes });
    }

    song.lines = lines;
    song.annotations = annotations;
    return song;
  }

  return { fetchLines, normalize, matchTextFor, alignBreaks, flatten, applyBreaks };
})();

if (typeof module !== 'undefined') module.exports = Lyrics;
