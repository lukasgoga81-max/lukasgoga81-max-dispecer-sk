// Skopíruje spoločnú hru z ../game do app/game, doplní verziu a zapíše nastavenie programu (src/config.json).
// Premenné: APP_VERSION (verzia hry), DSK_CHANNEL (github | steam), STEAM_APP_ID.
import { cpSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(root, '..');
const src = join(repo, 'game');
const dst = join(root, 'app', 'game');
const version = process.env.APP_VERSION || JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const shell = readFileSync(join(repo, 'SHELL_VERSION'), 'utf8').trim();
const channel = process.env.DSK_CHANNEL || 'github';

rmSync(dst, { recursive: true, force: true });
cpSync(src, dst, { recursive: true });
const ui = join(dst, 'js', 'ui.js');
writeFileSync(ui, readFileSync(ui, 'utf8').replace('__VERSION__', version));
writeFileSync(join(dst, 'version.json'), JSON.stringify({ version, minShell: shell }));
writeFileSync(join(root, 'src', 'config.json'), JSON.stringify({ shell, channel, updateRepo: 'lukasgoga81-max/dispecer-sk-aktualizacie', steamAppId: +(process.env.STEAM_APP_ID || 0) }, null, 2));
console.log(`Hra ${version} skopírovaná, program ${shell}, kanál ${channel}`);
