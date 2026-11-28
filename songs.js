// Tab 3: Songs — paste a YouTube link, auto-fetch lyrics, run the backend
// analysis pipeline, and show the result as a color-coded, annotatable
// "notebook" page per song.

(function () {
  const BACKEND_URL = 'http://localhost:8800';
  const PROFILE_STORAGE_KEY = 'singingAssistant.voiceProfile';
  const POLL_INTERVAL_MS = 3000;

  const STATUS_KEYS = {
    pending: 'songsStatusPending',
    downloading: 'songsStatusDownloading',
    separating: 'songsStatusSeparating',
    extracting_pitch: 'songsStatusExtractingPitch',
    computing_zones: 'songsStatusComputingZones',
    done: 'songsStatusDone',
    error: 'songsStatusError',
  };
  const ACTIVE_STATUSES = ['pending', 'downloading', 'separating', 'extracting_pitch', 'computing_zones'];

  const views = {
    list: document.getElementById('songs-view-list'),
    lookup: document.getElementById('songs-view-lookup'),
    confirm: document.getElementById('songs-view-confirm'),
    process: document.getElementById('songs-view-process'),
    detail: document.getElementById('songs-view-detail'),
  };

  let currentSongId = null;
  let pollTimer = null;

  function showView(name) {
    Object.entries(views).forEach(([key, el]) => {
      el.hidden = key !== name;
    });
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  async function api(path, options) {
    const resp = await fetch(BACKEND_URL + path, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const message = body.detail || `Request failed (${resp.status})`;
      throw new Error(message);
    }
    return body;
  }

  function getSavedVoiceProfile() {
    try {
      const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  // ============================================================
  // List view
  // ============================================================
  const newSongBtn = document.getElementById('songs-new-btn');
  const songsListEl = document.getElementById('songs-list');
  const songsEmptyEl = document.getElementById('songs-empty');

  async function renderList() {
    showView('list');
    stopPolling();
    currentSongId = null;
    songsListEl.innerHTML = '';
    let songs = [];
    try {
      songs = await api('/songs');
    } catch (err) {
      console.error(err);
    }
    songsEmptyEl.hidden = songs.length > 0;
    songs.forEach((song) => {
      const card = document.createElement('div');
      card.className = 'song-card';
      const title = song.title || '(untitled)';
      const artist = song.artist ? ` — ${song.artist}` : '';
      const statusLabel = song.status === 'done' ? '' : ` [${I18N.t(STATUS_KEYS[song.status] || song.status)}]`;
      card.textContent = `${title}${artist}${statusLabel}`;
      card.addEventListener('click', () => openSong(song.id));
      songsListEl.appendChild(card);
    });
  }

  newSongBtn.addEventListener('click', () => {
    document.getElementById('songs-url-input').value = '';
    document.getElementById('songs-lookup-error').textContent = '';
    showView('lookup');
  });

  document.querySelectorAll('[data-back-to="list"]').forEach((btn) => {
    btn.addEventListener('click', renderList);
  });

  // ============================================================
  // Lookup view (Stage A, part 1)
  // ============================================================
  const urlInput = document.getElementById('songs-url-input');
  const lookupBtn = document.getElementById('songs-lookup-btn');
  const lookupError = document.getElementById('songs-lookup-error');

  lookupBtn.addEventListener('click', async () => {
    const url = urlInput.value.trim();
    lookupError.textContent = '';
    if (!url) return;
    lookupBtn.disabled = true;
    try {
      const result = await api('/songs/lookup', {
        method: 'POST',
        body: JSON.stringify({ youtube_url: url }),
      });
      currentSongId = result.song_id;
      document.getElementById('songs-confirm-title').value = result.guessed_title || '';
      document.getElementById('songs-confirm-artist').value = result.guessed_artist || '';
      document.getElementById('songs-confirm-error').textContent = '';
      document.getElementById('songs-lyrics-preview').hidden = true;
      document.getElementById('songs-manual-paste').hidden = true;
      showView('confirm');
    } catch (err) {
      lookupError.textContent = I18N.t('songsLookupError');
      console.error(err);
    } finally {
      lookupBtn.disabled = false;
    }
  });

  // ============================================================
  // Confirm view (Stage A, part 2: lyrics search + manual fallback)
  // ============================================================
  const confirmTitleInput = document.getElementById('songs-confirm-title');
  const confirmArtistInput = document.getElementById('songs-confirm-artist');
  const searchLyricsBtn = document.getElementById('songs-search-lyrics-btn');
  const confirmError = document.getElementById('songs-confirm-error');
  const lyricsPreviewSection = document.getElementById('songs-lyrics-preview');
  const lyricsPreviewText = document.getElementById('songs-lyrics-preview-text');
  const manualPasteSection = document.getElementById('songs-manual-paste');
  const manualLyricsTextarea = document.getElementById('songs-manual-lyrics-text');
  const pasteLyricsBtn = document.getElementById('songs-paste-lyrics-btn');
  const startAnalysisBtn = document.getElementById('songs-start-analysis-btn');

  function renderLyricsPreview(previewLines) {
    lyricsPreviewText.textContent = previewLines.join('\n');
    lyricsPreviewSection.hidden = false;
    manualPasteSection.hidden = true;
  }

  searchLyricsBtn.addEventListener('click', async () => {
    if (!currentSongId) return;
    confirmError.textContent = '';
    searchLyricsBtn.disabled = true;
    try {
      const result = await api(`/songs/${currentSongId}/lyrics-search`, {
        method: 'POST',
        body: JSON.stringify({
          title: confirmTitleInput.value.trim(),
          artist: confirmArtistInput.value.trim(),
        }),
      });
      if (result.match_found) {
        renderLyricsPreview(result.preview_lines);
      } else {
        lyricsPreviewSection.hidden = true;
        manualPasteSection.hidden = false;
      }
    } catch (err) {
      confirmError.textContent = err.message;
      console.error(err);
    } finally {
      searchLyricsBtn.disabled = false;
    }
  });

  pasteLyricsBtn.addEventListener('click', async () => {
    if (!currentSongId) return;
    const text = manualLyricsTextarea.value;
    if (!text.trim()) {
      confirmError.textContent = I18N.t('songsPasteLyricsEmptyError');
      return;
    }
    confirmError.textContent = '';
    pasteLyricsBtn.disabled = true;
    try {
      const result = await api(`/songs/${currentSongId}/lyrics-manual`, {
        method: 'POST',
        body: JSON.stringify({ lyrics_text: text }),
      });
      renderLyricsPreview(result.preview_lines);
    } catch (err) {
      confirmError.textContent = err.message;
      console.error(err);
    } finally {
      pasteLyricsBtn.disabled = false;
    }
  });

  startAnalysisBtn.addEventListener('click', async () => {
    if (!currentSongId) return;
    const profile = getSavedVoiceProfile();
    if (!profile) {
      const proceed = window.confirm(I18N.t('songsNoProfileWarning'));
      if (!proceed) return;
    }
    confirmError.textContent = '';
    startAnalysisBtn.disabled = true;
    try {
      await api(`/songs/${currentSongId}/process`, {
        method: 'POST',
        body: JSON.stringify({
          voice_profile: {
            lowestFrequency: profile ? profile.lowestFrequency : null,
            highestFrequency: profile ? profile.highestFrequency : null,
            breakPointFrequency: profile ? profile.breakPointFrequency : null,
          },
        }),
      });
      beginProcessView(currentSongId);
    } catch (err) {
      confirmError.textContent = err.message;
      console.error(err);
    } finally {
      startAnalysisBtn.disabled = false;
    }
  });

  // ============================================================
  // Process view (Stage B polling)
  // ============================================================
  const processStatusEl = document.getElementById('songs-process-status');
  const processErrorEl = document.getElementById('songs-process-error');

  function beginProcessView(songId) {
    currentSongId = songId;
    showView('process');
    processErrorEl.textContent = '';
    stopPolling();
    pollOnce(songId);
    pollTimer = setInterval(() => pollOnce(songId), POLL_INTERVAL_MS);
  }

  async function pollOnce(songId) {
    let song;
    try {
      song = await api(`/songs/${songId}`);
    } catch (err) {
      console.error(err);
      return;
    }
    processStatusEl.textContent = I18N.t(STATUS_KEYS[song.status] || song.status);

    if (song.status === 'done') {
      stopPolling();
      renderDetail(song);
    } else if (song.status === 'error') {
      stopPolling();
      processErrorEl.textContent = song.error_message || I18N.t('songsStatusError');
    }
  }

  // ============================================================
  // Detail view (colored lyrics + notes)
  // ============================================================
  const detailTitleEl = document.getElementById('songs-detail-title');
  const detailBreakBannerEl = document.getElementById('songs-detail-break-banner');
  const detailLyricsEl = document.getElementById('songs-detail-lyrics');
  const deleteBtn = document.getElementById('songs-delete-btn');

  const ZONE_KEYS = {
    chest: 'songsZoneChest',
    mixed: 'songsZoneMixed',
    head: 'songsZoneHead',
    instrumental: 'songsZoneUnknown',
    unknown: 'songsZoneUnknown',
  };

  function renderDetail(song) {
    currentSongId = song.id;
    showView('detail');
    detailTitleEl.textContent = [song.title, song.artist].filter(Boolean).join(' — ');
    detailBreakBannerEl.hidden = !song.break_point_is_estimated;

    detailLyricsEl.innerHTML = '';
    (song.lyric_lines || []).forEach((line) => {
      const lineEl = document.createElement('div');
      lineEl.className = `lyric-line zone-${line.zone || 'unknown'}`;
      lineEl.dataset.lineIndex = line.line_index;
      lineEl.title = I18N.t(ZONE_KEYS[line.zone] || 'songsZoneUnknown');

      const textEl = document.createElement('span');
      textEl.className = 'lyric-line-text';
      textEl.textContent = line.text;
      lineEl.appendChild(textEl);

      const notesEl = document.createElement('div');
      notesEl.className = 'lyric-line-notes';
      lineEl.appendChild(notesEl);

      detailLyricsEl.appendChild(lineEl);
    });

    renderNotes(song.notes || [], song.lyric_lines || []);
  }

  function renderNotes(notes, lyricLines) {
    document.querySelectorAll('.lyric-line-notes').forEach((el) => { el.innerHTML = ''; });
    const lineTextByIndex = {};
    lyricLines.forEach((l) => { lineTextByIndex[l.line_index] = l.text; });

    notes.forEach((note) => {
      const container = detailLyricsEl.querySelector(
        `.lyric-line[data-line-index="${note.line_index}"] .lyric-line-notes`
      );
      if (!container) return;
      const fullText = lineTextByIndex[note.line_index] || '';
      const quoted = fullText.slice(note.start_char, note.end_char);

      const chip = document.createElement('div');
      chip.className = 'note-chip';
      const quoteSpan = document.createElement('span');
      quoteSpan.className = 'note-chip-quote';
      quoteSpan.textContent = `"${quoted}"`;
      const textSpan = document.createElement('span');
      textSpan.textContent = ` ${note.note_text}`;
      const deleteBtnEl = document.createElement('button');
      deleteBtnEl.className = 'note-chip-delete';
      deleteBtnEl.textContent = '✕';
      deleteBtnEl.addEventListener('click', async () => {
        try {
          await api(`/songs/${currentSongId}/notes/${note.id}`, { method: 'DELETE' });
          chip.remove();
        } catch (err) {
          console.error(err);
        }
      });

      chip.appendChild(quoteSpan);
      chip.appendChild(textSpan);
      chip.appendChild(deleteBtnEl);
      container.appendChild(chip);
    });
  }

  function closestLineTextEl(node) {
    const el = node && node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    return el ? el.closest('.lyric-line-text') : null;
  }

  function clearNoteForms() {
    document.querySelectorAll('.note-form').forEach((el) => el.remove());
  }

  detailLyricsEl.addEventListener('mouseup', () => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;
    const selectedText = selection.toString();
    if (!selectedText.trim()) return;

    const startTextEl = closestLineTextEl(selection.anchorNode);
    const endTextEl = closestLineTextEl(selection.focusNode);
    if (!startTextEl || startTextEl !== endTextEl) return;

    const range = selection.getRangeAt(0);
    const preRange = document.createRange();
    preRange.selectNodeContents(startTextEl);
    preRange.setEnd(range.startContainer, range.startOffset);
    const startChar = preRange.toString().length;
    const endChar = startChar + selectedText.length;

    const lineEl = startTextEl.closest('.lyric-line');
    const lineIndex = parseInt(lineEl.dataset.lineIndex, 10);
    showNoteForm(lineEl, lineIndex, startChar, endChar, selectedText);
  });

  function showNoteForm(lineEl, lineIndex, startChar, endChar, selectedText) {
    clearNoteForms();
    const form = document.createElement('div');
    form.className = 'note-form';

    const quote = document.createElement('div');
    quote.className = 'note-form-quote';
    quote.textContent = `"${selectedText}"`;

    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = I18N.t('songsAddNoteBtn');

    const saveBtn = document.createElement('button');
    saveBtn.textContent = I18N.t('songsNoteSaveBtn');
    saveBtn.addEventListener('click', async () => {
      const noteText = input.value.trim();
      if (!noteText) return;
      try {
        const result = await api(`/songs/${currentSongId}/notes`, {
          method: 'POST',
          body: JSON.stringify({ line_index: lineIndex, start_char: startChar, end_char: endChar, note_text: noteText }),
        });
        form.remove();
        window.getSelection().removeAllRanges();
        const notesEl = lineEl.querySelector('.lyric-line-notes');
        const chip = document.createElement('div');
        chip.className = 'note-chip';
        const quoteSpan = document.createElement('span');
        quoteSpan.className = 'note-chip-quote';
        quoteSpan.textContent = `"${selectedText}"`;
        const textSpan = document.createElement('span');
        textSpan.textContent = ` ${noteText}`;
        const deleteBtnEl = document.createElement('button');
        deleteBtnEl.className = 'note-chip-delete';
        deleteBtnEl.textContent = '✕';
        deleteBtnEl.addEventListener('click', async () => {
          await api(`/songs/${currentSongId}/notes/${result.id}`, { method: 'DELETE' });
          chip.remove();
        });
        chip.appendChild(quoteSpan);
        chip.appendChild(textSpan);
        chip.appendChild(deleteBtnEl);
        notesEl.appendChild(chip);
      } catch (err) {
        console.error(err);
      }
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = I18N.t('songsNoteCancelBtn');
    cancelBtn.addEventListener('click', () => {
      form.remove();
      window.getSelection().removeAllRanges();
    });

    form.appendChild(quote);
    form.appendChild(input);
    form.appendChild(saveBtn);
    form.appendChild(cancelBtn);
    lineEl.querySelector('.lyric-line-notes').prepend(form);
    input.focus();
  }

  deleteBtn.addEventListener('click', async () => {
    if (!currentSongId) return;
    if (!window.confirm(I18N.t('songsDeleteConfirm'))) return;
    try {
      await api(`/songs/${currentSongId}`, { method: 'DELETE' });
      renderList();
    } catch (err) {
      console.error(err);
    }
  });

  // ============================================================
  // Open an existing song: dispatch to the right view by status
  // ============================================================
  async function openSong(songId) {
    let song;
    try {
      song = await api(`/songs/${songId}`);
    } catch (err) {
      console.error(err);
      return;
    }
    currentSongId = songId;

    if (song.status === 'done') {
      renderDetail(song);
    } else if (ACTIVE_STATUSES.includes(song.status)) {
      beginProcessView(songId);
    } else if (song.status === 'error') {
      showView('process');
      processStatusEl.textContent = '';
      processErrorEl.textContent = song.error_message || I18N.t('songsStatusError');
    } else {
      // 'draft': Stage A not finished yet
      confirmTitleInput.value = song.title || song.guessed_title || '';
      confirmArtistInput.value = song.artist || song.guessed_artist || '';
      confirmError.textContent = '';
      if (song.lyrics_raw) {
        const lines = JSON.parse(song.lyrics_raw);
        const previewLines = song.lyrics_type === 'synced'
          ? lines.slice(0, 8).map((l) => l.text)
          : lines.slice(0, 8);
        renderLyricsPreview(previewLines);
      } else {
        lyricsPreviewSection.hidden = true;
        manualPasteSection.hidden = true;
      }
      showView('confirm');
    }
  }

  function stop() {
    stopPolling();
  }

  window.addEventListener('i18n:change', () => {
    if (!views.detail.hidden) {
      api(`/songs/${currentSongId}`).then(renderDetail).catch(() => {});
    }
  });

  renderList();

  window.SongsTab = { stop };
})();
