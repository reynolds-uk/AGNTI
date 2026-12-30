import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PACKS_EMPTY,
  orderPacks,
  packLines,
  packSheet,
} from '../src/packs-model.ts';
import type { PackSummary } from '../src/packs-model.ts';
import { getPacks } from '../src/packs-api.ts';
import type { FetchLike } from '../src/packs-api.ts';
import { onSignedOut } from '../src/signed-out.ts';

const now = new Date(2026, 11, 16, 12, 0, 0);
const today = new Date(2026, 11, 16, 12, 0, 0).toISOString();
const yesterday = new Date(2026, 11, 15, 12, 0, 0).toISOString();
const UNREADABLE = 'The answer from AGNTI could not be read. Try again.';

function pack(overrides: Partial<PackSummary> = {}): PackSummary {
  return {
    name: 'Starter',
    files: 1,
    items: 1,
    lastImported: today,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function customJsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

test('empty packs list gives no lines, sheet rows or ordered entries', () => {
  assert.deepEqual(orderPacks([]), []);
  assert.deepEqual(packLines([], now), []);
  assert.equal(PACKS_EMPTY.includes('No packs loaded'), true);
});

test('one pack is shown with its name, counts and loaded day', () => {
  const lines = packLines([pack()], now);
  const sheet = packSheet(pack(), now);

  assert.equal(lines.length, 1);
  assert.equal(lines[0]?.key, 'Starter');
  assert.equal(lines[0]?.title, 'Starter');
  assert.equal(lines[0]?.line, '1 item from 1 file · last loaded the 16th');
  assert.equal(sheet.title, 'Starter');
  assert.equal(sheet.files, '1 file');
  assert.equal(sheet.notes, '1 note');
  assert.equal(sheet.loaded, 'the 16th');
});

test('many packs are ordered by name ignoring case and keep their counts', () => {
  const input = Array.from({ length: 40 }, (_, index) => {
    const letter = String.fromCharCode(90 - (index % 26));
    return pack({
      name: `${index % 2 === 0 ? letter : letter.toLowerCase()}-${index}`,
      files: index,
      items: index + 1,
      lastImported: index % 2 === 0 ? today : yesterday,
    });
  });

  const ordered = orderPacks(input);
  const lines = packLines(input, now);

  assert.equal(ordered.length, 40);
  assert.deepEqual(lines.map((line) => line.title), ordered.map((item) => item.name));
  for (let index = 1; index < ordered.length; index++) {
    const previous = ordered[index - 1]?.name.toLowerCase() ?? '';
    const current = ordered[index]?.name.toLowerCase() ?? '';
    assert.ok(previous.localeCompare(current) <= 0);
  }
});

test('a pack name at the 80-character manifest limit is kept whole', () => {
  const name = 'n'.repeat(80);
  const lines = packLines([pack({ name }), pack({ name: 'Zeta' })], now);
  const sheet = packSheet(pack({ name }), now);

  assert.equal(sheet.title.length, 80);
  assert.equal(sheet.title, name);
  assert.ok(lines.some((line) => line.title === name));
});

test('a pack name one past the manifest limit is kept unchanged by the model', () => {
  const name = 'n'.repeat(81);
  const lines = packLines([pack({ name })], now);
  const sheet = packSheet(pack({ name }), now);

  assert.equal(lines[0]?.key, name);
  assert.equal(lines[0]?.title, name);
  assert.equal(sheet.title, name);
});

test('quotes, emoji and non-English letters appear unchanged in rows and sheets', () => {
  const name = 'Café "Notes" 🚀 — 日本語 pack';
  const lines = packLines([pack({ name })], now);
  const sheet = packSheet(pack({ name }), now);

  assert.equal(lines[0]?.key, name);
  assert.equal(lines[0]?.title, name);
  assert.equal(sheet.title, name);
  assert.ok(lines[0]?.line.includes('1 item from 1 file'));
});

test('zero, one and many counts use singular and plural words in both views', () => {
  const zero = pack({ name: 'Zero', files: 0, items: 0 });
  const one = pack({ name: 'One', files: 1, items: 1 });
  const many = pack({ name: 'Many', files: 3, items: 7 });

  assert.equal(packLines([zero], now)[0]?.line, '0 items from 0 files · last loaded the 16th');
  assert.equal(packLines([one], now)[0]?.line, '1 item from 1 file · last loaded the 16th');
  assert.equal(packLines([many], now)[0]?.line, '7 items from 3 files · last loaded the 16th');
  assert.equal(packSheet(zero, now).files, '0 files');
  assert.equal(packSheet(zero, now).notes, '0 notes');
  assert.equal(packSheet(one, now).files, '1 file');
  assert.equal(packSheet(one, now).notes, '1 note');
  assert.equal(packSheet(many, now).files, '3 files');
  assert.equal(packSheet(many, now).notes, '7 notes');
});

test('packs with duplicate names stay separate and keep their input order', () => {
  const first = pack({ name: 'Same', files: 1, items: 1, lastImported: today });
  const second = pack({ name: 'Same', files: 2, items: 2, lastImported: yesterday });
  const ordered = orderPacks([first, second]);
  const lines = packLines([first, second], now);

  assert.deepEqual(ordered, [first, second]);
  assert.equal(lines.length, 2);
  assert.equal(lines[0]?.key, 'Same');
  assert.equal(lines[1]?.key, 'Same');
  assert.ok(lines[0]?.line.startsWith('1 item from 1 file'));
  assert.ok(lines[1]?.line.startsWith('2 items from 2 files'));
});

test('ordering and lines do not mutate the input and repeated calls agree', () => {
  const input = [
    pack({ name: 'Zeta', files: 4, items: 12, lastImported: yesterday }),
    pack({ name: 'alpha', files: 2, items: 3, lastImported: today }),
    pack({ name: 'Beta', files: 1, items: 1, lastImported: today }),
  ];
  const snapshot = input.map((entry) => ({ ...entry }));

  const firstOrder = orderPacks(input);
  const secondOrder = orderPacks(input);
  const firstLines = packLines(input, now);
  const secondLines = packLines(input, now);

  assert.deepEqual(firstOrder, secondOrder);
  assert.deepEqual(firstLines, secondLines);
  assert.deepEqual(input, snapshot);
  assert.notEqual(firstOrder, input);
});

test('wrong model input types throw a TypeError', () => {
  assert.throws(
    () => packLines(null as unknown as PackSummary[], now),
    TypeError,
  );
  assert.throws(
    () => orderPacks(
      [pack(), { ...pack(), name: 42 }] as unknown as PackSummary[],
    ),
    TypeError,
  );
  assert.throws(
    () => packSheet(null as unknown as PackSummary, now),
    TypeError,
  );
});

test('getPacks sends GET /api/packs with same-origin credentials and no body', async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ packs: [] });
  };

  const result = await getPacks(fetchFn);

  assert.deepEqual(result, []);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, '/api/packs');
  assert.equal(calls[0]?.init.method, 'GET');
  assert.equal(calls[0]?.init.credentials, 'same-origin');
  assert.equal(calls[0]?.init.body, undefined);
  assert.equal(calls[0]?.init.headers, undefined);
});

