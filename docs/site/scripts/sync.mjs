// Before the build: copy the named repository reference files (../*.md) into the
// Reference section, and the app's fonts into public/fonts. Both are made fresh
// on every build and are not committed (.gitignore).
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, copyFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(site, '..');
const fontsFrom = join(site, '..', '..', 'apps', 'web', 'public', 'fonts');

const ref = join(site, 'src', 'content', 'docs', 'reference');
rmSync(ref, { recursive: true, force: true });
mkdirSync(ref, { recursive: true });

// A new reference page needs a line here, and so a review.
const published = [
  'CHAT.md',
  'DEVELOPING.md',
  'ENGINES.md',
  'GATEWAY.md',
  'PACKS.md',
  'SECURITY.md',
  'THIRD-PARTY.md',
];

let order = 0;
for (const name of published) {
  if (!existsSync(join(docs, name))) throw new Error('reference file not found at docs/' + name);
  const text = readFileSync(join(docs, name), 'utf8');
  const lines = text.split(/\r?\n/);
  const h1 = lines.findIndex((l) => l.startsWith('# '));
  const title = h1 >= 0 ? lines[h1].slice(2).trim() : name.replace(/\.md$/, '');
  const body = h1 >= 0 ? lines.slice(h1 + 1).join('\n') : text;
  const slug = name.replace(/\.md$/, '').toLowerCase();
  const front = [
    '---',
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify('From docs/' + name + ' in the repository.')}`,
    `sidebar: { order: ${++order} }`,
    '---',
    '',
    `> This page is copied from \`docs/${name}\` in the repository on every build.`,
    '',
    '',
  ].join('\n');
  writeFileSync(join(ref, slug + '.md'), front + body.replace(/^\s+/, '') + '\n');
}

const fontsTo = join(site, 'public', 'fonts');
mkdirSync(fontsTo, { recursive: true });
if (!existsSync(fontsFrom)) throw new Error('fonts not found at ' + fontsFrom);
for (const f of readdirSync(fontsFrom)) copyFileSync(join(fontsFrom, f), join(fontsTo, f));

console.log(`sync: ${order} reference pages, fonts copied`);
