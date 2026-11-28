// Tab 2: Voice Profile — range test (lowest/highest note), self-marked break point,
// a manual-entry alternative with age/voice-type default presets, and
// save/load of the resulting profile from localStorage.

(function () {
  const STORAGE_KEY = 'singingAssistant.voiceProfile';
  const NOTE_RANGE = { lowOctave: 2, highOctave: 6 }; // covers all default voice-type ranges

  // --- Mode switching (test vs. manual) ---
  const modeTestBtn = document.getElementById('vp-mode-test');
  const modeManualBtn = document.getElementById('vp-mode-manual');
  const testSection = document.getElementById('vp-test-section');
  const manualSection = document.getElementById('vp-manual-section');

  function setMode(mode) {
    const isTest = mode === 'test';
    modeTestBtn.classList.toggle('active', isTest);
    modeManualBtn.classList.toggle('active', !isTest);
    testSection.hidden = !isTest;
    manualSection.hidden = isTest;
    if (!isTest && isRunning) stop(); // leaving test mode mid-run: release the mic loop
  }

  modeTestBtn.addEventListener('click', () => setMode('test'));
  modeManualBtn.addEventListener('click', () => setMode('manual'));

  // --- Shared save/load ---
  function writeProfile(profile) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    renderLastSaved();
  }

  function renderLastSaved() {
    const lastSavedSection = document.getElementById('vp-last-saved');
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      lastSavedSection.textContent = I18N.t('vpNoSavedProfile');
      return;
    }
    try {
      const profile = JSON.parse(raw);
      const savedDate = new Date(profile.savedAt).toLocaleString();
      lastSavedSection.innerHTML = `
        <strong>${I18N.t('vpLastSavedTitle')}</strong> (${savedDate})<br>
        ${I18N.t('vpLowestLabel')} ${profile.lowestNote} (${profile.lowestFrequency.toFixed(1)} Hz)<br>
        ${I18N.t('vpHighestLabel')} ${profile.highestNote} (${profile.highestFrequency.toFixed(1)} Hz)<br>
        ${I18N.t('vpBreakLabel')} ${profile.breakPointNote || '—'}
      `;
    } catch (err) {
      lastSavedSection.textContent = I18N.t('vpNoSavedProfile');
    }
  }

  // ============================================================
  // Test-my-range flow
  // ============================================================
  const startBtn = document.getElementById('vp-start');
  const stopBtn = document.getElementById('vp-stop');
  const markBreakBtn = document.getElementById('vp-mark-break');
  const againBtn = document.getElementById('vp-again');
  const saveBtn = document.getElementById('vp-save');
  const errorMsg = document.getElementById('vp-error');

  const currentNoteDisplay = document.getElementById('vp-current-note');
  const lowDisplay = document.getElementById('vp-low');
  const highDisplay = document.getElementById('vp-high');
  const breakDisplay = document.getElementById('vp-break');
  const summarySection = document.getElementById('vp-summary');

  let isRunning = false;
  let lastFrame = null;
  let lowest = null;
  let highest = null;
  let breakPoint = null;

  function resetState() {
    lowest = null;
    highest = null;
    breakPoint = null;
    lastFrame = null;
    lowDisplay.textContent = '—';
    highDisplay.textContent = '—';
    breakDisplay.textContent = '—';
    currentNoteDisplay.textContent = '—';
    summarySection.hidden = true;
    errorMsg.textContent = '';
  }

  function onFrame(result) {
    lastFrame = result;
    if (!result) {
      currentNoteDisplay.textContent = I18N.t('listening');
      return;
    }
    currentNoteDisplay.textContent = result.note;

    if (!lowest || result.frequency < lowest.frequency) {
      lowest = { frequency: result.frequency, note: result.note };
      lowDisplay.textContent = `${lowest.note} (${lowest.frequency.toFixed(1)} Hz)`;
    }
    if (!highest || result.frequency > highest.frequency) {
      highest = { frequency: result.frequency, note: result.note };
      highDisplay.textContent = `${highest.note} (${highest.frequency.toFixed(1)} Hz)`;
    }
  }

  async function start() {
    resetState();
    try {
      await PitchEngine.start(onFrame);
      isRunning = true;
      startBtn.hidden = true;
      stopBtn.hidden = false;
      markBreakBtn.hidden = false;
    } catch (err) {
      errorMsg.textContent = I18N.t('micError');
      console.error(err);
    }
  }

  function stop() {
    PitchEngine.stop();
    isRunning = false;
    startBtn.hidden = false;
    stopBtn.hidden = true;
    markBreakBtn.hidden = true;
    summarySection.hidden = false;
  }

  function markBreakPoint() {
    if (!lastFrame) {
      errorMsg.textContent = I18N.t('vpNoBreakError');
      return;
    }
    errorMsg.textContent = '';
    breakPoint = { frequency: lastFrame.frequency, note: lastFrame.note };
    breakDisplay.textContent = `${breakPoint.note} (${breakPoint.frequency.toFixed(1)} Hz)`;
  }

  function saveTestedProfile() {
    if (!lowest || !highest) {
      errorMsg.textContent = I18N.t('vpNeedTestError');
      return;
    }
    writeProfile({
      lowestNote: lowest.note,
      lowestFrequency: lowest.frequency,
      highestNote: highest.note,
      highestFrequency: highest.frequency,
      breakPointNote: breakPoint ? breakPoint.note : null,
      breakPointFrequency: breakPoint ? breakPoint.frequency : null,
      savedAt: new Date().toISOString(),
    });
    errorMsg.textContent = '';
  }

  startBtn.addEventListener('click', start);
  stopBtn.addEventListener('click', stop);
  markBreakBtn.addEventListener('click', markBreakPoint);
  saveBtn.addEventListener('click', saveTestedProfile);
  againBtn.addEventListener('click', () => {
    if (isRunning) stop();
    resetState();
  });

  // ============================================================
  // Manual-entry flow
  // ============================================================
  const defAgeSelect = document.getElementById('vp-def-age');
  const defVoiceSelect = document.getElementById('vp-def-voice');
  const defApplyBtn = document.getElementById('vp-def-apply');
  const manualLowSelect = document.getElementById('vp-manual-low');
  const manualHighSelect = document.getElementById('vp-manual-high');
  const manualBreakSelect = document.getElementById('vp-manual-break');
  const manualSaveBtn = document.getElementById('vp-manual-save');
  const manualError = document.getElementById('vp-manual-error');

  function buildNoteList() {
    const notes = [];
    for (let octave = NOTE_RANGE.lowOctave; octave <= NOTE_RANGE.highOctave; octave++) {
      for (const name of PitchEngine.NOTE_NAMES) {
        notes.push(name + octave);
      }
    }
    return notes;
  }

  function populateNoteSelects() {
    const notes = buildNoteList();
    [manualLowSelect, manualHighSelect, manualBreakSelect].forEach((select) => {
      const previousValue = select.value;
      select.innerHTML = '';
      if (select === manualBreakSelect) {
        const noneOpt = document.createElement('option');
        noneOpt.value = '';
        noneOpt.textContent = I18N.t('vpNone');
        select.appendChild(noneOpt);
      }
      notes.forEach((note) => {
        const opt = document.createElement('option');
        opt.value = note;
        opt.textContent = note;
        select.appendChild(opt);
      });
      if (previousValue && notes.includes(previousValue)) {
        select.value = previousValue;
      }
    });
    if (!manualLowSelect.value) manualLowSelect.value = 'E2';
    if (!manualHighSelect.value) manualHighSelect.value = 'A4';
  }

  function populateDefaultPickers() {
    const lang = I18N.getLang();
    const previousAge = defAgeSelect.value;

    defAgeSelect.innerHTML = '';
    VOICE_DEFAULTS.ageGroups.forEach((group) => {
      const opt = document.createElement('option');
      opt.value = group.key;
      opt.textContent = lang === 'zh' ? group.zh : group.en;
      defAgeSelect.appendChild(opt);
    });
    if (previousAge) defAgeSelect.value = previousAge;

    populateVoiceTypeOptions();
  }

  function populateVoiceTypeOptions() {
    const lang = I18N.getLang();
    const previousVoice = defVoiceSelect.value;
    const options = defAgeSelect.value === 'child' ? VOICE_DEFAULTS.childVoiceTypes : VOICE_DEFAULTS.voiceTypes;

    defVoiceSelect.innerHTML = '';
    options.forEach((entry) => {
      const opt = document.createElement('option');
      opt.value = entry.key;
      opt.textContent = lang === 'zh' ? entry.zh : entry.en;
      defVoiceSelect.appendChild(opt);
    });
    if (previousVoice && options.some((e) => e.key === previousVoice)) {
      defVoiceSelect.value = previousVoice;
    }
  }

  defAgeSelect.addEventListener('change', populateVoiceTypeOptions);

  defApplyBtn.addEventListener('click', () => {
    const options = defAgeSelect.value === 'child' ? VOICE_DEFAULTS.childVoiceTypes : VOICE_DEFAULTS.voiceTypes;
    const entry = options.find((e) => e.key === defVoiceSelect.value);
    if (!entry) return;
    manualLowSelect.value = entry.low;
    manualHighSelect.value = entry.high;
  });

  manualSaveBtn.addEventListener('click', () => {
    const lowNote = manualLowSelect.value;
    const highNote = manualHighSelect.value;
    const breakNote = manualBreakSelect.value;

    const lowFreq = PitchEngine.noteToFrequency(lowNote);
    const highFreq = PitchEngine.noteToFrequency(highNote);

    if (lowFreq >= highFreq) {
      manualError.textContent = I18N.t('vpManualInvalidRangeError');
      return;
    }

    writeProfile({
      lowestNote: lowNote,
      lowestFrequency: lowFreq,
      highestNote: highNote,
      highestFrequency: highFreq,
      breakPointNote: breakNote || null,
      breakPointFrequency: breakNote ? PitchEngine.noteToFrequency(breakNote) : null,
      savedAt: new Date().toISOString(),
    });
    manualError.textContent = '';
  });

  // ============================================================
  // Init
  // ============================================================
  populateNoteSelects();
  populateDefaultPickers();
  renderLastSaved();

  window.addEventListener('i18n:change', () => {
    populateDefaultPickers();
    populateNoteSelects();
    renderLastSaved();
  });

  window.VoiceProfileTab = { stop };
})();
