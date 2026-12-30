import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasWords,
  projectName,
  recordText,
  searchQuery,
  contextWords,
  projectFilter,
} from '../src/http/input-limits.ts';

const NAME_ERROR = 'Name must be 1 to 80 characters';
const TEXT_ERROR = 'Text must be 1 to 20,000 characters';
const SEARCH_ERROR = 'Search must be 200 characters or fewer';
const WORDS_ERROR = 'words must be a whole number from 50 to 2000';
const PROJECT_ERROR = 'project must be a project number';

const missing = (error: string) => ({ ok: false, error });

function allResults(value: unknown) {
  return {
    hasWords: hasWords(value),
    projectName: projectName(value),
    recordText: recordText(value),
    searchQuery: searchQuery(value as string | null),
    contextWords: contextWords(value as string | null),
    projectFilter: projectFilter(value as string | null),
  };
}

function refusedEverything(value: unknown, label: string) {
  const results = allResults(value);
  assert.equal(results.hasWords, false, label);
  assert.deepEqual(results.projectName, missing(NAME_ERROR), label);
  assert.deepEqual(results.recordText, missing(TEXT_ERROR), label);
  assert.deepEqual(results.searchQuery, missing(SEARCH_ERROR), label);
  assert.deepEqual(results.contextWords, missing(WORDS_ERROR), label);
  assert.deepEqual(results.projectFilter, missing(PROJECT_ERROR), label);
}

test('hasWords needs text with at least one character other than spaces', () => {
  for (const text of [
    'a',
    '  a  ',
    'hello world',
    '"quoted"',
    '😀',
    '日本語',
    'e\u0301',
    'line one\nline two',
  ]) {
    assert.equal(hasWords(text), true, text);
  }
  for (const text of ['', '   ', '\t\n\r ', '\u00a0']) {
    assert.equal(hasWords(text), false, JSON.stringify(text));
  }
  for (const value of [null, undefined, 42, {}, [], ['a'], true, Symbol('x')]) {
    assert.equal(hasWords(value), false);
  }
});

test('projectName accepts one to eighty characters and refuses either side of that limit', () => {
  assert.deepEqual(projectName('a'), { ok: true, value: 'a' });
  assert.deepEqual(projectName('a'.repeat(79)), { ok: true, value: 'a'.repeat(79) });
  assert.deepEqual(projectName('a'.repeat(80)), { ok: true, value: 'a'.repeat(80) });
  assert.deepEqual(projectName(`  ${'a'.repeat(80)}  `), {
    ok: true,
    value: 'a'.repeat(80),
  });
  assert.deepEqual(projectName('a'.repeat(81)), missing(NAME_ERROR));
  assert.deepEqual(projectName(`  ${'a'.repeat(81)}  `), missing(NAME_ERROR));
  assert.deepEqual(projectName(''), missing(NAME_ERROR));
  assert.deepEqual(projectName('   '), missing(NAME_ERROR));
});

test('recordText accepts one to twenty thousand characters and refuses either side of that limit', () => {
  assert.deepEqual(recordText('a'), { ok: true, value: 'a' });
  assert.deepEqual(recordText('a'.repeat(19999)), {
    ok: true,
    value: 'a'.repeat(19999),
  });
  assert.deepEqual(recordText('a'.repeat(20000)), {
    ok: true,
    value: 'a'.repeat(20000),
  });
  assert.deepEqual(recordText(`  ${'a'.repeat(20000)}  `), {
    ok: true,
    value: 'a'.repeat(20000),
  });
  assert.deepEqual(recordText('a'.repeat(20001)), missing(TEXT_ERROR));
  assert.deepEqual(recordText(`  ${'a'.repeat(20001)}  `), missing(TEXT_ERROR));
  assert.deepEqual(recordText(''), missing(TEXT_ERROR));
  assert.deepEqual(recordText('   '), missing(TEXT_ERROR));
});

test('searchQuery accepts null, empty text and up to two hundred characters without trimming', () => {
  assert.deepEqual(searchQuery(null), { ok: true, value: '' });
  assert.deepEqual(searchQuery(''), { ok: true, value: '' });
  assert.deepEqual(searchQuery('a'), { ok: true, value: 'a' });
  assert.deepEqual(searchQuery('a'.repeat(199)), {
    ok: true,
    value: 'a'.repeat(199),
  });
  assert.deepEqual(searchQuery('a'.repeat(200)), {
    ok: true,
    value: 'a'.repeat(200),
  });
  assert.deepEqual(searchQuery('  hi  '), { ok: true, value: '  hi  ' });
  assert.deepEqual(searchQuery('   '), { ok: true, value: '   ' });
  assert.deepEqual(searchQuery('a'.repeat(201)), missing(SEARCH_ERROR));
});

