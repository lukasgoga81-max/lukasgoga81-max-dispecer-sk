// Balík aktualizácie: zostavenie, overenie podpisu a odmietnutie upraveného balíka.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { parsePackage, cmpVer } = require('../src/update-core.js');
const repo = fileURLToPath(new URL('../../', import.meta.url));

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const priv = privateKey.export({ type: 'pkcs8', format: 'pem' }), pub = publicKey.export({ type: 'spki', format: 'pem' });
const out = mkdtempSync(join(tmpdir(), 'dsk-upd-'));
import vm from 'node:vm';
const ctx={window:{}};
vm.runInNewContext(readFileSync(join(repo,'game/js/changelog.js'),'utf8'),ctx);
const version=ctx.window.CHANGELOG[0].v;
test('vydanie bez záznamu sa zastaví',()=>{
  assert.throws(()=>execFileSync(process.execPath,[join(repo,'tools/build-update.mjs'),'999.999.999',out],
    {stdio:'pipe',env:{...process.env,UPDATE_SIGNING_KEY:priv}}),/Doplň najnovší záznam/);
});
execFileSync(process.execPath, [join(repo, 'tools', 'build-update.mjs'), version, out], { env: { ...process.env, UPDATE_SIGNING_KEY: priv } });
const buf = readFileSync(join(out, `Dispecer-SK-aktualizacia-${version}.dsk`));

test('podpísaný balík sa overí', () => {
  const { header, payload } = parsePackage(buf, pub);
  assert.equal(header.version, version);
  assert.ok(payload.files['index.html']);
  assert.ok(!Buffer.from(payload.files['js/ui.js'], 'base64').toString().includes('__VERSION__'));
  const latest = JSON.parse(readFileSync(join(out, 'latest.json'), 'utf8'));
  assert.deepEqual(latest.notes,Array.from(ctx.window.CHANGELOG[0].items));
  assert.equal(latest.file, `Dispecer-SK-aktualizacia-${version}.dsk`);
});
test('upravený balík sa odmietne', () => {
  const bad = Buffer.from(buf); bad[bad.length - 5] ^= 1;
  assert.throws(() => parsePackage(bad, pub), /súčet|Podpis/);
});
test('cudzí kľúč sa odmietne', () => {
  const other = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ type: 'spki', format: 'pem' });
  assert.throws(() => parsePackage(buf, other), /Podpis/);
});
test('verejný kľúč v programe zodpovedá formátu', () => {
  assert.match(readFileSync(new URL('../src/update-key.pem', import.meta.url), 'utf8'), /BEGIN PUBLIC KEY/);
  assert.equal(cmpVer('0.10.0', '0.9.9'), 1);
});
