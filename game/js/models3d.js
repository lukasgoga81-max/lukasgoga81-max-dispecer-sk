/* Dispečer SK – 3D modely techniky (low-poly, procedurálne, three.js).
   Modely sú všeobecné – nekopírujú konkrétne značky. Jednotky: metre, predok vozidla smeruje k +x. */
(function () {
'use strict';
let T = null, R = null, OK = null, LP = null;
const CACHE = new Map();

function load() {
  if (T) return Promise.resolve(true);
  if (LP) return LP;
  LP = new Promise(res => {
    if (window.THREE) { T = window.THREE; return res(init()); }
    const s = document.createElement('script'); s.src = 'js/vendor/three.min.js';
    s.onload = () => { T = window.THREE; res(init()); };
    s.onerror = () => { OK = false; res(false); };
    document.head.appendChild(s);
  });
  return LP;
}
function init() {
  if (OK !== null) return OK;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) { OK = false; return false; }
    R = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    R.setPixelRatio(1);
    R.outputColorSpace = T.SRGBColorSpace;
    R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
    R.shadowMap.enabled = true; R.shadowMap.type = T.PCFShadowMap;
    OK = true;
  } catch (e) { OK = false; }
  return OK;
}

// ---------- materiály ----------
const MATS = new Map();
function mat(color, o = {}) {
  const k = color + '|' + (o.r ?? .55) + '|' + (o.m ?? .1) + '|' + (o.e || '');
  let m = MATS.get(k);
  if (!m) { const p = { color: new T.Color(color), roughness: o.r ?? .55, metalness: Math.min(.3, o.m ?? .1) }; if (o.e) { p.emissive = new T.Color(o.e); p.emissiveIntensity = .6; } m = new T.MeshStandardMaterial(p); MATS.set(k, m); }
  return m;
}
const M = {
  tire: () => mat('#1b1d21', { r: .92, m: 0 }),
  rim: () => mat('#c3c8cf', { r: .35, m: .55 }),
  dark: () => mat('#26292e', { r: .7, m: .15 }),
  frame: () => mat('#1f2226', { r: .6, m: .3 }),
  steel: () => mat('#8b9098', { r: .45, m: .5 }),
  glass: () => mat('#1d2a38', { r: .12, m: .55 }),
  head: () => mat('#f3f1e6', { r: .2, m: .1, e: '#fff8d8' }),
  tail: () => mat('#c81e1e', { r: .3, m: .1, e: '#7a0000' }),
  amber: () => mat('#f59e0b', { r: .3, m: .1, e: '#7a4a00' }),
  white: () => mat('#eef0f2', { r: .5, m: .05 }),
  grey: () => mat('#9aa0a8', { r: .55, m: .2 }),
  chrome: () => mat('#d7dbe0', { r: .25, m: .8 })
};
function shade(hex, f) { const c = new T.Color(hex); c.multiplyScalar(f); return '#' + c.getHexString(); }

// ---------- primitívy ----------
const pos = (o, x, y, z) => (o.position.set(x, y, z), o);
const rot = (o, ax, v) => (o.rotation[ax] = v, o);
function mesh(g, m, x = 0, y = 0, z = 0) { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; return o; }
function box(w, h, d, m, x, y, z) { return mesh(new T.BoxGeometry(w, h, d), m, x, y, z); }
function cyl(r1, r2, h, m, x, y, z, seg = 18) { return mesh(new T.CylinderGeometry(r1, r2, h, seg), m, x, y, z); }
// extrúzia bočného profilu (x = dĺžka, y = výška) do šírky w, stred v z = 0
function prof(pts, w, m, bevel = .05) {
  const s = new T.Shape(); pts.forEach((p, i) => i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1]));
  const b = Math.min(bevel, w / 4);
  const g = new T.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, -(w - 2 * b) / 2);
  return mesh(g, m);
}
// tenký panel (okno) v rovine x-y, natočený o uhol a
function panel(len, h, m, x, y, z, a = 0, t = .03) { const o = box(len, h, t, m, x, y, z); o.rotation.z = a; return o; }
function wheel(r, w, x, z, o = {}) {
  const g = new T.Group();
  const tire = cyl(r, r, w, M.tire(), 0, 0, 0, 22); tire.rotation.x = Math.PI / 2; g.add(tire);
  const rim = cyl(r * .56, r * .56, w + .02, o.rim || M.rim(), 0, 0, 0, 14); rim.rotation.x = Math.PI / 2; g.add(rim);
  const hub = cyl(r * .2, r * .2, w + .05, M.dark(), 0, 0, 0, 10); hub.rotation.x = Math.PI / 2; g.add(hub);
  g.position.set(x, r, z); return g;
}
function axle(G, x, r, track, w = .32, dual = false, o) {
  const s = track / 2 - w / 2;
  G.add(wheel(r, w, x, s, o)); G.add(wheel(r, w, x, -s, o));
  if (dual) { G.add(wheel(r, w, x, s - w - .02, o)); G.add(wheel(r, w, x, -(s - w - .02), o)); }
}
function stadium(len, h, w, m) { // pásový podvozok
  const r = h / 2, s = new T.Shape();
  s.moveTo(-len / 2 + r, -r); s.lineTo(len / 2 - r, -r); s.absarc(len / 2 - r, 0, r, -Math.PI / 2, Math.PI / 2, false); s.lineTo(-len / 2 + r, r); s.absarc(-len / 2 + r, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  const g = new T.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 12 }); g.translate(0, 0, -w / 2);
  return mesh(g, m);
}