test('contextWords accepts null as six hundred and whole numbers from fifty to two thousand', () => {
  assert.deepEqual(contextWords(null), { ok: true, value: 600 });
  assert.deepEqual(contextWords('49'), missing(WORDS_ERROR));
  assert.deepEqual(contextWords('50'), { ok: true, value: 50 });
  assert.deepEqual(contextWords('100'), { ok: true, value: 100 });
  assert.deepEqual(contextWords('1999'), { ok: true, value: 1999 });
  assert.deepEqual(contextWords('2000'), { ok: true, value: 2000 });
  assert.deepEqual(contextWords('2001'), missing(WORDS_ERROR));
  for (const bad of ['', '0', '-1', '1.5', '1e3', ' 600', '600 ', '   ', '😀', '50\n', '+50']) {
    assert.deepEqual(contextWords(bad), missing(WORDS_ERROR), JSON.stringify(bad));
  }
});

test('projectFilter accepts null or empty as no filter and whole numbers from one to the largest safe integer', () => {
  assert.deepEqual(projectFilter(null), { ok: true, value: undefined });
  assert.deepEqual(projectFilter(''), { ok: true, value: undefined });
  assert.deepEqual(projectFilter('0'), missing(PROJECT_ERROR));
  assert.deepEqual(projectFilter('1'), { ok: true, value: 1 });
  assert.deepEqual(projectFilter('42'), { ok: true, value: 42 });
  assert.deepEqual(projectFilter(String(Number.MAX_SAFE_INTEGER - 1)), {
    ok: true,
    value: Number.MAX_SAFE_INTEGER - 1,
  });
  assert.deepEqual(projectFilter(String(Number.MAX_SAFE_INTEGER)), {
    ok: true,
    value: Number.MAX_SAFE_INTEGER,
  });
  assert.deepEqual(projectFilter(String(Number.MAX_SAFE_INTEGER + 1)), missing(PROJECT_ERROR));
  assert.deepEqual(projectFilter('9'.repeat(100)), missing(PROJECT_ERROR));
  for (const bad of ['-1', '1.5', '1e3', ' 600', '600 ', '   ', '😀', '1\n', '+1']) {
    assert.deepEqual(projectFilter(bad), missing(PROJECT_ERROR), JSON.stringify(bad));
  }
});

// Fault: lengths were counted in code points, so a skin-tone emoji, a flag or a decomposed accent used two characters instead of one.
test('lengths count characters a person sees, not bytes or code points', () => {
  const composed = 'é';
  const decomposed = 'e\u0301';
  const toned = '👍🏽';
  const flag = '🇬🇧';
  assert.equal(composed.length, 1);
  assert.equal(decomposed.length, 2);
  assert.equal([...decomposed].length, 2);
  assert.equal(toned.length, 4);
  assert.equal([...toned].length, 2);
  assert.equal(flag.length, 4);
  assert.equal([...flag].length, 2);

  for (const sample of [composed, decomposed, toned, flag]) {
    assert.deepEqual(projectName(sample), { ok: true, value: sample });
    assert.deepEqual(projectName(sample.repeat(80)), {
      ok: true,
      value: sample.repeat(80),
    });
    assert.deepEqual(projectName(sample.repeat(81)), missing(NAME_ERROR));

    // The table counts code points, so as many as it takes are let through and no more.
    const most = Math.floor(20000 / [...sample].length);
    assert.deepEqual(recordText(sample.repeat(most)), { ok: true, value: sample.repeat(most) });
    assert.equal(recordText(sample.repeat(20000)).ok, most === 20000);
    assert.deepEqual(recordText(sample.repeat(20001)), missing(TEXT_ERROR));

    assert.deepEqual(searchQuery(sample.repeat(200)), {
      ok: true,
      value: sample.repeat(200),
    });
    assert.deepEqual(searchQuery(sample.repeat(201)), missing(SEARCH_ERROR));
  }
});

