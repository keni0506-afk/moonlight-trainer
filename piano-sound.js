'use strict';

// Recorded by Alexander Holm (Salamander Grand Piano), CC BY 3.0.
const pianoSamples = new Map([
  [21, 'A0'], [24, 'C1'], [30, 'Fs1'], [36, 'C2'], [42, 'Fs2'],
  [48, 'C3'], [54, 'Fs3'], [60, 'C4'], [66, 'Fs4'], [72, 'C5'],
  [78, 'Fs5'], [84, 'C6'], [90, 'Fs6'], [96, 'C7'], [102, 'Fs7'], [108, 'C8'],
]);
const pianoBanks = new WeakMap();

function loadPiano(context) {
  if (location.protocol === 'file:' || typeof context.decodeAudioData !== 'function') {
    return Promise.resolve(new Map());
  }
  if (!pianoBanks.has(context)) pianoBanks.set(context, fetchPiano(context));
  return pianoBanks.get(context);
}

async function fetchPiano(context) {
  const samples = new Map();
  const controller = new AbortController();
  let timer;
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => {
      controller.abort();
      resolve();
    }, 4500);
  });
  const downloads = Array.from(pianoSamples, async ([pitch, name]) => {
    const response = await fetch('samples/piano/' + name + '.mp3', { signal: controller.signal });
    if (!response.ok) throw new Error('Piano sample is unavailable: ' + name);
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    samples.set(pitch, buffer);
  });
  try {
    await Promise.race([Promise.allSettled(downloads), deadline]);
    return new Map(samples);
  } finally {
    clearTimeout(timer);
  }
}

function pianoVoice(context, bank, pitch) {
  let samplePitch;
  let distance = 7;
  for (const recorded of pianoSamples.keys()) {
    const difference = Math.abs(pitch - recorded);
    if (difference >= distance || !bank.has(recorded)) continue;
    samplePitch = recorded;
    distance = difference;
  }
  if (samplePitch === undefined) return null;
  const voice = context.createBufferSource();
  voice.buffer = bank.get(samplePitch);
  voice.playbackRate.value = 2 ** ((pitch - samplePitch) / 12);
  return voice;
}