// ---------- polep (textúra s farbou a iniciálami firmy) ----------
function livTex(o, len, h) {
  const key = 'tex|' + o.color + '|' + o.ini + '|' + (o.base || '') + '|' + Math.round(len * 10) + '|' + Math.round(h * 10) + '|' + (o.flip ? 1 : 0);
  if (MATS.has(key)) return MATS.get(key);
  const W = 512, H = Math.max(64, Math.round(512 * h / len));
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  x.fillStyle = o.base || '#f2f3f5'; x.fillRect(0, 0, W, H);
  if (o.ribs) { x.fillStyle = 'rgba(0,0,0,.05)'; for (let i = 0; i < W; i += 14) x.fillRect(i, 0, 4, H); }
  x.fillStyle = o.color; x.fillRect(0, H * .78, W, H * .1);
  x.fillStyle = shade(o.color, .7); x.fillRect(0, H * .9, W, H * .03);
  if (o.ini) {
    x.save(); if (o.flip) { x.translate(W, 0); x.scale(-1, 1); }
    x.fillStyle = o.color; x.font = `800 ${Math.round(H * .42)}px Inter, Arial, sans-serif`; x.textBaseline = 'middle';
    x.fillText(o.ini, W * .07, H * .42);
    x.fillStyle = 'rgba(0,0,0,.45)'; x.font = `600 ${Math.round(H * .09)}px Inter, Arial, sans-serif`;
    x.fillText('DOPRAVA · LOGISTIKA', W * .07, H * .66);
    x.restore();
  }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  const m = new T.MeshStandardMaterial({ map: t, roughness: .6, metalness: .05 });
  MATS.set(key, m); return m;
}
// skriňa s polepom na bokoch
function cargoBox(o, len, h, w, x, y, base, ribs) {
  const side = livTex({ color: o.color, ini: o.ini, base, ribs }, len, h), side2 = livTex({ color: o.color, ini: o.ini, base, ribs, flip: true }, len, h);
  const plain = mat(base || '#f2f3f5', { r: .6, m: .05 });
  const g = new T.BoxGeometry(len, h, w);
  return mesh(g, [plain, plain, plain, plain, side, side2], x, y, 0);
}

// ---------- kabíny ----------
// kabína nákladného auta (cab-over). x0 = zadná hrana kabíny, y0 = spodok kabíny
function truckCab(G, o, x0, y0, L, H, W, kind = 'road') {
  const c = mat(o.color, { r: .4, m: .25 }), cd = mat(shade(o.color, .75), { r: .5, m: .2 });
  G.add(pos(prof([[0, 0], [L, 0], [L + .04, H * .55], [L - .1, H * .93], [L - .38, H], [0, H]], W, c, .08), x0, y0, 0));
  // čelné sklo, bočné okná
  glassSeg(G, [L + .02, H * .58], [L - .12, H * .9], W * .88, x0, y0);
  sideGlass(G, [[L * .42, H * .56], [L * .42, H * .86], [L - .24, H * .86], [L - .03, H * .58]], W, x0, y0);
  for (const s of [1, -1]) {
    G.add(box(.03, H * .55, .01, M.dark(), x0 + L * .4, y0 + H * .5, s * (W / 2 + .03)));
    G.add(box(.04, .45, .1, M.dark(), x0 + L + .2, y0 + H * .62, s * (W / 2 + .14))); // zrkadlo
    G.add(box(.25, .03, .03, M.dark(), x0 + L + .1, y0 + H * .75, s * (W / 2 + .07)));
    G.add(box(.04, .5, .06, M.dark(), x0 + L * .5, y0 + H * .45, s * (W / 2 + .01))); // kľučka/lišta
  }
  // maska, nárazník, svetlá
  G.add(box(.05, H * .32, W * .7, M.dark(), x0 + L + .03, y0 + H * .3, 0));
  for (let i = 0; i < 4; i++) G.add(box(.06, .03, W * .66, M.chrome(), x0 + L + .05, y0 + H * .18 + i * H * .07, 0));
  G.add(box(.22, .32, W + .02, kind === 'site' ? mat('#2b2e33') : cd, x0 + L + .02, y0 - .02, 0));
  for (const s of [1, -1]) { G.add(box(.06, .14, .34, M.head(), x0 + L + .14, y0 + .02, s * (W / 2 - .3))); G.add(box(.05, .06, .12, M.amber(), x0 + L + .13, y0 + .02, s * (W / 2 - .08))); }
  // strecha / spojler
  if (o.roof === 'high') G.add(pos(prof([[0, 0], [L - .5, 0], [L - .75, .42], [0, .48]], W - .1, c, .06), x0, y0 + H - .02, 0));
  if (kind === 'site') { G.add(box(.3, .12, W * .9, mat('#f59e0b', { e: '#7a4a00' }), x0 + L * .6, y0 + H + .06, 0)); G.add(box(.15, .12, W * .9, M.dark(), x0 + L - .1, y0 + H * .95, 0)); }
  else G.add(box(.18, .09, W * .7, M.dark(), x0 + L - .22, y0 + H + .02, 0));
  // schodíky
  for (const s of [1, -1]) G.add(box(.5, .35, .08, M.dark(), x0 + L - .45, y0 - .2, s * (W / 2 - .05)));
}
function chassis(G, x0, x1, y, w = .9) { G.add(box(x1 - x0, .28, w, M.frame(), (x0 + x1) / 2, y, 0)); }
function guards(G, x, r, track, wide = .55) { for (const s of [1, -1]) { G.add(box(wide * 2 + .1, .06, .45, M.dark(), x, r * 2 + .12, s * (track / 2 - .2))); } }

