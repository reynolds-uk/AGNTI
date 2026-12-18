import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const plistPath = join(root, 'deploy', 'record', 'agnti-backup.plist.example');
const docsPath = join(root, 'docs', 'site', 'src', 'content', 'docs', 'run', 'nightly-backup.md');

test('backup plist example exists and has its keys', () => {
  const plist = readFileSync(plistPath, 'utf8');
  assert.match(plist, /<key>Label<\/key>/);
  assert.ok(plist.includes('ai.agnti.backup'));
  assert.ok(plist.includes('backup-cli.ts'));
  assert.ok(plist.includes('StartCalendarInterval'));
});

test('every user path in the plist uses the example home', () => {
  const plist = readFileSync(plistPath, 'utf8');
  const paths = plist.match(/\/Users\/[^\s<]*/g) ?? [];
  assert.ok(paths.length > 0);
  for (const path of paths) {
    assert.ok(path.startsWith('/Users/example/'), `unexpected path: ${path}`);
  }
});

test('nightly backup docs name the plist example', () => {
  const docs = readFileSync(docsPath, 'utf8');
  assert.ok(docs.includes('agnti-backup.plist.example'));
});
