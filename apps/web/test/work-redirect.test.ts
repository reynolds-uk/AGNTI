import test from 'node:test';
import assert from 'node:assert/strict';
import { redirectJob } from '../src/work-api.ts';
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

test('redirectJob posts the instruction to the redirect path and encodes the id', async () => {
  const { fetchFn, calls } = fakeFetch(202, { job: { id: 'job/one two' } });

  await redirectJob('job/one two', 'Check the tests instead.', fetchFn);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/jobs/job%2Fone%20two/redirect');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.deepEqual(calls[0].init.headers, postHeaders);
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
    instruction: 'Check the tests instead.',
  });
});

test('redirectJob succeeds on a 202 reply', async () => {
  const { fetchFn } = fakeFetch(202, { job: { id: 'job-1', status: 'running' } });

  await redirectJob('job-1', 'Check the tests instead.', fetchFn);
});

test('a 400 throws the error words from the server', async () => {
  const { fetchFn } = fakeFetch(400, { error: 'Write what the job should do instead.' });

  await assert.rejects(redirectJob('job-1', '   ', fetchFn), {
    message: 'Write what the job should do instead.',
  });
});

test('a 401 calls the signed-out listener and throws', async () => {
  let signedOutCalls = 0;
  const unsubscribe = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const { fetchFn } = fakeFetch(401, { error: 'Please sign in again.' });

    await assert.rejects(redirectJob('job-1', 'Check the tests instead.', fetchFn), {
      message: 'Please sign in again.',
    });
    assert.equal(signedOutCalls, 1);
  } finally {
    unsubscribe();
  }
});

test('a network failure rejects with the error', async () => {
  const fetchFn: FetchLike = async () => {
    throw new Error('Network is down.');
  };

  await assert.rejects(redirectJob('job-1', 'Check the tests instead.', fetchFn), {
    message: 'Network is down.',
  });
});
