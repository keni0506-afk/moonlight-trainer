'use strict';

const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { parseMidi } = require('midi-file');

const source = process.argv[2];
assert.ok(source, 'Usage: node scripts/import-bach.cjs wtk1-prelude1.mid');
const midi = parseMidi(readFileSync(source));
const signature = midi.tracks[0].find(event => event.type === 'timeSignature');
assert.deepEqual([signature.numerator, signature.denominator], [4, 4]);
const ticksPerUnit = midi.header.ticksPerBeat / 4;
const unitsPerBar = 16;
const barCount = 35;
const bars = Array.from({ length: barCount }, () => ({ right: [], left: [] }));
let noteCount = 0;
for (const [hand, staff] of [['right', 'upper:'], ['left', 'lower:2']]) {
  const track = midi.tracks.find(events => events.some(event => event.type === 'trackName' && event.text === staff));
  assert.ok(track, 'Missing staff ' + staff);
  const pressed = new Map();
  let time = 0;
  for (const event of track) {
    time += event.deltaTime;
    const pitch = event.noteNumber;
    if (event.type === 'noteOn' && event.velocity > 0) {
      assert.ok(!pressed.has(pitch), 'Overlapping equal pitches in one hand');
      pressed.set(pitch, time);
    } else if (event.type === 'noteOff' || event.type === 'noteOn') {
      const start = pressed.get(pitch);
      assert.ok(start !== undefined && time > start, 'Invalid note-off');
      pressed.delete(pitch);
      const at = start / ticksPerUnit;
      const duration = (time - start) / ticksPerUnit;
      const bar = Math.floor(at / unitsPerBar);
      assert.ok(bar >= 0 && bar < barCount && pitch >= 21 && pitch <= 108);
      bars[bar][hand].push([at % unitsPerBar, duration, pitch]);
      noteCount++;
    }
  }
  assert.equal(time, barCount * unitsPerBar * ticksPerUnit);
  assert.equal(pressed.size, 0);
}
assert.equal(noteCount, 549);
for (const bar of bars) {
  for (const notes of Object.values(bar)) notes.sort((a, b) => a[0] - b[0] || a[2] - b[2]);
}

const header = [
  "'use strict';",
  '// J. S. Bach, WTC I, Prelude in C major BWV 846. Mutopia-2011/09/12-5 (public domain).',
  '// Generated from the published MIDI by scripts/import-bach.cjs.',
  '// Each note is [start, duration, MIDI pitch] in sixteenth-note units.',
  'const bachPrelude = [',
].join('\n');
const lines = bars.map((bar, index) => '  ' + JSON.stringify([bar.right, bar.left]) + ', // ' + (index + 1));
writeFileSync(resolve(__dirname, '../score-bach.js'), header + '\n' + lines.join('\n') + '\n];\n');
