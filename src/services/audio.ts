let context: AudioContext | null = null;

export function sound(kind: 'tick' | 'clack' | 'retract' | 'print', enabled: boolean): void {
  if (!enabled) return;
  try {
    context ??= new AudioContext();
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = kind === 'clack' ? 'square' : 'triangle';
    oscillator.frequency.setValueAtTime(kind === 'retract' ? 150 : kind === 'print' ? 95 : kind === 'clack' ? 80 + Math.floor(Math.random() * 3) * 8 : 480, now);
    oscillator.frequency.exponentialRampToValueAtTime(kind === 'clack' ? 45 : 150, now + 0.1);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (kind === 'retract' ? 0.22 : 0.09));
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.24);
  } catch { /* Audio unavailable */ }
}
