// The "waking up the server" signal in src/auth/api.js. fetch and the clock are faked, so this runs
// instantly in Node without a backend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api, onSlowChange } from '../src/auth/api.js';

function deferredFetch() {
  let resolve;
  const calls = [];
  globalThis.fetch = (url) => {
    calls.push(url);
    return new Promise((r) => { resolve = r; });
  };
  return { calls, respond: (status, body) => resolve(new Response(JSON.stringify(body), { status })) };
}

test('a slow request raises the "waking up" signal, and a reply clears it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [];
  onSlowChange((slow) => events.push(slow));
  const server = deferredFetch();

  const call = api('GET', '/me');
  t.mock.timers.tick(2999);
  assert.deepEqual(events, [], 'quick replies show nothing');
  t.mock.timers.tick(1);
  assert.deepEqual(events, [true]);

  server.respond(200, { email: 'a@example.com' });
  assert.deepEqual(await call, { email: 'a@example.com' });
  assert.deepEqual(events, [true, false]);
  assert.deepEqual(server.calls, ['/api/me']);
});

test('a fast request never shows the signal', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [];
  onSlowChange((slow) => events.push(slow));
  const server = deferredFetch();

  const call = api('GET', '/me');
  t.mock.timers.tick(500);
  server.respond(200, {});
  await call;
  t.mock.timers.tick(5000);
  assert.deepEqual(events, []);
});