test('getPacks returns an empty pack list unchanged', async () => {
  const fetchFn: FetchLike = async () => jsonResponse({ packs: [] });

  assert.deepEqual(await getPacks(fetchFn), []);
});

test('getPacks returns one pack unchanged', async () => {
  const only = pack({ name: 'Field Handbook', files: 2, items: 9 });
  const fetchFn: FetchLike = async () => jsonResponse({ packs: [only] });

  assert.deepEqual(await getPacks(fetchFn), [only]);
});

test('getPacks returns many packs in server order', async () => {
  const packs = Array.from({ length: 150 }, (_, index) =>
    pack({
      name: `Pack ${150 - index}`,
      files: index,
      items: index * 2,
      lastImported: new Date(Date.parse(today) - index * 1000).toISOString(),
    }),
  );
  const fetchFn: FetchLike = async () => jsonResponse({ packs });

  const result = await getPacks(fetchFn);

  assert.deepEqual(result, packs);
  assert.equal(result[0]?.name, 'Pack 150');
  assert.equal(result[149]?.name, 'Pack 1');
});

test('getPacks keeps long names, quotes, emoji and non-English letters', async () => {
  const packs = [
    pack({ name: 'n'.repeat(5000) }),
    pack({ name: 'Café "Notes" 🚀 — 日本語 pack' }),
  ];
  const fetchFn: FetchLike = async () => jsonResponse({ packs });

  assert.deepEqual(await getPacks(fetchFn), packs);
});