// ---------- vozidlá ----------
// sklo pozdĺž úsečky profilu a–b (čelné / zadné okno)
function glassSeg(G, a, b, w, ox = 0, oy = 0) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  let nx = dy / L, ny = -dx / L; if (nx + ny < 0) { nx = -nx; ny = -ny; }
  const o = box(L * .9, .03, w, M.glass(), ox + (a[0] + b[0]) / 2 + nx * .1, oy + (a[1] + b[1]) / 2 + ny * .1, 0);
  o.rotation.z = Math.atan2(dy, dx); o.castShadow = false; G.add(o); return o;
}
// bočné sklo ako mnohouholník v rovine x-y na boku z = ±w/2
function sideGlass(G, poly, w, ox = 0, oy = 0) {
  for (const s of [1, -1]) { const g = prof(poly, .02, M.glass(), 0); g.position.set(ox, oy, s * (w / 2 + .006)); g.castShadow = false; G.add(g); }
}
function car(o) {
  const G = new T.Group(), id = o.id || '', c = mat(o.color, { r: .38, m: .15 });
  const L = id.includes('superb') || id.includes('passat') ? 4.85 : 4.65, W = 1.82;
  if (id.includes('hilux')) { // pick-up
    const fb = [L - .95, 1.2], ft = [L - 1.65, 1.8];
    G.add(prof([[0, .5], [L + .1, .5], [L + .15, .95], [L - .1, 1.12], fb, ft, [L - 2.85, 1.82], [L - 3.0, 1.2], [0, 1.2]], W, c, .06));
    glassSeg(G, fb, ft, W * .86);
    sideGlass(G, [[L - 2.85, 1.24], [L - 2.82, 1.72], [ft[0] - .08, 1.72], [fb[0] - .12, 1.24]], W);
    G.add(box(L - 3.1, .1, W - .14, M.dark(), (L - 3.1) / 2, 1.16, 0));
    G.add(box(.05, .45, W - .1, c, .03, .95, 0));
    axle(G, .95, .4, W + .05, .27); axle(G, L - .75, .4, W + .05, .27);
  } else {
    const suv = id.includes('duster'), mpv = id.includes('caddy-life'), combi = id.includes('octavia') || suv;
    const k = suv ? 1.12 : 1, sill = .32 * k, belt = (mpv ? 1.05 : .97) * k, top = mpv ? 1.85 : 1.45 * k;
    const fb = mpv ? [L - .85, belt] : [L - 1.15, belt], ft = mpv ? [L - 1.55, top] : [L - 1.95, top];
    const rt = mpv ? [.18, top] : combi ? [.4, top] : [1.35, top - .03], rb = mpv ? [0, top - .1] : combi ? [.06, belt + .32] : [.9, belt + .08];
    const pts = mpv ? [[0, sill], rb, rt, ft, fb, [L - .08, belt - .12], [L, sill + .2], [L - .1, sill]]
      : [[0, sill], [-.02, belt - .1], ...(combi ? [] : [[.12, belt + .05]]), rb, rt, ft, fb, [L - .08, belt - .17], [L, sill + .2], [L - .1, sill]];
    G.add(prof(pts, W, c, .08));
    glassSeg(G, fb, ft, W * .84); glassSeg(G, rb, rt, W * .8);
    const gb = belt + .04, gt = top - .07;
    sideGlass(G, [[rb[0] + (combi || mpv ? .12 : .3), gb], [rt[0] + .1, gt], [ft[0] - .05, gt], [fb[0] - .2, gb]], W);
    const bp = (rt[0] + ft[0]) / 2 + .2; G.add(box(.08, gt - gb, W + .02, c, bp, (gt + gb) / 2, 0));
    const wr = suv ? .36 : .32; axle(G, 1.0, wr, W + .04, .24); axle(G, L - 1.0, wr, W + .04, .24);
    for (const s of [1, -1]) G.add(box(.9, .05, .03, M.chrome(), L - 2.6, belt + .02, s * (W / 2 + .01)));
  }
  for (const s of [1, -1]) { G.add(box(.06, .1, .36, M.head(), L - .01, .78, s * (W / 2 - .3))); G.add(box(.06, .1, .32, M.tail(), .0, .92, s * (W / 2 - .24))); }
  G.add(box(.1, .14, W - .1, M.dark(), L - .02, .48, 0)); G.add(box(.1, .14, W - .1, M.dark(), .02, .5, 0));
  return G;
}
function van(o) {
  const G = new T.Group(), id = o.id || '', c = mat(o.color, { r: .35, m: .3 }), wh = mat('#f4f5f7', { r: .4, m: .15 });
  const small = id.includes('epartner') || id.includes('caddy');
  const L = small ? 4.5 : id.includes('crafter') || id.includes('sprinter') ? 6.6 : 5.9, W = small ? 1.85 : 2.05, Hh = small ? 1.86 : 2.62;
  const fb = small ? [L - .95, 1.12] : [L - .9, 1.22], ft = small ? [L - 1.7, Hh - .05] : [L - 1.55, 2.4];
  const pts = [[0, .38], [L - .05, .38], [L, .9], [L - .12, 1.05], fb, ft, ...(small ? [] : [[L - 1.75, Hh]]), [0, Hh]];
  G.add(prof(pts, W, wh, .08));
  const cabX = small ? L - 2.25 : L - 2.05;
  G.add(prof([[cabX, .38], [L - .05, .38], [L, .9], [L - .12, 1.05], fb, [fb[0] - .08, fb[1] + .12], [cabX, fb[1] + .1]], W + .025, c, .06));
  const body = livTex({ color: o.color, ini: o.ini, base: '#f4f5f7' }, cabX - .3, Hh - .65);
  for (const s of [1, -1]) G.add(box(cabX - .3, Hh - .65 - .2, .01, body, cabX / 2, .45 + (Hh - .65) / 2, s * (W / 2 + .03)));
  glassSeg(G, fb, ft, W * .86);
  sideGlass(G, [[cabX + .05, fb[1] + .14], [cabX + .05, ft[1] - .15], [ft[0] - .02, ft[1] - .15], [fb[0] - .15, fb[1] + .14]], W);
  for (const s of [1, -1]) { G.add(box(.06, .22, .22, M.dark(), fb[0] + .12, fb[1] + .25, s * (W / 2 + .14))); G.add(box(.05, .32, .1, M.tail(), 0, 1.15, s * (W / 2 - .06))); G.add(box(.06, .11, .32, M.head(), L - .06, .98, s * (W / 2 - .3))); }
  G.add(box(.14, .24, W, M.dark(), L - .02, .5, 0)); G.add(box(.05, .25, W * .55, M.dark(), L - .03, .8, 0));
  axle(G, small ? .85 : 1.1, small ? .32 : .37, W, .23, !small && L > 6.2); axle(G, L - (small ? .95 : 1.15), small ? .32 : .37, W, .23);
  return G;
}
function rigid(o, cat) {
  const G = new T.Group(), big = cat === 'c12';
  const L = big ? 9.2 : 7.6, W = big ? 2.5 : 2.3, r = big ? .5 : .43, track = W;
  chassis(G, .6, L - .3, r * 2 + .05);
  truckCab(G, o, L - 2.05, r * 2 + .1, 1.9, big ? 2.05 : 1.85, W);
  const bx = L - 2.25, blen = bx - .3, by = r * 2 + .3;
  const body = o.body || 'skrina';
  if (body === 'sklapac') {
    tipBox(G, o, blen - .1, 1.0, W - .1, .35, by, '#7a8189', false);
  } else if (body === 'plachta') G.add(cargoBox(o, blen, big ? 2.6 : 2.35, W, .3 + blen / 2, by + (big ? 1.3 : 1.18), '#e9ebee', true));
  else if (body === 'chladiak') { G.add(cargoBox(o, blen, big ? 2.6 : 2.35, W, .3 + blen / 2, by + (big ? 1.3 : 1.18), '#fbfbfc')); G.add(box(.35, .8, 1.5, M.grey(), bx - .1, by + (big ? 2.2 : 2.0), 0)); }
  else G.add(cargoBox(o, blen, big ? 2.6 : 2.35, W, .3 + blen / 2, by + (big ? 1.3 : 1.18), '#f2f3f5'));
  axle(G, L - 1.25, r, track, .32); axle(G, 1.7, r, track, .32, true); if (big && body === 'sklapac') axle(G, 2.9, r, track, .32, true);
  guards(G, 1.7, r, track);
  for (const s of [1, -1]) { G.add(box(.05, .12, .3, M.tail(), .28, r * 2 + .1, s * (W / 2 - .25))); G.add(rot(cyl(.26, .26, .9, mat('#b8bec6', { r: .3, m: .7 }), L - 3, r * 2 - .05, s * (W / 2 - .45)), 'z', Math.PI / 2)); }
  return G;
}
function tractor(o) {
  const G = new T.Group(), id = o.id || '', r = .53, W = 2.5;
  const high = /fh|tgx|r4|r5|xg|actros|s-way|sway|t480|fh16/.test(id);
  const L = 6.0;
  chassis(G, .1, L - .3, r * 2 + .02);
  truckCab(G, Object.assign({ roof: high ? 'high' : '' }, o), L - 2.35, r * 2 + .12, 2.25, 2.25, W);
  axle(G, L - 1.35, r, W, .35); axle(G, 1.55, r, W, .35, true); guards(G, 1.55, r, W, .6);
  G.add(cyl(.45, .45, .12, M.dark(), 1.45, r * 2 + .25, 0, 20)); // točnica
  const ev = id.includes('electric') || id.includes('eactros'), lng = id.includes('lng');
  for (const s of [1, -1]) {
    if (ev) G.add(box(1.6, .65, .5, mat('#2563eb', { r: .4, m: .3 }), 2.8, r * 2 - .1, s * (W / 2 - .3)));
    else if (lng) { const t = cyl(.33, .33, 1.6, mat('#cfd4da', { r: .25, m: .7 }), 2.8, r * 2 - .05, s * (W / 2 - .38)); t.rotation.z = Math.PI / 2; G.add(t); }
    else { const t = cyl(.3, .3, 1.5, mat('#c3c8cf', { r: .25, m: .75 }), 2.85, r * 2 - .05, s * (W / 2 - .35)); t.rotation.z = Math.PI / 2; G.add(t); }
  }
  if (!ev) G.add(cyl(.08, .08, 1.0, M.chrome(), L - 2.45, r * 2 + 2.6, -W / 2 + .2));
  return G;
}
// otvorená sklápacia korba (dno, bočnice, čelo s krytom, zadné čelo) s nákladom štrku
function tipBox(G, o, len, h, w, x, y, col, canopy) {
  const m = mat(col, { r: .5, m: .45 }), t = .09;
  G.add(box(len, t, w, m, x + len / 2, y, 0));
  for (const s of [1, -1]) {
    G.add(pos(prof([[0, 0], [len, 0], [len + .15, h], [-.12, h]], t, m, 0), x, y, s * (w / 2 - t / 2)));
    G.add(box(len + .3, .1, t + .06, mat(o.color, { r: .4, m: .25 }), x + len / 2, y + h, s * (w / 2 - t / 2)));
    for (let i = 1; i < 5; i++) G.add(box(.07, h * .9, .05, M.dark(), x + i * len / 5, y + h * .48, s * (w / 2 + .01)));
  }
  G.add(box(t, h + .15, w, m, x + len + .1, y + (h + .15) / 2, 0));
  if (canopy) G.add(box(.8, .07, w, m, x + len + .5, y + h + .12, 0));
  G.add(box(t, h, w, m, x - .1, y + h / 2, 0));
  const load = box(len - .1, h * .8, w - .2, mat('#8a7a62', { r: .95, m: 0 }), x + len / 2, y + h * .45, 0); G.add(load);
  return { load, set(f) { load.visible = f > .02; load.scale.y = Math.max(.02, f); load.position.y = y + .05 + h * .8 * Math.max(.02, f) / 2; } };
}
function tipper(o) {
  const G = new T.Group(), r = .55, W = 2.5, L = 9.6;
  chassis(G, .4, L - .3, r * 2 + .1);
  truckCab(G, o, L - 2.2, r * 2 + .22, 2.05, 2.0, W, 'site');
  axle(G, L - 1.3, r, W, .38); axle(G, L - 2.95, r, W, .38); axle(G, 1.0, r, W, .38, true); axle(G, 2.4, r, W, .38, true);
  guards(G, 1.7, r, W, 1.2);
  const bed = new T.Group(); bed.position.set(.3, r * 2 + .4, 0); G.add(bed);
  const tb = tipBox(bed, o, 6.5, 1.45, W - .05, 0, 0, '#6f767e', true);
  G.userData.rig = { kind: 'tipper', bed, setLoad: tb.set };
  return G;
}
function trailer(o) {
  const G = new T.Group(), eq = o.eq || ['dry'], r = .43, W = 2.55;
  const lowbed = eq.includes('lowbed'), tip = eq.includes('tipper'), reefer = eq.includes('reefer');
  if (lowbed) {
    const L = 15;
    G.add(prof([[0, .55], [11.2, .55], [11.8, 1.3], [L, 1.3], [L, 1.62], [11.5, 1.62], [10.9, .95], [0, .95]], W, mat(o.color, { r: .45, m: .3 }), .05));
    G.add(box(10.8, .06, W - .05, mat('#6b4a2b', { r: .9, m: 0 }), 5.5, .98, 0));
    for (let i = 0; i < 4; i++) axle(G, 1.0 + i * 1.45, .38, W, .3, true);
    for (const s of [1, -1]) G.add(box(.05, .12, .3, M.tail(), .0, .8, s * (W / 2 - .25)));
    G.userData.kingpin = 13.8; G.userData.len = L;
    return G;
  }
  const L = tip ? 10.3 : 13.6, by = 1.18;
  chassis(G, .5, L - .3, by - .1, 1.0);
  if (tip) {
    tipBox(G, o, 9.2, 1.55, W - .05, .4, by + .08, '#a3aab3', false);
  } else {
    const H = eq.includes('curtain') && (o.id || '').includes('mega') ? 3.0 : 2.75;
    G.add(cargoBox(o, L - .1, H, W, L / 2, by + .12 + H / 2, reefer ? '#fbfbfc' : eq.includes('curtain') ? '#e7e9ec' : '#f2f3f5', eq.includes('curtain')));
    G.add(box(L - .1, .12, W, M.dark(), L / 2, by + .06, 0));
    if (reefer) G.add(box(.4, 1.6, 1.8, M.grey(), L + .18, by + 1.9, 0));
  }
  for (let i = 0; i < 3; i++) axle(G, 1.4 + i * 1.32, r, W, .36);
  for (const s of [1, -1]) { G.add(box(.05, .14, .35, M.tail(), .03, by - .2, s * (W / 2 - .25))); G.add(box(.3, .9, .05, M.dark(), L - 3.8, .55, s * (W / 2 - .4))); }
  G.add(box(.04, .3, W - .3, mat('#d4a106'), 0, by - .45, 0)); // zábrana
  G.userData.kingpin = L - 1.2; G.userData.len = L;
  return G;
}

