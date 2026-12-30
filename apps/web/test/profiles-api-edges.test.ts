import test from 'node:test';
import assert from 'node:assert/strict';
import { getWorkers } from '../src/profiles-api.ts';
import type { FetchLike, WorkersReply } from '../src/profiles-api.ts';
import { onSignedOut } from '../src/signed-out.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function recordingFetch(
  calls: Array<{ url: string; init: RequestInit }>,
  reply: () => Response,
): FetchLike {
  return async (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    return reply();
  };
}

test('sends a GET request to /api/workers with same-origin credentials', async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchFn = recordingFetch(calls, () => jsonResponse({ profiles: [], errors: [] }));

  await getWorkers(fetchFn);

  assert.equal(calls.length, 1);
  const call = calls[0];
  if (!call) throw new Error('expected a call');
  assert.equal(call.url, '/api/workers');
  assert.equal(call.init.method, 'GET');
  assert.equal(call.init.credentials, 'same-origin');
  assert.equal(call.init.body, undefined);
  assert.equal(call.init.headers, undefined);
});

test('returns empty profiles and errors arrays unchanged', async () => {
  const fetchFn = recordingFetch([], () => jsonResponse({ profiles: [], errors: [] }));

  const reply = await getWorkers(fetchFn);

  assert.deepEqual(reply, { profiles: [], errors: [] } satisfies WorkersReply);
});

test('preserves spaces, quotes, emoji and non-English letters in profiles and errors', async () => {
  const profiles = [
    {
      name: `A "quoted" name with spaces`,
      description: `Café, naïve, 日本語, emoji 🚀 and 'single quotes'`,
    },
  ];
  const errors = [`Café "failed" 日本語 🚀`];
  const fetchFn = recordingFetch([], () => jsonResponse({ profiles, errors }));

  const reply = await getWorkers(fetchFn);

  assert.deepEqual(reply, { profiles, errors });
});

test('preserves repeated and out-of-order profiles and errors', async () => {
  const profiles = [{ id: 'b' }, { id: 'a' }, { id: 'b' }];
  const errors = ['second', 'first', 'second'];
  const fetchFn = recordingFetch([], () => jsonResponse({ profiles, errors }));

  const reply = await getWorkers(fetchFn);

  assert.deepEqual(reply, { profiles, errors });
});

test('accepts profiles array containing non-object values because only the array is checked', async () => {
  const profiles = [null, 42, 'text', ['nested']];
  const fetchFn = recordingFetch([], () => jsonResponse({ profiles, errors: [] }));

  const reply = await getWorkers(fetchFn);

  assert.deepEqual(reply.profiles, profiles);
});

test('rejects a missing profiles field with the unreadable reply error', async () => {
  const fetchFn = recordingFetch([], () => jsonResponse({ errors: [] }));

  await assert.rejects(getWorkers(fetchFn), {
    message: 'The answer from AGNTI could not be read. Try again.',
  });
});

test('rejects a missing errors field with the unreadable reply error', async () => {
  const fetchFn = recordingFetch([], () => jsonResponse({ profiles: [] }));

  await assert.rejects(getWorkers(fetchFn), {
    message: 'The answer from AGNTI could not be read. Try again.',
  });
});

test('rejects an array as the top-level JSON value', async () => {
  const fetchFn = recordingFetch([], () => jsonResponse([]));

  await assert.rejects(getWorkers(fetchFn), {
    message: 'The answer from AGNTI could not be read. Try again.',
  });
});

test('rejects null as the top-level JSON value', async () => {
  const fetchFn = recordingFetch([], () => jsonResponse(null));

  await assert.rejects(getWorkers(fetchFn), {
    message: 'The answer from AGNTI could not be read. Try again.',
  });
});

test('rejects a number where the top-level object is expected', async () => {
  const fetchFn = recordingFetch([], () => jsonResponse(7));

  await assert.rejects(getWorkers(fetchFn), {
    message: 'The answer from AGNTI could not be read. Try again.',
  });
});

test('rejects a string where the profiles array is expected', async () => {
  const fetchFn = recordingFetch([], () => jsonResponse({ profiles: 'none', errors: [] }));

  await assert.rejects(getWorkers(fetchFn), {
    message: 'The answer from AGNTI could not be read. Try again.',
  });
});

