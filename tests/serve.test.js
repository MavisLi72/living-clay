import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { createSite } from '../serve.js';

let site;
let origin;
before(async () => {
  site = createSite();
  await new Promise((ready) => site.listen(0, '127.0.0.1', ready));
  origin = { host: '127.0.0.1', port: site.address().port };
});
after(() => site.close());

// A fresh connection each time, and paths sent exactly as written.
const get = (path) => new Promise((resolve, reject) => {
  http.get({ ...origin, path, agent: false }, (response) => {
    response.resume();
    response.on('end', () => resolve({ status: response.statusCode, type: response.headers['content-type'] }));
  }).on('error', reject);
});

test('a page full of modules loads all at once', async () => {
  const answers = await Promise.all(Array.from({ length: 80 }, () => get('/sketch.js')));
  assert.ok(answers.every(({ status, type }) => status === 200 && type.startsWith('text/javascript')));
});

test('the front page opens, and bad addresses are refused without stopping the site', async () => {
  assert.equal((await get('/')).type.split(';')[0], 'text/html');
  assert.equal((await get('/nothing-here.js')).status, 404);
  assert.equal((await get('/%E0%A4%A')).status, 400);
  assert.equal((await get('/%2e%2e%2f%2e%2e%2fetc/hosts')).status, 403);
  assert.equal((await get('/.git/config')).status, 403);
  assert.equal((await get('/index.html')).status, 200);
});
