import test from 'node:test';
import assert from 'node:assert/strict';
import { morningBrief } from '../src/brief/morning.ts';
import type { BriefInput } from '../src/brief/morning.ts';

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const QUIET = { headline: 'Nothing needs you this morning.', sections: [] };

function briefInput(overrides: Partial<BriefInput> = {}): BriefInput {
  return {
    now: '2026-01-15T09:00:00Z',
    approvals: [],
    jobs: [],
    commitments: [],
    ...overrides,
  };
}

test('an empty object is answered as a quiet morning brief', () => {
  assert.deepEqual(morningBrief({} as never), QUIET);
});

test('null, primitive, array and function inputs give the quiet brief without throwing', () => {
  for (const bad of [null, undefined, 0, 42, true, 'morning', [], () => {}]) {
    assert.deepEqual(morningBrief(bad as never), QUIET);
  }
});

// Fault: missing or wrongly shaped lists threw TypeError from map or property access.
test('missing or wrongly shaped lists give a plain brief without throwing', () => {
  assert.deepEqual(
    morningBrief({ now: '2026-01-15T09:00:00Z' } as never),
    QUIET,
  );
  for (const bad of [null, undefined, 5, 'list', {}, { length: 1 }]) {
    const result = morningBrief({
      now: '2026-01-15T09:00:00Z',
      approvals: bad,
      jobs: bad,
      commitments: bad,
      scheduled: bad,
    } as never);
    assert.deepEqual(result, QUIET);
  }
});

test('a promise at the largest record text length is kept in full and one character past is still safe', () => {
  const largest = 'Pay today ' + 'x'.repeat(20_000 - 'Pay today '.length);
  const onePast = largest + 'x';
  assert.equal(largest.length, 20_000);
  assert.equal(onePast.length, 20_001);

  const result = morningBrief(
    briefInput({
      commitments: [
        { text: largest, due: '2026-01-15' },
        { text: onePast, due: '2026-01-15' },
      ],
    }),
  );
  assert.deepEqual(result.sections, [
    { title: 'Due today', lines: [largest, onePast] },
  ]);
  assert.equal(result.headline, '2 things need you this morning.');
});

// Fault: an out-of-range now value threw RangeError while formatting its London date.
test('the largest representable date is accepted and one millisecond past it gives a safe brief', () => {
  const largest = new Date(8640000000000000).toISOString();
  assert.deepEqual(morningBrief(briefInput({ now: largest })), QUIET);

  const onePast = '+275760-09-13T00:00:00.001Z';
  const result = morningBrief(
    briefInput({
      now: onePast,
      approvals: [
        {
          jobTitle: 'Keep the approval',
          amountPence: 100,
          expiresAt: '2026-01-15T10:00:00Z',
        },
      ],
    }),
  );
  assert.deepEqual(result.sections, [
    {
      title: 'Needs your yes',
      lines: ['£1.00 for Keep the approval, by 10:00'],
    },
  ]);
  assert.equal(result.headline, '1 thing needs you this morning.');
});

// Fault: missing approval fields produced NaN money and undefined titles instead of being left out.
test('items with missing fields are left out while valid neighbours remain', () => {
  const result = morningBrief({
    now: '2026-01-15T09:00:00Z',
    approvals: [
      {},
      null,
      {
        jobTitle: 'Good approval',
        amountPence: 500,
        expiresAt: '2026-01-15T10:00:00Z',
      },
      { jobTitle: 'No amount', expiresAt: '2026-01-15T10:00:00Z' },
    ],
    jobs: [
      {},
      { title: 'No end', status: 'passed' },
      {
        title: 'Good job',
        status: 'passed',
        endedAt: '2026-01-15T08:00:00Z',
        verdict: null,
      },
    ],
    commitments: [
      {},
      { text: 'No due' },
      { text: 'Good promise', due: '2026-01-15' },
    ],
    scheduled: [
      {},
      { title: 'No status' },
      { title: 'Good run', status: 'succeeded' },
    ],
  } as never);
  assert.deepEqual(result.sections, [
    {
      title: 'Needs your yes',
      lines: ['£5.00 for Good approval, by 10:00'],
    },
    { title: 'Finished since yesterday', lines: ['Good job: passed'] },
    { title: 'Ran by schedule', lines: ['Good run: passed'] },
    { title: 'Due today', lines: ['Good promise'] },
  ]);
});

