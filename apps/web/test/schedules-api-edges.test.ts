import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listSchedules,
  addSchedule,
  pauseSchedule,
  endSchedule,
} from '../src/schedules-api.ts';
import type { AddScheduleBody, FetchLike, ScheduleRow } from '../src/schedules-api.ts';
import { onSignedOut } from '../src/signed-out.ts';

const UNREADABLE = 'The answer from AGNTI could not be read. Try again.';

type Call = { url: string; init: RequestInit };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function replyFetch(body: unknown, status = 200): { fetchFn: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse(body, status);
  };
  return { fetchFn, calls };
}

function rawFetch(make: () => Response): FetchLike {
  return async () => make();
}

function objectFetch(make: () => unknown, status = 200, ok = true): FetchLike {
  return async () =>
    ({
      ok,
      status,
      json: async () => make(),
    }) as unknown as Response;
}

function sampleRow(overrides: Partial<ScheduleRow> = {}): ScheduleRow {
  return {
    id: 4,
    title: 'Morning research',
    lane: 'research',
    ask: 'Find three sources',
    budgetPence: 150,
    rule: 'daily 06:30',
    nextRunAt: '2026-12-18T08:00:00.000Z',
    lastJobId: null,
    paused: false,
    createdAt: '2026-12-17T09:00:00.000Z',
    endedAt: null,
    ...overrides,
  };
}

const validBody: AddScheduleBody = {
  title: 'Morning research',
  lane: 'research',
  ask: 'Find three sources',
  budgetPence: 150,
  rule: 'daily 06:30',
};

function rowFromBody(body: AddScheduleBody): ScheduleRow {
  return sampleRow({ ...body });
}

test('listSchedules returns an empty list and sends a plain GET', async () => {
  const { fetchFn, calls } = replyFetch({ schedules: [] });
  const rows = await listSchedules(fetchFn);
  assert.deepEqual(rows, []);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/schedules');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[0].init.headers, undefined);
  assert.equal(calls[0].init.body, undefined);
});

test('listSchedules accepts a row at every allowed field limit', async () => {
  const row = sampleRow({
    title: '🙂'.repeat(120),
    ask: '🙂'.repeat(4000),
    budgetPence: 5000,
    rule: 'r'.repeat(40),
  });
  const { fetchFn } = replyFetch({ schedules: [row] });
  assert.deepEqual(await listSchedules(fetchFn), [row]);
});

// Fault: listSchedules accepted a row one past the allowed field limits; it now refuses the reply as unreadable.
test('listSchedules refuses a row one past any allowed field limit', async () => {
  const badRows = [
    sampleRow({ title: '🙂'.repeat(121) }),
    sampleRow({ ask: '🙂'.repeat(4001) }),
    sampleRow({ rule: 'r'.repeat(41) }),
    sampleRow({ budgetPence: 5001 }),
    sampleRow({ budgetPence: -1 }),
    sampleRow({ title: '' }),
    sampleRow({ title: '   ' }),
    sampleRow({ ask: '' }),
    sampleRow({ rule: '' }),
  ];
  for (const row of badRows) {
    const { fetchFn } = replyFetch({ schedules: [row] });
    await assert.rejects(listSchedules(fetchFn), { message: UNREADABLE });
  }
});

test('listSchedules keeps quotes, emoji, non-English letters and spaces unchanged', async () => {
  const text = '  "Quoted" café 日本語 🚀 O\'Brien  ';
  const row = sampleRow({
    title: text,
    ask: text,
    rule: `daily 06:30`,
    lastJobId: text,
  });
  const { fetchFn } = replyFetch({ schedules: [row] });
  assert.deepEqual(await listSchedules(fetchFn), [row]);
});

test('addSchedule keeps quotes, emoji and non-English letters in the saved row', async () => {
  const text = '  "Quoted" café 日本語 🚀 O\'Brien  ';
  const row = sampleRow({ title: text, ask: text });
  const { fetchFn, calls } = replyFetch({ schedule: row }, 201);
  const result = await addSchedule({ ...validBody, title: text, ask: text }, fetchFn);
  assert.deepEqual(result, row);
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
    ...validBody,
    title: text,
    ask: text,
  });
});

