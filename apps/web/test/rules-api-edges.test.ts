import test from 'node:test';
import assert from 'node:assert/strict';
import { getRules } from '../src/rules-api.ts';
import type { FetchLike } from '../src/rules-api.ts';

const UNREADABLE = 'The answer from AGNTI could not be read. Try again.';

function jsonReply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function withFetch(
  handler: FetchLike,
  run: () => Promise<void>,
): Promise<void> {
  const real = globalThis.fetch;
  globalThis.fetch = handler as unknown as typeof fetch;
  return run().finally(() => {
    globalThis.fetch = real;
  });
}

test('accepts an empty set of rules and errors', async () => {
  await withFetch(
    async () => jsonReply({ set: false, rules: [], errors: [] }),
    async () => {
      const result = await getRules();
      assert.deepEqual(result, { set: false, rules: [], errors: [] });
    },
  );
});

test('sends a GET to /api/rules with same-origin credentials', async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  await withFetch(
    async (url, init) => {
      calls.push({ url, init });
      return jsonReply({ set: false, rules: [], errors: [] });
    },
    async () => {
      await getRules();
      assert.deepEqual(calls, [
        { url: '/api/rules', init: { method: 'GET', credentials: 'same-origin' } },
      ]);
    },
  );
});

test('rejects a reply missing the errors field', async () => {
  await withFetch(
    async () => jsonReply({ set: true, rules: [] }),
    async () => {
      await assert.rejects(getRules(), { message: UNREADABLE });
    },
  );
});

test('rejects a reply missing the set field', async () => {
  await withFetch(
    async () => jsonReply({ rules: [], errors: [] }),
    async () => {
      await assert.rejects(getRules(), { message: UNREADABLE });
    },
  );
});

test('rejects a reply missing the rules field', async () => {
  await withFetch(
    async () => jsonReply({ set: true, errors: [] }),
    async () => {
      await assert.rejects(getRules(), { message: UNREADABLE });
    },
  );
});

test('rejects an empty response body as unreadable', async () => {
  await withFetch(
    async () => new Response('', { status: 200 }),
    async () => {
      await assert.rejects(getRules(), { message: UNREADABLE });
    },
  );
});

test('rejects a JSON array as the top-level reply', async () => {
  await withFetch(
    async () => jsonReply([]),
    async () => {
      await assert.rejects(getRules(), { message: UNREADABLE });
    },
  );
});

test('rejects null as the top-level reply', async () => {
  await withFetch(
    async () => jsonReply(null),
    async () => {
      await assert.rejects(getRules(), { message: UNREADABLE });
    },
  );
});

test('rejects a non-boolean set value', async () => {
  await withFetch(
    async () => jsonReply({ set: 'yes', rules: [], errors: [] }),
    async () => {
      await assert.rejects(getRules(), { message: UNREADABLE });
    },
  );
});

test('rejects a rule with an unknown lane', async () => {
  await withFetch(
    async () =>
      jsonReply({
        set: true,
        rules: [{ lane: 'review', maxPence: null, model: 'small' }],
        errors: [],
      }),
    async () => {
      await assert.rejects(getRules(), { message: UNREADABLE });
    },
  );
});

test('accepts all three valid lanes', async () => {
  const rules = [
    { lane: 'research', maxPence: null, model: 'small' },
    { lane: 'build', maxPence: 0, model: 'medium' },
    { lane: 'any', maxPence: -5, model: 'large' },
  ];
  await withFetch(
    async () => jsonReply({ set: true, rules, errors: [] }),
    async () => {
      const result = await getRules();
      assert.deepEqual(result.rules, rules);
    },
  );
});

test('rejects a rule whose maxPence is a string', async () => {
  await withFetch(
    async () =>
      jsonReply({
        set: true,
        rules: [{ lane: 'build', maxPence: '100', model: 'small' }],
        errors: [],
      }),
    async () => {
      await assert.rejects(getRules(), { message: UNREADABLE });
    },
  );
});