// ---------- stroje ----------
const MCOL = { sub: '#cfd5db', cat: '#f2b100', komatsu: '#f5c400', volvo: '#f0b400', jcb: '#f4ae10', kubota: '#ee6a1c', hamm: '#c7d0d6', bomag: '#f2b100', liebherr: '#f0c419', tadano: '#e8eaed' };
function mcolor(o) { return MCOL[(o.id || '').split('-')[0]] || '#f2b100'; }
function opCab(G, x, y, z, w, d, h, col, rops) {
  const c = mat(col, { r: .45, m: .2 });
  G.add(box(d, .12, w, c, x, y + h, z));
  for (const sx of [1, -1]) for (const sz of [1, -1]) G.add(box(.08, h, .08, c, x + sx * (d / 2 - .04), y + h / 2, z + sz * (w / 2 - .04)));
  if (!rops) { G.add(box(d - .1, h - .15, w - .1, M.glass(), x, y + h / 2, z)); }
  else G.add(box(.5, .6, .5, M.dark(), x, y + .3, z));
}
function tracks(G, len, h, w, gauge, y = 0) {
  for (const s of [1, -1]) {
    const t = stadium(len, h, w, M.tire()); t.position.set(0, y + h / 2, s * gauge / 2); G.add(t);
    const f = stadium(len - h * .5, h * .5, w + .04, M.dark()); f.position.set(0, y + h / 2, s * gauge / 2); G.add(f);
    for (let i = -2; i <= 2; i++) G.add(rot(cyl(h * .17, h * .17, w + .08, M.steel(), i * (len - h) / 4.5, y + h * .32, s * gauge / 2, 10), 'x', Math.PI / 2));
  }
}
function arm(G, pts, w, m, x, y, z) { const a = prof(pts, w, m, .03); a.position.set(x, y, z); G.add(a); return a; }
function excavator(o, kind) {
  const G = new T.Group(), col = mcolor(o), cm = mat(col, { r: .42, m: .2 }), dk = mat('#3a3e44', { r: .55, m: .4 }), mini = kind === 'mini', sc = mini ? .55 : 1;
  if (kind === 'wheeled') {
    G.add(box(4.2, .55, 2.2, M.frame(), 0, .95, 0));
    axle(G, 1.3, .55, 2.5, .4, true); axle(G, -1.3, .55, 2.5, .4, true);
    G.add(box(.25, .7, 2.5, cm, 2.25, .65, 0));
  } else {
    tracks(G, 4.6 * sc, .9 * sc, .6 * sc, 2.6 * sc);
    G.add(box(3.2 * sc, .45 * sc, 2.0 * sc, M.frame(), 0, .75 * sc, 0));
    if (mini) G.add(box(.18, .45, 1.9, cm, 1.65, .35, 0));
  }
  const by = kind === 'wheeled' ? 1.25 : 1.0 * sc;
  const U = new T.Group(); U.position.set(0, by, 0); U.scale.setScalar(sc);
  U.add(prof([[-2.2, 0], [1.6, 0], [1.6, 1.2], [-1.4, 1.2], [-2.2, .9]], 2.6, cm, .1));
  U.add(prof([[-2.6, 0], [-1.8, 0], [-1.8, 1.0], [-2.4, 1.0], [-2.65, .5]], 2.55, dk, .12));
  opCab(U, 1.0, 1.2, .75, 1.0, 1.4, 1.75, col);
  // výložník -> násada -> lopata (kĺby pre animáciu)
  const boom = new T.Group(); boom.position.set(1.3, .7, -.3); U.add(boom);
  boom.add(prof([[-.1, -.25], [.45, -.25], [2.2, 1.8], [4.4, 1.95], [4.45, 2.4], [2.1, 2.3], [-.1, .35]], .55, cm, .03));
  for (const zz of [-.17, .17]) { const h = cyl(.08, .08, 2.0, M.chrome(), 1.0, .75, zz, 8); h.rotation.z = -.85; boom.add(h); }
  const stick = new T.Group(); stick.position.set(4.3, 2.15, 0); boom.add(stick);
  stick.add(prof([[-.22, .3], [.22, .3], [.4, -2.75], [.05, -2.85], [-.22, 0]], .42, cm, .03));
  const bucket = new T.Group(); bucket.position.set(.22, -2.75, 0); stick.add(bucket);
  bucket.add(prof([[-.25, .15], [.3, .15], [.8, -.4], [.6, -.95], [0, -.85], [-.3, -.3]], 1.0, dk, .03));
  G.add(U);
  G.userData.rig = { kind: 'dig', upper: U, boom, stick, bucket };
  return G;
}
function backhoe(o) {
  const G = new T.Group(), col = mcolor(o), cm = mat(col, { r: .42, m: .2 }), dk = mat('#3a3e44', { r: .5, m: .4 });
  axle(G, 1.3, .55, 2.2, .45); axle(G, -1.05, .78, 2.2, .5);
  G.add(pos(prof([[-1.6, 0], [2.4, 0], [2.6, .45], [2.4, 1.05], [.6, 1.1], [-1.6, 1.1]], 1.6, cm, .08), 0, .7, 0));
  opCab(G, -.55, 1.75, 0, 1.6, 1.6, 1.4, col);
  arm(G, [[0, 0], [2.4, -.8], [2.6, -.5], [.2, .4]], .25, cm, 1.8, 1.8, .9); arm(G, [[0, 0], [2.4, -.8], [2.6, -.5], [.2, .4]], .25, cm, 1.8, 1.8, -.9);
  G.add(box(.55, .7, 2.4, dk, 4.45, .45, 0));
  const boom = new T.Group(); boom.position.set(-1.7, 1.1, 0); G.add(boom);
  boom.add(prof([[0, 0], [-.4, 0], [-2.1, 2.2], [-1.7, 2.4]], .3, cm, .03));
  const stick = new T.Group(); stick.position.set(-1.9, 2.2, 0); boom.add(stick);
  stick.add(prof([[0, 0], [-.3, .1], [-.7, -1.9], [-.35, -2.0]], .26, cm, .03));
  const bucket = new T.Group(); bucket.position.set(-.55, -1.95, 0); stick.add(bucket);
  bucket.add(box(.55, .5, .7, dk, -.15, 0, 0));
  for (const s of [1, -1]) G.add(box(.25, 1.1, .25, M.dark(), -1.85, .6, s * 1.25));
  G.userData.rig = { kind: 'backhoe', boom, stick, bucket };
  return G;
}
function loader(o) {
  const G = new T.Group(), col = mcolor(o), cm = mat(col, { r: .42, m: .2 });
  axle(G, 1.6, .82, 2.6, .62); axle(G, -1.6, .82, 2.6, .62);
  G.add(pos(prof([[-3.2, 0], [.3, 0], [.3, 1.5], [-2.6, 1.5], [-3.3, 1.1]], 2.0, cm, .12), 0, .85, 0));
  G.add(box(1.5, .7, 1.5, cm, 1.4, 1.2, 0));
  opCab(G, -.2, 2.35, 0, 1.5, 1.5, 1.6, col);
  G.add(box(.25, .5, 1.8, mat('#3a3e44'), -3.3, 2.1, 0)); G.add(cyl(.07, .07, .7, M.dark(), -2.3, 2.7, .5));
  const arms = new T.Group(); arms.position.set(1.2, 1.9, 0); G.add(arms);
  for (const s of [1, -1]) arms.add(pos(prof([[0, 0], [2.4, -.9], [2.6, -.6], [.2, .35]], .26, cm, .03), 0, 0, s * .75));
  const bucket = new T.Group(); bucket.position.set(2.45, -.8, 0); arms.add(bucket);
  bucket.add(pos(prof([[0, 0], [1.25, 0], [1.25, .2], [.2, 1.25], [-.05, 1.1], [0, .4]], 3.0, mat('#3a3e44', { r: .5, m: .45 }), .04), -.3, -.95, 0));
  G.userData.rig = { kind: 'loader', arms, bucket };
  return G;
}
function dozer(o) {
  const G = new T.Group(), col = mcolor(o), cm = mat(col, { r: .42, m: .2 });
  tracks(G, 4.2, 1.0, .65, 2.3);
  G.add(pos(prof([[-1.6, 0], [2.0, 0], [2.0, 1.0], [.3, 1.15], [-1.6, 1.15]], 1.6, cm, .1), 0, 1.0, 0));
  G.add(cyl(.09, .09, .8, M.dark(), 1.4, 2.5, .4));
  opCab(G, -.8, 2.15, 0, 1.6, 1.5, 1.55, col);
  G.add(pos(prof([[0, 0], [.35, 0], [.55, .4], [.5, 1.5], [.1, 1.65], [-.05, 1.0]], 3.5, cm, .05), 2.75, .05, 0));
  for (const s of [1, -1]) arm(G, [[0, 0], [1.6, -.4], [1.6, -.15], [0, .2]], .15, M.dark(), 1.2, .8, s * 1.4);
  G.add(box(.25, 1.0, .25, M.dark(), -2.4, .75, 0)); G.add(box(.4, .25, .25, M.dark(), -2.25, .3, 0));
  return G;
}
function roller(o) {
  const G = new T.Group(), col = mcolor(o), cm = mat(col, { r: .42, m: .2 });
  const d = cyl(.78, .78, 2.13, mat('#6b7178', { r: .5, m: .5 }), 1.9, .78, 0, 28); d.rotation.x = Math.PI / 2; G.add(d);
  G.add(box(.35, .9, 2.35, cm, 1.9, 1.25, 0)); G.add(box(.3, .15, 2.4, cm, 1.9, 1.75, 0));
  axle(G, -1.6, .78, 2.3, .65);
  G.add(pos(prof([[-2.6, 0], [.6, 0], [.9, .5], [.6, 1.2], [-2.6, 1.2]], 1.8, cm, .1), 0, .9, 0));
  opCab(G, -.9, 2.1, 0, 1.6, 1.5, 1.6, col, false);
  G.add(box(.3, .4, 1.4, mat('#3a3e44'), -2.6, 1.6, 0));
  return G;
}
function crane(o) {
  const G = new T.Group(), col = mcolor(o), cm = mat(col, { r: .4, m: .25 }), id = o.id || '';
  const n = id.includes('1090') ? 4 : 3, L = n === 4 ? 12.5 : 10.8, W = 2.55;
  for (let i = 0; i < n; i++) axle(G, 1.2 + i * 1.65 + (i >= n / 2 ? .6 : 0), .6, W, .42);
  G.add(box(L - .2, .7, W - .1, cm, L / 2, 1.45, 0));
  G.add(box(L - .4, .12, W, M.dark(), L / 2, 1.85, 0));
  G.add(pos(prof([[0, 0], [1.4, 0], [1.6, .9], [1.4, 1.5], [0, 1.5]], 1.05, cm, .06), L - 1.5, 1.15, -W / 2 + .55));
  G.add(panel(.05, .55, M.glass(), L + .02, 2.25, -W / 2 + .55, -.2, .9));
  const U = new T.Group(); U.position.set(2.4, 2.05, 0); G.add(U);
  U.add(cyl(1.0, 1.0, .35, M.dark(), 0, 0, 0, 24));
  U.add(pos(prof([[-1.3, 0], [2.0, 0], [2.0, 1.1], [-1.3, 1.3]], 2.4, cm, .08), 0, .15, 0));
  U.add(box(1.0, 1.0, 1.6, mat('#3a3e44'), -1.5, .85, 0));
  U.add(pos(prof([[0, 0], [1.3, 0], [1.3, 1.25], [.2, 1.25]], .85, cm, .05), 1.2, .15, W / 2 - .45));
  U.add(box(1.0, .9, .03, M.glass(), 1.8, .9, W / 2 - .02));
  const boom = new T.Group(); boom.position.set(.2, .95, -.15); U.add(boom);
  const bl = L - 2.4;
  boom.add(prof([[0, 0], [bl, 0], [bl + .3, .25], [bl, .7], [0, .95]], .9, cm, .05));
  boom.add(box(.5, .3, .5, M.dark(), bl + .4, .3, 0));
  const hook = new T.Group(); hook.position.set(bl + .4, .15, 0); boom.add(hook);
  const cable = cyl(.025, .025, 1, M.dark(), 0, -.5, 0, 6); hook.add(cable);
  const hb = box(.3, .35, .25, mat('#f59e0b'), 0, -1.15, 0); hook.add(hb);
  for (const x of [1.0, L - 2.3]) for (const s of [1, -1]) G.add(box(.4, .35, .35, M.dark(), x, 1.25, s * (W / 2 + .1)));
  G.userData.rig = { kind: 'crane', upper: U, boom, hook, cable, hb, setCable(len) { cable.scale.y = len; cable.position.y = -len / 2; hb.position.y = -len - .15; } };
  return G;
}