test('names such as toString and __proto__ stay plain text and never act as keys', async () => {
  const row = sampleRow({
    title: '__proto__',
    ask: 'toString',
    lastJobId: 'constructor',
    rule: 'toString',
  });
  const raw = `{"schedules":[${JSON.stringify(row)}],"__proto__":{"polluted":true},"toString":"polluted"}`;
  const fetchFn = rawFetch(
    () =>
      new Response(raw, {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  );
  assert.deepEqual(await listSchedules(fetchFn), [row]);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);

  for (const lane of ['toString', '__proto__', 'constructor']) {
    const badFetch = objectFetch(() => ({
      schedules: [sampleRow({ lane: lane as ScheduleRow['lane'] })],
    }));
    await assert.rejects(listSchedules(badFetch), { message: UNREADABLE });
  }
});

// Fault: reply fields read through the prototype chain, and names such as __proto__ or toString, could act as real keys; only own fields now count.
test('reply fields inherited from a prototype are not treated as real fields', async () => {
  const inheritedList = Object.create({ schedules: [sampleRow()] });
  await assert.rejects(listSchedules(objectFetch(() => inheritedList)), {
    message: UNREADABLE,
  });

  const inheritedRow = Object.create(sampleRow());
  await assert.rejects(
    listSchedules(objectFetch(() => ({ schedules: [inheritedRow] }))),
    { message: UNREADABLE },
  );

  const inheritedError = Object.create({ error: 'polluted' });
  await assert.rejects(
    listSchedules(objectFetch(() => inheritedError, 400, false)),
    { message: 'Something went wrong in AGNTI. Try again in a moment.' },
  );
});

test('calling listSchedules twice fetches twice and gives the same answer', async () => {
  const rows = [
    sampleRow({ id: 1 }),
    sampleRow({ id: 2, lane: 'build', title: 'Build check' }),
  ];
  const body = { schedules: rows };
  let calls = 0;
  const fetchFn: FetchLike = async () => {
    calls += 1;
    return jsonResponse(body);
  };
  const first = await listSchedules(fetchFn);
  const second = await listSchedules(fetchFn);
  assert.deepEqual(first, rows);
  assert.deepEqual(second, rows);
  assert.equal(calls, 2);
});

test('listSchedules rejects a reply of the wrong shape', async () => {
  const badReplies: unknown[] = [
    null,
    undefined,
    {},
    [],
    42,
    'text',
    { schedules: null },
    { schedules: 'none' },
    { schedules: {} },
    { other: [] },
  ];
  for (const bad of badReplies) {
    const { fetchFn } = replyFetch(bad);
    await assert.rejects(listSchedules(fetchFn), { message: UNREADABLE });
  }
});

test('addSchedule rejects a reply of the wrong shape', async () => {
  const badReplies: unknown[] = [
    null,
    undefined,
    {},
    [],
    42,
    'text',
    { schedule: null },
    { schedule: [] },
    { schedule: 'text' },
    { schedule: 42 },
    { other: sampleRow() },
  ];
  for (const bad of badReplies) {
    const { fetchFn } = replyFetch(bad, 201);
    await assert.rejects(addSchedule(validBody, fetchFn), { message: UNREADABLE });
  }
});

// Fault: listSchedules passed a list holding a null or malformed row straight through; it now refuses the unreadable reply.
test('listSchedules rejects a list holding a null or non-object row', async () => {
  const badLists: unknown[][] = [
    [null],
    [sampleRow(), null],
    [42],
    ['text'],
    [[]],
    [true],
    [undefined],
  ];
  for (const schedules of badLists) {
    const { fetchFn } = replyFetch({ schedules });
    await assert.rejects(listSchedules(fetchFn), { message: UNREADABLE });
  }
});

// Fault: schedule replies with missing or wrong-typed fields were passed through; listSchedules and addSchedule now refuse them as unreadable.
test('schedule rows must include every field with the right type', async () => {
  const keys: Array<keyof ScheduleRow> = [
    'id',
    'title',
    'lane',
    'ask',
    'budgetPence',
    'rule',
    'nextRunAt',
    'lastJobId',
    'paused',
    'createdAt',
    'endedAt',
  ];
  for (const key of keys) {
    const row = sampleRow();
    delete (row as Partial<ScheduleRow>)[key];
    const { fetchFn } = replyFetch({ schedules: [row] });
    await assert.rejects(listSchedules(fetchFn), { message: UNREADABLE }, key);
  }

  const wrongTypes: Array<Partial<Record<keyof ScheduleRow, unknown>>> = [
    { id: '4' },
    { id: 1.5 },
    { id: -1 },
    { id: Number.NaN },
    { title: 42 },
    { title: null },
    { lane: 1 },
    { ask: 42 },
    { budgetPence: '150' },
    { budgetPence: 1.5 },
    { budgetPence: Number.POSITIVE_INFINITY },
    { rule: 42 },
    { nextRunAt: 7 },
    { nextRunAt: '' },
    { lastJobId: 7 },
    { paused: 'no' },
    { paused: 1 },
    { createdAt: null },
    { createdAt: '' },
    { endedAt: 7 },
  ];
  for (const change of wrongTypes) {
    const row = { ...sampleRow(), ...change };
    const { fetchFn } = replyFetch({ schedules: [row] });
    await assert.rejects(listSchedules(fetchFn), { message: UNREADABLE }, JSON.stringify(change));
  }

  const badAddRows = [
    { ...sampleRow(), title: 42 },
    { ...sampleRow(), endedAt: 7 },
    (() => {
      const row = sampleRow();
      delete (row as Partial<ScheduleRow>).paused;
      return row;
    })(),
  ];
  for (const row of badAddRows) {
    const { fetchFn } = replyFetch({ schedule: row }, 201);
    await assert.rejects(addSchedule(validBody, fetchFn), { message: UNREADABLE });
  }
});

test('a successful reply that is not JSON or has no body is unreadable for list and add', async () => {
  const notJson: FetchLike = async () =>
    new Response('plain text', {
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
    });
  await assert.rejects(listSchedules(notJson), { message: UNREADABLE });
  await assert.rejects(addSchedule(validBody, notJson), { message: UNREADABLE });

  const emptyBody: FetchLike = async () => new Response(null, { status: 204 });
  await assert.rejects(listSchedules(emptyBody), { message: UNREADABLE });
  await assert.rejects(addSchedule(validBody, emptyBody), { message: UNREADABLE });
});

test('a 400 reply shows the server plain reason exactly as given', async () => {
  const reason = 'The "garden" title — café 日本語 🙂 is too long.';
  for (const run of [
    (fetchFn: FetchLike) => listSchedules(fetchFn),
    (fetchFn: FetchLike) => addSchedule(validBody, fetchFn),
    (fetchFn: FetchLike) => pauseSchedule(4, true, fetchFn),
    (fetchFn: FetchLike) => endSchedule(4, fetchFn),
  ]) {
    const { fetchFn } = replyFetch({ error: reason }, 400);
    await assert.rejects(run(fetchFn), { message: reason });
  }
});

test('a failed reply without readable error words uses the plain status fallback', async () => {
  const responses: Array<() => Response> = [
    () => jsonResponse(null, 400),
    () => jsonResponse({}, 400),
    () => jsonResponse({ error: '' }, 400),
    () => jsonResponse({ error: '   ' }, 400),
    () => jsonResponse({ error: 42 }, 400),
    () => jsonResponse({ error: {} }, 400),
    () => jsonResponse({ error: ['no'] }, 400),
    () => jsonResponse(['oops'], 400),
    () => new Response('not json', { status: 400 }),
    () => new Response(null, { status: 400 }),
  ];
  for (const make of responses) {
    await assert.rejects(listSchedules(rawFetch(make)), {
      message: 'Something went wrong in AGNTI. Try again in a moment.',
    });
  }

  const raw = '{"__proto__":{"error":"polluted"},"toString":"polluted"}';
  const rawError = rawFetch(
    () =>
      new Response(raw, {
        status: 422,
        headers: { 'Content-Type': 'application/json' },
      }),
  );
  await assert.rejects(listSchedules(rawError), {
    message: 'Something went wrong in AGNTI. Try again in a moment.',
  });
});

test('a 401 signs out for every call and throws the server reason', async () => {
  let wasSignedOut = 0;
  const stop = onSignedOut(() => {
    wasSignedOut += 1;
  });
  try {
    const calls = [
      (fetchFn: FetchLike) => listSchedules(fetchFn),
      (fetchFn: FetchLike) => addSchedule(validBody, fetchFn),
      (fetchFn: FetchLike) => pauseSchedule(4, true, fetchFn),
      (fetchFn: FetchLike) => endSchedule(4, fetchFn),
    ];
    for (const run of calls) {
      const before = wasSignedOut;
      const { fetchFn } = replyFetch({ error: 'Please sign in again.' }, 401);
      await assert.rejects(run(fetchFn), { message: 'Please sign in again.' });
      assert.equal(wasSignedOut, before + 1);
    }

    const before = wasSignedOut;
    await assert.rejects(listSchedules(rawFetch(() => new Response('no', { status: 401 }))), {
      message: 'You\'re signed out. Sign in again to continue.',
    });
    assert.equal(wasSignedOut, before + 1);
  } finally {
    stop();
  }
});

test('a non-401 failure does not sign out', async () => {
  let wasSignedOut = 0;
  const stop = onSignedOut(() => {
    wasSignedOut += 1;
  });
  try {
    const { fetchFn } = replyFetch({ error: 'Not allowed.' }, 403);
    await assert.rejects(listSchedules(fetchFn), { message: 'Not allowed.' });
    assert.equal(wasSignedOut, 0);
  } finally {
    stop();
  }
});

test('a 299 reply is accepted and a 300 reply is an error', async () => {
  const accepted = rawFetch(() => jsonResponse({ schedules: [] }, 299));
  assert.deepEqual(await listSchedules(accepted), []);

  const moved = rawFetch(() => jsonResponse({ error: 'Moved.' }, 300));
  await assert.rejects(listSchedules(moved), { message: 'Moved.' });
});

// Fault: a thrown non-Error network failure surfaced as a raw value instead of a plain Error.
test('the network failing rejects plainly and does not sign out', async () => {
  let wasSignedOut = 0;
  const stop = onSignedOut(() => {
    wasSignedOut += 1;
  });
  try {
    const failing: FetchLike = async () => {
      throw new Error('Network is down.');
    };
    await assert.rejects(listSchedules(failing), { message: 'Network is down.' });

    const oddFailure: FetchLike = async () => {
      throw 'not an error';
    };
    await assert.rejects(listSchedules(oddFailure), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.ok(error.message.length > 0);
      return true;
    });
    assert.equal(wasSignedOut, 0);
  } finally {
    stop();
  }
});

