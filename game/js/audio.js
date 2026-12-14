/* Dispečer SK – zvuk a hudba. Všetko sa syntetizuje cez WebAudio priamo v hre (žiadne nahrávky). */
(function () {
'use strict';
const KEY = 'dsk-audio';
const DEF = { on: true, master: .8, music: .4, sfx: .75, click: true };
let cfg = Object.assign({}, DEF);
try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* */ }
let ctx = null, master, musicBus, sfxBus, ambBus, noiseBuf = null, comp;
function save() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* */ } }
function ensure() {
  if (ctx) return ctx;
  const C = window.AudioContext || window.webkitAudioContext; if (!C) return null;
  try { ctx = new C(); } catch (e) { return null; }
  comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3; comp.connect(ctx.destination);
  master = ctx.createGain(); master.connect(comp);
  musicBus = ctx.createGain(); musicBus.connect(master);
  sfxBus = ctx.createGain(); sfxBus.connect(master);
  ambBus = ctx.createGain(); ambBus.connect(master);
  apply();
  const len = ctx.sampleRate * 2; noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}
function apply() {
  if (!ctx) return; const t = ctx.currentTime;
  master.gain.setTargetAtTime(cfg.on ? cfg.master : 0, t, .05);
  musicBus.gain.setTargetAtTime(cfg.music * .5, t, .3);
  sfxBus.gain.setTargetAtTime(cfg.sfx, t, .05);
  ambBus.gain.setTargetAtTime(cfg.sfx * .6, t, .2);
}
const ready = () => ctx && ctx.state === 'running' && cfg.on;

// ---------- základné stavebné kamene ----------
function tone(f, dur, o = {}) {
  const t = (o.when || ctx.currentTime), g = ctx.createGain(), osc = ctx.createOscillator();
  osc.type = o.type || 'sine'; osc.frequency.setValueAtTime(f, t); if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur);
  if (o.detune) osc.detune.value = o.detune;
  const v = o.vol ?? .2, a = o.a ?? .005, r = o.r ?? dur;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + r);
  let node = osc; if (o.lp) { const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = o.lp; node.connect(f2); node = f2; }
  node.connect(g); g.connect(o.dest || sfxBus); osc.start(t); osc.stop(t + a + r + .05);
  return osc;
}
function noise(dur, o = {}) {
  const t = (o.when || ctx.currentTime), src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = o.ft || 'lowpass'; f.frequency.setValueAtTime(o.f || 1000, t); if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + dur); f.Q.value = o.q || .7;
  const g = ctx.createGain(), v = o.vol ?? .2, a = o.a ?? .005;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(o.dest || sfxBus); src.start(t, Math.random()); src.stop(t + dur + .05);
}
// ---------- zvukové efekty ----------
const last = {};
const SFX = {
  click() { tone(1500, .035, { to: 1100, vol: .05, type: 'sine' }); },
  info() { const t = ctx.currentTime; tone(880, .25, { vol: .07, when: t }); tone(1318, .35, { vol: .06, when: t + .09 }); },
  ok() { const t = ctx.currentTime; [659, 830, 988].forEach((f, i) => tone(f, .3, { vol: .07, when: t + i * .07 })); },
  warn() { const t = ctx.currentTime; tone(587, .2, { vol: .08, type: 'triangle', when: t }); tone(466, .3, { vol: .08, type: 'triangle', when: t + .16 }); },
  bad() { const t = ctx.currentTime; tone(233, .35, { vol: .1, type: 'square', lp: 900, when: t }); tone(185, .45, { vol: .1, type: 'square', lp: 700, when: t + .2 }); },
  coin() { const t = ctx.currentTime; noise(.05, { ft: 'highpass', f: 5000, vol: .06, when: t }); tone(1567, .12, { vol: .08, type: 'triangle', when: t + .02 }); tone(2093, .45, { vol: .07, type: 'triangle', when: t + .09 }); tone(3136, .3, { vol: .02, when: t + .09 }); },
  crash() { const t = ctx.currentTime; noise(.7, { f: 1800, to: 200, vol: .35, when: t }); tone(70, .6, { to: 35, vol: .35, when: t }); noise(.5, { ft: 'bandpass', f: 4500, q: 2, vol: .12, when: t + .05 }); },
  engine() { const t = ctx.currentTime; const o = tone(38, 1.8, { to: 62, type: 'sawtooth', vol: .12, lp: 260, a: .15, r: 1.6, when: t }); void o; noise(1.6, { f: 220, vol: .08, a: .2, when: t }); tone(76, 1.6, { to: 120, type: 'square', vol: .025, lp: 400, a: .2, when: t + .1 }); },
  horn() { const t = ctx.currentTime; tone(392, .45, { type: 'square', vol: .05, lp: 1400, a: .02, when: t }); tone(466, .45, { type: 'square', vol: .05, lp: 1400, a: .02, when: t }); },
  achievement() { const t = ctx.currentTime; [523, 659, 784, 1047].forEach((f, i) => { tone(f, .5, { vol: .08, when: t + i * .09 }); tone(f * 2, .3, { vol: .02, when: t + i * .09 }); }); },
  levelup() { const t = ctx.currentTime; [[523, 659, 784], [587, 740, 880], [659, 830, 988], [784, 988, 1175]].forEach((ch, i) => ch.forEach(f => tone(f, i === 3 ? 1.2 : .35, { type: 'sawtooth', vol: .035, lp: 2200, a: .02, when: t + i * .18 }))); },
  beep() { const t = ctx.currentTime; tone(1050, .18, { type: 'square', vol: .025, lp: 2500, when: t }); },
  hydraulic() { noise(1.2, { ft: 'bandpass', f: 300, to: 900, q: 3, vol: .06, a: .2 }); tone(90, 1.2, { to: 130, type: 'sawtooth', vol: .03, lp: 300, a: .2 }); },
  dig() { const t = ctx.currentTime; noise(.35, { f: 260, vol: .12, when: t }); tone(65, .3, { to: 45, vol: .12, when: t }); noise(.6, { ft: 'bandpass', f: 1400, q: .8, vol: .025, when: t + .15 }); },
  dump() { noise(1.4, { f: 600, to: 180, vol: .12, a: .1 }); }
};
function play(k, gap = 0) {
  if (!ready() || !SFX[k]) return;
  const now = performance.now(); if (gap && last[k] && now - last[k] < gap) return; last[k] = now;
  try { SFX[k](); } catch (e) { /* */ }
}

