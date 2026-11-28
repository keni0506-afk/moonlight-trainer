'use strict';

const $ = id => document.getElementById(id);
const piano = $('piano');
const canvas = $('fall');
const paint = canvas.getContext('2d');
const keyMap = new Map();
const minPitch = 21; // A0
const maxPitch = 108; // C8
const theme = getComputedStyle(canvas);
const colors = {
  right: theme.getPropertyValue('--right-note').trim(),
  left: theme.getPropertyValue('--left-note').trim(),
};
const pitchNames = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
const names = ['ド','ド♯','レ','レ♯','ミ','ファ','ファ♯','ソ','ソ♯','ラ','ラ♯','シ'];
const label = pitch => names[pitch % 12] + (Math.floor(pitch / 12) - 1);
const isBlack = pitch => [1, 3, 6, 8, 10].includes(pitch % 12);
const pieces = {
  moonlight: {
    score: moonlightScore,
    fastBpm: 168,
    initialEnd: moonlightScore.measures.length,
    repeat: { start: 2, firstEnding: 65 },
    fingers: [1,2,3,5,1,2,3,5,1,2,3,5,1,2,5],
  },
  bach: { score: bachScore, fastBpm: 84, initialEnd: 4 },
  starlight: { score: starlightScore, fastBpm: 90, initialEnd: 2 },
};
const practiceLength = () => Math.min(practice.length, Number($('length').value));
let piece;
let practice;
let importedMidi;
let midiRequest = 0;
let progress = 0;
let audio;
let previewRequest = 0;
let playback;

const whites = [];
for (let pitch = minPitch; pitch <= maxPitch; pitch++) {
  if (!isBlack(pitch)) whites.push(pitch);
}
const whiteWidth = 1 / whites.length;
for (const [index, pitch] of whites.entries()) makeKey(pitch, false, index * whiteWidth, whiteWidth);
for (let pitch = minPitch; pitch <= maxPitch; pitch++) {
  if (!isBlack(pitch)) continue;
  const position = whites.filter(white => white < pitch).length * whiteWidth;
  makeKey(pitch, true, position - whiteWidth * 0.32, whiteWidth * 0.64);
}
piano.addEventListener('touchmove', event => event.preventDefault(), { passive: false });

function makeKey(pitch, black, left, width) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'key ' + (black ? 'black' : 'white');
  element.style.left = left * 100 + '%';
  element.style.width = width * 100 + '%';
  if (pitch % 12 === 0) element.textContent = 'C' + (Math.floor(pitch / 12) - 1);
  element.setAttribute('aria-label', label(pitch));
  element.addEventListener('pointerdown', event => {
    event.preventDefault();
    press(pitch);
  });
  element.addEventListener('click', event => {
    if (event.detail === 0) press(pitch);
  });
  piano.append(element);
  keyMap.set(pitch, { element, left, width });
}

function message(text, type = '') {
  $('msg').textContent = text;
  $('msg').className = type;
}

function renderPractice() {
  const limit = practiceLength();
  const end = progress >= limit;
  $('next').textContent = end ? 'クリア！' : '次：' + label(practice[progress].pitches[0]);
  const finger = piece.fingers?.[progress];
  $('finger').textContent = end || !finger ? '' : '指の目安：' + finger;
  $('count').textContent = Math.min(progress + 1, limit) + ' / ' + limit + '音';
  $('progress').max = Math.max(1, limit);
  $('progress').value = progress;
  for (const { element } of keyMap.values()) element.classList.remove('target');
  if (!end) keyMap.get(practice[progress].pitches[0]).element.classList.add('target');
  $('roll').replaceChildren();
  for (const note of practice.slice(progress, Math.min(limit, progress + 5))) {
    const element = document.createElement('span');
    element.className = 'note';
    element.textContent = label(note.pitches[0]);
    $('roll').append(element);
  }
  if (end) message('よくできました！', 'good');
}