// Fault: wrong-typed fields such as a numeric status threw TypeError from trim or toLowerCase.
test('wrong field types are skipped instead of producing undefined or NaN text', () => {
  const result = morningBrief({
    now: '2026-01-15T09:00:00Z',
    approvals: [
      {
        jobTitle: 42,
        amountPence: 100,
        expiresAt: '2026-01-15T10:00:00Z',
      },
      {
        jobTitle: 'NaN money',
        amountPence: Number.NaN,
        expiresAt: '2026-01-15T10:00:00Z',
      },
      {
        jobTitle: 'Text money',
        amountPence: '500',
        expiresAt: '2026-01-15T10:00:00Z',
      },
      { jobTitle: 'No expiry', amountPence: 100, expiresAt: 123 },
      {
        jobTitle: 'Good',
        amountPence: 250,
        expiresAt: '2026-01-15T10:00:00Z',
      },
    ],
    jobs: [
      {
        title: 99,
        status: 'passed',
        endedAt: '2026-01-15T08:00:00Z',
        verdict: null,
      },
      {
        title: 'Wrong status',
        status: false,
        endedAt: '2026-01-15T08:00:00Z',
        verdict: null,
      },
      {
        title: 'Wrong verdict',
        status: 'failed',
        endedAt: '2026-01-15T08:00:00Z',
        verdict: {},
      },
      {
        title: 'Good job',
        status: 'failed',
        endedAt: '2026-01-15T08:00:00Z',
        verdict: 'tests failed',
      },
    ],
    commitments: [
      { text: 99, due: '2026-01-15' },
      { text: 'Wrong due type', due: 20260115 },
      { text: 'Good promise', due: '2026-01-15' },
    ],
    scheduled: [
      { title: 'Wrong status', status: 5 },
      { title: 5, status: 'failed' },
      { title: 'Good run', status: 'failed' },
    ],
  } as never);
  assert.deepEqual(result.sections, [
    { title: 'Needs your yes', lines: ['£2.50 for Good, by 10:00'] },
    {
      title: 'Finished since yesterday',
      lines: ['Wrong verdict: failed', 'Good job: failed, tests failed'],
    },
    { title: 'Ran by schedule', lines: ['Good run: failed'] },
    { title: 'Due today', lines: ['Good promise'] },
  ]);
  const text = JSON.stringify(result);
  for (const bad of ['undefined', 'NaN', 'Invalid', '[object Object]']) {
    assert.equal(text.includes(bad), false);
  }
});

test('quotes, emoji and non-English letters are kept word for word', () => {
  const approvalTitle = 'Invoice "café" 🚀 日本語';
  const jobTitle = "Build 'test' Привет 😀";
  const promiseText = 'Send "notes" ☕ 中文 today';
  const runTitle = 'Night "check" 🌙 Ελληνικά';
  const result = morningBrief(
    briefInput({
      approvals: [
        {
          jobTitle: approvalTitle,
          amountPence: 1234,
          expiresAt: '2026-01-15T10:30:00Z',
        },
      ],
      jobs: [
        {
          title: jobTitle,
          status: 'passed',
          endedAt: '2026-01-15T08:00:00Z',
          verdict: null,
        },
      ],
      scheduled: [{ title: runTitle, status: 'succeeded' }],
      commitments: [{ text: promiseText, due: '2026-01-15' }],
    }),
  );
  assert.deepEqual(result.sections, [
    {
      title: 'Needs your yes',
      lines: [`£12.34 for ${approvalTitle}, by 10:30`],
    },
    {
      title: 'Finished since yesterday',
      lines: [`${jobTitle}: passed`],
    },
    { title: 'Ran by schedule', lines: [`${runTitle}: passed`] },
    { title: 'Due today', lines: [promiseText] },
  ]);
});

