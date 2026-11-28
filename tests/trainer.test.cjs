const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');
const { chromium, devices, webkit } = require('playwright');

const url = process.env.TRAINER_URL || pathToFileURL(path.resolve(__dirname, '../index.html')).href;
const firstMeasure = ['ソ♯2', 'ド♯3', 'ミ3', 'ソ♯3', 'ド♯3', 'ミ3', 'ソ♯3', 'ド♯4',
  'ミ3', 'ソ♯3', 'ド♯4', 'ミ4', 'ソ♯3', 'ド♯4', 'ミ4'];

async function createPage(t, engine, device) {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const page = await browser.newPage(devices[device]);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  return page;
}

async function layout(page) {
  return page.evaluate(() => {
    const root = document.scrollingElement;
    const viewport = window.visualViewport;
    const piano = document.querySelector('#piano').getBoundingClientRect();
    return {
      overflow: [root.scrollWidth - root.clientWidth, root.scrollHeight - root.clientHeight],
      offset: [scrollX, scrollY, viewport.offsetLeft, viewport.offsetTop],
      piano: [piano.left, piano.top, piano.right, piano.bottom],
      viewport: [viewport.width, viewport.height],
    };
  });
}

for (const engine of [webkit, chromium]) {
  test(`${engine.name()} · 4/8/15音の練習と横画面`, async t => {
    const page = await createPage(t, engine, 'iPhone SE (3rd gen) landscape');
    await page.goto(url);
    await page.locator('#screen-mode').tap();
    const before = await layout(page);
    assert.deepEqual(before.overflow, [0, 0]);
    assert.deepEqual(before.offset, [0, 0, 0, 0]);
    const [left, top, right, bottom] = before.piano;
    assert.ok(left >= 0 && top >= 0 && right <= before.viewport[0] && bottom <= before.viewport[1]);

    await page.evaluate(() => window.scrollTo(1000, 1000));
    assert.equal(await page.locator('#piano').evaluate(piano =>
      piano.dispatchEvent(new Event('touchmove', { cancelable: true, bubbles: true }))), false);
    if (engine === chromium) {
      const session = await page.context().newCDPSession(page);
      await session.send('Input.synthesizeScrollGesture', {
        x: (left + right) / 2, y: (top + bottom) / 2,
        xDistance: 180, yDistance: 100, gestureSourceType: 'touch'
      });
    }
    for (const length of [4, 8, 15]) {
      await page.selectOption('#length', String(length));
      await page.getByRole('button', { name: 'ファ2', exact: true }).tap();
      assert.match(await page.locator('#msg').textContent(), /もう一度/);
      assert.equal(await page.locator('#count').textContent(), `1 / ${length}音`);
      for (const name of firstMeasure.slice(0, length)) {
        assert.equal(await page.locator('.key.target').getAttribute('aria-label'), name);
        await page.getByRole('button', { name, exact: true }).tap();
      }
      assert.match(await page.locator('#next').textContent(), /クリア/);
      assert.deepEqual(await layout(page), before);
    }
    await page.locator('#restart').tap();
    assert.equal(await page.locator('#count').textContent(), '1 / 15音');
  });

  test(`${engine.name()} · 練習速度、落下と発音の同期、一時停止`, async t => {
    const page = await createPage(t, engine, 'iPhone 14 landscape');
    await useAudioClock(page);
    await page.goto(url);
    const before = await layout(page);
    assert.equal(await page.locator('.version').textContent(), 'v0.8.0');
    await page.locator('#screen-mode').tap();
    await page.selectOption('#length', '4');

    for (const speed of [1100, 750, 430]) {
      const tick = speed / 1000;
      await page.selectOption('#speed', String(speed));
      await page.evaluate(() => { window.tones = []; window.audioTime = 100; });
      await page.locator('#demo').tap();
      const downbeat = 100.035 + Math.max(tick, 1.05);
      await atTime(page, downbeat);
      assert.equal(await page.locator('.key.demo-right').count(), 0);
      for (let unit = 1; unit <= 4; unit++) await atTime(page, downbeat + unit * tick - 0.04);
      const tones = await page.evaluate(() => window.tones);
      assert.deepEqual(tones.map(tone => tone.pitch), [44, 49, 52, 56]);
      for (let i = 0; i < tones.length; i++) {
        assert.equal(Math.round((tones[i].start - downbeat) * 1000), (i + 1) * speed);
        assert.equal(Math.round((tones[i].end - tones[i].start) * 1000), speed);
      }
      await page.locator('#stop').tap();
    }

    await page.evaluate(() => { window.tones = []; window.audioTime = 100; });
    await page.locator('#fast').tap();
    const downbeat = 101.085;
    const tick = 60 / 168 / 4;
    await atTime(page, downbeat + tick - 0.05);
    const high = await lowestPixel(page, 'ソ♯2', [255, 72, 220]);
    await atTime(page, downbeat + tick - 0.01);
    const low = await lowestPixel(page, 'ソ♯2', [255, 72, 220]);
    const height = await page.locator('#fall').evaluate(c => c.height);
    assert.ok(high >= 0 && low > high && low > 0.94 * height, JSON.stringify({ high, low, height }));
    await atTime(page, downbeat + tick + 0.004);
    assert.equal(await page.locator('.key.demo-right').getAttribute('aria-label'), 'ソ♯2');
    const right = (await page.evaluate(() => window.tones)).find(tone => tone.pitch === 44);
    assert.ok(Math.abs(right.start - (downbeat + tick)) < 1e-6);

    await page.locator('#pause').tap();
    const pausedImage = await page.locator('#fall').evaluate(c => c.toDataURL());
    const pausedTones = await page.evaluate(() => window.tones.length);
    await atTime(page, 108);
    assert.equal(await page.locator('#fall').evaluate(c => c.toDataURL()), pausedImage);
    assert.equal(await page.evaluate(() => window.tones.length), pausedTones);
    assert.equal(await page.locator('#pause').textContent(), '再開');
    await page.locator('#pause').tap();
    await atTime(page, 108.05);
    assert.equal(await page.locator('.key.demo-right').getAttribute('aria-label'), 'ソ♯2');
    assert.ok(await page.evaluate(previous => window.tones.length > previous, pausedTones));
    await page.locator('#stop').tap();
    assert.equal(await page.locator('.piano.playing').count(), 0);
    assert.equal(await page.locator('.key.demo-right,.key.demo-left').count(), 0);
    assert.deepEqual(await layout(page), before);
  });

  test(`${engine.name()} · 収録全小節の音域、左右の手、区間ループ`, async t => {
    const page = await createPage(t, engine, 'iPhone SE (3rd gen) landscape');
    await useAudioClock(page);
    await page.goto(url);
    const before = await layout(page);
    const score = await page.evaluate(() => moonlightScore);
    assert.equal(score.measures.length, 201);
    for (const [i, measure] of score.measures.slice(0, 8).entries()) {
      assert.equal(measure.length, 16);
      assert.deepEqual(measure.left.map(note => note.at), [0,2,4,6,8,10,12,14]);
      assert.equal(measure.right[0].at, [0,2,4,6,7].includes(i) ? 1 : 0);
      assert.equal(measure.right.at(-1).at + measure.right.at(-1).length, 16);
      assert.ok([...measure.left, ...measure.right].flatMap(note => note.pitches).every(pitch => pitch >= 21 && pitch <= 108));
    }
    assert.deepEqual(score.measures.slice(0, 8).map(measure => measure.left[0].pitches[0]), [37,37,36,36,35,35,33,33]);
    assert.deepEqual(score.measures[3].left[6].pitches, [36,48]);
    assert.deepEqual(score.measures[5].right.at(-1).pitches, [73,77,80,85]);
    assert.deepEqual(score.measures[6].right.at(-1).pitches, [73,78,85]);
    assert.deepEqual(score.measures[7].right.at(-1).pitches, [73,79,85]);
    assert.equal(await page.getByRole('button', { name: 'ラ1', exact: true }).count(), 1);
    assert.equal(await page.getByRole('button', { name: 'ド♯6', exact: true }).count(), 1);

    await page.selectOption('#to', '2');
    await page.selectOption('#from', '7');
    assert.equal(await page.inputValue('#to'), '7');
    await page.selectOption('#to', '8');
    await page.selectOption('#hand', 'left');
    await page.check('#repeat');
    await page.locator('#fast').tap();
    const start = 101.085;
    const tick = 60 / 168 / 4;
    await atTime(page, start + 0.01);
    assert.equal(await page.locator('#measure').textContent(), '第7小節');
    assert.equal(await page.locator('.key.demo-left').getAttribute('aria-label'), 'ラ1');
    assert.equal(await page.locator('.key.demo-right').count(), 0);
    await atTime(page, start + 16 * tick + 0.01);
    assert.equal(await page.locator('#measure').textContent(), '第8小節');
    const lap = start + 32 * tick;
    await atTime(page, lap - 0.03);
    assert.ok(await page.evaluate(lap => window.tones.some(tone =>
      tone.pitch === 33 && Math.abs(tone.start - lap) < 1e-6), lap));
    await atTime(page, lap + 0.01);
    await page.getByRole('button', { name: 'ソ♯2', exact: true }).tap();
    assert.equal(await page.locator('#count').textContent(), '1 / 8音');
    assert.equal(await page.locator('#measure').textContent(), '第7小節');
    assert.deepEqual(await layout(page), before);

    await page.selectOption('#hand', 'right');
    assert.equal(await page.locator('.piano.playing').count(), 0);
    assert.ok(await page.evaluate(() => window.tones.some(tone => tone.cancelled)));
    await page.uncheck('#repeat');
    await page.selectOption('#speed', '125');
    await page.evaluate(() => { window.audioTime = 100; window.tones = []; });
    await page.locator('#section').tap();
    await atTime(page, start + 0.126);
    assert.equal(await page.locator('.key.demo-right').getAttribute('aria-label'), 'ド♯3');
    assert.equal(await page.locator('.key.demo-left').count(), 0);
    await page.selectOption('#speed', 'fast');
    await atTime(page, start + 0.17);
    assert.equal(await page.locator('.piano.playing').count(), 1);
    assert.deepEqual(await layout(page), before);

    await page.selectOption('#from', '2');
    await page.selectOption('#to', '2');
    await page.selectOption('#hand', 'both');
    await page.evaluate(() => { window.audioTime = 100; window.tones = []; });
    await page.locator('#fast').tap();
    const accent = start + 12 * tick;
    await atTime(page, accent - 0.03);
    const result = await page.evaluate(({ accent, tick }) => window.tones
      .filter(tone => Math.abs(tone.start - accent) < 1e-6 && Math.abs(tone.end - tone.start - tick) < 1e-6)
      .map(tone => tone.pitch).sort((a,b) => a-b), { accent, tick });
    assert.deepEqual(result, [37,49,68,73,76,80]);
    await atTime(page, accent + 0.01);
    assert.equal(await page.locator('.key.demo-right').count(), 4);
    assert.equal(await page.locator('.key.demo-left').count(), 2);
    await atTime(page, start + 16 * tick + 0.02);
    assert.match(await page.locator('#msg').textContent(), /終わりました/);
    await page.evaluate(() => { moonlightScore.measures[1].right[0].pitches = [109]; });
    await page.locator('#fast').tap();
    assert.match(await page.locator('#msg').textContent(), /固定鍵盤の音域/);
    assert.equal(await page.locator('.piano.playing').count(), 0);
    assert.deepEqual(await layout(page), before);
  });
}

