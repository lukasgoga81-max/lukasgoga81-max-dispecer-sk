// Základná kontrola: hra sa skopírovala, má verziu a jej skript je syntakticky v poriadku.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const html = readFileSync(new URL('../app/game/index.html', import.meta.url), 'utf8');

test('hra má doplnenú verziu', () => {
  assert.ok(!html.includes('__VERSION__'));
});

test('hra nesťahuje nič z internetu', () => {
  assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(html.replace(/<meta name="claude:search"[^>]*>/, '')));
  assert.ok(existsSync(new URL('../app/game/fonts.css', import.meta.url)));
});

test('skript hry je platný JavaScript', () => {
  const m = html.match(/<script>([\s\S]*?)<\/script>/g);
  assert.ok(m && m.length >= 1);
  const dir = mkdtempSync(join(tmpdir(), 'dsk-'));
  m.forEach((s, i) => {
    const f = join(dir, `s${i}.js`);
    writeFileSync(f, s.replace(/^<script>|<\/script>$/g, ''));
    execFileSync(process.execPath, ['--check', f]);
  });
});
