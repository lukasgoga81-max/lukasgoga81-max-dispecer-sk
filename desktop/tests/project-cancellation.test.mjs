// Regresie: zrušenie stavby počas rozbehnutých a naplánovaných jázd.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function fixture(type = 'rd', city = 'PO') {
  // Opakovateľná simulácia aj pri náhodnom generovaní trhu.
  let seed = 123456789;
  const math = Object.create(Math);
  math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const ctx = { window: {}, console, Intl, Math: math, Date, JSON, Float64Array, Int32Array, Uint8Array, Infinity };
  vm.createContext(ctx);
  for (const file of ['geo.js', 'data.js', 'engine.js']) vm.runInContext(readFileSync(new URL('../app/game/js/' + file, import.meta.url), 'utf8'), ctx);
  const E = ctx.window.ENGINE, D = ctx.window.DATA;
  const S = E.newState({ id: 'test' }, { name: 'Test', hq: 'PO', ico: '12345678' }, D.START_PACKS[2], 'normalna', 'free');
  const p = E.buildProject(type, city);
  p.status = 'active';
  S.projects.push(p);
  p.phases[0].done = p.phases[0].qty;
  const v = S.vehicles.find(v => v.cat === 'tipper'), d = E.P(v.drv);
  return { E, S, p, v, d };
}
function finishJourney(E, S) {
  for (let i = 0; i < 1200 && S.jobs.length; i++) E.step();
  assert.equal(S.jobs.length, 0, 'jazda skončila');
}
test('zrušenie stavby odstráni sklápač čakajúci na nasadenie', () => {
  const { E, S, p, v, d } = fixture();
  assert.equal(E.relocate(v.id, d.id, 'KE'), '');
  assert.equal(E.ownHaul(p.id, 1, [{ vid: v.id, did: d.id }]), '');
  assert.ok(E.pendOf(v.id));
  assert.equal(E.cancelProject(p.id), '');
  assert.equal(S.pend.length, 0);
  finishJourney(E, S);
  assert.equal(v.status, 'idle');
  assert.equal(d.busy, null);
  assert.equal(p.status, 'failed');
});
test('starý uložený postup s čakajúcou jazdou na zrušenú stavbu nespôsobí pád', () => {
  const { E, S, p, v, d } = fixture();
  assert.equal(E.relocate(v.id, d.id, 'KE'), '');
  assert.equal(E.ownHaul(p.id, 1, [{ vid: v.id, did: d.id }]), '');
  const oldQueue = Array.from(S.pend);
  assert.equal(E.cancelProject(p.id), '');
  S.pend = oldQueue;
  finishJourney(E, S);
  assert.equal(S.pend.length, 0);
  assert.equal(v.status, 'idle');
  assert.equal(d.busy, null);
});
test('zrušenie stavby počas presunu nechá sklápač aj vodiča voľných po dojazde', () => {
  const { E, S, p, v, d } = fixture('rd', 'KE');
  assert.equal(E.ownHaul(p.id, 1, [{ vid: v.id, did: d.id }]), '');
  assert.equal(v.status, 'job');
  assert.equal(E.cancelProject(p.id), '');
  finishJourney(E, S);
  assert.equal(v.status, 'idle');
  assert.equal(v.proj, null);
  assert.equal(v.siteId, null);
  assert.equal(d.busy, null);
});
test('zrušenie stavby uvoľní aj rezervovanú jazdu s materiálom', () => {
  const { E, S, p, v, d } = fixture('plocha');
  const ph = p.phases[2];
  // Plocha je klientsky projekt, pri ukončení musí mať zmluvnú cenu.
  p.price = 10000;
  assert.equal(E.relocate(v.id, d.id, 'KE'), '');
  assert.equal(E.materialRun(p.id, 2, v.id, d.id), '');
  assert.equal(ph.queued, 1);
  assert.equal(E.cancelProject(p.id), '');
  assert.equal(ph.queued, 0);
  assert.equal(S.pend.length, 0);
  assert.notEqual(E.materialRun(p.id, 2, v.id, d.id), '');
  finishJourney(E, S);
  assert.equal(ph.done, 0);
  assert.equal(v.status, 'idle');
});
test('dokončenie už rozbehnutého dovozu nezmení zrušenú stavbu na dokončenú', () => {
  const { E, S, p, v, d } = fixture('plocha');
  const ph = p.phases[2];
  p.price = 10000;
  ph.from = 'KE';
  ph.w = 10;
  ph.qty = 1;
  assert.equal(E.materialRun(p.id, 2, v.id, d.id), '');
  assert.equal(ph.transit, 1);
  assert.equal(E.cancelProject(p.id), '');
  finishJourney(E, S);
  assert.equal(ph.transit, 0);
  assert.equal(ph.done, 0);
  assert.equal(p.status, 'failed');
});