test('addSchedule sends the largest allowed fields unchanged and returns the saved row', async () => {
  const body: AddScheduleBody = {
    title: 'é'.repeat(120),
    lane: 'build',
    ask: 'é'.repeat(4000),
    budgetPence: 5000,
    rule: 'weekdays 23:59',
  };
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ schedule: rowFromBody(body) }, 201);
  };
  const result = await addSchedule(body, fetchFn);
  assert.deepEqual(result, rowFromBody(body));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/schedules');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.deepEqual(calls[0].init.headers, {
    'X-AGNTI': '1',
    'Content-Type': 'application/json',
  });
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), body);
});

test('addSchedule sends an empty or one-past field and shows the server refusal', async () => {
  const refusal = 'title must be between 1 and 120 characters';
  const sent: AddScheduleBody[] = [];
  const fetchFn: FetchLike = async (_url, init) => {
    const body = JSON.parse(String(init.body)) as AddScheduleBody;
    sent.push(body);
    if (Array.from(body.title.trim()).length < 1 || Array.from(body.title.trim()).length > 120) {
      return jsonResponse({ error: refusal }, 400);
    }
    return jsonResponse({ error: 'ask must be between 1 and 4000 characters' }, 400);
  };

  await assert.rejects(addSchedule({ ...validBody, title: '' }, fetchFn), {
    message: refusal,
  });
  await assert.rejects(addSchedule({ ...validBody, title: 'é'.repeat(121) }, fetchFn), {
    message: refusal,
  });
  await assert.rejects(addSchedule({ ...validBody, ask: 'a'.repeat(4001) }, fetchFn), {
    message: 'ask must be between 1 and 4000 characters',
  });
  assert.equal(sent.length, 3);
  assert.equal(sent[0].title, '');
  assert.equal(sent[1].title, 'é'.repeat(121));
  assert.equal(sent[2].ask, 'a'.repeat(4001));
});

