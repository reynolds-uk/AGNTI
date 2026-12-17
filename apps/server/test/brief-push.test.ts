import assert from 'node:assert/strict';
import test from 'node:test';
import { briefPushText } from '../src/notify/brief-push.ts';

test('each known section alone gives its count only', () => {
  assert.deepEqual(
    briefPushText({
      headline: 'Needs your yes',
      sections: [{ title: 'Needs your yes', lines: ['Approve the invoice', 'Approve the order'] }],
    }),
    { title: 'Your morning brief', body: '2 need your yes' },
  );
  assert.deepEqual(
    briefPushText({
      headline: 'Finished since yesterday',
      sections: [{ title: 'Finished since yesterday', lines: ['Build passed', 'Deploy passed', 'Lint passed'] }],
    }),
    { title: 'Your morning brief', body: '3 finished' },
  );
  assert.deepEqual(
    briefPushText({
      headline: 'Due today',
      sections: [{ title: 'Due today', lines: ['Send the invoice'] }],
    }),
    { title: 'Your morning brief', body: '1 due today' },
  );
  assert.deepEqual(
    briefPushText({
      headline: 'Overdue',
      sections: [{ title: 'Overdue', lines: ['Renew the licence', 'Call the supplier'] }],
    }),
    { title: 'Your morning brief', body: '2 overdue' },
  );
});

test('all known sections together are counted and separated by dots', () => {
  const result = briefPushText({
    headline: 'Good morning',
    sections: [
      { title: 'Needs your yes', lines: ['One', 'Two'] },
      { title: 'Finished since yesterday', lines: ['One', 'Two', 'Three'] },
      { title: 'Due today', lines: ['One'] },
      { title: 'Overdue', lines: ['One', 'Two'] },
    ],
  });
  assert.deepEqual(result, {
    title: 'Your morning brief',
    body: '2 need your yes · 3 finished · 1 due today · 2 overdue',
  });
});

test('an empty brief needs nothing', () => {
  assert.deepEqual(briefPushText({ headline: 'Good morning', sections: [] }), {
    title: 'Your morning brief',
    body: 'Nothing needs you this morning.',
  });
  assert.deepEqual(
    briefPushText({
      headline: 'Good morning',
      sections: [
        { title: 'Needs your yes', lines: [] },
        { title: 'Due today', lines: [] },
      ],
    }),
    { title: 'Your morning brief', body: 'Nothing needs you this morning.' },
  );
});

test('an unknown section is counted as more without its title', () => {
  const result = briefPushText({
    headline: 'Good morning',
    sections: [
      { title: 'Needs your yes', lines: ['One'] },
      { title: 'Garden plans', lines: ['One', 'Two', 'Three'] },
    ],
  });
  assert.deepEqual(result, {
    title: 'Your morning brief',
    body: '1 need your yes · 3 more',
  });
  assert.ok(!JSON.stringify(result).includes('Garden plans'));
});

test('lines never leak sums, names or instructions into the push', () => {
  const result = briefPushText({
    headline: '£12.50 for Garden room',
    sections: [
      {
        title: 'Needs your yes',
        lines: ['£12.50 for Garden room', 'call the builder'],
      },
      {
        title: 'Finished since yesterday',
        lines: ['Garden room: passed', 'call the builder'],
      },
      {
        title: 'Due today',
        lines: ['£12.50', 'Garden room', 'call the builder'],
      },
      {
        title: 'Overdue',
        lines: ['Garden room', 'call the builder'],
      },
    ],
  });
  const text = JSON.stringify(result);
  assert.equal(text.includes('£12.50'), false);
  assert.equal(text.includes('Garden room'), false);
  assert.equal(text.includes('call the builder'), false);
  assert.deepEqual(result, {
    title: 'Your morning brief',
    body: '2 need your yes · 2 finished · 3 due today · 2 overdue',
  });
});