async function useAudioClock(page) {
  await page.addInitScript(() => {
    window.audioTime = 100;
    window.tones = [];
    window.AudioContext = class {
      constructor() { window.testAudio = this; }
      state = 'running';
      async resume() { this.state = 'running'; }
      destination = {};
      get currentTime() { return window.audioTime; }
      createOscillator() {
        const note = {};
        return {
          frequency: {},
          connect() {},
          start(start) {
            note.pitch = Math.round(69 + 12 * Math.log2(this.frequency.value / 440));
            note.start = start;
            window.tones.push(note);
          },
          stop(end) {
            if (end === undefined) note.cancelled = true;
            else note.end = end;
          },
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {},
          disconnect() {},
        };
      }
    };
  });
}

async function atTime(page, time) {
  await page.evaluate(time => {
    window.audioTime = time;
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, time);
}

async function lowestPixel(page, name, color) {
  return page.evaluate(({ name, color }) => {
    const canvas = document.querySelector('#fall');
    const bounds = canvas.getBoundingClientRect();
    const key = document.querySelector('.key[aria-label="' + name + '"]').getBoundingClientRect();
    const x = Math.round((key.left + key.width / 2 - bounds.left) * canvas.width / bounds.width);
    const pixels = canvas.getContext('2d').getImageData(x, 0, 1, canvas.height).data;
    for (let y = canvas.height - 1; y >= 0; y--) {
      if (color.every((channel, i) => Math.abs(pixels[y * 4 + i] - channel) <= 12)) return y;
    }
    return -1;
  }, { name, color });
}

test('chromium · 実際の Web Audio で高速再生が完了する', async t => {
  const page = await createPage(t, chromium, 'iPhone 14 landscape');
  await page.goto(url);
  await page.selectOption('#to', '1');
  await page.locator('#fast').tap();
  await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('終わりました'),
    null, { timeout: 6500 });
});

