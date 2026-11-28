'use strict';

const maxLocalMidiBytes = 2 * 1024 * 1024;

function readLocalMidi(buffer) {
  validateMidiChunks(buffer);
  const midi = parseImportedMidi(new Uint8Array(buffer));
  const { ticksPerBeat } = midi.header;
  const meters = new Map([[0, { numerator: 4, denominator: 4 }]]);
  const voices = new Map();
  const notes = [];
  let tempo = 120;
  let outside = 0;
  let starts = 0;

  for (const [track, events] of midi.tracks.entries()) {
    const name = events.find(event => event.type === 'trackName')?.text?.trim().slice(0, 40);
    const pressed = new Map();
    let tick = 0;
    for (const event of events) {
      tick += event.deltaTime;
      if (tick > ticksPerBeat * 8000) throw new Error('曲が長すぎます');
      if (event.type === 'setTempo' && tick === 0 && event.microsecondsPerBeat > 0) {
        tempo = Math.min(320, Math.max(20, Math.round(60000000 / event.microsecondsPerBeat)));
      }
      if (event.type === 'timeSignature') {
        const { numerator, denominator } = event;
        if (numerator > 0 && numerator <= 32 && denominator >= 1 && denominator <= 32) {
          meters.set(tick, { numerator, denominator });
        }
      }
      if (event.channel === 9 || (event.type !== 'noteOn' && event.type !== 'noteOff')) continue;
      const voice = track + ':' + event.channel;
      const pitch = event.noteNumber;
      const key = voice + ':' + pitch;
      if (event.type === 'noteOn' && event.velocity > 0) {
        if (++starts > 30000) throw new Error('音符が多すぎます（上限3万音）');
        if (!pressed.has(key)) pressed.set(key, { times: [], next: 0 });
        pressed.get(key).times.push(tick);
        continue;
      }
      const queue = pressed.get(key);
      if (!queue) continue;
      const start = queue.times[queue.next++];
      if (queue.next === queue.times.length) pressed.delete(key);
      if (tick <= start) continue;
      if (pitch < 21 || pitch > 108) {
        outside++;
        continue;
      }
      if (!voices.has(voice)) {
        const label = (name || 'トラック ' + (track + 1)) + ' · Ch ' + (event.channel + 1);
        voices.set(voice, { label, pitchSum: 0, count: 0 });
      }
      const part = voices.get(voice);
      part.pitchSum += pitch;
      part.count++;
      notes.push({ voice, pitch, start, end: tick });
    }
  }
  if (!notes.length) throw new Error('88鍵で演奏できる音符が見つかりません');

  notes.sort((a, b) => a.start - b.start);
  const end = notes.reduce((last, note) => Math.max(last, note.end), 0);
  const changes = Array.from(meters).sort((a, b) => a[0] - b[0]);
  const bars = [];
  let meter = 0;
  for (let from = 0; from < end;) {
    if (changes[meter + 1]?.[0] === from) meter++;
    const { numerator, denominator } = changes[meter][1];
    const nextChange = changes[meter + 1]?.[0] ?? Infinity;
    const to = Math.min(nextChange, from + ticksPerBeat * numerator * 4 / denominator);
    bars.push({ from, to });
    if (bars.length > 1000) throw new Error('小節数が多すぎます（上限1,000小節）');
    from = to;
  }

  const order = Array.from(voices).sort(([, a], [, b]) => a.pitchSum / a.count - b.pitchSum / b.count);
  const hands = order.length === 2 ? new Map([[order[0][0], 'left'], [order[1][0], 'right']]) : new Map();
  return { bars, notes, voices, hands, unitsPerTick: 4 / ticksPerBeat, tempo, outside };
}

function validateMidiChunks(buffer) {
  const invalid = () => new Error('MIDIファイルを読み取れません');
  if (buffer.byteLength < 14 || buffer.byteLength > maxLocalMidiBytes) throw invalid();
  const view = new DataView(buffer);
  if (view.getUint32(0) !== 0x4d546864) throw invalid(); // MThd
  const size = view.getUint32(4);
  const format = view.getUint16(8);
  const tracks = view.getUint16(10);
  const division = view.getUint16(12);
  if (size < 6 || tracks < 1 || tracks > 128 || !division || division >= 0x8000 || format > 1) {
    throw new Error('形式0・1の標準MIDI（拍単位）を選んでください');
  }
  let offset = 8 + size;
  for (let index = 0; index < tracks; index++) {
    if (offset + 8 > buffer.byteLength || view.getUint32(offset) !== 0x4d54726b) throw invalid(); // MTrk
    offset += 8 + view.getUint32(offset + 4);
  }
  if (offset > buffer.byteLength) throw invalid();
}

function localMidiScore(midi, rightVoice = 'auto', leftVoice = 'auto') {
  if (rightVoice === leftVoice && midi.voices.has(rightVoice)) throw new Error('左右には別のトラックを選んでください');
  const { bars, notes, unitsPerTick, hands } = midi;
  const measures = bars.map(({ from, to }) => ({ length: (to - from) * unitsPerTick, right: [], left: [] }));
  let bar = 0;
  let used = 0;
  for (const note of notes) {
    const automatic = hands.get(note.voice) ?? (note.pitch < 60 ? 'left' : 'right');
    let hand;
    if (note.voice === rightVoice || note.voice === leftVoice) hand = note.voice === rightVoice ? 'right' : 'left';
    else if ((automatic === 'right' ? rightVoice : leftVoice) === 'auto') hand = automatic;
    if (!hand) continue;
    while (note.start >= bars[bar].to) bar++;
    measures[bar][hand].push({
      at: (note.start - bars[bar].from) * unitsPerTick,
      length: (note.end - note.start) * unitsPerTick,
      pitches: [note.pitch],
    });
    used++;
  }
  if (!used) throw new Error('音符があるトラックを選んでください');
  return { unitsPerQuarter: 4, measures };
}
