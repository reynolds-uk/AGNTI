import test from 'node:test';
import assert from 'node:assert/strict';
import { workerRows } from '../src/profiles-model.ts';
import type { WorkersReply } from '../src/profiles-model.ts';
import type { WorkerProfile } from '../../../packages/shared/src/worker-profile.ts';

function profile(
  overrides: Partial<WorkerProfile> & {
    id: string;
    role: string;
    lane: 'research' | 'build';
  },
): WorkerProfile {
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

test('empty reply gives empty lists and no problems', () => {
  const result = workerRows({ profiles: [], errors: [] });
  assert.deepEqual(result, { research: [], build: [], problems: [] });
});

test('a profile with no lane field is left out of both lanes', () => {
  const missingLane = {
    profileVersion: 1,
    id: 'no-lane',
    role: 'No lane',
    adapter: 'local',
    model: 'a-model',
    budgetPence: 250,
    timeLimitSeconds: 600,
    mayAskFor: [],
  } as unknown as WorkerProfile;
  const result = workerRows({ profiles: [missingLane], errors: [] });
  assert.deepEqual(result, { research: [], build: [], problems: [] });
});

test('a profile with an unknown lane is left out of both lanes', () => {
  const result = workerRows({
    profiles: [profile({ id: 'other-1', role: 'Other', lane: 'other' as unknown as 'build' })],
    errors: [],
  });
  assert.deepEqual(result, { research: [], build: [], problems: [] });
});

test('a number where the lane text is expected is left out of both lanes', () => {
  const result = workerRows({
    profiles: [profile({ id: 'num-lane', role: 'Numeric', lane: 7 as unknown as 'research' })],
    errors: [],
  });
  assert.deepEqual(result, { research: [], build: [], problems: [] });
});

test('an array where a profile object is expected is left out of both lanes', () => {
  const result = workerRows({
    profiles: [[] as unknown as WorkerProfile],
    errors: [],
  });
  assert.deepEqual(result, { research: [], build: [], problems: [] });
});

test('errors are prefixed and keep spaces, quotes, emoji and non-English letters', () => {
  const result = workerRows({
    profiles: [],
    errors: ['line "one" 🙂 café', 'second problem'],
  });
  assert.deepEqual(result.problems, [
    'Not loaded: line "one" 🙂 café',
    'Not loaded: second problem',
  ]);
});

test('a null model is shown as model by rule', () => {
  const result = workerRows({
    profiles: [
      profile({
        id: 'research-null-model',
        role: 'Checker',
        lane: 'research',
        model: null,
        budgetPence: 100,
        timeLimitSeconds: 300,
      }),
    ],
    errors: [],
  });
  assert.deepEqual(result.research, [
    {
      key: 'research-null-model',
      title: 'Checker',
      line: 'model by rule · up to £1.00 · 5 min',
      detail: 'model by rule · budget up to £1.00 · time limit 5 min',
    },
  ]);
});

test('29 seconds rounds down to 0 min', () => {
  const result = workerRows({
    profiles: [profile({ id: 'short-1', role: 'Short', lane: 'research', timeLimitSeconds: 29 })],
    errors: [],
  });
  assert.equal(result.research[0].line, 'a-model · up to £2.50 · 0 min');
});

test('30 seconds rounds up to 1 min', () => {
  const result = workerRows({
    profiles: [profile({ id: 'short-2', role: 'Short', lane: 'research', timeLimitSeconds: 30 })],
    errors: [],
  });
  assert.equal(result.research[0].line, 'a-model · up to £2.50 · 1 min');
});

test('89 seconds rounds down to 1 min', () => {
  const result = workerRows({
    profiles: [profile({ id: 'short-3', role: 'Short', lane: 'research', timeLimitSeconds: 89 })],
    errors: [],
  });
  assert.equal(result.research[0].line, 'a-model · up to £2.50 · 1 min');
});

test('90 seconds rounds up to 2 min', () => {
  const result = workerRows({
    profiles: [profile({ id: 'short-4', role: 'Short', lane: 'research', timeLimitSeconds: 90 })],
    errors: [],
  });
  assert.equal(result.research[0].line, 'a-model · up to £2.50 · 2 min');
});

test('the longest allowed time limit is 120 min', () => {
  const result = workerRows({
    profiles: [profile({ id: 'long-1', role: 'Long', lane: 'build', timeLimitSeconds: 7200 })],
    errors: [],
  });
  assert.equal(result.build[0].line, 'a-model · up to £2.50 · 120 min');
});

test('research rows are sorted by role when given out of order', () => {
  const result = workerRows({
    profiles: [
      profile({ id: 'research-z', role: 'Zulu', lane: 'research' }),
      profile({ id: 'research-a', role: 'Alpha', lane: 'research' }),
    ],
    errors: [],
  });
  assert.deepEqual(result.research.map((row) => row.title), ['Alpha', 'Zulu']);
});

test('build rows are sorted by role when given out of order', () => {
  const result = workerRows({
    profiles: [
      profile({ id: 'build-z', role: 'Zulu', lane: 'build' }),
      profile({ id: 'build-a', role: 'Alpha', lane: 'build' }),
    ],
    errors: [],
  });
  assert.deepEqual(result.build.map((row) => row.title), ['Alpha', 'Zulu']);
});

test('repeated roles keep their given order', () => {
  const result = workerRows({
    profiles: [
      profile({ id: 'dup-b', role: 'Alpha', lane: 'research' }),
      profile({ id: 'dup-a', role: 'Alpha', lane: 'research' }),
    ],
    errors: [],
  });
  assert.deepEqual(result.research.map((row) => row.key), ['dup-b', 'dup-a']);
});

test('role text with spaces, quotes, emoji and non-English letters is kept', () => {
  const role = 'Café "builder" 🙂 Ω';
  const result = workerRows({
    profiles: [
      profile({
        id: 'unicode-1',
        role,
        lane: 'research',
        model: 'a-model/1:x_y.z',
        budgetPence: 123,
        timeLimitSeconds: 600,
      }),
    ],
    errors: [],
  });
  assert.deepEqual(result.research, [
    {
      key: 'unicode-1',
      title: role,
      line: 'a-model/1:x_y.z · up to £1.23 · 10 min',
      detail: 'a-model/1:x_y.z · budget up to £1.23 · time limit 10 min',
    },
  ]);
});

test('a very long role is kept in full in the row title', () => {
  const longRole = 'a'.repeat(10000);
  const result = workerRows({
    profiles: [profile({ id: 'long-role', role: longRole, lane: 'build' })],
    errors: [],
  });
  assert.equal(result.build[0].title, longRole);
});

test('a number where the role text is expected becomes the row title', () => {
  const result = workerRows({
    profiles: [
      profile({ id: 'num-role', role: 42 as unknown as string, lane: 'research' }),
    ],
    errors: [],
  });
  assert.deepEqual(result.research, [
    {
      key: 'num-role',
      title: 42,
      line: 'a-model · up to £2.50 · 10 min',
      detail: 'a-model · budget up to £2.50 · time limit 10 min',
    },
  ]);
});

test('calling twice with the same reply gives the same answer', () => {
  const reply: WorkersReply = {
    profiles: [
      profile({ id: 'r-2', role: 'Beta', lane: 'research' }),
      profile({ id: 'b-1', role: 'Builder', lane: 'build' }),
      profile({ id: 'r-1', role: 'Alpha', lane: 'research' }),
    ],
    errors: ['one'],
  };
  const first = workerRows(reply);
  const second = workerRows(reply);
  assert.deepEqual(second, first);
});

test('sorting does not reorder the input profiles array', () => {
  const profiles = [
    profile({ id: 'r-2', role: 'Zulu', lane: 'research' }),
    profile({ id: 'r-1', role: 'Alpha', lane: 'research' }),
  ];
  workerRows({ profiles, errors: [] });
  assert.deepEqual(profiles.map((p) => p.id), ['r-2', 'r-1']);
});
