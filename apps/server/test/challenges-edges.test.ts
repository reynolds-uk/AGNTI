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

test('ttl is just usable one millisecond before the default expiry', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  const challenge = challenges.make('sign-in');

  clock.advance(119_999);

  assert.equal(challenges.use(challenge, 'sign-in'), true);
});

test('a ttl of zero refuses the challenge at once', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ ttlMs: 0, now: clock.now });
  const challenge = challenges.make('sign-in');

  assert.equal(challenges.use(challenge, 'sign-in'), false);
});

test('a negative ttl refuses the challenge at once', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ ttlMs: -1, now: clock.now });
  const challenge = challenges.make('sign-in');

  assert.equal(challenges.use(challenge, 'sign-in'), false);
});

test('the 101st challenge drops only the first under the default max', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  const first = challenges.make('sign-in');
  for (let index = 0; index < 100; index += 1) {
    challenges.make('sign-in');
  }

  assert.equal(challenges.use(first, 'sign-in'), false);
});

test('a max of one keeps only the latest challenge', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ max: 1, now: clock.now });
  const first = challenges.make('sign-in');
  const second = challenges.make('sign-in');

  assert.equal(challenges.use(second, 'sign-in'), true);
  assert.equal(challenges.use(first, 'sign-in'), false);
});

test('a max of zero keeps only the most recent challenge', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ max: 0, now: clock.now });
  const first = challenges.make('sign-in');
  const second = challenges.make('sign-in');

  assert.equal(challenges.use(first, 'sign-in'), false);
  assert.equal(challenges.use(second, 'sign-in'), true);
});

test('an empty purpose is accepted when it matches', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  const challenge = challenges.make('');

  assert.equal(challenges.use(challenge, ''), true);
});

test('a purpose with spaces, quotes, emoji and non-English letters matches', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  const purpose = '  "вход" 😀 日本語 \'ok\'  ';
  const challenge = challenges.make(purpose);

  assert.equal(challenges.use(challenge, purpose), true);
});

test('a purpose differing only by one emoji of equal byte length is refused', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  const challenge = challenges.make('😀');

  assert.equal(challenges.use(challenge, '😁'), false);
});

test('a very long purpose matches when identical', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  const purpose = 'purpose-'.repeat(2_000);
  const challenge = challenges.make(purpose);

  assert.equal(challenges.use(challenge, purpose), true);
});

test('a very long purpose differs by one character and is refused', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  const purpose = 'a'.repeat(10_000);
  const challenge = challenges.make(purpose);

  assert.equal(challenges.use(challenge, purpose.slice(0, -1) + 'b'), false);
});

test('an unknown challenge string gives false', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  const challenge = challenges.make('sign-in');

  assert.equal(challenges.use(challenge + 'x', 'sign-in'), false);
});

test('a wrong-typed challenge gives false for a number', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  challenges.make('sign-in');

  assert.equal(challenges.use(42 as unknown as string, 'sign-in'), false);
});

test('a wrong-typed challenge gives false for null', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  challenges.make('sign-in');

  assert.equal(challenges.use(null as unknown as string, 'sign-in'), false);
});

test('a wrong-typed challenge gives false for an array', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  challenges.make('sign-in');

  assert.equal(challenges.use([] as unknown as string, 'sign-in'), false);
});

test('repeating the same failed lookup gives the same false answer', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  const challenge = challenges.make('sign-in');

  assert.equal(challenges.use(challenge, 'sign-in'), true);
  assert.equal(challenges.use(challenge, 'sign-in'), false);
  assert.equal(challenges.use(challenge, 'sign-in'), false);
});

test('out-of-order use of two challenges keeps each usable once', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  const first = challenges.make('sign-in');
  const second = challenges.make('register');

  assert.equal(challenges.use(second, 'register'), true);
  assert.equal(challenges.use(first, 'sign-in'), true);
});

test('two challenges made with the same purpose are distinct', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ now: clock.now });
  const first = challenges.make('sign-in');
  const second = challenges.make('sign-in');

  assert.notEqual(first, second);
});

test('a custom ttl is usable one millisecond before expiry', () => {
  const clock = fakeClock();
  const challenges = new Challenges({ ttlMs: 10, now: clock.now });
  const challenge = challenges.make('sign-in');

  clock.advance(9);

  assert.equal(challenges.use(challenge, 'sign-in'), true);
});
