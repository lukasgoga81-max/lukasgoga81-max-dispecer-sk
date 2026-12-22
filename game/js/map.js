/* European Industry Simulator – vektorová mapa Európy (SVG) s posunom a priblížením. */
(function () {
'use strict';
const G = window.GEO;
// Projekcia Web Mercator – rovnaká ako reálna a satelitná mapa, aby vozidlá sedeli presne.
const BB = G.bbox, LON0 = BB[0], LAT1 = BB[3], KX = 0.661 * 200, R2D = 180 / Math.PI;
const MY = la => Math.log(Math.tan(Math.PI / 4 + la * Math.PI / 360)) * R2D, MY1 = MY(LAT1);
const px = p => [(p[0] - LON0) * KX, (MY1 - MY(p[1])) * KX];
const unpx = (x, y) => [x / KX + LON0, (2 * Math.atan(Math.exp((MY1 - y / KX) / R2D)) - Math.PI / 2) * R2D];
const W = Math.round((BB[2] - LON0) * KX), H = Math.round((MY1 - MY(BB[1])) * KX);
const EU=G.euView||BB,EU0=px([EU[0],EU[3]]),EU1=px([EU[2],EU[1]]),EUVB=[EU0[0],EU0[1],EU1[0]-EU0[0],EU1[1]-EU0[1]];
const CAPITALS=new Set(G.euCapitals||[]);
const SK0 = px([16.55, 49.75]), SKW = (22.85 - 16.55) * KX, SKH = px([16.55, 47.55])[1] - SK0[1];
const SKVB = [SK0[0] - SKW * 0.02, SK0[1] - SKH * 0.04, SKW * 1.04, SKH * 1.08];
const SKK = ['BA', 'TT', 'NR', 'TN', 'ZA', 'BB', 'PO', 'KE'];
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
  G.graph.e.forEach(e => {if(e[7]?.mode!=='ferry')byCls[e[3]].push(e)});
  s += `<g class="m-roads">${[0, 1, 2].map(c => `<path class="r${c}" d="${byCls[c].filter(e => e[4] !== '·').map(e => path(e[5])).join('')}"/>`).join('')}<path class="rl" d="${G.graph.e.filter(e => e[4] === '·').map(e => path(e[5])).join('')}"/><path class="rferry" d="${G.graph.e.filter(e=>e[7]?.mode==='ferry').map(e=>path(e[5])).join('')}"><title>Modelové trajektové spojenia</title></path></g>`;
  s += `</g>`;
  s += `<path class="m-border" d="${sk.r.map(r => path(r, true)).join('')}"/>`;
  // označenia diaľnic
  const shields = [['D1', 17.55, 48.42], ['D1', 18.30, 49.06], ['D1', 19.90, 49.05], ['D1', 20.95, 48.98], ['D2', 17.08, 48.40], ['R1', 18.55, 48.37], ['R1', 19.05, 48.65], ['D4', 17.13, 48.08], ['R2', 19.40, 48.47]];
  s += `<g class="m-shields">${shields.map(([t, lo, la]) => { const q = px([lo, la]); return `<g transform="translate(${f1(q[0])},${f1(q[1])})"><rect x="-9" y="-6" width="18" height="12" rx="2"/><text y="3.6">${t}</text></g>`; }).join('')}</g>`;
  const euCodes = {AUT:'AT',BEL:'BE',BGR:'BG',HRV:'HR',CYP:'CY',CZE:'CZ',DNK:'DK',EST:'EE',FIN:'FI',FRA:'FR',DEU:'DE',GRC:'GR',HUN:'HU',IRL:'IE',ITA:'IT',LVA:'LV',LTU:'LT',LUX:'LU',MLT:'MT',NLD:'NL',POL:'PL',PRT:'PT',ROU:'RO',SVN:'SI',ESP:'ES',SWE:'SE'};
  for(const c of G.countries)if(euCodes[c.id])KRAJ_PATH[euCodes[c.id]]=c.r.map(r=>path(r,true)).join('');
  for (const k of G.kraje) KRAJ_PATH[k.id] = k.r.map(r => path(r, true)).join('');
  STATIC = s;
  return s;
}
// počasie na mape: animované vzory dažďa, snehu a hmly nad krajmi
const WXDEFS = `<pattern id="wx-dazd" patternUnits="userSpaceOnUse" width="14" height="14"><g><path d="M3 -12l-2 6M10 -5l-2 6M6 2l-2 6M13 9l-2 6M3 2l-2 6M10 9l-2 6" stroke="#3b82f6" stroke-width="1.1" stroke-linecap="round" opacity=".75"/><animateTransform attributeName="transform" type="translate" from="0 0" to="0 14" dur=".55s" repeatCount="indefinite"/></g></pattern>
<pattern id="wx-sneh" patternUnits="userSpaceOnUse" width="16" height="16"><g fill="#fff" stroke="#94a3b8" stroke-width=".4"><circle cx="3" cy="-12" r="1.5"/><circle cx="11" cy="-6" r="1.2"/><circle cx="7" cy="2" r="1.5"/><circle cx="14" cy="9" r="1.1"/><circle cx="3" cy="4" r="1.5"/><circle cx="11" cy="10" r="1.2"/><animateTransform attributeName="transform" type="translate" from="0 0" to="0 16" dur="2.6s" repeatCount="indefinite"/></g></pattern>
<pattern id="wx-polado" patternUnits="userSpaceOnUse" width="18" height="18"><path d="M4 4l3 3M7 4l-3 3M13 12l3 3M16 12l-3 3" stroke="#0ea5e9" stroke-width="1" opacity=".7"/></pattern>`;
const KRAJ_PATH = {};
const COUNTRY_LABELS = [['Česko', 17.35, 49.55, 1], ['Poľsko', 20.0, 49.62, 1], ['Maďarsko', 19.4, 47.75, 1], ['Rakúsko', 16.75, 47.9, 1], ['Ukrajina', 22.62, 48.55, 1],
  ['ČESKO', 15.2, 49.85, 0], ['POĽSKO', 19.3, 51.7, 0], ['MAĎARSKO', 19.8, 46.95, 0], ['RAKÚSKO', 14.0, 47.45, 0], ['NEMECKO', 10.8, 50.9, 0], ['SLOVINSKO', 14.6, 46.3, 0], ['CHORVÁTSKO', 16.6, 45.9, 0], ['RUMUNSKO', 22.6, 46.6, 0], ['UKRAJINA', 22.9, 49.2, 0], ['SLOVENSKO', 19.6, 48.75, 0]];
if(G.countryLabels){COUNTRY_LABELS.splice(5,Infinity,...G.countryLabels.map(([n,x,y])=>[n,x,y,0]));}

// Reálna (OpenFreeMap / OpenStreetMap) a satelitná (EOX Sentinel-2 cloudless 2016) mapa cez MapLibre.
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const SAT_URL = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg';
const SAT_ATTR = '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless – s2maps.eu</a> by <a href="https://eox.at" target="_blank" rel="noopener">EOX IT Services GmbH</a> (Contains modified Copernicus Sentinel data 2016 &amp; 2017)';
const LAYERS = [['game', 'Herná'], ['real', 'Mapa'], ['sat', 'Satelit']];
let LIBP = null;
function loadLib() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  if (LIBP) return LIBP;
  LIBP = new Promise((res, rej) => {
    if (!document.querySelector('link[data-ml]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/maplibre-gl.css'; l.dataset.ml = '1'; document.head.appendChild(l); }
    const sc = document.createElement('script'); sc.src = 'js/vendor/maplibre-gl.js';
    sc.onload = () => window.maplibregl ? res(window.maplibregl) : rej(new Error('maplibre')); sc.onerror = () => { LIBP = null; rej(new Error('maplibre')); };
    document.head.appendChild(sc);
  });
  return LIBP;
}
function getLayer() { try { const v = localStorage.getItem('dsk-maplayer'); return LAYERS.some(l => l[0] === v) ? v : 'game'; } catch (e) { return 'game'; } }
function setLayerPref(v) { try { localStorage.setItem('dsk-maplayer', v); } catch (e) { /* */ } }
const NAME_SK = ['coalesce', ['get', 'name:sk'], ['get', 'name'], ['get', 'name_en']];
const SAT_KEEP = /^(road|bridge|tunnel)_(motorway|trunk_primary|secondary_tertiary)(_casing)?$|^boundary_[23]$/;
function styleFor(ml, kind) {
  const st = ml.getStyle(); if (!st) return;
  for (const l of st.layers) {
    if (l.type === 'symbol' && l.layout && l.layout['text-field'] && /label|name/.test(l.id) && !/shield/.test(l.id)) {
      try { ml.setLayoutProperty(l.id, 'text-field', NAME_SK); } catch (e) { /* */ }
    }
    let vis = true;
    if (/^poi_|building-3d|one_way/.test(l.id)) vis = false;
    if (kind === 'sat') vis = vis && (l.type === 'symbol' || SAT_KEEP.test(l.id));
    try { ml.setLayoutProperty(l.id, 'visibility', vis ? 'visible' : 'none'); } catch (e) { /* */ }
  }
  if (kind === 'sat' && !ml.getSource('sat')) {
    ml.addSource('sat', { type: 'raster', tiles: [SAT_URL], tileSize: 256, maxzoom: 14, attribution: SAT_ATTR });
    ml.addLayer({ id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-fade-duration': 150 } }, st.layers[0] && st.layers[0].id);
  }
}

// Fixed screen-space separation. An anchor stays at a real position, even for large fleets.
function groupMapUnits(units,spacing){
  const groups=[],grid=new Map();
  for(const u of units){
    const [x,y]=px(u.p),cx=Math.floor(x/spacing),cy=Math.floor(y/spacing);
    let best=null,limit=spacing*spacing;
    for(let i=cx-1;i<=cx+1;i++)for(let j=cy-1;j<=cy+1;j++){
      for(const g of grid.get(i+':'+j)||[]){
        const d=(g.x-x)**2+(g.y-y)**2;
        if(d<limit){best=g;limit=d;}
      }
    }
    if(!best){
      best={x,y,items:[]};groups.push(best);
      const key=cx+':'+cy;
      if(!grid.has(key))grid.set(key,[]);
      grid.get(key).push(best);
    }
    best.items.push(u);
  }
  return groups;
}
function groupBadge(g,i,s){
  const count=g.items.length,issue=g.items.some(u=>u.cls==='issue'),selected=g.items.some(u=>u.sel);
  const color=issue?'#b91c1c':g.items.every(u=>u.cls==='idle')?'#08734a':'#164b9a';
  const label='Technika · '+count+(issue?' · problém':'');
  const counts={};
  for(const u of g.items)counts[u.kind]=(counts[u.kind]||0)+1;
  return `<g role="button" tabindex="0" data-counts="${esc(JSON.stringify(counts))}" data-kind="fleet-group"  data-id="${i}" transform="translate(${f1(g.x)},${f1(g.y)}) scale(${s})" style="cursor:pointer;pointer-events:auto" aria-label="${label}">
    <title>${label}</title><circle r="20" fill="transparent"/>
    <circle r="14" fill="${color}" stroke="${selected?'#facc15':'#f1f5f9'}" stroke-width="${selected?3:1.6}"/>
    <text y="4" text-anchor="middle" style="fill:white;stroke:none;font:bold ${count>999?9:count>99?11:13}px sans-serif">${count}</text>
    ${issue?'<circle cx="10" cy="-10" r="4" fill="#ffb44d" stroke="#181c27"/>':''}</g>`;
}
function MapView(el, opts = {}) {
  el.classList.add('mapview');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Mapa Európy – všetkých 27 štátov EÚ">${staticSvg()}<defs>${WXDEFS}</defs><g class="m-wx"></g><rect class="m-night" x="${-W}" y="${-H}" width="${W * 3}" height="${H * 3}" opacity="0"/><g class="m-labels"></g><g class="m-infrastructure"></g><g class="m-routes"></g><g class="m-sites"></g><g class="m-units"></g><g class="m-command-targets"></g></svg>
  <div class="map-tools"><button type="button" data-z="in" aria-label="Priblížiť">+</button><button type="button" data-z="out" aria-label="Oddialiť">−</button><button type="button" data-z="reset" aria-label="Celé Slovensko" title="Slovensko">SK</button><button type="button" data-z="eu" aria-label="Celá Európska únia" title="Celá Európska únia">EU</button></div>${opts.layers ? `<div class="map-layers" role="group" aria-label="Typ mapy">${LAYERS.filter(([k]) => !(opts.noSat && k === 'sat')).map(([k, n]) => `<button type="button" data-ly="${k}">${n}</button>`).join('')}</div><div class="map-note" hidden></div>` : ''}`;
  const svg = el.querySelector('svg');
  const gW = svg.querySelector('.m-wx'), night = svg.querySelector('.m-night');
  const gL = svg.querySelector('.m-labels'), gR = svg.querySelector('.m-routes'), gS = svg.querySelector('.m-sites'), gU = svg.querySelector('.m-units'), gT = svg.querySelector('.m-command-targets');
  let vb = SKVB.slice(), lastAsp = 0;
  const asp = () => (svg.clientWidth && svg.clientHeight) ? svg.clientHeight / svg.clientWidth : SKVB[3] / SKVB[2];
  function fit(box) { const a = asp(); let w = box[2], h = box[3]; if (h / w > a) w = h / a; else h = w * a; vb = [box[0] + box[2] / 2 - w / 2, box[1] + box[3] / 2 - h / 2, w, h]; }
  let data = { units: [], routes: [], sites: [], events: [] };
  const scale = () => vb[2] / (svg.clientWidth || W);
  function apply() {
    if(svg.clientWidth&&svg.clientHeight)lastAsp=asp();
    svg.setAttribute('viewBox', vb.map(f1).join(' '));
    drawLabels(); drawDynamic();
  }
  function clampVb() {
    const minW = SKW / 14;
    vb[2] = Math.max(minW,Math.min(Math.max(W*1.05,H*1.05/asp()),vb[2]));vb[3]=vb[2]*asp();
    const clamp=(n,span,extent)=>span>extent*1.2?(extent-span)/2:Math.max(-extent*.1,Math.min(extent*1.1-span,n));
    vb[0]=clamp(vb[0],vb[2],W);vb[1]=clamp(vb[1],vb[3],H);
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
    const overview=z<.28;
    svg.classList.toggle('eu-overview',overview);
    let h = '';
    const occupied=[];
    const labelFit=(x,y,n,font)=>{const box=[x,y-font*.95,x+n.length*font*.55,y+font*.3];if(occupied.some(b=>box[0]<b[2]&&box[2]>b[0]&&box[1]<b[3]&&box[3]>b[1]))return false;occupied.push(box);return true;};
    const sorted=overview?G.cities.slice().sort((a,b)=>Number(CAPITALS.has(b[0]))-Number(CAPITALS.has(a[0]))||b[5]-a[5]):G.cities;
    for (const c of sorted) {
      if (ml && !(opts.hq && opts.hq() === c[0])) continue;
      const [x, y] = px([c[2], c[3]]);
      const ext = !SKK.includes(c[4]);
      if (x < vb[0] - 40 * s || x > vb[0] + vb[2] + 40 * s || y < vb[1] - 40 * s || y > vb[1] + vb[3] + 40 * s) continue;
      const hq = opts.hq && opts.hq() === c[0],capital=CAPITALS.has(c[0]);
      if(overview&&!capital&&!hq&&c[5]<1000)continue;
      if (!ext && z < 0.45 && c[5] < 70&&!hq) continue;
      const show = capital||hq||(ext ? (c[5] >= 900 || (c[5] >= 250 && z > 0.6) || (c[5] >= 90 && z > 1.4) || z > 2.6) : (c[5] >= 50 && z > 0.45) || (c[5] >= 25 && z > 1.5) || z > 2.4);
      if (ext && !show && z < 1.2) continue;
      h += `<circle class="m-city${hq ? ' hq' : ''}${ext ? ' ext' : ''}" cx="${f1(x)}" cy="${f1(y)}" r="${f1((hq ? 4.2 : c[5] >= 50 ? 3 : 2.2) * s)}"/>`;
      if ((show||hq)&&(!overview||hq||labelFit(x+5*s,y-4*s,c[1],fs))) h += `<text class="m-city-l${c[5] >= 50 ? ' big' : ''}" x="${f1(x + 5 * s)}" y="${f1(y - 4 * s)}" font-size="${f1(c[5] >= 50 ? fs : small)}">${esc(c[1])}${hq ? ' · sídlo' : ''}</text>`;
    }
    if (!ml) for (const [n, lo, la, near] of COUNTRY_LABELS) {
      if ((near===1)!==(z>=.75))continue;
      if(overview&&['BELGICKO','HOLANDSKO','LUXEMBURSKO','SLOVINSKO','MALTA'].includes(n))continue;
      const [x,y]=px([lo,la]);if(x<vb[0]||x>vb[0]+vb[2]||y<vb[1]||y>vb[1]+vb[3])continue;
      const font=(near?12:overview?9.5:13)*s;
      if(overview&&!labelFit(x-n.length*font*.28,y,n,font))continue;
      h+=`<text class="m-country${near?'':' far'}" x="${f1(x)}" y="${f1(y)}" font-size="${f1(font)}">${esc(n)}</text>`;
    }
    gL.innerHTML = h;
    svg.querySelectorAll('.m-shields g').forEach(g => {
      const t = g.getAttribute('transform').replace(/ scale\(.*\)/, '');
      g.setAttribute('transform', t + ` scale(${f1(s * 100) / 100})`);
      g.style.display = z > 1.2 && z < 30 ? '' : 'none';
    });
  }
  let wxKey = '';
  function drawWx() {
    const w = data.weather || {}, hr = data.hour == null ? 12 : data.hour;
    const nt = Math.max(0, Math.min(1, Math.max((hr < 12 ? 6.5 - hr : hr - 19.5) / 1.5, 0)));
    night.setAttribute('opacity', (nt * .42).toFixed(2)); svg.classList.toggle('night', nt > .5);
    const s = scale(), k = JSON.stringify(w) + '|' + f1(s);
    if (k === wxKey) return; wxKey = k;
    svg.querySelectorAll('pattern[id^="wx-"]').forEach(p => p.setAttribute('patternTransform', `scale(${f1(s * 100) / 100})`));
    gW.innerHTML = Object.entries(w).map(([k,v])=>[k,v==='burka'?'dazd':v]).filter(([, v]) => v === 'dazd' || v === 'sneh' || v === 'hmla' || v === 'polado').map(([kr, v]) => KRAJ_PATH[kr] ? `<path class="wx-${v}" d="${KRAJ_PATH[kr]}"${v === 'hmla' ? '' : ` fill="url(#wx-${v})"`}/>` : '').join('');
  }
  let unitGroups=[];
  function drawDynamic() {
    const s = scale();
    drawWx();
    svg.querySelector('.m-infrastructure').innerHTML=(data.infrastructure||[]).map(r=>`<path class="m-open-road" d="${path(r.pts)}"><title>${esc(r.name)} · ${r.len.toFixed(1)} km · modelová cesta</title></path>`).join('');
    gR.innerHTML = data.routes.map(r => `<path class="m-route ${r.cls || ''}" d="${path(r.pts)}" ${r.netId?`data-kind="net-link" data-id="${r.netId}"`:''}>${r.title?`<title>${esc(r.title)}</title>`:''}</path>`).join('');
    gS.innerHTML = data.sites.map(t => { const [x, y] = px(t.p); const r = (t.label?10:6.5) * s; return `<g class="m-site ${t.cls || ''}" data-kind="${t.kind||'site'}" data-id="${t.id}" transform="translate(${f1(x)},${f1(y)})"><rect x="${f1(-r)}" y="${f1(-r)}" width="${f1(2 * r)}" height="${f1(2 * r)}" rx="${f1(1.5 * s)}"/>${t.label?`<text text-anchor="middle" y="${f1(3.2*s)}" font-size="${f1(10*s)}">${esc(t.label)}</text>`:`<path d="M${f1(-r * 0.55)},${f1(r * 0.45)}L0,${f1(-r * 0.55)}L${f1(r * 0.55)},${f1(r * 0.45)}Z"/>`}<title>${esc(t.title)}</title></g>`; }).join('');
    gS.innerHTML += (data.events || []).map(t => { const [x, y] = px(t.p); const r = 6 * s; return `<g class="m-evt ${t.cls || ''}" transform="translate(${f1(x + 9 * s)},${f1(y - 9 * s)})"><path d="M0,${f1(-r)}L${f1(r)},${f1(r * 0.8)}L${f1(-r)},${f1(r * 0.8)}Z"/><text y="${f1(r * 0.55)}" text-anchor="middle" font-size="${f1(7 * s)}">!</text><title>${esc(t.title)}</title></g>`; }).join('');
    // Taktické body: mapa obsahuje iba viditeľné mestá, body rozpracovanej trasy vždy.
    const zoom=SKW/vb[2];
    gT.innerHTML=(data.commandCities||[]).filter(t=>{
      if(t.active)return true;
      if(zoom<.28&&t.pop<1000||zoom<.7&&t.pop<70||zoom<1.6&&t.pop<20)return false;
      const [x,y]=px(t.p);return x>=vb[0]-20*s&&x<=vb[0]+vb[2]+20*s&&y>=vb[1]-20*s&&y<=vb[1]+vb[3]+20*s;
    }).map(t=>{
      const [x,y]=px(t.p),r=(t.active?10:8.5)*s;
      return `<g class="m-site m-command-city ${t.active?'active':''}" data-kind="command-city" data-id="${esc(t.id)}" transform="translate(${f1(x-9*s)},${f1(y-10*s)})"><circle r="${f1(r)}"/><text y="${f1(3.2*s)}" font-size="${f1(9*s)}">${esc(t.label||'+')}</text><title>${esc(t.title)}</title></g>`;
    }).join('');
    if(data.commandMode==='network')for(const marker of gS.querySelectorAll('.net-node'))gT.appendChild(marker);
    if(data.commandMode==='site')for(const marker of gS.querySelectorAll('.m-site.proj'))gT.appendChild(marker);
    const M3 = window.M3D && window.M3D.ok() ? window.M3D : null;
    const compact=vb[2]>=SKVB[2]*.7;
    unitGroups=groupMapUnits(data.units,s*(compact?39:48));
    gU.innerHTML = unitGroups.map((g,i) => {
      if(g.items.length>1)return groupBadge(g,i,s);
      const u=g.items[0];
      const [x, y] = px(u.p);
      const spr = !compact && M3 && u.sp ? M3.sprite(u.sp, u.dir == null ? -1 : u.dir / (Math.PI / 4)) : null;
      if (spr) {
        const w = (u.sel ? 58 : 46) * s, h = w * .8, br = 6 * s;
        return `<g class="m-unit m3 ${['bus','train'].includes(u.kind)?u.kind+' ':''}${u.cls}${u.sel ? ' sel' : ''}" data-kind="${u.kind}" data-id="${u.id}" transform="translate(${f1(x)},${f1(y)})"><ellipse class="ring" rx="${f1(w * .34)}" ry="${f1(w * .2)}" cy="${f1(h * .08)}"/><image href="${spr}" x="${f1(-w / 2)}" y="${f1(-h * .62)}" width="${f1(w)}" height="${f1(h)}"/><g transform="translate(${f1(w * .3)},${f1(-h * .5)})"><circle r="${f1(br)}"/><text y="${f1(2.6 * s)}" font-size="${f1(7 * s)}">${esc(u.label)}</text></g><title>${esc(u.title)}</title></g>`;
      }
      const r = (u.sel ? 9 : 7.5) * s; return `<g class="m-unit ${['bus','train'].includes(u.kind)?u.kind+' ':''}${u.cls}${u.sel ? ' sel' : ''}" data-kind="${u.kind}" data-id="${u.id}" transform="translate(${f1(x)},${f1(y)})"><circle r="${f1(r)}"/><text y="${f1(3.4 * s)}" font-size="${f1(9 * s)}">${esc(u.label)}</text><title>${esc(u.title)}</title></g>`; }).join('');
  }
  // ovládanie
  el.querySelector('.map-tools').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (ml) { const z = b.dataset.z; if (z === 'in') ml.zoomIn(); else if (z === 'out') ml.zoomOut(); else if (z === 'eu') ml.fitBounds([[EU[0],EU[1]],[EU[2],EU[3]]],{padding:10}); else ml.fitBounds([[16.55, 47.55], [22.85, 49.75]], { padding: 10 }); return; }
    const cx = vb[0] + vb[2] / 2, cy = vb[1] + vb[3] / 2;
    if (b.dataset.z === 'in') zoomAt(1.6, cx, cy); else if (b.dataset.z === 'out') zoomAt(1 / 1.6, cx, cy); else if (b.dataset.z === 'eu') { fit(EUVB); apply(); } else { fit(SKVB); apply(); }
  });
  svg.addEventListener('wheel', e => { if (ml) return; e.preventDefault(); const [x, y] = toSvg(e.clientX, e.clientY); zoomAt(e.deltaY < 0 ? 1.25 : 0.8, x, y); }, { passive: false });
  const ptrs = new Map(); let pinch = null, moved = false, downAt = null;
  svg.addEventListener('pointerdown', e => { if (!ml) svg.setPointerCapture(e.pointerId); if(!ptrs.size){moved=false;downAt=[e.clientX,e.clientY];} ptrs.set(e.pointerId, [e.clientX, e.clientY]); if(ptrs.size>1)moved=true; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), vb: vb.slice() }; } });
  svg.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId)) return;
    const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) moved = true;
    if (ml) return;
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
  svg.addEventListener('keydown',e=>{
    if(e.target.dataset.kind!=='fleet-group'||!['Enter',' '].includes(e.key))return;
    e.preventDefault();
    const group=unitGroups[+e.target.dataset.id];
    if(group)opts.onGroup?.(group.items);
  });
  const up = e => {
    ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null;
    if (!moved && !ptrs.size && e.type === 'pointerup') {
      const t = document.elementFromPoint(e.clientX, e.clientY);
      const g = t && t.closest('[data-kind]');
      if(g?.dataset.kind==='fleet-group'){const group=unitGroups[+g.dataset.id];if(group)opts.onGroup?.(group.items);return;}
      if (g && opts.onSelect) opts.onSelect(g.dataset.kind, ['port','railterminal','command-city'].includes(g.dataset.kind)?g.dataset.id:+g.dataset.id);
    }
    if (moved && !ml){drawLabels();if(data.commandCities?.length)drawDynamic();}
  };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  svg.addEventListener('dblclick', e => { if (ml) return; const [x, y] = toSvg(e.clientX, e.clientY); zoomAt(1.8, x, y); });
  const ro = new ResizeObserver(() => { if (want !== 'game' && !ml && !starting && !failed && svg.clientWidth) startMl(want); if (ml) { sync(); return; } const a = asp(); if (Math.abs(a - lastAsp) > 0.01) { const cx = vb[0] + vb[2] / 2, cy = vb[1] + vb[3] / 2; if (!lastAsp) fit(SKVB); else { vb[3] = vb[2] * a; vb[0] = cx - vb[2] / 2; vb[1] = cy - vb[3] / 2; } lastAsp = a; svg.setAttribute('viewBox', vb.map(f1).join(' ')); } drawLabels(); drawDynamic(); }); ro.observe(svg);
  // --- reálna / satelitná mapa ---
  let ml = null, want = opts.layers ? getLayer() : 'game'; if (opts.noSat && want === 'sat') want = 'real'; let starting = false, failed = false, raf = 0;
  const note = el.querySelector('.map-note');
  const showNote = t => { if (!note) return; note.textContent = t || ''; note.hidden = !t; };
  function markBtns() { el.querySelectorAll('[data-ly]').forEach(b => b.classList.toggle('on', b.dataset.ly === want)); }
  function sync() {
    if (!ml) return;
    const b = ml.getBounds(), nw = px([b.getWest(), b.getNorth()]), se = px([b.getEast(), b.getSouth()]);
    vb = [nw[0], nw[1], se[0] - nw[0], se[1] - nw[1]];
    svg.setAttribute('viewBox', vb.map(v => Math.round(v * 100) / 100).join(' '));
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; drawLabels(); drawDynamic(); });
  }
  function stopMl() {
    if (ml) { try { ml.remove(); } catch (e) { /* */ } ml = null; }
    const d = el.querySelector('.ml'); if (d) d.remove();
    el.classList.remove('ml-on', 'ml-real', 'ml-sat');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  }
  function fallback(msg) {
    const keep = vb.slice(); stopMl(); starting = false; failed = true; vb = keep; clampVb(); apply();
    showNote(msg);
  }
  function startMl(kind) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { fallback('Bez internetu – zobrazujem hernú mapu.'); return; }
    starting = true; showNote('');
    loadLib().then(lib => {
      if (want !== kind || ml) { starting = false; return; }
      const d = document.createElement('div'); d.className = 'ml'; el.insertBefore(d, svg);
      const a = unpx(vb[0], vb[1] + vb[3]), b = unpx(vb[0] + vb[2], vb[1]);
      let loaded = false;
      const to = setTimeout(() => { if (!loaded) fallback('Mapu sa nepodarilo načítať – zobrazujem hernú mapu.'); }, 15000);
      try {
        ml = new lib.Map({ container: d, style: STYLE_URL, bounds: [a, b], maxBounds: [[BB[0] - 3, BB[1] - 2], [BB[2] + 3, BB[3] + 2]], minZoom: 2.4, maxZoom: kind === 'sat' ? 15 : 17,
          dragRotate: false, pitchWithRotate: false, touchPitch: false, renderWorldCopies: false, attributionControl: { compact: true }, fadeDuration: 0 });
      } catch (e) { clearTimeout(to); fallback('Toto zariadenie nevie zobraziť reálnu mapu (chýba WebGL).'); return; }
      if (ml.touchZoomRotate) ml.touchZoomRotate.disableRotation();
      el.classList.add('ml-on', 'ml-' + kind);
      svg.setAttribute('preserveAspectRatio', 'none');
      ml.on('style.load', () => styleFor(ml, kind));
      ml.on('load', () => { loaded = true; starting = false; clearTimeout(to); sync(); });
      ml.on('error', () => { if (!loaded) { clearTimeout(to); fallback('Mapu sa nepodarilo načítať – skontrolujte pripojenie. Zobrazujem hernú mapu.'); } });
      ml.on('move', sync); ml.on('resize', sync);
      sync();
    }).catch(() => fallback('Mapu sa nepodarilo načítať – zobrazujem hernú mapu.'));
  }
  function setLayer(k) {
    want = k; failed = false; setLayerPref(k); markBtns(); showNote('');
    const keep = vb.slice(); stopMl(); starting = false; vb = keep;
    if (k === 'game') { clampVb(); apply(); } else if (svg.clientWidth) startMl(k);
  }
  el.querySelectorAll('[data-ly]').forEach(b => b.addEventListener('click', () => setLayer(b.dataset.ly)));
  markBtns();
  apply();
  return {
    el,
    update(d) { data = d; drawDynamic(); },
    focus(p, z = 3) { if (ml) { const sp = (22.85 - 16.55) / z / 2; ml.fitBounds([[p[0] - sp, p[1] - sp * 0.45], [p[0] + sp, p[1] + sp * 0.45]], { duration: 500 }); return; } const [x, y] = px(p); const w = SKW / z; vb = [x - w / 2, y - w * asp() / 2, w, w * asp()]; clampVb(); apply(); },
    destroy() { ro.disconnect(); stopMl(); },
    layer: () => (ml ? want : 'game')
  };
}
window.MapView = MapView;
})();