test('saving twice sends two POSTs and gives the same saved schedule', async () => {
  const calls: Call[] = [];
  const row = sampleRow();
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ schedule: row }, 201);
  };
  const first = await addSchedule(validBody, fetchFn);
  const second = await addSchedule(validBody, fetchFn);
  assert.deepEqual(first, row);
  assert.deepEqual(second, row);
  assert.equal(calls.length, 2);
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), validBody);
  assert.deepEqual(JSON.parse(String(calls[1].init.body)), validBody);
});

// Fault: encodeURIComponent threw on a lone surrogate in a schedule id; the broken half is now replaced so the path is safe.
test('pauseSchedule and endSchedule encode an id with a slash or lone surrogate', async () => {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ schedule: sampleRow() });
  };

  await pauseSchedule('4/5' as unknown as number, true, fetchFn);
  await endSchedule('7/8' as unknown as number, fetchFn);
  await endSchedule('a\uD800b' as unknown as number, fetchFn);

  assert.deepEqual(
    calls.map((call) => call.url),
    [
      '/api/schedules/4%2F5/pause',
      '/api/schedules/7%2F8/end',
      '/api/schedules/a%EF%BF%BDb/end',
    ],
  );
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { paused: true });
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(calls[0].init.headers, {
    'X-AGNTI': '1',
    'Content-Type': 'application/json',
  });
  assert.equal(calls[1].init.body, undefined);
  assert.equal(calls[1].init.method, 'POST');
  assert.equal(calls[1].init.credentials, 'same-origin');
});

test('pauseSchedule and endSchedule ignore a reply body on success', async () => {
  const notJson: FetchLike = async () => new Response('not json', { status: 200 });
  const wrongShape: FetchLike = async () => jsonResponse({ schedule: null }, 200);

  assert.equal(await pauseSchedule(4, false, notJson), undefined);
  assert.equal(await endSchedule(4, wrongShape), undefined);
});

test('calling without a fetch function uses globalThis.fetch', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return jsonResponse({ schedules: [sampleRow()] });
  }) as typeof fetch;
  try {
    const rows = await listSchedules();
    assert.deepEqual(rows, [sampleRow()]);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
  }
});
