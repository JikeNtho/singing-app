// Tab 3: Songbook — the list of songs, and the score page for one song.
// Score rendering and playback live in score-view.js; this file is the
// controller around them.

(function () {
  const listView = document.getElementById('sb-view-list');
  const songView = document.getElementById('sb-view-song');
  const listEl = document.getElementById('sb-list');
  const emptyEl = document.getElementById('sb-empty');
  const scoreEl = document.getElementById('sb-score');
  const backBtn = document.getElementById('sb-back');
  const deleteBtn = document.getElementById('sb-delete');
  const demoBtn = document.getElementById('sb-add-demo');
  const newSongBtn = document.getElementById('sb-new-song');

  let currentSong = null;
  let editMode = false;
  let saveTimer = null;

  function showView(which) {
    listView.hidden = which !== 'list';
    songView.hidden = which !== 'song';
  }

  // --- the sample song -----------------------------------------------------

  // 小星星 — a 简谱 nearly everyone can check by eye, used so the score view
  // has something real in it before score scanning exists. In 1=C it sits
  // high for a lower voice, which makes it a good demonstration of what
  // transposing down does to the colors.
  function demoSong() {
    const line = (id, text, degrees) => ({
      id,
      text,
      label: '',
      notes: degrees.map((spec, i) => ({
        deg: spec.deg,
        oct: 0,
        acc: 0,
        beats: spec.beats || 1,
        tieNext: false,
        bar: '',
        cs: i,
        ce: i + 1,
        conf: 'high',
        warn: [],
      })),
    });

    return SongDB.newSong({
      title: '小星星',
      artist: I18N.t('sbSampleLabel'),
      keyWritten: Jianpu.parseKeyMark('1=C'),
      tempo: 96,
      timeSig: { num: 4, den: 4 },
      lines: [
        line('ln-1', '一闪一闪亮晶晶', [
          { deg: 1 }, { deg: 1 }, { deg: 5 }, { deg: 5 },
          { deg: 6 }, { deg: 6 }, { deg: 5, beats: 2 },
        ]),
        line('ln-2', '满天都是小星星', [
          { deg: 4 }, { deg: 4 }, { deg: 3 }, { deg: 3 },
          { deg: 2 }, { deg: 2 }, { deg: 1, beats: 2 },
        ]),
      ],
      source: { type: 'sample' },
    });
  }

  // --- list ----------------------------------------------------------------

  async function renderList() {
    ScoreView.stopPlayback();
    currentSong = null;
    showView('list');
    listEl.textContent = '';

    let songs = [];
    try {
      songs = await SongDB.listSongs();
    } catch (err) {
      console.error(err);
    }
    emptyEl.hidden = songs.length > 0;

    songs.forEach((summary) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'song-card';

      const title = document.createElement('div');
      title.className = 'song-card-title';
      title.textContent = summary.title || I18N.t('sbUntitled');

      const meta = document.createElement('div');
      meta.className = 'song-card-meta';
      const when = summary.updatedAt
        ? new Date(summary.updatedAt).toLocaleDateString()
        : '';
      meta.textContent = [summary.artist, summary.keyRaw, when].filter(Boolean).join(' · ');

      card.append(title, meta);

      // Say what still needs attention, so the list doubles as a to-do.
      if (summary.needsReviewCount) {
        const badge = document.createElement('div');
        badge.className = 'song-card-badge';
        badge.textContent = `${summary.needsReviewCount} ${I18N.t('sbNeedChecking')}`;
        card.appendChild(badge);
      }
      card.addEventListener('click', () => openSong(summary.id));
      listEl.appendChild(card);
    });
  }

  // --- one song ------------------------------------------------------------

  // No Save button: changes persist on their own, debounced, with a flush
  // on hide because iOS kills backgrounded tabs without warning.
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
  }

  async function saveNow() {
    clearTimeout(saveTimer);
    if (!currentSong) return;
    try {
      await SongDB.putSong(currentSong);
    } catch (err) {
      console.error(err);
    }
  }

  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveNow();
  });
  window.addEventListener('pagehide', saveNow);

  function renderCurrent() {
    ScoreEdit.attach(currentSong, () => {
      renderCurrent();
      scheduleSave();
    });

    ScoreView.render(currentSong, scoreEl, {
      editMode,
      onTranspose: (semis) => {
        currentSong.transposeSemis = semis;
        renderCurrent();
        scheduleSave();
      },
      onEditNote: (line, index) => ScoreEdit.openNoteSheet(line, index),
      onEditLyrics: (line) => ScoreEdit.editLyrics(line, renderCurrent),
      onShiftAll: (line, delta) => {
        ScoreEdit.shiftFollowing(line, 0, delta);
        renderCurrent();
        scheduleSave();
      },
      onAddLine: () => ScoreEdit.addLine(renderCurrent),
      onSplitLine: (line) => ScoreEdit.splitLine(line, renderCurrent),
      onProfileChange: renderCurrent,
      onRephrase: rephraseFromLyrics,
      onAnnotate: (line, startChar, endChar) =>
        ScoreEdit.openAnnotationSheet(line, startChar, endChar, renderCurrent),
      onRemoveAnnotation: (id) => ScoreEdit.removeAnnotation(id, renderCurrent),
    });

    // A pencil, not a word: it sits in a tight header and the state is
    // carried by the highlight plus the editing controls appearing.
    editToggle.textContent = editMode ? '✓' : '✎';
    editToggle.title = editMode ? I18N.t('sbDoneEditing') : I18N.t('sbEdit');
    editToggle.setAttribute('aria-label', editToggle.title);
    editToggle.classList.toggle('active', editMode);
  }

  async function openSong(id) {
    try {
      currentSong = await SongDB.getSong(id);
    } catch (err) {
      console.error(err);
      return;
    }
    if (!currentSong) return;
    showView('song');
    renderCurrent();
  }

  const editToggle = document.getElementById('sb-edit-toggle');
  editToggle.addEventListener('click', () => {
    editMode = !editMode;
    ScoreEdit.closeSheet();
    renderCurrent();
  });

  backBtn.addEventListener('click', () => {
    ScoreEdit.closeSheet();
    saveNow();
    editMode = false;
    renderList();
  });

  deleteBtn.addEventListener('click', async () => {
    if (!currentSong) return;
    if (!await Dialog.confirm(I18N.t('sbDeleteConfirm'), { danger: true })) return;
    await SongDB.deleteSong(currentSong.id);
    renderList();
  });

  newSongBtn.addEventListener('click', async () => {
    const answers = await Dialog.form(I18N.t('sbNewSong'), [
      { name: 'title', label: I18N.t('sbNewTitlePrompt'), value: '' },
      { name: 'artist', label: I18N.t('sbNewArtistPrompt'), value: '' },
      { name: 'keyRaw', label: I18N.t('sbNewKeyPrompt'), value: '1=C' },
    ]);
    if (!answers || !answers.title.trim()) return;
    const title = answers.title.trim();
    const artist = answers.artist.trim();
    const key = Jianpu.parseKeyMark(answers.keyRaw.trim() || '1=C');
    if (!key) {
      await Dialog.alert(I18N.t('sbBadKey'));
      return;
    }
    const song = await SongDB.putSong(SongDB.newSong({
      title, artist, keyWritten: key, tempo: 72, source: { type: 'manual' },
    }));
    editMode = true;
    await openSong(song.id);
  });

  // --- MusicXML -----------------------------------------------------------

  function isMusicXmlFile(file) {
    return /\.(musicxml|mxl)$/i.test(file.name || '')
      || (/\.xml$/i.test(file.name || '') && !PdfPages.isPdf(file));
  }

  const XML_ERRORS = {
    'musicxml-not-a-score': 'ocrErrXmlNotScore',
    'musicxml-timewise': 'ocrErrXmlTimewise',
    'musicxml-no-parts': 'ocrErrXmlNoParts',
    'musicxml-no-measures': 'ocrErrXmlNoParts',
    'mxl-no-score': 'ocrErrMxlNoScore',
    'mxl-unsupported-compression': 'ocrErrMxlCompression',
    'mxl-cannot-decompress': 'ocrErrMxlCompression',
  };

  async function importMusicXml(file, someIgnored) {
    setScanStatus(I18N.t('sbXmlImporting'));
    let data;
    try {
      data = await MusicXml.parseFile(file);
    } catch (err) {
      const key = XML_ERRORS[err.message]
        || (/^xml-/.test(err.message) ? 'ocrErrXmlBroken' : null);
      setScanStatus(I18N.t(key || 'ocrErrGeneric') + (key ? '' : ` (${err.message})`));
      return;
    }

    const answers = await Dialog.form(I18N.t('sbXmlTitle'), [
      { name: 'title', label: I18N.t('sbNewTitlePrompt'), value: data.suggestedTitle || '' },
      { name: 'artist', label: I18N.t('sbNewArtistPrompt'), value: data.suggestedArtist || '' },
    ], { body: I18N.t('sbXmlBody') });
    if (!answers) { setScanStatus(''); return; }

    const song = ScoreOCR.validate(ScoreOCR.toSong(data, {
      title: answers.title.trim() || I18N.t('sbUntitled'),
      artist: answers.artist.trim(),
    }));
    // Nothing was recognised, so recording it as a scan would make a
    // transcription look reviewed when it was never guessed at.
    song.source = {
      type: 'musicxml',
      importedFrom: file.name || 'MusicXML',
      importedAt: new Date().toISOString(),
      notation: 'staff',
      pages: 1,
      pageNotes: data.page_notes || '',
    };

    const saved = await SongDB.putSong(song);
    const notes = song.lines.reduce((n, l) => n + l.notes.length, 0);
    const extra = [
      someIgnored ? I18N.t('sbXmlIgnoredRest') : '',
      data.lyricCount ? '' : I18N.t('sbXmlNoLyrics'),
    ].filter(Boolean).join(' ');
    setScanStatus(`${I18N.t('sbPasteDone')} ${song.lines.length} ${I18N.t('sbPasteLines')} · ${notes} ${I18N.t('sbPasteNotes')}${extra ? ' — ' + extra : ''}`);
    editMode = true;
    await openSong(saved.id);
  }

  // Importing a 简谱 that is already text. No photograph, no model, no
  // key, no money - and no transcription errors, because nothing is being
  // read off an image. Where a song exists in this form it beats scanning
  // on every axis, which is why the button sits beside "new song" rather
  // than buried in settings.
  const pasteBtn = document.getElementById('sb-paste-jianpu');
  if (pasteBtn) {
    pasteBtn.addEventListener('click', async () => {
      const answers = await Dialog.form(I18N.t('sbPasteTitle'), [
        { name: 'title', label: I18N.t('sbNewTitlePrompt'), value: '' },
        { name: 'artist', label: I18N.t('sbNewArtistPrompt'), value: '' },
        { name: 'text', label: I18N.t('sbPasteJianpu'), value: '', multiline: true, rows: 8,
          placeholder: '/key(C)' },
      ], { body: I18N.t('sbPasteBody') });
      if (!answers) return;

      const text = answers.text || '';
      if (!text.trim()) { await Dialog.alert(I18N.t('sbPasteEmpty')); return; }
      if (!JianpuText.looksLikeJianpuText(text)) {
        await Dialog.alert(I18N.t('sbPasteNotRecognised'));
        return;
      }

      let data;
      try {
        data = JianpuText.parse(text);
      } catch (err) {
        await Dialog.alert(I18N.t({
          'empty-text': 'sbPasteEmpty',
          'no-notes': 'sbPasteNoNotes',
        }[err.message] || 'sbPasteFailed'));
        return;
      }

      const song = ScoreOCR.validate(ScoreOCR.toSong(data, {
        title: answers.title.trim() || I18N.t('sbUntitled'),
        artist: answers.artist.trim(),
      }));
      // Not an OCR record: nothing was recognised, so saying so would make
      // a transcription look reviewed when it was never guessed at.
      song.source = {
        type: 'jianpu-text',
        importedFrom: 'jianpu.space',
        importedAt: new Date().toISOString(),
        notation: 'jianpu',
        pages: 1,
        pageNotes: data.page_notes || '',
        raw: text,
      };

      const saved = await SongDB.putSong(song);
      const notes = song.lines.reduce((n, l) => n + l.notes.length, 0);
      setScanStatus(`${I18N.t('sbPasteDone')} ${song.lines.length} ${I18N.t('sbPasteLines')} · ${notes} ${I18N.t('sbPasteNotes')}`);
      editMode = true;
      await openSong(saved.id);
    });
  }

  demoBtn.addEventListener('click', async () => {
    const song = await SongDB.putSong(demoSong());
    openSong(song.id);
  });

  // --- re-phrase from published lyrics -------------------------------------

  // A score's lines come from staff systems, which cut across sung phrases.
  // Published lyrics are already broken where a singer phrases, so they are
  // a better source for the breaks - but only the breaks: the words shown
  // stay the ones printed on the score.
  async function rephraseFromLyrics() {
    if (!currentSong) return;
    const title = currentSong.title || '';
    const artist = currentSong.artist || '';
    if (!title) {
      await Dialog.alert(I18N.t('lyNeedTitle'));
      return;
    }

    try {
      setScanStatus(I18N.t('lyLooking'));
      const found = await Lyrics.fetchLines(title, artist);
      const scoreText = Lyrics.matchTextFor(currentSong);
      const { breaks, matchRatio } = Lyrics.alignBreaks(scoreText, found.lines);

      setScanStatus('');
      if (!breaks.length) {
        await Dialog.alert(I18N.t('lyNoBreaks'));
        return;
      }

      // Below this the two texts are probably not the same song, and
      // rearranging the score on that basis would be worse than leaving it.
      const percent = Math.round(matchRatio * 100);
      const message = matchRatio < 0.5
        ? `${I18N.t('lyWeakMatch')} (${percent}%)`
        : `${I18N.t('lyConfirm')} (${percent}%, ${breaks.length + 1} ${I18N.t('lyPhrases')})`;
      if (!await Dialog.confirm(message)) return;

      Lyrics.applyBreaks(currentSong, breaks);
      currentSong.source = { ...(currentSong.source || {}), phrasing: 'published-lyrics' };
      renderCurrent();
      await saveNow();
    } catch (err) {
      console.error(err);
      setScanStatus('');
      await Dialog.alert(I18N.t(err.message === 'lyrics-not-found' ? 'lyNotFound' : 'lyLookupFailed'));
    }
  }

  // --- scanning a 简谱 ------------------------------------------------------

  const scanBtn = document.getElementById('sb-scan');
  const scanInput = document.getElementById('sb-scan-input');
  const scanStatus = document.getElementById('sb-scan-status');
  const keyBox = document.getElementById('sb-key-box');
  const keyInput = document.getElementById('sb-key-input');
  const keySave = document.getElementById('sb-key-save');
  const keyClear = document.getElementById('sb-key-clear');
  const keyStatus = document.getElementById('sb-key-status');

  function renderKeyStatus() {
    keyStatus.textContent = ScoreOCR.hasKey() ? I18N.t('sbApiKeySet') : I18N.t('sbApiKeyMissing');
  }

  keySave.addEventListener('click', () => {
    const value = keyInput.value.trim();
    if (!value) return;
    ScoreOCR.setKey(value);
    keyInput.value = '';
    renderKeyStatus();
  });

  keyClear.addEventListener('click', () => {
    ScoreOCR.clearKey();
    renderKeyStatus();
  });

  function setScanStatus(text) {
    scanStatus.hidden = !text;
    scanStatus.textContent = text || '';
  }

  scanBtn.addEventListener('click', () => {
    if (!ScoreOCR.hasKey()) {
      keyBox.open = true;
      setScanStatus(I18N.t('sbApiKeyMissing'));
      return;
    }
    scanInput.value = '';
    scanInput.click();
  });

  scanInput.addEventListener('change', async () => {
    // Sort by filename so pages go in the order they were photographed;
    // the picker itself gives no useful order.
    let files = [...(scanInput.files || [])]
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!files.length) return;

    const stages = { preparing: 'sbScanPreparing', loading: 'sbScanLoading',
      detecting: 'sbScanDetecting', reading: 'sbScanReading' };
    scanBtn.disabled = true;

    let awake = null;
    try {
      // One upload button, routed by what was actually chosen - and routed
      // BEFORE anything is asked, because a MusicXML file already carries
      // its own title and composer, and asking for them first would mean
      // asking twice. It needs no model either: reading it is arithmetic
      // rather than recognition, so it is free, instant, and cannot misread
      // anything.
      const xmlFiles = files.filter(isMusicXmlFile);
      if (xmlFiles.length) {
        await importMusicXml(xmlFiles[0], xmlFiles.length < files.length || xmlFiles.length > 1);
        return;
      }

      const naming = await Dialog.form(I18N.t('sbScan'), [
        { name: 'title', label: I18N.t('sbNewTitlePrompt'), value: '' },
        { name: 'artist', label: I18N.t('sbNewArtistPrompt'), value: '' },
      ]);
      const title = (naming && naming.title.trim()) || I18N.t('sbUntitled');
      const artist = (naming && naming.artist.trim()) || '';

      // One request per page: a failure costs one page rather than the whole
      // score, and each page gets the model's full attention and pixel budget.

      // A PDF becomes one image per page first, so everything below deals
      // only with images. A rendered page also beats a photograph of the
      // same music: no shake, no shadow, no page curl.
      if (files.some((f) => PdfPages.isPdf(f))) {
        setScanStatus(I18N.t('sbPdfRendering'));
        files = await PdfPages.expand(files, {
          onProgress: ({ done, total }) => {
            setScanStatus(`${I18N.t('sbPdfRendering')} ${done}/${total}`);
          },
        });
      }

      const results = [];
      let carryForward = '';
      let sawSmallImage = false;

      // A page takes Claude a minute or more. If the phone locks its screen
      // the tab is suspended and the request dies, so hold the screen for
      // the whole scan, not per page.
      awake = ScoreOCR.keepAwake();

      for (let i = 0; i < files.length; i++) {
        const pageLabel = files.length > 1
          ? ` (${I18N.t('sbScanPage')} ${i + 1}/${files.length})`
          : '';
        const result = await ScoreOCR.scanImage(files[i], {
          carryForward,
          onProgress: (stage) => setScanStatus(I18N.t(stages[stage] || 'sbScanReading') + pageLabel),
        });
        if (result.image.wasSmall) sawSmallImage = true;
        results.push(result);
        carryForward = ScoreOCR.carryForwardFor(result.data, i + 2);
      }

      const song = ScoreOCR.mergePages(results, { title, artist });
      const saved = await SongDB.putSong(song);

      for (let i = 0; i < files.length; i++) {
        try {
          await SongDB.putImage({
            songId: saved.id, pageIndex: i, blob: files[i],
            width: results[i].image.width, height: results[i].image.height,
            mime: files[i].type,
          });
        } catch (err) {
          console.error('could not keep the score photo', err);
        }
      }

      setScanStatus(sawSmallImage ? I18N.t('sbScanSmallImage') : '');
      // Straight into edit mode: a transcription is a draft to check, not a
      // finished score.
      editMode = true;
      await openSong(saved.id);
    } catch (err) {
      console.error(err);
      let key = ScoreOCR.describeError(err) || {
        'no-api-key': 'sbApiKeyMissing',
        'sdk-load-failed': 'ocrErrSdk',
        'image-decode-failed': 'ocrErrImage',
        'pdf-load-failed': 'ocrErrPdfLoad',
        'pdf-password': 'ocrErrPdfPassword',
        'pdf-unreadable': 'ocrErrPdfUnreadable',
        refused: 'ocrErrRefused',
        'no-output': 'ocrErrNoOutput',
      }[err.message];
      // The screen having gone off during the scan explains a dropped
      // request, and the fix is different from a network problem's.
      if (key === 'ocrErrNetwork' && awake && awake.wasHidden()) key = 'ocrErrScreenOff';
      setScanStatus(I18N.t(key || 'ocrErrGeneric') + (key ? '' : ` (${err.message})`));
      if (key === 'ocrErrNetwork' || key === 'ocrErrSdk') {
        // Into the status line's container, not the <p> itself: a <pre>
        // inside a <p> is invalid and browsers close the paragraph early.
        await explainNetworkFailure(scanStatus.parentNode || document.body);
      }
    } finally {
      if (awake) await awake.release();
      scanBtn.disabled = false;
    }
  });

  // --- scanning diagnostic -------------------------------------------------
  //
  // A failed request reads the same in every browser ("Load failed" on
  // Safari), so the message alone cannot say which step broke. This walks
  // them in order and names the one that does.

  const modelSelect = document.getElementById('sb-scan-model');
  if (modelSelect) {
    ScoreOCR.MODELS.forEach((spec) => {
      const option = document.createElement('option');
      option.value = spec.id;
      option.textContent = spec.label;
      modelSelect.appendChild(option);
    });
    modelSelect.value = ScoreOCR.getModel();
    modelSelect.addEventListener('change', () => { ScoreOCR.setModel(modelSelect.value); });
  }

  const effortSelect = document.getElementById('sb-scan-effort');
  if (effortSelect) {
    ScoreOCR.EFFORTS.forEach((level) => {
      const option = document.createElement('option');
      option.value = level;
      option.textContent = I18N.t('sbEffort_' + level);
      effortSelect.appendChild(option);
    });
    effortSelect.value = ScoreOCR.getEffort();
    effortSelect.addEventListener('change', () => { ScoreOCR.setEffort(effortSelect.value); });
  }

  const diagnoseBtn = document.getElementById('sb-scan-diagnose');
  const diagnosisBox = document.getElementById('sb-scan-diagnosis');
  if (diagnoseBtn && diagnosisBox) {
    diagnoseBtn.addEventListener('click', async () => {
      diagnoseBtn.disabled = true;
      diagnosisBox.textContent = I18N.t('sbScanDiagnoseRunning');
      try {
        await ScoreOCR.diagnose((text) => { diagnosisBox.textContent = text; });
      } catch (err) {
        diagnosisBox.textContent = `the test itself broke: ${err && err.message}`;
      } finally {
        diagnoseBtn.disabled = false;
      }
    });
  }

  // When a scan dies before reaching Claude, the browser's message is the
  // same for every cause, so the check runs itself and prints which step
  // broke rather than leaving the user to find a second button.
  async function explainNetworkFailure(target) {
    const box = document.createElement('pre');
    box.className = 'audio-report';
    target.appendChild(box);
    try {
      await ScoreOCR.diagnose((text) => { box.textContent = text; });
    } catch (err) {
      box.textContent = `the check itself broke: ${err && err.message}`;
    }
  }

  // --- model comparison ----------------------------------------------------

  const compareBtn = document.getElementById('sb-compare');
  const compareInput = document.getElementById('sb-compare-input');
  const compareOut = document.getElementById('sb-compare-out');

  function renderComparison(rows) {
    compareOut.textContent = '';
    const fields = [
      ['sbCompareKey', (r) => `${r.key} · ${r.timeSig} · ${r.notation}`],
      ['sbCompareEffort', (r) => r.effort || '?'],
      ['sbCompareLines', (r) => String(r.lines)],
      ['sbCompareNotes', (r) => String(r.notes)],
      ['sbCompareUncovered', (r) => `${r.uncovered} / ${r.lyricChars}`],
      ['sbCompareNeedsReview', (r) => `${r.needsReview} / ${r.lines}`],
      ['sbCompareBadMeasures', (r) => String(r.badMeasures)],
      ['sbCompareLowConf', (r) => String(r.lowConf)],
      ['sbCompareCost', (r) => `${r.cents.toFixed(2)}c  (${r.inTokens} in / ${r.outTokens} out)`],
      ['sbCompareTime', (r) => `${(r.ms / 1000).toFixed(1)}s`],
    ];

    rows.forEach((row) => {
      const card = document.createElement('div');
      card.className = 'compare-card';

      const head = document.createElement('div');
      head.className = 'compare-head';
      head.textContent = row.label;
      card.appendChild(head);

      if (row.state === 'running') {
        const p = document.createElement('p');
        p.className = 'hint small';
        p.textContent = I18N.t('sbCompareRunning');
        card.appendChild(p);
      } else if (row.state === 'failed') {
        const p = document.createElement('p');
        p.className = 'error';
        p.textContent = (row.errorKey ? I18N.t(row.errorKey) + ' — ' : '') + row.error;
        card.appendChild(p);
      } else {
        fields.forEach(([key, value]) => {
          const line = document.createElement('div');
          line.className = 'compare-row';
          const label = document.createElement('span');
          label.textContent = I18N.t(key);
          const val = document.createElement('span');
          val.textContent = value(row);
          line.append(label, val);
          card.appendChild(line);
        });
      }
      compareOut.appendChild(card);
    });

    if (rows.length && rows.every((r) => r.state !== 'running')) {
      // Every model failing the same way is one problem, not three, and it
      // is not about the models - so explain it once instead of repeating
      // the verdict about transcription quality.
      if (rows.every((r) => r.state === 'failed' && r.errorKey === 'ocrErrNetwork')) {
        explainNetworkFailure(compareOut);
        return;
      }
      const note = document.createElement('p');
      note.className = 'hint small';
      note.textContent = I18N.t('sbCompareVerdict');
      compareOut.appendChild(note);
    }
  }

  if (compareBtn && compareInput && compareOut) {
    compareBtn.addEventListener('click', () => compareInput.click());
    compareInput.addEventListener('change', async () => {
      const file = compareInput.files && compareInput.files[0];
      compareInput.value = '';
      if (!file) return;
      compareBtn.disabled = true;
      compareOut.textContent = I18N.t('sbCompareRunning');
      try {
        await ScoreOCR.compareModels(file, renderComparison);
      } catch (err) {
        const key = ScoreOCR.describeError(err) || {
          'no-api-key': 'sbApiKeyMissing',
          'sdk-load-failed': 'ocrErrSdk',
          'image-decode-failed': 'ocrErrImage',
        }[err.message];
        compareOut.textContent = I18N.t(key || 'ocrErrGeneric') + (key ? '' : ` (${err.message})`);
      } finally {
        compareBtn.disabled = false;
      }
    });
  }

  // --- audio diagnostic ----------------------------------------------------

  const audioTestBtn = document.getElementById('sb-audio-test');
  const audioReport = document.getElementById('sb-audio-report');

  audioTestBtn.addEventListener('click', () => {
    audioReport.textContent = '...';
    ScoreView.selfTest(audioReport);
  });

  // playTone is async, so anything it throws becomes a silent rejected
  // promise. Surface those where they can actually be read.
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason && event.reason.message ? event.reason.message : String(event.reason);
    audioReport.textContent = `${audioReport.textContent}
UNHANDLED: ${reason}`.trim();
  });

  // --- backup -------------------------------------------------------------

  const exportBtn = document.getElementById('me-export');
  const importBtn = document.getElementById('me-import');
  const importInput = document.getElementById('me-import-input');
  const backupStatus = document.getElementById('me-backup-status');

  exportBtn.addEventListener('click', async () => {
    try {
      const data = await SongDB.exportAll();
      const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `songbook-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      backupStatus.textContent = `${data.songs.length} ${I18N.t('meExported')}`;
    } catch (err) {
      console.error(err);
      backupStatus.textContent = I18N.t('meBackupFailed');
    }
  });

  importBtn.addEventListener('click', () => { importInput.value = ''; importInput.click(); });

  importInput.addEventListener('change', async () => {
    const file = importInput.files && importInput.files[0];
    if (!file) return;
    try {
      const report = await SongDB.importAll(await file.text(), { mode: 'merge' });
      backupStatus.textContent =
        `${I18N.t('meImported')} +${report.added} / ~${report.updated}`
        + (report.errors.length ? ` · ${report.errors.length} ${I18N.t('meImportErrors')}` : '');
      renderList();
    } catch (err) {
      console.error(err);
      backupStatus.textContent = I18N.t(
        err.message === 'unrecognized-format' ? 'meBadFile' : 'meBackupFailed');
    }
  });

  // --- lifecycle -----------------------------------------------------------

  function stop() {
    ScoreView.stopPlayback();
  }

  window.addEventListener('i18n:change', () => {
    if (!songView.hidden && currentSong) renderCurrent();
    else if (!listView.hidden) renderList();
  });

  // The list is also rebuilt on entering the tab, so a song added or
  // renamed elsewhere shows up without a reload.
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    if (btn.dataset.tab !== 'songbook') return;
    btn.addEventListener('click', () => { if (!listView.hidden) renderList(); });
  });

  renderList();
  renderKeyStatus();

  // Signing in or out swaps which backend holds the songbook, so the list
  // has to be re-read and any open song closed -- it belongs to whoever
  // was signed in a moment ago.
  async function reload() {
    currentSong = null;
    showView('list');
    await renderList();
  }

  window.SongbookTab = { stop, reload };
})();