test('全曲の反復、カデンツァ後の同期と最後の和音', async t => {
  const page = await createPage(t, chromium, 'iPhone SE (3rd gen) landscape');
  await useAudioClock(page);
  await page.goto(url);
  assert.equal(await page.inputValue('#to'), '201');
  assert.equal(await page.locator('.key').count(), 88);

  const score = await page.evaluate(() => sectionScore('fast'));
  assert.equal(score.bars.length, 264);
  assert.equal(score.length, 264 * 16);
  assert.deepEqual(score.bars.slice(63, 67).map(bar => bar.number), [64,65,2,3]);
  assert.deepEqual(score.bars.slice(126, 130).map(bar => bar.number), [63,64,66,67]);
  assert.equal(score.bars.at(-1).number, 201);
  assert.ok(score.events.every(note => note.at >= 0 && note.length > 0 &&
    note.at + note.length <= score.length + 1e-9 && note.pitches.every(pitch => pitch >= 21 && pitch <= 108)));

  // Omitting Staff changes during export keeps these cross-staff runs with the right hand.
  const bars = await page.evaluate(() => moonlightScore.measures.slice(184, 188));
  assert.ok(bars.slice(0, 3).every(bar => bar.right.length > 10 && bar.left.length === 0));
  assert.ok(bars[3].right.some(note => note.pitches.includes(81) && note.length === 2));

  const last = score.bars.at(-1).at;
  const finalChord = hand => score.events.filter(note => note.at === last && note.hand === hand)
    .flatMap(note => note.pitches).sort((a, b) => a - b);
  assert.deepEqual(finalChord('right'), [61,64,68,73]);
  assert.deepEqual(finalChord('left'), [37,40,44,49]);

  await page.locator('#whole').tap();
  const tick = 60 / 168 / 4;
  const endStart = 101.085 + last * tick;
  await atTime(page, endStart - 0.04);
  const simultaneous = await page.evaluate(time => window.tones
    .filter(note => Math.abs(note.start - time) < 1e-6)
    .map(note => note.pitch).sort((a, b) => a - b), endStart);
  assert.deepEqual(simultaneous, [37,40,44,49,61,64,68,73]);
  await atTime(page, endStart + 0.02);
  assert.equal(await page.locator('#measure').textContent(), '第201小節');
  await atTime(page, 101.085 + score.length * tick + 0.04);
  assert.match(await page.locator('#msg').textContent(), /終わりました/);
});