// ---------- generatívna hudba ----------
const N = n => 440 * Math.pow(2, (n - 69) / 12);
const PROGS = [
  [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], // Am F C G
  [[50, 53, 57], [57, 60, 64], [53, 57, 60], [52, 56, 59]], // Dm Am F E
  [[48, 52, 55], [55, 59, 62], [57, 60, 64], [53, 57, 60]], // C G Am F
  [[53, 57, 60], [55, 59, 62], [52, 55, 59], [57, 60, 64]]  // F G Em Am
];
const M = { on: false, mode: 'menu', timer: 0, next: 0, step: 0, prog: 0, bpm: 76, delay: null, fb: null };
function musicNodes() {
  if (M.delay) return;
  M.delay = ctx.createDelay(1.5); M.delay.delayTime.value = 60 / M.bpm * .75;
  M.fb = ctx.createGain(); M.fb.gain.value = .32; const wet = ctx.createGain(); wet.gain.value = .35;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
  M.delay.connect(lp); lp.connect(M.fb); M.fb.connect(M.delay); lp.connect(wet); wet.connect(musicBus);
}
function pad(ch, t, dur) {
  for (const n of ch) for (const det of [-7, 6]) {
    const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.value = N(n); o.detune.value = det;
    f.type = 'lowpass'; f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(900, t + dur / 2); f.frequency.linearRampToValueAtTime(500, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(.018, t + 1.4); g.gain.setValueAtTime(.018, t + dur - 1.2); g.gain.linearRampToValueAtTime(0.0001, t + dur + .8);
    o.connect(f); f.connect(g); g.connect(musicBus); o.start(t); o.stop(t + dur + 1);
  }
}
function pluck(n, t, v = .05) {
  const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
  o.type = 'triangle'; o.frequency.value = N(n); f.type = 'lowpass'; f.frequency.setValueAtTime(3000, t); f.frequency.exponentialRampToValueAtTime(600, t + .6);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + .008); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
  o.connect(f); f.connect(g); g.connect(musicBus); g.connect(M.delay); o.start(t); o.stop(t + 1.2);
}
function bass(n, t, dur) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = N(n - 24);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(.09, t + .03); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(musicBus); o.start(t); o.stop(t + dur + .05);
}
function hat(t, v) { const s = ctx.createBufferSource(); s.buffer = noiseBuf; const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000; const g = ctx.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + .05); s.connect(f); f.connect(g); g.connect(musicBus); s.start(t, Math.random()); s.stop(t + .06); }
function kick(t) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(42, t + .18); g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(0.0001, t + .3); o.connect(g); g.connect(musicBus); o.start(t); o.stop(t + .32); }
function schedule() {
  const spb = 60 / M.bpm, eighth = spb / 2;
  while (M.next < ctx.currentTime + 1.2) {
    const s = M.step, bar = Math.floor(s / 8), chordI = Math.floor(bar / 2) % 4, inBar = s % 8, t = M.next;
    if (s % 64 === 0 && s) M.prog = (M.prog + 1 + Math.floor(Math.random() * 2)) % PROGS.length;
    const ch = PROGS[M.prog][chordI];
    if (s % 16 === 0) { pad(ch, t, spb * 8); bass(ch[0], t, spb * 3.5); }
    if (s % 16 === 8) bass(ch[0] + (Math.random() < .5 ? 7 : 0), t, spb * 3);
    const busy = M.mode === 'game' ? .32 : .22;
    if (Math.random() < busy && inBar !== 0) { const scale = [ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[0] + 24, ch[2] + 7 + 12]; pluck(scale[Math.floor(Math.random() * scale.length)], t, .035 + Math.random() * .02); }
    if (M.mode === 'game' && bar % 8 >= 2) { if (inBar % 2 === 1) hat(t, .012); if (inBar === 0 || inBar === 4) kick(t); }
    M.step++; M.next += eighth;
  }
}
function musicStart(mode) {
  if (mode) M.mode = mode;
  if (!ctx || M.on || !cfg.on || cfg.music <= 0) return;
  musicNodes(); M.on = true; M.next = ctx.currentTime + .2; M.step = 0; M.prog = Math.floor(Math.random() * PROGS.length);
  M.timer = setInterval(() => { if (ctx.state === 'running') schedule(); }, 250);
}
function musicStop() { M.on = false; clearInterval(M.timer); }

