'use strict';

/**
 * Local Web Audio API sound effects (zero external audio file dependencies).
 */
window.LBRSound = (() => {
  let ctx = null;
  let muted = localStorage.getItem('lbr_sound_muted') === '1';

  function getContext() {
    if (muted) return null;
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playTone(freq, duration = 0.08, type = 'sine', gainVal = 0.08, delay = 0) {
    const audio = getContext();
    if (!audio) return;
    const now = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  return {
    isMuted() {
      return muted;
    },
    toggleMute() {
      muted = !muted;
      localStorage.setItem('lbr_sound_muted', muted ? '1' : '0');
      return muted;
    },
    diceRoll() {
      [260, 340, 290, 420, 520].forEach((f, idx) => playTone(f, 0.06, 'triangle', 0.07, idx * 0.055));
    },
    stepHop(stepIndex = 0) {
      playTone(440 + stepIndex * 35, 0.07, 'sine', 0.06);
    },
    yourTurn() {
      playTone(587.33, 0.11, 'sine', 0.08, 0);
      playTone(880, 0.16, 'sine', 0.09, 0.1);
    },
    chat() {
      playTone(660, 0.06, 'sine', 0.04);
    },
    victory() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => playTone(f, 0.22, 'triangle', 0.1, idx * 0.11));
    },
  };
})();
