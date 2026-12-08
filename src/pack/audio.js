// Short, gesture-triggered foil and reveal sounds. No external audio assets.
let context;
export function playPackSound(kind, intensity = 0.5) {
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    context ??= new Audio();
    if (context.state === 'suspended') void context.resume().catch(() => {});
    const t = context.currentTime;
    if (kind === 'rip') {
      const length = Math.floor(context.sampleRate * .09);
      const buffer = context.createBuffer(1, length, context.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) samples[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * .18));
      const src = context.createBufferSource();
      src.buffer = buffer;
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1800 + intensity * 1900;
      const gain = context.createGain();
      gain.gain.value = .10;
      src.connect(filter).connect(gain).connect(context.destination);
      src.start();
      return;
    }
    [523.25, 659.25, 783.99].forEach((frequency, index) => {
      const start = t + .07 * index;
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(.001, start);
      gain.gain.exponentialRampToValueAtTime(.046, start + .015);
      gain.gain.exponentialRampToValueAtTime(.001, start + .45);
      osc.connect(gain).connect(context.destination);
      osc.start(start);
      osc.stop(start + .46);
    });
  } catch { /* Audio is optional on browsers with restricted audio output. */ }
}
