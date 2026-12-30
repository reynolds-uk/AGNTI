import test from 'node:test';
import assert from 'node:assert/strict';
import { getToday, getBrief } from '../src/today-api.ts';
import type { FetchLike } from '../src/today-api.ts';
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

test('getToday gets /api/today and returns the body', async () => {
  const today = {
    approvals: [
      {
        id: 'approval-1',
        jobTitle: 'Draft',
        amountPence: 250,
        expiresAt: '2026-12-17T10:00:00.000Z',
      },
    ],
    needsYou: [{ id: 'job-1', title: 'Draft' }],
    failed: [
      {
        id: 'job-2',
        title: 'Review',
        endedAt: '2026-12-16T10:00:00.000Z',
      },
    ],
    running: [{ id: 'job-3', title: 'Plan' }],
    commitments: [{ id: 1, text: 'Send the report', due: '2026-12-18' }],
  };
  const { fetchFn, calls } = fakeFetch(200, today);

  const result = await getToday(fetchFn);

  assert.deepEqual(result, today);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/today');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[0].init.body, undefined);
});

test('getBrief gets /api/brief and returns the body', async () => {
  const brief = {
    headline: 'Two approvals are waiting.',
    sections: [{ title: 'Today', lines: ['Draft is waiting for you.'] }],
    madeAt: '2026-12-16T08:00:00.000Z',
  };
  const { fetchFn, calls } = fakeFetch(200, brief);

  const result = await getBrief(fetchFn);

  assert.deepEqual(result, brief);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/brief');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[0].init.body, undefined);
});

test('a 401 signs out and throws the server error for both calls', async () => {
  for (const call of [getToday, getBrief]) {
    const { fetchFn } = fakeFetch(401, { error: 'Please sign in again.' });
    let signedOutCalled = false;
    const off = onSignedOut(() => {
      signedOutCalled = true;
    });
    try {
      await assert.rejects(call(fetchFn), { message: 'Please sign in again.' });
      assert.equal(signedOutCalled, true);
    } finally {
      off();
    }
  }
});

test('a 500 throws the status fallback for both calls', async () => {
  for (const call of [getToday, getBrief]) {
    const { fetchFn } = fakeFetch(500, { oops: true });
    await assert.rejects(call(fetchFn), {
      message: 'Something went wrong in AGNTI. Try again in a moment.',
    });
  }
});
