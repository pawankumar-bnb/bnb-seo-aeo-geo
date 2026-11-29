#!/usr/bin/env node
// Safe editor for data.js.
//
// Earlier edits used regex surgery on the file text; twice that silently ate
// neighbouring rows or dropped a comma and shipped a file that would not parse.
// This loads the array, applies a patch, validates, and re-serialises the whole
// file — so a bad edit fails here instead of in a commit.
//
//   node update.mjs patch.json      apply {ref: {field: value}} plus optional _add[]
//   node update.mjs --verify        parse and validate only

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FILE = join(here, 'data.js');

const STATUSES = ['fail', 'warn', 'pass', 'unknown'];
const SEVERITIES = ['Critical', 'High', 'Medium', 'Low', ''];
const FIELDS = ['section', 'group', 'ref', 'src', 'status', 'severity', 'title', 'why', 'evidence', 'fix'];

function load() {
  const src = readFileSync(FILE, 'utf8');
  const g = {};
  new Function('g', src.replace('const SNAGS', 'g.SNAGS'))(g);
  const rows = g.SNAGS;
  if (!Array.isArray(rows)) throw new Error('SNAGS is not an array');
  const holes = [...Array(rows.length).keys()].filter((i) => !(i in rows));
  if (holes.length) throw new Error(`sparse array — holes at ${holes.join(',')}`);
  return rows;
}

function validate(rows) {
  const seen = new Set();
  for (const [i, r] of rows.entries()) {
    for (const f of FIELDS) {
      if (r[f] === undefined) throw new Error(`row ${i} (${r.ref ?? '?'}) missing "${f}"`);
    }
    if (!['seo', 'aeo'].includes(r.section)) throw new Error(`row ${i}: bad section "${r.section}"`);
    if (!STATUSES.includes(r.status)) throw new Error(`row ${i} (${r.ref}): bad status "${r.status}"`);
    if (!SEVERITIES.includes(r.severity)) throw new Error(`row ${i} (${r.ref}): bad severity "${r.severity}"`);
    if (seen.has(r.ref)) throw new Error(`duplicate ref "${r.ref}"`);
    seen.add(r.ref);
  }
  return rows;
}

const serialise = (rows) =>
  `/* ═══════════════════════════════════════════════════════════════════════════
   SNAGS — the single source of truth for this page.

   Edit through \`node update.mjs patch.json\`, not by hand and not with regex:
   the updater validates every row and rewrites the whole file, so a malformed
   change fails before it can reach a commit.

     section  'seo' | 'aeo'          status   'fail' | 'warn' | 'pass' | 'unknown'
     group    sub-heading            severity 'Critical' | 'High' | 'Medium' | 'Low' | ''
     ref      code in the left rail  title    what to fix, in plain words
     src      where it came from     why / evidence / fix
   ═════════════════════════════════════════════════════════════════════════ */
const SNAGS = [
${rows.map((r) => `{${FIELDS.map((f) => `${f}:${JSON.stringify(r[f])}`).join(', ')}},`).join('\n\n')}
];
`;

const arg = process.argv[2];
const rows = validate(load());

if (arg === '--verify' || !arg) {
  const n = (f, v) => rows.filter((x) => x[f] === v).length;
  console.log(`ok — ${rows.length} rows (seo ${n('section', 'seo')}, aeo ${n('section', 'aeo')})`);
  console.log(`   fail ${n('status', 'fail')} · warn ${n('status', 'warn')} · pass ${n('status', 'pass')} · unknown ${n('status', 'unknown')}`);
  console.log(`   critical ${n('severity', 'Critical')} · high ${n('severity', 'High')}`);
  process.exit(0);
}

const patch = JSON.parse(readFileSync(arg, 'utf8'));
const added = patch._add ?? [];
delete patch._add;

for (const [ref, fields] of Object.entries(patch)) {
  const row = rows.find((r) => r.ref === ref);
  if (!row) throw new Error(`patch targets unknown ref "${ref}"`);
  for (const [k, v] of Object.entries(fields)) {
    if (!FIELDS.includes(k)) throw new Error(`patch sets unknown field "${k}" on ${ref}`);
    row[k] = v;
  }
}
rows.push(...added);

validate(rows);
writeFileSync(FILE, serialise(rows));
console.log(`patched ${Object.keys(patch).length} row(s), added ${added.length} — ${rows.length} total`);