function press(pitch) {
  const following = playback && playback.mode !== 'demo';
  if (!following) stop();
  if (!$('silent').checked) previewPitch(pitch);
  const { element } = keyMap.get(pitch);
  element.classList.add('active');
  setTimeout(() => element.classList.remove('active'), 140);
  if (following || progress >= practiceLength()) return;
  if (pitch === practice[progress].pitches[0]) {
    progress++;
    message('正解！', 'good');
    renderPractice();
  } else {
    message('もう一度。黄色い鍵盤を押してください', 'bad');
  }
}

async function getAudio() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) throw new Error('Web Audio unavailable');
  if (!audio || audio.state === 'closed') audio = new Audio();
  const context = audio;
  if (context.state === 'running') return context;
  let timeout;
  try {
    await Promise.race([
      context.resume(),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Audio is still suspended')), 3000);
      }),
    ]);
    if (context.state !== 'running') throw new Error('Audio is not running');
    return context;
  } finally {
    clearTimeout(timeout);
  }
}

function tone(context, bank, pitch, start, end, volume, output) {
  const sample = pianoVoice(context, bank, pitch);
  const voice = sample || context.createOscillator();
  const envelope = context.createGain();
  if (!sample) {
    voice.type = 'triangle';
    voice.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
  }
  const peak = sample ? volume * 1.7 : volume;
  const release = sample ? end + 0.055 : end;
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(peak, start + Math.min(sample ? 0.003 : 0.008, (end - start) / 3));
  if (sample) envelope.gain.setValueAtTime(peak, end);
  envelope.gain.exponentialRampToValueAtTime(0.0001, release);
  voice.connect(envelope);
  envelope.connect(output);
  voice.start(start);
  voice.stop(release);
  return voice;
}

async function previewPitch(pitch) {
  const request = ++previewRequest;
  try {
    const context = await getAudio();
    const bank = await loadPiano(context);
    if (request !== previewRequest) return;
    const start = context.currentTime;
    tone(context, bank, pitch, start, start + 0.45, 0.15, context.destination);
  } catch {
    if ($('msg').className !== 'good' && $('msg').className !== 'bad') {
      message('音を再生できませんでした');
    }
  }
}

function selectPiece() {
  stop();
  piece = pieces[$('piece').value];
  const { measures } = piece.score;
  practice = [];
  let at = 0;
  for (const measure of measures) {
    if (piece.local) break;
    practice.push(...measure.right.map(note => ({ ...note, at: at + note.at })));
    if (practice.length >= 15) break;
    at += measure.length;
  }
  for (const id of ['from', 'to']) {
    $(id).replaceChildren(...measures.map((_, index) => new Option(index + 1, index + 1)));
  }
  $('from').value = '1';
  $('to').value = String(piece.initialEnd);
  $('hand').value = 'both';
  $('speed').value = '250';
  $('fast-speed').textContent = '♩=' + piece.fastBpm;
  $('fast').textContent = '高速 ♩=' + piece.fastBpm;
  $('whole').textContent = '全曲 ♩=' + piece.fastBpm;
  $('piece-range').textContent = '全' + measures.length + '小節';
  for (const field of document.querySelectorAll('.midi-voice')) field.hidden = !piece.local;
  $('screen-mode').disabled = Boolean(piece.local);
  if (piece.local) {
    document.querySelector('.app').classList.remove('screen-mode');
    $('screen-mode').setAttribute('aria-pressed', 'false');
  }
  progress = 0;
  renderPractice();
}

