export type TapticPattern =
  | 'selection'
  | 'light'
  | 'medium'
  | 'heavy'
  | 'success'
  | 'warning'
  | 'error';

const TAPTIC_STORAGE_KEY = 'pv2_taptic_enabled';

const VIBRATION_PATTERNS: Record<TapticPattern, number | number[]> = {
  selection: 6,
  light: 10,
  medium: 16,
  heavy: 24,
  success: [10, 42, 18],
  warning: [16, 36, 16],
  error: [22, 30, 22, 30, 22],
};

let audioCtx: AudioContext | null = null;

export function isTapticEnabled(): boolean {
  try {
    const saved = localStorage.getItem(TAPTIC_STORAGE_KEY);
    if (saved === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function setTapticEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(TAPTIC_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // storage unavailable
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {
      // browser autoplay policy blocked audio resume
    });
  }
  return audioCtx;
}

/**
 * Synthesizes an ultra-short linear-actuator style micro-click so
 * devices without navigator.vibrate (iOS Safari, desktop) still feel
 * a crisp Taptic-like tactile response.
 */
function playAcousticImpulse(
  ctx: AudioContext,
  startFreq: number,
  endFreq: number,
  durationSec: number,
  peakGain: number,
  delaySec = 0,
  type: OscillatorType = 'sine',
): void {
  const startAt = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const filter = ctx.createBiquadFilter();

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(1400, startAt);

  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, startAt);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), startAt + durationSec);

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(peakGain, startAt + Math.min(0.004, durationSec * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startAt);
  osc.stop(startAt + durationSec + 0.005);
}

function playTapticSound(pattern: TapticPattern): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    switch (pattern) {
      case 'selection':
        playAcousticImpulse(ctx, 320, 150, 0.018, 0.032, 0, 'sine');
        break;
      case 'light':
        playAcousticImpulse(ctx, 270, 115, 0.024, 0.048, 0, 'triangle');
        break;
      case 'medium':
        playAcousticImpulse(ctx, 240, 88, 0.034, 0.072, 0, 'triangle');
        playAcousticImpulse(ctx, 560, 260, 0.012, 0.022, 0, 'sine');
        break;
      case 'heavy':
        playAcousticImpulse(ctx, 180, 62, 0.046, 0.09, 0, 'triangle');
        break;
      case 'success':
        playAcousticImpulse(ctx, 390, 240, 0.03, 0.055, 0, 'sine');
        playAcousticImpulse(ctx, 640, 520, 0.06, 0.065, 0.065, 'sine');
        break;
      case 'warning':
        playAcousticImpulse(ctx, 210, 120, 0.04, 0.06, 0, 'triangle');
        playAcousticImpulse(ctx, 180, 100, 0.045, 0.055, 0.075, 'triangle');
        break;
      case 'error':
        playAcousticImpulse(ctx, 175, 90, 0.042, 0.065, 0, 'triangle');
        playAcousticImpulse(ctx, 150, 72, 0.052, 0.065, 0.07, 'triangle');
        break;
    }
  } catch {
    // audio feedback unsupported or blocked
  }
}

export function triggerTaptic(pattern: TapticPattern = 'light'): void {
  if (!isTapticEnabled()) return;

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(VIBRATION_PATTERNS[pattern]);
    }
  } catch {
    // vibration API unavailable or denied
  }

  playTapticSound(pattern);
}
