// After the build: every page also as Markdown at the same path with .md,
// plus /llms.txt (an index for agents) and /llms-full.txt (every page in one file).
// No package: Node's built-in modules only.
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(site, 'src', 'content', 'docs');
const dist = join(site, 'dist');
const base = 'https://docs.agnti.ai';
const sections = ['', 'start', 'use', 'run', 'build', 'reference'];
const names = { '': 'AGNTI docs', start: 'Start here', use: 'Use AGNTI', run: 'Run AGNTI', build: 'Build on AGNTI', reference: 'Reference' };

if (!existsSync(dist)) throw new Error('dist/ not found: run astro build first');

const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : /\.mdx?$/.test(n) ? [p] : [];
});

const pages = walk(src).map((file) => {
  const text = readFileSync(file, 'utf8');
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const front = m ? m[1] : '';
  const body = (m ? m[2] : text).trim();
  const field = (k) => {
    const f = front.match(new RegExp('^' + k + ':\\s*(.*)$', 'm'));
    if (!f) return '';
    const v = f[1].trim();
    try { return v.startsWith('"') ? JSON.parse(v) : v.replace(/^'|'$/g, ''); } catch { return v; }
  };
  const orderMatch = front.match(/order:\s*(\d+)/);
  const rel = relative(src, file).split(sep).join('/').replace(/\.mdx?$/, '');
  const slug = rel.replace(/(^|\/)index$/, '');
  return {
    slug,
    section: slug.includes('/') ? slug.split('/')[0] : '',
    title: field('title') || slug,
    description: field('description'),
    order: orderMatch ? Number(orderMatch[1]) : 999,
    body,
  };
}).sort((a, b) => sections.indexOf(a.section) - sections.indexOf(b.section) || a.order - b.order || a.title.localeCompare(b.title));

const mdPath = (p) => '/' + (p.slug === '' ? 'index' : p.slug) + '.md';
const asMarkdown = (p) => `# ${p.title}\n\n${p.description ? '> ' + p.description + '\n\n' : ''}${p.body}\n`;

for (const p of pages) {
  const out = join(dist, mdPath(p));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, asMarkdown(p));
}

const index = ['# AGNTI', '', '> The layer you own, over AI you rent. AGNTI is a self-hosted app that keeps your record, sets what agents may do and spend, and checks their work. In development.', ''];
for (const s of sections) {
  const inS = pages.filter((p) => p.section === s);
  if (!inS.length) continue;
  index.push(`## ${names[s]}`, '');
  for (const p of inS) index.push(`- [${p.title}](${base}${mdPath(p)})${p.description ? ': ' + p.description : ''}`);
  index.push('');
}
writeFileSync(join(dist, 'llms.txt'), index.join('\n'));
writeFileSync(join(dist, 'llms-full.txt'), pages.map(asMarkdown).join('\n---\n\n'));

console.log(`llms: ${pages.length} pages as .md, llms.txt and llms-full.txt written`);
