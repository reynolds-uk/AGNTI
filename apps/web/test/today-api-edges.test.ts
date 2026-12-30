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

test('an empty reply body throws the unreadable message for both calls', async () => {
  for (const call of [getToday, getBrief]) {
    const { fetchFn } = fakeFetch(200);
    await assert.rejects(call(fetchFn), { message: 'The answer from AGNTI could not be read. Try again.' });
  }
});

test('a reply that is not JSON throws the unreadable message for both calls', async () => {
  for (const call of [getToday, getBrief]) {
    const fetchFn: FetchLike = async () => new Response('<html>ok</html>', { status: 200 });
    await assert.rejects(call(fetchFn), { message: 'The answer from AGNTI could not be read. Try again.' });
  }
});

test('a 204 reply with no content throws the unreadable message', async () => {
  const fetchFn: FetchLike = async () => new Response(null, { status: 204 });
  await assert.rejects(getToday(fetchFn), { message: 'The answer from AGNTI could not be read. Try again.' });
});

test('an empty object reply is returned as an empty object', async () => {
  const { fetchFn } = fakeFetch(200, {});
  const result = await getToday(fetchFn);
  assert.deepEqual(result, {});
});

test('empty lists and empty strings in the reply are kept as they are', async () => {
  const body = {
    approvals: [],
    needsYou: [],
    failed: [],
    running: [],
    commitments: [{ id: 0, text: '', due: null }],
  };
  const { fetchFn } = fakeFetch(200, body);
  const result = await getToday(fetchFn);
  assert.deepEqual(result, body);
});

test('missing fields in the reply are not filled in', async () => {
  const body = { approvals: [], running: [{ id: 'job-1', title: '' }] };
  const { fetchFn } = fakeFetch(200, body);
  const result = await getToday(fetchFn);
  assert.deepEqual(result, body);
});

test('text with spaces, quotes, emoji and non-English letters is kept unchanged', async () => {
  const text = '  "Quote" O\'Brien — café, 日本語, 🚀  ';
  const body = {
    approvals: [],
    needsYou: [{ id: 'job-1', title: text }],
    failed: [],
    running: [],
    commitments: [{ id: 1, text, due: '2026-12-18' }],
  };
  const { fetchFn } = fakeFetch(200, body);
  const result = await getToday(fetchFn);
  assert.equal(result.needsYou[0].title, text);
  assert.equal(result.commitments[0].text, text);
});

test('a very long title is returned without being cut short', async () => {
  const longTitle = 'a'.repeat(200_000);
  const { fetchFn } = fakeFetch(200, {
    approvals: [],
    needsYou: [{ id: 'job-1', title: longTitle }],
    failed: [],
    running: [],
    commitments: [],
  });
  const result = await getToday(fetchFn);
  assert.equal(result.needsYou[0].title, longTitle);
});

test('repeated and out-of-order items are returned in the same order', async () => {
  const body = {
    approvals: [],
    needsYou: [
      { id: 'job-3', title: 'Third' },
      { id: 'job-1', title: 'First' },
      { id: 'job-3', title: 'Third' },
    ],
    failed: [],
    running: [],
    commitments: [
      { id: 9, text: 'Later' },
      { id: 2, text: 'Earlier' },
      { id: 9, text: 'Later' },
    ],
  };
  const { fetchFn } = fakeFetch(200, body);
  const result = await getToday(fetchFn);
  assert.deepEqual(result, body);
});

test('wrong value types in the reply are passed through as they are', async () => {
  const { fetchFn } = fakeFetch(200, null);
  const result = await getToday(fetchFn);
  assert.equal(result, null);
});

test('a reply that is a JSON number or array is returned as that value', async () => {
  const numberFetch = fakeFetch(200, 42);
  assert.equal(await getToday(numberFetch.fetchFn), 42);
  const listFetch = fakeFetch(200, [1, 2, 3]);
  assert.deepEqual(await getBrief(listFetch.fetchFn), [1, 2, 3]);
});

test('the same call twice gives the same answer', async () => {
  const body = {
    approvals: [],
    needsYou: [{ id: 'job-1', title: 'Draft' }],
    failed: [],
    running: [],
    commitments: [],
  };
  const { fetchFn, calls } = fakeFetch(200, body);
  const first = await getToday(fetchFn);
  const second = await getToday(fetchFn);
  assert.deepEqual(first, second);
  assert.equal(calls.length, 2);
});

test('a non-401 error with an empty error text uses the status fallback', async () => {
  const { fetchFn } = fakeFetch(400, { error: '' });
  await assert.rejects(getToday(fetchFn), { message: 'Something went wrong in AGNTI. Try again in a moment.' });
});

test('a non-401 error with a non-string error value uses the status fallback', async () => {
  const { fetchFn } = fakeFetch(404, { error: 42 });
  await assert.rejects(getBrief(fetchFn), { message: 'That is not here any more. Go back and look again.' });
});

test('a non-401 error with an array where an object is expected uses the status fallback', async () => {
  const { fetchFn } = fakeFetch(422, ['oops']);
  await assert.rejects(getToday(fetchFn), { message: 'Something went wrong in AGNTI. Try again in a moment.' });
});

test('a non-401 error with an unreadable body uses the status fallback', async () => {
  const fetchFn: FetchLike = async () => new Response('not json', { status: 503 });
  await assert.rejects(getBrief(fetchFn), { message: 'AGNTI is not answering just now. Its computer may be starting. Try again in a minute.' });
});

test('a 401 with an unreadable body signs out and uses the status fallback', async () => {
  let signedOutCalled = false;
  const off = onSignedOut(() => {
    signedOutCalled = true;
  });
  try {
    const fetchFn: FetchLike = async () => new Response('not json', { status: 401 });
    await assert.rejects(getToday(fetchFn), { message: 'You\'re signed out. Sign in again to continue.' });
    assert.equal(signedOutCalled, true);
  } finally {
    off();
  }
});

test('a non-401 error does not sign out', async () => {
  let signedOutCalled = false;
  const off = onSignedOut(() => {
    signedOutCalled = true;
  });
  try {
    const { fetchFn } = fakeFetch(403, { error: 'Not allowed.' });
    await assert.rejects(getToday(fetchFn), { message: 'Not allowed.' });
    assert.equal(signedOutCalled, false);
  } finally {
    off();
  }
});

test('a 299 reply is accepted as success', async () => {
  const { fetchFn } = fakeFetch(299, { approvals: [], needsYou: [], failed: [], running: [], commitments: [] });
  const result = await getToday(fetchFn);
  assert.deepEqual(result, { approvals: [], needsYou: [], failed: [], running: [], commitments: [] });
});

test('a 300 reply is treated as an error', async () => {
  const { fetchFn } = fakeFetch(300, { error: 'Moved.' });
  await assert.rejects(getToday(fetchFn), { message: 'Moved.' });
});

test('a GET call sends no body and no headers', async () => {
  const { fetchFn, calls } = fakeFetch(200, {});
  await getToday(fetchFn);
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[0].init.body, undefined);
  assert.equal(calls[0].init.headers, undefined);
});

test('calling getToday without a fetch function uses globalThis.fetch and restores it', async () => {
  const original = globalThis.fetch;
  const calls: Call[] = [];
  const body = {
    approvals: [],
    needsYou: [],
    failed: [],
    running: [],
    commitments: [],
  };
  try {
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;
    const result = await getToday();
    assert.deepEqual(result, body);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/api/today');
    assert.equal(calls[0].init.method, 'GET');
  } finally {
    globalThis.fetch = original;
  }
});
