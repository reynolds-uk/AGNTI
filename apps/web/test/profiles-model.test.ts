import test from 'node:test';
import assert from 'node:assert/strict';
import { workerRows } from '../src/profiles-model.ts';
import { getWorkers } from '../src/profiles-api.ts';
import type { FetchLike } from '../src/profiles-api.ts';
import { onSignedOut } from '../src/signed-out.ts';
import type { WorkerProfile } from '../../../packages/shared/src/worker-profile.ts';

function profile(overrides: Partial<WorkerProfile> & { id: string; role: string; lane: "research" | "build" }): WorkerProfile {
  return {
    profileVersion: 1,
    adapter: 'local',
    model: 'a-model',
    budgetPence: 250,
    timeLimitSeconds: 600,
    mayAskFor: [],
    ...overrides,
  };
}

const researcher = profile({
  id: 'research-1',
  role: 'Researcher',
  lane: 'research',
  budgetPence: 150,
  timeLimitSeconds: 900,
});

const checker = profile({
  id: 'research-2',
  role: 'Checker',
  lane: 'research',
  model: null,
  budgetPence: 100,
  timeLimitSeconds: 300,
});

const builder = profile({
  id: 'build-1',
  role: 'Builder',
  lane: 'build',
  budgetPence: 500,
  timeLimitSeconds: 1200,
});

test('workerRows groups by lane and sorts each lane by role', () => {
  const rows = workerRows({
    profiles: [researcher, builder, checker],
    errors: [],
  });

  assert.deepEqual(
    rows.research.map((r) => r.key),
    ['research-2', 'research-1'],
  );
  assert.deepEqual(
    rows.build.map((r) => r.key),
    ['build-1'],
  );
  assert.deepEqual(
    rows.research.map((r) => r.title),
    ['Checker', 'Researcher'],
  );
  assert.deepEqual(rows.build.map((r) => r.title), ['Builder']);
});

test('workerRows line drops the role and lane and adds the minutes', () => {
  const rows = workerRows({ profiles: [researcher, checker, builder], errors: [] });

  const research = rows.research.find((r) => r.key === 'research-1');
  const check = rows.research.find((r) => r.key === 'research-2');
  const build = rows.build[0];

  assert.equal(research?.line, 'a-model · up to £1.50 · 15 min');
  assert.equal(check?.line, 'model by rule · up to £1.00 · 5 min');
  assert.equal(build?.line, 'a-model · up to £5.00 · 20 min');
});

test('workerRows detail labels the budget and time limit figures', () => {
  const rows = workerRows({ profiles: [researcher, checker], errors: [] });

  const research = rows.research.find((r) => r.key === 'research-1');
  const check = rows.research.find((r) => r.key === 'research-2');

  assert.equal(
    research?.detail,
    'a-model · budget up to £1.50 · time limit 15 min',
  );
  assert.equal(
    check?.detail,
    'model by rule · budget up to £1.00 · time limit 5 min',
  );
});

test('workerRows puts Not loaded in front of each problem', () => {
  const rows = workerRows({
    profiles: [researcher],
    errors: ['bad worker: role is required', 'bad worker: lane is invalid'],
  });

  assert.deepEqual(rows.problems, [
    'Not loaded: bad worker: role is required',
    'Not loaded: bad worker: lane is invalid',
  ]);
});

test('workerRows returns empty lists for an empty reply', () => {
  const rows = workerRows({ profiles: [], errors: [] });

  assert.deepEqual(rows, { research: [], build: [], problems: [] });
});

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

test('getWorkers gets /api/workers and returns profiles and errors', async () => {
  const reply = { profiles: [researcher], errors: ['bad worker'] };
  const { fetchFn, calls } = fakeFetch(200, reply);

  const result = await getWorkers(fetchFn);

  assert.deepEqual(result, reply);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/workers');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[0].init.body, undefined);
});

test('getWorkers throws the error words from a non-OK reply', async () => {
  const { fetchFn } = fakeFetch(500, { error: 'Could not read the workers.' });

  await assert.rejects(getWorkers(fetchFn), {
    message: 'Could not read the workers.',
  });
});

test('getWorkers sends a 401 to the signed-out listener', async () => {
  let signedOutCalls = 0;
  const unsubscribe = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const { fetchFn } = fakeFetch(401, { error: 'Please sign in again.' });

    await assert.rejects(getWorkers(fetchFn), {
      message: 'Please sign in again.',
    });
    assert.equal(signedOutCalls, 1);
  } finally {
    unsubscribe();
  }
});

test('getWorkers rejects a reply of the wrong shape', async () => {
  const { fetchFn } = fakeFetch(200, { profiles: 'none', errors: [] });

  await assert.rejects(getWorkers(fetchFn), {
    message: 'The answer from AGNTI could not be read. Try again.',
  });
});
