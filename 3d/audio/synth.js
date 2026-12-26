// Small building blocks shared by the touch sounds and the music. Everything
// runs at the device's own sample rate and takes any BaseAudioContext, so the
// same code can be rendered offline and measured.
const noiseBuffers = new WeakMap();

export function noiseBuffer(ctx) {
  if (!noiseBuffers.has(ctx)) {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buffer);
  }
  return noiseBuffers.get(ctx);
}

export function envelope(ctx, time, attack, peak, release) {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(peak, time + attack);
  gain.gain.setTargetAtTime(0, time + attack, release / 4);
  return gain;
}

export function tone(ctx, out, { time, from, to = from, glide = 0.05, type = 'sine', gain, attack = 0.003, release }) {
  const oscillator = ctx.createOscillator();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(from, time);
  if (to !== from) oscillator.frequency.exponentialRampToValueAtTime(to, time + glide);
  oscillator.connect(envelope(ctx, time, attack, gain, release)).connect(out);
  oscillator.start(time);
  oscillator.stop(time + attack + release * 2);
}

export function hiss(ctx, out, { time, type = 'bandpass', from, to = from, q = 1, gain, attack = 0.004, release }) {
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer(ctx);
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, time);
  if (to !== from) filter.frequency.exponentialRampToValueAtTime(to, time + attack + release);
  source.connect(filter).connect(envelope(ctx, time, attack, gain, release)).connect(out);
  source.start(time, Math.random() * 1.5);
  source.stop(time + attack + release * 2);
}

// Struck objects ring at several unrelated pitches; `partials` lists them.
export function ring(ctx, out, { time, pitch, partials, gain, release }) {
  for (const [ratio, level, life] of partials)
    tone(ctx, out, { time, from: pitch * ratio, gain: gain * level, attack: 0.001, release: release * life });
}

// A small plastered room: early reflections, then a warm decaying tail.
export function roomImpulse(ctx, seconds = 1.7) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let soft = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const damping = 0.35 + 0.6 * t;
      soft += (Math.random() * 2 - 1 - soft) * (1 - damping);
      data[i] = soft * (1 - t) ** 3.2 * Math.min(1, i / (ctx.sampleRate * 0.004));
    }
    for (const [delay, level] of [[0.011, 0.5], [0.019, -0.38], [0.031, 0.3], [0.043, -0.2]])
      data[Math.floor((delay + channel * 0.0017) * ctx.sampleRate)] += level;
  }
  return buffer;
}
