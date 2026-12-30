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

test('startJob posts the body to /api/jobs and returns the job', async () => {
  const reply = { job: { id: 'job-1' }, approvalId: 'approval-1' };
  const { fetchFn, calls } = fakeFetch(201, reply);

  const result = await startJob(
    { title: 'Draft', lane: 'writing', ask: 'Write a page', budgetPence: 250 },
    fetchFn,
  );

  assert.deepEqual(result, reply);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/jobs');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.deepEqual(calls[0].init.headers, postHeaders);
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
    title: 'Draft',
    lane: 'writing',
    ask: 'Write a page',
    budgetPence: 250,
  });
});

test('listApprovals gets /api/approvals with credentials', async () => {
  const approvals = [
    {
      id: 'approval-1',
      jobId: 'job-1',
      jobTitle: 'Draft',
      amountPence: 250,
      reason: 'Over the usual budget',
      createdAt: '2026-12-16T10:00:00.000Z',
      expiresAt: '2026-12-17T10:00:00.000Z',
    },
  ];
  const { fetchFn, calls } = fakeFetch(200, { approvals });

  const result = await listApprovals(fetchFn);

  assert.deepEqual(result, approvals);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/approvals');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[0].init.body, undefined);
});

test('answerApproval posts the answer and encodes the id', async () => {
  const { fetchFn, calls } = fakeFetch(200);

  await answerApproval('approval/one two', 'approve', fetchFn);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/approvals/approval%2Fone%20two');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.deepEqual(calls[0].init.headers, postHeaders);
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { answer: 'approve' });
});

test('stopJob posts to the stop path with no body and encodes the id', async () => {
  const { fetchFn, calls } = fakeFetch(202);

  await stopJob('job/one two', fetchFn);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/jobs/job%2Fone%20two/stop');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.deepEqual(calls[0].init.headers, postHeaders);
  assert.equal(calls[0].init.body, undefined);
});

test('getJob gets /api/jobs/<id> and encodes the id', async () => {
  const detail = {
    job: {
      id: 'job one',
      title: 'Draft',
      lane: 'writing',
      status: 'running',
      model: 'a-model',
      budgetPence: 250,
      spentPence: 10,
      lastStep: 'Drafting',
      verdict: null,
      createdAt: '2026-12-16T10:00:00.000Z',
      startedAt: '2026-12-16T10:01:00.000Z',
      endedAt: null,
    },
    approvals: [],
  };
  const { fetchFn, calls } = fakeFetch(200, detail);

  const result = await getJob('job one', fetchFn);

  assert.deepEqual(result, detail);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/jobs/job%20one');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[0].init.body, undefined);
});

test('getJob throws the error words from a 404', async () => {
  const { fetchFn } = fakeFetch(404, { error: 'This job was not found.' });

  await assert.rejects(getJob('job-1', fetchFn), {
    message: 'This job was not found.',
  });
});

test('a 400 throws the error words from the server', async () => {
  const { fetchFn } = fakeFetch(400, { error: 'The ask is too long.' });

  await assert.rejects(
    startJob(
      { title: 'Draft', lane: 'writing', ask: 'x', budgetPence: 250 },
      fetchFn,
    ),
    { message: 'The ask is too long.' },
  );
});

test('a non-OK reply without error words uses the status fallback', async () => {
  const { fetchFn } = fakeFetch(500, { oops: true });

  await assert.rejects(listApprovals(fetchFn), {
    message: 'Something went wrong in AGNTI. Try again in a moment.',
  });
});

test('a 401 calls the signed-out listener and throws', async () => {
  let signedOutCalls = 0;
  const unsubscribe = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const { fetchFn } = fakeFetch(401, { error: 'Please sign in again.' });

    await assert.rejects(stopJob('job-1', fetchFn), {
      message: 'Please sign in again.',
    });
    assert.equal(signedOutCalls, 1);
  } finally {
    unsubscribe();
  }
});

test('a 409 throws the conflict error words', async () => {
  const { fetchFn } = fakeFetch(409, { error: 'This approval was already answered.' });

  await assert.rejects(answerApproval('approval-1', 'decline', fetchFn), {
    message: 'This approval was already answered.',
  });

  const stopped = fakeFetch(409, { error: 'This job already stopped.' });
  await assert.rejects(stopJob('job-1', stopped.fetchFn), {
    message: 'This job already stopped.',
  });
});

test('a reply of the wrong shape throws the unreadable message', async () => {
  const wrongJob = fakeFetch(201, { job: { id: 'job-1' } });
  await assert.rejects(
    startJob(
      { title: 'Draft', lane: 'writing', ask: 'x', budgetPence: 250 },
      wrongJob.fetchFn,
    ),
    { message: 'The answer from AGNTI could not be read. Try again.' },
  );

  const wrongList = fakeFetch(200, { approvals: 'none' });
  await assert.rejects(listApprovals(wrongList.fetchFn), {
    message: 'The answer from AGNTI could not be read. Try again.',
  });

  const wrongRow = fakeFetch(200, {
    approvals: [
      {
        id: 'approval-1',
        jobId: 'job-1',
        jobTitle: 'Draft',
        amountPence: '250',
        reason: 'Over the usual budget',
        createdAt: '2026-12-16T10:00:00.000Z',
        expiresAt: '2026-12-17T10:00:00.000Z',
      },
    ],
  });
  await assert.rejects(listApprovals(wrongRow.fetchFn), {
    message: 'The answer from AGNTI could not be read. Try again.',
  });

  const badJson: FetchLike = async () =>
    new Response('not json', { status: 200 });
  await assert.rejects(listApprovals(badJson), {
    message: 'The answer from AGNTI could not be read. Try again.',
  });
});