// ---------- ambient (stavenisko, areál) ----------
const AMB = {};
function ambient(name, level) {
  if (!ctx) return;
  let a = AMB[name];
  if (!a && level > 0) {
    const g = ctx.createGain(); g.gain.value = 0; g.connect(ambBus);
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = name === 'site' ? 180 : 500; s.connect(f); f.connect(g); s.start();
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = name === 'site' ? 44 : 60; const of = ctx.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 160; const og = ctx.createGain(); og.gain.value = name === 'site' ? .35 : .1; o.connect(of); of.connect(og); og.connect(g); o.start();
    const lfo = ctx.createOscillator(); lfo.frequency.value = .3; const lg = ctx.createGain(); lg.gain.value = 6; lfo.connect(lg); lg.connect(o.frequency); lfo.start();
    a = AMB[name] = { g, nodes: [s, o, lfo] };
  }
  if (a) a.g.gain.setTargetAtTime(Math.max(0, level) * (name === 'site' ? .22 : .08), ctx.currentTime, .4);
}
function ambientStop(name) { const a = AMB[name]; if (!a) return; a.g.gain.setTargetAtTime(0, ctx.currentTime, .3); setTimeout(() => { a.nodes.forEach(n => { try { n.stop(); } catch (e) { /* */ } }); a.g.disconnect(); }, 1500); delete AMB[name]; }

// odomknutie zvuku po prvej interakcii (pravidlá prehliadačov)
function unlock() { const c = ensure(); if (!c) return; if (c.state !== 'running') c.resume(); musicStart(); }
['pointerdown', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, unlock, { capture: true, passive: true }));
document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend(); else if (cfg.on) ctx.resume(); });

window.AUDIO = {
  play, ambient, ambientStop,
  cfg: () => Object.assign({}, cfg),
  set(p) { Object.assign(cfg, p); save(); apply(); if (cfg.on && cfg.music > 0) { if (ctx) musicStart(); } else musicStop(); },
  mode(m) { M.mode = m; },
  supported: () => !!(window.AudioContext || window.webkitAudioContext)
};
})();
