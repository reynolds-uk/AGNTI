import test from 'node:test';
import assert from 'node:assert/strict';
import { packLines } from '../src/packs-model.ts';

const now = new Date(2026, 11, 16, 12, 0, 0);
const today = new Date(2026, 11, 16, 12, 0, 0).toISOString();
const yesterday = new Date(2026, 11, 15, 12, 0, 0).toISOString();

test('singular item and file', () => {
  const lines = packLines(
    [{ name: 'Starter', files: 1, items: 1, lastImported: today }],
    now,
  );

  assert.equal(lines.length, 1);
  assert.equal(lines[0].key, 'Starter');
  assert.equal(lines[0].title, 'Starter');
  assert.ok(lines[0].line.startsWith('1 item from 1 file · last loaded '));
});

test('plural items and files', () => {
  const lines = packLines(
    [{ name: 'Starter', files: 4, items: 12, lastImported: yesterday }],
    now,
  );

  assert.equal(lines.length, 1);
  assert.equal(lines[0].key, 'Starter');
  assert.equal(lines[0].title, 'Starter');
  assert.ok(lines[0].line.startsWith('12 items from 4 files · last loaded '));
});

test('sorted by name, case-insensitive', () => {
  const lines = packLines(
    [
      { name: 'zeta', files: 1, items: 2, lastImported: today },
      { name: 'Alpha', files: 1, items: 1, lastImported: today },
      { name: 'beta', files: 2, items: 3, lastImported: today },
    ],
    now,
  );

  assert.deepEqual(
    lines.map((entry) => entry.title),
    ['Alpha', 'beta', 'zeta'],
  );
});

test('empty list gives []', () => {
  assert.deepEqual(packLines([], now), []);
});