function sectionScore(mode) {
  const left = Number($('from').value);
  const right = Number($('to').value);
  if (mode === 'demo') {
    const events = practice.slice(0, practiceLength()).map(note => ({ ...note, hand: 'right' }));
    const bars = piece.score.measures.slice(0, 2).map((_, index) => ({
      at: index * piece.score.measures[0].length, number: index + 1,
    })).filter(bar => bar.at <= events.at(-1).at);
    return prepareScore(events, bars, events.at(-1).at + events.at(-1).length);
  }
  const hand = $('hand').value;
  const hands = hand === 'both' ? ['right', 'left'] : [hand];
  const events = [];
  const bars = [];
  let length = 0;
  const measures = Array.from({ length: right - left + 1 }, (_, index) => left + index);
  const { repeat, score } = piece;
  if (repeat && left === 1 && right === score.measures.length) {
    measures.splice(repeat.firstEnding, 0, ...measures.slice(repeat.start - 1, repeat.firstEnding - 1));
  }
  let segmentEnd = 0;
  for (const [index, number] of measures.entries()) {
    const measure = score.measures[number - 1];
    if (index === 0 || measures[index - 1] + 1 !== number) {
      segmentEnd = length;
      for (let next = index; next < measures.length; next++) {
        if (next > index && measures[next] !== measures[next - 1] + 1) break;
        segmentEnd += score.measures[measures[next] - 1].length;
      }
    }
    bars.push({ at: length, number });
    for (const side of hands) {
      for (const note of measure[side]) {
        const at = length + note.at;
        events.push({ ...note, at, length: Math.min(note.length, segmentEnd - at), hand: side });
      }
    }
    length += measure.length;
  }
  return prepareScore(events, bars, length);
}

function prepareScore(events, bars, length) {
  events.sort((a, b) => a.at - b.at);
  const onsets = new Map();
  const shared = new Set();
  let maxLength = 0;
  for (const note of events) {
    maxLength = Math.max(maxLength, note.length);
    for (const pitch of note.pitches) {
      const key = note.at + ':' + pitch;
      if (onsets.has(key) && onsets.get(key) !== note.hand) shared.add(key);
      onsets.set(key, note.hand);
    }
  }
  return { events, bars, length, maxLength, shared };
}

