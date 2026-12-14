/* Dispečer SK – 3D stavenisko: živá scéna stavby podľa skutočného postupu prác.
   Bager kope, sklápače odvážajú zeminu, nakladač nakladá, buldozér rozhŕňa, valec hutní, žeriav osádza
   a stavba rastie podľa fáz. Používa three.js a modely z models3d.js. */
(function () {
'use strict';
let T, H;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);
const seg = (p, a, b) => clamp((p - a) / (b - a));

// ---------- rozloženie podľa typu stavby ----------
const ARCH = {
  house:   { pit: [14, 11, 2.4], fp: [10, 8], heap: [14, -10] },
  block:   { pit: [26, 15, 3.4], fp: [22, 11], heap: [-19, -9] },
  hall:    { pit: [32, 20, .7], fp: [30, 18], heap: [-19, -12] },
  earth:   { pit: [24, 15, 3.2], fp: null, heap: [14, -10] },
  garden:  { pond: 4.2, heap: [9, -9] },
  road:    { strip: [-70, 70, 7.5] },
  parking: { area: [30, 20] },
  trench:  { trench: [-24, 24, 1.3, 2] },
  wall:    { wall: [-20, 20] },
  bridge:  { bridge: [-16, 16] },
  quarry:  {},
  grading: {}
};

// ---------- pomocné tvary ----------
function rectRing(G, outer, inner, y, m) { // obdĺžnik s otvorom: [x0,z0,x1,z1]
  const [X0, Z0, X1, Z1] = outer, [x0, z0, x1, z1] = inner;
  const add = (a, b, c, d) => { if (c - a <= 0 || d - b <= 0) return; const o = H.box(c - a, .02, d - b, m, (a + c) / 2, y - .01, (b + d) / 2); o.castShadow = false; G.add(o); };
  add(X0, Z0, X1, z0); add(X0, z1, X1, Z1); add(X0, z0, x0, z1); add(x1, z0, X1, z1);
}
function tree(G, x, z, s = 1) {
  G.add(H.cyl(.18 * s, .25 * s, 1.6 * s, H.mat('#6b4f35', { r: .9 }), x, .8 * s, z, 6));
  const c = new T.Mesh(new T.ConeGeometry(1.6 * s, 4.2 * s, 7), H.mat(['#3f6b35', '#4a7a3a', '#365e2e'][Math.abs(Math.round(x * 7 + z)) % 3], { r: .9 }));
  c.position.set(x, 3.4 * s, z); c.castShadow = true; G.add(c);
}
function heapMesh(col) {
  const m = new T.Mesh(new T.ConeGeometry(1, 1, 14), H.mat(col, { r: .95, m: 0 }));
  m.castShadow = true; m.receiveShadow = true; return m;
}
function setHeap(m, vol, x, z, maxR) { // objem 0..1
  m.visible = !!(vol > .01); if (!m.visible) return;
  const r = maxR * Math.cbrt(vol), h = r * .55; m.scale.set(r, h, r); m.position.set(x, h / 2 - .02, z);
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; return t;
}
function winMat(base, cols, rows) {
  const t = canvasTex(256, 128, (x, w, h) => {
    x.fillStyle = base; x.fillRect(0, 0, w, h);
    const cw = w / cols, rh = h / rows;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { x.fillStyle = '#2b3a4a'; x.fillRect(i * cw + cw * .25, j * rh + rh * .22, cw * .5, rh * .5); x.fillStyle = '#e8e4da'; x.fillRect(i * cw + cw * .22, j * rh + rh * .72, cw * .56, rh * .05); }
  });
  return new T.MeshStandardMaterial({ map: t, roughness: .8, metalness: 0 });
}
function worker(col) {
  const g = new T.Group();
  const legs = H.box(.32, .8, .22, H.mat('#2f3b4c', { r: .9 }), 0, .4, 0); g.add(legs);
  g.add(H.box(.42, .62, .26, H.mat(col || '#f97316', { r: .7 }), 0, 1.11, 0));
  const head = new T.Mesh(new T.SphereGeometry(.14, 10, 8), H.mat('#e0b48f', { r: .8 })); head.position.y = 1.58; head.castShadow = true; g.add(head);
  const hat = new T.Mesh(new T.SphereGeometry(.16, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), H.mat('#facc15', { r: .5 })); hat.position.y = 1.62; g.add(hat);
  g.userData.legs = legs; return g;
}

// ---------- scéna ----------
function buildScene(st) {
  const S = new T.Scene();
  const A = ARCH[st.arch] || ARCH.earth;
  const R = { S, A, arch: st.arch, actors: {}, trucks: [], workers: [], parts: {}, fx: [] };
  S.fog = new T.Fog(0xcfdbe6, 90, 230);
  const hemi = new T.HemisphereLight(0xdfe9ff, 0x5d5440, 1.05); S.add(hemi);
  const sun = new T.DirectionalLight(0xffffff, 2.2); sun.position.set(40, 70, 30); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 220 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006;
  S.add(sun); R.sun = sun; R.hemi = hemi;
  const grass = H.mat('#7d9a5c', { r: .95, m: 0 }), dirt = H.mat('#9a7b56', { r: .95, m: 0 }), dirtD = H.mat('#7a5c3e', { r: .95, m: 0 });
  const conc = H.mat('#b9bbbd', { r: .85, m: 0 }), asph = H.mat('#35383c', { r: .9, m: 0 }), grav = H.mat('#a9a49b', { r: .95, m: 0 });
  R.m = { grass, dirt, dirtD, conc, asph, grav };
  const site = [-30, -20, 30, 22];
  // tráva okolo staveniska, verejná cesta
  const isB = st.arch === 'bridge';
  if (isB) { for (const s2 of [-1, 1]) { const g = H.box(253, .02, 520, grass, s2 * 133.5, -.01, 0); g.castShadow = false; S.add(g); } }
  else rectRing(S, [-260, -260, 260, 260], site, 0, grass);
  S.add(H.box(520, .04, 9, asph, 0, .0, 31)); for (let x = -250; x < 250; x += 9) S.add(H.box(4, .045, .18, H.mat('#f4f4f4'), x, .005, 31));
  // plocha staveniska (s otvorom pre jamu)
  let hole = null;
  if (A.pit) { const [w, d] = A.pit; hole = [-w / 2, -d / 2 + 2, w / 2, d / 2 + 2]; }
  if (hole) rectRing(S, site, hole, .01, dirt); else if (isB) { for (const s2 of [-1, 1]) { const g = H.box(23, .02, 42, dirt, s2 * 18.5, .005, 1); g.castShadow = false; S.add(g); } } else { const g = H.box(60, .02, 42, dirt, 0, 0, 1); g.castShadow = false; S.add(g); }
  // vnútorná cesta pre sklápače (U-slučka)
  for (const [x0, z0, x1, z1] of [[-24, -16, -20, 26], [-24, -16, 24, -12], [20, -16, 24, 26]]) { const o = H.box(x1 - x0, .03, z1 - z0, dirtD, (x0 + x1) / 2, .015, (z0 + z1) / 2); o.castShadow = false; S.add(o); }
  // oplotenie s bránami
  const fm = H.mat('#c7ccd2', { r: .4, m: .4 }), fp = H.mat('#8b9098', { r: .5, m: .5 });
  const fence = (x0, z0, x1, z1) => { const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 3.5)); for (let i = 0; i <= n; i++) { const x = lerp(x0, x1, i / n), z = lerp(z0, z1, i / n); S.add(H.box(.08, 2, .08, fp, x, 1, z)); } const p = H.box(L, 1.8, .03, fm, (x0 + x1) / 2, 1, (z0 + z1) / 2); p.rotation.y = -Math.atan2(z1 - z0, x1 - x0); p.material = H.mat('#d6dade', { r: .6 }); p.material.transparent = true; p.material.opacity = .55; p.castShadow = false; S.add(p); };
  fence(-30, -20, 30, -20); fence(-30, -20, -30, 22); fence(30, -20, 30, 22); fence(-30, 22, -25, 22); fence(-19, 22, 19, 22); fence(25, 22, 30, 22);
  // bunka, WC, tabuľa so stavbou
  const cab = new T.Group(); cab.position.set(-26, 0, 14);
  cab.add(H.box(6, 2.6, 2.5, H.mat('#f2f3f5', { r: .6 }), 0, 1.45, 0)); cab.add(H.box(6.02, .35, 2.52, H.mat(st.color, { r: .5 }), 0, 2.1, 0)); cab.add(H.box(1.2, .8, .05, H.M.glass(), 1.2, 1.6, 1.26)); cab.add(H.box(.9, 1.9, .05, H.mat('#5b6470'), -1.6, 1.1, 1.26));
  for (const x of [-2.6, 2.6]) cab.add(H.box(.3, .2, 2.3, H.M.dark(), x, .1, 0));
  cab.rotation.y = Math.PI / 2; S.add(cab);
  S.add(H.box(1.2, 2.3, 1.2, H.mat('#2563eb', { r: .5 }), -27, 1.15, 7));
  const sign = H.box(4.2, 2.2, .1, new T.MeshStandardMaterial({ map: canvasTex(256, 134, (x, w, h) => { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.fillStyle = st.color; x.fillRect(0, 0, w, 30); x.fillStyle = '#fff'; x.font = '800 20px Inter,Arial'; x.fillText('STAVENISKO', 10, 22); x.fillStyle = '#111'; x.font = '800 40px Inter,Arial'; x.fillText(st.ini || '', 10, 76); x.font = '600 13px Inter,Arial'; x.fillStyle = '#333'; const n = (st.name || '').slice(0, 34); x.fillText(n, 10, 104); x.fillText('Vstup na stavenisko zakázaný', 10, 124); }), roughness: .6 }), -10, 2.4, 22.3);
  S.add(sign); S.add(H.box(.12, 1.4, .12, fp, -11.8, .7, 22.3)); S.add(H.box(.12, 1.4, .12, fp, -8.2, .7, 22.3));
  // stromy a domy v okolí
  const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  for (let i = 0; i < 46; i++) { const a = rnd(i) * Math.PI * 2, r = 42 + rnd(i + 99) * 70; const x = Math.cos(a) * r, z = Math.sin(a) * r * .8; if (Math.abs(z - 31) < 7) continue; tree(S, x, z, .8 + rnd(i + 7) * .6); }
  for (let i = 0; i < 7; i++) { const x = -90 + i * 30, z = 48 + rnd(i + 3) * 12, w = 9 + rnd(i) * 5; S.add(H.box(w, 6, 8, H.mat(['#e9e1d3', '#dfe4e8', '#efe7d6'][i % 3], { r: .8 }), x, 3, z)); const rf = H.prof([[-w / 2 - .4, 0], [w / 2 + .4, 0], [0, 3]], 8.6, H.mat('#9b4d3a', { r: .8 }), .02); rf.position.set(x, 6, z); S.add(rf); }

  // ---------- stavba podľa typu ----------
  const P = R.parts;
  if (A.pit) {
    const [w, d] = A.pit, cz = 2;
    P.pitWalls = []; const wm = dirtD;
    for (const [px, pz, sx, sz] of [[0, -d / 2, w, .05], [0, d / 2, w, .05], [-w / 2, 0, .05, d], [w / 2, 0, .05, d]]) { const o = H.box(sx, 1, sz, wm, px, -.5, pz + cz); o.castShadow = false; S.add(o); P.pitWalls.push(o); }
    P.pitFloor = H.box(w, .05, d, dirtD, 0, 0, cz); P.pitFloor.castShadow = false; S.add(P.pitFloor);
    P.pitCover = H.box(w, .04, d, dirt, 0, .012, cz); P.pitCover.castShadow = false; S.add(P.pitCover); // pôvodný terén
    P.cz = cz;
  }
  P.heap = heapMesh('#80613f'); S.add(P.heap);
  // materiál na skládke staveniska
  P.mat = {};
  P.mat.gravel = heapMesh('#a7a198'); S.add(P.mat.gravel);
  P.mat.asphalt = heapMesh('#2d2f33'); S.add(P.mat.asphalt);
  const stack = (x, z, n, mk) => { const g = new T.Group(); g.position.set(x, 0, z); for (let i = 0; i < n; i++) { const o = mk(i); g.add(o); } S.add(g); return g; };
  P.mat.pallets = stack(10, -17, 9, i => H.box(1.2, .9, 1.0, H.mat('#b5523b', { r: .85 }), (i % 3) * 1.35, .45 + Math.floor(i / 3) * .95, 0));
  P.mat.steel = stack(-4, -17.2, 8, i => H.box(9, .35, .3, H.mat('#5d6b7a', { r: .5, m: .3 }), 0, .2 + Math.floor(i / 4) * .38, (i % 4) * .4));
  P.mat.concrete = stack(-16, -17, 6, i => H.box(3, .6, 1.2, H.mat('#c4c5c3', { r: .9 }), (i % 2) * 3.2, .3 + Math.floor(i / 2) * .62, 0));
  P.mat.pipes = stack(4, -17.5, 9, i => { const c = H.cyl(.35, .35, 6, H.mat(i % 2 ? '#d97706' : '#1d4ed8', { r: .6 }), 0, .35 + Math.floor(i / 3) * .62, (i % 3) * .72, 14); c.rotation.z = Math.PI / 2; return c; });
  const arch = st.arch;
  if (arch === 'house' || arch === 'block' || arch === 'hall') {
    const [fw, fd] = A.fp, cz = P.cz;
    P.slab = H.box(fw + .6, .4, fd + .6, conc, 0, 0, cz); S.add(P.slab);
    if (arch === 'hall') {
      P.cols = []; P.truss = []; P.clad = [];
      const cm = H.mat('#4b5563', { r: .5, m: .3 }), nx = 6;
      for (let i = 0; i < nx; i++) for (const s of [-1, 1]) { const x = -fw / 2 + i * fw / (nx - 1); const c = H.box(.4, 7, .4, cm, x, 3.5, cz + s * fd / 2); S.add(c); P.cols.push(c); }
      for (let i = 0; i < nx; i++) { const x = -fw / 2 + i * fw / (nx - 1); const tr = H.prof([[-fd / 2, 0], [fd / 2, 0], [0, 1.8]], .25, cm, 0); tr.rotation.y = Math.PI / 2; tr.position.set(x, 7, cz); S.add(tr); P.truss.push(tr); }
      const cl = H.mat('#e5e7eb', { r: .6 }), stripe = H.mat(st.color, { r: .5 });
      for (let i = 0; i < nx - 1; i++) for (const s of [-1, 1]) { const x = -fw / 2 + (i + .5) * fw / (nx - 1); const g = new T.Group(); g.add(H.box(fw / (nx - 1), 7, .12, cl, 0, 3.5, 0)); g.add(H.box(fw / (nx - 1), .6, .14, stripe, 0, 5.6, 0)); g.position.set(x, 0, cz + s * fd / 2); S.add(g); P.clad.push(g); }
      for (const s of [-1, 1]) { const g = new T.Group(); g.add(H.box(.12, 7, fd, cl, 0, 3.5, 0)); const gab = H.prof([[-fd / 2, 0], [fd / 2, 0], [0, 1.8]], .12, cl, 0); gab.rotation.y = Math.PI / 2; gab.position.y = 7; g.add(gab); g.position.set(s * fw / 2, 0, cz); S.add(g); P.clad.push(g); }
      P.roof = new T.Group(); for (const s of [-1, 1]) { const r = H.box(fw + .6, .12, fd / 2 * 1.1, H.mat('#94a3b8', { r: .5, m: .3 }), 0, 7.9, cz + s * fd / 4); r.rotation.x = s * .2; P.roof.add(r); } S.add(P.roof);
    } else {
      const floors = arch === 'block' ? 5 : 2, fh = arch === 'block' ? 3 : 2.8;
      P.basement = H.box(fw, 1, fd, conc, 0, 0, cz); S.add(P.basement);
      P.floors = [];
      const raw = H.mat('#b8aa96', { r: .9 }), fin = winMat(arch === 'block' ? '#e9e4da' : '#f1ece2', arch === 'block' ? 8 : 4, 1);
      for (let i = 0; i < floors; i++) { const f = H.box(fw, fh, fd, raw, 0, 0, cz); f.userData.fin = fin; f.userData.raw = raw; S.add(f); P.floors.push(f); }
      P.fh = fh;
      if (arch === 'block') P.roof = H.box(fw + .4, .4, fd + .4, H.mat('#6b7280', { r: .8 }), 0, 0, cz);
      else { P.roof = H.prof([[-fd / 2 - .6, 0], [fd / 2 + .6, 0], [0, 3]], fw + .8, H.mat('#9b3d2c', { r: .7 }), .04); P.roof.rotation.y = Math.PI / 2; P.roof.position.z = cz; }
      S.add(P.roof);
      // lešenie
      P.scaf = new T.Group(); const sm = H.mat('#c0c6cc', { r: .4, m: .6 });
      const sh = floors * fh + 1;
      for (let i = 0; i <= 6; i++) { const x = -fw / 2 - .8 + i * (fw + 1.6) / 6; for (const s of [-1, 1]) P.scaf.add(H.box(.06, sh, .06, sm, x, sh / 2, cz + s * (fd / 2 + .8))); }
      for (let y = 2; y < sh; y += 2) for (const s of [-1, 1]) P.scaf.add(H.box(fw + 1.6, .08, .9, H.mat('#a0743e', { r: .9 }), 0, y, cz + s * (fd / 2 + .6)));
      S.add(P.scaf);
      if (arch === 'block') { // vežový žeriav
        const tc = new T.Group(); tc.position.set(-17, 0, -6); const ym = H.mat('#eab308', { r: .5, m: .3 });
        tc.add(H.box(1.6, 24, 1.6, ym, 0, 12, 0)); const jib = new T.Group(); jib.position.y = 24.4; jib.add(H.box(32, .9, .9, ym, 8, 0, 0)); jib.add(H.box(3, 2.2, 2.2, H.mat('#6b7280'), -7, -.6, 0)); jib.add(H.box(2, 1.8, 1.8, H.mat('#9ca3af'), 0, -1.4, 0));
        const tr = new T.Group(); tr.position.set(18, -.5, 0); tr.add(H.cyl(.03, .03, 1, H.M.dark(), 0, -.5, 0, 5)); tr.add(H.box(1.4, .4, 1.4, H.mat('#9ca3af'), 0, -1.2, 0)); jib.add(tr); P.tcHook = tr;
        tc.add(jib); P.tcJib = jib; S.add(tc);
      }
    }
  }
  if (arch === 'garden') {
    P.pond = new T.Group(); const r = A.pond;
    const wall = new T.Mesh(new T.CylinderGeometry(r, r * .8, 1, 24, 1, true), new T.MeshStandardMaterial({ color: 0x7a5c3e, roughness: .95, side: T.BackSide })); P.pond.add(wall); P.pondWall = wall;
    const fl = new T.Mesh(new T.CircleGeometry(r * .8, 24), dirtD); fl.rotation.x = -Math.PI / 2; P.pond.add(fl); P.pondFloor = fl;
    const wt = new T.Mesh(new T.CircleGeometry(r * .95, 24), H.mat('#3b82a6', { r: .15, m: .2 })); wt.rotation.x = -Math.PI / 2; P.pond.add(wt); P.water = wt;
    P.pond.position.set(0, 0, 2); S.add(P.pond);
    const cover = new T.Mesh(new T.CircleGeometry(r, 24), H.mat('#7d9a5c', { r: .95 })); cover.rotation.x = -Math.PI / 2; cover.position.set(0, .03, 2); S.add(cover); P.pondCover = cover;
    P.bushes = []; for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; const b = new T.Mesh(new T.SphereGeometry(.8, 8, 6), H.mat('#4d7c3a', { r: .9 })); b.position.set(Math.cos(a) * 7.5, .5, 2 + Math.sin(a) * 6); b.castShadow = true; S.add(b); P.bushes.push(b); }
    P.lawn = new T.Group(); rectRing(P.lawn, [-12, -7, 12, 11], [-r - .3, 2 - r - .3, r + .3, 2 + r + .3], .035, H.mat('#86a865', { r: .95 })); S.add(P.lawn);
  }
  if (arch === 'road' || arch === 'parking') {
    const isR = arch === 'road';
    const [x0, x1, w] = isR ? A.strip : [-A.area[0] / 2, A.area[0] / 2, A.area[1]];
    const z = 2, L = x1 - x0;
    P.strip = { x0, x1, w, z, L };
    const mk = (m, y, h) => { const o = H.box(1, h, w, m, 0, y, z); o.castShadow = false; S.add(o); return o; };
    P.old = mk(asph, .02, .08); P.cut = mk(H.mat('#5e4430', { r: 1 }), .02, .04); P.gr = mk(grav, .0, .1); P.as = mk(asph, .06, .1);
    if (isR) { P.lines = new T.Group(); for (let x = x0 + 2; x < x1; x += 6) P.lines.add(H.box(3, .02, .15, H.mat('#f5f5f5'), x, .12, z)); for (const s of [-1, 1]) P.lines.add(H.box(L, .02, .12, H.mat('#f5f5f5'), (x0 + x1) / 2, .12, z + s * (w / 2 - .3))); S.add(P.lines); for (const s of [-1, 1]) S.add(H.box(L, .2, .2, conc, (x0 + x1) / 2, .1, z + s * (w / 2 + .1))); }
    else { P.lines = new T.Group(); for (let i = 0; i <= 10; i++) for (const s of [-1, 1]) P.lines.add(H.box(.12, .02, 5, H.mat('#f5f5f5'), x0 + 1 + i * (L - 2) / 10, .12, z + s * (w / 2 - 3))); S.add(P.lines);
      P.cars = new T.Group(); const cols = ['#b91c1c', '#e5e7eb', '#1f2937', '#2563eb', '#9ca3af', '#065f46'];
      for (let i = 0; i < 7; i++) { const c = window.M3D.build({ cat: 'car', id: ['skoda-octavia', 'vw-passat', 'dacia-duster'][i % 3], color: cols[i % cols.length] }); c.rotation.y = Math.PI / 2 * (i % 2 ? 1 : -1); c.position.set(x0 + 2.5 + i * 3.6, 0, z + (i % 2 ? 6.5 : -6.5)); P.cars.add(c); } S.add(P.cars); }
  }
  if (arch === 'trench') {
    const [x0, x1, w, d] = A.trench; P.tr = { x0, x1, w, d, z: 2 };
    P.trOpen = H.box(1, .03, w, H.mat('#3d2b1c', { r: 1 }), 0, .03, 2); P.trOpen.castShadow = false; S.add(P.trOpen);
    P.trSide = H.box(1, .4, 1.3, H.mat('#80613f', { r: .95 }), 0, .2, 2 + w / 2 + .9); S.add(P.trSide);
    P.trPipe = H.cyl(.25, .25, 1, H.mat('#d97706', { r: .6 }), 0, .1, 2, 12); P.trPipe.rotation.z = Math.PI / 2; S.add(P.trPipe);
    P.trFill = H.box(1, .05, w + .3, H.mat('#8b6c49', { r: .95 }), 0, .03, 2); S.add(P.trFill);
    const ln = H.box(x1 - x0, .03, .25, H.mat('#f59e0b'), (x0 + x1) / 2, .02, 2 - w / 2 - 1.2); S.add(ln);
  }
  if (arch === 'wall') {
    const [x0, x1] = A.wall; P.wl = { x0, x1 };
    const bank = H.prof([[-6, 0], [6, 0], [6, 5], [-1, 5]], x1 - x0 + 20, H.mat('#7d9a5c', { r: .95 }), 0); bank.rotation.y = Math.PI / 2; bank.position.set((x0 + x1) / 2, 0, -11); S.add(bank);
    P.wallSegs = []; for (let x = x0; x < x1; x += 2.5) { const s = H.box(2.4, 3.6, .5, conc, x + 1.25, 1.8, -5.2); S.add(s); P.wallSegs.push(s); }
    P.toe = H.box(x1 - x0, .8, 2.5, dirtD, (x0 + x1) / 2, .4, -6.2); S.add(P.toe);
  }
  if (arch === 'bridge') {
    const [x0, x1] = A.bridge;
    const river = H.box(10, .1, 520, H.mat('#3b82a6', { r: .15, m: .2 }), 0, -2.3, 0); river.castShadow = false; S.add(river);
    for (const s2 of [-1, 1]) { const b = H.prof([[0, 0], [-2 * s2, -2.4], [0, -2.4]], 520, dirtD, 0); b.position.set(s2 * 7, 0, 0); S.add(b); }
    P.oldDeck = H.box(x1 - x0, .7, 8, H.mat('#8d8f8c', { r: .9 }), 0, -.35, 4); S.add(P.oldDeck);
    P.piers = [-3, 3].map(x => { const p = H.box(1.2, 2.6, 6, conc, x, -1.3, 4); S.add(p); return p; });
    P.deck = []; for (let i = 0; i < 8; i++) { const d = H.box((x1 - x0) / 8, .8, 9, conc, x0 + (i + .5) * (x1 - x0) / 8, -.4, 4); S.add(d); P.deck.push(d); }
    P.bAs = H.box(x1 - x0, .1, 7, asph, 0, .06, 4); S.add(P.bAs);
    P.rail = new T.Group(); for (const s of [-1, 1]) P.rail.add(H.box(x1 - x0, .9, .1, H.mat('#9ca3af', { r: .4, m: .6 }), 0, .5, 4 + s * 4.3)); S.add(P.rail);
  }
  if (arch === 'grading') { P.mounds = []; for (let i = 0; i < 7; i++) { const m = heapMesh('#8b6b46'); S.add(m); P.mounds.push([m, -16 + i * 5.3, -4 + (i % 3) * 5, 4 + (i % 2) * 1.5]); } }
  if (arch === 'quarry') { P.qh = [['#a8a29e', -14, -11, 5.5], ['#d6c7a1', -2, -13, 4.5], ['#8b8f94', 12, -11, 5]].map(([c, x, z, r]) => { const m = heapMesh(c); setHeap(m, 1, x, z, r); S.add(m); return m; }); }
  return R;
}