test('getPacks accepts zero counts and Number.MAX_SAFE_INTEGER', async () => {
  const packs = [
    pack({ name: 'Empty', files: 0, items: 0 }),
    pack({
      name: 'Huge',
      files: Number.MAX_SAFE_INTEGER,
      items: Number.MAX_SAFE_INTEGER,
    }),
  ];
  const fetchFn: FetchLike = async () => jsonResponse({ packs });

  assert.deepEqual(await getPacks(fetchFn), packs);
});

// isCount used Number.isInteger, so counts one past the largest safe integer were accepted.
test('getPacks rejects a count one past Number.MAX_SAFE_INTEGER', async () => {
  const tooLarge = Number.MAX_SAFE_INTEGER + 1;
  const forFiles: FetchLike = async () =>
    jsonResponse({ packs: [pack({ files: tooLarge })] });
  const forItems: FetchLike = async () =>
    jsonResponse({ packs: [pack({ items: tooLarge })] });

  await assert.rejects(getPacks(forFiles), { message: UNREADABLE });
  await assert.rejects(getPacks(forItems), { message: UNREADABLE });
});

test('getPacks rejects negative, fractional and non-finite counts', async () => {
  const badCounts = [
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ];
  for (const bad of badCounts) {
    const forFiles = customJsonResponse({
      packs: [pack({ files: bad })],
    });
    const forItems = customJsonResponse({
      packs: [pack({ items: bad })],
    });

    await assert.rejects(getPacks(async () => forFiles), { message: UNREADABLE });
    await assert.rejects(getPacks(async () => forItems), { message: UNREADABLE });
  }
});

test('getPacks rejects wrong top-level reply shapes', async () => {
  const bodies: unknown[] = [
    null,
    [],
    ['packs'],
    7,
    'packs',
    true,
    {},
    { packs: null },
    { packs: 'none' },
    { packs: {} },
    { packs: 3 },
  ];

  for (const body of bodies) {
    const fetchFn: FetchLike = async () => jsonResponse(body);
    await assert.rejects(getPacks(fetchFn), { message: UNREADABLE });
  }
});

test('getPacks rejects a pack with wrong field types', async () => {
  const badPacks: unknown[] = [
    null,
    [],
    42,
    'pack',
    { name: 'Starter', files: 1, items: 1 },
    { name: 42, files: 1, items: 1, lastImported: today },
    { name: null, files: 1, items: 1, lastImported: today },
    { name: 'Starter', files: '1', items: 1, lastImported: today },
    { name: 'Starter', files: 1, items: null, lastImported: today },
    { name: 'Starter', files: 1, items: 1, lastImported: 123 },
    { name: 'Starter', files: 1, items: 1, lastImported: null },
    { name: 'Starter', files: 1, items: 1, lastImported: ['today'] },
  ];

  for (const bad of badPacks) {
    const fetchFn: FetchLike = async () => jsonResponse({ packs: [bad] });
    await assert.rejects(getPacks(fetchFn), { message: UNREADABLE });
  }
});

test('getPacks rejects a successful reply that is not JSON or has no body', async () => {
  const notJson: FetchLike = async () =>
    new Response('plain text', {
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
    });
  const empty: FetchLike = async () => new Response(null, { status: 204 });

  await assert.rejects(getPacks(notJson), { message: UNREADABLE });
  await assert.rejects(getPacks(empty), { message: UNREADABLE });
});