test('names such as toString and __proto__ as keys or titles stay plain text and do not pollute objects', () => {
  const raw = JSON.parse(
    '{"now":"2026-01-15T09:00:00Z",' +
      '"approvals":[{"jobTitle":"toString","amountPence":100,"expiresAt":"2026-01-15T10:00:00Z"}],' +
      '"jobs":[{"title":"__proto__","status":"passed","endedAt":"2026-01-15T08:00:00Z","verdict":null}],' +
      '"commitments":[{"text":"Pay constructor today","due":"2026-01-15"}],' +
      '"scheduled":[{"title":"valueOf","status":"success"}],' +
      '"__proto__":{"polluted":true},"toString":"stays"}',
  );
  const result = morningBrief(raw as never);
  assert.deepEqual(result.sections, [
    { title: 'Needs your yes', lines: ['£1.00 for toString, by 10:00'] },
    { title: 'Finished since yesterday', lines: ['__proto__: passed'] },
    { title: 'Ran by schedule', lines: ['valueOf: passed'] },
    { title: 'Due today', lines: ['Pay constructor today'] },
  ]);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(Object.getPrototypeOf(result), Object.prototype);
});

// Fault: inherited prototype properties were read as brief input.
test('fields inherited from a prototype are not read as brief input', () => {
  const inherited = Object.create({
    now: '2026-01-15T09:00:00Z',
    approvals: [
      {
        jobTitle: 'Inherited',
        amountPence: 100,
        expiresAt: '2026-01-15T10:00:00Z',
      },
    ],
    jobs: [],
    commitments: [{ text: 'Inherited promise', due: '2026-01-15' }],
  });
  assert.deepEqual(morningBrief(inherited as never), QUIET);
});

test('a brief asked for twice in one morning gives the same answer and leaves its input alone', () => {
  const input = briefInput({
    approvals: [
      {
        jobTitle: 'Print',
        amountPence: 500,
        expiresAt: '2026-01-15T18:00:00Z',
      },
    ],
    jobs: [
      {
        title: 'Build',
        status: 'passed',
        endedAt: '2026-01-15T08:00:00Z',
        verdict: null,
      },
    ],
    scheduled: [{ title: 'Daily check', status: 'succeeded' }],
    commitments: [
      { text: 'Send invoice', due: '2026-01-15' },
      { text: 'Renew licence', due: '2026-01-14' },
    ],
  });
  const before = JSON.stringify(input);
  const first = morningBrief(input);
  const second = morningBrief(input);
  assert.deepEqual(second, first);
  assert.equal(JSON.stringify(input), before);
});

test('the brief is built without a model and still arrives when none is available', () => {
  const result = morningBrief(
    briefInput({
      approvals: [
        {
          jobTitle: 'Print',
          amountPence: 100,
          expiresAt: '2026-01-15T10:00:00Z',
        },
      ],
    }),
  );
  assert.deepEqual(result, {
    headline: '1 thing needs you this morning.',
    sections: [
      {
        title: 'Needs your yes',
        lines: ['£1.00 for Print, by 10:00'],
      },
    ],
  });
  assert.equal(JSON.stringify(result).toLowerCase().includes('model'), false);
});

test('a model reply of nothing, 50,000 characters or markup never changes or enters the brief', () => {
  const base = briefInput({
    commitments: [{ text: 'Pay today', due: '2026-01-15' }],
  });
  const expected = morningBrief(base);
  for (const reply of [
    '',
    'x'.repeat(50_000),
    '<b>Before</b> **markdown** & "quotes"',
  ]) {
    const result = morningBrief({
      ...base,
      model: null,
      modelReply: reply,
    } as never);
    assert.deepEqual(result, expected);
    if (reply !== '') {
      const text = JSON.stringify(result);
      assert.equal(text.includes(reply), false);
      assert.equal(text.includes('markdown'), false);
      assert.equal(text.includes('model'), false);
    }
  }
});