// ---------- herci (stroje, sklápače, robotníci) ----------
function place(o, x, z, yaw) { o.position.set(x, 0, z); o.rotation.y = yaw; return o; }
// cesta sklápača: z verejnej cesty bránou dnu, pozdĺž zadnej strany a von druhou bránou
const TPATH = [[-200, 29], [-26, 29], [-22, 24], [-22, -10], [-18, -14], [18, -14], [22, -10], [22, 24], [26, 29], [200, 29]];
function pathInfo(P) { const c = [0]; for (let i = 1; i < P.length; i++) c.push(c[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); return c; }
const TCUM = pathInfo(TPATH), TLEN = TCUM[TCUM.length - 1];
function atPath(s) {
  s = clamp(s, 0, TLEN); let i = 1; while (i < TCUM.length - 1 && TCUM[i] < s) i++;
  const a = TPATH[i - 1], b = TPATH[i], f = (s - TCUM[i - 1]) / ((TCUM[i] - TCUM[i - 1]) || 1);
  return [lerp(a[0], b[0], f), lerp(a[1], b[1], f), Math.atan2(-(b[1] - a[1]), b[0] - a[0])];
}
const S_LOAD = TCUM[4] + 18; // miesto nakládky (x ≈ 0, z = -14)

function syncActors(R, st) {
  const S = R.S, A = R.actors;
  const want = st.actors || {};
  const key = o => o ? JSON.stringify(o.spec) : '';
  for (const k of ['dig', 'loader', 'dozer', 'roller', 'crane']) {
    const w = want[k];
    if (key(w) !== (A[k] && A[k].key)) {
      if (A[k]) { S.remove(A[k].obj); A[k] = null; }
      if (w) { const obj = window.M3D.build(w.spec); if (obj) { S.add(obj); A[k] = { key: key(w), obj, rig: obj.userData.rig || {}, t: Math.random() * 10 }; } }
    }
    if (A[k]) A[k].on = !!(w && w.on);
  }
  // sklápače
  const tw = want.tippers || [];
  const tk = tw.map(t => JSON.stringify(t.spec)).join('|');
  if (tk !== R.tkey) {
    R.trucks.forEach(t => S.remove(t.obj)); R.trucks = [];
    tw.slice(0, 4).forEach((t, i) => { const obj = window.M3D.build(t.spec); if (!obj) return; S.add(obj); R.trucks.push({ obj, rig: obj.userData.rig || {}, s: -i * 22, st: 'in', load: t.mode === 'deliver' ? 1 : 0, wait: i * 6, mode: t.mode || 'haul' }); });
    R.tkey = tk;
  }
  R.truckOn = !!want.tipOn;
  // robotníci
  const nW = want.workers || 0;
  while (R.workers.length < nW) { const w = worker(R.workers.length % 3 ? '#f97316' : '#facc15'); S.add(w); R.workers.push({ obj: w, p: null, q: null, t: 0, sp: .9 + Math.random() * .6 }); }
  while (R.workers.length > nW) S.remove(R.workers.pop().obj);
  R.workOn = !!want.workOn;
}

// pózy bagra: [natočenie nadstavby, výložník, násada, lopata]
const DIG_KEYS = [[0, 0, 0, 0], [0, -.38, .55, .7], [0, -.3, .75, 1.25], [0, .22, .35, 1.3], [1, .25, .2, 1.3], [1, .25, .1, -.3], [1, .2, .1, -.3], [0, 0, 0, 0]];
const DIG_T = [0, .16, .3, .42, .58, .68, .76, 1];
function digPose(f) { let i = 1; while (i < DIG_T.length - 1 && DIG_T[i] < f) i++; const t = ease(seg(f, DIG_T[i - 1], DIG_T[i])); return DIG_KEYS[i].map((v, j) => lerp(DIG_KEYS[i - 1][j], v, t)); }

function update(R, st, dt, time) {
  const P = R.parts, A = R.A, arch = R.arch;
  // obloha podľa hodiny
  const h = st.hour == null ? 12 : st.hour, day = clamp(Math.min((h - 5) / 2.5, (21 - h) / 2.5));
  const sky = new T.Color().setRGB(lerp(.06, .8, day), lerp(.08, .86, day), lerp(.16, .92, day));
  R.S.background = sky; R.S.fog.color.copy(sky);
  R.sun.intensity = .25 + 2 * day; R.hemi.intensity = .35 + .75 * day;
  R.sun.position.set(40 * Math.cos((h - 6) / 12 * Math.PI) + 10, 30 + 50 * Math.max(.1, day), 30);
  const dig = clamp(st.dig), haul = clamp(st.haul), build = clamp(st.build), gravel = clamp(st.gravel), asphalt = clamp(st.asphalt);
  // jama
  if (P.pitWalls) {
    const D = A.pit[2] * dig * (1 - seg(build, .08, .3) * (arch === 'hall' ? 1 : .85));
    P.pitCover.visible = !!(D < .05); P.pitFloor.position.y = -D;
    P.pitWalls.forEach(w => { w.visible = !!(D >= .05); w.scale.y = Math.max(.01, D); w.position.y = -D / 2; });
  }
  // kopa zeminy
  const hp = A.heap || [12, -10];
  let heapV = arch === 'earth' && st.haulOnly ? 1 - haul : Math.max(0, dig - haul) * (arch === 'house' ? .6 : 1);
  if (arch === 'garden') heapV = dig * .5;
  if (arch === 'trench' || arch === 'road' || arch === 'parking' || arch === 'bridge' || arch === 'quarry' || arch === 'grading') heapV = arch === 'trench' ? 0 : Math.max(0, dig - haul) * .5;
  setHeap(P.heap, heapV, hp[0], hp[1], arch === 'block' || arch === 'hall' || arch === 'earth' ? 7 : 5);
  // materiál
  const mt = st.mats || {};
  setHeap(P.mat.gravel, clamp(mt.gravel || 0), -14, -9, 4.5); P.mat.gravel.position.x = 16; P.mat.gravel.position.z = 8;
  setHeap(P.mat.asphalt, clamp(mt.asphalt || 0), 16, 15, 3.2);
  for (const k of ['pallets', 'steel', 'concrete', 'pipes']) { const g = P.mat[k], n = Math.ceil(clamp(mt[k] || 0) * g.children.length); g.children.forEach((c, i) => { c.visible = !!(i < n); }); }
  // stavba
  if (P.slab) {
    const D = A.pit[2], cz = P.cz;
    P.slab.visible = !!(build > 0 || (arch === 'hall' && dig >= 1 && st.slabEarly));
    const base = arch === 'hall' ? 0 : -D * (1 - seg(build, .08, .3) * .85);
    P.slab.position.y = base + .2;
    if (arch === 'hall') {
      const nc = Math.ceil(seg(build, 0, .35) * P.cols.length); P.cols.forEach((c, i) => { c.visible = !!(i < nc); });
      const nt = Math.ceil(seg(build, .35, .6) * P.truss.length); P.truss.forEach((c, i) => { c.visible = !!(i < nt); });
      const nk = Math.ceil(seg(build, .6, .92) * P.clad.length); P.clad.forEach((c, i) => { c.visible = !!(i < nk); });
      P.roof.visible = !!(build > .8); P.roof.scale.x = Math.max(.01, seg(build, .8, 1)); P.roof.position.x = -(1 - seg(build, .8, 1)) * A.fp[0] / 2;
    } else {
      const fl = P.floors.length, fh = P.fh;
      P.basement.visible = !!(build > 0); const bh = Math.max(.01, (D - .2) * seg(build, .02, .15)); P.basement.scale.y = bh; P.basement.position.y = base + .4 + bh / 2;
      const top0 = base + .4 + (D - .2);
      P.floors.forEach((f, i) => { const a = .15 + i * (.62 / fl), b = a + .62 / fl, g = seg(build, a, b); f.visible = !!(g > 0); f.scale.y = Math.max(.01, g); f.position.y = top0 + i * fh + fh * g / 2; f.material = build > .9 ? f.userData.fin : f.userData.raw; });
      const top = top0 + fl * fh;
      P.roof.visible = !!(build > .78); const rg = seg(build, .78, .9);
      if (arch === 'block') { P.roof.position.y = top + .2; } else { P.roof.position.y = top; P.roof.scale.y = Math.max(.01, rg); }
      P.scaf.visible = !!(build > .15 && build < .97); P.scaf.position.y = top0 - .5 * 0;
      if (P.tcJib) { if (R.workOn && build > 0 && build < 1) P.tcJib.rotation.y = Math.sin(time * .12) * 1.4; P.tcHook.position.x = 10 + Math.sin(time * .3) * 6; }
    }
  }
  if (P.pond) {
    const D = 1.6 * dig; P.pondCover.visible = !!(D < .05); P.pondWall.visible = !!(D >= .05); P.pondWall.scale.y = Math.max(.01, D); P.pondWall.position.y = -D / 2; P.pondFloor.position.y = -D + .01;
    P.water.visible = !!(dig >= 1 && (st.done || build > .5)); P.water.position.y = -.25;
    P.lawn.visible = !!(st.done || build > .7); P.bushes.forEach((b, i) => { b.visible = !!((st.done || build >= 1) || i < Math.floor(build * 9)); });
  }
  if (P.strip) {
    const { x0, L, z } = P.strip;
    const band = (o, f, y, from = 0) => { o.visible = !!(f - from > .002); if (!o.visible) return; const a = x0 + L * from, b = x0 + L * f; o.scale.x = b - a; o.position.set((a + b) / 2, y, z); };
    const old = st.oldSurface ? 1 : 0;
    // starý povrch zostáva tam, kde sa ešte nekopalo
    if (old) band(P.old, 1, .04, dig); else P.old.visible = !!(false);
    band(P.cut, Math.min(dig, 1), .03, gravel); band(P.gr, gravel, .05, asphalt); band(P.as, asphalt, .08);
    if (st.rollerOnly) { P.old.visible = !!(false); band(P.gr, 1, .05, 0); P.gr.material = R.m.grav; band(P.cut, 0, 0); }
    P.lines.visible = !!(asphalt >= 1 || (old && dig === 0));
    if (P.cars) P.cars.visible = !!(!!st.done);
    R.front = x0 + L * (asphalt > 0 ? asphalt : gravel > 0 ? gravel : dig);
    if (st.rollerOnly) R.front = x0 + L * build;
  }
  if (P.tr) {
    const { x0, x1, w, d, z } = P.tr, L = x1 - x0, open1 = x0 + L * dig, pipe1 = x0 + L * Math.max(0, dig - .12), fill1 = x0 + L * Math.max(0, dig - .25) + (st.done ? L : 0);
    const span = (o, a, b, y) => { o.visible = !!(b - a > .05); if (!o.visible) return; o.scale.x = b - a; o.position.x = (a + b) / 2; if (y != null) o.position.y = y; };
    span(P.trOpen, Math.max(x0, fill1 < x1 ? fill1 : x1), open1, .03); span(P.trSide, Math.max(x0, open1 - 18), open1, .2); span(P.trPipe, Math.max(x0, fill1), pipe1); span(P.trFill, x0, Math.min(x1, fill1), .03);
    R.front = open1;
  }
  if (P.wallSegs) { const n = Math.ceil(build * P.wallSegs.length); P.wallSegs.forEach((s, i) => { s.visible = !!(i < n); }); P.toe.scale.y = Math.max(.01, 1 - dig); P.toe.position.y = .4 * (1 - dig); P.toe.visible = !!(dig < 1); R.front = A.wall[0] + (A.wall[1] - A.wall[0]) * (build > 0 ? build : dig); }
  if (P.oldDeck) {
    P.oldDeck.visible = !!(dig < 1); P.oldDeck.scale.x = Math.max(.01, 1 - dig);
    P.piers.forEach(p => { const g = seg(build, 0, .3); p.visible = !!(g > 0); p.scale.y = Math.max(.01, g); p.position.y = -2.5 + 2.6 * g / 2; });
    const nd = Math.ceil(seg(build, .3, .8) * P.deck.length); P.deck.forEach((d, i) => { d.visible = !!(i < nd); });
    P.bAs.visible = !!(asphalt > 0 || build >= 1); P.bAs.scale.x = Math.max(.01, asphalt || 1); P.rail.visible = !!(build > .85);
  }
  if (P.mounds) P.mounds.forEach(([m, x, z, r]) => setHeap(m, Math.max(.04, 1 - (st.done ? 1 : Math.max(dig, build))) * .5, x, z, r));
  animateActors(R, st, dt, time);
}

function animateActors(R, st, dt, time) {
  const A = R.actors, P = R.parts, arch = R.arch;
  const lay = R.A;
  // bager / rýpadlo-nakladač
  if (A.dig) {
    const a = A.dig, o = a.obj, rig = a.rig;
    let bx = 0, bz = -7, yaw = -Math.PI / 2; // pri jame, otočený do jamy (+z)
    if (arch === 'trench' || arch === 'road' || arch === 'parking' || arch === 'wall') { const f = R.front != null ? R.front : 0; bx = clamp(f + 3, -26, 26); bz = arch === 'trench' ? -3.5 : arch === 'wall' ? -1.5 : (P.strip ? P.strip.z - 7 : -3); if (arch === 'wall') yaw = Math.PI / 2; }
    if (arch === 'garden') { bx = 0; bz = -6; }
    if (arch === 'bridge') { bx = -18; bz = 4; yaw = 0; }
    if (arch === 'quarry') { bx = 6; bz = -7; }
    if (arch === 'block') { bz = -10; } if (arch === 'hall') { bz = -13; }
    place(o, bx, bz, yaw);
    const truckHere = R.trucks.some(t => t.st === 'loading');
    if (a.on) a.t += dt;
    const f = (a.t / 7) % 1;
    const [sw, b, s, k] = a.on ? digPose(f) : [0, -.05, .2, .4];
    if (rig.kind === 'dig') {
      const target = truckHere ? Math.PI : Math.PI / 2;
      rig.upper.rotation.y = sw * target; rig.boom.rotation.z = b; rig.stick.rotation.z = s; rig.bucket.rotation.z = -k;
    } else if (rig.kind === 'backhoe') {
      o.rotation.y = yaw + Math.PI; rig.boom.rotation.z = -b * 1.2; rig.stick.rotation.z = -s * .8; rig.bucket.rotation.z = k * .6;
    }
    // vysypanie lopaty do sklápača
    const prev = a.f || 0; a.f = f;
    if (a.on && prev < .7 && f >= .7) { const t = R.trucks.find(x => x.st === 'loading'); if (t) t.load = Math.min(1, t.load + .25); dirtFx(R, o, rig, truckHere); }
  }
  // nakladač
  if (A.loader) {
    const a = A.loader, o = a.obj, rig = a.rig; if (a.on) a.t += dt;
    const f = (a.t / 10) % 1, hx = arch === 'quarry' ? -8 : (lay.heap ? lay.heap[0] : 12), hz = arch === 'quarry' ? -8 : (lay.heap ? lay.heap[1] : -10);
    const tx = 0, tz = -10.5;
    let x, z, yaw, arm = -.35, bk = 0;
    if (!a.on) { x = hx + 6; z = hz + 4; yaw = Math.PI; }
    else if (f < .3) { const g = ease(f / .3); x = lerp(tx, hx + 4, g); z = lerp(tz, hz, g); yaw = Math.atan2(-(hz - tz), (hx + 4) - tx) + Math.PI; arm = -.4; bk = g > .8 ? -.5 : 0; }
    else if (f < .6) { const g = ease((f - .3) / .3); x = lerp(hx + 4, tx, g); z = lerp(hz, tz, g); yaw = Math.atan2(-(hz - tz), (hx + 4) - tx) + Math.PI; arm = lerp(-.3, .55, g); bk = -.5; }
    else if (f < .75) { x = tx; z = tz; yaw = Math.atan2(-(hz - tz), (hx + 4) - tx) + Math.PI; arm = .6; bk = lerp(-.5, .8, ease((f - .6) / .15)); }
    else { x = tx; z = tz; yaw = Math.atan2(-(hz - tz), (hx + 4) - tx) + Math.PI; arm = lerp(.6, -.35, ease((f - .75) / .25)); bk = lerp(.8, 0, (f - .75) / .25); }
    place(o, x, z, yaw); if (rig.arms) { rig.arms.rotation.z = arm; rig.bucket.rotation.z = -bk - arm; }
    const prev = a.f || 0; a.f = f; if (a.on && prev < .7 && f >= .7) { const t = R.trucks.find(q => q.st === 'loading'); if (t) t.load = Math.min(1, t.load + .34); }
  }
  // buldozér
  if (A.dozer) { const a = A.dozer; if (a.on) a.t += dt; const f = (a.t / 16) % 1, dir = f < .5 ? 1 : -1, g = ease(f < .5 ? f * 2 : (f - .5) * 2); const x = dir > 0 ? lerp(-18, 16, g) : lerp(16, -18, g); place(a.obj, a.on ? x : -22, a.on ? 1 + Math.sin(a.t * .07) * 4 : 12, dir > 0 ? 0 : 0); }
  // valec
  if (A.roller) { const a = A.roller; if (a.on) a.t += dt; const f = (a.t / 12) % 1, g = ease(f < .5 ? f * 2 : 2 - f * 2); const c = R.front != null ? R.front : 0; const z = P.strip ? P.strip.z + (Math.floor(a.t / 12) % 2 ? 1.6 : -1.6) : 2; place(a.obj, a.on ? clamp(c - 10 + g * 9, -22, 22) : -14, a.on ? z : 12, 0); }
  // autožeriav
  if (A.crane) {
    const a = A.crane, o = a.obj, rig = a.rig; if (a.on) a.t += dt;
    place(o, arch === 'hall' ? -10 : arch === 'bridge' ? -20 : -8, arch === 'hall' ? -16 : arch === 'bridge' ? -6 : -12, arch === 'bridge' ? 0 : Math.PI);
    if (rig.upper) {
      const f = (a.t / 16) % 1; let yw = 0, el = .5, cl = 2;
      if (a.on) { if (f < .2) { yw = 0; cl = lerp(2, 6, ease(f / .2)); } else if (f < .3) cl = lerp(6, 2, ease((f - .2) / .1)); else if (f < .5) { yw = ease((f - .3) / .2) * 1.6; cl = 2; } else if (f < .65) { yw = 1.6; cl = lerp(2, 5, ease((f - .5) / .15)); } else if (f < .75) { yw = 1.6; cl = lerp(5, 2, ease((f - .65) / .1)); } else { yw = lerp(1.6, 0, ease((f - .75) / .25)); } el = .55; }
      rig.upper.rotation.y = yw; rig.boom.rotation.z = el; rig.hook.rotation.z = -el; rig.setCable(cl);
    }
  }
  // sklápače
  for (const t of R.trucks) {
    const rig = t.rig;
    if (!R.truckOn) { const [x, z, yw] = atPath(TCUM[3] + 6 + R.trucks.indexOf(t) * 11); place(t.obj, x, z, yw); if (rig.setLoad) rig.setLoad(t.load); if (rig.bed) rig.bed.rotation.z = 0; continue; }
    if (t.st === 'away') { t.wait -= dt; t.obj.visible = !!(false); if (t.wait <= 0) { t.st = 'in'; t.s = 0; t.obj.visible = !!(true); t.load = t.mode === 'deliver' ? 1 : 0; } continue; }
    t.obj.visible = !!(true);
    const v = 9; // m/s
    if (t.st === 'in') {
      const ahead = R.trucks.filter(q => q !== t && (q.st === 'in' || q.st === 'loading' || q.st === 'dump') && q.s > t.s).reduce((m, q) => Math.min(m, q.s), Infinity);
      const stopAt = Math.min(S_LOAD, ahead - 12);
      t.s = Math.min(stopAt, t.s + v * dt * (t.s > S_LOAD - 30 ? .45 : 1));
      if (t.s >= S_LOAD - .01) { t.st = t.mode === 'deliver' ? 'dump' : 'loading'; t.tt = 0; }
    } else if (t.st === 'loading') {
      if (!A.dig && !A.loader) t.load = Math.min(1, t.load + dt * .08);
      if (t.load >= 1) { t.st = 'out'; }
    } else if (t.st === 'dump') {
      t.tt += dt; const g = t.tt < 3 ? ease(t.tt / 3) : t.tt < 5 ? 1 : 1 - ease((t.tt - 5) / 2.5);
      if (rig.bed) rig.bed.rotation.z = g * .75; if (t.tt > 3.5) t.load = Math.max(0, t.load - dt * .6);
      if (t.tt > 7.5) { if (rig.bed) rig.bed.rotation.z = 0; t.st = 'out'; }
    } else if (t.st === 'out') {
      t.s += v * dt * (t.s < S_LOAD + 25 ? .5 : 1); if (t.s >= TLEN) { t.st = 'away'; t.wait = 4 + Math.random() * 6; }
    }
    const [x, z, yw] = atPath(t.s); place(t.obj, x, z, yw);
    if (rig.setLoad) rig.setLoad(t.load);
  }
  // robotníci
  const fp = R.A.fp, cz = (R.parts.cz || 2);
  for (const w of R.workers) {
    const box = fp ? [-(fp[0] / 2 + 1.5), fp[0] / 2 + 1.5, cz - fp[1] / 2 - 1.5, cz + fp[1] / 2 + 1.5] : [-14, 14, -6, 10];
    if (!w.p) { w.p = [lerp(box[0], box[1], Math.random()), lerp(box[2], box[3], Math.random())]; w.q = w.p.slice(); }
    if (R.workOn) {
      const dx = w.q[0] - w.p[0], dz = w.q[1] - w.p[1], d = Math.hypot(dx, dz);
      if (d < .2) { w.t -= dt; if (w.t <= 0) { const side = Math.floor(Math.random() * 4); w.q = side < 2 ? [lerp(box[0], box[1], Math.random()), side ? box[2] : box[3]] : [side === 2 ? box[0] : box[1], lerp(box[2], box[3], Math.random())]; w.t = 2 + Math.random() * 4; } }
      else { const st2 = Math.min(d, w.sp * dt); w.p[0] += dx / d * st2; w.p[1] += dz / d * st2; w.obj.rotation.y = Math.atan2(-dz, dx) + Math.PI / 2; w.obj.position.y = Math.abs(Math.sin(time * 9 * w.sp)) * .05; }
    }
    w.obj.position.x = w.p[0]; w.obj.position.z = w.p[1];
  }
  // prach / zemina
  for (let i = R.fx.length - 1; i >= 0; i--) { const p = R.fx[i]; p.life -= dt; p.v.y -= 9.8 * dt; p.o.position.addScaledVector(p.v, dt); if (p.life <= 0 || p.o.position.y < 0) { R.S.remove(p.o); R.fx.splice(i, 1); } }
}
function dirtFx(R, o, rig) {
  if (!rig.bucket) return;
  const w = new T.Vector3(); rig.bucket.getWorldPosition(w);
  const m = H.mat('#7a5c3e', { r: 1 });
  for (let i = 0; i < 8; i++) { const c = H.box(.25, .25, .25, m, w.x + (Math.random() - .5), w.y - .5, w.z + (Math.random() - .5)); c.castShadow = false; R.S.add(c); R.fx.push({ o: c, v: new T.Vector3((Math.random() - .5) * 1.5, -1 - Math.random(), (Math.random() - .5) * 1.5), life: 1.2 }); }
}

// ---------- prehliadač ----------
function mount(el, getState) {
  if (!window.M3D || !window.M3D.ok()) return null;
  H = window.M3D.h(); T = H.T;
  const rr = new T.WebGLRenderer({ antialias: true });
  const lowEnd = (navigator.hardwareConcurrency || 4) <= 4 && /Android/i.test(navigator.userAgent);
  rr.setPixelRatio(Math.min(lowEnd ? 1.25 : 2, window.devicePixelRatio || 1)); rr.outputColorSpace = T.SRGBColorSpace; rr.toneMapping = T.ACESFilmicToneMapping; rr.toneMappingExposure = 1.0;
  rr.shadowMap.enabled = true; rr.shadowMap.type = T.PCFShadowMap;
  const cv = rr.domElement; cv.className = 's3d-cv'; el.appendChild(cv);
  let st = getState(); let R = buildScene(st); syncActors(R, st);
  if (lowEnd) R.sun.shadow.mapSize.set(1024, 1024);
  const cam = new T.PerspectiveCamera(42, 1.6, .5, 600);
  let yaw = .75, pitch = .5, dist = 44, auto = true, idle = 0, alive = true, last = 0, poll = 0, time = 0;
  const tgt = new T.Vector3(0, 0, 2);
  const size = () => { const w = el.clientWidth || 600, h = el.clientHeight || 360; rr.setSize(w, h, false); cv.style.width = '100%'; cv.style.height = '100%'; cam.aspect = w / h; cam.updateProjectionMatrix(); };
  size(); const ro = new ResizeObserver(size); ro.observe(el);
  const ptr = new Map(); let pinch = 0, drag = null;
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); auto = false; if (ptr.size === 1) drag = [e.clientX, e.clientY, yaw, pitch]; if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } });
  cv.addEventListener('pointermove', e => { if (!ptr.has(e.pointerId)) return; ptr.set(e.pointerId, [e.clientX, e.clientY]); if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) dist = clamp(dist * pinch / d, 22, 140); pinch = d; } else if (drag) { yaw = drag[2] - (e.clientX - drag[0]) * .008; pitch = clamp(drag[3] + (e.clientY - drag[1]) * .005, .18, 1.35); } });
  const up = e => { ptr.delete(e.pointerId); if (ptr.size < 2) pinch = 0; if (!ptr.size) { drag = null; idle = performance.now(); } };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); dist = clamp(dist * (e.deltaY > 0 ? 1.1 : .9), 22, 140); auto = false; idle = performance.now(); }, { passive: false });
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function loop(t) {
    if (!alive) return;
    if (!el.isConnected) { api.destroy(); return; }
    const dt = last ? Math.min(.1, (t - last) / 1000) : 0; last = t;
    poll -= dt; if (poll <= 0) { poll = .5; const ns = getState(); if (ns.arch !== st.arch) { dispose(); R = buildScene(ns); } st = ns; syncActors(R, st); }
    const sdt = st.paused ? 0 : dt * (st.mult || 1); time += sdt;
    if (!auto && !ptr.size && idle && t - idle > 6000) auto = true;
    if (auto && !reduce) yaw += dt * .05;
    update(R, st, sdt, time);
    cam.position.set(tgt.x + Math.cos(yaw) * Math.cos(pitch) * dist, tgt.y + Math.sin(pitch) * dist, tgt.z + Math.sin(yaw) * Math.cos(pitch) * dist); cam.lookAt(tgt);
    rr.render(R.S, cam);
    requestAnimationFrame(loop);
  }
  function dispose() { R.S.traverse(n => { if (n.geometry) n.geometry.dispose(); }); }
  requestAnimationFrame(loop);
  const api = { destroy() { if (!alive) return; alive = false; ro.disconnect(); dispose(); rr.dispose(); if (rr.forceContextLoss) rr.forceContextLoss(); cv.remove(); } };
  return api;
}
window.SITE3D = { mount };
})();
