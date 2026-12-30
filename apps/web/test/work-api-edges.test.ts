import test from 'node:test';
import assert from 'node:assert/strict';
import {
  startJob,
  listApprovals,
  answerApproval,
  stopJob,
  getJob,
} from '../src/work-api.ts';
import type { FetchLike } from '../src/work-api.ts';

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

function rawFetch(status: number, text: string): FetchLike {
  return async () => new Response(text, { status });
}

const body = { title: 't', lane: 'l', ask: 'a', budgetPence: 1 };
const unreadable = { message: 'The answer from AGNTI could not be read. Try again.' };

test('startJob accepts an empty approvalId and an empty job record', async () => {
  const { fetchFn } = fakeFetch(200, { job: {}, approvalId: '' });
  const result = await startJob({ title: '', lane: '', ask: '', budgetPence: 0 }, fetchFn);
  assert.deepEqual(result, { job: {}, approvalId: '' });
});

test('startJob keeps spaces, quotes, emoji, non-English letters and long text in the body', async () => {
  const { fetchFn, calls } = fakeFetch(200, { job: { id: 'j1' }, approvalId: 'a1' });
  const sent = {
    title: '  "quoted"  ',
    lane: '日本語',
    ask: '🙂'.repeat(5000),
    budgetPence: 123456789,
  };
  await startJob(sent, fetchFn);
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), sent);
});

test('startJob rejects an array where the job object is expected', async () => {
  const { fetchFn } = fakeFetch(200, { job: [], approvalId: 'a1' });
  await assert.rejects(startJob(body, fetchFn), unreadable);
});

test('startJob rejects a reply with a missing approvalId', async () => {
  const { fetchFn } = fakeFetch(200, { job: { id: 'j1' } });
  await assert.rejects(startJob(body, fetchFn), unreadable);
});

test('startJob rejects a non-JSON success reply', async () => {
  await assert.rejects(startJob(body, rawFetch(200, 'not json')), unreadable);
});

test('listApprovals returns an empty list for an empty approvals array', async () => {
  const { fetchFn } = fakeFetch(200, { approvals: [] });
  assert.deepEqual(await listApprovals(fetchFn), []);
});

test('listApprovals rejects an object where the approvals array is expected', async () => {
  const { fetchFn } = fakeFetch(200, { approvals: {} });
  await assert.rejects(listApprovals(fetchFn), unreadable);
});

test('listApprovals rejects an approval with a number where text is expected', async () => {
  const approval = {
    id: 7,
    jobId: 'j1',
    jobTitle: 't',
    amountPence: 100,
    reason: 'r',
    createdAt: '2026-12-17T00:00:00Z',
    expiresAt: '2026-12-18T00:00:00Z',
  };
  const { fetchFn } = fakeFetch(200, { approvals: [approval] });
  await assert.rejects(listApprovals(fetchFn), unreadable);
});

test('listApprovals keeps unicode, quotes and a zero amount in an approval', async () => {
  const approval = {
    id: 'a"1',
    jobId: 'j/2',
    jobTitle: '  "T" 日本 🙂',
    amountPence: 0,
    reason: "it's",
    createdAt: '2026-12-17T00:00:00Z',
    expiresAt: '2026-12-18T00:00:00Z',
  };
  const { fetchFn } = fakeFetch(200, { approvals: [approval] });
  assert.deepEqual(await listApprovals(fetchFn), [approval]);
});

test('listApprovals gives the same answer when called twice', async () => {
  const approval = {
    id: 'a1',
    jobId: 'j1',
    jobTitle: 't',
    amountPence: 100,
    reason: 'r',
    createdAt: '2026-12-17T00:00:00Z',
    expiresAt: '2026-12-18T00:00:00Z',
  };
  const { fetchFn } = fakeFetch(200, { approvals: [approval] });
  const first = await listApprovals(fetchFn);
  const second = await listApprovals(fetchFn);
  assert.deepEqual(first, second);
});

test('server error with an empty error string falls back to the status message', async () => {
  const { fetchFn } = fakeFetch(500, { error: '' });
  await assert.rejects(listApprovals(fetchFn), {
    message: 'Something went wrong in AGNTI. Try again in a moment.',
  });
});

test('server error with a number error falls back to the status message', async () => {
  const { fetchFn } = fakeFetch(503, { error: 42 });
  await assert.rejects(listApprovals(fetchFn), {
    message: 'AGNTI is not answering just now. Its computer may be starting. Try again in a minute.',
  });
});

test('server error with a non-JSON reply falls back to the status message', async () => {
  await assert.rejects(listApprovals(rawFetch(502, 'upstream failed')), {
    message: 'AGNTI is not answering just now. Its computer may be starting. Try again in a minute.',
  });
});

test('answerApproval encodes the id and sends the decline answer', async () => {
  const id = 'a/b c?d="é🙂&';
  const { fetchFn, calls } = fakeFetch(204);
  await answerApproval(id, 'decline', fetchFn);
  assert.equal(calls[0].url, `/api/approvals/${encodeURIComponent(id)}`);
});

test('answerApproval sends an approve answer body for an empty id', async () => {
  const { fetchFn, calls } = fakeFetch(204);
  await answerApproval('', 'approve', fetchFn);
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { answer: 'approve' });
});

test('stopJob encodes the id in the path and sends no body', async () => {
  const id = 'j/1 2?x="日本🙂"';
  const { fetchFn, calls } = fakeFetch(204);
  await stopJob(id, fetchFn);
  assert.equal(calls[0].url, `/api/jobs/${encodeURIComponent(id)}/stop`);
});

test('stopJob sends a POST with no body', async () => {
  const { fetchFn, calls } = fakeFetch(204);
  await stopJob('j1', fetchFn);
  assert.equal(calls[0].init.body, undefined);
});

test('getJob returns a null reply as null without validation', async () => {
  const { fetchFn } = fakeFetch(200, null);
  assert.equal(await getJob('j1', fetchFn), null);
});

test('getJob rejects a non-JSON success reply', async () => {
  await assert.rejects(getJob('j1', rawFetch(200, 'not json')), unreadable);
});

test('startJob uses global fetch when no fetch function is passed', async () => {
  const realFetch = globalThis.fetch;
  const calls: Call[] = [];
  try {
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify({ job: { id: 'j1' }, approvalId: 'a1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;
    await startJob(body);
    assert.deepEqual(
      { url: calls[0].url, method: calls[0].init.method },
      { url: '/api/jobs', method: 'POST' },
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});
