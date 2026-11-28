// Tab 2: Voice Profile — range test (lowest/highest note), self-marked break point,
// save/load profile from localStorage.

(function () {
  const STORAGE_KEY = 'singingAssistant.voiceProfile';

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
  const lastSavedSection = document.getElementById('vp-last-saved');

  let isRunning = false;
  let lastFrame = null; // most recent {frequency, note, clarity} or null
  let lowest = null; // {frequency, note}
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
      currentNoteDisplay.textContent = '— / 正在聆听...';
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
      errorMsg.textContent = 'Microphone access denied or unavailable. 麦克风访问被拒绝或不可用。';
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
      errorMsg.textContent = 'No clear pitch detected right now — please tap again while sustaining a note. 当前没有检测到清晰的音高，请在持续发声时再试一次。';
      return;
    }
    errorMsg.textContent = '';
    breakPoint = { frequency: lastFrame.frequency, note: lastFrame.note };
    breakDisplay.textContent = `${breakPoint.note} (${breakPoint.frequency.toFixed(1)} Hz)`;
  }

  function saveProfile() {
    if (!lowest || !highest) {
      errorMsg.textContent = 'Run the range test before saving. 请先完成音域测试再保存。';
      return;
    }
    const profile = {
      lowestNote: lowest.note,
      lowestFrequency: lowest.frequency,
      highestNote: highest.note,
      highestFrequency: highest.frequency,
      breakPointNote: breakPoint ? breakPoint.note : null,
      breakPointFrequency: breakPoint ? breakPoint.frequency : null,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    renderLastSaved();
    errorMsg.textContent = '';
  }

  function renderLastSaved() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      lastSavedSection.textContent = 'No saved profile yet. 暂无保存的档案。';
      return;
    }
    try {
      const profile = JSON.parse(raw);
      const savedDate = new Date(profile.savedAt).toLocaleString();
      lastSavedSection.innerHTML = `
        <strong>Last saved profile 上次保存的档案</strong> (${savedDate})<br>
        Lowest 最低音: ${profile.lowestNote} (${profile.lowestFrequency.toFixed(1)} Hz)<br>
        Highest 最高音: ${profile.highestNote} (${profile.highestFrequency.toFixed(1)} Hz)<br>
        Break point 换声点: ${profile.breakPointNote || '—'}
      `;
    } catch (err) {
      lastSavedSection.textContent = 'No saved profile yet. 暂无保存的档案。';
    }
  }

  startBtn.addEventListener('click', start);
  stopBtn.addEventListener('click', stop);
  markBreakBtn.addEventListener('click', markBreakPoint);
  saveBtn.addEventListener('click', saveProfile);
  againBtn.addEventListener('click', () => {
    if (isRunning) stop();
    resetState();
  });

  renderLastSaved();

  window.VoiceProfileTab = { stop };
})();
