/* Dispečer SK – vektorová mapa Slovenska (SVG) s posunom a priblížením. */
(function () {
'use strict';
const G = window.GEO;
const BB = G.bbox, LON0 = BB[0], LAT1 = BB[3], KX = 0.661 * 200, KY = 200;
const W = Math.round((BB[2] - LON0) * KX), H = Math.round((LAT1 - BB[1]) * KY);
const SK0 = [(16.55 - LON0) * KX, (LAT1 - 49.75) * KY], SKW = (22.85 - 16.55) * KX, SKH = (49.75 - 47.55) * KY;
const SKVB = [SK0[0] - SKW * 0.02, SK0[1] - SKH * 0.04, SKW * 1.04, SKH * 1.08];
const SKK = ['BA', 'TT', 'NR', 'TN', 'ZA', 'BB', 'PO', 'KE'];
const px = p => [(p[0] - LON0) * KX, (LAT1 - p[1]) * KY];
const f1 = n => Math.round(n * 10) / 10;
const path = (pts, close) => 'M' + pts.map(p => { const q = px(p); return f1(q[0]) + ',' + f1(q[1]); }).join('L') + (close ? 'Z' : '');
const NS = 'http://www.w3.org/2000/svg';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let STATIC = null;
function staticSvg() {
  if (STATIC) return STATIC;
  let s = '';
  s += `<rect class="m-sea" x="0" y="0" width="${W}" height="${H}"/>`;
  for (const c of G.countries) if (c.id !== 'SVK') s += `<path class="m-other" d="${c.r.map(r => path(r, true)).join('')}"/>`;
  const sk = G.countries.find(c => c.id === 'SVK');
  s += `<path class="m-land" d="${sk.r.map(r => path(r, true)).join('')}"/>`;
  s += `<g class="m-kraje">${G.kraje.map(k => `<path d="${k.r.map(r => path(r, true)).join('')}"><title>${esc(k.n)}</title></path>`).join('')}</g>`;
  s += `<clipPath id="bbclip"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath><g clip-path="url(#bbclip)">`;
  s += `<g class="m-water">${G.lakes.map(l => `<path class="lake" d="${path(l, true)}"/>`).join('')}${G.rivers.map(r => `<path class="${r.big ? 'big' : ''}" d="${path(r.p)}"/>`).join('')}</g>`;
  const byCls = [[], [], []];
  G.graph.e.forEach(e => byCls[e[3]].push(e));
  s += `<g class="m-roads">${[0, 1, 2].map(c => `<path class="r${c}" d="${byCls[c].filter(e => e[4] !== '·').map(e => path(e[5])).join('')}"/>`).join('')}<path class="rl" d="${G.graph.e.filter(e => e[4] === '·').map(e => path(e[5])).join('')}"/></g>`;
  s += `</g>`;
  s += `<path class="m-border" d="${sk.r.map(r => path(r, true)).join('')}"/>`;
  // označenia diaľnic
  const shields = [['D1', 17.55, 48.42], ['D1', 18.30, 49.06], ['D1', 19.90, 49.05], ['D1', 20.95, 48.98], ['D2', 17.08, 48.40], ['R1', 18.55, 48.37], ['R1', 19.05, 48.65], ['D4', 17.13, 48.08], ['R2', 19.40, 48.47]];
  s += `<g class="m-shields">${shields.map(([t, lo, la]) => { const q = px([lo, la]); return `<g transform="translate(${f1(q[0])},${f1(q[1])})"><rect x="-9" y="-6" width="18" height="12" rx="2"/><text y="3.6">${t}</text></g>`; }).join('')}</g>`;
  STATIC = s;
  return s;
}
const COUNTRY_LABELS = [['Česko', 17.35, 49.55, 1], ['Poľsko', 20.0, 49.62, 1], ['Maďarsko', 19.4, 47.75, 1], ['Rakúsko', 16.75, 47.9, 1], ['Ukrajina', 22.62, 48.55, 1],
  ['ČESKO', 15.2, 49.85, 0], ['POĽSKO', 19.3, 51.7, 0], ['MAĎARSKO', 19.8, 46.95, 0], ['RAKÚSKO', 14.0, 47.45, 0], ['NEMECKO', 10.8, 50.9, 0], ['SLOVINSKO', 14.6, 46.3, 0], ['CHORVÁTSKO', 16.6, 45.9, 0], ['RUMUNSKO', 22.6, 46.6, 0], ['UKRAJINA', 22.9, 49.2, 0], ['SLOVENSKO', 19.6, 48.75, 0]];

function MapView(el, opts = {}) {
  el.classList.add('mapview');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Mapa Slovenska a strednej Európy">${staticSvg()}<g class="m-labels"></g><g class="m-routes"></g><g class="m-sites"></g><g class="m-units"></g></svg>
  <div class="map-tools"><button type="button" data-z="in" aria-label="Priblížiť">+</button><button type="button" data-z="out" aria-label="Oddialiť">−</button><button type="button" data-z="reset" aria-label="Celé Slovensko" title="Slovensko">SK</button><button type="button" data-z="eu" aria-label="Stredná Európa" title="Stredná Európa">EU</button></div>`;
  const svg = el.querySelector('svg');
  const gL = svg.querySelector('.m-labels'), gR = svg.querySelector('.m-routes'), gS = svg.querySelector('.m-sites'), gU = svg.querySelector('.m-units');
  let vb = SKVB.slice();
  const asp = () => (svg.clientWidth && svg.clientHeight) ? svg.clientHeight / svg.clientWidth : SKVB[3] / SKVB[2];
  function fit(box) { const a = asp(); let w = box[2], h = box[3]; if (h / w > a) w = h / a; else h = w * a; vb = [box[0] + box[2] / 2 - w / 2, box[1] + box[3] / 2 - h / 2, w, h]; }
  let data = { units: [], routes: [], sites: [], events: [] };
  const scale = () => vb[2] / (svg.clientWidth || W);
  function apply() {
    svg.setAttribute('viewBox', vb.map(f1).join(' '));
    drawLabels(); drawDynamic();
  }
  function clampVb() {
    const minW = SKW / 14;
    vb[2] = Math.max(minW, Math.min(W * 1.05, vb[2])); vb[3] = vb[2] * asp();
    vb[0] = Math.max(-W * 0.1, Math.min(W * 1.1 - vb[2], vb[0]));
    vb[1] = Math.max(-H * 0.1, Math.min(H * 1.1 - vb[3], vb[1]));
  }
  function zoomAt(f, cx, cy) {
    const nw = vb[2] / f;
    vb[0] = cx - (cx - vb[0]) * (nw / vb[2]); vb[1] = cy - (cy - vb[1]) * (nw / vb[2]);
    vb[2] = nw; vb[3] = nw * asp(); clampVb(); apply();
  }
  function toSvg(clientX, clientY) {
    const r = svg.getBoundingClientRect();
    // preserveAspectRatio meet: vypočítaj mierku
    const s = Math.max(vb[2] / r.width, vb[3] / r.height);
    const ox = (r.width - vb[2] / s) / 2, oy = (r.height - vb[3] / s) / 2;
    return [vb[0] + (clientX - r.left - ox) * s, vb[1] + (clientY - r.top - oy) * s];
  }
  function drawLabels() {
    const s = scale(), z = SKW / vb[2];
    const fs = 11.5 * s, small = 10.5 * s;
    let h = '';
    for (const c of G.cities) {
      const [x, y] = px([c[2], c[3]]);
      const ext = !SKK.includes(c[4]);
      if (x < vb[0] - 40 * s || x > vb[0] + vb[2] + 40 * s || y < vb[1] - 40 * s || y > vb[1] + vb[3] + 40 * s) continue;
      if (!ext && z < 0.45 && c[5] < 70) continue;
      const show = ext ? (c[5] >= 900 || (c[5] >= 250 && z > 0.6) || (c[5] >= 90 && z > 1.4) || z > 2.6) : (c[5] >= 50 && z > 0.45) || (c[5] >= 25 && z > 1.5) || z > 2.4;
      if (ext && !show && z < 1.2) continue;
      const hq = opts.hq && opts.hq() === c[0];
      h += `<circle class="m-city${hq ? ' hq' : ''}${ext ? ' ext' : ''}" cx="${f1(x)}" cy="${f1(y)}" r="${f1((hq ? 4.2 : c[5] >= 50 ? 3 : 2.2) * s)}"/>`;
      if (show || hq) h += `<text class="m-city-l${c[5] >= 50 ? ' big' : ''}" x="${f1(x + 5 * s)}" y="${f1(y - 4 * s)}" font-size="${f1(c[5] >= 50 ? fs : small)}">${esc(c[1])}${hq ? ' · sídlo' : ''}</text>`;
    }
    for (const [n, lo, la, near] of COUNTRY_LABELS) { if ((near === 1) !== (z >= 0.75)) continue; const [x, y] = px([lo, la]); h += `<text class="m-country${near ? '' : ' far'}" x="${f1(x)}" y="${f1(y)}" font-size="${f1((near ? 12 : 13) * s)}">${n}</text>`; }
    gL.innerHTML = h;
    svg.querySelectorAll('.m-shields g').forEach(g => {
      const t = g.getAttribute('transform').replace(/ scale\(.*\)/, '');
      g.setAttribute('transform', t + ` scale(${f1(s * 100) / 100})`);
      g.style.display = z > 1.2 && z < 30 ? '' : 'none';
    });
  }
  function drawDynamic() {
    const s = scale();
    gR.innerHTML = data.routes.map(r => `<path class="m-route ${r.cls || ''}" d="${path(r.pts)}"/>`).join('');
    gS.innerHTML = data.sites.map(t => { const [x, y] = px(t.p); const r = 6.5 * s; return `<g class="m-site ${t.cls || ''}" data-kind="site" data-id="${t.id}" transform="translate(${f1(x)},${f1(y)})"><rect x="${f1(-r)}" y="${f1(-r)}" width="${f1(2 * r)}" height="${f1(2 * r)}" rx="${f1(1.5 * s)}"/><path d="M${f1(-r * 0.55)},${f1(r * 0.45)}L0,${f1(-r * 0.55)}L${f1(r * 0.55)},${f1(r * 0.45)}Z"/><title>${esc(t.title)}</title></g>`; }).join('');
    gS.innerHTML += (data.events || []).map(t => { const [x, y] = px(t.p); const r = 6 * s; return `<g class="m-evt ${t.cls || ''}" transform="translate(${f1(x + 9 * s)},${f1(y - 9 * s)})"><path d="M0,${f1(-r)}L${f1(r)},${f1(r * 0.8)}L${f1(-r)},${f1(r * 0.8)}Z"/><text y="${f1(r * 0.55)}" text-anchor="middle" font-size="${f1(7 * s)}">!</text><title>${esc(t.title)}</title></g>`; }).join('');
    gU.innerHTML = data.units.map(u => { const [x, y] = px(u.p); const r = (u.sel ? 9 : 7.5) * s; return `<g class="m-unit ${u.cls}${u.sel ? ' sel' : ''}" data-kind="${u.kind}" data-id="${u.id}" transform="translate(${f1(x)},${f1(y)})"><circle r="${f1(r)}"/><text y="${f1(3.4 * s)}" font-size="${f1(9 * s)}">${esc(u.label)}</text><title>${esc(u.title)}</title></g>`; }).join('');
  }
  // ovládanie
  el.querySelector('.map-tools').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const cx = vb[0] + vb[2] / 2, cy = vb[1] + vb[3] / 2;
    if (b.dataset.z === 'in') zoomAt(1.6, cx, cy); else if (b.dataset.z === 'out') zoomAt(1 / 1.6, cx, cy); else if (b.dataset.z === 'eu') { fit([0, 0, W, H]); apply(); } else { fit(SKVB); apply(); }
  });
  svg.addEventListener('wheel', e => { e.preventDefault(); const [x, y] = toSvg(e.clientX, e.clientY); zoomAt(e.deltaY < 0 ? 1.25 : 0.8, x, y); }, { passive: false });
  const ptrs = new Map(); let pinch = null, moved = false, downAt = null;
  svg.addEventListener('pointerdown', e => { svg.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); moved = false; downAt = [e.clientX, e.clientY]; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), vb: vb.slice() }; } });
  svg.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId)) return;
    const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) moved = true;
    if (ptrs.size === 2 && pinch) {
      const [a, b] = [...ptrs.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const mid = toSvg((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); zoomAt(d / pinch.d, mid[0], mid[1]); pinch.d = d; return;
    }
    if (ptrs.size === 1 && moved) {
      const s = Math.max(vb[2] / svg.clientWidth, vb[3] / svg.clientHeight);
      vb[0] -= (e.clientX - prev[0]) * s; vb[1] -= (e.clientY - prev[1]) * s; clampVb();
      svg.setAttribute('viewBox', vb.map(f1).join(' '));
    }
  });
  const up = e => {
    ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null;
    if (!moved && e.type === 'pointerup') {
      const t = document.elementFromPoint(e.clientX, e.clientY);
      const g = t && t.closest('[data-kind]');
      if (g && opts.onSelect) opts.onSelect(g.dataset.kind, +g.dataset.id);
    }
    if (moved) drawLabels();
  };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  svg.addEventListener('dblclick', e => { const [x, y] = toSvg(e.clientX, e.clientY); zoomAt(1.8, x, y); });
  let lastAsp = 0;
  const ro = new ResizeObserver(() => { const a = asp(); if (Math.abs(a - lastAsp) > 0.01) { const cx = vb[0] + vb[2] / 2, cy = vb[1] + vb[3] / 2; if (!lastAsp) fit(SKVB); else { vb[3] = vb[2] * a; vb[0] = cx - vb[2] / 2; vb[1] = cy - vb[3] / 2; } lastAsp = a; svg.setAttribute('viewBox', vb.map(f1).join(' ')); } drawLabels(); drawDynamic(); }); ro.observe(svg);
  apply();
  return {
    el,
    update(d) { data = d; drawDynamic(); },
    focus(p, z = 3) { const [x, y] = px(p); const w = SKW / z; vb = [x - w / 2, y - w * asp() / 2, w, w * asp()]; clampVb(); apply(); },
    destroy() { ro.disconnect(); }
  };
}
window.MapView = MapView;
})();
