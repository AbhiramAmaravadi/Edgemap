// XSS defences: output encoding (esc) and the input allowlist (cleanName).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esc, cleanName, NAME_MAX } from '../src/lib/escape.js';

test('esc encodes every HTML-significant character', () => {
  assert.equal(esc(`<img src=x onerror="alert('1')">\``), '&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&#96;');
  assert.equal(esc('Tom & Jerry'), 'Tom &amp; Jerry');
});

test('esc handles null, undefined and numbers', () => {
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(42), '42');
});

test('cleanName strips markup characters', () => {
  assert.equal(cleanName('<script>alert(1)</script>'), 'scriptalert1script');
  assert.ok(!/[<>"`=()]/.test(cleanName('<img src=x onerror=alert(1)>')));
});

test('cleanName keeps normal names, including accents', () => {
  assert.equal(cleanName("Zoë's Café & Co."), "Zoë's Café & Co.");
  assert.equal(cleanName('  lots   of   space '), ' lots of space ');
});

test('cleanName enforces the length limit', () => {
  assert.equal(cleanName('a'.repeat(100)).length, NAME_MAX);
});
