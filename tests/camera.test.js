import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { HandCamera } from '../hands/camera.js';

let workers;
let permission;
let frames;
const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const tick = () => new Promise((resolve) => setImmediate(resolve));

function fakeStream() {
  const track = { stopped: false, stop() { this.stopped = true; }, addEventListener() {} };
  return { track, getTracks: () => [track], getVideoTracks: () => [track] };
}

class FakeWorker {
  sent = [];
  constructor() {
    workers.push(this);
  }
  postMessage(message) {
    this.sent.push(message);
  }
  terminate() {
    this.ended = true;
  }
  say(data) {
    this.onmessage({ data });
  }
}

function setup() {
  const states = [];
  const seen = [];
  const video = { play: async () => {}, srcObject: null, requestVideoFrameCallback: (next) => frames.push(next) };
  const camera = new HandCamera(video, { onHands: (hands) => seen.push(hands), onState: (state) => states.push(state) });
  return { camera, video, states, seen };
}

beforeEach(() => {
  workers = [];
  frames = [];
  permission = Promise.withResolvers();
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true, value: { mediaDevices: { getUserMedia: () => permission.promise } },
  });
  Object.assign(globalThis, {
    Worker: FakeWorker, document: { hidden: false }, createImageBitmap: async () => ({ close() {} }),
  });
});
afterEach(() => {
  Object.defineProperty(globalThis, 'navigator', original);
  for (const name of ['Worker', 'document', 'createImageBitmap']) delete globalThis[name];
});

test('one frame is in flight at a time, and the newest waiting one goes next', async () => {
  const { camera, states, seen } = setup();
  const started = camera.start();
  permission.resolve(fakeStream());
  workers[0].say({ type: 'ready' });
  await started;
  assert.deepEqual(states, ['starting', 'on']);
  const sent = () => workers[0].sent.filter(({ type }) => type === 'frame').length;
  for (let i = 0; i < 3; i++) {
    frames.shift()();
    await tick();
  }
  assert.equal(sent(), 1);
  workers[0].say({ type: 'hands', hands: [{}], time: 1 });
  await tick();
  assert.equal(sent(), 2);
  assert.equal(seen.length, 1);
});

test('stopping lets go of the webcam', async () => {
  const { camera, video, states } = setup();
  const stream = fakeStream();
  const started = camera.start();
  permission.resolve(stream);
  workers[0].say({ type: 'ready' });
  await started;
  camera.stop();
  assert.equal(stream.track.stopped, true);
  assert.equal(video.srcObject, null);
  assert.equal(states.at(-1), 'off');
});

test('a webcam allowed after tracking failed to load is let go at once', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { camera, video, states } = setup();
  const stream = fakeStream();
  const started = camera.start();
  workers[0].say({ type: 'failed', message: 'offline' });
  await started;
  assert.equal(states.at(-1), 'missing');
  permission.resolve(stream);
  await tick();
  assert.equal(stream.track.stopped, true);
  assert.equal(video.srcObject, null);
});

test('a refused webcam is reported as blocked', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { camera, states } = setup();
  const started = camera.start();
  permission.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
  await started;
  assert.deepEqual(states, ['starting', 'blocked']);
});
