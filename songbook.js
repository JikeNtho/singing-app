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

  let currentSong = null;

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

  function renderCurrent() {
    ScoreView.render(currentSong, scoreEl, async (semis) => {
      currentSong.transposeSemis = semis;
      renderCurrent();
      try {
        await SongDB.putSong(currentSong);
      } catch (err) {
        console.error(err);
      }
    });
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

  backBtn.addEventListener('click', renderList);

  deleteBtn.addEventListener('click', async () => {
    if (!currentSong) return;
    if (!window.confirm(I18N.t('sbDeleteConfirm'))) return;
    await SongDB.deleteSong(currentSong.id);
    renderList();
  });

  demoBtn.addEventListener('click', async () => {
    const song = await SongDB.putSong(demoSong());
    openSong(song.id);
  });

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

  window.SongbookTab = { stop };
})();
