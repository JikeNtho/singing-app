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
      meta.textContent = [summary.artist, summary.keyRaw].filter(Boolean).join(' · ');

      card.append(title, meta);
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
    });

    editToggle.textContent = editMode ? I18N.t('sbDoneEditing') : I18N.t('sbEdit');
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
    if (!window.confirm(I18N.t('sbDeleteConfirm'))) return;
    await SongDB.deleteSong(currentSong.id);
    renderList();
  });

  newSongBtn.addEventListener('click', async () => {
    const title = window.prompt(I18N.t('sbNewTitlePrompt'), '');
    if (!title) return;
    const artist = window.prompt(I18N.t('sbNewArtistPrompt'), '') || '';
    const keyRaw = window.prompt(I18N.t('sbNewKeyPrompt'), '1=C') || '1=C';
    const key = Jianpu.parseKeyMark(keyRaw);
    if (!key) {
      window.alert(I18N.t('sbBadKey'));
      return;
    }
    const song = await SongDB.putSong(SongDB.newSong({
      title, artist, keyWritten: key, tempo: 72, source: { type: 'manual' },
    }));
    editMode = true;
    await openSong(song.id);
  });

  demoBtn.addEventListener('click', async () => {
    const song = await SongDB.putSong(demoSong());
    openSong(song.id);
  });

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
    const file = scanInput.files && scanInput.files[0];
    if (!file) return;

    const stages = {
      preparing: 'sbScanPreparing',
      loading: 'sbScanLoading',
      reading: 'sbScanReading',
    };

    scanBtn.disabled = true;
    try {
      const { data, image } = await ScoreOCR.scanImage(file, {
        onProgress: (stage) => setScanStatus(I18N.t(stages[stage] || 'sbScanReading')),
      });

      if (image.wasSmall) setScanStatus(I18N.t('sbScanSmallImage'));

      const title = window.prompt(I18N.t('sbNewTitlePrompt'), '') || I18N.t('sbUntitled');
      const artist = window.prompt(I18N.t('sbNewArtistPrompt'), '') || '';
      const song = ScoreOCR.toSong(data, { title, artist });
      const saved = await SongDB.putSong(song);
      try {
        await SongDB.putImage({
          songId: saved.id, pageIndex: 0, blob: file,
          width: image.width, height: image.height, mime: file.type,
        });
      } catch (err) {
        console.error('could not keep the score photo', err);
      }

      setScanStatus('');
      // Straight into edit mode: the transcription is a draft to check,
      // not a finished score.
      editMode = true;
      await openSong(saved.id);
      showReviewSummary(saved);
    } catch (err) {
      console.error(err);
      // HTTP-status cases first (bad key, rate limit, workspace, image),
      // then the ones this module raises itself.
      const key = ScoreOCR.describeError(err) || {
        'no-api-key': 'sbApiKeyMissing',
        'image-decode-failed': 'ocrErrImage',
        refused: 'ocrErrRefused',
        'no-output': 'ocrErrNoOutput',
      }[err.message];
      setScanStatus(I18N.t(key || 'ocrErrGeneric') + (key ? '' : ` (${err.message})`));
    } finally {
      scanBtn.disabled = false;
    }
  });

  // What the model saw but could not encode, and how much needs checking.
  function showReviewSummary(song) {
    const needing = (song.lines || []).filter((l) => l.needsReview).length;
    const pageNotes = song.source && song.source.pageNotes;
    const parts = [];
    if (needing) parts.push(`${needing} ${I18N.t('sbLinesNeedReview')}`);
    if (pageNotes) parts.push(`${I18N.t('sbScannerNotes')} ${pageNotes}`);
    if (parts.length) window.alert(parts.join('\n\n'));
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

  // --- lifecycle -----------------------------------------------------------

  function stop() {
    ScoreView.stopPlayback();
  }

  window.addEventListener('i18n:change', () => {
    if (!songView.hidden && currentSong) renderCurrent();
    else if (!listView.hidden) renderList();
  });

  renderList();
  renderKeyStatus();

  window.SongbookTab = { stop };
})();
