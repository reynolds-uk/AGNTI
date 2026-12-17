import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listSchedules,
  addSchedule,
  pauseSchedule,
  endSchedule,
} from '../src/schedules-api.ts';
import type { FetchLike, ScheduleRow } from '../src/schedules-api.ts';
import { onSignedOut } from '../src/signed-out.ts';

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

const postHeaders = {
  'X-AGNTI': '1',
  'Content-Type': 'application/json',
};

const sampleSchedule: ScheduleRow = {
  id: 4,
  title: 'Morning research',
  lane: 'research',
  ask: 'Find three sources',
  budgetPence: 150,
  rule: 'Every weekday at 08:00',
  nextRunAt: '2026-12-18T08:00:00.000Z',
  lastJobId: null,
  paused: false,
  createdAt: '2026-12-17T09:00:00.000Z',
  endedAt: null,
};

test('listSchedules gets /api/schedules with credentials and returns the rows', async () => {
  const { fetchFn, calls } = fakeFetch(200, { schedules: [sampleSchedule] });

  const result = await listSchedules(fetchFn);

  assert.deepEqual(result, [sampleSchedule]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/schedules');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.credentials, 'same-origin');
});

test('addSchedule posts the body to /api/schedules and returns the schedule', async () => {
  const { fetchFn, calls } = fakeFetch(201, { schedule: sampleSchedule });

  const result = await addSchedule(
    {
      title: 'Morning research',
      lane: 'research',
      ask: 'Find three sources',
      budgetPence: 150,
      rule: 'Every weekday at 08:00',
    },
    fetchFn,
  );

  assert.deepEqual(result, sampleSchedule);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/schedules');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.deepEqual(calls[0].init.headers, postHeaders);
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
    title: 'Morning research',
    lane: 'research',
    ask: 'Find three sources',
    budgetPence: 150,
    rule: 'Every weekday at 08:00',
  });
});

test('pauseSchedule posts paused to /api/schedules/<id>/pause', async () => {
  const { fetchFn, calls } = fakeFetch(200);

  await pauseSchedule(4, true, fetchFn);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/schedules/4/pause');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.deepEqual(calls[0].init.headers, postHeaders);
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { paused: true });
});

test('endSchedule posts to /api/schedules/<id>/end', async () => {
  const { fetchFn, calls } = fakeFetch(200);

  await endSchedule(4, fetchFn);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/schedules/4/end');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.deepEqual(calls[0].init.headers, postHeaders);
  assert.equal(calls[0].init.body, undefined);
});

test('a 400 reply throws with the server error text', async () => {
  const { fetchFn } = fakeFetch(400, { error: 'A schedule needs a title.' });

  await assert.rejects(
    () =>
      addSchedule(
        { title: '', lane: 'build', ask: 'Ship it', budgetPence: 0, rule: 'Once' },
        fetchFn,
      ),
    { message: 'A schedule needs a title.' },
  );
});

test('a 401 reply goes the signed-out way', async () => {
  let wasSignedOut = false;
  onSignedOut(() => {
    wasSignedOut = true;
  });
  const { fetchFn } = fakeFetch(401, { error: 'Please sign in again.' });

  await assert.rejects(() => listSchedules(fetchFn), { message: 'Please sign in again.' });
  assert.equal(wasSignedOut, true);
});
