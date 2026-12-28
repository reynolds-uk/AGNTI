import test from 'node:test';
import assert from 'node:assert/strict';
import { PACKS_EMPTY, packLines } from '../src/packs-model.ts';

const now = new Date(2026, 11, 16, 12, 0, 0);
const today = new Date(2026, 11, 16, 12, 0, 0).toISOString();
const yesterday = new Date(2026, 11, 15, 12, 0, 0).toISOString();

test('empty list returns an empty result', () => {
  assert.deepEqual(packLines([], now), []);
});

test('PACKS_EMPTY describes no packs loaded', () => {
  assert.equal(
    PACKS_EMPTY,
    'No packs loaded. Packs are loaded on the Record machine with a command.',
  );
});

test('zero counts use plural words', () => {
  const lines = packLines(
    [{ name: 'Empty', files: 0, items: 0, lastImported: today }],
    now,
  );

  assert.equal(lines[0].line, '0 items from 0 files · last loaded the 16th');
});

test('two counts use plural words', () => {
  const lines = packLines(
    [{ name: 'Pair', files: 2, items: 2, lastImported: today }],
    now,
  );

  assert.equal(lines[0].line, '2 items from 2 files · last loaded the 16th');
});

test('large counts are shown as full numbers', () => {
  const lines = packLines(
    [{ name: 'Big', files: 1000000, items: 1000001, lastImported: today }],
    now,
  );

  assert.equal(
    lines[0].line,
    '1000001 items from 1000000 files · last loaded the 16th',
  );
});

test('names with spaces, quotes, emoji and non-English letters are kept', () => {
  const name = 'Café "Notes" 🚀 — 日本語 pack';
  const lines = packLines(
    [{ name, files: 1, items: 1, lastImported: today }],
    now,
  );

  assert.equal(lines[0].key, name);
  assert.equal(lines[0].title, name);
  assert.ok(lines[0].line.startsWith('1 item from 1 file · last loaded '));
});

test('a very long name is kept unchanged', () => {
  const name = 'x'.repeat(5000);
  const lines = packLines(
    [{ name, files: 1, items: 1, lastImported: today }],
    now,
  );

  assert.equal(lines[0].title.length, 5000);
  assert.equal(lines[0].key, name);
});

test('packs are sorted case-insensitively while keeping original case', () => {
  const lines = packLines(
    [
      { name: 'beta', files: 1, items: 1, lastImported: today },
      { name: 'Alpha', files: 1, items: 1, lastImported: today },
      { name: 'gamma', files: 1, items: 1, lastImported: today },
    ],
    now,
  );

  assert.deepEqual(
    lines.map((line) => line.title),
    ['Alpha', 'beta', 'gamma'],
  );
});

test('input array is not mutated and repeated calls match', () => {
  const input = [
    { name: 'Zeta', files: 2, items: 3, lastImported: yesterday },
    { name: 'Alpha', files: 1, items: 1, lastImported: today },
  ];
  const first = packLines(input, now);
  const second = packLines(input, now);

  assert.deepEqual(
    input.map((pack) => pack.name),
    ['Zeta', 'Alpha'],
  );
  assert.deepEqual(first, second);
});

test('duplicate names are kept as separate entries', () => {
  const lines = packLines(
    [
      { name: 'Same', files: 1, items: 1, lastImported: today },
      { name: 'Same', files: 2, items: 2, lastImported: yesterday },
    ],
    now,
  );

  assert.equal(lines.length, 2);
  assert.equal(lines[0].key, 'Same');
  assert.equal(lines[1].key, 'Same');
});

test('sorting a non-string name against a string throws', () => {
  const packs = [
    { name: 'Alpha', files: 1, items: 1, lastImported: today },
    { name: 42, files: 1, items: 1, lastImported: today },
  ] as unknown as Parameters<typeof packLines>[0];

  assert.throws(() => packLines(packs, now), TypeError);
});
