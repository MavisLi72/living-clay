import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toWindow } from '../hands/view.js';
import { Conversation, dryingStep, lineFor, placeSpeech } from '../interaction.js';

test('clay waits fifteen seconds, then dries over forty-five', () => {
  assert.equal(dryingStep(0, 14_000, 1000), 0);
  assert.ok(Math.abs(dryingStep(0, 15_500, 1000) - 500 / 45_000) < 1e-9);
  assert.equal(dryingStep(0.999, 60_000, 1000), 1);
});

test('what it says follows how soft it is, and lines repeat in turn', () => {
  assert.notEqual(lineFor(0.2, 0), lineFor(0.9, 0));
  assert.notEqual(lineFor(0.5, 0), lineFor(0.5, 1));
  assert.equal(lineFor(0.5, 0), lineFor(0.5, 3));
});

test('a conversation leaves pauses and forgets when reset', () => {
  const talk = new Conversation();
  const now = performance.now();
  talk.respond(0.2);
  const first = talk.current(now);
  assert.ok(first);
  talk.respond(0.9);
  assert.equal(talk.current(now), first);
  assert.equal(talk.current(now + 10_000), '');
  talk.greet();
  assert.equal(talk.current(now), 'Hi, friend!');
  talk.reset();
  assert.equal(talk.current(now), '');
});

test('the bubble stays inside the window and hides without a line', () => {
  const styles = {};
  const bubble = {
    hidden: true, textContent: '', offsetWidth: 200, offsetHeight: 50,
    style: { set transform(value) { styles.transform = value; }, setProperty: (name, value) => (styles[name] = value) },
  };
  placeSpeech(bubble, 'Hi', { x: 20, top: 10 }, { width: 390, height: 800 });
  assert.equal(bubble.hidden, false);
  assert.equal(styles.transform, 'translate(14.0px, 76.0px)');
  assert.equal(styles['--tail'], '-72.0px');
  placeSpeech(bubble, '', { x: 20, top: 10 }, { width: 390, height: 800 });
  assert.equal(bubble.hidden, true);
});

test('the camera picture is mirrored and reaches past the window edges', () => {
  const view = { width: 1280, height: 800 };
  const [middle, left, corner] = toWindow([{ x: 0.5, y: 0.5 }, { x: 0.9, y: 0.5 }, { x: 0.05, y: 0.05 }], 4 / 3, view);
  assert.deepEqual([middle.x, middle.y], [640, 400]);
  assert.ok(left.x < 100);
  assert.ok(corner.x > 1280 && corner.y < 0);
});