test('webkit · 実物のピアノ用ガイドが音声APIなしで最後まで動く', async t => {
  const page = await createPage(t, webkit, 'iPhone SE (3rd gen) landscape');
  await page.addInitScript(() => {
    window.AudioContext = class {
      constructor() { throw new Error('Silent practice must not open audio'); }
    };
    window.lockEvents = [];
    Object.defineProperty(navigator, 'wakeLock', { value: {
      async request(type) {
        window.lockEvents.push(type);
        return { async release() { window.lockEvents.push('released'); } };
      },
    } });
  });
  await page.goto(url);
  const before = await layout(page);
  await page.selectOption('#from', '201');
  await page.check('#silent');
  await page.locator('#fast').tap();
  assert.match(await page.locator('#msg').textContent(), /ガイド再生中/);
  await page.waitForFunction(() => document.querySelector('.key.demo-right'), null, { timeout: 5000 });
  assert.equal(await page.locator('#measure').textContent(), '第201小節');
  await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('終わりました'),
    null, { timeout: 5000 });
  assert.deepEqual(await layout(page), before);
  assert.deepEqual(await page.evaluate(() => window.lockEvents), ['screen', 'released']);
});

test('webkit · 角丸描画がない環境でも落下ノートが止まらない', async t => {
  const page = await createPage(t, webkit, 'iPhone SE (3rd gen) landscape');
  await page.addInitScript(() => {
    CanvasRenderingContext2D.prototype.roundRect = undefined;
  });
  await page.goto(url);
  await page.selectOption('#to', '1');
  await page.check('#silent');
  await page.locator('#fast').tap();
  await page.waitForFunction(() => document.querySelector('.key.demo-right'), null, { timeout: 5000 });
  await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('終わりました'),
    null, { timeout: 5000 });
});

