import test from 'node:test';
import assert from 'node:assert/strict';
import {
  projectName,
  recordText,
  searchQuery,
  contextWords,
  projectFilter,
} from '../src/http/input-limits.ts';

test('projectName accepts 1 to 80 characters', () => {
  assert.deepEqual(projectName('a'), { ok: true, value: 'a' });
  assert.deepEqual(projectName('a'.repeat(80)), { ok: true, value: 'a'.repeat(80) });
  assert.deepEqual(projectName('  hello  '), { ok: true, value: 'hello' });
  assert.deepEqual(projectName('😀'.repeat(80)), { ok: true, value: '😀'.repeat(80) });
  assert.deepEqual(projectName('a'.repeat(81)), {
    ok: false,
    error: 'Name must be 1 to 80 characters',
  });
  assert.deepEqual(projectName('😀'.repeat(81)), {
    ok: false,
    error: 'Name must be 1 to 80 characters',
  });
  assert.deepEqual(projectName(''), {
    ok: false,
    error: 'Name must be 1 to 80 characters',
  });
  assert.deepEqual(projectName('   '), {
    ok: false,
    error: 'Name must be 1 to 80 characters',
  });
  assert.deepEqual(projectName(null), {
    ok: false,
    error: 'Name must be 1 to 80 characters',
  });
  assert.deepEqual(projectName(42), {
    ok: false,
    error: 'Name must be 1 to 80 characters',
  });
});

test('recordText accepts 1 to 20,000 characters', () => {
  assert.deepEqual(recordText('a'), { ok: true, value: 'a' });
  assert.deepEqual(recordText('a'.repeat(20000)), {
    ok: true,
    value: 'a'.repeat(20000),
  });
  assert.deepEqual(recordText('  note  '), { ok: true, value: 'note' });
  assert.deepEqual(recordText('😀'.repeat(20000)), {
    ok: true,
    value: '😀'.repeat(20000),
  });
  assert.deepEqual(recordText('a'.repeat(20001)), {
    ok: false,
    error: 'Text must be 1 to 20,000 characters',
  });
  assert.deepEqual(recordText('😀'.repeat(20001)), {
    ok: false,
    error: 'Text must be 1 to 20,000 characters',
  });
  assert.deepEqual(recordText(''), {
    ok: false,
    error: 'Text must be 1 to 20,000 characters',
  });
  assert.deepEqual(recordText('   '), {
    ok: false,
    error: 'Text must be 1 to 20,000 characters',
  });
  assert.deepEqual(recordText(null), {
    ok: false,
    error: 'Text must be 1 to 20,000 characters',
  });
  assert.deepEqual(recordText(42), {
    ok: false,
    error: 'Text must be 1 to 20,000 characters',
  });
});

test('searchQuery accepts null or up to 200 characters without trimming', () => {
  assert.deepEqual(searchQuery(null), { ok: true, value: '' });
  assert.deepEqual(searchQuery(''), { ok: true, value: '' });
  assert.deepEqual(searchQuery('a'.repeat(200)), {
    ok: true,
    value: 'a'.repeat(200),
  });
  assert.deepEqual(searchQuery('  hi  '), { ok: true, value: '  hi  ' });
  assert.deepEqual(searchQuery('😀'.repeat(200)), {
    ok: true,
    value: '😀'.repeat(200),
  });
  assert.deepEqual(searchQuery('a'.repeat(201)), {
    ok: false,
    error: 'Search must be 200 characters or fewer',
  });
  assert.deepEqual(searchQuery('😀'.repeat(201)), {
    ok: false,
    error: 'Search must be 200 characters or fewer',
  });
  assert.deepEqual(searchQuery('   '), { ok: true, value: '   ' });
  assert.deepEqual(searchQuery(42 as unknown as string), {
    ok: false,
    error: 'Search must be 200 characters or fewer',
  });
});

test('contextWords accepts null or whole numbers from 50 to 2000', () => {
  assert.deepEqual(contextWords(null), { ok: true, value: 600 });
  assert.deepEqual(contextWords('50'), { ok: true, value: 50 });
  assert.deepEqual(contextWords('2000'), { ok: true, value: 2000 });
  assert.deepEqual(contextWords('49'), {
    ok: false,
    error: 'words must be a whole number from 50 to 2000',
  });
  assert.deepEqual(contextWords('2001'), {
    ok: false,
    error: 'words must be a whole number from 50 to 2000',
  });
  for (const bad of ['0', '-1', '1.5', '1e3', ' 600', '   ', '😀']) {
    assert.deepEqual(contextWords(bad), {
      ok: false,
      error: 'words must be a whole number from 50 to 2000',
    });
  }
  assert.deepEqual(contextWords(600 as unknown as string), {
    ok: false,
    error: 'words must be a whole number from 50 to 2000',
  });
});

test('projectFilter accepts null, empty, or whole numbers from 1 to MAX_SAFE_INTEGER', () => {
  assert.deepEqual(projectFilter(null), { ok: true, value: undefined });
  assert.deepEqual(projectFilter(''), { ok: true, value: undefined });
  assert.deepEqual(projectFilter('1'), { ok: true, value: 1 });
  assert.deepEqual(projectFilter(String(Number.MAX_SAFE_INTEGER)), {
    ok: true,
    value: Number.MAX_SAFE_INTEGER,
  });
  assert.deepEqual(projectFilter('0'), {
    ok: false,
    error: 'project must be a project number',
  });
  assert.deepEqual(projectFilter(String(Number.MAX_SAFE_INTEGER + 1)), {
    ok: false,
    error: 'project must be a project number',
  });
  for (const bad of ['-1', '1.5', '1e3', ' 600', '   ', '😀']) {
    assert.deepEqual(projectFilter(bad), {
      ok: false,
      error: 'project must be a project number',
    });
  }
  assert.deepEqual(projectFilter(1 as unknown as string), {
    ok: false,
    error: 'project must be a project number',
  });
});
