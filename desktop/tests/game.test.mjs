// Kontrola hry: súbory sú na mieste, verzia je doplnená, skripty sú platné a nič sa nesťahuje z internetu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = new URL('../app/game/', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');

test('hra má všetky súbory', () => {
  for (const f of ['index.html', 'fonts.css', 'css/app.css', 'js/geo.js', 'js/data.js', 'js/engine.js', 'js/map.js', 'js/ui.js']) assert.ok(existsSync(new URL(f, root)), f);
});

test('verzia je doplnená', () => {
  assert.ok(!read('js/ui.js').includes('__VERSION__'));
});

test('skripty sú platný JavaScript', () => {
  for (const f of readdirSync(new URL('js/', root)).filter(n => n.endsWith('.js'))) execFileSync(process.execPath, ['--check', fileURLToPath(new URL('js/' + f, root))]);
});

test('index.html nenačítava nič z internetu', () => {
  const html = read('index.html').replace(/<meta name="claude:search"[^>]*>/, '');
  assert.ok(!/(src|href)="https?:/.test(html));
});

test('simulácia: založenie firmy, preprava a stavba', () => {
  const ctx = { window: {}, console, Intl, Math, Date, JSON, Float64Array, Int32Array, Uint8Array, Infinity };
  vm.createContext(ctx);
  for (const f of ['geo.js', 'data.js', 'engine.js']) vm.runInContext(read('js/' + f), ctx);
  const E = ctx.window.ENGINE, D = ctx.window.DATA;
  const S = E.newState({ id: 'u1' }, { name: 'Test s.r.o.', hq: 'ZA', ico: '12345678' }, D.START_PACKS[1]);
  assert.equal(S.vehicles.length, 2);
  assert.ok(E.km('BA', 'KE') > 350 && E.km('BA', 'KE') < 450, 'BA–KE po cestách');
  const tr = S.vehicles.find(v => v.cat === 'tractor');
  let o = null;
  for (let i = 0; i < 3000 && !o; i++) { o = S.market.orders.find(x => !E.orderFit(tr, x)); if (!o) E.step(); }
  assert.ok(o, 'nájde sa zákazka pre ťahač');
  assert.equal(E.acceptOrder(o.id, tr.id, tr.drv), '');
  for (let i = 0; i < 4000 && S.jobs.length; i++) E.step();
  assert.equal(S.jobs.length, 0);
  assert.equal(S.stats.done, 1);
});