test('webkit · 音声の中断と描画エラーのあとに同じ小節から再開できる', async t => {
  const page = await createPage(t, webkit, 'iPhone SE (3rd gen) landscape');
  await useAudioClock(page);
  await page.goto(url);
  await page.locator('#whole').tap();
  const tick = 60 / 168 / 4;
  const time = 101.085 + 35 * tick;
  await atTime(page, time);
  assert.equal(await page.locator('#measure').textContent(), '第3小節');
  await page.evaluate(() => { window.testAudio.state = 'interrupted'; });
  await atTime(page, time);
  assert.match(await page.locator('#msg').textContent(), /音声が中断/);
  assert.equal(await page.locator('#pause').textContent(), '再開');
  await page.locator('#pause').tap();
  await atTime(page, time + 0.07);
  assert.equal(await page.locator('#measure').textContent(), '第3小節');
  assert.equal(await page.locator('#pause').textContent(), '一時停止');

  await page.evaluate(() => {
    const paint = document.querySelector('#fall').getContext('2d');
    const fill = paint.fill;
    paint.fill = function () {
      paint.fill = fill;
      throw new Error('Temporary renderer failure');
    };
  });
  await atTime(page, time + 0.10);
  assert.match(await page.locator('#msg').textContent(), /再生が中断/);
  await page.locator('#pause').tap();
  await atTime(page, time + 0.17);
  assert.equal(await page.locator('#measure').textContent(), '第3小節');
  assert.equal(await page.locator('#pause').textContent(), '一時停止');
});

