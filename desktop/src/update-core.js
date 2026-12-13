'use strict';
// Overenie balíka aktualizácie (bez závislosti na Electrone – testuje sa samostatne).
const crypto = require('node:crypto');
function cmpVer(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}
function parsePackage(buf, pubkey) {
  const nl = buf.indexOf(10);
  if (nl < 0 || nl > 4096) throw new Error('Súbor nie je aktualizácia Dispečer SK.');
  let h;
  try { h = JSON.parse(buf.subarray(0, nl).toString('utf8')); } catch (e) { throw new Error('Súbor nie je aktualizácia Dispečer SK.'); }
  if (h.format !== 'dsk-update-1') throw new Error('Nepodporovaný formát aktualizácie.');
  const payload = buf.subarray(nl + 1);
  if (payload.length !== h.size) throw new Error('Súbor aktualizácie je neúplný.');
  const sha = crypto.createHash('sha256').update(payload).digest('hex');
  if (sha !== h.sha256) throw new Error('Kontrolný súčet nesedí – súbor je poškodený.');
  const msg = `dsk-update-1\n${h.version}\n${h.minShell}\n${h.sha256}`;
  if (!crypto.verify('sha256', Buffer.from(msg), pubkey, Buffer.from(h.sig, 'base64'))) throw new Error('Podpis aktualizácie je neplatný. Inštalácia bola zastavená.');
  return { header: h, payload: JSON.parse(payload.toString('utf8')) };
}
module.exports = { cmpVer, parsePackage };
