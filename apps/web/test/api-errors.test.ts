import test from 'node:test';
import assert from 'node:assert/strict';
import { getToday, getBrief } from '../src/today-api.ts';
import type { FetchLike } from '../src/today-api.ts';
import { listSchedules, addSchedule } from '../src/schedules-api.ts';
import { getRules } from '../src/rules-api.ts';
import { getWorkers } from '../src/profiles-api.ts';
import { onSignedOut } from '../src/signed-out.ts';

type Case = {
  name: string;
  run: (fetchFn: FetchLike) => Promise<unknown>;
};

const cases: Case[] = [
  { name: 'getToday', run: (fetchFn) => getToday(fetchFn) },
  { name: 'getBrief', run: (fetchFn) => getBrief(fetchFn) },
  { name: 'listSchedules', run: (fetchFn) => listSchedules(fetchFn) },
  {
    name: 'addSchedule',
    run: (fetchFn) =>
      addSchedule(
        { title: 'Draft', lane: 'research', ask: 'Look it up', budgetPence: 250, rule: 'Daily' },
        fetchFn,
      ),
  },
  { name: 'getRules', run: (fetchFn) => getRules(fetchFn) },
  { name: 'getWorkers', run: (fetchFn) => getWorkers(fetchFn) },
];

function jsonReply(status: number, body: unknown): FetchLike {
  return async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
}

test('a 401 calls the signed-out listener and throws', async () => {
  for (const entry of cases) {
    let signedOutCalls = 0;
    const unsubscribe = onSignedOut(() => {
      signedOutCalls += 1;
    });
    try {
      const fetchFn = jsonReply(401, { error: 'Please sign in again.' });

      await assert.rejects(entry.run(fetchFn), {
        message: 'Please sign in again.',
      });
      assert.equal(signedOutCalls, 1, entry.name);
    } finally {
      unsubscribe();
    }
  }
});

test('a 500 throws the server error words', async () => {
  for (const entry of cases) {
    const fetchFn = jsonReply(500, { error: 'Something broke.' });

    await assert.rejects(entry.run(fetchFn), {
      message: 'Something broke.',
    });
  }
});

test('a reply that is not JSON throws the unreadable message', async () => {
  for (const entry of cases) {
    const fetchFn: FetchLike = async () =>
      new Response('plain text', {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      });

    await assert.rejects(entry.run(fetchFn), {
      message: 'The answer from AGNTI could not be read. Try again.',
    });
  }
});

test('a fetch that rejects throws', async () => {
  for (const entry of cases) {
    const fetchFn: FetchLike = async () => {
      throw new Error('Network is down.');
    };

    await assert.rejects(entry.run(fetchFn), {
      message: 'Network is down.',
    });
  }
});