test('webkit · 準備中に音声が返らなくても無音ガイドから再開できる', async t => {
  const page = await createPage(t, webkit, 'iPhone SE (3rd gen) landscape');
  await page.addInitScript(() => {
    window.AudioContext = class {
      state = 'suspended';
      resume() { return new Promise(() => {}); }
    };
  });
  await page.goto(url);
  await page.selectOption('#from', '201');
  await page.locator('#fast').tap();
  await page.waitForFunction(() => document.querySelector('#pause').textContent === '再開',
    null, { timeout: 5500 });
  assert.match(await page.locator('#msg').textContent(), /再生を開始できません/);
  await page.check('#silent');
  await page.locator('#pause').tap();
  assert.match(await page.locator('#msg').textContent(), /ガイド再生中/);
  await page.waitForFunction(() => document.querySelector('.key.demo-right'), null, { timeout: 5000 });
  assert.equal(await page.locator('#measure').textContent(), '第201小節');
});

test('chromium · 実際のMP3でピアノ音を鳴らし、無音ガイドは音源を読み込まない', async t => {
  const page = await createPage(t, chromium, 'iPhone SE (3rd gen) landscape');
  const sampleRequests = [];
  const contentTypes = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.mp3': 'audio/mpeg' };
  await page.route('https://moonlight.test/**', route => {
    const file = new URL(route.request().url()).pathname.slice(1) || 'index.html';
    if (!/^(?:vendor\/midi-parser\.js|[a-z-]+\.(?:html|css|js)|samples\/piano\/[A-F][s]?[0-8]\.mp3)$/.test(file)) {
      return route.fulfill({ status: 404 });
    }
    if (file.endsWith('.mp3')) sampleRequests.push(file);
    return route.fulfill({ path: path.resolve(__dirname, '..', file), contentType: contentTypes[path.extname(file)] });
  });
  await page.addInitScript(() => {
    window.sampleVoices = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (time) {
      window.sampleVoices.push({ time, rate: this.playbackRate.value, length: this.buffer.length });
      return start.call(this, time);
    };
  });
  await page.goto('https://moonlight.test/');
  await page.selectOption('#to', '1');
  await page.check('#silent');
  await page.locator('#fast').tap();
  await page.waitForFunction(() => document.querySelector('.key.demo-right'), null, { timeout: 12000 });
  assert.deepEqual(sampleRequests, []);
  await page.locator('#stop').tap();
  await page.uncheck('#silent');
  await page.selectOption('#hand', 'right');
  await page.locator('#fast').tap();
  await page.waitForFunction(() => window.sampleVoices.length > 0, null, { timeout: 12000 });
  const sample = await page.evaluate(() => window.sampleVoices[0]);
  assert.ok(sample.length > 0 && Math.abs(sample.rate - 2 ** (2 / 12)) < 1e-6);
  assert.equal(sampleRequests.length, 16);
  await page.locator('#stop').tap();
});