// Fault: an unreadable now value threw RangeError while the London date was formatted.
test('an unreadable now value still shows approvals and schedules and skips dated sections', () => {
  const result = morningBrief(
    briefInput({
      now: 'not a date',
      approvals: [
        {
          jobTitle: 'Print',
          amountPence: 100,
          expiresAt: '2026-01-15T10:00:00Z',
        },
      ],
      jobs: [
        {
          title: 'Recent',
          status: 'passed',
          endedAt: '2026-01-15T08:00:00Z',
          verdict: null,
        },
      ],
      scheduled: [{ title: 'Daily', status: 'succeeded' }],
      commitments: [{ text: 'Pay today', due: '2026-01-15' }],
    }),
  );
  assert.deepEqual(result.sections, [
    { title: 'Needs your yes', lines: ['£1.00 for Print, by 10:00'] },
    { title: 'Ran by schedule', lines: ['Daily: passed'] },
  ]);
  assert.equal(result.headline, '1 thing needs you this morning.');
});

test('a job with an unreadable or missing end time is left out', () => {
  const result = morningBrief(
    briefInput({
      jobs: [
        {
          title: 'Bad end',
          status: 'passed',
          endedAt: 'not a date',
          verdict: null,
        },
        {
          title: 'Empty end',
          status: 'passed',
          endedAt: '',
          verdict: null,
        },
        {
          title: 'Missing end',
          status: 'passed',
          endedAt: null,
          verdict: null,
        },
        {
          title: 'Good end',
          status: 'passed',
          endedAt: '2026-01-15T08:00:00Z',
          verdict: null,
        },
      ],
    }),
  );
  assert.deepEqual(result.sections, [
    { title: 'Finished since yesterday', lines: ['Good end: passed'] },
  ]);
});

test('a job exactly 24 hours before now is included and one millisecond either side is left out', () => {
  const result = morningBrief(
    briefInput({
      jobs: [
        {
          title: 'Too old',
          status: 'passed',
          endedAt: '2026-01-14T08:59:59.999Z',
          verdict: null,
        },
        {
          title: 'At cutoff',
          status: 'passed',
          endedAt: '2026-01-14T09:00:00.000Z',
          verdict: null,
        },
        {
          title: 'In the future',
          status: 'passed',
          endedAt: '2026-01-15T09:00:00.001Z',
          verdict: null,
        },
      ],
    }),
  );
  assert.deepEqual(result.sections, [
    { title: 'Finished since yesterday', lines: ['At cutoff: passed'] },
  ]);
});

// Fault: an impossible calendar date such as 2026-02-30 passed its shape check and could be shown as overdue.
test('an unreadable or impossible due date is left out instead of being called overdue', () => {
  const result = morningBrief(
    briefInput({
      now: '2026-03-01T09:00:00Z',
      commitments: [
        { text: 'Impossible date', due: '2026-02-30' },
        { text: 'Not a date', due: 'someday' },
        { text: 'Wrong month', due: '2026-13-01' },
        { text: 'Impossible leap day', due: '2026-02-29' },
        { text: 'Today', due: '2026-03-01' },
        { text: 'Yesterday real', due: '2026-02-28' },
      ],
    }),
  );
  assert.deepEqual(result.sections, [
    { title: 'Due today', lines: ['Today'] },
    { title: 'Overdue', lines: ['Yesterday real'] },
  ]);
});