test('text with quotes, emoji and non-English letters is kept as given', () => {
  const samples = [
    'Hello "world" and \'you\'',
    'café naïve',
    '日本語のメモ',
    'Привет мир',
    'مرحبا بالعالم',
    'हिन्दी पाठ',
    '😀🎉🚀',
    '👨‍👩‍👧‍👦 family',
    'line one\nline two',
    '<script>alert(1)</script>',
    'a\\b/c',
  ];
  for (const sample of samples) {
    assert.deepEqual(projectName(sample), { ok: true, value: sample });
    assert.deepEqual(recordText(sample), { ok: true, value: sample });
    assert.deepEqual(searchQuery(sample), { ok: true, value: sample });
    assert.equal(hasWords(sample), true);
  }
  assert.deepEqual(projectName(`  "quoted" 日本語 😀  `), {
    ok: true,
    value: '"quoted" 日本語 😀',
  });
  assert.deepEqual(recordText(`\n  café "note" 😀  \t`), {
    ok: true,
    value: 'café "note" 😀',
  });
});

test('names such as toString and __proto__ used as object keys are refused, not read as text', () => {
  const fromJson = JSON.parse(
    '{"__proto__":{"toString":"text"},"toString":"text","name":"text","text":"text"}',
  );
  const nullProto = Object.assign(Object.create(null), {
    __proto__: 'text',
    toString: 'text',
    name: 'text',
    text: 'text',
  });
  const ownProto = Object.defineProperty({}, '__proto__', {
    value: { toString: 'text' },
    enumerable: true,
  });
  const keyed: unknown[] = [
    { toString: 'text', valueOf: 'text' },
    { toString: () => 'text', valueOf: () => 'text' },
    fromJson,
    nullProto,
    ownProto,
  ];
  for (const value of keyed) refusedEverything(value, 'object keyed like Object.prototype');

  assert.deepEqual(projectName('toString'), { ok: true, value: 'toString' });
  assert.deepEqual(projectName('__proto__'), { ok: true, value: '__proto__' });
  assert.deepEqual(recordText('__proto__'), { ok: true, value: '__proto__' });
  assert.deepEqual(searchQuery('constructor'), { ok: true, value: 'constructor' });
});

test('repeated calls give the same answer', () => {
  const checks: Array<() => unknown> = [
    () => hasWords('hello'),
    () => projectName('  hello  '),
    () => recordText('note "quoted" 😀'),
    () => searchQuery('query'),
    () => contextWords('600'),
    () => projectFilter('7'),
    () => projectName(''),
    () => recordText(42),
    () => searchQuery('a'.repeat(201)),
    () => contextWords('49'),
    () => projectFilter('0'),
  ];
  for (const check of checks) {
    const first = check();
    const second = check();
    const third = check();
    assert.deepEqual(first, second);
    assert.deepEqual(second, third);
  }
  const keyed = { toString: 'text' };
  assert.deepEqual(projectName(keyed), projectName(keyed));
});

test('empty and missing input gets each function\'s plain default or error', () => {
  assert.equal(hasWords(undefined), false);
  assert.equal(hasWords(null), false);
  assert.deepEqual(projectName(undefined), missing(NAME_ERROR));
  assert.deepEqual(projectName(null), missing(NAME_ERROR));
  assert.deepEqual(recordText(undefined), missing(TEXT_ERROR));
  assert.deepEqual(recordText(null), missing(TEXT_ERROR));
  assert.deepEqual(searchQuery(undefined as unknown as string), missing(SEARCH_ERROR));
  assert.deepEqual(searchQuery(null), { ok: true, value: '' });
  assert.deepEqual(contextWords(undefined as unknown as string), missing(WORDS_ERROR));
  assert.deepEqual(contextWords(null), { ok: true, value: 600 });
  assert.deepEqual(projectFilter(undefined as unknown as string), missing(PROJECT_ERROR));
  assert.deepEqual(projectFilter(null), { ok: true, value: undefined });
});

test('wrong types and wrong shapes are refused without throwing', () => {
  const wrong: unknown[] = [
    undefined,
    true,
    false,
    0,
    42,
    -1,
    1.5,
    NaN,
    Infinity,
    10n,
    Symbol('x'),
    () => 'a',
    [],
    ['a'],
    {},
    { toString: 'a' },
    new String('a'),
    new Number(1),
    new Date(0),
    /a/,
    new Map(),
    new Set(['a']),
  ];
  for (let i = 0; i < wrong.length; i++) {
    refusedEverything(wrong[i], `wrong value at index ${i}`);
  }
});