// ---------- zostava ----------
function build(spec) {
  const o = Object.assign({ color: '#1f6feb', ini: '' }, spec);
  let G;
  switch (o.cat) {
    case 'car': G = car(o); break;
    case 'van': G = van(o); break;
    case 'c75': case 'c12': G = rigid(o, o.cat); break;
    case 'tractor': G = tractor(o);
      if (o.trl) { const t = trailer(Object.assign({}, o, o.trl)); t.position.x = 1.45 - t.userData.kingpin; G.add(t); }
      break;
    case 'tipper': G = tipper(o); break;
    case 'trailer': G = trailer(o); break;
    case 'machine': {
      const k = o.cls || 'excavator';
      G = k === 'loader' ? loader(o) : k === 'dozer' ? dozer(o) : k === 'roller' ? roller(o) : k === 'crane' ? crane(o) : k === 'backhoe' ? backhoe(o) : excavator(o, k);
      break;
    }
    default: G = van(o);
  }
  // vycentrovať na zem
  const b = new T.Box3().setFromObject(G), c = new T.Vector3(); b.getCenter(c);
  const P = new T.Group(); G.position.x -= c.x; G.position.z -= c.z; G.position.y -= b.min.y; P.add(G);
  P.userData.size = b.getSize(new T.Vector3()); P.userData.rig = G.userData.rig;
  return P;
}
function dispose(o) {
  o.traverse(n => { if (n.geometry) n.geometry.dispose(); });
}
function stage(obj, shadow = true) {
  const S = new T.Scene();
  S.add(new T.HemisphereLight(0xeef3ff, 0x6b6250, 1.15));
  const d = new T.DirectionalLight(0xffffff, 2.1); d.position.set(8, 14, 10); d.castShadow = shadow;
  const sz = obj.userData.size, m = Math.max(sz.x, sz.z) * .75 + 2;
  Object.assign(d.shadow.camera, { left: -m, right: m, top: m, bottom: -m, near: .5, far: 60 }); d.shadow.mapSize.set(1024, 1024); d.shadow.bias = -.0005; d.shadow.radius = 4;
  S.add(d);
  const f = new T.DirectionalLight(0xffffff, .5); f.position.set(-6, 5, -8); S.add(f);
  if (shadow) { const g = new T.Mesh(new T.PlaneGeometry(80, 80), new T.ShadowMaterial({ opacity: .22 })); g.rotation.x = -Math.PI / 2; g.receiveShadow = true; S.add(g); }
  S.add(obj);
  return S;
}
// kamera tak, aby sa model zmestil
function frame(cam, obj, yaw, pitch, aspect, pad = 1.08) {
  const s = obj.userData.size, cy = s.y * .45, v = new T.Vector3();
  const pts = []; for (const x of [-s.x / 2, s.x / 2]) for (const y of [0, s.y]) for (const z of [-s.z / 2, s.z / 2]) pts.push([x, y, z]);
  cam.aspect = aspect; cam.updateProjectionMatrix();
  let dist = Math.hypot(s.x, s.y, s.z) * 1.6;
  for (let it = 0; it < 4; it++) {
    cam.position.set(Math.cos(yaw) * Math.cos(pitch) * dist, cy + Math.sin(pitch) * dist, Math.sin(yaw) * Math.cos(pitch) * dist);
    cam.lookAt(0, cy, 0); cam.updateMatrixWorld();
    let e = 0; for (const p of pts) { v.set(p[0], p[1], p[2]).project(cam); e = Math.max(e, Math.abs(v.x), Math.abs(v.y)); }
    dist *= e * pad / .92;
  }
  cam.position.set(Math.cos(yaw) * Math.cos(pitch) * dist, cy + Math.sin(pitch) * dist, Math.sin(yaw) * Math.cos(pitch) * dist);
  cam.lookAt(0, cy, 0); cam.updateProjectionMatrix();
}
function key(spec) { return [spec.cat, spec.id, spec.body, spec.cls, spec.color, spec.ini, spec.trl && spec.trl.id, (spec.eq || []).join(',')].join('|'); }
function render(spec, w, h, yaw, pitch, shadow = true, fov = 30) {
  const obj = build(spec), S = stage(obj, shadow), cam = new T.PerspectiveCamera(fov, w / h, .1, 400);
  frame(cam, obj, yaw, pitch, w / h, 1.0);
  R.setSize(w, h, false); R.setClearColor(0x000000, 0); R.render(S, cam);
  const url = R.domElement.toDataURL('image/png');
  dispose(S);
  return url;
}
function thumb(spec, w = 360, h = 220) {
  if (!OK) return null;
  const k = 't|' + key(spec) + '|' + w + 'x' + h;
  if (!CACHE.has(k)) { try { CACHE.set(k, render(spec, w, h, .62, .32)); } catch (e) { return null; } }
  return CACHE.get(k);
}
// ikonka pre mapu pod uhlom (8 smerov), smer 0 = na východ (vpravo), proti smeru hodín (ako na mape: kladný = hore)
function sprite(spec, dir) {
  if (!OK) return null;
  const d = ((Math.round(dir) % 8) + 8) % 8, k = 's|' + key(spec) + '|' + d;
  if (!CACHE.has(k)) {
    try {
      // kamera zo severovýchodu zhora; otáčame model
      const yaw = Math.PI / 2 - d * Math.PI / 4;
      const obj = build(spec); obj.rotation.y = d * Math.PI / 4;
      const S = stage(obj, true), cam = new T.PerspectiveCamera(26, 1.25, .1, 400);
      const s = obj.userData.size, r = Math.max(s.x, s.z, s.y) * .62;
      const dist = r / Math.sin(13 * Math.PI / 180) * 1.0, p = .95;
      cam.position.set(0, Math.sin(p) * dist + s.y * .3, Math.cos(p) * dist); cam.lookAt(0, s.y * .3, 0); cam.updateProjectionMatrix();
      R.setSize(120, 96, false); R.setClearColor(0, 0); R.render(S, cam);
      CACHE.set(k, R.domElement.toDataURL('image/png')); dispose(S); void yaw;
    } catch (e) { return null; }
  }
  return CACHE.get(k);
}
// interaktívny prehliadač: ťahaním otáčate, kolieskom približujete
function viewer(el, spec) {
  if (!OK) return null;
  const rr = new T.WebGLRenderer({ antialias: true, alpha: true });
  rr.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); rr.outputColorSpace = T.SRGBColorSpace; rr.toneMapping = T.ACESFilmicToneMapping; rr.toneMappingExposure = 1.05; rr.shadowMap.enabled = true; rr.shadowMap.type = T.PCFShadowMap;
  const cv = rr.domElement; cv.className = 'm3d-cv'; el.appendChild(cv);
  let obj = build(spec), S = stage(obj, true);
  const cam = new T.PerspectiveCamera(30, 1.6, .1, 500);
  let yaw = .62, pitch = .28, zoom = 1.1, drag = null, auto = true, alive = true, last = 0, idle = 0;
  const size = () => { const w = el.clientWidth || 400, h = el.clientHeight || 240; rr.setSize(w, h, false); cv.style.width = '100%'; cv.style.height = '100%'; return w / h; };
  let asp = size();
  const ro = new ResizeObserver(() => { asp = size(); }); ro.observe(el);
  const down = e => { drag = [e.clientX, e.clientY, yaw, pitch]; auto = false; cv.setPointerCapture(e.pointerId); };
  const move = e => { if (!drag) return; yaw = drag[2] + (e.clientX - drag[0]) * .01; pitch = Math.max(.05, Math.min(1.2, drag[3] + (e.clientY - drag[1]) * .006)); };
  const up = () => { drag = null; idle = performance.now(); };
  const wheel = e => { e.preventDefault(); zoom = Math.max(.6, Math.min(1.8, zoom * (e.deltaY > 0 ? 1.08 : .93))); };
  cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('wheel', wheel, { passive: false });
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function loop(t) {
    if (!alive) return;
    if (!el.isConnected) { api.destroy(); return; }
    if (!auto && !drag && idle && t - idle > 4000) auto = true;
    if (auto && !reduce && last) yaw += (t - last) * .00025;
    last = t;
    frame(cam, obj, yaw, pitch, asp, zoom); rr.render(S, cam);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
  const api = {
    set(sp) { dispose(S); obj = build(sp); S = stage(obj, true); },
    destroy() { if (!alive) return; alive = false; ro.disconnect(); dispose(S); rr.dispose(); if (rr.forceContextLoss) rr.forceContextLoss(); cv.remove(); }
  };
  return api;
}
window.M3D = { h: () => ({ T, mat, M, box, cyl, prof, pos, wheel, livTex, shade, stage, dispose }), load, ok: () => !!OK, thumb, peek: (spec, w = 360, h = 220) => CACHE.get('t|' + key(spec) + '|' + w + 'x' + h) || null, sprite, viewer, build: s => (OK ? build(s) : null) };
})();