test('rejects an object where the errors array is expected', async () => {
  const fetchFn = recordingFetch([], () => jsonResponse({ profiles: [], errors: {} }));

  await assert.rejects(getWorkers(fetchFn), {
    message: 'The answer from AGNTI could not be read. Try again.',
  });
});

test('rejects an errors array containing a non-string value', async () => {
  const fetchFn = recordingFetch([], () => jsonResponse({ profiles: [], errors: ['ok', 5] }));

  await assert.rejects(getWorkers(fetchFn), {
    message: 'The answer from AGNTI could not be read. Try again.',
  });
});

test('rejects a non-JSON body on a successful response with the unreadable reply error', async () => {
  const fetchFn: FetchLike = async () =>
    new Response('not json', { status: 200, headers: { 'Content-Type': 'text/plain' } });

  await assert.rejects(getWorkers(fetchFn), {
    message: 'The answer from AGNTI could not be read. Try again.',
  });
});

test('rejects an empty body on a successful response with the unreadable reply error', async () => {
  const fetchFn: FetchLike = async () => new Response(null, { status: 204 });

  await assert.rejects(getWorkers(fetchFn), {
    message: 'The answer from AGNTI could not be read. Try again.',
  });
});

test('allows a very long error string and many profiles', async () => {
  const longError = 'e'.repeat(10000);
  const profiles = Array.from({ length: 200 }, (_, index) => ({ id: `p-${index}` }));
  const fetchFn = recordingFetch([], () =>
    jsonResponse({ profiles, errors: [longError] }),
  );

  const reply = await getWorkers(fetchFn);

  assert.deepEqual(reply, { profiles, errors: [longError] });
});

test('surfaces the server error message on a non-401 failure', async () => {
  const fetchFn = recordingFetch([], () => jsonResponse({ error: 'Workers unavailable.' }, 500));

  await assert.rejects(getWorkers(fetchFn), { message: 'Workers unavailable.' });
});

test('uses the status fallback when a failure error field is an empty string', async () => {
  const fetchFn = recordingFetch([], () => jsonResponse({ error: '' }, 503));

  await assert.rejects(getWorkers(fetchFn), {
    message: 'AGNTI is not answering just now. Its computer may be starting. Try again in a minute.',
  });
});

test('uses the status fallback when a failure body is not JSON', async () => {
  const fetchFn: FetchLike = async () =>
    new Response('gateway down', { status: 502, headers: { 'Content-Type': 'text/plain' } });

  await assert.rejects(getWorkers(fetchFn), {
    message: 'AGNTI is not answering just now. Its computer may be starting. Try again in a minute.',
  });
});

test('uses the status fallback when a failure body is an array', async () => {
  const fetchFn = recordingFetch([], () => jsonResponse(['bad'], 400));

  await assert.rejects(getWorkers(fetchFn), {
    message: 'Something went wrong in AGNTI. Try again in a moment.',
  });
});

test('on 401 notifies signed-out listeners and throws the server message', async () => {
  let notified = 0;
  const stop = onSignedOut(() => {
    notified += 1;
  });
  try {
    const fetchFn = recordingFetch([], () =>
      jsonResponse({ error: 'Please sign in again.' }, 401),
    );

    await assert.rejects(getWorkers(fetchFn), { message: 'Please sign in again.' });
    assert.equal(notified, 1);
  } finally {
    stop();
  }
});

test('does not notify signed-out listeners on a non-401 failure', async () => {
  let notified = 0;
  const stop = onSignedOut(() => {
    notified += 1;
  });
  try {
    const fetchFn = recordingFetch([], () => jsonResponse({ error: 'Nope.' }, 403));

    await assert.rejects(getWorkers(fetchFn), { message: 'Nope.' });
    assert.equal(notified, 0);
  } finally {
    stop();
  }
});

test('uses globalThis.fetch by default and returns the same answer twice', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  const payload = { profiles: [{ id: 'p-1' }], errors: [] };
  globalThis.fetch = async () => {
    calls += 1;
    return jsonResponse(payload);
  };
  try {
    const first = await getWorkers();
    const second = await getWorkers();
    assert.deepEqual(first, payload);
    assert.deepEqual(second, payload);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
