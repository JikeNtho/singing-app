// Renders a song as 简谱: a row of notes above a row of lyric characters,
// each note colored by which register the active voice profile puts it in.
// Also handles tap-to-hear playback and transposition.
//
// Every (note, character) pair is one column, which is what makes a
// misaligned transcription visible at a glance - and what gives the editor
// a touch target later.

const ScoreView = (() => {
  // Bumped whenever playback changes, so the diagnostic can prove which
  // copy of this file the browser is actually running (caches lie).
  const BUILD = 'score-view 2026-12-05f';
  const DEFAULT_TEMPO = 72;
  const DEFAULT_NOTE_SECONDS = 0.6;

  let activeSong = null;
  let playTimers = [];
  let editMode = false;
  let hooks = {};
  const HIDE_KEY = 'singingAssistant.hideInstrumental';

  function hideInstrumental() {
    try { return localStorage.getItem(HIDE_KEY) === '1'; } catch (err) { return false; }
  }
  function setHideInstrumental(on) {
    try { localStorage.setItem(HIDE_KEY, on ? '1' : '0'); } catch (err) { /* ignore */ }
  }

  // Rests carry no word to practise. Hiding them is a reading choice, so it
  // changes the page and nothing else - the notes are untouched and
  // playback still leaves the pauses in.
  const HIDE_RESTS_KEY = 'singingAssistant.score.hideRests';
  function hideRests() {
    try { return localStorage.getItem(HIDE_RESTS_KEY) === '1'; } catch (err) { return false; }
  }
  function setHideRests(on) {
    try { localStorage.setItem(HIDE_RESTS_KEY, on ? '1' : '0'); } catch (err) { /* ignore */ }
  }

  // The other kind of column with no word under it: a note held on from
  // the one before (a melisma), and a note with no word at all. They are
  // real notes, so this is a reading choice like hiding rests - and it
  // belongs beside it, because between them they are every gap in the row
  // of words.
  const HIDE_BLANKS_KEY = 'singingAssistant.score.hideBlanks';
  function hideBlanks() {
    try { return localStorage.getItem(HIDE_BLANKS_KEY) === '1'; } catch (err) { return false; }
  }
  function setHideBlanks(on) {
    try { localStorage.setItem(HIDE_BLANKS_KEY, on ? '1' : '0'); } catch (err) { /* ignore */ }
  }

  // An intro or interlude has no words to practise, so it is noise in a
  // lyrics-first view - but it is still real music, so hide rather than drop.
  function isInstrumental(line) {
    return !String(line.text || '').trim();
  }

  const REVIEW_KEY = 'singingAssistant.reviewOnly';
  function reviewOnly() {
    try { return localStorage.getItem(REVIEW_KEY) === '1'; } catch (err) { return false; }
  }
  function setReviewOnly(on) {
    try { localStorage.setItem(REVIEW_KEY, on ? '1' : '0'); } catch (err) { /* ignore */ }
  }

  // A line worth a second look: the scanner was unsure, a check failed, or
  // it read no notes at all.
  function needsReview(line) {
    return Boolean(line.needsReview)
      || !(line.notes || []).length
      || (line.notes || []).some((n) => n.conf === 'low' || (n.warn || []).length);
  }

  // --- audio ---------------------------------------------------------------

  function stopPlayback() {
    playTimers.forEach((t) => clearTimeout(t));
    playTimers = [];
    document.querySelectorAll('.sv-col.playing').forEach((el) => el.classList.remove('playing'));
  }

  // An AudioContext created outside a user gesture starts suspended, and
  // resume() is asynchronous. Scheduling against currentTime before it has
  // actually resumed puts the whole envelope in the past, so the note plays
  // silently - which is exactly what "I clicked it and heard nothing" is.
  // Await the resume, then schedule a hair into the future.
  async function ensureRunningContext() {
    if (typeof PitchEngine.getAudioContext !== 'function') {
      throw new Error('pitch.js is a stale cached copy - hard-reload the page');
    }
    const ctx = PitchEngine.getAudioContext();
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch (err) {
        console.error('could not start audio', err);
      }
    }
    return ctx;
  }

  // A plain triangle tone with a short fade: enough to check a pitch by ear,
  // and no sample loading on a phone.
  async function playTone(hz, seconds) {
    if (!hz) return;
    const ctx = await ensureRunningContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = hz;
    // Start immediately rather than scheduling ahead, and keep the envelope
    // to a single fade-out. Every extra scheduled event is another way for
    // a note to end up silent, and none of them buy anything audible here.
    const now = ctx.currentTime;
    const end = now + seconds;
    gain.gain.setValueAtTime(0.25, now);
    gain.gain.linearRampToValueAtTime(0, end);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(end + 0.02);
  }

  function beatSeconds(song) {
    const tempo = song && song.tempo ? song.tempo : DEFAULT_TEMPO;
    return 60 / tempo;
  }

  function playNote(song, note) {
    const midi = Jianpu.noteToMidi(note, song.keyWritten, song.octaveShift, song.transposeSemis);
    if (midi == null) return;
    playTone(Jianpu.midiToHz(midi), Math.max(0.25, (note.beats || 1) * beatSeconds(song) * 0.9));
  }

  function playLine(song, line, lineEl) {
    stopPlayback();
    // Take hold of the audio context HERE, synchronously, while the tap
    // that called this is still the running gesture. Every note below is
    // played from a setTimeout callback, and a timer callback is not a
    // user gesture - so on iOS the context stayed suspended and the whole
    // line was silent, however healthy the graph looked. Tapping a single
    // note worked, because that one call is inside the handler.
    try {
      PitchEngine.getAudioContext();
    } catch (err) {
      // No audio on this device; the notes below will simply be silent.
    }
    let offsetMs = 0;
    (line.notes || []).forEach((note, index) => {
      const durationMs = (note.beats || 1) * beatSeconds(song) * 1000;
      playTimers.push(setTimeout(() => {
        playNote(song, note);
        const columns = lineEl.querySelectorAll('.sv-col');
        columns.forEach((c) => c.classList.remove('playing'));
        // By note index, not by position: with rests hidden there are fewer
        // columns than notes, and counting would light up the wrong word.
        const current = lineEl.querySelector(`.sv-col[data-note-index="${index}"]`);
        if (!current) return;
        current.classList.add('playing');
        // Keep the sounding note on screen, so a long song can be followed
        // without touching the phone while singing.
        const box = current.getBoundingClientRect();
        if (box.top < 90 || box.bottom > window.innerHeight - 120) {
          current.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }, offsetMs));
      offsetMs += durationMs;
    });
    playTimers.push(setTimeout(stopPlayback, offsetMs + 200));
  }

  // --- note glyphs ---------------------------------------------------------

  // Builds the printed form of a note: the digit, octave dots above or
  // below, an accidental, and the duration's underlines/dashes/dot.
  function noteGlyph(note) {
    const wrap = document.createElement('span');
    wrap.className = 'sv-note-glyph';

    const dotsAbove = document.createElement('span');
    dotsAbove.className = 'sv-dots sv-dots-above';
    dotsAbove.textContent = note.oct > 0 ? '•'.repeat(note.oct) : '';

    const core = document.createElement('span');
    core.className = 'sv-note-core';
    const parts = Jianpu.durationParts(note.beats || 1);
    const accidental = note.acc === 1 ? '♯' : note.acc === -1 ? '♭' : '';
    core.textContent = `${accidental}${note.deg}${parts.dot ? '·' : ''}`;
    if (parts.underlines > 0) core.classList.add(`sv-beam-${parts.underlines}`);

    const dotsBelow = document.createElement('span');
    dotsBelow.className = 'sv-dots sv-dots-below';
    dotsBelow.textContent = note.oct < 0 ? '•'.repeat(-note.oct) : '';

    wrap.append(dotsAbove, core, dotsBelow);

    // Dashes are their own columns visually, but belong to this note.
    if (parts.dashes > 0) {
      const dashes = document.createElement('span');
      dashes.className = 'sv-dashes';
      dashes.textContent = ' —'.repeat(parts.dashes);
      wrap.appendChild(dashes);
    }
    return wrap;
  }

  // --- rendering -----------------------------------------------------------

  // Where a line may wrap: a space printed in the lyrics, or a rest.
  //
  // Not at barlines. In 4/4 a barline falls every four beats, so breaking
  // there chopped sung phrases into measure-sized fragments. A rest is what
  // actually ends a phrase - it is where the singer breathes.
  function phraseBoundaryBefore(line, notes, index) {
    if (index === 0) return false;
    const previous = notes[index - 1];
    const current = notes[index];
    if (previous.deg === 0) return true;
    return /\s/.test((line.text || '').slice(previous.ce, current.cs));
  }

  // Several notes sung on one character (melisma) share its span. Only the
  // first should print the character; repeating it reads as though the
  // lyrics themselves were duplicated.
  function isMelismaContinuation(notes, index) {
    if (index === 0) return false;
    const previous = notes[index - 1];
    const current = notes[index];
    if (current.deg === 0) return false;
    return current.cs === previous.cs && current.ce === previous.ce;
  }

  function renderLine(song, line, profile) {
    const lineEl = document.createElement('div');
    lineEl.className = 'sv-line';
    lineEl.dataset.lineId = line.id;

    const strip = document.createElement('div');
    strip.className = 'sv-strip';

    // A line with lyrics but no notes must still show its words. Building
    // the row purely from notes means a failed transcription renders as a
    // blank strip, which hides the evidence needed to tell what went wrong.
    if (!(line.notes || []).length) {
      let group = null;
      Array.from(line.text || '').forEach((ch) => {
        if (/\s/.test(ch)) { group = null; return; }
        if (!group) {
          group = document.createElement('div');
          group.className = 'sv-phrase';
          strip.appendChild(group);
        }
        const col = document.createElement('div');
        col.className = 'sv-col sv-col-noteless';
        const noteCell = document.createElement('span');
        noteCell.className = 'sv-note';
        noteCell.textContent = '·';
        const letterCell = document.createElement('span');
        letterCell.className = 'sv-letter';
        const lyricCell = document.createElement('span');
        lyricCell.className = 'sv-lyric zone-unknown';
        lyricCell.textContent = ch;
        col.append(noteCell, letterCell, lyricCell);
        group.appendChild(col);
      });

      const flag = document.createElement('div');
      flag.className = 'sv-line-flag';
      flag.textContent = (line.text || '').length
        ? I18N.t('svNoNotesOnLine')
        : I18N.t('svEmptyLine');
      lineEl.appendChild(flag);
    }

    const notes = line.notes || [];
    const skipRests = hideRests();
    const skipBlanks = hideBlanks();
    let phrase = null;
    // A phrase made of nothing but rests is not a phrase. A phrase does not
    // shrink - that is what moves it down whole instead of squeezing it -
    // so a bar of silence standing alone claimed a whole row and pushed the
    // music below it. Silence belongs with the music it leads into.
    let phraseHasPitch = false;
    const startPhrase = () => {
      phrase = document.createElement('div');
      phrase.className = 'sv-phrase';
      strip.appendChild(phrase);
      return phrase;
    };

    notes.forEach((note, index) => {
      if (!phrase || (phraseBoundaryBefore(line, notes, index) && phraseHasPitch)) {
        startPhrase();
        phraseHasPitch = false;
      }
      if (note.deg !== 0) phraseHasPitch = true;
      // Hidden rests are not drawn at all. Playback still sounds the pauses:
      // this is about reading the words, not about changing the music.
      if (note.deg === 0 && skipRests) return;
      if (note.deg !== 0 && skipBlanks
        && !(line.text || '').slice(note.cs, note.ce)) return;
      if (note.deg !== 0 && skipBlanks && isMelismaContinuation(notes, index)) return;

      const col = document.createElement('button');
      col.type = 'button';
      // A rest carries no word and no pitch name, so it does not need a
      // column as wide as a sung character. Given how much of a pop score
      // is rests - a tenth of this one - letting them take full columns
      // pushed the words apart and spilled lines onto extra rows.
      col.className = note.deg === 0 ? 'sv-col sv-col-rest' : 'sv-col';
      col.dataset.noteIndex = String(index);

      const midi = Jianpu.noteToMidi(note, song.keyWritten, song.octaveShift, song.transposeSemis);
      const zone = Jianpu.zoneOf(midi, profile);
      const range = Jianpu.rangeFlag(midi, profile);

      // The 简谱 digit. It deliberately does NOT change when you transpose:
      // in 简谱 the number is a scale degree, so re-keying the song leaves
      // the numbers alone. The letter name below is what moves.
      // Rows above the note, each only rendered when something is there,
      // so an unannotated song stays clean.
      const touching = Annotations.covering(song, line.id, note.cs, note.ce);

      const placementCell = document.createElement('span');
      placementCell.className = 'sv-placement';
      placementCell.textContent = touching
        .filter((a) => a.type === 'placement').map((a) => a.value).join('/');

      const markCell = document.createElement('span');
      markCell.className = 'sv-mark';
      markCell.textContent = touching
        .filter((a) => a.type === 'mark').map((a) => a.value).join('');

      const noteCell = document.createElement('span');
      noteCell.className = 'sv-note';
      if (note.conf === 'low' || (note.warn || []).length) noteCell.classList.add('sv-unsure');
      noteCell.appendChild(noteGlyph(note));

      // The sounding pitch, which does follow transposition.
      const letterCell = document.createElement('span');
      letterCell.className = 'sv-letter';
      letterCell.textContent = midi == null
        ? ''
        : Jianpu.midiToName(midi, song.keyWritten && song.keyWritten.accidental === 'b');

      // Zone colouring lives on the lyric, so the colour sits on the word
      // you actually sing.
      const lyricCell = document.createElement('span');
      lyricCell.className = `sv-lyric zone-${zone || 'unknown'}`;
      if (range) lyricCell.classList.add(`sv-range-${range}`);
      // textContent, never innerHTML: lyrics come from OCR or the user.
      const continuesMelisma = isMelismaContinuation(notes, index);
      if (continuesMelisma) lyricCell.classList.add('sv-lyric-held');
      lyricCell.textContent = note.deg === 0 || continuesMelisma
        ? ''
        : (line.text || '').slice(note.cs, note.ce) || '';

      if (touching.some((a) => a.type === 'text')) col.classList.add('sv-has-note');
      col.append(placementCell, markCell, noteCell, letterCell, lyricCell);

      if (midi != null) {
        const label = `${Jianpu.midiToName(midi)} · ${I18N.t('sv' + (zone ? zone[0].toUpperCase() + zone.slice(1) : 'Unknown'))}`;
        col.title = label;
        col.setAttribute('aria-label', label);
      }
      col.addEventListener('click', () => {
        if (editMode && hooks.onEditNote) hooks.onEditNote(line, index);
        else playNote(song, note);
      });

      // Double-tap to annotate; the common action (hearing the note) stays
      // a single tap and stays immediate.
      //
      // It used to be press-and-hold, which is the same gesture the phone
      // itself uses to select text - so the browser's own copy menu came
      // up over the score. That is not something a page can win by
      // cancelling events; the gesture has to be a different one.
      // touch-action and the select rules in the stylesheet keep the
      // second tap from being read as zoom, and keep the callout away.
      col.addEventListener('dblclick', (event) => {
        event.preventDefault();
        stopPlayback();
        if (hooks.onAnnotate) hooks.onAnnotate(line, note.cs, note.ce);
      });
      // Right-click does it too, where there is a mouse.
      col.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        if (hooks.onAnnotate) hooks.onAnnotate(line, note.cs, note.ce);
      });
      phrase.appendChild(col);
    });

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'sv-play-line';
    playBtn.textContent = '▶';
    playBtn.title = I18N.t('svPlayLine');
    playBtn.setAttribute('aria-label', I18N.t('svPlayLine'));
    playBtn.addEventListener('click', () => playLine(song, line, lineEl));

    // Play and the line menu sit one above the other, as a matched pair:
    // they are the two things you do to a whole line, so they read as one
    // control rather than as a button with something tacked beside it.
    const lineButtons = document.createElement('div');
    lineButtons.className = 'sv-line-buttons';
    lineButtons.appendChild(playBtn);
    lineEl.append(strip, lineButtons);

    // The line's actions live behind one button next to play. It is shown
    // in BOTH modes: hiding it until edit mode is on made it unfindable -
    // reloading the page turns edit mode off, and then the only way back to
    // "fix the words on this line" was to know about a toggle elsewhere.
    {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'sv-line-edit';
      more.textContent = '⋯';
      more.title = I18N.t('seLineActions');
      more.setAttribute('aria-label', I18N.t('seLineActions'));
      more.addEventListener('click', async () => {
        const choice = await Dialog.menu(I18N.t('seLineActions'), [
          { key: 'lyrics', label: I18N.t('seEditLyrics') },
          { key: 'split', label: I18N.t('seSplitLine') },
          { key: 'left', label: '◀ ' + I18N.t('seShiftAll') },
          { key: 'right', label: I18N.t('seShiftAll') + ' ▶' },
        ]);
        if (choice === 'lyrics' && hooks.onEditLyrics) hooks.onEditLyrics(line);
        if (choice === 'split' && hooks.onSplitLine) hooks.onSplitLine(line);
        // The dominant OCR error is an off-by-one that runs to the end of
        // the line, so shifting everything after a point is a line action,
        // not something buried in a per-note sheet.
        if (choice === 'left' && hooks.onShiftAll) hooks.onShiftAll(line, -1);
        if (choice === 'right' && hooks.onShiftAll) hooks.onShiftAll(line, 1);
      });
      lineButtons.appendChild(more);
    }

    const textNotes = Annotations.forLine(song, line.id).filter((a) => a.type === 'text');
    if (textNotes.length) {
      const list = document.createElement('div');
      list.className = 'sv-text-notes';
      textNotes.forEach((a) => {
        const chip = document.createElement('div');
        chip.className = 'note-chip';
        const quote = document.createElement('span');
        quote.className = 'note-chip-quote';
        quote.textContent = `"${(line.text || '').slice(a.startChar, a.endChar)}"`;
        const body = document.createElement('span');
        body.textContent = ` ${a.value}`;
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'note-chip-delete';
        del.textContent = '✕';
        del.addEventListener('click', () => hooks.onRemoveAnnotation && hooks.onRemoveAnnotation(a.id));
        chip.append(quote, body, del);
        list.appendChild(chip);
      });
      lineEl.appendChild(list);
    }


    return lineEl;
  }

  function renderHeader(song, profile, container, onChange) {
    const header = document.createElement('div');
    header.className = 'sv-header';

    const titleEl = document.createElement('div');
    titleEl.className = 'sv-title';
    titleEl.textContent = [song.title, song.artist].filter(Boolean).join(' — ');

    const keyRow = document.createElement('div');
    keyRow.className = 'sv-key-row';

    const sounding = song.keyWritten
      ? Jianpu.soundingKeyFromSemis(song.keyWritten, song.transposeSemis || 0)
      : null;

    const keyLabel = document.createElement('span');
    keyLabel.className = 'sv-key';
    keyLabel.textContent = sounding ? Jianpu.formatKeyMark(sounding) : '—';

    const down = document.createElement('button');
    down.type = 'button';
    down.textContent = '−';
    down.title = I18N.t('svTransposeDown');
    down.addEventListener('click', () => onChange((song.transposeSemis || 0) - 1));

    const up = document.createElement('button');
    up.type = 'button';
    up.textContent = '+';
    up.title = I18N.t('svTransposeUp');
    up.addEventListener('click', () => onChange((song.transposeSemis || 0) + 1));

    const offset = document.createElement('span');
    offset.className = 'sv-offset';
    const semis = song.transposeSemis || 0;
    offset.textContent = semis === 0
      ? I18N.t('svOriginalKey')
      : `${semis > 0 ? '+' : ''}${semis}`;

    keyRow.append(down, keyLabel, up, offset);

    const profileEl = document.createElement('div');
    profileEl.className = 'sv-profile hint small';
    if (!profile) {
      profileEl.textContent = I18N.t('svNoProfile');
    } else if (!profile.primoFrequency || !profile.secondoFrequency) {
      profileEl.textContent = I18N.t('svProfileIncomplete');
    } else {
      profileEl.textContent = `${profile.name} · ${profile.primoNote || '?'} / ${profile.secondoNote || '?'}`;
    }

    const controls = document.createElement('div');
    controls.className = 'sv-controls';

    // Switching voice profile from the song itself: comparing how a song
    // sits in two different profiles is the whole point of having several,
    // and making that a trip to another tab defeats it.
    const profiles = Profiles.list();
    if (profiles.length) {
      const label = document.createElement('span');
      label.className = 'hint small';
      label.textContent = I18N.t('svProfileLabel');
      const select = document.createElement('select');
      profiles.forEach((p) => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.name;
        select.appendChild(opt);
      });
      select.value = Profiles.getActiveId() || profiles[0].id;
      select.addEventListener('change', () => {
        Profiles.setActiveId(select.value);
        if (hooks.onProfileChange) hooks.onProfileChange();
      });
      controls.append(label, select);
    }

    if (hooks.onRephrase) {
      const rephrase = document.createElement('button');
      rephrase.type = 'button';
      rephrase.textContent = I18N.t('lyRephrase');
      rephrase.title = I18N.t('lyRephraseHint');
      rephrase.addEventListener('click', () => hooks.onRephrase());
      controls.appendChild(rephrase);
    }

    const reviewCount = (song.lines || []).filter(needsReview).length;
    if (reviewCount) {
      const only = document.createElement('button');
      only.type = 'button';
      const on = reviewOnly();
      only.className = on ? 'active' : '';
      only.textContent = (on ? I18N.t('svShowAllLines') : I18N.t('svOnlyNeedingReview'))
        + ` (${reviewCount})`;
      only.addEventListener('click', () => {
        setReviewOnly(!reviewOnly());
        if (hooks.onProfileChange) hooks.onProfileChange();
      });
      controls.appendChild(only);
    }

    const instrumentalCount = (song.lines || []).filter(isInstrumental).length;
    if (instrumentalCount) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      const on = hideInstrumental();
      toggle.className = on ? 'active' : '';
      toggle.textContent = (on ? I18N.t('svShowInstrumental') : I18N.t('svHideInstrumental'))
        + ` (${instrumentalCount})`;
      toggle.addEventListener('click', () => {
        setHideInstrumental(!hideInstrumental());
        if (hooks.onProfileChange) hooks.onProfileChange();
      });
      controls.appendChild(toggle);
    }

    const restCount = (song.lines || [])
      .reduce((n, l) => n + (l.notes || []).filter((x) => x.deg === 0).length, 0);
    if (restCount) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      const on = hideRests();
      toggle.className = on ? 'active' : '';
      toggle.textContent = (on ? I18N.t('svShowRests') : I18N.t('svHideRests'))
        + ` (${restCount})`;
      toggle.addEventListener('click', () => {
        setHideRests(!hideRests());
        if (hooks.onProfileChange) hooks.onProfileChange();
      });
      controls.appendChild(toggle);
    }

    const blankCount = (song.lines || []).reduce((n, l) => {
      const ns = l.notes || [];
      return n + ns.filter((x, i) => x.deg !== 0
        && (!(l.text || '').slice(x.cs, x.ce) || isMelismaContinuation(ns, i))).length;
    }, 0);
    if (blankCount) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      const on = hideBlanks();
      toggle.className = on ? 'active' : '';
      toggle.textContent = (on ? I18N.t('svShowBlanks') : I18N.t('svHideBlanks'))
        + ` (${blankCount})`;
      toggle.addEventListener('click', () => {
        setHideBlanks(!hideBlanks());
        if (hooks.onProfileChange) hooks.onProfileChange();
      });
      controls.appendChild(toggle);
    }

    const hint = document.createElement('p');
    hint.className = 'sv-annotate-hint hint small';
    hint.textContent = I18N.t('svAnnotateHint');

    header.append(titleEl, keyRow, profileEl, controls, hint);
    container.appendChild(header);
  }

  // What the scanner said about this page, kept on screen rather than shown
  // once in a dialog - it is the only record of what it could not encode.
  function renderScanReport(song, container) {
    const source = song.source || {};
    // An import gets the same report: it carries the same counts, and the
    // "which lines need checking" summary is the point of it either way.
    if (!['ocr', 'jianpu-text', 'musicxml'].includes(source.type)) return;

    const lineNotes = (song.lines || [])
      .map((l, i) => (l.reviewNote ? `${I18N.t('svLine')} ${i + 1}: ${l.reviewNote}` : ''))
      .filter(Boolean);
    const needing = (song.lines || []).filter((l) => l.needsReview).length;
    const noteless = (song.lines || []).filter((l) => !(l.notes || []).length).length;

    const box = document.createElement('details');
    box.className = 'sv-scan-report';
    if (noteless) box.open = true;

    const summary = document.createElement('summary');
    summary.textContent = `${I18N.t('svScanReport')}`
      + (needing ? ` · ${needing} ${I18N.t('sbLinesNeedReview')}` : '');
    box.appendChild(summary);

    const add = (text, cls) => {
      if (!text) return;
      const p = document.createElement('p');
      p.className = cls || 'hint small';
      p.textContent = text;
      box.appendChild(p);
    };

    if (noteless) add(`${noteless} ${I18N.t('svLinesWithoutNotes')}`, 'error');
    if (source.notation && source.notation !== 'jianpu') {
      add(`${I18N.t('svNotationLabel')} ${I18N.t('svNotation_' + source.notation)}`);
    }
    if (source.detected) {
      const d = source.detected;
      add(`${I18N.t('svDetected')} ${d.notation} · ${d.staves} ${I18N.t('svStaves')}`
        + (d.legibility && d.legibility !== 'good' ? ` · ${d.legibility}` : ''));
      if (d.note) add(d.note);
    }
    if (source.importedFrom) add(`${I18N.t('svImportedFrom')} ${source.importedFrom}`);
    if (source.model) add(`${I18N.t('svScannedBy')} ${source.model}${source.effort ? ' · ' + source.effort : ''}`);
    if (source.pages > 1) {
      add(`${source.pages} ${I18N.t('svPagesMerged')}`
        + (source.reorderedByPageNumber ? ` · ${I18N.t('svPagesReordered')}` : ''));
    }
    add(source.pageNotes ? `${I18N.t('sbScannerNotes')} ${source.pageNotes}` : '');
    lineNotes.forEach((n) => add(n));
    add(`${I18N.t('svOverallConfidence')} ${source.overallConfidence || '?'}`);

    if (source.raw) {
      const rawBox = document.createElement('details');
      rawBox.className = 'sv-raw';
      const rawSummary = document.createElement('summary');
      rawSummary.textContent = I18N.t('svRawResponse');
      const pre = document.createElement('pre');
      pre.className = 'audio-report';
      pre.textContent = JSON.stringify(source.raw, null, 1);
      rawBox.append(rawSummary, pre);
      box.appendChild(rawBox);
    }

    container.appendChild(box);
  }

  function renderLegend(container) {
    const legend = document.createElement('div');
    legend.className = 'sv-legend';
    [['chest', 'svChest'], ['mixed', 'svMixed'], ['head', 'svHead']].forEach(([zone, key]) => {
      const item = document.createElement('span');
      item.className = 'sv-legend-item';
      const swatch = document.createElement('span');
      swatch.className = `sv-swatch zone-${zone}`;
      const label = document.createElement('span');
      label.textContent = I18N.t(key);
      item.append(swatch, label);
      legend.appendChild(item);
    });
    container.appendChild(legend);
  }

  // Renders `song` into `container`. `onChange(newTransposeSemis)` is called
  // when the user transposes, so the caller can persist and re-render.
  function render(song, container, options) {
    const opts = options || {};
    stopPlayback();
    activeSong = song;
    editMode = Boolean(opts.editMode);
    hooks = opts;
    container.textContent = '';

    const profile = Profiles.getActive();
    renderHeader(song, profile, container, opts.onTranspose || (() => {}));
    renderScanReport(song, container);
    renderLegend(container);

    const body = document.createElement('div');
    body.className = 'sv-body';
    const hiding = hideInstrumental();
    const filtering = reviewOnly() && (song.lines || []).some(needsReview);
    let hidden = 0;
    (song.lines || []).forEach((line) => {
      if (filtering && !needsReview(line)) { hidden++; return; }
      if (hiding && isInstrumental(line)) { hidden++; return; }
      body.appendChild(renderLine(song, line, profile));
    });
    container.appendChild(body);

    if (hidden) {
      const note = document.createElement('p');
      note.className = 'sv-hidden-note';
      note.textContent = `${hidden} ${I18N.t(reviewOnly() ? 'svLinesHidden' : 'svInstrumentalHidden')}`;
      container.appendChild(note);
    }

    if (editMode && hooks.onAddLine) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'se-add-line';
      add.textContent = '＋ ' + I18N.t('seAddLine');
      add.addEventListener('click', () => hooks.onAddLine());
      container.appendChild(add);
    }

    if (!(song.lines || []).length) {
      const empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = I18N.t('svEmptySong');
      container.appendChild(empty);
    }
  }

  // Diagnostic for "I pressed it and heard nothing". Reports what the audio
  // stack is actually doing, since none of it is visible from the outside.
  // The clock check matters most: a context can report "running" while its
  // currentTime never advances, which is silent but looks fine.
  async function selfTest(reportEl) {
    const lines = [];
    const log = (k, v) => {
      lines.push(`${String(k).padEnd(20)}: ${v}`);
      reportEl.textContent = lines.join('\n');
    };

    log('build', BUILD);
    const Ctor = window.AudioContext || window.webkitAudioContext;
    log('AudioContext', Ctor ? 'available' : 'MISSING');
    if (!Ctor) return;

    log('pitch.js build', PitchEngine.BUILD || 'OLD CACHED COPY (no build marker)');
    if (typeof PitchEngine.getAudioContext !== 'function') {
      log('verdict', 'pitch.js is a stale cached copy - hard-reload the page');
      return;
    }

    let ctx;
    try {
      ctx = PitchEngine.getAudioContext();
    } catch (err) {
      log('getAudioContext threw', err.message);
      return;
    }

    log('state before resume', ctx.state);
    try {
      await ctx.resume();
    } catch (err) {
      log('resume threw', err.message);
    }
    log('state after resume', ctx.state);
    log('sampleRate', ctx.sampleRate);
    // 0 means the context has no usable output - the single most useful
    // number here, and it can be 0 while everything else looks healthy.
    log('output channels', ctx.destination.maxChannelCount);

    // The simplest possible tone: no gain node, no envelope, no scheduling.
    // If this is silent but the numbers above look fine, the problem is
    // where the context's output is being routed, not in our code.
    try {
      const bare = ctx.createOscillator();
      bare.frequency.value = 880;
      bare.connect(ctx.destination);
      bare.start();
      bare.stop(ctx.currentTime + 0.4);
      log('bare 880Hz tone', 'started (should beep now)');
    } catch (err) {
      log('bare tone threw', err.message);
    }
    await new Promise((r) => setTimeout(r, 700));

    const t0 = ctx.currentTime;
    log('currentTime', t0.toFixed(3));

    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 440;
      const start = ctx.currentTime + 0.05;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.3, start + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.0);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 1.05);
      log('scheduled 440Hz at', start.toFixed(3));
      osc.onended = () => log('oscillator ended', 'yes (it did run)');
    } catch (err) {
      log('scheduling threw', err.message);
      return;
    }

    await new Promise((r) => setTimeout(r, 1400));
    const t1 = ctx.currentTime;
    log('currentTime after 1.4s', t1.toFixed(3));
    log('clock advanced by', (t1 - t0).toFixed(3) + (t1 - t0 > 1 ? '  (clock is running)' : '  *** CLOCK IS STUCK ***'));
    log('state at end', ctx.state);
    log('verdict', t1 - t0 > 1 && ctx.state === 'running'
      ? 'audio stack is working - if you heard nothing, check tab mute / output device'
      : 'audio stack is NOT running - this is the bug');

    // Everything above says the stack LOOKS healthy. None of it can tell a
    // working tone from a muted one, which is the whole question when the
    // report reads fine and the phone is silent. So measure the samples.
    await measureOutput(log);
  }

  // Two measurements, and the pair of answers says where the fault is.
  //
  //   offline  - the same oscillator and envelope the app plays, rendered
  //              into a buffer. Pure arithmetic, no device involved. Zero
  //              here means the bug is in this code.
  //   live     - a real tone through the real context, tapped on its way
  //              to the speakers. Zero here while offline is fine means
  //              the context is not running the graph.
  //
  // Both non-zero and still nothing audible puts it past the web page: the
  // ring/silent switch on an iPhone (Safari obeys it for Web Audio), the
  // volume, or another output such as a Bluetooth device.
  async function measureOutput(log) {
    const peakOf = (data) => {
      let peak = 0;
      for (let i = 0; i < data.length; i++) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
      return peak;
    };

    try {
      const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!Offline) {
        log('offline render', 'not supported here');
      } else {
        const rate = 44100;
        const off = new Offline(1, rate, rate);
        const osc = off.createOscillator();
        const gain = off.createGain();
        osc.type = 'triangle';
        osc.frequency.value = 440;
        gain.gain.setValueAtTime(0.25, 0);
        gain.gain.linearRampToValueAtTime(0, 0.5);
        osc.connect(gain);
        gain.connect(off.destination);
        osc.start();
        osc.stop(0.52);
        const buffer = await off.startRendering();
        const peak = peakOf(buffer.getChannelData(0));
        log('offline peak', peak.toFixed(4)
          + (peak > 0.01 ? '  (the tone itself is fine)' : '  *** SILENT IN CODE ***'));
      }
    } catch (err) {
      log('offline render threw', err.message);
    }

    try {
      const ctx = PitchEngine.getAudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      const probe = new Float32Array(analyser.fftSize);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 440;
      gain.gain.setValueAtTime(0.25, ctx.currentTime);
      osc.connect(gain);
      // The analyser taps the signal; the speakers still get it.
      gain.connect(analyser);
      gain.connect(ctx.destination);
      osc.start();

      let peak = 0;
      for (let i = 0; i < 12; i++) {
        await new Promise((r) => setTimeout(r, 40));
        analyser.getFloatTimeDomainData(probe);
        const p = peakOf(probe);
        if (p > peak) peak = p;
      }
      osc.stop();
      log('live peak', peak.toFixed(4));
      log('verdict', peak > 0.01
        ? 'sound IS reaching the output - so check the phone: the ring/silent '
          + 'switch (Safari obeys it), the volume, or a Bluetooth device'
        : '*** NO SIGNAL at the output - this is a bug in the app ***');
    } catch (err) {
      log('live measurement threw', err.message);
    }
  }

  return { render, stopPlayback, playNote, playLine, selfTest, BUILD, getActiveSong: () => activeSong };
})();
