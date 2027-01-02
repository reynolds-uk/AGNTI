import assert from 'node:assert/strict';
import test from 'node:test';
import { morningBrief } from '../src/brief/morning.ts';

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

test('an empty morning needs nothing', () => {
  const brief = morningBrief({
    now: '2026-01-15T09:00:00Z',
    approvals: [],
    jobs: [],
    commitments: [],
  });
  assert.equal(brief.headline, 'Nothing needs you this morning.');
  assert.deepEqual(brief.sections, []);
});

test('approvals form the Needs your yes section', () => {
  const brief = morningBrief({
    now: '2026-01-15T09:00:00Z',
    approvals: [
      { jobTitle: 'Invoice run', amountPence: 120, expiresAt: '2026-01-15T14:05:00Z' },
    ],
    jobs: [],
    commitments: [],
  });
  assert.deepEqual(brief.sections, [
    {
      title: 'Needs your yes',
      lines: ['£1.20 for Invoice run, by 14:05'],
    },
  ]);
});

test('money formatting uses pence without floating point error', () => {
  const brief = morningBrief({
    now: '2026-01-15T09:00:00Z',
    approvals: [
      { jobTitle: 'Small', amountPence: 5, expiresAt: '2026-01-15T10:00:00Z' },
      { jobTitle: 'Medium', amountPence: 120, expiresAt: '2026-01-15T10:00:00Z' },
      { jobTitle: 'Large', amountPence: 100000, expiresAt: '2026-01-15T10:00:00Z' },
    ],
    jobs: [],
    commitments: [],
  });
  assert.deepEqual(brief.sections[0]?.lines, [
    '£0.05 for Small, by 10:00',
    '£1.20 for Medium, by 10:00',
    '£1000.00 for Large, by 10:00',
  ]);
});

test('finished jobs in the last 24 hours appear and older jobs are left out', () => {
  const brief = morningBrief({
    now: '2026-01-15T09:00:00Z',
    approvals: [],
    jobs: [
      {
        title: 'Build',
        status: 'passed',
        endedAt: '2026-01-14T12:00:00Z',
        verdict: null,
      },
      {
        title: 'Deploy',
        status: 'failed',
        endedAt: '2026-01-15T08:00:00Z',
        verdict: 'tests failed; lint warning',
      },
      {
        title: 'Old run',
        status: 'passed',
        endedAt: '2026-01-13T08:00:00Z',
        verdict: null,
      },
    ],
    commitments: [],
  });
  assert.deepEqual(brief.sections, [
    {
      title: 'Finished since yesterday',
      lines: ['Build: passed', 'Deploy: failed, tests failed'],
    },
  ]);
});

test('scheduled runs form Ran by schedule after finished jobs and leave the headline alone', () => {
  const brief = morningBrief({
    now: '2026-01-15T09:00:00Z',
    approvals: [],
    jobs: [
      {
        title: 'Build',
        status: 'passed',
        endedAt: '2026-01-14T12:00:00Z',
        verdict: null,
      },
    ],
    commitments: [],
    scheduled: [
      { title: 'Morning research', status: 'succeeded' },
      { title: 'Invoice sweep', status: 'failed' },
      { title: 'Night check', status: 'running' },
    ],
  });
  assert.equal(brief.headline, 'Nothing needs you this morning.');
  assert.deepEqual(brief.sections, [
    { title: 'Finished since yesterday', lines: ['Build: passed'] },
    {
      title: 'Ran by schedule',
      lines: [
        'Morning research: passed',
        'Invoice sweep: failed',
        'Night check: running',
      ],
    },
  ]);
});

test('no Ran by schedule section when there are no scheduled runs', () => {
  const brief = morningBrief({
    now: '2026-01-15T09:00:00Z',
    approvals: [],
    jobs: [],
    commitments: [],
    scheduled: [],
  });
  assert.deepEqual(brief.sections, []);
});

test('commitments are split between Due today and Overdue in Europe/London', () => {
  const brief = morningBrief({
    now: '2026-01-15T09:00:00Z',
    approvals: [],
    jobs: [],
    commitments: [
      { text: 'Send invoice', due: '2026-01-15' },
      { text: 'Renew licence', due: '2026-01-14' },
      { text: 'Plan next week', due: '2026-01-16' },
      { text: 'No date', due: null },
    ],
  });
  assert.deepEqual(brief.sections, [
    { title: 'Due today', lines: ['Send invoice'] },
    { title: 'Overdue', lines: ['Renew licence'] },
  ]);
});

test('a summer instant uses the London date', () => {
  const brief = morningBrief({
    now: '2026-07-01T23:30:00Z',
    approvals: [],
    jobs: [],
    commitments: [
      { text: 'Today in London', due: '2026-07-02' },
      { text: 'Yesterday in London', due: '2026-07-01' },
    ],
  });
  assert.deepEqual(brief.sections, [
    { title: 'Due today', lines: ['Today in London'] },
    { title: 'Overdue', lines: ['Yesterday in London'] },
  ]);
});

test('sections keep their order and the headline counts approvals, due and overdue', () => {
  const brief = morningBrief({
    now: '2026-01-15T09:00:00Z',
    approvals: [
      { jobTitle: 'Payment', amountPence: 500, expiresAt: '2026-01-15T11:00:00Z' },
    ],
    jobs: [],
    commitments: [
      { text: 'Send invoice', due: '2026-01-15' },
      { text: 'Renew licence', due: '2026-01-14' },
    ],
  });
  assert.equal(brief.headline, '3 things need you this morning.');
  assert.deepEqual(
    brief.sections.map((section) => section.title),
    ['Needs your yes', 'Due today', 'Overdue'],
  );
});

test('the headline uses singular for one thing and counts only approvals, due and overdue', () => {
  const one = morningBrief({
    now: '2026-01-15T09:00:00Z',
    approvals: [
      { jobTitle: 'Payment', amountPence: 500, expiresAt: '2026-01-15T11:00:00Z' },
    ],
    jobs: [
      {
        title: 'Build',
        status: 'passed',
        endedAt: '2026-01-14T12:00:00Z',
        verdict: null,
      },
    ],
    commitments: [{ text: 'Plan next week', due: '2026-01-16' }],
  });
  assert.equal(one.headline, '1 thing needs you this morning.');

  const two = morningBrief({
    now: '2026-01-15T09:00:00Z',
    approvals: [],
    jobs: [],
    commitments: [
      { text: 'Send invoice', due: '2026-01-15' },
      { text: 'Renew licence', due: '2026-01-14' },
    ],
  });
  assert.equal(two.headline, '2 things need you this morning.');
});

test('a job the owner refused is called stopped, as Work calls it, and never failed', () => {
  const brief = morningBrief({
    now: '2026-01-15T09:00:00Z',
    approvals: [],
    jobs: [{ title: 'Compare quotes', status: 'stopped', endedAt: '2026-01-15T08:00:00Z', verdict: 'Not approved' }],
    commitments: [],
  });
  assert.deepEqual(brief.sections.flatMap((section) => section.lines), ['Compare quotes: stopped, not approved']);
  const gone = morningBrief({ now: '2026-01-15T09:00:00Z', approvals: [], jobs: [{ title: 'Compare quotes', status: 'stopped', endedAt: '2026-01-15T08:00:00Z', verdict: 'Its computer did not answer, so it was let go.' }], commitments: [] });
  assert.deepEqual(gone.sections.flatMap((section) => section.lines), ['Compare quotes: stopped. Its computer did not answer, so it was let go.']);
});