for (const engine of [webkit, chromium]) {
  test(`${engine.name()} · バッハ全曲、初期区間と曲切替`, async t => {
    const page = await createPage(t, engine, 'iPhone SE (3rd gen) landscape');
    await useAudioClock(page);
    await page.goto(url);
    const before = await layout(page);
    assert.equal(await page.inputValue('#to'), '201');
    await page.selectOption('#piece', 'bach');
    assert.equal(await page.inputValue('#from'), '1');
    assert.equal(await page.inputValue('#to'), '4');
    assert.equal(await page.inputValue('#speed'), '250');
    assert.equal(await page.locator('#whole').textContent(), '全曲 ♩=84');
    assert.deepEqual(await layout(page), before);

    await page.selectOption('#hand', 'right');
    await page.locator('#fast').tap();
    const tick = 60 / 84 / 4;
    const start = 101.085;
    await atTime(page, start + tick / 2);
    assert.equal(await page.locator('.demo-left,.demo-right').count(), 0);
    await atTime(page, start + 2 * tick + 0.01);
    assert.equal(await page.locator('.demo-right').getAttribute('aria-label'), 'ソ4');
    assert.equal(await page.locator('.demo-left').count(), 0);

    await page.locator('#whole').tap();
    assert.equal(await page.inputValue('#to'), '35');
    assert.equal(await page.inputValue('#hand'), 'both');
    const score = await page.evaluate(() => sectionScore('fast'));
    assert.equal(score.bars.length, 35);
    assert.equal(score.events.length, 549);
    assert.equal(score.length, 560);
    const last = score.bars.at(-1).at;
    assert.deepEqual(score.events.filter(note => note.at === last).flatMap(note => note.pitches).sort((a,b) => a-b),
      [36,48,64,67,72]);
    const finalStart = start + 2 * tick + 0.01 + 1.085 + last * tick;
    await atTime(page, finalStart + 0.01);
    assert.equal(await page.locator('#measure').textContent(), '第35小節');
    assert.equal(await page.locator('.demo-right').count(), 3);
    assert.equal(await page.locator('.demo-left').count(), 2);

    await page.selectOption('#piece', 'moonlight');
    assert.equal(await page.locator('.piano.playing').count(), 0);
    assert.equal(await page.inputValue('#to'), '201');
    assert.equal(await page.locator('#whole').textContent(), '全曲 ♩=168');
    const bachUrl = new URL(url);
    bachUrl.searchParams.set('piece', 'bach');
    await page.goto(bachUrl.href);
    assert.equal(await page.inputValue('#piece'), 'bach');
    assert.equal(await page.inputValue('#to'), '4');
    assert.deepEqual(await layout(page), before);
  });
}

for (const engine of [webkit, chromium]) {
  test(`${engine.name()} · オリジナル曲の区間リピートと全8小節`, async t => {
    const page = await createPage(t, engine, 'iPhone SE (3rd gen) landscape');
    await useAudioClock(page);
    const starlightUrl = new URL(url);
    starlightUrl.searchParams.set('piece', 'starlight');
    await page.goto(starlightUrl.href);
    assert.equal(await page.inputValue('#piece'), 'starlight');
    assert.equal(await page.inputValue('#to'), '2');
    assert.equal(await page.inputValue('#speed'), '250');
    const before = await layout(page);
    assert.deepEqual(before.overflow, [0, 0]);

    await page.selectOption('#hand', 'left');
    await page.check('#repeat');
    await page.locator('#section').tap();
    const start = 101.085;
    await atTime(page, start + 0.01);
    assert.equal(await page.locator('.demo-left').getAttribute('aria-label'), 'レ3');
    assert.equal(await page.locator('.demo-right').count(), 0);
    await atTime(page, start + 16 * 0.25 + 0.01);
    assert.equal(await page.locator('#measure').textContent(), '第2小節');
    await atTime(page, start + 32 * 0.25 + 0.01);
    assert.equal(await page.locator('#measure').textContent(), '第1小節');
    await page.locator('#stop').tap();
    await page.uncheck('#repeat');

    await page.evaluate(() => { window.audioTime = 200; });
    await page.locator('#whole').tap();
    assert.equal(await page.inputValue('#to'), '8');
    assert.equal(await page.inputValue('#hand'), 'both');
    const score = await page.evaluate(() => sectionScore('fast'));
    assert.equal(score.bars.length, 8);
    assert.equal(score.events.length, 78);
    assert.equal(score.length, 128);
    const tick = 60 / 90 / 4;
    await atTime(page, 201.085 + 125 * tick);
    assert.equal(await page.locator('#measure').textContent(), '第8小節');
    assert.equal(await page.locator('.demo-right').getAttribute('aria-label'), 'レ4');
    assert.equal(await page.locator('.demo-left').getAttribute('aria-label'), 'レ3');
    await atTime(page, 201.085 + 128 * tick + 0.02);
    assert.match(await page.locator('#msg').textContent(), /終わりました/);
    assert.deepEqual(await layout(page), before);
  });
}

