// Tab 1: Live Pitch — start/stop mic, show current note, draw rolling pitch curve.

(function () {
  const startStopBtn = document.getElementById('live-start-stop');
  const noteDisplay = document.getElementById('live-note-display');
  const errorMsg = document.getElementById('live-error');
  const canvas = document.getElementById('live-curve');
  const ctx = canvas.getContext('2d');

  const HISTORY_SECONDS = 8;
  const SAMPLE_EVERY_N_FRAMES = 3; // thin out ~60fps to keep the buffer small/smooth
  const MIN_DISPLAY_FREQ = 80;
  const MAX_DISPLAY_FREQ = 1000;

  let isRunning = false;
  let frameCounter = 0;
  let history = []; // { t: seconds, frequency: number|null }
  let startTime = null;

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * window.devicePixelRatio;
    canvas.height = rect.height * window.devicePixelRatio;
  }
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  function freqToY(freq) {
    const logMin = Math.log2(MIN_DISPLAY_FREQ);
    const logMax = Math.log2(MAX_DISPLAY_FREQ);
    const logF = Math.log2(freq);
    const ratio = (logF - logMin) / (logMax - logMin);
    return canvas.height - ratio * canvas.height;
  }

  function drawCurve() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // light grid
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = (canvas.height / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    if (history.length < 2) return;

    const now = history[history.length - 1].t;
    const oldest = now - HISTORY_SECONDS;

    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2 * window.devicePixelRatio;
    ctx.beginPath();
    let drawing = false;

    for (const point of history) {
      const x = ((point.t - oldest) / HISTORY_SECONDS) * canvas.width;
      if (point.frequency === null) {
        drawing = false;
        continue;
      }
      const y = freqToY(point.frequency);
      if (!drawing) {
        ctx.moveTo(x, y);
        drawing = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }

  function onFrame(result) {
    frameCounter++;
    const t = (performance.now() - startTime) / 1000;

    if (result) {
      noteDisplay.textContent = result.note;
    } else {
      noteDisplay.textContent = I18N.t('listening');
    }

    if (frameCounter % SAMPLE_EVERY_N_FRAMES === 0) {
      history.push({ t, frequency: result ? result.frequency : null });
      const oldest = t - HISTORY_SECONDS - 1;
      while (history.length && history[0].t < oldest) {
        history.shift();
      }
    }

    drawCurve();
  }

  async function start() {
    errorMsg.textContent = '';
    try {
      startTime = performance.now();
      history = [];
      frameCounter = 0;
      await PitchEngine.start(onFrame);
      isRunning = true;
      startStopBtn.textContent = I18N.t('stopBtn');
      noteDisplay.textContent = I18N.t('listening');
    } catch (err) {
      errorMsg.textContent = I18N.t('micError');
      console.error(err);
    }
  }

  function stop() {
    PitchEngine.stop();
    isRunning = false;
    startStopBtn.textContent = I18N.t('startBtn');
    noteDisplay.textContent = '—';
  }

  startStopBtn.addEventListener('click', () => {
    // Must stay synchronous up to the AudioContext creation inside PitchEngine.start
    // for iOS Safari to allow audio to start.
    if (isRunning) {
      stop();
    } else {
      start();
    }
  });

  window.addEventListener('i18n:change', () => {
    startStopBtn.textContent = I18N.t(isRunning ? 'stopBtn' : 'startBtn');
    if (!isRunning) noteDisplay.textContent = '—';
  });

  window.LivePitchTab = { stop };
})();