test('getPacks on 401 notifies signed-out listeners once and throws the server message', async () => {
  let signedOutCalls = 0;
  const stop = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const fetchFn: FetchLike = async () =>
      jsonResponse({ error: 'Please sign in again.' }, 401);

    await assert.rejects(getPacks(fetchFn), {
      message: 'Please sign in again.',
    });
    assert.equal(signedOutCalls, 1);
  } finally {
    stop();
  }
});

test('getPacks on 401 without a JSON error still signs out and uses the status fallback', async () => {
  let signedOutCalls = 0;
  const stop = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const plain: FetchLike = async () =>
      new Response('signed out', { status: 401, headers: { 'Content-Type': 'text/plain' } });
    const emptyError: FetchLike = async () => jsonResponse({ error: '' }, 401);

    await assert.rejects(getPacks(plain), {
      message: 'You\'re signed out. Sign in again to continue.',
    });
    await assert.rejects(getPacks(emptyError), {
      message: 'You\'re signed out. Sign in again to continue.',
    });
    assert.equal(signedOutCalls, 2);
  } finally {
    stop();
  }
});

test('getPacks throws the server error words on a failed status', async () => {
  const fetchFn: FetchLike = async () =>
    jsonResponse({ error: 'Packs unavailable.' }, 500);

  await assert.rejects(getPacks(fetchFn), {
    message: 'Packs unavailable.',
  });
});

test('getPacks uses the status fallback for every unreadable error body', async () => {
  const cases: Array<{ status: number; res: () => Response; words: string }> = [
    {
      status: 503,
      res: () => jsonResponse({}, 503),
      words: 'AGNTI is not answering just now. Its computer may be starting. Try again in a minute.',
    },
    {
      status: 502,
      res: () =>
        new Response('gateway down', {
          status: 502,
          headers: { 'Content-Type': 'text/plain' },
        }),
      words: 'AGNTI is not answering just now. Its computer may be starting. Try again in a minute.',
    },
    {
      status: 400,
      res: () => jsonResponse(['bad'], 400),
      words: 'Something went wrong in AGNTI. Try again in a moment.',
    },
    {
      status: 403,
      res: () => jsonResponse({ error: '' }, 403),
      words: 'Something went wrong in AGNTI. Try again in a moment.',
    },
    {
      status: 404,
      res: () => jsonResponse({ error: 42 }, 404),
      words: 'That is not here any more. Go back and look again.',
    },
    {
      status: 418,
      res: () => jsonResponse(null, 418),
      words: 'Something went wrong in AGNTI. Try again in a moment.',
    },
  ];

  for (const entry of cases) {
    const fetchFn: FetchLike = async () => entry.res();
    await assert.rejects(getPacks(fetchFn), { message: entry.words }, String(entry.status));
  }
});

test('getPacks does not notify signed-out listeners on a non-401 failure', async () => {
  let signedOutCalls = 0;
  const stop = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const fetchFn: FetchLike = async () =>
      jsonResponse({ error: 'Nope.' }, 403);

    await assert.rejects(getPacks(fetchFn), { message: 'Nope.' });
    assert.equal(signedOutCalls, 0);
  } finally {
    stop();
  }
});

test('getPacks lets a fetch rejection propagate unchanged', async () => {
  const failure = new Error('Network is down.');
  const fetchFn: FetchLike = async () => {
    throw failure;
  };

  await assert.rejects(getPacks(fetchFn), (error: unknown) => {
    assert.equal(error, failure);
    return true;
  });
});

test('getPacks uses the global fetch by default and repeated calls fetch again', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  const payload = { packs: [pack({ name: 'Repeat' })] };
  globalThis.fetch = async () => {
    calls += 1;
    return jsonResponse(payload);
  };
  try {
    const first = await getPacks();
    const second = await getPacks();
    assert.deepEqual(first, payload.packs);
    assert.deepEqual(second, payload.packs);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
