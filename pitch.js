// Shared pitch-detection module used by both tabs.
// Handles mic access, Web Audio setup, autocorrelation pitch detection,
// and frequency -> note name conversion.

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Reject frames quieter than this (RMS of the raw waveform, roughly -40dB)
// before even bothering with autocorrelation.
const RMS_GATE = 0.01;

// Minimum normalized autocorrelation peak to trust a pitch reading.
// Below this, treat the frame as unvoiced/noisy rather than report a wrong note.
const CLARITY_THRESHOLD = 0.85;

const MIN_FREQ = 60;   // Hz, lower bound of plausible vocal pitch
const MAX_FREQ = 1500; // Hz, upper bound of plausible vocal pitch

const PitchEngine = (() => {
  let audioContext = null;
  let analyser = null;
  let mediaStream = null;
  let sourceNode = null;
  let buffer = null;
  let rafId = null;
  let frameCallback = null;
  let listenerCount = 0;

  function frequencyToNote(frequency) {
    const midi = Math.round(69 + 12 * Math.log2(frequency / 440));
    const noteIndex = ((midi % 12) + 12) % 12;
    const octave = Math.floor(midi / 12) - 1;
    return NOTE_NAMES[noteIndex] + octave;
  }

  function rms(data) {
    let sumSquares = 0;
    for (let i = 0; i < data.length; i++) {
      sumSquares += data[i] * data[i];
    }
    return Math.sqrt(sumSquares / data.length);
  }

  // Normalized autocorrelation pitch detection with parabolic interpolation.
  function detectPitch(data, sampleRate) {
    const loudness = rms(data);
    if (loudness < RMS_GATE) {
      return null;
    }

    const minLag = Math.floor(sampleRate / MAX_FREQ);
    const maxLag = Math.ceil(sampleRate / MIN_FREQ);

    // Zero-lag energy, used to normalize correlation values into [0,1].
    let zeroLagEnergy = 0;
    for (let i = 0; i < data.length; i++) {
      zeroLagEnergy += data[i] * data[i];
    }
    if (zeroLagEnergy === 0) return null;

    let bestLag = -1;
    let bestCorrelation = -1;

    for (let lag = minLag; lag <= maxLag && lag < data.length; lag++) {
      let correlation = 0;
      for (let i = 0; i < data.length - lag; i++) {
        correlation += data[i] * data[i + lag];
      }
      correlation = correlation / zeroLagEnergy;
      if (correlation > bestCorrelation) {
        bestCorrelation = correlation;
        bestLag = lag;
      }
    }

    if (bestLag <= 0 || bestCorrelation < CLARITY_THRESHOLD) {
      return null;
    }

    // Parabolic interpolation around the best lag for sub-sample accuracy.
    let refinedLag = bestLag;
    if (bestLag > minLag && bestLag < maxLag) {
      const corrAt = (lag) => {
        let c = 0;
        for (let i = 0; i < data.length - lag; i++) {
          c += data[i] * data[i + lag];
        }
        return c / zeroLagEnergy;
      };
      const yPrev = corrAt(bestLag - 1);
      const yCurr = bestCorrelation;
      const yNext = corrAt(bestLag + 1);
      const denom = (yPrev - 2 * yCurr + yNext);
      if (denom !== 0) {
        const shift = 0.5 * (yPrev - yNext) / denom;
        refinedLag = bestLag + shift;
      }
    }

    const frequency = sampleRate / refinedLag;
    return { frequency, clarity: bestCorrelation };
  }

  function loop() {
    analyser.getFloatTimeDomainData(buffer);
    const result = detectPitch(buffer, audioContext.sampleRate);
    if (frameCallback) {
      if (result) {
        frameCallback({ frequency: result.frequency, note: frequencyToNote(result.frequency), clarity: result.clarity });
      } else {
        frameCallback(null);
      }
    }
    rafId = requestAnimationFrame(loop);
  }

  // Starts (or reuses) the shared mic/AudioContext and begins calling
  // onFrame(null | {frequency, note, clarity}) on every animation frame.
  // The one AudioContext for the whole app. iOS Safari limits how many can
  // exist, so score playback shares this rather than creating its own.
  // Call it from inside a user gesture: that is what lets iOS start audio.
  function getAudioContext() {
    if (!audioContext) {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioContext.state === 'suspended') {
      audioContext.resume();
    }
    return audioContext;
  }

  // Must be called synchronously from inside a user-gesture click handler.
  async function start(onFrame) {
    frameCallback = onFrame;
    listenerCount++;

    getAudioContext();
    if (audioContext.state === 'suspended') {
      await audioContext.resume();
    }

    if (!mediaStream) {
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      sourceNode = audioContext.createMediaStreamSource(mediaStream);
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      buffer = new Float32Array(analyser.fftSize);
      sourceNode.connect(analyser);
    }

    if (!rafId) {
      rafId = requestAnimationFrame(loop);
    }
  }

  // Stops the detection loop for the caller. Only fully tears down the
  // mic stream once nobody is listening, so switching tabs doesn't
  // spawn duplicate AudioContext/stream instances.
  function stop() {
    listenerCount = Math.max(0, listenerCount - 1);
    frameCallback = null;
    if (listenerCount === 0 && rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  // Parses a note string like "C4" or "A#3" back into a frequency in Hz.
  function noteToFrequency(noteString) {
    const match = /^([A-G]#?)(-?\d+)$/.exec(noteString);
    if (!match) return null;
    const [, name, octaveStr] = match;
    const noteIndex = NOTE_NAMES.indexOf(name);
    if (noteIndex === -1) return null;
    const octave = parseInt(octaveStr, 10);
    const midi = (octave + 1) * 12 + noteIndex;
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  return { BUILD: 'pitch 2026-11-29d', start, stop, getAudioContext,
           frequencyToNote, noteToFrequency, NOTE_NAMES };
})();
