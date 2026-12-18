import assert from 'node:assert/strict';
import test from 'node:test';
import { briefPushText } from '../src/notify/brief-push.ts';

test('no sections gives the empty-morning body', () => {
  assert.deepEqual(
    briefPushText({ headline: '', sections: [] }),
    { title: 'Your morning brief', body: 'Nothing needs you this morning.' },
  );
});

test('sections with only empty line lists are skipped', () => {
  assert.deepEqual(
    briefPushText({
      headline: 'Quiet day',
      sections: [
        { title: 'Needs your yes', lines: [] },
        { title: 'Due today', lines: [] },
      ],
    }),
    { title: 'Your morning brief', body: 'Nothing needs you this morning.' },
  );
});

test('an unknown section counts only into more', () => {
  assert.deepEqual(
    briefPushText({
      headline: 'Other',
      sections: [{ title: 'Something else', lines: ['One', 'Two', 'Three'] }],
    }),
    { title: 'Your morning brief', body: '3 more' },
  );
});

test('known sections keep order, join with a middle dot, and more comes last', () => {
  assert.deepEqual(
    briefPushText({
      headline: 'Mixed',
      sections: [
        { title: 'Overdue', lines: ['A'] },
        { title: 'Other', lines: ['B', 'C'] },
        { title: 'Needs your yes', lines: ['D', 'E'] },
      ],
    }),
    { title: 'Your morning brief', body: '1 overdue · 2 need your yes · 2 more' },
  );
});

test('section titles are matched exactly and case-sensitively', () => {
  assert.deepEqual(
    briefPushText({
      headline: 'Case',
      sections: [{ title: 'needs your yes', lines: ['A', 'B'] }],
    }),
    { title: 'Your morning brief', body: '2 more' },
  );
});

test('a heading that matches does not set the push title', () => {
  assert.deepEqual(
    briefPushText({
      headline: 'Finished since yesterday',
      sections: [{ title: 'Due today', lines: ['A'] }],
    }),
    { title: 'Your morning brief', body: '1 due today' },
  );
});

test('two sections with the same known title are emitted separately', () => {
  assert.deepEqual(
    briefPushText({
      headline: 'Repeated',
      sections: [
        { title: 'Due today', lines: ['A'] },
        { title: 'Due today', lines: ['B', 'C'] },
      ],
    }),
    { title: 'Your morning brief', body: '1 due today · 2 due today' },
  );
});

test('empty string lines are still counted', () => {
  assert.deepEqual(
    briefPushText({
      headline: 'Blank',
      sections: [{ title: 'Finished since yesterday', lines: ['', ''] }],
    }),
    { title: 'Your morning brief', body: '2 finished' },
  );
});

test('quotes, emoji and non-English lines are counted as one each', () => {
  assert.deepEqual(
    briefPushText({
      headline: 'Unicode',
      sections: [
        {
          title: 'Overdue',
          lines: ['He said "hello"', 'Café ☕', '日本語のタスク'],
        },
      ],
    }),
    { title: 'Your morning brief', body: '3 overdue' },
  );
});

test('a large section count is reported without truncation', () => {
  const lines = Array.from({ length: 1000 }, (_, i) => `Line ${i + 1}`);
  assert.deepEqual(
    briefPushText({
      headline: 'Many',
      sections: [{ title: 'Needs your yes', lines }],
    }),
    { title: 'Your morning brief', body: '1000 need your yes' },
  );
});

test('the same call twice gives the same answer', () => {
  const b = {
    headline: 'Stable',
    sections: [{ title: 'Due today', lines: ['A', 'B'] }],
  };
  assert.deepEqual(briefPushText(b), briefPushText(b));
});

test('unknown sections with empty lines do not add more', () => {
  assert.deepEqual(
    briefPushText({
      headline: 'Empty other',
      sections: [
        { title: 'Unknown', lines: [] },
        { title: 'Overdue', lines: ['A'] },
      ],
    }),
    { title: 'Your morning brief', body: '1 overdue' },
  );
});