test('rejects a rule whose maxPence is not finite', async () => {
  const reply = {
    ok: true,
    status: 200,
    json: async () => ({
      set: true,
      rules: [{ lane: 'build', maxPence: Number.POSITIVE_INFINITY, model: 'small' }],
      errors: [],
    }),
  } as unknown as Response;
  await withFetch(
    async () => reply,
    async () => {
      await assert.rejects(getRules(), { message: UNREADABLE });
    },
  );
});

test('rejects a rule whose model is a number', async () => {
  await withFetch(
    async () =>
      jsonReply({
        set: true,
        rules: [{ lane: 'build', maxPence: null, model: 42 }],
        errors: [],
      }),
    async () => {
      await assert.rejects(getRules(), { message: UNREADABLE });
    },
  );
});

test('accepts a rule whose model is an empty string', async () => {
  const rules = [{ lane: 'any', maxPence: null, model: '' }];
  await withFetch(
    async () => jsonReply({ set: true, rules, errors: [] }),
    async () => {
      const result = await getRules();
      assert.deepEqual(result.rules, rules);
    },
  );
});

test('rejects an array where a rule object is expected', async () => {
  await withFetch(
    async () => jsonReply({ set: true, rules: [['build', null, 'small']], errors: [] }),
    async () => {
      await assert.rejects(getRules(), { message: UNREADABLE });
    },
  );
});

test('rejects an errors list containing a number', async () => {
  await withFetch(
    async () => jsonReply({ set: true, rules: [], errors: ['ok', 7] }),
    async () => {
      await assert.rejects(getRules(), { message: UNREADABLE });
    },
  );
});

test('keeps rule order and duplicates unchanged', async () => {
  const rules = [
    { lane: 'any', maxPence: 10, model: 'middle' },
    { lane: 'research', maxPence: null, model: 'small' },
    { lane: 'any', maxPence: 10, model: 'middle' },
  ];
  await withFetch(
    async () => jsonReply({ set: true, rules, errors: [] }),
    async () => {
      const result = await getRules();
      assert.deepEqual(result.rules, rules);
    },
  );
});

test('preserves spaces, quotes, emoji and non-English letters', async () => {
  const rules = [
    { lane: 'research', maxPence: null, model: 'small "quoted" \u00e9 \u4e2d\u6587 \ud83e\udd16' },
  ];
  const errors = ['  spaced "message" caf\u00e9 \ud83d\ude80  '];
  await withFetch(
    async () => jsonReply({ set: false, rules, errors }),
    async () => {
      const result = await getRules();
      assert.deepEqual(result, { set: false, rules, errors });
    },
  );
});

test('accepts a very long model name and error message', async () => {
  const model = 'm'.repeat(10000);
  const message = 'e'.repeat(10000);
  await withFetch(
    async () =>
      jsonReply({
        set: true,
        rules: [{ lane: 'build', maxPence: null, model }],
        errors: [message],
      }),
    async () => {
      const result = await getRules();
      assert.deepEqual(result, {
        set: true,
        rules: [{ lane: 'build', maxPence: null, model }],
        errors: [message],
      });
    },
  );
});

test('returns a one-character server error as-is and falls back on an empty one', async () => {
  await withFetch(
    async () => jsonReply({ error: 'x' }, 400),
    async () => {
      await assert.rejects(getRules(), { message: 'x' });
    },
  );
  await withFetch(
    async () => jsonReply({ error: '' }, 400),
    async () => {
      await assert.rejects(getRules(), { message: 'Something went wrong in AGNTI. Try again in a moment.' });
    },
  );
});

test('calling getRules twice gives the same answer', async () => {
  const body = {
    set: true,
    rules: [{ lane: 'build', maxPence: 25, model: 'small' }],
    errors: [],
  };
  let calls = 0;
  await withFetch(
    async () => {
      calls += 1;
      return jsonReply(body);
    },
    async () => {
      const first = await getRules();
      const second = await getRules();
      assert.deepEqual(first, second);
      assert.equal(calls, 2);
    },
  );
});
