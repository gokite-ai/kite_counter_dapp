import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { transformWithEsbuild } from 'vite';

// 使用项目已有的 TS 转换器执行同一个辅助模块，不复制声音实现或添加运行依赖。
const source = await readFile(new URL('./audioFeedback.ts', import.meta.url), 'utf8');
const { code } = await transformWithEsbuild(source, 'audioFeedback.ts', { loader: 'ts' });
let moduleId = 0;

async function fixture(t, options = {}) {
  const contexts = [];
  class AudioContext {
    constructor() {
      if (options.constructError) throw new Error('audio unavailable');
      this.state = options.state ?? 'running';
      this.currentTime = 10;
      this.destination = {};
      this.oscillators = [];
      this.gains = [];
      contexts.push(this);
    }
    createOscillator() {
      const osc = {
        onended: null,
        frequency: { setValueAtTime(value, time) { osc.frequencyValue = [value, time]; } },
        connect(node) { osc.output = node; },
        disconnect() { osc.disconnected = true; },
        start() { osc.started = true; },
        stop(time) {
          if (options.stopError) throw new Error('scheduling unavailable');
          osc.stopTime = time;
        },
      };
      this.oscillators.push(osc);
      return osc;
    }
    createGain() {
      const gain = {
        gain: {
          setValueAtTime(value, time) { gain.initial = [value, time]; },
          exponentialRampToValueAtTime(value, time) { gain.ramp = [value, time]; },
        },
        connect(node) { gain.output = node; },
        disconnect() { gain.disconnected = true; },
      };
      this.gains.push(gain);
      return gain;
    }
    resume() {
      return new Promise((resolve, reject) => {
        this.finishResume = () => { this.state = 'running'; resolve(); };
        this.rejectResume = reject;
      });
    }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const windowValue = options.unsupported ? {} : options.webkit
    ? { webkitAudioContext: AudioContext } : { AudioContext };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: windowValue });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'window', original);
    else delete globalThis.window;
  });
  const module = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}#${moduleId++}`);
  return { play: module.playCounterClick, contexts };
}

test('many confirmations share one live context and retain the original tone parameters', async (t) => {
  const { play, contexts } = await fixture(t);
  for (let i = 0; i < 20; i++) play();
  play(1046.5, 0.25);
  assert.equal(contexts.length, 1);
  const ctx = contexts[0];
  assert.equal(ctx.oscillators.length, 21);
  const [first, last] = [ctx.oscillators[0], ctx.oscillators.at(-1)];
  assert.equal(first.type, 'sine');
  assert.deepEqual(first.frequencyValue, [587.33, 10]);
  assert.equal(first.stopTime, 10.08);
  assert.deepEqual(last.frequencyValue, [1046.5, 10]);
  assert.equal(last.stopTime, 10.25);
  assert.deepEqual(ctx.gains.at(-1).initial, [0.15, 10]);
  assert.deepEqual(ctx.gains.at(-1).ramp, [0.001, 10.25]);
  assert.equal(last.output, ctx.gains.at(-1));
  assert.equal(ctx.gains.at(-1).output, ctx.destination);
  assert.equal(last.started, true);
});

test('ended tones disconnect their nodes without preventing another confirmation', async (t) => {
  const { play, contexts } = await fixture(t);
  play();
  const ctx = contexts[0];
  assert.equal(typeof ctx.oscillators[0].onended, 'function');
  ctx.oscillators[0].onended();
  assert.equal(ctx.oscillators[0].disconnected, true);
  assert.equal(ctx.gains[0].disconnected, true);
  play();
  assert.equal(contexts.length, 1);
  assert.equal(ctx.oscillators.length, 2);
});

test('suspended contexts allocate no tone until resumed and contain resume rejection', async (t) => {
  const first = await fixture(t, { state: 'suspended' });
  assert.equal(first.play(), undefined);
  assert.equal(first.contexts[0].oscillators.length, 0);
  first.contexts[0].finishResume();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(first.contexts[0].oscillators.length, 1);
  const second = await fixture(t, { state: 'suspended' });
  second.play();
  second.contexts[0].rejectResume(new Error('autoplay blocked'));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(second.contexts[0].oscillators.length, 0);
  second.play();
  assert.equal(second.contexts.length, 1);
  second.contexts[0].rejectResume(new Error('still blocked'));
  await Promise.resolve();
  await Promise.resolve();
});

test('partly scheduled tones release both nodes while audio failures remain nonblocking', async (t) => {
  const { play, contexts } = await fixture(t, { stopError: true });
  assert.doesNotThrow(() => play());
  assert.equal(contexts[0].oscillators[0].disconnected, true);
  assert.equal(contexts[0].gains[0].disconnected, true);
});

test('an externally closed context is replaced for the next confirmation', async (t) => {
  const { play, contexts } = await fixture(t);
  play();
  contexts[0].state = 'closed';
  play();
  assert.equal(contexts.length, 2);
  assert.equal(contexts[1].oscillators.length, 1);
});

test('unsupported audio, constructor failure, webkit fallback and server rendering stay safe', async (t) => {
  const unsupported = await fixture(t, { unsupported: true });
  assert.doesNotThrow(() => unsupported.play());
  assert.equal(unsupported.contexts.length, 0);
  const failed = await fixture(t, { constructError: true });
  assert.doesNotThrow(() => failed.play());
  const webkit = await fixture(t, { webkit: true });
  webkit.play();
  assert.equal(webkit.contexts.length, 1);
  delete globalThis.window;
  assert.doesNotThrow(() => webkit.play());
});

test('a burst while audio resumes queues a single tone instead of overlapping tones', async (t) => {
  const { play, contexts } = await fixture(t, { state: 'suspended' });
  play(587.33);
  const ctx = contexts[0];
  const firstResume = ctx.finishResume;
  play(700);
  play(880);
  assert.notEqual(ctx.finishResume, firstResume);
  assert.equal(ctx.oscillators.length, 0);
  // Model a context where only a later resume call makes progress.
  ctx.finishResume();
  firstResume();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(ctx.oscillators.length, 1);
  assert.deepEqual(ctx.oscillators[0].frequencyValue, [880, 10]);
  play(440);
  assert.equal(ctx.oscillators.length, 2);
});

test('a rejected earlier resume does not discard an outstanding later tone', async (t) => {
  const { play, contexts } = await fixture(t, { state: 'suspended' });
  play(440);
  const ctx = contexts[0];
  const rejectFirst = ctx.rejectResume;
  play(880, 0.2);
  const finishSecond = ctx.finishResume;
  rejectFirst(new Error('temporary failure'));
  await Promise.resolve();
  finishSecond();
  await Promise.resolve();
  assert.equal(ctx.oscillators.length, 1);
  assert.deepEqual(ctx.oscillators[0].frequencyValue, [880, 10]);
  assert.equal(ctx.oscillators[0].stopTime, 10.2);
});
