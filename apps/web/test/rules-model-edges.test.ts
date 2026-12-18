import test from 'node:test';
import assert from 'node:assert/strict';
import { rulesLines } from '../src/rules-model.ts';
import type { ModelRules } from '../src/rules-api.ts';

test('errors win over rules and set, keeping the errors in order', () => {
  const lines = rulesLines({
    set: true,
    rules: [{ lane: 'build', maxPence: null, model: 'small-model' }],
    errors: ['line 3: bad lane', 'line 7: missing model'],
  });
  assert.deepEqual(lines, [
    'The rules file has a problem, so no rules are in use:',
    'line 3: bad lane',
    'line 7: missing model',
  ]);
});

test('a missing rules list is not read when there are errors', () => {
  const bad = {
    set: true,
    rules: null,
    errors: ['line 1: not a list'],
  } as unknown as ModelRules;
  assert.deepEqual(rulesLines(bad), [
    'The rules file has a problem, so no rules are in use:',
    'line 1: not a list',
  ]);
});

test('set true with no rules returns only the fallback line', () => {
  assert.deepEqual(rulesLines({ set: true, rules: [], errors: [] }), [
    'Otherwise: the first allowed model.',
  ]);
});

test('set false ignores rules that are present', () => {
  const lines = rulesLines({
    set: false,
    rules: [{ lane: 'research', maxPence: 200, model: 'small-model' }],
    errors: [],
  });
  assert.deepEqual(lines, ['No model rules: each job uses the first allowed model.']);
});

test('a research rule with a null limit leaves out the under clause', () => {
  const lines = rulesLines({
    set: true,
    rules: [{ lane: 'research', maxPence: null, model: 'small-model' }],
    errors: [],
  });
  assert.deepEqual(lines, [
    'Research jobs use small-model',
    'Otherwise: the first allowed model.',
  ]);
});

test('a research limit of zero pence is shown as under £0.00', () => {
  const lines = rulesLines({
    set: true,
    rules: [{ lane: 'research', maxPence: 0, model: 'tiny-model' }],
    errors: [],
  });
  assert.deepEqual(lines, [
    'Research jobs under £0.00 use tiny-model',
    'Otherwise: the first allowed model.',
  ]);
});

test('a build rule ignores a non-null limit', () => {
  const lines = rulesLines({
    set: true,
    rules: [{ lane: 'build', maxPence: 99999, model: 'big-model' }],
    errors: [],
  });
  assert.deepEqual(lines, [
    'Build jobs use big-model',
    'Otherwise: the first allowed model.',
  ]);
});

test('an unknown lane falls through to the any job line', () => {
  const rule = { lane: 'other', maxPence: 150, model: 'any-model' } as unknown as ModelRules['rules'][number];
  const lines = rulesLines({ set: true, rules: [rule], errors: [] });
  assert.equal(lines[0], 'Any job uses any-model');
});

test('model text with spaces, quotes, emoji and non-English letters is kept as given', () => {
  const model = ' modèle "é" 🚀 日本 ';
  const lines = rulesLines({
    set: true,
    rules: [
      { lane: 'research', maxPence: 150, model },
      { lane: 'any', maxPence: null, model },
    ],
    errors: [],
  });
  assert.equal(lines[0], `Research jobs under £1.50 use ${model}`);
  assert.equal(lines[1], `Any job uses ${model}`);
});

test('repeated and out-of-order rules are kept in the order given', () => {
  const rules: ModelRules = {
    set: true,
    rules: [
      { lane: 'any', maxPence: null, model: 'z-model' },
      { lane: 'build', maxPence: null, model: 'a-model' },
      { lane: 'any', maxPence: null, model: 'z-model' },
    ],
    errors: [],
  };
  assert.deepEqual(rulesLines(rules), [
    'Any job uses z-model',
    'Build jobs use a-model',
    'Any job uses z-model',
    'Otherwise: the first allowed model.',
  ]);
});

test('the same call twice gives the same answer', () => {
  const rules: ModelRules = {
    set: true,
    rules: [{ lane: 'research', maxPence: 200, model: 'small-model' }],
    errors: [],
  };
  assert.deepEqual(rulesLines(rules), rulesLines(rules));
});

test('a very long model name is kept whole', () => {
  const model = 'm'.repeat(5000);
  const lines = rulesLines({
    set: true,
    rules: [{ lane: 'build', maxPence: null, model }],
    errors: [],
  });
  assert.equal(lines[0], `Build jobs use ${model}`);
});