function firstOnsetAtOrAfter(events, time) {
  let low = 0;
  let high = events.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (events[middle].at < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

function secondsPerUnit(mode) {
  const speed = $('speed').value;
  return mode === 'fast' || speed === 'fast'
    ? 60 / piece.fastBpm / piece.score.unitsPerQuarter
    : Number(speed) / 1000;
}

function gate(note) {
  return Math.min(note.length, note.release ?? note.length * (note.staccato ? 0.5 : 1));
}

function renderControls() {
  const paused = playback?.paused;
  $('pause').disabled = !playback || playback.pending;
  $('pause').textContent = paused ? '再開' : '一時停止';
  $('stop').disabled = !playback;
  piano.classList.toggle('playing', Boolean(playback));
}

async function keepScreenOn(run) {
  if (!navigator.wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (playback === run && !run.paused) run.wakeLock = lock;
    else await lock.release();
  } catch {
    // Devices may decline screen wake locks, for example in low power mode.
  }
}

function cancelAudio(run) {
  run.wakeLock?.release().catch(() => {});
  run.wakeLock = undefined;
  cancelAnimationFrame(run.frame);
  run.output?.disconnect();
  for (const voice of run.voices) {
    voice.onended = null;
    voice.stop();
  }
  run.voices.clear();
}

function stop() {
  if (!playback) return false;
  cancelAudio(playback);
  playback = undefined;
  renderControls();
  draw();
  return true;
}

function draw(time) {
  const width = canvas.width;
  const height = canvas.height;
  paint.clearRect(0, 0, width, height);
  for (const { element, left } of keyMap.values()) {
    element.classList.remove('demo-left', 'demo-right');
    if (element.classList.contains('black')) continue;
    paint.fillStyle = '#1a1320';
    paint.fillRect(Math.round(left * width), 0, 1, height);
  }
  if (!playback || time === undefined) {
    $('measure').textContent = '';
    return;
  }

  const { score, tick, repeat } = playback;
  const lead = Math.max(1, 1.05 / tick);
  const cycle = repeat ? Math.max(0, Math.floor(time / score.length)) : 0;
  const phase = time - cycle * score.length;
  const bar = score.bars.findLast(item => item.at <= phase) ?? score.bars[0];
  $('measure').textContent = '第' + bar.number + '小節';
  const pixelsPerUnit = height / lead;
  const scale = window.devicePixelRatio || 1;
  paint.fillStyle = '#2a1c30';
  for (let beat = Math.ceil(phase / piece.score.unitsPerQuarter) * piece.score.unitsPerQuarter;
    beat <= phase + lead && (repeat || beat < score.length); beat += piece.score.unitsPerQuarter) {
    const y = height - (beat - phase) * pixelsPerUnit;
    paint.fillRect(0, Math.round(y), width, 1);
  }
  // Blocks show written duration. The key light follows the sounding duration.
  for (let pass = cycle; pass <= cycle + (repeat ? 1 : 0); pass++) {
    const local = time - pass * score.length;
    const first = firstOnsetAtOrAfter(score.events, local - score.maxLength);
    for (let index = first; index < score.events.length; index++) {
      const note = score.events[index];
      if (note.at >= local + lead) break;
      const bottom = height - (note.at - local) * pixelsPerUnit;
      const top = bottom - note.length * pixelsPerUnit;
      if (bottom <= 0 || top >= height) continue;
      for (const pitch of note.pitches) {
        const { element, left, width: keyWidth } = keyMap.get(pitch);
        const shared = score.shared.has(note.at + ':' + pitch);
        const size = keyWidth * (shared ? 0.36 : 0.76);
        const x = left + (keyWidth - size) / 2 +
          (shared ? size / 2 * (note.hand === 'right' ? 1 : -1) : 0);
        const color = colors[note.hand];
        const sounding = local >= note.at && local < note.at + gate(note);
        drawNote(pitch, color, x * width, top, size * width, bottom, scale);
        if (sounding) {
          element.classList.add('demo-' + note.hand);
          const center = (x + size / 2) * width;
          const radius = 15 * scale;
          const glow = paint.createRadialGradient(center, height, 0, center, height, radius);
          glow.addColorStop(0, '#ffffffb0');
          glow.addColorStop(0.32, color + '90');
          glow.addColorStop(1, color + '00');
          paint.fillStyle = glow;
          paint.fillRect(center - radius, height - radius, radius * 2, radius);
        }
      }
    }
  }
}

function drawNote(pitch, color, x, top, width, bottom, scale) {
  paint.shadowColor = color;
  paint.shadowBlur = 7 * scale;
  paint.fillStyle = color;
  if (typeof paint.roundRect === 'function') {
    paint.beginPath();
    paint.roundRect(x, top, width, bottom - top, Math.min(width / 3, 3 * scale));
    paint.fill();
  } else {
    paint.fillRect(x, top, width, bottom - top);
  }
  paint.shadowBlur = 0;

  const visibleBottom = Math.min(bottom, canvas.height);
  if (visibleBottom - Math.max(0, top) < 11 * scale) return;
  paint.font = '600 ' + 8 * scale + 'px system-ui';
  const name = pitchNames[pitch % 12];
  if (paint.measureText(name).width > width - 2 * scale) return;
  paint.fillStyle = '#160b22';
  paint.textAlign = 'center';
  paint.textBaseline = 'bottom';
  paint.fillText(name, x + width / 2, visibleBottom - 1.5 * scale);
}

function resizeFall() {
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(canvas.clientWidth * scale);
  canvas.height = Math.round(canvas.clientHeight * scale);
  draw(playback?.time);
}
new ResizeObserver(resizeFall).observe(canvas);

function schedule(run, now, until) {
  const { score, context, anchor, tick } = run;
  // The cursor is monotonic across loop boundaries. Each event is queued once.
  while (run.cycle === 0 || run.repeat) {
    const note = score.events[run.index];
    const start = anchor + (run.cycle * score.length + note.at) * tick;
    if (start > until) break;
    const end = start + gate(note) * tick;
    const attack = Math.max(start, now, run.start);
    if (end - attack > 0.002) {
      const volume = note.accent ? 0.11 : note.hand === 'right' ? 0.16 : 0.10;
      for (const pitch of note.pitches) {
        const voice = tone(context, run.bank, pitch, attack, end, volume, run.output);
        run.voices.add(voice);
        voice.onended = () => run.voices.delete(voice);
      }
    }
    run.index++;
    if (run.index === score.events.length) {
      run.index = 0;
      run.cycle++;
    }
  }
}

async function begin(mode, score = sectionScore(mode), offset) {
  previewRequest++;
  stop();
  if (!score.events.length) {
    message('この区間に選んだ手の音符がありません', 'bad');
    return;
  }
  if (score.events.some(note => note.pitches.some(pitch => !keyMap.has(pitch)))) {
    message('この区間は固定鍵盤の音域で再生できません', 'bad');
    return;
  }
  const tick = secondsPerUnit(mode);
  const lead = Math.max(1, 1.05 / tick);
  const run = {
    mode, score, tick, repeat: $('repeat').checked,
    time: offset ?? -lead, pending: true,
    index: 0, cycle: 0, voices: new Set(),
  };
  playback = run;
  renderControls();
  message('再生を準備中…');
  try {
    draw(run.time);
    const context = $('silent').checked ? null : await getAudio();
    if (playback !== run || run.paused) return;
    if (context) {
      message('ピアノ音を読み込み中…');
      run.bank = await loadPiano(context);
      if (playback !== run || run.paused) return;
    }
    run.context = context;
    run.now = context ? () => context.currentTime : () => performance.now() / 1000;
    if (context) {
      run.output = context.createGain();
      run.output.connect(context.destination);
    }
    run.start = run.now() + 0.035;
    run.anchor = run.start - run.time * tick;
    run.pending = false;
    keepScreenOn(run);
    renderControls();
    const description = context ? 'お手本を再生中' : 'ガイド再生中 · 実物のピアノで練習';
    message(mode === 'fast' ? description + ' · ♩=' + piece.fastBpm : description);
    function frame() {
      if (playback !== run || run.paused) return;
      if (context && context.state !== 'running') {
        holdPlayback(run, '音声が中断されました。「再開」で続きから');
        return;
      }
      try {
        const now = run.now();
        const time = (Math.max(now, run.start) - run.anchor) / tick;
        if (!run.repeat && time >= score.length) {
          stop();
          message('再生が終わりました');
          return;
        }
        if (context) schedule(run, now, now + 0.16);
        draw(time);
        run.time = time;
        run.frame = requestAnimationFrame(frame);
      } catch {
        holdPlayback(run, '再生が中断されました。「再開」で続きから');
      }
    }
    frame();
  } catch {
    if (playback === run && !run.paused) holdPlayback(run, '再生を開始できません。「再開」または「ガイドのみ」をお試しください');
  }
}

function position(run) {
  if (run.pending || run.paused) return run.time;
  const elapsed = (Math.max(run.now(), run.start) - run.anchor) / run.tick;
  return run.repeat && elapsed >= 0 ? elapsed % run.score.length : elapsed;
}

function pause() {
  const run = playback;
  if (!run || run.pending) return;
  if (run.paused) {
    begin(run.mode, run.score, run.time);
    return;
  }
  run.time = position(run);
  holdPlayback(run, '一時停止中');
  draw(run.time);
}

function holdPlayback(run, description) {
  if (run.repeat && run.time >= 0) run.time %= run.score.length;
  run.pending = false;
  run.paused = true;
  cancelAudio(run);
  renderControls();
  message(description);
}

function updateTiming() {
  const run = playback;
  if (!run || run.paused) return;
  begin(run.mode, run.score, position(run));
}

function changeSection(id) {
  if (Number($('from').value) > Number($('to').value)) {
    $(id === 'from' ? 'to' : 'from').value = $(id).value;
  }
  if (stop()) message('区間または手を変更しました');
}

function restart() {
  stop();
  progress = 0;
  message('黄色い鍵盤を順番に押してください');
  renderPractice();
}

for (const mode of ['demo', 'section', 'fast']) {
  $(mode).addEventListener('click', () => begin(mode));
}
for (const id of ['from', 'to', 'hand']) {
  $(id).addEventListener('change', () => changeSection(id));
}
$('speed').addEventListener('change', () => {
  if (playback?.mode !== 'fast') updateTiming();
});
$('repeat').addEventListener('change', updateTiming);
$('silent').addEventListener('change', updateTiming);
$('whole').addEventListener('click', () => {
  $('from').value = '1';
  $('to').value = String(piece.score.measures.length);
  $('hand').value = 'both';
  begin('fast');
});
document.addEventListener('keydown', event => {
  if (event.code !== 'Space' || event.repeat || !playback ||
      event.target.closest('select, input, button, textarea')) return;
  event.preventDefault();
  pause();
});
$('screen-mode').addEventListener('click', () => {
  const enabled = document.querySelector('.app').classList.toggle('screen-mode');
  $('screen-mode').setAttribute('aria-pressed', String(enabled));
});
$('pause').addEventListener('click', pause);
$('stop').addEventListener('click', () => {
  if (stop()) message('お手本を停止しました');
});
$('restart').addEventListener('click', restart);
$('length').addEventListener('change', restart);
$('hear').addEventListener('click', () => {
  if (stop()) message('お手本を停止しました');
  previewPitch(practice[Math.min(progress, practiceLength() - 1)].pitches[0]);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && playback && !playback.paused) {
    playback.time = position(playback);
    holdPlayback(playback, '画面が切り替わったため一時停止しました。「再開」で続きから');
  }
});

$('open-midi').addEventListener('click', () => $('midi-file').click());
$('midi-file').addEventListener('change', async () => {
  const input = $('midi-file');
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  const request = ++midiRequest;
  try {
    if (file.size > maxLocalMidiBytes) throw new Error('2MB以下のMIDIを選んでください');
    const buffer = await file.arrayBuffer();
    if (request !== midiRequest) return;
    const parsed = readLocalMidi(buffer);
    const score = localMidiScore(parsed);
    importedMidi = parsed;
    pieces.local = { score, fastBpm: parsed.tempo, initialEnd: Math.min(4, score.measures.length), local: true };
    let option = $('piece').querySelector('option[value="local"]');
    if (!option) {
      option = new Option('', 'local');
      $('piece').add(option);
    }
    option.text = file.name.replace(/\.midi?$/i, '').slice(0, 60) || '手元のMIDI';
    for (const id of ['midi-right', 'midi-left']) {
      $(id).replaceChildren(
        new Option('自動', 'auto'), new Option('なし', 'none'),
        ...Array.from(parsed.voices, ([voice, part]) => new Option(part.label, voice)),
      );
      delete $(id).dataset.selected;
    }
    $('piece').value = 'local';
    selectPiece();
    message(parsed.outside ? 'MIDIを開きました。88鍵の範囲外は省略しました' : 'MIDIを開きました。端末内だけで練習できます');
  } catch (error) {
    if (request === midiRequest) message(error instanceof Error ? error.message : 'MIDIファイルを読み取れません', 'bad');
  }
});
for (const id of ['midi-right', 'midi-left']) {
  $(id).addEventListener('change', () => {
    const field = $(id);
    try {
      const score = localMidiScore(importedMidi, $('midi-right').value, $('midi-left').value);
      stop();
      piece.score = score;
      field.dataset.selected = field.value;
      message('左右のトラックを変更しました');
    } catch (error) {
      field.value = field.dataset.selected ?? 'auto';
      message(error.message, 'bad');
    }
  });
}
$('piece').addEventListener('change', () => {
  selectPiece();
  message('第1〜' + piece.initialEnd + '小節から練習できます');
});
const requestedPiece = new URLSearchParams(location.search).get('piece');
if (Object.hasOwn(pieces, requestedPiece)) $('piece').value = requestedPiece;
selectPiece();
resizeFall();
