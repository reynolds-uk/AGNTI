import test from 'node:test';
import assert from 'node:assert/strict';
import { getRules } from '../src/rules-api.ts';
import type { FetchLike, ModelRules } from '../src/rules-api.ts';
import { rulesLines, rulesSurface } from '../src/rules-model.ts';

type Call = { url: string; init: RequestInit };

function fakeFetch(status: number, body?: unknown): { fetchFn: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    if (body === undefined) {
      return new Response(null, { status });
    }
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  return { fetchFn, calls };
}

test('getRules gets /api/rules with credentials and returns the reply', async () => {
  const reply: ModelRules = {
    set: true,
    rules: [{ lane: 'research', maxPence: 200, model: 'small-model' }],
    errors: [],
  };
  const { fetchFn, calls } = fakeFetch(200, reply);

  const result = await getRules(fetchFn);

  assert.deepEqual(result, reply);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/rules');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.credentials, 'same-origin');
});

test('each rule line names its lane and model', () => {
  const lines = rulesLines({
    set: true,
    rules: [
      { lane: 'research', maxPence: 200, model: 'small-model' },
      { lane: 'build', maxPence: null, model: 'big-model' },
      { lane: 'any', maxPence: null, model: 'plain-model' },
    ],
    errors: [],
  });

  assert.deepEqual(lines, [
    'Research jobs under £2.00 use small-model',
    'Build jobs use big-model',
    'Any job uses plain-model',
    'Otherwise: the first allowed model.',
  ]);
});

test('rulesLines says when no rules are set', () => {
  const lines = rulesLines({ set: false, rules: [], errors: [] });

  assert.deepEqual(lines, ['No model rules: each job uses the first allowed model.']);
});

test('rulesLines lists errors and says the rules are not in use', () => {
  const lines = rulesLines({
    set: false,
    rules: [],
    errors: ['Line 2: unknown lane', 'No model named "x"'],
  });

  assert.deepEqual(lines, [
    'The rules file has a problem, so no rules are in use:',
    'Line 2: unknown lane',
    'No model named "x"',
  ]);
});

test('rulesSurface keeps the rule rows apart from the otherwise line and counts only the rules', () => {
  const many = rulesSurface({
    online: true,
    loading: false,
    error: null,
    rules: {
      set: true,
      rules: [
        { lane: 'research', maxPence: 200, model: 'small-model' },
        { lane: 'build', maxPence: null, model: 'big-model' },
      ],
      errors: [],
    },
  });
  assert.equal(many.kind, 'many');
  if (many.kind !== 'many') throw new Error('expected many');
  assert.deepEqual(many.rules, [
    'Research jobs under £2.00 use small-model',
    'Build jobs use big-model',
  ]);
  assert.equal(many.otherwise, 'Otherwise: the first allowed model.');
  assert.deepEqual(many.lines, [...many.rules, many.otherwise]);

  const one = rulesSurface({
    online: true,
    loading: false,
    error: null,
    rules: { set: true, rules: [], errors: [] },
  });
  assert.equal(one.kind, 'one');
  if (one.kind !== 'one') throw new Error('expected one');
  assert.deepEqual(one.rules, []);
  assert.equal(one.otherwise, 'Otherwise: the first allowed model.');
});