for (const engine of [webkit, chromium]) {
  test(`${engine.name()} · MIDIを端末内で開き、左右と小節を切り替えられる`, async t => {
    const { writeMidi } = require('midi-file');
    const page = await createPage(t, engine, 'iPhone SE (3rd gen) landscape');
    await useAudioClock(page);
    await page.goto(url);
    const requests = [];
    page.on('request', request => requests.push(request.url()));
    const endOfTrack = { deltaTime: 0, meta: true, type: 'endOfTrack' };
    const note = (deltaTime, type, channel, noteNumber) => ({
      deltaTime, type, channel, noteNumber, velocity: type === 'noteOn' ? 90 : 0,
    });
    const signature = (deltaTime, numerator) => ({
      deltaTime, numerator, denominator: 4, metronome: 24, thirtyseconds: 8, meta: true, type: 'timeSignature',
    });
    const fixture = Buffer.from(writeMidi({
      header: { format: 1, ticksPerBeat: 480 },
      tracks: [
        [
          signature(0, 3), { deltaTime: 0, meta: true, type: 'setTempo', microsecondsPerBeat: 625000 },
          signature(1440, 4), endOfTrack,
        ],
        [
          { deltaTime: 0, meta: true, type: 'trackName', text: 'Upper' },
          note(0, 'noteOn', 0, 72), note(480, 'noteOff', 0, 72),
          note(960, 'noteOn', 0, 74), note(480, 'noteOff', 0, 74), endOfTrack,
        ],
        [
          { deltaTime: 0, meta: true, type: 'trackName', text: 'Lower' },
          note(0, 'noteOn', 1, 48), note(480, 'noteOff', 1, 48),
          note(960, 'noteOn', 1, 50), note(480, 'noteOff', 1, 50), endOfTrack,
        ],
      ],
    }));
    const chooserEvent = page.waitForEvent('filechooser');
    await page.locator('#open-midi').tap();
    const chooser = await chooserEvent;
    await chooser.setFiles({ name: 'Practice.mid', mimeType: 'audio/midi', buffer: fixture });
    await page.waitForFunction(() => document.querySelector('#piece').value === 'local');
    assert.equal(await page.locator('#piece option:checked').textContent(), 'Practice');
    assert.equal(await page.inputValue('#to'), '2');
    assert.equal(await page.locator('#whole').textContent(), '全曲 ♩=96');
    assert.equal(await page.locator('#screen-mode').isDisabled(), true);
    assert.equal(await page.locator('#midi-left').isVisible(), true);
    assert.deepEqual((await page.evaluate(() => sectionScore('fast'))).bars.map(bar => bar.at), [0, 12]);
    assert.deepEqual((await layout(page)).overflow, [0, 0]);

    await page.locator('#fast').tap();
    await atTime(page, 101.1);
    assert.equal(await page.locator('.demo-right').getAttribute('aria-label'), 'ド5');
    assert.equal(await page.locator('.demo-left').getAttribute('aria-label'), 'ド3');
    await atTime(page, 101.085 + 12 * 60 / 96 / 4 + 0.01);
    assert.equal(await page.locator('#measure').textContent(), '第2小節');
    await page.selectOption('#midi-right', '2:1');
    await page.selectOption('#midi-left', '1:0');
    const swapped = await page.evaluate(() => sectionScore('fast'));
    assert.equal(swapped.events.find(event => event.hand === 'right').pitches[0], 48);

    await page.locator('#midi-file').setInputFiles({
      name: 'invalid.mid', mimeType: 'audio/midi', buffer: Buffer.from('not a MIDI file'),
    });
    await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('読み取れません'));
    assert.equal(await page.inputValue('#piece'), 'local');
    assert.deepEqual(requests, []);

    await page.selectOption('#piece', 'bach');
    assert.equal(await page.locator('#midi-left').isVisible(), false);
    assert.equal(await page.inputValue('#to'), '4');
    assert.equal(await page.locator('#screen-mode').isDisabled(), false);
  });
}
