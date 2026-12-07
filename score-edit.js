// The score editor: a bottom sheet for changing one note, lyric-line
// editing with span remapping, and the alignment controls.
//
// This is also the manual-entry path - a song typed by hand goes through
// exactly the same screens as a scanned one, so there is only one editing
// model to learn, and only one to maintain.

const ScoreEdit = (() => {
  let song = null;
  let onCommit = null;          // called after every change, for autosave
  let sheet = null;

  // --- commit + undo -------------------------------------------------------

  let undoSnapshot = null;
  let undoTimer = null;

  function snapshot() {
    return JSON.parse(JSON.stringify({ lines: song.lines, annotations: song.annotations }));
  }

  // The snapshot must be taken BEFORE the mutation, or undo restores the
  // state the edit just created. Wrapping every edit in one helper is what
  // makes that impossible to get wrong.
  function applyEdit(label, mutate) {
    const before = snapshot();
    mutate();
    undoSnapshot = before;
    if (onCommit) onCommit();
    showUndo(label);
  }

  // Changes apply immediately; a short-lived Undo is less friction than an
  // OK/Cancel on every edit, and the result is audible straight away.
  function showUndo(label) {
    let bar = document.getElementById('se-undo');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'se-undo';
      bar.className = 'se-undo';
      document.body.appendChild(bar);
    }
    bar.textContent = '';
    const text = document.createElement('span');
    text.textContent = label || I18N.t('seChanged');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = I18N.t('seUndo');
    btn.addEventListener('click', () => {
      if (undoSnapshot) {
        song.lines = undoSnapshot.lines;
        song.annotations = undoSnapshot.annotations;
        undoSnapshot = null;
        if (onCommit) onCommit();
      }
      bar.remove();
    });
    bar.append(text, btn);
    bar.hidden = false;

    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => {
      undoSnapshot = null;
      if (bar.parentNode) bar.remove();
    }, 6000);
  }

  // --- the note sheet ------------------------------------------------------

  function closeSheet() {
    if (sheet && sheet.parentNode) sheet.remove();
    sheet = null;
    if (backdrop && backdrop.parentNode) backdrop.remove();
    backdrop = null;
    stopFitting();
  }

  // --- putting the sheet where it can actually be seen ---------------------
  //
  // The sheet is fixed to the bottom of the window. On iOS Safari a fixed
  // element's bottom is the bottom of the LAYOUT viewport, which runs on
  // behind the browser's own toolbar - so the lower rows were drawn where
  // nobody can see them. And because the sheet's content still fitted
  // inside its max-height, overflow never engaged, so there was nothing to
  // scroll and no way to reach them: the sheet looked cut off and dead.
  //
  // CSS alone cannot say this. dvh fixes a box that is too TALL; this box
  // was never too tall, it was too LOW. visualViewport is the only thing
  // that reports what is actually on screen, so the sheet is placed and
  // capped from it, and re-placed when the toolbar slides away or the
  // keyboard opens.
  let detachFit = null;
  let backdrop = null;

  function fitSheet() {
    if (!sheet) return;
    const vv = window.visualViewport;
    // No visualViewport (older browsers, and every desktop case we can
    // test): the CSS is already right, so leave it alone.
    if (!vv) return;
    // Anchored to the top of what is visible, and no taller. Both matter:
    // the top so the first rows are never under a toolbar, the height so
    // that when there is more than fits, overflow engages and the rest can
    // be scrolled to.
    sheet.style.top = `${Math.round(vv.offsetTop)}px`;
    sheet.style.height = `${Math.round(vv.height)}px`;
  }

  // Dims the score and gives somewhere to tap to dismiss - a side panel
  // covers less of the page than a sheet did, so the way out has to be
  // obvious without hunting for the close button.
  function showBackdrop() {
    if (backdrop) return;
    backdrop = document.createElement('div');
    backdrop.className = 'se-backdrop';
    backdrop.addEventListener('click', () => closeSheet());
    document.body.appendChild(backdrop);
  }

  function startFitting() {
    showBackdrop();
    fitSheet();
    const vv = window.visualViewport;
    if (!vv || detachFit) return;
    const handler = () => fitSheet();
    vv.addEventListener('resize', handler);
    vv.addEventListener('scroll', handler);
    detachFit = () => {
      vv.removeEventListener('resize', handler);
      vv.removeEventListener('scroll', handler);
      detachFit = null;
    };
  }

  function stopFitting() {
    if (detachFit) detachFit();
  }

  function buttonRow(parent, className) {
    const row = document.createElement('div');
    row.className = `se-row ${className || ''}`;
    parent.appendChild(row);
    return row;
  }

  function choiceButton(row, label, isActive, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'se-choice' + (isActive ? ' active' : '');
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    row.appendChild(btn);
    return btn;
  }

  function openNoteSheet(line, noteIndex) {
    closeSheet();
    const note = line.notes[noteIndex];
    if (!note) return;

    sheet = document.createElement('div');
    sheet.className = 'se-sheet';

    const rerender = () => {
      const scrollY = window.scrollY;
      openNoteSheet(line, noteIndex);
      if (onCommit) onCommit();
      window.scrollTo(0, scrollY);
    };

    // Header: what this note currently is, in both notations, plus audition.
    const head = document.createElement('div');
    head.className = 'se-head';
    const midi = Jianpu.noteToMidi(note, song.keyWritten, song.octaveShift, song.transposeSemis);
    const zone = Jianpu.zoneOf(midi, Profiles.getActive());
    const title = document.createElement('span');
    title.className = 'se-head-title';
    title.textContent = note.deg === 0
      ? I18N.t('seRest')
      : `${note.deg} → ${midi == null ? '?' : Jianpu.midiToName(midi)}`
        + (zone ? ` · ${I18N.t('sv' + zone[0].toUpperCase() + zone.slice(1))}` : '');

    const audition = document.createElement('button');
    audition.type = 'button';
    audition.className = 'se-audition';
    audition.textContent = '▶ ' + I18N.t('seAudition');
    audition.addEventListener('click', () => ScoreView.playNote(song, note));

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'se-close';
    close.textContent = '✕';
    close.setAttribute('aria-label', I18N.t('seClose'));
    close.addEventListener('click', closeSheet);

    head.append(title, audition, close);
    sheet.appendChild(head);

    // Degree, 0 (rest) through 7.
    const degLabel = document.createElement('div');
    degLabel.className = 'se-label';
    degLabel.textContent = I18N.t('seDegree');
    sheet.appendChild(degLabel);
    const degRow = buttonRow(sheet);
    [0, 1, 2, 3, 4, 5, 6, 7].forEach((d) => {
      choiceButton(degRow, String(d), note.deg === d, () => {
        applyEdit(I18N.t('seDegree'), () => { note.deg = d; });
        rerender();
      });
    });

    // Octave dots.
    const octLabel = document.createElement('div');
    octLabel.className = 'se-label';
    octLabel.textContent = I18N.t('seOctave');
    sheet.appendChild(octLabel);
    const octRow = buttonRow(sheet);
    [-2, -1, 0, 1, 2].forEach((o) => {
      const glyph = o === 0 ? '•' : (o > 0 ? '•'.repeat(o) + '↑' : '•'.repeat(-o) + '↓');
      choiceButton(octRow, glyph, (note.oct || 0) === o, () => {
        applyEdit(I18N.t('seOctave'), () => { note.oct = o; });
        rerender();
      });
    });

    // Accidental.
    const accLabel = document.createElement('div');
    accLabel.className = 'se-label';
    accLabel.textContent = I18N.t('seAccidental');
    sheet.appendChild(accLabel);
    const accRow = buttonRow(sheet);
    [[-1, '♭'], [0, '♮'], [1, '♯']].forEach(([value, glyph]) => {
      choiceButton(accRow, glyph, (note.acc || 0) === value, () => {
        applyEdit(I18N.t('seAccidental'), () => { note.acc = value; });
        rerender();
      });
    });

    // Duration, shown as the printed glyph so it matches the score.
    const durLabel = document.createElement('div');
    durLabel.className = 'se-label';
    durLabel.textContent = I18N.t('seDuration');
    sheet.appendChild(durLabel);
    const durRow = buttonRow(sheet, 'se-row-wrap');
    Jianpu.DURATIONS.forEach((d) => {
      const digit = note.deg === 0 ? '0' : String(note.deg);
      const glyph = '_'.repeat(d.underlines) + digit + (d.dot ? '·' : '') + ' —'.repeat(d.dashes);
      choiceButton(durRow, glyph.trim(), Math.abs((note.beats || 1) - d.beats) < 0.01, () => {
        applyEdit(I18N.t('seDuration'), () => { note.beats = d.beats; });
        rerender();
      });
    });

    // Tie, insert, delete, and the per-note realignment nudges.
    const actions = buttonRow(sheet, 'se-row-wrap se-actions');
    choiceButton(actions, (note.tieNext ? '☑ ' : '☐ ') + I18N.t('seTie'), note.tieNext, () => {
      applyEdit(I18N.t('seTie'), () => { note.tieNext = !note.tieNext; });
      rerender();
    });
    choiceButton(actions, '◀ ' + I18N.t('seWord'), false, () => {
      applyEdit(I18N.t('seRealign'), () => shiftNoteChar(line, noteIndex, -1));
      rerender();
    });
    choiceButton(actions, I18N.t('seWord') + ' ▶', false, () => {
      applyEdit(I18N.t('seRealign'), () => shiftNoteChar(line, noteIndex, 1));
      rerender();
    });
    choiceButton(actions, '＋ ' + I18N.t('seInsertAfter'), false, () => {
      applyEdit(I18N.t('seInsertAfter'), () => {
        line.notes.splice(noteIndex + 1, 0, { ...note, tieNext: false, conf: 'high', warn: [] });
      });
      closeSheet();
    });
    const del = choiceButton(actions, '🗑 ' + I18N.t('seDelete'), false, () => {
      applyEdit(I18N.t('seDelete'), () => { line.notes.splice(noteIndex, 1); });
      closeSheet();
    });
    del.classList.add('se-danger');

    document.body.appendChild(sheet);
    startFitting();
  }

  // --- alignment -----------------------------------------------------------

  function shiftNoteChar(line, noteIndex, delta) {
    const note = line.notes[noteIndex];
    const width = Math.max(1, (note.ce || 0) - (note.cs || 0));
    const maxStart = Math.max(0, (line.text || '').length - width);
    note.cs = Math.max(0, Math.min(maxStart, (note.cs || 0) + delta));
    note.ce = note.cs + width;
  }

  // OCR misalignment is almost always an off-by-one that runs to the end of
  // the line, so shifting everything from here on is the fix that matters.
  function shiftFollowing(line, fromIndex, delta) {
    line.notes.slice(fromIndex).forEach((_, i) => shiftNoteChar(line, fromIndex + i, delta));
  }

  // --- lyric editing -------------------------------------------------------

  async function editLyrics(line, afterwards) {
    closeSheet();
    const oldText = line.text || '';
    const next = await Dialog.prompt(I18N.t('seEditLyricsPrompt'), oldText, { multiline: true });
    if (next === null || next === oldText) return;

    // Work out the remap first, so the mutation below is a plain assignment
    // and applyEdit's snapshot still captures the state before it.
    // Notes and annotations go through the same function, so they can never
    // drift apart from the text or from each other.
    const notes = Jianpu.remapSpans(oldText, next, line.notes, 'cs', 'ce');
    const forLine = (song.annotations || []).filter((a) => a.lineId === line.id);
    const remapped = Jianpu.remapSpans(oldText, next, forLine, 'startChar', 'endChar');
    const others = (song.annotations || []).filter((a) => a.lineId !== line.id);

    const orphaned = notes.filter((n) => n.lostAnchor).length;
    notes.forEach((n) => {
      if (n.lostAnchor) n.warn = [...new Set([...(n.warn || []), 'needs-align'])];
      delete n.lostAnchor;
    });

    applyEdit(orphaned
      ? `${I18N.t('seLyricsChanged')} · ${orphaned} ${I18N.t('seNotesLostWord')}`
      : I18N.t('seLyricsChanged'), () => {
      line.notes = notes;
      song.annotations = others.concat(remapped);
      line.text = next;
    });
    if (afterwards) afterwards();
  }

  async function addLine(afterwards) {
    const text = await Dialog.prompt(I18N.t('seNewLinePrompt'), '');
    if (!text) return;
    const chars = Array.from(text);
    const newLine = {
      id: `ln-${SongDB.generateId()}`,
      text,
      label: '',
      // One note per character to start with: a plain 1, which the user then
      // corrects. Starting from the lyrics means every note is anchored
      // correctly from the outset and alignment never has to be fixed.
      notes: chars.map((_, i) => ({
        deg: 1, oct: 0, acc: 0, beats: 1, tieNext: false, bar: '',
        cs: i, ce: i + 1, conf: 'high', warn: [],
      })),
    };
    applyEdit(I18N.t('seLineAdded'), () => { song.lines.push(newLine); });
    if (afterwards) afterwards();
  }

  // A staff "system" often carries several sung phrases, which read as one
  // long run in a lyrics-first view. Splitting is explicit rather than
  // guessed from punctuation: only the singer knows where a phrase ends.
  async function splitLine(line, afterwards) {
    closeSheet();
    const text = line.text || '';
    if (Array.from(text).length < 2) return;

    const answer = await Dialog.prompt(
      I18N.t('seSplitPrompt'),
      String(Math.ceil(Array.from(text).length / 2)),
      { body: text }
    );
    if (answer === null) return;

    const atChar = parseInt(answer, 10);
    const chars = Array.from(text);
    if (!Number.isFinite(atChar) || atChar < 1 || atChar >= chars.length) return;

    const cut = chars.slice(0, atChar).join('').length; // UTF-16 offset
    const index = song.lines.indexOf(line);

    const firstHalf = { ...line, text: text.slice(0, cut), notes: [] };
    const secondHalf = {
      ...line,
      id: `ln-${SongDB.generateId()}`,
      text: text.slice(cut),
      notes: [],
    };

    // A note goes with whichever half holds its characters; notes straddling
    // the cut stay with the first and are flagged for realignment.
    (line.notes || []).forEach((note) => {
      if (note.ce <= cut) {
        firstHalf.notes.push({ ...note });
      } else if (note.cs >= cut) {
        secondHalf.notes.push({ ...note, cs: note.cs - cut, ce: note.ce - cut });
      } else {
        firstHalf.notes.push({
          ...note, ce: cut,
          warn: [...new Set([...(note.warn || []), 'needs-align'])],
        });
      }
    });

    applyEdit(I18N.t('seLineSplit'), () => {
      song.lines.splice(index, 1, firstHalf, secondHalf);
    });
    if (afterwards) afterwards();
  }

  // --- the annotation sheet ------------------------------------------------

  function openAnnotationSheet(line, startChar, endChar, afterwards) {
    closeSheet();
    sheet = document.createElement('div');
    sheet.className = 'se-sheet';

    const selected = (line.text || '').slice(startChar, endChar);
    const refresh = () => {
      openAnnotationSheet(line, startChar, endChar, afterwards);
      if (afterwards) afterwards();
    };

    const head = document.createElement('div');
    head.className = 'se-head';
    const title = document.createElement('span');
    title.className = 'se-head-title';
    title.textContent = `${I18N.t('anFor')} "${selected}"`;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'se-close';
    close.textContent = '✕';
    close.addEventListener('click', closeSheet);
    head.append(title, close);
    sheet.appendChild(head);

    const existing = Annotations.covering(song, line.id, startChar, endChar);
    if (existing.length) {
      const current = document.createElement('div');
      current.className = 'se-row se-row-wrap';
      existing.forEach((a) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'se-choice se-danger';
        chip.textContent = `${a.value} ✕`;
        chip.title = I18N.t('anRemove');
        chip.addEventListener('click', () => {
          applyEdit(I18N.t('anRemoved'), () => Annotations.remove(song, a.id));
          refresh();
        });
        current.appendChild(chip);
      });
      const label = document.createElement('div');
      label.className = 'se-label';
      label.textContent = I18N.t('anExisting');
      sheet.append(label, current);
    }

    const addOne = (type, value) => {
      applyEdit(I18N.t('anAdded'), () => {
        Annotations.add(song, { lineId: line.id, startChar, endChar, type, value });
      });
      refresh();
    };

    // 发声位置辅助音: a tap row of the usual syllables, plus free text for
    // anything not listed.
    const placementLabel = document.createElement('div');
    placementLabel.className = 'se-label';
    placementLabel.textContent = I18N.t('anPlacement');
    sheet.appendChild(placementLabel);
    const placementRow = buttonRow(sheet, 'se-row-wrap');
    Annotations.placementSyllables().forEach((syllable) => {
      choiceButton(placementRow, syllable, false, () => addOne('placement', syllable));
    });
    choiceButton(placementRow, '＋', false, async () => {
      const value = await Dialog.prompt(I18N.t('anPlacementPrompt'), '');
      if (value && value.trim()) addOne('placement', value.trim());
    });

    // Quick marks.
    const markLabelEl = document.createElement('div');
    markLabelEl.className = 'se-label';
    markLabelEl.textContent = I18N.t('anMarks');
    sheet.appendChild(markLabelEl);
    const markRow = buttonRow(sheet, 'se-row-wrap');
    Annotations.quickMarks().forEach((mark) => {
      choiceButton(markRow, `${mark.glyph} ${Annotations.markLabel(mark)}`, false,
        () => addOne('mark', mark.glyph));
    });

    // Free text.
    const textLabel = document.createElement('div');
    textLabel.className = 'se-label';
    textLabel.textContent = I18N.t('anTextNote');
    sheet.appendChild(textLabel);
    const textRow = buttonRow(sheet, 'se-row-wrap');
    choiceButton(textRow, '✎ ' + I18N.t('anWriteNote'), false, async () => {
      const value = await Dialog.prompt(I18N.t('anTextPrompt'), '');
      if (value && value.trim()) addOne('text', value.trim());
    });

    document.body.appendChild(sheet);
    startFitting();
  }

  function removeAnnotation(id, afterwards) {
    applyEdit(I18N.t('anRemoved'), () => Annotations.remove(song, id));
    if (afterwards) afterwards();
  }

  function attach(targetSong, commitCallback) {
    song = targetSong;
    onCommit = commitCallback;
  }

  return {
    attach, openNoteSheet, closeSheet, editLyrics, addLine, splitLine,
    openAnnotationSheet, removeAnnotation,
    shiftFollowing, shiftNoteChar, fitSheet,
  };
})();
