// Zostaví podpísaný balík aktualizácie hry (.dsk) a latest.json.
// Použitie: node tools/build-update.mjs <verzia> <výstupný priečinok>
// Kľúč: premenná prostredia UPDATE_SIGNING_KEY (PEM, ECDSA P-256) alebo súbor v UPDATE_SIGNING_KEY_FILE.
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { join, relative, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, sign, createPrivateKey } from 'node:crypto';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const version = (process.argv[2] || '').replace(/^v/, '');
const out = process.argv[3] || join(root, 'dist-update');
if (!/^\d+\.\d+\.\d+$/.test(version)) { console.error('Zadaj verziu, napr. 0.4.0'); process.exit(1); }
const minShell = readFileSync(join(root, 'SHELL_VERSION'), 'utf8').trim();
const pem = process.env.UPDATE_SIGNING_KEY || (process.env.UPDATE_SIGNING_KEY_FILE && readFileSync(process.env.UPDATE_SIGNING_KEY_FILE, 'utf8'));
if (!pem) { console.error('Chýba UPDATE_SIGNING_KEY'); process.exit(1); }

const gameDir = join(root, 'game');
const files = {};
(function walk(d) {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else {
      const rel = relative(gameDir, p).split(sep).join('/');
      let buf = readFileSync(p);
      if (rel === 'js/ui.js') buf = Buffer.from(buf.toString('utf8').replace('__VERSION__', version));
      files[rel] = buf.toString('base64');
    }
  }
})(gameDir);
files['version.json'] = Buffer.from(JSON.stringify({ version, minShell })).toString('base64');

const ctx = { window: {} }; vm.createContext(ctx);
vm.runInContext(readFileSync(join(gameDir, 'js', 'changelog.js'), 'utf8'), ctx);
const entry = ctx.window.CHANGELOG?.[0];
if (entry?.v !== version || !Array.isArray(entry.items) || !entry.items.length ||
    entry.items.some(note => typeof note !== 'string' || !note.trim())) {
  throw new Error('Doplň najnovší záznam pre v' + version + ' do game/js/changelog.js.');
}
const notes = entry.items;

const payload = Buffer.from(JSON.stringify({ notes, files }));
const sha256 = createHash('sha256').update(payload).digest('hex');
const msg = `dsk-update-1\n${version}\n${minShell}\n${sha256}`;
const sig = sign('sha256', Buffer.from(msg), createPrivateKey(pem)).toString('base64');
const header = { format: 'dsk-update-1', version, minShell, sha256, size: payload.length, sig };
// Nový kľúč (rotácia): ak je k dispozícii UPDATE_SIGNING_KEY_2, balík dostane aj druhý podpis pre nové verzie programu.
const pem2 = process.env.UPDATE_SIGNING_KEY_2 || (process.env.UPDATE_SIGNING_KEY_2_FILE && readFileSync(process.env.UPDATE_SIGNING_KEY_2_FILE, 'utf8'));
if (pem2) header.sig2 = sign('sha256', Buffer.from(msg), createPrivateKey(pem2)).toString('base64');
mkdirSync(out, { recursive: true });
const file = `Dispecer-SK-aktualizacia-${version}.dsk`;
writeFileSync(join(out, file), Buffer.concat([Buffer.from(JSON.stringify(header) + '\n'), payload]));
writeFileSync(join(out, 'latest.json'), JSON.stringify({
  version, minShell, date: new Date().toISOString().slice(0, 10), notes, file,
  installer: `Dispecer-SK-${version}-Setup.exe`, apk: `Dispecer-SK-${version}.apk`
}, null, 2));
console.log(`Balík ${file}: ${Object.keys(files).length} súborov, ${(payload.length / 1024).toFixed(0)} kB, program min. ${minShell}`);
