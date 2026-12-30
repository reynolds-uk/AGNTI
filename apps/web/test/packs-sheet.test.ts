import test from 'node:test';
import assert from 'node:assert/strict';
import { PACKS_USE, packSheet } from '../src/packs-model.ts';
import { getPacks } from '../src/packs-api.ts';
import type { FetchLike } from '../src/packs-api.ts';
import { onSignedOut } from '../src/signed-out.ts';

const now = new Date(2026, 11, 16, 12, 0, 0);
const today = new Date(2026, 11, 16, 12, 0, 0).toISOString();
const lastMonth = new Date(2026, 10, 15, 12, 0, 0).toISOString();

test('sheet words for zero files and notes', () => {
  const sheet = packSheet({ name: 'Empty', files: 0, items: 0, lastImported: today }, now);

  assert.equal(sheet.title, 'Empty');
  assert.equal(sheet.files, '0 files');
  assert.equal(sheet.notes, '0 notes');
});

test('sheet words for one file and one note', () => {
  const sheet = packSheet({ name: 'Starter', files: 1, items: 1, lastImported: today }, now);

  assert.equal(sheet.files, '1 file');
  assert.equal(sheet.notes, '1 note');
});

test('sheet words for many files and notes', () => {
  const sheet = packSheet({ name: 'Field Handbook', files: 4, items: 12, lastImported: today }, now);

  assert.equal(sheet.files, '4 files');
  assert.equal(sheet.notes, '12 notes');
});

test('sheet date words use the short day in this month and the month otherwise', () => {
  const sameMonth = packSheet({ name: 'Today', files: 1, items: 1, lastImported: today }, now);
  const otherMonth = packSheet({ name: 'Last month', files: 1, items: 1, lastImported: lastMonth }, now);

  assert.equal(sameMonth.loaded, 'the 16th');
  assert.equal(otherMonth.loaded, '15th November');
});

test('sheet ends with the line about asking Chat for the pack as a source', () => {
  const sheet = packSheet({ name: 'Starter', files: 1, items: 1, lastImported: today }, now);

  assert.equal(sheet.use, PACKS_USE);
  assert.match(sheet.use, /Chat/);
  assert.match(sheet.use, /source/);
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('getPacks sends a GET to /api/packs and returns the list', async () => {
  const packs = [
    { name: 'Field Handbook', files: 2, items: 5, lastImported: today },
    { name: 'Starter', files: 1, items: 1, lastImported: lastMonth },
  ];
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ packs });
  };

  const result = await getPacks(fetchFn);

  assert.deepEqual(result, packs);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/packs');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[0].init.body, undefined);
});

test('getPacks on 401 signs out and throws the server message', async () => {
  let signedOutCalls = 0;
  const stop = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const fetchFn: FetchLike = async () => jsonResponse({ error: 'Please sign in again.' }, 401);

    await assert.rejects(getPacks(fetchFn), { message: 'Please sign in again.' });
    assert.equal(signedOutCalls, 1);
  } finally {
    stop();
  }
});

test('getPacks on a failed request throws the server message or status fallback', async () => {
  const words: FetchLike = async () => jsonResponse({ error: 'Packs unavailable.' }, 500);
  const unknown: FetchLike = async () => jsonResponse({}, 503);

  await assert.rejects(getPacks(words), { message: 'Packs unavailable.' });
  await assert.rejects(getPacks(unknown), { message: 'AGNTI is not answering just now. Its computer may be starting. Try again in a minute.' });
});

test('getPacks rejects a reply it cannot read', async () => {
  const notJson: FetchLike = async () => new Response('plain text', { status: 200 });
  const wrongShape: FetchLike = async () => jsonResponse({ packs: [{ name: 'Bad' }] });

  await assert.rejects(getPacks(notJson), { message: 'The answer from AGNTI could not be read. Try again.' });
  await assert.rejects(getPacks(wrongShape), { message: 'The answer from AGNTI could not be read. Try again.' });
});