test('an approval with an unreadable expiry keeps its text and invalid money is left out', () => {
  const result = morningBrief(
    briefInput({
      approvals: [
        {
          jobTitle: 'Bad date',
          amountPence: 100,
          expiresAt: 'not a date',
        },
        {
          jobTitle: 'Infinity',
          amountPence: Number.POSITIVE_INFINITY,
          expiresAt: '2026-01-15T10:00:00Z',
        },
        {
          jobTitle: 'Negative infinity',
          amountPence: Number.NEGATIVE_INFINITY,
          expiresAt: '2026-01-15T10:00:00Z',
        },
        {
          jobTitle: 'Good',
          amountPence: 0,
          expiresAt: '2026-01-15T10:00:00Z',
        },
      ],
    }),
  );
  assert.deepEqual(result.sections, [
    {
      title: 'Needs your yes',
      lines: ['£1.00 for Bad date, by not a date', '£0.00 for Good, by 10:00'],
    },
  ]);
  assert.equal(result.headline, '2 things need you this morning.');
});

test('zero, negative and fractional pence format without floating point noise', () => {
  const result = morningBrief(
    briefInput({
      approvals: [
        {
          jobTitle: 'Zero',
          amountPence: 0,
          expiresAt: '2026-01-15T10:00:00Z',
        },
        {
          jobTitle: 'Negative',
          amountPence: -120,
          expiresAt: '2026-01-15T10:00:00Z',
        },
        {
          jobTitle: 'Fraction',
          amountPence: 129.9,
          expiresAt: '2026-01-15T10:00:00Z',
        },
      ],
    }),
  );
  assert.deepEqual(result.sections, [
    {
      title: 'Needs your yes',
      lines: [
        '£0.00 for Zero, by 10:00',
        '-£1.20 for Negative, by 10:00',
        '£1.29 for Fraction, by 10:00',
      ],
    },
  ]);
});

test('a morning across the spring clock change keeps London dates and times', () => {
  const result = morningBrief(
    briefInput({
      now: '2026-03-29T09:00:00Z',
      approvals: [
        {
          jobTitle: 'Call',
          amountPence: 500,
          expiresAt: '2026-03-29T10:30:00Z',
        },
      ],
      jobs: [
        {
          title: 'At cutoff',
          status: 'passed',
          endedAt: '2026-03-28T09:00:00Z',
          verdict: null,
        },
        {
          title: 'Before cutoff',
          status: 'passed',
          endedAt: '2026-03-28T08:59:59Z',
          verdict: null,
        },
        {
          title: 'Yesterday',
          status: 'passed',
          endedAt: '2026-03-29T08:00:00Z',
          verdict: null,
        },
      ],
      commitments: [
        { text: 'Due today', due: '2026-03-29' },
        { text: 'Overdue', due: '2026-03-28' },
      ],
    }),
  );
  assert.deepEqual(result.sections, [
    { title: 'Needs your yes', lines: ['£5.00 for Call, by 11:30'] },
    {
      title: 'Finished since yesterday',
      lines: ['At cutoff: passed', 'Yesterday: passed'],
    },
    { title: 'Due today', lines: ['Due today'] },
    { title: 'Overdue', lines: ['Overdue'] },
  ]);
  assert.equal(result.headline, '3 things need you this morning.');
});

test('a morning across the autumn clock change keeps repeated-hour times in London', () => {
  const result = morningBrief(
    briefInput({
      now: '2026-10-25T09:00:00Z',
      approvals: [
        {
          jobTitle: 'Before change',
          amountPence: 100,
          expiresAt: '2026-10-24T23:30:00Z',
        },
        {
          jobTitle: 'After change',
          amountPence: 200,
          expiresAt: '2026-10-25T01:30:00Z',
        },
      ],
      commitments: [
        { text: 'Late night in London', due: '2026-10-25' },
        { text: 'Yesterday in London', due: '2026-10-24' },
      ],
    }),
  );
  assert.deepEqual(result.sections, [
    {
      title: 'Needs your yes',
      lines: [
        '£1.00 for Before change, by 00:30',
        '£2.00 for After change, by 01:30',
      ],
    },
    { title: 'Due today', lines: ['Late night in London'] },
    { title: 'Overdue', lines: ['Yesterday in London'] },
  ]);
});