test('a body that is an array, a number or null is refused safely', () => {
  const bodies: unknown[] = [
    [],
    ['a'],
    ['a'.repeat(81)],
    [1, 2, 3],
    42,
    0,
    -1,
    NaN,
    Infinity,
    null,
  ];
  for (let i = 0; i < bodies.length; i++) {
    const value = bodies[i];
    if (value === null) {
      assert.equal(hasWords(value), false);
      assert.deepEqual(projectName(value), missing(NAME_ERROR));
      assert.deepEqual(recordText(value), missing(TEXT_ERROR));
      assert.deepEqual(searchQuery(value as null), { ok: true, value: '' });
      assert.deepEqual(contextWords(value as null), { ok: true, value: 600 });
      assert.deepEqual(projectFilter(value as null), { ok: true, value: undefined });
    } else {
      refusedEverything(value, `body value at index ${i}`);
    }
  }
});

test('nested objects one hundred deep are refused without throwing', () => {
  let object: unknown = 'text';
  let array: unknown = 'text';
  for (let i = 0; i < 100; i++) {
    object = { next: object };
    array = [array];
  }
  refusedEverything(object, 'object nested 100 deep');
  refusedEverything(array, 'array nested 100 deep');
});

test('a number where text is expected is refused by every text function', () => {
  for (const number of [0, 1, 50, 600, 2000, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    assert.equal(hasWords(number), false);
    assert.deepEqual(projectName(number), missing(NAME_ERROR));
    assert.deepEqual(recordText(number), missing(TEXT_ERROR));
    assert.deepEqual(searchQuery(number as unknown as string), missing(SEARCH_ERROR));
    assert.deepEqual(contextWords(number as unknown as string), missing(WORDS_ERROR));
    assert.deepEqual(projectFilter(number as unknown as string), missing(PROJECT_ERROR));
  }
});

test('an object with ten thousand unexpected fields is refused without reading them', () => {
  const body: Record<string, unknown> = {};
  for (let i = 0; i < 10000; i++) body[`field${i}`] = 'unexpected';
  Object.defineProperty(body, 'boom', {
    enumerable: true,
    get() {
      throw new Error('field read');
    },
  });
  assert.equal(Object.keys(body).length, 10001);
  refusedEverything(body, 'body with ten thousand fields');
});

test('every error path answers its plain message', () => {
  const failures: Array<{ label: string; got: unknown; want: string }> = [
    { label: 'project name wrong type', got: projectName(7), want: NAME_ERROR },
    { label: 'project name blank', got: projectName('   '), want: NAME_ERROR },
    { label: 'project name too long', got: projectName('a'.repeat(81)), want: NAME_ERROR },
    { label: 'record text wrong type', got: recordText(false), want: TEXT_ERROR },
    { label: 'record text blank', got: recordText('\n\t'), want: TEXT_ERROR },
    { label: 'record text too long', got: recordText('a'.repeat(20001)), want: TEXT_ERROR },
    {
      label: 'search wrong type',
      got: searchQuery(7 as unknown as string),
      want: SEARCH_ERROR,
    },
    { label: 'search too long', got: searchQuery('a'.repeat(201)), want: SEARCH_ERROR },
    {
      label: 'words wrong type',
      got: contextWords(600 as unknown as string),
      want: WORDS_ERROR,
    },
    { label: 'words not whole', got: contextWords('1.5'), want: WORDS_ERROR },
    { label: 'words below', got: contextWords('49'), want: WORDS_ERROR },
    { label: 'words above', got: contextWords('2001'), want: WORDS_ERROR },
    {
      label: 'project wrong type',
      got: projectFilter(1 as unknown as string),
      want: PROJECT_ERROR,
    },
    { label: 'project not whole', got: projectFilter('1.5'), want: PROJECT_ERROR },
    { label: 'project zero', got: projectFilter('0'), want: PROJECT_ERROR },
    {
      label: 'project negative',
      got: projectFilter('-1'),
      want: PROJECT_ERROR,
    },
    {
      label: 'project overflow',
      got: projectFilter(String(Number.MAX_SAFE_INTEGER + 1)),
      want: PROJECT_ERROR,
    },
  ];
  for (const failure of failures) {
    assert.deepEqual(failure.got, missing(failure.want), failure.label);
  }
});
