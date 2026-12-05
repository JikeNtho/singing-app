// Tab 2: Voice Profile — a profile selector (multiple named profiles),
// a mic-based range test, a manual-entry alternative with age/voice-type
// presets, and save/load through the shared Profiles module.

(function () {
  const NOTE_RANGE = { lowOctave: 2, highOctave: 6 }; // covers all default voice-type ranges
  const BREAK_TOO_HIGH_SEMITONES = 2.0;

  // ============================================================
  // Profile selector
  // ============================================================
  const profileSelect = document.getElementById('vp-profile-select');
  const profileNewBtn = document.getElementById('vp-profile-new');
  const profileRenameBtn = document.getElementById('vp-profile-rename');
  const profileDeleteBtn = document.getElementById('vp-profile-delete');
  const noProfilesMsg = document.getElementById('vp-no-profiles');
  const profileContent = document.getElementById('vp-profile-content');

  const reviewBanner = document.getElementById('vp-review-banner');
  const reviewConfirmBtn = document.getElementById('vp-review-confirm');

  function renderReviewBanner() {
    const profile = Profiles.getActive();
    reviewBanner.hidden = !(profile && profile.needsPassaggioReview);
  }

  reviewConfirmBtn.addEventListener('click', () => {
    const activeId = Profiles.getActiveId();
    if (activeId) Profiles.update(activeId, { needsPassaggioReview: false });
    renderReviewBanner();
  });

  function renderProfileSelector() {
    const profiles = Profiles.list();
    const activeId = Profiles.getActiveId();

    profileContent.hidden = profiles.length === 0;
    noProfilesMsg.hidden = profiles.length > 0;
    profileRenameBtn.disabled = profiles.length === 0;
    profileDeleteBtn.disabled = profiles.length === 0;

    profileSelect.innerHTML = '';
    profiles.forEach((p) => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      profileSelect.appendChild(opt);
    });
    if (activeId) profileSelect.value = activeId;
  }

  function switchToActiveProfile() {
    if (isRunning) stop();
    resetState();
    loadManualFieldsFromActiveProfile();
    renderLastSaved();
    renderReviewBanner();
  }

  profileSelect.addEventListener('change', () => {
    Profiles.setActiveId(profileSelect.value);
    switchToActiveProfile();
  });

  profileNewBtn.addEventListener('click', async () => {
    const name = await Dialog.prompt(I18N.t('vpNewProfileNamePrompt'));
    if (!name || !name.trim()) return;
    Profiles.create(name.trim());
    renderProfileSelector();
    switchToActiveProfile();
  });

  profileRenameBtn.addEventListener('click', async () => {
    const active = Profiles.getActive();
    if (!active) return;
    const name = await Dialog.prompt(I18N.t('vpRenameProfilePrompt'), active.name);
    if (!name || !name.trim()) return;
    Profiles.rename(active.id, name.trim());
    renderProfileSelector();
  });

  profileDeleteBtn.addEventListener('click', async () => {
    const active = Profiles.getActive();
    if (!active) return;
    if (!await Dialog.confirm(I18N.t('vpDeleteProfileConfirm'), { danger: true })) return;
    Profiles.remove(active.id);
    renderProfileSelector();
    switchToActiveProfile();
  });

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
  function writeProfile(fields) {
    const activeId = Profiles.getActiveId();
    if (!activeId) return;
    Profiles.update(activeId, { ...fields, savedAt: new Date().toISOString() });
    renderLastSaved();
  }

  function renderLastSaved() {
    const lastSavedSection = document.getElementById('vp-last-saved');
    const profile = Profiles.getActive();
    if (!profile || !profile.savedAt) {
      lastSavedSection.textContent = I18N.t('vpNoSavedProfile');
      return;
    }
    const savedDate = new Date(profile.savedAt).toLocaleString();
    const hz = (v) => (typeof v === 'number' ? ` (${v.toFixed(1)} Hz)` : '');

    // Built with textContent rather than innerHTML: profile names are
    // user-supplied, and nothing here should ever be parsed as markup.
    lastSavedSection.textContent = '';
    const title = document.createElement('strong');
    title.textContent = `${I18N.t('vpLastSavedTitle')} (${savedDate})`;
    lastSavedSection.appendChild(title);

    [
      [I18N.t('vpLowestLabel'), profile.lowestNote, profile.lowestFrequency],
      [I18N.t('vpHighestLabel'), profile.highestNote, profile.highestFrequency],
      [I18N.t('vpPrimoLabel'), profile.primoNote, profile.primoFrequency],
      [I18N.t('vpSecondoLabel'), profile.secondoNote, profile.secondoFrequency],
    ].forEach(([label, note, freq]) => {
      lastSavedSection.appendChild(document.createElement('br'));
      lastSavedSection.appendChild(
        document.createTextNode(`${label} ${note || '—'}${note ? hz(freq) : ''}`)
      );
    });
  }

  // ============================================================
  // Test-my-range flow
  // ============================================================
  const startBtn = document.getElementById('vp-start');
  const stopBtn = document.getElementById('vp-stop');
  const markPrimoBtn = document.getElementById('vp-mark-primo');
  const markSecondoBtn = document.getElementById('vp-mark-secondo');
  const againBtn = document.getElementById('vp-again');
  const saveBtn = document.getElementById('vp-save');
  const errorMsg = document.getElementById('vp-error');
  const breakHint = document.getElementById('vp-break-hint');

  const currentNoteDisplay = document.getElementById('vp-current-note');
  const lowDisplay = document.getElementById('vp-low');
  const highDisplay = document.getElementById('vp-high');
  const primoDisplay = document.getElementById('vp-primo');
  const secondoDisplay = document.getElementById('vp-secondo');
  const summarySection = document.getElementById('vp-summary');

  let isRunning = false;
  let lastFrame = null;
  let lowest = null;
  let highest = null;
  let primo = null;
  let secondo = null;

  function resetState() {
    lowest = null;
    highest = null;
    primo = null;
    secondo = null;
    lastFrame = null;
    lowDisplay.textContent = '—';
    highDisplay.textContent = '—';
    primoDisplay.textContent = '—';
    secondoDisplay.textContent = '—';
    currentNoteDisplay.textContent = '—';
    summarySection.hidden = true;
    errorMsg.textContent = '';
    breakHint.hidden = true;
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
      markPrimoBtn.hidden = false;
      markSecondoBtn.hidden = false;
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
    markPrimoBtn.hidden = true;
    markSecondoBtn.hidden = true;
    summarySection.hidden = false;
  }

  function markPassaggio(which) {
    if (!lastFrame) {
      errorMsg.textContent = I18N.t('vpNoBreakError');
      return;
    }
    errorMsg.textContent = '';
    const marked = { frequency: lastFrame.frequency, note: lastFrame.note };
    const display = which === 'primo' ? primoDisplay : secondoDisplay;
    if (which === 'primo') primo = marked; else secondo = marked;
    display.textContent = `${marked.note} (${marked.frequency.toFixed(1)} Hz)`;

    // Gentle sanity nudge: a passaggio right at (or above) the highest note
    // seen so far is more likely to be "my ceiling" than "my flip."
    if (highest) {
      const semitoneDistance = 12 * Math.log2(marked.frequency / highest.frequency);
      breakHint.hidden = semitoneDistance < -BREAK_TOO_HIGH_SEMITONES;
    } else {
      breakHint.hidden = true;
    }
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
      primoNote: primo ? primo.note : null,
      primoFrequency: primo ? primo.frequency : null,
      secondoNote: secondo ? secondo.note : null,
      secondoFrequency: secondo ? secondo.frequency : null,
      needsPassaggioReview: false,
    });
    errorMsg.textContent = '';
  }

  startBtn.addEventListener('click', start);
  stopBtn.addEventListener('click', stop);
  markPrimoBtn.addEventListener('click', () => markPassaggio('primo'));
  markSecondoBtn.addEventListener('click', () => markPassaggio('secondo'));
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
  const manualPrimoSelect = document.getElementById('vp-manual-primo');
  const manualSecondoSelect = document.getElementById('vp-manual-secondo');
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
    [manualLowSelect, manualHighSelect, manualPrimoSelect, manualSecondoSelect].forEach((select) => {
      const previousValue = select.value;
      select.innerHTML = '';
      if (select === manualPrimoSelect || select === manualSecondoSelect) {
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

  // Pre-fill the manual dropdowns with whatever the active profile already
  // has saved, so switching profiles feels like "editing this profile"
  // rather than always starting over from E2/A4.
  function loadManualFieldsFromActiveProfile() {
    const profile = Profiles.getActive();
    manualLowSelect.value = (profile && profile.lowestNote) || 'E2';
    manualHighSelect.value = (profile && profile.highestNote) || 'A4';
    manualPrimoSelect.value = (profile && profile.primoNote) || '';
    manualSecondoSelect.value = (profile && profile.secondoNote) || '';
    manualError.textContent = '';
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
    manualPrimoSelect.value = entry.primo || '';
    manualSecondoSelect.value = entry.secondo || '';
  });

  manualSaveBtn.addEventListener('click', () => {
    const lowNote = manualLowSelect.value;
    const highNote = manualHighSelect.value;
    const primoNote = manualPrimoSelect.value;
    const secondoNote = manualSecondoSelect.value;

    const lowFreq = PitchEngine.noteToFrequency(lowNote);
    const highFreq = PitchEngine.noteToFrequency(highNote);

    if (lowFreq >= highFreq) {
      manualError.textContent = I18N.t('vpManualInvalidRangeError');
      return;
    }
    if (primoNote && secondoNote
        && PitchEngine.noteToFrequency(primoNote) >= PitchEngine.noteToFrequency(secondoNote)) {
      manualError.textContent = I18N.t('vpPassaggioOrderError');
      return;
    }

    writeProfile({
      lowestNote: lowNote,
      lowestFrequency: lowFreq,
      highestNote: highNote,
      highestFrequency: highFreq,
      primoNote: primoNote || null,
      primoFrequency: primoNote ? PitchEngine.noteToFrequency(primoNote) : null,
      secondoNote: secondoNote || null,
      secondoFrequency: secondoNote ? PitchEngine.noteToFrequency(secondoNote) : null,
      needsPassaggioReview: false,
    });
    manualError.textContent = '';
  });

  // ============================================================
  // Init
  // ============================================================
  populateNoteSelects();
  populateDefaultPickers();
  renderProfileSelector();
  loadManualFieldsFromActiveProfile();
  renderLastSaved();
  renderReviewBanner();

  window.addEventListener('i18n:change', () => {
    populateDefaultPickers();
    populateNoteSelects();
    renderProfileSelector();
    renderLastSaved();
  });

  window.VoiceProfileTab = { stop };
})();
