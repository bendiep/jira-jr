import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTheme } from '../public/theme.js';

test('invalid or missing themes fall back to system', () => {
  assert.equal(normalizeTheme(null), 'system');
  assert.equal(normalizeTheme('sepia'), 'system');
  assert.equal(normalizeTheme('dark'), 'dark');
});
