import test from 'node:test';
import assert from 'node:assert/strict';
import { getToday } from '../src/today-api.ts';
import type { FetchLike } from '../src/today-api.ts';
import { todayLines } from '../src/today-model.ts';

test('getToday returns stuck jobs and a dated promise unchanged', async () => {
  const body = {
    approvals: [],
    needsYou: [],
    failed: [],
    running: [],
    stuck: [
      { id: 'job-1', title: 'Rent run', minutes: 45 },
      { id: 'job-2', title: 'Weekly report', minutes: 180 },
    ],
    commitments: [{ id: 7, text: 'Send the invoice', due: '2026-12-18' }],
  };
  const fetchFn: FetchLike = async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  const result = await getToday(fetchFn);

  assert.deepEqual(result, body);
});

test('todayLines shows a stuck job and a dated promise', () => {
  const lines = todayLines(
    {
      approvals: [],
      jobs: [],
      stuck: [
        { id: 'job-1', title: 'Rent run', minutes: 45 },
        { id: 'job-2', title: 'Weekly report', minutes: 180 },
      ],
      commitments: [{ id: 7, text: 'Send the invoice', due: '2026-12-18' }],
    },
    new Date('2026-12-16T12:00:00.000Z'),
  );

  assert.ok(lines.some((line) => line.detail === 'Running for 45 minutes'));
  assert.ok(lines.some((line) => line.title === 'Send the invoice'));
  assert.ok(lines.some((line) => line.group === 'stuck'));
  assert.ok(lines.some((line) => line.group === 'due'));
});
