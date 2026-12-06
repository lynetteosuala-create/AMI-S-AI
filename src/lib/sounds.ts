export type SoundKind = 'pop' | 'send' | 'receive' | 'emoji' | 'voice';

const SOUND_ENABLED_KEY = 'amis_ai_sound_enabled';
const SOUND_VOLUME_KEY = 'amis_ai_sound_volume';

let soundEnabled = true;
let soundVolume = 0.45;
let audioCtx: AudioContext | null = null;
let lastPopAt = 0;

try {
  const savedEnabled = window.localStorage.getItem(SOUND_ENABLED_KEY);
  if (savedEnabled === 'false') soundEnabled = false;
  const savedVol = Number(window.localStorage.getItem(SOUND_VOLUME_KEY));
  if (!Number.isNaN(savedVol) && savedVol >= 0 && savedVol <= 1) {
    soundVolume = savedVol;
  }
} catch {
  // Ignore storage restrictions
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx || audioCtx.state === 'closed') {
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function setSoundPreferences(enabled: boolean, volume: number): void {
  soundEnabled = Boolean(enabled);
  soundVolume = Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 0.45));
  try {
    window.localStorage.setItem(SOUND_ENABLED_KEY, String(soundEnabled));
    window.localStorage.setItem(SOUND_VOLUME_KEY, String(soundVolume));
  } catch {
    // Ignore storage restrictions
  }
}

export function playInteractionSound(kind: SoundKind = 'pop', force = false): void {
  if (!force && (!soundEnabled || soundVolume <= 0.01)) return;
  const nowMs = Date.now();
  if (kind === 'pop' && nowMs - lastPopAt < 45) return;
  if (kind === 'pop') lastPopAt = nowMs;

  const ctx = getAudioContext();
  if (!ctx) return;

  const baseGain = Math.max(0.02, soundVolume) * 0.16;
  const now = ctx.currentTime;

  const playTone = (
    startFreq: number,
    endFreq: number,
    startOffset: number,
    duration: number,
    peakGain: number,
    type: OscillatorType = 'sine'
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    const t0 = now + startOffset;
    osc.frequency.setValueAtTime(startFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + duration);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(peakGain, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.015);
  };

  switch (kind) {
    case 'pop':
      // Gentle water-droplet soft pop
      playTone(390, 610, 0, 0.065, baseGain * 0.9, 'sine');
      break;
    case 'emoji':
      // Light sparkling bubble pop
      playTone(540, 860, 0, 0.055, baseGain * 0.85, 'sine');
      break;
    case 'send':
      // Soft rising marimba two-note bubble chime
      playTone(460, 540, 0, 0.075, baseGain * 0.85, 'sine');
      playTone(620, 740, 0.045, 0.095, baseGain * 0.9, 'triangle');
      break;
    case 'receive':
      // Relaxing warm completion chime
      playTone(523.25, 528, 0, 0.13, baseGain * 0.65, 'sine');
      playTone(659.25, 662, 0.07, 0.16, baseGain * 0.7, 'sine');
      break;
    case 'voice':
      // Smooth warm harmonic activation tone
      playTone(440, 587.33, 0, 0.11, baseGain * 0.85, 'sine');
      break;
  }
}

export function bindGlobalButtonPopSounds(): () => void {
  if (typeof document === 'undefined') return () => {};
  const handler = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    const button = target.closest('button, [role="button"]') as HTMLElement | null;
    if (!button) return;
    if ((button as HTMLButtonElement).disabled || button.getAttribute('aria-disabled') === 'true') return;
    const customKind = button.dataset.sound;
    if (customKind === 'none') return;
    if (
      customKind === 'send' ||
      customKind === 'receive' ||
      customKind === 'emoji' ||
      customKind === 'voice' ||
      customKind === 'pop'
    ) {
      playInteractionSound(customKind);
      return;
    }
    playInteractionSound('pop');
  };

  document.addEventListener('click', handler, true);
  return () => document.removeEventListener('click', handler, true);
}
