import test from 'node:test';
import assert from 'node:assert/strict';
import { Challenges } from '../src/auth/challenges.ts';

function fakeClock(start = 1_000) {
  let time = start;
  return {
    now: () => time,
    advance(ms: number) {
      time += ms;
    },
  };
}

test('a challenge is used once', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  const challenge = challenges.make('sign-in');

  assert.equal(challenges.use(challenge, 'sign-in'), true);
  assert.equal(challenges.use(challenge, 'sign-in'), false);
});

test('a challenge expires before use', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ ttlMs: 120_000, now: clock.now });
  const challenge = challenges.make('sign-in');

  clock.advance(120_000);

  assert.equal(challenges.use(challenge, 'sign-in'), false);
});

test('a challenge for another purpose is refused and removed', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  const challenge = challenges.make('sign-in');

  assert.equal(challenges.use(challenge, 'register'), false);
  assert.equal(challenges.use(challenge, 'sign-in'), false);
});

test('the oldest challenge is dropped past max', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ max: 2, now: clock.now });
  const first = challenges.make('sign-in');
  const second = challenges.make('sign-in');
  const third = challenges.make('sign-in');

  assert.equal(challenges.use(first, 'sign-in'), false);
  assert.equal(challenges.use(second, 'sign-in'), true);
  assert.equal(challenges.use(third, 'sign-in'), true);
});

test('1,000 challenges have no repeat', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  const seen = new Set<string>();

  for (let index = 0; index < 1_000; index += 1) {
    const challenge = challenges.make('sign-in');
    seen.add(challenge);
  }

  assert.equal(seen.size, 1_000);
});
