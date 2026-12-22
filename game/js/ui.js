/* Dispečer SK – používateľské rozhranie */
(function () {
'use strict';
const VER = '__VERSION__';
const E = window.ENGINE, D = window.DATA, G = window.GEO;
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf0 = new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('sk-SK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eur = n => nf0.format(Math.round(n)) + ' €';
const eur2 = n => nf2.format(n) + ' €';
const kmf = n => nf0.format(Math.round(n)) + ' km';
const tf = n => nf1.format(n) + ' t';
const dur = m => { m = Math.max(0, Math.round(m)); const h = Math.floor(m / 60); return h ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`; };
const cn = E.cn;
const dni = n => n + ' ' + (n === 1 ? 'deň' : n < 5 ? 'dni' : 'dní');
const S = () => E.S;

/* ---------- úložisko ---------- */
/* Natívny program (Windows / Android): ukladanie do súborov, aktualizácie, úspechy */
const ND = (() => {
  if (window.dsk && window.dsk.store) return { kind: 'desktop', info: window.dsk.info, store: window.dsk.store, update: window.dsk.update, reload: window.dsk.reload, openUrl: window.dsk.openUrl, achievement: window.dsk.achievement };
  const A = window.DSKAndroid;
  if (A) {
    const cbs = {}; let n = 0; let prog = null;
    window.__dskCb = (id, json) => { const f = cbs[id]; delete cbs[id]; if (f) f(JSON.parse(json)); };
    window.__dskProgress = p => { if (prog) prog(p); };
    const call = (fn, ...args) => new Promise(res => { const id = 'c' + (++n); cbs[id] = res; A[fn](id, ...args); });
    return { kind: 'android', info: JSON.parse(A.info()),
      store: { get: k => A.storeGet(k), set: (k, v) => A.storeSet(k, v), del: k => A.storeDel(k) },
      update: { check: () => call('updateCheck'), install: (m, onP) => { prog = onP; return call('updateInstall', m.version, m.file); } },
      exportSave: typeof A.exportSave === 'function' ? (name, data) => call('exportSave', name, data) : null,
      reload: () => A.reload(), openUrl: u => A.openUrl(u), achievement: () => {} };
  }
  return null;
})();
const NATIVE_KEYS = /^dsk2\.(accounts|save\.|theme|cloud|crev\.|device)/;
const LS = {
  get(k, d) {
    try {
      if (ND && NATIVE_KEYS.test(k)) {
        let v = ND.store.get(k);
        if (v == null) { const old = localStorage.getItem(k); if (old != null) { ND.store.set(k, old); v = old; } } // prenos zo starej verzie
        return v == null ? d : JSON.parse(v);
      }
      const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v);
    } catch (e) { return d; }
  },
  set(k, v) { try { if (ND && NATIVE_KEYS.test(k)) return !!ND.store.set(k, JSON.stringify(v)); localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  del(k) { try { if (ND && NATIVE_KEYS.test(k)) ND.store.del(k); localStorage.removeItem(k); } catch (e) {} }
};
const K_ACC = 'dsk2.accounts', K_SES = 'dsk2.session', K_SAVE = id => 'dsk2.save.' + id, K_THEME = 'dsk2.theme', K_TEST = id => 'dsk2.save.sandbox.' + id, K_TEST_ACTIVE = id => 'dsk2.save.sandbox-active.' + id;
let USER = null;
function sessionGet() { try { return sessionStorage.getItem(K_SES) || localStorage.getItem(K_SES); } catch (e) { return null; } }
function sessionSet(id, remember) { try { sessionStorage.setItem(K_SES, id); if (remember) localStorage.setItem(K_SES, id); else localStorage.removeItem(K_SES); } catch (e) {} }
function sessionClear() { try { sessionStorage.removeItem(K_SES); localStorage.removeItem(K_SES); } catch (e) {} }
async function hashPw(pw, salt) {
  try {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 120000 }, key, 256);
    return 'p2:' + Array.from(new Uint8Array(bits)).map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (e) {
    let h = 2166136261; const s = salt + ':' + pw;
    for (let r = 0; r < 5000; r++) for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) + r; h = Math.imul(h, 16777619) >>> 0; }
    return 'f1:' + h.toString(16);
  }
}
const isSandbox = () => S()?.sandbox === true;
function saveGame() {
  if (!S() || !USER) return false;
  S().last = Date.now();
  const test = isSandbox(), online = !test && USER.cloud;
  if (online && (Sync.lost || USER.id !== 'c_' + Sync.uid)) return false;
  const ok = LS.set(test ? K_TEST(USER.id) : K_SAVE(USER.id), online ? {...S(), _sync:{base:Sync.rev,pending:true}} : S());
  if (!ok) toast('Postup sa nepodarilo uložiť – úložisko je plné alebo zakázané.', 'bad');
  if (online) { Sync.dirty = true; Sync.changes++; }
  return ok;
}

/* ---------- online účet (Supabase): rovnaký účet na PC aj v mobile ---------- */
const CCFG = window.DSK_CLOUD || {};
const CLOUD_ON = !!(CCFG.url && CCFG.key);
const K_CLOUD = 'dsk2.cloud';
function deviceId() {
  let d = LS.get('dsk2.device', null);
  if (!d) { const ua = navigator.userAgent || ''; d = (/DispecerSK-Android|Android|iPhone/.test(ua) ? 'mobil' : /Electron/.test(ua) ? 'pc' : 'prehliadač') + '-' + Math.random().toString(36).slice(2, 8); LS.set('dsk2.device', d); }
  return d;
}
const devName = d => !d ? 'iné zariadenie' : d.startsWith('mobil') ? 'mobil' : d.startsWith('pc') ? 'počítač' : 'prehliadač';
const Cloud = {
  ses: null,
  async req(path, o = {}) {
    const h = { apikey: CCFG.key, 'Content-Type': 'application/json' };
    if (o.auth !== false && this.ses) h.Authorization = 'Bearer ' + this.ses.access_token;
    if (o.prefer) h.Prefer = o.prefer;
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), o.timeout || 25000);
    try {
      let r;
      try { r = await fetch(CCFG.url.replace(/\/$/, '') + path, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined, signal: ctl.signal }); }
      catch (e) { const er = new Error('offline'); er.offline = true; throw er; }
      const txt = await r.text(); let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) {}
      if (!r.ok) { const er = new Error((j && (j.msg || j.error_description || j.message || j.error)) || 'HTTP ' + r.status); er.status = r.status; er.code = j && (j.error_code || j.code); throw er; }
      return j;
    } finally { clearTimeout(tm); }
  },
  keep(j) { this.clear(); const u = j.user || {}; this.ses = { access_token: j.access_token, refresh_token: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000 - 120000, uid: u.id, email: u.email, name: (u.user_metadata || {}).name || String(u.email || '').split('@')[0] }; if (this.remember) LS.set(K_CLOUD, this.ses);
    else sessionStorage.setItem(K_CLOUD,JSON.stringify(this.ses)); },
  restore(id) {
    const temp = sessionStorage.getItem(K_CLOUD);
    this.remember = !temp;
    this.ses = temp ? JSON.parse(temp) : LS.get(K_CLOUD, null);
    if (!this.ses || 'c_' + this.ses.uid !== id) this.ses = null;
    return this.ses;
  },
  clear() { this.ses = null; sessionStorage.removeItem(K_CLOUD); LS.del(K_CLOUD); },
  async signUp(email, pw, name) { const j = await this.req('/auth/v1/signup', { method: 'POST', auth: false, body: { email, password: pw, data: { name } } }); if (j && j.access_token) { this.keep(j); return 'ok'; } return 'confirm'; },
  async signIn(email, pw) { this.keep(await this.req('/auth/v1/token?grant_type=password', { method: 'POST', auth: false, body: { email, password: pw } })); },
  async token() {
    if (!this.ses) throw new Error('nologin');
    if (Date.now() <= this.ses.exp) return;
    const prev = this.ses;
    if (!this.refreshing) this.refreshing = this.req('/auth/v1/token?grant_type=refresh_token', {
      method:'POST', auth:false, body:{refresh_token:prev.refresh_token}
    }).then(j => {
      if (prev !== this.ses || j.user?.id !== prev.uid) throw new Error('Zmenený účet');
      this.keep(j);
    }).finally(()=>{ this.refreshing = null; });
    await this.refreshing;
  },
  async meta() { await this.token(); const r = await this.req(`/rest/v1/saves?user_id=eq.${this.ses.uid}&select=rev,updated_at,device`); return (r && r[0]) || null; },
  async get() { await this.token(); const r = await this.req(`/rest/v1/saves?user_id=eq.${this.ses.uid}&select=rev,updated_at,device,data`, { timeout: 60000 }); return (r && r[0]) || null; },
  async put(st, base) {
    if(st?.sandbox===true)throw new Error("Testovacia kópia sa nesynchronizuje.");
    await this.token();
    const row = { data: st, rev: base + 1, updated_at: new Date().toISOString(), device: deviceId() };
    if (!base) {
      try { await this.req('/rest/v1/saves', { method: 'POST', body: Object.assign({ user_id: this.ses.uid }, row), prefer: 'return=minimal', timeout: 60000 }); return row.rev; }
      catch (e) { if (e.status === 409) return -1; throw e; }
    }
    const r = await this.req(`/rest/v1/saves?user_id=eq.${this.ses.uid}&rev=eq.${base}&select=rev`, { method: 'PATCH', body: row, prefer: 'return=representation', timeout: 60000 });
    return r && r.length ? row.rev : -1;
  },
  async recover(email) { await this.req('/auth/v1/recover', { method: 'POST', auth: false, body: { email } }); }
};
const Sync = {
  rev:0, dirty:false, busy:false, lost:false, last:0, state:'off', timer:null, changes:0,
  start(uid, rev, dirty) {
    this.stop();
    Object.assign(this,{uid,rev,dirty,lost:false,last:0,state:'ok',changes:0});
    this.timer = setInterval(() => this.push(), 60000);
  },
  stop() { clearInterval(this.timer); this.timer = null; this.uid = null; this.state = 'off'; },
  active() {
    return USER?.cloud && this.uid && USER.id === 'c_' + this.uid &&
      Cloud.ses?.uid === this.uid && !this.lost && S() && !isSandbox();
  },
  async push(force=false) {
    if (!this.active()) return;
    if (this.busy) {
      await this.flight;
      if (!force || !this.dirty || !this.active()) return;
      return this.push(true);
    }
    if (!force && !this.dirty) return;
    this.busy = true;
    try { await (this.flight = this.write()); }
    finally { this.busy = false; }
  },
  async write() {
    const owner = USER, count = this.changes, base = this.rev;
    try {
      const st = JSON.parse(JSON.stringify(S()));
      delete st._sync;
      st.user = owner.id;
      st.last = Date.now();
      const r = await Cloud.put(st, base);
      if (owner !== USER || !this.active()) return;
      if (r === -1) {
        const m = await Cloud.meta();
        if (owner === USER && this.active() && m && m.rev > base) return this.conflict(m);
        throw new Error('Neplatná revízia');
      }
      this.rev = r;
      this.dirty = this.changes !== count;
      const snapshot = this.dirty ? S() : st;
      const ok = LS.set(K_SAVE(owner.id),{...snapshot,_sync:{base:r,pending:this.dirty}});
      this.last = Date.now();
      this.state = ok ? 'ok' : 'chyba';
    } catch (e) {
      if (owner === USER && !this.lost) { this.dirty = true; this.state = e.offline ? 'offline' : 'chyba'; }
    }
  },
  async check() {
    if (!this.active() || this.busy) return;
    const owner = USER;
    try {
      const m = await Cloud.meta();
      if (owner !== USER || !this.active() || this.busy) return;
      if (m && m.rev > this.rev) this.conflict(m);
      else if (this.dirty) await this.push();
    } catch (e) { if (owner === USER && this.active()) this.state = e.offline ? 'offline' : 'chyba'; }
  },
  conflict(m) {
    if(isSandbox())return;
    this.lost = true; stopLoop();
    this.state = 'iné zariadenie';
    openModal({ noClose: true, title: 'Hra pokračuje na inom zariadení', sub: `Posledné uloženie: ${devName(m.device)}, ${new Date(m.updated_at).toLocaleString('sk-SK')}`,
      body: () => `<p>S týmto účtom ste medzitým hrali na inom zariadení. Aby sa postup neprepísal, hra je tu pozastavená.</p><p class="hint" style="margin-top:8px">Načítajte novší postup z cloudu, alebo pokračujte tu – vtedy sa postup z druhého zariadenia prepíše týmto.</p>`,
      foot: () => `<button class="btn" data-a="sy-here">Pokračovať tu</button><button class="btn pri" data-a="sy-load">Načítať novší postup</button>`,
      act: async a => {
        if (a === 'sy-load') { closeModal(); Sync.stop(); await cloudEnter(USER, true); }
        if (a === 'sy-here') {
          closeModal(); Sync.lost = false; Sync.rev = m.rev; saveGame(); await Sync.push(true);
          if (!Sync.lost) { startLoop(); toast(Sync.dirty ? 'Čaká sa na online uloženie.' : 'Pokračujete na tomto zariadení.', Sync.dirty ? 'warn' : 'ok'); }
        }
      } });
  }
};
document.addEventListener('visibilitychange', () => { if (!USER || !USER.cloud) return; if (document.hidden) { saveGame(); Sync.push(true); } else Sync.check(); });
window.addEventListener('online', () => Sync.check());
window.addEventListener('pagehide', () => { if (USER && USER.cloud) { saveGame(); Sync.push(true); } });

/* ---------- téma ---------- */
function applyTheme(t) {
  const r = document.documentElement;
  if (t === 'light' || t === 'dark') r.setAttribute('data-theme', t); else r.removeAttribute('data-theme');
}
applyTheme(LS.get(K_THEME, 'system'));

/* ---------- ikony ---------- */
const ICON = {
  train:'<rect x="3" y="4" width="37" height="15" rx="3"/><path d="M5 8h7v5H5m28-5h5v5h-5M4 20h36"/><circle cx="10" cy="21" r="3"/><circle cx="33" cy="21" r="3"/>',
  railwagon:'<rect x="4" y="7" width="36" height="11"/><circle cx="10" cy="21" r="3"/><circle cx="33" cy="21" r="3"/>',
  bus:'<rect x="2" y="5" width="40" height="16" rx="3"/><path d="M5 8h33v7H5zM14 8v7M23 8v7M31 8v7"/><circle cx="10" cy="22" r="3"/><circle cx="34" cy="22" r="3"/>',
  car: '<path d="M4 22h4M40 22h2M8 16l5-6h16l7 6h6v6H4v-6z"/><circle cx="12" cy="22" r="3"/><circle cx="34" cy="22" r="3"/><path d="M15 10v6M24 10v6"/>',
  ship:'<path d="M2 13h40l-6 8H8zM7 13V6h10v7m-6-7V2m10 11V8h16v5M3 24h38"/>',
  aircraft:'<path d="M2 13l16-4L25 1h4l-3 9 14 2v3l-14 1 3 9h-4l-7-8-16-3z"/>',
  van: '<path d="M3 22V8h26l8 6h4v8H3z"/><path d="M29 8v6h12"/><circle cx="11" cy="22" r="3"/><circle cx="33" cy="22" r="3"/>',
  c75: '<path d="M3 21V6h24v15M27 21V11h8l5 5v5H3"/><circle cx="10" cy="22" r="3"/><circle cx="34" cy="22" r="3"/>',
  c12: '<path d="M2 21V5h28v16M30 21V10h7l5 5v6H2"/><circle cx="8" cy="22" r="3"/><circle cx="15" cy="22" r="3"/><circle cx="36" cy="22" r="3"/>',
  tractor: '<path d="M18 19V9h9l6 5v6H4v-3h14"/><path d="M27 9v5h6"/><circle cx="10" cy="22" r="3"/><circle cx="17" cy="22" r="3"/><circle cx="30" cy="22" r="3"/>',
  tipper: '<path d="M3 17l3-11h22v11z"/><path d="M28 19V9h7l5 5v5H3"/><circle cx="7" cy="22" r="2.6"/><circle cx="13" cy="22" r="2.6"/><circle cx="26" cy="22" r="2.6"/><circle cx="34" cy="22" r="2.6"/>',
  trailer: '<path d="M2 18V5h38v13H2zM40 15h3"/><circle cx="24" cy="21" r="2.6"/><circle cx="30" cy="21" r="2.6"/><circle cx="36" cy="21" r="2.6"/>',
  machine: '<path d="M4 23h20M6 23v-4h16v4M9 19v-6h10l2 6"/><path d="M19 13l9-8 9 7-3 5"/><path d="M34 17l-3 4 5 1"/>'
};
const icon = (cat, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 44 26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[cat] || ICON.van}</svg>`;
// ---- 3D modely (models3d.js) ----
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
function sndIcon() { const b = $('#sndbtn'), menu = $('#snd-menu'); if (window.AUDIO) { const muted = !AUDIO.cfg().on; if (b) { b.classList.toggle('muted', muted); b.setAttribute('aria-pressed', String(!muted)); } if (menu) menu.textContent = muted ? 'Zapnúť zvuk' : 'Vypnúť zvuk'; } }
if (E.acceptOrder) { const ao = E.acceptOrder; E.acceptOrder = function () { const r = ao.apply(this, arguments); if (!r && window.AUDIO) AUDIO.play('engine', 800); return r; }; }
const SP3 = new Map(); const q3 = []; let busy3 = false;
const m3ok = () => !!(window.M3D && window.M3D.ok());
function coIni(s) { return s.company.ini || s.company.name.replace(/[^A-Za-zÁ-ž ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join(''); }
function spec3(x, extra) {
  if (!x) return null;
  const m = x.brand ? x : D.MI[x.model]; if (!m) return null;
  const s = window.ENGINE && E.S && E.S.company ? E.S : null, co = s && s.company;
  const sp = { cat: m.cat, id: m.id, cls: m.cls, eq: m.eq, attachment:x.attachment||undefined, drawbar:m.drawbar, axles:m.axles, body: x.body || (m.bodies?Object.keys(m.bodies)[0]:undefined), color: (co && co.color) || '#1d4ed8', ini: co ? coIni(s) : '' };
  if(m.cat==='bus')Object.assign(sp,{cls:m.shape||m.id,face:m.face||'standard',length:m.length});
  if (!x.brand && x.trl && E.T(x.trl)) { const tm = D.MI[E.T(x.trl).model]; if (tm) sp.trl = { id: tm.id, eq: tm.eq, drawbar:tm.drawbar, axles:tm.axles }; }
  return Object.assign(sp, extra || {});
}
function pump3() {
  if (busy3) return; busy3 = true;
  requestAnimationFrame(function step() {
    const t0 = performance.now();
    while (q3.length && performance.now() - t0 < 22) {
      const k = q3.shift(), u = window.M3D.thumb(SP3.get(k), 300, 184);
      if (u) document.querySelectorAll('img.m3d').forEach(im => { if (im.dataset.m3 === k) im.src = u; });
    }
    if (q3.length) requestAnimationFrame(step); else busy3 = false;
  });
}
// náhľad 3D modelu (alebo SVG ikonka, ak 3D nie je k dispozícii)
function ic3(x, cls = '', extra) {
  const cat = x ? (x.cat || 'van') : 'van';
  if (!m3ok()) return icon(cat, cls);
  const sp = spec3(x, extra); if (!sp) return icon(cat, cls);
  const k = JSON.stringify(sp); SP3.set(k, sp);
  const u = window.M3D.peek(sp, 300, 184);
  if (!u && !q3.includes(k)) { q3.push(k); pump3(); }
  return `<img class="m3d ${cls}" data-m3="${esc(k)}" src="${u || BLANK}" alt="">`;
}
// interaktívny 3D prehliadač (ťahaním otočíte)
function view3(x, extra) {
  const cat = x ? (x.cat || 'van') : 'van';
  if (!m3ok()) return icon(cat, 'lg');
  const sp = spec3(x, extra); if (!sp) return icon(cat, 'lg');
  const k = JSON.stringify(sp); SP3.set(k, sp);
  return `<div class="m3dv" data-keep data-m3v="${esc(k)}"><span class="m3dh">Ťahaním otočíte</span></div>`;
}
function mount3() {
  if (!m3ok()) return;
  const c3 = document.getElementById('c3d'); if (c3 && !c3.__m3 && window.SITE3D) { c3.__m3 = true; window.SITE3D.campus(c3, () => campusState()); }
  const yard=document.getElementById('yard3d');if(yard&&!yard.__m3&&window.SITE3D?.yard){yard.__m3=true;window.SITE3D.yard(yard,yardSceneState,hit=>{if(hit.zone?.startsWith('yard:'))yardSelect(Number(hit.zone.slice(5)));});}
  document.querySelectorAll('.m3dv').forEach(el => {
    if (el.__m3) return; const sp = SP3.get(el.dataset.m3v); if (!sp) return;
    el.__m3 = true; window.M3D.viewer(el, sp);
  });
}
let m3raf = 0; new MutationObserver(() => { if (!m3raf) m3raf = requestAnimationFrame(() => { m3raf = 0; mount3(); }); }).observe(document.documentElement, { childList: true, subtree: true });
// ---- 3D stavenisko (site3d.js) ----
const SITE_ARCH = ['house','block','hall','trench','trench','garden','road','earth','road','quarry','earth','grading','parking','road','hall','block','hall',
  'demolition','demolition','trench','cargo','road','road','road','quarry','quarry','slab','slab','road','grading','earth'];
const PROJ_ARCH = {
  microFoundation:'earth',microLandscape:'grading',microUtility:'trench',microDebris:'demolition',
  localDrive:'driveway',localFence:'fence',localDrain:'trench',localSlab:'slab',localGarden:'garden',localDemo:'demolition',
  plocha:'driveway',pripojka:'trench',mur:'wall',parkovisko:'parking',garaz:'garage',logistickyPark:'hall',priemyselHala:'hall',
  busStop:'bus',railBed:'rail',railPlatform:'rail',railStation:'rail',chodnik:'sidewalk',cesta3:'road',most:'bridge',
  obchvat:'road',dialnica:'motorway',novyMost:'bridge',tunel:'tunnel',stanica:'bus',protipovoden:'flood',
  krizovatka:'road',obecneCesty:'road',rd:'house',bytovy:'block',hala:'hall',dielna:'hall',depo:'hall',
  refinery:'hall',eastHub:'hall',eastAuto:'hall',eastParts:'hall'
};
const subSpec = (cat, cls) => cat === 'machine' ? { cat, id: 'sub-' + cls, cls, color: '#cfd5db', ini: '' } : { cat, id: 'sub', color: '#e5e7eb', ini: '', body: 'sklapac' };
function workNow(t) { const mod = E.minOfDay(t); return E.isWorkday(t) && mod >= 420 && mod < 960 && !(mod >= 660 && mod < 690); }
function s3dBase(city) { const s = S(), c = E.CITY[city || s.company.hq]; return { wx: (s.weather || {})[c ? c.kraj : 'BA'] || 'jasno', hour: E.minOfDay(s.t) / 60, paused: !s.speed, color: s.company.color || '#1d4ed8', ini: coIni(s) }; }
function siteState(id) {
  const s = S(), st = E.SITE(id); if (!st) return null;
  const idx = D.SITE_KINDS.findIndex(k => k.n === st.kind), arch = SITE_ARCH[idx] || 'earth';
  const end = 420 + st.hours * 60, mod = E.minOfDay(s.t);
  const atSite = x => x && x.status === 'site' && x.city === st.city;
  const ready = st.need === 'tipper' ? (st.res.tippers || []).every(i => atSite(E.V(i))) : atSite(E.MA(st.res.mid));
  const on = st.status === 'running' && E.isWorkday(s.t) && mod >= 420 && mod < end && !(mod >= 660 && mod < 690 && st.hours > 6) && ready;
  const p = st.status === 'done' ? 1 : Math.min(1, (st.workedDays + (st.dayMin || 0) / (st.hours * 60)) / st.days);
  const o = Object.assign(s3dBase(st.city), { arch, type:st.need, name: st.kind, dig: 0, haul: 0, gravel: 0, asphalt: 0, build: 0, mats: {}, actors: {}, done: st.status === 'done' });
  const own = st.need !== 'tipper' && E.MA(st.res.mid) ? { spec: spec3(E.MA(st.res.mid)), on } : null;
  const n = st.need;
  if (['excavator', 'wheeled', 'mini', 'backhoe'].includes(n)) { o.dig = p; o.actors.dig = own; if (arch === 'road') o.oldSurface = true; if (arch === 'garden') o.build = Math.max(0, (p - .6) / .4); }
  else if (n === 'tipper') {
    o.actors.tippers = (st.res.tippers || []).map(i => E.V(i)).filter(Boolean).map(v => ({ spec: spec3(v), mode: idx === 8 ? 'deliver' : 'haul' }));
    o.actors.tipOn = on;
    if (idx === 8) { o.dig = 1; o.gravel = p; o.mats.gravel = .5; } else { o.dig = 1; o.haul = p; o.haulOnly = true; o.actors.dig = { spec: subSpec('machine', 'excavator'), on }; }
  } else if (n === 'loader') {
    o.actors.loader = own; o.actors.tippers = [0, 1].map(() => ({ spec: subSpec('tipper'), mode: 'haul' })); o.actors.tipOn = on;
    if (arch === 'earth') { o.dig = 1; o.haul = p; o.haulOnly = true; }
  } else if (n === 'dozer') { o.dig = p; o.actors.dozer = own; }
  else if (n === 'roller') { o.rollerOnly = true; o.build = p; o.gravel = 1; o.actors.roller = own; }
  else if (n === 'crane') {
    o.dig = 1; o.actors.crane = own; o.actors.workers = 4; o.actors.workOn = on; o.slabEarly = true;
    o.build = idx === 14 ? .02 + .58 * p : idx === 16 ? .35 + .3 * p : .15 + .6 * p;
    o.mats = idx === 15 ? { concrete: 1 - p * .8 } : { steel: 1 - p * .8 };
  }
  if(idx>=17){
    o.progress=p;
    if(own&&!o.actors.dig)o.actors.construction=[own];
    if(['grader','paver','milling','sweeper'].includes(n)){
      o.dig=n==='milling'?p:1;o.oldSurface=n==='milling';
      o.gravel=n==='grader'?p:n==='milling'?0:1;
      o.asphalt=n==='paver'?p:n==='sweeper'?1:0;
    }else if(!o.actors.dig)o.build=p;
    if(n==='compactor'){o.dig=1;o.build=p;}
  }
  return o;
}
function projState(id) {
  const s = S(), pr = E.P_(id); if (!pr) return null;
  const arch = PROJ_ARCH[pr.type] || 'earth', w = E.projectWorkNow(pr, s.t);
  const o = Object.assign(s3dBase(pr.city), { arch, type:pr.type, name: pr.n, dig: 0, haul: 0, gravel: 0, asphalt: 0, build: 0, mats: {}, actors: { tippers: [], digs: [], construction: [], concrete: [] }, weekend: !!pr.weekend, done: pr.status === 'done' });
  const earth = E.projectLogistics(pr);
  if (earth) { o.earthwork = pr.earthwork; o.soilStock = earth.total ? earth.stock / earth.total : 0; }
  if (pr.type === 'cesta3' || pr.type === 'chodnik') o.oldSurface = pr.type === 'cesta3';
  const fr = ph => ph.qty ? Math.min(1, E.projectPhaseProgress(ph) / ph.qty) : 0;
  const subOn = ph => !!(ph.subQty && (ph.subContract?.partner?ph.subContract.started!=null&&E.phaseAvailable(pr,ph):s.t < ph.subEnd));
  const atSite = x => x && x.status === 'site' && x.city === pr.city;
  let buildF = 0;
  for (const ph of pr.phases) {
    const f = o.done ? 1 : fr(ph), active = pr.status === 'active' && !E.projectPhaseFinished(ph);
    if (ph.k === 'dig') {
      o.dig = f;
      if (active||E.loadingAfterDig(pr,ph)) {
        const units = E.projectMachines(ph);
        for (const unit of units) {
          const m = E.MA(unit.mid), op = E.P(unit.op);
          if (atSite(m)) {const bay=earth?.digDone?earth.loaderIds.indexOf(m.id)+1:2,loading=earth?.digDone||earth?.loadingMid===m.id;o.actors.digs.push({spec:spec3(m),entity:'m:'+m.id,loading,bay:loading?bay:1,on:w&&!!op&&!op.absent&&!(m.fieldUntil>s.t)&&!E.projectReleasePending(ph,m.id)&&(!loading||earth.trucks.some(t=>bay>0&&t.bay===bay&&t.stage==='loading'))});}
        }
        if (!units.length && subOn(ph)) o.actors.digs.push({ spec: subSpec('machine', ph.need || 'excavator'), on: w });
      }
    } else if (ph.k === 'haul') {
      o.haul = f;
      if (active) {
        const own = ph.res && ph.res.tippers ? ph.res.tippers.map(i => E.V(i)).filter(Boolean) : [];
        if (own.length) {
          o.actors.tippers = own.map(v => ({ spec: spec3(v), entity:'v:'+v.id,mode: 'haul', cycle: earth ? earth.trucks.find(t=>t.id===v.id) : null }));
          o.actors.tipOn = w && (earth ? earth.trucks.some(t=>t.attached && t.available && !t.rest && ['loading','out','unloading','return'].includes(t.stage)) : own.some(atSite));
        }
        else if (subOn(ph) && (!earth || earth.stock > 0)) { o.actors.tippers = [0, 1].map(() => ({ spec: subSpec('tipper'), mode: 'haul' })); o.actors.tipOn = w; }
        if (o.actors.tipOn && (!earth || earth.trucks.some(t=>t.stage==='loading') || !own.length) && !o.actors.digs.some(x => x.on)) o.actors.loader = { spec: subSpec('machine', 'loader'), on: true };
      }
    } else if (ph.k === 'material') {
      const k = ph.mat === 'gravel' ? 'gravel' : ph.mat === 'asphalt' ? 'asphalt' : ph.mat;
      o.mats[k] = Math.max(o.mats[k] || 0, f);
    } else if (ph.k === 'build') {
      if(o.stages)continue; // Dodatok nesmie vrátiť hotovú hlavnú stavbu na začiatok.
      buildF = f; o.build = f;
      const stages=E.constructionStages(pr,ph);
      o.stages=Object.fromEntries(stages.map(t=>[t.key,o.done?1:Math.min(1,t.done/Math.max(.0001,t.qty))]));
      const current=stages.find(t=>o.stages[t.key]<1);
      o.stage=current?.key;o.stageName=current?.n;
      if(active){
        for(const u of E.projectMachines(ph)){const m=E.constructionAsset(u.mid);if(atSite(m))o.actors.construction.push({spec:spec3(m),on:w&&!ph.constructionPause&&E.phaseAvailable(pr,ph)&&!E.P(u.op)?.absent});}
        if(ph.concrete)for(const j of E.concreteInfo(pr,ph)?.jobs||[])if(j.loaded&&j.unloading&&E.V(j.vid))o.actors.concrete.push({spec:spec3(E.V(j.vid)),on:w});
      }
      if (active && (subOn(ph) || ph.mode === 'own' || ph.k==='build'&&ph.subQty&&ph.subContract?.started!=null)) { const working=w&&E.phaseAvailable(pr,ph)&&(ph.mode!=='own'||!ph.constructionPause); o.actors.workers = arch === 'block' ? 8 : 5; o.actors.workOn = working; if (arch === 'hall' || arch === 'bridge') o.actors.crane = { spec: subSpec('machine', 'crane'), on: working }; if(working&&subOn(ph)&&['road','parking','motorway','tunnel','bridge','sidewalk'].includes(arch)){
          const cls=({grading:'grader',compact:'roller',surfacing:'paver',paving:'paver',rolling:'roller',milling:'milling',cleaning:'sweeper'})[o.stage];
          if(cls&&!o.actors.construction.some(a=>a.spec?.cls===cls))o.actors.construction.push({spec:subSpec('machine',cls),on:true});
        } }
    }
  }
  for (const k of ['pallets', 'steel', 'concrete', 'pipes', 'gravel', 'asphalt']) if (o.mats[k]) o.mats[k] *= (1 - buildF * .9);
  const stages=o.stages||{};
  o.gravel=stages.grading??stages.compact??0;
  o.asphalt=stages.surfacing??stages.paving??0;
  if(o.done){o.build=1;o.mats={};if(['motorway','road','parking','bridge','tunnel','sidewalk'].includes(arch))o.asphalt=1;}
  o.summary=siteSummary(pr);
  if(pr.airport){
    o.runway=o.done?1:fr(pr.phases.find(ph=>ph.k==='build')||{});
    o.terminalProgress=o.done?1:fr(pr.phases.find(ph=>ph.airportTerminal)||{});
  }
  if(arch==='tunnel'&&o.dig<1)o.stageName='Razenie tunela';
  return o;
}
function livingSiteModal(id){
  const pid=+id,selected=new Set();
  const project=()=>E.P_(pid);
  let mode='all',message='',isError=false,viewer=null;
  const formatVol=n=>nf1.format(n)+' m³';
  const label=a=>(a.plate?a.plate+' · ':'')+E.assetName(a);
  const phase=k=>project()?.phases.find(x=>x.k===k&&x.unit==='m3');
  const getRows=()=>{
    const p=project(),d=phase('dig'),h=phase('haul'),x=E.projectLogistics(p),rows=[];
    const digOpen=d&&(!E.projectPhaseFinished(d)||E.loadingAfterDig(p,d))&&(!d.mode||d.mode==='own');
    const haulOpen=h&&!E.projectPhaseFinished(h)&&(!h.mode||h.mode==='own');
    for(const u of d?E.projectMachines(d):[]){
      const a=E.MA(u.mid);if(a)rows.push({key:'m:'+a.id,id:a.id,kind:'dig',a,assigned:true,desc:E.statusText(a)+' · '+(x.digDone?'Nakládka zeminy':x.loadingMid===a.id?'Nakládka 2':'Výkop'),releasing:E.projectReleasePending(d,a.id)});
    }
    for(const t of x.trucks){
      const a=E.V(t.id);if(a)rows.push({key:'v:'+a.id,id:a.id,kind:'haul',a,t,assigned:true,releasing:t.releasing,desc:({waiting:'Čaká',loading:'Nakládka '+t.bay,out:'Na skládku',unloading:'Vykladá',return:'Naspäť',arrival:'Príjazd'}[t.stage]||t.stage)+(t.held?' · pozastavený po cykle':'')+(t.priority?' · prednosť':'')+(t.rest?' · odpočinok':'')});
    }
    if(p.status!=='active')return rows;
    if(digOpen)for(const a of S().machines.filter(a=>a.status==='idle'&&a.city===p.city&&!a.proj&&!a.siteId&&E.machineFit(a,d.need)&&!(a.hire?.until<=S().t)))rows.push({key:'m:'+a.id,id:a.id,kind:'dig',a,assigned:false,desc:'Voľné · '+cn(a.city)});
    if(haulOpen)for(const a of S().vehicles.filter(a=>a.status==='idle'&&a.city&&E.haulTipper(a)&&E.projectVehicleAvailable(a)&&!E.contractBound(a)&&!E.mkdVehicle(a)))rows.push({key:'v:'+a.id,id:a.id,kind:'haul',a,assigned:false,desc:'Voľné · '+cn(a.city)});
    return rows;
  };
  const get=()=>{
    const p=project(),st=projState(pid);if(!st)return null;
    st.control={selected:[...selected],zones:p.status==='active'?[...(phase('dig')&&!E.projectPhaseFinished(phase('dig'))?['dig']:[]),...(phase('haul')&&!E.projectPhaseFinished(phase('haul'))?['haul','load']:[])]:[]};
    return st;
  };
  const updateHTML=(id,h)=>{const e=document.getElementById(id);if(e&&e.__liveHTML!==h){e.innerHTML=h;e.__liveHTML=h;}};
  const command=(fn,ok)=>{
    const err=fn();message=err||ok;isError=!!err;
    if(!err)saveGame();
    refresh();
  };
  const activeRows=()=>getRows().filter(r=>selected.has(r.key));
  function pick(key){
    const row=getRows().find(r=>r.key===key);if(!row)return;
    if(selected.has(key))selected.delete(key);
    else{
      if(row.kind==='dig'||row.assigned||activeRows().some(r=>r.kind!==row.kind||r.assigned))selected.clear();
      selected.add(key);
    }
    message='';refresh();
  }
  function zone(k){
    const p=project(),rows=activeRows(),r=rows[0];
    if(k==='load'){
      if(!r||rows.length!==1||r.kind!=='dig'||!r.assigned){message='Vyberte jedno nasadené rýpadlo. Druhé musí zostať na výkope.';isError=true;refresh();return;}
      command(()=>E.siteSetLoading(pid,r.id),label(r.a)+' · nakladacie miesto 2');return;
    }
    if(!rows.length){message='Vyberte techniku z ponuky alebo priamo v scéne.';isError=true;refresh();return;}
    if(k==='dig'&&r.kind==='dig'&&r.assigned&&rows.length===1){if(E.projectLogistics(p).loadingMid!==r.id){message=E.loadingAfterDig(p,phase('dig'))?'Rýpadlo je pridelené na nakládku.':'Rýpadlo už pracuje na výkope.';isError=false;refresh();return;}command(()=>E.siteSetLoading(pid,null),'Rýpadlo na výkope.');return;}
    if(rows.some(r=>r.kind!==k||r.assigned)){message='Vyberte voľnú techniku vhodnú pre túto úlohu.';isError=true;refresh();return;}
    command(()=>E.siteDeploy(pid,k,rows.map(r=>r.id)),rows.length+' × technika nasadená.');
    if(!isError){selected.clear();if(rows.length===1)selected.add(r.key);refresh();}
  }
  function refresh(){
    if(!document.getElementById('live-world'))return;
    const p=project(),x=E.projectLogistics(p);if(!x)return;
    const rows=getRows(),keys=new Set(rows.map(r=>r.key));for(const k of selected)if(!keys.has(k))selected.delete(k);
    const current=rows.filter(r=>selected.has(r.key)),r=current[0],active=p.status==='active';
    const kpi=(n,v,s='')=>`<div><span>${n}</span><b>${v}</b>${s?'<small>'+s+'</small>':''}</div>`;
    const waiting=x.trucks.filter(t=>t.stage==='waiting'&&t.attached&&!t.held&&!t.releasing).length;
    updateHTML('live-kpis',kpi('Výkop',formatVol(x.dug),nf1.format(x.digRate)+' m³/h')+kpi('Na stavbe',formatVol(x.stock),formatVol(x.onTruck)+' na autách')+kpi('Odvezené',formatVol(x.hauled),nf1.format(x.haulRate)+' m³/h')+kpi('Nakládka',x.trucks.filter(t=>t.stage==='loading'&&t.bay).length+' / '+x.loadingBays,waiting+' čaká'));
    updateHTML('live-clock',`<b>${E.fmtT(S().t)}</b> <span class="sub">${active?esc(siteSummary(p)):'Stavba ukončená'}</span><div class="live-speed">${E.simulationSpeeds(S()).map(v=>`<button class="btn sm ${S().speed===v?'pri':''}" data-a="live-speed" data-id="${v}" aria-pressed="${S().speed===v}">${v?v+'×':'Ⅱ'}</button>`).join('')}</div>`);
    updateHTML('live-roster',rows.filter(q=>mode==='all'||mode==='assigned'&&q.assigned||mode==='free'&&!q.assigned).map(q=>`<button class="live-unit ${selected.has(q.key)?'selected':''}" data-a="live-select" data-key="${q.key}" aria-pressed="${selected.has(q.key)}"><span class="live-unit-icon">${q.kind==='dig'?'⚙':'▰'}</span><span class="grow"><b>${esc(label(q.a))}</b><small>${esc(q.desc)}${q.releasing?' · uvoľňuje sa':''}</small></span><span class="badge ${q.assigned?'pri':'ok'}">${q.assigned?'Nasadené':'Voľné'}</span></button>`).join('')||'<p class="hint">Žiadna dostupná technika v tejto kategórii.</p>');
    updateHTML('live-zones',active?`<button class="btn ${r?.kind==='dig'?'pri':''}" data-a="live-zone" data-key="dig" ${phase('dig')&&(!x.digDone||E.loadingAfterDig(p,phase('dig')))?'':'disabled'}>${x.digDone?'Nakládka':'Výkop'}</button><button class="btn ${r?.kind==='haul'&&!r.assigned?'pri':''}" data-a="live-zone" data-key="haul" ${phase('haul')&&!E.projectPhaseFinished(phase('haul'))?'':'disabled'}>Odvoz</button><button class="btn" data-a="live-zone" data-key="load" ${r?.kind==='dig'&&r.assigned&&!x.digDone&&x.loadingMid!==r.id?'':'disabled'}>Nakládka 2</button>`:'');
    const cmd=(key,label)=>`<button class="btn sm" data-a="live-command" data-key="${key}">${label}</button>`;
    const work=r?.assigned&&active;
    updateHTML('live-action',`<b>${current.length===1?esc(label(r.a)):current.length?current.length+' vybraných vozidiel':'Vyberte techniku'}</b>
      <span class="sub">${!current.length?'Označte stroj alebo skupinu sklápačov, potom zvoľte pracovnú plochu.':r.assigned?esc(r.desc):'Pripravené na pridelenie pracovnej úlohy.'}</span>
      ${work?`<div class="live-zone-list">${r.releasing?cmd('retain','Ponechať na stavbe'):((r.kind==='haul'?cmd(r.t.held?'resume':'hold',r.t.held?'Pokračovať':'Pozastaviť po cykle')+(!r.t.held?cmd('priority',r.t.priority?'Zrušiť prednosť':'Prednosť pri nakládke'):''):x.loadingMid===r.id?cmd('dig-role','Vrátiť na výkop'):'')+cmd('release','Uvoľniť techniku'))}</div>`:''}
      ${message?`<p class="${isError?'bad':'ok'}" role="status">${esc(message)}</p>`:''}`);
    const status=E.projectEconomy(p);
    const mainBuild=p.phases.find(ph=>ph.k==='build');
    const stage=mainBuild&&E.constructionStage(p,mainBuild);
    const operation=p.type==='tunel'&&x.dug<x.total?'Razenie tunela':stage?.n;
    updateHTML('live-bottom',`${operation?'<span>Etapa <b>'+esc(operation)+'</b></span>':''}<span>Odhad zemných prác <b>${x.eta==null?'–':E.fmtT(x.eta)}</b></span><span>Výsledok po rezerve <b>${status.stressProfit==null?'–':eur(status.stressProfit)}</b></span><span>Čakanie sklápačov <b>${Math.round((x.stats.waiting||0)/60*10)/10} h</b></span>`);
  }
  const initial=project(),title=esc(initial.n);
  const modal={wide:true,full:true,title,sub:'Živé stavenisko · vyberte techniku a zadajte úlohu priamo v scéne',
    body:()=>`<div id="live-world" class="live-world"><div class="live-clock" id="live-clock"></div><div class="live-kpis" id="live-kpis"></div>
      <div class="live-layout"><section class="live-scene"><div class="s3d live-canvas" id="live-canvas"><div class="live-fallback" id="live-fallback">Pracovné plochy – príkazy zostávajú dostupné aj bez 3D.</div></div><div class="live-zone-list" id="live-zones"></div><div class="live-selection" id="live-action"></div></section>
      <section class="live-fleet"><div class="row sp"><b>Technika</b><button class="btn sm" data-a="live-clear">Zrušiť výber</button></div><div class="live-filter">${[['all','Všetko'],['assigned','Na stavbe'],['free','Voľné']].map(([k,n])=>`<button class="btn sm ${k===mode?'pri':''}" data-a="live-filter" data-key="${k}">${n}</button>`).join('')}</div><div id="live-roster" class="live-roster"></div><div class="live-zone-list">${phase('dig')?`<button class="btn sm" data-a="live-detail" data-key="dig">Ďalšie stroje a presun</button>`:''}${phase('haul')?`<button class="btn sm" data-a="live-detail" data-key="haul">Ďalšie vozidlá</button>`:''}</div></section></div>
      <div class="s3d-info" id="live-bottom"></div></div>`,
    foot:()=>'<button class="btn pri" data-a="mclose">Späť na projekty</button>',
    act(a,b){
      const k=b.dataset.key;
      if(a==='live-select')pick(k);
      if(a==='live-zone')zone(k);
      if(a==='live-clear'){selected.clear();message='';refresh();}
      if(a==='live-filter'){mode=k;for(const btn of document.querySelectorAll('[data-a="live-filter"]'))btn.classList.toggle('pri',btn.dataset.key===mode);refresh();}
      if(a==='live-speed'){if(E.setSimulationSpeed(+b.dataset.id)){simClock?.reset();header(false);saveGame();refresh();}}
      if(a==='live-detail'){const ph=phase(k);if(ph)phaseModal(pid,ph.i);}
      if(a==='live-command'){
        const r=activeRows()[0];if(!r?.assigned)return;const ph=phase(r.kind);
        if(k==='release')command(()=>E.releaseProjectResource(pid,ph.i,r.id),'Uvoľnenie techniky zadané. Rozbehnutá jazda sa dokončí.');
        else if(k==='retain')command(()=>E.retainProjectResource(pid,ph.i,r.id),'Technika zostáva na stavbe.');
        else if(k==='dig-role')command(()=>E.siteSetLoading(pid,null),'Rýpadlo sa vrátilo na výkop.');
        else command(()=>E.siteSetTruck(pid,r.id,k),'Príkaz prijatý.');
      }
    }};
  openModal(modal);refresh();
  requestAnimationFrame(()=>{
    const el=document.getElementById('live-canvas');if(!el||MOD!==modal)return;
    if(m3ok()&&window.SITE3D){
      try{viewer=window.SITE3D.mount(el,get,hit=>{if(MOD!==modal)return;if(hit.entity)pick(hit.entity);else if(hit.zone)zone(hit.zone);});if(viewer)document.getElementById('live-fallback')?.remove();}
      catch(err){console.warn('3D stavenisko:',err);}
    }
  });
  const timer=setInterval(()=>{if(MOD!==modal||!document.getElementById('live-world')){clearInterval(timer);viewer?.destroy();return;}refresh();},750);
}

function s3dModal(kind, id) {
  if(kind==='proj'&&E.P_(id)?.earthwork&&E.P_(id)?.status==='active')return livingSiteModal(id);
  const get = () => kind === 'site' ? siteState(id) : projState(id);
  const st0 = get(); if (!st0) return;
  if (!m3ok()) { toast('3D zobrazenie nie je na tomto zariadení dostupné (chýba WebGL).', 'warn'); return; }
  openModal({ wide: true, full: true, title: esc(st0.name), sub: 'Stavenisko v 3D – ťahaním otočíte, kolieskom alebo dvoma prstami priblížite',
    body: () => `<div class="s3d" id="s3d-${kind}-${id}"></div><div class="s3d-info" id="s3di-${kind}-${id}">${s3dInfo(get())}</div>`,
    foot: () => `<button class="btn" data-a="mclose">Zavrieť</button>` });
  requestAnimationFrame(() => { const el = document.getElementById(`s3d-${kind}-${id}`); if (el && !el.dataset.on && window.SITE3D) { el.dataset.on = '1'; window.SITE3D.mount(el, () => get() || st0); } });
  const iv = setInterval(() => { const el = document.getElementById(`s3di-${kind}-${id}`); if (!el) { clearInterval(iv); return; } const h = s3dInfo(get()); if (el.innerHTML !== h) el.innerHTML = h; }, 1000);
}
function s3dInfo(o) {
  if (!o) return '';
  const act = o.actors || {}, on = (act.construction||[]).some(a=>a.on) || (act.dig && act.dig.on) || (act.digs || []).some(x => x.on) || act.tipOn || (act.loader && act.loader.on) || (act.dozer && act.dozer.on) || (act.roller && act.roller.on) || (act.crane && act.crane.on) || act.workOn;
  const pc = v => Math.round(v * 100) + ' %';
  const st = o.done ? 'Dokončené' : on ? 'Práce prebiehajú' : !o.weekend && !E.isWorkday(S().t) ? 'Víkend – na stavbe sa nepracuje' : E.projectWorkNow(o, S().t) ? 'Čaká sa na techniku alebo ďalšiu fázu' : 'Mimo pracovného času' + (o.earthwork ? ' (' + E.PROJECT_SHIFT_OPTIONS[o.earthwork.shift].n + ')' : ' (7:00 – 16:00)');
  return `<span class="badge ${on ? 'ok' : o.done ? 'pri' : ''}">${st}</span>${o.summary?`<span>${esc(o.summary)}</span>`:""}${o.stageName?`<span>${esc(o.stageName)}</span>`:""}${(act.digs || []).length ? `<span>Rýpadlá na stavbe: ${act.digs.length}</span>` : ''}${o.dig ? `<span>Výkop ${pc(o.dig)}</span>` : ''}${o.haul ? `<span>Odvoz ${pc(o.haul)}</span>` : ''}${o.gravel && !o.rollerOnly ? `<span>Štrk ${pc(o.gravel)}</span>` : ''}${o.asphalt ? `<span>Asfalt ${pc(o.asphalt)}</span>` : ''}${o.build ? `<span>${o.rollerOnly ? 'Zhutnené' : 'Stavba'} ${pc(o.build)}</span>` : ''}`;
}
const NAVI = {
  logistika:'<path d="M3 9 12 4l9 5v11H3zM7 20v-8h10v8M7 16h10M12 12v8"/>',
  priemysel:'<path d="M3 21V10l6 3V9l6 3 1-9h4l1 18H3zM7 17h1m3 0h1m3 0h1"/>',
  plavba:'<path d="M2 19q2 3 5 0 2 3 5 0 2 3 5 0 3 3 5 0M5 17l-2-5 9-3 9 3-2 5M6 11V5h12v6M10 5V2h4v3M12 9v8"/>',
  letectvo:'<path d="M12 2c1 0 1.5 1 1.5 2v5l8 5v2l-8-2.5V19l2.5 2v1l-4-1-4 1v-1l2.5-2v-5.5L2.5 16v-2l8-5V4c0-1 .5-2 1.5-2Z"/>',
  zeleznica:'<rect x="5" y="3" width="14" height="16" rx="3"/><path d="M5 12h14M8 19l-2 3m10-3 2 3M8 16h1m6 0h1M12 3v9"/>',
  autobusy: '<rect x="4" y="3" width="16" height="16" rx="3"/><path d="M4 13h16M8 19v2M16 19v2M8 16h.01M16 16h.01M12 3v10"/>',
  vyroba:'<path d="M3 20V10l6-4v7l6-4v4l6-4v11H3zM6 17h2m4 0h2m4 0h1M5 8V3h3v3"/>',
  upozornenia:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  ekonomika:'<path d="M3 19h18M5 15l4-4 4 3 6-8M15 6h4v4"/>',
  online: '<path d="M3 7h17l-4-4M20 7l-4 4M21 17H4l4 4M4 17l4-4"/>',
  kalendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18M8 15h2m4 0h2m-8 3h2"/>',
  materialy: '<path d="M3 19L9 7l4 7 3-4 5 9H3z"/><path d="M8 19v-3m8 3v-3"/>',
  prehlad: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  mapa: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>',
  dispecing: '<path d="M3 7h11a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h12"/><circle cx="3" cy="7" r="1"/><circle cx="21" cy="19" r="1"/>',
  zakazky: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  stavby: '<path d="M2 20h20M5 20V10l7-5 7 5v10M9 20v-5h6v5"/>',
  flotila: '<path d="M2 6h11v10H2zM13 9h5l4 4v3h-9"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  zamestnanci: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6M17 4a4 4 0 0 1 0 8M22 21c0-3-1.5-5-4-6"/>',
  predajcovia: '<path d="M3 9l2-5h14l2 5M3 9v11h18V9M3 9h18M9 20v-6h6v6"/>',
  bazar: '<path d="M20 12l-8 8-9-9V3h8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  prirucka: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M9 7h6M9 11h6"/>',
  kariera: '<path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"/>',
  statistiky: '<path d="M4 19V5M4 19h16"/><path d="M8 15l3-4 3 2 5-6"/>',
  financie: '<path d="M3 20h18M6 16V9M11 16V5M16 16v-6M21 16V8"/>',
  projekty: '<path d="M3 21h18M5 21V8l7-4 7 4v13M9 21v-4h6v4M9 10h.01M15 10h.01M9 14h.01M15 14h.01"/>',
  pobocky: '<path d="M3 21V9l9-5 9 5v12M8 21v-6h8v6M3 21h18"/>',
  kampan: '<path d="M4 21V4M4 4h12l-2 4 2 4H4"/>',
  areal: '<path d="M2 21h20M4 21V10h6v11M10 21V5h10v16M13 8h4M13 12h4M13 16h4M6 13h2M6 17h2"/>',
  poistenie: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  trh: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  banka: '<path d="M3 10l9-6 9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 21h18"/>',
  dielna: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  naklady: '<path d="M3 3h18v4H3zM5 7v13h14V7M9 11h6M9 15h4"/>',
  uspechy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  nastavenia: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'
};
const LOGO = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 19V10l7-4v7l6-4v4l5-3v9H3zM6 17h2m4 0h2m4 0h1M5 8V4h3v2"/></svg>';
const GAME_NAME = 'European Industry Simulator';
const BRAND = '<span class="logo" aria-hidden="true">'+LOGO+'</span><span class="brand-wordmark">European Industry <span>Simulator</span></span>';
const focusOf = s => s?.company?.startProfile ? D.BUSINESS_SECTORS[D.businessSector(s.company.sector)] : { ...D.BUSINESS_SECTORS.general, route: 'zakazky', action: 'Nová zákazka' };

/* ---------- pomocné prvky ---------- */
const badge = (t, tone = '') => `<span class="badge ${tone}">${esc(t)}</span>`;
const bar = (pct, tone) => `<div class="bar ${tone || ''}"><i style="width:${Math.max(0, Math.min(100, pct)).toFixed(1)}%"></i></div>`;
const plateH = p => `<span class="plate"><b>SK</b><span>${esc(p)}</span></span>`;
const lics = p => p.lic.map(l => `<span class="lic">${l === 'STROJ' ? 'Strojník' : l}</span>`).join('');
const stars = n => '★'.repeat(n) + '☆'.repeat(5 - n);
const wearTone = w => w >= 95 ? 'bad' : w >= 75 ? 'warn' : 'ok';
function table(cols, rows, opts = {}) {
  if (!rows.length) return `<div class="empty">${opts.empty || 'Žiadne záznamy.'}</div>`;
  return `<div class="tw"><table class="t stack"><thead><tr>${cols.map(c => `<th class="${c.num ? 'num' : ''}">${c.h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr class="${r._click ? 'click' : ''}" ${r._click ? `tabindex="0" data-a="${r._click}" data-id="${r._id}"` : ''}>${cols.map((c, i) => `<td data-l="${esc(c.h)}" class="${c.num ? 'num' : ''}${i === 0 ? ' first' : ''}${c.act ? ' act' : ''}${c.mobileWide ? ' mobile-wide' : ''}">${r[c.k] == null || r[c.k] === '' ? '' : `<div class="cv">${r[c.k]}</div>`}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function toast(msg, tone = 'info') {
  const box = $('#toasts'); if(!box)return; while (box.children.length >= (window.matchMedia('(max-width: 1023px)').matches?1:4)) box.firstChild.remove();
  const el = document.createElement('div'); el.className = 'toast ' + tone; el.textContent = msg; box.append(el);
  setTimeout(() => el.remove(), 5000);
}
const cityOptions = (sel, filter, intl) => {
  const by = {}; G.cities.forEach(c => { (by[c[4]] = by[c[4]] || []).push(c); });
  return G.kraje.concat(Object.entries(intl ? D.COUNTRIES : {}).filter(([k]) => k !== 'SK').map(([id, c]) => ({ id, n: c.n }))).map(k => `<optgroup label="${esc(k.n)}">${(by[k.id] || []).filter(c => !filter || filter(c[0])).sort((a, b) => a[1].localeCompare(b[1], 'sk')).map(c => `<option value="${c[0]}" ${c[0] === sel ? 'selected' : ''}>${esc(c[1])}</option>`).join('')}</optgroup>`).join('');
};


/* ---------- prostredie, celá obrazovka, načítavanie ---------- */
const UA = navigator.userAgent || '';
const IS_DESKTOP = /Electron/.test(UA), IS_ANDROID = /DispecerSK-Android/.test(UA), IS_APP = IS_DESKTOP || IS_ANDROID;
let deskFs = true;
if (window.dsk) { window.dsk.isFullscreen().then(v => { deskFs = v; }); window.addEventListener('resize', () => window.dsk.isFullscreen().then(v => { deskFs = v; })); }
const fsEl = () => window.dsk ? deskFs : (document.fullscreenElement || document.webkitFullscreenElement);
async function enterFs() { const r = document.documentElement; try { await (r.requestFullscreen ? r.requestFullscreen({ navigationUI: 'hide' }) : r.webkitRequestFullscreen()); return true; } catch (e) { return false; } }
async function exitFs() { try { await (document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen()); } catch (e) {} }
async function toggleFs() { if (window.dsk) { deskFs = !(await window.dsk.toggleFullscreen()) ? false : true; deskFs = await window.dsk.isFullscreen(); setTimeout(() => { if (S()) render(); }, 150); return; } if (fsEl()) await exitFs(); else if (!(await enterFs())) toast('Celú obrazovku tu prehliadač nepovolil. Skús kláves F11.', 'warn'); setTimeout(() => { if (S()) render(); }, 150); }
const TIPS = [
  'Vyberaj zákazky blízko voľného vozidla – prázdna jazda na nakládku stojí palivo aj čas.',
  'Vodič smie jazdiť 9 hodín denne. Po 4,5 h jazdy musí mať 45 min prestávku.',
  'Nad 95 % servisného intervalu hrozia poruchy na ceste. Servis je lacnejší ako odťahovka.',
  'Na stavbách sa pracuje v pracovné dni od 7:00 a faktúra ide každý večer.',
  'Kolesové rýpadlá a JCB prídu na stavbu po vlastnej osi, pásové rýpadlo potrebuje podvalník.',
  'Ťahač bez návesu nevezie nič. Náves pripojíš v detaile ťahača.',
  'Leasing šetrí hotovosť: 20 % akontácia a 48 mesačných splátok.',
  'Neplatná STK znamená, že vozidlo nemožno vypraviť. Sleduj upozornenia na prehľade.',
  'Meškanie znižuje platbu o 25 % a spoľahlivosť firmy. Lepšie odmietnuť ako nestihnúť.'
];
let loaderEl = null, tipTimer = null;
function showLoader(title) {
  if (!loaderEl) {
    loaderEl = document.createElement('div'); loaderEl.id = 'loader';
    const sk = G.countries.find(c => c.id === 'SVK');
    const pts = sk.r[0].map(p => [((p[0] - 16.8) * 0.661 * 100).toFixed(1), ((49.65 - p[1]) * 100).toFixed(1)]);
    const d = 'M' + pts.map(p => p.join(',')).join('L') + 'Z';
    loaderEl.innerHTML = `<div class="ld-in"><svg class="ld-map" viewBox="-6 -6 400 220" aria-hidden="true"><path pathLength="1" d="${d}"/><g class="ld-dots">${G.cities.filter(c => c[5] >= 40 && E.SK_KRAJE.includes(c[4])).map(c => `<circle cx="${((c[2] - 16.8) * 66.1).toFixed(1)}" cy="${((49.65 - c[3]) * 100).toFixed(1)}" r="3"/>`).join('')}</g></svg>
      <div class="brand ld-brand">${BRAND}</div>
      <p class="ld-sub">Doprava · Stavebníctvo · Výroba</p>
      <div class="ld-bar"><i id="ld-fill"></i></div><p class="ld-st" id="ld-st"></p>
      <div class="ld-act" id="ld-act" hidden></div>
      <p class="ld-tip" id="ld-tip"></p>
      <p class="ld-ver">Verzia ${VER.startsWith('__') ? 'vývojová' : esc(VER)}</p></div>`;
    document.body.append(loaderEl);
    let ti = Math.floor(Math.random() * TIPS.length);
    const tip = () => { const el = $('#ld-tip'); if (el) el.textContent = 'Tip: ' + TIPS[ti++ % TIPS.length]; };
    tip(); tipTimer = setInterval(tip, 4500);
  }
  loaderEl.classList.remove('out'); loaderEl.hidden = false;
  { const a = $('#ld-act'); if (a) { a.hidden = true; a.innerHTML = ''; } }
  if (title) setLoad(0, title);
}
function setLoad(pct, text) { const f = $('#ld-fill'); if (f) f.style.width = Math.round(pct) + '%'; if (text != null) { const t = $('#ld-st'); if (t) t.textContent = text; } }
function hideLoader() {
  if (!loaderEl) return;
  loaderEl.classList.add('out');
  clearInterval(tipTimer); tipTimer = null;
  const el = loaderEl; loaderEl = null;
  setTimeout(() => el.remove(), 450);
}
const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const wait = ms => new Promise(r => setTimeout(r, ms));
async function runStages(stages, from = 0, to = 100) {
  for (let i = 0; i < stages.length; i++) {
    const [txt, fn, ms] = stages[i];
    setLoad(from + (to - from) * i / stages.length, txt);
    const t0 = performance.now();
    await frame(); if (fn) await fn();
    const left = (ms || 0) - (performance.now() - t0); if (left > 0) await wait(left);
  }
  setLoad(to);
}

/* ---------- prihlásenie ---------- */
let authTab = 'login', authPicked = false;
let artMap = null;
function renderAuth(msg) {
  const accs = LS.get(K_ACC, []);
  if (!accs.length && authTab === 'login' && !authPicked) authTab = 'register';
  $('#root').innerHTML = `<div class="auth">
  <section class="auth-art"><div class="mapbg" id="artmap"></div>
    <div class="brand">${BRAND}</div>
    <div><h2>Vybudujte vlastnú priemyselnú a dopravnú spoločnosť.</h2>
    <p>Vyberte si odvetvie a riaďte firmu: prepravy, stavebné projekty, výrobu, vlastné areály, zamestnancov a financie.</p>
    <ul><li>Domáca a medzinárodná doprava</li><li>Stavebné zákazky, vlastné prevádzky a výroba</li><li>Vozový park, ľudia, financie a rast firmy</li></ul></div>
    <p class="hint" style="color:#8f9bb0">Verzia ${VER.startsWith('__') ? 'vývojová' : esc(VER)} · simulácia, údaje sú orientačné</p>
  </section>
  <section class="auth-form"><div class="auth-box">
    <h1>${authTab === 'login' ? 'Prihlásenie' : 'Vytvorenie účtu'}</h1>
    <p class="mute">${authTab === 'login' ? 'Prihláste sa do svojej firmy.' : CLOUD_ON ? 'Verejná beta · vytvorte si miestny účet. Cloudové registrácie sú zatiaľ obmedzené.' : 'Účet sa vytvorí v tomto zariadení.'}</p>
    <div class="tabs" role="tablist"><button type="button" class="${authTab === 'login' ? 'on' : ''}" data-a="authtab" data-v="login">Prihlásenie</button><button type="button" class="${authTab === 'register' ? 'on' : ''}" data-a="authtab" data-v="register">Nový účet</button></div>
    <form id="authf" novalidate>
      ${authTab === 'register' ? `<div class="field"><label class="f" for="a-name">Meno a priezvisko</label><input id="a-name" type="text" autocomplete="name" required></div>` : ''}
      <div class="field"><label class="f" for="a-mail">E-mail</label><input id="a-mail" type="email" autocomplete="email" required ${accs.length === 1 && authTab === 'login' ? `value="${esc(accs[0].email)}"` : ''}></div>
      <div class="field"><label class="f" for="a-pw">Heslo</label><input id="a-pw" type="password" autocomplete="${authTab === 'login' ? 'current-password' : 'new-password'}" required minlength="6"></div>
      ${authTab === 'register' ? `<div class="field"><label class="f" for="a-pw2">Heslo znova</label><input id="a-pw2" type="password" autocomplete="new-password" required></div>` : ''}
      <label class="check"><input type="checkbox" id="a-rem" checked> Zostať prihlásený na tomto zariadení</label>
      ${CLOUD_ON && (authTab==='register'||accs.some(a=>!a.cloud)) ? '<label class="check"><input type="checkbox" id="a-local" '+(authTab==='register'||accs.every(a=>!a.cloud)?'checked':'')+'> Miestny účet bez synchronizácie</label>' : ''}
      <p class="err" id="a-err">${esc(msg || '')}</p>
      <button class="btn pri" style="width:100%;min-height:42px" type="submit">${authTab === 'login' ? 'Prihlásiť sa' : 'Vytvoriť účet'}</button>
    </form>
    <p class="hint" style="margin-top:16px">${CLOUD_ON ? 'Miestna kariéra ostáva iba v tomto zariadení. Pravidelne si stiahnite zálohu. Pre online prihlásenie vypnite voľbu miestneho účtu. Nové online účty vyžadujú podporovanú e-mailovú adresu.' : 'Účty a postup sa ukladajú len v tomto zariadení. Heslo sa ukladá zašifrované (PBKDF2).'}</p>
  </div></section></div>`;
  if (artMap) artMap.destroy();
  artMap = window.MapView($('#artmap'), {});
  $('#authf').addEventListener('submit', onAuth);
  const f = $('#authf input'); if (f) f.focus();
}
const cloudErr = e => e.offline ? 'Nie je pripojenie na internet. Skúste to znova.' : /invalid login|invalid_credentials/i.test(e.message + e.code) ? 'Nesprávny e-mail alebo heslo.' : /not confirmed/i.test(e.message) ? 'E-mail ešte nie je potvrdený – kliknite na odkaz v správe, ktorú sme vám poslali.' : /already registered|user_already_exists/i.test(e.message + e.code) ? 'Účet s týmto e-mailom už existuje – prihláste sa.' : /password/i.test(e.message) ? 'Heslo je príliš slabé (aspoň 6 znakov).' : /rate limit|too many/i.test(e.message) ? 'Príliš veľa pokusov, skúste to o chvíľu.' : 'Online účet nie je dostupný: ' + e.message;
async function cloudAcc(pw) {
  const ses = Cloud.ses, accs = LS.get(K_ACC, []);
  let acc = accs.find(a => a.id === 'c_' + ses.uid);
  if (!acc) { acc = { id: 'c_' + ses.uid, name: ses.name, email: ses.email, cloud: true, created: Date.now() }; accs.push(acc); }
  if (pw) { acc.salt = acc.salt || Math.random().toString(36).slice(2); acc.hash = await hashPw(pw, acc.salt); }
  LS.set(K_ACC, accs);
  const leg = accs.find(a=>!a.cloud && a.email===acc.email);
  if (leg && pw && leg.hash===await hashPw(pw,leg.salt)) return {...acc,importId:leg.id};
  return acc;
}
function chooseCareer(local,remote,preferRemote) {
  const valid = st => st?.v === 2 && !st.sandbox && !!st.company?.name;
  if (remote && (!valid(remote.data) || !Number.isSafeInteger(remote.rev) || remote.rev < 1)) return 'invalid';
  if (!remote) return preferRemote ? 'invalid' : valid(local) ? 'local' : 'new';
  if (preferRemote || !valid(local)) return 'remote';
  if (local._sync?.base > remote.rev) return 'invalid';
  if (!local._sync?.pending) return 'remote';
  return local._sync.base === remote.rev ? 'local' : 'conflict';
}
async function cloudEnter(acc, preferRemote=false) {
  const uid = acc.id.slice(2);
  const fail = msg => {
    Sync.stop(); Cloud.clear(); sessionClear(); USER=null; E.S=null;
    hideLoader(); authTab='login'; renderAuth(msg);
  };
  if (Cloud.ses?.uid !== uid) return fail('Prihláste sa znova.');
  showLoader('Synchronizujem postup s online účtom…');
  let local = LS.get(K_SAVE(acc.id), null), remote = null, offline=false;
  try { remote = await Cloud.get(); }
  catch(e) {
    if (!e.offline || preferRemote || !local?._sync) return fail(cloudErr(e));
    offline=true;
  }
  if (!local && acc.importId) {
    local = LS.get(K_SAVE(acc.importId),null);
    if (local) local._sync = {base:0,pending:true};
  }
  delete acc.importId;
  let choice = chooseCareer(local,remote,preferRemote);
  if ((local && choice==='new') || choice==='invalid' || (!remote && !offline && local?._sync?.base>0))
    return fail('Online uloženie sa nepodarilo overiť. Miestna kariéra zostala zachovaná.');
  if (choice==='conflict') {
    hideLoader();
    choice = await new Promise(resolve=>openModal({
      noClose:true,title:'Vyberte kariéru',
      body:()=>`<p>Obe zariadenia zmenili postup. Vybraná verzia nahradí druhú.</p>
        <p>Tu: ${esc(local.company.name)} · ${new Date(local.last).toLocaleString('sk-SK')}</p>
        <p>Online: ${esc(remote.data.company.name)} · ${new Date(remote.updated_at).toLocaleString('sk-SK')}</p>`,
      foot:()=>'<button class="btn" data-a="sy-cancel">Zrušiť</button><button class="btn" data-a="sy-local">Použiť miestnu</button><button class="btn pri" data-a="sy-remote">Použiť online</button>',
      act:a=>{ if(['sy-cancel','sy-local','sy-remote'].includes(a)){ closeModal(); resolve(a.slice(3)); } }
    }));
    if (choice==='cancel') return fail('Kariéry ostali bez zmeny.');
  }
  const rev = remote?.rev ?? local?._sync?.base ?? 0;
  const st = choice==='remote' ? remote.data : choice==='local' ? local : null;
  const pending = choice==='local';
  if (st && !LS.set(K_SAVE(acc.id),{...st,user:acc.id,_sync:{base:rev,pending}}))
    return fail('Nedostatok miesta na uloženie kariéry. Uvoľnite miesto a skúste znova.');
  Sync.start(uid,rev,pending);
  if (offline) Sync.state='offline';
  await login(acc,Cloud.remember);
  if (offline) toast('Ste offline – postup sa zosynchronizuje, keď bude internet.', 'warn');
}
async function onAuth(e) {
  e.preventDefault();
  const err = m => { $('#a-err').textContent = m; };
  const mail = $('#a-mail').value.trim().toLowerCase(), pw = $('#a-pw').value, rem = $('#a-rem').checked;
  const accs = LS.get(K_ACC, []);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return err('Zadajte platný e-mail.');
  if (CLOUD_ON && !$('#a-local')?.checked) {
    Cloud.remember = rem;
    const btn = $('#authf button[type=submit]'); btn.disabled = true; err('');
    try {
      if (authTab === 'register') {
        const name = $('#a-name').value.trim();
        if (name.length < 2) return err('Zadajte meno.');
        if (pw.length < 6) return err('Heslo musí mať aspoň 6 znakov.');
        if (pw !== $('#a-pw2').value) return err('Heslá sa nezhodujú.');
        const r = await Cloud.signUp(mail, pw, name);
        if (r === 'confirm') { authTab = 'login'; return renderAuth('Účet je vytvorený. Potvrďte ho odkazom v e-maile a potom sa prihláste.'); }
        return await cloudEnter(await cloudAcc(pw));
      }
      try { await Cloud.signIn(mail, pw); return await cloudEnter(await cloudAcc(pw)); }
      catch (ex) {
        const leg = accs.find(a => !a.cloud && a.email === mail);
        if ((ex.code === 'invalid_credentials' || /invalid login credentials/i.test(ex.message)) && leg && leg.hash === await hashPw(pw, leg.salt)) { // prepojenie lokálneho účtu s online účtom
          const r = await Cloud.signUp(mail, pw, leg.name);
          if (r === 'confirm') return err('Skontrolujte e-mail a potvrďte účet. Ak ste sa už registrovali, použite heslo k online účtu.');
          return await cloudEnter(await cloudAcc(pw));
        }
        const cached = accs.find(a => a.cloud && a.email === mail);
        if (ex.offline && cached && cached.hash && cached.hash === await hashPw(pw, cached.salt) && Cloud.restore(cached.id)) return cloudEnter(cached);
        return err(cloudErr(ex));
      }
    } catch (ex) { return err(cloudErr(ex)); }
    finally { const b2 = $('#authf button[type=submit]'); if (b2) b2.disabled = false; }
  }
  if (authTab === 'register') {
    const name = $('#a-name').value.trim();
    if (name.length < 2) return err('Zadajte meno.');
    if (pw.length < 6) return err('Heslo musí mať aspoň 6 znakov.');
    if (pw !== $('#a-pw2').value) return err('Heslá sa nezhodujú.');
    if (accs.some(a => a.email === mail)) return err('Účet s týmto e-mailom už existuje.');
    const salt = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const acc = { id: 'u' + Date.now().toString(36), name, email: mail, salt, hash: await hashPw(pw, salt), created: Date.now() };
    accs.push(acc);
    if (!LS.set(K_ACC, accs)) return err('Úložisko v tomto prehliadači nie je dostupné.');
    login(acc, rem);
  } else {
    const acc = accs.find(a => !a.cloud && a.email === mail);
    if (!acc || acc.hash !== await hashPw(pw, acc.salt)) return err('Nesprávny e-mail alebo heslo.');
    login(acc, rem);
  }
}
async function login(acc, rem) {
  USER = acc; sessionSet(acc.id, rem);
  let st = LS.get(K_SAVE(acc.id), null);
  if (!(st && st.v === 2 && st.sandbox!==true)) { hideLoader(); renderOnboard(); return; }
  delete st._sync;
  const test = LS.get(K_TEST(acc.id),null);
  if(LS.get(K_TEST_ACTIVE(acc.id),false) && validSandbox(test,acc.id))st=test;
  showLoader('Otváram firmu ' + st.company.name + '…');
  E.S = E.migrate(st);
  const total = isSandbox() ? 0 : Math.min(1440, Math.max(0, Math.floor((Date.now() - (st.last || Date.now())) / 1000)));
  await runStages([['Načítavam vozový park a zamestnancov…', null, 350], ['Obnovujem dispečing a stavby…', null, 350]], 0, 30);
  if (total > 0) {
    quiet = true;
    try { for (let done = 0; done < total;) { const n = Math.min(90, total - done); for (let i = 0; i < n; i++) E.step(); done += n; setLoad(30 + 65 * done / total, `Dobieham čas, kým ste boli preč: ${dur(done)} z ${dur(total)}`); await frame(); } }
    finally { quiet = false; }
  }
  setLoad(100, 'Hotovo');
  await wait(250);
  startApp(); hideLoader();
  if (total > 10) toast(`Kým ste boli preč, ubehlo ${dur(total)} simulovaného času.`, 'ok');
}
async function logout() {
  saveGame(); stopLoop();
  if (USER && USER.cloud) {
    showLoader('Ukladám postup online…'); await Sync.push(true); hideLoader();
    if (Sync.lost) return;
    if (Sync.dirty && !isSandbox()) {
      if (!saveGame()) { startLoop(); return; }
      toast('Posledné zmeny ostali v tomto zariadení. Pred prechodom na iné sa tu znova prihláste a uložte online.', 'warn');
    }
    Sync.stop(); Cloud.clear();
  }
  sessionClear(); USER = null; E.S = null; closeModal(); authTab = 'login'; renderAuth();
}

/* ---------- založenie firmy ---------- */
function renderOnboard(msg) {
  const ico = String(rnd8());
  $('#root').innerHTML = `<div class="onb">
  <div class="brand" style="color:var(--ink)">${BRAND}</div>
  <div class="steps"><span>1 Účet vytvorený</span><span class="on">2 Založenie firmy</span><span>3 Začiatok podnikania</span></div>
  <h1>Založte svoju firmu</h1><p class="mute">Dobrý deň, ${esc(USER.name)}. Vyberte odvetvie – neskôr sa môžete rozšíriť do všetkých dostupných oblastí.</p>
  <form id="onbf" class="card" style="margin-top:18px" novalidate><div class="bd">
   <h2 style="margin-bottom:12px">V čom chcete podnikať?</h2>
   <div class="packs business-packs" role="group" aria-label="Štartovací podnikateľský profil">${D.START_PACKS.map((p, i) => `<label class="pack business-pack"><span class="pack-title"><input type="radio" name="pack" value="${p.id}" ${i === 1 ? 'checked' : ''}><b>${esc(p.n)}</b></span><p class="mute">${esc(p.txt)}</p><p class="money" data-capital="${p.id}">${eur(E.starterCapital(p,'normalna').available)} na účte</p>${p.facility?'<p class="hint">Po investícii do vlastného areálu</p>':''}</label>`).join('')}</div>
   <div class="upcoming-sectors" aria-label="Pripravované odvetvia"><span>Pripravujeme:</span><span>Letectvo</span></div>
   <h2 style="margin:22px 0 12px">Údaje firmy</h2>
   <div class="grid2">
    <div class="field"><label class="f" for="o-name">Obchodné meno</label><input id="o-name" type="text" placeholder="napr. European Company" required maxlength="60"></div>
    <div class="field"><label class="f" for="o-form">Právna forma</label><select id="o-form"><option>s.r.o.</option><option>a.s.</option><option>k.s.</option><option value="">živnostník (bez prívlastku)</option></select></div>
    <div class="field"><label class="f" for="o-hq">Sídlo a hlavná prevádzka</label><select id="o-hq">${cityOptions('ZA')}</select><p class="hint">Sem sa dodávajú nové vozidlá a odtiaľ začínajú.</p></div>
    <div class="field"><label class="f" for="o-ico">IČO</label><input id="o-ico" type="text" inputmode="numeric" value="${ico}" maxlength="8"><p class="hint">Vygenerované, môžete zmeniť.</p></div>
   </div>

   <h2 style="margin:18px 0 12px">Režim hry</h2>
   <div class="packs"><label class="pack"><input type="radio" name="mode" value="career" checked><b>Kariéra</b><p class="mute">Začínate ako živnostník a za splnené ciele postupne odomykáte medzinárodnú dopravu, štátne zákazky, pobočky a väčšie úvery. Odporúčané.</p></label><label class="pack"><input type="radio" name="mode" value="free"><b>Voľná hra</b><p class="mute">Všetko je odomknuté hneď od začiatku, úrovne slúžia len ako ciele.</p></label></div>
   <h2 style="margin:18px 0 12px">Obtiažnosť</h2>
   <div class="packs">${Object.entries(E.DIFF).map(([k, d]) => `<label class="pack"><input type="radio" name="diff" value="${k}" ${k === 'normalna' ? 'checked' : ''}><b>${esc(d.n)}</b><p class="mute">${esc(d.d)}</p></label>`).join('')}</div>
   <p class="err" id="o-err" style="margin-top:12px">${esc(msg || '')}</p>
  </div><div class="row" style="justify-content:flex-end;padding:12px 16px;border-top:1px solid var(--line)"><button type="button" class="btn ghost" data-a="logout">Odhlásiť sa</button><button class="btn pri" type="submit">Založiť firmu</button></div></form></div>`;
  $('#onbf').addEventListener('change', e => {
    if(e.target.name==='pack'){
      const pack=D.START_PACKS.find(p=>p.id===e.target.value),el=$('#o-hq'),allowed=pack?.railway?D.RAIL_START_CITIES:pack?.bus?D.BUS_CITIES:null;
      const city=allowed&&!allowed.includes(el.value)?allowed[0]:el.value;
      el.innerHTML=cityOptions(city,allowed?c=>allowed.includes(c):null);el.value=city;
    }
    if (e.target.name !== 'diff') return;
    for (const p of D.START_PACKS) {
      const el = $('#onbf [data-capital="'+p.id+'"]');
      if (el) el.textContent = eur(E.starterCapital(p,e.target.value).available)+' na účte';
    }
  });
  $('#onbf').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('#o-name').value.trim(), form = $('#o-form').value, hq = $('#o-hq').value, icoV = $('#o-ico').value.trim();
    if (name.length < 2) { $('#o-err').textContent = 'Zadajte obchodné meno.'; return; }
    if (!/^\d{8}$/.test(icoV)) { $('#o-err').textContent = 'IČO má 8 číslic.'; return; }
    const pack = D.START_PACKS.find(p => p.id === document.querySelector('input[name=pack]:checked')?.value);
    if (!pack) { $('#o-err').textContent = 'Vyberte dostupný podnikateľský profil.'; return; }
    if(pack.bus&&!D.BUS_CITIES.includes(hq)){ $('#o-err').textContent='Mestský autobusový štart vyžaduje krajské mesto SR.';return; }
    if(pack.railway&&!D.RAIL_START_CITIES.includes(hq)){ $('#o-err').textContent='Železničný štart vyžaduje slovenský železničný terminál.';return; }
    const company = { name: name + (form ? ' ' + form : ''), ico: icoV, dic: '20' + icoV.slice(0, 8), hq, color: '#1d4ed8', founded: Date.now() };
    try {
      E.newState(USER, company, pack, (document.querySelector('input[name=diff]:checked') || {}).value, (document.querySelector('input[name=mode]:checked') || {}).value);
    } catch (error) { E.S = null; $('#o-err').textContent = error.message || 'Firmu sa nepodarilo založiť.'; return; }
    if (!navigator.webdriver && E.S.company.sector === 'transport') E.S.tut = { i: 0 };
    location.hash = 'prehlad';
    saveGame(); startApp(true);
    toast('Firma je založená. '+focusOf(E.S).intro, 'ok');
  });
}
function rnd8() { return 50000000 + Math.floor(Math.random() * 49999999); }

/* ---------- aplikácia ---------- */
const ROUTES = [
  ["Riadenie",[["prehlad","Prehľad"],["upozornenia","Upozornenia"],["mapa","Mapa"],["kalendar","Dispečerský kalendár"]]],
  ["Doprava",[["dispecing","Dispečing"],["zakazky","Zákazky"],["autobusy","Autobusová doprava"],["zeleznica","Nákladná železnica"],["letectvo","Letecká doprava"],["plavba","Vodná doprava"],["logistika","Logistika"]]],
  ["Stavby a výroba",[["projekty","Stavebné projekty"],["vo","Verejné obstarávanie"],["stavby","Stavby – hodinové"],["priemysel","Priemysel a regióny"],["vyroba","Výrobné závody"],["materialy","Kameňolomy a materiál"]]],
  ["Zázemie",[["areal","Areál firmy"],["pobocky","Pobočky"],["flotila","Vozový park"],["dielna","Dielňa a pneuservis"],["zamestnanci","Zamestnanci"]]],
  ["Nákup",[["predajcovia","Predajcovia"],["bazar","Bazár"]]],
  ["Ekonomika",[["financie","Financie"],["ekonomika","Ekonomika zákaziek"],["naklady","Náklady"],["banka","Banka"],["poistenie","Poistenie"],["trh","Trh a konkurencia"],["statistiky","Štatistiky"]]],
  ["Multiplayer",[["online","Online obchod"]]],
  ["Kariéra",[["kampan","Kampaň"],["kariera","Kariéra"],["uspechy","Úspechy"]]],
  ["Pomoc a nastavenia",[["prirucka","Príručka"],["nastavenia","Nastavenia"]]]
];

function menuGroups(all=false){
  const hidden=all?[]:S().settings.hiddenMenu||[];
  return ROUTES.filter(g=>g[0]!=='Multiplayer'||(CLOUD_ON&&CCFG.market!==false))
    .map(([name,links])=>[name,links.filter(([k])=>['prehlad','nastavenia'].includes(k)||!hidden.includes(k))]).filter(g=>g[1].length);
}
function menuShortcuts(){
  const links=menuGroups().flatMap(g=>g[1]),labels=Object.fromEntries(links),short={...Object.fromEntries(MOBILE_NAV),plavba:'Lode',letectvo:'Lety',zeleznica:'Vlaky',autobusy:'Busy',flotila:'Flotila',materialy:'Materiál',zakazky:'Zákazky',nastavenia:'Voľby',kalendar:'Kalendár',zamestnanci:'Ľudia',upozornenia:'Správy',ekonomika:'Marže',prirucka:'Pomoc'};
  return [...new Set(['prehlad',...(S().settings.menuPins||[]),...MOBILE_NAV.map(x=>x[0]),...Object.keys(labels)])]
    .filter(k=>Object.hasOwn(labels,k)).slice(0,5).map(k=>[k,short[k]||labels[k].split(' ')[0]]);
}
function editMenu(){
  const groups=menuGroups(true),links=groups.flatMap(g=>g[1]),hidden=S().settings.hiddenMenu||[];
  openModal({title:'Moje menu',body:()=>`<h3>Spodná lišta na mobile</h3><p class="hint">Prehľad a Viac zostávajú pevné. Skryté alebo opakované skratky doplníme ďalšími viditeľnými položkami.</p>
    <div class="grid2">${Array.from({length:4},(_,i)=>`<select aria-label="Skratka ${i+1}" class="menu-pin"><option value="">Automaticky</option>${links.filter(([k])=>k!=='prehlad').map(([k,n])=>`<option value="${k}" ${menuShortcuts()[i+1]?.[0]===k?'selected':''}>${esc(n)}</option>`).join('')}</select>`).join('')}</div>
    <h3 style="margin-top:20px">Viditeľné položky</h3><p class="hint">Skrytie nemení chod firmy. Nastavenia aj Prehľad zostanú dostupné.</p>
    ${groups.map(([name,items])=>`<h4>${esc(name)}</h4><div class="grid2">${items.map(([k,n])=>`<label class="row" style="min-height:42px"><input style="width:auto" type="checkbox" class="menu-show" value="${k}" ${['prehlad','nastavenia'].includes(k)?'checked disabled':hidden.includes(k)?'':'checked'}>${esc(n)}</label>`).join('')}</div>`).join('')}`,
    foot:()=>'<button class="btn" data-a="menu-reset">Obnoviť pôvodné</button><button class="btn pri" data-a="menu-save">Uložiť</button>',
    act(k){
      if(!['menu-save','menu-reset'].includes(k))return;
      const cfg=S().settings,reset=k==='menu-reset';
      cfg.hiddenMenu=reset?[]:[...document.querySelectorAll('#modal .menu-show:not(:checked)')].map(e=>e.value);
      cfg.menuPins=reset?[]:[...document.querySelectorAll('#modal .menu-pin')].map(e=>e.value).filter(k=>k&&!cfg.hiddenMenu.includes(k));
      $('#bnav').innerHTML=mobileNavHtml();closeModal();saveGame();render();
    }
  });
}
const MOBILE_NAV = [['prehlad', 'Prehľad'], ['areal', 'Areál'], ['projekty', 'Stavby'], ['dielna', 'Servis'], ['vyroba', 'Výroba']];
const routeIcon = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${NAVI[k] || ''}</svg>`;
const compactNav = window.matchMedia('(max-width: 1023px)');
const navCount = n => n > 99 ? '99+' : n || '';
function mobileNavHtml() {
  return menuShortcuts().map(([k, n]) => `<a href="#${k}" data-bn="${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${NAVI[k] || ''}</svg><span>${n}</span><i class="bdg" data-bnb="${k}"></i></a>`).join('') + '<button type="button" id="more-nav" data-a="menu" aria-controls="side" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>Viac</span></button>';
}
function setNavOpen(open, restoreFocus = false) {
  const app = $('#app'), side = $('#side'), more = $('#more-nav'), scrim = $('#nav-scrim');
  if (!app || !side || !more || !scrim) return;
  const active = compactNav.matches && open;
  const wasOpen = app.classList.contains('nav-open');
  app.classList.toggle('nav-open', active);
  side.inert = compactNav.matches && !active;
  scrim.hidden = !active;
  more.setAttribute('aria-expanded', String(active));
  if (active && !wasOpen) { setUserMenu(false); $('#nav-close').focus({ preventScroll: true }); }
  else if (!active && wasOpen) { const field=$('#nav-search'); if(field){field.value='';filterNavigation();} if(restoreFocus&&compactNav.matches)more.focus({preventScroll:true}); }
}
compactNav.addEventListener('change', () => setNavOpen(false));
function setUserMenu(open) {
  userMenu = open;
  const dd = $('#udd'), b = $('#user-menu');
  if (dd) dd.hidden = !open;
  if (b) b.setAttribute('aria-expanded', String(open));
}
function filterNavigation() {
  const field=$('#nav-search'), nav=$('#nav');
  if(!field||!nav)return;
  const normalize=x=>String(x).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('sk').trim();
  const q=normalize(field.value);
  let count=0;
  nav.querySelectorAll('.nav-group').forEach(group=>{
    let visible=0; const title=normalize(group.querySelector('p')?.textContent||'');
    group.querySelectorAll('a').forEach(a=>{const show=!q||title.includes(q)||normalize(a.dataset.name||a.textContent).includes(q);a.hidden=!show; if(show){visible++;count++;}});
    group.hidden=visible===0;
  });
  const empty=$('#nav-empty');if(empty)empty.hidden=count!==0;
}
function mapJump(target) {
  if (!compactNav.matches) return;
  const el = $(target === 'units' ? '#map-units' : '#map-card');
  if (el) el.scrollIntoView({ block: 'start', behavior: 'instant' });
}
const TITLES = {}; ROUTES.forEach(g => g[1].forEach(r => { TITLES[r[0]] = r[1]; }));
let view = 'prehlad', tabs = { vo:'home', autobusy:'overview', zakazky: 'prepravy', flotila: 'vozidla', zamestnanci: 'vodici', dispecing: 'jazdy', dielna: 'plan', naklady: 'vozidla', projekty: 'aktivne' };
let filters = { cc: '', eq: '', kraj: '', q: '', sort: 'pay', ledger: '', mapF: 'all' };
let dealerSel = null, mapSel = null, mapPendingFocus = null, userMenu = false;
let mapView = null;
function startApp(newCompany=false) {
  if(newCompany===true)countBeta('company');
  if(!sponsor)void loadSponsor();
  command=newCommand();
  filters.plantId=null;filters.plantCity='all';tabs.vyroba='plants';tabs.plantDetail='overview';
  railCity=null;
  renderedView = null;
  marketState = newMarketState();
  userMenu = false;
  if (artMap) { artMap.destroy(); artMap = null; }
  applyTheme(S().settings.theme || LS.get(K_THEME, 'system'));
  $('#root').innerHTML = `<div class="app ${isSandbox()?'sandbox':''}" id="app">
   <button type="button" class="nav-scrim" id="nav-scrim" data-a="nav-close" aria-label="Zavrieť menu" hidden></button><aside class="side" id="side" aria-label="Všetky moduly"><div class="brand">${BRAND}<button type="button" class="nav-close" id="nav-close" data-a="nav-close" aria-label="Zavrieť menu">✕</button></div>
    <div class="co"><span class="co-logo" id="co-logo"></span><div><b id="co-name"></b><span id="co-sub"></span></div></div>
    <div class="nav-search"><label for="nav-search">Nájsť modul</label><input id="nav-search" type="search" placeholder="Napr. dielňa, banka, projekty" autocomplete="off"></div><nav id="nav"></nav><p class="nav-empty" id="nav-empty" hidden>Žiadny zodpovedajúci modul.</p><div class="foot">Verzia ${VER.startsWith('__') ? 'vývojová' : esc(VER)}<br>Mapa: Natural Earth</div></aside>
   <div class="mainw"><header class="top"><span class="ttl" id="ttl"></span>
     <div class="clock"><b id="clk"></b><span id="clk2"></span></div>
     <div class="seg" id="spd" aria-label="Rýchlosť simulácie">${E.simulationSpeeds(S()).map(v => `<button type="button" data-a="speed" data-v="${v}" title="${v ? v + ' min za sekundu' : 'Pozastaviť'}" aria-label="${v ? v + ' min za sekundu' : 'Pozastaviť simuláciu'}" aria-pressed="false">${v?v+'×':'II'}</button>`).join('')}</div>
     <span class="bal" id="bal"></span>
     <a class="header-alert" id="header-alert" href="#upozornenia" aria-label="Upozornenia">${routeIcon('upozornenia')}<i id="header-alert-count" hidden></i></a>
     <button class="btn sm ghost fsbtn" type="button" data-a="snd-mute" id="sndbtn" title="Zvuk zapnúť / vypnúť" aria-label="Zvuk"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H3v6h3l5 4z"/><path class="w1" d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/><path class="x" d="M16 9l5 6M21 9l-5 6"/></svg></button>
     <button class="btn sm ghost fsbtn" type="button" data-a="fs" title="Celá obrazovka" aria-label="Celá obrazovka"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></button>
     <div class="user"><button type="button" id="user-menu" data-a="umenu" aria-label="Účet a nastavenia" aria-controls="udd" aria-expanded="false"><span class="avatar">${esc(initials(USER.name))}</span><span class="nm">${esc(USER.name.split(' ')[0])}</span></button><div class="dd" id="udd" hidden>
       <div class="who"><b>${esc(USER.name)}</b><span>${esc(USER.email)}</span></div>
       <button type="button" data-a="go" data-v="nastavenia">Nastavenia a vzhľad</button><button type="button" id="snd-menu" data-a="snd-mute">Vypnúť zvuk</button><button type="button" data-a="fs">Celá obrazovka${IS_DESKTOP ? ' (F11)' : ''}</button><button type="button" data-a="export">Zálohovať postup</button><button type="button" data-a="logout">Odhlásiť sa</button>${IS_DESKTOP ? '<button type="button" data-a="quit">Uložiť a ukončiť hru</button>' : ''}</div></div>
   </header><main class="view" id="view"></main></div>
   <nav class="bnav" id="bnav" aria-label="Hlavné menu">${mobileNavHtml()}</nav></div>`;
  setNavOpen(false);
  $('#nav-search').addEventListener('input',filterNavigation);
  const mh = document.createElement('div'); mh.style.height = '100%';
  mapView = window.MapView(mh, { noSat: !!(ND && ND.info && ND.info.channel === 'steam'), layers: !!ND || location.protocol === 'file:', hq: () => S().company.hq, onGroup:mapGroupModal, onSelect:selectMapUnit });
  route(); startLoop(); if (window.AUDIO) AUDIO.mode('game'); sndIcon();
  if (USER.cloud && Sync.dirty) setTimeout(() => Sync.push(), 1500);
  if (ND && ND.update && ND.update.onBeforeReload) ND.update.onBeforeReload(() => { saveGame(); stopLoop(); });
  const st0 = S().settings;
  if (!VER.startsWith('__')) {
    if (!st0.seenVer) st0.seenVer = VER;
    else if (st0.seenVer !== VER) { const from = st0.seenVer; st0.seenVer = VER; saveGame(); setTimeout(() => whatsNew(from), 600); }
  }
  if (ND && ND.update && ND.info.channel !== 'steam') setTimeout(() => checkUpdates(true), 5000);
}
const initials = n => n.split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
function navHtml() {
  const s = S();
  const cnt = { dielna: E.garageInfo().pending, projekty: (s.projects || []).filter(p => p.status === 'active').length || '', zakazky: s.market.orders.filter(o => !o.projectId).length + s.market.sites.length, dispecing: s.jobs.filter(j=>!E.workshopJourney(j)).length || '', stavby: s.sites.filter(x => x.status === 'accepted' || x.status === 'running').length || '' };
  return menuGroups().map(g => `<section class="nav-group"><p>${esc(g[0])}</p><div class="nav-links">${g[1].map(([k,n])=>`<a href="#${k}" data-name="${esc(n)}" class="${view===k?'on':''}" ${view===k?'aria-current="page"':''}>${routeIcon(k)}<span class="nav-label">${esc(n)}</span>${cnt[k]?`<span class="n">${navCount(cnt[k])}</span>`:''}</a>`).join('')}</div></section>`).join('');
}
function header(full=true) {
  const s = S();
  const paused=!!(MOD?.pause);
  $('#clk').textContent=E.fmtT(s.t);
  $('#clk2').textContent=paused?'Čaká na rozhodnutie':'Nafta '+nf2.format(s.diesel)+' €/l';
  const b=$('#bal');b.textContent=eur(s.money);b.classList.toggle('neg',s.money<0);
  document.querySelectorAll('#spd button').forEach(x=>{const on=+x.dataset.v===s.speed;x.classList.toggle('on',on);x.setAttribute('aria-pressed',String(on));});
  if(!full)return;
  document.documentElement.style.setProperty('--livery', s.company.color || '#1d4ed8');
  $('#co-name').textContent = s.company.name;
  { const ini = s.company.ini || s.company.name.replace(/[^A-Za-zÁ-ž ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join(''); const lg = $('#co-logo'); if (lg && lg.textContent !== ini) lg.textContent = ini; } $('#co-sub').textContent = `Úroveň ${E.level()} · ${E.LEVELS[E.level() - 1].n}`;
  $('#ttl').textContent = (isSandbox()?'TEST · ':'')+(TITLES[view] || '');
  $('#ttl').classList.toggle('sandbox-title',isSandbox());
  const nh = navHtml(); const nav = $('#nav'); if (nav.__h !== nh) { morph(nav, nh); nav.__h = nh; filterNavigation(); }
  document.querySelectorAll('#bnav [data-bn]').forEach(a => { const on = a.dataset.bn === view; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  $('#more-nav').classList.toggle('on', !menuShortcuts().some(([k]) => k === view));
  const al=alerts(), decisions=(s.events||[]).length, urgent=al.filter(a=>a[0]==='bad').length;
  const note=$('#header-alert-count'); if(note){const count=al.length+decisions;note.hidden=!count;note.textContent=navCount(count);note.classList.toggle('critical',urgent>0||decisions>0);$('#header-alert').setAttribute('aria-label',count?'Upozornenia ('+count+')':'Upozornenia – bez nových');}
  const bc = { zakazky: '', dispecing: s.jobs.filter(j=>!E.workshopJourney(j)).length || '', dielna:E.garageInfo().pending||'', projekty:s.projects.filter(p=>p.status==='active').length||'', vyroba:'', prehlad:'' };
  document.querySelectorAll('#bnav [data-bnb]').forEach(i => { const v = navCount(bc[i.dataset.bnb]); if (i.textContent !== String(v)) i.textContent = v; });
}
function route() {
  if(view==='vo'&&filters.vo)filters.vo.scroll=window.scrollY;
  const h = location.hash.slice(1);
  view = TITLES[h] ? h : 'prehlad';
  if(view!=='mapa'&&command.on)command=newCommand();
  setNavOpen(false); setUserMenu(false);
  render(); window.scrollTo(0, view==='vo'?filters.vo?.scroll||0:0);
  if(view==='mapa'&&mapPendingFocus){const {p,z}=mapPendingFocus;mapPendingFocus=null;mapView.focus(p,z);}
  if(view==='online')marketRefresh(0);
}

/* ---------- výpočty pre prehľady ---------- */
function alerts() {
  const s = S(), out = [];
  if (s.money < 0) out.push(['bad', `Záporný zostatok na účte (${eur(s.money)}). Nové nákupy nie sú možné.`]);
  for (const v of s.vehicles) {
    const days = (v.stk - s.t) / 1440;
    if (days < 0) out.push(['bad', `${v.plate}: STK je neplatná – vozidlo nemožno vypraviť.`]);
    else if (days < 21) out.push(['warn', `${v.plate}: STK končí ${E.fmtDate(v.stk)}.`]);
    const w = E.wearOf(v);
    if (w >= 100) out.push(['bad', `${v.plate}: prekročený servisný interval (${Math.round(w)} %).`]); else if (w >= 85) out.push(['warn', `${v.plate}: blíži sa servis (${Math.round(w)} %).`]);
    if (v.status === 'idle' && !v.drv) out.push(['warn', `${v.plate}: nemá prideleného vodiča.`]);
    if (v.cat === 'tractor' && !v.trl && v.status === 'idle') out.push(['warn', `${v.plate}: ťahač bez návesu.`]);
    const tw = E.tyreWear(v);
    if (tw >= 100) out.push(['bad', `${v.plate}: pneumatiky sú zodraté (${Math.round(tw)} %), hrozí defekt.`]); else if (tw >= 85) out.push(['warn', `${v.plate}: pneumatiky na ${Math.round(tw)} % životnosti.`]);
    if (E.isWinter(s.t) && !E.winterOk(v)) out.push(['warn', `${v.plate}: letné pneumatiky v zimnom období – prezujte (Dielňa a pneuservis).`]);
  }
  for (const t of s.trailers) { if (t.stk - s.t < 0) out.push(['bad', `Náves ${t.plate}: STK je neplatná.`]); if (E.isWinter(s.t) && !E.winterOk(t)) out.push(['warn', `Náves ${t.plate}: letné pneumatiky v zimnom období.`]); if (E.tyreWear(t) >= 100) out.push(['bad', `Náves ${t.plate}: zodraté pneumatiky.`]); }
  for (const m of s.machines) { const w = E.wearOf(m); if (w >= 90) out.push(['warn', `${E.assetName(m)}: servis po ${nf0.format(D.CATS.machine.svc)} mth (${Math.round(w)} %).`]); }
  for(const a of [...s.vehicles,...s.trailers,...s.machines]){const c=E.componentRows(a).filter(x=>x.wear>=95).sort((a,b)=>b.wear-a.wear)[0];if(c)out.push([c.wear>=110?'bad':'warn',`${a.plate||E.assetName(a)}: ${c.n} (${Math.round(c.wear)} % životnosti).`]);}
  for (const j of s.jobs) if (j.due && E.jobEta(j) > j.due) out.push(['warn', `${E.V(j.vid)?.plate||E.MA(j.mid)?.serial||'Jazda #'+j.id}: hrozí meškanie (${E.fmtT(E.jobEta(j))}, termín ${E.fmtT(j.due)}).`]);
  for (const st of s.sites) if (st.status === 'accepted' && !E.siteReady(st)) out.push([st.startBy - s.t < 720 ? 'warn' : 'info', `Stavba ${st.kind} (${cn(st.city)}): technika ešte nie je na mieste, začiatok do ${E.fmtT(st.startBy)}.`]);
  for (const pr of s.projects || []) if (pr.status === 'active' && pr.deadline) { const left = (pr.deadline - s.t) / 1440; if (left < 0) out.push(['bad', `Projekt ${pr.n} (${cn(pr.city)}) mešká ${Math.ceil(-left)} dní – platí sa pokuta.`]); else if (left < 3 && projProgress(pr) < 0.85) out.push(['warn', `Projekt ${pr.n} (${cn(pr.city)}): termín ${E.fmtT(pr.deadline)}, hotové ${Math.round(projProgress(pr) * 100)} %.`]); }
  if (s.money < 0) { const b = E.bankInfo(); if (-s.money > b.overdraft) out.push(['bad', `Prekročený kontokorent (${eur(b.overdraft)}). Vezmite si úver v module Banka.`]); }
  for (const p of s.staff) if (p.mor < 35) out.push(['warn', `${p.n}: nízka spokojnosť (${Math.round(p.mor)} %) – hrozí výpoveď.`]);
  for (const o of s.market.orders) if (o.contractId) out.push(['warn', `Pravidelná jazda ${o.client} (${cn(o.from)} → ${cn(o.to)}) čaká na vypravenie do ${E.fmtT(o.exp)}.`]);
  if (!s.staff.length&&!s.passenger?.drivers.length) out.push(['warn', 'Firma nemá zamestnancov. Prijmite vodiča v module Zamestnanci.']);
  return out;
}
function selectMapUnit(k,id){
  if(view==='mapa'&&command.on){commandMapPick(k,id);return;}
  mapSel={k,id};
  if(view!=='mapa')location.hash='mapa';else render();
}
function mapGroupModal(items){
  const kinds={vehicle:'Vozidlo',machine:'Stroj',bus:'Autobus',train:'Vlak',ship:'Loď',plane:'Lietadlo'};
  const rows=items.slice().sort((a,b)=>Number(b.cls==='issue')-Number(a.cls==='issue')||a.title.localeCompare(b.title,'sk'));
  const normalize=x=>x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\s-]/g,'');
  let query='';
  const list=()=>rows.map((u,i)=>normalize(u.title+(kinds[u.kind]||'')).includes(normalize(query))?
    `<button class="btn" data-a="group-unit" data-id="${i}" style="display:block;width:100%;text-align:left;white-space:normal;height:auto;margin:6px 0;padding:12px"><span class="sub">${u.cls==='issue'?'⚠ Problém · ':''}${kinds[u.kind]||'Technika'}</span>${esc(u.title)}</button>`:'').join('')||'<p class="hint">Žiadna zhoda.</p>';
  openModal({title:'Technika na mape · '+rows.length,sub:'Vyber vozidlo alebo stroj pre detail.',
    body:()=>`<input type="search" id="map-group-search" style="width:100%" value="${esc(query)}" aria-label="Hľadať techniku" placeholder="EČV, názov alebo typ"><div id="map-group-list">${list()}</div>`,
    search(value){query=value;$('#map-group-list').innerHTML=list();},
    act(a,b){if(a!=='group-unit')return;const u=rows[+b.dataset.id];if(u){closeModal();selectMapUnit(u.kind,u.id);}}
  });
}
document.addEventListener('input',e=>{if(e.target.id==='map-group-search')MOD?.search?.(e.target.value);});
function mapData() {
  const s = S(), units = [], routes = [], sites = [];
  const sel = mapSel || {};
  for (const v of s.vehicles) {
    const p = E.posOf('vehicle', v); if (!p) continue;
    const iss = v.status === 'idle' && E.vehicleIssue(v);
    let dir = null; const j = v.job && E.J(v.job), st = j && j.steps[j.si];
    if (st && st.k === 'drive') { const r = st.r || E.route(st.from, st.to), tot = r.cum[r.cum.length - 1], a1 = E.along(r, Math.max(0, st.done - 1)), a2 = E.along(r, Math.min(tot, st.done + 2)); const dx = (a2[0] - a1[0]) * Math.cos(a1[1] * Math.PI / 180), dy = a2[1] - a1[1]; if (dx || dy) dir = Math.atan2(dy, dx); }
    units.push({ kind: 'vehicle', id: v.id, p, dir, sp: m3ok() ? spec3(v) : null, cls: iss ? 'issue' : v.status, label: { car: 'O', van: 'D', c75: '7', c12: '12', tractor: 'Ť', tipper: '8' }[v.cat], title: `${v.plate} – ${E.assetName(v)} – ${E.statusText(v)}`, sel: sel.k === 'vehicle' && sel.id === v.id });
  }
  for (const m of s.machines) {
    if (m.status === 'transport' && s.jobs.some(j => j.mid === m.id && j.carryMachine)) continue;
    const p = E.posOf('machine', m);
    units.push({ kind: 'machine', id: m.id, p, sp: m3ok() ? spec3(m) : null, cls: m.status, label: 'B', title: `${m.serial||m.id} · ${E.assetName(m)} – ${E.statusText(m)}`, sel: sel.k === 'machine' && sel.id === m.id });
  }
  for(const b of s.passenger?.fleet||[]){
    const q=E.busMapState(b);if(!q)continue;
    const selected=sel.k==='bus'&&sel.id===b.id;
    units.push({kind:'bus',id:b.id,p:q.p,dir:q.dir,sp:m3ok()?busSpec(b):null,cls:q.cls,label:'B',title:(b.plate||'#'+b.id)+' · '+D.BUS_MODELS[b.model].n+' · '+E.busStatus(b),sel:selected});
    if(q.path&&(selected||filters.mapF==='buses'&&q.active)&&(filters.mapF==='all'||filters.mapF==='buses'))routes.push({pts:q.path.pts,cls:'bus'+(selected?' sel':'')});
  }
  for(const x of s.shipping?.fleet||[]){
    const q=E.shipMap(x),selected=sel.k==='ship'&&sel.id===x.id;
    units.push({kind:'ship',id:x.id,p:q.p,dir:q.dir,sp:m3ok()?vesselSpec(x):null,cls:x.job?'job':'idle',label:'⚓',title:E.SHIPS[x.model].name+' #'+x.id+' · '+q.status,sel:selected});
    if(q.pts.length&&(selected||filters.mapF==='ships')&&['all','ships'].includes(filters.mapF))routes.push({pts:q.pts,cls:'bus'+(selected?' sel':'')});
  }
  for(const x of s.air?.planes||[]){
    const q=E.airMapState(x),selected=sel.k==='plane'&&sel.id===x.id;
    units.push({kind:'plane',id:x.id,p:q.p,dir:q.dir,sp:m3ok()?airSpec(x):null,cls:x.job?'job':'idle',label:'✈',title:E.AIRCRAFT[x.model].name+' #'+x.id+' · '+q.status,sel:selected});
    if(q.pts.length&&(selected||filters.mapF==='planes')&&['all','planes'].includes(filters.mapF))routes.push({pts:q.pts,cls:'bus'+(selected?' sel':'')});
  }
  for(const l of s.railway?.locos||[]){
    const q=E.railMapState(l),selected=sel.k==='train'&&sel.id===l.id;
    units.push({kind:'train',id:l.id,p:q.p,dir:q.dir,sp:m3ok()?railSpec(l):null,cls:q.cls,label:'V',title:D.RAIL_LOCOS[l.model].n+' · '+E.railStatus(l),sel:selected});
    if(q.path&&(selected||filters.mapF==='trains')&&['all','trains'].includes(filters.mapF))routes.push({pts:q.path.pts,cls:'train'+(selected?' sel':'')});
  }
  if(filters.mapF==='trains'){for(const r of E.railwayNetwork())routes.unshift({pts:r.pts,cls:'rail-track'+(r.wire?' wired':'')+(r.owned?' owned':'')});for(const x of s.railway?.builds||[])if(x.kind==='track'&&!x.done)routes.push({pts:[x.from,x.to].map(id=>[E.CITY[id].lon,E.CITY[id].lat]),cls:'rail-track building'});}
  for(const x of s.workshop?.network?.visits||[]){
    if(!['out','back'].includes(x.stage)||!['all',x.kind==='vehicle'?'vehicles':'machines'].includes(filters.mapF))continue;
    if(x.kind==='trailer')continue;
    const r=E.route(x.stage==='out'?x.origin:x.city,x.stage==='out'?x.city:x.origin);routes.push({pts:r.pts,cls:'network-service'});
  }
  const visibleUnits=['facilities','ports','competitors','market'].includes(filters.mapF)?[]:filters.mapF==='machines'?units.filter(u=>u.kind==='machine'):filters.mapF==='vehicles'?units.filter(u=>u.kind==='vehicle'):filters.mapF==='buses'?units.filter(u=>u.kind==='bus'):filters.mapF==='ships'?units.filter(u=>u.kind==='ship'):filters.mapF==='planes'?units.filter(u=>u.kind==='plane'):filters.mapF==='trains'?units.filter(u=>u.kind==='train'):units;
  if(filters.mapF==='all'||filters.mapF==='vehicles')for (const j of s.jobs) {
    const st = j.steps[j.si]; if (!st || st.k !== 'drive') { continue; }
    const r = st.r || E.route(st.from, st.to);
    const pos = E.along(r, st.done);
    const rest = [pos].concat(r.pts.filter((p, i) => r.cum[i] > st.done));
    routes.push({ pts: rest, cls: (st.loaded ? '' : 'empty') + (sel.k === 'vehicle' && sel.id === j.vid ? ' sel' : '') });
    for (let i = j.si + 1; i < j.steps.length; i++) { const q = j.steps[i]; if (q.k === 'drive') routes.push({ pts: E.route(q.from, q.to).pts, cls: q.loaded ? '' : 'empty' }); }
  }
  for (const st of s.sites) if (st.status === 'accepted' || st.status === 'running') { const c = E.CITY[st.city]; sites.push({ id: st.id, p: [c.lon + 0.03, c.lat - 0.02], title: `${st.kind} – ${cn(st.city)}`, cls: '' }); }
  for (const pr of s.projects || []) if (pr.status === 'active') { const c = E.CITY[pr.city]; sites.push({ id: pr.id, p: [c.lon - 0.03, c.lat - 0.025], title: `${pr.n} – ${cn(pr.city)}`, cls: 'proj' }); }
  if(view==='mapa'&&!command.on&&['all','facilities'].includes(filters.mapF)){
    if(s.investments)for(const x of E.investmentBoard())if(x.built){
      const c=E.CITY[x.city];
      sites.push({id:x.built.pid,kind:'investment',p:[c.lon+.065,c.lat-.052],cls:'facility external',label:({auto:'A',park:'P',refinery:'R',parts:'D'})[x.sector],title:x.n});
    }
    for(const x of E.eastBoard())if(x.built&&x.dest){
      const c=E.CITY[x.city],hub=x.type==='eastHub';
      sites.push({id:x.built.pid,kind:'east',p:[c.lon+(hub ? .058 : -.058),c.lat+.042],cls:'facility external',label:hub?'L':x.type==='eastAuto'?'A':'D',title:x.n});
    }
  }
  if(view==='mapa'&&(filters.mapF==='facilities'||sel.k==='facility')){
    const fs=E.materialSites(),groups={};
    for(const f of fs){const c=E.CITY[f.city];const g=(groups[f.city]||=[]);g.push(f);}
    for(const g of Object.values(groups))g.forEach((f,i)=>{
      const c=E.CITY[f.city],r=g.length>1?.045:0,a=i/g.length*2*Math.PI;
      sites.push({id:f.id,kind:'facility',p:[c.lon+r*Math.cos(a)/.66,c.lat+r*Math.sin(a)],cls:'facility '+(f.own?'owned':'external'),title:f.name+' · orientačne pri '+cn(f.city)});
    });
  }
  if(filters.mapF==='trains'){
    sites.length=0;
    for(const id of [...new Set([...E.railCities(),...(s.railway?.builds||[]).filter(x=>x.kind==='station').map(x=>x.from)])]){const c=E.CITY[id];sites.push({id,kind:'railterminal',p:[c.lon,c.lat],cls:'railterminal',title:'Železničný terminál · '+cn(id)+((s.railway?.builds||[]).some(x=>x.kind==='station'&&x.from===id&&!x.done)?' · vo výstavbe':'')});}
  }
  if(filters.mapF==='planes'){
    sites.length=0;
    for(const id of Object.keys(E.airports())){
      const c=E.CITY[id];if(c)sites.push({id,kind:'airport',p:[c.lon,c.lat],cls:'port',label:'✈',title:cn(id)});
    }
  }
  if(filters.mapF==='ports'){
    sites.length=0;
    for(const id of new Set([...(window.GEO.ports||[]),...E.SHIP_PORTS])){const c=E.CITY[id];if(c)sites.push({id,kind:'port',p:[c.lon,c.lat],cls:'port',title:'Prístav · '+cn(id)});}
  }
  if(view==='mapa'&&filters.mapF==='competitors'&&!command.on)rivalMapOverlay(routes,sites);
  if(view==='mapa'&&filters.mapF==='market'&&!command.on){
    sites.length=0;routes.length=0;
    const world=E.worldOperations().active,seenWorldRoutes=new Set();
    for(const r of E.livingMarketMap(filters.livingProduct)){const c=E.CITY[r.region],p=Math.round((r.index-1)*100),incident=world.find(e=>e.region===r.region);sites.push({id:r.id,kind:'market-region',p:[c.lon,c.lat],cls:'market-marker '+(incident?'world-incident':r.shortage>0?'shortage':'balanced'),label:incident?'O':r.shortage>0?'!':'€',title:KRAJ_N[r.region]+' kraj · '+r.name+' '+eur(r.price)+'/t · '+(p>0?'+':'')+p+' % · '+(incident?incident.name:r.shortage>0?'Chýba '+tf(r.shortage):'Pokryté')});}
    for(const e of world)if(!mapSel||mapSel.k!=='market-region'||E.SK_KRAJE[mapSel.id]===e.region){
      for(const q of [...e.trips,...e.orders]){const k=q.from+'|'+q.to;if(seenWorldRoutes.has(k))continue;seenWorldRoutes.add(k);routes.push({pts:E.route(q.from,q.to).pts,cls:'world-corridor'+(q.vid?' world-moving':'')});}
    }
  }
  const commandCities=commandMapOverlay(routes,sites,visibleUnits);
  return { commandCities,commandMode:view==='mapa'&&command.on?command.mode:null,infrastructure:E.infrastructureList(), weather: s.weather, hour: E.minOfDay(s.t) / 60, units:visibleUnits, routes, sites, events: (s.traffic || []).filter(e => e.until > s.t && e.city && E.CITY[e.city]).map(e => ({ p: [E.CITY[e.city].lon, E.CITY[e.city].lat], title: e.txt, cls: e.type })) };
}
function sumLedger(days) {
  const s = S(); let {by,inc,exp}=E.ledgerWindow(days);
  for (const k in s.acc) { by[k] = (by[k] || 0) - s.acc[k]; exp -= s.acc[k]; }
  return { by, inc, exp };
}
function monthRevenue() {
  return E.monthResult(E.monthKey(S().t)).rev;
}

/* ---------- pohľady ---------- */
const WICON = { jasno: '☀', oblacno: '☁', dazd: '🌧', hmla: '🌫', sneh: '❄', polado: '⚠', burka: '⛈' };
const KRAJ_N = { BA: 'Bratislavský', TT: 'Trnavský', NR: 'Nitriansky', TN: 'Trenčiansky', ZA: 'Žilinský', BB: 'Banskobystrický', PO: 'Prešovský', KE: 'Košický' };
function weatherCard() {
  const grid = keys => `<div class="wgrid">${keys.map(k => { const w = E.WEATHER[(s.weather || {})[k] || 'jasno']; const f = E.roadFactor(k); return `<div class="wcell ${w.risk >= 3 ? 'bad' : w.risk > 1 ? 'warn' : ''}"><b>${esc(KRAJ_N[k] || D.COUNTRIES[k].n)}</b><span><i aria-hidden="true">${WICON[(s.weather || {})[k] || 'jasno']}</i> ${w.n}</span><small>${f.spd < 0.99 ? 'rýchlosť ' + Math.round(f.spd * 100) + ' %' : 'bez obmedzení'}</small></div>`; }).join('')}</div>`;
  const s = S(), tr = (s.traffic || []).filter(e => e.until > s.t);
  return `<section class="card"><div class="hd"><h2>Počasie a doprava</h2><span class="mute">${tr.length} obmedzení</span></div><div class="bd">
   ${grid(E.KRAJE)}
   <details><summary>Ostatné štáty EÚ · počasie a rýchlosť</summary>${grid(E.EU_WEATHER)}</details>
   ${tr.length ? `<ul class="alerts" style="margin-top:12px">${tr.map(e => `<li><span class="dot ${e.type === 'uzavierka' || e.type === 'nehoda' ? 'bad' : 'warn'}"></span><div>${esc(e.txt)}<small class="mute" style="display:block">do ${E.fmtT(e.until)}</small></div></li>`).join('')}</ul>` : ''}
   <p class="hint" style="margin-top:10px"><b>Sezóna: ${esc(E.season().n)}.</b> ${esc(E.season().d)}${(() => { const m = E.date(S().t).getUTCMonth(), pk = D.CARGO.filter(c => D.PEAKS[c.id] && D.PEAKS[c.id][0].includes(m)); return pk.length ? ` Teraz je viac zákaziek a lepšie ceny pre: ${[...new Set(pk.map(c => D.CARGO_GROUPS[c.group]||c.n))].map(n=>n.toLowerCase()).join(', ')}.` : ''; })()}</p>
   <p class="hint" style="margin-top:6px">Sneh a poľadovica spomaľujú jazdu a zvyšujú riziko nehody, najmä s letnými pneumatikami. Unavený vodič (viac ako 8 h jazdy) jazdí rizikovejšie.</p></div></section>`;
}
function eventModal(id) {
  const e = (S().events || []).find(x => x.id === id); if (!e) return;
  openModal({ pause: true, title: esc(e.title), sub: `Rozhodnite do ${E.fmtT(e.exp)} – inak sa použije: ${esc((e.opts.find(o => o.id === e.def) || {}).n || '')}`,
    body: () => `<p class="ev-text">${esc(e.text)}</p><div class="ev-opts">${e.opts.map(o => `<button type="button" class="ev-opt" data-a="ev-pick" data-id="${o.id}"><b>${esc(o.n)}</b>${o.d ? `<span>${esc(o.d)}</span>` : ''}</button>`).join('')}</div>`,
    foot: () => `<button class="btn ghost" data-a="mclose">Rozhodnem neskôr</button>`,
    act(a, b) { if (a === 'ev-pick') { const opt = b.dataset.id; closeModal(); E.resolveEvent(e.id, opt); saveGame(); if (e.kind === 'expres' && opt === 'ok') orderModal(e.data.oid); else render(); } }
  });
}
let evSeen = new Set();
function checkEvents() {
  const s = S(); if (!s || MOD) return;
  const fresh = (s.events || []).find(e => !evSeen.has(e.id));
  if (!fresh) return;
  evSeen.add(fresh.id);
  if ((s.settings || {}).evPopup !== false && s.speed<20) eventModal(fresh.id);
}
function eventsCard() {
  const s = S(), ev = s.events || [], log = (s.evLog || []).slice(0, 4);
  if (!ev.length && !log.length) return '';
  return `<section class="card ${ev.length ? 'ev-card' : ''}"><div class="hd"><h2>${ev.length ? 'Čaká na rozhodnutie' : 'Posledné udalosti'}</h2>${ev.length ? badge(ev.length, 'warn') : ''}</div><div class="bd np">
   ${ev.length ? `<ul class="alerts">${ev.map(e => `<li><span class="dot warn"></span><div class="grow"><b>${esc(e.title)}</b><small class="mute" style="display:block">do ${E.fmtT(e.exp)}</small></div><button class="btn sm pri" data-a="ev-open" data-id="${e.id}">Rozhodnúť</button></li>`).join('')}</ul>` : ''}
   ${log.length ? `<ul class="evlog">${log.map(l => `<li><b>${esc(l.title)}</b><span>${esc(l.opt)}${l.auto ? ' (bez rozhodnutia)' : ''} – ${esc(l.res)}</span></li>`).join('')}</ul>` : ''}</div></section>`;
}
// ---- Kampaň ----
function vKampan() {
  const s = S(), c = E.camp();
  const chs = E.CAMPAIGN.map((ch, i) => {
    const open = E.chOpen(i), done = !!c.chDone[i];
    const ms = ch.m.map(m => E.missionState(m[0]));
    const nOk = ms.filter(x => x.claimed).length;
    return `<section class="card camp ${open ? '' : 'locked'} ${done ? 'done' : ''}"><div class="hd"><h2>Kapitola ${i + 1}: ${esc(ch.n)}</h2><span class="badge ${done ? 'ok' : open ? 'pri' : ''}">${done ? 'Dokončená' : open ? `${nOk} / ${ch.m.length}` : `od úrovne ${ch.lvl}`}</span></div><div class="bd">
      <p class="story">${esc(open ? ch.intro : 'Kapitola sa odomkne na úrovni ' + ch.lvl + ' – ' + E.LEVELS[ch.lvl - 1].n + '.')}</p>
      ${open ? `<div class="missions">${ms.map(x => { const r = x.m[4], pct = Math.min(100, x.cur / x.max * 100); return `<div class="mis ${x.claimed ? 'claimed' : x.ok ? 'ready' : ''}"><div class="grow"><b>${x.claimed ? '✓ ' : ''}${esc(x.m[1])}</b><span class="mute">${esc(x.m[2])}</span>${x.claimed ? '' : `${bar(pct, x.ok ? 'ok' : 'pri')}<span class="sub">${nf0.format(Math.min(x.cur, x.max))} / ${nf0.format(x.max)}</span>`}</div><div class="rw"><span class="sub">Odmena</span><b>${r.money ? eur(r.money) : '+' + r.rep + ' % spoľahl.'}</b>${x.ok && !x.claimed ? `<button class="btn sm pri" data-a="claim" data-v="${x.m[0]}">Vyzdvihnúť</button>` : ''}</div></div>`; }).join('')}</div>
      <p class="hint" style="margin-top:10px">Bonus za celú kapitolu: <b>${eur(ch.bonus)}</b>${done ? ` · ${esc(ch.outro)}` : ''}</p>` : ''}
    </div></section>`;
  }).join('');
  return `<div class="vh"><div><h1>Kampaň</h1><p>Príbeh tvojej firmy od živnostníka po medzinárodnú spoločnosť. Každá kapitola má úlohy s odmenami a odomyká sa s úrovňou kariéry.</p></div><button class="btn sm" data-a="tut-restart">Spustiť návod znova</button></div>${chs}`;
}
function campaignCard() {
  const c = E.camp(); let cur = -1;
  E.CAMPAIGN.forEach((ch, i) => { if (cur < 0 && E.chOpen(i) && !c.chDone[i]) cur = i; });
  if (cur < 0) return '';
  const ch = E.CAMPAIGN[cur], ms = ch.m.map(m => E.missionState(m[0])), ready = ms.filter(x => x.ok && !x.claimed).length, left = ms.filter(x => !x.claimed);
  return `<section class="card guide"><div class="hd"><h2>Kampaň – ${esc(ch.n)}</h2><a class="btn sm ${ready ? 'pri' : ''}" href="#kampan">${ready ? `Vyzdvihnúť odmeny (${ready})` : 'Kampaň'}</a></div><div class="bd np">
    <ol class="steps">${left.slice(0, 3).map(x => `<li class="${x.ok ? 'ok' : ''}"><span class="chk" aria-hidden="true">${x.ok ? '✓' : ''}</span><div class="grow"><b>${esc(x.m[1])}</b><span>${x.ok ? 'Splnené – vyzdvihni odmenu.' : `${nf0.format(Math.min(x.cur, x.max))} / ${nf0.format(x.max)} · ${esc(x.m[2])}`}</span></div></li>`).join('')}</ol></div></section>`;
}
// ---- interaktívny návod ----
const TUT = [
  { k: 'intro' },
  { sel: ['.side a[href="#zakazky"]', '#bnav a[href="#zakazky"]'], t: 'Najprv si nájdeme prácu. Otvor <b>Zákazky</b>.', done: () => view === 'zakazky', go: 'zakazky' },
  { sel: ['[data-a="order"].pri', '[data-a="order"]'], t: 'Toto je burza prepráv – trasa, váha, cena a termín. Modré tlačidlo <b>Ponuka</b> znamená, že máte vhodné voľné vozidlo. <b>Klikni naň.</b>', done: () => !!document.querySelector('#modal:not([hidden]) [data-a="m-accept"]') || S().jobs.length > 0, go: 'zakazky' },
  { sel: ['#modal:not([hidden]) [data-a="m-accept"]'], t: 'Hra navrhne vhodné vozidlo a vodiča a ukáže odhad zisku. Klikni <b>Prijať a vypraviť</b>. Ak je tlačidlo sivé, žiadne vozidlo sa nehodí – zavri okno a vyber inú zákazku.', done: () => S().jobs.length > 0 || (S().stats.started || 0) > 0, back: () => !document.querySelector('#modal:not([hidden]) [data-a="m-accept"]') },
  { sel: ['#spd [data-v="20"]'], t: 'Čas môžeš zrýchliť. Skús <b>20×</b> – výsledok uvidíš skôr. Kedykoľvek môžeš hru pozastaviť.', done: () => S().speed >= 20 },
  { sel: ['.side a[href="#mapa"]', '#bnav a[href="#mapa"]'], t: 'Na <b>Mape</b> sleduješ vozidlá, premávku aj počasie v krajoch.', done: () => view === 'mapa', go: 'mapa' },
  { sel: [], t: 'Teraz počkaj, kým vodič náklad doručí. Medzitým si môžeš všetko poprezerať.', done: () => (S().stats.done || 0) > 0 },
  { sel: ['.side a[href="#financie"]'], t: 'Doručené! Faktúra je vystavená, peniaze prídu podľa splatnosti. Pozri si <b>Financie</b>.', done: () => view === 'financie', go: 'financie' },
  { sel: ['.side a[href="#kampan"]'], t: 'Ďalšie ciele a odmeny nájdeš v <b>Kampani</b>. Veľa šťastia, šéfe!', done: () => view === 'kampan', go: 'kampan' }
];
let tutEls = null;
function tutUi() {
  if (tutEls) return tutEls;
  const ring = document.createElement('div'); ring.id = 'tut-ring'; ring.hidden = true;
  const bub = document.createElement('div'); bub.id = 'tut-bub'; bub.hidden = true;
  document.body.append(ring, bub); tutEls = { ring, bub }; return tutEls;
}
function tutHide() { if (tutEls) { tutEls.ring.hidden = true; tutEls.bub.hidden = true; } }
function tutTick() {
  const s = E.S; if (!s || !s.company) return tutHide();
  // úvod novej kapitoly kampane
  const c = E.camp(); c.seen = c.seen || {};
  if (!MOD && (!s.tut || s.tut.done)) { const i = E.CAMPAIGN.findIndex((ch, k) => E.chOpen(k) && !c.seen[k]); if (i > 0 && !navigator.webdriver) { c.seen[i] = 1; const ch = E.CAMPAIGN[i]; openModal({ title: `Kapitola ${i + 1}: ${esc(ch.n)}`, sub: 'Kampaň', body: () => `<div class="mentor"><span class="av">J</span><p>${esc(ch.intro)}</p></div><ul class="plain">${ch.m.map(m => `<li>${esc(m[1])} – <span class="mute">${m[4].money ? eur(m[4].money) : '+' + m[4].rep + ' %'}</span></li>`).join('')}</ul>`, foot: () => `<a class="btn pri" href="#kampan" data-a="mclose">Do kampane</a>` }); } else if (i === 0) c.seen[0] = 1; }
  const t = s.tut; if (!t || t.done) return tutHide();
  const st = TUT[t.i]; if (!st) { t.done = true; saveGame(); return tutHide(); }
  if (st.k === 'intro') {
    tutHide();
    if (!MOD) openModal({ title: 'Vitaj v '+GAME_NAME, sub: 'Návod – prvá zákazka', noClose: true,
      body: () => `<div class="mentor"><span class="av">J</span><p>Ahoj, som <b>Jozef</b>. Tridsať rokov som robil dispečera a teraz ti pomôžem rozbehnúť tvoju firmu ${esc(s.company.name)}. Za pár minút ťa prevediem prvou zákazkou – od výberu prepravy cez vypravenie vozidla až po faktúru.</p></div>`,
      foot: () => `<button class="btn ghost" data-a="tut-skip">Preskočiť návod</button><button class="btn pri" data-a="tut-next">Začať</button>`,
      act(a) { if (a === 'tut-next') { t.i++; closeModal(); saveGame(); } if (a === 'tut-skip') { t.done = true; closeModal(); saveGame(); } } });
    return;
  }
  if (st.done()) { t.i++; if (window.AUDIO) AUDIO.play('ok'); saveGame(); return; }
  if (st.back && st.back()) { t.i--; return; }
  const { ring, bub } = tutUi();
  let el = null; for (const q of st.sel) { for (const e of document.querySelectorAll(q)) { const r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth && !e.closest('[inert]') && e.offsetParent !== null) { el = e; break; } } if (el) break; }
  const html = `<div class="tb-h"><span class="av">J</span><b>Krok ${t.i} z ${TUT.length - 1}</b><button type="button" class="tb-x" data-tut="skip" aria-label="Preskočiť návod">Preskočiť</button></div><p>${st.t}</p>${!el && st.go ? `<button type="button" class="btn sm pri" data-tut="go">Otvoriť</button>` : ''}`;
  if (bub.dataset.h !== html) { bub.innerHTML = html; bub.dataset.h = html; }
  bub.hidden = false;
  const vw = innerWidth, vh = innerHeight, bw = Math.min(330, vw - 20);
  bub.style.width = bw + 'px';
  if (el) {
    const r = el.getBoundingClientRect(); ring.hidden = false;
    Object.assign(ring.style, { left: (r.left - 6) + 'px', top: (r.top - 6) + 'px', width: (r.width + 12) + 'px', height: (r.height + 12) + 'px' });
    const bh = bub.offsetHeight || 120, below = r.bottom + 14 + bh < vh;
    bub.style.left = Math.max(10, Math.min(vw - bw - 10, r.left + r.width / 2 - bw / 2)) + 'px';
    bub.style.top = (below ? r.bottom + 14 : Math.max(10, r.top - bh - 14)) + 'px';
  } else { ring.hidden = true; bub.style.left = (vw - bw) / 2 + 'px'; bub.style.top = (vh - (bub.offsetHeight || 120) - 90) + 'px'; }
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-tut]'); if (!b || !E.S || !E.S.tut) return;
  if (b.dataset.tut === 'skip') { E.S.tut.done = true; tutHide(); saveGame(); }
  if (b.dataset.tut === 'go') { const st = TUT[E.S.tut.i]; if (st && st.go) location.hash = st.go; }
});
setInterval(() => { try { tutTick(); } catch (e) { /* */ } }, 300);
function guideCard() {
  const s = S(); if (s.guideDone) return '';
  if(s.company.sector==='passenger')return '<section class="card"><div class="bd"><h2>Prvé kroky MHD</h2><p>Prideliť autobus a ranného vodiča na mestskú linku. Druhý vodič môže jazdiť popoludní.</p><a class="btn pri" href="#autobusy">Otvoriť autobusy</a></div></section>';
  const st = E.GUIDE.map(g => ({ g, ok: !!g[4](s) })), done = st.filter(x => x.ok).length;
  if (done === st.length) { s.guideDone = true; return ''; }
  return `<section class="card guide"><div class="hd"><h2>Prvé kroky</h2><span class="mute">${done} / ${st.length}</span></div><div class="bd np"><div style="padding:0 16px">${bar(done / st.length * 100)}</div>
   <ol class="steps">${st.map(({ g, ok }) => `<li class="${ok ? 'ok' : ''}"><span class="chk" aria-hidden="true">${ok ? '✓' : ''}</span><div class="grow"><b>${g[1]}</b><span>${g[2]}</span></div>${ok ? '' : `<a class="btn sm" href="#${g[3]}"${g[0] === 'bank' ? ' data-a="guidebank"' : ''}>Otvoriť</a>`}</li>`).join('')}</ol>
   <div style="padding:8px 16px 14px"><button class="btn sm ghost" data-a="guidehide">Skryť sprievodcu</button></div></div></section>`;
}
function sectionTabs(group,items,current,extra='') {
  const compact=items.length>5;
  const selected=items.find(([k])=>k===current)||items[0];
  const buttons=items.map(([k,n,c])=>`<button type="button" class="${current===k?'on':''}" aria-pressed="${current===k}" data-a="tab" data-g="${group}" data-v="${k}">${esc(n)}${c!==undefined&&c!==''?`<span class="cnt">${esc(c)}</span>`:''}</button>`).join('');
  return `<div class="section-nav ${compact?'section-nav-long':''}"><div class="tabs ${extra}" role="group" aria-label="Sekcie">${buttons}</div>${compact?`<label class="section-picker"><span>Vybrať sekciu</span><select data-tab-picker="${group}" aria-label="Vybrať sekciu">${items.map(([k,n,c])=>`<option value="${k}" ${selected?.[0]===k?'selected':''}>${esc(n)}${c!==undefined&&c!==''?' ('+esc(c)+')':''}</option>`).join('')}</select></label>`:''}</div>`;
}
function switchSection(group,next){
  if(group==='zakazky'&&tabs.zakazky!==next){filters.cargoPage=0;filters.cargoGroup='';filters.eq='';filters.cargoDir='';filters.cc='';filters.kraj='';filters.cargoReady=false;filters.q='';}
  if(group==='projekty'&&next==='aktivne')tabs.projectPart='all';
  if(group==='vo'&&filters.vo){filters.vo.pages??={};filters.vo.pages[tabs.vo]=filters.vo.page;filters.vo.page=filters.vo.pages[next]||0;}
  tabs[group]=next;
}
function quickModule(k,label,sub,attrs=''){
  return `<a class="quick-module" href="#${k}" ${attrs}>${routeIcon(k)}<span><b>${esc(label)}</b><small>${esc(sub)}</small></span></a>`;
}
function mobileCommand(s,al,onRoad,act){
  const n=al.length+(s.events||[]).length, critical=al.some(a=>a[0]==='bad')||(s.events||[]).length>0;
  const topAlert=[...al].sort((a,b)=>({bad:0,warn:1,info:2}[a[0]]??3)-({bad:0,warn:1,info:2}[b[0]]??3))[0];
  const jobs=s.jobs.filter(j=>!E.workshopJourney(j)).length, projects=(s.projects||[]).filter(p=>p.status==='active').length;
  const detail=s.events?.length?'Čaká '+s.events.length+' rozhodnutí':topAlert?.[1]||'Žiadne otvorené upozornenia';
  return `<section class="mobile-command" aria-label="Riadiace centrum">
     <div class="command-account"><div><span>Firemný účet</span><strong class="${s.money<0?'bad':''}">${eur(s.money)}</strong></div><a href="#financie" class="command-finance">Financie</a><div class="command-metrics"><span>Tržby tento mesiac<b>${eur(monthRevenue())}</b></span><span>Spoľahlivosť<b>${Math.round(s.rep)} %</b></span></div></div>
     <div class="command-stats"><a href="#dispecing"><b>${jobs}</b><span>Aktívne jazdy</span></a><a href="#flotila"><b>${onRoad}/${s.vehicles.length+(s.passenger?.fleet.length||0)}</b><span>Vozidlá na trase</span></a><a href="#projekty"><b>${projects+act.length}</b><span>Stavby a projekty</span></a></div>
     <a class="command-alert ${critical?'critical':n?'warning':'clear'}" href="#upozornenia">${routeIcon('upozornenia')}<span><b>${n?'Upozornenia · '+n:'Prevádzka bez upozornení'}</b><small>${esc(detail)}</small></span><span aria-hidden="true">›</span></a>
     <h2>Rýchle akcie</h2><div class="quick-modules">
      ${quickModule('zakazky','Malé zákazky','Regionálny obchod','data-a="tab" data-g="zakazky" data-v="male"')}
      ${quickModule('mapa','Živá mapa','Vozidlá a stroje')}
      ${quickModule('projekty','Projekty','Plán a realizácia')}
      ${quickModule('kalendar','Kalendár','Termíny a rezervácie')}
      ${quickModule('areal','Areál firmy','Pobočky a výroba')}
      ${quickModule('dielna','Servis','Údržba techniky')}
     </div>
    </section>`;
}
function vUpozornenia(){
  const s=S(), al=alerts(), sorted=[...al].sort((a,b)=>({bad:0,warn:1,info:2}[a[0]]??3)-({bad:0,warn:1,info:2}[b[0]]??3));
  return `<div class="vh"><div><h1>Upozornenia</h1><p>Rozhodnutia a aktuálny stav prevádzky.</p></div><a class="btn" href="#prehlad">Prehľad</a></div>${eventsCard()}<section class="card"><div class="hd"><h2>Prevádzkové upozornenia</h2>${badge(al.length,al.some(a=>a[0]==='bad')?'bad':al.length?'warn':'ok')}</div><div class="bd np">${sorted.length?`<ul class="alerts notification-list">${sorted.map(([tone,msg])=>`<li><span class="dot ${tone}"></span><div><b class="${tone}">${tone==='bad'?'Kritické':tone==='warn'?'Pozor':'Informácia'}</b><span>${esc(msg)}</span></div></li>`).join('')}</ul>`:'<div class="empty">Všetko je v poriadku.</div>'}</div></section><section class="card"><div class="hd"><h2>História udalostí</h2></div><div class="bd np"><ul class="alerts notification-list">${(s.log||[]).filter(x=>['ok','warn','bad'].includes(x.type)).slice(0,40).map(x=>`<li><span class="dot ${esc(x.type)}"></span><div><b>${E.fmtT(x.t)}</b><span>${esc(x.msg)}</span></div></li>`).join('')||'<li>Bez udalostí.</li>'}</ul></div></section>`;
}
// Optional first-party sponsorship. No identity or career data in counters.
function countBeta(kind,partner=0){
  if(!CLOUD_ON || globalThis.navigator?.globalPrivacyControl || globalThis.navigator?.doNotTrack==='1') return;
  Cloud.req('/rest/v1/rpc/eis_count_event',{auth:false,method:'POST',body:{kind,partner},timeout:5000}).catch(()=>{});
}
let sponsor=null;
const seenSponsors=new Set();
function partnerCard(){
  if(!sponsor || Date.parse(sponsor.ends_at)<=Date.now() || isSandbox())return '';
  return `<section class="card" id="eis-partner"><div class="hd"><h2>${esc(sponsor.name)}</h2><small>Reklama</small></div><div class="bd"><p>${esc(sponsor.message)}</p><a class="btn sm" href="${esc(sponsor.website)}" target="_blank" rel="noopener noreferrer" data-a="partner-link">${esc(new URL(sponsor.website).hostname)}</a></div></section>`;
}
async function loadSponsor(){
  if(!CLOUD_ON)return;
  try {
    const rows=await Cloud.req('/rest/v1/eis_partners?select=id,name,message,website,ends_at&order=id.desc&limit=20',{auth:false,timeout:6000});
    const ad=rows[Math.floor(Math.random()*rows.length)];
    if(!ad || !Number.isSafeInteger(ad.id) || !/^https:\/\/[a-z0-9.-]+(\/[^\s]*)?$/i.test(ad.website) || !(Date.parse(ad.ends_at)>Date.now()))return;
    if(new URL(ad.website).protocol==='https:')sponsor=ad;
  }catch{}
}
const partnerObserver=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{
  if(sponsor && entries.some(e=>e.isIntersecting&&e.intersectionRatio>=0.5)&&!seenSponsors.has(sponsor.id)){
    seenSponsors.add(sponsor.id);countBeta('view',sponsor.id);partnerObserver.disconnect();
  }
},{threshold:0.5});
function vPrehlad() {
  const s = S(), al = alerts();
  const onRoad = s.vehicles.filter(v => v.status === 'job').length+(s.passenger?.lines.filter(l=>l.trip).length||0);
  const act = s.sites.filter(x => x.status === 'accepted' || x.status === 'running');
  const rows = s.jobs.filter(j => j.vid&&!E.workshopJourney(j)).map(j => jobRow(j));
  return `<div class="vh"><div><h1>Prehľad</h1><p>${esc(s.company.name)} · ${esc(focusOf(s).n)} · ${E.fmtT(s.t)}</p></div><div class="row"><a class="btn pri" href="#${focusOf(s).route}">${esc(focusOf(s).action)}</a></div></div>
  ${mobileCommand(s,al,onRoad,act)}
  <div class="kpis desktop-overview-kpis">
   <div class="kpi"><span>Zostatok na účte</span><b class="${s.money < 0 ? 'bad' : ''}">${eur(s.money)}</b><small>vrátane priebežných nákladov</small></div>
   <div class="kpi"><span>Tržby v tomto mesiaci</span><b>${eur(monthRevenue())}</b><small>všetky odvetvia</small></div>
   <div class="kpi"><span>Vozidlá na trase</span><b>${onRoad} / ${s.vehicles.length+(s.passenger?.fleet.length||0)}</b><small>${s.trailers.length} návesov, ${s.machines.length} strojov</small></div>
   <div class="kpi"><span>Aktívne stavby</span><b>${act.length}</b><small>${act.filter(x => x.status === 'running').length} v prevádzke</small></div>
   <div class="kpi"><span>Spoľahlivosť</span><b>${Math.round(s.rep)} %</b><small>${s.stats.done} prepráv · ${s.passenger?.stats.runs||0} spojov MHD</small></div>
  </div>
  <div class="cols ov-cols"><div class="stackv">
   <section class="card"><div class="hd"><h2>Mapa prevádzky</h2><a class="btn sm" href="#mapa">Otvoriť mapu</a></div><div class="bd np"><div id="mapHost" data-keep style="height:380px"></div>${legend()}</div></section>
   <section class="card"><div class="hd"><h2>Aktívne jazdy</h2><span class="mute">${rows.length}</span></div><div class="bd np">${table(JOB_COLS, rows, { empty: 'Žiadne vozidlo nie je na trase. Prijmite zákazku v module Zákazky.' })}</div></section>
  </div><div class="stackv">
   ${partnerCard()}
   ${eventsCard()}
   <section class="card"><div class="hd"><h2>Regionálny obchod</h2></div><div class="bd"><p>Pracujte s lokálnymi zákazníkmi od prvého dňa kariéry.</p><a class="btn pri" href="#zakazky" data-a="tab" data-g="zakazky" data-v="lokalne">Otvoriť zákazníkov</a> <a class="btn" href="#zakazky" data-a="tab" data-g="zakazky" data-v="male">Malé zákazky</a></div></section>
   ${s.t<7*1440 && s.company.startProfile && s.company.sector!=='transport' ? `<section class="card"><div class="hd"><h2>${esc(focusOf(s).n)}</h2></div><div class="bd"><p>${esc(focusOf(s).intro)}</p><a class="btn sm pri" href="#${focusOf(s).route}">${esc(focusOf(s).action)}</a></div></section>` : ''}
   ${campaignCard()}
   <section class="card"><div class="hd"><h2>Upozornenia</h2>${al.length ? badge(al.length, al.some(a => a[0] === 'bad') ? 'bad' : 'warn') : badge('V poriadku', 'ok')}</div><div class="bd np">${al.length ? `<ul class="alerts">${al.slice(0, 12).map(a => `<li><span class="dot ${a[0]}"></span><span>${esc(a[1])}</span></li>`).join('')}</ul>` : '<div class="empty">Všetko je v poriadku.</div>'}</div></section>
   ${weatherCard()}
   <section class="card"><div class="hd"><h2>Udalosti</h2></div><div class="bd np"><ul class="log">${s.log.slice(0, 40).map(l => `<li><time>${E.fmtT(l.t, false)}</time><span class="${l.type === 'bad' ? 'bad' : l.type === 'warn' ? 'warn' : ''}">${esc(l.msg)}</span></li>`).join('')}</ul></div></section>
  </div></div>`;
}
const legend = () => filters.mapF==='market'?'<div class="map-legend"><span><i style="background:#b45309"></i>Nedostatok vybranej komodity</span><span><i style="background:#15803d"></i>Pokrytý dopyt</span></div>':`<div class="map-legend"><span><i style="background:#15803d"></i>Voľné</span><span><i style="background:var(--pri)"></i>Na trase</span><span><i style="background:#7c3aed"></i>Stavba / stroj</span><span><i style="background:#f59e0b;border-radius:0;clip-path:polygon(50% 0,100% 100%,0 100%)"></i>Doprava</span><span><i style="background:#b45309"></i>Servis / dodávka</span><span><i style="background:#b91c1c"></i>Problém</span><span><i style="background:#f59e0b;border-radius:2px"></i>Stavenisko</span><span><i class="ferry-key"></i>Trajekt</span><span><i style="background:#0891b2"></i>Autobus na linke</span>${filters.mapF==='trains'?'<span><i style="background:#7e68b0"></i>Elektrifikovaná trať</span><span><i style="background:#927647"></i>Neelektrifikovaná trať</span><span><i style="background:#b45309"></i>Vlak</span>':''}</div>`;
const JOB_COLS = [{ h: 'Vozidlo', k: 'veh' }, { h: 'Vodič', k: 'drv' }, { h: 'Zákazka', k: 'what' }, { h: 'Stav', k: 'st' }, { h: 'Priebeh', k: 'prog' }, { h: 'Príchod', k: 'eta' }, { h: 'Termín', k: 'due' }];
function jobRow(j) {
  const v = E.V(j.vid), p = E.P(j.did), eta = E.jobEta(j);
  const what = j.order ? j.order.dedicated?`${esc(j.order.client)} · ${esc(j.order.title)}<span class="sub">Zmluvný okruh · aktuálne ${tf(j.onboard||0)}</span>`:`${esc(j.order.title)}<span class="sub">${cn(j.order.from)} → ${cn(j.order.to)} · ${tf(j.order.w)}</span>` : j.kind === 'machine' ? `Preprava stroja<span class="sub">${esc(E.assetName(E.MA(j.mid)))} → ${cn(j.dest)}</span>` : j.kind === 'site' ? `Presun na stavbu<span class="sub">${cn(j.dest)}</span>` : `Presun<span class="sub">→ ${cn(j.steps[j.steps.length - 1].to)}</span>`;
  return { _click: 'selveh', _id: v.id, veh: `${plateH(v.plate)}<span class="sub">${esc(D.CATS[v.cat].s)}</span>`, drv: p ? esc(p.n) : '–', what, st: badge(E.jobLabel(j), j.pause ? 'warn' : 'pri'), prog: bar(E.jobProgress(j) * 100), eta: E.fmtT(eta), due: j.due ? `<span class="${eta > j.due ? 'bad' : 'ok'}">${E.fmtT(j.due)}</span>` : '–' };
}
const newIndustrialDraft=()=>({sid:null,kind:null,dest:null,key:null,phase:null,mode:'own',target:100,reserve:0,batch:20,daily:200,priority:2,vids:[],edit:null,showSuppliers:false});
function industrialEdit(id){
  const l=E.industrialLinks().find(x=>x.id===id);if(!l)return;
  command.net={...newIndustrialDraft(),...l,vids:[...l.vids],edit:id,showSuppliers:command.net.showSuppliers};
  render();
}
function industrialPick(kind,id){
  const n=command.net,nodes=E.industrialNodes(),x=nodes.find(x=>x.kind===kind&&x.id===id);
  if(!x||n.edit!=null)return;
  if(!n.sid){if(!x.source){toast('Najprv vyber zdroj materiálu.','warn');return;}n.sid=id;}
  else if(x.kind==='facility'&&x.id===n.sid){n.sid=null;n.dest=null;n.kind=null;n.key=null;n.phase=null;n.vids=[];}
  else{
    const options=E.industrialOptions(n.sid,kind,id);
    if(!options.length){if(x.source){n.sid=id;n.dest=null;n.kind=null;n.key=null;n.phase=null;n.vids=[];}else toast('Tento cieľ neprijíma materiál vybraného zdroja.','warn');}
    else{n.dest=id;n.kind=kind;n.key=options[0].key;n.phase=options[0].phase;n.vids=[];if(options[0].weight){n.batch=options[0].weight;n.daily=Math.max(n.daily,n.batch);}}
  }
  render();
}
function industrialMapOverlay(routes,sites,units){
  const n=command.net,links=E.industrialLinks(),nodes=E.industrialNodes();
  const shown=nodes.filter(x=>x.own||n.showSuppliers||x.id===n.sid||links.some(l=>l.sid===x.id));
  const groups=new Map();
  for(const x of shown){if(!E.CITY[x.node])continue;const g=groups.get(x.city)||[];g.push(x);groups.set(x.city,g);}
  const pos=new Map();sites.length=0;
  for(const g of groups.values())for(let i=0;i<g.length;i++){
    const x=g[i],c=E.CITY[x.node],a=i*Math.PI*2/g.length,r=g.length>1?.095:0;
    const point=[c.lon+r*Math.cos(a),c.lat+r*.65*Math.sin(a)];
    pos.set(x.kind+':'+x.id,point);
    const src=x.kind==='facility'&&x.id===n.sid,dst=x.kind===n.kind&&x.id===n.dest;
    const compatible=n.sid&&E.industrialOptions(n.sid,x.kind,x.id).length>0;
    sites.push({id:x.id,kind:'net-'+x.kind,p:point,cls:'net-node '+(x.kind==='project'?'net-project':x.own?'net-own':'net-supplier')+(src?' net-source':dst?' net-destination':compatible?' net-compatible':''),label:x.kind==='project'?'S':x.own?'V':'D',title:x.name+(src?' · zdroj':dst?' · cieľ':compatible?' · vhodný cieľ':'')});
  }
  function line(l,preview=false){
    const from=nodes.find(x=>x.kind==='facility'&&x.id===l.sid),to=nodes.find(x=>x.kind===l.kind&&x.id===l.dest);
    const a=pos.get('facility:'+l.sid),b=pos.get(l.kind+':'+l.dest);if(!from||!to||!a||!b)return;
    const pts=from.node===to.node?[a,b]:[a,...E.route(from.node,to.node).pts,b];
    const onroad=!preview&&E.industrialInfo(l).inTransit>0;
    routes.push({pts,cls:preview?'net-preview':'net-flow '+(l.enabled?'net-active':'net-paused')+(onroad?' net-moving':'')+(l.id===n.edit?' net-selected':''),netId:preview?null:l.id,title:from.name+' → '+to.name});
  }
  links.forEach(l=>line(l));if(n.sid&&n.dest&&n.edit==null)line(n,true);
  for(const u of units)u.sel=u.kind==='vehicle'&&n.vids.includes(u.id);
  return [];
}
function industrialPanel(){
  const n=command.net,links=E.industrialLinks(),nodes=E.industrialNodes(),opts=n.sid&&n.dest?E.industrialOptions(n.sid,n.kind,n.dest):[],option=opts.find(o=>o.key===n.key&&o.phase===n.phase);
  const mode=n.sid&&n.dest?E.industrialMode(n.sid,n.kind,n.dest,n.mode):n.mode;
  const sel=(label,id,items,val,disabled=false)=>'<label class="net-label" for="'+id+'">'+label+'</label><select id="'+id+'" '+(disabled?'disabled':'')+'><option value="">Vybrať</option>'+items.map(([v,t])=>'<option value="'+esc(String(v))+'" '+(String(v)===String(val)?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select>';
  const num=(label,key,min,max)=>'<label class="net-label" for="net-'+key+'">'+label+'<input id="net-'+key+'" type="number" step="0.1" min="'+min+'" max="'+max+'" value="'+esc(String(n[key]))+'"></label>';
  const sourceNodes=nodes.filter(x=>x.source&&(x.own||n.showSuppliers||x.id===n.sid));
  const destNodes=nodes.filter(x=>x.receiver&&n.sid&&E.industrialOptions(n.sid,x.kind,x.id).length);
  const compatible=option?S().vehicles.filter(v=>{const e=E.equipOf(v);return e.eq.includes(option.eq)&&e.pay>=(option.weight||1);}):[];
  return `<div class="cmd-task industrial-designer">
    <h3>${n.edit!=null?'Upraviť logistickú linku':'Navrhni logistickú linku'}</h3>
    <p class="hint">Ťukni na zdroj a potom na odberné miesto. Zelené trasy zásobujú prevádzky automaticky podľa tvojich pravidiel.</p>
    <button class="btn sm" data-a="net-suppliers" aria-pressed="${n.showSuppliers}">${n.showSuppliers?'Skryť externé zdroje':'Zobraziť externých dodávateľov'}</button>
    <div class="net-endpoints">${sel('Zdroj materiálu','net-source',sourceNodes.map(x=>[x.id,x.name]),n.sid,n.edit!=null)}
    ${sel('Odberné miesto','net-dest',destNodes.map(x=>[x.kind+':'+x.id,x.name]),n.dest?n.kind+':'+n.dest:'',n.edit!=null||!n.sid)}</div>
    ${n.sid&&n.dest?sel('Materiál / fáza','net-product',opts.map(o=>[o.key+':'+(o.phase??''),o.name]),n.key+':'+(n.phase??''),n.edit!=null):''}
    ${option?`<div class="net-config">${mode==='internal'?'<div class="net-transport"><b>Interný presun</b><span>Rovnaké mesto · bez faktúry za dopravu</span></div>':n.kind==='project'?'<div class="net-transport"><b>Vlastná doprava na stavbu</b><span>'+tf(option.weight)+' / jazda</span></div>':sel('Doprava','net-mode',[['own','Vlastné vozidlá'],['external','Externý dopravca']],mode)}
      <div class="net-fields">${n.kind!=='project'?num('Cieľová zásoba (t)','target',1,1000000):''}${num('Min. rezerva zdroja (t)','reserve',0,1000000)}${n.kind!=='project'?num('Dávka (t)','batch',1,500):''}${num('Denný limit (t)','daily',1,100000)}</div>
      ${sel('Priorita','net-priority',[[1,'Nízka'],[2,'Normálna'],[3,'Kritická']],n.priority)}
      ${mode==='own'?`<h3>Pridelená flotila <span class="mute">${n.vids.length}/12</span></h3><div class="cmd-fleet">${compatible.map(v=>`<button class="cmd-unit ${n.vids.includes(v.id)?'sel':''}" data-a="net-vehicle" data-id="${v.id}" aria-pressed="${n.vids.includes(v.id)}"><i class="${E.commandVehicleIssue(v)?'busy':'idle'}"></i><span><b>${esc(v.plate)} · ${esc(E.assetName(v))}</b><small>${tf(E.equipOf(v).pay)} · ${esc(E.statusText(v))}</small></span><strong>${n.vids.includes(v.id)?'✓':'+'}</strong></button>`).join('')||'<p class="cmd-msg">Nemáš kompatibilnú techniku.</p>'}</div><p class="hint">Pridelené vozidlá nepreberá automatická burza ani staré automatické zásobovanie. Ručné príkazy zostávajú možné.</p>`:''}
      <button class="btn pri cmd-execute" data-a="net-save" ${mode==='own'&&!n.vids.length?'disabled':''}>${n.edit!=null?'Uložiť pravidlá':'Aktivovať linku'}</button></div>`:''}
    <button class="btn ghost sm" data-a="net-new">${n.edit!=null?'Nová linka':'Vyčistiť výber'}</button>
    </div><div class="cmd-task"><h3>Logistická sieť <span class="mute">${links.length}/32</span></h3>
    ${links.length?links.map(l=>{const x=E.industrialInfo(l),progress=x.goal>0?Math.min(100,x.stock/x.goal*100):0;return `<article class="net-link-card ${n.edit===l.id?'selected':''}"><button class="net-link-title" data-a="net-edit" data-id="${l.id}"><span><b>${esc(x.source)} <span class="net-arrow">→</span> ${esc(x.destination)}</b><small>${esc(D.MATERIAL_PRODUCTS[l.key].n)} · priorita ${l.priority} · ${l.mode==='own'?'vlastná':l.mode==='internal'?'interná':'externá'}</small></span>${badge(l.enabled?'Aktívna':'Pauza',l.enabled?'ok':'warn')}</button>
      <div class="net-stock-line"><span>${l.kind==='project'?'Dodané na stavbu':'Zásoba cieľa'} <b>${tf(x.stock)} / ${tf(x.goal)}</b></span>${bar(progress)}</div>
      <div class="cmd-metrics"><span><small>Na ceste</small><b>${tf(x.inTransit)}</b></span><span><small>Dnes</small><b>${tf(x.today)} / ${tf(l.daily)}</b></span><span><small>Dodané celkom</small><b>${tf(l.delivered)}</b></span></div>
      <div class="net-state"><span>${esc(l.status)}</span><small>Dodané náklady ${eur(l.cost)} · voľná zásoba zdroja ${tf(x.sourceStock)}</small></div>
      <div class="row wrap"><button class="btn sm" data-a="net-toggle" data-id="${l.id}">${l.enabled?'Pozastaviť':'Obnoviť'}</button><button class="btn sm" data-a="net-edit" data-id="${l.id}">Pravidlá</button>${!l.enabled&&!x.inTransit?'<button class="btn sm ghost" data-a="net-remove" data-id="'+l.id+'">Odstrániť</button>':''}</div></article>`;}).join(''):'<p class="hint">Zatiaľ nemáš logistické linky. Prepoj vlastnú prevádzku, dodávateľa alebo sklad so svojou výrobou či stavbou.</p>'}</div>`;
}

const newCommand=()=>({net:newIndustrialDraft(),on:false,mode:'move',vids:[],mid:null,stops:[],city:null,order:null,site:null});
let command=newCommand();
function commandMapPick(k,id){
  if(view!=='mapa'||!command.on)return;
  if(command.mode==='network'){if(k==='net-link')industrialEdit(id);else if(k==='net-facility'||k==='net-project')industrialPick(k.slice(4),id);else if(k==='vehicle'&&command.net.mode==='own'&&command.net.key){const v=E.V(id),o=E.industrialOptions(command.net.sid,command.net.kind,command.net.dest).find(x=>x.key===command.net.key&&x.phase===command.net.phase);if(v&&o&&E.equipOf(v).eq.includes(o.eq)&&E.equipOf(v).pay>=(o.weight||1)){const n=command.net;n.vids=n.vids.includes(id)?n.vids.filter(x=>x!==id):n.vids.length<12?[...n.vids,id]:n.vids;render();}}return;}
  if(k==='command-city'){commandPickCity(id);return;}
  if(k==='vehicle'){
    if(!E.V(id))return;
    if(command.vids.includes(id))command.vids=command.vids.filter(x=>x!==id);
    else if(command.vids.length<E.COMMAND_MAX_UNITS){command.vids.push(id);command.mid=null;}
    else toast('Najviac '+E.COMMAND_MAX_UNITS+' vozidiel v jednom príkaze.','warn');
  }else if(k==='machine'){
    if(command.mode!=='site'){toast('Pre nasadenie stroja prepnite na režim Stavba.','info');return;}
    if(E.MA(id)){command.mid=command.mid===id?null:id;command.vids=[];}
  }else if(k==='site'){
    const p=E.P_(id),st=E.SITE(id);
    if(command.mode==='site'&&p?.status==='active')command.site=id;
    else if(command.mode!=='site'&&(p||st))commandPickCity((p||st).city);
  }
  render();
}
function commandPickCity(id){
  if(!E.CITY[id]||view!=='mapa'||!command.on)return;
  if(command.mode==='move'){
    if(command.stops.at(-1)===id)return;
    if(command.stops.length>=E.COMMAND_MAX_STOPS){toast('Trasa môže mať najviac '+E.COMMAND_MAX_STOPS+' bodov.','warn');return;}
    command.stops.push(id);
  }else if(command.mode==='cargo'){command.city=id;command.order=null;}
  render();
}
function commandMapOverlay(routes,sites,units){
  if(view!=='mapa'||!command.on)return [];
  if(command.mode==='network')return industrialMapOverlay(routes,sites,units);
  for(const u of units)u.sel=u.kind==='vehicle'?command.vids.includes(u.id):u.kind==='machine'&&u.id===command.mid;
  if(command.mode==='site'){
    for(const s of sites)if(s.id===command.site&&s.cls==='proj')s.cls+=' cmd-target';
    return [];
  }
  const add=(a,b,cls)=>{if(a!==b&&E.CITY[a]&&E.CITY[b])routes.push({pts:E.route(a,b).pts,cls});};
  let offers={},ord=null;
  if(command.mode==='move'&&command.stops.length){
    const froms=[...new Set(command.vids.map(id=>E.V(id)?.city).filter(Boolean))];
    for(const a of froms)add(a,command.stops[0],'cmd-preview');
    for(let i=1;i<command.stops.length;i++)add(command.stops[i-1],command.stops[i],'cmd-preview');
  }else if(command.mode==='cargo'){
    for(const o of E.commandSpotOrders())offers[o.from]=(offers[o.from]||0)+1;
    ord=E.commandSpotOrders().find(x=>x.id===command.order);
    if(ord){
      const q=E.commandOrderQuote(command.vids,ord.id);
      if(!q.error)add(E.V(q.vid)?.city,ord.from,'cmd-preview');
      add(ord.from,ord.to,'cmd-loaded');
    }
  }
  return G.cities.filter(c=>command.mode==='move'||offers[c[0]]||c[0]===command.city||c[0]===ord?.to).map(c=>{
    const id=c[0],i=command.stops.lastIndexOf(id),selected=command.mode==='move'?i>=0:id===command.city||id===ord?.to;
    return {id,p:[c[2],c[3]],pop:c[5],active:selected,label:command.mode==='move'?i>=0?String(i+1):'+':String(offers[id]||'→'),title:command.mode==='move'?'Pridať bod – '+c[1]:c[1]+' · '+(offers[id]||0)+' ponúk'};
  });
}
function commandMovePanel(){
  const q=E.commandMoveQuote(command.vids,command.stops);
  return `<div class="cmd-task"><h3>Trasa presunu</h3>${command.stops.length?`<ol class="cmd-stops">${command.stops.map((x,i)=>`<li><b>${esc(cn(x))}</b><button type="button" class="btn sm ghost" data-a="command-stop-remove" data-id="${i}" aria-label="Odstrániť bod ${esc(cn(x))}">✕</button></li>`).join('')}</ol>`:'<p class="hint">Vyber vozidlá a postupne ťukni na body + na mape.</p>'}
    ${command.stops.length?'<button class="btn sm ghost" data-a="command-stops-clear">Vymazať trasu</button>':''}
    ${q.error?`<p class="cmd-msg" role="status">${esc(q.error)}</p>`:`<div class="cmd-metrics"><span><small>Spolu km</small><b>${kmf(q.km)}</b></span><span><small>Do príchodu*</small><b>${dur(q.minutes)}</b></span><span><small>Náklady*</small><b>${eur(q.cost)}</b></span></div><p class="hint">* Odhad vrátane prestávok, opotrebenia a miezd. Skutočné náklady sa účtujú počas jazdy.</p>`}
    ${q.rows.map(r=>`<div class="cmd-plan-row"><b>${esc(r.plate)}</b><span>${r.error?esc(r.error):r.driver?esc(r.driver)+' · '+kmf(r.km)+' · '+eur(r.cost):'Čaká na platný plán'}</span></div>`).join('')}
    <button class="btn pri cmd-execute" data-a="command-move-run" data-plan="${esc(q.signature)}" ${q.error?'disabled':''}>Vypraviť skupinu (${command.vids.length})</button></div>`;
}
function commandCargoPanel(){
  const orders=command.city?E.commandSpotOrders(command.city).sort((a,b)=>b.pay-a.pay||a.id-b.id):[];
  const o=orders.find(x=>x.id===command.order),q=o?E.commandOrderQuote(command.vids,o.id):null;
  return `<div class="cmd-task"><h3>${command.city?'Nakládky · '+esc(cn(command.city)):'Burza na mape'}</h3>
    ${command.city?'':'<p class="hint">Ťukni na mestský bod s počtom ponúk. Vyber konkrétny náklad.</p>'}
    ${command.city&&!orders.length?'<p class="hint">V meste nie sú aktuálne voľné ponuky.</p>':''}
    ${command.city&&E.fleetOrders({city:command.city}).length?'<button class="btn pri" data-a="fleet-plan" data-v="city">Hromadné vypravenie</button>':''}
    <div class="cmd-orders">${orders.slice(0,20).map(x=>`<button class="cmd-order ${o?.id===x.id?'sel':''}" data-a="command-order" data-id="${x.id}" aria-pressed="${o?.id===x.id}"><span><b>${esc(x.title)}</b><small>→ ${esc(cn(x.to))} · ${x.w} t</small></span><strong>${eur(x.pay)}</strong></button>`).join('')}</div>
    ${orders.length>20?`<p class="hint">Zobrazených 20 z ${orders.length} ponúk. Všetky nájdeš v Zákazkách.</p>`:''}
    ${q?q.error?`<p class="cmd-msg" role="status">${esc(q.error)}</p>`:`<div class="cmd-chosen"><b>${esc(q.plate)} · ${esc(q.driver)}</b><span>${kmf(q.est.empty)} naprázdno · ${kmf(q.est.tot-q.est.empty)} s nákladom</span></div><div class="cmd-metrics"><span><small>Tržba</small><b>${eur(q.pay)}</b></span><span><small>Náklady*</small><b>${eur(q.est.cost)}</b></span><span><small>Zisk*</small><b class="${q.est.profit<0?'bad':'ok'}">${eur(q.est.profit)}</b></span></div><p class="hint">* Odhad. Výber najziskovejšieho vhodného vozidla z označenej skupiny.</p><button class="btn pri cmd-execute" data-a="command-cargo-run" data-id="${o.id}" data-vid="${q.vid}" data-did="${q.did}">Prijať a vypraviť</button>`:''}</div>`;
}
function commandSitePanel(){
  const p=E.P_(command.site),valid=p?.status==='active'&&p.earthwork;
  const x=valid?E.projectLogistics(p):null;
  const projects=S().projects.filter(x=>x.status==='active'&&x.earthwork);
  return `<div class="cmd-task"><h3>${p?esc(p.n):'Nasadenie na stavbu'}</h3>
    <div class="cmd-orders">${projects.map(x=>`<button class="cmd-order ${x.id===p?.id?'sel':''}" data-a="command-project" data-id="${x.id}" aria-pressed="${x.id===p?.id}"><span><b>${esc(x.n)}</b><small>${esc(cn(x.city))}</small></span><strong>${Math.round(projProgress(x)*100)} %</strong></button>`).join('')}</div>${!p?'<p class="hint">Ťukni na modrý bod aktívnej stavby. Označ sklápače alebo jedno rýpadlo.</p>':!valid?'<p class="hint">Priamy príkaz je teraz dostupný pre aktívne zemné práce.</p>':`<div class="cmd-chosen"><b>${esc(cn(p.city))}</b><span>${Math.round(projProgress(p)*100)} % · ${x.trucks.length} sklápačov · ${E.projectMachines(p.phases.find(ph=>ph.k==='dig')||{}).length} rýpadiel</span></div>
    <div class="cmd-metrics"><span><small>Výkop</small><b>${Math.round(x.dug||0)} m³</b></span><span><small>Na skládke</small><b>${Math.round(x.hauled||0)} m³</b></span></div>
    <div class="row wrap"><button class="btn pri" data-a="command-site-run" data-v="haul" ${command.vids.length?'':'disabled'}>Nasadiť sklápače (${command.vids.length})</button><button class="btn pri" data-a="command-site-run" data-v="dig" ${command.mid!=null?'':'disabled'}>Nasadiť rýpadlo</button></div><p class="hint">Rýpadlo musí byť voľné v meste stavby; sklápače sa presunú podľa existujúcej logiky stavby.</p><button class="btn sm" data-a="s3d" data-k="proj" data-id="${p.id}">Živé stavenisko</button>`}</div>`;
}
function vCommand(){
  const s=S(),mode=command.mode,own=mode==='site'?[...s.vehicles,...s.machines]:s.vehicles,chosen=command.vids.length+Number(command.mid!=null);
  const recent=s.jobs.filter(j=>j.command).slice(0,12);
  return `<div class="mapfull command-full"><section class="card map-card" id="map-card"><div class="hd"><div><h2>Operačné centrum</h2><span class="sub">${s.jobs.length} aktívnych jázd · ${s.vehicles.filter(v=>v.status==='idle').length} voľných vozidiel</span></div><button class="btn sm" data-a="command-toggle">Bežná mapa</button></div>
    <div class="cmd-toolbar" aria-label="Režim velenia">${[['move','Presun flotily'],['cargo','Náklady'],['site','Stavenisko'],['network','Priemyselná sieť']].map(([k,n])=>`<button class="btn sm ${mode===k?'pri':''}" data-a="command-mode" data-v="${k}" aria-pressed="${mode===k}">${n}</button>`).join('')}</div>
    ${mode!=='site'&&mode!=='network'?`<div class="map-location"><label for="command-city">${mode==='move'?'Pridať bod trasy':'Vybrať mesto nakládky'}</label><select id="command-city"><option value="">Vybrať mesto</option>${cityOptions('',null,true)}</select></div>`:''}
    <div id="mapHost" data-keep style="flex:1;min-height:0"></div>
    <div class="cmd-map-status"><span><i></i> ${mode==='network'?E.industrialLinks().filter(l=>l.enabled).length+' aktívnych liniek':chosen+' vybrané'}</span><span>${mode==='network'?'V – vlastné · D – dodávateľ · S – stavba':mode==='move'?'Žlté body · plánovaná trasa':mode==='cargo'?'Čísla · dostupné náklady':'Modré značky · aktívne stavby'}</span><button class="btn sm" data-a="map-jump" data-v="units">Príkazy ↓</button></div></section>
    <section class="card panel command-dock" id="map-units"><div class="hd"><h2>${mode==='network'?'Logistika':'Velenie'}</h2><button class="btn sm" data-a="command-clear">${chosen?'Zrušiť výber':'Vyčistiť plán'}</button></div>
      <div class="command-scroll">${mode==='network'?industrialPanel():`<div class="cmd-task"><h3>Vlastná technika <span class="mute">${chosen}/${E.COMMAND_MAX_UNITS}</span></h3>
      <div class="cmd-fleet">${own.map(a=>{const machine=a.cat==='machine',on=machine?command.mid===a.id:command.vids.includes(a.id),issue=machine?a.status!=='idle'?E.statusText(a):'':E.commandVehicleIssue(a);return `<button class="cmd-unit ${on?'sel':''}" data-a="command-select" data-k="${machine?'machine':'vehicle'}" data-id="${a.id}" aria-pressed="${on}"><i class="${issue?'busy':'idle'}"></i><span><b>${esc(machine?E.assetName(a):a.plate)}</b><small>${esc(a.city?cn(a.city):E.statusText(a))}${issue?' · '+esc(issue):''}</small></span><strong>${on?'✓':'+'}</strong></button>`;}).join('')||'<p class="hint">Nemáte vlastnú techniku.</p>'}</div></div>
      ${mode==='move'?commandMovePanel():mode==='cargo'?commandCargoPanel():commandSitePanel()}
      ${recent.length?`<div class="cmd-task"><h3>Aktívne príkazy</h3>${recent.map(j=>`<button class="cmd-order" data-a="command-follow" data-id="${j.vid}"><span><b>${esc(E.V(j.vid)?.plate||'Vozidlo')}</b><small>${esc(E.jobLabel(j))} · ${E.fmtT(E.jobEta(j))}</small></span><strong>${Math.round(E.jobProgress(j)*100)} %</strong></button>`).join('')}</div>`:''}`}</div></section></div>`;
}

function vMapa() {
  if(command.on)return vCommand();
  const s = S();
  const list = [];
  const f = filters.mapF;
  if(f==='market'){const world=E.worldOperations().active;E.livingMarketMap(filters.livingProduct).forEach(r=>list.push({k:'market-region',id:r.id,t:KRAJ_N[r.region]+' kraj · '+eur(r.price)+'/t',sub:world.some(e=>e.region===r.region)?'Aktívna regionálna operácia':r.shortage>0?'Chýba '+tf(r.shortage):'Bez evidovaného nedostatku'}));}
  if(f==='ports') new Set([...(window.GEO.ports||[]),...E.SHIP_PORTS]).forEach(id=>list.push({k:'port',id,t:cn(id),sub:'Modelový prístav'}));
  if (f === 'facilities') E.materialSites().forEach(x=>list.push({k:'facility',id:x.id,t:x.name,sub:x.kind+' · '+cn(x.city)}));
  if (f !== 'machines' && f !== 'facilities' && f!=='buses' && f!=='ports' && f!=='trains' && f!=='planes' && f!=='ships' && f!=='competitors' && f!=='market') s.vehicles.forEach(v => list.push({ k: 'vehicle', id: v.id, cat: v.cat, t: v.plate + ' · ' + E.assetName(v), sub: (v.job ? E.jobLabel(E.J(v.job)) : E.statusText(v)) + (v.city ? ' · ' + cn(v.city) : '') }));
  if (f !== 'vehicles' && f !== 'facilities' && f!=='buses' && f!=='ports' && f!=='trains' && f!=='planes' && f!=='ships' && f!=='competitors' && f!=='market') s.machines.forEach(m => list.push({ k: 'machine', id: m.id, cat: 'machine', t: E.assetName(m), sub: E.statusText(m) + (m.city ? ' · ' + cn(m.city) : '') }));
  if(f==='all'||f==='buses')for(const b of s.passenger?.fleet||[])list.push({k:'bus',id:b.id,t:D.BUS_MODELS[b.model].n+' #'+b.id,sub:E.busStatus(b)});
  if(f==='all'||f==='ships')for(const x of s.shipping?.fleet||[])list.push({k:'ship',id:x.id,t:E.SHIPS[x.model].name+' #'+x.id,sub:E.shipMap(x).status,spec:vesselSpec(x)});
  if(f==='all'||f==='planes')for(const x of s.air?.planes||[])list.push({k:'plane',id:x.id,t:E.AIRCRAFT[x.model].name+' #'+x.id,sub:E.airMapState(x).status,spec:airSpec(x)});
  if(f==='all'||f==='trains')for(const l of s.railway?.locos||[])list.push({k:'train',id:l.id,t:D.RAIL_LOCOS[l.model].n+' #'+l.id,sub:E.railStatus(l)});
  return `<div class="mapfull"><section class="card map-card" id="map-card"><div class="hd mobile-map-hd"><h2>Mapa prevádzky</h2><button class="btn sm" data-a="map-jump" data-v="units">Jednotky (${list.length}) ↓</button></div><div class="map-quick"><button class="btn sm pri" data-a="command-toggle">Operačné centrum</button><button class="btn sm ${f==='all'?'pri':''}" data-a="map-filter" data-v="all">Všetky jednotky</button><button class="btn sm ${f==='buses'?'pri':''}" data-a="map-filter" data-v="buses">${icon('bus')} Autobusy (${s.passenger?.fleet.length||0})</button><button class="btn sm ${f==='trains'?'pri':''}" data-a="map-filter" data-v="trains">${icon('train')} Vlaky (${s.railway?.locos.length||0})</button><button class="btn sm ${f==='ships'?'pri':''}" data-a="map-filter" data-v="ships">${icon('ship')} Lode (${s.shipping?.fleet.length||0})</button><button class="btn sm ${f==='ports'?'pri':''}" data-a="map-filter" data-v="ports">⚓ Prístavy</button><button class="btn sm ${f==='competitors'?'pri':''}" data-a="map-filter" data-v="competitors">Konkurencia</button><button class="btn sm ${f==='market'?'pri':''}" data-a="map-filter" data-v="market">Ekonomika</button></div><div class="map-location"><label for="map-city">Presun mapy na mesto</label><select id="map-city" aria-label="Nájsť mesto v Európe"><option value="">Vyberte mesto · 27 štátov EÚ</option>${cityOptions(filters.mapCity,null,true)}</select></div><div id="mapHost" data-keep style="flex:1;min-height:0"></div>${legend()}${E.infrastructureList().length?'<div class="bd hint"><span class="road-open-key"></span> Nové a obnovené herné úseky: '+E.infrastructureList().length+'</div>':''}</section>
  <section class="card panel" id="map-units"><div class="hd"><h2>Jednotky</h2><button class="btn sm mobile-map-jump" data-a="map-jump" data-v="map">↑ Mapa</button><select aria-label="Filtrovať jednotky" id="mapF" style="width:auto;min-height:32px"><option value="all" ${f === 'all' ? 'selected' : ''}>Všetko</option><option value="vehicles" ${f === 'vehicles' ? 'selected' : ''}>Vozidlá</option><option value="buses" ${f==='buses'?'selected':''}>Autobusy</option><option value="ships" ${f==='ships'?'selected':''}>Lode</option><option value="planes" ${f==='planes'?'selected':''}>Lietadlá</option><option value="trains" ${f==='trains'?'selected':''}>Vlaky</option><option value="machines" ${f === 'machines' ? 'selected' : ''}>Stroje</option><option value="facilities" ${f === 'facilities' ? 'selected' : ''}>Materiálové prevádzky</option><option value="ports" ${f==='ports'?'selected':''}>Prístavy</option><option value="competitors" ${f==='competitors'?'selected':''}>Konkurencia</option><option value="market" ${f==='market'?'selected':''}>Živá ekonomika</option></select></div>
  ${f==='market'?'<div class="bd"><label class="f" for="map-market-product">Komodita na mape</label><select id="map-market-product">'+E.livingMarket().products.map(p=>'<option value="'+p.key+'" '+(p.key===(filters.livingProduct||'stone32')?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select><p class="hint">O – regionálna operácia · ! nedostatok · € pokrytý dopyt. Fialové trasy – zásobovacie koridory.</p></div>':''}
  ${mapSel ? `<div class="bd" style="border-bottom:1px solid var(--line)">${selDetail()}</div>` : ''}
  <div class="list">${list.map(u => `<button type="button" class="unitrow ${mapSel && mapSel.k === u.k && mapSel.id === u.id ? 'sel' : ''}" aria-pressed="${!!(mapSel && mapSel.k === u.k && mapSel.id === u.id)}" data-a="mapsel" data-k="${u.k}" data-id="${u.id}">${u.k==='market-region'?'<span class="rival-dot">€</span>':u.k==='rival'?'<span class="rival-dot">D</span>':u.k==='port'?'⚓':u.k==='facility' ? '<span class="fac-dot"></span>' : u.k==='ship'?ic3(u.spec):u.k==='plane'?ic3(u.spec):u.k==='train'?ic3(railModel('loco',s.railway.locos.find(l=>l.id===u.id).model),'',railSpec(s.railway.locos.find(l=>l.id===u.id))):u.k==='bus'?ic3(shopBusModel(s.passenger.fleet.find(b=>b.id===u.id).model),'',busSpec(s.passenger.fleet.find(b=>b.id===u.id))):ic3(u.k === 'vehicle' ? E.V(u.id) : E.MA(u.id))}<div class="grow"><b>${esc(u.t)}</b><span>${esc(u.sub)}</span></div></button>`).join('') || '<div class="empty">Žiadne jednotky.</div>'}</div></section></div>`;
}
function selDetail() {
  const s = S(), k = mapSel.k;
  if(k==='market-region'){
    const r=E.livingMarketMap(filters.livingProduct).find(x=>x.id===mapSel.id);if(!r)return '';
    return `<b>${esc(KRAJ_N[r.region])} kraj</b><p>${esc(r.name)} · <b>${eur(r.price)}/t</b></p><p class="hint">Dopyt ${tf(r.demand)} · neuspokojené ${tf(r.shortage)}. Regionálny cenový index ${Math.round(r.index*100)}.</p><button class="btn pri sm" data-a="living-open" data-v="${r.region}">Detail trhu</button>${E.worldOperations(r.region).active.map(e=>worldOperationCard(e,true)).join('')}`;
  }
  if(k==='rival'){
    const x=E.rivalCompany(mapSel.id);if(!x)return '';
    return `<div class="rival-heading"><b>${esc(x.name)}</b>${rivalStatus(x)}</div><p class="hint">${x.deployed} jázd · ${x.projects.filter(p=>p.status==='active').length} stavieb · ${x.bases.length} depá. D – depo, S – stavba, J – jazda.</p><div class="row wrap"><button class="btn pri sm" data-a="rival-detail" data-id="${x.id}">Detail firmy</button><button class="btn sm" data-a="mapclear">Všetky firmy</button></div>`;
  }
  if(k==='airport')return '<b>'+esc(cn(mapSel.id))+'</b> '+hubButton('air',mapSel.id);
  if(k==='railterminal'){return hubButton('rail',mapSel.id)+'<b>'+esc(cn(mapSel.id))+'</b><p class="hint">Modelová železničná stanica · '+E.railwayNetwork().filter(r=>r.from===mapSel.id||r.to===mapSel.id).length+' napojení.</p><div class="row wrap"><button class="btn sm" data-a="rail-terminal-market" data-v="'+esc(mapSel.id)+'">Burza terminálu</button><button class="btn sm ghost" data-a="mapclear">Zavrieť</button></div>';}
  if(k==='investment'){
    const x=E.investmentBoard().find(q=>q.built?.pid===Number(mapSel.id));if(!x)return '';
    return '<b>'+esc(x.n)+'</b><p>Využitie '+Math.round(x.stats.utilization*100)+' % · voľné prepravy '+x.orders.length+'</p><button class="btn sm" data-a="invest-open" data-v="'+x.region+'">Priemysel a regióny</button> <button class="btn sm ghost" data-a="mapclear">Zavrieť</button>';
  }
  if(k==='east'){
    const x=E.eastBoard().find(q=>q.built?.pid===Number(mapSel.id));
    if(!x)return '';
    return '<b>'+esc(x.n)+'</b><p class="hint">V prevádzke od '+E.fmtT(x.built.opened)+' · '+(x.type==='eastAuto'?'Diely prichádzajú z miest ':'Odberatelia · ')+esc(x.dest.map(c=>cn(c)).join(', '))+'</p><button class="btn sm ghost" data-a="mapclear">Zavrieť</button>';
  }
  if(k==='port'&&E.SHIP_PORTS.includes(mapSel.id))return hubButton('ship',mapSel.id)+'<b>'+esc(cn(mapSel.id))+'</b><p>Prístav nákladnej dopravy</p><a class="btn sm" href="#plavba">Vodná doprava</a> <button class="btn sm ghost" data-a="mapclear">Zavrieť</button>';
  if(k==='port'){return '<b>'+esc(cn(mapSel.id))+'</b><p class="hint">Modelový prístav v európskej dopravnej sieti. Trajekty sú zobrazené prerušovanou čiarou.</p><button class="btn sm ghost" data-a="mapclear">Zavrieť</button>';}
  if(k==='facility'){
    const f=E.materialSite(mapSel.id);if(!f)return '';
    const x=E.siteInfo(f);
    return `<b>${esc(f.name)}</b><p class="mute">${esc(x.kind)} · orientačné napojenie cez ${esc(cn(f.city))}</p><p>${x.open?badge('Otvorené','ok'):badge('Zatvorené','warn')} · front ${x.queue}</p><div class="row"><a class="btn sm" href="#materialy">Kameňolomy a materiál</a><button class="btn sm ghost" data-a="mapclear">Zavrieť</button></div>`;
  }
  if(k==='ship'){
    const x=s.shipping?.fleet.find(y=>y.id===mapSel.id);if(!x)return '';
    return view3(vesselSpec(x))+'<b>'+E.SHIPS[x.model].name+' #'+x.id+'</b><p>'+esc(E.shipMap(x).status)+'</p><div class="row wrap"><a class="btn sm" href="#plavba">Vodná doprava</a><button class="btn sm" data-a="mapclear">Zavrieť</button></div>';
  }
  if(k==='plane'){
    const x=s.air?.planes.find(y=>y.id===mapSel.id);if(!x)return '';
    return view3(airSpec(x))+'<b>'+E.AIRCRAFT[x.model].name+' #'+x.id+'</b><p>'+esc(E.airMapState(x).status)+'</p><div class="row wrap"><a class="btn sm" href="#letectvo">Letecká doprava</a><button class="btn sm" data-a="mapclear">Zavrieť</button></div>';
  }
  if(k==='train'){
    const l=s.railway?.locos.find(x=>x.id===mapSel.id);if(!l)return '';
    const q=E.railMapState(l);
    return '<div class="row">'+ic3(railModel('loco',l.model),'md',railSpec(l))+'<div><b>'+esc(D.RAIL_LOCOS[l.model].n)+' #'+l.id+'</b><span class="sub">'+esc(E.railStatus(l))+'</span></div></div>'+(q.job?'<p>'+q.job.tonnes+' t · '+q.job.wagons.length+' vagónov · príchod '+E.fmtT(q.job.arrive)+'</p>'+bar(q.progress*100):'')+'<div class="row wrap"><button class="btn sm" data-a="rail-detail" data-id="'+l.id+'">3D detail</button><a class="btn sm" href="#zeleznica">Železnica</a><button class="btn sm ghost" data-a="mapclear">Zavrieť</button></div>';
  }
  if(k==='bus'){
    const b=s.passenger?.fleet.find(b=>b.id===mapSel.id);if(!b)return '';
    const l=s.passenger.lines.find(l=>l.bus===b.id),r=l&&E.busLineRoute(l);
    const trip=l?.trip,driver=trip&&s.passenger.drivers.find(d=>d.id===trip.driver),q=E.busMapState(b);
    return '<div class="row">'+ic3(shopBusModel(b.model),'md',busSpec(b))+'<div><b>'+esc(D.BUS_MODELS[b.model].n)+' #'+b.id+'</b><span class="sub">'+esc(E.busStatus(b))+' · '+esc(cn(b.city))+'</span></div></div>'+
      (r?'<p><b>'+esc(r.n)+'</b> · '+esc(D.BUS_TYPES[E.busKind(r)])+'</p>':'')+(trip?'<p>'+esc(driver?.name||'Vodič')+' · '+trip.passengers+' cestujúcich · príchod '+E.fmtT(trip.arrive)+'</p>'+bar(q.progress*100):busDepartureInfo(b,l,l&&E.busLineState(l)))+
      '<p class="hint">Poloha na modelovej trase je orientačná.</p><div class="row wrap"><button class="btn sm" data-a="bus-detail" data-id="'+b.id+'">3D detail</button><a class="btn sm" href="#autobusy">Autobusová doprava</a><button class="btn sm ghost" data-a="mapclear">Zavrieť</button></div>';

  }
  if (k === 'vehicle') {
    const v = E.V(mapSel.id); if (!v) return '';
    const j = v.job && E.J(v.job), p = E.P(v.drv);
    return `<div class="row sp">${plateH(v.plate)}${badge(j ? E.jobLabel(j) : E.statusText(v), j ? 'pri' : v.status === 'idle' ? 'ok' : 'warn')}</div><p style="margin-top:8px"><b>${esc(E.assetName(v))}</b></p>
    <dl class="dl" style="margin-top:8px"><dt>Vodič</dt><dd>${p ? esc(p.n) : '–'}</dd><dt>Poloha</dt><dd>${v.city ? cn(v.city) : 'na ceste'}</dd>${j && j.order ? `<dt>Zákazka</dt><dd>${esc(j.order.title)}, ${cn(j.order.from)} → ${cn(j.order.to)}</dd><dt>Príchod</dt><dd>${E.fmtT(E.jobEta(j))}</dd>` : ''}<dt>Tachometer</dt><dd>${kmf(v.odo)}</dd></dl>
    <div class="row" style="margin-top:10px"><button class="btn sm" data-a="vehdet" data-id="${v.id}">Detail vozidla</button><button class="btn sm ghost" data-a="mapclear">Zavrieť</button></div>`;
  }
  if (k === 'machine') {
    const m = E.MA(mapSel.id); if (!m) return '';
    return `<div class="row sp"><b>${esc(E.assetName(m))}</b>${badge(E.statusText(m))}</div><dl class="dl" style="margin-top:8px"><dt>Poloha</dt><dd>${m.city ? cn(m.city) : 'v preprave'}</dd><dt>Motohodiny</dt><dd>${nf0.format(m.mth)} mth</dd></dl><div class="row" style="margin-top:10px"><button class="btn sm" data-a="machdet" data-id="${m.id}">Detail stroja</button><button class="btn sm ghost" data-a="mapclear">Zavrieť</button></div>`;
  }
  if (k === 'site' && E.P_(mapSel.id)) {
    const pr = E.P_(mapSel.id);
    return `<b>${esc(pr.n)}</b><p class="mute">${cn(pr.city)} · ${esc(pr.client)}</p><dl class="dl" style="margin-top:8px"><dt>Postup</dt><dd>${Math.round(projProgress(pr) * 100)} %</dd>${pr.deadline ? `<dt>Termín</dt><dd>${E.fmtT(pr.deadline)}</dd>` : ''}</dl><div class="row" style="margin-top:10px"><button class="btn sm" data-a="projdet" data-id="${pr.id}">Detail projektu</button><button class="btn sm" data-a="s3d" data-k="proj" data-id="${pr.id}">3D</button><button class="btn sm ghost" data-a="mapclear">Zavrieť</button></div>`;
  }
  if (k === 'site') {
    const st = E.SITE(mapSel.id); if (!st) return '';
    return `<b>${esc(st.kind)}</b><p class="mute">${cn(st.city)} · ${esc(st.client)}</p><dl class="dl" style="margin-top:8px"><dt>Stav</dt><dd>${siteStatus(st)}</dd><dt>Odpracované</dt><dd>${st.workedDays} / ${dni(st.days)}</dd><dt>Fakturované</dt><dd>${eur(st.earned)}</dd></dl><div class="row" style="margin-top:10px"><button class="btn sm" data-a="s3d" data-k="site" data-id="${st.id}">Živé stavenisko</button><a class="btn sm" href="#stavby">Stavby</a><button class="btn sm ghost" data-a="mapclear">Zavrieť</button></div>`;
  }
  return '';
}
function routePanel(s,a){
  const trucks=s.vehicles.filter(v=>v.cat==='tractor');
  const results=new Map(E.dispatchUtilization(30).rows.map(r=>[r.vid,r]));
  return `<div style="padding:16px;border-radius:14px;background:#10263b;color:#eff8ff;margin-top:12px">
  <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><b>Plán jázd · ťahače</b><small>Aktualizácia každých 15 herných minút</small></div>
  <div style="display:flex;flex-wrap:wrap;gap:14px;margin:14px 0">
  <label><input id="au-return" type="checkbox" ${a.backhaul?'checked':''}> Hľadať spätný náklad</label>
  <label><input id="au-project" type="checkbox" ${a.projectFirst?'checked':''}> Zásobiť aktívne stavby pred predajom</label></div>
  <small>Vyhradenie platí pri zapnutom predaji zo závodov. Súprava vynechá bežné ponuky. Po dvoch hodinách bez spätného nákladu sa pri zapnutom hľadaní vráti k zdroju. Plán je predbežný až do vykládky.</small>
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:10px;margin-top:14px">
  ${trucks.map(v=>{
    const j=s.jobs.find(x=>x.vid===v.id),o=j?.order,r=results.get(v.id);
    const active=E.isAuto(v),next=active&&a.backhaul&&v.nextLoad?.exp>s.t&&s.market.orders.some(x=>x.id===v.nextLoad.oid)?v.nextLoad:null;
    return `<div style="background:#1b3853;padding:14px;border-radius:10px">
    <div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(v.plate)}</b><small style="color:#9ce7de">${!active?'Mimo automatiky':j?.backhaul?'Spätná jazda':j?'Na ceste':v.status!=='idle'?'Nedostupný':a.backhaul&&v.returnTrip?'Hľadá návrat':'Voľný'}</small></div>
    <div style="margin:10px 0">${o?cn(o.from)+' → '+cn(o.to):v.city?cn(v.city):'Presun'}</div>
    ${next?`<div style="border-left:3px solid #53dcc4;padding-left:9px;margin-bottom:12px">Ďalej · ${cn(next.from)} → ${cn(next.to)}<br><small>${kmf(next.empty)} naprázdno · odhad ${eur(next.profit)}</small></div>`:''}
    <small>30 dní · ${r.orders+r.moves?eur(r.profit)+' · '+kmf(r.empty)+' naprázdno':'bez ukončených jázd'}</small>
    <div style="margin-top:10px"><label><input type="checkbox" data-production="${v.id}" ${a.productionIds?.includes(v.id)?'checked':''}> Vyhradiť pre výrobu</label></div></div>`;
  }).join('')||'Zatiaľ nemáte ťahač.'}</div></div>`;
}
function autoCard() {
  const s = S(), a = s.auto || {}, on = !!a.on;
  const cnt = s.vehicles.filter(v => E.isAuto(v)).length;
  return `<section class="card auto ${on ? 'on' : ''}" style="margin-bottom:16px"><div class="bd"><div class="auto-row"><div class="grow"><b>Autodispečer ${on ? badge('Zapnutý', 'ok') : badge('Vypnutý')}</b><span>Autodispečer vysiela iba autá s dostupným stálym vodičom. Porovnáva možné dvojice vozidlo – náklad podľa stratégie, s rezervou na dodanie. ${on ? `Riadi ${cnt} z ${s.vehicles.length} vozidiel.` : ''} <span style="font-weight:700">Dispečeri: ${E.officeN('dispecer')}</span> – každý zvládne 5 vozidiel (kapacita ${E.autoCap()}).${E.autoCap() === 0 ? ' <span class="bad">Bez dispečera autodispečer nepracuje – prijmite ho v Zamestnanci → Nábor.</span>' : on && s.vehicles.length > E.autoCap() ? ` Ostatné vozidlá dispečujete ručne – ktoré riadi autodispečer, prepnete tlačidlom Auto / Ručne pri vozidle. Auto bez práce v zahraničí hľadá ďalej a po 4 h sa samo vráti domov.` : ''} Vozidlá so zmluvou berú len prepravy, po ktorých stihnú pravidelnú nakládku.</span></div><button class="btn ${on ? '' : 'pri'}" data-a="auto-toggle">${on ? 'Vypnúť' : 'Zapnúť'}</button></div>
   <div class="auto-set"><label>Stratégia <select id="au-strategy"><option value="profit" ${a.strategy!=='utilization'?'selected':''}>Zisk za hodinu</option><option value="utilization" ${a.strategy==='utilization'?'selected':''}>Menej prázdnych km</option></select></label><label>Min. zisk <select id="au-min">${[0, 50, 80, 150, 250, 400].map(x => `<option value="${x}" ${a.minProfit === x ? 'selected' : ''}>${eur(x)}</option>`).join('')}</select></label>
   <label>Max. prázdna jazda <select id="au-empty">${[50, 100, 150, 250, 400].map(x => `<option value="${x}" ${a.maxEmpty === x ? 'selected' : ''}>${x} km</option>`).join('')}</select></label>
   <label class="chk"><input type="checkbox" id="au-maint" ${a.maint !== false ? 'checked' : ''}> Automatická údržba (servis, STK, pneumatiky)</label>
   <label class="chk"><input type="checkbox" id="au-intl" ${a.intl ? 'checked' : ''} ${s.company.euLicense ? '' : 'disabled'}> Aj medzinárodné${s.company.euLicense ? '' : ' (treba licenciu)'}</label></div>
   <div class="auto-set">
     <label class="chk"><input type="checkbox" id="au-factory" ${a.factorySales?'checked':''}> Predaj z vlastných závodov ťahačmi</label>
     <label>Od zaplnenia skladu <select id="au-threshold">${[50,75,90,95,100].map(n=>`<option value="${n}" ${(a.factoryThreshold??100)===n?'selected':''}>${n} %</option>`).join('')}</select></label>
     ${E.FACTORY_MARKETS.map(cc=>`<label class="chk"><input type="checkbox" data-factory-market="${cc}" ${(a.factoryMarkets??E.FACTORY_MARKETS).includes(cc)?'checked':''}> ${cc}</label>`).join('')}
   </div>
   <p class="hint">Každých 30 minút majú voľné ťahače prednosť pred priamym predajom lomu. Platí minimálny zisk a limit prázdnej jazdy. Výrobky s vlastným pravidlom expedície sa riadia týmto pravidlom.</p>
   ${on&&a.factorySales?`<span class="sub">${esc(a.factoryStatus||'Čaká na kontrolu skladov.')}</span>${a.factoryLast?`<span class="sub">Posledná jazda · ${esc(a.factoryLast)}</span>`:''}`:''}
   ${routePanel(s,a)}</div></section>`;
}
function dispatchBoard(idle){
  const s=S(),selected=idle.find(v=>v.id===filters.dispatchVid)||idle[0],ad=selected?E.dispatchAdvice(selected.id):null;
  const u=E.dispatchUtilization(filters.dispatchDays===7?7:30),total=u.total,share=r=>r.share==null?'–':nf0.format(r.share*100)+' %';
  const labels={vehicle:'Výbava alebo stav',driver:'Vodič',reserved:'Rezervácia',intl:'Medzinárodná doprava',time:'Termín',home:'Návrat na servis',empty:'Prázdne km',profit:'Minimálny zisk',expired:'Platnosť',special:'Špeciálna preprava'};
  const home=selected&&E.homeReturnStatus(selected);
  return `<div class="bd dispatch-board">
    <div class="dispatch-head"><div><h3>Odporúčané vyťaženie vozidla</h3><span class="hint">Aktuálne ponuky podľa nastavenej stratégie a limitov. Odporúčanie nie je rezervácia.</span></div>
    ${idle.length?`<label class="stack"><span>Voľné vozidlo</span><select id="dispatch-vehicle">${idle.map(v=>`<option value="${v.id}" ${v.id===selected.id?'selected':''}>${esc(v.plate)} · ${cn(v.city)}</option>`).join('')}</select></label>`:''}</div>
    ${home?`<div class="note">${home.atHQ?'Vozidlo je na centrále':'Návrat na servis do '+cn(home.plan.serviceCity)} · ${E.fmtT(home.plan.start)}${!home.atHQ&&home.latest!=null?' · najneskorší odchod ~ '+E.fmtT(home.latest):''}</div>`:''}
    ${ad?`<p class="hint">${ad.eligible} z ${ad.total} bežných ponúk vyhovuje. ${ad.eligible>5?'Zobrazených 5 najlepších.':''}</p>
    <div class="dispatch-options">${ad.candidates.map(c=>{const o=s.market.orders.find(o=>o.id===c.oid);if(!o)return '';return `<article class="dispatch-option"><div class="row sp"><b>${esc(o.title)}</b>${c.returning?badge('Smer servis','ok'):''}</div><span class="sub">${cn(o.from)} → ${cn(o.to)} · ${esc(o.client)}</span><div class="dispatch-metrics"><div><span>Zisk</span><b class="${c.est.profit<0?'bad':'ok'}">${eur(c.est.profit)}</b></div><div><span>Zisk/h</span><b>${eur(c.est.profit/Math.max(1,c.est.time/60))}</b></div><div><span>Prázdne</span><b>${kmf(c.est.empty)}</b></div><div><span>S nákladom</span><b>${nf0.format(c.share*100)} %</b></div></div><div class="dispatch-share" title="Podiel kilometrov s nákladom"><i style="width:${Math.round(c.share*100)}%"></i></div><span class="hint">Vodič: ${esc(E.P(c.did)?.n||'–')} · odhad ${dur(c.est.time)} · platí do ${E.fmtT(o.exp)}</span>${c.saved>0?`<span class="hint ok">Odhad ušetreného prázdneho návratu: ${kmf(c.saved)}</span>`:''}<button class="btn pri" data-a="dispatch-order" data-id="${o.id}" data-vid="${c.vid}" data-did="${c.did}">Skontrolovať a vypraviť</button></article>`;}).join('')||'<div class="empty">Momentálne žiadna vhodná ponuka. Počkajte na nové náklady alebo upravte limity.</div>'}</div>
    ${Object.keys(ad.rejected).length?`<details class="dispatch-reject"><summary>Prečo ostatné ponuky nevyhoveli</summary>${Object.entries(ad.rejected).sort((a,b)=>b[1].n-a[1].n).map(([k,r])=>`<div><b>${esc(labels[k]||k)} · ${r.n}</b><span class="hint">Príklad: ${esc(r.reason)}</span></div>`).join('')}</details>`:''}`:'<div class="empty">Žiadne voľné vozidlo na burze.</div>'}
    <div class="dispatch-head dispatch-history"><div><h3>Skutočné vyťaženie flotily</h3><span class="hint">Dokončené cestné zákazky a samostatné presuny súčasných vozidiel. Stavby, vlaky a neúplná história sa nezapočítavajú.</span></div><label class="stack"><span>Obdobie</span><select id="dispatch-days"><option value="7" ${u.days===7?'selected':''}>7 herných dní</option><option value="30" ${u.days===30?'selected':''}>30 herných dní</option></select></label></div>
    <div class="sum"><div><span>S nákladom</span><b>${kmf(total.loaded)}</b></div><div><span>Prázdne</span><b>${kmf(total.empty)}</b></div><div><span>Vyťaženie km</span><b>${share(total)}</b></div><div><span>Zákazky / presuny</span><b>${total.orders} / ${total.moves}</b></div><div><span>Výsledok</span><b class="${total.profit<0?'bad':'ok'}">${total.orders+total.moves?eur(total.profit):'–'}</b></div></div>
    ${total.share!=null?`<div class="dispatch-share" title="Podiel kilometrov s nákladom"><i style="width:${Math.round(total.share*100)}%"></i></div>`:'<p class="hint">Zatiaľ bez úplných nameraných jázd v období.</p>'}
    ${total.partial||u.limited?`<p class="hint">${total.partial?`Vynechané neúplné jazdy: ${total.partial}. `:''}${u.limited?'História obmedzená poslednými 1 000 záznamami.':''}</p>`:''}
    ${table([{h:'Vozidlo',k:'veh'},{h:'Jazdy / presuny',k:'jobs',num:true},{h:'Naložené km',k:'load',num:true},{h:'Prázdne km',k:'empty',num:true},{h:'Vyťaženie',k:'share',num:true},{h:'Výsledok',k:'profit',num:true}],u.rows.map(r=>({veh:plateH(E.V(r.vid).plate),jobs:r.orders+' / '+r.moves,load:kmf(r.loaded),empty:kmf(r.empty),share:share(r),profit:r.orders+r.moves?eur(r.profit):'–'})),{empty:'Flotila je prázdna.'})}
    </div>`;
}
function vDispecing() {
  const s = S(), t = tabs.dispecing;
  const idle = s.vehicles.filter(v => v.status === 'idle'&&!E.logisticsVehicle(v)&&!E.serviceFleet(v));
  const jobs=s.jobs.filter(j=>!E.workshopJourney(j));
  const tb = [['jazdy', 'Aktívne jazdy', jobs.length], ['volne', 'Voľné vozidlá', idle.length], ['vytazenie', 'Vyťaženie', idle.length], ['dodavky', 'Dodávky majetku', s.deliveries.length]];
  let body;
  if (t === 'jazdy') {
    const cols = JOB_COLS.concat([{ h: '', k: 'a', act: true }]);
    body = table(cols, jobs.map(j => {
      if (!j.vid) { const m = E.MA(j.mid), p = E.P(j.did); return { veh: esc(E.assetName(m)), drv: p ? esc(p.n) : '–', what: `Presun stroja po ceste<span class="sub">→ ${cn(j.dest)}</span>`, st: badge(E.jobLabel(j), 'pri'), prog: bar(E.jobProgress(j) * 100), eta: E.fmtT(E.jobEta(j)), due: '–' }; }
      const r = jobRow(j); r.a = `<button class="btn sm" data-a="mapfocus" data-id="${j.vid}">Na mape</button>`; return r;
    }), { empty: 'Žiadne aktívne jazdy.' });
  } else if (t === 'volne') {
    body = table([{ h: 'Vozidlo', k: 'veh' }, { h: 'Typ', k: 'typ' }, { h: 'Výbava', k: 'eq' }, { h: 'Poloha', k: 'loc' }, { h: 'Vodič', k: 'drv' }, { h: 'Stav', k: 'st' }, { h: '', k: 'a', act: true }],
      idle.map(v => { const e = E.equipOf(v), p = E.P(v.drv), iss = E.vehicleIssue(v); return { veh: plateH(v.plate), typ: `${esc(E.assetName(v))}<span class="sub">${D.CATS[v.cat].s}</span>`, eq: e.eq.length ? `${e.eq.filter(x => D.EQUIP[x]).map(x => D.EQUIP[x].split(' (')[0]).join(', ')}<span class="sub">do ${tf(e.pay)}</span>` : '<span class="warn">bez návesu</span>', loc: cn(v.city), drv: p ? esc(p.n) + (p.busy ? ' <span class="warn">(obsadený)</span>' : '') : '<span class="warn">nepridelený</span>', st: (iss ? badge(iss, 'bad') : badge('Pripravené', 'ok')) + (s.auto && s.auto.on ? ` <button class="btn sm ${E.isAuto(v) ? 'pri' : ''}" data-a="autoveh" data-id="${v.id}" title="Prepnúť riadenie autodispečerom">${E.isAuto(v) ? '✓ Auto' : 'Ručne → Auto'}</button>` : ''), a: `<button class="btn sm" data-a="relocate" data-id="${v.id}">Presunúť</button> <a class="btn sm pri" href="#zakazky">Zákazka</a>` }; }), { empty: 'Všetky vozidlá sú nasadené.' });
  } else if(t==='vytazenie'){body=dispatchBoard(idle);
  } else {
    body = table([{ h: 'Majetok', k: 'a' }, { h: 'Odkiaľ', k: 'f' }, { h: 'Kam', k: 't' }, { h: 'Spôsob', k: 'x' }, { h: 'Príchod', k: 'e' }],
      s.deliveries.map(d => { const a = d.kind === 'machine' ? E.MA(d.aid) : d.kind === 'trailer' ? E.T(d.aid) : E.V(d.aid); return { a: a ? esc(E.assetName(a)) : '–', f: cn(d.from), t: cn(d.to), x: esc(d.txt), e: E.fmtT(d.eta) }; }), { empty: 'Žiadne prebiehajúce dodávky.' });
  }
  return `<div class="vh"><div><h1>Dispečing</h1><p>Jazdy, voľná kapacita a dodávky nového majetku.</p></div><a class="btn pri" href="#kalendar">Kalendár</a></div>
  <div class="dispatch-mobile-summary"><div class="command-stats"><a href="#dispecing" data-a="tab" data-g="dispecing" data-v="jazdy"><b>${jobs.length}</b><span>Aktívne jazdy</span></a><a href="#dispecing" data-a="tab" data-g="dispecing" data-v="volne"><b>${idle.length}</b><span>Voľné vozidlá</span></a><a href="#dispecing" data-a="tab" data-g="dispecing" data-v="dodavky"><b>${s.deliveries.length}</b><span>Dodávky</span></a></div><div class="quick-modules">${quickModule('zakazky','Zákazky','Nové ponuky')}${quickModule('mapa','Živá mapa','Poloha jednotiek')}</div></div>
  <div class="dispatch-layout"><div class="dispatch-auto">${autoCard()}</div><section class="card dispatch-main">${sectionTabs('dispecing',tb,t)}${body}</section></div>`;
}
const logTypeName = c => D.LOGISTICS_TYPES[c.type]?.n || c.title;
function logRates(c){
  return c.billing==='hourly'?eur(c.hourly)+'/h':c.billing==='km'?nf2.format(c.kmRate)+' €/km + '+eur(c.opRate)+'/úkon':eur(c.cycleRate)+'/okruh';
}
function logRoute(c){
  return c.stops.map(x=>cn(x.node)).join(' → ');
}
function logOfferCard(c,tender=false){
  const fit=S().vehicles.filter(v=>!E.logisticsFit(c,v)).length;
  return {n:'<b>'+esc(c.client)+'</b><span class="sub">'+esc(logTypeName(c))+' · '+esc(c.commodity||'')+' · '+esc(c.hubName)+'</span>',
    r:'<b>'+kmf(c.km)+'</b><span class="sub">'+(c.stops.length-2)+' cieľov · '+Math.ceil(c.time/60*10)/10+' h/okruh</span>',
    f:esc(D.CATS[c.cls].s)+' × '+c.lanes+'<span class="sub">'+esc(E.LOG_SHIFT_N[c.shift])+' · '+c.months+' mes. · '+(c.days.length===7?'Po – Ne':c.days.length===6?'Po – So':'Po – Pi')+'</span>',
    p:'<b>'+esc(logRates(c))+'</b><span class="sub">min. '+eur(c.minDaily)+'/deň/vozidlo</span>',
    a:(tender?'<span class="sub">Do '+E.fmtDate(c.deadline)+' · spoľahlivosť '+c.minRep+' %</span>':'')+'<span class="sub">'+fit+'/'+c.lanes+' vhodných vozidiel</span><button class="btn sm '+(fit>=c.lanes?'pri':'')+'" data-a="'+(tender?'rfq':'c-accept')+'" data-id="'+c.id+'">'+(tender?(c.myBid?'Zmeniť ponuku':'Ponúknuť'):'Detail a podpis')+'</button>'};
}
const logCols=[{h:'Zákazník a služba',k:'n'},{h:'Okruh',k:'r'},{h:'Kapacita a zmeny',k:'f'},{h:'Odmena',k:'p',num:true},{h:'',k:'a',act:true}];
function logContractPanel(){
  const s=S(),active=(s.contracts||[]).filter(c=>c.dedicated&&['active','closing'].includes(c.status)),past=(s.contracts||[]).filter(c=>c.dedicated&&!['active','closing'].includes(c.status)).slice(-20).reverse();
  let offers=(s.market.contracts||[]).filter(c=>c.dedicated);
  if(filters.logType)offers=offers.filter(c=>c.type===filters.logType);
  if(filters.logFit)offers=offers.filter(c=>s.vehicles.filter(v=>!E.logisticsFit(c,v)).length>=c.lanes);
  if(filters.logQ){const q=filters.logQ.toLowerCase();offers=offers.filter(c=>(c.client+' '+c.hubName+' '+logTypeName(c)+' '+logRoute(c)).toLowerCase().includes(q));}
  const cards=active.map(c=>{
    const v=E.logisticsView(c),net=c.revenue-c.cost;
    return '<article class="log-card"><div class="row sp"><div><h3>'+esc(c.client)+'</h3><span class="sub">'+esc(logTypeName(c))+' · '+esc(c.commodity||'')+(s.t<c.start?' · začiatok '+E.fmtT(c.start):'')+' · do '+E.fmtDate(c.until)+'</span></div>'+badge(c.status==='closing'?'Ukončuje sa':s.t<c.start?'Príprava flotily':'Aktívna',c.status==='closing'||s.t<c.start?'warn':'ok')+'</div>'+
    '<div class="log-metrics"><div><span>Okruhy / vykládky</span><b>'+c.runs+' / '+c.stopsDone+'</b></div><div><span>Vratné obaly</span><b>'+tf(c.returns)+'</b></div><div><span>Výnos / výsledok</span><b>'+eur(c.revenue)+' / <span class="'+(net<0?'bad':'ok')+'">'+eur(net)+'</span></b></div><div><span>Čaká na fakturáciu</span><b>'+eur(v.pending)+'</b></div></div>'+
    '<p class="hint">'+esc(logRates(c))+' · garantované minimum '+eur(c.minDaily)+'/deň za dostupné vozidlo · '+esc(v.shift)+' · fakturácia každých 7 dní, splatnosť 30 dní · slabé dni '+c.missed+'</p>'+
    (c.procurement?.length?'<div class="log-procure-note"><b>Obstaranie kapacity</b><span class="sub">'+c.procurement.reduce((n,x)=>n+x.assets.length,0)+' ks techniky · '+c.procurement.reduce((n,x)=>n+x.hires.length,0)+' nových vodičov · uhradené '+eur(c.procurement.reduce((n,x)=>n+x.upfront,0))+' · leasing a mzdy vo Financiách</span></div>':'')+
    c.slots.map((slot,i)=>{const original=E.V(slot.vid),replacement=slot.replacement,spare=E.V(replacement?.vid),a=spare||original,job=a?.job&&E.J(a.job),p=v.shiftIndex>=0&&E.P(slot.drivers[v.shiftIndex]);return '<div class="log-slot"><div><b>'+(a?plateH(a.plate):'Chýba vozidlo')+'</b><span class="sub">'+(job?esc(E.jobLabel(job)):a?esc(E.statusText(a)):'–')+' · '+(a?.city?cn(a.city):'na trase')+'</span><span class="sub">'+slot.drivers.map(id=>esc(E.P(id)?.n||'Chýba vodič')).join(' / ')+(p?' · aktuálne '+esc(p.n):'')+'</span>'+(replacement?'<span class="sub warn">'+(spare?'Náhradné vozidlo · pôvodné '+esc(original?.plate||'')+' · '+esc(original?E.statusText(original):'–'): 'Dispečer žiada náhradné vozidlo – čaká na voľnú kompatibilnú techniku')+'</span>':'')+'</div><div><b>'+slot.runs+' okruhov</b>'+(job?.order?.dedicated?'<span class="sub">Na korbe '+tf(job.onboard)+'</span>':'')+'</div>'+(c.status==='active'&&!spare?'<button class="btn sm" data-a="log-replace" data-id="'+c.id+'" data-i="'+i+'">Výmena</button>':'')+'</div>';}).join('')+
    '<div class="row sp"><button class="btn sm" data-a="log-detail" data-id="'+c.id+'">Podmienky a trasa</button>'+(c.status==='active'?'<button class="btn sm danger" data-a="c-cancel" data-id="'+c.id+'">Vypovedať</button>':'')+'</div></article>';
  }).join('');
  return '<div class="bd log-board"><div class="row sp"><h3>Zmluvná flotila</h3><span class="hint">Modelové zmluvy a prevádzky skutočných značiek</span></div>'+
    '<p class="hint">Objednávateľ plánuje okruhy počas celej pracovnej zmeny. Vozidlá a vodiči sú vyhradení, mimo zmluvy pracujú iba pri riadenom návrate na servis. Odmena za dostupnosť dopĺňa slabší dopyt do pomernej dennej garancie.</p>'+
    (cards||'<div class="empty">Zatiaľ nemáte vyhradenú zmluvnú flotilu.</div>')+
    '<h3>Nové rámcové kontrakty</h3><div class="toolbar log-toolbar"><input type="search" id="log-q" placeholder="Hľadať zákazníka alebo miesto" value="'+esc(filters.logQ||'')+'"><select id="log-type" aria-label="Typ kontraktu"><option value="">Všetky služby</option>'+Object.entries(D.LOGISTICS_TYPES).map(([k,x])=>'<option value="'+k+'" '+(filters.logType===k?'selected':'')+'>'+esc(x.n)+'</option>').join('')+'</select><label class="cargo-ready"><input type="checkbox" id="log-fit" '+(filters.logFit?'checked':'')+'> Vhodná technika</label></div>'+
    table(logCols,offers.map(c=>logOfferCard(c)),{empty:'Nie je dostupný kontrakt zodpovedajúci filtru.'})+
    (past.length?'<h3>Ukončené kontrakty</h3>'+table([{h:'Klient',k:'n'},{h:'Okruhy',k:'r'},{h:'Výnosy',k:'p',num:true},{h:'Výsledok',k:'net',num:true},{h:'Stav',k:'st'}],past.map(c=>({n:esc(c.client)+'<span class="sub">'+esc(c.title)+'</span>',r:c.runs,p:eur(c.revenue),net:eur(c.revenue-c.cost),st:badge(c.status==='done'?'Skončená':'Vypovedaná')}))):'')+'</div>';
}
function logRfqPanel(rq){
  return '<div class="bd log-board"><h3>Výberové konania – zmluvná kapacita</h3><p class="hint">Ponúka sa garantovaná denná sadzba za jedno vozidlo. Ostatné sadzby sa upravia v rovnakom pomere. Zadané kapacity sa znovu overia pri uzávierke, až výhra ich vyhradí pre klienta.</p>'+table(logCols,rq.filter(c=>c.dedicated).map(c=>logOfferCard(c,true)),{empty:'Momentálne nie sú otvorené nové výberové konania.'})+'</div>';
}
function logDetailBody(c){
  return '<p class="hint">'+esc(c.commodity||'')+'</p><div class="sum"><div><span>Výbava a tonáž</span><b>'+esc(D.CATS[c.cls].s)+' · '+tf(c.w)+'</b></div><div><span>Okruh a trvanie</span><b>'+kmf(c.km)+' · ~'+Math.ceil(c.time/60*10)/10+' h</b></div><div><span>Pracovné zmeny</span><b>'+esc(E.LOG_SHIFT_N[c.shift])+'</b><small>'+c.days.map(x=>['Ne','Po','Ut','St','Št','Pi','So'][x]).join(', ')+'</small></div><div><span>Trvanie kontraktu</span><b>'+c.months+' mes.</b></div></div>'+
  '<div class="log-metrics"><div><span>Odmena</span><b>'+esc(logRates(c))+'</b></div><div><span>Minimálna odmena pri plnej dostupnosti</span><b>'+eur(c.minDaily)+'/deň/vozidlo</b></div><div><span>Fakturácia</span><b>Týždenne · 30 dní</b></div></div>'+
  '<h3 style="margin-top:14px">Logistický okruh</h3><div class="log-route">'+c.stops.map((x,i)=>'<div><b>'+i+'. '+esc(cn(x.node))+'</b><span class="sub">'+(x.drop?'Vyložiť '+tf(x.drop):'')+(x.drop&&x.pick?' · ':'')+(x.pick?'Naložiť '+tf(x.pick)+(i?' vratných obalov':' tovaru'):'')+(!x.drop&&!x.pick?'Kontrola / návrat':'')+' · '+x.minutes+' min</span></div>').join('')+'</div>';
}
function logModal(c,mode='sign',index=null){
  const s=S(),old=mode==='replace'?c.slots[index]:null,read=mode==='detail',tender=mode==='bid',count=old?1:c.lanes;
  const options=read?[]:E.logisticsLeaseOptions(c),hire=E.logisticsHireQuote(c);
  const st={price:c.myBid||Math.round(c.base*.95),allocation:old?[{vid:old.vid,drivers:old.drivers.slice()}]:tender&&c.allocation?c.allocation.map(a=>({vid:a.vid,lease:a.lease||null,drivers:a.drivers.slice()})):[]};
  const allocVehicle=a=>a.lease?{id:null,cat:c.cls}:E.V(a.vid);
  const suggest=(a,other)=>{
    const v=allocVehicle(a),seen=new Set(other),ids=[];
    for(let i=0;i<c.shifts;i++){
      const p=[E.P(v?.drv),...s.staff].find(p=>p&&!seen.has(p.id)&&!E.logisticsDriverFit(c,v,p,old));
      if(p){ids.push(p.id);seen.add(p.id);}else ids.push(null);
    }
    return ids;
  };
  if(!read&&!st.allocation.length){
    const used=new Set();
    for(let i=0;i<count;i++){
      const v=s.vehicles.find(v=>!used.has(v.id)&&!E.logisticsFit(c,v,old));
      if(v)used.add(v.id);const a={vid:v?.id||null,lease:null};a.drivers=suggest(a,st.allocation.flatMap(x=>x.drivers));st.allocation.push(a);
    }
  }
  const quoteBody=()=>{
    const q=E.logisticsPlan(c,st.allocation,old);
    if(q.upfront==null)return '<div class="log-procure-note"><span class="hint">'+esc(q.error)+'</span></div>';
    const guarantee=(tender?st.price:c.minDaily)*count*c.days.length*30/7;
    return '<div class="log-procure-note"><h3>Rozpočet obstarania</h3><div class="log-metrics"><div><span>Akontácie (20 %)</span><b>'+eur(q.down)+'</b></div><div><span>Jednorazový nábor</span><b>'+eur(q.fees)+'</b></div><div><span>Potrebná hotovosť / zostatok</span><b class="'+(q.error?'bad':'ok')+'">'+eur(q.upfront)+' / '+eur(s.money-q.upfront)+'</b></div><div><span>Leasing mesačne / 48 mes.</span><b>'+eur(q.monthly)+'</b></div><div><span>Nové mzdy mesačne</span><b>'+eur(q.salary)+'</b></div><div><span>Nové fixné výdavky mesačne</span><b>'+eur(q.monthly+q.salary)+'</b></div><div><span>Orientačná mesačná garancia</span><b>'+eur(guarantee)+'</b></div><div><span>Dodanie do centrály</span><b>'+(q.minutes?Math.ceil(q.minutes/60)+' h':'Bez čakania na dodávku')+'</b></div></div><p class="hint">Garancia iba pri plnej dostupnosti; bez paliva, mýta, poistenia, servisu a existujúcich nákladov. Leasing a pracovné pomery pokračujú aj po skončení zmluvy. '+(tender?'Záväzky vzniknú až pri výhre, po novej kontrole hotovosti.':old?'Výmena môže spôsobiť prestoj do dodania.':'Doba kontraktu začína po dodaní celej objednanej flotily.')+'</p>'+(q.error?'<p class="bad">'+esc(q.error)+'</p>':'')+'</div>';
  };
  openModal({wide:true,title:esc(c.client),sub:esc(logTypeName(c))+' · '+esc(c.commodity||'')+' · '+esc(c.hubName),
    body:()=>logDetailBody(c)+(read?'':'<h3 style="margin-top:14px">'+(old?'Výmena kapacity':'Priradenie zmluvnej flotily')+'</h3>'+
      (tender?'<label class="f" for="log-bid">Garantovaná denná sadzba za vozidlo (€)</label><input id="log-bid" type="number" min="'+Math.ceil(c.base*.6)+'" max="'+Math.floor(c.base*1.6)+'" step="1" value="'+st.price+'"><p class="hint">Konkurencia porovnáva denný paušál a spoľahlivosť. Pri výhre sa uzamknú všetky platné kapacity.</p>':'')+
      '<div class="log-procure-note"><div class="row sp"><b>Obstaranie techniky a vodičov</b><button class="btn sm" data-a="log-fill">Doplniť chýbajúce zdroje</button></div><p class="hint">Použite vlastnú flotilu alebo vyberte vhodné nové vozidlá na leasing. K dispozícii je aj platený nábor vodiča s potrebnou skupinou VP.</p></div>'+
      st.allocation.map((a,i)=>{
        const vv=allocVehicle(a),usedV=st.allocation.filter((_,k)=>k!==i).map(x=>x.vid),q=options.find(x=>x.key===a.lease);
        let html='<div class="log-allocate"><label class="f" for="log-v-'+i+'">Vozidlo '+(old?index+1:i+1)+'</label><select id="log-v-'+i+'" data-log-v="'+i+'"><option value="">Vybrať vozidlo</option><optgroup label="Vlastná flotila">'+s.vehicles.filter(v=>v.cat===c.cls||v.id===a.vid).map(v=>{
          const err=usedV.includes(v.id)?'Už vybrané':E.logisticsFit(c,v,old);
          return '<option value="'+v.id+'" '+(v.id===a.vid&&!a.lease?'selected':'')+' '+(err&&v.id!==a.vid?'disabled':'')+'>'+esc(v.plate+' · '+E.assetName(v)+(err?' ('+err+')':''))+'</option>';
        }).join('')+'</optgroup><optgroup label="Nová technika na leasing">'+options.map(x=>'<option value="lease:'+esc(x.key)+'" '+(a.lease===x.key?'selected':'')+'>'+esc(x.label+' · akontácia '+eur(x.down))+'</option>').join('')+'</optgroup></select>';
        if(q)html+='<div class="log-procure-item"><b>'+esc(q.label)+'</b><span class="sub">'+esc(q.items.map(x=>x.name).join(' + '))+' · '+eur(q.down)+' akontácia · '+eur(q.monthly)+'/mes. · dodanie '+Math.ceil(q.minutes/60)+' h</span></div>';
        for(let j=0;j<c.shifts;j++){
          const [a0,b0]=E.LOG_SHIFT[c.shift][j],already=st.allocation.flatMap((x,k)=>x.drivers.filter((_,m)=>k!==i||m!==j));
          html+='<label class="f" for="log-d-'+i+'-'+j+'">Vodič '+(j+1)+' · '+Math.floor(a0/60)+':00 – '+Math.floor(b0/60)+':00</label><select id="log-d-'+i+'-'+j+'" data-log-d="'+i+':'+j+'"><option value="">Vybrať vodiča</option>'+s.staff.filter(p=>vv&&E.hasLic(p,D.CATS[vv.cat].lic)||p.id===a.drivers[j]).map(p=>{
            const err=already.includes(p.id)?'Už vybraný':E.logisticsDriverFit(c,vv,p,old);
            return '<option value="'+p.id+'" '+(a.drivers[j]===p.id?'selected':'')+' '+(err&&p.id!==a.drivers[j]?'disabled':'')+'>'+esc(p.n+(err?' ('+err+')':''))+'</option>';
          }).join('')+(hire.salary?'<option value="hire" '+(a.drivers[j]==='hire'?'selected':'')+'>Najať vodiča '+hire.lic+' · '+eur(hire.fee)+' + '+eur(hire.salary)+'/mes.</option>':'')+'</select>';
        }
        return html+'</div>';
      }).join('')+quoteBody()+'<p class="hint">Každá zmena potrebuje vlastného vodiča. Objednaná technika a prijatí ľudia patria firme a sú vyhradení zmluve.</p>'),
    foot:()=>'<button class="btn" data-a="mclose">'+(read?'Zavrieť':'Späť')+'</button>'+(read?'':'<button class="btn pri" data-a="log-confirm">'+(tender?'Podať ponuku':old?'Uložiť výmenu':'Podpísať kontrakt')+'</button>'),
    change(t){if(t.id==='log-bid'){st.price=+t.value||0;drawModal();return;}
      if(t.dataset.logV!=null){const i=+t.dataset.logV,a=st.allocation[i];a.lease=t.value.startsWith('lease:')?t.value.slice(6):null;a.vid=a.lease?null:+t.value||null;a.drivers=suggest(a,st.allocation.filter((_,k)=>k!==i).flatMap(x=>x.drivers));drawModal();}
      if(t.dataset.logD){const [i,j]=t.dataset.logD.split(':').map(Number);st.allocation[i].drivers[j]=t.value==='hire'?'hire':+t.value||null;drawModal();}
    },
    act(a){if(a==='log-fill'){
      for(let i=0;i<st.allocation.length;i++){
        const row=st.allocation[i],other=st.allocation.filter((_,k)=>k!==i);
        if(!row.vid&&!row.lease){const v=s.vehicles.find(v=>!other.some(x=>x.vid===v.id)&&!E.logisticsFit(c,v,old));if(v)row.vid=v.id;else if(options.length)row.lease=options[0].key;}
        const proposed=suggest(row,other.flatMap(x=>x.drivers).concat(row.drivers)).filter(Boolean);
        row.drivers=row.drivers.map(id=>id||proposed.shift()||'hire');
      }
      drawModal();return;
    }if(a==='log-confirm')modalAct(()=>tender?E.rfqBid(c.id,st.price,st.allocation):old?E.replaceLogistics(c.id,index,st.allocation[0]):E.acceptContract(c.id,st.allocation));}
  });
}

function machineHirePanel(){
  const rows=S().machines.filter(m=>m.hire).map(m=>({n:`<b>${esc(E.assetName(m))}</b><span class="sub">${esc(m.hire.providerName)} · ${m.hire.withOperator?'so strojníkom':'bez strojníka'}</span>`,l:m.city?cn(m.city):'V dodaní',u:E.fmtT(m.hire.until)+(m.hire.until<=S().t?' '+badge('Po termíne','warn'):''),c:eur(m.hire.paid),a:`<button class="btn sm" data-a="machdet" data-id="${m.id}">Detail / predĺžiť</button>`}));
  return `<div class="bd"><div class="row wrap sp"><div><h2>Externé požičovne</h2><p class="hint">Prenájom od 4 hodín do 30 dní, dovoz a vyzdvihnutie v cene. Stroj môže pracovať na vašich stavbách.</p></div><button class="btn pri" data-a="hire-machine" ${E.unlocked('prenajom')?'':'disabled'}>Prenajať stroj</button></div></div>${table([{h:'Stroj',k:'n'},{h:'Poloha',k:'l'},{h:'Zaplatené do',k:'u'},{h:'Úhrady',k:'c',num:true},{h:'',k:'a',act:true}],rows,{empty:'Žiadne prevzaté stroje.'})}${(S().machineHireHistory||[]).length?'<div class="bd"><h3>Posledné vrátené stroje</h3>'+S().machineHireHistory.slice(0,5).map(r=>'<div class="row wrap sp"><span>'+esc(D.MI[r.model]?.brand+' '+D.MI[r.model]?.model)+' · '+esc(r.provider)+'</span><span>'+eur(r.paid)+' · '+E.fmtT(r.returned)+'</span></div>').join('')+'</div>':''}`;
}
function machineHireModal(modelId=null,city=null,need=null,attachment=null){
  const catalog=D.MODELS.filter(m=>m.cat==='machine'&&(!need||(Array.isArray(need)?need.includes(m.cls):D.MACHINE_FIT[need]?.includes(m.cls)))&&(!attachment||D.MACHINE_ATTACHMENTS[attachment]?.classes.includes(m.cls)));
  const st={model:catalog.find(m=>m.id===modelId)?.id||catalog[0]?.id,provider:'east',city:city||S().company.hq,hours:168,operator:false,attachment:attachment||'bucket'};
  const select=(id,label,rows,value)=>`<label>${label}<select id="${id}">${calOptions(rows,value,'')}</select></label>`;
  openModal({wide:true,title:'Prenájom stavebného stroja',body:()=>{
    const m=D.MI[st.model],q=E.machineInvestment(st.model,st.provider,st.city,st.hours,st.operator,st.attachment);
    const attachments=[['bucket','Štandardná výbava'],...Object.entries(D.MACHINE_ATTACHMENTS).filter(([k,a])=>k!=='bucket'&&a.classes.includes(m?.cls)).map(([k,a])=>[k,a.n])];
    let h=`<div class="cal-form">${select('hr-model','Stroj',catalog.map(m=>[m.id,D.MCLS_N[m.cls]+' · '+m.brand+' '+m.model]),st.model)}${select('hr-provider','Požičovňa',E.MACHINE_HIRE_PROVIDERS.map(p=>[p.id,p.n+' · '+cn(p.city)]),st.provider)}${select('hr-city','Miesto dodania',E.CITY_IDS.map(c=>[c,cn(c)]),st.city)}${select('hr-term','Doba prenájmu',Object.entries(E.MACHINE_HIRE_TERMS),st.hours)}${select('hr-op','Strojník',[['no','Vlastný strojník'],['yes','Externý strojník v cene']],st.operator?'yes':'no')}${select('hr-attachment','Príslušenstvo',attachments,st.attachment)}</div>`;
    if(q.error)return h+'<p class="err">'+esc(q.error)+'</p>';
    h+=`<div class="log-metrics"><div><span>Čistý nájom</span><b>${eur(q.rate)}</b></div><div><span>Strojník / výbava</span><b>${eur(q.operator+q.accessory)}</b></div><div><span>Dovoz a vyzdvihnutie</span><b>${eur(q.delivery)}</b></div><div><span>Platba vopred</span><b>${eur(q.total)}</b></div><div><span>Dodanie</span><b>${E.fmtT(q.from)}</b></div><div><span>Koniec nájmu</span><b>${E.fmtT(q.until)}</b></div></div><h3 style="margin-top:12px">Investičné porovnanie ${E.officeN('ekonom')?'· ekonóm':''}</h3><div class="log-metrics"><div><span>Kúpa / odhad nákladov za obdobie</span><b>${eur(q.buy)}<span class="sub">${eur(q.ownPeriod)}</span></b></div><div><span>Leasing / mesačná splátka / náklad obdobia</span><b>${eur(q.leaseDown)}<span class="sub">${eur(q.leaseMonthly)} / ${eur(q.leasePeriod)}</span></b></div><div><span>Prenájom vrátane výkonu</span><b>${eur(q.hirePeriod)}</b></div><div><span>Subdodávka · modelová sadzba</span><b>${eur(q.subPeriod)}</b></div></div><p class="hint">Porovnanie predpokladá ${nf1.format(q.working)} pracovných hodín, orientačné ceny, spotrebu a mzdu. Subdodávka je hodinový model bez dopravy, nie záväzná ponuka. Nájom sa platí aj pri nevyužití. Po termíne sa za obsadený stroj účtuje ${eur(q.hourly)} za začatú hodinu, voľný sa automaticky vráti; pri skoršom vrátení bez refundácie.</p>`;
    return h;
  },foot:()=>`<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="hr-order" ${E.machineHireQuote(st.model,st.provider,st.city,st.hours,st.operator,st.attachment).error?'disabled':''}>Objednať prenájom</button>`,change(t){if(t.id==='hr-model'){st.model=t.value;st.attachment='bucket';}if(t.id==='hr-provider')st.provider=t.value;if(t.id==='hr-city')st.city=t.value;if(t.id==='hr-term')st.hours=+t.value;if(t.id==='hr-op')st.operator=t.value==='yes';if(t.id==='hr-attachment')st.attachment=t.value;drawModal();},act(a){if(a==='hr-order'){const q=E.machineHireQuote(st.model,st.provider,st.city,st.hours,st.operator,st.attachment);modalAct(()=>q.error||E.hireMachine(st.model,st.provider,st.city,st.hours,st.operator,st.attachment,q.total));}}});
}
function machineExtendModal(id){
  const m=E.MA(id);if(!m?.hire)return;
  let hours=24;
  openModal({title:'Predĺžiť nájom – '+esc(E.assetName(m)),body:()=>`<label class="f">Trvanie</label><select id="hr-extend">${calOptions(Object.entries(E.MACHINE_HIRE_TERMS),hours,'')}</select><p class="hint">Cena ${eur(m.hire.hourly*(hours<=8?hours:hours/24*8))} · bez ďalšej dopravy.</p>`,foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="m-ok">Predĺžiť</button>',change(t){if(t.id==='hr-extend'){hours=+t.value;drawModal();}},act(a){if(a==='m-ok')modalAct(()=>E.extendMachineHire(id,hours));}});
}
function mkdContractsPanel(){
  const s=S(),active=(s.contracts||[]).filter(c=>c.mkdRecurring&&['active','closing'].includes(c.status)),offers=(s.market.contracts||[]).filter(c=>c.mkdRecurring),past=(s.contracts||[]).filter(c=>c.mkdRecurring&&!['active','closing'].includes(c.status)).slice(-20).reverse();
  const line=c=>`${badge(c.domestic?'SK':'MKD',c.domestic?'ok':'pri')} ${c.tender?badge('Tender','pri'):''}<b>${esc(cn(c.legs[0].from))} ⇄ ${esc(cn(c.legs[0].to))}</b><span class="sub">${c.legs.map(l=>esc(l.cc.join(' → '))+' · '+esc(l.title)+' · '+tf(l.w)).join('<br>')}</span>`;
  const rates=c=>`<b>${eur(c.fuelIndex?c.legs.reduce((a,l)=>a+E.mkdIndexedPay(c,l),0):c.pay)}/týž.</b><span class="sub"> ${c.legs.length} jázd · ${c.legs.map(l=>eur(l.pay)).join(' / ')}<br>${kmf(c.legs.reduce((a,l)=>a+l.km,0))} / týž.</span>`;
  const cols=[{h:'Linka / náklad',k:'r'},{h:'Harmonogram',k:'t'},{h:'Cena',k:'p',num:true},{h:'Kapacita',k:'v'},{h:'',k:'a',act:true}];
  const header=`<div class="bd"><h2>Pravidelné vnútroštátne a MKD linky</h2><p class="hint">Dve alebo štyri platené jazdy týždenne podľa turnusu. Pri každej jazde je 12-hodinové okno na vypravenie; termín doručenia je pevne určený pre každú jazdu. Dispečer vypravuje zmluvnú súpravu automaticky; pri odstávke vyhľadá voľnú kompatibilnú náhradu. Zmeškaná jazda = pokuta 30 %, neskoré doručenie = zrážka 25 %. Doprava, mýto, trajekty, diéty a náklady sa účtujú bežným spôsobom.</p>${!s.company.euLicense?'<button class="btn pri" data-a="mkd-spot">Licencia a burza MKD</button>':''}</div>`;
  return lockNote('zmluvy')+header+`<h3 style="padding:14px 16px 6px">Moje linky</h3>`+table(cols,active.map(c=>{const q=E.mkdContractView(c),v=E.V(c.vid),p=E.P(E.ctDrv(c)),next=q.pending[0]||q.next;return {r:line(c)+`<span class="sub">${esc(c.client)}</span>`,t:`${c.status==='closing'?badge('Ukončovanie','warn'):next?E.fmtT(next.open):'Všetky jazdy vypísané'}<span class="sub">${c.runs}/${q.planned} hotové · ${c.missed} zmeškané · ${c.late||0} neskoro<br>Fakturované ${eur(q.earned)}</span>`,p:rates(c),v:`${esc(v?.plate||'Bez súpravy')}<span class="sub">${esc(p?.n||'Bez vodiča')}</span>${c.serviceReplacement?'<span class="sub">'+(c.serviceReplacement.vid?'Náhrada: '+esc(E.V(c.serviceReplacement.vid)?.plate||'')+' · '+esc(E.P(c.serviceReplacement.did)?.n||''):'Dispečer hľadá náhradu')+'</span>':''}`,a:c.status==='active'?`<button class="btn sm" data-a="mkd-edit" data-id="${c.id}">Zmeniť kapacitu</button> <button class="btn sm danger" data-a="c-cancel" data-id="${c.id}">Vypovedať</button>`:'–'};}),{empty:'Zatiaľ nemáte podpísanú pravidelnú MKD linku.'})+
    `<h3 style="padding:14px 16px 6px">Ponuky pravidelných liniek</h3>`+table(cols,offers.map(c=>({r:line(c)+`<span class="sub">${esc(c.client)}</span>`,t:`${esc(c.freqN)} · ${c.legs.length} jázd<span class="sub">${c.weeks} týždňov · ponuka ${dur(c.exp-s.t)}</span>`,p:rates(c),v:`Ťahač + ${esc(D.EQUIP[c.eq])}<span class="sub">1 vodič CE</span>`,a:`<button class="btn sm pri" data-a="mkd-sign" data-id="${c.id}" ${(!c.domestic&&(!s.company.euLicense||!E.unlocked('mkd')))||!E.unlocked('zmluvy')?'disabled':''}>Podmienky a podpis</button>`})),{empty:'Nové ponuky prídu nasledujúci herný deň.'})+
    (past.length?`<h3 style="padding:14px 16px 6px">História liniek</h3>`+table([{h:'Linka',k:'r'},{h:'Stav',k:'t'},{h:'Fakturované',k:'p'}],past.map(c=>({r:line(c),t:`${badge(c.status==='done'?'Dokončená':'Vypovedaná',c.status==='done'?'ok':'warn')}<span class="sub">${c.runs} hotových · ${c.missed} zmeškaných</span>`,p:eur(c.earned||0)}))):'');
}
function mkdContractModal(c,edit=false){
  const s=S(),vs=s.vehicles.filter(v=>v.cat==='tractor'),ds=s.staff.filter(p=>p.role==='driver'||p.role==='operator');
  let vid=c.vid||0,did=c.did||0,premium=0,weeks=c.weeks,fuelIndex=!!c.fuelIndex;
  if(!edit){const fit=vs.flatMap(v=>ds.map(p=>({v,p}))).find(({v,p})=>!E.mkdAllocation(c,v.id,p.id));if(fit){vid=fit.v.id;did=fit.p.id;}}
  const quote=()=>{const v=E.V(vid),p=E.P(did),terms=edit?{legs:c.legs,weekly:c.pay,weeks:c.weeks,total:c.pay*c.weeks}:E.mkdTerms(c,{weeks,premium,fuelIndex}),err=terms.error||E.mkdAllocation({...c,weeks:terms.weeks,legs:terms.legs},vid,did);return {v,p,err,terms};};
  openModal({title:(edit?'Zmena kapacity – ':'Podpis pravidelnej linky – ')+esc(c.client),body:()=>{
    const q=quote(),costs=!q.err?q.terms.legs.map(o=>E.estimate({...q.v,city:o.from},q.p,o)):[];
    return `<div class="cal-form"><label class="f">Zmluvná súprava</label><select id="mkd-vid"><option value="">– vyberte ťahač –</option>${vs.map(v=>`<option value="${v.id}" ${vid===v.id?'selected':''}>${esc(v.plate)} · ${esc(E.assetName(v))} · ${esc(v.city?cn(v.city):E.statusText(v))}</option>`).join('')}</select><label class="f">Stály vodič linky</label><select id="mkd-did"><option value="">– vyberte vodiča –</option>${ds.map(p=>`<option value="${p.id}" ${did===p.id?'selected':''}>${esc(p.n)} · ${esc(p.lic.join(', '))}</option>`).join('')}</select>${!edit?`<label class="f">Trvanie kontraktu</label><select id="mkd-weeks">${[...new Set([c.weeks,13,26,52])].map(n=>`<option value="${n}" ${weeks===n?'selected':''}>${n} týždňov</option>`).join('')}</select><label class="f">Úprava sadzby (%)</label><select id="mkd-premium">${(c.tender?[-12,-10,-8,-6,-5,-4,-2,0,2,4,6,8]:[-5,-4,-2,0,2,4,6,8]).map(n=>`<option value="${n}" ${premium===n?'selected':''}>${n} %</option>`).join('')}</select><label class="f">Palivová doložka</label><select id="mkd-index"><option value="0" ${!fuelIndex?'selected':''}>Pevná cena</option><option value="1" ${fuelIndex?'selected':''}>Index nafty (±20 %)</option></select><p class="hint">${c.tender?'Tender: ponuka sa porovná s cenami a reputáciou konkurencie.':'Zákazník schvaľuje cenu podľa reputácie.'}</p>`:''}${q.err?`<p class="err">${esc(q.err)}</p>`:''}<div class="log-metrics"><div><span>Zmluvné tržby pri splnení</span><b>${q.terms.error?'—':eur(q.terms.weekly)}/týž.</b></div><div><span>Cena za ${weeks} týždňov</span><b>${q.terms.error?'—':eur(q.terms.total)}</b></div>${costs.length?`<div><span>Odhad nákladov / týž.</span><b>${eur(costs.reduce((a,x)=>a+x.cost,0))}</b></div><div><span>Odhad marže / týž.</span><b>${eur(costs.reduce((a,x)=>a+x.profit,0))}</b></div>`:''}</div><p class="hint">Kalkulácia predpokladá vozidlo v mieste nakládky, bez mimoriadnych opráv a prestojov. Prvý turnus začína nasledujúci pondelok; pripravte súpravu na nakládku v meste ${esc(cn(c.legs[0].from))}. Prípadný prázdny presun zvyšuje náklady a čas. Splatnosť 30 dní. Odstupné pri výpovedi ${eur(c.pay*3)}.</p></div>`;
  },foot:()=>`<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="mkd-confirm" ${quote().err?'disabled':''}>${edit?'Potvrdiť zmenu':'Podpísať zmluvu'}</button>`,change(t){if(t.id==='mkd-vid'){vid=+t.value||0;const v=E.V(vid);if(v?.drv)did=v.drv;}if(t.id==='mkd-did')did=+t.value||0;if(t.id==='mkd-premium')premium=+t.value||0;if(t.id==='mkd-weeks')weeks=+t.value;if(t.id==='mkd-index')fuelIndex=t.value==='1';drawModal();},act(a){if(a==='mkd-confirm')modalAct(()=>edit?E.assignContract(c.id,vid,did):E.acceptContract(c.id,{vid,did,premium,weeks,fuelIndex}));}});
}
/* ---------- 0.82 – Start & Grow ---------- */
function startupFinanceCard(){
  const fs=[7,14,30].map(n=>E.startupForecast(n));
  return `<section class="card" style="margin:16px 0"><div class="hd"><h2>Plán hotovosti</h2></div><div class="bd np">${table([{h:'Obdobie',k:'d'},{h:'Známe fixné výdavky',k:'f',num:true},{h:'Otvorené faktúry',k:'r',num:true},{h:'Bez inkasa',k:'c',num:true},{h:'Pri inkase',k:'e',num:true}],fs.map(q=>({d:dni(q.days),f:eur(q.fixed),r:eur(q.receivable),c:`<b class="${q.conservative<0?'bad':''}">${eur(q.conservative)}</b>`,e:eur(q.expected)})))}</div><div class="bd"><p class="hint">Orientačný výhľad známych miezd, splátok, poistenia, pobočiek a areálu. Neodpočítava plánované investície, palivo, servis, dane ani budúce zákazky; faktúry nie sú garantovaný príjem. Rezerva na tieto fixné náklady na 30 dní: <b>${eur(fs[2].reserve)}</b>.</p></div></section>`;
}
function regionalCity(){const bases=E.localBases();return bases.includes(filters.regionalCity)?filters.regionalCity:S().company.hq;}
function regionalSelector(){const bases=E.localBases(),city=regionalCity();return '<div class="toolbar"><label for="regional-city" class="f">Región a pobočka</label><select id="regional-city">'+bases.map(c=>'<option value="'+esc(c)+'" '+(c===city?'selected':'')+'>'+esc(cn(c))+' · '+esc(E.countryOf(c))+'</option>').join('')+'</select></div>';}
function startupLocalPanel(){
  const contacts=E.localContacts(regionalCity()),messages=E.startupState().messages;
  const rows=contacts.map(c=>{const o=c.offer,q=c.canSign?E.localContractQuote(c.key):null;
    return {n:`<b>${esc(c.name)}</b><span class="sub">${esc(D.EQUIP[c.equip||c.key]||c.equip||c.key)} · ${c.fit?'máte vhodnú výbavu':'potrebujete vhodnú techniku'}</span>`,t:`${bar(c.trust,c.trust>=65?'ok':c.trust<35?'bad':'warn')}<span class="sub">${c.trust} % · ${c.done} dodávok, ${c.late+c.missed} problémov</span>`,p:o?`<b>${esc(o.title)}</b><span class="sub">${cn(o.from)} → ${cn(o.to)} · ${kmf(o.km)} · ${tf(o.w)} · ${eur(o.pay)}</span><span class="sub">Splatnosť ${o.terms} dní · platí do ${E.fmtT(o.exp)}</span>`:c.agreement?`<span class="ok">Zmluva do ${E.fmtDate(c.agreement.until)}</span><span class="sub">${c.agreement.runs} jázd · ${c.agreement.missed} zmeškaných</span>`:c.inProgress?'Dodávka na trase':c.canRequest?'Čaká na oslovenie':`Oslovte po ${E.fmtT(c.next)}`,a:o?`<button class="btn sm pri" data-a="order" data-id="${o.id}">Ponuka</button>`:c.agreement?`<button class="btn sm" data-a="c-cancel" data-id="${c.agreement.id}">Vypovedať</button>`:`${c.canRequest?`<button class="btn sm" data-a="local-request" data-v="${c.key}">Osloviť</button>`:''}${q&&!q.error?`<button class="btn sm pri" data-a="local-sign" data-v="${c.key}">Týždňová zmluva</button>`:q?.error?`<small class="mute">${esc(q.error)}</small>`:''}`};
  });
  return regionalSelector()+`<div class="bd"><p>Regionálne dopyty do 120 km. Oslovte klienta, vyjednajte cenu a vypravte jazdu. Po prvom oslovení prichádzajú aj ďalšie dopyty. Dve včasné jazdy a dôvera aspoň 65 % môžu priniesť týždňový kontrakt bez požiadavky na úroveň kariéry.</p></div>${table([{h:'Zákazník',k:'n'},{h:'Vzťah',k:'t'},{h:'Dopyt',k:'p'},{h:'',k:'a',act:true}],rows)}<div class="bd"><h3>Obchodné správy</h3>${messages.length?messages.slice(0,12).map(m=>`<div class="note" style="margin:6px 0"><b>${esc(m.client)}</b> · <small>${E.fmtT(m.t)}</small><p>${esc(m.text)}</p></div>`).join(''):'<p class="mute">Zatiaľ nemáte obchodné správy.</p>'}</div>`;
}
function smallBusinessPanel(){
  const city=regionalCity(),options=E.smallOptionList(city),offers=E.smallOffers(city),s=S();
  const classes=[...new Set(s.machines.filter(m=>!m.hire).map(m=>E.model(m).cls).concat(['mini','backhoe','excavator','loader']))];
  const classPick='<label class="f" for="small-machine-type">Typ stroja pre prenájom</label><select id="small-machine-type">'+classes.map(c=>'<option value="'+esc(c)+'" '+(c===(filters.smallClass||classes[0])?'selected':'')+'>'+esc(D.NEED_N[c]||c)+'</option>').join('')+'</select>';
  const labels={site:'Práca pre stavebné firmy',project:'Zemné práce pre súkromných zákazníkov',localBuild:'Kompletné malé stavby',supply:'Predaj a dodávky materiálu',rent:'Prenájom techniky'};
  const grouping=[['site',options.filter(o=>o.kind==='site'&&o.key!=='operator'||o.transport)],['localBuild',options.filter(o=>o.kind==='project'&&o.type?.startsWith('local'))],['project',options.filter(o=>o.kind==='project'&&!o.type?.startsWith('local'))],['supply',options.filter(o=>o.kind==='supply'&&!o.transport)],['rent',options.filter(o=>o.kind==='rent'||o.key==='operator')]];
  const requests=grouping.map(([kind,rows])=>'<section class="card" style="margin:10px 0"><div class="hd"><h3>'+labels[kind]+'</h3></div><div class="bd">'+(kind==='rent'?classPick:'')+rows.map(o=>'<div class="row sp" style="gap:8px;margin:9px 0"><span>'+esc(o.name)+(o.open?'<span class="sub">Otvorený dopyt</span>':o.next>s.t?'<span class="sub">Ďalší '+E.fmtT(o.next)+'</span>':'')+'</span><button class="btn sm" data-a="small-request" data-v="'+esc(o.key)+'" '+(o.open||o.next>s.t?'disabled':'')+'>Osloviť</button></div>').join('')+'</div></section>').join('');
  const offerRows=offers.map(o=>{const k=o.marketKind,b=o.small,q=E.smallQuote(k,o.id),amount=b.won?b.agreed:b.base;
    const detail=k==='site'?dni(o.days)+' × '+o.hours+' h · '+(D.NEED_N[o.need]||o.need):k==='project'?o.phases.map(p=>p.n+' '+unitTxt(p,p.qty)).join(' · '):k==='supply'?tf(o.w)+' · '+cn(o.from)+' → '+cn(o.to)+(o.smallSupply?' · nákup '+eur(q.material):' · materiál zákazníka'):dni(o.days)+' · '+(D.NEED_N[o.cls]||o.cls);
    const action=b.won?(k==='site'?'site':k==='project'?'p-accept':k==='supply'?'order':'small-rent'):'small-bid';
    return {n:'<b>'+esc(b.name)+'</b><span class="sub">'+esc(o.client)+'</span><span class="sub">'+esc(detail)+'</span>',v:eur(amount)+'<span class="sub">'+eur(amount/q.units)+' / '+esc(q.billing)+'</span>',st:(b.won?badge('Vyhraná','ok'):badge('Otvorená'))+'<span class="sub">do '+E.fmtT(o.exp)+'</span>',a:'<button class="btn sm pri" data-a="'+action+'" data-k="'+k+'" data-id="'+o.id+'">'+(b.won?'Nasadiť':'Kalkulácia a ponuka')+'</button>'};
  });
  const rented=s.machines.filter(m=>m.rent?.small&&m.status==='rented'&&m.rent.base===city);
  const operated=s.sites.filter(o=>o.small?.key==='operator'&&o.small.city===city&&['accepted','running'].includes(o.status));
  const history=E.smallState().results.filter(r=>r.city===city).slice(0,12);
  return regionalSelector()+'<div class="bd"><p>Malé zákazky od prvej úrovne. Oslovte zákazníka, vypočítajte cenu, súťažte s konkurenciou a až potom nasaďte techniku. Nový dopyt rovnakého druhu najskôr o 24 hodín.</p>'+requests+'</div><h3 style="padding:10px 16px">Dopyty a vyhrané zákazky</h3>'+table([{h:'Zákazka',k:'n'},{h:'Cena a jednotka',k:'v',num:true},{h:'Stav',k:'st'},{h:'',k:'a',act:true}],offerRows,{empty:'Oslovte zákazníkov v regióne.'})+
    (rented.length?'<h3 style="padding:10px 16px">Aktívny prenájom bez strojníka</h3>'+table([{h:'Stroj',k:'n'},{h:'Do',k:'t'},{h:'Denná sadzba',k:'v'},{h:'',k:'a',act:true}],rented.map(m=>({n:esc(E.assetName(m)),t:E.fmtT(m.rent.until),v:eur(m.rent.rd),a:'<button class="btn sm" data-a="small-extend" data-id="'+m.id+'">Predĺžiť o deň</button>'}))):'')+
    (operated.length?'<h3 style="padding:10px 16px">Aktívny prenájom so strojníkom</h3>'+table([{h:'Stroj',k:'n'},{h:'Plnenie',k:'d'},{h:'Sadzba / zmena',k:'v'},{h:'',k:'a',act:true}],operated.map(o=>({n:esc(E.assetName(E.MA(o.res.mid))),d:o.workedDays+' / '+o.days+' dní',v:eur(o.rate*o.hours),a:'<button class="btn sm" data-a="small-site-extend" data-id="'+o.id+'">Predĺžiť o deň</button>'}))):'')+
    (history.length?'<h3 style="padding:10px 16px">Výsledky obchodných ponúk</h3>'+table([{h:'Zákazka',k:'n'},{h:'Vaša cena',k:'p'},{h:'Víťaz',k:'v'}],history.map(r=>({n:esc(r.name)+'<span class="sub">'+E.fmtT(r.t)+'</span>',p:eur(r.my),v:badge(r.won?'Vyhrali ste':'Konkurencia',r.won?'ok':'bad')+'<span class="sub">'+esc(r.winner)+' · '+eur(r.price)+'</span>'}))):'');
}
function smallBidModal(kind,id){
  const q=E.smallQuote(kind,id);if(q.error)return toast(q.error,'warn');
  const o=E.smallOffers(regionalCity()).find(x=>x.id===id);if(!o)return;
  if(o.localBuild)return localBuildBidModal(o,q);
  openModal({title:'Obchodná ponuka – '+esc(o.small.name),sub:esc(o.client),body:()=>`<div class="sum"><div><span>Odhad trhu</span><b>${eur(q.base)}</b></div><div><span>Rozsah</span><b>${q.units.toFixed(2)} × ${esc(q.billing)}</b></div><div><span>Kapacita</span><b>${q.available?'Vhodná technika':'Chýba voľná technika'}</b></div><div><span>Odhad nákladov</span><b>${q.cost==null?'–':eur(q.cost)}</b></div><div><span>Rozdiel pri odhade trhu</span><b>${q.cost==null?'–':eur(q.base-q.cost)}</b></div></div>${q.material?`<p>Nákup materiálu: <b>${eur(q.material)}</b> · doprava a prevádzkové náklady navyše.</p>`:''}<label for="small-bid-price" class="f">Vlastná celková cena (€)</label><input id="small-bid-price" type="number" step="0.01" min="${q.minimum}" max="${q.maximum}" value="${q.base}"><p class="hint">Konkurenti: ${q.competitors.map(c=>esc(c.name)).join(', ')}. Rozhoduje cena, spoľahlivosť a dostupnosť kapacity. Po prehre sa ponuka uzavrie. Cenové rozpätie ${eur(q.minimum)} – ${eur(q.maximum)}.</p>`,foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="small-submit">Podať ponuku</button>',act(a){if(a==='small-submit'){const n=Number($('#small-bid-price').value);modalAct(()=>E.smallBid(kind,id,n));}}});
}
function localBuildBidModal(o,q){
  const st={scenario:'sub',margin:15,reserve:5,price:q.base};
  const calc=()=>E.localBuildQuote(o.id,st.scenario,st.margin,st.reserve);
  openModal({wide:true,title:'Položková kalkulácia',sub:esc(o.small.name)+' · '+esc(o.client),body:()=>{
    const c=calc();if(c.error)return '<p class="warn">'+esc(c.error)+'</p>';
    return `<label class="f" for="local-scenario">Realizácia</label><select id="local-scenario">${calOptions([['sub','Subdodávky'],['mixed','Vlastná čata + subdodávky'],['own','Vlastná technika a čata']],st.scenario,'')}</select>
    <div class="row wrap"><label>Marža (%)<input id="local-margin" type="number" min="0" max="50" value="${st.margin}"></label><label>Rezerva (%)<input id="local-reserve" type="number" min="0" max="50" value="${st.reserve}"></label></div>
    ${table([{h:'Položka',k:'n'},{h:'Odhad nákladov',k:'c',num:true}],c.rows.map(x=>({n:esc(x.name)+'<span class="sub">'+nf1.format(x.qty)+' '+esc(x.unit||'')+(x.ready?'':' · chýba vlastná kapacita')+'</span>',c:eur(x.cost)})))}
    <div class="sum"><div><span>Náklady</span><b>${eur(c.plan.cost)}</b></div><div><span>Rezerva</span><b>${eur(c.plan.contingency)}</b></div><div><span>Odporúčaná cena</span><b>${eur(c.price)}</b></div></div>
    <p class="hint">${c.ready?'Kapacita podľa zvoleného plánu je dostupná.':'Plán vyžaduje doplniť kapacitu; investícia do výbavy '+eur(c.investment)+'.'} Kalkulácia nie je záväzná objednávka techniky.</p>
    <button class="btn sm" data-a="local-use" ${c.price<q.minimum||c.price>q.maximum?'disabled':''}>Použiť vypočítanú cenu</button>
    <label class="f" for="local-price">Ponúkaná cena (€)</label><input id="local-price" type="number" min="${q.minimum}" max="${q.maximum}" step=".01" value="${st.price}">
    <p class="hint">Trhové rozpätie ${eur(q.minimum)} – ${eur(q.maximum)} · po prijatí 30 % záloha. Ponuka súťaží s konkurenciou.</p>`;
  },change(t){if(t.id==='local-price'){st.price=Number(t.value);return;}if(t.id==='local-scenario')st.scenario=t.value;else if(t.id==='local-margin')st.margin=Math.max(0,Math.min(50,Number(t.value)||0));else if(t.id==='local-reserve')st.reserve=Math.max(0,Math.min(50,Number(t.value)||0));else return;drawModal();},
  foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="local-submit">Podať ponuku</button>',
  act(a){if(a==='local-use'){const c=calc();if(!c.error&&c.price>=q.minimum&&c.price<=q.maximum){st.price=c.price;drawModal();}}if(a==='local-submit'){st.price=Number($('#local-price').value);modalAct(()=>E.smallBid('project',o.id,st.price,st));}}});
}
function localExtraPanel(p){
  const q=E.localExtraQuote(p.id),extras=p.localBuild.extras||[],logs=Object.values(p.phases.reduce((a,ph)=>{for(const [id,x] of Object.entries(ph.workLog||{}))a[id]={name:x.name,minutes:(a[id]?.minutes||0)+x.minutes};return a;},{}));
  return '<div class="bd"><h3>Naviac práce a výkaz</h3>'+(extras.length?extras.map(x=>'<p>'+esc(x.description)+' · '+eur(x.price)+' · +'+x.days+' dní</p>').join(''):'<p class="hint">'+esc(q.error||'Dohodnite rozšírenie pred začatím dotknutých etáp.')+'</p>')+
    (!q.error?'<button class="btn sm" data-a="local-extra" data-id="'+p.id+'">Kalkulovať dodatok</button>':'')+(logs.length?'<div style="margin-top:8px">'+logs.map(x=>'<div class="row sp"><span>'+esc(x.name)+'</span><b>'+nf1.format(x.minutes/60)+' h</b></div>').join('')+'</div>':'')+'</div>';
}
function localExtraModal(id){
  const q=E.localExtraQuote(id);if(q.error)return toast(q.error,'warn');
  openModal({title:'Dodatok k zákazke',body:()=>`<p>${esc(q.description)}</p><div class="sum"><div><span>Náklady</span><b>${eur(q.cost)}</b></div><div><span>Cena dodatku</span><b>${eur(q.price)}</b></div><div><span>Nový termín</span><b>+3 dni</b></div></div><p class="hint">Modelové schválenie zákazníkom. Úhrada až pri dokončení; zákazka dostane jeden nový rozsah materiálu a prác.</p>`,foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="extra-go">Dohodnúť dodatok</button>',act(a){if(a==='extra-go')modalAct(()=>E.localExtraAccept(id,q.margin,q.price));}});
}
function tempConstructionPanel(){
  const ps=E.tempConstructionList();return ps.length?'<div class="bd"><h3>Agentúrne zmluvy</h3>'+table([{h:'Pracovník',k:'n'},{h:'Platnosť',k:'d'},{h:'',k:'a',act:true}],ps.map(p=>({n:esc(p.n)+'<span class="sub">'+esc(E.OFFICE[p.job].n)+' · '+eur(p.tempConstruction.daily)+'/deň</span>',d:E.fmtT(p.tempConstruction.until),a:'<button class="btn sm" data-a="crew-temp-extend" data-id="'+p.id+'">Predĺžiť</button>'})))+'</div>':'';
}
function tempConstructionModal(id=null){
  const p=id&&E.P(id),st={role:p?.job||'stavprac',days:7,count:1},cost=()=>st.days*st.count*(st.role==='stavmajster'?135:94);
  if(id&&!p?.tempConstruction)return;
  openModal({title:p?'Predĺžiť agentúrnu zmluvu':'Agentúrni pracovníci',body:()=>`${p?'<p>'+esc(p.n)+'</p>':'<label class="f" for="temp-role">Profesia</label><select id="temp-role">'+calOptions([['stavprac','Stavebný pracovník · 94 €/deň'],['stavmajster','Majster · 135 €/deň']],st.role,'')+'</select><label class="f" for="temp-count">Počet</label><select id="temp-count">'+calOptions([[1,'1'],[2,'2'],[3,'3']],st.count,'')+'</select>'}<label class="f" for="temp-days">Trvanie</label><select id="temp-days">${calOptions([[7,'7 dní'],[14,'14 dní'],[30,'30 dní']],st.days,'')}</select><div class="sum"><div><span>Platba vopred</span><b>${eur(cost())}</b></div></div><p class="hint">Po skončení zmluvy sa pracovník automaticky uvoľní, prebiehajúca čata zastaví a hotové práce zostanú zachované. Nevypláca sa ďalšia mesačná mzda.</p>`,
    change(t){if(t.id==='temp-role')st.role=t.value;else if(t.id==='temp-days')st.days=+t.value;else if(t.id==='temp-count')st.count=+t.value;else return;drawModal();},
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="temp-ok">'+(p?'Predĺžiť':'Objednať')+'</button>',act(a){if(a==='temp-ok')modalAct(()=>p?E.tempConstructionExtend(id,st.days):E.tempConstructionHire(st.role,st.days,st.count));}});
}
function toolDepotPanel(city){
  const d=E.constructionDepot(city);
  return '<section class="card" style="margin:12px 0"><div class="hd"><h2>Sklad náradia malej stavebnej divízie</h2>'+badge(d.ready?'V prevádzke':d.exists?'Výstavba':'Nezriadený',d.ready?'ok':'warn')+'</div><div class="bd">'+(d.exists?(d.ready?'<p>15 % úspora prevádzky vlastnej čaty na malej stavbe v tomto meste.</p>':'<p>Dokončenie '+E.fmtT(d.readyAt)+'</p>'):'<p>Investícia '+eur(d.price)+' · jeden deň výstavby.</p><button class="btn pri" data-a="tool-depot">Postaviť sklad</button>')+'<h3 style="margin-top:12px">Voľná kompaktná technika v areáli</h3>'+(d.parked.map(id=>'<div>'+esc(E.assetName(E.MA(id)))+'</div>').join('')||'<span class="sub">Žiadne voľné stroje do 6 t.</span>')+'</div></section>';
}

function smallRentModal(id){
  const part=E.smallOffers(regionalCity()).find(o=>o.id===id&&o.marketKind==='rent');if(!part)return;
  const opts=E.smallRentOptions(id);
  openModal({title:'Prenájom vlastného stroja',sub:esc(part.client),body:()=>`<p>${dni(part.days)} · ${eur(part.rd)} za deň. Nájomca zabezpečí prepravu, stroj je až do vrátenia nedostupný. Platí sa po každom dokončenom dni.</p><label for="small-rent-mid" class="f">Voľný vlastný stroj</label><select id="small-rent-mid"><option value="">Vyberte stroj</option>${opts.map(m=>`<option value="${m.id}">${esc(E.assetName(m))} · ${cn(m.city)}</option>`).join('')}</select>`,foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="small-rent-ok">Prenajať</button>',act(a){if(a==='small-rent-ok')modalAct(()=>E.rentOut(id,Number($('#small-rent-mid').value)));}});
}

function startupRentalPanel(){
  const a=E.roadHireList();return `<section class="card" style="margin:12px 0"><div class="hd"><h2>Krátkodobý prenájom cestnej techniky</h2><span class="mute">${a.length} aktívnych</span></div><div class="bd"><p class="hint">Vyberte cestné vozidlo alebo náves z bazáru na 7, 14 alebo 30 dní. Nájom sa platí vopred; po skončení sa účtuje každý začatý deň až do vrátenia. Vratná technika musí byť voľná v sídle firmy.</p></div>${a.length?table([{h:'Technika',k:'n'},{h:'Do',k:'t'},{h:'Denný nájom',k:'f',num:true},{h:'',k:'a',act:true}],a.map(v=>({n:`<b>${esc(E.assetName(v))}</b><span class="sub">${esc(v.plate)} · ${v.city?cn(v.city):E.statusText(v)}</span>`,t:`<span class="${v.roadRental.until<=S().t?'bad':''}">${E.fmtT(v.roadRental.until)}</span>`,f:eur(v.roadRental.daily),a:`<button class="btn sm" data-a="road-detail" data-id="${v.id}">Nájom</button>`}))):''}</section>`;
}
function startupRentModal(id){
  const a=E.roadHireList().find(v=>v.id===id);if(!a)return;const h=a.roadRental,q=E.roadHireBuyoutQuote(id),block=E.roadHireReturnIssue(a);
  openModal({title:'Prenájom '+esc(a.plate),sub:esc(E.assetName(a)),body:()=>`<div class="sum"><div><span>Platnosť</span><b>${E.fmtT(h.until)}</b></div><div><span>Denný nájom</span><b>${eur(h.daily)}</b></div><div><span>Odkúpenie</span><b>${eur(q.price)}</b></div></div><label class="f" for="road-extend-days">Predĺžiť o</label><select id="road-extend-days">${[7,14,30].map(d=>`<option value="${d}">${d} dní · ${eur(h.daily*d)}</option>`).join('')}</select>${block?`<p class="hint warn">${esc(block)}</p>`:''}${q.fee?`<p class="hint">Neuhradený nájom po termíne: ${eur(q.fee)}.</p>`:''}<p class="hint">Odkúpenie zohľadňuje 25 % zaplateného nájmu, najviac 10 % pôvodnej ceny.</p>`,foot:()=>`<button class="btn" data-a="mclose">Späť</button><button class="btn" data-a="road-return" ${block?'disabled':''}>Vrátiť</button><button class="btn" data-a="road-buy" ${block?'disabled':''}>Odkúpiť</button><button class="btn pri" data-a="road-extend">Predĺžiť</button>`,act(x){if(x==='road-return')modalAct(()=>E.roadHireReturn(id));if(x==='road-buy')modalAct(()=>E.roadHireBuyout(id,q.price));if(x==='road-extend'){const d=+$('#road-extend-days').value;modalAct(()=>E.roadHireExtend(id,d,h.daily*d));}}});
}
const regionalStatus={offer:['Dopyt','pri'],running:['Pridelené','pri'],loaded:['Na vozidle','warn'],delivered:['Doručené','ok'],expired:['Prepadnuté','bad'],failed:['Nedoručené','bad'],done:['Dokončený','ok'],active:['Aktívna','ok']};
function regionalBadge(k){const b=regionalStatus[k]||[k,''];return badge(b[0],b[1]);}
function regionalDepotPanel(city){
  if(!E.localBases().includes(city))return '';
  const d=E.regionalDepot(city),x=E.REGIONAL_DEPOT;
  return '<section class="card"><div class="hd"><h2>Distribučné prekladisko · '+esc(cn(city))+'</h2>'+(!d?'<button class="btn sm pri" data-a="regional-depot" data-v="'+esc(city)+'">Postaviť · '+eur(x.price)+'</button>':regionalBadge(d.ready?'active':'running'))+'</div><div class="bd">'+
  (!d?'<p class="hint">Rozvoz je možný aj bez skladu. Vlastné prekladisko zrýchľuje obsluhu a umožní dočasnú úschovu zvozu a vratných obalov. Kapacita 4 t / 20 m³; výstavba 1 deň.</p>':!d.ready?'<p>Výstavba do '+E.fmtT(d.readyAt)+'. Dovtedy priamy rozvoz.</p>':
  '<div class="sum"><div><span>Obsadené</span><b>'+nf1.format(d.stockKg/1000)+' t / '+nf1.format(d.stockLitres/1000)+' m³</b></div><div><span>Rezervované</span><b>'+nf1.format(d.reservedKg/1000)+' t / '+nf1.format(d.reservedLitres/1000)+' m³</b></div><div><span>Kapacita</span><b>4 t / 20 m³</b></div></div><p class="hint">Zvoz a palety sa odovzdajú odberateľovi po dvoch hodinách. Kapacita sa uvoľní automaticky.</p>')+'</div></section>';
}
function regionalDistributionPanel(){
  const city=regionalCity(),d=E.regionalList(city),contacts=E.regionalContacts(city),open=d.shipments.filter(s=>s.status==='offer'&&s.due>S().t),active=d.runs.filter(r=>r.status==='running');
  return regionalSelector()+'<div class="bd"><div class="sum"><div><span>Otvorené zásielky</span><b>'+open.length+'</b></div><div><span>Aktívne okruhy</span><b>'+active.length+'</b></div><div><span>Pravidelné zmluvy</span><b>'+d.contracts.filter(c=>c.status==='active').length+'</b></div></div><p class="hint">Kombinujte doručenie a spätný zvoz. Plánovač preverí kapacitu, termíny, vodiča a rezervácie; rozvoz sa spustí až po potvrdení.</p><button class="btn pri" data-a="regional-plan" '+(open.length?'':'disabled')+'>Naplánovať rozvoz</button></div>'+
  '<h3 style="padding:14px 16px 6px">Zákazníci</h3>'+table([{h:'Služba',k:'name'},{h:'Plnenie',k:'done'},{h:'Akcia',k:'act',act:true}],contacts.map(c=>({name:'<b>'+esc(c.name)+'</b><span class="sub">'+esc(c.client||c.error||'')+'</span>',done:(c.done-c.late)+' včas / '+c.late+' neskoro'+(c.contract?'<span class="sub">Denná zmluva '+eur(c.contract.price)+'</span>':''),act:c.contract?regionalBadge('active'):c.canSign?'<button class="btn sm pri" data-a="regional-contract" data-v="'+c.type+'">Denná zmluva</button> <button class="btn sm" data-a="regional-request" data-v="'+c.type+'" '+(c.canRequest?'':'disabled')+'>Dopyt</button>':'<button class="btn sm" data-a="regional-request" data-v="'+c.type+'" '+(c.canRequest?'':'disabled')+'>Vyžiadať dopyt</button>'})))+
  '<h3 style="padding:14px 16px 6px">Zásielky</h3>'+table([{h:'Zásielka',k:'n'},{h:'Trasa',k:'route'},{h:'Náklad',k:'load'},{h:'Cena a termín',k:'price'},{h:'Stav',k:'status'}],d.shipments.slice().reverse().sort((a,b)=>(['offer','running','loaded'].includes(a.status)?0:1)-(['offer','running','loaded'].includes(b.status)?0:1)).slice(0,30).map(s=>({n:'<b>'+esc(E.REGIONAL_TYPES[s.type].name)+'</b><span class="sub">'+esc(s.client)+(s.contract?' · zmluva':'')+'</span>',route:esc(cn(s.from))+' → '+esc(cn(s.to)),load:s.kg+' kg · '+nf1.format(s.litres/1000)+' m³<span class="sub">'+s.pieces+' ks'+(s.returns?' · vratné palety '+s.returns:'')+'</span>',price:eur(s.earned??s.price??s.market)+'<span class="sub">'+esc(E.fmtT(s.due))+'</span>',status:regionalBadge(s.status)+(s.invoice?'<span class="sub">'+esc(S().recv.find(x=>x.id===s.invoice)?.no||'Fakturované')+'</span>':'')})),{empty:'Vyžiadajte prvý dopyt od zákazníka.'})+
  '<h3 style="padding:14px 16px 6px">Rozvozové okruhy</h3>'+table([{h:'Vozidlo',k:'v'},{h:'Trasa',k:'r'},{h:'Priebeh',k:'p'},{h:'Tržby',k:'x'}],d.runs.slice().reverse().sort((a,b)=>(a.status==='running'?0:1)-(b.status==='running'?0:1)).slice(0,20).map(r=>({v:'<b>'+esc(E.V(r.vid)?.plate||'Vozidlo')+'</b><span class="sub">'+esc(E.P(r.did)?.n||'')+'</span>',r:r.stops.map(x=>esc(cn(x.node))).join(' → ')+'<span class="sub">'+kmf(r.km)+'</span>',p:regionalBadge(r.status)+'<span class="sub">'+r.completed+' / '+r.stops.length+' zastávok · '+(r.returned||0)+' vrátených paliet</span>',x:eur(r.earned??r.pay)})),{empty:'Zatiaľ žiadny rozvoz.'})+
  '<h3 style="padding:14px 16px 6px">Pravidelný rozvoz</h3>'+table([{h:'Zákazník',k:'n'},{h:'Doba',k:'d'},{h:'Cena',k:'p'},{h:'Plnenie',k:'x'}],d.contracts.slice().reverse().map(c=>({n:esc(c.client)+' '+regionalBadge(c.status),d:E.fmtDate(c.until),p:eur(c.price)+'/deň',x:c.done+' doručených · '+c.late+' neskoro · '+c.missed+' vynechaných'})),{empty:'Zmluva po dvoch včasných dodávkach a reputácii 65 %. Každý deň vznikne nová zásielka na sedem dní; vynechanie stojí 30 % sadzby.'})+regionalDepotPanel(city);
}
function regionalPlanModal(city){
  const vs=S().vehicles.filter(v=>E.regionalCapacity(v)),st={vid:vs.find(v=>!E.vehicleIssue(v)&&v.city&&E.countryOf(v.city)===E.countryOf(city))?.id||vs[0]?.id||0,did:0,ids:[],billing:'circuit',rate:null};
  const vehicles=()=>vs.map(v=>[v.id,v.plate+' · '+E.assetName(v)+(E.vehicleIssue(v)?' · '+E.vehicleIssue(v):' · '+cn(v.city))]);
  const drivers=()=>S().staff.filter(p=>p.role==='driver').map(p=>[p.id,p.n+(E.V(st.vid)&&E.driverFit(p,E.V(st.vid))?' · '+E.driverFit(p,E.V(st.vid)):'')]);
  const chooseDriver=()=>{const v=E.V(st.vid);st.did=v?(S().staff.find(p=>p.id===v.drv&&!E.driverFit(p,v))||S().staff.find(p=>!E.driverFit(p,v)))?.id||0:0;};
  chooseDriver();st.ids=E.regionalRecommend(city,st.vid,st.did);
  const rec=()=>{st.rate=null;st.ids=E.regionalRecommend(city,st.vid,st.did);};
  const quote=()=>E.regionalQuote(city,st.ids,st.vid,st.did,st.billing,st.rate);
  openModal({wide:true,title:'Plán regionálneho okruhu',sub:esc(cn(city)),body:()=>{
    const available=E.regionalList(city).shipments.filter(s=>s.status==='offer'&&s.due>S().t),q=quote(),v=E.V(st.vid),cap=E.regionalCapacity(v);
    return '<label class="f" for="regional-vehicle">Vozidlo</label><select id="regional-vehicle">'+calOptions(vehicles(),st.vid,'– vozidlo –')+'</select><label class="f" for="regional-driver">Vodič</label><select id="regional-driver">'+calOptions(drivers(),st.did,'– vodič –')+'</select>'+
    (cap?'<p class="hint">Nosnosť '+cap.kg+' kg · nákladový priestor '+nf1.format(cap.litres/1000)+' m³</p>':'<p class="hint">Potrebujete vhodné nákladové vozidlo.</p>')+
    '<div class="row sp wrap"><h3>Zásielky</h3><button class="btn sm" data-a="regional-recommend">Navrhnúť okruh</button></div>'+available.map(s=>'<label class="row" style="padding:9px 0;align-items:flex-start"><input type="checkbox" style="width:auto;min-height:0;flex:none" id="regional-shipment-'+s.id+'" data-regional-shipment="'+s.id+'" '+(st.ids.includes(s.id)?'checked':'')+'><span><b>'+esc(E.REGIONAL_TYPES[s.type].name)+'</b><br>'+esc(cn(s.from))+' → '+esc(cn(s.to))+' · '+s.kg+' kg / '+nf1.format(s.litres/1000)+' m³<span class="sub">Termín '+E.fmtT(s.due)+(s.contract?' · pevná zmluvná cena':'')+'</span></span></label>').join('')+
    '<label class="f" for="regional-billing">Účtovanie nezmluvných zásielok</label><select id="regional-billing">'+calOptions(Object.entries(E.REGIONAL_BILLING),st.billing,'')+'</select>'+
    (q.error?'<p class="err">'+esc(q.error)+'</p>':'<label class="f" for="regional-rate">Sadzba (€) · '+nf1.format(q.units)+' jednotiek</label><input id="regional-rate" type="number" step=".01" min=".01" value="'+(st.rate??q.recommended)+'" '+(q.market?'':'disabled')+'><p class="hint">Odporúčaná sadzba '+eur(q.recommended)+'; pevné zmluvné platby '+eur(q.fixedPay)+'.</p><div class="sum"><div><span>Tržby</span><b>'+eur(q.pay)+'</b></div><div><span>Náklady (odhad)</span><b>'+eur(q.est.cost)+'</b></div><div><span>Výsledok (odhad)</span><b class="'+(q.est.profit>=0?'ok':'bad')+'">'+eur(q.est.profit)+'</b></div><div><span>Dĺžka</span><b>'+kmf(q.order.km)+'</b></div><div><span>Max. náklad</span><b>'+q.peakKg+' / '+q.cap.kg+' kg · '+nf1.format(q.peakLitres/1000)+' / '+nf1.format(q.cap.litres/1000)+' m³</b></div><div><span>Návrat s rezervou</span><b>'+E.fmtT(q.end)+'</b></div></div><h3>Poradie zastávok</h3>'+table([{h:'Miesto',k:'n'},{h:'Obsluha',k:'ops'},{h:'Náklad po zastávke',k:'l'}],q.order.stops.map((x,i)=>({n:(i+1)+'. '+esc(cn(x.node)),ops:x.picks.length+' nakládok · '+x.drops.length+' vykládok'+(x.returned?' · '+Math.abs(x.returned)+' '+(x.returned>0?'prevzatých':'vrátených')+' paliet':''),l:x.kg+' kg · '+nf1.format(x.litres/1000)+' m³'}))));
  },foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="regional-dispatch" '+(quote().error?'disabled':'')+'>Vypraviť okruh</button>',change(t){
    if(t.id==='regional-vehicle'){st.vid=+t.value;chooseDriver();rec();}
    else if(t.id==='regional-driver'){st.did=+t.value;rec();}
    else if(t.id==='regional-billing'){st.billing=t.value;st.rate=null;}
    else if(t.id==='regional-rate'){const val=Number(t.value),q=E.regionalQuote(city,st.ids,st.vid,st.did,st.billing,val);if(q.error){MOD.err=q.error;st.rate=null;}else{st.rate=val;MOD.err='';}drawModal();return;}
    else if(t.dataset.regionalShipment){const id=+t.dataset.regionalShipment;st.ids=t.checked?[...new Set([...st.ids,id])]:st.ids.filter(x=>x!==id);st.rate=null;}else return;
    MOD.err='';drawModal();
  },act(a){if(a==='regional-recommend'){rec();MOD.err='';drawModal();}else if(a==='regional-dispatch'){const rate=$('#regional-rate')&&!$('#regional-rate').disabled?Number($('#regional-rate').value):st.rate;modalAct(()=>E.regionalDispatch(city,st.ids,st.vid,st.did,st.billing,rate));}}});
}
function regionalContractModal(city,type){
  const c=E.regionalContacts(city).find(x=>x.type===type);if(!c?.canSign)return toast('Zmluva nie je dostupná.','warn');
  openModal({title:'Denný rozvoz – '+esc(c.name),sub:esc(c.client),body:()=>'<p>Jedna zásielka denne počas siedmich dní. Prvá vznikne ihneď. Vynechaná zásielka znamená pokutu 30 % jej ceny; vozidlo prideľujete ručne.</p><label class="f" for="regional-contract-price">Dohodnutá cena za zásielku (€)</label><input id="regional-contract-price" type="number" step=".01" value="'+c.market+'"><p class="hint">Rozpätie '+eur(c.market*.65)+' – '+eur(c.market*1.35)+'</p>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="regional-sign">Podpísať</button>',act(a){if(a==='regional-sign')modalAct(()=>E.regionalSign(city,type,Number($('#regional-contract-price').value)));}});
}

function vZakazky() {
  const s = S(), t = tabs.zakazky;
  const tb = [['distribucia','Regionálna distribúcia',E.regionalList(regionalCity()).shipments.filter(s=>s.status==='offer'&&s.due>S().t).length],['male','Malé zákazky',E.smallOffers(regionalCity()).length],['lokalne','Lokálni zákazníci',s.market.orders.filter(o=>o.localKey&&!o.contractId).length],['vk', 'Výberové konania', (s.market.rfq || []).length], ['prenajom', 'Prenájom techniky', (s.market.rentals || []).length], ['zimna', 'Zimná údržba', (s.winter || []).filter(w => w.status === 'active').length + '/' + (s.market.winter || []).length], ['zmluvy', 'Rámcové zmluvy', (s.contracts || []).filter(c => !c.mkdRecurring&&c.status === 'active').length + '/' + (s.market.contracts || []).filter(c=>!c.mkdRecurring).length], ['prepravy', 'Prepravy', s.market.orders.filter(o => o.eq !== 'lowbed' && !o.intl).length], ['mkd', 'Medzinárodná', s.market.orders.filter(o => o.intl).length], ['mkdzmluvy','Pravidelné linky',(s.contracts||[]).filter(c=>c.mkdRecurring&&c.status==='active').length+'/'+(s.market.contracts||[]).filter(c=>c.mkdRecurring).length], ['technika', 'Prevoz techniky', s.market.orders.filter(o => o.eq === 'lowbed').length], ['stavby', 'Stavby – hodinové', s.market.sites.length]];
  let body;
  if(t==='distribucia'){body=regionalDistributionPanel();}
  else if(t==='male'){body=smallBusinessPanel();}
  else if(t==='lokalne'){body=startupLocalPanel();}
  else if(t==='mkdzmluvy'){body=mkdContractsPanel();}
  else if (t === 'prenajom') {
    const rented = s.machines.filter(m => m.status === 'rented');
    body = lockNote('prenajom') + machineHirePanel() + `<h3 style="padding:14px 16px 6px">Dopyty na vaše stroje</h3><p class="hint" style="padding:10px 16px;border-bottom:1px solid var(--line)">Stavebné firmy si chcú prenajať stroj bez strojníka. Odvoz a dovoz zabezpečí nájomca, platí denne. Stroj sa počas prenájmu opotrebúva a po návrate môže potrebovať servis. ${esc(E.season().n)}: ${E.season().k === 'zima' ? 'dopyt je nízky.' : 'dopyt je dobrý.'}</p>` +
      table([{ h: 'Nájomca', k: 'n' }, { h: 'Stroj', k: 'c' }, { h: 'Miesto', k: 'm' }, { h: 'Doba', k: 'd' }, { h: 'Cena', k: 'p', num: true }, { h: '', k: 'a', act: true }],
        (s.market.rentals || []).filter(r=>!r.small).map(r => { const fit = s.machines.filter(m => !m.hire && D.MI[m.model].cls === r.cls && m.status === 'idle' && m.city); return { n: `<b>${esc(r.client)}</b><span class="sub">ponuka platí do ${E.fmtT(r.exp)}</span>`, c: esc(D.NEED_N[r.cls]), m: cn(r.city), d: dni(r.days), p: `${eur(r.rd)}/deň<span class="sub">spolu ${eur(r.rd * r.days)}</span>`, a: fit.length ? `<select data-rent="${r.id}" style="width:auto;min-height:32px"><option value="">– stroj –</option>${fit.map(m => `<option value="${m.id}">${esc(E.assetName(m))} · ${cn(m.city)}</option>`).join('')}</select>` : '<span class="mute">nemáte voľný stroj</span>' }; }), { empty: 'Momentálne nikto nehľadá stroj na prenájom.' }) +
      (rented.length ? `<h3 style="padding:14px 16px 6px">Prenajaté stroje</h3>` + table([{ h: 'Stroj', k: 'n' }, { h: 'Nájomca', k: 'c' }, { h: 'Do', k: 'u' }, { h: 'Denne', k: 'p', num: true }], rented.map(m => ({ n: esc(E.assetName(m)), c: `${esc(m.rent.client)}<span class="sub">${cn(m.rent.city)}</span>`, u: E.fmtT(m.rent.until), p: eur(m.rent.rd) }))) : '');
  } else if (t === 'zimna') {
    const act = (s.winter || []).filter(w => w.status === 'active'), kitV = s.vehicles.filter(v => v.winter);
    body = lockNote('zimna') + `<p class="hint" style="padding:10px 16px;border-bottom:1px solid var(--line)">Zmluva so správou ciest na zimnú sezónu (do 31. marca). Za každé priradené vozidlo dostanete mesačne pohotovostný paušál, pri snežení a poľadovici v kraji vozidlá vyrážajú na posyp a pluhovanie a platí sa za hodinu. Vozidlo musí stáť voľné v danom kraji, inak pokuta 380 € za nevýjazd. Treba nákladné 12 t alebo sklápač so sypačom a radlicou (vozidlo → Sypač a radlica). Máte ${kitV.length} takých vozidiel.</p>` +
      (act.length ? `<h3 style="padding:14px 16px 6px">Moje zmluvy</h3>` + table([{ h: 'Objednávateľ', k: 'n' }, { h: 'Kraj', k: 'k' }, { h: 'Podmienky', k: 'p' }, { h: 'Plnenie', k: 'x' }, { h: 'Vozidlá v pohotovosti', k: 'v' }], act.map(w => ({ n: `<b>${esc(w.client)}</b><span class="sub">do ${E.fmtDate(w.until)}</span>`, k: `${KRAJ_N[w.kraj]}<span class="sub">teraz: ${E.WEATHER[(s.weather || {})[w.kraj] || 'jasno'].n.toLowerCase()}</span>`, p: `${eur(w.standby)}/mes. za vozidlo<span class="sub">${eur(w.rate)}/h pri výjazde</span>`, x: `${w.calls} výjazdov · ${Math.round(w.hours)} h<span class="sub">${w.missed} nevýjazdov</span>`, v: Array.from({ length: w.n }, (_, i) => `<select data-wv="${w.id}" data-i="${i}" style="min-height:32px;margin:2px 0"><option value="">– nepriradené –</option>${kitV.map(v => `<option value="${v.id}" ${w.vids[i] === v.id ? 'selected' : ''}>${esc(v.plate)}${v.city ? ' · ' + cn(v.city) : ''}${v.city && E.CITY[v.city].kraj !== w.kraj ? ' (mimo kraja)' : ''}</option>`).join('')}</select>`).join('') }))) : '') +
      `<h3 style="padding:14px 16px 6px">Ponuky</h3>` + table([{ h: 'Objednávateľ', k: 'n' }, { h: 'Kraj', k: 'k' }, { h: 'Vozidlá', k: 'c', num: true }, { h: 'Pohotovosť', k: 's', num: true }, { h: 'Hodinová sadzba', k: 'r', num: true }, { h: '', k: 'a', act: true }],
        (s.market.winter || []).map(w => ({ n: `<b>${esc(w.client)}</b><span class="sub">ponuka platí do ${E.fmtT(w.exp)}</span>`, k: KRAJ_N[w.kraj], c: w.n, s: `${eur(w.standby)}<span class="sub">mesačne za vozidlo</span>`, r: eur(w.rate), a: `<button class="btn sm pri" data-a="w-accept" data-id="${w.id}">Podpísať</button>` })), { empty: 'Zimnú údržbu vypisujú správy ciest od októbra do januára.' });
  } else if (t === 'vk') {
    const allRq=s.market.rfq||[],rq=allRq.filter(c=>!c.dedicated),res=s.rfqResults||[];
    body = lockNote('vk') + logRfqPanel(allRq) + (rq.length?`<p class="hint" style="padding:10px 16px;border-bottom:1px solid var(--line)">Veľkí odberatelia hľadajú dopravcu na dlhodobé pravidelné linky. Ponúknete cenu za jazdu, po uzávierke vyhrá najlepší pomer ceny a spoľahlivosti. Výhra = rámcová zmluva na každú linku (každý pracovný deň).</p>` +
      table([{ h: 'Odberateľ a náklad', k: 'n' }, { h: 'Trasa', k: 'r' }, { h: 'Rozsah', k: 'f' }, { h: 'Podmienky', k: 'c' }, { h: 'Odhad trhu', k: 'p', num: true }, { h: '', k: 'a', act: true }],
        rq.map(q => ({ n: `<b>${esc(q.client)}</b><span class="sub">${esc(q.title)} · ${tf(q.w)}</span>`, r: `${cn(q.from)} → ${cn(q.to)}<span class="sub">${kmf(q.km)}</span>`, f: `${q.lanes} ${q.lanes === 1 ? 'linka' : 'linky'} · ${q.weeks} týždňov<span class="sub">každý pracovný deň, uzávierka ${E.fmtT(q.deadline)}</span>`, c: `${esc(D.CATS[q.cls] ? D.CATS[q.cls].s : q.cls)} × ${q.lanes}<span class="sub">${esc(D.EQUIP[q.eq].split(' (')[0])} · spoľahlivosť od ${q.minRep} %</span>`, p: `${eur(q.base)}<span class="sub">za jazdu · ~${eur(q.base * 5 * q.weeks * q.lanes)} spolu</span>`, a: q.myBid ? badge('Ponuka ' + eur(q.myBid), 'pri') + ` <button class="btn sm" data-a="rfq" data-id="${q.id}">Zmeniť</button>` : `<button class="btn sm pri" data-a="rfq" data-id="${q.id}">Ponúknuť</button>` })), { empty: 'Momentálne neprebieha žiadne výberové konanie. Nové sa vypisujú priebežne.' }):'') +
      (res.length ? `<h3 style="padding:14px 16px 6px">Výsledky</h3>` + table([{ h: 'Odberateľ', k: 'n' }, { h: 'Vyhodnotené', k: 't' }, { h: 'Vaša ponuka', k: 'm', num: true }, { h: 'Víťaz', k: 'w' }, { h: '', k: 'r' }], res.slice(0, 10).map(r => ({ n: esc(r.client), t: E.fmtT(r.t), m: r.my ? eur(r.my) : '–', w: `${esc(r.won ? s.company.name : r.winner)}<span class="sub">${eur(r.won ? r.my : r.wprice)} · ${r.n} uchádzačov</span>`, r: r.won ? badge('Vyhrali ste', 'ok') : r.my ? badge('Neúspech', 'bad')+(r.reason?'<span class="sub">'+esc(r.reason)+'</span>':'') : badge('Bez ponuky') }))) : '');
  } else if (t === 'zmluvy') {
    const mine = (s.contracts || []).filter(c => !c.dedicated&&!c.mkdRecurring&&c.status === 'active');
    const vehOpts = c => `<option value="">– ručne –</option>` + s.vehicles.map(v => { const f = E.orderFit(Object.assign({}, v, { status: 'idle', city: v.city || s.company.hq }), c); return `<option value="${v.id}" ${c.vid === v.id ? 'selected' : ''} ${f && f !== 'Mimo mesta' ? 'disabled' : ''}>${esc(v.plate)} – ${esc(D.CATS[v.cat].s)}${f && f !== 'Mimo mesta' ? ' (' + f + ')' : ''}</option>`; }).join('');
    const drvOpts = c => { const sv = c.vid && E.V(c.vid), sd = sv && sv.drv && E.P(sv.drv); return `<option value="">${sd ? '– stály vodič auta: ' + esc(sd.n) + ' –' : c.vid ? '– auto nemá stáleho vodiča –' : '– ručne –'}</option>` + s.staff.filter(p => p.role === 'driver' || p.lic.includes('C1')).map(p => `<option value="${p.id}" ${c.did === p.id ? 'selected' : ''}>${esc(p.n)} (${p.lic.join(', ')})</option>`).join(''); };
    body = lockNote('zmluvy') + logContractPanel() + ((mine.length||(s.market.contracts||[]).some(c=>!c.dedicated&&!c.mkdRecurring))?`<p class="hint" style="padding:10px 16px;border-bottom:1px solid var(--line)">Rámcová zmluva = pravidelná preprava za vyššiu cenu. Jazda sa objaví 3 hodiny pred nakládkou. <b>Stále vozidlo je zmluvou zaviazané</b>: pravidelná jazda má prednosť a vozidlo smie (aj od autodispečera) brať len prepravy, po ktorých včas stihne nakládku. Ak sa uvoľní neskôr, jazdu prevezme samo. Vodiča netreba vyberať – jazdí stály vodič auta (iného vyberte len ak chcete). Nevypravená jazda = pokuta 30 % a pokles spoľahlivosti.</p>
    <h3 style="padding:14px 16px 6px">Moje zmluvy</h3>` + table([{ h: 'Klient a náklad', k: 'n' }, { h: 'Trasa', k: 'r' }, { h: 'Kedy', k: 'f' }, { h: 'Cena za jazdu', k: 'p', num: true }, { h: 'Plnenie', k: 'x' }, { h: 'Stále vozidlo', k: 'v' }, { h: 'Vodič', k: 'd' }, { h: '', k: 'a', act: true }],
      mine.map(c => ({ n: `<b>${esc(c.client)}</b><span class="sub">${esc(c.title)} · ${tf(c.w)}${c.adr ? ' · ADR' : ''}</span>`, r: `${cn(c.from)} → ${cn(c.to)}<span class="sub">${kmf(c.km)}</span>`, f: `${esc(c.freqN)}<span class="sub">nakládka o ${c.hour}:00 · do ${E.fmtDate(c.until)}</span>`, p: eur(c.pay), x: `${c.runs} jázd${c.missed ? ` · <b class="bad">${c.missed} zmeškaných</b>` : ''}`, v: `<select data-cv="${c.id}" style="min-width:150px">${vehOpts(c)}</select>`, d: `<select data-cd="${c.id}" style="min-width:150px">${drvOpts(c)}</select>`, a: `<button class="btn sm danger" data-a="c-cancel" data-id="${c.id}">Vypovedať</button>` })), { empty: 'Nemáte žiadnu rámcovú zmluvu.' }) +
      `<h3 style="padding:14px 16px 6px">Ponuky zmlúv</h3>` + table([{ h: 'Klient a náklad', k: 'n' }, { h: 'Trasa', k: 'r' }, { h: 'Kedy', k: 'f' }, { h: 'Trvanie', k: 'd' }, { h: 'Cena za jazdu', k: 'p', num: true }, { h: '', k: 'a', act: true }],
      (s.market.contracts || []).filter(c=>!c.dedicated&&!c.mkdRecurring).map(c => ({ n: `<b>${esc(c.client)}</b><span class="sub">${esc(c.title)} · ${tf(c.w)}${c.adr ? ' · ADR' : ''}</span>`, r: `${cn(c.from)} → ${cn(c.to)}<span class="sub">${kmf(c.km)}</span>`, f: `${esc(c.freqN)}<span class="sub">nakládka o ${c.hour}:00</span>`, d: `${c.weeks} týždňov<span class="sub">ponuka platí ${dur(c.exp - s.t)}</span>`, p: `<b>${eur(c.pay)}</b><span class="sub">~${eur(c.pay * c.days.length * c.weeks)} spolu</span>`, a: `<button class="btn sm pri" data-a="c-accept" data-id="${c.id}">Podpísať</button>` })), { empty: 'Nové ponuky zmlúv prichádzajú denne.' }):'');
  } else if (t === 'stavby') {
    const rows = s.market.sites.filter(s=>!s.small).slice().sort((a, b) => b.value - a.value).filter(x => !filters.kraj || E.CITY[x.city].kraj === filters.kraj).map(x => ({
      _click: 'site', _id: x.id,
      w: `<b>${esc(x.kind)}</b><span class="sub">${esc(x.client)}</span>`, c: `${cn(x.city)}<span class="sub">${esc(G.kraje.find(k => k.id === E.CITY[x.city].kraj).n)}</span>`,
      n: x.need === 'tipper' ? `${x.units}× sklápač 8x4` : D.NEED_N[x.need],
      r: `${dni(x.days)} × ${x.hours} h`, st: E.fmtT(x.startBy), p: `${eur(x.rate)}/h<span class="sub">spolu ~${eur(x.value)}</span>`, a: `<button class="btn sm pri" data-a="site" data-id="${x.id}">Ponuka</button>` }));
    body = filterBar(false) + table([{ h: 'Stavba', k: 'w' }, { h: 'Miesto', k: 'c' }, { h: 'Potrebná technika', k: 'n' }, { h: 'Rozsah', k: 'r' }, { h: 'Začiatok do', k: 'st' }, { h: 'Sadzba', k: 'p', num: true }, { h: '', k: 'a', act: true }], rows, { empty: 'Momentálne nie sú žiadne stavebné ponuky.' });
  } else {
    const intl=t==='mkd',tech=t==='technika';
    let list = s.market.orders.filter(o => !o.small&&(intl?o.intl:!o.intl&&tech===(o.eq==='lowbed')));
    const allCount=list.length;
    if (filters.cc && intl) list = list.filter(o => (o.cc || []).includes(filters.cc));
    if (intl&&filters.cargoDir)list=list.filter(o=>{const [from,to]=o.cc||[E.countryOf(o.from),E.countryOf(o.to)];return filters.cargoDir==='export'?from==='SK'&&to!=='SK':filters.cargoDir==='import'?to==='SK'&&from!=='SK':from!=='SK'&&to!=='SK'&&from!==to;});
    if (filters.eq&&!tech) list = list.filter(o => o.eq === filters.eq);
    if (filters.cargoGroup)list=list.filter(o=>E.freightGroup(o)===filters.cargoGroup);
    if (filters.kraj && !intl) list = list.filter(o => E.CITY[o.from]?.kraj === filters.kraj);
    if (filters.cargoReady)list=list.filter(o=>(!o.intl||s.company.euLicense)&&s.vehicles.some(v=>!E.orderFit(v,o)));
    if (filters.q) { const q = filters.q.toLowerCase(); list = list.filter(o => (o.title + ' ' + cn(o.from) + ' ' + cn(o.to) + ' ' + o.client+' '+(D.CARGO_GROUPS[E.freightGroup(o)]||'')).toLowerCase().includes(q)); }
    list.sort(filters.sort === 'perkm' ? (a, b) => b.pay / b.km - a.pay / a.km : filters.sort === 'km' ? (a, b) => a.km - b.km : filters.sort === 'exp' ? (a, b) => a.exp - b.exp : (a, b) => b.pay - a.pay);
    const pageSize=36,pages=Math.max(1,Math.ceil(list.length/pageSize)),page=Math.min(pages-1,Math.max(0,filters.cargoPage||0)),visible=list.slice(page*pageSize,(page+1)*pageSize);
    const pager=`<div class="cargo-pages"><span>${list.length?nf0.format(page*pageSize+1)+'–'+nf0.format(Math.min(list.length,(page+1)*pageSize))+' z ':''}${nf0.format(list.length)} ponúk · celkom ${nf0.format(allCount)}</span><div class="row"><button class="btn sm" data-a="cargo-page" data-v="${page-1}" ${page===0?'disabled':''}>Predošlá</button><span>${page+1} / ${pages}</span><button class="btn sm" data-a="cargo-page" data-v="${page+1}" ${page>=pages-1?'disabled':''}>Ďalšia</button></div></div>`;
    const rows = visible.map(o => {
      const fit = (!o.intl||s.company.euLicense)&&s.vehicles.some(v => !E.orderFit(v, o));
      E.ensureTerms(o);
      return { _click: 'order', _id: o.id, w: `<b>${esc(o.title)}</b>${o.worldId ? ' ' + badge('Regionálna operácia', 'warn') : ''}${o.contractId ? ' ' + badge('Zmluva', 'pri') : ''}${o.adr ? ' ' + badge('ADR', 'warn') : ''}${o.hot ? ' ' + badge('Expres', 'bad') : ''}${o.peak ? ' ' + badge('Sezóna', 'ok') : ''}${o.flex ? ' ' + badge('Aj vlakom', '') : ''}${o.ferry ? ' ' + badge('Trajekt', 'pri') : ''}${o.grp || o.lh ? ' ' + badge('Sklad', 'pri') : ''}<span class="sub">${esc(D.CARGO_GROUPS[E.freightGroup(o)]||'Tovar')} · ${esc(o.client)} · <span class="payer p${o.payer}" title="${esc(E.PAYER[o.payer].n)}">${o.payer}</span> splatnosť ${o.terms} dní</span>`, r: `${o.intl ? `<span class="cc">${o.cc[0]}</span> ` : ''}${cn(o.from)} → ${o.intl ? `<span class="cc">${o.cc[1]}</span> ` : ''}${cn(o.to)}<span class="sub">${kmf(o.km)}${o.intl ? ' · ' + nf2.format(o.pay / o.km) + ' €/km' : ''}</span>`, eq: `${esc(D.EQUIP[o.eq].split(' (')[0])}<span class="sub">${tf(o.w)} · ${esc(o.cls === 'lowbed' ? 'podvalník' : D.CATS[o.cls].s)}</span>`, dh: o.mkdRecurring?E.fmtT(o.dueAt):`${o.dh} h<span class="sub">od prijatia</span>`, ex: dur(o.exp - s.t), p: `<b>${eur(o.pay)}</b><span class="sub">${nf2.format(o.pay / o.km)} €/km</span>`, a: `<button class="btn sm ${fit ? 'pri' : ''}" data-a="order" data-id="${o.id}">Ponuka</button>` };
    });
    const lic = s.company.euLicense, pend = s.company.euLicensePending;
    const head = intl ? lockNote('mkd') + `<div class="mkd-head"><div class="grow"><b>Medzinárodná doprava</b><span>27 štátov EÚ · vývoz, dovoz a prepravy medzi štátmi. Modelové cestné a trajektové spojenia. Zahraničné diéty ${eur(D.DIET_ABROAD)} za deň. Náklady a mýto sa počítajú podľa hernej trasy.</span></div>${!E.unlocked('mkd') ? badge('🔒 Od úrovne ' + E.FEATURES.mkd[0], '') : lic ? badge('Licencia Spoločenstva: platná', 'ok') : pend ? badge('Licencia sa vybavuje do ' + E.fmtDate(pend), 'warn') : `<button class="btn pri" data-a="eulic">Požiadať o licenciu Spoločenstva (${eur(D.EU_LICENSE.price)})</button>`}</div>` : '';
    const controls=`<div class="toolbar cargo-toolbar"><input type="search" id="fq" placeholder="Hľadať tovar, mesto, klienta" value="${esc(filters.q)}" class="grow"><select id="fgroup" aria-label="Kategória nákladu"><option value="">Všetky kategórie</option>${Object.entries(D.CARGO_GROUPS).filter(([k])=>!tech||k==='machines').map(([k,n])=>`<option value="${k}" ${filters.cargoGroup===k?'selected':''}>${esc(n)}</option>`).join('')}</select>
    ${!tech?`<select id="feq" aria-label="Výbava"><option value="">Všetky výbavy</option>${Object.entries(D.EQUIP).filter(([k])=>intl||k!=='lowbed').map(([k,n])=>`<option value="${k}" ${filters.eq===k?'selected':''}>${esc(n)}</option>`).join('')}</select>`:''}
    ${intl?`<select id="fcc" aria-label="Štát"><option value="">Všetky štáty</option>${Object.entries(D.COUNTRIES).filter(([k])=>k!=='SK').sort((a,b)=>a[1].n.localeCompare(b[1].n,'sk')).map(([k,c])=>`<option value="${k}" ${filters.cc===k?'selected':''}>${esc(c.n)}</option>`).join('')}</select><select id="fcargodir" aria-label="Smer"><option value="">Všetky smery</option>${[['export','Vývoz zo SR'],['import','Dovoz do SR'],['cross','Medzi zahraničnými štátmi']].map(([k,n])=>`<option value="${k}" ${filters.cargoDir===k?'selected':''}>${n}</option>`).join('')}</select>`:`<select id="fkraj" aria-label="Kraj nakládky"><option value="">Všetky kraje</option>${G.kraje.map(k=>`<option value="${k.id}" ${filters.kraj===k.id?'selected':''}>${esc(k.n)}</option>`).join('')}</select>`}
    <select id="fsort" aria-label="Zoradenie">${[['pay','Najvyššia cena'],['perkm','Najlepšie €/km'],['km','Najkratšie'],['exp','Čoskoro vyprší']].map(([k,n])=>`<option value="${k}" ${filters.sort===k?'selected':''}>${n}</option>`).join('')}</select><label class="cargo-ready"><input type="checkbox" id="fcargoready" ${filters.cargoReady?'checked':''}> Voľné vhodné vozidlo</label><button class="btn sm" data-a="cargo-clear">Zrušiť filtre</button></div>`;
    body = head + controls + pager + table([{ h: 'Náklad', k: 'w' }, { h: 'Trasa', k: 'r' }, { h: 'Výbava a hmotnosť', k: 'eq' }, { h: 'Doručiť do', k: 'dh' }, { h: 'Platnosť', k: 'ex' }, { h: 'Cena', k: 'p', num: true }, { h: '', k: 'a', act: true }], rows, { empty: 'Filtru nevyhovuje žiadna zákazka.' }) + (pages>1?pager:'');
  }
  return `<div class="vh"><div><h1>Zákazky</h1><p>Burza prepráv, prevozov techniky a hodinových prác na stavbách. Ponuky sa priebežne obmieňajú.</p></div></div>
  ${t==='prepravy'?fleetGroupPanel():''}
  <section class="card">${sectionTabs('zakazky',tb,t)}${body}</section>`;
}
function filterBar(withEq) {
  return `<div class="toolbar">${withEq ? `<input type="search" id="fq" placeholder="Hľadať mesto, náklad, klienta" value="${esc(filters.q)}" class="grow"><select id="feq"><option value="">Všetky výbavy</option>${['express', 'dry', 'curtain', 'reefer', 'tipper'].map(k => `<option value="${k}" ${filters.eq === k ? 'selected' : ''}>${esc(D.EQUIP[k])}</option>`).join('')}</select>` : ''}
  <select id="fkraj"><option value="">Všetky kraje</option>${G.kraje.map(k => `<option value="${k.id}" ${filters.kraj === k.id ? 'selected' : ''}>${esc(k.n)}</option>`).join('')}</select>
  ${withEq !== false || true ? `<select id="fsort"><option value="pay" ${filters.sort === 'pay' ? 'selected' : ''}>Najvyššia cena</option><option value="perkm" ${filters.sort === 'perkm' ? 'selected' : ''}>Najlepšie €/km</option><option value="km" ${filters.sort === 'km' ? 'selected' : ''}>Najkratšie</option><option value="exp" ${filters.sort === 'exp' ? 'selected' : ''}>Čoskoro vyprší</option></select>` : ''}</div>`;
}
function siteStatus(st) {
  if (st.status === 'done') return badge('Dokončená', 'ok');
  if (st.status === 'cancelled') return badge('Zrušená', 'bad');
  if (st.status === 'running') return badge(E.isWorkday(S().t) && E.minOfDay(S().t) >= 420 && E.minOfDay(S().t) < 420 + st.hours * 60 + 30 ? 'Pracuje sa' : 'Prebieha', 'ok');
  return E.siteReady(st) ? badge('Pripravená na začatie', 'pri') : badge('Čaká na techniku', 'warn');
}
function vStavby() {
  const s = S();
  const rows = s.sites.slice().reverse().map(st => {
    let res = '';
    if (st.need === 'tipper') res = st.res.tippers.map(id => { const v = E.V(id); return v ? plateH(v.plate) : ''; }).join(' ');
    else { const m = E.MA(st.res.mid), o = E.P(st.res.op); res = `${m ? esc(E.assetName(m)) : '–'}<span class="sub">${o ? esc(o.n) : ''}</span>`; }
    return { w: `<b>${esc(st.kind)}</b><span class="sub">${esc(st.client)}</span>`, c: cn(st.city), r: res, st: siteStatus(st), d: `${st.workedDays} / ${st.days}<span class="sub">${nf1.format(st.hoursTotal)} h</span>`, e: eur(st.earned), a: (st.status === 'accepted' || st.status === 'running') ? `<button class="btn sm" data-a="s3d" data-k="site" data-id="${st.id}">3D</button> <button class="btn sm" data-a="sitefocus" data-id="${st.id}">Na mape</button> <button class="btn sm danger" data-a="sitecancel" data-id="${st.id}">Zrušiť</button>` : '' };
  });
  return `<div class="vh"><div><h1>Stavby</h1><p>Hodinové zákazky: pracuje sa v pracovné dni od 7:00. Fakturuje sa každý deň podľa odpracovaných hodín.</p></div><a class="btn pri" href="#zakazky" data-a="tab" data-g="zakazky" data-v="stavby">Nové stavby</a></div>
  <section class="card"><div class="bd np">${table([{ h: 'Stavba', k: 'w' }, { h: 'Miesto', k: 'c' }, { h: 'Nasadenie', k: 'r' }, { h: 'Stav', k: 'st' }, { h: 'Dni', k: 'd' }, { h: 'Fakturované', k: 'e', num: true }, { h: '', k: 'a', act: true }], rows, { empty: 'Zatiaľ nemáte žiadnu stavebnú zákazku. Nájdete ich v module Zákazky → Stavby.' })}</div></section>`;
}
const fleetCategory={};
function fleetTable(tab,cols,rows,opts){
  if(!rows.length)return table(cols,rows,opts);
  const groups=new Map();
  for(const row of rows){
    const a=tab==='vozidla'?E.V(row._id):tab==='stroje'?E.MA(row._id):E.T(row._id),m=E.model(a);
    const category=tab==='vozidla'?E.fleetVehicleType(a):
      tab==='stroje'?(D.MCLS_N[m.cls]||'Ostatné stroje'):
      (m.drawbar?'Prívesy · ':'Návesy · ')+(D.EQUIP[m.eq?.find(k=>k!=='dry')||'dry']||m.spec);
    if(!groups.has(category))groups.set(category,[]);
    groups.get(category).push(row);
  }
  const names=[...groups.keys()].sort((a,b)=>a.localeCompare(b,'sk'));
  const current=groups.has(fleetCategory[tab])?fleetCategory[tab]:'';
  const filter='<div class="bd"><label class="f" for="fleet-category">Kategória</label><select id="fleet-category"><option value="">Všetky ('+rows.length+')</option>'+
    names.map(n=>'<option value="'+esc(n)+'" '+(n===current?'selected':'')+'>'+esc(n)+' ('+groups.get(n).length+')</option>').join('')+'</select></div>';
  return filter+names.filter(n=>!current||current===n).map(n=>'<div class="bd"><h3>'+esc(n)+' · '+groups.get(n).length+'</h3></div>'+table(cols,groups.get(n),opts)).join('');
}
function vFlotila() {
  const s = S(), t = tabs.flotila;
  const tb = [['vozidla', 'Vozidlá', s.vehicles.length], ['navesy', 'Návesy', s.trailers.length], ['stroje', 'Stroje', s.machines.length]];
  let body;
  if (t === 'vozidla') {
    body = fleetTable(t,[{ h: 'Vozidlo', k: 'v' }, { h: 'Model', k: 'm' }, { h: 'Výbava', k: 'e' }, { h: 'Vodič', k: 'd' }, { h: 'Poloha', k: 'l' }, { h: 'Stav', k: 's' }, { h: 'Servis', k: 'w' }, { h: 'STK do', k: 'k' }],
      s.vehicles.map(v => { const e = E.equipOf(v), p = E.P(v.drv), w = E.wearOf(v), iss = v.status === 'idle' && E.vehicleIssue(v); const stkD = (v.stk - s.t) / 1440;
        return { _click: 'vehdet', _id: v.id, v: `<div class="row" style="flex-wrap:nowrap">${ic3(v)}${plateH(v.plate)}</div>`, m: `${esc(E.assetName(v))}<span class="sub">${(v.cat==='tipper'?E.fleetVehicleType(v):D.CATS[v.cat].s)}${v.year < 2027 ? ' · ' + v.year : ''} · ${kmf(v.odo)}</span>`, e: (v.cat === 'tractor'||e.trailer) ? (e.trailer ? `${esc(E.model(e.trailer).brand)}<span class="sub">${plateH(e.trailer.plate)}</span>` : '<span class="warn">bez návesu</span>') : `${esc(v.body ? D.BODIES[v.body].n : (v.cat==='tipper'?E.fleetVehicleType(v):D.CATS[v.cat].s))}<span class="sub">do ${tf(e.pay)}</span>`, d: p ? esc(p.n) : '<span class="warn">Bez vodiča</span>', l: v.city ? cn(v.city) : 'na ceste', s: badge(iss || (v.job ? E.jobLabel(E.J(v.job)) : E.statusText(v)), iss ? 'bad' : v.status === 'idle' ? 'ok' : v.status === 'job' ? 'pri' : 'warn'), w: `${bar(w, wearTone(w))}<span class="sub">${Math.round(w)} %</span>`, k: `<span class="${stkD < 0 ? 'bad' : stkD < 21 ? 'warn' : ''}">${E.fmtDate(v.stk)}</span>` }; }),
      { empty: 'Nemáte žiadne vozidlá. Kúpte ich u predajcov alebo v bazári.' });
  } else if (t === 'navesy') {
    body = fleetTable(t,[{ h: 'Náves', k: 'v' }, { h: 'Model', k: 'm' }, { h: 'Typ', k: 'e' }, { h: 'Ťahač', k: 'd' }, { h: 'Poloha', k: 'l' }, { h: 'Servis', k: 'w' }, { h: 'STK do', k: 'k' }],
      s.trailers.map(tr => { const m = E.model(tr), w = E.wearOf(tr), on = tr.on && E.V(tr.on); return { _click: 'trldet', _id: tr.id, v: `<div class="row" style="flex-wrap:nowrap">${ic3(tr)}${plateH(tr.plate)}</div>`, m: esc(m.brand + ' ' + m.model), e: `${esc(m.spec)}<span class="sub">do ${tf(m.pay)}</span>`, d: on ? plateH(on.plate) : '<span class="mute">odpojený</span>', l: tr.city ? cn(tr.city) : on && on.city ? cn(on.city) : 'na ceste', w: `${bar(w, wearTone(w))}<span class="sub">${Math.round(w)} %</span>`, k: E.fmtDate(tr.stk) }; }), { empty: 'Nemáte žiadne návesy.' });
  } else {
    body = fleetTable(t,[{ h: 'Stroj', k: 'v' }, { h: 'Typ', k: 'e' }, { h: 'Strojník', k: 'd' }, { h: 'Poloha', k: 'l' }, { h: 'Stav', k: 's' }, { h: 'Motohodiny', k: 'h', num: true }, { h: 'Servis', k: 'w' }],
      s.machines.map(m => { const mm = E.model(m), o = E.P(m.op), w = E.wearOf(m); return { _click: 'machdet', _id: m.id, v: `<div class="row" style="flex-wrap:nowrap">${ic3(m)}<span><b>${esc(mm.brand + ' ' + mm.model)}</b><span class="sub">v. č. ${esc(m.serial)}${m.hire?' · prenájom do '+E.fmtT(m.hire.until):''}</span></span></div>`, e: `${esc(mm.spec)}<span class="sub">${mm.drive ? 'vlastný pojazd ' + mm.drive + ' km/h' : 'preprava na podvalníku'}</span>`, d: o ? esc(o.n) : '–', l: m.city ? cn(m.city) : 'v preprave', s: badge(E.statusText(m), m.status === 'idle' ? 'ok' : m.status === 'site' ? 'pri' : 'warn'), h: nf0.format(m.mth), w: `${bar(w, wearTone(w))}<span class="sub">${Math.round(w)} %</span>` }; }), { empty: 'Nemáte žiadne stroje. Rýpadlá predáva Stavebné stroje Zvolen.' });
  }
  return `<div class="vh"><div><h1>Vozový park</h1><p>Kliknite na riadok pre detail: vodič, náves, servis, STK, presun alebo predaj.</p></div><div class="row wrap"><button class="btn" data-a="hire-machine">Prenajať stroj</button><a class="btn pri" href="#predajcovia">Kúpiť vozidlo</a></div></div>
  <section class="card">${sectionTabs('flotila',tb,t)}${body}</section>`;
}
const trB = p => { const t = p && p.tr && E.TRAITS[p.tr]; return t ? `<span class="trait tr-${p.tr}" title="${esc(t.d)}">${esc(t.n)}</span>` : ''; };
function dotmCard() {
  const s = S(), d = (s.dotm || [])[0];
  const hist = (s.dotm || []).slice(1, 6);
  const ret = (s.retired || []).slice(0, 4), old = s.staff.filter(p => p.retire || (p.age || 0) >= 62);
  return `<section class="card" style="margin-bottom:16px"><div class="hd"><h2>Vodič mesiaca</h2>${d ? `<span class="mute">${esc(d.m)}</span>` : ''}</div><div class="bd">
    ${d ? `<div class="dotm"><div class="dotm-cup">🏆</div><div class="grow"><b>${esc(d.n)}</b><span class="mute">tržby ${eur(d.rev)} · ${d.jobs} jázd · ${d.late ? d.late + ' meškaní' : 'bez meškania'}</span></div>${d.rewarded ? `<span class="badge ok">Odmenený ${eur(d.rewarded)}</span>` : `<div class="row" style="gap:6px"><button class="btn sm" data-a="dotm" data-id="150">Odmena 150 €</button><button class="btn sm pri" data-a="dotm" data-id="300">Odmena 300 €</button></div>`}</div>` : '<p class="mute">Vodič mesiaca sa vyhlasuje vždy 1. v mesiaci podľa tržieb a dochvíľnosti za minulý mesiac.</p>'}
    ${hist.length ? `<p class="hint" style="margin-top:10px">Predtým: ${hist.map(h => `${esc(h.m)} – ${esc(h.n)}`).join(' · ')}</p>` : ''}
    ${old.length ? `<p class="hint warn" style="margin-top:8px">Blíži sa dôchodok: ${old.map(p => `${esc(p.n)} (${p.age} r.${p.retire ? ', odchádza ' + E.fmtDate(p.retire) : ''})`).join(', ')}. Do dôchodku sa odchádza v 64 rokoch.</p>` : ''}
    ${ret.length ? `<p class="hint" style="margin-top:6px">V dôchodku: ${ret.map(r => `${esc(r.n)} (${String(r.years).replace('.', ',')} r. vo firme)`).join(', ')}</p>` : ''}
  </div></section>`;
}
function managementSettings(){
  const v=E.managementInfo().policy,mode=[['manual','Ručne – bez návrhov'],['approval','Návrhy na schválenie'],['auto','Automaticky v rámci limitov']];
  openModal({title:'Poverenia a finančné limity',body:()=>`<div class="cal-form"><label>Ekonóm – subdodávky<select id="mg-sub">${calOptions(mode,v.subMode,'')}</select></label><label>Stavbyvedúci – vlastné čaty<select id="mg-crew">${calOptions(mode,v.crewMode,'')}</select></label><label>Limit jedného rozhodnutia (€)<input id="mg-max" type="number" min="0" max="1000000000" value="${v.maxOrder}"></label><label>Mesačný limit (€)<input id="mg-month" type="number" min="0" max="1000000000" value="${v.monthLimit}"></label><label>Min. hotovostná rezerva (€)<input id="mg-reserve" type="number" min="0" max="1000000000" value="${v.reserve}"></label></div><p class="hint">Limity sa vzťahujú len na automaticky prijaté nové záväzky (pri čatách odhad materiálu a prevádzky). Už existujúce subdodávateľské záväzky sa odpočítajú od hotovosti. Staršie projekty bez rozpočtu, nízka marža a prekročené limity vždy vyžadujú váš súhlas. Žiadny automatický nákup techniky ani nábor.</p>`,foot:()=>`<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="m-ok">Uložiť</button>`,act(a){if(a==='m-ok')modalAct(()=>{const n=id=>{const el=$('#'+id);return el.value.trim()===''?NaN:Number(el.value);};return E.setManagement({subMode:$('#mg-sub').value,crewMode:$('#mg-crew').value,maxOrder:n('mg-max'),monthLimit:n('mg-month'),reserve:n('mg-reserve')});});}});
}
function managementShift(id){
  const p=E.P(id);if(!p)return;
  openModal({title:'Pracovná zmena – '+esc(p.n),body:()=>`<div class="cal-form"><label>Zmena<select id="mg-shift">${calOptions(Object.entries(E.OFFICE_SHIFTS),p.officeShift||'always','')}</select></label></div><p class="hint">Ovplyvňuje dostupnosť kancelárskych a dielenských automatík. Rozpracované jazdy, servisné zákazky a práca stavebnej čaty sa neprerušia.</p>`,foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="m-ok">Uložiť</button>',act(a){if(a==='m-ok')modalAct(()=>E.setOfficeShift(id,$('#mg-shift').value));}});
}
function managementPanel(){
  const m=E.managementInfo(),pending=m.requests.filter(r=>r.status==='pending'),mode={manual:'Ručne',approval:'Na schválenie',auto:'Automaticky'};
  const roles=m.roles.map(({job,staff,available})=>`<div class="offc"><b>${esc(E.OFFICE[job].n)} ${badge(available.length+' / '+staff.length,available.length?'ok':staff.length?'warn':'')}</b><span class="mute">${esc(E.OFFICE[job].d)}</span>${staff.map(p=>`<div class="row wrap sp"><div><b>${esc(p.n)}</b><span class="sub">${esc(E.OFFICE_SHIFTS[p.officeShift||'always'])} · ${p.absent?'Neprítomný':p.busy?'Obsadený':E.officeOnDuty(p)?'Na zmene':'Mimo zmeny'}</span></div><button class="btn sm" data-a="mg-shift" data-id="${p.id}">Zmena</button></div>`).join('')||'<span class="sub">Bez pracovníka</span>'}${job==='garazmajster'?'<button class="btn sm" data-a="work-tab" data-v="schvalenie">Servisné žiadosti</button>':job==='skladnik'?'<button class="btn sm" data-a="work-tab" data-v="sklad">Sklad</button>':job==='dispecer'?'<a class="btn sm" href="#dispecing">Dispečing</a>':''}</div>`).join('');
  const requests=table([{h:'Žiadosť',k:'n'},{h:'Navrhol',k:'e'},{h:'Odhad / záväzok',k:'p',num:true},{h:'Marža po rezerve',k:'m'},{h:'Stav',k:'s'},{h:'',k:'a',act:true}],[...pending,...m.requests.filter(r=>r.status!=='pending').slice(0,100)].map(r=>({n:`<b>${esc(r.project)}</b><span class="sub">${esc(r.phase)} · ${esc(r.name)}</span>`,e:esc(r.employee),p:`${eur(r.price)}${r.kind==='crew'?'<span class="sub">materiál a prevádzka '+eur(r.cash)+'</span>':''}`,m:r.margin==null?'–':nf1.format(r.margin)+' %',s:badge({pending:'Na schválenie',approved:'Schválené',declined:'Zamietnuté',obsolete:'Neaktuálne'}[r.status],r.status==='approved'?'ok':r.status==='pending'?'warn':'')+`<span class="sub">${esc(r.reason||E.fmtT(r.expires))}</span>`,a:r.status==='pending'?`<button class="btn sm pri" data-a="mg-approve" data-id="${r.id}">Schváliť</button> <button class="btn sm" data-a="mg-decline" data-id="${r.id}">Zamietnuť</button>`:''})),{empty:'Zatiaľ bez návrhov. Nastavte poverenia a prijmite ekonóma alebo stavbyvedúceho.'});
  const risks=S().projects.filter(p=>p.status==='active'&&p.src!=='own').map(p=>E.projectEconomy(p)).filter(q=>q.risk==='low'||q.risk==='loss');
  const warning=risks.length?`<div class="bd"><h2>Stavby pod cieľovou maržou</h2>${risks.map(q=>`<div class="row wrap sp"><b>${esc(q.name)}</b><span class="${q.risk==='loss'?'bad':'warn'}">${eur(q.stressProfit)} po rezerve · marža ${nf1.format(q.stressProfit/q.planRevenue*100)} % / cieľ ${q.target} %</span></div>`).join('')}<a class="btn sm" href="#projekty">Preveriť stavby</a></div>`:'';
  return `<div class="bd"><div class="row wrap sp"><div><h2>Vedenie a delegovanie</h2><p class="hint">Dostupní pracovníci rovnakej pozície sa zastupujú. Kontrola stavieb každú hernú hodinu.</p></div><div class="row wrap"><button class="btn" data-a="clerk-recruit">Nábor</button><button class="btn" data-a="mg-settings">Poverenia a limity</button><button class="btn pri" data-a="mg-now">Skontrolovať teraz</button></div></div><div class="log-metrics"><div><span>Subdodávky</span><b>${mode[m.policy.subMode]}</b></div><div><span>Vlastné čaty</span><b>${mode[m.policy.crewMode]}</b></div><div><span>Automatické záväzky tento mesiac</span><b>${eur(m.spent)} / ${eur(m.policy.monthLimit)}</b></div><div><span>Záväzky stavieb</span><b>${eur(m.commitments)}</b></div></div><p class="hint">Hotovostná rezerva ${eur(m.policy.reserve)} · limit rozhodnutia ${eur(m.policy.maxOrder)}${m.last?' · posledná kontrola '+E.fmtT(m.last.t):''}</p></div><div class="offgrid">${roles}</div>${warning}<div class="bd"><h2>Schvaľovanie a história (${pending.length} otvorených)</h2></div>${requests}`;
}
function vZamestnanci() {
  const s = S(), t = tabs.zamestnanci;
  const tb = [['vodici', 'Vodiči', s.staff.filter(p => p.role === 'driver').length], ['strojnici', 'Strojníci', s.staff.filter(p => E.isOp(p)).length], ['kancelaria', 'Kancelária a dielňa', s.staff.filter(p => p.role === 'office').length], ['delegovanie','Delegovanie',E.managementInfo().requests.filter(r=>r.status==='pending').length], ['nabor', 'Nábor', s.market.cand.length]];
  const deploy = p => {
    if (p.absent) return badge({ skolenie: 'Školenie', pn: 'PN', dovolenka: 'Dovolenka' }[p.absent.k] + ' do ' + E.fmtT(p.absent.until, false), p.absent.k === 'pn' ? 'bad' : 'warn') + (p.absent.course ? `<span class="sub">${esc(D.TRAINING[p.absent.course].n)}</span>` : '');
    if (!p.busy) { const v = s.vehicles.find(x => x.drv === p.id), m = s.machines.find(x => x.op === p.id); return v ? `<span class="mute">stály na</span> ${plateH(v.plate)}` : m ? `<span class="mute">stály na</span> ${esc(E.model(m).brand + ' ' + E.model(m).model)}` : '<span class="mute">bez pridelenia</span>'; }
    if (p.busy.startsWith('job:')) { const j = E.J(+p.busy.slice(4)); return j && j.vid ? `${plateH(E.V(j.vid).plate)} <span class="sub">${esc(E.jobLabel(j))}</span>` : 'jazda'; }
    if (p.busy.startsWith('proj:')) { const pr = E.P_(+p.busy.slice(5)); return pr ? `Projekt ${esc(cn(pr.city))}<span class="sub">${esc(pr.n)}</span>` : 'projekt'; }
    const st = E.SITE(+p.busy.slice(5)); return st ? `Stavba ${esc(cn(st.city))}<span class="sub">${esc(st.kind)}</span>` : 'stavba';
  };
  let body;
  if(t==='delegovanie')body=managementPanel();
  else if (t === 'kancelaria') {
    const off = s.staff.filter(p => p.role === 'office');
    const eff = Object.entries(E.OFFICE).map(([k, o]) => { const n = E.officeN(k); return `<div class="offc"><b>${esc(o.n)} <span class="badge ${n ? 'ok' : ''}">${n}</span></b><span class="mute">${esc(o.d)}</span>${k === 'dispecer' ? `<span class="sub">Kapacita autodispečera: ${E.autoCap()} vozidiel z ${s.vehicles.length}</span>` : k === 'uctovnicka' && !n ? '<span class="sub warn">Bez účtovníčky platíte externé účtovníctvo (250 € + 0,5 % tržieb mesačne).</span>' : k === 'mechanik' && n && E.cLv('dielna') < 1 ? '<span class="sub warn">Mechanici potrebujú dielňu v areáli.</span>' : k==='skladnik' ? '<button class="btn sm" data-a="work-tab" data-v="sklad">Sklad a nastavenia</button>' : k==='garazmajster' ? '<button class="btn sm" data-a="work-tab" data-v="schvalenie">Žiadosti o servis</button>' : ''}</div>`; }).join('');
    body = `<div class="offgrid">${eff}</div>` + table([{ h: 'Meno', k: 'n' }, { h: 'Pozícia', k: 'j' }, { h: 'Hodnotenie', k: 's' }, { h: 'Spokojnosť', k: 'm' }, { h: 'Mzda', k: 'w', num: true }, { h: '', k: 'a', act: true }],
      off.map(p => { const mk = E.marketSalary(p), m = Math.round(p.mor); return { n: `<b>${esc(p.n)}</b> ${trB(p)}<span class="sub">${p.age} rokov · od ${E.fmtDate(p.hired)}</span>${p.absent ? badge({ pn: 'PN', dovolenka: 'Dovolenka', skolenie: 'Školenie', zakaz: 'Zákaz' }[p.absent.k] || 'Neprítomný', 'warn') : ''}`, j: esc((E.OFFICE[p.job] || {}).n || ''), s: `<span class="warn">${stars(p.sk)}</span>`, m: `${bar(m, m < 40 ? 'bad' : m < 60 ? 'warn' : 'ok')}<span class="sub">${m} %</span>`, w: `${eur(p.sal)}<span class="sub">trh ${eur(mk)}</span>`, a: `<button class="btn sm" data-a="st-rew" data-id="${p.id}">Odmena</button><button class="btn sm" data-a="st-raise" data-id="${p.id}">Zvýšiť mzdu</button><button class="btn sm danger" data-a="fire" data-id="${p.id}">Prepustiť</button>` }; }),
      { empty: 'Zatiaľ nemáte kancelárskych zamestnancov ani mechanikov. Nájdete ich v karte Nábor.' });
  } else if (t === 'nabor') {
    body = table([{ h: 'Uchádzač', k: 'n' }, { h: 'Pozícia', k: 'r' }, { h: 'Oprávnenia', k: 'l' }, { h: 'Hodnotenie', k: 's' }, { h: 'Mzda', k: 'w', num: true }, { h: '', k: 'a', act: true }],
      s.market.cand.map(p => ({ n: `<b>${esc(p.n)}</b> ${trB(p)}<span class="sub">${p.age} rokov${p.tr ? ' · ' + esc(E.TRAITS[p.tr].d) : ''}</span>`, r: p.role === 'office' ? esc(E.OFFICE[p.job].n) : p.role === 'driver' ? 'Vodič' : 'Strojník', l: p.role === 'office' ? '<span class="mute">–</span>' : lics(p), s: `<span class="warn">${stars(p.sk)}</span>`, w: `${eur(p.sal)}<span class="sub">mesačne</span>`, a: `<button class="btn sm pri" data-a="hire" data-id="${p.id}">Prijať</button>` })), { empty: 'Noví uchádzači prídu v pondelok.' });
    const adB = (k, n) => { const busy = (s.ads || {})[k] > s.t; return `<button class="btn sm" data-a="advert" data-id="${k}" ${busy ? 'disabled title="Inzerát beží"' : ''}>${esc(n)}${busy ? ' ✓' : ''}</button>`; };
    const ads = `<div class="adbox"><b>Podať inzerát</b> <span class="mute">– ${eur(E.adFee())}, hneď prinesie ${3 + Math.min(2, E.officeN('personalista'))} uchádzačov na zvolenú pozíciu${E.officeN('personalista') ? ' (zľava vďaka personalistovi)' : ''}</span>
      <div class="adrow"><span class="mute">Vodiči a strojníci:</span>${Object.entries(E.HIRE_POS).map(([k, p]) => adB(k, p[2])).join('')}</div>
      <div class="adrow"><span class="mute">Kancelária a dielňa:</span>${Object.entries(E.OFFICE).map(([k, o]) => adB(k, o.n)).join('')}</div></div>`;
    body = `<p class="hint" style="padding:10px 16px;border-bottom:1px solid var(--line)">Nová ponuka uchádzačov prichádza každý pondelok. Ak potrebujete konkrétneho človeka hneď, podajte inzerát. Vyšší vodičský preukaz zahŕňa nižšie (CE ⊃ C ⊃ C1).</p>` + ads + body;
  } else {
    const role = t === 'vodici' ? 'driver' : 'operator';
    body = table([{ h: 'Meno', k: 'n' }, { h: 'Oprávnenia', k: 'l' }, { h: 'Hodnotenie', k: 's' }, { h: 'Spokojnosť', k: 'm' }, { h: 'Nasadenie', k: 'd' }, { h: 'Jazda', k: 'h' }, { h: 'Mzda', k: 'w', num: true }, { h: '', k: 'a', act: true }],
      s.staff.filter(p => role === 'driver' ? p.role === 'driver' : E.isOp(p)).map(p => { const mk = E.marketSalary(p), m = Math.round(p.mor), fv = E.favOf(p) && E.V(E.favOf(p)); return { n: `<b>${esc(p.n)}</b> ${trB(p)}${p.dotm ? ` <span class="trait tr-cup" title="Vodič mesiaca">🏆 ${p.dotm}×</span>` : ''}<span class="sub">${p.age} rokov · od ${E.fmtDate(p.hired)} · dovolenka ${p.vac} dní${fv ? ` · obľúbené ${esc(fv.plate)}` : ''}</span>${p.pts ? `<span class="sub ${p.pts >= 8 ? 'bad' : 'warn'}">body: ${p.pts} / 12</span>` : ''}`, l: lics(p), s: `<span class="warn">${stars(p.sk)}</span>`, m: `${bar(m, m < 35 ? 'bad' : m < 55 ? 'warn' : 'ok')}<span class="sub">${m} %${m < 35 ? ' – hrozí výpoveď' : ''}</span>`, d: deploy(p), h: role === 'driver' ? `${bar(p.day / 5.4, p.day > 480 ? 'warn' : '')}<span class="sub">dnes ${nf1.format(p.day / 60)} / 9 h · týždeň ${nf0.format((p.wd || 0) / 60)} h</span>` : '–', w: p.rentalMachine?'V cene nájmu':`${eur(p.sal)}<span class="sub ${p.sal < mk ? 'warn' : ''}">trh ${eur(mk)}</span>`, a: p.rentalMachine?badge('Externý strojník'):`<button class="btn sm" data-a="st-rew" data-id="${p.id}">Odmena</button> <button class="btn sm" data-a="st-train" data-id="${p.id}" ${p.busy || p.absent || !E.trainOptions(p).length ? 'disabled' : ''}>Školenie</button> <button class="btn sm" data-a="st-raise" data-id="${p.id}">Zvýšiť mzdu</button> <button class="btn sm danger" data-a="fire" data-id="${p.id}" ${p.busy ? 'disabled' : ''}>Prepustiť</button>` }; }),
      { empty: role === 'driver' ? 'Nemáte žiadnych vodičov. Prijmite ich v karte Nábor.' : 'Nemáte žiadnych strojníkov. Prijmite ich v karte Nábor.' });
  }
  const y = E.date(s.t).getUTCFullYear(), sal = s.staff.reduce((a, p) => a + p.sal, 0), avgMor = s.staff.length ? Math.round(s.staff.reduce((a, p) => a + (p.mor || 70), 0) / s.staff.length) : 0;
  const care = `<section class="card" style="margin-bottom:16px"><div class="hd"><h2>Starostlivosť o ľudí</h2><span class="mute">priemerná spokojnosť ${avgMor} %</span></div><div class="bd"><div class="care">
   <div><b>13. plat</b><span>Jednorazovo ${eur(sal)} – výrazne zvýši spokojnosť na niekoľko mesiacov.</span><button class="btn sm" data-a="p13" ${s.paid13 === y ? 'disabled' : ''}>${s.paid13 === y ? 'Tento rok vyplatený' : 'Vyplatiť'}</button></div>
   <div><b>Firemná akcia</b><span>Guláš a grilovačka pre celý tím za ${eur(Math.max(300, s.staff.length * 65))}. Raz za 60 dní.</span><button class="btn sm" data-a="pteam" ${s.teamAt && s.t - s.teamAt < 60 * 1440 ? 'disabled' : ''}>${s.teamAt && s.t - s.teamAt < 60 * 1440 ? 'Nedávno' : 'Usporiadať'}</button></div>
   <div><b>Školiace stredisko</b><span>${s.company.school ? 'V prevádzke – školenia o 40 % lacnejšie a o 30 % kratšie, kurzy pre iné firmy prinášajú ' + eur(E.SCHOOL.income) + ' mesačne.' : `Vlastné školenia lacnejšie a rýchlejšie, zárobok na kurzoch pre iné firmy. Výstavba ${eur(E.SCHOOL.price)}.${E.unlocked('skola') ? '' : ' Od úrovne 3.'}`}</span>${s.company.school ? badge('Otvorené', 'ok') : `<button class="btn sm" data-a="pschool" ${E.unlocked('skola') ? '' : 'disabled'}>Postaviť</button>`}</div>
  </div><p class="hint" style="margin-top:10px">Vodiči zbierajú body za priestupky (rýchlosť, tachograf) – pri 12 bodoch dostanú zákaz činnosti na 3 mesiace. Body ubúdajú, keď vodič jazdí bez priestupkov. Kurz bezpečnej jazdy znižuje riziko priestupkov aj pracovných úrazov.</p></div></section>`;
  return `<div class="vh"><div><h1>Zamestnanci</h1><p>Mzdové náklady ${eur(s.staff.reduce((a, p) => a + p.sal, 0))} mesačne · ${s.staff.length} zamestnancov. Vodiči dodržiavajú 9 h jazdy denne a 45 min prestávku po 4,5 h. Spokojnosť závisí od mzdy oproti trhu a od nadčasov (nad 45 h týždenne).</p></div></div>
  <section class="card">${sectionTabs('zamestnanci',tb,t)}${body}</section>
  ${dotmCard()}
  ${care}`;
}
const SHOP_CATS=[['all','Všetko'],['car','Osobné'],['van','Dodávky'],['c75','Nákladné 7,5 t'],['c12','Nákladné 12 t'],['tractor','Ťahače'],['tipper','Sklápače a špeciály'],['trailer','Návesy'],['drawbar','Prívesy'],['bus','Autobusy'],['machine','Stavebné stroje']];
const SHOP_BUS_TYPES=[['all','Všetky autobusy'],['urban','Mestské a kĺbové'],['regional','Prímestské'],['coach','Medzimestské a diaľkové']];
const shopCategory=m=>m.drawbar?'drawbar':m.cat;
const shopCatName=k=>SHOP_CATS.find(x=>x[0]===k)?.[1]||k;
const shopBusType=m=>m.kind||'urban';
const shopBusModel=id=>({...D.BUS_MODELS[id],id,cat:'bus',brand:D.BUS_MODELS[id].brand||'EIS',model:D.BUS_MODELS[id].n});
function shopName(m){return m.cat==='bus'?m.model:m.brand+' '+m.model;}
function shopMatch(m,q){return shopName(m).toLocaleLowerCase('sk').includes((q||'').trim().toLocaleLowerCase('sk'));}
function shopTabs(group,cat){
  return '<div class="shop-tabs" role="group" aria-label="Kategórie vozidiel">'+SHOP_CATS.map(([k,n])=>'<button class="btn '+(cat===k?'pri':'')+'" aria-pressed="'+(cat===k)+'" data-a="shop-cat" data-g="'+group+'" data-v="'+k+'">'+(k==='all'?'':icon(k==='drawbar'?'trailer':k))+'<span>'+esc(n)+'</span></button>').join('')+'</div>';
}
function shopHeader(used=false){
  return '<div class="vh"><div><h1>'+ (used?'Autobazár':'Predajcovia vozidiel')+'</h1><p>'+ (used?'Jazdené vozidlá, autobusy a technika · nová ponuka každý pondelok.':'Značkové showroomy, osobné a úžitkové vozidlá, autobusy a stavebná technika.')+'</p></div><div class="row wrap"><a class="btn '+(!used?'pri':'')+'" href="#predajcovia" data-a="shop-home">Nové vozidlá</a><a class="btn '+(used?'pri':'')+'" href="#bazar">Autobazár</a></div></div>';
}
function shopFilter(label,id,options,value){return '<label>'+esc(label)+'<select id="'+id+'">'+calOptions(options,value,'')+'</select></label>';}
function shopSearch(id,value){return '<label>Hľadať model<input type="search" id="'+id+'" value="'+esc(value||'')+'" placeholder="Názov alebo značka"></label>';}
function shopBrandList(models){return [['all','Všetky značky'],...Array.from(new Set(models.map(m=>m.brand))).sort((a,b)=>a.localeCompare(b,'sk')).map(b=>[b,b])];}
function shopPage(rows,key,renderCard){
  const size=12, pages=Math.max(1,Math.ceil(rows.length/size)),page=Math.min(pages-1,filters[key]||0);
  filters[key]=page;
  return (rows.length?'<div class="shop-grid">'+rows.slice(page*size,(page+1)*size).map(renderCard).join('')+'</div>':'<div class="empty card">Žiadne vozidlá podľa zvoleného filtra.</div>')+(pages>1?'<div class="shop-pagination"><button class="btn" data-a="shop-page" data-g="'+key+'" data-v="'+(page-1)+'" '+(!page?'disabled':'')+'>Predchádzajúca</button><span>Strana '+(page+1)+' z '+pages+'</span><button class="btn" data-a="shop-page" data-g="'+key+'" data-v="'+(page+1)+'" '+(page+1===pages?'disabled':'')+'>Ďalšia</button></div>':'');
}
function shopCard(m,q,u=null,isBus=false){
  const newPrice=m.price,isUsed=!!u;
  const title=shopName(m),type=isBus?SHOP_BUS_TYPES.find(x=>x[0]===shopBusType(m))[1]:shopCatName(shopCategory(m));
  const info=isBus?m.length+' m · '+m.seats+' sedadiel · '+m.capacity+' cestujúcich':m.spec;
  const fuel=isBus?m.litres+' l/100 km':m.cat==='machine'?m.fh+' l/mth':m.f?nf1.format(m.f)+(m.ev?' kWh/100 km':' l/100 km'):'';
  const btn=isUsed?'<button class="btn pri" data-a="buyused" data-id="'+u.id+'">Detail a kúpa</button>':isBus?'<button class="btn pri" data-a="bus-buy" data-v="'+esc(m.id)+'" data-dealer="'+esc(q.dealer)+'">Detail a kúpa</button><button class="btn" data-a="bus-rent" data-v="'+esc(m.id)+'" data-dealer="'+esc(q.dealer)+'">Prenájom</button>':'<button class="btn pri" data-a="buy" data-id="'+esc(m.id)+'">Konfigurovať a kúpiť</button>'+(m.cat==='machine'?'<button class="btn" data-a="hire-machine" data-model="'+esc(m.id)+'">Prenajať</button>':'');
  return '<article class="card shop-vehicle"><div class="shop-art">'+ic3(m,'xl',Object.assign({ini:'',color:isBus?'#315d88':'#8c99a8'},u?.body?{body:u.body}:{}))+'<span class="badge">'+esc(isUsed?u.year:type)+'</span></div><div class="shop-vehicle-body"><span class="sub">'+esc(m.brand)+' · '+esc(type)+'</span><h3>'+esc(title)+'</h3><span class="mute">'+esc(info||'')+'</span>'+
    (isUsed?'<div class="shop-facts"><span>'+esc(m.cat==='machine'?nf0.format(u.odo)+' mth':kmf(u.odo))+'</span><span>'+esc(cn(u.city))+'</span><span>Servis '+u.wear+' %</span></div>'+bar(u.wear,wearTone(u.wear)): '<div class="shop-facts">'+(fuel?'<span>'+esc(fuel)+'</span>':'')+(m.pay?'<span>'+tf(m.pay)+'</span>':'')+(m.w?'<span>'+tf(m.w)+'</span>':'')+(m.bodies?'<span>'+Object.keys(m.bodies).length+' nadstavby</span>':'')+'</div>')+
    '<div class="shop-price"><strong>'+eur(q.price)+'</strong><span class="sub">'+(isUsed?'nové '+eur(newPrice):isBus?'nájom '+eur(E.busLeasePrice(m.id))+'/30 dní':m.bodies&&Object.keys(m.bodies).length>1?'od · podľa nadstavby':'bez DPH')+'</span></div><div class="shop-actions">'+btn+'</div></div></article>';
}
function vPredajcovia(){
  const cat=filters.dealerCat||'all',region=filters.dealerRegion||'all',sort=filters.dealerSort||'distance';
  const d=dealerSel&&(D.DEALERS.find(x=>x.id===dealerSel)||D.BUS_DEALERS.find(x=>x.id===dealerSel));
  if(dealerSel&&!d)dealerSel=null;
  if(d){
    const isBus=D.BUS_DEALERS.includes(d),all=isBus?E.busDealerModels(d.id).map(shopBusModel):E.dealerModels(d.id);
    const brand=filters.shopBrand||'all',q=filters.shopQuery||'',type=filters.shopBusType||'all',sub=filters.shopDetailCat||'all',order=filters.shopOrder||'name';
    const rows=all.filter(m=>(brand==='all'||m.brand===brand)&&shopMatch(m,q)&&(isBus?(type==='all'||shopBusType(m)===type):(sub==='all'||shopCategory(m)===sub))).map(m=>({m,q:isBus?{...E.busDealerQuote(d.id,m.id),dealer:d.id}:E.dealerQuote(d.id,m.id)})).sort((a,b)=>order==='price'?a.q.price-b.q.price:order==='expensive'?b.q.price-a.q.price:shopName(a.m).localeCompare(shopName(b.m),'sk'));
    return '<div class="vh"><div><button class="btn sm ghost" data-a="dealer" data-id="">← Predajcovia</button><h1>'+esc(d.n)+'</h1><p>'+esc(d.txt)+' · '+esc(cn(d.city))+'</p></div></div>'+
      (isBus?'<div class="card bd"><p>Nové autobusy a 30-dňový prenájom. '+(S().passenger?.licensed?'Vyberte základňu pri nákupe.':'Na nákup potrebujete autobusovú licenciu. <a href="#autobusy">Získať licenciu</a>')+'</p></div>':'<p class="hint">Dodanie do sídla '+esc(cn(S().company.hq))+' približne za '+dur(E.km(d.city,S().company.hq)+(d.leadHours||18)*60)+' · platba alebo leasing.</p>')+
      '<div class="card bd shop-filters">'+shopSearch('shop-query',q)+shopFilter('Značka','shop-brand',shopBrandList(all),brand)+(isBus?shopFilter('Typ','shop-bus-type',SHOP_BUS_TYPES,type):shopFilter('Kategória','shop-detail-cat',[['all','Všetky kategórie'],...SHOP_CATS.filter(([k])=>k!=='all'&&all.some(m=>shopCategory(m)===k))],sub))+shopFilter('Zoradenie','shop-order',[['name','Podľa modelu'],['price','Od najlacnejších'],['expensive','Od najdrahších']],order)+'<button class="btn" data-a="shop-clear" data-g="detail">Vyčistiť filtre</button></div><p class="shop-count">'+rows.length+' modelov</p>'+
      shopPage(rows,'shopDetailPage',r=>shopCard(r.m,r.q,null,isBus));
  }
  const all=[...D.DEALERS,...D.BUS_DEALERS],rows=all.filter(d=>{
    const bus=D.BUS_DEALERS.includes(d);
    return (cat==='all'||(bus?cat==='bus':E.dealerModels(d.id).some(m=>shopCategory(m)===cat)))&&(region==='all'||E.CITY[d.city]?.kraj===region);
  }).sort((a,b)=>sort==='distance'?E.km(a.city,S().company.hq)-E.km(b.city,S().company.hq):a.n.localeCompare(b.n,'sk'));
  const showroom=(d)=>{
    const bus=D.BUS_DEALERS.includes(d),ms=bus?E.busDealerModels(d.id).map(shopBusModel):E.dealerModels(d.id);
    const mn=Math.min(...ms.map(m=>bus?m.price:E.dealerQuote(d.id,m.id).price));
    return '<button class="card dealer shop-dealer" data-a="dealer" data-id="'+esc(d.id)+'" type="button"><div class="shop-dealer-top"><span class="shop-brandmark">'+(d.showroom||bus?esc(d.brands.join(' / ')):icon(d.cats[0],'lg'))+'</span><span class="badge">'+esc(cn(d.city))+'</span></div><h2>'+esc(d.n)+'</h2><p class="mute">'+esc(d.txt)+'</p><div class="shop-dealer-meta"><span>'+ms.length+' modelov</span><strong>od '+eur(mn)+'</strong></div><span class="sub">'+kmf(E.km(d.city,S().company.hq))+' od sídla</span><span class="shop-open">Otvoriť katalóg →</span></button>';
  };
  const group=(title,list)=>list.length?'<section class="shop-section"><h2>'+title+'</h2><div class="dealers">'+list.map(showroom).join('')+'</div></section>':'';
  return shopHeader()+shopTabs('dealer',cat)+'<div class="card bd shop-filters">'+shopFilter('Kategória','dealer-cat',SHOP_CATS,cat)+shopFilter('Kraj','dealer-region',[['all','Celé Slovensko'],...Object.entries(KRAJ_N)],region)+shopFilter('Zoradenie','dealer-sort',[['distance','Od najbližšieho'],['name','Podľa názvu']],sort)+'</div><p class="shop-count">'+rows.length+' predajní</p>'+
    group('Značkové predajne',rows.filter(d=>d.showroom))+group('Autobusové centrá',rows.filter(d=>D.BUS_DEALERS.includes(d)))+group('Ostatní predajcovia a technika',rows.filter(d=>!d.showroom&&!D.BUS_DEALERS.includes(d)))+
    (!rows.length?'<div class="empty card">Žiadny predajca pre tento filter.</div>':'')+'<p class="hint">Modelové herné predajne, nie skutočná dealerská sieť. Ceny a parametre sú simulované.</p>';
}
function vBazar(){
  const cat=filters.usedCat||'all',brand=filters.usedBrand||'all',q=filters.usedQuery||'',type=filters.usedBusType||'all',order=filters.usedOrder||'price',region=filters.usedRegion||'all';
  const all=S().market.used.filter(u=>E.usedModel(u)).map(u=>({u,m:u.kind==='bus'?shopBusModel(u.model):D.MI[u.model]}));
  const category=all.filter(r=>cat==='all'||shopCategory(r.m)===cat);
  const rows=category.filter(({m,u})=>(brand==='all'||m.brand===brand)&&shopMatch(m,q)&&(region==='all'||E.CITY[u.city]?.kraj===region)&&(type==='all'||m.cat!=='bus'||shopBusType(m)===type)).sort((a,b)=>order==='newest'?b.u.year-a.u.year:order==='mileage'?a.u.odo-b.u.odo:order==='expensive'?b.u.price-a.u.price:a.u.price-b.u.price);
  return shopHeader(true)+startupRentalPanel()+shopTabs('used',cat)+'<div class="card bd shop-filters">'+shopSearch('used-query',q)+shopFilter('Značka','used-brand',shopBrandList(category.map(r=>r.m)),brand)+shopFilter('Kraj','used-region',[['all','Celé Slovensko'],...Object.entries(KRAJ_N)],region)+shopFilter('Zoradenie','used-order',[['price','Od najlacnejších'],['expensive','Od najdrahších'],['newest','Najnovší ročník'],['mileage','Najmenej najazdené']],order)+(cat==='bus'?shopFilter('Typ autobusu','used-bus-type',SHOP_BUS_TYPES,type):'')+'<button class="btn" data-a="shop-clear" data-g="used">Vyčistiť filtre</button></div><p class="shop-count">'+rows.length+' z '+all.length+' vozidiel · dodanie v cene</p>'+shopPage(rows,'usedPage',r=>shopCard(r.m,{price:r.u.price},r.u,r.m.cat==='bus'));
}
function projectPayablesCard() {
  const rows = (S().projects || []).filter(p => p.status === 'active' && E.projectSubDue(p) > 0);
  if (!rows.length) return '';
  const total = rows.reduce((a, p) => a + E.projectSubDue(p), 0);
  return `<section class="card" style="margin-top:16px"><div class="hd"><div><h2>Záväzky voči subdodávateľom</h2><p class="mute" style="margin:2px 0 0">Úhrada pri odovzdaní celého projektu.</p></div><b class="warn">${eur(total)}</b></div><div class="bd np">${table([{ h: 'Projekt', k: 'n' }, { h: 'Mesto', k: 'c' }, { h: 'Záväzok', k: 'a', num: true }], rows.map(p => ({ n: esc(p.n), c: cn(p.city), a: eur(E.projectSubDue(p)) })))}</div></section>`;
}
const ECO_NAMES={contract:'Zmluvná dostupnosť',order:'Preprava',move:'Presun',project:'Stavebný projekt',site:'Hodinová stavba',investment:'Vlastná investícia'};
const ECO_STATUS={active:'Rozpracované',accepted:'Rozpracované',running:'Rozpracované',done:'Dokončené',failed:'Zrušené'};
const ECO_INVOICE={open:'Neuhradená',paid:'Uhradená',factored:'Faktoring',bad:'Odpísaná'};
function economicProfit(r){return r.kind==='investment'&&r.revenue===0?null:r.kind==='project'&&r.status==='active'?r.forecastProfit:E.economyProfit(r);}
function ecoMoney(v){return v==null?'–':eur2(v);}
function ecoDetailModal(key){
  const row=()=>E.economyRows().find(x=>x.key===key);
  const init=row();if(!init)return;
  openModal({wide:init.kind==='project'||init.kind==='investment',title:'Kalkulácia zákazky',sub:esc(init.name),body:()=>{
    const r=row()||init,q=r.detail||{},result=economicProfit(r);
    const list=[['Palivo spotrebované (modelová cena)',q.fuel],['Mýto',q.toll],['Materiál',q.material],['Ostatné priame náklady',q.other],['Priradené mzdy',q.wage],['Rezerva na údržbu a pneumatiky',q.wear],['Odpisy a poistenie',q.capital]];
    return `<div class="sum"><div><span>Rozpočtované náklady</span><b>${ecoMoney(r.planCost)}</b></div><div><span>Náklady doteraz</span><b>${ecoMoney(r.cost)}</b></div><div><span>Príjem / fakturované</span><b>${ecoMoney(r.revenue)}</b></div><div><span>${r.kind==='project'&&r.status==='active'?'Odhad konečného výsledku':'Výsledok doteraz'}</span><b class="${result<0?'bad':'ok'}">${ecoMoney(result)}</b></div></div>
    ${r.kind==='project'||r.kind==='investment'?`<p class="hint">Priame náklady projektu zahŕňajú aj vykonanú prácu, materiál, pozemok a vyúčtované subdodávky. Rozpis nižšie obsahuje dodatočné priradené náklady a presuny.</p><div class="work-detail"><span>Otvorené záväzky</span><b>${ecoMoney(r.commitments||0)}</b><span>Odhad celkových nákladov</span><b>${ecoMoney(r.forecast)}</b></div>`:''}
    ${r.status==='active'&&(r.kind==='project'||r.kind==='investment')?projectBudgetHTML(r):''}
    <dl class="dl">${list.map(([n,v])=>`<dt>${n}</dt><dd>${ecoMoney(v||0)}</dd>`).join('')}<dt>Priame náklady celkom</dt><dd>${ecoMoney(r.direct)}</dd><dt>Priradené celkom</dt><dd>${ecoMoney(r.allocated)}</dd><dt>Poplatky faktoringu / vymáhania</dt><dd>${ecoMoney(r.finance||0)}</dd><dt>Prázdne / naložené km</dt><dd>${kmf(q.empty||0)} / ${kmf(q.loaded||0)}</dd><dt>Čas techniky / posádky</dt><dd>${nf1.format(q.hours||0)} h</dd></dl>
    ${r.invoice?`<div class="work-detail"><span>Faktúra ${esc(r.invoice.no)}</span><b>${ECO_INVOICE[r.invoice.status]}</b><span class="sub">Splatnosť ${E.fmtDate(r.invoice.due)} · prijaté brutto ${ecoMoney(r.cash)}</span></div>`:''}
    ${r.regionalInvoices?.length?'<div class="work-detail"><span>Faktúry okruhu: '+r.regionalInvoices.length+'</span><b>'+ecoMoney(r.cash)+' prijaté</b>'+r.regionalInvoices.map(id=>S().recv.find(x=>x.id===id)).filter(Boolean).map(inv=>'<span>'+esc(inv.no)+' · '+esc(ECO_INVOICE[inv.status]||inv.status)+'</span><b>'+eur(inv.amt)+'</b>').join('')+'</div>':''}
    ${r.legacy?'<p class="hint">Staršie uloženie: podrobná história je dostupná len od zavedenia kalkulácií.</p>':''}<p class="hint">Manažérske priradenie nákladov, nie ďalšie účtovanie. Údržba, mzdy, odpisy a poistenie sú modelové alokácie.</p>`;
  },foot:()=>'<button class="btn pri" data-a="mclose">Zavrieť</button>'});
}
function vEkonomika(){
  const all=E.economyRows(),type=filters.ecoKind||'all',state=filters.ecoState||'all';
  const rows=all.filter(r=>(type==='all'||r.kind===type)&&(state==='all'||state==='open'&&!['done','failed'].includes(r.status)||state==='closed'&&['done','failed'].includes(r.status)||state==='loss'&&economicProfit(r)!=null&&economicProfit(r)<0&&(['done','failed'].includes(r.status)||r.kind==='project')));
  const closed=all.filter(r=>['done','failed'].includes(r.status)&&r.kind!=='investment'),profit=closed.reduce((n,r)=>n+E.economyProfit(r),0),cost=closed.reduce((n,r)=>n+r.cost+(r.finance||0),0),rev=closed.reduce((n,r)=>n+r.revenue,0);
  const losses=closed.filter(r=>E.economyProfit(r)<0).length,vehicles=new Map();
  const open=E.recvOpen(),due=days=>open.filter(i=>i.due<=S().t+days*1440).reduce((n,i)=>n+i.amt,0),commitments=(S().projects||[]).filter(p=>p.status==='active').reduce((n,p)=>n+E.projectSubDue(p),0);
  for(const r of closed.filter(x=>x.aid)){const old=vehicles.get(r.aid)||{asset:r.asset,count:0,rev:0,cost:0,profit:0};old.count++;old.rev+=r.revenue;old.cost+=r.cost+(r.finance||0);old.profit+=E.economyProfit(r);vehicles.set(r.aid,old);}
  return `<div class="vh"><div><h1>Ekonomika zákaziek</h1><p>Kalkulácie od prijatia až po vyúčtovanie. Oddelené od pohybov na účte.</p></div><a class="btn" href="#financie">Financie a pohľadávky</a></div>
    <div class="kpis"><div class="kpi"><span>Fakturované uzavreté zákazky</span><b>${eur(rev)}</b></div><div class="kpi"><span>Priradené náklady</span><b>${eur(cost)}</b></div><div class="kpi"><span>Výsledok uzavretých zákaziek</span><b class="${profit<0?'bad':'ok'}">${eur(profit)}</b></div><div class="kpi"><span>Stratové zákazky / presuny</span><b class="${losses?'warn':''}">${losses}</b></div></div>
    <section class="card" style="margin-bottom:14px"><div class="hd"><h2>Cashflow – otvorené položky</h2><a href="#financie" class="btn sm">Pohľadávky</a></div><div class="bd"><div class="kpis work-kpis"><div class="kpi"><span>Na účte</span><b>${eur(S().money)}</b></div><div class="kpi"><span>Po splatnosti</span><b class="${due(0)>0?'warn':''}">${eur(due(0))}</b></div><div class="kpi"><span>Splatné do 7 dní (vrátane po splatnosti)</span><b>${eur(due(7))}</b></div><div class="kpi"><span>Splatné do 30 dní (vrátane po splatnosti)</span><b>${eur(due(30))}</b></div><div class="kpi"><span>Záväzky subdodávok</span><b>${eur(commitments)}</b></div></div><p class="hint">Splatnosť nie je zaručený dátum úhrady. Záväzky sú vyplácané pri odovzdaní projektu; ostatné výdavky a budúce zákazky tu nie sú predikované.</p></div></section>
    <section class="card"><div class="hd"><h2>Zákazky a presuny</h2><span class="sub">${rows.length} záznamov</span></div><div class="bd cal-filters"><label>Typ<select id="eco-kind">${calOptions([['all','Všetko'],...Object.entries(ECO_NAMES)],type,'')}</select></label><label>Stav<select id="eco-state">${calOptions([['all','Všetko'],['open','Rozpracované'],['closed','Ukončené'],['loss','Stratové / rizikové']],state,'')}</select></label></div>
    <div class="bd np">${table([{h:'Zákazka',k:'n'},{h:'Plán nákladov',k:'p',num:true},{h:'Náklady',k:'c',num:true},{h:'Fakturované',k:'r',num:true},{h:'Výsledok / odhad',k:'z',mobileWide:true},{h:'Faktúra',k:'i'},{h:'',k:'a',act:true}],rows.slice(0,200).map(r=>{const result=economicProfit(r);return {n:`<b>${esc(r.name)}</b><span class="sub">${ECO_NAMES[r.kind]} · ${ECO_STATUS[r.status]||r.status}${r.asset?' · '+esc(r.asset):''}${r.legacy?' · čiastočné údaje':''}</span>`,p:ecoMoney(r.planCost),c:ecoMoney(r.cost),r:ecoMoney(r.revenue),z:`<b class="${result<0?'bad':'ok'}">${ecoMoney(result)}</b>${r.kind==='project'&&r.status==='active'?'<span class="sub">Odhad po dokončení</span>':''}`,i:r.invoice?badge(ECO_INVOICE[r.invoice.status],r.invoice.status==='open'&&r.invoice.due<S().t||r.invoice.status==='bad'?'bad':r.invoice.status==='open'?'warn':'ok')+`<span class="sub">${esc(r.invoice.no)} · ${E.fmtDate(r.invoice.due)}</span>`:r.commitments?'<span class="sub">Záväzky '+eur(r.commitments)+'</span>':'–',a:`<button class="btn sm" data-a="eco-detail" data-id="${r.key}">Kalkulácia</button>`};}),{empty:'Nové jazdy a zákazky sa tu zobrazia po prijatí.'})}</div></section>
    <section class="card" style="margin-top:14px"><div class="hd"><h2>Výsledky podľa vozidla</h2><span class="sub">Ukončené jazdy a presuny</span></div><div class="bd np">${table([{h:'Vozidlo',k:'v'},{h:'Jazdy',k:'n',num:true},{h:'Výnosy',k:'r',num:true},{h:'Náklady',k:'c',num:true},{h:'Výsledok',k:'p',num:true}],[...vehicles.values()].sort((a,b)=>b.profit-a.profit).map(x=>({v:esc(x.asset),n:x.count,r:ecoMoney(x.rev),c:ecoMoney(x.cost),p:`<b class="${x.profit<0?'bad':'ok'}">${ecoMoney(x.profit)}</b>`})),{empty:'Zatiaľ bez ukončených jázd.'})}</div></section>
    <p class="hint" style="margin-top:10px">Posledných 1 000 ukončených jázd/stavieb, projekty a živé nasadenia. Vlastné investície bez predaja nie sú v súhrne stratových zákaziek. Rozpočtové náklady a skutočné priradenie sa môžu líšiť; nejde o ďalšiu platbu. Staršie jazdy bez histórie spätne nedopočítavame.</p>`;
}
function financeLeases() {
  const active = S().leases.filter(l => l.left > 0);
  const closed = S().leases.filter(l => l.left === 0);
  const total = active.reduce((n,l) => n + l.monthly*l.left,0);
  const monthly = active.reduce((n,l) => n + l.monthly,0);
  return `<section class="card" style="margin-top:16px"><div class="hd"><div><h2>Leasingy</h2><span class="sub">${active.length} aktívnych · ${closed.length} splatených</span></div></div>
    <div class="bd"><div class="kpis"><div class="kpi"><span>Zostatok všetkých leasingov</span><b>${eur2(total)}</b></div><div class="kpi"><span>Mesačné splátky spolu</span><b>${eur2(monthly)}</b></div></div></div>
    <div class="bd np">${table([{h:'Predmet',k:'t'},{h:'Mesačná splátka',k:'m',num:true},{h:'Zostáva splátok',k:'l',num:true},{h:'Zostatok',k:'z',num:true},{h:'',k:'a',act:true}],active.map(l=>{
      const q=E.leasePayoffQuote(l.id);
      return {t:`<b>${esc(l.txt)}</b><span class="sub">${esc(q.ref||'Majetok #'+l.aid)} · Zmluva #${l.id}</span>`,m:eur2(l.monthly),l:l.left+' / 48',z:eur2(l.monthly*l.left),a:q.error?`<span class="bad">${esc(q.error)}</span>`:`<button class="btn sm" data-a="lease-payoff" data-id="${l.id}">Predčasne splatiť</button>`};
    }),{empty:'Žiadne aktívne leasingy.'})}</div>
    ${closed.some(l=>l.payoff)?`<details class="bd"><summary>Predčasne splatené leasingy</summary>${table([{h:'Predmet',k:'t'},{h:'Dátum',k:'d'},{h:'Uhradené',k:'z',num:true}],closed.filter(l=>l.payoff).sort((a,b)=>b.payoff.t-a.payoff.t).map(l=>({t:`<b>${esc(l.txt)}</b><span class="sub">${esc(l.payoff.ref)} · Zmluva #${l.id}</span>`,d:E.fmtT(l.payoff.t),z:eur2(l.payoff.amount)})))}</details>`:''}</section>`;
}
function vFinancie() {
  const s = S(), m = sumLedger(30);
  const cats = Object.keys(m.by).filter(k => Math.abs(m.by[k]) > 0.5).sort((a, b) => m.by[b] - m.by[a]);
  const led = s.ledger.filter(l => !filters.ledger || l.cat === filters.ledger).slice(0, 150);
  return `<div class="vh"><div><h1>Financie</h1><p>Bankový účet, náklady a výnosy. Palivo, mýto a mzdy sa účtujú denným súhrnom.</p></div><a class="btn pri" href="#ekonomika">Ekonomika zákaziek</a></div>
  <div class="kpis"><div class="kpi"><span>Zostatok</span><b class="${s.money < 0 ? 'bad' : ''}">${eur(s.money)}</b></div><div class="kpi"><span>Výnosy – 30 dní</span><b class="ok">${eur(m.inc)}</b></div><div class="kpi"><span>Náklady – 30 dní</span><b>${eur(-m.exp)}</b></div><div class="kpi"><span>Výsledok – 30 dní</span><b class="${m.inc + m.exp < 0 ? 'bad' : 'ok'}">${eur(m.inc + m.exp)}</b></div><div class="kpi"><span>Hodnota majetku</span><b>${eur([...s.vehicles, ...s.trailers, ...s.machines].reduce((a, x) => a + E.assetValue(x), 0))}</b></div></div>
  <div class="cols"><section class="card"><div class="hd"><h2>Vývoj zostatku</h2><span class="mute">posledných ${s.hist.length} dní</span></div><div class="bd chart" id="chart" data-keep></div></section>
  <section class="card"><div class="hd"><h2>Členenie – 30 dní</h2></div><div class="bd np">${table([{ h: 'Položka', k: 'n' }, { h: 'Suma', k: 'a', num: true }], cats.map(k => ({ n: esc(E.LEDGER_CAT[k] || k), a: `<span class="${m.by[k] < 0 ? '' : 'ok'}">${eur(m.by[k])}</span>` })), { empty: 'Zatiaľ žiadne pohyby.' })}</div></section></div>
  ${startupFinanceCard()}
  ${s.leases.length ? financeLeases() : ''}
  ${projectPayablesCard()}
  ${recvCard()}
  ${plCard()}
  ${yearsCard()}
  <section class="card" style="margin-top:16px"><div class="hd"><h2>Pohyby na účte</h2><select id="fled" style="width:auto;min-height:32px"><option value="">Všetky</option>${Object.entries(E.LEDGER_CAT).map(([k, n]) => `<option value="${k}" ${filters.ledger === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div><div class="bd np">${table([{ h: 'Dátum', k: 'd' }, { h: 'Popis', k: 't' }, { h: 'Kategória', k: 'c' }, { h: 'Suma', k: 'a', num: true }], led.map(l => ({ d: E.fmtT(l.t), t: esc(l.txt), c: esc(E.LEDGER_CAT[l.cat] || l.cat), a: `<span class="${l.amt < 0 ? '' : 'ok'}">${eur2(l.amt)}</span>` })), { empty: 'Žiadne pohyby.' })}</div></section>`;
}
const MES = ['január', 'február', 'marec', 'apríl', 'máj', 'jún', 'júl', 'august', 'september', 'október', 'november', 'december'];
function plCard() {
  const s = S(), keys = Object.keys(s.monthly || {}).sort().reverse().slice(0, 6);
  if (!keys.length) return '';
  const cur = E.monthKey(s.t);
  const rows = keys.map(k => { const r = E.monthResult(k), dep = k === cur ? E.depreciationMonth() * (E.date(s.t).getUTCDate() / 30) : r.dep; const ebit = r.rev - r.opex - dep; return { m: MES[+k.slice(5) - 1] + ' ' + k.slice(0, 4) + (k === cur ? ' <span class="mute">(priebežne)</span>' : ''), rev: eur(r.rev), opex: eur(-r.opex), dep: eur(-dep), eb: `<b class="${ebit < 0 ? 'bad' : 'ok'}">${eur(ebit)}</b>`, tax: r.tax ? eur(-r.tax) : '–' }; });
  const d = E.date(s.t), nq = new Date(Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3 + 3, 1));
  return `<section class="card" style="margin-top:16px"><div class="hd"><h2>Výkaz ziskov a strát</h2><span class="mute">po mesiacoch</span></div><div class="bd np">${table([{ h: 'Mesiac', k: 'm' }, { h: 'Výnosy', k: 'rev', num: true }, { h: 'Prevádzkové náklady', k: 'opex', num: true }, { h: 'Odpisy', k: 'dep', num: true }, { h: 'Výsledok', k: 'eb', num: true }, { h: 'Daň', k: 'tax', num: true }], rows)}
   <p class="hint" style="padding:12px 16px">Daň z príjmov sa platí štvrťročne zo zisku po odpisoch: 10 % pri ročných výnosoch do 100 000 €, inak 21 %. Strata sa prenáša do ďalšieho obdobia${s.taxLoss ? ` (teraz ${eur(s.taxLoss)})` : ''}. Najbližšie zúčtovanie: ${nq.toLocaleDateString('sk-SK')}. Nákup majetku, úvery a splátky istiny nie sú náklad – vozidlá sa odpisujú 4 roky, stroje 6 rokov.</p></div></section>`;
}
function recvCard() {
  const s = S(), open = E.recvOpen().sort((a, b) => a.due - b.due), over = open.filter(x => x.due < s.t);
  const sum = a => a.reduce((x, y) => x + y.amt, 0);
  const lim = filters.recvAll ? 200 : 8, rows = open.slice(0, lim).map(x => { const od = Math.floor((s.t - x.due) / 1440); return { n: `<b>${esc(x.no)}</b><span class="sub">${esc(x.client)} · <span class="payer p${x.payer}">${x.payer}</span></span>`, t: `<span class="sub" style="margin:0">${esc(x.txt)}</span>`, a: eur(x.amt), d: `${E.fmtDate(x.due)}<span class="sub ${od > 0 ? 'bad' : ''}">${od > 0 ? od + ' dní po splatnosti' : 'o ' + (-od) + ' dní'}${x.collect ? ' · vymáha sa' : ''}</span>`,
    x: `${s.t <= x.due + 15 * 1440 ? `<button class="btn sm" data-a="fac" data-id="${x.id}" title="Poplatok ${eur(E.factorFee(x))}">Faktoring −${eur(E.factorFee(x))}</button>` : ''}${od >= 14 && !x.collect ? ` <button class="btn sm" data-a="coll" data-id="${x.id}">Vymáhať</button>` : ''}` }; });
  return `<section class="card" style="margin-top:16px"><div class="hd"><h2>Pohľadávky</h2><span class="mute">${open.length} nezaplatených faktúr</span></div><div class="bd">
   <div class="kpis" style="margin:0 0 12px"><div class="kpi"><span>Nezaplatené spolu</span><b>${eur(sum(open))}</b></div><div class="kpi"><span>Po splatnosti</span><b class="${over.length ? 'bad' : ''}">${eur(sum(over))}</b><small>${over.length} faktúr</small></div><div class="kpi"><span>Odpísané (nevymožiteľné)</span><b>${eur(s.stats.badDebt || 0)}</b></div></div>
   <label class="chk" style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-a="autofac" ${s.autoFactor ? 'checked' : ''}> Automatický faktoring – každú novú faktúru hneď predať (peniaze ihneď, poplatok 1–5 %)</label>
   <p class="hint" style="margin-top:8px">Platitelia: <span class="payer pA">A</span> platia včas, <span class="payer pB">B</span> občas meškajú, <span class="payer pC">C</span> často meškajú a niekedy nezaplatia vôbec – preto platia o 8 % viac. Faktúry 100 dní po splatnosti sa odpisujú; vymáhanie stojí 5 % a v 3 zo 4 prípadov uspeje.</p></div>
   ${open.length ? `<div class="bd np">${table([{ h: 'Faktúra', k: 'n' }, { h: 'Za čo', k: 't' }, { h: 'Suma', k: 'a', num: true }, { h: 'Splatná', k: 'd' }, { h: '', k: 'x', act: true }], rows)}${open.length > 8 ? `<div style="padding:10px 16px"><button class="btn sm ghost" data-a="recvall">${filters.recvAll ? 'Zobraziť menej' : `Zobraziť všetky (${open.length})`}</button></div>` : ''}</div>` : ''}</section>`;
}
function fuelCard() {
  const s = S(), f = s.fuel || {}, lock = f.lock && f.lock.until > s.t ? f.lock : null, disc = E.cardDisc();
  return `<section class="card" style="margin-bottom:16px"><div class="hd"><h2>Palivo – karta a cena</h2><span class="mute">vaša cena ${nf2.format(E.fuelPrice())} €/l</span></div><div class="bd">
   <div class="dealers">${Object.entries(E.FUEL_CARDS).map(([k, c]) => `<div class="opt ${(f.card || 'none') === k ? 'sel' : ''}"><div class="grow"><b>${esc(c.n)}</b><span>${esc(c.d)}</span>${c.fee ? `<span>Poplatok ${eur(c.fee)} mesačne za vozidlo · zľava ${String(Math.round(c.disc * 1000) / 10).replace('.', ',')} ct/l${c.tiers.map(([l, x]) => `, od ${nf0.format(l)} l/mes. ${String(Math.round(x * 1000) / 10).replace('.', ',')} ct/l`).join('')}</span>` : ''}</div>${(f.card || 'none') === k ? badge('Aktívna', 'ok') : `<button class="btn sm" data-a="fcard" data-id="${k}">Zvoliť</button>`}</div>`).join('')}</div>
   <div class="row" style="margin-top:14px;flex-wrap:wrap;gap:10px;align-items:center">${lock ? `<span>Cena zafixovaná na <b>${nf2.format(lock.price)} €/l</b> do ${E.fmtDate(lock.until)} (trh dnes ${nf2.format(s.diesel)} €/l).</span>` : `<span>Fixácia ceny nafty u dodávateľa:</span><button class="btn sm" data-a="flock" data-id="30">na 30 dní (${nf2.format(s.diesel + 0.025 + 30 * 0.0006)} €/l)</button><button class="btn sm" data-a="flock" data-id="60">na 60 dní (${nf2.format(s.diesel + 0.025 + 60 * 0.0006)} €/l)</button>`}</div>
   <p class="hint" style="margin-top:8px">Minulý mesiac ${nf0.format(f.lastMonthL || 0)} l, tento mesiac zatiaľ ${nf0.format(f.monthL || 0)} l. Zľava karty teraz ${String(Math.round(disc * 1000) / 10).replace('.', ',')} ct/l. Fixácia sa oplatí, keď nafta zdražuje – ak zlacnie, platíte viac.</p></div></section>`;
}
function yearRows(r) {
  const c = r.cats, L = E.LEDGER_CAT;
  return Object.entries(c).filter(([k, v]) => k !== 'vklad' && Math.abs(v) >= 1).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(L[k] || k)}</td><td class="num ${v < 0 ? 'bad' : 'ok'}">${eur(v)}</td></tr>`).join('');
}
function yearModal(y) {
  const r = (S().yearReports || {})[y]; if (!r) return;
  openModal({ wide: true, title: `Ročná účtovná závierka ${y}`, sub: S().company.name,
    body: () => `<div class="sum"><div><span>Výnosy</span><b>${eur(r.rev)}</b></div><div><span>Prevádzkové náklady</span><b>${eur(r.opex)}</b></div><div><span>Odpisy</span><b>${eur(r.dep)}</b></div><div><span>Zisk pred zdanením</span><b class="${r.ebt < 0 ? 'bad' : 'ok'}">${eur(r.ebt)}</b></div><div><span>Daň z príjmov</span><b>${eur(r.tax)}</b></div><div><span>Čistý zisk</span><b class="${r.net < 0 ? 'bad' : 'ok'}">${eur(r.net)}</b></div></div>
      <div class="grid2" style="margin-top:16px"><div><h3 style="margin:0 0 8px">Výsledovka podľa položiek</h3><table class="tbl"><tbody>${yearRows(r)}</tbody></table></div>
      <div><h3 style="margin:0 0 8px">Firma na konci roka</h3><dl class="dl"><dt>Peniaze na účte</dt><dd>${eur(r.money)}</dd><dt>Hodnota majetku</dt><dd>${eur(r.assets)}</dd><dt>Úvery</dt><dd>${eur(r.debt)}</dd><dt>Vozidlá / stroje</dt><dd>${r.fleet} / ${r.machines}</dd><dt>Zamestnanci</dt><dd>${r.staff}</dd><dt>Doručené prepravy</dt><dd>${r.done}${r.late ? ` (${r.late} s meškaním)` : ''}</dd><dt>Najazdené</dt><dd>${kmf(r.km)}</dd><dt>Spoľahlivosť</dt><dd>${r.rep} %</dd><dt>Poradie na trhu</dt><dd>${r.rank}. z ${r.of}</dd></dl></div></div>`,
    foot: () => `<button class="btn pri" data-a="mclose">Zavrieť</button>` });
}
function yearsCard() {
  const ys = Object.keys(S().yearReports || {}).sort().reverse();
  if (!ys.length) return '';
  return `<section class="card" style="margin-top:16px"><div class="hd"><h2>Ročné závierky</h2></div><div class="bd np">${table([{ h: 'Rok', k: 'y' }, { h: 'Výnosy', k: 'r', num: true }, { h: 'Čistý zisk', k: 'n', num: true }, { h: '', k: 'a', act: true }], ys.map(y => { const r = S().yearReports[y]; return { y: `<b>${y}</b>`, r: eur(r.rev), n: `<b class="${r.net < 0 ? 'bad' : 'ok'}">${eur(r.net)}</b>`, a: `<button class="btn sm" data-a="yr" data-id="${y}">Otvoriť</button>` }; }))}</div></section>`;
}

/* ---------- Príručka ---------- */
const HELP = [
  ['Začíname', 'start', `<p>Hra beží v reálnom čase – rýchlosť nastavíte hore (1× až 60×). Pozastaviť sa dá kedykoľvek. Na <b>Prehľade</b> vidíte peniaze, vozidlá na trase, upozornenia a <b>Prvé kroky</b>.</p><p>Postup: v <b>Zákazkách</b> vyberte prepravu → hra navrhne najvhodnejšie vozidlo a vodiča → <b>Prijať a vypraviť</b>. Po vykládke sa vystaví faktúra.</p>`],
  ['Zákazky a burza', 'zakazky', `<p>Na burze sú domáce a medzinárodné prepravy, prevoz techniky, hodinové stavby, rámcové zmluvy a výberové konania. Každá ponuka má platnosť – potom zmizne.</p><p><b>Doručiť do</b> = lehota od prijatia. Pri meškaní zákazník zrazí 25 % a klesne spoľahlivosť firmy. Pri prijatí môžete <b>vyjednať vyššiu cenu</b> (jeden pokus).</p>`],
  ['Autodispečer', 'auto', `<p>V <b>Dispečingu</b> zapnete autodispečera: voľné vozidlá si samy berú zákazky s najvyšším ziskom za hodinu a s časovou rezervou. Môže sa starať aj o servis, STK a pneumatiky. Pre jednotlivé vozidlá ho vypnete v detaile vozidla.</p>`],
  ['Vodiči, tachograf a body', 'vodici', `<p>Vodič smie jazdiť 9 h denne, po 4,5 h nasleduje 45 min prestávka a po 9 h jazdy 11 h denný odpočinok. <b>Dvojposádka</b> (dvaja vodiči) sa strieda a jazdí bez nočného odpočinku.</p><p>Za priestupky vodiči dostávajú body – pri 12 bodoch zákaz činnosti na 3 mesiace. Body ubúdajú pri jazde bez priestupkov. <b>Spokojnosť</b> závisí od mzdy oproti trhu, nadčasov, odmien a firemných akcií – nespokojní ľudia dávajú výpoveď.</p>`],
  ['Oprávnenia a školenia', 'skolenia', `<p>B – osobné a dodávky, C1 – do 7,5 t, C – nákladné, CE – ťahač s návesom, ADR – nebezpečný tovar, preukaz strojníka a žeriavnika pre stroje. Školenia sa robia v <b>Zamestnancoch</b>; vlastné <b>školiace stredisko</b> ich zlacní o 40 %.</p>`],
  ['Mýto', 'myto', `<p>Mýto sa platí za kilometre po diaľniciach, rýchlostných cestách a cestách I. triedy. Sadzba závisí od kategórie vozidla. V zahraničí platí sadzba podľa štátu – najdrahšie je Rakúsko a Nemecko. Elektrické ťahače platia o 75 % menej, ťahače na LNG o 40 % menej. Osobné autá a dodávky do 3,5 t mýto neplatia.</p>`],
  ['Medzinárodná doprava a diéty', 'mkd', `<p>Na medzinárodnú dopravu treba <b>licenciu Spoločenstva</b> (1 200 €, 5 dní). Vodičovi patria zahraničné diéty 52 € za každý deň v zahraničí. Z cudziny sa oplatí brať <b>spätné vozby</b> – hra ich ponúka z miest, kde vaše vozidlo stojí. Pri flexibilnom termíne sa dá poslať len <b>náves vlakom</b>.</p>`],
  ['Palivo', 'palivo', `<p>Vozidlá tankujú počas jazdy samy. Na vlastnej základni je nafta lacnejšia. <b>Palivová karta</b> dáva zľavu podľa mesačného odberu, <b>fixácia ceny</b> chráni pred zdražením (ale pri zlacnení platíte viac). Elektrické vozidlá sa nabíjajú cez noc – na základni lacnejšie.</p>`],
  ['Faktúry, faktoring a vymáhanie', 'faktury', `<p>Zákazníci platia o 14 až 60 dní. Platitelia <b>A</b> platia včas, <b>B</b> občas meškajú, <b>C</b> často meškajú a výnimočne nezaplatia (preto platia o 8 % viac). Vo <b>Financiách</b> môžete faktúru predať <b>faktoringu</b> (peniaze hneď za poplatok 1–5 %) alebo po 14 dňoch po splatnosti dať <b>vymáhať</b>. Faktúry 100 dní po splatnosti sa odpisujú.</p>`],
  ['Úvery, leasing a kontokorent', 'banka', `<p>Vozidlá sa dajú kúpiť za hotové alebo na <b>leasing</b>. V <b>Banke</b> si vezmete úver – výška závisí od hodnoty majetku, spoľahlivosti a v kariére aj od úrovne firmy. Pri zápornom zostatku sa platí úrok z kontokorentu 11,9 %.</p>`],
  ['Dane, odpisy a závierka', 'dane', `<p>Daň z príjmov sa platí štvrťročne zo zisku po <b>odpisoch</b> (vozidlá 4 roky, stroje 6 rokov): 10 % pri ročných výnosoch do 100 000 €, inak 21 %. Strata sa prenáša. Nákup majetku a splátky istiny nie sú náklad. Na konci roka sa zostaví <b>ročná účtovná závierka</b>.</p>`],
  ['Servis, STK a pneumatiky', 'servis', `<p>Každé vozidlo má servisný interval – po jeho prekročení rastie riziko poruchy. STK je povinná. Pneumatiky sa opotrebúvajú; v zime (november – marec) treba zimné alebo celoročné, inak je riziko nehody na snehu vyššie. Všetko nájdete v <b>Dielni</b>.</p>`],
  ['Počasie, doprava a nehody', 'pocasie', `<p>Počasie sa mení po krajoch. Sneh a poľadovica spomaľujú a zvyšujú riziko nehody. Uzávierky a kolóny sú na mape. Pri nehode platíte spoluúčasť podľa <b>poistenia</b> – bez havarijného poistenia celú škodu.</p>`],
  ['Stavby a projekty', 'stavby', `<p><b>Hodinové stavby</b>: stroj so strojníkom (alebo sklápače) pracujú na stavbe za hodinovú sadzbu. <b>Stavebné projekty</b>: klientske zákazky, verejné súťaže štátu a vlastné stavby – fázy robíte vlastnými strojmi a autami, alebo ich zadáte subdodávateľovi.</p><p><b>3D stavenisko</b>: tlačidlom 3D pri stavbe alebo projekte otvoríte živú scénu. Bager kope, sklápače odvážajú zeminu a stavba rastie podľa skutočného postupu. Práce prebiehajú v pracovné dni od 7:00 do 16:00.</p>`],
  ['Pobočky, sklad a parkovanie', 'pobocky', `<p>Vozidlá stojace mimo základne platia parkovné. <b>Pobočky</b> v iných mestách to riešia a prinášajú viac zákaziek v okolí; pobočka s dielňou má vlastnú naftu a lacnejší servis. <b>Sklad</b> so zbernou službou dáva prácu dodávkam a linkové prepravy kamiónom.</p>`],
  ['Kariéra a úrovne', 'kariera', `<p>Firma rastie od živnostníka po medzinárodnú spoločnosť. Za splnené ciele sa odomykajú ďalšie možnosti a banka požičia viac. Vo voľnej hre je všetko odomknuté hneď.</p>`],
  ['Udalosti', 'udalosti', `<p>Občas príde situácia na rozhodnutie – expresná zákazka, kontrola, žiadosť vodiča, zmena ceny nafty… Hra sa pozastaví a počká. Frekvenciu nastavíte v <b>Nastaveniach</b>.</p>`],
  ['Aktualizácie a uloženie', 'update', `<p>Postup sa ukladá automaticky. Nové verzie hra stiahne sama a opýta sa pred inštaláciou – postup zostane zachovaný. Zálohu si môžete stiahnuť v Nastaveniach.</p>`],
  ['Povahy vodičov, dôchodok a vodič mesiaca', 'povahy', `<p>Každý vodič a strojník má <b>povahu</b>: šetrný (nižšia spotreba), rýchly (rýchlejší, ale rizikovejší), spoľahlivý (menej PN), nespoľahlivý (lacnejší, častejšie PN), skúsený (menej nehôd a pokút), ambiciózny (rýchlejšie sa učí) alebo pohodár (vyššia spokojnosť). Povahu vidíte už pri nábore.</p><p>Keď vodič na jednom vozidle najazdí vyše 2 000 km, stane sa jeho <b>obľúbeným</b> – ak je naň pridelený ako stály vodič, je spokojnejší a jazdí o 3 % úspornejšie. Ľudia starnú, s praxou im rastie kvalifikácia a v 64 rokoch odchádzajú do dôchodku (mesiac vopred vás upozorníme). Každý mesiac sa vyhlasuje <b>vodič mesiaca</b> podľa tržieb a dochvíľnosti – môžete ho odmeniť.</p>`],
  ['Nafta, nádrž a kúpa firiem', 'nafta', `<p>Cena nafty sa mení každý deň – v zime býva vyššia. V <b>Areáli</b> je graf vývoja a <b>firemná nádrž</b>: naftu kúpite vo veľkoodbere o 5 centov lacnejšie a vozidlá, ktoré tankujú v sídle, ju berú najprv zo zásoby. Väčšiu nádrž dá čerpacia stanica v areáli.</p><p>Budovy areálu môžu stavať aj <b>vaše stroje</b> – stačí mať v sídle voľné rýpadlo alebo nakladač a sklápač (o 12 % lacnejšie). Od úrovne 4 môžete v menu <b>Trh a konkurencia</b> kúpiť konkurenčnú firmu aj s vozidlami, vodičmi a pobočkou.</p>`],
  ['Areál firmy a regionálne centrá', 'areal', `<p>V menu <b>Areál firmy</b> spravujete centrálu aj pobočky. V zvolenom meste môžete vybudovať výrobné prevádzky, prideliť obsluhu, uzavrieť rámcové zmluvy a objednávať suroviny. Výroba je priamo naviazaná na zásoby; vlastný asfalt a prefabrikáty možno vybrať ako zdroj stavebnej zákazky. Každá budova má niekoľko úrovní: administratíva zvyšuje ceny zákaziek a spokojnosť, dielňa zlacňuje a zrýchľuje servis v sídle, parkovisko určuje počet miest (nad kapacitu sa platí parkovné), čerpacia stanica zlacňuje naftu, sklad pridáva zberné zásielky a školiace stredisko zlacňuje školenia. Výstavba trvá niekoľko dní a naraz sa dajú stavať dve budovy. Každá úroveň má mesačnú prevádzku.</p><p><b>Regionálne centrum</b> (od úrovne 4) vznikne rozšírením pobočky s dielňou: nafta o 8 centov a servis o 25 % lacnejší a každý pracovný deň zásielky zberu a rozvozu v okolí 70 km.</p>`],
  ['Mapa: herná, reálna a satelitná', 'mapa', `<p>Na mape prepnete vľavo hore typ zobrazenia. <b>Herná</b> mapa funguje vždy, aj bez internetu. <b>Mapa</b> ukazuje skutočné cesty, obce, rieky a lesy z OpenStreetMap a dá sa priblížiť až na ulice. <b>Satelit</b> zobrazuje satelitné snímky Sentinel-2 s cestami a názvami. Reálna a satelitná mapa potrebujú internet – bez neho sa hra sama vráti na hernú mapu. Vo webovej verzii je k dispozícii len herná mapa.</p><p>Vozidlá, trasy, stavby a udalosti sú na všetkých typoch mapy. Na vozidlo kliknete rovnako ako predtým.</p>`]
];
function vPrirucka() {
  const q = (filters.helpQ || '').toLowerCase();
  const list = HELP.filter(([t, , h]) => !q || (t + ' ' + h.replace(/<[^>]+>/g, '')).toLowerCase().includes(q));
  return `<div class="vh"><div><h1>Príručka</h1><p>Stručné vysvetlenie, ako funguje hra a reálne pravidlá dopravy, ktoré v nej platia.</p></div></div>
  <input id="help-q" type="search" placeholder="Hľadať v príručke (napr. mýto, diéty, faktoring)" value="${esc(filters.helpQ || '')}" style="max-width:520px;margin-bottom:14px">
  <section class="card"><div class="bd np help">${list.map(([t, id, h], i) => `<details ${q || i === 0 ? 'open' : ''} id="h-${id}"><summary>${esc(t)}</summary><div class="hb">${h}</div></details>`).join('') || '<p class="hint" style="padding:16px">Nič sa nenašlo.</p>'}</div></section>`;
}
/* ---------- Kariéra ---------- */
function lockNote(f) {
  if (E.unlocked(f)) return '';
  const L = E.FEATURES[f][0];
  return `<div class="lock"><span aria-hidden="true">🔒</span><div><b>${esc(E.FEATURES[f][1])} – od úrovne ${L} (${esc(E.LEVELS[L - 1].n)})</b><span>Ponuky si môžete prezerať, prijať ich budete môcť po povýšení firmy.</span></div><a class="btn sm" href="#kariera">Kariéra</a></div>`;
}
const fmtReq = (k, v, tgt) => tgt && k === 'profit3' ? 'v zisku' : k === 'rev30' || k === 'profit3' ? eur(v) : k === 'rank' ? v + '. miesto' : k === 'rep' ? v + ' %' : String(v);
function vKariera() {
  const s = S(), pr = E.careerProgress(), lv = pr.level, free = s.career && s.career.free;
  const done = pr.reqs.filter(r => r.ok).length;
  return `<div class="vh"><div><h1>Kariéra</h1><p>Rast firmy od živnostníka po medzinárodnú spoločnosť.${free ? ' Hráte voľnú hru – všetko je odomknuté, úrovne slúžia ako ciele.' : ''}</p></div></div>
  <section class="card lvl-hero"><div class="bd"><div class="lvl-top"><div class="lvl-num">${lv}</div><div class="grow"><span class="mute">Aktuálna úroveň</span><h2>${esc(pr.cur.n)}</h2><p>${esc(pr.cur.d)}</p></div><div class="lvl-loan"><span class="mute">Úverový rámec banky</span><b>${free ? 'podľa bonity' : eur(pr.cur.loan)}</b></div></div>
   ${pr.next ? `<h3 style="margin:16px 0 4px">Na úroveň ${lv + 1}: ${esc(pr.next.n)} <span class="mute" style="font-weight:400">(${done} / ${pr.reqs.length} splnené)</span></h3>
   <div class="reqs">${pr.reqs.map(r => { const pct = r.k === 'rank' ? (r.ok ? 100 : Math.max(5, Math.round(r.target / r.val * 100))) : Math.min(100, Math.max(0, Math.round(r.val / r.target * 100))); return `<div class="req ${r.ok ? 'ok' : ''}"><div class="rq-h"><span>${r.ok ? '✓ ' : ''}${esc(r.n)}</span><b>${fmtReq(r.k, r.val)} / ${r.k === 'rank' ? 'top ' + r.target : fmtReq(r.k, r.target, true)}</b></div>${bar(pct)}</div>`; }).join('')}</div>` : '<p style="margin-top:14px"><b>Dosiahli ste najvyššiu úroveň.</b> Gratulujeme!</p>'}
  </div></section>
  <section class="card" style="margin-top:16px"><div class="hd"><h2>Úrovne a odomykanie</h2></div><div class="bd np"><ol class="lvls">${E.LEVELS.map((L, i) => { const n = i + 1, un = Object.values(E.FEATURES).filter(f => f[0] === n).map(f => f[1]); return `<li class="${n < lv ? 'past' : n === lv ? 'cur' : ''}"><span class="ln">${n}</span><div class="grow"><b>${esc(L.n)}</b><span>${esc(L.d)}</span>${un.length ? `<span class="un">${n <= lv || free ? 'Odomknuté' : 'Odomkne'}: ${un.map(esc).join(', ')}</span>` : ''}${L.req.length ? `<span class="un mute">Podmienky: ${L.req.map(([k, nm, t]) => `${nm.toLowerCase()} ${k === 'rank' ? 'top ' + t : fmtReq(k, t, true)}`).join(' · ')}</span>` : ''}</div>${n < lv ? badge('Dosiahnuté', 'ok') : n === lv ? badge('Teraz', 'pri') : ''}</li>`; }).join('')}</ol></div></section>`;
}
function levelModal(n) {
  const L = E.LEVELS[n - 1], un = Object.values(E.FEATURES).filter(f => f[0] === n).map(f => f[1]);
  openModal({ title: `Povýšenie: ${L.n}`, sub: `Úroveň ${n} z ${E.LEVELS.length}`,
    body: () => `<div class="lvl-up"><div class="lvl-num big">${n}</div><p>${esc(L.d)}</p>${un.length && !(S().career || {}).free ? `<h3 style="margin:14px 0 6px">Odomknuté</h3><ul class="unl">${un.map(u => `<li>${esc(u)}</li>`).join('')}</ul>` : ''}<p class="hint" style="margin-top:12px">Spoľahlivosť firmy +3 %.${!(S().career || {}).free ? ` Banka vám teraz požičia až ${eur(L.loan)}.` : ''}</p></div>`,
    foot: () => `<a class="btn" href="#kariera" data-a="mclose">Ďalšie ciele</a><button class="btn pri" data-a="mclose">Pokračovať</button>` });
}
/* ---------- Štatistiky ---------- */
const KIND_N = { preprava: 'Domáce prepravy', mkd: 'Medzinárodná doprava', technika: 'Preprava techniky', zmluvy: 'Rámcové zmluvy', vk: 'Veľkí odberatelia (výberové konania)', 'stavby-stroje': 'Hodinové stavby – stroje', 'stavby-sklapace': 'Hodinové stavby – sklápače', projekty: 'Stavebné projekty', prenajom: 'Prenájom techniky', zimna: 'Zimná údržba', najomne: 'Nájomné z nehnuteľností' };
function statMonths(per) {
  const s = S(), cur = E.monthKey(s.t), all = new Set([cur]);
  for (const g of ['v', 'p', 'k']) for (const k in (s.perf || {})[g] || {}) for (const m in s.perf[g][k]) all.add(m);
  Object.keys(s.monthly || {}).forEach(m => all.add(m));
  const ms = [...all].sort();
  const prev = (k, n) => { let [y, m] = k.split('-').map(Number); m -= n; while (m < 1) { m += 12; y--; } return y + '-' + String(m).padStart(2, '0'); };
  if (per === 'm1') return [prev(cur, 1)];
  if (per === 'q') return [prev(cur, 2), prev(cur, 1), cur];
  if (per === 'y') return ms.filter(m => m.startsWith(cur.slice(0, 4)));
  if (per === 'all') return ms;
  return [cur];
}
function perfSum(g, key, ms) {
  const d = ((S().perf || {})[g] || {})[key] || {}, out = [0, 0, 0, 0, 0];
  for (const m of ms) if (d[m]) d[m].forEach((x, i) => { out[i] += x; });
  return out;
}
function barsSvg(rows) {
  const W = 640, H = 210, pl = 52, pr = 8, pt = 10, pb = 26, n = rows.length || 1;
  const vals = rows.flatMap(r => [r.rev, r.cost, r.res]), hi = Math.max(1000, ...vals), lo = Math.min(0, ...vals);
  const Y = v => pt + (1 - (v - lo) / (hi - lo)) * (H - pt - pb), bw = (W - pl - pr) / n;
  const tk = [lo, (lo + hi) / 2, hi].map(v => Math.round(v / 1000) * 1000);
  const line = rows.map((r, i) => (i ? 'L' : 'M') + (pl + bw * i + bw / 2).toFixed(1) + ',' + Y(r.res).toFixed(1)).join('');
  return `<svg class="stc" viewBox="0 0 ${W} ${H}" role="img" aria-label="Výnosy, náklady a výsledok po mesiacoch">${tk.map(v => `<line class="gl" x1="${pl}" x2="${W - pr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text x="${pl - 6}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${Math.round(v / 1000)} tis.</text>`).join('')}
   ${rows.map((r, i) => { const x = pl + bw * i, w = Math.max(3, bw * 0.34); return `<rect class="b-rev" x="${(x + bw * 0.14).toFixed(1)}" y="${Y(Math.max(0, r.rev)).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(0, Y(0) - Y(r.rev)).toFixed(1)}" rx="2"><title>${r.m}: výnosy ${eur(r.rev)}</title></rect><rect class="b-cost" x="${(x + bw * 0.14 + w + 2).toFixed(1)}" y="${Y(Math.max(0, r.cost)).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(0, Y(0) - Y(r.cost)).toFixed(1)}" rx="2"><title>${r.m}: náklady ${eur(r.cost)}</title></rect><text x="${(x + bw / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${r.lab}</text>`; }).join('')}
   <path class="l-res" d="${line}"/>${rows.map((r, i) => `<circle class="p-res" cx="${(pl + bw * i + bw / 2).toFixed(1)}" cy="${Y(r.res).toFixed(1)}" r="3"><title>${r.m}: výsledok ${eur(r.res)}</title></circle>`).join('')}</svg>
   <div class="legend"><span><i class="lg-rev"></i>Výnosy</span><span><i class="lg-cost"></i>Náklady vrátane odpisov</span><span><i class="lg-res"></i>Výsledok</span></div>`;
}
function vStatistiky() {
  const s = S(), per = filters.stP || 'm0', ms = statMonths(per), nM = Math.max(1, ms.length);
  const MESK = ['jan', 'feb', 'mar', 'apr', 'máj', 'jún', 'júl', 'aug', 'sep', 'okt', 'nov', 'dec'];
  const last12 = Object.keys(s.monthly || {}).sort().slice(-12);
  const chartRows = last12.map(k => { const r = E.monthResult(k), dep = k === E.monthKey(s.t) ? E.depreciationMonth() * (E.date(s.t).getUTCDate() / 30) : r.dep; return { m: MES[+k.slice(5) - 1] + ' ' + k.slice(0, 4), lab: MESK[+k.slice(5) - 1], rev: Math.round(r.rev), cost: Math.round(r.opex + dep), res: Math.round(r.rev - r.opex - dep) }; });
  // vozidlá
  const assets = [...s.vehicles, ...s.machines];
  const vr = assets.map(a => { const x = perfSum('v', a.id, ms); if (a.trl) { const t = perfSum('v', a.trl, ms); x[1] += t[1]; } const kmCur = a.odo != null ? Math.round(a.odo - (a.odoM == null ? a.odoStart || 0 : a.odoM)) : 0, km = a.cat === 'machine' ? 0 : x[2] + (ms.includes(E.monthKey(s.t)) ? kmCur : 0); return { a, rev: x[0], cost: x[1], pr: x[0] - x[1], km, jobs: x[3], late: x[4] }; }).sort((p, q) => q.pr - p.pr);
  const maxPr = Math.max(1, ...vr.map(r => Math.abs(r.pr)));
  const tot = vr.reduce((o, r) => ({ rev: o.rev + r.rev, cost: o.cost + r.cost, km: o.km + r.km }), { rev: 0, cost: 0, km: 0 });
  // ľudia
  const pr = s.staff.map(p => { const x = perfSum('p', p.id, ms), wage = p.sal * 1.35 * (per === 'm0' ? E.date(s.t).getUTCDate() / 30 : nM); return { p, rev: x[0], jobs: x[1], late: x[2], h: x[3], wage, ratio: wage ? x[0] / wage : 0 }; }).sort((a, b) => b.rev - a.rev);
  // druhy
  const kr = Object.keys((s.perf || {}).k || {}).map(k => { const x = perfSum('k', k, ms); return { k, rev: x[0], n: x[1] }; }).filter(r => r.rev > 0).sort((a, b) => b.rev - a.rev);
  const kTot = kr.reduce((a, r) => a + r.rev, 0) || 1;
  // trasy
  const R = (s.perf || {}).r || {}, routes = Object.entries(R).sort((a, b) => b[1][0] - a[1][0]).slice(0, 10);
  const loss = vr.filter(r => r.pr < 0 && r.a.cat !== 'machine' && (s.t - (r.a.bought || 0)) > 45 * 1440);
  const perSel = `<div class="seg per">${[['m0', 'Tento mesiac'], ['m1', 'Minulý mesiac'], ['q', '3 mesiace'], ['y', 'Tento rok'], ['all', 'Celkovo']].map(([k, n]) => `<button type="button" class="${per === k ? 'on' : ''}" data-a="stp" data-id="${k}">${n}</button>`).join('')}</div>`;
  return `<div class="vh"><div><h1>Štatistiky</h1><p>Čo vám zarába a čo nie – podľa vozidiel, ľudí, druhov zákaziek a trás.</p></div></div>
  ${perSel}
  <div class="kpis" style="margin-top:14px"><div class="kpi"><span>Výnosy vozidiel a strojov</span><b>${eur(tot.rev)}</b></div><div class="kpi"><span>Ich priame náklady</span><b>${eur(tot.cost)}</b><small>palivo, mýto, servis, pneu, poistenie</small></div><div class="kpi"><span>Príspevok k zisku</span><b class="${tot.rev - tot.cost < 0 ? 'bad' : 'ok'}">${eur(tot.rev - tot.cost)}</b><small>pred mzdami a odpismi</small></div><div class="kpi"><span>Výnos na km</span><b>${tot.km ? nf2.format(tot.rev / tot.km) + ' €' : '–'}</b><small>${kmf(tot.km)}</small></div></div>
  ${loss.length ? `<div class="note warn">Stratové vozidlá v tomto období: ${loss.map(r => `<b>${esc(r.a.plate || E.assetName(r.a))}</b> (${eur(r.pr)})`).join(', ')}. Zvážte iné nasadenie alebo predaj.</div>` : ''}
  <section class="card" style="margin-top:16px"><div class="hd"><h2>Výsledky po mesiacoch</h2><span class="mute">posledných ${chartRows.length} mes.</span></div><div class="bd">${chartRows.length ? barsSvg(chartRows) : '<p class="hint">Zatiaľ bez údajov.</p>'}</div></section>
  <section class="card" style="margin-top:16px"><div class="hd"><h2>Vozidlá a stroje</h2><span class="mute">bez mzdy a odpisov</span></div><div class="bd np">${table([{ h: 'Vozidlo', k: 'n' }, { h: 'Výnosy', k: 'r', num: true }, { h: 'Náklady', k: 'c', num: true }, { h: 'Príspevok', k: 'p', num: true }, { h: 'km', k: 'km', num: true }, { h: '€/km', k: 'pk', num: true }, { h: 'Jazdy', k: 'j', num: true }],
    vr.map(r => ({ n: `<b>${esc(r.a.plate || E.assetName(r.a))}</b><span class="sub">${esc(r.a.plate ? E.assetName(r.a) : D.CATS[r.a.cat].s)}</span>`, r: eur(r.rev), c: eur(r.cost), p: `<b class="${r.pr < 0 ? 'bad' : 'ok'}">${eur(r.pr)}</b><span class="pbar"><i class="${r.pr < 0 ? 'neg' : ''}" style="width:${Math.round(Math.abs(r.pr) / maxPr * 100)}%"></i></span>`, km: r.km ? r.km.toLocaleString('sk-SK') : '–', pk: r.km ? nf2.format(r.rev / r.km) : '–', j: r.jobs ? `${r.jobs}${r.late ? `<span class="sub bad">${r.late} mešk.</span>` : ''}` : '–' })), { empty: 'Zatiaľ žiadne vozidlá.' })}</div></section>
  <div class="cols" style="margin-top:16px"><section class="card"><div class="hd"><h2>Zamestnanci</h2></div><div class="bd np">${table([{ h: 'Meno', k: 'n' }, { h: 'Výnosy', k: 'r', num: true }, { h: 'Jazdy / hodiny', k: 'j', num: true }, { h: 'Mzdové náklady', k: 'w', num: true }, { h: 'Výnos na 1 € mzdy', k: 'x', num: true }],
    pr.map(r => ({ n: `<b>${esc(r.p.n)}</b><span class="sub">${r.p.role === 'driver' ? 'vodič' : 'strojník'}</span>`, r: eur(r.rev), j: `${r.jobs || 0}${r.h ? ` / ${Math.round(r.h)} h` : ''}${r.late ? `<span class="sub bad">${Math.round(r.late / Math.max(1, r.jobs) * 100)} % meškaní</span>` : ''}`, w: eur(r.wage), x: `<b class="${r.ratio < 1.5 ? 'bad' : r.ratio > 4 ? 'ok' : ''}">${r.ratio ? nf2.format(r.ratio) + ' €' : '–'}</b>` })))}</div></section>
  <section class="card"><div class="hd"><h2>Druhy zákaziek</h2></div><div class="bd">${kr.length ? kr.map(r => `<div class="krow"><div class="kl"><b>${esc(KIND_N[r.k] || r.k)}</b><span>${eur(r.rev)} · ${r.n}×</span></div><span class="pbar wide"><i style="width:${Math.round(r.rev / kTot * 100)}%"></i></span><span class="kp">${Math.round(r.rev / kTot * 100)} %</span></div>`).join('') : '<p class="hint">Zatiaľ bez tržieb v tomto období.</p>'}</div></section></div>
  <section class="card" style="margin-top:16px"><div class="hd"><h2>Najlepšie trasy</h2><span class="mute">od začiatku hry</span></div><div class="bd np">${table([{ h: 'Trasa', k: 't' }, { h: 'Prepráv', k: 'n', num: true }, { h: 'Výnosy spolu', k: 'r', num: true }, { h: 'Priemer', k: 'a', num: true }], routes.map(([k, r]) => { const [a, b] = k.split('>'); return { t: `${E.CITY[a] ? cn(a) : a} → ${E.CITY[b] ? cn(b) : b}<span class="sub">${E.CITY[a] && E.CITY[b] ? kmf(E.km(a, b)) : ''}</span>`, n: r[1], r: eur(r[0]), a: eur(r[0] / r[1]) }; }), { empty: 'Zatiaľ žiadne doručené prepravy.' })}</div></section>`;
}
function drawChart() {
  const host = $('#chart'); if (!host) return;
  const s = S(), pts = s.hist.concat([{ t: s.t, bal: Math.round(s.money) }]);
  const w = Math.max(280, host.clientWidth - 32), h = 220, pad = [56, 10, 16, 22];
  const xs = pts.map(p => p.t), ys = pts.map(p => p.bal);
  const x0 = Math.min(...xs), x1 = Math.max(...xs) || 1, lo = Math.min(...ys), hi = Math.max(...ys), pd = Math.max((hi - lo) * 0.15, Math.abs(hi) * 0.02, 1000), y0 = lo - pd, y1 = hi + pd;
  const X = t => pad[0] + (t - x0) / ((x1 - x0) || 1) * (w - pad[0] - pad[1]), Y = v => pad[2] + (1 - (v - y0) / ((y1 - y0) || 1)) * (h - pad[2] - pad[3]);
  const ticks = [y0, (y0 + y1) / 2, y1];
  const line = pts.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ',' + Y(p.bal).toFixed(1)).join('');
  host.innerHTML = `<svg viewBox="0 0 ${w} ${h}" style="height:${h}px">${ticks.map(v => `<line class="gl" x1="${pad[0]}" x2="${w - pad[1]}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${pad[0] - 6}" y="${Y(v) + 4}" text-anchor="end">${nf0.format(Math.round(v / 1000))} tis.</text>`).join('')}
  <path class="ar" d="${line}L${X(x1).toFixed(1)},${Y(y0)}L${X(x0).toFixed(1)},${Y(y0)}Z"/><path class="ln" d="${line}"/>
  <text x="${pad[0]}" y="${h - 4}">${E.fmtDate(x0)}</text><text x="${w - pad[1]}" y="${h - 4}" text-anchor="end">${E.fmtDate(x1)}</text></svg>`;
}
const LIVERY = ['#1d4ed8', '#0f766e', '#15803d', '#b91c1c', '#c2410c', '#a16207', '#7c3aed', '#be185d', '#334155', '#0e7490'];
function liveryCard() {
  const s = S(), col = s.company.color || '#1d4ed8', ini = s.company.ini || s.company.name.replace(/[^A-Za-zÁ-ž ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
  return `<section class="card"><div class="hd"><h2>Polep vozidiel</h2></div><div class="bd"><div class="livery-prev" style="--livery:${col}"><span class="liv-logo">${esc(ini)}</span>${ic3(D.MI['daf-xg480'], 'xl', { trl: { id: 'krone-profiliner', eq: D.MI['krone-profiliner'].eq } })}${ic3(D.MI['mb-sprinter'], 'xl')}${ic3(D.MI['man-tgl-12'], 'xl', { body: 'plachta' })}</div>
   <div class="swatches">${LIVERY.map(c => `<button type="button" class="sw ${c === col ? 'on' : ''}" style="background:${c}" data-a="livc" data-id="${c}" aria-label="Farba ${c}"></button>`).join('')}</div>
   <label class="f" for="liv-ini" style="margin-top:10px">Iniciály na vozidlách (max. 3 znaky)</label><input id="liv-ini" maxlength="3" value="${esc(ini)}" style="max-width:120px">
   <p class="hint" style="margin-top:8px">Farba firmy sa použije na ikonách vozidiel, na okraji značiek vozidiel na mape a v logu v bočnom paneli.</p></div></section>`;
}
function soundCard() {
  if (!window.AUDIO || !AUDIO.supported()) return '';
  const c = AUDIO.cfg(), pc = v => Math.round(v * 100);
  const sl = (id, n, v) => `<div><label class="f" for="${id}">${n} <span class="mute">${pc(v)} %</span></label><input type="range" id="${id}" min="0" max="100" step="5" value="${pc(v)}" class="rng"></div>`;
  return `<section class="card"><div class="hd"><h2>Zvuk a hudba</h2><span class="badge ${c.on ? 'ok' : ''}">${c.on ? 'Zapnuté' : 'Vypnuté'}</span></div><div class="bd">
    <p class="hint">Zvuky aj hudba sa tvoria priamo v hre. Hudba sa mení a neopakuje sa dokola.</p>
    <label class="chk"><input type="checkbox" data-a="snd-on" ${c.on ? 'checked' : ''}> <b>Zvuk zapnutý</b></label>
    <div class="snd-grid">${sl('snd-master', 'Celková hlasitosť', c.master)}${sl('snd-music', 'Hudba', c.music)}${sl('snd-sfx', 'Efekty a stavenisko', c.sfx)}</div>
    <label class="chk"><input type="checkbox" data-a="snd-click" ${c.click ? 'checked' : ''}> Zvuk pri kliknutí na tlačidlá</label>
    <div class="row" style="margin-top:10px;gap:6px;flex-wrap:wrap">${[['coin', 'Faktúra'], ['engine', 'Motor'], ['horn', 'Klaksón'], ['achievement', 'Úspech']].map(([k, n]) => `<button class="btn sm ghost" data-a="snd-test" data-v="${k}">▶ ${n}</button>`).join('')}</div>
  </div></section>`;
}
function soundFor(type, msg) {
  if (!window.AUDIO) return;
  if (/Povýšenie!/.test(msg)) return AUDIO.play('levelup');
  if (/nehod/i.test(msg) && type === 'bad') return AUDIO.play('crash', 1500);
  if (/doručené|uhradil|zaplatil faktúru|predaný za|Prijatá platba|Faktúra .* na /i.test(msg) && type !== 'bad') return AUDIO.play('coin', 700);
  if (type === 'ok') return AUDIO.play('ok', 900);
  if (type === 'warn') return AUDIO.play('warn', 1500);
  if (type === 'bad') return AUDIO.play('bad', 1500);
}
function notifyCard() {
  const c = notifyCfg(), ok = notifyPermitted(), sup = canNotify();
  return `<section class="card"><div class="hd"><h2>Upozornenia</h2>${c.on && ok ? badge('Zapnuté', 'ok') : badge('Vypnuté')}</div><div class="bd">
   <p class="hint" style="margin-bottom:10px">Systémové upozornenia, keď je hra na pozadí – minimalizovaná na počítači alebo v telefóne prepnete na inú aplikáciu.${ND && ND.kind === 'android' && !(window.DSKAndroid && DSKAndroid.notify) ? ' V mobile ich podporuje až nová verzia aplikácie (APK 0.19 a novšia).' : ''}</p>
   ${!sup ? '<p class="hint">Toto zariadenie upozornenia nepodporuje.</p>' : `<label class="chk" style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" data-a="ntf-on" ${c.on ? 'checked' : ''}> Posielať upozornenia</label>
   <div class="ntf-cats">${Object.entries(NOTIFY_CATS).map(([k, [n]]) => `<label class="chk" style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-a="ntf-cat" data-id="${k}" ${c[k] ? 'checked' : ''} ${c.on ? '' : 'disabled'}> ${esc(n)}</label>`).join('')}</div>
   ${c.on && !ok ? '<p class="hint bad" style="margin-top:8px">Upozornenia nie sú povolené v systéme. <button class="btn sm" data-a="ntf-perm">Povoliť</button></p>' : ''}`}
  </div></section>`;
}
function cloudCard() {
  if(isSandbox())return '<section class="card"><div class="hd"><h2>Online účet</h2></div><div class="bd">Testovacia kópia je len na tomto zariadení. Bežná kariéra sa neprepisuje.</div></section>';
  if (!CLOUD_ON) return '';
  if (!USER.cloud) return `<section class="card"><div class="hd"><h2>Online účet</h2></div><div class="bd"><p class="hint">Tento účet je len v tomto zariadení. Odhláste sa a prihláste sa rovnakým e-mailom a heslom – účet sa prepojí s online účtom a postup sa prenesie, takže budete môcť hrať aj v mobile.</p></div></section>`;
  const st = { 'iné zariadenie': ['Hra beží na inom zariadení', 'warn'], ok: ['Synchronizované', 'ok'], offline: ['Offline – čaká na internet', 'warn'], chyba: ['Chyba synchronizácie', 'bad'], off: ['Vypnuté', ''] }[Sync.state] || ['–', ''];
  return `<section class="card"><div class="hd"><h2>Online účet</h2>${badge(Sync.dirty && Sync.state==="ok" ? "Čaká na uloženie" : st[0], Sync.dirty && Sync.state==="ok" ? "warn" : st[1])}</div><div class="bd"><dl class="dl"><dt>E-mail</dt><dd>${esc(USER.email)}</dd><dt>Toto zariadenie</dt><dd>${esc(devName(deviceId()))}</dd><dt>Posledné uloženie</dt><dd>${Sync.last ? new Date(Sync.last).toLocaleTimeString('sk-SK') : '–'}</dd></dl>
   <p class="hint" style="margin-top:10px">Pred prechodom na iné zariadenie stlačte Uložiť online teraz a počkajte na potvrdenie. Automatické ukladanie prebieha každú minútu. Na inom zariadení sa stačí prihlásiť rovnakým e-mailom a heslom.</p>
   <div class="row" style="margin-top:10px"><button class="btn" data-a="sync">Uložiť online teraz</button></div></div></section>`;
}
function validSandbox(st,id){return st?.v===2&&st.sandbox===true&&st.user===id;}
function sandboxSwitch(next){
  stopLoop();closeModal();mapSel=null;
  E.S=E.migrate(next);E.S.speed=0;
  if(mapView){mapView.destroy();mapView=null;}
  startApp();saveGame();
}
function sandboxEnter(reset=false){
  if(isSandbox()||Sync.lost||Sync.busy)return toast('Počkajte na dokončenie synchronizácie.','warn');
  if(!saveGame())return;
  let next=LS.get(K_TEST(USER.id),null);
  if(reset||!validSandbox(next,USER.id))next=E.sandboxClone(S());
  next.user=USER.id;
  if(!LS.set(K_TEST(USER.id),next)||!LS.set(K_TEST_ACTIVE(USER.id),true))return toast('Testovaciu kópiu sa nepodarilo uložiť.','bad');
  sandboxSwitch(next);toast('Testovací režim je zapnutý.','ok');
}
function sandboxExit(){
  if(!isSandbox()||!saveGame())return;
  const next=LS.get(K_SAVE(USER.id),null);
  if(next) delete next._sync;
  if(!next||next.v!==2||next.sandbox===true)return toast('Pôvodnú kariéru sa nepodarilo načítať.','bad');
  if(!LS.set(K_TEST_ACTIVE(USER.id),false))return toast('Nepodarilo sa prepnúť režim.','bad');
  sandboxSwitch(next);Sync.check();toast('Ste späť v bežnej kariére.','ok');
}
function sandboxCard(){
  const test=isSandbox(), saved=validSandbox(LS.get(K_TEST(USER.id),null),USER.id);
  if(!test)return `<section class="card"><div class="hd"><h2>Testovací režim</h2></div><div class="bd"><p class="hint">Samostatná kópia firmy na skúšanie funkcií bez rizika pre kariéru. Lokálna, bez synchronizácie a úspechov.</p><div class="row" style="flex-wrap:wrap;margin-top:12px"><button class="btn pri" data-a="sb-enter">${saved?'Pokračovať v teste':'Vytvoriť testovaciu kópiu'}</button>${saved?'<button class="btn" data-a="sb-reset">Nová kópia kariéry</button>':''}</div></div></section>`;
  const assets=[...S().vehicles.map(a=>['vehicle',a]),...S().machines.map(a=>['machine',a]),...S().trailers.map(a=>['trailer',a])].filter(([,a])=>a.status==='idle'&&a.city&&!a.job&&!a.on&&!a.hire&&!(a.fieldUntil>S().t));
  return `<section class="card"><div class="hd"><h2>Testovací režim</h2>${badge('AKTÍVNY','warn')}</div><div class="bd stackv">
    <p class="hint">Zmeny sa ukladajú iba do testovacej firmy. Pôvodná kariéra je zachovaná.</p>
    <b>Testovacia hotovosť</b><div class="row" style="flex-wrap:wrap">${[100000,1000000,10000000].map(n=>`<button class="btn pri" data-a="sb-money" data-v="${n}">+ ${eur(n)}</button>`).join('')}</div>
    <div class="row" style="flex-wrap:wrap"><input id="sb-amount" type="number" min="1" max="100000000" step="1" placeholder="Vlastná suma v €" aria-label="Vlastná suma v eurách"><button class="btn" data-a="sb-custom">Pridať sumu</button></div>
    <b>Testovacie nástroje</b><div class="row" style="flex-wrap:wrap">
    <button class="btn" data-a="sb-unlock">Odomknúť kariérne funkcie</button><button class="btn" data-a="sb-deliver">Dodať zakúpenú techniku</button><button class="btn" data-a="sb-build">Dokončiť výstavbu areálu</button><button class="btn" data-a="sb-stock">Doplniť suroviny (4 h výroby)</button><button class="btn" data-a="sb-offers">Vygenerovať ponuky</button></div>
    <div class="field"><label class="f" for="sb-role">Okamžitý nábor</label><select id="sb-role" class="input">${[...Object.entries(E.HIRE_POS).map(([k,p])=>[k,p[2]]),...Object.entries(E.OFFICE).map(([k,p])=>[k,p.n])].map(([k,n])=>`<option value="${k}">${esc(n)}</option>`).join('')}</select></div>
    <div class="row" style="flex-wrap:wrap"><input id="sb-count" type="number" min="1" max="10" value="1" aria-label="Počet zamestnancov"><button class="btn" data-a="sb-hire">Prijať zamestnancov</button></div>
    <div class="field"><label class="f" for="sb-asset">Simulácia poruchy voľnej techniky</label><select id="sb-asset"><option value="">Vyberte techniku</option>${assets.map(([k,a])=>`<option value="${k}:${a.id}">${esc(a.plate||E.assetName(a))} · ${esc(cn(a.city))}</option>`).join('')}</select></div><button class="btn" data-a="sb-fault">Vyvolať servisnú poruchu</button>
    <button class="btn pri" data-a="sb-exit">Návrat do bežnej kariéry</button>
    </div></section>`;
}
function sandboxAction(fn){
  if(!isSandbox())return;
  const err=fn();if(err){toast(err,'warn');return;}
  saveGame();render();toast('Testovacia akcia vykonaná.','ok');
}
function simulationDiagnosticCard(){
  const d=S().simulationError;if(!d)return '';
  return `<section class="card"><div class="hd"><h2>Posledná chyba simulácie</h2></div><div class="bd stackv"><p class="hint">Diagnostika zostáva uložená aj po reštarte. Záloha postupu obsahuje podrobnosti.</p><b>${esc(d.stage||'Simulácia')}</b><p style="overflow-wrap:anywhere;user-select:text">${esc(d.message||'Neznáma chyba')}</p><span class="sub">${esc(d.version||'')} · ${esc(E.fmtT(d.t))} · ${esc(d.platform||'')}</span><button class="btn" data-a="export">Uložiť zálohu s diagnostikou</button></div></section>`;
}
function vNastavenia() {
  const s = S(), th = s.settings.theme || 'system';
  return `<div class="vh"><div><h1>Nastavenia</h1><p>Firma, menu, účet, vzhľad a záloha.</p></div></div>
  <section class="card" style="margin-bottom:16px"><div class="bd row wrap sp"><div><b>Moje menu</b><span class="sub">Viditeľnosť položiek a mobilné skratky · skryté ${s.settings.hiddenMenu?.length||0}</span></div><button class="btn pri" data-a="menu-edit">Upraviť menu</button></div></section>
  <div class="cols"><div class="stackv">
  <section class="card"><div class="hd"><h2>Firma</h2></div><div class="bd"><form id="cof"><div class="grid2"><div class="field"><label class="f" for="c-n">Obchodné meno</label><input id="c-n" type="text" value="${esc(s.company.name)}" maxlength="70"></div><div class="field"><label class="f">Sídlo</label><input type="text" value="${esc(cn(s.company.hq))}" disabled></div><div class="field"><label class="f">IČO</label><input type="text" value="${esc(s.company.ico)}" disabled></div><div class="field"><label class="f">DIČ</label><input type="text" value="${esc(s.company.dic)}" disabled></div></div><button class="btn pri" type="submit">Uložiť</button></form></div></section>
  ${sandboxCard()}
  ${simulationDiagnosticCard()}
  ${soundCard()}
  ${notifyCard()}
  ${liveryCard()}
  <section class="card"><div class="hd"><h2>Udalosti</h2></div><div class="bd"><p class="hint" style="margin-bottom:10px">Náhodné situácie, pri ktorých sa rozhodujete – expresné zákazky, kontroly, žiadosti zamestnancov, zmeny cien nafty a podobne.</p>
   <div class="row" style="align-items:center;flex-wrap:wrap;gap:10px"><span>Frekvencia</span><div class="seg">${[[0, 'Vypnuté'], [0.5, 'Zriedka'], [1, 'Normálne'], [1.7, 'Často']].map(([v, n]) => `<button type="button" class="${(s.evRate == null ? 1 : s.evRate) === v ? 'on' : ''}" data-a="evrate" data-id="${v}">${n}</button>`).join('')}</div></div>
   <label class="chk" style="margin-top:12px;display:flex;gap:8px;align-items:center"><input type="checkbox" data-a="evpop" ${(s.settings || {}).evPopup !== false ? 'checked' : ''}> Zobraziť udalosť hneď a pozastaviť hru pri rýchlosti do 5×. Pri 20× a vyššie čaká udalosť v Prehľade.</label></div></section>
  <section class="card"><div class="hd"><h2>Zobrazenie</h2></div><div class="bd"><div class="row"><button class="btn" data-a="fs">${fsEl() ? 'Ukončiť celú obrazovku' : 'Celá obrazovka'}</button><span class="hint">${IS_DESKTOP ? 'Kláves F11 prepína celú obrazovku.' : IS_ANDROID ? 'Lišty systému sa skryjú, potiahnutím od okraja sa ukážu.' : 'V prehliadači aj kláves F11.'}</span></div></div></section>
  <section class="card"><div class="hd"><h2>Vzhľad</h2></div><div class="bd"><div class="seg" role="radiogroup">${[['system', 'Podľa systému'], ['light', 'Svetlý'], ['dark', 'Tmavý']].map(([k, n]) => `<button type="button" class="${th === k ? 'on' : ''}" data-a="theme" data-v="${k}">${n}</button>`).join('')}</div></div></section>
  </div><div class="stackv">
  ${cloudCard()}
  ${USER.cloud && !isSandbox()?'<section class="card"><div class="hd"><h2>História kariéry</h2></div><div class="bd"><p class="hint">Až 10 starších verzií pri priebežnom ukladaní alebo zmene zariadenia. Stiahnutú verziu môžete načítať cez Zálohu postupu.</p><button class="btn" data-a="versions">Staršie verzie</button></div></section>':''}
  ${updatesCard()}
  <section class="card"><div class="hd"><h2>Účet</h2></div><div class="bd"><dl class="dl"><dt>Meno</dt><dd>${esc(USER.name)}</dd><dt>E-mail</dt><dd>${esc(USER.email)}</dd><dt>Založená firma</dt><dd>${new Date(s.company.founded).toLocaleDateString('sk-SK')}</dd></dl><div class="row" style="margin-top:12px"><button class="btn" data-a="logout">Odhlásiť sa</button></div></div></section>
  <section class="card"><div class="hd"><h2>Záloha postupu</h2></div><div class="bd"><p class="hint">Postup je uložený v tomto zariadení. Zálohu si môžete stiahnuť a neskôr obnoviť, aj na inom zariadení.</p><div class="row" style="margin-top:10px"><button class="btn" data-a="export">Stiahnuť zálohu</button><label class="btn" for="imp">Obnoviť zo zálohy</label><input id="imp" type="file" accept=".json,application/json" hidden></div></div></section>
  ${isSandbox()?'':`<section class="card"><div class="hd"><h2>Zrušenie firmy</h2></div><div class="bd"><p class="hint">Vymaže firmu aj celý postup. Účet ostane a môžete založiť novú firmu.</p><button class="btn danger" style="margin-top:10px" data-a="wipe">Zrušiť firmu</button></div></section>`}
  </div></div>`;
}

/* ---------- úspechy ---------- */
const ACH = [
  ['auto', 'Autopilot', 'Nechaj autodispečera vypraviť 100 jázd.', s => (s.stats.auto || 0) >= 100, s => `${Math.min(100, s.stats.auto || 0)} / 100`],
  ['year', 'Prvý rok za nami', 'Uzavri prvý účtovný rok.', s => Object.keys(s.yearReports || {}).length >= 1, s => `${Math.min(1, Object.keys(s.yearReports || {}).length)} / 1`],
  ['mkd', 'Za hranice', 'Doruč prvú medzinárodnú zákazku.', s => (s.stats.intl || 0) >= 1, s => `${Math.min(1, s.stats.intl || 0)} / 1`],
  ['europe', 'Európsky dopravca', 'Doruč náklad do 5 rôznych krajín (alebo z nich).', s => (s.stats.countries || []).length >= 5, s => `${Math.min(5, (s.stats.countries || []).length)} / 5`],
  ['crane', 'Ťažká technika', 'Kúp mobilný žeriav.', s => s.machines.some(m => D.MI[m.model].cls === 'crane'), s => s.machines.some(m => D.MI[m.model].cls === 'crane') ? '1 / 1' : '0 / 1'],
  ['rent', 'Požičovňa', 'Prenajmi stroje spolu na 30 dní.', s => (s.stats.rentDays || 0) >= 30, s => `${Math.min(30, s.stats.rentDays || 0)} / 30`],
  ['winterh', 'Zimná služba', 'Odpracuj 100 hodín zimnej údržby ciest.', s => (s.stats.winterH || 0) >= 100, s => `${Math.min(100, s.stats.winterH || 0)} / 100`],
  ['branch', 'Celoslovenská firma', 'Otvor prvú pobočku.', s => (s.company.branches || []).length >= 1, s => `${Math.min(1, (s.company.branches || []).length)} / 1`],
  ['rfqwin', 'Kľúčový dodávateľ', 'Vyhraj výberové konanie veľkého odberateľa.', s => (s.rfqResults || []).some(r => r.won), s => (s.rfqResults || []).some(r => r.won) ? '1 / 1' : '0 / 1'],
  ['top3', 'Na stupňoch víťazov', 'Dostaň sa medzi 3 najväčších dopravcov v rebríčku.', s => E.ranking().find(r => r.me).pos <= 3, s => `${E.ranking().find(r => r.me).pos}. miesto`],
  ['first', 'Prvá preprava', 'Doruč prvú zákazku.', s => s.stats.done >= 1, s => `${Math.min(1, s.stats.done)} / 1`],
  ['ten', 'Rozbehnutá firma', 'Doruč 10 zákaziek.', s => s.stats.done >= 10, s => `${Math.min(10, s.stats.done)} / 10`],
  ['hundred', 'Stovka', 'Doruč 100 zákaziek.', s => s.stats.done >= 100, s => `${Math.min(100, s.stats.done)} / 100`],
  ['ontime', 'Presne na čas', 'Doruč 25 zákaziek načas.', s => s.stats.done - s.stats.late >= 25, s => `${Math.min(25, s.stats.done - s.stats.late)} / 25`],
  ['long', 'Diaľkar', 'Doruč náklad na vzdialenosť aspoň 350 km.', s => (s.stats.maxKm || 0) >= 350, s => `${Math.round(s.stats.maxKm || 0)} / 350 km`],
  ['kraje', 'Celé Slovensko', 'Doruč náklad do všetkých 8 krajov.', s => (s.stats.kraje || []).length >= 8, s => `${(s.stats.kraje || []).length} / 8 krajov`],
  ['reefer', 'Chladiaci reťazec', 'Doruč 10 chladených nákladov.', s => ((s.stats.byEq || {}).reefer || 0) >= 10, s => `${Math.min(10, (s.stats.byEq || {}).reefer || 0)} / 10`],
  ['heavy', 'Ťažký náklad', 'Prevez stroj s hmotnosťou aspoň 30 t.', s => (s.stats.maxLowbed || 0) >= 30, s => `najviac ${nf1.format(s.stats.maxLowbed || 0)} t`],
  ['machine', 'Prvý bager', 'Kúp stavebný stroj.', s => s.machines.length >= 1, s => `${s.machines.length} / 1`],
  ['site', 'Stavbyvedúci', 'Dokonči stavebnú zákazku.', s => (s.stats.sitesDone || 0) >= 1, s => `${s.stats.sitesDone || 0} / 1`],
  ['fleet5', 'Vozový park', 'Maj 5 vozidiel.', s => s.vehicles.length >= 5, s => `${Math.min(5, s.vehicles.length)} / 5`],
  ['fleet15', 'Flotila', 'Maj 15 vozidiel.', s => s.vehicles.length >= 15, s => `${Math.min(15, s.vehicles.length)} / 15`],
  ['ev', 'Elektromobilita', 'Maj elektrickú dodávku.', s => s.vehicles.some(v => D.MI[v.model].ev), () => ''],
  ['staff', 'Zamestnávateľ', 'Zamestnávaj 10 ľudí.', s => s.staff.length >= 10, s => `${Math.min(10, s.staff.length)} / 10`],
  ['rep', 'Spoľahlivý partner', 'Dosiahni spoľahlivosť 95 % po aspoň 20 prepravách.', s => s.rep >= 95 && s.stats.done >= 20, s => `${Math.round(s.rep)} %`],
  ['million', 'Milionár', 'Maj na účte 1 000 000 €.', s => s.money >= 1e6, s => eur(s.money)]
];
function checkAch() {
  const s = S(); if (!s || isSandbox()) return; s.ach = s.ach || {};
  for (const [id, n, , ok] of ACH) if (!s.ach[id] && ok(s)) {
    s.ach[id] = s.t;
    toast('Úspech odomknutý: ' + n, 'ok'); if (window.AUDIO) AUDIO.play('achievement', 1500);
    if (ND && ND.achievement) ND.achievement(id);
  }
}
const TROPHY = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg>';
function vUspechy() {
  if(isSandbox())return '<div class="vh"><h1>Úspechy</h1></div><div class="card"><div class="bd">V testovacom režime sa úspechy nezískavajú.</div></div>';
  const s = S(); s.ach = s.ach || {};
  const got = ACH.filter(a => s.ach[a[0]]).length;
  return `<div class="vh"><div><h1>Úspechy</h1><p>Odomknuté ${got} z ${ACH.length}.</p></div></div>
  <div class="kpis"><div class="kpi"><span>Odomknuté</span><b>${got} / ${ACH.length}</b>${bar(got / ACH.length * 100, 'ok')}</div></div>
  <div class="achs">${ACH.map(([id, n, d, , prog]) => { const t = s.ach[id]; return `<div class="card ach ${t ? 'on' : ''}"><span class="ach-i">${TROPHY}</span><div><b>${esc(n)}</b><p class="mute">${esc(d)}</p><p class="hint">${t ? 'Odomknuté ' + E.fmtT(t) : esc(prog(s))}</p></div></div>`; }).join('')}</div>`;
}

/* ---------- aktualizácie a novinky ---------- */
let updBusy = false;
async function checkUpdates(auto) {
  if (!ND || !ND.update || updBusy) return;
  updBusy = true;
  let r;
  try { r = await ND.update.check(); } catch (e) { r = { error: String(e && e.message || e) }; }
  updBusy = false;
  if (r.error) { if (!auto) toast('Aktualizácie sa nepodarilo overiť: ' + r.error, 'warn'); return; }
  if (r.available) updateModal(r);
  else if (!auto) toast(`Máte najnovšiu verziu ${r.current}.`, 'ok');
}
function updateModal(r) {
  const m = r.manifest; const st = { phase: 'ask', pct: 0, err: '' };
  openModal({ title: `Dostupná aktualizácia ${esc(m.version)}`, sub: `Teraz máte verziu ${esc(r.current)}${m.date ? ' · vydané ' + esc(m.date) : ''}`,
    body: () => st.phase === 'ask' ? `<h3 style="margin-bottom:8px">Čo je nové</h3><ul class="notes">${(m.notes || []).map(x => `<li>${esc(x)}</li>`).join('') || '<li>Opravy a vylepšenia.</li>'}</ul>${r.needsInstaller ? '<p class="hint warn" style="margin-top:12px">Táto verzia mení aj samotný program, preto ju treba raz nainštalovať novým inštalátorom. Postup ostane zachovaný.</p>' : '<p class="hint" style="margin-top:12px">Postup ostane zachovaný. Hra sa po aktualizácii sama reštartuje.</p>'}`
      : `<p>${st.phase === 'done' ? 'Aktualizácia je nainštalovaná. Reštartujem hru…' : 'Sťahujem a overujem podpis aktualizácie…'}</p><div class="ld-bar" style="max-width:none;margin-top:12px;background:var(--line)"><i style="width:${Math.round(st.pct * 100)}%"></i></div>`,
    foot: () => st.phase !== 'ask' ? '' : r.needsInstaller ? `<button class="btn" data-a="mclose">Neskôr</button><button class="btn pri" data-a="u-page">Stiahnuť nový inštalátor</button>` : `<button class="btn" data-a="mclose">Neskôr</button><button class="btn pri" data-a="u-go">Aktualizovať teraz</button>`,
    async act(a) {
      if (a === 'u-page') { ND.openUrl(r.releaseUrl); return; }
      if (a !== 'u-go') return;
      saveGame(); st.phase = 'dl'; MOD.err = ''; drawModal();
      const res = await ND.update.install(m, p => { st.pct = p; const f = document.querySelector('#dlg .ld-bar i'); if (f) f.style.width = Math.round(p * 100) + '%'; });
      if (res && res.error) { st.phase = 'ask'; MOD.err = res.error; drawModal(); return; }
      st.phase = 'done'; st.pct = 1; drawModal();
      saveGame(); stopLoop();
      setTimeout(() => { closeModal(); showLoader('Spúšťam novú verziu…'); setTimeout(() => ND.reload(), 400); }, 800);
    }
  });
}
function whatsNew(from) {
  const list = (window.CHANGELOG || []).filter(e => !from || cmpVer(e.v, from) > 0);
  if (!list.length) return;
  openModal({ title: `Vitajte vo verzii ${esc(VER)}`, sub: 'Čo je nové',
    body: () => list.map(e => `<h3 style="margin:${e === list[0] ? 0 : 14}px 0 6px">Verzia ${esc(e.v)}</h3><ul class="notes">${e.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`).join(''),
    foot: () => `<button class="btn pri" data-a="mclose">Pokračovať</button>` });
}
function cmpVer(a, b) { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; } return 0; }
function updatesCard() {
  const ch = ND ? ND.info.channel : 'web';
  const shellV = ND ? ND.info.shell : '–';
  return `<section class="card"><div class="hd"><h2>Aktualizácie</h2>${badge(ch === 'steam' ? 'Steam' : ND ? (ND.kind === 'android' ? 'Android' : 'Windows') : 'Web', 'pri')}</div><div class="bd">
   <dl class="dl"><dt>Verzia hry</dt><dd>${VER.startsWith('__') ? 'vývojová' : esc(VER)}</dd><dt>Verzia programu</dt><dd>${esc(shellV)}</dd></dl>
   <p class="hint" style="margin-top:8px">${ch === 'steam' ? 'Aktualizácie zabezpečuje Steam.' : ND ? 'Hra pri spustení skontroluje novú verziu a pred inštaláciou sa opýta. Aktualizácie sú podpísané, postup sa zachová.' : 'Webová verzia sa aktualizuje sama pri ďalšom otvorení.'}</p>
   <div class="row" style="margin-top:10px">${ND && ch !== 'steam' ? `<button class="btn" data-a="upd-check">Skontrolovať aktualizácie</button>` : ''}${ND && ND.update && ND.update.openFile ? `<button class="btn" data-a="upd-file">Otvoriť súbor aktualizácie (.dsk)</button>` : ''}<button class="btn ghost" data-a="upd-news">Čo je nové</button></div></div></section>`;
}


/* ---------- dielňa a pneuservis 2.0 ---------- */
const workAsset=(kind,id)=>({vehicle:E.V,trailer:E.T,machine:E.MA})[kind]?.(id);
const workResource=(kind,id)=>({vehicle:'v:',trailer:'t:',machine:'m:'})[kind]+id;
const workMeter=a=>a.cat==='machine'?nf0.format(a.mth)+' mth':kmf(a.odo);
const workUnit=a=>a.cat==='machine'?' mth':' km';
const workCurrency=v=>eur2(v);
const workSourceRows=(type,planning=false)=>[['auto',planning&&E.warehouseClerkInfo().available.length?'Automaticky: diely zabezpečí skladník':'Automaticky: sklad / preferovaný partner'],['stock','Iba vlastný sklad (sídlo)'],['local','Miestny servis – bez čakania na dodávku'],...E.WORKSHOP_PARTNERS.filter(p=>p.type===type).map(p=>[p.id,p.n+' · '+p.grade])];
const workSelect=(id,label,rows,value)=>`<label class="cal-form-field" for="${id}">${esc(label)}<select id="${id}">${calOptions(rows,value,'')}</select></label>`;
const workQuote=q=>q.error?`<p class="err">${esc(q.error)}</p>`:`<div class="sum"><div><span>Úhrada teraz</span><b>${workCurrency(q.cash)}</b></div><div><span>Celkové náklady</span><b>${workCurrency(q.total)}</b></div><div><span>Odstávka</span><b>${dur(q.minutes)}</b></div></div>${q.lead?`<p class="hint">Z toho dodanie dielu: ${dur(q.lead)}. Cena zahŕňa dodanie na miesto servisu.</p>`:''}`;
const workDecision=r=>badge(r.decision,r.priority===0?'bad':r.priority<=2?'warn':'ok');
function workDiagnosisNote(r){
  return `<span class="sub">${r.wear==null?'':Math.round(r.wear)+' % využitej životnosti · '}zostáva ${nf0.format(r.left)} ${r.unit}${r.due!=null?' · odhad '+E.fmtDate(r.due):''}</span><span class="sub">${esc(r.reason)}</span>${r.level!=='ok'?'<b class="service-action">'+esc(r.action)+'</b>':''}${r.symptom?'<span class="sub">Možný herný príznak: '+esc(r.symptom)+'</span>':''}${r.plan?'<span class="sub">Už naplánované: '+E.fmtT(r.plan.start)+' · '+esc(CAL_STATUS[r.plan.status])+'</span>':''}`;
}
function serviceModal(kind,id,initial='service'){
  const a=workAsset(kind,id);if(!a)return;
  const rows=()=>E.diagnostic(kind,id),serviceRows=()=>rows().filter(r=>r.task!=='stk'&&!r.task.startsWith('tyre:'));
  const first=serviceRows().find(r=>r.level!=='ok'&&!r.plan);
  const explicit=initial!=='service'?serviceRows().find(r=>r.task===initial&&!r.plan):null;
  const st={task:explicit?.task||first?.task||null,source:'auto',all:!!explicit&&explicit.level==='ok'};
  const quote=()=>st.task?E.maintenanceQuote(kind,id,st.task,st.source):null;
  openModal({wide:true,title:'Servis a diagnostika – '+esc(a.plate||a.serial||E.assetName(a)),sub:esc(E.assetName(a))+' · '+workMeter(a),body:()=>{
    const all=serviceRows(),needed=all.filter(r=>r.level!=='ok'),selected=all.find(r=>r.task===st.task),q=quote(),slots=E.workshopCapacity(a.city||S().company.hq),other=rows().filter(r=>r.level!=='ok'&&(r.task==='stk'||r.task.startsWith('tyre:')));
    const show=st.all?all:needed;
    return `<div class="cal-form"><div class="service-summary"><div><b class="${needed.some(r=>r.priority===0)?'bad':needed.length?'warn':'ok'}">${needed.length?needed.length+' servisných položiek vyžaduje pozornosť':'Nie je potrebná žiadna výmena'}</b><span class="sub">${needed.filter(r=>r.priority===0).length} neodkladných · ${needed.filter(r=>r.plan).length} už naplánovaných</span></div><button class="btn pri" data-a="work-all-plan">Zákazkový list</button></div>
    ${other.length?`<div class="work-detail"><span>Ďalšie odporúčania: ${other.map(r=>esc(r.action)).join('; ')}</span><button class="btn sm" data-a="work-all-plan">Zahrnúť do plánu</button></div>`:''}
    <div class="row sp"><h3>Čo treba meniť</h3><button class="btn sm" data-a="work-show-all" aria-pressed="${st.all}">${st.all?'Len odporúčané':'Všetky komponenty ('+all.length+')'}</button></div>
    <div class="service-choice-list">${show.map(r=>`<button class="service-choice ${r.task===st.task?'selected':''}" data-a="work-pick" data-v="${esc(r.task)}" aria-pressed="${r.task===st.task}" ${r.plan?'disabled':''}><span class="service-choice-head"><b>${esc(r.n)}</b>${workDecision(r)}</span>${bar(r.wear,wearTone(r.wear))}${workDiagnosisNote(r)}<span class="sub">Modelová cena v centrále: ${workCurrency(r.cash)} · ${dur(r.minutes)} · voľné sady: ${r.stock}</span></button>`).join('')||'<p class="hint">Všetky servisné komponenty sú v poriadku. Voliteľnú preventívnu údržbu nájdeš pod „Všetky komponenty“.</p>'}</div>
    ${selected?`<h3>Vybraný úkon: ${esc(selected.action)}</h3>${workSelect('work-source','Zdroj dielov',workSourceRows('part'),st.source)}
    <div class="work-detail"><span>Servisné miesta v meste</span><b>${slots.used} / ${slots.cap} obsadené</b></div>
    ${q?.error?'':`<p class="hint">Diel: ${esc(E.partnerName(q.kit.partner))}${q.kit.stock?' · z vlastného skladu':''} · životnosť ${Math.round(q.kit.life*100)} % štandardu. Práca ${workCurrency(q.labour)}.</p>`}${q?workQuote(q):''}
    ${selected.level==='ok'?'<p class="hint">Preventívna výmena: diagnostika zatiaľ nehlási potrebu výmeny.</p>':''}`:''}
    <p class="hint">Diagnostika simuluje životnosť skupín dielov, nie skutočné merania jednotlivých súčiastok. Výmena obnoví iba zvolenú skupinu. Pri viacerých úkonoch použi zákazkový list.</p></div>`;
  },foot:()=>`<button class="btn" data-a="mclose">Späť</button><button class="btn" data-a="work-plan" ${st.task?'':'disabled'}>Naplánovať vybraný</button><button class="btn pri" data-a="work-do" ${st.task&&E.serviceFree(a)?'':'disabled'}>Objednať vybraný</button>`,
  change(t){if(t.id==='work-source')st.source=t.value;drawModal();},
  act(x,b){
    if(x==='work-show-all'){st.all=!st.all;if(!st.all&&serviceRows().find(r=>r.task===st.task)?.level==='ok')st.task=first?.task||null;drawModal();}
    if(x==='work-pick'){if(serviceRows().some(r=>r.task===b.dataset.v&&!r.plan)){st.task=b.dataset.v;st.source='auto';drawModal();}}
    if(x==='work-all-plan')workshopBundleModal(kind,id);
    if(x==='work-do'&&st.task)modalAct(()=>serviceRows().find(r=>r.task===st.task)?.plan?'Tento úkon už má plán.':E.service(kind,id,st.task,st.source));
    if(x==='work-plan'&&st.task){const q=quote();if(serviceRows().find(r=>r.task===st.task)?.plan)return;calendarModal({kind:'service',resource:workResource(kind,id),task:st.task,source:st.source,hours:q?.error?4:Math.ceil(q.minutes/15)/4,serviceCity:S().company.hq});}
  }});
}
function tyreModal(kind,id){
  const a=workAsset(kind,id);if(!a?.tyres)return;
  const season=E.isWinter(S().t)?'zimne':'letne',st={action:E.tyreWear(a)>=85?'new':'swap',type:season,source:'auto',withTrailer:true};
  if(st.action==='swap'&&a.tyres.type===season&&(!a.trl||E.T(a.trl)?.tyres.type===season))st.action='new';
  openModal({title:'Pneuservis – '+esc(a.plate),sub:esc(E.assetName(a)),body:()=>{
    const items=[a,...(kind==='vehicle'&&st.withTrailer&&a.trl?[E.T(a.trl)]:[])],q=E.tyreQuote(kind,id,st.action,st.type,st.source,st.withTrailer);
    return `<div class="cal-form">${kind==='vehicle'&&a.trl?`<label class="chk"><input type="checkbox" id="work-trailer" ${st.withTrailer?'checked':''}> Prezúvať aj pripojený náves</label>`:''}
    ${items.map(x=>`<div class="work-detail"><span>${plateH(x.plate)} · ${D.TYRES[x.tyres.type]}</span><b>${Math.round(E.tyreWear(x))} %</b>${bar(E.tyreWear(x),wearTone(E.tyreWear(x)))}</div>`).join('')}
    ${workSelect('work-tyre-action','Úkon',[['swap','Sezónne prezutie (uskladnené alebo kúpiť chýbajúcu sadu)'],['new','Kúpa novej sady']],st.action)}
    ${workSelect('work-tyre-type','Druh pneumatík',Object.entries(D.TYRES),st.type)}
    ${workSelect('work-tyre-source','Zdroj novej sady',workSourceRows('tyre'),st.source)}
    ${q.error?'':q.rows.map(r=>`<div class="work-detail"><span>${plateH(r.a.plate)} · ${r.kit?esc(E.partnerName(r.kit.partner))+(r.kit.stock?' / sklad':''):'uskladnená sada'}</span><b>${workCurrency(r.total)}</b></div>`).join('')}
    ${workQuote(q)}<p class="hint">Ak sezónna sada nie je uskladnená, cenu novej sady zobrazíme pred potvrdením. Zimné pneumatiky sa v lete a na stavbách opotrebujú rýchlejšie.</p></div>`;
  },foot:()=>`<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="t-go" ${E.serviceFree(a)?'':'disabled'}>Objednať pneuservis</button>`,change(t){if(t.id==='work-trailer')st.withTrailer=t.checked;if(t.id==='work-tyre-action')st.action=t.value;if(t.id==='work-tyre-type')st.type=t.value;if(t.id==='work-tyre-source')st.source=t.value;drawModal();},act(x){if(x==='t-go')modalAct(()=>E.tyreService(kind,id,st.action,st.type,st.source,st.withTrailer));}});
}
function partnerModal(id,seedSku=null,qty=1){
  const p=E.WORKSHOP_PARTNERS.find(x=>x.id===id);if(!p)return;
  const cats=Object.entries(D.CATS).filter(([k])=>p.type==='part'||D.OPS[k]),st={cat:E.productInfo(seedSku)?.cat||(S().vehicles[0]?.cat||'tractor'),sku:seedSku,qty:Math.min(50,Math.max(1,Math.floor(qty)||1))};
  if(!cats.some(x=>x[0]===st.cat))st.cat=cats[0][0];
  const items=()=>E.workshopCatalog(st.cat,p.type);
  openModal({title:'Objednávka – '+esc(p.n),sub:p.grade+' · dodanie '+p.hours+' h do firemného skladu',body:()=>{
    const rows=items();if(!rows.some(x=>x.sku===st.sku))st.sku=rows[0]?.sku;const q=E.partnerQuote(p.id,st.sku,st.qty);
    return `<div class="cal-form">${workSelect('work-cat','Kategória techniky',cats.map(([k,x])=>[k,x.n]),st.cat)}
    ${workSelect('work-product','Položka',rows.map(x=>[x.sku,x.n]),st.sku)}<label class="cal-form-field" for="work-qty">Počet sád (1 – 50)<input type="number" id="work-qty" min="1" max="50" step="1" value="${esc(st.qty)}"></label>
    <div class="work-detail"><span>Voľné / rezervované v sídle</span><b>${E.stockAvailable(st.sku)} / ${Math.min(E.stockCount(st.sku),E.stockReserved(st.sku))} sád</b></div>
    ${q?`<div class="sum"><div><span>Cena za sadu</span><b>${workCurrency(q.unit)}</b></div><div><span>Zľava</span><b>${Math.round(q.discount*100)} %</b></div><div><span>Celkom</span><b>${workCurrency(q.total)}</b></div></div><p class="hint">Doručenie: ${E.fmtT(S().t+q.lead)} · platba pri objednaní. Dodávka sa po doručení pripíše na sklad.</p>`:'<p class="err">Zadajte celé množstvo od 1 do 50.</p>'}</div>`;
  },foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="work-order">Objednať do skladu</button>',change(t){if(t.id==='work-cat'){st.cat=t.value;st.sku=null;}if(t.id==='work-product')st.sku=t.value;if(t.id==='work-qty')st.qty=Number(t.value);drawModal();},act(x){if(x==='work-order')modalAct(()=>{const q=Number($('#work-qty').value);return E.orderWorkshop(p.id,st.sku,q);});}});
}
function workPartners(){
  const w=E.workshopState(),format=x=>Math.round(x*100)+' %';
  return `<div class="bd"><div class="row sp"><div><h2>Obchodní partneri</h2><p class="hint">Modeloví dodávatelia pre hru. Zľava 4 % od 3 sád a 8 % od 8 sád.</p></div><button class="btn" data-a="work-tab" data-v="sklad">Sklad a objednávky</button></div>
  ${[['tyre','Pneumatiky'],['part','Náhradné diely']].map(([type,n])=>`<h3 class="work-section-title">${n}</h3><div class="work-partners">${E.WORKSHOP_PARTNERS.filter(p=>p.type===type).map(p=>{
    const active=w.preferred[type]===p.id;
    return `<article class="card work-partner"><div class="row sp"><b>${esc(p.n)}</b>${badge(p.grade,p.grade==='Prémiová'?'pri':'')}</div><p class="sub">${esc(p.desc)}</p>
    <div class="work-metrics"><div><span>Cena dielu</span><b>${format(p.price)}</b></div><div><span>Životnosť</span><b>${format(p.life)}</b></div><div><span>Doručenie</span><b>${p.hours} h</b></div></div>
    <div class="row"><button class="btn pri" data-a="work-partner" data-id="${p.id}">Objednať</button><button class="btn ${active?'ghost':''}" data-a="work-prefer" data-k="${type}" data-id="${active?'local':p.id}">${active?'Preferovaný ✓':'Preferovať'}</button></div></article>`;
  }).join('')}</div>`).join('')}<p class="hint" style="margin-top:12px">Automatický servis najprv použije kompatibilnú sadu zo skladu v sídle, inak preferovaného partnera. Ak partner nie je zvolený, použije miestny servis.</p></div>`;
}
function warehouseClerkCard(){
  const c=E.warehouseClerkInfo(),state=!c.staff.length?'Nenajatý':!c.enabled?'Vypnutý':!c.available.length?'Neprítomný':'Aktívny';
  return `<section class="work-clerk"><div class="row sp"><div><h2>Skladník ${badge(state,c.available.length?'ok':c.staff.length?'warn':'')}</h2><span class="sub">${c.staff.length?c.staff.map(p=>esc(p.n)).join(', ')+(c.available.length?' · kontrola každú hernú hodinu':''):'Najmi skladníka cez Nábor. Zabezpečí diely na opravy.'}</span></div><div class="row">${c.staff.length?`<button class="btn sm" data-a="clerk-settings">Nastavenia nákupu</button><button class="btn sm pri" data-a="clerk-now" ${c.available.length?'':'disabled'}>Skontrolovať a objednať</button>`:'<button class="btn pri" data-a="clerk-recruit">Nábor skladníka</button>'}</div></div>
  ${c.staff.length?`<div class="work-metrics"><div><span>Čerpanie za mesiac</span><b>${eur2(c.spent)} / ${eur2(c.limit)}</b></div><div><span>Rezerva účtu</span><b>${eur2(c.reserve)}</b></div><div><span>Voľný rozpočet</span><b>${eur2(c.budget)}</b></div></div>
  <span class="sub">${c.diagnostics&&!E.garageInfo().staff.length?'Servisné plány + naliehavé odporúčania diagnostiky':'Len servisné plány'+(E.garageInfo().staff.length?' (garážmajster vyžaduje schválenie)':'')} · ${c.last?'Posledná kontrola '+E.fmtT(c.last.t)+' · '+c.last.orders+' objednávok, '+c.last.sets+' sád · '+eur2(c.last.cost):'Zatiaľ bez kontroly'}</span>
  ${c.last?.blocked?`<p class="hint warn">Zostáva objednať ${c.last.blocked} sád · ${esc(c.last.reason)}</p>`:''}`:''}</section>`;
}
function warehouseClerkModal(){
  const c=E.warehouseClerkInfo();
  if(!c.staff.length)return;
  openModal({title:'Skladník – automatický nákup',sub:'Rozpočet a rozsah práce',body:()=>`<div class="cal-form">
    <label class="chk"><input type="checkbox" id="clerk-enabled" ${c.enabled?'checked':''}> Automatické objednávanie</label>
    <label class="chk"><input type="checkbox" id="clerk-diagnostics" ${c.diagnostics?'checked':''}> Pripraviť diely aj na najnaliehavejšie odporúčania diagnostiky</label>
    <label class="cal-form-field">Mesačný limit nákupov (€)<input type="number" id="clerk-limit" min="0" max="1000000000" step="1" value="${c.limit}"></label>
    <label class="cal-form-field">Minimálna hotovosť, ktorú musí ponechať na účte (€)<input type="number" id="clerk-reserve" min="0" max="1000000000" step="1" value="${c.reserve}"></label>
    <p class="hint">Skladník najskôr rieši servisné plány v centrále. Pri automatickom zdroji dielov pripraví skladovú sadu a servis počká na jej doručenie. Ručne zvolené zdroje nemení. Pri voľbe diagnostiky nakupuje len pre neodkladné alebo odporúčané výmeny, nie pre zdravé súčiastky. Ak je zamestnaný garážmajster, skladník nakupuje len pre schválené alebo ručne vytvorené servisné plány. Vypnutie nezruší už odoslané objednávky ani vytvorené skladové rezervácie.</p>
    <p class="hint">Limit platí len pre automatické objednávky skladníka; mzdy a ručné nákupy sa účtujú oddelene. Prípadné oneskorenie vidíte v zákazkových listoch.</p></div>`,
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="clerk-save">Uložiť</button>',
    act(x){if(x==='clerk-save')modalAct(()=>{const l=$('#clerk-limit'),r=$('#clerk-reserve');if(!l.value.trim()||!r.value.trim())return 'Zadajte obe sumy.';return E.setWarehouseClerk({enabled:$('#clerk-enabled').checked,diagnostics:$('#clerk-diagnostics').checked,limit:+l.value,reserve:+r.value});});}});
}
function garageCard(){
  const g=E.garageInfo();
  return `<section class="work-clerk garage-card"><div class="row sp"><div><h2>Garážmajster ${badge(g.staff.length?g.available.length?'Aktívny':'Mimo služby':'Nenajatý',g.available.length?'ok':g.staff.length?'warn':'')}</h2><span class="sub">${g.staff.length?g.staff.map(p=>esc(p.n)).join(', '):'Najmite garážmajstra na plánovanie údržby.'}</span></div><div class="row">${g.staff.length?`<button class="btn pri sm" data-a="garage-now" ${g.available.length?'':'disabled'}>Skontrolovať techniku</button>`:'<button class="btn pri" data-a="clerk-recruit">Nábor garážmajstra</button>'}<button class="btn sm" data-a="work-tab" data-v="schvalenie">Otvorené ${g.pending}</button></div></div>
  ${g.staff.length?`<div class="work-metrics"><div><span>Čaká na termín alebo zásah</span><b>${g.pending}</b></div><div><span>Neodkladné</span><b>${g.requests.filter(r=>r.status==='pending'&&r.priority===0).length}</b></div><div><span>Posledná kontrola</span><b>${g.last?E.fmtT(g.last.t):'–'}</b></div></div><span class="sub">Kontrola každú hernú hodinu.</span><label class="chk"><input type="checkbox" id="garage-auto" ${S().auto?.maint!==false?'checked':''}> Automatická údržba bez schvaľovania · spoločné nastavenie s dispečerom</label>`:''}</section>`;
}
const GARAGE_STATUS={pending:'Na schválenie',approved:'Schválené',declined:'Odložené',obsolete:'Už neaktuálne'};
function workGarage(){
  const g=E.garageInfo(),pending=g.requests.filter(r=>r.status==='pending').sort((a,b)=>a.priority-b.priority||a.created-b.created),history=g.requests.filter(r=>r.status!=='pending');
  return `<div class="bd">${garageCard()}<h2>Plánovanie údržby</h2><p class="hint">Pri zapnutej automatike garážmajster vytvorí zákazkový list v kalendári sám. Skladník zabezpečí diely v rámci rozpočtu a dispečer zohľadní návrat na centrálu. Odložené požiadavky sa opakujú po 7 dňoch, neodkladné zhoršenie aj skôr. Núdzové opravy na trase a prezutie už vlastnených sád zostávajú samostatné.</p>
  <div class="work-components garage-requests">${pending.map(r=>`<article class="card work-component"><div class="row sp"><b>${esc(r.name)}</b>${badge(r.priority===0?'Neodkladné':r.priority===1?'Odporúčaná výmena':'Preventívna údržba',r.priority===0?'bad':'warn')}</div><span class="sub">${esc(r.authorName)} · ${E.fmtT(r.created)} · ${r.tasks.length} úkonov</span><span class="sub">${r.suggestedStart!=null?'Návrh '+E.fmtT(r.suggestedStart):'Termín zatiaľ neurčený'}${r.estimate!=null?' · odhad '+eur2(r.estimate):''}</span>${r.autoIssue&&S().auto?.maint!==false?badge(esc(r.autoIssue),'warn'):''}<div class="row"><button class="btn pri" data-a="garage-review" data-id="${r.id}">Detail a schválenie</button></div></article>`).join('')||'<p class="mute">Žiadne otvorené žiadosti.</p>'}</div>
  <h3 class="work-section-title">História rozhodnutí</h3>${history.slice(0,100).map(r=>{const plan=E.calendarPlans().find(p=>p.id===r.planId);return `<div class="work-shortage"><div><b>${esc(r.name)} · ${badge(GARAGE_STATUS[r.status],r.status==='approved'?'ok':'')}</b><span class="sub">${E.fmtT(r.finished)} · ${r.tasks.length} úkonov${plan?' · '+CAL_STATUS[plan.status]+' · '+E.fmtT(plan.start):''}</span></div>${plan&&['planned','waiting'].includes(plan.status)?`<button class="btn sm" data-a="cal-edit" data-id="${plan.id}">Plán</button>`:''}</div>`;}).join('')||'<p class="hint">Zatiaľ bez rozhodnutí.</p>'}</div>`;
}
function garageReview(id){
  const detail=E.garageRequestDetails(id);
  if(!detail){toast('Žiadosť už nie je otvorená.','warn');return;}
  const {r,rows,estimate:e}=detail;
  let start=e?.slot?.start??Math.ceil(Math.max(S().t+15,e?.earliest||0)/15)*15;
  openModal({title:'Žiadosť o servis – '+r.name,sub:r.authorName+' · '+E.fmtT(r.created),body:()=>`<div class="cal-form garage-detail">
  ${rows.map(x=>`<div class="work-component-row"><div class="row sp"><b>${esc(x.action||x.n)}</b>${workDecision(x)}</div><span class="sub">${esc(x.reason)} · ${x.wear==null?'':Math.round(x.wear)+' % · '}zostáva ${nf0.format(x.left)} ${x.unit}</span><span class="sub">${workCurrency(x.cash)} · ${dur(x.minutes)}${x.sku?' · sklad '+x.stock+', na ceste '+x.incoming:''}</span></div>`).join('')||'<p class="hint">Úkony už nie sú potrebné alebo sú naplánované.</p>'}
  ${e&&!e.error?`<div class="work-metrics"><div><span>Odhad celej opravy</span><b>${eur2(e.q.total)}</b></div><div><span>Odstávka (odhad)</span><b>${dur(e.q.minutes)}</b></div><div><span>Miesto</span><b>${cn(e.city||S().company.hq)}</b></div></div>
  <label class="cal-form-field">Navrhovaný termín odstávky<input id="garage-start" type="datetime-local" step="900" value="${calDateTime(start)}" min="${calDateTime(e.earliest)}" max="${calDateTime(S().t+30*1440)}"></label>
  ${e.slot?`<p class="hint">Navrhovaný voľný interval: ${E.fmtT(e.slot.start)} – ${E.fmtT(e.slot.end)}.</p>`:'<p class="hint warn">Voľný termín nie je potvrdený. Skontrolujte rezervácie a zvoľte termín.</p>'}
  ${e.unconfirmed?`<p class="hint warn">${e.unconfirmed} sád ešte nemá potvrdené dodanie. Termín je odhad; skladník môže čakať na rozpočet.</p>`:''}
  ${e.manualReturn?'<p class="hint warn">Techniku treba dostať na centrálu; presun stroja alebo samostatného návesu zabezpečte ručne.</p>':''}
  ${e.winter?'<p class="hint warn">Technika je v zimnej pohotovosti a má blokované plánovanie.</p>':''}
  <p class="hint">Schválením vznikne rezervácia, nie okamžitá platba. Pridelenie techniky k závodu zostáva zachované. Diely a servis sa účtujú podľa skutočného zdroja a vykonania.</p>`:e?.error?`<p class="warn">${esc(e.error)}</p>`:''}</div>`,
  foot:()=>`<button class="btn" data-a="mclose">Späť</button><button class="btn" data-a="garage-decline">Odložiť o 7 dní</button><button class="btn pri" data-a="garage-approve" ${e&&!e.error&&!e.winter?'':'disabled'}>Schváliť servis</button>`,
  change(t){if(t.id==='garage-start'){const n=calParse(t.value);if(Number.isFinite(n))start=n;}},
  act(x){if(x==='garage-decline')modalAct(()=>E.declineGarageRequest(id));if(x==='garage-approve')modalAct(()=>{const t=calParse($('#garage-start').value);if(!Number.isFinite(t))return 'Zadajte platný termín.';start=t;return E.approveGarageRequest(id,start,rows.map(r=>r.task));});}});
}
function workStock(){
  const w=E.workshopState(),name=sku=>E.productInfo(sku),inbound=w.orders.filter(x=>x.status==='ordered'),value=w.stock.reduce((n,x)=>n+x.unit*x.qty,0);
  return `<div class="bd">${warehouseClerkCard()}<div class="row sp"><div><h2>Centrálny sklad · ${cn(S().company.hq)}</h2><p class="hint">Sady sú kompatibilné podľa kategórie techniky, nie univerzálne diely.</p></div><button class="btn pri" data-a="work-tab" data-v="partneri">Objednať diely</button></div>
  <div class="kpis work-kpis"><div class="kpi"><span>Sady na sklade</span><b>${w.stock.reduce((n,x)=>n+x.qty,0)} / 1 000</b></div><div class="kpi"><span>Sady na ceste</span><b>${inbound.reduce((n,x)=>n+x.qty,0)}</b></div><div class="kpi"><span>Obstarávacia hodnota</span><b>${eur(value)}</b></div></div></div>
  ${table([{h:'Položka',k:'n'},{h:'Dodávateľ',k:'p'},{h:'Sady',k:'q',num:true},{h:'Cena/sada',k:'c',num:true},{h:'Životnosť',k:'l'}],w.stock.map(x=>({n:esc(name(x.sku)?.n||x.sku)+'<span class="sub">'+esc(D.CATS[name(x.sku)?.cat]?.n||'')+'</span>',p:esc(E.partnerName(x.partner)),q:x.qty+'<span class="sub">voľné z celku '+E.stockAvailable(x.sku)+' · rezervácie '+E.stockReserved(x.sku)+'</span>',c:workCurrency(x.unit),l:Math.round(x.life*100)+' %'})),{empty:'Sklad je prázdny.'})}
  <div class="bd"><h2>Objednávky a príjem</h2></div>${table([{h:'Položka',k:'n'},{h:'Dodávateľ',k:'p'},{h:'Množstvo',k:'q'},{h:'Cena',k:'c',num:true},{h:'Dodanie',k:'d'},{h:'Stav',k:'s'}],w.orders.slice(0,200).map(x=>({n:esc(name(x.sku)?.n||x.sku)+'<span class="sub">'+esc(D.CATS[name(x.sku)?.cat]?.n||'')+'</span>',p:esc(E.partnerName(x.partner))+(x.placedByName?'<span class="sub">Skladník: '+esc(x.placedByName)+'</span>':''),q:x.qty,c:workCurrency(x.total),d:E.fmtT(x.eta),s:badge(x.status==='ordered'?'Na ceste':'Prijaté',x.status==='ordered'?'warn':'ok')})),{empty:'Žiadne objednávky.'})}`;
}
function workshopBundleModal(kind,id,planId=null){
  const a=workAsset(kind,id),s=S(),old=planId==null?null:E.calendarPlans().find(x=>x.id===planId);
  if(!a||planId!=null&&!old)return;
  const diag=()=>E.diagnostic(kind,id),options=E.plannedMaintenanceOptions(a);
  const requested=old?old.tasks:diag().filter(r=>r.level!=='ok'&&!r.plan).map(r=>({task:r.task,source:r.sku?'auto':'local'}));
  const st={start:Math.max(Math.ceil((s.t+1)/15)*15,old?.start??calDayStart(calToday()+1)+420),tasks:new Map(requested.map(r=>[r.task,r.source])),note:old?.note||'',feedback:''};
  const tasks=()=>[...st.tasks].map(([task,source])=>({task,source}));
  const quote=()=>E.bundleQuote(kind,id,tasks(),{planning:true,start:st.start,exclude:old?.id??null});
  const readStart=()=>{const t=calParse($('#bundle-start').value);if(Number.isFinite(t))st.start=t;};
  openModal({wide:true,title:old?'Upraviť zákazkový list':'Nový zákazkový list',sub:esc(a.plate||a.serial||E.assetName(a))+' · '+esc(E.assetName(a))+' · servis',body:()=>{
    const q=quote(),dr=diag();
    return `<div class="cal-form"><div class="row sp"><label class="cal-form-field" for="bundle-start">Termín nástupu<input type="datetime-local" id="bundle-start" min="${calDateTime(s.t+1)}" value="${calDateTime(st.start)}"></label><button class="btn pri" data-a="bundle-suggest">Nájsť voľný termín</button></div>
    ${st.feedback?'<p class="hint">'+esc(st.feedback)+'</p>':''}<label class="cal-form-field" for="bundle-note">Poznámka<input id="bundle-note" maxlength="120" value="${esc(st.note)}"></label>
    <div class="bundle-tasks">${options.map((opt,i)=>({opt,i,r:dr.find(x=>x.task===opt.key)})).sort((a,b)=>(a.r?.priority??4)-(b.r?.priority??4)).map(({opt,i})=>{
      const r=dr.find(x=>x.task===opt.key),locked=r?.plan&&r.plan.id!==old?.id,checked=st.tasks.has(opt.key),row=q.rows?.find(x=>x.task===opt.key);
      return `<div class="bundle-task"><label for="bundle-task-${i}"><input type="checkbox" id="bundle-task-${i}" ${checked?'checked':''} ${locked?'disabled':''}><span><b>${esc(opt.key.startsWith('tyre:')?opt.n:r?.action||opt.n)}</b><span class="sub">${locked?'Už naplánované · '+E.fmtT(r.plan.start):r?(r.wear==null?'':Math.round(r.wear)+' % · ')+nf0.format(r.left)+' '+r.unit+(r.due!=null?' · odhad '+E.fmtDate(r.due):''):'Voliteľný úkon'}</span></span>${r?workDecision(r):''}</label>${r?`<span class="sub">${esc(r.reason)}${r.level==='ok'?' · voliteľné':''}</span>`:''}
      ${checked&&opt.key!=='stk'?workSelect('bundle-source-'+i,'Zdroj dielu',workSourceRows(opt.key.startsWith('tyre:')?'tyre':'part',true),st.tasks.get(opt.key)):''}
      ${row?`<span class="sub">${workCurrency(row.cash)} · ${dur(row.minutes)} ${row.source==='stock'?badge(row.ready?'Diel dostupný v termíne':'Chýba diel v termíne',row.ready?'ok':'warn'):''}</span>`:''}</div>`;
    }).join('')}</div>
    ${q.error?`<p class="err">${esc(q.error)}</p>`:`<div class="sum"><div><span>Úkony</span><b>${q.rows.length}</b></div><div><span>Úhrada pri nástupe (odhad)</span><b>${workCurrency(q.cash)}</b></div><div><span>Odhad odstávky</span><b>${dur(q.minutes)}</b></div></div><p class="hint">Práca ${dur(q.work)} · priame dodávky ${dur(q.lead)} · predpokladaný koniec ${E.fmtT(st.start+q.minutes)}. ${q.missing.length?'Chýbajúce skladové sady budú rezervované; list počká na príjem všetkých dielov.':'Všetky zvolené zdroje sú podľa dnešného stavu dostupné.'}</p>`}
    <p class="hint">Miesto: ${cn(E.contractServiceCity(a,tasks()))}. Servis má prednosť pred zmluvnou zmenou. Dispečer skúsi nasadiť vhodnú náhradu; bez náhrady môže vzniknúť prestoj alebo pokuta. Pri oprave v depe sa použijú lokálne diely. Stroj a odpojený náves treba dopraviť. Jeden list zaberá jedno servisné miesto; náklady a termín sa pri nástupe znovu overia.</p></div>`;
  },foot:()=>`<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="bundle-save" ${st.tasks.size?'':'disabled'}>Uložiť zákazkový list</button>`,change(t){
    if(t.id==='bundle-start'){readStart();st.feedback='';}
    else if(t.id==='bundle-note'){st.note=t.value;return;}
    else if(t.id.startsWith('bundle-task-')){
      const opt=options[+t.id.split('-').pop()];if(!opt)return;
      if(t.checked){if(opt.key.startsWith('tyre:'))for(const k of [...st.tasks.keys()])if(k.startsWith('tyre:'))st.tasks.delete(k);st.tasks.set(opt.key,opt.key==='stk'?'local':'auto');}
      else st.tasks.delete(opt.key);
    }else if(t.id.startsWith('bundle-source-')){const opt=options[+t.id.split('-').pop()];if(opt&&st.tasks.has(opt.key))st.tasks.set(opt.key,t.value);}
    st.feedback='';drawModal();
  },act(x){
    if(x==='bundle-suggest'){readStart();const found=E.suggestWorkshopSlot(kind,id,tasks(),st.start,old?.id??null);if(found){st.start=found.start;st.feedback='Voľný termín: '+E.fmtT(found.start)+' – '+E.fmtT(found.end);}else st.feedback='V nasledujúcich 30 dňoch nie je vhodný termín s dostupnými dielmi.';drawModal();}
    if(x==='bundle-save')modalAct(()=>{const t=calParse($('#bundle-start').value);return E.saveWorkshopBundle(kind,id,tasks(),t,$('#bundle-note').value,old?.id??null);});
  }});
}
function workOrders(units){
  const s=S(),plans=E.calendarPlans().filter(p=>p.kind==='service'&&p.task==='bundle').sort((a,b)=>a.start-b.start),open=plans.filter(x=>['planned','waiting','running'].includes(x.status)),short=E.workshopShortages();
  const best=sku=>{const type=E.productInfo(sku)?.type,w=E.workshopState();return E.WORKSHOP_PARTNERS.find(p=>p.id===w.preferred[type])||E.WORKSHOP_PARTNERS.filter(p=>p.type===type).sort((a,b)=>a.hours-b.hours)[0];};
  return `<div class="bd">${warehouseClerkCard()}<div class="row sp"><div><h2>Servisné zákazkové listy</h2><p class="hint">Viac úkonov, jedna odstávka. Plány sú prepojené s centrálnym skladom a dispečerským kalendárom.</p></div><button class="btn" data-a="work-tab" data-v="diag">Diagnostika</button></div>
  <div class="kpis work-kpis"><div class="kpi"><span>Otvorené listy</span><b>${open.length}</b></div><div class="kpi"><span>Čakajúce</span><b>${open.filter(x=>x.status==='waiting').length}</b></div><div class="kpi"><span>Chýbajúce položky</span><b>${short.length}</b></div></div>
  <h3 class="work-section-title">Plánované odstávky</h3><div class="work-components">${plans.slice().sort((a,b)=>Number(!['planned','waiting','running'].includes(a.status))-Number(!['planned','waiting','running'].includes(b.status))||b.start-a.start).slice(0,100).map(p=>{
    const [k,i]=p.resource.split(':'),kind={v:'vehicle',t:'trailer',m:'machine'}[k],a=workAsset(kind,+i),q=E.bundleQuote(kind,+i,p.tasks,{planning:true,start:p.start,exclude:p.id}),labels=a?new Map(E.plannedMaintenanceOptions(a).map(x=>[x.key,x.n])):new Map(),editable=['planned','waiting'].includes(p.status);
    return `<article class="card work-component"><div class="row sp"><b>${esc(E.calResourceName(p.resource))}</b>${badge(CAL_STATUS[p.status],p.status==='done'?'ok':p.status==='waiting'?'warn':'pri')}</div><span class="sub">${E.fmtT(p.start)} – ${E.fmtT(p.actualEnd||p.end)}</span>
    ${p.tasks.map(t=>`<span class="sub">• ${esc(labels.get(t.task)||t.task)}${t.source==='stock'&&editable?' · '+(q.rows?.find(r=>r.task===t.task)?.ready?'diel pripravený v termíne':'chýba diel'):''}</span>`).join('')}
    ${p.reason?'<p class="hint">'+esc(p.reason)+'</p>':''}${editable?`<div class="row"><button class="btn sm pri" data-a="cal-edit" data-id="${p.id}">Upraviť</button><button class="btn sm" data-a="cal-cancel" data-id="${p.id}">Zrušiť</button></div>`:''}</article>`;
  }).join('')||'<span class="mute">Žiadne zákazkové listy.</span>'}</div>
  <h3 class="work-section-title">Diely potrebné na plánované termíny</h3>${short.length?short.map(r=>{const p=best(r.sku),item=E.productInfo(r.sku);return `<div class="work-shortage"><div><b>${esc(item?.n||r.sku)} · ${esc(D.CATS[item?.cat]?.n||'')}</b><span class="sub">Chýba ${r.qty} · prvý termín ${E.fmtT(r.first)} · ${r.plans.length} dotknutých plánov</span></div>${p?`<button class="btn sm pri" data-a="work-diag-order" data-id="${p.id}" data-v="${r.sku}" data-qty="${Math.min(50,r.qty)}">Objednať</button>`:''}</div>`;}).join(''):'<p class="hint">Pre existujúce skladové rezervácie nechýba žiadna potvrdená dodávka.</p>'}
  <h3 class="work-section-title">Vytvoriť zákazkový list</h3><div class="work-components">${units.map(([kind,a])=>{const rows=E.diagnostic(kind,a.id),rate=E.workshopRate(a);return `<article class="card work-component"><b>${esc(a.plate||a.serial||'')} · ${esc(E.assetName(a))}</b><span class="sub">${workMeter(a)} · ${rows.filter(x=>x.level!=='ok'&&!x.plan).length} nenaplánovaných odporúčaní · ${rate==null?'Zber histórie nájazdu':nf1.format(rate)+workUnit(a)+'/deň'}</span><button class="btn pri" data-a="work-bundle" data-k="${kind}" data-id="${a.id}">Vytvoriť list</button></article>`;}).join('')||'<span class="mute">Bez techniky.</span>'}</div></div>`;
}
function workDiagnosis(units){
  const only=filters.workDiag==='need';const items=units.map(([kind,a])=>({kind,a,rows:E.diagnostic(kind,a.id)})).filter(x=>!only||x.rows.some(r=>r.level!=='ok')).sort((a,b)=>a.rows.filter(x=>x.level==='ok').length/a.rows.length-b.rows.filter(x=>x.level==='ok').length/b.rows.length);
  const partner=sku=>{const type=E.productInfo(sku)?.type,w=E.workshopState();return E.WORKSHOP_PARTNERS.find(p=>p.id===w.preferred[type])||E.WORKSHOP_PARTNERS.filter(p=>p.type===type).sort((a,b)=>a.hours-b.hours)[0];};
  return `<div class="bd"><div class="row sp"><h2>Diagnostika techniky</h2><div class="row"><button class="btn sm ${only?'':'pri'}" data-a="work-diag-filter" data-v="all">Všetky</button><button class="btn sm ${only?'pri':''}" data-a="work-diag-filter" data-v="need">Vyžadujú pozornosť</button><button class="btn pri" data-a="work-tab" data-v="listy">Zákazkové listy</button></div></div><p class="hint">Živý prehľad herného opotrebenia, nie skutočná OBD diagnostika. Diely rezervujete plánom so zdrojom „Iba vlastný sklad“. Objednané sady sa priradia podľa najbližšieho termínu.</p></div><div class="bd work-components">${items.map(({kind,a,rows})=>{
    const v=kind==='vehicle'?a:kind==='trailer'&&a.on?E.V(a.on):null,home=v?E.homeReturnStatus(v):null;
    return `<article class="card work-component"><div class="row sp"><b>${a.plate?plateH(a.plate):esc(a.serial||'')} · ${esc(E.assetName(a))}</b>${badge(E.statusText(a),a.status==='idle'?'ok':'pri')}</div>
    <p class="sub">${workMeter(a)} · ${a.city?cn(a.city):'Na trase'} · ${rows.filter(x=>x.level!=='ok').length} odporúčaných úkonov · ${E.workshopRate(a)==null?'Zber histórie nájazdu':nf1.format(E.workshopRate(a))+workUnit(a)+'/deň'}</p><button class="btn pri" data-a="work-bundle" data-k="${kind}" data-id="${a.id}">Vytvoriť zákazkový list</button> <button class="btn sm" data-a="work-support" data-k="${kind}" data-id="${a.id}">Mobilný servis</button>
    ${home?`<div class="work-detail"><span>Servis na centrále · ${cn(home.plan.serviceCity)}</span><b>${E.fmtT(home.plan.start)}</b><span class="sub">${home.atHQ?'Na centrále':home.auto?'Autodispečer hľadá vyťaženie domov':'Ruční dispečing – naplánujte návrat'}${!home.atHQ&&home.latest!=null?' · odhad najneskoršieho odchodu '+E.fmtT(home.latest):''}</span></div>`:''}
    ${rows.filter(r=>!only||r.level!=='ok').map(r=>{const p=r.sku?partner(r.sku):null;return `<div class="work-component-row"><div class="row sp"><b>${esc(r.n)}</b>${workDecision(r)}</div>${r.wear==null?'':bar(r.wear,wearTone(r.wear))}<span class="sub">${r.wear==null?'':Math.round(r.wear)+' % · '}zostáva ${nf0.format(r.left)} ${r.unit} · odhad ${workCurrency(r.cash)} / ${dur(r.minutes)}</span>
    ${r.level!=='ok'?`<b class="service-action">${esc(r.action)}</b>`:''}<span class="sub">${esc(r.reason)}</span>${r.due!=null?`<span class="sub">Odhad termínu: ${E.fmtDate(r.due)}</span>`:''}${r.code?`<span class="sub"><b>${esc(r.code)}</b> · ${esc(r.symptom)} (simulované)</span>`:''}
    ${r.sku?`<span class="sub">Diel: ${esc(E.productInfo(r.sku).n)} · voľné ${r.stock} · rezervácie ${r.reserved} · na ceste ${r.incoming}</span>`:''}
    ${r.plan?`<p class="sub">${E.fmtT(r.plan.start)} · ${esc(r.plan.place||'aktuálne miesto')} · ${CAL_STATUS[r.plan.status]}${r.plan.reason?' · '+esc(r.plan.reason):''}</p>`:''}
    <div class="row">${!r.plan?`<button class="btn sm pri" data-a="work-diag-plan" data-k="${kind}" data-id="${a.id}" data-v="${r.task}" data-source="${r.sku?'stock':'local'}" data-hours="${Math.max(.25,Math.ceil(r.minutes/15)/4)}">Naplánovať</button>`:['planned','waiting'].includes(r.plan.status)?`<button class="btn sm" data-a="cal-edit" data-id="${r.plan.id}">Upraviť plán</button>`:''}
    ${p&&E.stockCount(r.sku)+r.incoming<r.reserved+(r.plan?.status==='planned'||r.plan?.status==='waiting'?0:1)?`<button class="btn sm" data-a="work-diag-order" data-id="${p.id}" data-v="${r.sku}">Objednať diel</button>`:''}</div></div>`;}).join('')}</article>`;
  }).join('')||'<p class="mute">Žiadna technika.</p>'}</div>`;
}
function workshopFleet(units){
  const s=S(),fleet=s.vehicles.filter(E.serviceFleet),jobs=s.jobs.filter(E.workshopJourney);
  return `<div class="bd"><h2>Servisná flotila</h2><p class="hint">Mobilné dielne, pneuservis a odťahovky nie sú komerčné prepravné kapacity. Výjazdy sa zobrazujú tu; cieľ počas práce nemôže odísť.</p></div>${table([{h:'Vozidlo',k:'n'},{h:'Miesto',k:'p'},{h:'Vodič',k:'d'},{h:'Stav',k:'s'},{h:'',k:'a',act:true}],fleet.map(v=>({n:plateH(v.plate)+' · '+esc(E.assetName(v)),p:v.city?cn(v.city):'Na trase',d:esc(E.P(v.drv)?.n||'Nepridelený'),s:badge(E.statusText(v),v.status==='idle'?'ok':'pri'),a:`<button class="btn sm" data-a="selveh" data-id="${v.id}">Detail</button>`})),{empty:'Servisnú techniku kúpite u predajcov.'})}
  <div class="bd"><h2>Prebiehajúce servisné jazdy a výjazdy</h2></div>${table([{h:'Servisná technika',k:'n'},{h:'Cieľ',k:'c'},{h:'Stav',k:'s'},{h:'Odhad',k:'e'}],jobs.map(j=>{const a=j.support&&workAsset(j.support.kind,j.support.id),v=E.V(j.vid);return {n:v?plateH(v.plate):'Presun',c:a?esc(a.plate||E.assetName(a)):esc(E.assetName(v)),s:badge(E.jobLabel(j),'pri'),e:E.fmtT(E.jobEta(j))};}),{empty:'Žiadne aktívne servisné jazdy.'})}
  <div class="bd"><h2>Výjazd k technike</h2><p class="hint">Vyberte odstavené vozidlo, náves alebo stroj. Zmluvné vozidlo zostane v kontrakte; počas opravy nie je dostupné.</p></div>${table([{h:'Technika',k:'n'},{h:'Miesto',k:'p'},{h:'Servis',k:'w'},{h:'Zmluva',k:'c'},{h:'',k:'a',act:true}],units.filter(([k,a])=>a.city&&['idle','site','coupled'].includes(a.status)).map(([k,a])=>({n:esc(a.plate||a.serial||E.assetName(a)),p:cn(a.city),w:Math.round(E.wearOf(a))+' %',c:esc(E.serviceContract(a)?.client||'–'),a:`<button class="btn sm pri" data-a="work-support" data-k="${k}" data-id="${a.id}">Vyslať servis</button>`})),{empty:'Žiadna dostupná technika.'})}`;
}
function networkPolicyModal(){
  const n=E.networkState();
  openModal({title:'Automatická údržba v zmluvnej sieti',body:()=>'<p class="hint">Dispečer vyberie najbližšiu dostupnú zmluvnú dielňu, dokončí bezpečný odvozný cyklus a objedná zvoz. Zmeškaný plán sa presunie, nie zdvojí.</p><label class="row"><input id="net-auto" type="checkbox" '+(n.auto?'checked':'')+'> Automaticky objednávať plánovanú údržbu</label><label class="f" for="net-reserve">Minimálna rezerva na účte (€)</label><input id="net-reserve" type="number" min="0" max="10000000" value="'+n.reserve+'"><label class="f" for="net-limit">Maximálny výdavok na jednu návštevu (€)</label><input id="net-limit" type="number" min="100" max="1000000" value="'+n.limit+'"><p class="hint">Automatika vyžaduje zamestnaného dispečera. Zmluvy nemajú paušál; účtujú sa iba vykonané herné servisné návštevy.</p>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="net-policy-ok">Uložiť</button>',act(a){if(a==='net-policy-ok')modalAct(()=>E.setNetworkPolicy($('#net-auto').checked,+$('#net-reserve').value,+$('#net-limit').value));}});
}
function networkBookingModal(kind,id){
  let q=E.networkQuote(kind,id);
  const contents=()=>q.error?'<p class="err">'+esc(q.error)+'</p>':'<dl class="dl"><dt>Servis</dt><dd><b>'+esc(q.partnerName)+'</b> · '+esc(cn(q.city))+'</dd><dt>Vzdialenosť</dt><dd>'+kmf(q.distance)+'</dd><dt>Doprava</dt><dd>'+(!q.distance?'V mieste':q.road?'Zvoz servisným vodičom':'Externý odťah / podvalník')+'</dd><dt>Termín</dt><dd>'+E.fmtT(q.end)+'</dd><dt>Údržba</dt><dd>'+eur(q.repair)+'</dd><dt>Zvoz a návrat</dt><dd>'+eur(q.fee+q.returnFee)+'</dd><dt>Celkom</dt><dd><b>'+eur(q.total)+'</b></dd></dl>'+q.rows.map(r=>'<div class="row sp work-shortage"><span>'+esc(E.calResourceName(r.resource))+' · '+esc(r.name)+'</span><b>'+eur(r.price)+'</b></div>').join('')+(q.site?'<p class="hint">Po dokončení sa technika vráti na aktívnu stavbu. Počas odstávky nevykazuje prácu.</p>':'<p class="hint">Po servise bude technika voľná v meste servisného strediska.</p>');
  openModal({title:'Objednať zmluvný servis',body:contents,foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="net-book-ok" '+(q.error||S().money<q.total?'disabled':'')+'>Objednať</button>',act(a){if(a==='net-book-ok'){const err=E.networkBook(kind,id,E.networkSignature(q));if(err){q=E.networkQuote(kind,id);MOD.err=err;drawModal();}else{closeModal();saveGame();render();}}}});
}
function workNetwork(units){
  const n=E.networkState(),s=S(),stage={out:'Presun do servisu',repair:'Servis',back:'Návrat na stavbu',done:'Hotovo'};
  const contractRows=E.SERVICE_NETWORKS.map(p=>({n:'<b>'+esc(p.name)+'</b><span class="sub">'+p.cities.length+' servisných stredísk · '+p.slots+' miesta na stredisko</span>',c:Math.round((1-p.rate)*100)+' % zľava · bez paušálu',s:badge(n.contracts.includes(p.id)?'Zazmluvnená':'Nezazmluvnená',n.contracts.includes(p.id)?'ok':''),a:'<button class="btn sm '+(n.contracts.includes(p.id)?'':'pri')+'" data-a="net-contract" data-v="'+p.id+'" data-on="'+(n.contracts.includes(p.id)?'0':'1')+'">'+(n.contracts.includes(p.id)?'Ukončiť':'Zazmluvniť')+'</button>'}));
  const visitRows=[...n.visits,...n.history.slice(0,20)].map(v=>({n:'<b>'+esc(E.calResourceName(v.keys[0]))+'</b><span class="sub">'+esc(E.SERVICE_NETWORKS.find(p=>p.id===v.partner)?.name||v.partner)+'</span>',c:esc(cn(v.origin)+' → '+cn(v.city)+(v.site?' → '+cn(v.origin):'')),s:badge(stage[v.stage]||v.stage,v.stage==='done'?'ok':'pri')+'<span class="sub">'+E.fmtT(v.finished||v.stageEnd)+'</span>',p:eur(v.total-(v.refund||0)),a:v.stage!=='done'&&v.kind==='vehicle'?'<button class="btn sm" data-a="mapfocus" data-id="'+v.asset+'">Mapa</button>':''}));
  const available=units.filter(([k,a])=>!a.networkVisit&&a.city&&['idle','site'].includes(a.status)&&!(k==='trailer'&&a.on));
  return '<div class="bd"><div class="row sp wrap"><div><h2>Zmluvná servisná sieť</h2><p class="hint">Modelové dielne na Slovensku a v Európe. Údržba pri aktuálnej polohe, bez návratu do centrály.</p></div><button class="btn pri" data-a="net-policy">Nastavenie dispečera</button></div><p>'+badge(n.auto?'Automatická údržba zapnutá':'Automatická údržba vypnutá',n.auto?'ok':'warn')+' · dispečeri: '+E.officeN('dispecer')+' · limit '+eur(n.limit)+' · rezerva '+eur(n.reserve)+'</p></div>'+table([{h:'Servisná sieť',k:'n'},{h:'Podmienky',k:'c'},{h:'Stav',k:'s'},{h:'',k:'a',act:true}],contractRows)+'<div class="bd"><h2>Objednať techniku</h2><p class="hint">Najbližší voľný servis do 300 km; odhad práce, dopravy a návratu na stavbu pred potvrdením.</p></div>'+table([{h:'Technika',k:'n'},{h:'Aktuálne mesto',k:'c'},{h:'Servisný interval',k:'w'},{h:'',k:'a',act:true}],available.map(([k,a])=>({n:esc(a.plate||a.serial||E.assetName(a))+'<span class="sub">'+esc(E.assetName(a))+'</span>',c:esc(cn(a.city)),w:Math.round(E.wearOf(a))+' %',a:'<button class="btn sm pri" data-a="net-book" data-k="'+k+'" data-id="'+a.id+'" '+(!n.contracts.length?'disabled':'')+'>Objednať servis</button>'})),{empty:'Nie je voľná technika.'})+'<div class="bd"><h2>Návštevy servisov a história</h2></div>'+table([{h:'Technika a partner',k:'n'},{h:'Trasa',k:'c'},{h:'Stav / termín',k:'s'},{h:'Náklady',k:'p'},{h:'',k:'a',act:true}],visitRows,{empty:'Zatiaľ nie sú objednané servisné návštevy.'});
}

function vDielna(){
  const s=S(),t=tabs.dielna,win=E.isWinter(s.t),w=E.workshopState();
  const units=[...s.vehicles.map(a=>['vehicle',a]),...s.trailers.map(a=>['trailer',a]),...s.machines.map(a=>['machine',a])];
  const name=a=>a.plate?plateH(a.plate):esc(a.serial||E.assetName(a));
  const unitName=a=>`<div class="row" style="flex-wrap:nowrap">${ic3(a)}${name(a)}</div><span class="sub">${esc(E.assetName(a))}</span>`;
  const status=a=>a.fieldUntil>s.t?badge('Núdzová oprava','bad')+'<span class="sub">Do '+E.fmtT(a.fieldUntil)+'</span>':badge(E.statusText(a),a.status==='idle'?'ok':a.status==='service'?'warn':'pri')+(a.status==='service'?'<span class="sub">Do '+E.fmtT(a.until)+'</span>':'');
  const serviceBtn=(kind,a,task='service')=>`<button class="btn sm" data-a="d-svc" data-k="${kind}" data-id="${a.id}" data-v="${task}">${task==='service'?'Servis':'Výmena'}</button>`;
  const tb=[['siet','Zmluvná servisná sieť'],['vyjazdy','Servisná flotila'],['plan','Plán údržby'],['diag','Diagnostika'],['schvalenie','Garážmajster'+(E.garageInfo().pending?' ('+E.garageInfo().pending+')':'')],['listy','Zákazkové listy'],['komponenty','Komponenty'],['pneu','Pneuservis'],['partneri','Obchodní partneri'],['sklad','Sklad'],['historia','História']];
  let body;
  if(t==='siet'){body=workNetwork(units);}
  else if(t==='vyjazdy'){body=workshopFleet(units);}
  else if(t==='plan'){
    const rows=units.map(([k,a])=>({k,a,w:E.wearOf(a),tw:E.tyreWear(a),stk:a.cat==='machine'?Infinity:(a.stk-s.t)/1440,c:E.componentRows(a).sort((a,b)=>b.wear-a.wear)[0]})).sort((x,y)=>Math.max(y.w,y.tw,y.c?.wear||0,100-y.stk)-Math.max(x.w,x.tw,x.c?.wear||0,100-x.stk)).map(({a,k,w,tw,stk,c})=>({
      n:unitName(a),m:workMeter(a),s:bar(w,wearTone(w))+'<span class="sub">'+Math.round(w)+' % · ostáva '+nf0.format(E.serviceDue(a))+workUnit(a)+'</span>',p:a.tyres?bar(tw,wearTone(tw))+'<span class="sub">'+D.TYRES[a.tyres.type]+' · '+Math.round(tw)+' %'+(win&&!E.winterOk(a)?' · <b class="warn">letné v zime</b>':'')+'</span>':'–',c:c?bar(c.wear,wearTone(c.wear))+'<span class="sub">'+esc(c.n)+' · '+Math.round(c.wear)+' %</span>':'–',k:a.cat==='machine'?'–':`<span class="${stk<0?'bad':stk<21?'warn':''}">${E.fmtDate(a.stk)}</span>`,st:status(a),x:serviceBtn(k,a)+` <button class="btn sm" data-a="work-support" data-k="${k}" data-id="${a.id}">Výjazd</button>`+(a.tyres?` <button class="btn sm" data-a="d-tyre" data-k="${k}" data-id="${a.id}">Pneu</button> <button class="btn sm" data-a="d-stk" data-k="${k}" data-id="${a.id}" ${E.serviceFree(a)?'':'disabled'}>STK</button>`:'')}));
    body=table([{h:'Technika',k:'n'},{h:'Nájazd',k:'m'},{h:'Servisný interval',k:'s',mobileWide:true},{h:'Komponenty',k:'c'},{h:'Pneumatiky',k:'p'},{h:'STK do',k:'k'},{h:'Stav',k:'st'},{h:'',k:'x',act:true}],rows,{empty:'Nemáte žiadnu techniku.'});
  }else if(t==='diag')body=workDiagnosis(units);
  else if(t==='schvalenie')body=workGarage();
  else if(t==='listy')body=workOrders(units);
  else if(t==='komponenty'){
    body=`<div class="bd"><p class="hint">Opotrebenie komponentov závisí od kilometrov alebo motohodín. Pri 95 % je vhodná výmena, pri 110 % je nutná oprava. Životnosť je modelová.</p></div><div class="bd work-components">${units.map(([k,a])=>`<article class="card work-component"><div class="row sp"><b>${name(a)} · ${esc(E.assetName(a))}</b>${status(a)}</div><span class="sub">${workMeter(a)}</span>${E.componentRows(a).map(c=>`<div class="work-component-row"><div class="row sp"><span>${esc(c.n)}</span><b class="${c.wear>=110?'bad':c.wear>=95?'warn':''}">${Math.round(c.wear)} %</b></div>${bar(c.wear,wearTone(c.wear))}<div class="row sp"><span class="sub">Zostáva ${nf0.format(c.left)}${workUnit(a)} · ${esc(E.partnerName(c.supplier))}</span>${serviceBtn(k,a,c.key)}</div></div>`).join('')}</article>`).join('')||'<p class="mute">Žiadna technika.</p>'}</div>`;
  }else if(t==='pneu'){
    body=`<div class="bd"><p class="hint">${win?'Zimné obdobie: potrebujete zimné alebo celoročné pneumatiky.':'Letné obdobie: zimné pneumatiky sa opotrebujú rýchlejšie.'} Evidencia po celých sadách vozidla alebo návesu.</p></div>`+table([{h:'Technika',k:'n'},{h:'Druh',k:'t'},{h:'Nájazd sady',k:'km',num:true},{h:'Opotrebenie',k:'w'},{h:'Uskladnené',k:'u'},{h:'',k:'x',act:true}],units.filter(([,a])=>a.tyres).map(([k,a])=>({n:unitName(a),t:D.TYRES[a.tyres.type]+'<span class="sub">'+esc(E.partnerName(a.tyres.supplier))+'</span>',km:kmf(a.tyres.km),w:bar(E.tyreWear(a),wearTone(E.tyreWear(a)))+'<span class="sub">'+Math.round(E.tyreWear(a))+' % · '+nf0.format(D.OPS[a.cat].tyreLife*(a.tyres.life||1))+' km </span>',u:a.stored&&Object.keys(a.stored).length?Object.keys(a.stored).map(x=>D.TYRES[x]).join(', '):'–',x:`<button class="btn sm" data-a="d-tyre" data-k="${k}" data-id="${a.id}" ${E.serviceFree(a)?'':'disabled'}>Pneuservis</button>`})),{empty:'Žiadne vozidlá.'});
  }else if(t==='partneri')body=workPartners();
  else if(t==='sklad')body=workStock();
  else{
    const history=table([{h:'Úkon / technika',k:'n'},{h:'Partner',k:'p'},{h:'Termín',k:'d'},{h:'Stav',k:'s'},{h:'Náklady',k:'c',num:true}],w.history.slice(0,200).map(x=>({n:esc(x.task)+'<span class="sub">'+esc(x.a)+'</span>'+(x.items?.map(r=>'<span class="sub">• '+esc(r.name)+' · '+workCurrency(r.price)+'</span>').join('')||''),p:esc(E.partnerName(x.partner)),d:E.fmtT(x.start)+'<span class="sub">'+E.fmtT(x.end)+'</span>',s:badge(x.status==='done'?'Hotovo':x.status==='field'?'Núdzová oprava':'Prebieha',x.status==='done'?'ok':'warn'),c:workCurrency(x.price)})),{empty:'Zatiaľ žiadne nové servisné úkony.'});
    const log=(s.costLog||[]).filter(c=>c.k==='servis'||c.k==='pneu').slice(0,200);
    body=history+'<div class="bd"><h2>Prehľad nákladov techniky (vrátane starších)</h2></div>'+table([{h:'Dátum',k:'d'},{h:'Technika',k:'a'},{h:'Úkon',k:'t'},{h:'Cena',k:'c',num:true}],log.map(c=>({d:E.fmtT(c.t),a:esc(c.a),t:esc(c.txt),c:workCurrency(c.amt)})),{empty:'Zatiaľ žiadne servisné náklady.'});
  }
  const slots=E.workshopCapacity(s.company.hq),due=units.filter(([,a])=>E.wearOf(a)>=85||E.tyreWear(a)>=85||E.componentRows(a).some(c=>c.wear>=95)).length;
  return `<div class="vh"><div><h1>Dielňa a pneuservis</h1><p>Údržba, komponenty, dodávatelia a sklad</p></div><div class="row"><button class="btn ${E.garageInfo().pending?'pri':''}" data-a="work-tab" data-v="schvalenie">Schválenie ${E.garageInfo().pending||''}</button><button class="btn" data-a="work-tab" data-v="partneri">Obchodní partneri</button><button class="btn pri" data-a="work-tab" data-v="siet">Servisná sieť</button></div></div>
  <div class="kpis work-kpis"><div class="kpi"><span>Blížiaca sa údržba</span><b>${due}</b></div><div class="kpi"><span>Obsadené miesta v sídle</span><b>${slots.used} / ${slots.cap}</b></div><div class="kpi"><span>Otvorené objednávky</span><b>${w.orders.filter(x=>x.status==='ordered').length}</b></div></div>
  <section class="card">${sectionTabs('dielna',tb,t,'work-tabs')}${body}</section>`;
}

/* ---------- náklady ---------- */
const COSTK = { palivo: 'Palivo', myto: 'Mýto', servis: 'Servis a STK', pneu: 'Pneumatiky', poistenie: 'Poistenie', pokuta: 'Pokuty' };
function vNaklady() {
  const s = S(), t = tabs.naklady, log = s.costLog || [];
  const from = s.t - 30 * 1440, m30 = {}; for (const c of log) { if (c.t < from) break; m30[c.k] = (m30[c.k] || 0) + c.amt; }
  const fuelL = log.filter(c => c.k === 'palivo' && c.t >= from && c.l).reduce((a, c) => a + c.l, 0);
  const tb = [['vozidla', 'Podľa vozidiel'], ['palivo', 'Tankovanie'], ['myto', 'Mýto'], ['vsetko', 'Všetky záznamy']];
  let body;
  if (t === 'vozidla') {
    const units = [...s.vehicles, ...s.trailers, ...s.machines];
    body = table([{ h: 'Jednotka', k: 'v' }, ...Object.entries(COSTK).map(([k, n]) => ({ h: n, k, num: true })), { h: 'Spolu', k: 'sum', num: true }, { h: 'Tachometer', k: 'km', num: true }, { h: 'Náklad na km', k: 'pk', num: true }],
      units.map(a => { const c = a.cost || {}; const sum = Object.values(c).reduce((x, y) => x + y, 0); const kmD = a.cat === 'machine' ? 0 : Math.max(0, a.odo - (a.odo0 != null ? a.odo0 : 0)); const r = { v: a.plate ? `${plateH(a.plate)}<span class="sub">${esc(E.assetName(a))}</span>` : `<b>${esc(E.assetName(a))}</b><span class="sub">${nf0.format(a.mth)} mth</span>`, sum: `<b>${eur(sum)}</b>`, km: a.cat === 'machine' ? '–' : kmf(a.odo), pk: a.cat === 'machine' || a.odo - (a.odoStart || 0) < 50 ? '–' : nf2.format(sum / (a.odo - (a.odoStart || 0))) + ' €' }; for (const k in COSTK) r[k] = c[k] ? eur(c[k]) : '–'; void kmD; return r; }), { empty: 'Žiadne vozidlá.' });
  } else {
    const kind = t === 'palivo' ? 'palivo' : t === 'myto' ? 'myto' : null;
    const rows = log.filter(c => !kind || c.k === kind).slice(0, 250).map(c => ({ d: E.fmtT(c.t), a: esc(c.a), t: esc(c.txt), x: c.l ? `${nf1.format(c.l)} l × ${nf2.format(c.price)} €` : c.kwh ? `${c.kwh} kWh` : c.km ? `${kmf(c.km)} spoplatnených` : '', k: COSTK[c.k] || c.k, c: eur2(c.amt) }));
    body = table([{ h: 'Dátum', k: 'd' }, { h: 'Vozidlo', k: 'a' }, { h: t === 'myto' ? 'Úsek' : 'Popis', k: 't' }, { h: 'Detail', k: 'x' }, ...(kind ? [] : [{ h: 'Druh', k: 'k' }]), { h: 'Suma', k: 'c', num: true }], rows, { empty: 'Zatiaľ žiadne záznamy.' });
  }
  return `<div class="vh"><div><h1>Náklady</h1><p>Prevádzkové náklady vozového parku: tankovanie, mýto po úsekoch, servis, pneumatiky a poistenie.</p></div></div>
  ${fuelCard()}
  <div class="kpis"><div class="kpi"><span>Palivo – 30 dní</span><b>${eur(m30.palivo || 0)}</b><small>${nf0.format(fuelL)} l · nafta dnes ${nf2.format(s.diesel)} €/l</small></div><div class="kpi"><span>Mýto – 30 dní</span><b>${eur(m30.myto || 0)}</b><small>len diaľnice, rýchlostné a cesty I. triedy</small></div><div class="kpi"><span>Servis a STK – 30 dní</span><b>${eur(m30.servis || 0)}</b></div><div class="kpi"><span>Pneumatiky – 30 dní</span><b>${eur(m30.pneu || 0)}</b></div><div class="kpi"><span>Pokuty – 30 dní</span><b class="${m30.pokuta ? 'bad' : ''}">${eur(m30.pokuta || 0)}</b></div></div>
  <section class="card">${sectionTabs('naklady',tb,t)}${body}</section>
  <p class="hint" style="margin-top:10px">Ceny nafty a sadzby mýta sú orientačné. Na vlastnej čerpacej stanici v sídle firmy tankujete lacnejšie.</p>`;
}


/* ---------- stavebné projekty ---------- */
function projProgress(p) { if(p.corridor)return E.publicProjectFinance(p).progress; const t = p.phases.reduce((a, ph) => a + ph.subPrice, 0); return p.phases.reduce((a, ph) => a + ph.subPrice * Math.min(1, E.projectPhaseProgress(ph) / ph.qty), 0) / (t || 1); }
const SRC = { client: 'Súkromný klient', state: 'Verejné obstarávanie', own: 'Vlastná stavba' };
const unitTxt = (ph, n) => ph.unit === 'm3' ? nf1.format(n) + ' m³' : ph.k === 'material' ? `${n} ${n === 1 ? 'jazda' : n < 5 ? 'jazdy' : 'jázd'}` : ph.k === 'build' ? dni(n) : nf1.format(n) + ' h';
function phaseRows(p) {
  return p.phases.map(ph => {
    const avail = E.phaseAvailable(p, ph);
    const units = E.projectMachines(ph), left = E.subcontractLeft(ph), displayed=E.projectPhaseProgress(ph);
    const prep=ph.k==='build'?E.constructionReadiness(p,ph):null;const road=E.roadSections(p);
    const prepTxt=prep&&p.status==='active'&&ph.done<ph.qty-1e-7?'<span class="sub"><b>Pripravené úseky: '+prep.ready+' / '+prep.sections+' ('+Math.round(prep.ready/prep.sections*100)+' %)</b></span>'+(prep.ready<prep.sections?'<span class="sub">'+(avail?'Práce môžu prebiehať súbežne.':'Čaká na ďalší pripravený úsek.')+(prep.blockers.length?' · Limit: '+esc(prep.blockers.map(x=>({dig:'výkop',haul:'odvoz',material:x.name}[x.kind]||x.name)).join(', ')):'')+'</span>':''):'';
    const loading=E.loadingAfterDig(p,ph);
    const st = loading ? badge('Výkop hotový · nakládka '+E.projectLogistics(p).loadingBays,'pri') : E.projectPhaseFinished(ph) ? badge('Hotovo', 'ok') : ph.done >= ph.qty - 1e-7 ? badge('Návrat techniky', 'pri') : ph.subQty ? badge(ph.k==='build'&&!avail?'Zazmluvnené · čaká na úsek':ph.subContract?.partner&&ph.subContract.ready>S().t?'Nástup '+E.fmtT(ph.subContract.ready,false):(ph.unit === 'm3' || prep&&prep.ready<prep.sections ? 'Odhad subdodávky ' : 'Subdodávka do ') + E.fmtT(ph.subEnd, false), 'pri') : ph.mode === 'own' ? badge(ph.k === 'build' ? 'Vlastná čata' : ph.k === 'material' ? `Vlastné vozidlá (${ph.transit} na ceste)` : ph.k === 'dig' ? `Nasadené stroje: ${units.length}` : `Sklápače: ${(ph.res && ph.res.tippers || []).length}`, 'pri') : avail ? badge('Čaká na zadanie', 'warn') : badge('Neskôr', '');
    let act = '';
    if(road?.asphalt===ph&&p.status==='active'&&ph.done<ph.qty)act+=`<button class="btn sm" data-a="road-auto" data-p="${p.id}">${road.auto?'Vypnúť':'Zapnúť'} automatický dovoz</button> `;
    if(loading)act=`<button class="btn sm pri" data-a="p-own" data-p="${p.id}" data-i="${ph.i}">Pridať rýpadlo na nakládku</button>`;
    if (avail) {
      if (ph.k === 'dig' && (!ph.mode || ph.mode === 'own')) act = `<button class="btn sm pri" data-a="p-own" data-p="${p.id}" data-i="${ph.i}">${ph.mode ? 'Pridať rýpadlo' : 'Nasadiť rýpadlo'}</button> `;
      if (ph.k === 'haul' && (!ph.mode || ph.mode === 'own')) act = `<button class="btn sm pri" data-a="p-own" data-p="${p.id}" data-i="${ph.i}">${ph.mode ? 'Pridať sklápač' : 'Vlastné sklápače'}</button> `;
      if (ph.k === 'material' && left > 0) act += `<button class="btn sm pri" data-a="p-own" data-p="${p.id}" data-i="${ph.i}">Vypraviť vozidlo</button> `;
    }
    if(p.status==='active'&&ph.k==='build'&&ph.done<ph.qty-1e-7&&!ph.subQty){
      act+=ph.crewId?`<button class="btn sm danger" data-a="crew-stop" data-p="${p.id}" data-i="${ph.i}">Uvoľniť čatu</button>`:`<button class="btn sm pri" data-a="crew-assign" data-p="${p.id}" data-i="${ph.i}">Nasadiť vlastnú čatu</button> `;
      if(ph.crewId&&avail&&units.length<E.CONSTRUCTION_MAX_UNITS)act+=` <button class="btn sm pri" data-a="crew-machine" data-p="${p.id}" data-i="${ph.i}">Pridať stroj</button>`;
      if(ph.crewId&&units.length&&!units.some(u=>E.constructionAsset(u.mid)))act+=` <button class="btn sm danger" data-a="crew-machine-stop" data-p="${p.id}" data-i="${ph.i}">Uvoľniť stroj</button>`;
    }
    if(p.status==='active'&&(avail||ph.k==='build')&&!ph.subQty&&!(ph.mode==='own'&&ph.k!=='material')&&left>0){act+=`<button class="btn sm ${ph.k==='build'?'pri':''}" data-a="p-sub" data-p="${p.id}" data-i="${ph.i}">${avail?'Ponuky subdodávateľov':'Zazmluvniť vopred'}</button>`;
    }
    const pq = (S().pend || []).filter(q => q.pid === p.id && q.i === ph.i);
    const pqTxt = pq.length ? `<span class="sub">Po jazde príde: ${pq.map(q => { const v = E.V(q.vid); return v ? `${esc(v.plate)} <button class="lnk" data-a="pend-x" data-id="${q.id}" title="Zrušiť rezerváciu" aria-label="Zrušiť rezerváciu ${esc(v.plate)}">×</button>` : ''; }).join(', ')}</span>` : '';
    const removeAction=id=>{
      if(p.status!=='active')return '';
      const release=E.projectReleasePending(ph,id),when=E.projectReleaseWhen(p,ph,id);
      return release?`<span class="badge warn">${when==='arrival'?'Uvoľní sa po príjazde':'Uvoľní sa po cykle'}</span><button class="btn sm ghost" data-a="p-keep-resource" data-p="${p.id}" data-i="${ph.i}" data-id="${id}">Ponechať</button>`:`<button class="btn sm danger" data-a="p-remove-resource" data-p="${p.id}" data-i="${ph.i}" data-id="${id}">Odobrať</button>`;
    };
    const machineTxt = units.map(({ mid, op }) => { const m = E.constructionAsset(mid), d = E.P(op); return m ? `<div class="project-resource"><span class="sub">${esc((m.plate?m.plate+' · ':'')+E.assetName(m))} · ${d ? esc(d.n) : m.cat==='machine'?'bez strojníka':'bez vodiča'} · ${m.status === 'site' && m.city === p.city ? 'na stavbe' : esc(E.statusText(m))}${ph.unit === 'm3' ? ' · ' + E.machineOutput(m) + ' m³/h' : ''}</span>${ph.k==='build'?`<button class="btn sm danger" data-a="crew-machine-stop" data-p="${p.id}" data-i="${ph.i}" data-id="${mid}">Uvoľniť stroj</button>`:removeAction(mid)}</div>` : ''; }).join('');
    const haulRows = ph.k === 'haul' ? (ph.unit==='m3'?E.projectLogistics(p).trucks:(ph.res?.tippers||[]).map(id=>{const v=E.V(id);return v&&{id,plate:v.plate,capacity:null,stage:v.status==='site'?'working':'arrival'};}).filter(Boolean)).map(t => {
      const stage = {waiting:'Čaká na zeminu / nakládku',loading:'Nakladá',out:'Na skládku',unloading:'Vykladá',return:'Späť na stavbu',arrival:'Presun na stavbu',working:'Na stavbe'}[t.stage] || '';
      return `<div class="project-resource"><span class="sub">${esc(t.plate)}${t.trailer?' + '+esc(t.trailer):''}${t.capacity!=null?' · '+nf1.format(t.capacity)+' m³':''} · ${t.rest ? 'Prestávka' : stage}${t.load ? ' · ' + nf1.format(t.load) + ' m³' : ''}</span>${removeAction(t.id)}</div>`;
    }).join('') : '';
    if(avail&&['dig','haul','material'].includes(ph.k)&&(!ph.mode||ph.mode==='own'||ph.k==='material')&&(ph.k!=='material'||left>0))act+=` <button class="btn sm ghost" data-a="cal-project" data-v="${ph.k}" data-p="${p.id}" data-i="${ph.i}">Naplánovať</button>`;
    const src=ph.k==='material'?E.projectSource(p,ph):null;
    const sourceInfo=src?E.siteInfo(src):null;
    if(E.projectSupplierEditable(p,ph)&&E.sourceOptions(p,ph).length)act+=` <button class="btn sm ghost" data-a="p-source" data-p="${p.id}" data-i="${ph.i}">Zmeniť miesto odberu</button>`;
    const productInfo=sourceInfo?.products.find(k=>k.key===ph.grade);
    const sourceTxt=productInfo?`<span class="sub">${sourceInfo.own?'Vlastná zásoba':eur(productInfo.price)+'/t'} · voľné ${tf(productInfo.available)} · ${sourceInfo.open?'otvorené':'zatvorené'} · front ${sourceInfo.queue}</span>`:'';
    const due = (ph.subDue || 0) + (ph.subContract ? ph.subContract.price : 0);
    const partners=[...new Set([ph.subContract?.partnerName,...(ph.subDeals||[]).map(x=>x.partnerName)].filter(Boolean))];
    const saving=(ph.subContract?.partner?ph.subContract.base-ph.subContract.price:0)+(ph.subDeals||[]).filter(x=>x.completed).reduce((n,x)=>n+x.base-x.price,0);
    const dueTxt = (partners.length?`<span class="sub"><b>${esc(partners.join(', '))}</b>${saving>0?' · úspora '+eur(saving):saving<0?' · príplatok '+eur(-saving):''}</span>`:'')+(due?`<span class="sub">Záväzok ${eur(due)} · po ukončení projektu</span>`:'');
    const stage=ph.k==='build'?E.constructionStage(p,ph):null;
    const concrete=ph.k==='build'&&ph.concrete?E.concreteInfo(p,ph):null;
    const concreteTxt=concrete?`<span class="sub"><b>Betón: ${nf1.format(concrete.placed)} / ${nf1.format(concrete.total)} m³</b> · na ceste ${nf1.format(concrete.pending)} m³ · odpad ${nf1.format(ph.concrete.waste||0)} m³</span><span class="sub">${esc(concrete.source?.name||'Betonáreň')} · ${ph.concrete.auto?'Automatický dispečing':'Ručné jazdy'}</span>${concrete.jobs.map(j=>'<span class="sub">'+esc(j.plate||'')+' · '+nf1.format(j.volume)+' m³ · '+esc(j.stage)+'</span>').join('')}`:'';
    if(stage?.key==='concrete'&&ph.crewId)act+=` <button class="btn sm pri" data-a="p-concrete" data-p="${p.id}" data-i="${ph.i}">Zásobovanie betónom</button>`;
    const stageTxt=stage?`<span class="sub"><b>Etapa ${stage.i+1}/${E.constructionStages(p,ph).length}: ${esc(stage.n)}</b> · ${Math.round(stage.done/stage.qty*100)} %</span><button class="btn sm ghost" data-a="crew-stages" data-p="${p.id}" data-i="${ph.i}">Technologický plán</button>`:'';
    return { n: `<b>${esc(ph.n)}</b><span class="sub">${esc(D.PHASE[ph.k].n)}${ph.k === 'dig' ? ' · ' + (D.NEED_N[ph.need] || '').toLowerCase() : ph.k === 'material' ? ' · ' + tf(ph.w) + ', ' + D.EQUIP[ph.eq].split(' (')[0].toLowerCase() : ''}</span>`, q: `${bar(displayed / ph.qty * 100, ph.done >= ph.qty ? 'ok' : '')}<span class="sub">${unitTxt(ph, Math.min(ph.qty, Math.round(displayed * 10) / 10))} z ${unitTxt(ph, ph.qty)}</span>`, s: st + (ph.crewId?`<span class='sub'>${esc(E.constructionCrew(ph.crewId)?.name||'Čata')} · ${!avail?'Čaká na ďalší úsek':ph.constructionPause?esc(ph.constructionPause):prep&&prep.ready<prep.sections?'Pracuje na pripravených úsekoch':'Odhad dokončenia '+E.fmtT(E.projectWorkEnd(p,E.constructionQuote(p,ph,E.constructionCrew(ph.crewId)).minutes))}</span>`:'') + prepTxt + stageTxt + concreteTxt + machineTxt + haulRows + sourceTxt + pqTxt + dueTxt, a: act };
  });
}
function siteSummary(p){
  if(p.status!=='active')return '';
  const r=E.siteReport(p),wx=E.WEATHER[s3dBase(p.city).wx]?.n||'Jasno';
  const lines=[r.working?'Pracovná zmena':'Ďalšia zmena '+E.fmtT(r.next),wx];
  if(r.factor<1)lines.push('Výkon vlastnej čaty a výkopu v m³ '+Math.round(r.factor*100)+' %');
  return lines.concat(r.issues).join(' · ');
}
function projectEarthworkCard(p) {
  const x = E.projectLogistics(p); if (!x) return '';
  const volume = n => nf1.format(n) + ' m³';
  const item = (label,value,detail='') => `<div class="earth-kpi"><span>${label}</span><b>${value}</b>${detail ? '<small>' + detail + '</small>' : ''}</div>`;
  const cap = x.digRate && x.haulRate && x.dug < x.total ? (x.digRate > x.haulRate ? 'Limitom je odvoz' : 'Limitom je výkop') : x.hasHaul && x.stock > 0 && !x.haulRate ? 'Chýba odvoz' : x.hasHaul && !x.stock && x.dug < x.total && !x.digRate ? 'Čaká na výkop' : '';
  return `<div class="earthwork">
    <div class="earth-head"><div><b>Bilancia zeminy</b><span class="sub">Herné objemy voľne loženej zeminy · ${nf1.format(p.earthwork.density)} t/m³</span></div><button class="btn sm" data-a="p-settings" data-id="${p.id}">Nastavenia stavby</button></div>
    <div class="earth-grid">
      ${item('Vykopané',volume(x.dug),'z ' + volume(x.total))}
      ${item('Zásoba na stavbe',volume(x.stock),x.hasHaul ? 'Pripravené na nakládku' : 'Materiál zostáva na stavbe')}
      ${x.hasHaul ? item('Na vozidlách',volume(x.onTruck),'Rezervované na jazdách') + item('Odvezené',volume(x.hauled),x.stats.trips + ' vlastných vykládok') : ''}
    </div>
    <div class="earth-details">
      <span>Výkon výkopu <b>${nf1.format(x.digRate)} m³/h</b></span>
      ${x.hasHaul ? `<span>Kapacita odvozu <b>${nf1.format(x.haulRate)} m³/h</b></span><span>Cieľ odvozu <b>${x.destination?esc(x.destination.name):'Modelová skládka'} · ${nf1.format(x.distance)} km</b></span>${x.destination?`<span>Príjem zeminy <b>${eur(x.destination.fee)}/t</b> · front ${x.destination.queue} · ${x.destination.open?'otvorené':'zatvorené'}</span><span>Čakanie na úložisku <b>${nf1.format((x.stats.siteWaiting||0)/60)} h</b></span><span>Poplatky za uloženie <b>${eur(x.stats.disposal||0)}</b></span>${x.destination.free!=null?`<span>Voľné miesto <b>${tf(x.destination.free)}</b></span>`:''}`:''}<span>Cyklus <b>~${Math.ceil(x.cycle)} min</b> · Miesta nakládky <b>${x.loadingBays}</b></span><span>Vlastné vozidlá <b>${nf1.format(x.stats.km)} km</b> · ${nf1.format(x.stats.litres)} l</span><span>Čakanie na nakládku <b>${nf1.format(x.stats.waiting/60)} h</b></span>` : ''}
      <span>Pracovný režim <b>${E.PROJECT_SHIFT_OPTIONS[x.shift].n}</b></span>
      ${x.eta != null && (x.dug < x.total || x.hasHaul && x.hauled < x.total) ? `<span>Odhad zemných prác <b>${E.fmtT(x.eta)}</b></span>` : ''}
    </div>
    ${cap ? `<p class="earth-note">${esc(cap)}. Odhad kapacity nezahŕňa prestoje, odpočinok ani príjazd.</p>` : ''}
  </div>`;
}
function foremanModal(id){
  const p=E.P_(id),f=p?.foreman;
  if(!p||p.status!=='active')return;
  const staff=S().staff.filter(a=>a.job==='stavbyveduci').map(a=>[a.id,a.n+(a.absent?' · neprítomný':'')]);
  const policy=E.managementInfo().policy;
  const scope={own:'Vlastná čata a dovoz materiálu po jednej jazde so stálym vodičom. Výkop a odvoz zeminy riadite osobitne.',mixed:'Vlastná čata na výstavbu, ostatné fázy cez subdodávky.',sub:'Subdodávky pre dostupné fázy.'};
  openModal({title:'Stavbyvedúci',sub:esc(p.n),
    body:()=>`<p>${scope[p.costPlan?.scenario||'sub']}</p>
    <label class="f" for="fm-person">Zodpovedný zamestnanec</label>
    <select id="fm-person">${calOptions(staff,f?.id,staff.length?'Vyberte stavbyvedúceho':'Najprv prijmite stavbyvedúceho')}</select>
    <label class="f" for="fm-mode">Riadenie tejto stavby</label>
    <select id="fm-mode">${calOptions([['approval','Predložiť na schválenie'],['auto','Automaticky do limitu'],['paused','Pozastaviť nové návrhy'],['company','Zrušiť poverenie a použiť pravidlá firmy']],f?.mode||'approval','')}</select>
    <label class="f" for="fm-limit">Celkový limit automatických rozhodnutí (€)</label>
    <input id="fm-limit" type="number" min="0" max="1000000000" step="1" value="${f?.limit??0}">
    <p class="hint">Čerpané ${eur(p.foremanSpent||0)}. Platia aj firemné limity ${eur(policy.maxOrder)} na rozhodnutie, ${eur(policy.monthLimit)} mesačne a rezerva ${eur(policy.reserve)}. Ručne schválené návrhy sa do limitu nerátajú.</p>
    <p class="hint">Poverenie nahrádza režim vedenia pre túto stavbu. Kontrola prebieha každú hodinu počas zmeny. Uloženie zruší otvorené návrhy. Začaté práce, automatické stroje čaty aj samostatný dispečing asfaltu pokračujú podľa svojich nastavení.</p>`,
    foot:()=>`<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="fm-save">Uložiť</button>`,
    act(a){if(a==='fm-save')modalAct(()=>E.setForeman(id,+$('#fm-person').value,$('#fm-mode').value,$('#fm-limit').valueAsNumber));}
  });
}
function foremanPanel(p,econ){
  if(p.src==='own')return '';
  const f=p.foreman,requests=(S().management?.requests||[]).filter(r=>r.pid===p.id&&r.status==='pending');
  const status=f&&(E.foremanStatus(p)||(f.mode==='auto'?'Automaticky':'Na schválenie'));
  const build=f&&p.phases.find(ph=>ph.crewId),crew=build&&E.constructionCrew(build.crewId);
  const end=crew?E.projectWorkEnd(p,E.constructionQuote(p,build,crew).minutes):null;
  return `<div class="bd"><div class="row sp" style="flex-wrap:wrap">
    <button class="btn sm" data-a="p-foreman" data-id="${p.id}">Stavbyvedúci${f?' · '+esc(E.P(f.id)?.n||'Vyberte náhradu'):''}</button>
    ${f?`<span class="sub">${esc(status)} · čerpané ${eur(p.foremanSpent||0)} z ${eur(f.limit)} · výsledok po rezerve ${eur(econ.stressProfit)}</span>`:''}</div>
    ${crew?`<p class="hint">${esc(crew.name)} · automatické stroje ${crew.autoEquipment?'áno':'nie'} · odhad dokončenia výstavby bez prestojov ${E.fmtT(end)}</p>`:''}
    ${requests.map(r=>`<div class="row sp" style="flex-wrap:wrap"><span>${esc(r.phase)} · ${esc(r.name)} · <b>${eur(r.price)}</b><span class="sub">${esc(r.reason||'Čaká na rozhodnutie')}</span></span><div><button class="btn sm pri" data-a="mg-approve" data-id="${r.id}">Schváliť</button> <button class="btn sm" data-a="mg-decline" data-id="${r.id}">Zamietnuť</button></div></div>`).join('')}</div>`;
}
function roadBaseCard(city){
  const r=S().roadBases?.[city],c=E.constructionCrew(r?.crew);
  return voCard('Cestárska divízia · '+cn(city),r?`
    <div class="row sp wrap"><b>${esc(c?.name||'Chýba čata')}</b>${badge(c?.assignment?'Na stavbe':'Bez zákazky',c?.assignment?'pri':'ok')}</div>
    <p>${r.trucks.filter(id=>E.V(id)).length} sklápačov · ${r.machines.filter(id=>S().machines.some(m=>m.id===id)).length} strojov</p>
    <details><summary>Technika a nasadenie</summary>${[...r.machines,...r.trucks].map(id=>{
      const a=E.V(id)||S().machines.find(m=>m.id===id);
      return a?`<p>${esc(D.MI[a.model].model)} · ${esc(a.plate||a.serial)} · ${a.proj?'Stavba':a.city?esc(cn(a.city)):'Na presune'}</p>`:'<p>Vyradená technika</p>';
    }).join('')}</details>
    <p class="hint">Zostavu vyberiete pri prijatí zákazky alebo na karte cesty.</p><a class="btn" href="#projekty">Stavebné projekty</a>`:
    `<p class="hint">Rýpadlo, grejder, fréza, finišer, dva valce, zametač, sklápače, obsluha a čata s ťažkou výbavou.</p>
    <button class="btn pri" data-a="road-buy" data-v="${city}">Kalkulácia divízie</button>`);
}
function divisionModal(city){
  let count=4,plants=false,q;
  openModal({title:'Cestárska divízia · '+cn(city),body:()=>{
    q=E.divisionQuote(city,count,plants);
    return `<label class="f">Počet sklápačov MAN 8×4<select id="rd-count">${calOptions(Array.from({length:20},(_,i)=>[i+1,i+1]),count,'')}</select></label>
    ${E.isForeign(city)?'':'<label><input id="rd-plants" type="checkbox" '+(plants?'checked':'')+'> Zriadiť aj chýbajúci lom a obaľovňu</label>'}
    ${q.error?esc(q.error):`<p>Rýpadlo CAT 320, grejder CAT 140, Wirtgen W 120 Fi, Vögele SUPER 1800-3i, valce Bomag a Hamm, zametač Bucher.</p>
    <div class="earth-grid">${[['Technika',q.tech],['Výbava čaty',q.kit],['Nábor · '+(q.jobs.length+q.items.length+q.plantUnits.length)+' ľudí',q.fee],['Závody',q.facilities],['Mesačné mzdy',q.salary],['Jednorazovo',q.total]].map(([n,k])=>`<div class="earth-kpi"><span>${n}</span><b>${eur(k)}</b></div>`).join('')}</div>
    <p class="hint">Po nákupe zostane ${eur(S().money-q.total)}. Mzdy sa účtujú mesačne. Nové závody zahŕňajú výrobnú techniku a obsluhu. Obaľovňa sa stavia 16 dní. Dodávky surovín nastavte vo Výrobe.</p>`}`;
  },foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="rd-buy" '+(q?.error||S().money<q?.total?'disabled':'')+'>Kúpiť divíziu</button>',
  change(t){if(t.id==='rd-count')count=+t.value;if(t.id==='rd-plants')plants=t.checked;drawModal();},
  act(a){if(a==='rd-buy')modalAct(()=>E.buyRoadBase(city,count,plants,q.token));}});
}
function pavingForm(p,st){
  if(!E.roadEligible(p))return '';
  const r=st.paving,bases=Object.keys(S().roadBases||{});
  const toggle=`<label><input type="checkbox" id="rd-use" ${r?'checked':''}> <b>Naplánovať celú cestu</b></label>`;
  if(!r)return `<div class="bd">${toggle}<p class="hint">Voliteľná zostava od výkopu po odovzdanie.</p>
    ${bases.length?`<label class="f">Použiť cestársku divíziu<select id="rd-base">${calOptions(bases.map(c=>[c,cn(c)]),'','Bez divízie')}</select></label>`:''}</div>`;
  const q=E.roadChoices(p);
  const picks=(key,items,title)=>`<details><summary>${title} · ${r[key].length} z ${items.length}</summary>
    <div class="bd">${items.map(a=>`<p><label><input type="checkbox" data-rd="${key}" value="${a.id}" ${r[key].includes(a.id)?'checked':''}> ${esc(D.MI[a.model].model)} · ${esc(a.plate||a.serial)} · ${a.city?esc(cn(a.city)):'Na trase'}</label></p>`).join('')||'Žiadna vhodná technika.'}</div></details>`;
  const err=E.roadCheck(p,r);
  return `<div class="bd">${toggle}
    <label class="f">Zostava<select id="rd-base">${calOptions(bases.map(c=>[c,'Divízia · '+cn(c)]),st.base,'Vlastný výber')}</select></label>
    <label class="f">Stavebná čata<select id="rd-crew">${calOptions(q.crews.map(c=>[c.id,c.name+(c.assignment?' · nasadená':'')]),r.crew)}</select></label>
    ${picks('machines',q.machines,'Stroje')}${picks('trucks',q.trucks,'Sklápače')}
    ${Object.entries(q.sources).map(([k,opts])=>`<label class="f">${k==='gravel'?'Kameňolom':'Obaľovňa'}<select data-rd-source="${k}">${calOptions(opts.map(o=>[o.id+'|'+o.grade,o.name+' · '+o.product+' · '+kmf(o.distance)+' · '+nf0.format(o.stock)+' t']),r.sources[k],'Ponechať zdroj projektu')}</select></label>`).join('')}
    <p class="hint">Po spustení sa stroje presunú externým prepravcom na náklady firmy. Obsluha sa vyberá automaticky. Sklápače najprv odvážajú zeminu a priebežne vozia materiál. Zostava platí aj pre ďalšie úseky.</p>
    ${err?badge(esc(err),'warn'):badge('Zostava pripravená','ok')}</div>`;
}
function pavingPreset(p,st,city){
    st.base=city;
    const preset=S().roadBases?.[city],q=E.roadChoices(p);
    if(preset){
      st.scenario='own';
      st.paving={crew:preset.crew,sources:{},machines:[],trucks:[]};
      for(const k of ['machines','trucks'])st.paving[k]=preset[k].filter(id=>q[k].some(a=>a.id===id));
      for(const [k,opts] of Object.entries(q.sources)){
        const o=opts.find(o=>o.own&&E.materialSite(o.id).city===city);
        if(o)st.paving.sources[k]=o.id+'|'+o.grade;
      }
    }
}
function pavingChange(p,st,t){
  if(t.id==='rd-use'){st.paving=t.checked?{crew:null,machines:[],trucks:[],sources:{}}:null;st.base='';if(t.checked)st.scenario='own';}
  else if(t.id==='rd-base'){
    pavingPreset(p,st,t.value);
  }else if(t.id==='rd-crew')st.paving.crew=+t.value;
  else if(t.dataset.rdSource)st.paving.sources[t.dataset.rdSource]=t.value;
  else if(t.dataset.rd){
    const ids=st.paving[t.dataset.rd],id=+t.value;
    st.paving[t.dataset.rd]=t.checked?[...new Set([...ids,id])]:ids.filter(x=>x!==id);
    const detail=t.closest('details');drawModal();
    const box=document.querySelector('#modal [data-rd="'+t.dataset.rd+'"]')?.closest('details');
    if(box&&detail)box.open=true;
    return true;
  }else return false;
  drawModal();return true;
}
function pavingModal(id){
  const p=S().projects.find(x=>x.id===id);if(!p)return;
  const st={paving:JSON.parse(JSON.stringify(p.paving||p.pavingDraft||{crew:null,trucks:[],machines:[],sources:{}}))};
  st.base=Object.keys(S().roadBases||{}).find(c=>S().roadBases[c].crew===st.paving.crew)||'';
  const bases=Object.keys(S().roadBases||{});
  if(!p.paving&&!p.pavingDraft&&bases.length===1)pavingPreset(p,st,bases[0]);
  openModal({title:'Cestárska zostava',sub:p.n,body:()=>pavingForm(p,st),change:t=>pavingChange(p,st,t),
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="rd-go">'+(st.paving?'Spustiť zostavu':'Vypnúť automatiku')+'</button>',
    act(a){if(a==='rd-go')modalAct(()=>E.roadAssign(id,st.paving));}});
}
function projectDesk(act){
  if(!act.length)return '<div class="empty">Nemáte rozbehnutý projekt. Vyberte ponuku klienta alebo súťaž v centre VO.</div>';
  const mode=filters.projFilter||'all',rows=act.filter(p=>mode==='all'||mode==='road'&&E.roadEligible(p)||mode==='risk'&&(p.paving?.notice||p.deadline&&p.deadline-S().t<10080)||p.src===mode)
    .sort((a,b)=>(a.deadline??Infinity)-(b.deadline??Infinity));
  const p=rows.find(p=>p.id===filters.projId)||rows[0];
  const cards=rows.map(x=>`<button data-a="rd-focus" data-id="${x.id}" aria-pressed="${x===p}" class="btn ${x===p?'pri':''}" style="display:block;text-align:left;white-space:normal;flex:0 0 min(82%,280px);scroll-snap-align:start;min-width:0">
    <b>${esc(x.n)}</b><br>${esc(cn(x.city))} · ${Math.round(projProgress(x)*100)} % ${bar(projProgress(x)*100)}
    ${x.deadline?E.fmtT(x.deadline):'Bez termínu'} ${x.paving?.notice?'⚠':''}</button>`).join('');
  return `<div class="bd"><div class="grid2"><label class="f">Výber stavieb<select id="rd-filter">${voOptions({all:'Všetky · '+act.length,road:'Cestné',risk:'Do 7 dní / problém',state:'Verejné',client:'Klienti',own:'Vlastné'},mode)}</select></label>
  <label class="f">Prejsť na projekt<select id="rd-select">${calOptions(rows.map(x=>[x.id,cn(x.city)+' · '+x.n]),p?.id,'')}</select></label></div>
  ${rows.length>1?`<div style="display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x proximity;padding:8px 0">${cards}</div>`:''}</div>`+
  (p?'<div class="project-list">'+projectCard(p,tabs.projectPart||'all',sectionTabs('projectPart',[['all','Celok'],['work','Práce'],['site','Stavenisko'],['cost','Riadenie a financie']],tabs.projectPart||'all'))+'</div>':'<div class="empty">Filtru nevyhovuje žiadna stavba.</div>');
}

function projectCard(p,part='all',navigation='') {
  const late = E.lateDays(p), prog = projProgress(p), econ=E.projectEconomy(p);
  const head = (p.src === 'own' ? `Uhradené náklady ${eur(p.cost)}` : `Cena ${eur(p.price)} · fakturované ${eur(p.billed)} · uhradené náklady ${eur(p.cost)}`) + (E.projectSubDue(p) ? ` · záväzky ${eur(E.projectSubDue(p))}` : '');
  const show=k=>part==='all'||part===k;
  const publicInfo=p.src==='state'?E.publicProjectFinance(p):null;
  return `<section class="card project-card" style="margin-bottom:14px"><div class="hd"><div class="project-summary"><h2>${esc(p.n)} – ${cn(p.city)}</h2><p class="mute" style="margin:2px 0 0">${SRC[p.src]}${p.no ? ' ' + esc(p.no) : ''} · ${esc(p.client)} · ${head}</p></div><div class="row project-controls"><div class="project-status">${p.deadline ? `<span class="badge ${late ? 'bad' : (p.deadline - S().t) / 1440 < 3 ? 'warn' : ''}">${late ? 'Mešká ' + dni(late) : 'Termín ' + E.fmtT(p.deadline)}</span>` : ''}<span class="badge pri">${Math.round(prog * 100)} %</span></div><button class="btn sm ${p.weekend ? 'pri' : ''}" data-a="p-weekend" data-id="${p.id}" aria-pressed="${!!p.weekend}">Víkend: ${p.weekend ? 'Áno' : 'Nie'}</button><button class="btn sm" data-a="s3d" data-k="proj" data-id="${p.id}">Živé stavenisko</button><button class="btn sm ghost" data-a="projfocus" data-id="${p.id}">Na mape</button><button class="btn sm danger" data-a="p-cancel" data-id="${p.id}">${p.src === 'own' ? 'Zastaviť' : 'Odstúpiť'}</button></div></div>
  ${E.roadEligible(p)?`<div class="bd"><div class="row sp wrap"><button class="btn pri" data-a="rd-edit" data-id="${p.id}">${p.paving?'Upraviť zostavu':'Naplánovať celú cestu'}</button>
    ${p.paving?badge(p.paving.trucks.length+' sklápačov · '+p.paving.machines.length+' strojov','ok'):''}</div>
    ${p.paving?.notice?'<p class="hint">'+esc(p.paving.notice)+'</p>':''}</div>`:''}
  ${navigation}
  ${show('work')?`<div class="bd np">${table([{ h: 'Fáza', k: 'n' }, { h: 'Postup', k: 'q', mobileWide: true }, { h: 'Stav', k: 's', mobileWide: true }, { h: '', k: 'a', act: true }], phaseRows(p))}</div>`:''}
  ${show('site')?`${p.status==='active'?`<div class="bd"><b>Podmienky na stavbe</b><p>${esc(siteSummary(p))}</p></div>`:""}${projectEarthworkCard(p)}${p.localBuild?localExtraPanel(p):''}`:''}
  ${show('cost')?`  ${motorwayProgress(p)}${foremanPanel(p,econ)}
  ${publicInfo?`<div class="bd public-contract"><div class="earth-grid"><div class="earth-kpi"><span>Možno fakturovať</span><b>${eur(publicInfo.available)}</b></div><div class="earth-kpi"><span>Neuhradené faktúry</span><b>${eur(publicInfo.open)}</b></div><div class="earth-kpi"><span>Prijaté platby</span><b>${eur(publicInfo.cash)}</b></div></div><div class="row wrap" style="margin-top:8px"><button class="btn sm pri" data-a="p-bill" data-id="${p.id}">Fakturácia a dodatky</button>${publicInfo.road?'<span class="sub">Po odovzdaní: herný cestný úsek '+esc(cn(publicInfo.road.from)+(publicInfo.road.to?' → '+cn(publicInfo.road.to):''))+' · '+kmf(publicInfo.road.len)+'</span>':''}</div></div>`:''}<div class="bd row sp"><span class="sub">Odhad celkových nákladov ${eur(econ.forecast)}${p.src!=='own'&&econ.risk==='loss'?' · <b class="bad">Riziko straty</b>':p.src!=='own'&&econ.risk==='low'?' · <b class="warn">Marža pod cieľom</b>':''}</span><button class="btn sm" data-a="eco-detail" data-id="p:${p.id}">Kalkulácia projektu</button></div>`:''}</section>`;
}
function vMaterialy(){
  const sites=E.materialSites(),type=filters.facType||'all',region=filters.facRegion||'all',order=filters.facOrder||'distance';
  const list=sites.filter(x=>(type==='all'||type==='own'&&x.own||x.type===type)&&(region==='all'||E.CITY[x.city].kraj===region)).sort((a,b)=>order==='name'?a.name.localeCompare(b.name,'sk'):E.facilityDistance(a,S().company.hq)-E.facilityDistance(b,S().company.hq));
  const owned=sites.filter(f=>f.own),opts=(items,value)=>items.map(([k,n])=>`<option value="${k}" ${k===value?'selected':''}>${esc(n)}</option>`).join('');
  return `<div class="vh"><div><h1>Kameňolomy a materiál</h1><p>Zdroje, úložiská, zásoby a vlastné prevádzky</p></div><div class="row"><button class="btn pri" data-a="fac-buy">Zriadiť prevádzku</button></div></div>
  <div class="kpis"><div class="kpi"><span>Vlastné areály</span><b>${owned.length}</b></div><div class="kpi"><span>Vlastné zásoby</span><b>${tf(owned.reduce((a,f)=>a+f.total,0))}</b></div><div class="kpi"><span>Prijatá zemina</span><b>${tf(sites.reduce((a,f)=>a+f.received,0))}</b></div><div class="kpi"><span>Vozidlá vo fronte</span><b>${sites.reduce((a,f)=>a+f.queue,0)}</b></div></div>
  <section class="card"><div class="hd fac-filters"><label>Typ<select id="fac-type">${opts([['all','Všetky prevádzky'],['own','Vlastné'],...Object.entries(D.SITE_TYPES)],type)}</select></label><label>Kraj<select id="fac-region">${opts([['all','Celé Slovensko'],...Object.entries(KRAJ_N)],region)}</select></label><label>Zoradiť<select id="fac-order">${opts([['distance','Od sídla firmy'],['name','Podľa názvu']],order)}</select></label></div>
  <div class="bd"><div class="fac-grid">${list.map(f=>`<article class="fac-card"><div class="row sp"><span class="fac-kind">${esc(f.kind)}${f.own?' · vlastná':''}</span>${badge(f.open?'Otvorené':'Zatvorené',f.open?'ok':'warn')}</div><h2>${esc(f.name)}</h2><p class="mute">${esc(cn(f.city))} · ${kmf(E.facilityDistance(f,S().company.hq))} od sídla</p>
  ${f.market?`<p class="sub">Výroba pri uzávierke ${tf(f.market.produced)} / ${tf(f.market.capacity)} · externý odber ${tf(Object.values(f.market.offtake||{}).reduce((a,b)=>a+b,0))}${f.market.inputMissing?' · <b class="warn">Nedostatok surovín</b>':''}</p>`:''}
  <div class="fac-list">${f.products.map(k=>`<div><span>${esc(k.name)}<small>Voľné ${tf(k.available)}</small></span><b>${f.own?'Vlastné':eur(k.price)+'/t'}</b>${f.own?`<button class="btn sm" data-a="fac-sell" data-id="${f.id}" data-v="${k.key}" ${k.available<=0?'disabled':''}>Predať</button> <button class="btn sm" data-a="supply-contract" data-id="${f.id}" data-v="${k.key}">Zmluvný odber</button>${E.plantProjectOptions(f.id,k.key).length?` <button class="btn sm" data-a="plant-project" data-id="${f.id}" data-v="${k.key}">Na stavbu</button>`:''}`:''}</div>`).join('')}
  ${f.soil?`<div><span>Príjem čistej zeminy<small>Prijaté ${tf(f.received)}${f.free==null?'':' · voľné '+tf(f.free)}</small></span><b>${eur(f.fee)}/t</b></div>`:''}</div>
  ${f.own?`<div class="fac-own">${bar(f.total/f.capacity*100)}<span class="sub">Obsadené ${tf(f.total)} z ${tf(f.capacity)}</span>${f.type==='recycle'?`<span class="sub">Suť ${tf(f.raw)} · zvyšok z recyklácie ${tf(f.waste)} (náklad likvidácie zahrnutý)</span><button class="btn sm" data-a="fac-rubble" data-id="${f.id}">Prijať suť od dodávateľa</button>`:''}<span class="sub">Prevádzkové náklady ${eur(f.expense)} · predaj ${eur(f.income)}</span>${plantSummary(f.id)}<button class="btn sm pri" data-a="plant-open" data-id="${f.id}">Otvoriť závod</button><div class="row">${!['soil','warehouse','distribution'].includes(f.type)?`<button class="btn sm ${f.producing?'pri':''}" data-a="fac-toggle" data-id="${f.id}" data-v="producing">Výroba: ${f.producing?'Áno':'Nie'}</button>`:''}<button class="btn sm ${f.weekend?'pri':''}" data-a="fac-toggle" data-id="${f.id}" data-v="weekend">Víkend: ${f.weekend?'Áno':'Nie'}</button></div></div>`:''}
  <div class="row sp"><span class="sub">Front ${f.queue} · ${f.wait} min obsluhy</span>${f.own&&E.industryCampuses().includes(f.city)?`<button class="btn sm" data-a="ind-campus" data-v="${f.city}">Areál</button>`:''}<button class="btn sm" data-a="fac-focus" data-id="${f.id}">Na mape</button></div></article>`).join('')||'<div class="empty">Žiadne prevádzky pre tento filter.</div>'}</div></div></section>
  <section class="card" style="margin-top:14px"><div class="hd"><h2>Pohyby materiálu</h2></div><div class="bd np">${table([{h:'Dátum',k:'t'},{h:'Prevádzka',k:'f'},{h:'Pohyb',k:'n'},{h:'Množstvo',k:'q',num:true},{h:'Platba',k:'a',num:true}],(S().materials?.entries||[]).slice(0,20).map(x=>({t:E.fmtT(x.t),f:esc(E.materialSite(x.id)?.name||'Prevádzka'),n:esc(x.txt),q:tf(x.tonnes),a:x.amount?eur(x.amount):'–'})),{empty:'Zatiaľ bez pohybov.'})}</div></section>
  <p class="hint" style="margin-top:10px">Reálne názvy lokalít, orientačné napojenie na cestnú sieť. Sortiment, ceny, zásoby, prevádzkový čas (06:00 – 18:00), kapacity a investície sú herné, nie aktuálny cenník ani povolenia. Zdroj a cieľ vyberiete v stavebnom projekte pred nasadením techniky.</p>`;
}
function facilityBuyModal(city=null,type=null){
  const st={type:type||'soil',city:city||S().company.hq,product:'stone32'};
  openModal({title:'Zriadiť vlastnú materiálovú prevádzku',
  body:()=>`<label class="f" for="fac-buy-type">Typ</label><select id="fac-buy-type">${Object.entries(D.FACILITY_TYPES).map(([k,x])=>`<option value="${k}" ${st.type===k?'selected':''}>${esc(x.n)} · ${eur(x.price)}</option>`).join('')}</select>
  <label class="f" for="fac-buy-city" style="margin-top:12px">Mesto</label><select id="fac-buy-city">${(city?[city]:(D.FACILITY_TYPES[st.type].recipe||['warehouse','distribution'].includes(st.type))?E.industryCampuses().filter(c=>!E.isForeign(c)):E.CITY_IDS.filter(c=>!E.isForeign(c))).map(c=>`<option value="${c}" ${c===st.city?'selected':''}>${esc(cn(c))}</option>`).join('')}</select>
  ${st.type==='quarry'?'<p class="hint">Drviaca a triediaca linka – sedem frakcií súčasne, nastaviteľný pomer a rozšírenie kapacity.</p>':''}
  <p class="hint">Kapacita ${tf(D.FACILITY_TYPES[st.type].capacity)}. ${['warehouse','distribution'].includes(st.type)?'Výstavba '+D.FACILITY_TYPES[st.type].days+' dní · príjem a výdaj materiálu':D.FACILITY_TYPES[st.type].recipe?'Výstavba '+D.FACILITY_TYPES[st.type].days+' dní · vyžaduje obsluhu a dodávané suroviny':st.type==='quarry'?'Výroba z vlastného ložiska':st.type==='recycle'?'Výroba z dodanej triedenej sute, 90 % recyklát, 10 % zvyšok na likvidáciu':'Príjem čistej výkopovej zeminy'}. Herná investícia zahŕňa areál aj pevnú technológiu. Mobilné stroje a vozidlá prideľte zvlášť alebo zvoľte platenú externú obsluhu.</p>`,
  foot:()=>`<button class="btn" data-a="mclose">Zrušiť</button><button class="btn pri" data-a="fac-do-buy">Investovať ${eur(D.FACILITY_TYPES[st.type].price)}</button>`,
  change(t){if(t.id==='fac-buy-type'){st.type=t.value;if((D.FACILITY_TYPES[st.type].recipe||['warehouse','distribution'].includes(st.type))&&!E.industryCampuses().includes(st.city))st.city=S().company.hq;drawModal();}if(t.id==='fac-buy-city')st.city=t.value;if(t.id==='fac-product')st.product=t.value;},act(a){if(a==='fac-do-buy')modalAct(()=>E.buyMaterialFacility(st.type,st.city,st.product));}});
}
function facilityStockModal(id,k){
  const f=E.materialSite(id);if(!f?.own)return;const x=E.siteInfo(f),buy=k==='rubble',prod=x.products.find(p=>p.key===k),st={amount:Math.min(50,buy?500:prod?.available||0)};
  openModal({title:buy?'Príjem triedenej sute':'Predaj materiálu',sub:esc(f.name),
    body:()=>{st.unit=(E.siteInfo(f).products.find(p=>p.key===k)?.price||0)*.85;return `<label class="f" for="fac-amount">Množstvo (t)</label><input type="number" id="fac-amount" min="0.1" max="${buy?500:E.DAILY_SALE_LIMIT}" step=".1" value="${st.amount}"><p class="hint">${buy?'Externý dodávateľ dovezie suť na dvor za '+eur(D.MATERIAL_PRODUCTS.rubble.price)+'/t.':'Externý zákazník odoberie materiál priamo v areáli za '+eur(st.unit)+'/t. Denný limit '+tf(E.DAILY_SALE_LIMIT)+'. Dnes zostáva '+tf(E.saleRemaining(f))+'.'}</p>`;},
    foot:()=>`<button class="btn" data-a="mclose">Zrušiť</button><button class="btn pri" data-a="fac-stock-ok">${buy?'Prijať':'Predať'}</button>`,
    change(t){if(t.id==='fac-amount')st.amount=t.value;},act(a){if(a==='fac-stock-ok')modalAct(()=>buy?E.buyRubble(id,st.amount):E.sellMaterial(id,k,st.amount,st.unit));}});
}
const SUB_SPECIAL={dig:'Zemné práce',haul:'Odvoz zeminy',material:'Dovoz materiálu',build:'Dokončovacie práce'};
function projectPartnerPanel(){
  const s=S(),partners=E.subPartnerList().sort((a,b)=>b.trust-a.trust||a.name.localeCompare(b.name,'sk')),history=s.subnetwork?.history||[],friends=partners.filter(x=>x.trust>=70).length;
  return `<div class="bd sub-market"><div class="row sp"><div><h2>Sieť stavebných partnerov</h2><p class="hint">Fiktívne firmy, samostatné cenové ponuky. Po úspešnej úhrade rastie dôvera, zľava a šanca na odporúčané súkromné zákazky.</p></div><button class="btn sm" data-a="tab" data-g="projekty" data-v="ponuky">Ponuky klientov</button></div><div class="log-metrics"><div><span>Partneri</span><b>${partners.length}</b></div><div><span>Spriatelené firmy</span><b>${friends}</b></div><div><span>Uhradené subdodávky</span><b>${eur(partners.reduce((n,x)=>n+x.volume,0))}</b></div><div><span>Odporúčané zákazky</span><b>${partners.reduce((n,x)=>n+x.referrals,0)}</b></div></div><div class="sub-partner-grid">${partners.map(f=>`<article class="sub-partner-card"><div class="row sp"><b>${esc(f.name)}</b>${badge(f.relation,f.trust>=70?'ok':f.trust>=55?'pri':'')}</div><span class="sub">${cn(f.city)} · ${f.k.map(k=>SUB_SPECIAL[k]).join(', ')}</span><div class="row sp"><span>Dôvera ${f.trust} %</span><span>Partie ${f.cap-f.busy}/${f.cap} voľné</span></div>${bar(f.trust,f.trust>=70?'ok':'')}<span class="sub">${f.completed} dokončených · ${f.cancelled} zrušených · ${eur(f.volume)} uhradené</span><span class="sub">${f.trust>=70?'Partner môže poslať súkromnú zákazku po 3 uhradených subdodávkach.':'Na odporúčania treba dôveru 70 % a aspoň 3 uhradené subdodávky.'}</span></article>`).join('')}</div>${history.length?'<h3>História spolupráce</h3>'+table([{h:'Partner / práca',k:'n'},{h:'Úhrada',k:'p',num:true},{h:'Rozdiel proti rozpočtu',k:'s',num:true},{h:'Dátum',k:'t'}],history.slice(0,30).map(x=>({n:'<b>'+esc(E.subPartner(x.id)?.name||x.id)+'</b><span class="sub">'+esc(x.project)+' · '+esc(x.phase)+'</span>',p:eur(x.price),s:eur(x.saving),t:E.fmtT(x.t)}))):'<p class="hint">História vznikne po ukončení a vyúčtovaní prvých prác. Ponuky vyberáte pri konkrétnej fáze stavby.</p>'}</div>`;
}
function subPartnerModal(pid,index){
  const p=E.P_(pid),ph=p?.phases[index];if(!ph)return;
  const offers=()=>E.subOffers(pid,index),first=offers().find(x=>!x.error)||offers()[0],st={id:first?.id||'',bid:first?Math.floor(first.price*.94):0,quoted:null};
  const selected=()=>offers().find(x=>x.id===st.id);
  openModal({wide:true,title:'Ponuky subdodávateľov',sub:esc(p.n)+' · '+esc(ph.n)+' · '+cn(p.city),
    body:()=>{
      const all=offers(),q=all.find(x=>x.id===st.id);st.quoted=q?.price??null;
      const available=E.phaseAvailable(p,ph),scope=E.subcontractLeft(ph),base=E.subcontractQuote(ph),econ=E.projectEconomy(p);
      let out=`<div class="log-metrics"><div><span>Zostáva zadať</span><b>${unitTxt(ph,scope)}</b></div><div><span>Rozpočtová cena</span><b>${eur(base)}</b></div><div><span>Odhad nákladov projektu</span><b>${eur(econ.forecast)}</b></div></div>${!available&&ph.k==='build'?'<p class="hint">Môžete zazmluvniť partiu vopred. Nastúpi až po dokončení predchádzajúcich fáz a po uplynutí lehoty prípravy.</p>':''}<h3 style="margin-top:12px">Porovnanie ponúk</h3><div class="sub-offer-list">`;
      out+=all.map(x=>`<label class="sub-offer ${x.id===st.id?'selected':''} ${x.error?'unavailable':''}"><input type="radio" name="sub-partner" value="${esc(x.id)}" ${st.id===x.id?'checked':''} ${x.error?'disabled':''}><div class="sub-offer-main"><div class="row sp"><b>${esc(x.name)}</b>${badge(x.relation,x.trust>=70?'ok':'')}</div><span class="sub">${cn(x.city)} · ${kmf(x.dist)} · spoľahlivosť ${x.rep} % · ${x.cap-x.busy}/${x.cap} partií voľných</span><span class="sub">Príprava ${dur(x.lead)} · práca ~${dur(x.minutes)}${x.end?' · odhad do '+E.fmtT(x.end,false):' · po príprave stavby'}</span>${x.error?'<span class="sub bad">'+esc(x.error)+'</span>':''}</div><div class="sub-offer-price"><b>${eur(x.price)}</b><span class="sub ${x.saving>=0?'ok':'warn'}">${x.saving>=0?'Úspora '+eur(x.saving):'Nad rozpočtom '+eur(-x.saving)}</span>${x.rounds?'<span class="sub">Po rokovaní</span>':''}</div></label>`).join('')||'<div class="empty">Žiadne ponuky pre túto fázu.</div>';
      out+='</div>';
      if(q){const phaseBudget=econ.remainingRows.find(x=>x.i===ph.i)?.openCost||base,forecast=econ.forecast-phaseBudget+q.price,profit=p.src==='own'?null:p.price-forecast-econ.finance-econ.penalty,otherReserve=Math.max(0,econ.remaining-phaseBudget)*(econ.plan?.reserve||0)/100,maxPrice=p.src==='own'?null:p.price*(1-econ.target/100)-(econ.forecast-phaseBudget)-econ.finance-econ.penalty-otherReserve;
        out+=`<div class="sub-negotiation"><div class="row sp"><h3>Rokovanie o cene · ${esc(q.name)}</h3>${badge(q.rounds+'/3 kolá')}</div><div class="log-metrics"><div><span>Pôvodná ponuka</span><b>${eur(q.ask)}</b></div><div><span>Aktuálna cena</span><b>${eur(q.price)}</b></div><div><span>Úspora oproti rozpočtu</span><b class="${q.saving>=0?'ok':'warn'}">${eur(q.saving)}</b></div><div><span>Odhad nákladov po objednaní</span><b>${eur(forecast)}</b></div>${profit==null?'':`<div><span>Odhad výsledku projektu</span><b class="${profit>=0?'ok':'bad'}">${eur(profit)}</b></div><div><span>Max. cena pre cieľovú maržu + rezervu</span><b class="${q.price>maxPrice?'warn':'ok'}">${maxPrice>0?eur(maxPrice):'Nedostatočný rozpočet'}</b></div>`}</div>${maxPrice!=null&&q.price>maxPrice?'<p class="hint warn">Táto ponuka znižuje očakávanú maržu pod cieľ projektu ('+econ.target+' %). Preverte vlastnú realizáciu alebo rokujte o cene.</p>':''}${q.feedback?`<p class="sub-feedback">${esc(q.feedback)}</p>`:''}${q.rounds<3&&!q.error?`<label class="f" for="sub-counter">Vaša protinávrhová cena (€)</label><div class="sub-counter-row"><input id="sub-counter" type="number" min="1" max="${Math.max(1,q.price-1)}" step="1" value="${st.bid}"><button class="btn" data-a="sub-negotiate">Rokovať o cene</button></div><p class="hint">Partner môže cenu prijať, navrhnúť kompromis alebo odmietnuť. Dohodnutá ponuka platí 3 herné dni, ak sa nezmení rozsah práce.</p>`:''}<p class="hint">Cena zahŕňa celý zostávajúci zazmluvnený rozsah. Záväzok sa uhradí až pri odovzdaní celého projektu. Rozpočtový výsledok je odhad bez budúcich prestojov a pokút.</p></div>`;
      }return out;
    },
    foot:()=>{const q=selected();return `<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="sub-order" ${!q||q.error?'disabled':''}>${q?'Objednať '+eur(q.price):'Objednať'}</button>`;},
    change(t){if(t.name==='sub-partner'){st.id=t.value;st.bid=Math.floor((selected()?.price||0)*.94);MOD.err='';drawModal();}else if(t.id==='sub-counter')st.bid=t.value;},
    act(a){if(a==='sub-negotiate'){const err=E.negotiateSub(pid,index,st.id,st.bid);MOD.err=err;if(!err){st.bid=Math.floor((selected()?.price||0)*.94);saveGame();}drawModal();}else if(a==='sub-order')modalAct(()=>E.subcontract(pid,index,st.id,st.quoted));}
  });
}


function investmentPanel(compact=false){
  const s=S(),rows=E.investmentBoard(),area=filters.investmentRegion||E.CITY[s.company.hq]?.kraj;
  const region=E.SK_KRAJE.includes(area)?area:'PO',selected=rows.filter(x=>x.region===region),m=E.livingMarket(region);
  const open=selected.filter(x=>x.built),jobs=open.reduce((n,x)=>n+x.spec.jobs,0);
  const next=rows.filter(x=>x.offer&&!x.offer.myBid);
  const regions=E.SK_KRAJE.map(key=>{
    const count=next.filter(x=>x.region===key).length;
    return `<button class="btn sm ${key===region?'pri':''}" data-a="invest-region" data-v="${key}" aria-pressed="${key===region}">${esc(cn(key))}${count?' · '+count:''}</button>`;
  }).join('');
  const cards=selected.map(x=>{
    const p=x.offer,level=E.STATE_LVL[x.type],locked=level&&!E.unlocked(level),stats=x.stats;
    const ok=p&&!locked&&s.rep>=p.minRep&&s.machines.filter(m=>!m.hire).length>=p.minMachines;
    const unlock=rows.filter(y=>y.requires===x.id).map(y=>y.n);
    const status=x.built?badge('V prevádzke','ok'):x.active?badge('Staviame','pri'):x.rival?badge('Stavia konkurencia','warn'):x.missing?badge('Plán',''):p?.myBid?badge('Ponuka podaná','pri'):badge('Otvorená súťaž','ok');
    const inputs=Object.entries(x.spec.needs).map(([k,n])=>`${esc(D.MATERIAL_PRODUCTS[k].n)} ${tf(n)}`).join(' · ');
    return `<article class="card"><div class="bd">
      <div class="row wrap sp"><b>${esc(x.n)}</b>${status}</div>
      <p class="hint">${x.spec.jobs.toLocaleString('sk-SK')} pracovných miest · denný dopyt po otvorení</p>
      <p>${inputs}</p>
      ${x.missing?`<p>Najprv dokončiť · ${esc(x.missing)}</p>`:''}
      ${p?`<div class="row wrap sp"><b>${eur(p.budget)}</b><span>${dni(p.days)} na výstavbu</span></div>
        <p class="hint">Do ${E.fmtT(p.bidUntil)} · ${locked?'Úroveň '+E.FEATURES[level][0]+' · ':''}spoľahlivosť ${p.minRep} % · vlastné stroje ${p.minMachines} · zábezpeka 2 %</p>
        ${p.myBid?`<b>Vaša ponuka · ${eur(p.myBid)}</b>`:`<button class="btn sm pri" data-a="p-bid" data-id="${p.id}" ${ok?'':'disabled'}>${ok?'Podať ponuku':'Nesplnené podmienky'}</button>`}`:''}
      ${x.active?`<p>Termín ${E.fmtT(x.active.deadline)}</p><button class="btn sm" data-a="invest-active">Rozbehnuté stavby</button>`:''}
      ${x.rival?`<p>${esc(x.rival.company)} · odovzdanie ${E.fmtT(x.rival.end)}</p>`:''}
      ${x.built?`<p class="hint">Odovzdal ${esc(x.built.company||s.company.name)} · ${E.fmtT(x.built.opened)}</p>
        <b>Využitie kapacity ${Math.round(stats.utilization*100)} %</b>${bar(stats.utilization*100)}
        <p>${stats.limiting?'Chýba '+esc(D.MATERIAL_PRODUCTS[stats.limiting].n):'Vstupy pokryté'} · do ${Math.floor(stats.utilization*4+.0001)} ponúk denne</p>
        <p class="hint">Vyhlásené ${stats.offered} · doručila firma ${stats.trips} · konkurencia ${stats.rivalTrips}</p>
        ${x.orders.map(o=>`<div class="row wrap sp"><div><b>${esc(cn(o.from))} → ${esc(cn(o.to))}</b><span class="sub">${esc(D.EQUIP[o.eq]||o.eq)} · ${tf(o.w)}${o.adr?' · ADR':''}</span></div><button class="btn sm pri" data-a="order" data-id="${o.id}">${eur(o.pay)}</button></div>`).join('')||'<p class="hint">Momentálne bez voľnej prepravy.</p>'}
        <div class="row wrap" style="margin-top:12px"><button class="btn sm" data-a="invest-map" data-v="${x.id}">Mapa</button><button class="btn sm" data-a="invest-supply">Ponúknuť materiál</button></div>`:''}
      ${unlock.length&&!x.built?`<p class="hint">Po odovzdaní sa otvorí súťaž · ${esc(unlock.join(', '))}</p>`:''}
    </div></article>`;
  }).join('');
  return `<section class="card"><div class="bd">
    <div class="row wrap sp"><h2>Priemyselné investície</h2>${badge(next.length+' otvorených súťaží','pri')}</div>
    <p class="hint">Modelové zákazky v ôsmich krajoch. Výstavbu zaplatí investor. Po odovzdaní môže dopravu a dodávky získať aj iná firma.</p>
    <div class="row wrap" style="margin:12px 0">${regions}</div>
    <div class="row wrap sp"><b>${esc(KRAJ_N[region])} kraj</b><button class="btn sm" data-a="living-open" data-v="${region}">Ceny a dopyt</button></div>
    <p>${open.length} z ${selected.length} otvorených · ${jobs.toLocaleString('sk-SK')} modelových pracovných miest · index rozvoja ${(100*m.development).toFixed(1)} %</p>
    ${compact?'':`<p class="hint">Každý deň o 06:00 rozhoduje o výrobe najmenej dostupný vstup v kraji. Rafinéria dodá miestnemu trhu najviac 30 t bitúmenu denne. Priemyselný dopyt pokryjete aj predajom z vlastnej prevádzky do 180 km.</p>`}
    <div class="stackv">${cards}</div>
  </div></section>`;
}
function vInvestment(){
  return `<div class="vh"><div><h1>Priemysel a regióny</h1><p>Výstavba, dodávky materiálu a prepravy</p></div></div>`+investmentPanel();
}
function airportPanel(offers){
  if(!offers.length)return '';
  return `<section class="bd"><h3>Regionálne letiská</h3><p class="hint">270 dní na dráhu a terminál. Po odovzdaní sa letisko zapojí do osobnej aj nákladnej dopravy. Potrebujete spoľahlivosť 75 %, vlastný stroj a zábezpeku 2 %.</p>
    <div class="grid2">${offers.map(p=>{
      const level=E.STATE_LVL[p.type],locked=!E.unlocked(level);
      const ok=!locked&&S().rep>=p.minRep&&S().machines.some(m=>!m.hire);
      return `<article class="card bd"><b>${esc(cn(p.city))} · ${eur(p.budget)}</b><p>Do ${E.fmtT(p.bidUntil)}</p>
        ${p.myBid?badge('Podané · '+eur(p.myBid),'pri'):`<button class="btn sm pri" data-a="p-bid" data-id="${p.id}" ${ok?'':'disabled'}>${ok?'Podať ponuku':locked?'Úroveň '+E.FEATURES[level][0]:'Nespĺňate podmienky'}</button>`}</article>`;
    }).join('')}</div></section>`;
}
function motorwayPanel(offers){
  if(!offers.length)return '';
  return '<section class="bd"><h3>Diaľničné megaprojekty</h3><p class="hint">Jedna ponuka na celý ťah · 3 roky od podpisu · preddavok 10 %. V každej etape môžete kombinovať vlastné práce a subdodávky.</p>'+
    offers.map(p=>{
      const level=E.STATE_LVL[p.type],locked=level&&!E.unlocked(level);
      const ok=!locked&&S().rep>=p.minRep&&S().machines.filter(m=>!m.hire).length>=p.minMachines;
      const stages=p.corridor.stages;
      return `<article class="card bd" style="margin-top:12px"><div class="row sp wrap"><b>${esc(p.n)}</b>${badge(stages.length===1?'1 etapa':stages.length+(stages.length<5?' etapy':' etáp'),'pri')}</div>
        <p class="hint">${esc(p.client)} · ${esc([cn(stages[0].city),...stages.map(x=>cn(x.to))].join(' → '))}</p>
        <div class="row wrap sp"><b>${eur(p.budget)}</b><span>Do ${E.fmtT(p.bidUntil)}</span></div>
        <p>Odhad subdodávok · ${eur(p.est)}</p>
        <p class="hint">${locked?'Úroveň '+E.FEATURES[level][0]+' · ':''}Spoľahlivosť ${p.minRep} % · ${p.minMachines} vlastné stroje · zábezpeka 2 %</p>
        ${p.myBid?badge('Podané · '+eur(p.myBid),'pri'):`<button class="btn pri" data-a="p-bid" data-id="${p.id}" ${ok?'':'disabled'}>${ok?'Ponuka na celý ťah':'Nespĺňate podmienky'}</button>`}
      </article>`;
    }).join('')+'</section>';
}
function motorwayProgress(p){
  const c=p.corridor;if(!c)return '';
  const i=c.index,n=c.stages.length;
  const target=p.accepted+Math.round((p.deadline-p.accepted)*(i+1)/n);
  return `<div class="bd"><h3>Etapa ${i+1} z ${n} · ${esc(c.stages[i].n)}</h3>
    ${bar(projProgress(p)*100)}
    <p class="hint">Plán etapy do ${E.fmtDate(target)} · ${i} úsekov otvorených. Po otvorení sa vystaví faktúra za doteraz nevyúčtované práce. Subdodávky sa uhradia na konci zmluvy.</p>
    <details><summary>Harmonogram celého ťahu</summary>${c.stages.map((x,j)=>`<div class="row wrap sp"><span>${j+1}. ${esc(x.n)}</span>${x.opened!=null?badge('Otvorené '+E.fmtDate(x.opened),'ok'):j===i?badge('Vo výstavbe','pri'):badge('Plán '+E.fmtDate(p.accepted+Math.round((p.deadline-p.accepted)*(j+1)/n)),'')}</div>`).join('')}</details></div>`;
}
function eastPanel(){
  const rows=E.eastBoard(),groups=[...new Set(rows.map(x=>x.group))];
  const selected=groups.includes(filters.eastGroup)?filters.eastGroup:groups[0];
  const listing=rows.filter(x=>x.group===selected).sort((a,b)=>Number(!!b.offer)-Number(!!a.offer));
  return '<section class="bd" style="border-top:1px solid var(--line);border-bottom:1px solid var(--line)">'+
    '<div class="row sp wrap"><h3>Rozvoj východu</h3>'+badge(rows.filter(x=>x.built).length+' / '+rows.length+' hotových','ok')+'</div>'+
    '<p class="hint">Herný plán investícií · Po odovzdaní úseku sa otvoria ďalšie súťaže. Hotové areály pridávajú náklady na burzu prepráv.</p>'+
    '<div class="row wrap" style="margin:10px 0">'+groups.map((g,i)=>'<button class="btn sm '+(selected===g?'pri':'')+'" data-a="east-group" data-id="'+i+'">'+esc(g)+' · '+rows.filter(x=>x.group===g&&x.offer).length+'</button>').join('')+'</div>'+
    listing.map(x=>{
      const o=x.offer,level=E.STATE_LVL[x.type],locked=level&&!E.unlocked(level);
      const needs=[locked?'Úroveň '+E.FEATURES[level][0]:'',o?.minRep?'Spoľahlivosť '+o.minRep+' %':'',o?.minMachines?'Vlastné stroje · '+o.minMachines:''].filter(Boolean);
      const ok=o&&!locked&&S().rep>=o.minRep&&S().machines.filter(m=>!m.hire).length>=o.minMachines;
      const next=rows.filter(y=>y.needs?.includes(x.id)).map(y=>y.n);
      const action=o?(o.myBid?badge('Podané · '+eur(o.myBid),'pri'):'<button class="btn sm '+(ok?'pri':'')+'" data-a="p-bid" data-id="'+o.id+'" '+(ok?'':'disabled')+'>'+(ok?'Podať ponuku':'Nesplnené podmienky')+'</button>'):
        x.built?badge('V prevádzke','ok'):x.active?badge('Staviame','pri'):x.rival?badge('Stavia konkurencia','warn'):badge('Plán','');
      const detail=o?'<b>'+eur(o.budget)+'</b> · '+dni(o.days)+' · ponuky do '+E.fmtT(o.bidUntil)+'<br>'+needs.join('  /  '):
        x.rival?esc(x.rival.company)+' · dokončenie '+E.fmtT(x.rival.end):x.active?'Termín '+E.fmtT(x.active.deadline):
        x.built?esc(x.built.company||S().company.name)+' · '+E.fmtT(x.built.opened):
        'Čaká na dokončenie · '+esc(x.missing.join(' + '));
      const link=x.dest?(x.type==='eastAuto'?'Dovoz dielov z miest ':'Prepravy do miest ')+x.dest.map(c=>cn(c)).join(', '):'';
      return '<div style="padding:12px 0;border-top:1px solid var(--line);overflow-wrap:anywhere"><div class="row sp wrap"><b>'+esc(x.n)+'</b>'+action+'</div><div class="hint" style="margin-top:5px">'+detail+
        (link?'<br>'+esc(link):'')+(next.length&&!x.built?'<br>Nadväzuje · '+esc(next.join(' / ')):'')+'</div></div>';
    }).join('')+'</section><h3 style="padding:14px 16px 0">Celoslovenské súťaže</h3>';
}
function roadBoardPanel(completed){
  const board=E.roadBoard(),s=S();
  const section=(name,rows,renderRow,empty,expanded)=>`<details ${expanded?'open':''} class="bd"><summary><b>${name} · ${rows.length}</b></summary>
    ${rows.map(p=>voCard(p.n+' · '+cn(p.city),renderRow(p))).join('')||'<p class="hint">'+empty+'</p>'}</details>`;
  const crew=p=>esc(E.constructionCrew(p.paving?.crew)?.name||'Bez zostavy');
  const next=s.market.nextRoadSearch,waiting=next>s.t;
  return `<div class="bd"><div class="row sp wrap"><b>Cestné zákazky</b>
    <button class="btn" data-a="tab" data-g="projekty" data-v="roads">Cestárske divízie</button></div>
    <p class="hint">Priamu zákazku môžete prijať ihneď. V súťaži sa naplánovaná zostava nasadí až po výhre, ak je ešte voľná.</p></div>
    ${section('Rozostavané',board.active,p=>`
      ${bar(projProgress(p)*100)}<p>${Math.round(projProgress(p)*100)} % · ${eur(p.price)} · do ${E.fmtT(p.deadline)}</p>
      <p>${crew(p)}${p.pavingDraft?' · skontrolujte dostupnosť zostavy':''}</p>
      ${p.paving?.notice?'<p class="hint">'+esc(p.paving.notice)+'</p>':''}
      <div class="row wrap"><button class="btn pri" data-a="rd-edit" data-id="${p.id}">${p.paving?'Upraviť zostavu':'Vyslať divíziu'}</button>
      <button class="btn" data-a="rd-open" data-id="${p.id}">Detail stavby</button></div>`,'Zatiaľ nemáte rozostavanú cestu.',board.active.length)}
    <div class="bd">${board.direct.some(p=>p.accessRoad)?'':waiting?'Ďalšie hľadanie od '+E.fmtT(next):'<button class="btn pri" data-a="rd-search">Vyhľadať zákazku na prístupovú cestu</button>'}</div>
    ${section('Priame zákazky',board.direct,p=>`<p>${esc(p.client)} · ${eur(p.price)} · ${dni(p.days)}</p>
      <p>Platí do ${E.fmtT(p.exp)}</p><button class="btn pri" data-a="p-accept" data-id="${p.id}">Prijať zákazku</button>`,'Žiadne priame ponuky.',true)}
    ${section('Podané ponuky',board.sent,p=>`<p>${esc(p.no)} · ${eur(p.myBid)} · ${crew(p)}</p><p>Vyhodnotenie ${E.fmtT(p.bidUntil)}</p>`,'Žiadne podané ponuky.',board.sent.length)}
    ${section('Otvorené súťaže',board.open,p=>{
      const issue=E.voCheck(p);
      return `<p>${esc(p.no)} · ${esc(p.client)} · ${eur(p.budget)}</p><p>Ponuky do ${E.fmtT(p.bidUntil)}</p>
        ${issue?badge(esc(issue),'warn'):`<button class="btn pri" data-a="p-bid" data-id="${p.id}">Podať ponuku</button>`}`;
    },'Momentálne nie sú otvorené žiadne súťaže.',true)}
    <details class="bd"><summary>Otvorené úseky · ${E.infrastructureList().length}</summary>${completed}</details>`;
}
function vProjekty() {
  const s = S(), t = tabs.projekty;
  const act = (s.projects || []).filter(p => p.status === 'active');
  const corridors=E.motorwayOffers(),airBids=E.airportOffers(),regionBids=E.investmentRefresh();
  const mine = s.market.tenders.concat(s.east.offers,corridors,airBids,regionBids).filter(x => x.myBid);
  const tb = [['aktivne', 'Stavby', act.length],['roads','Cestárske divízie'], ['divizia','Stavebná divízia',E.constructionCrews().length], ['partneri','Subdodávatelia',E.subPartnerList().length],['infrastruktura','Cestná sieť',E.infrastructureList().length], ['ponuky', 'Ponuky klientov', s.market.projects.length], ['sutaze', 'Verejné obstarávanie', s.market.tenders.length+s.east.offers.length+corridors.length+airBids.length+regionBids.length], ['vlastna', 'Vlastná stavba', ''], ['hotove', 'Ukončené', (s.projects || []).filter(p => p.status !== 'active').length]];
  let body;
  if (t === 'aktivne') {
    body='<div class="bd"><button class="btn" data-a="tab" data-g="projekty" data-v="roads">Cestárska a asfaltérska divízia</button> <button class="btn" data-a="tab" data-g="projekty" data-v="infrastruktura">Cestná sieť</button></div>'+projectDesk(act);
  } else if(t==='roads'){
    body=E.industryCampuses().map(roadBaseCard).join('');
  } else if(t==='divizia'){
    body=constructionPanel();
  } else if(t==='infrastruktura'){
    const completed=E.infrastructureList().length?table([{h:'Úsek',k:'n'},{h:'Dĺžka',k:'l'},{h:'Otvorené',k:'d'},{h:'',k:'a',act:true}],E.infrastructureList().map(r=>({n:'<b>'+esc(r.name)+'</b><span class="sub">'+esc(cn(r.from)+(r.to?' → '+cn(r.to):r.newEdge?' · nový úsek':' · obnovený úsek'))+'</span>',l:kmf(r.len),d:E.fmtT(r.opened),a:'<button class="btn sm" data-a="road-focus" data-id="'+r.pid+'">Na mape</button>'}))) : '<div class="empty">Dokončením verejnej cestnej stavby sa jej herný úsek sprístupní aj v trasovaní.</div>';
    body=roadBoardPanel(completed);
  } else if(t==='partneri'){
    body=projectPartnerPanel();
  } else if (t === 'ponuky') {
    body = table([{ h: 'Projekt', k: 'n' }, { h: 'Miesto', k: 'c' }, { h: 'Fázy', k: 'f' }, { h: 'Lehota', k: 'd' }, { h: 'Cena', k: 'p', num: true }, { h: '', k: 'a', act: true }],
      s.market.projects.filter(p=>!p.small).map(p => ({ n: `<b>${esc(p.n)}</b><span class="sub">${esc(p.client)}</span>${p.partnerRef?'<span class="sub ok">Odporúčanie partnera · jeho obchodný rozdiel '+eur(p.partnerGross-p.price)+'</span>':''}`, c: cn(p.city), f: p.phases.map(ph => esc(ph.n) + (ph.unit === 'm3' ? ' · ' + unitTxt(ph,ph.qty) : '')).join('<br>'), d: `${dni(p.days)}<span class="sub">ponuka platí ${dur(p.exp - s.t)}</span>`, p: `<b>${eur(p.price)}</b><span class="sub">subdodávky ~${eur(p.est)}</span>`, a: `<button class="btn sm pri" data-a="p-accept" data-id="${p.id}">Kalkulácia a prijatie</button>` })), { empty: 'Momentálne nie sú žiadne ponuky. Nové prichádzajú priebežne.' });
    body = `<p class="hint" style="padding:10px 16px;border-bottom:1px solid var(--line)">Pri prijatí klient zaplatí zálohu 30 %, zvyšok po odovzdaní. Za každý deň omeškania pokuta 1 % (najviac 20 %).</p>` + body;
  } else if (t === 'sutaze') {
    body = table([{ h: 'Zákazka', k: 'n' }, { h: 'Obstarávateľ', k: 'o' }, { h: 'Podmienky', k: 'r' }, { h: 'Lehota výstavby', k: 'd' }, { h: 'Predpokladaná hodnota', k: 'b', num: true }, { h: 'Ponuky do', k: 'u' }, { h: '', k: 'a', act: true }],
      s.market.tenders.map(x => { const lk = E.STATE_LVL[x.type], locked = lk && !E.unlocked(lk); const ok = !locked && s.rep >= x.minRep && s.machines.filter(m=>!m.hire).length >= x.minMachines; return { n: `<b>${esc(x.n)}</b><span class="sub">${esc(x.no)} · ${cn(x.city)}</span>`, o: esc(x.client), r: `${x.minRep ? 'spoľahlivosť ' + x.minRep + ' %' : 'bez podmienok'}${x.minMachines ? `<br>${x.minMachines} vlastné stroje` : ''}`, d: dni(x.days), b: `<b>${eur(x.budget)}</b>`, u: E.fmtT(x.bidUntil), a: x.myBid ? badge('Podané: ' + eur(x.myBid), 'pri')+'<span class="sub">Viazané '+eur(x.deposit||0)+' · '+(x.bidScore||E.tenderScore(x,x.myBid)).total+' b.</span>' : `<button class="btn sm ${ok ? 'pri' : ''}" data-a="p-bid" data-id="${x.id}" ${ok ? '' : 'disabled'}>${ok ? 'Podať ponuku' : locked ? '🔒 Úroveň ' + E.FEATURES[lk][0] : 'Nespĺňate podmienky'}</button>` }; }), { empty: 'Momentálne nie je vypísaná žiadna súťaž.' });
    body=investmentPanel(true)+airportPanel(airBids)+motorwayPanel(corridors)+eastPanel()+body;
    const res = (s.tenderResults || []);
    const held=mine.reduce((a,x)=>a+(x.deposit||0),0);
    const returned=res.reduce((a,x)=>a+(x.refund||0),0);
    body=`<div class="bd"><div class="sum"><div><span>Viazané zábezpeky (${mine.length})</span><b>${eur(held)}</b></div><div><span>Vrátené vo výsledkoch od 0.87</span><b>${eur(returned)}</b></div><div><span>Najbližšie vrátenie</span><b>${mine.length?E.fmtT(Math.min(...mine.map(x=>x.bidUntil))):'–'}</b></div></div></div>`+body;
    body = `<p class="hint" style="padding:10px 16px;border-bottom:1px solid var(--line)"><a href="#vo" class="btn pri">Centrum VO</a> Referencie a cena po 30 bodov, spoľahlivosť 15, technika a termíny po 10, financie 5. Zľava nad 15 % už nepridáva body. Zábezpeka 2 % v hotovosti alebo formou záruky. Víťaz dostane preddavok 10 %, čiastkové faktúry sa vystavujú podľa vykonaných prác, 5 % sa zadrží do odovzdania. Omeškanie 0,2 % denne (najviac 15 %).</p>` + body +
      (res.length ? `<h3 style="padding:14px 16px 6px">Výsledky súťaží</h3>` + table([{ h: 'Súťaž', k: 'n' }, { h: 'Vaša ponuka', k: 'm', num: true }, { h: 'Najlepšia konkurencia', k: 'b', num: true }, { h: 'Uchádzači', k: 'c', num: true }, { h: 'Výsledok', k: 'r' }], res.map(r => ({ n: `${esc(r.no)} ${esc(r.n)}<span class="sub">${cn(r.city)} · ${E.fmtT(r.t)}</span>`, m: eur(r.myBid)+tenderPoints(r.mine), b: eur(r.best)+tenderPoints(r.rival)+(r.rivalName?'<span class="sub">'+esc(r.rivalName)+'</span>':''), c: r.bidders, r: (r.won ? badge('Vyhrali ste', 'ok') : badge('Nevyhrali ste', 'bad'))+(r.refund!=null?'<span class="sub">Vrátené '+eur(r.refund)+'</span>':'') }))) : '');
    void mine;
  } else if (t === 'vlastna') {
    const city = filters.ownCity || s.company.hq;
    const types = Object.entries(D.PROJECTS).filter(([, x]) => x.src === 'own');
    body = `<div class="toolbar"><label class="f" for="owncity" style="margin:0">Mesto</label><select id="owncity">${cityOptions(city)}</select><span class="hint">Cena pozemku závisí od mesta.</span></div>
      <div class="dealers" style="padding:14px">${types.map(([k, x]) => { const sample = E.buildProject(k, city); const land = E.landPrice(k, city); const done = x.once && (s.projects || []).some(p => p.type === k && p.status !== 'failed'); const depoHere = k === 'depo' && (city === s.company.hq || (s.company.depots || []).includes(city));
        return `<div class="card dealer" style="cursor:default"><h2>${esc(x.n)}</h2><p class="mute">${x.sale ? `Po dokončení sa predá, odhadom za ${eur((land + sample.est) * (x.sale[0] + x.sale[1]) / 2)}.` : x.rent ? `Prenajme sa, odhadom za ${eur((land + sample.est) * x.rent)} mesačne.` : x.perk === 'dielna' ? 'Servis o 25 % a pneuservis o 15 % lacnejší.' : 'Lacnejšie tankovanie v meste pobočky, druhá základňa.'}</p>
        <dl class="dl" style="margin-top:6px"><dt>Pozemok</dt><dd>${eur(land)}</dd><dt>Stavba subdodávkami</dt><dd>~${eur(sample.est)}</dd><dt>Fázy</dt><dd>${sample.phases.map(ph => esc(D.PHASE[ph.k].n)).filter((v, i, a) => a.indexOf(v) === i).join(', ')}</dd></dl>
        <div style="margin-top:auto;padding-top:10px"><button class="btn pri" data-a="p-own-start" data-v="${k}" ${done || depoHere ? 'disabled' : ''}>${done ? 'Už máte' : depoHere ? 'Tu už pobočku máte' : 'Kúpiť pozemok a začať'}</button></div></div>`; }).join('')}</div>
      <p class="hint" style="padding:0 16px 14px">Vlastnou technikou (rýpadlá, sklápače, nákladné vozidlá) ušetríte na subdodávkach. Stavebné práce môže zabezpečiť vlastná stavebná čata alebo subdodávateľ.</p>`;
  } else {
    const done = (s.projects || []).filter(p => p.status !== 'active').reverse();
    body = table([{ h: 'Projekt', k: 'n' }, { h: 'Druh', k: 's' }, { h: 'Výsledok', k: 'r' }, { h: 'Príjmy', k: 'i', num: true }, { h: 'Náklady', k: 'c', num: true }, { h: 'Zisk', k: 'z', num: true }],
      done.map(p => ({ n: `<b>${esc(p.n)}</b><span class="sub">${cn(p.city)} · ${p.done ? E.fmtT(p.done) : ''}</span>${p.src==='state'?'<button class="btn sm" data-a="p-bill" data-id="'+p.id+'">Faktúry a dodatky</button>':''}`, s: SRC[p.src], r: p.status === 'done' ? badge('Dokončený', 'ok') : badge('Zrušený', 'bad'), i: eur(p.billed), c: eur(E.projectEconomy(p).cost), z: `<b class="${E.economyProfit(E.projectEconomy(p)) < 0 ? 'bad' : 'ok'}">${eur(E.economyProfit(E.projectEconomy(p)))}</b>` })), { empty: 'Zatiaľ žiadne ukončené projekty.' });
  }
  return `<div class="vh"><div><h1>Stavebné projekty</h1><p>${act.length} aktívnych · ${act.filter(p=>p.paving).length} so zostavou · ${act.filter(p=>E.lateDays(p)>0).length} po termíne</p></div></div>
  <section class="card">${sectionTabs('projekty',tb,t)}${body}</section>`;
}
const PROJECT_SCENARIOS={sub:'Subdodávky',mixed:'Vlastná čata + subdodávky',own:'Vlastná čata a technika'};
function projectBudgetHTML(r){
  return `<div class="work-detail"><span>Rozdiel oproti pôvodnému rozpočtu</span><b class="${r.variance>0?'warn':'ok'}">${eur(r.variance)}</b><span>Odhad nezrealizovaných nákladov</span><b>${eur(r.remaining)}</b><span>Rezerva na nepredvídané práce</span><b>${eur(r.reserve)}</b>${r.margin==null?'':`<span>Odhad marže / cieľ</span><b class="${r.risk==='ok'?'ok':'warn'}">${nf1.format(r.margin)} % / ${r.target} %</b><span>Výsledok po započítaní rezervy</span><b class="${r.stressProfit<0?'bad':'ok'}">${eur(r.stressProfit)}</b><span>Pokuty za doterajšie omeškanie</span><b>${eur(r.penalty)}</b>`}</div>${r.plan?`<p class="hint">Pôvodný plán: ${PROJECT_SCENARIOS[r.plan.scenario]} · rozpočet sa spätne nemení.</p>`:'<p class="hint">Starší projekt: pôvodný rozpočet je orientačný, bez nastavenej rezervy.</p>'}
  ${table([{h:'Fáza',k:'n'},{h:'Plán',k:'p',num:true},{h:'Záväzky',k:'c',num:true},{h:'Zostáva odhad',k:'r',num:true}],r.remainingRows.map(x=>({n:esc(x.name)+(x.estimated?'<span class="sub warn">Chýba kapacita · orientačne</span>':''),p:ecoMoney(r.plan?.phases.find(y=>y.i===x.i)?.cost),c:eur(x.commitment),r:eur(x.remaining)})))}<p class="hint">Náklady doteraz zahŕňajú aj rozbehnuté jazdy. Zostávajúce presuny a dovoz mimo tabuľky: ${eur(r.jobRemaining)}. Rezerva nie je účtovaný náklad.</p>`;
}
function projectCompareHTML(p,price,st){
  const q=E.projectComparison(p,price),plan=E.projectPlan(p,price,st),safe=plan&&price>0?price-plan.cost-plan.contingency:null;
  return `<h3 style="margin:14px 0 8px">Porovnanie realizácie</h3>${table([{h:'Scenár',k:'n'},{h:'Náklady',k:'c',num:true},{h:'Výsledok',k:'z',num:true},{h:'Marža',k:'m',num:true}],Object.entries(PROJECT_SCENARIOS).map(([k,n])=>({n:esc(n)+(k==='mixed'&&!q.crewReady||k==='own'&&!q.ownReady?'<span class="sub warn">Chýba voľná kapacita</span>':''),c:eur(q[k]),z:`<b class="${price<q[k]?'bad':'ok'}">${eur(price-q[k])}</b>`,m:price>0?nf1.format((price-q[k])/price*100)+' %':'–'})))}
  <div class="cal-form"><label class="f" for="proj-scenario">Plán realizácie</label><select id="proj-scenario">${Object.entries(PROJECT_SCENARIOS).map(([k,n])=>`<option value="${k}" ${k===st.scenario?'selected':''}>${esc(n)}</option>`).join('')}</select><div class="grid2"><div><label class="f" for="proj-margin">Cieľová marža (%)</label><input id="proj-margin" type="number" min="0" max="50" value="${st.margin}"></div><div><label class="f" for="proj-reserve">Riziková rezerva (%)</label><input id="proj-reserve" type="number" min="0" max="50" value="${st.reserve}"></div></div></div>
  ${plan?`<div class="log-metrics"><div><span>Rozpočet + rezerva</span><b>${eur(plan.cost+plan.contingency)}</b></div><div><span>Odporúčaná minimálna cena</span><b>${eur(plan.minPrice)}</b></div><div><span>Výsledok po rezerve</span><b class="${safe<0?'bad':'ok'}">${eur(safe)}</b></div></div>${price<plan.minPrice?'<p class="hint warn">Pozor: cena nedosahuje cieľovú maržu vrátane rezervy. Zákazku môžete prijať na vlastné rozhodnutie.</p>':''}${!plan.ready?'<p class="hint warn">Vybraný scenár vyžaduje doplniť alebo uvoľniť kapacitu. Odhad nie je potvrdená dostupnosť.</p>':''}`:'<p class="err">Marža a rezerva musia byť 0 až 50 %.</p>'}
  ${table([{h:p.corridor?'Etapa':'Fáza',k:'n'},{h:'Subdodávka',k:'s',num:true},{h:'Vlastné',k:'o',num:true}],q.details.map(x=>({n:esc(x.name)+(x.ready?'':'<span class="sub warn">Orientačný odhad</span>'),s:eur(x.sub),o:eur(x.own)})))}
  <p class="hint">Odhady pred budúcimi pokutami, financovaním a daňami. Vlastné práce vychádzajú z dostupnej techniky; pri chýbajúcej kapacite sú modelové. ${q.investment?'Samostatná investícia do výbavy od '+eur(q.investment)+'. ':''}Plán neobjednáva subdodávky, nenakupuje techniku ani nerezervuje ľudí.</p>`;
}
function projectPlanChange(t,st){
  if(t.id==='proj-scenario')st.scenario=t.value;
  else if(t.id==='proj-margin')st.margin=Number(t.value);
  else if(t.id==='proj-reserve')st.reserve=Number(t.value);
  else return false;
  drawModal();return true;
}
function projectOfferModal(id){
  const p=S().market.projects.find(x=>x.id===id);if(!p)return;const st={scenario:'sub',margin:15,reserve:10,...p.localBuild?.plan};
  openModal({wide:true,title:esc(p.n),sub:esc(p.client)+' · '+cn(p.city)+' · '+eur(p.price),
    body:()=>pavingForm(p,st)+projectCompareHTML(p,p.price,st),
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="offer-go">Prijať projekt</button>',
    change(t){if(!pavingChange(p,st,t))projectPlanChange(t,st);},
    act(a){if(a==='offer-go')modalAct(()=>{const r=E.acceptProject(id,st);if(!r){tabs.projekty='aktivne';filters.projId=id;filters.projFilter='all';}return r;});}});
}
function constructionPanel(){
  const crews=E.constructionCrews();
  return `<div class="bd"><div class="row wrap sp"><div><h2>Vlastné stavebné čaty</h2><p class="hint">Kompaktná čata: jeden vedúci a aspoň jeden pracovník. Väčšie čaty vyžadujú stavbyvedúceho aj majstra. Čaty môžu mať špecializáciu a pracujú v technologických etapách. Vlastné stroje možno nasadiť ručne alebo automaticky na mieste.</p></div><div class="row wrap"><button class="btn" data-a="clerk-recruit">Nábor pracovníkov</button><button class="btn" data-a="crew-temp">Agentúrni pracovníci</button><button class="btn pri" data-a="crew-create">Zostaviť čatu</button></div></div></div>${table([{h:'Čata',k:'n'},{h:'Zostava',k:'m'},{h:'Výbava',k:'k'},{h:'Mzdy mesačne',k:'w'},{h:'Stav',k:'s'},{h:'',k:'a',act:true}],crews.map(c=>{
    const people=c.members.map(E.P).filter(Boolean),k=E.CONSTRUCTION_KITS[c.kit],pr=c.assignment&&E.P_(c.assignment.pid);
    return {n:'<b>'+esc(c.name)+'</b><span class="sub">'+esc(E.CONSTRUCTION_SPECIALITIES[c.speciality||'general'])+(c.autoEquipment?' · automatické stroje':'')+'</span>',m:people.map(p=>esc(p.n)+' · '+esc(E.OFFICE[p.job].n)+(p.tempConstruction?' · agentúra':'')+' · '+nf1.format((p.constructionMinutes||0)/60)+' h').join('<br>')||'Bez členov',k:esc(k.n)+'<span class="sub">'+nf1.format(c.hours||0)+' h prevádzky</span>',w:eur(people.reduce((n,p)=>n+p.sal,0)),s:pr?badge(esc(pr.n),'pri'):badge(people.length>=k.workers+(k.level===0?1:2)?'Voľná':'Neúplná',people.length>=k.workers+(k.level===0?1:2)?'ok':'warn'),a:c.assignment?'':`<button class="btn sm" data-a="crew-edit" data-id="${c.id}">Upraviť</button><button class="btn sm" data-a="crew-clear" data-id="${c.id}">Uvoľniť členov</button>`};
  }),{empty:'Zatiaľ nemáte stavebnú čatu. Prijmite pracovníkov v nábore a zakúpte výbavu.'})}${tempConstructionPanel()}`;
}
function constructionModal(id){
  const c=E.constructionCrew(id),roles=['stavbyveduci','stavmajster','stavprac'];
  const candidates=S().staff.filter(p=>roles.includes(p.job)&&!E.constructionCrews().some(x=>x.id!==id&&x.members.includes(p.id)));
  openModal({wide:true,title:c?'Upraviť stavebnú čatu':'Zostaviť stavebnú čatu',
    body:()=>`<label class="f" for="crew-name">Názov</label><input id="crew-name" maxlength="60" value="${esc(c?.name||'Stavebná čata '+(E.constructionCrews().length+1))}"><label class="f" for="crew-kit">Výbava</label><select id="crew-kit">${Object.entries(E.CONSTRUCTION_KITS).filter(([k,v])=>!c||v.level>=E.CONSTRUCTION_KITS[c.kit].level).map(([k,v])=>`<option value="${k}" ${k===c?.kit?'selected':''}>${esc(v.n)} · ${v.workers} pracovníkov + ${v.level===0?'1 vedúci':'2 vedúci'} · ${eur(v.price-(c?E.CONSTRUCTION_KITS[c.kit].price:0))}</option>`).join('')}</select><label class="f" for="crew-speciality">Zameranie čaty</label><select id="crew-speciality">${calOptions(Object.entries(E.CONSTRUCTION_SPECIALITIES),c?.speciality||'general','')}</select><p class="hint">Špecialisti majú o 18 % vyšší výkon vo svojich etapách, ostatné práce zvládnu bežným tempom.</p><label class="row" style="align-items:center;gap:8px;padding:8px 0"><input type="checkbox" id="crew-auto-machine" ${c?.autoEquipment?'checked':''}> Automaticky nasadiť voľný vlastný stroj a strojníka v meste stavby</label><p class="hint">Automatika nekupuje, neprenajíma ani nepresúva stroje. Vyberá úsporné riešenie a rešpektuje kalendár, servis a oprávnenia.</p><p class="hint">Kompaktná výbava vyžaduje majstra alebo stavbyvedúceho; ostatná výbava oboch. Vyberte požadovaný počet pracovníkov. Výbavu platíte len pri kúpe alebo rozšírení.</p>${roles.map(role=>`<h3>${esc(E.OFFICE[role].n)}</h3>${candidates.filter(p=>p.job===role).map(p=>`<label class="row" style="align-items:center;gap:8px;padding:5px 0"><input type="checkbox" class="crew-member" value="${p.id}" ${c?.members.includes(p.id)?'checked':''} ${p.busy||p.absent?'disabled':''}> ${esc(p.n)} · ${p.tempConstruction?'agentúra do '+E.fmtT(p.tempConstruction.until):eur(p.sal)+'/mes.'} ${p.busy||p.absent?'· nedostupný':''}</label>`).join('')||'<p class="hint">Nikto nie je k dispozícii. Použite nábor.</p>'}`).join('')}`,
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="crew-save">Uložiť čatu</button>',
    act(a){if(a==='crew-save'){const name=$('#crew-name').value,kit=$('#crew-kit').value,ids=[...document.querySelectorAll('.crew-member:checked')].map(e=>+e.value);const r=E.saveConstructionCrew(name,kit,ids,id,{speciality:$('#crew-speciality').value,autoEquipment:$('#crew-auto-machine').checked});if(r){MOD.err=r;$('#merr').textContent=r;}else{closeModal();saveGame();render();}}}});
}
function constructionAssignModal(pid,i){
  const p=E.P_(pid),ph=p?.phases[i];if(!ph)return;
  openModal({wide:true,title:'Nasadiť vlastnú čatu',sub:esc(p.n)+' · '+esc(E.constructionNeed(p,ph).n),
    body:()=>`<p class="hint">Čatu možno rezervovať vopred. Práce postupujú po pripravených úsekoch súbežne s výkopom, odvozom a dovozom materiálu. Vyberte voľnú, vybavenú čatu.</p>${E.constructionCrews().map(c=>{const err=E.constructionCheck(p,ph,c),q=E.constructionQuote(p,ph,c);return `<div class="row wrap sp" style="padding:10px 0;border-bottom:1px solid var(--line)"><div><b>${esc(c.name)}</b><span class="sub">${esc(E.CONSTRUCTION_SPECIALITIES[c.speciality||'general'])}</span><span class="sub">${err?esc(err):'Odhad zostávajúcich nákladov '+eur(q.total)+' · '+nf1.format(q.minutes/E.projectShiftMinutes(p))+' pracovných dní'}</span></div><button class="btn sm pri" data-a="crew-go" data-id="${c.id}" ${err?'disabled':''}>Nasadiť</button></div>`;}).join('')||'<div class="empty">Vytvorte čatu v záložke Stavebná divízia.</div>'}`,
    foot:()=>'<button class="btn" data-a="mclose">Zavrieť</button>',
    act(a,b){if(a==='crew-go')modalAct(()=>E.assignConstruction(pid,i,+b.dataset.id));}});
}
function constructionStagesModal(pid,i){
  const p=E.P_(pid),ph=p?.phases[i];if(!ph)return;
  openModal({wide:true,title:'Technologický plán',sub:esc(p.n),
    body:()=>`<div class="opts">${E.constructionStages(p,ph).map(stage=>`<div class="opt"><div class="grow"><div class="row sp"><b>${esc(stage.n)}</b>${badge(stage.qty-stage.done<1e-7?'Hotovo':stage.start<=ph.done+1e-7?'Aktuálna':'Neskôr',stage.qty-stage.done<1e-7?'ok':stage.start<=ph.done+1e-7?'pri':'')}</div>${bar(stage.done/stage.qty*100,stage.done>=stage.qty-1e-7?'ok':'')}<span class="sub">${nf1.format(stage.done)} / ${nf1.format(stage.qty)} modelových pracovných dní · ${esc(E.CONSTRUCTION_SPECIALITIES[stage.group])}</span><span class="sub">Vhodná technika: ${esc(stage.classes.map(k=>D.MCLS_N[k]||k).join(', '))}</span></div></div>`).join('')}</div><p class="hint">Etapy zachovávajú pôvodný rozsah, rozpočet a rozpracovanosť. Stavebný výkon nesmie prekročiť podiel pripravených úsekov. Čata používa balík výbavy alebo nasadený skutočný stroj.</p>`,
    foot:()=>'<button class="btn" data-a="mclose">Zavrieť</button>'});
}
function concreteModal(pid,i,sourceId=null){
  const p=E.P_(pid),ph=p?.phases[i],info=ph&&E.concreteInfo(p,ph);
  if(!info)return;
  const st={sid:sourceId??ph.concrete?.sid??E.concreteSources(p)[0]?.id,n:info.total,auto:!!ph.concrete?.auto,vid:null,did:null};
  const vehicles=()=>S().vehicles.filter(v=>!v.trl&&E.equipOf(v).eq.includes('mixer')&&(v.plantId==null||v.plantId===st.sid)).sort((a,b)=>Number(b.plantId===st.sid)-Number(a.plantId===st.sid));
  const drivers=()=>{const v=E.V(st.vid);if(v?.plantId!=null){const u=E.plantInfo(v.plantId)?.units.find(u=>u.id===v.id);return [E.P(u?.pid)].filter(Boolean);}return S().staff.filter(d=>['driver','operator'].includes(d.role)&&d.plantId==null);};
  const select=()=>{if(!vehicles().some(v=>v.id===st.vid)){const v=vehicles().find(v=>v.status==='plant')||vehicles().find(v=>v.status==='idle')||vehicles()[0];st.vid=v?.id;st.did=v?.drv;}if(!drivers().some(d=>d.id===st.did))st.did=drivers()[0]?.id;};
  select();
  const quote=()=>st.sid!==ph.concrete?.sid?{error:'Najprv uložte zmenu zdroja.'}:E.concreteDispatchQuote(p,ph,E.V(st.vid),E.P(st.did));
  openModal({wide:true,title:'Zásobovanie čerstvým betónom',sub:esc(p.n),
    body:()=>{select();const sites=E.concreteSources(p),source=sites.find(f=>f.id===st.sid),x=E.concreteInfo(p,ph),q=ph.concrete?quote():null;return `<label class="f">Betonáreň</label><select id="cb-source">${calOptions(sites.map(f=>[f.id,f.name+' · '+kmf(f.distance)+' · '+(f.own?'vlastná':eur(f.price)+'/t')]),st.sid)}</select><label class="f">Objem zostávajúcej betonáže (m³)</label><input id="cb-volume" type="number" min="1" max="5000" value="${esc(st.n)}" ${ph.concrete?'disabled':''}><label class="opt"><input id="cb-auto" type="checkbox" ${st.auto?'checked':''}> Automatické jazdy (dispečer na zmene)</label><button class="btn sm" data-a="cb-save">Uložiť plán</button> <button class="btn sm ghost" data-a="cb-contract">Rámcová zmluva</button>
    ${ph.concrete?`<div class="sum"><div><span>Uložené</span><b>${nf1.format(x.placed)} / ${nf1.format(x.total)} m³</b></div><div><span>Na ceste</span><b>${nf1.format(x.pending)} m³</b></div><div><span>Pripravené na stavbe</span><b>${nf1.format(x.dispatchable)} m³</b></div></div>${source?.own?`<div class="sum"><div><span>Voľná hotová zásoba</span><b>${nf1.format(source.readyStock/2.35)} m³ · ${nf1.format(source.readyStock)} t</b></div><div><span>Možné namiešať zo surovín</span><b>${nf1.format(source.rawStock/2.35)} m³</b></div></div>`:source?`<p class="hint">Voľná zásoba dodávateľa: ${nf1.format(source.stock/2.35)} m³</p>`:''}<label class="f">Autodomiešavač</label><select id="cb-vehicle">${calOptions(vehicles().map(v=>[v.id,v.plate+' · '+E.assetName(v)+' · '+E.statusText(v)+' · '+(v.city?cn(v.city):'na ceste')]),st.vid)}</select><label class="f">Vodič</label><select id="cb-driver">${calOptions(drivers().map(d=>[d.id,d.n]),st.did)}</select>${q.error?'<p class="warn">'+esc(q.error)+'</p>':`<p>Dodávka ${nf1.format(q.volume)} m³ · pripravuje sa zo zásoby ${nf1.format(q.stockVolume||0)} m³ · betón ${eur(q.price)} · doprava približne ${eur(q.freight)} · do ${E.fmtT(q.eta)}</p>`}<button class="btn pri" data-a="cb-go" ${q.error?'disabled':''}>Vypraviť dávku</button>${!x.placed&&!x.pending?' <button class="btn danger" data-a="cb-clear">Zrušiť detailný režim</button>':''}`:''}
    <p class="hint">Vlastná pripravená výrobná zásoba sa využije pred novou výrobou; už zaplatený materiál sa neúčtuje znova. Čata postupuje len podľa uloženého objemu; pri oneskorení nad herný limit môže dávka znehodnotiť. Automatika nenakupuje náhradné vozidlá.</p>`;},
    foot:()=>'<button class="btn" data-a="mclose">Späť</button>',
    change(t){if(t.id==='cb-source'){st.sid=+t.value;st.vid=null;st.did=null;select();}if(t.id==='cb-volume')st.n=t.value;if(t.id==='cb-auto')st.auto=t.checked;if(t.id==='cb-vehicle'){st.vid=+t.value;st.did=E.V(st.vid)?.drv||drivers()[0]?.id;select();}if(t.id==='cb-driver')st.did=+t.value;MOD.err='';drawModal();},
    act(a){if(a==='cb-save')modalAct(()=>E.setConcretePlan(pid,i,st.sid,$('#cb-volume').value,$('#cb-auto').checked));if(a==='cb-go')modalAct(()=>E.concreteDispatch(pid,i,st.vid,st.did));if(a==='cb-clear')modalAct(()=>E.clearConcretePlan(pid,i));if(a==='cb-contract')industryContractModal(p.city,st.sid,'readymix');}
  });
}
function constructionMachineModal(pid,i){
  const p=E.P_(pid),ph=p?.phases[i],stage=ph&&E.constructionStage(p,ph);if(!stage)return;
  const st={mid:null,op:null,method:null,did:null};const s=S();
  const machines=[...s.machines,...s.vehicles].filter(m=>E.constructionMachineFit(m,stage)&&!E.projectMachines(ph).some(u=>u.mid===m.id)&&(!ph.concrete||m.cat!=='tipper'));
  const options=m=>E.constructionTransportOptions(m,p.city);
  const transport=()=>{const m=E.constructionAsset(st.mid),opts=m?options(m):[],sel=opts.find(q=>q.method+(q.vid||'')===st.method);return sel?.method==='own'?{method:'own',vid:sel.vid,did:st.did}:{method:sel?.method||'external'};};
  const operators=m=>m.cat==='machine'?s.staff.filter(d=>E.machineOperator(d,m)):[...s.staff].filter(d=>d.role==='driver'||d.role==='operator').sort((a,b)=>Number(b.id===m.drv)-Number(a.id===m.drv));
  const carrierDrivers=v=>s.staff.filter(d=>d.id!==st.op&&!E.driverFit(d,v));
  const pick=m=>{st.mid=m.id;st.op=operators(m).find(d=>E.constructionOperator(d,m)&&!d.busy&&!d.absent)?.id||null;st.method=(options(m).find(q=>q.method==='external')||options(m)[0])?.method||'external';st.did=null;};
  const first=machines.find(m=>m.status==='idle'&&m.city&&!m.proj&&!m.siteId);if(first)pick(first);
  openModal({wide:true,title:'Stroj pre technologickú etapu',sub:esc(p.n)+' · '+esc(stage.n),
    body:()=>{
      const m=E.constructionAsset(st.mid),tr=transport(),err=m?E.constructionMachineCheck(p,ph,m,E.P(st.op),tr):'Vyberte vhodný stroj.';
      return `<div class="opts">${machines.map(x=>`<label class="opt"><input type="radio" name="crew-mid" value="${x.id}" ${x.id===st.mid?'checked':''}>${ic3(x)}<div class="grow"><div class="row sp"><b>${esc((x.plate?x.plate+' · ':'')+E.assetName(x))}</b>${badge(E.statusText(x),x.status==='idle'?'ok':'warn')}</div><span class="sub">${x.city?esc(cn(x.city))+' · '+kmf(E.km(x.city,p.city)):'Na trase'}${x.hire?' · prenajatý':''}</span></div></label>`).join('')||'<div class="empty">Nemáte vhodný stroj ani vozidlo. Čata môže pokračovať so základnou výbavou.</div>'}</div>${m?`<label class="f" for="crew-op">${m.cat==='machine'?'Strojník':'Vodič'}</label><select id="crew-op">${calOptions(operators(m).map(d=>[d.id,d.n+(d.busy?' · obsadený':d.absent?' · neprítomný':'')]),st.op)}</select><label class="f" for="crew-transport">Presun</label><select id="crew-transport">${options(m).map(q=>`<option value="${q.method+(q.vid||'')}" ${st.method===q.method+(q.vid||'')?'selected':''} ${q.issue?'disabled':''}>${esc(q.n+(q.method==='external'&&m.city!==p.city&&m.city?' · '+eur(E.externalPrice(m.city,p.city,E.model(m).w)):''))}</option>`).join('')}</select>${tr.method==='own'?`<label class="f" for="crew-driver">Vodič podvalníka</label><select id="crew-driver">${calOptions(carrierDrivers(E.V(tr.vid)).map(d=>[d.id,d.n]),st.did)}</select>`:''}`:''}${err?`<p class="hint warn">${esc(err)}</p>`:'<p class="hint">Stroj zvýši výkon čaty, spotrebuje palivo, opotrebúva sa a po ukončení etapy sa uvoľní.</p>'}<p><button class="btn sm" data-a="crew-hire">Prenájom vhodného stroja</button></p>`;
    },
    foot:()=>`<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="crew-machine-go" ${st.mid&&!E.constructionMachineCheck(p,ph,E.constructionAsset(st.mid),E.P(st.op),transport())?'':'disabled'}>Nasadiť stroj</button>`,
    change(t){if(t.name==='crew-mid')pick(E.constructionAsset(+t.value));if(t.id==='crew-op'){st.op=+t.value||null;if(st.did===st.op)st.did=null;}if(t.id==='crew-transport'){st.method=t.value;st.did=null;const tr=transport();if(tr.method==='own')st.did=carrierDrivers(E.V(tr.vid))[0]?.id||null;}if(t.id==='crew-driver')st.did=+t.value||null;MOD.err='';drawModal();},
    act(a){if(a==='crew-machine-go')modalAct(()=>E.assignConstructionMachine(pid,i,st.mid,st.op,transport()));if(a==='crew-hire')machineHireModal(null,p.city,stage.classes);}
  });
}
const voMethods={cash:'Hotovosť',bank:'Banková záruka · poplatok 1,5 %',line:'Záručný rámec · poplatok 1 %'};
const voOptions=(items,value)=>Object.entries(items).map(([k,n])=>`<option value="${esc(k)}" ${k===value?'selected':''}>${esc(n)}</option>`).join('');
const voCard=(title,body)=>`<section class="card"><div class="bd"><h3>${esc(title)}</h3>${body}</div></section>`;
function voRules(){
  const q={...E.voState().policy},labels={min:'Minimálna hodnota €',max:'Maximálna hodnota €',margin:'Minimálna marža po rezerve (%)',limit:'Limit stavieb vrátane ponúk',cash:'Ponechať na účte €'};
  openModal({title:'Pravidlá oddelenia VO',body:()=>`
    <label class="f">Režim<select id="vo-mode">${voOptions({off:'Vypnuté',review:'Pripraviť na schválenie',auto:'Automaticky podať a viazať peniaze'},q.mode)}</select></label>
    <label class="f">Štát<select id="vo-country">${voOptions({eu:'Všetky štáty',all:'SK a CZ',SK:'Slovensko',CZ:'Česko',PL:'Poľsko',AT:'Rakúsko',HU:'Maďarsko'},q.country)}</select></label>
    ${Object.entries(labels).map(([k,n])=>`<label class="f">${n}<input type="number" min="0" id="vo-${k}" value="${q[k]}"></label>`).join('')}
    <label class="f">Zábezpeka<select id="vo-security">${voOptions(voMethods,q.security)}</select></label>
    <label><input id="vo-own" type="checkbox" ${q.own?'checked':''}> Vyžadovať vhodný vlastný závod a uprednostniť ho</label>
    <p class="hint">Cena 90 % hodnoty, rezerva 10 %. Automatické podanie vyžaduje celý tím a môže viesť k záväznej zákazke. Kontrola každých 6 herných hodín.</p>`,
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="vo-save">Uložiť pravidlá</button>',
    act(a){if(a==='vo-save'){
      for(const k of Object.keys(labels))q[k]=$('#vo-'+k).valueAsNumber;
      for(const k of ['mode','country','security'])q[k]=$('#vo-'+k).value;
      q.own=$('#vo-own').checked;modalAct(()=>E.voSet(q));
    }}});
}
function vVO(){
  const v=E.voState(),s=S(),tab=tabs.vo;
  if(v.lastOpen==null||s.t-v.lastOpen>=60){E.voOpen();v.lastOpen=s.t;}
  const all=E.voList(),open=all.filter(p=>!p.myBid),sent=all.filter(p=>p.myBid);
  const projects=s.projects.filter(p=>p.src==='state'),sec=E.voSecurity(0);
  const groups={open,watch:open.filter(p=>v.watch[p.id]),draft:open.filter(p=>v.draft[p.id]),sent,
    won:projects.filter(p=>p.status==='active'),money:sent,refs:s.projects.filter(p=>p.status==='done'&&['client','state'].includes(p.src)),archive:s.tenderResults||[]};
  const nav=sectionTabs('vo',Object.entries({home:'Prehľad',open:'Otvorené',watch:'Sledované',draft:'Rozpracované',sent:'Podané',won:'Vyhrané',money:'Zábezpeky',refs:'Referencie',archive:'Archív',team:'Oddelenie'}).map(([k,n])=>[k,n,groups[k]?.length]),tab);
  const jump=(k,n)=>`<button class="btn sm" data-a="tab" data-g="vo" data-v="${k}">${n}</button>`;
  const cash=sent.reduce((n,x)=>n+x.deposit,0);
  let head='';
  if(tab==='team')return nav+voCard('Pravidlá a schvaľovanie',`<p>${{off:'Automatizácia vypnutá',review:'Ručné schvaľovanie',auto:'Automatické podávanie'}[v.policy.mode]} · ${Object.keys(v.staff).length}/5</p>
    <button class="btn pri" data-a="vo-rules">Nastaviť pravidlá</button><p class="hint">Mzdy sa platia vopred na 30 dní. Pri prepustení sa nevracajú.</p>`)+
    Object.entries(E.VO_ROLES).map(([id,[name,pay]])=>voCard(name,`<p>${{scout:'Sleduje vhodné súťaže',budget:'Pripravuje návrhy cien',prep:'Overuje kapacity pred automatickým podaním',legal:'Upozorňuje na termíny a sankcie',director:'Schvaľuje automatické podania podľa limitov'}[id]}</p><div class="row sp wrap">${eur(pay)} / 30 dní <button class="btn sm" data-a="vo-role" data-v="${id}">${v.staff[id]?'Prepustiť':'Prijať'}</button></div>`)).join('');
  if(tab==='home'){
    head=voCard('Verejné obstarávanie',`<div class="row wrap">${jump('open',open.length+' otvorených')}${jump('sent',sent.length+' podaných')}${jump('won',groups.won.length+' stavieb')}</div>
    <p>Viazaná hotovosť <b>${eur(cash)}</b> · z rámca ${eur(sec.held)}</p>
    <div class="row wrap">${jump('team','Oddelenie a automatizácia')}${jump('money','Záruky')}</div>`)+
    voCard('Ďalšie súťaže',`<div class="row wrap"><a class="btn sm" href="#autobusy" data-a="tab" data-g="autobusy" data-v="tenders">Autobusy</a>
    ${[['zimna','Zimná údržba'],['zmluvy','Rámcové zmluvy'],['vk','Doprava']].map(([k,n])=>`<a class="btn sm" href="#zakazky" data-a="tab" data-g="zakazky" data-v="${k}">${n}</a>`).join('')}</div>`)+
    '<h3>Najbližšie uzávierky</h3>';
  }
  if(tab==='money')head=voCard('Záručný rámec',`<p>Hotovosť ${eur(cash)} · čerpanie rámca ${eur(sec.held)} / ${eur(sec.limit)}</p>${sec.limit?bar(sec.held/sec.limit*100):'<button class="btn" data-a="vo-line">Zriadiť rámec 2 mil. € za 5 000 €</button>'}`);
  const f=filters.vo??={country:'eu',type:'all',sort:'time',page:0,fit:false};
  let list=(groups[tab]||open).slice();
  if(['open','watch','draft'].includes(tab)){
    const types={all:'Všetky druhy',road:'Diaľnice',civic:'Verejné stavby',rail:'Železnice',airport:'Letiská',other:'Ostatné'};
    const type=p=>p.airport?'airport':p.corridor||p.type==='dialnica'?'road':p.civic!=null?'civic':p.type.startsWith('rail')?'rail':'other';
    head+=voCard('Výber súťaží',`<div class="grid2">${Object.entries({country:{eu:'Všetky štáty',all:'SK a CZ',SK:'Slovensko',CZ:'Česko',PL:'Poľsko',AT:'Rakúsko',HU:'Maďarsko'},type:types,sort:{time:'Uzávierka',amount:'Najvyššia hodnota',near:'Najbližšie k sídlu'}}).map(([k,o])=>`<select aria-label="${{type:'Druh',sort:'Poradie',country:'Štát'}[k]}" data-vo-filter="${k}">${voOptions(o,f[k])}</select>`).join('')}<label><input type="checkbox" data-vo-filter="fit" ${f.fit?'checked':''}> Spĺňam podmienky</label></div>`);
    list=list.filter(p=>(f.country==='eu'||(f.country==='all'?['SK','CZ'].includes(E.countryOf(p.city)):E.countryOf(p.city)===f.country))&&(f.type==='all'||type(p)===f.type)&&(!f.fit||!E.voCheck(p)));
    list.sort((a,b)=>f.sort==='amount'?b.budget-a.budget:f.sort==='near'?E.km(s.company.hq,a.city)-E.km(s.company.hq,b.city):a.bidUntil-b.bidUntil);
  }else if(tab==='home')list=list.sort((a,b)=>a.bidUntil-b.bidUntil).slice(0,4);
  const pages=Math.ceil(list.length/15),page=Math.max(0,Math.min(pages-1,f.page));
  const controls=pages>1?`<div class="row sp"><button class="btn" data-a="vo-page" data-id="${page-1}" ${page?'':'disabled'}>‹</button>${page+1} / ${pages}<button class="btn" data-a="vo-page" data-id="${page+1}" ${page+1<pages?'':'disabled'}>›</button></div>`:'';
  return nav+head+controls+(list.slice(page*15,page*15+15).map(p=>{
    if(tab==='archive')return voCard(p.n,`<p>${p.won?'Výhra':'Prehra'} · ${eur(p.myBid)} · vrátené ${eur(p.refund||0)}</p>${tenderPoints(p.mine)}<p>${esc(p.rivalName||'Konkurencia')} · ${eur(p.best)}</p>${tenderPoints(p.rival)}`);
    if(tab==='refs'||tab==='won')return voCard(p.n,`<p>${esc(cn(p.city))} · ${eur(p.price)} · ${tab==='won'?'termín '+E.fmtT(p.deadline):p.deadline&&p.done>p.deadline?'Po termíne':'Načas'}</p>${p.team?'<p>Združenie · náš podiel '+Math.round(p.team.share*100)+' % · vyrovnanie '+eur(p.team.transfer||0)+'</p>'+p.team.members.map(m=>'<p class="hint">'+esc(m.name)+' · '+Math.round(m.share*100)+' % · '+esc(m.scope.map(k=>({dig:'výkop',haul:'odvoz',build:'výstavba',material:'materiál'})[k]).join(', '))+'</p>').join(''):''}${tab==='won'?'<a class="btn" href="#projekty" data-a="tab" data-g="projekty" data-v="aktivne">Realizácia</a>':''}`);
    const reason=E.voCheck(p),d=v.draft[p.id],q=p.security||E.voSecurity(p.myBid||d?.price||round100(p.budget*.9),d?.security,E.voTeam(p,d?.partners)?.share);
    return voCard(p.n,`<p class="hint">${E.countryOf(p.city)} · ${esc(cn(p.city))} · ${esc(p.client)} · ${esc(p.no)}</p>
      <div class="row wrap sp"><b>${eur(p.budget)}</b>${dni(p.days)}</div>
      ${busTimeBar({start:p.voStart,end:p.bidUntil},'Uzávierka')}
      <p>${p.myBid?'Podané':d?'Koncept':'Pri −10 %'} · ${eur(p.myBid||d?.price||round100(p.budget*.9))}</p>
      <p class="hint">${voMethods[q.method]} · ${eur(q.amount)} · poplatok ${eur(q.fee)}</p>
      ${d?.reason?badge(esc(d.reason),'warn'):''}${p.myBid?tenderPoints(p.bidScore):`<p>${badge(esc(reason||'Spĺňate kvalifikáciu'),reason?'warn':'ok')}</p><div class="row wrap"><button class="btn" data-a="vo-watch" data-id="${p.id}">${v.watch[p.id]?'★ Sledujem':'☆ Sledovať'}</button><button class="btn pri" data-a="p-bid" data-id="${p.id}">Detail a kalkulácia</button></div>`}`);
  }).join('')||'<div class="empty">Žiadne záznamy pre tento výber.</div>')+controls;
}

function tenderPoints(q){
  return q?'<span class="sub"><b>'+q.total+' / 100 b.</b><br>Cena '+q.cost+' · spoľahlivosť '+q.reliability+' · referencie '+q.references+(q.finance==null?' · poradie '+q.position:' · technika '+q.equipment+' · termíny '+q.deadlines+' · financie '+q.finance)+'</span>':'';
}
function tenderPreview(p,st){
  const team=E.voTeam(p,st.partners),profile=E.tenderProfile(p),q=E.tenderScore({...p,team},st.price,profile);
  const a=E.voAnalyse(p,st.price),sec=E.voSecurity(st.price,st.security,team?.share);
  const partners=E.subPartnerList().filter(f=>p.phases.some(ph=>f.k.includes(ph.k)));
  const plan=E.projectPlan(p,st.price,st);
  return `<div class="row wrap" style="gap:8px;margin-top:12px">${[5,10,15,20].map(d=>'<button class="btn sm" data-a="vo-'+d+'">−'+d+' % · '+eur(round100(p.budget*(1-d/100)))+'</button>').join('')}</div>
  <div class="bd"><b>Hodnotenie ponuky</b>${tenderPoints(q)}
  <p>${badge(q.total>=90?'Silná ponuka':q.total>=75?'Stredná konkurencieschopnosť':'Slabšia ponuka',q.total>=90?'ok':'warn')} ${esc(E.voCheck(p))}</p>
  <p class="hint">Poradie firmy ${profile.pos}. · z posledných 20 ukončených zákaziek načas ${profile.onTime}, rovnakého typu načas ${profile.similar}, po termíne ${profile.late}, zlyhania ${profile.failed}. Bez histórie začínate so 14 bodmi za referencie.</p>
  <label class="f">Forma zabezpečenia<select id="vo-sec">${voOptions(voMethods,st.security)}</select></label>
  <p>Zaistenie ${eur(sec.amount)} · hotovosť ${eur(sec.deposit)} · nevratný poplatok ${eur(sec.fee)} · uvoľnenie ${E.fmtT(p.bidUntil)}</p>
  <h3>Kapacity a termíny · ${esc(a.weather)}</h3>
  <p>Voľné sklápače · ${a.trucks} · s dostupným vodičom ${a.drivers}</p>
  ${a.rows.map(r=>`<p><b>${PROJECT_SCENARIOS[r.k]}</b> · ${r.days} dní · kapitál ${eur(r.capital)} · ${badge(!r.ready?'Chýba kapacita':r.days>p.days?'Riziko omeškania':a.recommended===r.k?'Odporúčané':'Možné',r.ready&&r.days<=p.days?'ok':'warn')}</p>`).join('')}
  <p class="hint">Orientačne pri postupných prácach a aktuálnom počasí. Kapitál pokrýva prvých 30 dní po odpočítaní preddavku.</p>
  ${a.plants.map(f=>`<p>${esc(f.name)} · ${kmf(f.distance)} · ${nf0.format(f.stock)} / ${nf0.format(f.need)} t · ${nf0.format(f.rate)} t/h</p>`).join('')}
  ${a.plants.length?'<label><input id="vo-prefer" type="checkbox" '+(st.prefer?'checked':'')+'> Pri výhre vybrať vlastný zdroj so zásobou</label>':''}
  <details><summary>Združenie · náš podiel ${team?Math.round(team.share*100)+' %':'nedostupný'}</summary>
  <p class="hint">Jeden partner 30 %, dvaja 30 a 15 %. Delíme zábezpeku a výsledok po odovzdaní alebo zrušení. Realizáciu riadite vy. Partner má jednu rezervovanú partiu, práce objednáte cez subdodávky. Partner pod 90 % predĺži mobilizáciu na dva dni.</p>
  ${partners.map(f=>`<p><label><input type="checkbox" data-partner="${f.id}" ${st.partners.includes(f.id)?'checked':''}> ${esc(f.name)} · ${f.rep} % · obsadené ${f.busy}/${f.cap}</label></p>`).join('')}</details>
  ${team&&plan?'<p>Podiel na výsledku po rezerve a poplatku · '+eur((st.price-plan.cost-plan.contingency)*team.share-sec.fee)+'</p>':''}
  ${plan&&st.price<plan.cost+plan.contingency?'<p class="bad">Cena nepokrýva plánované náklady a rezervu. Chýba '+eur(plan.cost+plan.contingency-st.price)+'.</p>':''}
  <p class="hint">Od zľavy 15 % má cena plný počet bodov. Pri rovnosti rozhodujú referencie, potom spoľahlivosť a cena. Hotovosť sa vráti aj pri prehre. Poplatok za záruku sa nevracia.</p></div>`;
}
function bidModal(id) {
  const x=E.voList().find(q=>q.id===id);if(!x)return toast('Súťaž skončila.');
  const st = { price: round100(x.budget * 0.90),scenario:"sub",margin:15,reserve:10,security:"cash",...E.voState().draft[id],paving:JSON.parse(JSON.stringify(E.voState().draft[id]?.paving||null)),partners:[...(E.voState().draft[id]?.partners||[])] };
  openModal({ wide: true, title: `Ponuka do súťaže ${esc(x.no)}`, sub: `${esc(x.n)} · ${cn(x.city)} · ${esc(x.client)}`,
    body: () => `<div class="sum"><div><span>Predpokladaná hodnota</span><b>${eur(x.budget)}</b></div><div><span>Odhad subdodávok</span><b>${eur(x.est)}</b></div><div><span>Lehota výstavby</span><b>${dni(x.days)}</b></div><div><span>Vyhodnotenie</span><b>${E.fmtT(x.bidUntil)}</b></div></div>
      ${pavingForm(x,st)}${projectCompareHTML(x,st.price,st)}<h3 style="margin:16px 0 8px">${x.corridor?'Prvá etapa · '+esc(x.corridor.stages[0].n):'Rozsah prác'}</h3>${x.corridor?'<p class="hint">Cena zahŕňa celý ťah. Výber scenára slúži na odhad. Pre každú fázu si vyberiete vlastnú techniku, čatu alebo partnera. Ďalšia etapa sa otvorí automaticky.</p>':''}<ul class="notes">${x.phases.map(ph => `<li>${esc(ph.n)} – ${unitTxt(ph, ph.qty)}</li>`).join('')}</ul>
      <div class="grid2" style="margin-top:16px"><div><label class="f" for="bidp">Vaša cena (€ bez DPH)</label><input id="bidp" type="number" min="${Math.round(x.budget * 0.6)}" max="${x.budget}" step="100" value="${st.price}"></div>
      <div><label class="f">Rozdiel oproti predpokladanej hodnote</label><p style="font-size:20px;font-weight:700;margin:4px 0" id="bidpct">−${Math.round((1 - st.price / x.budget) * 100)} %</p></div></div>
      ${tenderPreview(x,st)}`,
    foot: () => `<button class="btn" data-a="mclose">Zrušiť</button><button class="btn" data-a="vo-draft">Uložiť koncept</button><button class="btn pri" data-a="b-go">Podať ponuku</button>`,
    change(t) {
      if(pavingChange(x,st,t))return;
      if(t.id==='vo-sec'){st.security=t.value;drawModal();return;}
      if(t.id==='vo-prefer'){st.prefer=t.checked;return;}
      if(t.dataset.partner){const k=t.dataset.partner;if(t.checked&&st.partners.length>=2){t.checked=false;return;}st.partners=t.checked?[...st.partners,k]:st.partners.filter(i=>i!==k);drawModal();return;}
      if (t.id === 'bidp') { st.price = round100(+t.value || 0); drawModal(); } else projectPlanChange(t,st); },
    act(a) { if(a==='vo-draft'){modalAct(()=>{if(x.bidUntil<=S().t||x.myBid)return 'Súťaž už nie je otvorená.';E.voState().draft[id]={...st,auto:false};return '';});return;}
      if(['vo-5','vo-10','vo-15','vo-20'].includes(a)){st.price=round100(x.budget*(1-Number(a.slice(3))/100));MOD.err='';drawModal();return;} if (a === 'b-go') { const v = +($('#bidp').value || 0); modalAct(() => E.bid(id, v,st)); } }
  });
}
const round100 = v => Math.round(v / 100) * 100;
function rfqModal(id) {
  const q = (S().market.rfq || []).find(x => x.id === id); if (!q) return;
  if(q.dedicated)return logModal(q,'bid');
  const st = { price: q.myBid || Math.round(q.base * 0.95) };
  const fit = S().vehicles.filter(v => !E.orderFit(v, q)).length;
  openModal({ wide: true, title: `Výberové konanie – ${esc(q.client)}`, sub: `${esc(q.title)} · ${cn(q.from)} → ${cn(q.to)} · ${kmf(q.km)}`,
    body: () => `<div class="sum"><div><span>Linky</span><b>${q.lanes} × ${esc(D.CATS[q.cls] ? D.CATS[q.cls].s : q.cls)}</b><small class="mute" style="display:block">${esc(D.EQUIP[q.eq].split(' (')[0])}</small></div><div><span>Trvanie</span><b>${q.weeks} týždňov</b></div><div><span>Vhodné vozidlá</span><b class="${fit < q.lanes ? 'bad' : 'ok'}">${fit}</b></div><div><span>Uzávierka</span><b>${E.fmtT(q.deadline)}</b></div></div>
      <div class="grid2" style="margin-top:16px"><div><label class="f" for="rfqp">Vaša cena za jazdu (€)</label><input id="rfqp" type="number" min="${Math.round(q.base * 0.6)}" max="${Math.round(q.base * 1.6)}" step="5" value="${st.price}"></div>
      <div><label class="f">Hodnota zmluvy</label><p style="font-size:20px;font-weight:700;margin:4px 0">${eur(st.price * 5 * q.weeks * q.lanes)}</p><span class="hint">${Math.round(st.price / q.km * 100) / 100} €/km · ${st.price < q.base ? '−' : '+'}${Math.abs(Math.round((st.price / q.base - 1) * 100))} % oproti trhu</span></div></div>
      <p class="hint" style="margin-top:10px">Konkurencia ponúka zvyčajne 84 až 106 % odhadu trhu. Vyššia spoľahlivosť vašej firmy (teraz ${Math.round(S().rep)} %) vám dovolí byť o niečo drahší. Nevypravené jazdy znamenajú pokuty.</p>`,
    foot: () => `<button class="btn" data-a="mclose">Zrušiť</button><button class="btn pri" data-a="rq-go">${q.myBid ? 'Zmeniť ponuku' : 'Podať ponuku'}</button>`,
    change(t) { if (t.id === 'rfqp') { st.price = +t.value || 0; drawModal(); } },
    act(a) { if (a === 'rq-go') { const v = +($('#rfqp').value || 0); modalAct(() => E.rfqBid(id, v)); } }
  });
}
function whCard() {
  const s = S(), wh = s.company.wh;
  if (wh) return `<section class="card"><div class="hd"><h2>Sklad a zberná služba – ${cn(wh.city)}</h2>${badge('V prevádzke', 'ok')}</div><div class="bd"><div class="kpis" style="margin:0"><div class="kpi"><span>Na sklade</span><b>${String(wh.stock).replace('.', ',')} t</b><small>linka sa vypraví pri 10 t</small></div><div class="kpi"><span>Zvezené spolu</span><b>${nf0.format(wh.inT)} t</b></div><div class="kpi"><span>Rozvezené linkou</span><b>${nf0.format(wh.outT)} t</b></div></div>
   <p class="hint" style="margin-top:10px">Každý pracovný deň ráno sa na burze objavia zberné zásielky z okolia (do 75 km) pre dodávky a 7,5 t. Keď sa nazbiera 10 t, pripraví sa linková preprava pre ťahač alebo 12 t. Skladné od zákazníkov ${eur(D.WAREHOUSE.income)} mesačne, prevádzka ${eur(D.WAREHOUSE.monthly)}.</p></div></section>`;
  const bases = [s.company.hq, ...(s.company.depots || []), ...(s.company.branches || []).map(b => b.city)];
  return `<section class="card"><div class="hd"><h2>Sklad a zberná služba</h2></div><div class="bd">${lockNote('sklad')}<p style="margin:0 0 10px">Vlastné prekladisko: dodávky zvážajú kusové zásielky z okolia, kamión ich potom vezie linkou do veľkého mesta. Stabilná práca pre malé vozidlá a skladné od zákazníkov.</p>
   <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center"><select id="whc" style="width:auto">${bases.map(c => `<option value="${c}">${cn(c)}</option>`).join('')}</select><button class="btn pri" data-a="wh-build">Postaviť sklad (${eur(D.WAREHOUSE.price)})</button></div></div></section>`;
}
// ---- Areál firmy ----
function campusCity(){const cities=E.industryCampuses();return cities.includes(filters.campusCity)?filters.campusCity:S().company.hq;}
function campusLevels(city){
  const s=S(),hq=city===s.company.hq,branch=s.company.branches.find(b=>b.city===city),lv={};
  if(hq){for(const k of Object.keys(E.CAMPUS))lv[k]=E.cLv(k);}
  else Object.assign(lv,E.branchCampusInfo(city).lv);
  return lv;
}
function campusFuel(city){const s=S(),b=s.company.branches.find(b=>b.city===city);return city===s.company.hq||E.branchCampusFuel(city)||(s.company.depots||[]).includes(city)||!!(b&&E.BRANCH_TYPES[b.type].fuel);}
function campusState() {
  const s=S(),city=campusCity(),lv=campusLevels(city),hq=city===s.company.hq,c=E.campus();
  const build=(hq?c.build:E.branchCampusInfo(city).build).map(b=>({k:b.k,to:b.to,prog:(s.t-b.start)/Math.max(1,b.end-b.start),own:b.own&&!b.own.done?[E.MA(b.own.mid),E.V(b.own.vid)].filter(Boolean).map(x=>spec3(x)):null}));
  const parked=[...s.vehicles.filter(v=>v.status==='idle'&&v.city===city).sort((a,b)=>(a.cat==='car')-(b.cat==='car')),...s.machines.filter(m=>m.status==='idle'&&m.city===city)];
  const info=E.industryInfo(city),plants=info.facilities.map(f=>({type:f.type,id:f.id,working:f.type==='terminal'?f.handlingUntil>s.t:f.status==='V prevádzke'&&f.lastRun!=null&&s.t-f.lastRun<=60,progress:f.readyAt>s.t?(s.t-f.buildStart)/Math.max(1,f.readyAt-f.buildStart):1,fill:f.total/Math.max(1,f.capacity),stock:f.stock,output:f.products[0]?.key,equipment:f.equipment,trains:f.type==='terminal'?(s.railway?.locos||[]).filter(l=>l.city===city&&!l.job).slice(0,2).map(l=>railSpec(l)):[]}));
  const inbound=info.facilities.flatMap(f=>f.incoming.filter(o=>!o.chain&&(!o.vid||o.near)).map((o,i)=>({id:'in'+(o.deliveryId||f.id+':'+i),type:f.type,spec:o.vid?spec3(E.V(o.vid)):null,unloading:o.unloading,unloadProgress:o.unloadProgress,progress:o.unloading?1:o.vid?.95:1-(o.eta-s.t)/Math.max(1,o.eta-(o.start??o.eta-90))}))).concat(info.outgoing.map(o=>({id:'out'+o.id,type:o.type,spec:spec3(E.V(o.vid)),loading:true,loadProgress:o.progress,progress:1}))).slice(0,4);
  const busFacilities=(s.passenger?.facilities||[]).filter(f=>f.city===city).map(f=>({type:f.type,id:f.id,progress:Math.min(1,(s.t-f.start)/Math.max(1,f.readyAt-f.start))}));
  const buses=(s.passenger?.fleet||[]).filter(b=>b.city===city).slice(0,10).map(b=>{const trip=s.passenger.lines.find(l=>l.bus===b.id)?.trip;let mode='parked',progress=0;
    if(trip){const a=s.t-trip.depart,z=trip.arrive-s.t;if(a<6){mode='departing';progress=a/6;}else if(z<=6){mode='arriving';progress=1-z/6;}else mode='away';}
    return {id:b.id,spec:busSpec(b),mode,progress,service:b.serviceUntil!=null};});
  return Object.assign(s3dBase(city),{city,lv,build,plants,yard:E.yardInfo(city),basePark:E.CAMPUS.park.lv[lv.park].cap,inbound,busFacilities,buses,toolDepot:E.constructionDepot(city),regionalDepot:E.regionalDepot(city),fuelHere:campusFuel(city),parked:parked.slice(0,32).map(x=>spec3(x)).filter(Boolean),whHere:!hq||!s.company.wh||s.company.wh.city===city,name:s.company.name});
}
function industryRuleSummary(id,key){
  const r=E.industryRules(id).find(x=>x.key===key);if(!r)return '';
  return `<small>Auto: ${esc(r.status||'Čaká na kontrolu')}${r.last?' · posledný odber '+tf(r.last.qty)+' ('+E.fmtT(r.last.t)+')':''}</small>`;
}
function plantPackagePanel(id){
  const q=E.plantPackageQuote(id,'all');
  if(!q.items)return '';
  if(!q.items.length)return '<p class="sub">Všetky druhy techniky sú pridelené.</p>';
  const button=(scope,label)=>{
    const x=scope==='all'?q:E.plantPackageQuote(id,scope);
    if(!x.items?.length)return '';
    const short=x.total>S().money;
    return `<div style="margin-top:10px"><button class="btn sm ${scope==='machines'?'pri':''}" data-a="plant-buy-kit" data-id="${id}" data-v="${scope}" data-token="${x.token}" ${x.error||short?'disabled':''}>${label} · ${eur(x.total)}</button>
    <span class="sub">${x.error?esc(x.error):[x.fee?'V cene nábor '+eur(x.fee)+' · nové mzdy '+eur(x.salary)+'/mes.':'Bez nového náboru',short?'Chýba '+eur(x.total-S().money):''].filter(Boolean).join(' · ')}</span></div>`;
  };
  const line=D.FACILITY_TYPES[E.materialSite(id).type].recipe&&!E.materialSite(id).operatorId;
  return `<div style="margin:12px 0;padding:12px;border:1px solid currentColor;border-radius:12px">
  <b>Doplniť techniku závodu</b>
  ${q.items.map(x=>`<div class="row sp wrap" style="margin-top:8px"><span>${esc(x.name)}</span><b>${eur(x.price)}</b></div><span class="sub">${x.pid?esc(E.P(x.pid).n):'Nábor · '+(x.lic==='STROJ'?'strojník':'vodič '+x.lic)}</span>`).join('')}
  <p class="hint">Nákup za hotovosť s okamžitým pridelením. Ak chýba voľný pracovník, nákup zahŕňa jeho prijatie.${line?' Obsluhu výrobnej linky priraďte zvlášť.':''}</p>
  ${button('machines','Kúpiť stroje')}${button('transport','Kúpiť dopravu')}
  ${q.items.some(x=>x.lic==='STROJ')&&q.items.some(x=>x.lic!=='STROJ')?button('all','Kúpiť všetko'):''}</div>`;
}
function plantSummary(id){
  const q=E.plantInfo(id);if(!q)return '';
  return `<div class="plant-summary"><div class="row sp wrap"><b>Technika závodu · ${q.units.length}</b>${badge(q.mode==='own'?'Vlastná':'Externá výpomoc',q.missing.length?'warn':'pri')}</div>
  ${q.base>0?`<div class="row sp"><span>Kapacita techniky</span><b>${tf(q.rate)} / ${tf(q.base)}/h</b></div>${bar(q.rate/q.base*100,q.missing.length?'warn':'pri')}${q.missing.length?`<p class="warn sub">Chýba: ${esc(q.missing.join(', '))}</p>`:''}`:''}
  ${plantPackagePanel(id)}<div class="row wrap"><button class="btn sm pri" data-a="plant-fleet" data-id="${id}">Priradiť techniku</button>${q.mix?`<button class="btn sm" data-a="quarry-config" data-id="${id}">Frakcie a kapacita</button>${quarrySalesButton(id)}`:''}</div></div>`;
}
function plantFleetModal(id){
  const f=E.materialSite(id);if(!f?.own)return;
  const st={role:E.plantInfo(id).roles[0]?.key,pair:''};
  const save=r=>{MOD.err=r||'';if(!r){saveGame();render();}drawModal();};
  openModal({wide:true,title:'Technika výrobného závodu',sub:esc(f.name),
    body:()=>{
      const q=E.plantInfo(id),options=E.plantOptions(id,st.role);if(!options.some(x=>x.id+':'+x.pid===st.pair))st.pair=options[0]?options[0].id+':'+options[0].pid:'';
      return `<div class="plant-modal"><div class="cmd-metrics"><span><small>Výkon technológie</small><b>${tf(q.base)}/h</b></span><span><small>Výkon s technikou</small><b>${tf(q.rate)}/h</b></span><span><small>Výrobný náklad*</small><b>${eur2(q.cost)}/t</b></span></div>
      <label class="f">Režim mobilnej mechanizácie</label><select id="plant-mode"><option value="own" ${q.mode==='own'?'selected':''}>Vlastná technika – bez náhrady</option><option value="external" ${q.mode==='external'?'selected':''}>Platená externá výpomoc pri chýbajúcej kapacite</option></select>
      ${q.stages.map(x=>`<div class="plant-unit"><div><b>${esc(q.roles.find(r=>r.key===x.key).n)}</b><small>${x.external?'Externý dodávateľ':x.cap>0?'Vlastná mechanizácia':'CHÝBA TECHNIKA'} · ${tf(x.cap)}/h</small></div>${badge(x.cap>0?'Pripravené':'Odstávka',x.cap>0?'ok':'warn')}</div>`).join('')}
      ${plantPackagePanel(id)}<h3>Pridelené vozidlá a stroje (${q.units.length})</h3>${q.units.map(u=>`<div class="plant-unit"><div><b>${esc(u.name)}</b><small>${esc(q.roles.find(r=>r.key===u.role)?.n||u.role)} · ${esc(u.person)}</small><small>${esc(u.state)}${u.city?' · '+esc(cn(u.city)):''}${u.kind==='machine'?' · '+tf(u.capacity)+'/h':''}</small></div><button class="btn sm" data-a="plant-release" data-id="${u.id}" ${u.state==='Na trase'?'disabled':''}>Uvoľniť</button></div>`).join('')||'<p class="hint">Zatiaľ bez pridelenej techniky.</p>'}
      <h3>Prideliť techniku</h3><label class="f">Úloha</label><select id="plant-role">${q.roles.map(r=>`<option value="${r.key}" ${r.key===st.role?'selected':''}>${esc(r.n)}${r.required?' · potrebné na výrobu':''}</option>`).join('')}</select>
      <label class="f">Technika a pracovník</label><select id="plant-pair">${options.map(x=>`<option value="${x.id}:${x.pid}" ${st.pair===x.id+':'+x.pid?'selected':''}>${esc(x.name+' · '+x.person)}</option>`).join('')||'<option value="">Žiadna voľná súprava v meste</option>'}</select><button class="btn pri" data-a="plant-add" ${st.pair?'':'disabled'}>Prideliť závodu</button>
      <p class="hint">Pridelená jednotka je vyhradená pre tento závod. Vlastné stroje spotrebúvajú palivo a získavajú motohodiny; servis a STK ich dočasne odstavia bez zrušenia pridelenia. Náklad na tonu zahŕňa výrobu, palivo a prípadnú externú výpomoc, nie mzdy a odpisy. Vozidlá využijete pri zásobovaní, predaji s dopravou a dovoze vlastného materiálu na stavbu.</p></div>`;
    },
    foot:()=>'<button class="btn pri" data-a="mclose">Hotovo</button>',
    change(t){if(t.id==='plant-mode')return save(E.plantMode(id,t.value));if(t.id==='plant-role'){st.role=t.value;st.pair='';}if(t.id==='plant-pair')st.pair=t.value;MOD.err='';drawModal();},
    act(a,b){if(a==='plant-buy-kit')return save(E.buyPlantPackage(id,b.dataset.v,b.dataset.token));if(a==='plant-release')save(E.plantRelease(id,+b.dataset.id));if(a==='plant-add'){const [aid,pid]=st.pair.split(':').map(Number);save(E.plantAssign(id,st.role,aid,pid));}}
  });
}
function plantProjectModal(id,key){
  const f=E.materialSite(id),options=()=>E.plantProjectOptions(id,key),first=options()[0];if(!first)return toast('Žiadna voľná kompatibilná fáza na stavbe.','warn');
  const st={target:first.pid+':'+first.i};
  openModal({wide:true,title:'Zásobiť vlastnú stavbu',sub:esc(f.name)+' · '+esc(D.MATERIAL_PRODUCTS[key].n),
    body:()=>{const rows=options(),x=rows.find(x=>x.pid+':'+x.i===st.target);return `<label class="f">Stavba a materiálová fáza</label><select id="plant-project-target">${rows.map(r=>`<option value="${r.pid}:${r.i}" ${st.target===r.pid+':'+r.i?'selected':''}>${esc(r.name+' · '+cn(r.city)+' · '+r.phase)}</option>`).join('')}</select>${x?`<div class="cmd-metrics"><span><small>Voľný materiál</small><b>${tf(x.stock)}</b></span><span><small>Na jednu jazdu</small><b>${tf(x.w)}</b></span><span><small>Zostáva</small><b>${x.remaining} jázd</b></span></div>`:''}<p class="hint">Zmeníte zdroj tejto materiálovej fázy na vlastný závod. Cena materiálu sa neúčtuje druhýkrát. Ak už je dostupná jazda, môžete ihneď vybrať aj vozidlo závodu.</p>`;},
    foot:()=>'<button class="btn pri" data-a="plant-project-go">Vybrať a otvoriť dovoz</button>',
    change(t){if(t.id==='plant-project-target'){st.target=t.value;drawModal();}},
    act(a){if(a==='plant-project-go'){const [pid,i]=st.target.split(':').map(Number),err=E.setProjectSupplier(pid,i,id,key,{allowActive:true});if(err){MOD.err=err;drawModal();return;}closeModal();saveGame();render();if(E.phaseAvailable(E.P_(pid),E.P_(pid).phases[i]))phaseModal(pid,i);else toast('Vlastný zdroj bol nastavený.','ok');}}
  });
}
function quarrySalesButton(id){
  const q=E.quarrySales(id);
  if(!q)return '';
  return '<button class="btn sm '+(q.enabled?'pri':'')+'" data-a="quarry-sales" data-id="'+id+'">Automatický predaj · '+(q.enabled?'zapnutý':'vypnutý')+'</button>';
}
function quarrySalesModal(id){
  const f=E.materialSite(id),q=E.quarrySales(id);if(!q)return;
  const draft=q.rows.map(r=>({...r}));
  let enabled=q.enabled;
  const field=(k,name,label,value,max)=>`<label class="f" style="min-width:0">${label}<input type="number" inputmode="numeric" min="0" max="${max}" step="1" style="width:100%;min-width:0" id="qs-${name}-${k}" value="${esc(value)}"></label>`;
  openModal({wide:true,title:'Automatický predaj',sub:esc(f.name),body:()=>`
    <label class="check"><input type="checkbox" id="qs-on" ${enabled?'checked':''}> Predávať priamo v kameňolome</label>
    <p class="hint">Zákazník si odvezie materiál za cenu priameho odberu. Predaj prebieha každú celú hodinu od 06:00 do 17:00 počas otvorenia lomu, aj pri zastavenej výrobe. Denný cieľ 0 vypne frakciu. Rezerva zostáva voľná navyše k rezerváciám.</p>
    <div class="plant-kpis"><div><span>Automaticky dnes</span><b>${tf(q.rows.reduce((a,r)=>a+r.sold,0))}</b></div><div><span>Tržby dnes</span><b>${eur(q.revenue)}</b></div><div><span>Voľný limit</span><b>${tf(q.remaining)}</b></div></div>
    <p class="hint">Všetky predaje spolu najviac ${tf(E.DAILY_SALE_LIMIT)} denne. Ak dostupné množstvo presiahne zvyšok limitu, rozdelí sa pomerne.</p>
    <div class="plant-stock-list">${draft.map(r=>`<article style="padding:10px 0;border-top:1px solid var(--line)"><b>${esc(D.MATERIAL_PRODUCTS[r.key].n)}</b><div class="sub">Voľné ${tf(r.available)} · automaticky predané ${tf(r.sold)}</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">${field(r.key,'target','Cieľ (t/deň)',r.target,E.DAILY_SALE_LIMIT)}${field(r.key,'reserve','Rezerva (t)',r.reserve,1000000)}</div></article>`).join('')}</div>`,
    foot:()=>'<button class="btn" data-a="mclose">Zrušiť</button><button class="btn pri" data-a="qs-save">Uložiť</button>',
    act(a){
      if(a!=='qs-save')return;
      enabled=$('#qs-on').checked;
      const targets={},reserves={};
      for(const r of draft){
        r.target=$('#qs-target-'+r.key).value;r.reserve=$('#qs-reserve-'+r.key).value;
        targets[r.key]=r.target===''?NaN:Number(r.target);
        reserves[r.key]=r.reserve===''?NaN:Number(r.reserve);
      }
      modalAct(()=>E.quarrySalesSet(id,enabled,targets,reserves));
    }
  });
}
function quarryConfigModal(id){
  const f=E.materialSite(id),q=E.plantInfo(id);if(!q?.mix)return;
  const st={mix:{...q.mix}};
  openModal({wide:true,title:'Drvenie a triedenie',sub:esc(f.name),body:()=>{const q=E.plantInfo(id),sum=Object.values(st.mix).reduce((n,x)=>n+x,0);return `<div class="plant-modal"><div class="cmd-metrics"><span><small>Úroveň linky</small><b>${q.level}/3</b></span><span><small>Maximálny výkon</small><b>${tf(q.base)}/h</b></span><span><small>Sklad</small><b>${tf(E.siteInfo(f).capacity)}</b></span></div>
  <h3>Výrobný mix (hmotnostné %)</h3><div class="plant-fracs">${E.QUARRY_GRADES.map(k=>`<label class="plant-frac"><span><b>${esc(D.MATERIAL_PRODUCTS[k].n)}</b><small>${tf(q.rate*st.mix[k]/100)}/h · zásoba ${tf(E.siteInfo(f).products.find(p=>p.key===k)?.stock||0)}</small></span><input type="number" min="0" max="100" step="1" id="quarry-${k}" data-frac="${k}" value="${st.mix[k]}"></label>`).join('')}</div>
  <div class="row sp"><b>Súčet</b><b class="${sum===100?'ok':'bad'}">${sum} %</b></div><button class="btn pri" data-a="quarry-save" ${sum===100?'':'disabled'}>Uložiť mix</button>
  ${q.upgrade?`<h3>Rozšírenie drviacej linky</h3><p class="sub">+60 t/h a +8 000 t skladovej kapacity. Vyšší výkon vyžaduje dostatočnú ťažobnú a nakladaciu techniku.</p><button class="btn" data-a="quarry-upgrade">Rozšíriť za ${eur(q.upgrade)}</button>`:'<p class="ok">Maximálna úroveň linky.</p>'}</div>`;},
  foot:()=>'<button class="btn" data-a="mclose">Zavrieť</button>',
  change(t){if(t.dataset.frac){st.mix[t.dataset.frac]=Math.max(0,Math.min(100,Math.trunc(Number(t.value)||0)));MOD.err='';drawModal();}},
  act(a){if(a==='quarry-save'||a==='quarry-upgrade'){const r=a==='quarry-save'?E.quarryMix(id,st.mix):E.quarryUpgrade(id);MOD.err=r||'';if(!r){saveGame();render();}drawModal();}}
  });
}
function industryPanel(city){
  const info=E.industryInfo(city),active=info.contracts.filter(c=>c.until>S().t&&c.remaining>0),rows=info.facilities.filter(f=>f.type!=='terminal');
  return `<section class="card industry-summary"><div class="hd"><div><h2>Výrobný areál · ${cn(city)}</h2><span class="sub">${rows.length} prevádzok · ${active.length} zmlúv</span></div><button class="btn pri" data-a="plant-campus" data-v="${city}">Spravovať výrobu</button></div><div class="bd"><div class="plant-overview-list">${rows.map(f=>plantCompactCard(f)).join('')||'<p class="sub">V areáli zatiaľ nie je výrobný závod.</p>'}</div><div class="row wrap"><button class="btn sm" data-a="ind-build">Nová prevádzka</button><button class="btn sm" data-a="ind-contract">Vyjednať cenu</button></div></div></section>`;
}
function plantCompactCard(f){
  const q=E.plantInfo(f.id),ready=!(f.readyAt>S().t),storage=E.storageFacility(f);
  return `<button type="button" class="plant-compact" data-a="plant-open" data-id="${f.id}"><span class="plant-label"><b>${esc(D.FACILITY_TYPES[f.type].n)}</b><small>${esc(cn(f.city))} · ${esc(f.status)}</small></span><span class="plant-compact-stock"><b>${tf(f.total)}</b><small>z ${tf(f.capacity)}</small></span>${bar(f.capacity?f.total/f.capacity*100:0,f.total>=f.capacity*.9?'warn':'pri')}<span class="plant-compact-meta">${ready?(storage?'Sklad':q?.base>0?tf(q.rate)+'/h · '+(q.units.length)+' jednotiek':'Prevádzka'):'Dokončenie '+E.fmtT(f.readyAt)}</span><span aria-hidden="true" class="plant-arrow">›</span></button>`;
}
const plantTabs=[['overview','Prevádzka'],['inputs','Suroviny'],['stock','Zásoby'],['fleet','Technika'],['logistics','Expedícia']];
function plantOwnRows(city='all'){
  const cities=[...new Set((S().materials?.owned||[]).map(f=>f.city))];
  return cities.filter(c=>city==='all'||c===city).flatMap(c=>E.industryInfo(c).facilities).sort((a,b)=>a.city.localeCompare(b.city)||a.type.localeCompare(b.type));
}
function plantCity(){const c=filters.plantCity||'all';return c==='all'||E.industryCampuses().includes(c)||(S().materials?.owned||[]).some(f=>f.city===c)?c:'all';}
function plantSelected(){const f=E.materialSite(filters.plantId);return f?.own?E.industryInfo(f.city).facilities.find(x=>x.id===f.id):null;}
function vProduction(){
  const f=plantSelected();if(f)return plantDetail(f);
  const c=plantCity(),rows=plantOwnRows(c);
  const cityList=[...new Set([...E.industryCampuses(),...(S().materials?.owned||[]).map(f=>f.city)])].filter(c=>!E.isForeign(c));
  const history=E.plantDemandHistory(),jobs=S().jobs.filter(j=>j.order?.industry),demand=()=>rows.flatMap(f=>f.products.flatMap(p=>E.plantRivalOffers(f.id,p.key).filter(o=>o.remaining>=1).map(o=>({...o,fid:f.id,facility:f.name,available:p.available}))));
  const tab=tabs.vyroba||'plants';
  return `<div class="vh"><div><h1>Výrobné závody</h1><p>Vlastné prevádzky a zásobovanie</p></div><button class="btn pri" data-a="plant-build">Nový závod</button></div>
    <div class="plant-kpis"><div><span>Prevádzky</span><b>${rows.length}</b></div><div><span>Na ceste</span><b>${jobs.length}</b></div><div><span>Zásoby</span><b>${tf(rows.reduce((n,f)=>n+f.total,0))}</b></div></div>
    ${sectionTabs('vyroba',[['plants','Závody'],['delivery','Expedície',jobs.length||''],['demand','Dopyt stavieb a závodov'],['contracts','Zmluvy']],tab)}
    ${tab==='delivery'?plantShipmentList(jobs,history):tab==='contracts'?plantContracts(c,cityList):tab==='demand'?plantRivalList(demand()):`<label class="f" for="plant-city">Lokalita</label><select id="plant-city">${calOptions([['all','Všetky areály'],...cityList.map(c=>[c,cn(c)])],c,'')}</select><div class="plant-overview-list">${rows.map(plantCompactCard).join('')||'<div class="empty">Nemáte žiadne výrobné závody v tomto výbere.</div>'}</div>`}
  `;
}
function plantRivalList(rows){
  return `<section class="card"><div class="hd"><h2>Odbery pre stavby a závody</h2></div><div class="bd plant-ships">${rows.map(o=>`<article class="plant-ship"><b>${esc(o.customer)}</b><span>${cn(o.city)} · ${esc(D.MATERIAL_PRODUCTS[o.key].n)} · ${tf(o.remaining)} dopyt</span><small>${esc(o.facility)} · ${tf(o.available)} voľné · ${Math.round(o.distance)} km · do ${E.fmtT(o.until)}</small><div class="row wrap"><span>${eur2(o.pickupUnit)}/t odber · ${eur2(o.unit)}/t s dopravou</span><button class="btn pri sm" data-a="plant-market" data-id="${o.fid}" data-v="${o.key}" data-offer="${esc(o.id)}" ${o.available<1?'disabled':''}>Ponúknuť materiál</button></div></article>`).join('')||'<p class="sub">Momentálne nie sú v dosahu vašich prevádzok žiadne aktívne stavby ani závody s dopytom po vašich výrobkoch.</p>'}</div></section>`;
}
function plantContracts(city,cities){
  const c=city==='all'?S().company.hq:city;
  return `<section class="card"><div class="hd"><h2>Dodávateľské zmluvy</h2><button class="btn sm pri" data-a="plant-contract" data-v="${c}">Vyjednať cenu</button></div><div class="bd"><label class="f">Areál</label><select id="plant-city">${calOptions([['all','Všetky areály'],...cities.map(c=>[c,cn(c)])],city,'')}</select>${cities.filter(c=>city==='all'||c===city).flatMap(c=>E.industryContracts(c).filter(x=>x.until>S().t&&x.remaining>0).map(x=>`<div class="industry-contract"><div><b>${esc(E.materialSite(x.sid)?.name||'Dodávateľ')}</b><span class="sub">${cn(c)} · ${esc(D.MATERIAL_PRODUCTS[x.key].n)} · ${tf(x.remaining)}</span></div><b>${eur(x.price)}/t</b><button class="btn sm danger" data-a="ind-cancel" data-id="${x.id}">Ukončiť</button></div>`)).join('')||'<p class="sub">Bez aktívnej zmluvy.</p>'}</div></section>`;
}
function plantShipmentList(jobs,history=[]){
  return `<section class="card"><div class="hd"><h2>Prebiehajúce jazdy</h2><a href="#dispecing" class="btn sm">Dispečing</a></div><div class="bd"><div class="plant-ships">${jobs.map(j=>{const o=j.order;return `<div class="plant-ship"><b>${esc(D.MATERIAL_PRODUCTS[o.grade]?.n||o.title)} · ${tf(o.w)}</b><span>${esc(E.V(j.vid)?.plate||'')} · ${esc(o.client)} · ${cn(o.to)}</span>${bar(E.jobProgress(j)*100)}<small>${esc(E.jobLabel(j))} · ${E.fmtT(E.jobEta(j))}</small></div>`;}).join('')||'<p class="sub">Žiadne aktívne expedície.</p>'}</div></div></section>
  ${history.length?`<section class="card"><div class="hd"><h2>Zákaznícke odbery</h2></div><div class="bd plant-ships">${history.map(x=>`<div class="plant-ship"><b>${esc(x.customer)} · ${esc(D.MATERIAL_PRODUCTS[x.key].n)}</b><span>Dodané ${tf(x.delivered)} z ${tf(x.sent)} vypravených · dopyt ${tf(x.total)}</span>${bar(x.sent?x.delivered/x.sent*100:0)}<small>Uhradené ${eur(x.revenue)}</small></div>`).join('')}</div></section>`:''}`;
}
function plantDetail(f){
  const ready=!(f.readyAt>S().t),storage=E.storageFacility(f),tab=tabs.plantDetail||'overview',q=E.plantInfo(f.id),recipe=f.recipe;
  const rawRows=()=>recipe?Object.entries(recipe).map(([k,r])=>`<article class="plant-stock-row"><div><b>${esc(D.MATERIAL_PRODUCTS[k].n)}</b><small>${tf(f.stock[k]||0)} · ${Math.round(r*100)} % receptúry</small></div><div class="plant-row-actions"><button class="btn sm pri" data-a="ind-order" data-id="${f.id}" data-v="${k}" ${ready?'':'disabled'}>Objednať</button><button class="btn sm" data-a="ind-rule" data-id="${f.id}" data-v="${k}">${E.industryRules(f.id).some(r=>r.key===k)?'Auto ✓':'Auto'}</button></div><details><summary>Stav zásobovania</summary>${industryRuleSummary(f.id,k)||'<span class="sub">Bez pravidla.</span>'}</details></article>`).join(''):storage?'<p class="sub">Príjem a doplnenie materiálu nájdeš v záložke Zásoby.</p>':f.type==='recycle'?`<button class="btn" data-a="fac-rubble" data-id="${f.id}">Prijať suť</button>`:'<p class="sub">Bez receptúry externých surovín.</p>';
  const content=tab==='inputs'?rawRows():tab==='stock'?plantStockRows(f):tab==='fleet'?plantSummary(f.id):tab==='logistics'?plantShipmentList(S().jobs.filter(j=>j.order?.materialSiteId===f.id||j.order?.industry?.dest===f.id)): `<div class="plant-kpis"><div><span>Technika</span><b>${q.units.length}</b></div><div><span>Výkon</span><b>${tf(q.rate)}/h</b></div><div><span>Vyrobené</span><b>${tf(f.processed)}</b></div></div><div class="plant-kpis"><div><span>Obsluha</span><b class="plant-person">${esc(f.operator||'–')}</b></div><div><span>Opotrebenie</span><b>${Math.round(f.wear||0)} %</b></div><div><span>Príjmy</span><b>${eur(f.income)}</b></div></div><div class="row wrap">${recipe?`<button class="btn sm" data-a="ind-assign" data-id="${f.id}">Obsluha</button><button class="btn sm" data-a="ind-service" data-id="${f.id}" ${ready&&f.wear>0&&!(f.maintenanceUntil>S().t)?'':'disabled'}>Servis linky</button>`:''}${!storage&&!['soil','terminal'].includes(f.type)?`<button class="btn sm pri" data-a="fac-toggle" data-id="${f.id}" data-v="producing" ${ready?'':'disabled'}>${f.producing?'Zastaviť':'Spustiť'}</button>`:''}<button class="btn sm" data-a="fac-toggle" data-id="${f.id}" data-v="weekend">Víkend: ${f.weekend?'Áno':'Nie'}</button>${q.mix?`<button class="btn sm" data-a="quarry-config" data-id="${f.id}">Frakcie a kapacita</button>${quarrySalesButton(f.id)}`:''}${f.type==='terminal'?`<button class="btn sm" data-a="chain-terminal-detail" data-id="${f.id}">Spravovať terminál</button>`:''}</div><p class="sub">Výrobné výdavky ${eur(f.expense)} · investície ${eur(f.investment)}</p>`;
  return `<div class="plant-detail-head"><button class="btn sm" data-a="plant-back">‹ Všetky závody</button><div class="plant-detail-title"><div><h1>${esc(D.FACILITY_TYPES[f.type].n)}</h1><span class="sub">${cn(f.city)}</span></div>${badge(f.status,f.status==='V prevádzke'||f.status==='Otvorený sklad'?'ok':'warn')}</div><div class="row sp"><span>Obsadenosť skladu</span><b>${tf(f.total)} / ${tf(f.capacity)}</b></div>${bar(f.total/f.capacity*100)}${!ready?`<small>Dokončenie ${E.fmtT(f.readyAt)}</small>`:''}</div>${sectionTabs('plantDetail',plantTabs,tab)}<div class="plant-detail-body ${tab==='logistics'?'':'card bd'}">${content}</div>`;
}
function plantStockRows(f){
  const storage=E.storageFacility(f),all=!!filters.plantStockAll,products=storage&&!all?f.products.filter(p=>p.stock>0||E.industryRules(f.id).some(r=>r.key===p.key)||E.plantExportRules(f.id).some(r=>r.key===p.key)):f.products;
  return `${f.type==='quarry'?quarrySalesButton(f.id):''}${storage?`<div class="row sp"><span class="sub">${products.length} z ${f.products.length} materiálov</span><button class="btn sm" data-a="plant-stock-toggle">${all?'Len používané':'Všetky materiály / doplniť'}</button></div>`:''}<div class="plant-stock-list">${products.map(p=>{
    const ownProject=p.key==='readymix'?E.plantConcreteProjects(f.id).length:E.plantProjectOptions(f.id,p.key).length,canTransfer=E.plantTransferDestinations(f.id,p.key).length,market=!['soil','rubble','readymix','asphalt','bitumen'].includes(p.key),rival=E.plantRivalOffers(f.id,p.key).some(o=>o.remaining>=1),ex=E.plantExportRules(f.id).find(r=>r.key===p.key);
    return `<article class="plant-stock-row"><div><b>${esc(p.name)}</b><small>Voľné ${tf(p.available)} · fyzicky ${tf(p.stock)}</small></div><div class="plant-row-actions">${p.available>0?`<button class="btn sm" data-a="fac-sell" data-id="${f.id}" data-v="${p.key}">Odber</button>`:''}${canTransfer?`<button class="btn sm" data-a="plant-transfer" data-id="${f.id}" data-v="${p.key}" ${p.available<1?'disabled':''}>Presunúť</button>`:''}${market||rival?`<button class="btn sm pri" data-a="plant-market" data-id="${f.id}" data-v="${p.key}" ${p.available<1?'disabled':''}>Odberatelia</button>`:p.available>0?`<button class="btn sm" data-a="ind-sale" data-id="${f.id}" data-v="${p.key}">S dopravou</button>`:''}${ownProject?`<button class="btn sm pri" data-a="${p.key==='readymix'?'plant-concrete':'plant-project'}" data-id="${f.id}" data-v="${p.key}">Na stavbu</button>`:''}${storage?`<button class="btn sm" data-a="ind-order" data-id="${f.id}" data-v="${p.key}">Doplniť</button><button class="btn sm" data-a="ind-rule" data-id="${f.id}" data-v="${p.key}">${E.industryRules(f.id).some(r=>r.key===p.key)?'Príjem auto ✓':'Príjem auto'}</button>`:''}${market?`<button class="btn sm" data-a="plant-export-rule" data-id="${f.id}" data-v="${p.key}">${ex?'Export auto ✓':'Export auto'}</button>`:''}</div>${storage?industryRuleSummary(f.id,p.key):''}${ex?`<small>Export: ${esc(ex.status)} · rezerva ${tf(ex.reserve)}</small>`:''}</article>`;
  }).join('')||(storage?'<p class="sub">Sklad je prázdny. Zvoľte Všetky materiály a doplňte zásoby alebo presuňte výrobky zo závodu.</p>':'<p class="sub">Príjem zeminy.</p>')}</div>`;
}
function plantConcreteModal(id){
  const rows=E.plantConcreteProjects(id);if(!rows.length)return toast('Nie je pripravená betonáž s vlastnou čatou.','warn');
  openModal({title:'Zásobiť betonáž',sub:esc(E.materialSite(id).name),body:()=>`<label class="f">Stavba</label><select id="plant-concrete-target">${calOptions(rows.map(r=>[r.pid+':'+r.i,r.name+' · '+cn(r.city)]),rows[0].pid+':'+rows[0].i,'')}</select><p class="hint">Čerstvý betón sa namieša na objednávku. Vyberieš autodomiešavač a objem v technologickom pláne.</p>`,foot:()=>'<button class="btn pri" data-a="plant-concrete-go">Otvoriť betonáž</button>',act(a){if(a==='plant-concrete-go'){const [pid,i]=$('#plant-concrete-target').value.split(':').map(Number);closeModal();concreteModal(pid,i,id);}}});
}
function plantBatchModal(id,key,kind,preferred=null){
  const f=E.materialSite(id),sale=kind==='sale',dest=()=>sale?E.plantDemandOffers(id,key):E.plantTransferDestinations(id,key),first=dest().find(x=>x.id===preferred)||dest().find(x=>sale?x.remaining>0&&x.licensed:x.free>=1)||dest()[0];if(!first)return toast('Nie je dostupný vhodný cieľ.','warn');
  const available=()=>E.siteInfo(f).products.find(p=>p.key===key)?.available||0;
  const st={target:String(first.id),qty:Math.max(1,Math.floor(Math.min(available(),sale?first.remaining:first.free,40)*10)/10),trucks:2,mode:'own'};
  let plan=null;
  function calc(){const x=dest().find(x=>String(x.id)===st.target);if(!x)return {error:'Cieľ už nie je dostupný.',rows:[]};if(sale&&st.mode==='pickup'&&x.rival)return E.plantPickupQuote(id,key,x.id,st.qty);if(!sale&&st.mode==='external'&&!x.local){return E.industryOrderQuote(x.id,key,id,st.qty,'external');}return E.plantBatchPlan(id,key,kind,sale?x.city:x.id,st.qty,st.trucks,sale?x.id:null);}
  openModal({wide:true,title:sale?'Expedícia podľa dopytu':'Presun vlastného materiálu',sub:esc(f.name)+' · '+esc(D.MATERIAL_PRODUCTS[key].n),
    body:()=>{const x=dest().find(x=>String(x.id)===st.target);plan=calc();return `<label class="f">${sale?'Odberateľ a krajina':'Cieľový závod / sklad'}</label><select id="pb-target">${calOptions(dest().map(d=>[String(d.id),sale?(d.rival?d.customer:d.country)+' · '+cn(d.city)+' · '+tf(d.remaining)+' · '+eur2(d.unit)+'/t'+(!d.licensed?' · licencia MKD':''):d.name+' · '+tf(d.free)+' voľné'+(d.local?' · interný presun':'')]),st.target,'')}</select>
    <div class="plant-kpis"><div><span>Voľné na sklade</span><b>${tf(available())}</b></div><div><span>${sale?'Zostávajúci dopyt':'Voľná kapacita'}</span><b>${tf(sale?x?.remaining||0:x?.free||0)}</b></div></div>
    <label class="f">Celkový objem (t)</label><input id="pb-qty" type="number" min="1" max="${sale&&st.mode==='pickup'?E.DAILY_SALE_LIMIT:500}" step=".1" value="${esc(st.qty)}">
    ${sale&&x?.rival?`<label class="f">Spôsob odberu</label><select id="pb-mode">${calOptions([['own','Naša doprava'],['pickup','Odber zákazníkom']],st.mode,'')}</select>`:''}${!sale&&!x?.local?`<label class="f">Doprava</label><select id="pb-mode">${calOptions([['own','Vlastné vozidlá'],['external','Externý dopravca']],st.mode,'')}</select>`:''}${!x?.local&&((sale&&st.mode!=='pickup')||st.mode==='own')?`<label class="f">Počet vozidiel (rovnomerný náklad)</label><select id="pb-trucks">${calOptions([1,2,3,4,5,6].map(n=>[n,n+'× vozidlo']),st.trucks,'')}</select>`:''}
    ${plan.error?`<p class="warn">${esc(plan.error)}</p>`:`<div class="plant-ships">${(plan.rows||[]).map(r=>`<div class="plant-ship"><b>${esc(r.plate)} · ${tf(r.qty)}</b><span>${esc(r.driver)} · ${E.fmtT(r.eta)}</span><small>Odhad dopravy ${eur(r.freight)}</small></div>`).join('')}</div><dl class="dl"><dt>${plan.local?'Interný presun':'Odhad dopravy'}</dt><dd>${eur(plan.freight||0)}</dd>${sale?`<dt>Tržba po dodaní</dt><dd>${eur(plan.revenue)}</dd><dt>Tržba mínus doprava (bez výroby)</dt><dd>${eur(plan.margin)}</dd>`:''}<dt>Najneskoršie dodanie (odhad)</dt><dd>${E.fmtT(plan.eta)}</dd></dl>`}
    ${sale?'<p class="hint">Modelové odbery sú časovo a množstevne obmedzené; tržba až po vykládke. Na zahraničnú dopravu je potrebná licencia Spoločenstva.</p>':'<p class="hint">Vlastný materiál neplatíš druhýkrát. Objem sa rezervuje pred naložením a príjem sa pripíše až po vykládke.</p>'}`;},
    foot:()=>`<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="pb-go" ${plan?.error?'disabled':''}>${plan?.local?'Presunúť':plan?.pickup?'Potvrdiť odber':'Vypraviť'}</button>`,
    change(t){if(t.id==='pb-target'){st.target=t.value;if(st.mode==='pickup'&&!dest().find(x=>String(x.id)===st.target)?.rival)st.mode='own';}if(t.id==='pb-qty')st.qty=t.value;if(t.id==='pb-trucks')st.trucks=+t.value;if(t.id==='pb-mode')st.mode=t.value;MOD.err='';drawModal();},
    act(a){if(a!=='pb-go')return;const x=dest().find(x=>String(x.id)===st.target);if(!x||!plan||plan.error)return;const qty=$('#pb-qty').value;if(Number(qty)!==Number(st.qty)){st.qty=qty;drawModal();return;}modalAct(()=>sale&&st.mode==='pickup'&&x.rival?E.plantPickup(id,key,x.id,qty,plan.revenue):!sale&&st.mode==='external'&&!x.local?E.industryOrder(x.id,key,id,qty):E.plantBatchDispatch(id,key,kind,sale?x.city:x.id,qty,st.trucks,sale?x.id:null,plan.rows));}
  });
}
function industryContractModal(city,sid=null,key=null){
  const sites=E.materialSites().filter(f=>!f.own&&f.products.length),st={sid:sites.some(x=>x.id===sid)?sid:sites[0]?.id,key:sites.find(x=>x.id===sid)?.products.some(x=>x.key===key)?key:sites[0]?.products[0]?.key,volume:1000,days:90,price:null};
  const get=()=>E.industryQuote(city,st.sid,st.key,st.volume,st.days,st.price);
  openModal({title:'Vyjednať dodávateľskú zmluvu',sub:esc(cn(city)),wide:true,body:()=>{const f=sites.find(x=>x.id===st.sid),q=get();
    return `<label class="f" for="ind-sid">Dodávateľ</label><select id="ind-sid">${calOptions(sites.map(x=>[x.id,x.name]),st.sid,'')}</select><label class="f" for="ind-key">Materiál</label><select id="ind-key">${calOptions(f?.products.map(x=>[x.key,x.name])||[],st.key,'')}</select><label class="f" for="ind-volume">Rámcový objem (t)</label><input id="ind-volume" type="number" min="100" max="10000" value="${esc(st.volume)}"><label class="f" for="ind-days">Platnosť</label><select id="ind-days">${calOptions([[30,'30 dní'],[90,'90 dní'],[180,'180 dní']],st.days,'')}</select><label class="f" for="ind-price">Navrhovaná cena za tonu (€)</label><input id="ind-price" type="number" step=".01" min="0" value="${st.price??q.min??''}"><div class="industry-mini"><div><span>Cenníková cena</span><b>${eur(q.list||0)}/t</b></div><div><span>Najnižšia akceptovateľná cena</span><b>${eur(q.min||0)}/t</b></div></div>${q.error?`<p class="warn">${esc(q.error)}</p>`:'<p class="hint">Cena je akceptovateľná. Bez platby pri podpise; platíte až pri objednávke.</p>'}`;},
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="ind-sign">Uzavrieť zmluvu</button>',
    change(t){if(t.id==='ind-sid'){st.sid=+t.value;st.key=sites.find(x=>x.id===st.sid)?.products[0]?.key;st.price=null;}if(t.id==='ind-key'){st.key=t.value;st.price=null;}if(t.id==='ind-volume'){st.volume=t.value;st.price=null;}if(t.id==='ind-days'){st.days=+t.value;st.price=null;}if(t.id==='ind-price')st.price=t.value;MOD.err='';drawModal();},
    act(a){if(a==='ind-sign')modalAct(()=>E.industrySign(city,st.sid,st.key,st.volume,st.days,$('#ind-price').value));}});
}
function industryVehicleSelect(options,st){
  const valid=options.filter(x=>!x.error),selected=valid.find(x=>x.vid===st.vid&&x.did===st.did)||valid[0];
  if(selected){st.vid=selected.vid;st.did=selected.did;}else{st.vid=st.did=null;}
  return `<label class="f" for="ind-pair">Vozidlo a vodič</label><select id="ind-pair">${calOptions(valid.map(x=>[x.vid+':'+x.did,x.plate+' · '+x.driver+' · '+x.name]),st.vid+':'+st.did)} </select>${!valid.length?'<p class="warn">Žiadna dostupná kompatibilná súprava. Potrebná výbava: '+esc(D.EQUIP[st.equip]||'')+'.</p>':''}${options.filter(x=>x.error).slice(0,5).map(x=>'<div class="sub warn">'+esc(x.plate+' · '+x.driver+' – '+x.error)+'</div>').join('')}`;
}
function industryOrderModal(id,key){
  const f=E.materialSite(id),sources=E.industrySources(id,key),st={sid:sources[0]?.id,qty:19,mode:'external',vid:null,did:null,equip:E.industryEquip(key)};
  const selection=()=>st.mode==='own'?industryVehicleSelect(E.industryTransportOptions(id,key,st.sid,st.qty),st):'';
  const quote=()=>E.industryOrderQuote(id,key,st.sid,st.qty,st.mode,st.vid,st.did);
  openModal({title:'Objednávka surovín',sub:esc(f.name)+' · '+esc(D.MATERIAL_PRODUCTS[key].n),wide:true,body:()=>{const sel=selection(),q=quote();
    return `<label class="f" for="ind-order-sid">Dodávateľ</label><select id="ind-order-sid">${calOptions(sources.map(x=>[x.id,x.name+' · '+(x.own?'vlastný materiál':eur(x.price)+'/t')+(x.remaining!=null?' · ZMLUVA':'')+' · '+tf(x.stock)+' voľné']),st.sid)}</select><label class="f" for="ind-qty">Množstvo (t)</label><input id="ind-qty" type="number" min="1" max="500" step=".1" value="${esc(st.qty)}"><label class="f" for="ind-mode">Spôsob dopravy</label><select id="ind-mode">${calOptions([['external','Externá / interný presun v areáli'],['own','Vlastné vozidlo']],st.mode,'')}</select>${sel}${q.error?`<p class="warn">${esc(q.error)}</p>`:`<dl class="dl"><dt>Materiál</dt><dd>${eur(q.material)}</dd><dt>${st.mode==='own'?'Odhad vlastnej dopravy':'Doprava'}</dt><dd>${eur(q.freight)}</dd><dt>Platba teraz</dt><dd><b>${eur(q.total)}</b></dd><dt>Predpoklad dodania</dt><dd>${E.fmtT(q.eta)}</dd></dl>`}<p class="hint">Vlastná jazda sa objaví v dispečingu; materiál sa naskladní až po vykládke. Nafta, mýto a opotrebenie sa počítajú podľa jazdy.</p>`;},
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="ind-order-ok">Objednať</button>',
    change(t){if(t.id==='ind-order-sid')st.sid=+t.value;if(t.id==='ind-qty')st.qty=t.value;if(t.id==='ind-mode')st.mode=t.value;if(t.id==='ind-pair')[st.vid,st.did]=t.value.split(':').map(Number);MOD.err='';drawModal();},act(a){if(a==='ind-order-ok')modalAct(()=>E.industryOrder(id,key,st.sid,$('#ind-qty').value,st.mode,st.vid,st.did));}});
}
function industryRuleModal(id,key){
  const f=E.materialSite(id),src=E.industrySources(id,key),old=E.industryRules(id).find(x=>x.key===key),st={sid:old?.sid??(E.storageFacility(f)?0:src[0]?.id),mode:old?.mode||(E.storageFacility(f)?'dispatch':'own'),threshold:old?.threshold??40,batch:old?.batch??20};
  openModal({title:'Pravidelné zásobovanie',sub:esc(f.name)+' · '+esc(D.MATERIAL_PRODUCTS[key].n),body:()=>`<label class="f" for="ir-sid">Dodávateľ</label><select id="ir-sid">${calOptions([[0,'Automaticky – najbližší k voľnému kamiónu'],...src.map(x=>[x.id,x.name+' · '+(x.own?'vlastný materiál':eur(x.price)+'/t')+(x.contractId!=null?' · ZMLUVA':'')])],st.sid)}</select><label class="f" for="ir-mode">Režim</label><select id="ir-mode">${calOptions([['dispatch','Autodispečer – vyťaženie po vykládke'],['own','Zásobovač – vlastná doprava'],['external','Externá doprava / interný presun'],['off','Vypnuté']],st.mode,'')}</select><label class="f" for="ir-threshold">Objednávať pri voľnej zásobe najviac (t)</label><input id="ir-threshold" type="number" min="0" max="${E.siteInfo(f).capacity}" value="${esc(st.threshold)}"><label class="f" for="ir-batch">Objem objednávky (t)</label><input id="ir-batch" type="number" min="1" max="500" value="${esc(st.batch)}"><label class="f" for="ir-limit">Limit celkovej ceny objednávky (€; 0 = bez limitu)</label><input id="ir-limit" type="number" min="0" max="1000000" step=".01" value="${esc(old?.limit??0)}"><label class="check" style="margin-top:12px"><input id="ir-contract" type="checkbox" ${old?.contractOnly?'checked':''}> Iba zmluvná cena alebo vlastná prevádzka</label>${old?.status?`<p class="hint">Stav: <b>${esc(old.status)}</b>${old.last?' · posledný odber '+tf(old.last.qty)+' · odhad '+eur(old.last.cost):''}</p>`:''}${!src.length?'<p class="warn">Nie je k dispozícii žiadny dodávateľ tohto materiálu.</p>':''}<p class="hint">Autodispečer musí byť zapnutý a mať dispečera v službe. Kontrola každých 15 herných minút pred bežnými zákazkami. Rešpektuje limit prázdnych km, licenciu, rezervácie a cenu. Bez súhlasu neobjedná externú dopravu. Režimy zásobovača vyžadujú pevného dodávateľa a zásobovača v službe.</p>`,foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="ir-save">Uložiť</button>',act(a){if(a==='ir-save')modalAct(()=>E.industryRule(id,key,+$('#ir-sid').value,$('#ir-threshold').value,$('#ir-batch').value,$('#ir-mode').value,{limit:$('#ir-limit').value,contractOnly:$('#ir-contract').checked}));}});
}
function plantExportModal(id,key){
  const f=E.materialSite(id),old=E.plantExportRules(id).find(r=>r.key===key);
  openModal({title:'Automatický export',sub:esc(f.name)+' · '+esc(D.MATERIAL_PRODUCTS[key].n),
    body:()=>`<label class="check"><input type="checkbox" id="pe-enabled" checked> Automaticky vyhľadávať odberateľov</label><label class="f">Chránená voľná zásoba (t)</label><input id="pe-reserve" type="number" min="0" max="${E.siteInfo(f).capacity}" value="${old?.reserve??100}"><label class="f">Najviac na jednu expedíciu (t)</label><input id="pe-batch" type="number" min="1" max="500" value="${old?.batch??24}"><label class="f">Minimálny výnos nad odhadovanou dopravou a referenčnou cenou materiálu (€)</label><input id="pe-min" type="number" min="0" value="${old?.minimum??80}"><p class="hint">Autodispečer využije voľný kamión pri sklade. Najprv dopĺňa nízke zásoby; export neprekročí bezpečnostnú rezervu ani hranicu dopĺňania s jedným odberom navyše. Rešpektuje medzinárodnú licenciu a nastavenia prázdnych kilometrov.</p>${old?`<p class="sub">${esc(old.status)}</p>`:''}`,
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="pe-save">Uložiť</button>',
    act(a){if(a==='pe-save')modalAct(()=>E.plantExportRule(id,key,$('#pe-reserve').value,$('#pe-batch').value,$('#pe-min').value,$('#pe-enabled').checked));}});
}
function industrySaleModal(id,key){
  const f=E.materialSite(id),st={city:f.city,qty:Math.min(19,f.products?.find(p=>p.key===key)?.available||E.siteInfo(f).products.find(p=>p.key===key)?.available||19),vid:null,did:null,equip:E.industryEquip(key)};
  openModal({title:'Predaj s vlastnou dopravou',sub:esc(f.name)+' · '+esc(D.MATERIAL_PRODUCTS[key].n),wide:true,body:()=>{const sel=industryVehicleSelect(E.industryTransportOptions(null,key,id,st.qty,st.city),st),q=E.industrySaleQuote(id,key,st.city,st.qty,st.vid,st.did);return `<label class="f">Odberateľ v meste</label><select id="is-city">${calOptions(E.CITY_IDS.filter(c=>!E.isForeign(c)).map(c=>[c,cn(c)]),st.city,'')}</select><label class="f">Množstvo (t)</label><input id="is-qty" type="number" min="1" max="500" step=".1" value="${esc(st.qty)}">${sel}${q.error?'<p class="warn">'+esc(q.error)+'</p>':`<dl class="dl"><dt>Tržba po dodaní</dt><dd>${eur(q.revenue)}</dd><dt>Odhad nákladov dopravy</dt><dd>${eur(q.freight)}</dd><dt>Tržba mínus doprava (bez výrobnej ceny)</dt><dd>${eur(q.margin)}</dd></dl>`}<p class="hint">Modelový zákazník platí až po vykládke. Cena výrobku a účtovaná doprava sú uvedené spolu.</p>`;},foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="is-ship">Vypraviť</button>',change(t){if(t.id==='is-city')st.city=t.value;if(t.id==='is-qty')st.qty=t.value;if(t.id==='ind-pair')[st.vid,st.did]=t.value.split(':').map(Number);MOD.err='';drawModal();},act(a){if(a==='is-ship')modalAct(()=>E.industrySale(id,key,st.city,$('#is-qty').value,st.vid,st.did));}});
}
function industryStaffModal(id){
  const f=E.materialSite(id),staff=S().staff.filter(p=>p.job==='vyrobar'),st={pid:f.operatorId||null};
  openModal({title:'Obsluha linky',sub:esc(f.name),body:()=>`<label class="f" for="ind-staff">Zamestnanec</label><select id="ind-staff">${calOptions(staff.map(p=>[p.id,p.n]),st.pid,'– bez obsluhy –')}</select><p class="hint">Obsluha sa prideľuje výlučne jednej linke. Nových pracovníkov najmete v module Zamestnanci.</p><a class="btn sm" href="#zamestnanci" data-a="mclose">Nábor zamestnancov</a>`,foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="ind-staff-save">Uložiť</button>',act(a){if(a==='ind-staff-save')modalAct(()=>E.industryAssign(id,+$('#ind-staff').value||null));}});
}
function tankCard() {
  const s = S(), t = E.tank(), cap = E.tankCap(), h = s.dieselHist || [];
  const pts = h.slice(-60), mn = Math.min(...pts.map(x => x[1]), s.diesel) - .02, mx = Math.max(...pts.map(x => x[1]), s.diesel) + .02;
  const W = 300, Hh = 60, path = pts.map((x, i) => `${(i / Math.max(1, pts.length - 1) * W).toFixed(1)},${(Hh - (x[1] - mn) / (mx - mn) * Hh).toFixed(1)}`).join(' ');
  const old = pts.length > 7 ? pts[pts.length - 8][1] : s.diesel, tr = s.diesel - old;
  const avg = t.l ? t.cost / t.l : 0, free = cap - t.l;
  return `<section class="card" style="margin-bottom:14px"><div class="hd"><h2>Nafta a firemná nádrž</h2><span class="mute">${cn(s.company.hq)}</span></div><div class="bd"><div class="tank">
    <div><span class="sub">Cena na trhu</span><b class="big">${s.diesel.toFixed(3).replace('.', ',')} €/l</b><span class="sub ${tr > 0.005 ? 'bad' : tr < -0.005 ? 'ok' : ''}">${tr > 0.005 ? '▲' : tr < -0.005 ? '▼' : '▬'} ${Math.abs(tr).toFixed(3).replace('.', ',')} € za týždeň</span>
      ${pts.length > 2 ? `<svg class="spark" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" aria-label="Vývoj ceny nafty"><polyline points="${path}" fill="none" stroke="var(--pri)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><span class="sub">posledných ${pts.length} dní · ${mn.toFixed(2).replace('.', ',')} – ${mx.toFixed(2).replace('.', ',')} €</span>` : '<span class="sub">História cien sa zbiera každý deň.</span>'}</div>
    <div><span class="sub">Nádrž v sídle</span><b class="big">${nf0.format(Math.round(t.l))} / ${nf0.format(cap)} l</b>${bar(t.l / cap * 100, 'pri')}<span class="sub">${t.l ? `priemerná cena ${avg.toFixed(3).replace('.', ',')} €/l` : 'prázdna'} · veľkoodber za ${E.wholesale().toFixed(3).replace('.', ',')} €/l</span>
      <div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">${[[.25, 'štvrtinu'], [.5, 'polovicu'], [1, 'doplniť']].map(([f, n]) => { const L = Math.floor(Math.min(free, cap * f)); return `<button class="btn sm ${f === 1 ? 'pri' : ''}" data-a="tank-buy" data-id="${L}" ${L < 500 ? 'disabled' : ''}>${f === 1 ? 'Doplniť' : 'Kúpiť ' + n} (${eur(L * E.wholesale())})</button>`; }).join('')}</div></div>
  </div><p class="hint" style="margin-top:10px">Vozidlá, ktoré tankujú v sídle, berú naftu najprv z firemnej nádrže za cenu, za ktorú ste ju kúpili. Keď je nafta lacná, oplatí sa nakúpiť do zásoby. Väčšiu nádrž dá čerpacia stanica v areáli.</p></div></section>`;
}
function acqModal(id) {
  const c = (S().competitors || []).find(x => x.id === id); if (!c) return;
  const issue=E.rivalAcquisitionIssue(c);if(issue){toast(issue,'warn');return;}const price = E.acqPrice(c), n = Math.min(c.fleet, 30);
  openModal({ title: `Kúpa firmy ${esc(c.n)}`, sub: `Sídlo ${cn(c.hq)} · ${c.fleet} vozidiel · spoľahlivosť ${Math.round(c.rep)} %`,
    body: () => `<dl class="dl"><dt>Kúpna cena</dt><dd><b>${eur(price)}</b></dd><dt>Tržby za 30 dní</dt><dd>${eur(c.rev)}</dd><dt>Získate</dt><dd>${n} jazdených vozidiel (ťahače s návesmi, nákladiaky, dodávky) s dostupnými vodičmi${c.hq !== S().company.hq ? `, pobočku v meste ${cn(c.hq)}` : ''}</dd><dt>Podmienky</dt><dd>Hotovosť a pohľadávky zostávajú predávajúcemu. Rozpracované záväzky musia byť dokončené.</dd><dt>Trh</dt><dd>firma zmizne z rebríčka, spoľahlivosť +2 %</dd></dl>${MOD && MOD.err ? `<p class="err">${esc(MOD.err)}</p>` : ''}`,
    foot: () => `<button class="btn" data-a="mclose">Zrušiť</button><button class="btn pri" data-a="acq-ok">Kúpiť za ${eur(price)}</button>`,
    act(a) { if (a === 'acq-ok') modalAct(() => E.buyCompany(id)); } });
}
let yardMode={city:null,tile:0,type:'park',from:null};
function yardSceneState(){
  const city=campusCity();
  return {...s3dBase(city),yard:E.yardInfo(city),selected:yardMode.tile,source:yardMode.from};
}
function yardSelect(i){
  if(view!=='areal'||yardMode.city!==campusCity()||!Number.isInteger(i)||i<0||i>=E.YARD_CELLS)return;
  yardMode.tile=i;render();
}
function yardPanel(city){
  const y=E.yardInfo(city),editing=yardMode.city===city,used=y.cells.filter(Boolean).length;
  const stats='<div class="yard-stats"><span>Parcely <b>'+used+' / '+E.YARD_CELLS+'</b></span><span>Parkovanie <b>+'+y.park+'</b></span><span>Sklad <b>+'+y.stock+' t</b></span><span>Obsluha brány <b>+'+Math.round((y.loading-1)*100)+' %</b></span><span>Údržba <b>'+eur(y.upkeep)+'/mes.</b></span></div>';
  if(!editing)return `<section class="card yard-card"><div class="hd"><h2>Vlastné rozšírenie areálu</h2><button class="btn pri" data-a="yard-toggle">Navrhnúť areál</button></div><div class="bd">${stats}<p class="hint">Vybudujte si vlastné obslužné cesty, parkovanie a skladové plochy. Dostupné od začiatku kariéry.</p></div></section>
  <div class="c3d" id="c3d" data-keep>${m3ok()?'<span class="m3dh">Ťahaním otočíte · priblíženie kolieskom alebo dvoma prstami</span>':'<div class="campus-fallback">3D zobrazenie vyžaduje WebGL. Správa výroby je dostupná nižšie.</div>'}</div>`;
  const i=yardMode.tile,k=y.cells[i],from=yardMode.from,t=yardMode.type,move=from!==null;
  const action=move?'move':k?'remove':'place',q=E.yardQuote(city,action,i,t,from);
  const title=move?'Presun objektu z parcely '+(from+1):k?E.YARD_TYPES[k].n:E.YARD_TYPES[t].n+' – nová investícia';
  const cells=[8,9,10,11,4,5,6,7,0,1,2,3].map(n=>{
    const v=y.cells[n],info=E.YARD_TYPES[v],cls=[v?'yard-'+v:'yard-empty',n===i?'yard-selected':'',n===from?'yard-source':'',y.access[n]?'':'yard-unreachable'].join(' ');
    return `<button class="yard-tile ${cls}" data-a="yard-cell" data-id="${n}" aria-pressed="${n===i}" aria-label="Parcela ${n+1}: ${info?.n||'voľná'}${!y.access[n]?', bez prístupu':''}"><small>${n+1}</small><b>${info?.icon||'+'}</b><span>${info?.n||'Voľná'}</span></button>`;
  }).join('');
  return `<section class="card yard-card"><div class="hd"><h2>Návrh areálu · ${cn(city)}</h2><button class="btn" data-a="yard-toggle">Hotovo</button></div><div class="bd">
    ${stats}<p class="hint" role="status">${!y.warehouseReady?'Skladová a nakladacia plocha začne fungovať po otvorení vlastného materiálového skladu. ':''}Parcely pri spodnej komunikácii majú priamy prístup; ostatné potrebujú napojenie cestou.</p>
    <div class="yard-tools">${Object.entries(E.YARD_TYPES).map(([v,b])=>`<button class="btn ${t===v&&!move?'pri':''}" data-a="yard-type" data-v="${v}" aria-pressed="${t===v&&!move}"><b>${b.icon} ${b.n}</b><small>${eur(b.price)}</small></button>`).join('')}</div>
    <p class="hint">${esc(E.YARD_TYPES[t].desc)}</p>
    ${m3ok()?'<div class="c3d yard3d" id="yard3d" data-keep><span class="m3dh">Ťuknite na parcelu · ťahaním otočíte</span></div>':''}
    <div class="yard-blueprint" aria-label="Pôdorys areálu">${cells}</div><div class="yard-entry">Vjazd z verejnej cesty</div>
    <div class="yard-action"><div><b>Parcela ${i+1} · ${esc(title)}</b><p class="hint">${q.error?esc(q.error):action==='remove'?'Odstránenie bez náhrady.':eur(q.price)+' · '+(action==='move'?'presun':'investícia')+' · okamžité sprevádzkovanie'}</p></div><div class="row">
      ${move?'<button class="btn" data-a="yard-unmove">Zrušiť presun</button>':k?'<button class="btn" data-a="yard-move">Presunúť</button>':''}
      <button class="btn ${action==='remove'?'danger':'pri'}" data-a="yard-apply" ${q.error?'disabled':''}>${action==='move'?'Potvrdiť presun':action==='remove'?'Odstrániť':'Vybudovať'}</button>
    </div></div></div></section>`;
}
function yardApply(){
  const city=campusCity();if(yardMode.city!==city)return;
  const {tile,type,from}=yardMode,y=E.yardInfo(city),action=from!==null?'move':y.cells[tile]?'remove':'place';
  const apply=()=>{const r=E.yardEdit(city,action,tile,type,from);if(!r)yardMode.from=null;return r;};
  if(action==='remove'){confirmModal('Odstrániť objekt','Investícia sa nevracia. Ostatné objekty musia zostať prístupné.','Odstrániť',apply);return;}
  const err=apply();if(err)toast(err,'warn');else toast(action==='move'?'Objekt presunutý.':'Plocha je pripravená.','ok');saveGame();render();
}

function vAreal() {
  const s = S(), c = E.campus(), hq = s.company.hq,city=campusCity(),isHq=city===hq;
  const atHq = s.vehicles.filter(v => v.status === 'idle' && v.city === hq && v.cat !== 'car').length + s.machines.filter(m => m.status === 'idle' && m.city === hq).length, cap = E.parkCap();
  const lvSum = Object.keys(E.CAMPUS).reduce((a, k) => a + E.cLv(k), 0), lvMax = Object.values(E.CAMPUS).reduce((a, B) => a + B.lv.length - 1, 0);
  const localDesc=(k,l)=>k==='sklad'?'Kapacita vlastného materiálového skladu: +'+(l*50)+' %.':k==='admin'?'Budova miestnej administratívy; podmienka rozšírenia ďalšej infraštruktúry.':k==='park'?E.CAMPUS.park.lv[l].cap+' miest pre vozidlá a stroje.':k==='cerpacia'&&l===0&&!campusFuel(city)?'Bez vlastnej čerpacej stanice.':E.CAMPUS[k].lv[l].d;
  const cards = Object.entries(E.CAMPUS).filter(([k])=>isHq||k!=='skola').map(([k, B]) => {
    const cur = campusLevels(city)[k], nx = B.lv[cur + 1], bb = isHq?E.campusBuilding(k):E.branchCampusInfo(city).build.find(x=>x.k===k), err = nx && !bb ? (isHq?E.campusCan(k):E.branchCampusQuote(city,k).error) : '';
    const prog = bb ? Math.min(1, (s.t - bb.start) / (bb.end - bb.start)) : 0;
    return `<section class="card bld"><div class="hd"><h2>${esc(B.n)}</h2><span class="badge ${cur ? 'pri' : ''}">${cur} / ${B.lv.length - 1}</span></div><div class="bd">
      <p><b>${esc(B.lv[cur].n)}</b><br><span class="mute">${esc((isHq?B.lv[cur].d:localDesc(k,cur))||'')}</span>${k === 'sklad' && s.company.wh && s.company.wh.city !== hq ? `<br><span class="hint">Sklad stojí v meste ${cn(s.company.wh.city)}.</span>` : ''}</p>
      ${bb ? `<div class="bld-nx"><span>Stavia sa: <b>${esc(B.lv[bb.to].n)}</b></span>${bar(prog * 100, 'pri')}<span class="hint">Hotové ${E.fmtT(bb.end)} · ${Math.round(prog * 100)} %</span></div>`
        : nx ? `<div class="bld-nx"><span>Ďalšia úroveň: <b>${esc(nx.n)}</b></span><span class="mute">${esc(isHq?nx.d:localDesc(k,cur+1))}</span><div class="row sp" style="margin-top:8px;align-items:center"><span class="sub">${eur(nx.price)} · ${nx.days} dní${nx.up ? ` · prevádzka ${eur(nx.up)} mesačne` : ''}</span><div class="row" style="gap:6px">${isHq && !err && E.ownCrew() ? `<button class="btn sm" data-a="cmp-own" data-v="${k}" title="Zemné práce urobí váš voľný stroj a sklápač v sídle">Vlastnými strojmi −12 %</button>` : ''}<button class="btn sm ${err ? '' : 'pri'}" data-a="cmp-up" data-v="${k}" ${err ? 'disabled' : ''}>${cur ? 'Rozšíriť' : 'Postaviť'}</button></div></div>${err ? `<span class="hint">${esc(err)}</span>` : ''}</div>`
        : '<p class="hint">Najvyššia úroveň.</p>'}
    </div></section>`;
  }).join('');
  const br = s.company.branches || [],ct=tabs.areal||'yard';
  return `<div class="vh"><div><h1>Areál firmy</h1><p>${esc(s.company.name)} · ${cn(city)} · ${isHq?'Sídlo firmy':'Pobočka'}</p></div><a class="btn" href="#pobocky">Správa pobočiek</a></div>
  <div class="campus-switch"><label for="campus-city">Firemný areál</label><select id="campus-city">${calOptions(E.industryCampuses().map(c=>[c,cn(c)+(c===hq?' – centrála':'')]),city,'')}</select></div>
  <div class="campus-mobile-tools"><div class="command-stats"><div><b>${s.vehicles.filter(v=>v.city===city&&v.status==='idle').length}</b><span>Voľné vozidlá</span></div><div><b>${s.machines.filter(m=>m.city===city&&m.status==='idle').length}</b><span>Voľné stroje</span></div><div><b>${E.industryCampuses().length}</b><span>Areály firmy</span></div></div><div class="campus-jumps"><button class="btn" data-a="campus-jump" data-v="campus-production">Výroba a sklady</button><button class="btn" data-a="campus-jump" data-v="campus-buildings">Budovy a technika</button></div></div>
  <div class="campus-tabbar">${sectionTabs('areal',[['yard','Areál'],['roads','Cestári'],['production','Výroba'],['buildings','Budovy a technika'],['extra','Logistika']],ct)}</div>
  <div class="campus-tab-pane ${ct==='yard'?'selected':''}"><button class="btn" data-a="tab" data-g="areal" data-v="roads">Cestárska a asfaltérska divízia</button>${yardPanel(city)}</div>
  ${ct==='roads'?roadBaseCard(city):''}
  <div id="campus-production"  class="campus-section campus-tab-pane ${ct==='production'?'selected':''}">${toolDepotPanel(city)}
  ${regionalDepotPanel(city)}
  ${!E.isForeign(city)?industryPanel(city):''}</div>
  <div class="campus-tab-pane ${ct==='extra'?'selected':''}">${freightPanel(city)}${busInfraPanel(city)}
  ${E.chainTerminalInfo().filter(t=>t.city===city).map(t=>'<section class="card"><div class="hd"><h2>Intermodálny terminál</h2><button class="btn" data-a="chain-terminal-detail" data-id="'+t.id+'">Spravovať</button></div><div class="bd">'+tf(t.total)+' / '+tf(t.capacity)+' · rezervované '+tf(t.reserved)+'</div></section>').join('')}</div>
  <div id="campus-buildings" class="campus-section campus-tab-pane ${ct==='buildings'?'selected':''}">${isHq?`<div class="kpis"><div class="kpi"><span>Úroveň areálu</span><b>${lvSum} / ${lvMax}</b><small>${c.build.length ? `stavia sa ${c.build.length}` : 'nič sa nestavia'}</small></div><div class="kpi"><span>Investície do všetkých areálov</span><b>${eur(E.campusValue())}</b></div><div class="kpi"><span>Prevádzka mesačne</span><b>${eur(E.campusUpkeep())}</b></div><div class="kpi"><span>Parkovisko v sídle</span><b class="${atHq > cap ? 'bad' : ''}">${atHq} / ${cap}</b><small>${atHq > cap ? 'nad kapacitu sa platí parkovné' : 'voľné vozidlá a stroje'}</small></div></div>
  ${tankCard()}
  <div class="bgrid">${cards}</div>`:`<div class="kpis"><div class="kpi"><span>Investície pobočky</span><b>${eur(E.branchCampusInfo(city).value)}</b></div><div class="kpi"><span>Príplatok za prevádzku mesačne</span><b>${eur(E.branchCampusInfo(city).upkeep)}</b></div><div class="kpi"><span>Parkovacia kapacita</span><b>${E.branchCampusInfo(city).capacity}</b></div></div><div class="bgrid">${cards}</div>`}<section class="card"><div class="hd"><h2>Vozidlá v areáli</h2></div><div class="bd">${s.vehicles.filter(v=>v.city===city&&v.status==='idle').map(v=>`<div class="row sp"><span>${esc(v.plate)} · ${esc(E.assetName(v))}</span><div><button class="btn sm" data-a="relocate" data-id="${v.id}">Presun</button> ${campusLevels(city).dielna>=3?`<button class="btn sm" data-a="camp-wash" data-id="${v.id}">Umyť · 15 €</button>`:''}</div></div>`).join('')||'<span class="sub">Žiadne voľné vozidlá.</span>'}</div></section></div>`;
}
function vPobocky() {
  const s = S(), br = s.company.branches || [];
  const atCity = c => s.vehicles.filter(v => v.city === c && v.status === 'idle').length;
  const away = s.vehicles.filter(v => v.status === 'idle' && v.city && !E.isBase(v.city) && v.cat !== 'car');
  const rows = [{ n: `<b>${cn(s.company.hq)}</b><span class="sub">Sídlo firmy</span>`, t: 'Sídlo – parkovanie, čerpacia stanica', v: atCity(s.company.hq), r: '–', a: '' }]
    .concat((s.company.depots || []).map(c => ({ n: `<b>${cn(c)}</b><span class="sub">Vlastné depo</span>`, t: 'Depo – parkovanie, čerpacia stanica', v: atCity(c), r: '–', a: '' })))
    .concat(br.map(b => ({ n: `<b>${cn(b.city)}</b><span class="sub">od ${E.fmtDate(b.since)}</span>`, t: esc(E.BRANCH_TYPES[b.type].n), v: atCity(b.city), r: eur(b.rent) + '/mes.', a: `${b.type === 'pobocka' && (!E.isForeign(b.city)||s.company.euLicense) ? `<button class="btn sm" data-a="br-c" data-id="${b.id}">Na regionálne centrum (${eur(E.branchSetup('centrum', b.city) - E.branchSetup('pobocka', b.city))})</button> ` : ''}${b.type === 'parkovisko' ? `<button class="btn sm" data-a="br-up" data-id="${b.id}">Rozšíriť (${eur(E.branchSetup('pobocka', b.city) - E.branchSetup('parkovisko', b.city))})</button> ` : ''}<button class="btn sm danger" data-a="br-close" data-id="${b.id}">Zrušiť</button>` })));
  for(const [i,c] of [s.company.hq,...(s.company.depots||[]),...br.map(b=>b.city)].entries())rows[i].a+=` <button class="btn sm pri" data-a="ind-campus" data-v="${c}">Otvoriť areál</button>`;
  const city = filters.brCity || '';
  return `<div class="vh"><div><h1>Pobočky</h1><p>Základne firmy na Slovensku a v EÚ. Na základni vozidlá parkujú zadarmo a v okolí dostanete viac zákaziek a zmlúv. Mimo základne sa platí parkovné 6 € (dodávka) až 14 € (nákladné) za noc.</p></div></div>
  <div class="kpis"><div class="kpi"><span>Základne</span><b>${1 + (s.company.depots || []).length + br.length}</b></div><div class="kpi"><span>Nájomné mesačne</span><b>${eur(br.reduce((a, b) => a + b.rent, 0))}</b></div><div class="kpi"><span>Voľné vozidlá mimo základne</span><b class="${away.length ? 'warn' : ''}">${away.length}</b><small>${away.length ? 'platia parkovné ' + eur(away.reduce((a, v) => a + (v.cat === 'van' ? 6 : 14), 0)) + ' za noc' : 'bez parkovného'}</small></div></div>
  <div class="cols"><section class="card"><div class="hd"><h2>Moje základne</h2></div><div class="bd np">${table([{ h: 'Mesto', k: 'n' }, { h: 'Typ', k: 't' }, { h: 'Voľné vozidlá', k: 'v', num: true }, { h: 'Nájom', k: 'r', num: true }, { h: '', k: 'a', act: true }], rows)}</div></section>
  ${whCard()}
  <section class="card"><div class="hd"><h2>Otvoriť pobočku</h2></div><div class="bd">${lockNote('parkovisko')}<label class="f" for="brc">Mesto</label><select id="brc"><option value="">– vyberte mesto –</option>${G.cities.filter(c => (E.SK_KRAJE.includes(c[4])||s.company.euLicense&&E.unlocked('mkd')) && !E.isBase(c[0])).sort((a, b) => a[1].localeCompare(b[1], 'sk')).map(c => `<option value="${c[0]}" ${city === c[0] ? 'selected' : ''}>${esc(c[1])} · ${E.countryOf(c[0])}</option>`).join('')}</select>
   ${city ? `<div class="dealers" style="margin-top:12px">${Object.entries(E.BRANCH_TYPES).filter(([k])=>!E.isForeign(city)||k!=='centrum'||S().company.euLicense).map(([k, b]) => `<div class="opt"><div class="grow"><b>${esc(b.n)}</b><span>${esc(b.d)}</span><span>Zriadenie ${eur(E.branchSetup(k, city))} · nájom ${eur(E.branchRent(k, city))} mesačne</span></div><button class="btn sm pri" data-a="br-open" data-id="${k}">Otvoriť</button></div>`).join('')}</div>` : '<p class="hint" style="margin-top:10px">Pobočka sa oplatí tam, kde vaše vozidlá často končia jazdy – napríklad na druhom konci Slovenska.</p>'}
  </div></section></div>`;
}
function vPoistenie() {
  const s = S(), cur = (s.insurance || {}).plan || 'standard', mal = E.insMalus(), claims = ((s.insurance || {}).claims || []).filter(t => s.t - t < 365 * 1440).length;
  const base = [...s.vehicles, ...s.trailers, ...s.machines].reduce((a, x) => a + D.CATS[x.cat].ins, 0);
  return `<div class="vh"><div><h1>Poistenie</h1><p>Poistenie vozového parku a strojov. Platí sa mesačne, zmena programu platí od najbližšej platby.</p></div></div>
  <div class="kpis"><div class="kpi"><span>Poistné mesačne</span><b>${eur(E.insMonthly())}</b><small>${s.vehicles.length + s.trailers.length + s.machines.length} poistených položiek</small></div><div class="kpi"><span>Poistné udalosti za 12 mesiacov</span><b>${claims}</b></div><div class="kpi"><span>Bonus / malus</span><b class="${mal > 1 ? 'bad' : 'ok'}">${mal > 1 ? '+' + Math.round((mal - 1) * 100) + ' %' : 'bez prirážky'}</b><small>+12 % za každú nehodu, najviac +60 %</small></div></div>
  <section class="card"><div class="hd"><h2>Poistný program</h2></div><div class="bd"><div class="dealers">${Object.entries(E.INS_PLANS).map(([k, p]) => `<div class="opt ${k === cur ? 'sel' : ''}"><div class="grow"><b>${esc(p.n)}</b><span>${esc(p.d)}</span><span>${eur(base * p.mult * mal)} mesačne</span></div>${k === cur ? badge('Aktívny', 'ok') : `<button class="btn sm" data-a="ins-set" data-id="${k}">Zvoliť</button>`}</div>`).join('')}</div>
  <p class="hint" style="margin-top:12px">Pri nehode platíte spoluúčasť, zvyšok hradí poisťovňa. Bez havarijného poistenia platíte celú škodu (bežne 1 000 až 5 000 €), ale nehody nezvyšujú poistné.</p></div></section>`;
}
function businessPanel(){
  const b=E.businessState(),state=x=>({active:'Aktívna',done:'Dokončená',cancelled:'Ukončená'}[x.status]||x.status);
  return '<section class="card"><div class="hd"><h2>Obchodní partneri (AI)</h2></div><div class="bd"><p class="hint">Externú prepravu objednáte v detaile zákazky. Pravidelný odber materiálu v detaile vlastnej prevádzky. Všetko offline, bez skutočných hráčov.</p><h3>Subdodávky prepravy</h3>'+table([{k:'n',h:'Partner / zákazka'},{k:'t',h:'Doručenie'},{k:'c',h:'Náklad / tržba'},{k:'s',h:'Stav'}],b.freight.map(x=>({n:esc(x.partner)+'<span class="sub">'+esc(x.title)+'</span>',t:E.fmtT(x.arrive),c:eur(x.cost)+' / '+eur(x.pay),s:badge(state(x),x.status==='active'?'pri':'ok')})),{empty:'Bez externých prepráv.'})+'<h3>Pravidelný odber materiálu</h3>'+table([{k:'n',h:'Partner / prevádzka'},{k:'q',h:'Množstvo a cena'},{k:'t',h:'Priebeh'},{k:'s',h:'Stav'},{k:'a',h:'Akcia',act:true}],b.supply.map(x=>({n:esc(x.partner)+'<span class="sub">'+esc(x.facility)+'</span>',q:tf(x.quantity)+' / týž. · '+eur2(x.price)+'/t',t:x.done+'/'+x.weeks+' · '+tf(x.sold)+' · výpadky '+x.missed,s:badge(state(x),x.status==='active'?'pri':'ok'),a:x.status==='active'?'<button class="btn sm" data-a="supply-cancel" data-id="'+x.id+'">Ukončiť</button>':''})),{empty:'Bez pravidelných odberov.'})+'</div></section>';
}
function partnerFreightModal(oid){
  const partners=S().competitors;let cid=partners.find(c=>!E.partnerFreightQuote(oid,c.id).error)?.id||partners[0]?.id;
  const quote=()=>E.partnerFreightQuote(oid,cid);
  openModal({title:'Externá preprava',body:()=>{const q=quote();return '<label class="f">Dopravca</label><select id="partner-freight">'+partners.map(c=>'<option value="'+c.id+'" '+(c.id===cid?'selected':'')+'>'+esc(c.n)+' · '+Math.round(c.rep)+' %</option>').join('')+'</select>'+(q.error?'<p class="err">'+esc(q.error)+'</p>':'<p>Úhrada teraz: <b>'+eur(q.cost)+'</b></p><p>Fakturácia po doručení: '+eur(q.pay)+' · marža '+eur(q.margin)+'</p><p>Plánované doručenie '+E.fmtT(q.arrive)+'</p>')+'<p class="hint">Prepravu vykoná modelový AI partner. Nepoužívate vlastné vozidlá ani vodičov.</p>';},foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="partner-ok" '+(quote().error?'disabled':'')+'>Objednať</button>',change(t){if(t.id==='partner-freight'){cid=+t.value;drawModal();}},act(a){if(a==='partner-ok')modalAct(()=>E.partnerFreightAccept(oid,cid,quote().cost));}});
}
function supplyContractModal(fid,key){
  const partners=S().competitors;let cid=partners[0]?.id,quantity=100,weeks=13;
  const quote=()=>E.supplyQuote(fid,key,cid,quantity,weeks);
  openModal({title:'Pravidelný odber – '+esc(D.MATERIAL_PRODUCTS[key]?.n||key),body:()=>{const q=quote();return '<label class="f">Odberateľ</label><select id="supply-partner">'+partners.map(c=>'<option value="'+c.id+'" '+(c.id===cid?'selected':'')+'>'+esc(c.n)+'</option>').join('')+'</select><label class="f">Tony za týždeň</label><input id="supply-qty" type="number" min="20" max="500" step="1" value="'+quantity+'"><label class="f">Trvanie</label><select id="supply-weeks">'+[13,26,52].map(n=>'<option value="'+n+'" '+(n===weeks?'selected':'')+'>'+n+' týždňov</option>').join('')+'</select>'+(q.error?'<p class="err">'+esc(q.error)+'</p>':'<p>Pevná cena '+eur2(q.price)+'/t · '+eur(q.weekly)+' za týždeň</p>')+'<p class="hint">Odber každý pondelok o 08:00, ak je prevádzka otvorená a má voľnú zásobu. Nedodaná časť má sankciu 10 %. Dopravu zabezpečí partner.</p>';},foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="supply-ok" '+(quote().error?'disabled':'')+'>Podpísať</button>',change(t){if(t.id==='supply-partner')cid=+t.value;if(t.id==='supply-qty')quantity=+t.value;if(t.id==='supply-weeks')weeks=+t.value;drawModal();},act(a){if(a==='supply-ok')modalAct(()=>E.supplySign(fid,key,cid,quantity,weeks,quote().price));}});
}
function rivalStatus(x){return x.status==='bankrupt'?badge('Úpadok','bad'):x.cash<0?badge('Platobné ťažkosti','warn'):badge('Aktívna','ok');}
function rivalCard(x){
  const progress=x.fleet?Math.round(x.deployed/x.fleet*100):0;
  return `<article class="rival-card">
    <div class="rival-heading"><div><b>${esc(x.name)}</b><span class="sub">${esc(cn(x.hq))} · ${x.bases.length} ${x.bases.length===1?'depo':'depá'} · ${Math.round(x.rep)} % spoľahlivosť</span></div>${rivalStatus(x)}</div>
    <div class="rival-metrics"><span><small>Hotovosť</small><b class="${x.cash<0?'bad':''}">${eur(x.cash)}</b></span><span><small>Výsledok za 30 dní</small><b class="${x.profit>=0?'ok':'bad'}">${eur(x.profit)}</b></span><span><small>Vozidlá / vodiči</small><b>${x.fleet} / ${x.drivers}</b></span></div>
    <div class="rival-util"><span>Vlastné aktívne jazdy <b>${x.deployed} / ${x.fleet}</b></span>${bar(progress,'pri')}</div>
    <div class="rival-meta"><span>${x.projects.filter(p=>p.status==='active').length} aktívnych stavieb</span><span>${x.completed} doručených jázd</span></div>
    <div class="row wrap"><button class="btn pri sm" data-a="rival-detail" data-id="${x.id}">Detail firmy</button><button class="btn sm" data-a="rival-map" data-id="${x.id}" ${x.status==='bankrupt'?'disabled':''}>Na mape</button></div>
  </article>`;
}
function rivalDetail(id){
  const initial=E.rivalCompany(id);if(!initial)return;
  openModal({wide:true,title:esc(initial.name),sub:'Živá konkurencia · '+esc(cn(initial.hq)),
    body:()=>{
      const x=E.rivalCompany(id);if(!x)return '<p class="hint">Firma už nie je na trhu.</p>';
      const jobs=x.units.filter(u=>u.job),projects=x.projects.filter(p=>p.status==='active');
      const typ={curtain:'Plachtová súprava',tipper:'Sklápač',reefer:'Chladiarenská súprava',van:'Dodávka'};
      return `<div class="rival-detail-summary">
      <div class="rival-heading"><b>Finančná situácia</b>${rivalStatus(x)}</div>
      <div class="earth-grid"><div class="earth-kpi"><span>Hotovosť</span><b>${eur(x.cash)}</b></div><div class="earth-kpi"><span>Pohľadávky</span><b>${eur(x.receivables)}</b></div><div class="earth-kpi"><span>Tržby 30 dní</span><b>${eur(x.revenue)}</b></div><div class="earth-kpi"><span>Prevádzkové náklady 30 dní</span><b>${eur(x.cost)}</b></div><div class="earth-kpi"><span>Výsledok 30 dní</span><b class="${x.profit>=0?'ok':'bad'}">${eur(x.profit)}</b></div><div class="earth-kpi"><span>Investície</span><b>${eur(x.investment)}</b></div><div class="earth-kpi"><span>Denné fixné výdavky</span><b>${eur(x.fixed)}</b></div><div class="earth-kpi"><span>Vozidlá / vodiči / čaty</span><b>${x.fleet} / ${x.drivers} / ${x.crews}</b></div></div>
      <p class="hint">Historické tržby pri prechode zo staršej verzie postupne nahrádzajú skutočné dodávky. Investície sa odpočítavajú od hotovosti, nie z prevádzkového výsledku.</p></div>
      <h3 class="rival-section-h">Aktívne prepravy (${jobs.length})</h3>${jobs.length?jobs.map(u=>{const j=u.job,progress=Math.max(0,Math.min(1,(S().t-j.start)/Math.max(1,j.arrive-j.start)));return `<div class="rival-work"><div><b>${esc(j.title)}</b><span class="sub">${esc(typ[u.type])} · ${esc(cn(j.origin))} → ${esc(cn(j.from))} → ${esc(cn(j.to))}</span></div><strong>${eur(j.pay)}</strong></div>${bar(progress*100,'pri')}<p class="hint">Príchod ${E.fmtT(j.arrive)} · variabilné náklady ${eur(j.cost)}</p>`;}).join(''):'<p class="hint">Žiadna rozbehnutá vlastná jazda.</p>'}
      <h3 class="rival-section-h">Verejné stavby (${projects.length})</h3>${projects.length?projects.map(p=>`<div class="rival-work"><div><b>${esc(p.name)}</b><span class="sub">${esc(cn(p.city))} · ${esc(p.no||'Verejná zákazka')}</span></div><strong>${eur(p.price)}</strong></div>${bar(Math.max(0,Math.min(100,(S().t-p.start)/Math.max(1,p.end-p.start)*100)),'pri')}<p class="hint">Odovzdanie ${E.fmtDate(p.end)} · rezervované náklady ${eur(p.cost)}</p>`).join(''):'<p class="hint">Žiadna rozpracovaná verejná stavba.</p>'}
      <h3 class="rival-section-h">Vlastné logistické depá</h3><div class="rival-list">${x.bases.map(b=>`<div class="rival-work"><div><b>${esc(cn(b.city))}</b><span class="sub">${b.cost?eur(b.cost)+' investícia':'Pôvodné sídlo'}</span></div>${b.readyAt>S().t?badge('Výstavba do '+E.fmtDate(b.readyAt),'warn'):badge('V prevádzke','ok')}</div>`).join('')}</div>
      <h3 class="rival-section-h">Flotila</h3><div class="rival-list">${Object.entries(typ).map(([k,name])=>{const us=x.units.filter(u=>u.type===k);return us.length?`<div class="rival-work"><span>${name}</span><b>${us.length} · ${us.filter(u=>!u.driver).length} bez vodiča</b></div>`:'';}).join('')||'<p class="hint">Bez vozidiel.</p>'}</div>
      <h3 class="rival-section-h">Udalosti spoločnosti</h3><div class="rival-list">${x.events.slice(0,12).map(e=>`<div class="rival-work"><span>${esc(e.text)}</span><small>${E.fmtDate(e.t)}</small></div>`).join('')||'<p class="hint">Zatiaľ bez investícií alebo významných udalostí.</p>'}</div>`;
    },
    foot:()=>`<button class="btn" data-a="mclose">Zavrieť</button><button class="btn pri" data-a="rival-show-map" ${initial.status==='bankrupt'?'disabled':''}>Zobraziť na mape</button>`,
    act(a){if(a==='rival-show-map'){closeModal();focusRivalMap(id);}}
  });
}
function focusRivalMap(id){
  const x=E.rivalCompany(id),c=x&&E.CITY[x.hq];if(!c||x.status==='bankrupt')return;
  filters.mapF='competitors';mapSel={k:'rival',id};openMapAt([c.lon,c.lat],2.7);
}
function rivalMapOverlay(routes,sites){
  sites.length=0;const only=mapSel?.k==='rival'?mapSel.id:null;
  const nodes=E.rivalMapState(only),groups=new Map();
  for(const n of nodes){const k=n.p.map(v=>v.toFixed(2)).join(',');const g=groups.get(k)||[];g.push(n);groups.set(k,g);}
  for(const g of groups.values())for(let i=0;i<g.length;i++){
    const n=g[i],a=i*Math.PI*2/g.length,r=g.length>1?.065:0,p=[n.p[0]+r*Math.cos(a),n.p[1]+r*.65*Math.sin(a)];
    sites.push({id:n.id,kind:'rival',p,cls:'rival-marker rival-'+n.kind,label:n.kind==='base'?'D':n.kind==='project'?'S':'J',title:n.name});
    if(n.pts?.length>1)routes.push({pts:n.pts,cls:'rival-route'});
  }
}

function fleetGroupPanel(){
  const groups=E.fleetGroups().slice().reverse(),active=groups.filter(g=>g.end==null),closed=groups.filter(g=>g.end!=null);
  const card=g=>{
    const completed=g.rows.filter(r=>r.status==='done').length,finished=g.rows.filter(r=>r.status!=='running'),rev=finished.reduce((a,r)=>a+r.revenue,0),cost=finished.reduce((a,r)=>a+r.cost,0);
    return `<article class="world-event fleet-group"><div class="row sp wrap"><b>Skupina #${g.id}</b>${badge(g.end==null?'Na ceste':completed===g.rows.length?'Dokončená':'S nedokončenými jazdami',g.end==null?'pri':completed===g.rows.length?'ok':'warn')}</div><span class="sub">${E.fmtT(g.start)} · ${completed}/${g.rows.length} doručených · ${tf(g.rows.reduce((a,r)=>a+r.w,0))}</span>${bar(finished.length/g.rows.length*100,g.end==null?'pri':'ok')}
    <div class="world-stats"><span>Plánovaný zisk <b>${eur(g.rows.reduce((a,r)=>a+r.planProfit,0))}</b></span><span>Zisk dokončených jázd* <b class="${rev-cost<0?'bad':'ok'}">${eur(rev-cost)}</b></span></div>
    ${g.rows.map(r=>{const job=r.status==='running'?E.J(r.job):null;return `<div class="fleet-row"><div><b>${esc(r.plate)} · ${esc(r.driver)}</b><span class="sub">${esc(cn(r.from))} → ${esc(cn(r.to))} · ${tf(r.w)}</span><span class="sub">${job?esc(E.jobLabel(job))+' · termín '+E.fmtT(r.due):r.status==='done'?('Vyfakturované '+eur(r.revenue)+(r.late?' · meškanie':'')):'Nedokončené'}</span>${job?bar(E.jobProgress(job)*100,'pri'):''}</div>${job?badge('Na ceste','pri'):badge(r.status==='done'?(r.late?'Neskoro':'Doručené'):'Nedokončené',r.status==='done'&&!r.late?'ok':'warn')}</div>`;}).join('')}</article>`;
  };
  return `<section class="card world-panel fleet-panel"><div class="hd"><div><h2>Flotilové operácie</h2><span class="sub">${active.length} aktívnych skupín</span></div><button class="btn pri" data-a="fleet-plan" data-v="all">Naplánovať skupinu</button></div><div class="bd"><div class="world-events">${active.map(card).join('')||'<p class="hint">Vyberte viac zákaziek a vozidiel. Plán pridelenia skontroluje vodičov, kapacitu, termíny a maržu.</p>'}</div>${closed.length?`<details class="world-history"><summary>História skupín (${closed.length})</summary><div class="world-events">${closed.slice(0,30).map(card).join('')}</div></details>`:''}<p class="hint">* Výnos mínus skutočné priradené prevádzkové a alokované náklady, pred finančnými poplatkami; faktúry a platby sú vedené štandardne.</p></div></section>`;
}
function fleetPlanModal(scope={},preset=[]){
  const list=()=>E.fleetOrders(scope).sort((a,b)=>a.exp-b.exp||b.pay-a.pay||a.id-b.id);
  const initial=list(),vehicles=()=>S().vehicles.filter(v=>!E.commandVehicleIssue(v));
  const eligible=vs=>vs.filter(v=>initial.some(o=>!E.orderFit(v,o)));
  const options=eligible(vehicles()).sort((a,b)=>Math.min(...initial.filter(o=>!E.orderFit(a,o)).map(o=>E.km(a.city,o.from)))-Math.min(...initial.filter(o=>!E.orderFit(b,o)).map(o=>E.km(b.city,o.from)))||a.id-b.id);
  const defaultV=(preset.length?preset.filter(id=>options.some(v=>v.id===id)):options.map(v=>v.id)).slice(0,E.COMMAND_MAX_UNITS);
  const candidate=initial.filter(o=>defaultV.some(id=>!E.orderFit(E.V(id),o)));
  const st={oids:(candidate.length?candidate:initial).slice(0,E.FLEET_MAX_ORDERS).map(o=>o.id),vids:defaultV,policy:{minProfit:0,maxEmpty:200}};
  let q=null;
  openModal({wide:true,title:'Hromadné vypravenie flotily',sub:scope.world?'Regionálne zásobovanie':scope.city?'Nakládky · '+esc(cn(scope.city)):'Vnútroštátne spotové prepravy',
    body:()=>{
      const current=list(),vs=vehicles().filter(v=>current.some(o=>!E.orderFit(v,o))).sort((a,b)=>Number(st.vids.includes(b.id))-Number(st.vids.includes(a.id))||a.id-b.id);
      q=E.fleetQuote(st.oids,st.vids,st.policy);
      return `<div class="fleet-form"><div class="fleet-inputs"><label>Min. odhadovaný zisk / jazdu (€)<input id="fleet-min" type="number" min="0" max="100000" step="10" value="${st.policy.minProfit}"></label><label>Max. prázdne km / jazdu<input id="fleet-empty" type="number" min="0" max="2000" step="10" value="${st.policy.maxEmpty}"></label></div>
      <h3>1. Náklady (${st.oids.length}/6)</h3><div class="fleet-picker">${current.map(o=>`<label class="fleet-pick"><input type="checkbox" id="fleet-o-${o.id}" data-fleet-order="${o.id}" ${st.oids.includes(o.id)?'checked':st.oids.length>=6?'disabled':''}><span><b>${esc(o.title)}</b><small>${esc(cn(o.from))} → ${esc(cn(o.to))} · ${tf(o.w)} · do ${E.fmtT(o.exp)}</small></span><strong>${eur(o.pay)}</strong></label>`).join('')||'<p class="hint">Žiadne vhodné spotové ponuky.</p>'}</div>
      <h3>2. Vozidlá (${st.vids.length}/12)</h3><div class="fleet-picker">${vs.map(v=>`<label class="fleet-pick"><input type="checkbox" id="fleet-v-${v.id}" data-fleet-vehicle="${v.id}" ${st.vids.includes(v.id)?'checked':st.vids.length>=12?'disabled':''}><span><b>${esc(v.plate)} · ${esc(E.assetName(v))}</b><small>${esc(cn(v.city))} · do ${tf(E.equipOf(v).pay)}</small></span></label>`).join('')||'<p class="hint">Žiadne vhodné voľné vozidlo.</p>'}</div>
      <button class="btn sm" data-a="fleet-refresh">Obnoviť ponuky a plán</button>
      <h3>3. Odporúčaný plán</h3>${q.error?`<p class="cmd-msg" role="status">${esc(q.error)}</p>`:`<div class="cmd-metrics"><span><small>Vypravenie</small><b>${q.rows.length}/${st.oids.length}</b></span><span><small>Tržba</small><b>${eur(q.pay)}</b></span><span><small>Odhad zisku</small><b class="ok">${eur(q.profit)}</b></span></div><p class="hint">Náklady ${eur(q.cost)} · ${tf(q.tonnes)} · ${kmf(q.empty)} naprázdno.</p>
      ${q.rows.map(r=>`<div class="fleet-row"><div><b>${esc(r.plate)} · ${esc(r.driver)}</b><span class="sub">${esc(r.title)} · ${esc(cn(r.from))} → ${esc(cn(r.to))}</span><span class="sub">${tf(r.w)} · ${kmf(r.empty)} naprázdno · ${dur(r.minutes)} s rezervou</span></div><b class="ok">${eur(r.profit)}</b></div>`).join('')}`}
      ${q.unassigned?.length?`<div class="fleet-unassigned"><b>Nevypravené ponuky (${q.unassigned.length})</b>${q.unassigned.map(r=>`<span class="sub">${esc(r.title)}: ${esc(r.reason)}</span>`).join('')}</div>`:''}
      <p class="hint">Návrh uprednostňuje počet pokrytých ponúk a následne odhad zisku. Jedna jazda na vozidlo a vodiča; odhad zahŕňa aj rezervu na bránu prevádzky. Skutočné počasie, čakanie a poruchy sa môžu líšiť. Nevybrané ponuky ostanú na trhu.</p></div>`;
    },
    foot:()=>`<button class="btn pri" data-a="fleet-execute" ${q?.rows.length?'':'disabled'}>Vypraviť ${q?.rows.length||0} z ${st.oids.length} zákaziek</button>`,
    change(t){
      if(t.dataset.fleetOrder!=null){const id=+t.dataset.fleetOrder;st.oids=t.checked?[...st.oids,id]:st.oids.filter(x=>x!==id);}
      else if(t.dataset.fleetVehicle!=null){const id=+t.dataset.fleetVehicle;st.vids=t.checked?[...st.vids,id]:st.vids.filter(x=>x!==id);}
      else if(t.id==='fleet-min')st.policy.minProfit=Math.max(0,Math.min(100000,Number(t.value)||0));
      else if(t.id==='fleet-empty')st.policy.maxEmpty=Math.max(0,Math.min(2000,Number(t.value)||0));
      MOD.err='';drawModal();
    },
    act(a){
      if(a==='fleet-refresh'){const avail=new Set(list().map(o=>o.id)),free=new Set(vehicles().map(v=>v.id));st.oids=st.oids.filter(id=>avail.has(id));st.vids=st.vids.filter(id=>free.has(id));MOD.err='';drawModal();}
      if(a==='fleet-execute'){const err=E.fleetDispatch(st.oids,st.vids,st.policy,q?.signature);if(err){MOD.err=err;drawModal();}else{closeModal();saveGame();render();toast('Skupina bola vypravená.','ok');}}
    }
  });
}
function worldOperationCard(e,compact=false){
  const tone=e.status==='resolved'?'ok':e.status==='expired'?'warn':'pri',label=e.status==='resolved'?'Dokončená':e.status==='expired'?'Ukončená po lehote':'Prebieha';
  const impact=e.kind==='access'?'Výrobná kapacita dotknutej prevádzky je znížená o 55 %.': 'Mimoriadny odber materiálu zvyšuje regionálny dopyt.';
  return `<article class="world-event"><div class="row sp wrap"><b>${esc(e.name)}</b>${badge(label,tone)}</div>
  <span class="sub">${esc(KRAJ_N[e.region])} kraj · ${esc(e.material)} · ${e.affected?esc(e.affected)+' · ':''}do ${E.fmtT(e.until)}</span>
  ${e.status==='active'?`<p class="hint">${esc(impact)} Zásobte regionálne centrum pred termínom; splnením cieľa skončí operácia skôr. Trhový index sa prepočíta pri ďalšej uzávierke.</p>`:''}
  <div class="row sp"><b>${tf(e.delivered)} / ${tf(e.target)}</b><span>${Math.round(e.progress*100)} %</span></div>${bar(e.progress*100,e.status==='resolved'?'ok':'pri')}
  <div class="world-stats"><span>Na ceste <b>${tf(e.inTransit)}</b></span><span>Vyfakturované <b>${eur(e.invoiced)}</b></span></div>
  ${e.status==='active'?`<div class="world-loads">${e.orders.map(o=>`<div class="world-load"><div><b>${esc(o.source)}</b><span class="sub">${cn(o.from)} → ${cn(o.to)} · ${kmf(o.km)} · ${tf(o.w)}</span><span class="sub">Platí do ${E.fmtT(o.exp)}</span></div><div class="world-load-action"><b>${eur(o.pay)}</b><button class="btn sm pri" data-a="order" data-id="${o.id}">Vypraviť</button></div></div>`).join('')||'<p class="hint">Žiadna voľná dodávka – sledujte zásoby a čas operácie.</p>'}
  ${e.trips.map(j=>`<div class="world-load"><div><b>${esc(j.plate||'Vozidlo')}</b><span class="sub">${cn(j.from)} → ${cn(j.to)} · ${tf(j.w)} · ${j.loaded?'naložené':'na nakládku'}</span></div>${badge('Na ceste','pri')}</div>`).join('')}</div>
  ${e.orders.length?`<button class="btn pri" data-a="fleet-plan" data-v="world" data-id="${e.id}">Hromadné vypravenie</button>`:''}
  ${compact?'':`<button class="btn sm" data-a="world-map" data-id="${e.id}" data-v="${e.region}">Operácia na mape</button>`}`:''}</article>`;
}
function worldOperationsPanel(){
  const w=E.worldOperations(),history=w.events.filter(e=>e.status!=='active').slice(0,5);
  return `<section class="card world-panel"><div class="hd"><div><h2>Živý svet – regionálne operácie</h2><span class="sub">Mimoriadne zásobovanie a obnova výrobných kapacít</span></div>${badge(w.active.length+' aktívne',w.active.length?'warn':'')}</div><div class="bd">
    <div class="earth-grid"><div class="earth-kpi"><span>Dokončené operácie</span><b>${w.resolved}</b></div><div class="earth-kpi"><span>Dodané celkom</span><b>${tf(w.tonnes)}</b></div><div class="earth-kpi"><span>Vyfakturované dodávky</span><b>${eur(w.invoiced)}</b></div></div>
    <div class="world-events">${w.active.map(e=>worldOperationCard(e)).join('')||`<p class="hint">Nasledujúca regionálna operácia najskôr ${E.fmtT(w.nextDay*1440)}. Sledujte mapu trhu.</p>`}</div>
    ${history.length?`<details class="world-history"><summary>Posledné ukončené operácie (${history.length})</summary><div class="world-events">${history.map(e=>worldOperationCard(e)).join('')}</div></details>`:''}
    <p class="hint">Fiktívne herné udalosti. Ponuky sú pre prepravcu – materiál patrí objednávateľovi, platí sa iba skutočná doprava. Neprijaté ponuky skončia s operáciou; už vypravené jazdy ostávajú platné.</p></div></section>`;
}
function livingMarketPanel(){
  const m=E.livingMarket(filters.livingRegion),product=m.products.find(x=>x.key===filters.livingProduct)||m.products[0],change=Math.round((product.index-1)*100),tone=change>0?'warn':change<0?'ok':'';
  const pct=n=>(n>0?'+':'')+n+' %',base=E.CITY[S().company.hq]?.kraj||'PO';
  const rows=m.products.slice().sort((a,b)=>b.shortage-a.shortage||a.name.localeCompare(b.name,'sk'));
  return `<section class="card living-market"><div class="hd"><div><h2>Živá ekonomika</h2><span class="sub">${m.lastUpdate==null?'Prvá uzávierka zajtra o 06:00':'Uzávierka '+E.fmtT(m.lastUpdate)}</span></div><div class="row wrap"><button class="btn sm" data-a="living-map">Mapa trhu</button><a class="btn sm" href="#materialy">Prevádzky</a></div></div>
  <div class="bd"><div class="living-region-grid">${m.regions.map(r=>`<button class="btn living-region ${m.region===r.key?'pri':''}" data-a="living-region" data-v="${r.key}" aria-pressed="${m.region===r.key}"><b>${esc(KRAJ_N[r.key])} kraj${r.key===base?' · sídlo':''}</b><span>${r.shortage>0?'Chýba '+tf(r.shortage):'Bez evidovaného nedostatku'}</span><small>Prepravy ${pct(Math.round((r.freight-1)*100))}</small></button>`).join('')}</div>
  <div class="earth-grid" style="margin-top:12px"><div class="earth-kpi"><span>Index rozvoja</span><b>${Math.round(m.development*100)}</b></div><div class="earth-kpi"><span>Nové prepravy</span><b>${pct(Math.round((m.freight-1)*100))}</b></div><div class="earth-kpi"><span>Dokončené jazdy</span><b>${m.deliveries}</b></div><div class="earth-kpi"><span>Odovzdané stavby</span><b>${m.projects}</b></div></div>
  <div class="living-product"><label class="f" for="living-product">Komodita – cena a trend</label><select id="living-product">${m.products.map(p=>`<option value="${p.key}" ${p.key===product.key?'selected':''}>${esc(p.name)}</option>`).join('')}</select>
  <div class="row sp"><div><b style="font-size:1.55rem">${eur(product.price)}/t</b><span class="sub">Regionálna referenčná cena (bez dopravy)</span></div><b class="${tone}">${pct(change)}</b></div>
  <div class="living-history" role="img" aria-label="História cenového indexu za posledných 30 dní">${product.history.length?product.history.map(h=>`<div title="${E.fmtDate(h.day*1440)} · ${pct(Math.round((h.index-1)*100))}" style="height:${Math.max(4,h.index/1.55*100)}%;background:${h.index>1?'var(--warn)':h.index<1?'var(--ok)':'var(--pri)'}"></div>`).join(''):'<span class="hint">História začne po prvej dennej uzávierke.</span>'}</div>
  <div class="row sp"><span class="sub">Voľný materiál v kraji ${tf(product.stock)}</span><b>${product.shortage>0?'Chýba '+tf(product.shortage):'Bez nedostatku'}</b></div></div>
  <div class="row wrap sp" style="margin:12px 0"><span class="hint">Dopyt závodov po komodite · ${tf(product.factoryDemand||0)} ${product.key==='bitumen'?' · Ponuka rafinérií '+tf(product.refinerySupply||0):''}</span><button class="btn sm" data-a="invest-open" data-v="${m.region}">Priemysel a regióny</button></div>
  <div class="living-commodity-grid">${rows.map(p=>`<button class="btn living-commodity" data-a="living-product" data-v="${p.key}" aria-pressed="${product.key===p.key}"><div class="row sp"><b>${esc(p.name)}</b><b class="${p.index>1?'warn':p.index<1?'ok':''}">${eur(p.price)}/t</b></div><span>Voľné ${tf(p.stock)} · dopyt ${tf(p.demand)}</span><span>${p.shortage>0?'Neuspokojené '+tf(p.shortage):'Pokryté'} · výroba ${tf(p.produced)}</span><span>Váš predaj ${tf(p.player)} · 30 dní: ${Math.round(p.playershare*100)} % odberu${m.pending[p.key]?' · dnes '+tf(m.pending[p.key]):''}</span>${p.rivalDemand>0?`<span>Požiadavka stavieb konkurencie: ${tf(p.rivalDemand)}/deň</span>`:''}${p.worldDemand>0?`<span class="warn">Mimoriadny dopyt: ${tf(p.worldDemand)}/deň</span>`:''}</button>`).join('')}</div>
  <p class="hint">Každý herný deň o 06:00 sa vyhodnotí výroba, dopyt, dostupnosť zásob a ceny. Odber externých zákazníkov a spotreba výrobní čerpajú len nevyhradený materiál. Vaše uskutočnené predaje pomáhajú pokryť regionálny dopyt. Zmluvné ceny a už prijaté prepravy sa spätne nemenia. Ide o herný model slovenských regiónov; ceny sa môžu líšiť medzi dodávateľmi.</p></div></section>`;
}

function vTrh() {
  const s = S(), firms=E.rivalCompanies(),rk = E.ranking(),me = rk.find(r => r.me);
  return `<div class="vh"><div><h1>Trh a konkurencia</h1><p>Nezávislé spoločnosti s vlastnými zákazkami, rozpočtom, flotilou a investíciami.</p></div></div>
  <div class="kpis"><div class="kpi"><span>Vaše poradie</span><b>${me.pos}. z ${rk.length}</b></div><div class="kpi"><span>Podiel na trhu</span><b>${(me.share * 100).toFixed(1).replace('.', ',')} %</b></div><div class="kpi"><span>Tržby 30 dní</span><b>${eur(me.rev)}</b></div><div class="kpi"><span>Na ďalšie miesto</span><b>${me.pos > 1 ? eur(rk[me.pos - 2].rev - me.rev) : '–'}</b><small>${me.pos > 1 ? esc(rk[me.pos - 2].n) : 'ste jednotka na trhu'}</small></div></div>
  ${worldOperationsPanel()}
  ${fleetGroupPanel()}
  ${livingMarketPanel()}
  <section class="card"><div class="hd"><div><h2>Živá konkurencia</h2><span class="sub">${firms.filter(x=>x.status==='active').length} aktívnych firiem · ${firms.reduce((n,x)=>n+x.deployed,0)} jázd na cestách</span></div><button class="btn sm" data-a="rival-map-all">Mapa konkurencie</button></div><div class="bd"><div class="rival-grid">${firms.map(rivalCard).join('')||'<p class="hint">Žiadna samostatná konkurenčná firma.</p>'}</div><p class="hint">Konkurenti môžu prevziať nerezervované bežné náklady najskôr 90 minút pred vypršaním ponuky. Tvoje rezervácie, kontrakty a rozpracované zákazky zostávajú chránené.</p></div></section>
  <section class="card"><div class="hd"><h2>Rebríček</h2></div><div class="bd np">${table([{ h: '#', k: 'p' }, { h: 'Firma', k: 'n' }, { h: 'Sídlo', k: 'c' }, { h: 'Vozidlá', k: 'f', num: true }, { h: 'Spoľahlivosť', k: 'r', num: true }, { h: 'Tržby 30 dní', k: 'v', num: true }, { h: 'Podiel', k: 's' }, { h: '', k: 'a', act: true }],
    rk.map(r => ({ p: `<b>${r.pos}.</b>`, n: r.me ? `<b>${esc(r.n)}</b> ${badge('Vy', 'pri')}` : `${esc(r.n)}${r.trend ? `<span class="sub ${r.trend > 0 ? 'ok' : 'bad'}">${r.trend > 0 ? '▲' : '▼'} ${Math.abs(Math.round(r.trend * 100))} % za mesiac</span>` : ''}`, c: cn(r.hq), f: r.fleet, r: Math.round(r.rep) + ' %', v: eur(r.rev), s: `<div style="min-width:90px">${bar(r.share * 100 / Math.max(rk[0].share, 0.01))}<span class="sub">${(r.share * 100).toFixed(1).replace('.', ',')} %</span></div>`, a: r.me ? '' : `<button class="btn sm" data-a="acq" data-id="${r.id}" ${E.unlocked('akvizicie') ? '' : 'disabled title="Od úrovne 4"'}>Kúpiť</button>` })))}</div></section>
  ${businessPanel()}<p class="hint" style="margin-top:10px">${E.unlocked('akvizicie') ? 'Konkurenčnú firmu môžete kúpiť – získate jej vozidlá s vodičmi a pobočku v jej sídle, firma zmizne z trhu.' : 'Kúpa konkurenčných firiem sa odomkne na úrovni 4 – Celoslovenská spoločnosť.'}</p>`;
}
function publicProjectModal(pid){
  const p=E.P_(pid);if(!p||p.src!=='state')return;
  const st={bill:E.publicProjectFinance(p).available,kind:'extra',days:1,reason:''};
  const status={open:'Neuhradená',paid:'Uhradená',factored:'Faktoring',bad:'Odpísaná'};
  const amendmentStatus={pending:'Čaká na schválenie',approved:'Schválený',expired:'Zanikol'};
  openModal({wide:true,title:'Zmluva a fakturácia – '+esc(p.n),sub:esc(p.no||'Verejná zákazka')+' · '+esc(p.client||''),
    body:()=>{
      const f=E.publicProjectFinance(p),q=E.publicAmendmentQuote(p,st.kind,st.days);
      return `<div class="earth-grid"><div class="earth-kpi"><span>Pôvodná cena</span><b>${eur(f.original)}</b></div><div class="earth-kpi"><span>Aktuálna cena zmluvy</span><b>${eur(p.price)}</b></div><div class="earth-kpi"><span>Fakturované vrátane preddavku</span><b>${eur(p.billed)}</b></div><div class="earth-kpi"><span>Prijaté / neuhradené</span><b>${eur(f.cash)} / ${eur(f.open)}</b></div></div>
        ${p.status==='active'?`<h3 style="margin-top:16px">Čiastková faktúra – súpis vykonaných prác</h3><p class="hint">Overený herný postup ${Math.round(f.progress*100)} %. Fakturovateľné ${eur(f.available)}. Splatnosť 30 dní; zádržné 5 % sa vyúčtuje pri odovzdaní.</p><div class="row wrap"><input type="number" id="public-bill" min="0.01" max="${f.available}" step="0.01" value="${st.bill}" aria-label="Suma faktúry v eurách"><button class="btn pri" data-a="public-issue" ${f.available<=0?'disabled':''}>Vystaviť faktúru</button></div>`:''}
        <h3 style="margin-top:16px">Faktúry</h3>${f.invoices.length?table([{h:'Faktúra',k:'n'},{h:'Splatnosť',k:'d'},{h:'Suma',k:'a',num:true},{h:'Stav',k:'s'}],f.invoices.map(i=>({n:esc(i.no)+'<span class="sub">'+esc(i.txt)+'</span>',d:E.fmtDate(i.due),a:eur(i.amt),s:badge(status[i.status]||i.status,i.status==='open'?'warn':i.status==='bad'?'bad':'ok')}))):'<p class="mute">Zatiaľ bez nových faktúr. Staršie úhrady a preddavok sú zahrnuté v prijatých platbách.</p>'}
        <h3 style="margin-top:16px">Dodatky k zmluve</h3>${p.status==='active'?`<div class="grid2"><div><label class="f" for="amend-kind">Typ</label><select id="amend-kind"><option value="extra" ${st.kind==='extra'?'selected':''}>Naviac práce a predĺženie</option><option value="delay" ${st.kind==='delay'?'selected':''}>Len predĺženie termínu</option></select></div><div><label class="f" for="amend-days">Počet dní</label><input id="amend-days" type="number" min="1" max="30" value="${st.days}"></div></div><label class="f" for="amend-reason">Zdôvodnenie</label><input id="amend-reason" type="text" maxlength="300" value="${esc(st.reason)}" placeholder="Napr. neočakávané podložie"><p class="hint">Navýšenie ceny ${eur(q.amount)} · rozpočtové náklady nových prác ${eur(q.cost)} · +${st.days} dní. Rozhodnutie objednávateľa po 1 hernom dni. Herný limit: 20 % pôvodnej ceny a 30 dní navyše spolu, nie zákonné pravidlo.</p>${q.error?'<p class="bad">'+esc(q.error)+'</p>':''}<button class="btn pri" data-a="amend-send" ${q.error?'disabled':''}>Odoslať návrh dodatku</button>`:''}
        ${f.amendments.length?table([{h:'Dodatok',k:'n'},{h:'Zmena',k:'a'},{h:'Stav',k:'s'}],f.amendments.map((a,i)=>({n:'č. '+(i+1)+' · '+esc(a.reason),a:eur(a.amount)+' · +'+a.days+' dní',s:badge(amendmentStatus[a.status]||a.status,a.status==='approved'?'ok':'warn')}))):'<p class="mute">Bez dodatkov.</p>'}`;
    },
    foot:()=>'<button class="btn" data-a="mclose">Zavrieť</button>',
    change(t){if(t.id==='public-bill')st.bill=+t.value;if(t.id==='amend-kind'){st.kind=t.value;drawModal();}if(t.id==='amend-days'){st.days=+t.value;drawModal();}if(t.id==='amend-reason')st.reason=t.value;},
    act(a){if(a==='public-issue'){const err=E.billPublicProject(pid,st.bill);if(!err)st.bill=E.publicProjectFinance(p).available;modalStay(err);}else if(a==='amend-send'){const err=E.requestPublicAmendment(pid,st.kind,st.days,st.reason);if(!err)st.reason='';modalStay(err);}}
  });
}
function projectSettingsModal(pid) {
  const p=E.P_(pid); if(!p || !p.earthwork || p.status!=='active')return;
  const haul=p.phases.find(ph=>ph.k==='haul');
  const editable=!!haul && !haul.mode && !haul.done && !haul.subQty;
  const st={shift:p.earthwork.shift || 'standard',distance:p.earthwork.distance,destination:p.earthwork.destination||0};
  const choices=()=>E.destinationOptions(p);
  openModal({title:'Nastavenia stavby',sub:esc(p.n),
    body:()=>`<label class="f" for="proj-shift">Pracovná zmena</label><select id="proj-shift">${Object.entries(E.PROJECT_SHIFT_OPTIONS).map(([k,v])=>`<option value="${k}" ${k===st.shift?'selected':''}>${esc(v.n)} · 30 min prestávka</option>`).join('')}</select>
    ${haul ? `<label class="f" for="proj-dest" style="margin-top:14px">Kam odviezť zeminu</label><select id="proj-dest" ${editable?'':'disabled'}><option value="0" ${!st.destination?'selected':''}>Modelová skládka – ručná vzdialenosť</option>${choices().map(x=>`<option value="${x.id}" ${x.id===st.destination?'selected':''}>${esc(x.name)} · ${kmf(x.distance)} · ${eur(x.fee)}/t${x.own?' · vlastné':''}</option>`).join('')}</select>
    ${!st.destination?`<label class="f" for="proj-distance" style="margin-top:12px">Vzdialenosť (km jedným smerom)</label><input id="proj-distance" type="number" min="1" max="100" step="0.5" value="${st.distance}" ${editable?'':'disabled'}>`:(()=>{const x=choices().find(x=>x.id===st.destination);return x?`<p class="hint">Herný poplatok ${eur(x.fee)}/t · ${kmf(x.distance)} · front ${x.queue}${x.free==null?'':' · voľné '+tf(x.free)}. Prevádzka má samostatné otváracie hodiny.</p>`:'';})()}
    <p class="hint">${editable?'Zvolený cieľ ovplyvní cenu, dĺžku trasy a čakanie.':'Po nasadení odvozu už cieľ nemožno meniť.'}</p>` : ''}
    <p class="hint">Predĺžený pracovný režim a víkend zvyšujú herné mzdové náklady. Ceny a miestne príjazdy sú modelové.</p>`,
    foot:()=>'<button class="btn" data-a="mclose">Zrušiť</button><button class="btn pri" data-a="ps-save">Uložiť</button>',
    change(t){if(t.id==='proj-shift')st.shift=t.value;if(t.id==='proj-distance')st.distance=t.value;if(t.id==='proj-dest'){st.destination=+t.value;drawModal();}},
    act(a){if(a==='ps-save'){modalAct(()=>{if(!E.PROJECT_SHIFT_OPTIONS[st.shift])return 'Vyberte režim.';if(editable){let r='';if(st.destination&&st.destination!==p.earthwork.destination)r=E.setProjectDestination(pid,st.destination);else if(!st.destination&&(p.earthwork.destination||+st.distance!==p.earthwork.distance))r=E.setProjectDistance(pid,st.distance);if(r)return r;}return E.setProjectShift(pid,st.shift);});}}
  });
}
function sourceModal(pid,i){
  const p=E.P_(pid),ph=p?.phases[i];if(!ph)return;
  const choices=E.sourceOptions(p,ph).sort((a,b)=>Number(b.stock>=ph.w)-Number(a.stock>=ph.w)||Number(b.own)-Number(a.own)||a.distance-b.distance);if(!choices.length)return toast('Nie je dostupný vhodný zdroj.','warn');
  const old=choices.find(x=>x.id===ph.sourceId&&x.grade===ph.grade)||choices[0];
  const st={v:old.id+':'+old.grade,redirect:true},quote=()=>{const [id,k]=st.v.split(':');return E.projectSupplierChangeQuote(pid,i,+id,k,st.redirect);};
  openModal({title:'Zmeniť miesto odberu',sub:esc(p.n),
    body:()=>{const x=choices.find(x=>x.id+':'+x.grade===st.v),q=quote();return `<label class="f" for="source-choice">Prevádzka a materiál</label><select id="source-choice">${choices.map(x=>`<option value="${x.id}:${x.grade}" ${st.v===x.id+':'+x.grade?'selected':''}>${esc(x.name)} · ${esc(x.product)} · ${kmf(x.distance)} · ${x.own?'VLASTNÝ MATERIÁL':eur(x.price)+'/t'} · ${tf(x.stock)} voľné</option>`).join('')}</select>${x?`<div class="earth-grid" style="margin-top:12px"><div class="earth-kpi"><span>Materiál za jazdu</span><b>${eur(x.price*ph.w)}</b><small>${tf(ph.w)}</small></div><div class="earth-kpi"><span>Voľná zásoba</span><b>${tf(x.stock)}</b><small>Front ${x.queue}</small></div><div class="earth-kpi"><span>Trasa na stavbu</span><b>${kmf(x.distance)}</b></div></div>`:''}
    ${q.waiting||q.loaded?`<label class="check" style="margin-top:12px"><input id="source-redirect" type="checkbox" ${st.redirect?'checked':''}> Presmerovať aj nenaložené vozidlá</label><p class="sub">${q.loaded} už naložených pokračuje na stavbu · ${q.redirected||0} presmerovaných</p><div class="plant-ships">${q.rows.map(r=>`<div class="plant-ship"><b>${esc(r.plate)} · ${tf(r.qty)}</b><small>${r.move?(r.keep?'Po dojazde aktuálneho úseku pokračuje na nový zdroj.':'Ihneď začne presun na nový zdroj.'):esc(r.reason)}</small></div>`).join('')}</div>`:''}${q.error?`<p class="warn">${esc(q.error)}</p>`:''}<p class="hint">Nový zdroj platí pre ďalšie jazdy. Naložené vozidlá a vyhradené jazdy dokončia pôvodný rozvoz. Pri presmerovaní sa rezervácia materiálu presunie na novú prevádzku; odjazdené kilometre zostanú zaúčtované.</p>`;},
    foot:()=>`<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="src-save" ${quote().error?'disabled':''}>Potvrdiť zmenu</button>`,
    change(t){if(t.id==='source-choice')st.v=t.value;if(t.id==='source-redirect')st.redirect=t.checked;drawModal();},act(a){if(a==='src-save'){const [id,k]=st.v.split(':');modalAct(()=>E.setProjectSupplier(pid,i,+id,k,{allowActive:true,redirect:st.redirect}));}}
  });
}
function phaseModal(pid, i) {
  const s = S(), p = E.P_(pid), ph = p && p.phases[i];
  if (!ph || (!E.phaseAvailable(p, ph)&&!E.loadingAfterDig(p,ph))) return;
  if (ph.k === 'material') {
    const plan=selection=>E.materialDispatchPlan(pid,i,selection);
    let picked=plan(null).units.slice(0,1),view;
    function refresh(selection){
      MOD.err='';
      picked=plan(selection).units;
      drawModal();
    }
    function vehicleRow(row){
      const {v,fit,queue,selected,did,service}=row;
      const status=fit?badge(fit,'bad'):queue?badge(service?'Po jazde · kontrola servisu':'Po dokončení jazdy','warn'):badge(kmf(E.km(v.city,ph.from))+' na nakládku','ok');
      const drivers=selected&&!queue?s.staff.filter(d=>!view.units.some(u=>u.vid!==v.id&&u.did===d.id)&&!E.plantProjectDriver(d,v,p,ph)):[];
      return `<div><label class="opt ${fit?'dis':''}"><input type="checkbox" name="pveh" id="pm-v-${v.id}" value="${v.id}" ${fit?'disabled':''} ${selected?'checked':''}>${ic3(v)}<div class="grow"><div class="row sp"><span>${plateH(v.plate)} <b>${esc(E.assetName(v))}</b></span>${status}</div></div></label>
        ${selected&&service?'<p class="hint">'+esc(service)+' Dovoz zostane v poradí aj pri servise.</p>':''}
        ${drivers.length?`<label class="f">Vodič · ${esc(v.plate)}<select id="pm-d-${v.id}" data-pdriver="${v.id}">${drivers.map(d=>`<option value="${d.id}" ${d.id===did?'selected':''}>${esc(d.n)}</option>`).join('')}</select></label>`:''}</div>`;
    }
    openModal({wide:true,title:'Dovoz materiálu – '+esc(p.n),sub:esc(ph.n)+' → '+cn(p.city)+' · '+tf(ph.w)+' na jazdu · '+kmf(E.km(ph.from,p.city)),
      body(){
        view=plan(picked);
        const count=view.units.length,later=view.units.filter(u=>u.queue).length;
        return `<div class="row wrap"><button class="btn sm pri" data-a="pm-all">Označiť všetky dostupné</button><button class="btn sm" data-a="pm-none">Zrušiť výber</button></div>
          <p class="hint">Vybrané jazdy <b>${count} / ${view.left}</b> · ${tf(count*ph.w)} · hneď ${count-later} · po jazde ${later}</p>
          <div class="opts">${view.rows.map(vehicleRow).join('')||'<div class="empty">Žiadne dostupné vozidlo pre tento materiál.</div>'}</div>
          <p class="hint">Každé vozidlo dostane jednu jazdu. Pri vozidlách na trase sa zásoba a servis preveria znova po dojazde. Subdodávka jednej jazdy stojí ${eur(ph.unitSub)}. Pri vlastnej doprave platíte palivo, mýto, mzdu${E.projectSource(p,ph)&&!E.projectSource(p,ph).own?' a nákup materiálu pri nakládke':''}.</p>`;
      },
      foot:()=>`<button class="btn" data-a="mclose">Zrušiť</button><button class="btn pri" data-a="pm-go" ${view.units.length?'':'disabled'}>${view.units.length&&view.units.every(u=>u.queue)?'Zaradiť po jazde':'Vyslať'} (${view.units.length})</button>`,
      change(t){
        if(t.name==='pveh')refresh(t.checked?[...view.units,{vid:+t.value}]:view.units.filter(u=>u.vid!==+t.value));
        else if(t.dataset.pdriver)refresh(view.units.map(u=>u.vid===+t.dataset.pdriver?{...u,did:+t.value}:u));
      },
      act(a){
        if(a==='pm-all')return refresh(null);
        if(a==='pm-none')return refresh([]);
        if(a!=='pm-go')return;
        const result=E.dispatchMaterials(pid,i,view.units),sent=result.sent||[];
        const later=sent.filter(u=>u.queue).length;
        const summary='Vyslané hneď · '+(sent.length-later)+' / po jazde · '+later;
        if(sent.length){saveGame();render();}
        if(result.error){
          picked=view.units.filter(u=>!sent.some(x=>x.vid===u.vid));
          MOD.err=(sent.length?summary+'. ':'')+result.error;drawModal();return;
        }
        closeModal();toast(summary,'ok');
      }
    });
    return;
  }
  if (ph.k === 'haul') {
    const st = { units: [], cancel: null };
    const fleet = s.vehicles.filter(v => (E.haulTipper(v)||v.trl&&E.isTipper({...v,trl:null})) && !(ph.res?.tippers||[]).includes(v.id));
    const tippers = fleet.filter(v=>!E.haulBlockReason(v,p)).sort((a,b)=>Number(E.busyForQueue(a))-Number(E.busyForQueue(b)));
    const qOk = v => E.busyForQueue(v) && !E.pendOf(v.id);
    const tIss = v => E.haulBlockReason(v,p);
    const conflicts = (v,did=null) => E.projectHaulConflicts(p,ph,v,E.P(did));
    const driverIssue = (d,v) => E.driverFit(d,v) || (st.units.some(u=>u.did===d.id&&u.vid!==v.id)?'vybraný inde':'') || conflicts(v,d.id).find(c=>c.keys.includes('p:'+d.id))?.text || '';
    const driverPick = v => {
      if(qOk(v))return v.drv||null;
      const d=[E.P(v.drv),...s.staff].find(d=>d&&!driverIssue(d,v));return d?.id||null;
    };
    const available = v => !tIss(v)&&!conflicts(v,qOk(v)?v.drv:null).length;
    const valid = u => {const v=E.V(u.vid);return available(v)&&!conflicts(v,u.did).length&&(qOk(v)||!!u.did&&!driverIssue(E.P(u.did),v));};
    if (!ph.mode) for(const v of tippers){
      if(qOk(v)||!available(v))continue;
      const did=driverPick(v);
      if(did)st.units.push({vid:v.id,did});
      if(st.units.length===2)break;
    }
    const conflictRows = list => list.map(c=>`<div class="cal-reason" style="margin:5px 0 8px;padding:8px 12px;border:1px solid var(--border);border-radius:8px"><div>${esc(c.text)}</div><div class="row" style="margin-top:5px;flex-wrap:wrap"><button class="btn sm" data-a="ph-cal-show" data-id="${c.id}" data-key="${esc(c.keys[0])}">Otvoriť v kalendári</button>${c.editable?`<button class="btn sm" data-a="ph-cal-edit" data-id="${c.id}">Preplánovať</button>${st.cancel===c.id?`<span class="sub">Naplánovaný úkon sa nebude automaticky vykonávať.</span><button class="btn sm danger" data-a="ph-cal-cancel-confirm" data-id="${c.id}">Potvrdiť zrušenie</button><button class="btn sm" data-a="ph-cal-back">Späť</button>`:`<button class="btn sm" data-a="ph-cal-cancel" data-id="${c.id}">Zrušiť rezerváciu</button>`}`:''}</div></div>`).join('');
    openModal({ wide: true, title: `Vlastné sklápače – ${esc(p.n)}`, sub: `${esc(ph.n)} · ${unitTxt(ph, ph.qty - ph.done)} práce · ${cn(p.city)}`,
      body: () => `<div class="opts">${tippers.map(v => {
        const sel=st.units.find(u=>u.vid===v.id), iss=tIss(v), vc=conflicts(v,qOk(v)?v.drv:null), dc=sel?conflicts(v,sel.did).filter(c=>!vc.some(x=>x.id===c.id)):!qOk(v)&&v.drv?conflicts(v,v.drv).filter(c=>!vc.some(x=>x.id===c.id)):[],driverMissing=!iss&&!vc.length&&!qOk(v)&&!driverPick(v),blocked=!!iss||vc.length>0||driverMissing;
        const why=driverMissing?'Chýba voľný vodič'+(v.trl?' s CE':'')+(v.drv?' · '+driverIssue(E.P(v.drv),v):''):'';
        return `<div><label class="opt ${blocked?'dis':''}"><input type="checkbox" name="ptip" value="${v.id}" ${blocked&&!sel?'disabled':''} ${sel?'checked':''}>${ic3(v)}<div class="grow"><div class="row sp"><span>${plateH(v.plate)} <b>${esc(E.assetName(v))}</b></span>${iss?badge(iss,'bad'):vc.length?badge('Konflikt rezervácie','bad'):dc.length?badge('Konflikt vodiča','warn'):qOk(v)?badge('Na trase – príde po dokončení jazdy','warn'):badge(kmf(E.km(v.city,p.city)),'ok')}</div>${ph.unit==='m3'?'<span class="sub">Kapacita '+nf1.format(E.tipperCapacity(v))+' m³ · nosnosť '+tf(E.equipOf(v).pay)+(v.trl?' · sklopný príves '+esc(E.T(v.trl).plate)+' · CE':'')+'</span>':''}${why?'<div class="sub">'+esc(why)+'</div>':''}${sel&&qOk(v)?'<span class="sub">Jazdí stály vodič auta. Ak bude ďalej ako 150 km, max. 2 h hľadá zákazku do okolia stavby.</span>':sel?`<select data-ptipdrv="${v.id}" style="margin-top:6px"><option value="">– vodič –</option>${s.staff.map(d=>{const f=driverIssue(d,v);return `<option value="${d.id}" ${sel.did===d.id?'selected':''} ${f?'disabled':''}>${esc(d.n+(f?' ('+f+')':''))}</option>`;}).join('')}</select>`:''}</div></label>${conflictRows([...vc,...dc])}</div>`;
      }).join('') || '<div class="empty">Momentálne nemáte voľný vhodný sklápač. </div>'}</div>${fleet.length>tippers.length?`<details><summary>Nedostupné sklápače (${fleet.length-tippers.length})</summary>${fleet.filter(v=>!tippers.includes(v)).map(v=>`<p>${plateH(v.plate)} · ${esc(tIss(v))}</p>`).join('')}</details>`:''}<p class="hint" style="margin-top:10px">Čakajúce rezervácie zostávajú platné aj po termíne. Konflikt môžete preplánovať alebo zrušiť priamo pri vozidle. ${p.earthwork?'Vozidlo odváža vykopanú zeminu na skládku; pri nedostatku zeminy čaká.':'Viac sklápačov = rýchlejšie.'}</p>`,
      foot: () => `<button class="btn" data-a="mclose">Zrušiť</button><button class="btn pri" data-a="pm-go" ${st.units.length&&st.units.every(valid)?'':'disabled'}>Nasadiť (${st.units.length})</button>`,
      change(t) { if(t.name==='ptip'){const vid=+t.value;if(t.checked){const v=E.V(vid);if(available(v))st.units.push({vid,did:driverPick(v)});}else st.units=st.units.filter(u=>u.vid!==vid);}if(t.dataset.ptipdrv){const u=st.units.find(x=>x.vid===+t.dataset.ptipdrv);if(u)u.did=+t.value||null;}MOD.err='';drawModal(); },
      act(a,b) {
        const id=+b.dataset.id,plan=E.calendarPlans().find(x=>x.id===id);
        if(a==='ph-cal-show'&&plan){filters.calDay=Math.floor((plan.start+360)/1440);filters.calMode='day';filters.calResource=b.dataset.key||'';filters.calStatus='all';closeModal();location.hash='kalendar';render();return;}
        if(a==='ph-cal-edit'&&plan){openCalendarEdit(id);return;}
        if(a==='ph-cal-cancel'){st.cancel=id;drawModal();return;}
        if(a==='ph-cal-back'){st.cancel=null;drawModal();return;}
        if(a==='ph-cal-cancel-confirm'&&st.cancel===id){const r=E.cancelCalendar(id);st.cancel=null;modalStay(r);return;}
        if(a==='pm-go')modalAct(()=>E.ownHaul(pid,i,st.units));
      } });
    return;
  }
  // výkopové práce – ďalší stroj možno pridať aj po začatí fázy
  const st = { mid: null, op: null, method: null, vid: null, did: null };
  const ms = s.machines.filter(m=>m.status==='idle'&&!m.siteId&&!m.proj).map(m => ({ m, ok: E.machineFit(m,ph.need), free: m.status === 'idle' }));
  const f0 = ms.find(x => x.ok && x.free); if (f0) { st.mid = f0.m.id; st.op = (s.staff.find(q => E.machineOperator(q,f0.m) && !q.busy && !q.absent) || {}).id || null; }
  openModal({ wide: true, title: `${E.loadingAfterDig(p,ph)?"Nakládka zeminy":"Nasadiť rýpadlo"} – ${esc(p.n)}`, sub: `${esc(ph.n)} · ${unitTxt(ph, ph.qty - ph.done)} · ${cn(p.city)} · nasadené: ${E.projectMachines(ph).length}`,
    body: () => {
      let h = `<div class="opts">${ms.map(({ m, ok, free }) => { const why = !ok ? 'Nevhodný typ' : !free ? E.statusText(m) : ''; return `<label class="opt ${why ? 'dis' : ''}"><input type="radio" name="pmach" value="${m.id}" ${why ? 'disabled' : ''} ${m.id === st.mid ? 'checked' : ''}>${ic3(m)}<div class="grow"><div class="row sp"><b>${esc(E.assetName(m))}</b>${why ? badge(why, 'bad') : badge(m.city ? cn(m.city) + ' · ' + kmf(E.km(m.city, p.city)) : '', 'ok')}</div>${ph.unit === 'm3' && ok ? '<span class="sub">Výkon ' + E.machineOutput(m) + ' m³/h</span>' : ''}</div></label>`; }).join('') || '<div class="empty">Nemáte vhodný stroj. Objednajte subdodávku.</div>'}</div>`;
      const m = st.mid && E.MA(st.mid);
      if (m) {
        const opts = m.city === p.city ? [{ method: 'external', n: 'Stroj už je na mieste' }] : E.machineTransportOptions(m);
        if (!st.method || !opts.some(q => q.method + (q.vid || '') === st.method)) { const f = opts.find(q => !q.issue) || opts[0]; st.method = f.method + (f.vid || ''); }
        const sel = opts.find(q => q.method + (q.vid || '') === st.method);
        h += `<div class="grid2" style="margin-top:14px"><div><label class="f" for="pop">Strojník</label><select id="pop"><option value="">– vyberte –</option>${s.staff.filter(q => E.machineOperator(q,m)).map(q => `<option value="${q.id}" ${q.id === st.op ? 'selected' : ''} ${q.busy || q.absent ? 'disabled' : ''}>${esc(q.n)}${q.busy ? ' (obsadený)' : q.absent ? ' (neprítomný)' : ''}</option>`).join('')}</select></div>
          <div><label class="f" for="ptr">Preprava na stavbu</label><select id="ptr">${opts.map(q => `<option value="${q.method}${q.vid || ''}" ${st.method === q.method + (q.vid || '') ? 'selected' : ''} ${q.issue ? 'disabled' : ''}>${esc(q.n)}${q.method === 'external' && m.city !== p.city ? ' – ' + eur(E.externalPrice(m.city, p.city, E.model(m).w)) : ''}${q.issue ? ' (' + q.issue + ')' : ''}</option>`).join('')}</select></div></div>`;
        if (sel && sel.method === 'own') { const v = E.V(sel.vid); st.vid = v.id; if (!st.did || E.driverFit(E.P(st.did), v)) { const d = E.P(v.drv); st.did = d && !E.driverFit(d, v) ? d.id : ((s.staff.find(q => !E.driverFit(q, v)) || {}).id || null); }
          h += `<div style="margin-top:12px"><label class="f" for="ptrd">Vodič súpravy</label><select id="ptrd">${s.staff.map(q => { const f = E.driverFit(q, v); return `<option value="${q.id}" ${q.id === st.did ? 'selected' : ''} ${f ? 'disabled' : ''}>${esc(q.n)}${f ? ' (' + f + ')' : ''}</option>`; }).join('')}</select></div>`; }
      }
      return h + `<p><button class="btn sm" data-a="m-hr-project">Prenajať vhodný stroj</button></p><p class="hint" style="margin-top:10px">Všetky nasadené rýpadlá pracujú súčasne (${p.earthwork ? E.PROJECT_SHIFT_OPTIONS[p.earthwork.shift].n : '7:00 – 16:00'}, ${p.weekend ? 'aj cez víkend' : 'pondelok – piatok'}). Každé musí mať vlastného strojníka. Ďalšie rýpadlo pridáte rovnakým tlačidlom.</p>`;
    },
    foot: () => `<button class="btn" data-a="mclose">Zrušiť</button><button class="btn pri" data-a="pm-go">Nasadiť</button>`,
    change(t) { if (t.name === 'pmach') { st.mid = +t.value; st.method = null; st.op=(s.staff.find(p=>E.machineOperator(p,E.MA(st.mid))&&!p.busy&&!p.absent)||{}).id||null; } if (t.id === 'pop') st.op = +t.value || null; if (t.id === 'ptr') { st.method = t.value; st.did = null; } if (t.id === 'ptrd') st.did = +t.value; drawModal(); },
    act(a) { if(a==='m-hr-project'){machineHireModal(null,p.city,ph.need);return;} if (a !== 'pm-go') return; modalAct(() => { if (!st.mid) return 'Vyberte stroj.'; if (!st.op) return 'Vyberte strojníka.'; const meth = (st.method || '').replace(/\d+$/, ''); const tr = meth === 'own' ? { method: 'own', vid: st.vid, did: st.did } : meth === 'self' ? { method: 'self' } : { method: 'external' }; return E.ownDig(pid, i, { mid: st.mid, opId: st.op, transport: tr }); }); }
  });
}
/* ---------- banka ---------- */
function vBanka() {
  const s = S(), b = E.bankInfo(), g = E.developmentGrantInfo();
  const st = filters.loan || (filters.loan = { amount: Math.min(100000, b.limit) || 50000, months: 36 });
  if (st.amount > b.limit && b.limit >= 5000) st.amount = Math.floor(b.limit / 1000) * 1000;
  const rate = E.loanRate(st.months), mon = E.annuity(st.amount, rate, st.months);
  const loans = (s.bank && s.bank.loans) || [];
  return `<div class="vh"><div><h1>Banka</h1><p>Podnikateľský účet, kontokorent a úvery. Úroková sadzba závisí od spoľahlivosti firmy.</p></div></div>
  <div class="kpis"><div class="kpi"><span>Zostatok na účte</span><b class="${s.money < 0 ? 'bad' : ''}">${eur(s.money)}</b><small>${s.money < 0 ? 'čerpáte kontokorent' : 'kladný zostatok'}</small></div>
   <div class="kpi"><span>Kontokorent</span><b>${eur(b.overdraft)}</b><small>úrok ${nf1.format(b.odRate * 100)} % p. a. z prečerpania</small></div>
   <div class="kpi"><span>Úvery a leasingy spolu</span><b>${eur(b.debt)}</b><small>${loans.length} úverov, ${s.leases.filter(l => l.left > 0).length} leasingov</small></div>
   <div class="kpi"><span>Úverový rámec</span><b>${eur(b.limit)}</b><small>podľa majetku ${eur(b.fleetValue)} a spoľahlivosti</small></div></div>
  <section class="card" style="margin-bottom:16px"><div class="hd"><h2>Štátna podpora rozvoja podnikania</h2></div><div class="bd">
   <div class="sum"><div><span>Nenávratný ročný príspevok</span><b>${eur(g.amount)}</b></div><div><span>Herný rok ${g.year}</span><b class="${g.claimed?'':'ok'}">${g.claimed?'Vyčerpaný':'Dostupný'}</b></div></div>
   <p class="hint">Raz za kalendárny herný rok, už od začiatku kariéry. Bez úrokov a splátok. Nevyčerpaný príspevok sa neprenáša do ďalšieho roka.</p>
   <button class="btn pri" data-a="development-grant" ${g.claimed?'disabled':''}>${g.claimed?'Príspevok vyčerpaný':'Požiadať o '+eur(g.amount)}</button>
   ${g.claimed?`<p class="hint">Ďalší príspevok od 1. 1. ${g.nextYear}.${g.claimedAt!=null?' Čerpané '+E.fmtDate(g.claimedAt)+'.':''}</p>`:''}</div></section>
  <div class="cols"><section class="card"><div class="hd"><h2>Úvery</h2></div><div class="bd np">${table([{ h: 'Úver', k: 'n' }, { h: 'Istina', k: 'a', num: true }, { h: 'Zostáva', k: 'l', num: true }, { h: 'Sadzba', k: 'r', num: true }, { h: 'Splátka', k: 'm', num: true }, { h: 'Splátky', k: 'p', num: true }, { h: '', k: 'x', act: true }],
    loans.map(l => ({ n: `<b>${esc(l.no)}</b><span class="sub">od ${E.fmtDate(l.start)}</span>`, a: eur(l.amount), l: `<b>${eur(l.left)}</b>`, r: nf2.format(l.rate * 100) + ' %', m: eur2(l.monthly), p: `${l.paid} / ${l.months}`, x: `<button class="btn sm" data-a="loan-repay" data-id="${l.id}">Splatiť</button>` })), { empty: 'Nemáte žiadny úver.' })}</div></section>
  <section class="card"><div class="hd"><h2>Žiadosť o úver</h2></div><div class="bd">
   <div class="field"><label class="f" for="loanA">Suma (€)</label><input id="loanA" type="number" min="5000" max="${b.limit}" step="1000" value="${st.amount}"><p class="hint">Najviac ${eur(b.limit)}${b.levelCap != null ? ` – na úrovni ${E.level()} banka požičia spolu najviac ${eur(E.LEVELS[E.level() - 1].loan)}` : ''}.</p></div>
   <div class="field"><label class="f" for="loanM">Doba splácania</label><select id="loanM">${[12, 24, 36, 48, 60, 84].map(m => `<option value="${m}" ${m === st.months ? 'selected' : ''}>${m} mesiacov</option>`).join('')}</select></div>
   <div class="sum"><div><span>Úroková sadzba</span><b>${nf2.format(rate * 100)} % p. a.</b></div><div><span>Mesačná splátka</span><b>${eur2(mon)}</b></div><div><span>Zaplatíte spolu</span><b>${eur(mon * st.months)}</b></div></div>
   <button class="btn pri" style="margin-top:12px" data-a="loan-take" ${b.limit >= 5000 ? '' : 'disabled'}>Požiadať o úver</button>
   <p class="hint" style="margin-top:8px">Splátky sa strhávajú 1. dňa v mesiaci. Predčasné splatenie s poplatkom 1 %.</p></div></section></div>
  ${(s.rentals || []).length ? `<section class="card" style="margin-top:16px"><div class="hd"><h2>Príjmy z prenájmu</h2></div><div class="bd np">${table([{ h: 'Nehnuteľnosť', k: 'n' }, { h: 'Mesačne', k: 'm', num: true }], s.rentals.map(r => ({ n: esc(r.n), m: eur(r.monthly) })))}</div></section>` : ''}`;
}


function trainModal(pid) {
  const p = E.P(pid), opts = E.trainOptions(p);
  const st = { k: opts[0] };
  openModal({ title: `Školenie – ${esc(p.n)}`, sub: `Oprávnenia: ${p.lic.join(', ')}`,
    body: () => `<div class="opts">${opts.map(k => { const c = D.TRAINING[k]; return `<label class="opt"><input type="radio" name="trn" value="${k}" ${st.k === k ? 'checked' : ''}><div class="grow"><div class="row sp"><b>${esc(c.n)}</b><b>${eur(c.price)}</b></div><span class="hint">${dni(c.days)} mimo práce${k === 'SAFE' ? ' · hodnotenie +1' : k === 'STROJ' ? ' · môže obsluhovať rýpadlá' : ''}</span></div></label>`; }).join('')}</div><p class="hint" style="margin-top:10px">Počas školenia zamestnanec nepracuje, mzda beží. Vyššie oprávnenie zvyšuje jeho trhovú mzdu – zvážte aj zvýšenie platu.</p>`,
    foot: () => `<button class="btn" data-a="mclose">Zrušiť</button><button class="btn pri" data-a="trn-go">Prihlásiť na školenie</button>`,
    change(t) { if (t.name === 'trn') st.k = t.value; drawModal(); },
    act(a) { if (a === 'trn-go') modalAct(() => E.train(pid, st.k)); } });
}

/* ---------- Dispečerský kalendár ---------- */
const CAL_STATUS={planned:'Naplánované',waiting:'Čaká',running:'Prebieha',done:'Hotovo',failed:'Nerealizované',cancelled:'Zrušené'};
const calDay=t=>Math.floor((t+360)/1440);
const calDayStart=d=>d*1440-360;
const calDateInput=t=>E.date(t).toISOString().slice(0,10);
const calDateTime=t=>E.date(t).toISOString().slice(0,16);
const calParse=s=>Math.round((Date.parse(s+'Z')-E.date(0).getTime())/60000);
const calTime=t=>E.date(t).toISOString().slice(11,16);
const calFmtDay=t=>new Intl.DateTimeFormat('sk-SK',{weekday:'short',day:'numeric',month:'numeric',timeZone:'UTC'}).format(E.date(t));
const calToday=()=>calDay(S().t);
const calFocus=()=>Number.isInteger(filters.calDay)?filters.calDay:calToday();
const calLive=x=>['planned','waiting','running'].includes(x.status);
function calResources(){
  const s=S();
  return [...s.vehicles.map(a=>['v:'+a.id,a.plate+' · '+E.assetName(a)]),...s.trailers.map(a=>['t:'+a.id,a.plate+' · '+E.assetName(a)]),...s.machines.map(a=>['m:'+a.id,E.assetName(a)+' · '+a.serial]),...s.staff.filter(p=>p.role!=='office').map(p=>['p:'+p.id,p.n])];
}
function calOptions(items,selected,empty='– vyberte –'){
  return (empty?'<option value="">'+esc(empty)+'</option>':'')+items.map(([v,n])=>`<option value="${esc(v)}" ${String(v)===String(selected)?'selected':''}>${esc(n)}</option>`).join('');
}
function calPlanCard(x,d=null){
  const tone=x.status==='waiting'||x.status==='failed'?'warn':x.status==='done'?'ok':x.status==='running'?'pri':'';
  const time=d==null?E.fmtT(x.start)+' – '+E.fmtT(x.end):calTime(Math.max(x.start,calDayStart(d)))+' – '+(x.end>=calDayStart(d+1)?'24:00':calTime(x.end));
  const allowEdit=['planned','waiting'].includes(x.status);
  const hv=x.kind==='service'&&x.serviceCity&&allowEdit?x.keys.find(k=>k.startsWith('v:')):null,home=hv?E.homeReturnStatus(E.V(+hv.slice(2))):null;
  return `<article class="cal-event ${x.status}" data-plan="${x.id}"><div class="row sp"><span class="cal-time">${time}</span>${badge(x.status==='contract'?'Zmluvná zmena':CAL_STATUS[x.status],tone)}</div><b>${esc(x.title)}</b>${x.place?`<span class="sub">${esc(x.place)}</span>`:''}<div class="cal-resources">${x.keys.map(k=>`<span>${esc(E.calResourceName(k))}</span>`).join('')}</div>
  ${x.actualStart!=null?`<span class="sub">Skutočný štart ${E.fmtT(x.actualStart)}${x.finished!=null?' · koniec '+E.fmtT(x.finished):''}${x.status==='running'&&S().t>x.end?' · <b class="warn">prekročený plán</b>':''}</span>`:''}
  ${home?.plan?.id===x.id?`<span class="sub">${home.atHQ?'Technika na centrále':home.auto?'Autodispečer: návrat s nákladom':'Návrat treba naplánovať ručne'}${!home.atHQ&&home.latest!=null?' · najneskôr vyraziť '+E.fmtT(home.latest):''}</span>`:''}
  ${x.reason?`<p class="cal-reason">${esc(x.reason)}</p>`:''}${x.note&&x.kind!=='block'?`<span class="sub">${esc(x.note)}</span>`:''}
  ${allowEdit||x.kind==='block'&&x.status==='running'?`<div class="row">${allowEdit?`<button class="btn sm" data-a="cal-edit" data-id="${x.id}">Upraviť</button>`:''}<button class="btn sm ghost" data-a="cal-cancel" data-id="${x.id}">${x.kind==='block'&&x.status==='running'?'Uvoľniť':'Zrušiť'}</button></div>`:''}</article>`;
}
function vCalendar(){
  const s=S(),plans=E.calendarPlans(),day=calFocus(),week=filters.calMode==='week',first=week?day-((day%7+7)%7):day,days=week?7:1,res=filters.calResource||'',status=filters.calStatus||'all';
  const visible=x=>(!res||x.keys.includes(res))&&(status==='all'||status==='live'&&(calLive(x)||x.status==='contract')||status===x.status);
  const contractItems=E.logisticsCalendar(calDayStart(first),calDayStart(first+days));
  const items=[...plans,...contractItems].filter(visible),matchDay=(x,d)=>x.start<calDayStart(d+1)&&x.end>calDayStart(d);
  const overdue=items.filter(x=>['waiting','running'].includes(x.status)&&x.end<=calDayStart(first));
  const actual=E.calendarActual().filter(x=>!res||x.keys.includes(res));
  const availability=calResources().filter(([key])=>!res||key===res).map(([key,name])=>{
    const [k,n]=key.split(':'),a=({v:E.V,t:E.T,m:E.MA,p:E.P})[k](+n);
    const next=plans.filter(x=>calLive(x)&&x.keys.includes(key)).sort((a,b)=>a.start-b.start)[0];
    const current=actual.find(x=>x.keys.includes(key));
    const lc=k==='v'?E.logisticsVehicle(a):k==='p'?E.logisticsDriver(a):null;
    const state=current?current.title:lc?'Zmluvná flotila – '+lc.client:k==='p'?a.absent?'Neprítomný':a.busy?'Obsadený':'Voľný':E.statusText(a);
    return {n:'<b>'+esc(name)+'</b>',s:badge(state,current?'pri':'')+(current?.end!=null?'<span class="sub">Do '+E.fmtT(current.end)+'</span>':''),p:next?esc(next.title)+'<span class="sub">'+E.fmtT(next.start)+' · '+CAL_STATUS[next.status]+'</span>':'–'};
  });
  const stats=[['Rezervácie',plans.filter(x=>x.status==='planned').length],['Čakajúce',plans.filter(x=>x.status==='waiting').length],['Prebiehajúce',plans.filter(x=>x.status==='running').length],['Voľné vozidlá',s.vehicles.filter(v=>!E.vehicleIssue(v)&&!E.calendarGuard(['v:'+v.id])).length]];
  return `<div class="vh"><div><h1>Dispečerský kalendár</h1><p>Plán práce a dostupnosť techniky</p></div><button class="btn pri" data-a="cal-new">Nový plán</button></div>
  <div class="kpis">${stats.map(([n,v])=>`<div class="kpi"><span>${n}</span><b>${v}</b></div>`).join('')}</div>
  <section class="card cal-board"><div class="hd cal-toolbar"><div class="row cal-period"><button class="btn sm" data-a="cal-prev" aria-label="Predchádzajúce obdobie">‹</button><button class="btn sm" data-a="cal-now">Dnes</button><button class="btn sm" data-a="cal-next" aria-label="Nasledujúce obdobie">›</button><label class="cal-date-label">Dátum <input type="date" id="cal-date" value="${calDateInput(calDayStart(day))}"></label></div><div class="row"><button class="btn sm ${week?'':'pri'}" data-a="cal-mode" data-v="day" aria-pressed="${!week}">Deň</button><button class="btn sm ${week?'pri':''}" data-a="cal-mode" data-v="week" aria-pressed="${week}">Týždeň</button></div>
  </div><div class="cal-filters"><label>Zdroj<select id="cal-resource-filter">${calOptions([['','Všetky zdroje'],...calResources()],res,'')}</select></label><label>Stav<select id="cal-status-filter">${calOptions([['all','Všetky stavy'],['live','Otvorené plány'],...Object.entries(CAL_STATUS)],status,'')}</select></label></div>
  <div class="cal-days ${week?'week':'day'}">${Array.from({length:days},(_,i)=>{const d=first+i,rows=items.filter(x=>matchDay(x,d)).sort((a,b)=>a.start-b.start||a.id-b.id);return `<section class="cal-day ${d===calToday()?'today':''}"><header><b>${calFmtDay(calDayStart(d))}</b><button class="btn sm ghost" data-a="cal-add-day" data-id="${d}" aria-label="Naplánovať ${calFmtDay(calDayStart(d))}">+</button></header>${rows.map(x=>calPlanCard(x,d)).join('')||'<p class="cal-empty">Voľný plán</p>'}</section>`;}).join('')}</div></section>
  ${overdue.length?`<section class="card" style="margin-top:14px"><div class="hd"><h2>Nedokončené zo staršieho obdobia</h2></div><div class="bd cal-actual">${overdue.map(x=>calPlanCard(x)).join('')}</div></section>`:''}
  <section class="card" style="margin-top:14px"><div class="hd"><h2>Aktuálne nasadenie</h2><span class="sub">Podľa skutočného stavu hry</span></div><div class="bd cal-actual">${actual.map(x=>`<div class="cal-live"><b>${esc(x.title)}</b><span class="sub">${esc(x.place)}${x.end!=null?' · odhad do '+E.fmtT(x.end):' · do dokončenia práce'}</span><div class="cal-resources">${x.keys.map(k=>`<span>${esc(E.calResourceName(k))}</span>`).join('')}</div></div>`).join('')||'<p class="mute">Žiadne aktívne nasadenie pre tento filter.</p>'}</div></section>
  <section class="card" style="margin-top:14px"><div class="hd"><h2>Dostupnosť zdrojov</h2></div><div class="bd np">${table([{h:'Zdroj',k:'n'},{h:'Teraz',k:'s',mobileWide:true},{h:'Najbližšia rezervácia',k:'p',mobileWide:true}],availability,{empty:'Zatiaľ bez zdrojov.'})}</div></section>
  <p class="hint" style="margin-top:10px">Čas v kalendári je herný. Rezervácia zabráni prekrytiu plánov. Ak sa práca predĺži, ďalší plán počká na uvoľnenie zdroja; nespustí sa druhé nasadenie. Čas ukončenia je plánovaný odhad, nie príkaz ukončiť stavbu.</p>`;
}
function openCalendarEdit(id){
  const x=E.calendarPlans().find(p=>p.id===id);
  if(x?.task==='bundle'){const [k,i]=x.resource.split(':');workshopBundleModal({v:'vehicle',t:'trailer',m:'machine'}[k],+i,id);}
  else calendarModal({id});
}
function calendarModal(seed={}){
  const s=S(),old=seed.id?E.calendarPlans().find(x=>x.id===seed.id):null;
  if(seed.id&&!old)return;
  const start=Math.max(Math.ceil((s.t+1)/15)*15,calDayStart(seed.day??calFocus())+420);
  const st=old?{...old,transport:{...old.transport},units:old.units.map(u=>({...u})),hours:(old.end-old.start)/60,start:old.start>s.t?old.start:Math.ceil((s.t+1)/15)*15}:{kind:seed.kind||'move',start,hours:seed.hours||4,task:seed.task||'service',source:seed.source||'auto',serviceCity:seed.serviceCity,vid:seed.vid||null,did:seed.did||null,did2:null,mid:seed.mid||null,opId:seed.opId||null,to:s.company.hq,offerId:seed.offerId||null,pid:seed.pid||null,phase:seed.phase??0,resource:seed.resource||null,note:'',transport:{method:'external',vid:null,did:null},units:[]};
  const select=(id,label,rows,value,empty='– vyberte –')=>`<label class="cal-form-field" for="${id}">${esc(label)}<select id="${id}">${calOptions(rows,value,empty)}</select></label>`;
  const staff=(v,o)=>s.staff.filter(p=>p.role!=='office'&&(!v||E.hasLic(p,D.CATS[v.cat].lic))&&(!o?.adr||p.lic.includes('ADR')));
  const driverRows=(v,o)=>staff(v,o).map(p=>[p.id,p.n+(p.busy?' · obsadený':p.absent?' · neprítomný':'')]);
  const pickDriver=(v)=>v?.drv&&E.P(v.drv)?v.drv:staff(v)[0]?.id||null;
  const vehRows=a=>a.map(v=>[v.id,v.plate+' · '+E.assetName(v)+' · '+E.statusText(v)]);
  const machRows=a=>a.map(m=>[m.id,E.assetName(m)+' · '+E.statusText(m)]);
  const cities=E.CITY_IDS.map(c=>[c,cn(c)]);
  const phases=()=>s.projects.filter(p=>p.status==='active').flatMap(p=>p.phases.filter(ph=>ph.k===st.kind&&E.phaseAvailable(p,ph)).map(ph=>[p.id+':'+ph.i,p.n+' · '+cn(p.city)+' · '+ph.n]));
  const choose=(rows,v)=>rows.some(r=>String(r[0])===String(v))?v:rows[0]?.[0]??null;
  const transport=(m,operator)=>{
    if(!m)return '';
    const opts=E.machineTransportOptions(m).map(x=>[x.method+(x.vid?':'+x.vid:''),x.n]);
    let sel=st.transport.method+(st.transport.vid&&st.transport.method==='own'?':'+st.transport.vid:'');
    sel=choose(opts,sel)||'external';const [method,vid]=sel.split(':');st.transport.method=method;st.transport.vid=+vid||null;
    let h=select('cal-transport','Spôsob presunu',opts,sel,'');
    if(method==='own'){
      const v=E.V(st.transport.vid),rows=driverRows(v).filter(([id])=>id!==st.opId);st.transport.did=choose(rows,st.transport.did||pickDriver(v));h+=select('cal-carrier','Vodič prepravníka',rows,st.transport.did);
    }else if(method==='self'&&!operator){const rows=s.staff.filter(E.isOp).map(p=>[p.id,p.n]);st.transport.did=choose(rows,st.transport.did||m.op);h+=select('cal-carrier','Strojník',rows,st.transport.did);}
    return h;
  };
  function suggestion(){
    const v=E.V(st.vid),m=E.MA(st.mid),driver=E.P(st.did),o=old?.offer||(st.kind==='order'?s.market.orders.find(o=>o.id===st.offerId):s.market.sites.find(o=>o.id===st.offerId));
    const p=E.P_(st.pid),ph=p?.phases[st.phase],loc=a=>a?.city||s.company.hq;
    let minutes=0;
    if(st.kind==='order'&&v&&o)minutes=E.estimate({...v,city:loc(v)},driver,o,E.P(st.did2)).time*1.25+30;
    if(st.kind==='move'&&v)minutes=E.km(loc(v),st.to)/E.speedOf(v)*90+30;
    if(st.kind==='machine'&&m)minutes=E.km(loc(m),st.to)/(st.transport.method==='self'?E.model(m).drive:55)*90+240;
    if(st.kind==='service'&&st.resource){const [k,i]=st.resource.split(':'),a=({v:E.V,t:E.T,m:E.MA})[k]?.(+i);if(a){const q=E.plannedMaintenanceQuote(({v:'vehicle',t:'trailer',m:'machine'})[k],+i,st.task||'service',st.source==='stock'?'local':st.source||'auto',st.serviceCity);minutes=q.error?D.CATS[a.cat].svcH*60:q.minutes;}}
    if(st.kind==='site'&&o)minutes=(o.days*7/5+1)*1440;
    if(st.kind==='material'&&v&&ph)minutes=(E.km(loc(v),ph.from)+E.km(ph.from,p.city))/E.speedOf(v)*90+60;
    if(st.kind==='dig'&&m&&ph){const work=(ph.qty-ph.done)/(ph.unit==='m3'?E.machineOutput(m):1)*60;minutes=E.projectWorkEnd(p,work,st.start)-st.start+Math.max(0,E.km(loc(m),p.city)/35*60+120);}
    if(st.kind==='haul'&&v&&ph){const work=ph.unit==='m3'?(ph.qty-ph.done)/Math.max(1,E.tipperCapacity(v))*(E.soilHandling(v).loading+E.soilHandling(v).unloading+120*p.earthwork.distance/45): (ph.qty-ph.done)*60;minutes=E.projectWorkEnd(p,work,st.start)-st.start+120;}
    return Number.isFinite(minutes)&&minutes>0?Math.min(720,Math.max(.25,Math.ceil(minutes/15)/4)):null;
  }
  function details(){
    let h='',o=null,p=null,ph=null;
    if(st.kind==='order'||st.kind==='site'){
      const source=old?.offer?[old.offer]:(st.kind==='order'?s.market.orders.filter(x=>!x.contractId&&!x.projectId):s.market.sites);
      const rows=source.map(x=>[x.id,(x.title||x.kind)+' · '+(x.from?cn(x.from)+' → ':'')+cn(x.to||x.city)+' · do '+E.fmtT(old?(old.kind==='order'?old.due:old.offer.startBy):x.exp)]);
      st.offerId=choose(rows,st.offerId);o=source.find(x=>x.id===st.offerId);h+=select('cal-offer','Zákazka',rows,st.offerId);
      if(o)h+=`<p class="hint">Cena ${eur(o.pay||o.value)} · ${st.kind==='order'?'preprava do '+o.dh+' h':'nástup do '+E.fmtT(o.startBy)+' · '+o.days+' dní'}.</p>`;
    }
    if(['dig','haul','material'].includes(st.kind)){
      const rows=phases(),val=choose(rows,st.pid+':'+st.phase);
      if(val){[st.pid,st.phase]=val.split(':').map(Number);p=E.P_(st.pid);ph=p?.phases[st.phase];}
      else {st.pid=null;st.phase=0;}
      h+=select('cal-phase','Projekt a fáza',rows,val);
    }
    if(['order','move','haul','material'].includes(st.kind)){
      const cargo=st.kind==='order'?o:st.kind==='material'&&ph?{eq:ph.eq,w:ph.w}:null;
      const vs=s.vehicles.filter(v=>!E.winterBound(v)&&(st.kind==='haul'?E.haulTipper(v):cargo?E.equipOf(v).eq.includes(cargo.eq)&&E.equipOf(v).pay>=cargo.w:st.kind==='move'));
      const rows=vehRows(vs);st.vid=choose(rows,st.vid);const v=E.V(st.vid);st.did=choose(driverRows(v,cargo),st.did||pickDriver(v));h+=select('cal-vehicle','Vozidlo / súprava',rows,st.vid)+select('cal-driver','Vodič',driverRows(v,cargo),st.did);
      if(st.kind==='order'&&o?.km>=250){const crew=driverRows(v,cargo).filter(([id])=>id!==st.did);h+=select('cal-driver2','Druhý vodič (voliteľné)',crew,st.did2,'Bez druhého vodiča');}else st.did2=null;
    }
    if(st.kind==='site'&&o?.need==='tipper'){
      const vs=s.vehicles.filter(v=>E.haulTipper(v)&&!E.winterBound(v)),rows=vehRows(vs);
      while(st.units.length<o.units){const v=vs.find(v=>!st.units.some(u=>u.vid===v.id));st.units.push({vid:v?.id||null,did:pickDriver(v)});}
      st.units=st.units.slice(0,o.units);
      h+=st.units.map((u,i)=>select('cal-unit-'+i,'Sklápač '+(i+1),rows,u.vid)+select('cal-unit-driver-'+i,'Vodič sklápača '+(i+1),driverRows(E.V(u.vid)),u.did)).join('');
    }
    if(['dig','machine'].includes(st.kind)||st.kind==='site'&&o&&o.need!=='tipper'){
      const need=ph?.need||o?.need,ms=s.machines.filter(m=>!need||E.machineFit(m,need,o?.attachment)),rows=machRows(ms);st.mid=choose(rows,st.mid);const m=E.MA(st.mid);
      h+=select('cal-machine','Stroj',rows,st.mid);
      const operator=st.kind!=='machine';
      if(operator){const ops=s.staff.filter(p=>m?E.machineOperator(p,m):E.isOp(p)&&!p.rentalMachine).map(p=>[p.id,p.n]);st.opId=choose(ops,st.opId||m?.op);h+=select('cal-operator','Strojník',ops,st.opId);}
      else st.opId=null;
      h+=transport(m,operator);
    }
    if(st.kind==='move'||st.kind==='machine'){st.to=choose(cities,st.to);h+=select('cal-to','Cieľ presunu',cities,st.to);}
    if(st.kind==='block'||st.kind==='service'){
      const rs=calResources().filter(([key])=>st.kind==='block'||!key.startsWith('p:'));st.resource=choose(rs,st.resource);
      h+=select('cal-resource','Rezervovaný zdroj',rs,st.resource);
      if(st.kind==='service'&&st.resource){const [k,i]=st.resource.split(':'),a=({v:E.V,t:E.T,m:E.MA})[k]?.(+i);if(a){
        const tasks=E.plannedMaintenanceOptions(a).map(x=>[x.key,x.n]);st.task=choose(tasks,st.task||'service');st.source=st.source||'auto';
        const assigned=a.plantId!=null||k==='t'&&E.V(a.on)?.plantId!=null;
        if(st.serviceCity===undefined)st.serviceCity=assigned?null:k==='v'||k==='t'&&a.on||st.source==='stock'?s.company.hq:null;
        if(st.source==='stock')st.serviceCity=s.company.hq;
        h+=select('cal-maint-task','Servisný úkon',tasks,st.task,'');
        if(st.task!=='stk')h+=select('cal-maint-source','Zdroj dielov',workSourceRows(st.task.startsWith('tyre:')?'tyre':'part',st.serviceCity===s.company.hq),st.source,'');
        h+=select('cal-service-city','Miesto servisu',[[s.company.hq,'Centrála – '+cn(s.company.hq)],...(st.source==='stock'&&st.task!=='stk'?[]:[['current','V meste, kde bude technika']])],st.serviceCity||'current','');
        const q=E.plannedMaintenanceQuote(({v:'vehicle',t:'trailer',m:'machine'})[k],+i,st.task,st.source,st.serviceCity);
        h+=q.error?`<p class="hint">${esc(q.error)} Plán počká na dostupnosť dielu.</p>`:`<p class="hint">Odhad platby ${workCurrency(q.cash)} · odstávka ${dur(q.minutes)}.</p>`;
        if(assigned)h+='<p class="hint">Pridelenie k závodu zostane zachované. Bez skladových dielov sa servis vykoná v meste, kde bude technika voľná.</p>';else if(st.serviceCity===s.company.hq)h+=`<p class="hint">${k==='v'||k==='t'&&a.on?'Autodispečer pri aktívnom automatickom prideľovaní uprednostní náklad smerom domov a stráži čas návratu.':'Stroj alebo odpojený náves treba dopraviť na centrálu samostatne.'}</p>`;
      }}
    }
    return h;
  }
  openModal({wide:true,title:old?'Upraviť plán':'Nový plán',sub:'Dispečerský kalendár · herný čas',body:()=>`<div class="cal-form">${old?`<p><b>${esc(E.CAL_KINDS[st.kind])}</b></p>`:select('cal-kind','Typ práce',Object.entries(E.CAL_KINDS),st.kind,'')}
    <div class="grid2"><label class="cal-form-field" for="cal-start">Začiatok<input type="datetime-local" id="cal-start" min="${calDateTime(s.t+1)}" value="${calDateTime(st.start)}"></label><label class="cal-form-field" for="cal-hours">Rezervované trvanie (h)<input type="number" id="cal-hours" min="0.25" max="720" step="0.25" value="${st.hours}"></label></div>
    ${details()}${suggestion()!=null?`<div class="row sp"><span class="hint">Odhad obsadenia: ${dur(suggestion()*60)}</span><button class="btn sm" data-a="cal-estimate">Použiť odhad</button></div>`: ''}<label class="cal-form-field" for="cal-note">Poznámka (voliteľné)<input id="cal-note" maxlength="120" value="${esc(st.note)}"></label>
    <p class="hint">${st.kind==='block'?'Zdroj sa po uvoľnení vyhradí na zadaný čas.':st.kind==='order'||st.kind==='site'?'Ponuka sa rezervuje hneď a zmizne z trhu; práca sa prijme a vypraví v naplánovanom čase.':'Práca sa spustí v naplánovanom čase, len ak bude technika a obsluha dostupná.'} Trvanie slúži na kontrolu konfliktov; skutočný koniec sa môže posunúť.</p></div>`,foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="cal-save">Uložiť plán</button>',
    change(t){
      if(t.id==='cal-start'){const n=calParse(t.value);if(Number.isFinite(n))st.start=n;return;}
      if(t.id==='cal-hours'){st.hours=+t.value;return;}if(t.id==='cal-note'){st.note=t.value;return;}
      if(t.id==='cal-kind'){st.kind=t.value;st.vid=st.did=st.did2=st.mid=st.opId=st.offerId=st.pid=st.resource=null;st.units=[];st.transport={method:'external'};st.task='service';st.source='auto';st.serviceCity=undefined;}
      else if(t.id==='cal-offer'){st.offerId=+t.value;st.vid=st.did=st.mid=st.opId=null;st.units=[];}
      else if(t.id==='cal-phase'){const [p,i]=t.value.split(':').map(Number);st.pid=p;st.phase=i;}
      else if(t.id==='cal-vehicle'){st.vid=+t.value||null;st.did=pickDriver(E.V(st.vid));}
      else if(t.id==='cal-driver')st.did=+t.value||null;
      else if(t.id==='cal-driver2')st.did2=+t.value||null;
      else if(t.id==='cal-machine'){st.mid=+t.value;st.opId=E.MA(st.mid)?.op||null;st.transport={method:'external'};}
      else if(t.id==='cal-operator')st.opId=+t.value||null;
      else if(t.id==='cal-transport'){const [method,v]=t.value.split(':');st.transport={method,vid:+v||null,did:null};}
      else if(t.id==='cal-carrier')st.transport.did=+t.value||null;
      else if(t.id==='cal-resource'){st.resource=t.value;st.task='service';}
      else if(t.id==='cal-maint-task'){st.task=t.value;st.source='auto';}
      else if(t.id==='cal-maint-source')st.source=t.value;
      else if(t.id==='cal-service-city')st.serviceCity=t.value==='current'?null:t.value;
      else if(t.id==='cal-to')st.to=t.value;
      else if(t.id.startsWith('cal-unit-driver-'))st.units[+t.id.split('-').pop()].did=+t.value||null;
      else if(t.id.startsWith('cal-unit-')){const u=st.units[+t.id.split('-').pop()];u.vid=+t.value||null;u.did=pickDriver(E.V(u.vid));}
      drawModal();
    },act(a){if(a==='cal-estimate'){const h=suggestion();if(h!=null){st.hours=h;drawModal();}return;}if(a==='cal-save')modalAct(()=>{const t=calParse($('#cal-start').value),h=Number($('#cal-hours').value);if(!Number.isFinite(t)||!Number.isFinite(h)||h<.25||h>720)return 'Vyberte platný začiatok a trvanie 0,25 až 720 h.';st.start=t;st.hours=h;st.note=$('#cal-note').value;const r=E.saveCalendar({...st,end:t+Math.round(h*60)},old?.id??null);if(!r){filters.calDay=calDay(t);location.hash='kalendar';}return r;});}});
}



/* ---------- autobusová doprava, linky a infraštruktúra ---------- */
function busCityOptions(){return E.busBaseCities().map(city=>'<option value="'+esc(city)+'">'+esc(cn(city))+'</option>').join('');}
function busSpec(b){const m=D.BUS_MODELS[b.model];return {cat:'bus',id:b.model,cls:m.shape||b.model,face:m.face||'standard',color:S().company.color||'#1976d2',ini:S().company.name.slice(0,3),length:m.length};}
function busTimetable(r,pm){const slots=E.busSlots(r,pm);return (E.busLong(r)?'Po · ':r.workdays?'Po–Pi · ':'Denne · ')+slots.map(s=>String(Math.floor(s.minute/60)).padStart(2,'0')+':'+String(s.minute%60).padStart(2,'0')).join(', ');}
function busBuyModal(model,rent=false,dealerId=null){
  const m=D.BUS_MODELS[model];if(!m)return;
  const d=dealerId&&D.BUS_DEALERS.find(x=>x.id===dealerId),quote=d?E.busDealerQuote(d.id,model,rent):{price:rent?E.busLeasePrice(model):m.price};if(quote.error)return;
  const price=quote.price,p=S().passenger,bases=E.busBaseCities();
  openModal({title:(rent?'Prenájom ':'Nákup ')+esc(m.n),sub:d?esc(d.n)+' · '+esc(cn(d.city)):'Autobusová doprava',body:()=>view3(shopBusModel(model),{ini:'',color:'#315d88'})+'<dl class="dl"><dt>Kapacita</dt><dd>'+m.capacity+' cestujúcich · '+m.seats+' sedadiel</dd><dt>Dĺžka</dt><dd>'+m.length+' m</dd><dt>Spotreba</dt><dd>'+m.litres+' l/100 km</dd><dt>'+(rent?'Nájom na 30 dní':'Cena')+'</dt><dd><b>'+eur(price)+'</b></dd></dl>'+(rent?'<p class="hint">Platba vopred, bez odkúpenia. Predĺženie posledných 7 dní pred koncom; po skončení sa vozidlo vráti.</p>':'')+(!p?.licensed?'<p class="warn">Pred kúpou získajte autobusovú licenciu v časti Autobusy.</p>':'')+'<label class="f" for="bus-city">Cieľová základňa</label><select id="bus-city">'+busCityOptions()+'</select>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="bus-ok" '+(!p?.licensed||!bases.length||S().money<price?'disabled':'')+'>'+(rent?'Prenajať':'Kúpiť')+'</button>',act(a){if(a==='bus-ok')modalAct(()=>E.busBuy(model,$('#bus-city').value,rent,dealerId));}});
}
function usedBusModal(u){
  const m=shopBusModel(u.model),p=S().passenger,bases=E.busBaseCities();
  openModal({title:esc(m.n)+' ('+u.year+')',sub:'Autobazár · '+esc(cn(u.city)),
    body:()=>view3(m,{ini:'',color:'#64748b'})+'<dl class="dl"><dt>Rok</dt><dd>'+u.year+'</dd><dt>Najazdené</dt><dd>'+kmf(u.odo)+'</dd><dt>Servisný interval</dt><dd>'+u.wear+' %</dd><dt>Kapacita</dt><dd>'+m.capacity+' cestujúcich · '+m.seats+' sedadiel</dd><dt>Cena</dt><dd><b>'+eur(u.price)+'</b></dd></dl>'+(!p?.licensed?'<p class="warn">Najprv získajte licenciu v časti Autobusy.</p>':'')+'<p class="hint">Prevzatie v cieľovej základni je zahrnuté v cene.</p><label class="f" for="bus-city">Cieľová základňa</label><select id="bus-city">'+busCityOptions()+'</select>',
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="bus-used-ok" '+(!p?.licensed||!bases.length||S().money<u.price?'disabled':'')+'>Kúpiť za '+eur(u.price)+'</button>',
    act(a){if(a==='bus-used-ok')modalAct(()=>E.buyUsedBus(u.id,$('#bus-city').value));}});
}
function openMapAt(p,z){
  if(!p)return;
  if(view==='mapa'){mapPendingFocus=null;render();mapView.focus(p,z);}
  else{mapPendingFocus={p,z};location.hash='mapa';}
}
function focusBusMap(id){
  const bus=S().passenger?.fleet.find(x=>x.id===id);if(!bus)return;
  filters.mapF='buses';mapSel={k:'bus',id};const q=E.busMapState(bus);
  if(q)openMapAt(q.p,q.path?.loop||!q.active?14:6);
}
function busFleetModal(id){
  const b=S().passenger?.fleet.find(x=>x.id===id);if(!b)return;const m=shopBusModel(b.model);
  openModal({title:esc(m.n)+' #'+b.id,body:()=>view3(m,busSpec(b))+'<dl class="dl"><dt>Základňa</dt><dd>'+esc(cn(b.city))+'</dd><dt>Najazdené</dt><dd>'+kmf(b.km)+'</dd><dt>Servisný interval</dt><dd>'+kmf(b.serviceKm)+' / '+kmf(m.serviceKm)+'</dd><dt>Stav</dt><dd>'+esc(E.busStatus(b))+'</dd><dt>Účtovná hodnota</dt><dd>'+eur(E.busValue(b))+'</dd></dl>',foot:()=>'<button class="btn" data-a="bus-map">Zobraziť na mape</button><button class="btn pri" data-a="mclose">Hotovo</button>',act(a){if(a==='bus-map'){closeModal();focusBusMap(id);}}});
}
function busHireModal(){
  openModal({title:'Prijať vodiča autobusu',body:()=>'<p>Herný vodič s oprávnením D. Nábor '+eur(D.BUS_HIRE)+' · mesačná mzda '+eur(D.BUS_WAGE)+'.</p><label class="f" for="bus-city">Domovské depo</label><select id="bus-city">'+busCityOptions()+'</select>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="bus-ok">Prijať</button>',act(a){if(a==='bus-ok'){const city=$('#bus-city').value;modalAct(()=>E.busHire(city));}}});
}
function busSignModal(routeId){
  const r=E.busRoute(routeId);if(!r)return;
  const p=E.busState(),usedBus=new Set(p.lines.map(l=>l.bus)),usedDriver=new Set(p.lines.flatMap(l=>[l.am,l.pm]));
  const fleet=p.fleet.filter(b=>b.city===r.city&&!usedBus.has(b.id)&&b.serviceUntil==null&&b.serviceKm<D.BUS_MODELS[b.model].serviceKm&&E.busFits(r,D.BUS_MODELS[b.model]));
  const drivers=p.drivers.filter(d=>d.city===r.city&&!usedDriver.has(d.id));
  const options=drivers.map(d=>'<option value="'+d.id+'">'+esc(d.name)+'</option>').join('');
  const two=!E.busLong(r)&&E.busKind(r)!=='charter',tender=E.busTender(r),round=E.busTenderWindow(r);
  const values=()=>({bid:+($('#bus-asset')?.value||fleet[0]?.id),am:+($('#bus-am')?.value||drivers[0]?.id),pm:$('#bus-pm')?.value?+$('#bus-pm').value:null,factor:tender?Number($('#bus-bid')?.value||88)/100:1});
  const refresh=()=>{
    const v=values(),q=E.busLineQuote(routeId,v.bid,v.am,v.pm,v.factor),el=$('#bus-quote'),submit=$('#modal [data-a=bus-ok]');
    if(submit)submit.disabled=!!q.error;
    if(!el)return;
    if(q.error){el.textContent=q.error;return;}
    const fixed=(q.wages+q.insurance+q.rent)*7,variable=(q.fuel+q.fees+q.maintenance)*q.activeDays,rev=(q.tickets+q.subsidy)*q.activeDays;
    el.textContent=E.busKind(r)==='charter'?'Cena zájazdu '+eur(q.tickets)+' · priame náklady '+eur(q.fuel+q.fees+q.maintenance)+' + bežné mzdy, poistné a prípadný nájom.':q.runs+' obratov / prevádzkový deň · '+q.activeDays+' dní/týž. · odhad tržieb '+eur(rev)+' / týž. · náklady '+eur(fixed+variable)+' · marža pred odpismi '+eur(rev-fixed-variable)+'.';
  };
  openModal({title:tender?'Ponuka do výberového konania':E.busKind(r)==='charter'?'Objednať zájazd':'Prideliť autobusovú linku',sub:esc(D.BUS_TYPES[E.busKind(r)]+' · '+cn(r.city)+' · '+r.n),body:()=>busTimeBar(round,'Uzávierka tendra')+'<p>'+kmf(r.length||r.km)+' na celý obrat · '+dur(r.duration)+' vrátane obratu a modelových prestávok</p><p class="hint">'+esc(busTimetable(r,two))+(E.busLong(r)?' · jeden viacdenný turnus, minimálne 24 h odpočinku po návrate.':' · obrat končí v domovskom depe.')+'</p><label class="f" for="bus-asset">Autobus</label><select id="bus-asset">'+fleet.map(b=>'<option value="'+b.id+'">'+esc(D.BUS_MODELS[b.model].n)+' #'+b.id+'</option>').join('')+'</select><label class="f" for="bus-am">Vodič D / prvá zmena</label><select id="bus-am">'+options+'</select>'+(two?'<label class="f" for="bus-pm">Druhá zmena</label><select id="bus-pm"><option value="">Bez druhej zmeny</option>'+options+'</select>':'')+(tender?'<label class="f" for="bus-bid">Ponuka (% základnej sadzby, 80–100)</label><input id="bus-bid" type="number" min="80" max="100" step="1" value="88"><p class="hint">Fiktívna verejná objednávka na 90 dní. Konkurenčná hranica závisí od reputácie. Po výhre sa sadzba nemení.</p>':'')+'<p class="hint">'+(r.charterPay?'Zmluvná cena '+eur(r.charterPay):'Spiatočný lístok '+eur2(r.fare)+(r.subsidy?' · objednávka '+eur2(r.subsidy)+'/km':'') )+'</p><p id="bus-quote"></p>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="bus-ok" '+(!fleet.length||!drivers.length?'disabled':'')+'>'+(tender?'Podať ponuku':r.charterPay?'Potvrdiť zájazd':'Spustiť linku')+'</button>',act(a){if(a==='bus-ok'){const v=values();modalAct(()=>{const error=E.busSign(routeId,v.bid,v.am,v.pm,v.factor,round?.end);if(!error){tabs.autobusy='lines';filters.busStatus='all';}return error;});}},change:refresh});refresh();
}
function busCustomModal(international=false){
  const cities=E.busBaseCities().filter(c=>international||!E.isForeign(c)),opt=cities.map(c=>'<option value="'+esc(c)+'">'+esc(cn(c))+'</option>').join('');
  openModal({title:international?'Vlastná medzinárodná linka':'Vlastná medzimestská linka',body:()=>'<label class="f" for="bus-origin">Východiskové depo</label><select id="bus-origin">'+opt+'</select><label class="f" for="bus-dest">Cieľ</label><select id="bus-dest">'+cityOptions('',null,international)+'</select><label class="f" for="bus-start">Prvý odchod (06–10 h)</label><input id="bus-start" type="number" min="6" max="10" value="6"><label class="f" for="bus-headway">Interval v minútach (60–480)</label><input id="bus-headway" type="number" min="60" max="480" step="30" value="240"><label class="f" for="bus-fare">Cena spiatočného lístka (€)</label><input id="bus-fare" type="number" min="1" max="'+(international?120:40)+'" step=".1" value="6"><label><input id="bus-workdays" type="checkbox" checked> Len pracovné dni</label><p class="hint">Simulátor overí dĺžku obratu, prestávku a koniec zmeny. Vlastné komerčné linky bez verejnej dotácie.</p>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="bus-ok" '+(!cities.length?'disabled':'')+'>Vytvoriť linku</button>',act(a){if(a==='bus-ok')modalAct(()=>E.busCustom($('#bus-origin').value,$('#bus-dest').value,+$('#bus-start').value,+$('#bus-headway').value,+$('#bus-fare').value,$('#bus-workdays').checked,international));}});
}
function busStopsModal(id){
  const r=E.busRoute(id);if(!r)return;
  openModal({title:'Zastávky – '+esc(r.n),body:()=>'<p class="hint">Modelové zastávky na trase, čas od začiatku obratu vrátane plánovaných prestávok.</p>'+table([{k:'n',h:'Zastávka'},{k:'km',h:'Km'},{k:'t',h:'Od odchodu'}],E.busStops(r).map(z=>({n:esc(z.name),km:kmf(z.km),t:dur(z.minute)}))),foot:()=>'<button class="btn" data-a="mclose">Zavrieť</button>'});
}
function busBoardModal(){
  let city=S().company.hq;
  openModal({wide:true,title:'Odchodová tabuľa – nasledujúcich 24 hodín',body:()=>'<label class="f">Mesto</label><select id="bus-board-city">'+cityOptions(city,null,true)+'</select><p class="hint">Plánované časy zastavenia vlastných pridelených liniek, nie živé predpovede meškania.</p>'+table([{k:'t',h:'Čas'},{k:'l',h:'Linka'},{k:'s',h:'Zastávka'}],E.busStationBoard(city).map(z=>({t:E.fmtT(z.time),l:esc(z.line),s:esc(z.stop)})),{empty:'V tomto meste nie sú plánované zastavenia.'}),foot:()=>'<button class="btn" data-a="mclose">Zavrieť</button>',change(t){if(t.id==='bus-board-city'){city=t.value;drawModal();}}});
}
function busInfraPanel(city=null){
  const p=E.busState(),cities=city?[city]:E.busBaseCities();
  if(!p.licensed||!cities.length)return '';
  return '<section class="card"><div class="bd"><h3>Autobusové depá a stanice</h3><p class="hint">Depo: servis o 20 % lacnejší a 2 h namiesto 4 h. Stanica: vlastné odchody bez staničného poplatku, tržby z externých spojov.</p></div>'+cities.map(c=>'<div class="bd" style="border-top:1px solid var(--line)"><b>'+esc(cn(c))+'</b>'+Object.entries(D.BUS_INFRA).map(([k,m])=>{const f=p.facilities.find(f=>f.city===c&&f.type===k);return '<div class="row wrap sp" style="margin-top:8px"><div><b>'+esc(m.n)+'</b><span class="sub">'+(f?(f.readyAt>S().t?'Výstavba do '+E.fmtDate(f.readyAt):'Otvorené · '+m.bays+' miest / stanovíšť')+(k==='terminal'&&f.readyAt<=S().t?' · tržby '+eur(f.externalRevenue):''):eur(m.price)+' · '+m.days+' dní · '+eur(m.upkeep)+'/mes.')+'</span></div>'+(!f?'<button class="btn sm pri" data-a="bus-build" data-city="'+esc(c)+'" data-v="'+k+'" '+(S().money<m.price?'disabled':'')+'>Postaviť</button>':'')+'</div>';}).join('')+'</div>').join('')+'</section>';
}
function busDepartureInfo(b,l,state){
  const m=D.BUS_MODELS[b.model],due=b.serviceKm>=m.serviceKm&&b.serviceUntil==null;
  let html='';
  if(state?.next!=null)html+='<p>'+(state.reason?'Blokovaný odchod podľa plánu · ':'Najbližší odchod · ')+E.fmtT(state.next)+
    (state.reason?' · '+esc(state.reason):E.busReservations(l)?' · odhad rezervácií '+E.busReservations(l):'')+'</p>';
  if(due&&!l?.trip){
    const q=E.busServiceQuote(b.id),budget=E.busMaintenanceInfo();
    const reason=!E.busFacilityReady(b.city,'depot')?'V meste chýba hotové depo.':
      !budget.enabled?'Automatická údržba je vypnutá.':q.price>budget.remaining?'Zvyšok mesačného limitu nestačí na servis.':
      S().money<q.price?'Na servis chýbajú peniaze.':state?.next!=null&&S().t+q.duration>state.next?'Servis sa nestihne pred ďalším odchodom.':'Čaká na voľné miesto a kontrolu depa.';
    html+='<p class="hint">'+reason+'</p>';
    html+='<p>Servisný interval · '+kmf(b.serviceKm)+' / '+kmf(m.serviceKm)+'</p><button class="btn pri sm" data-a="bus-service" data-id="'+b.id+'">Objednať servis · '+eur(q.price)+' · '+dur(q.duration)+'</button>';
  }
  if(l?.missed)html+='<p class="hint">Vynechané spoje · '+l.missed+(l.lastMiss?' · posledný '+E.fmtT(l.lastMiss.time)+' – '+esc(l.lastMiss.reason):'')+'</p>';
  return html;
}
function busBudgetModal(){
  const a=E.busMaintenanceInfo();
  openModal({title:'Údržba autobusov v depách',body:()=>`
    <label class="chk"><input type="checkbox" id="bus-auto" ${a.enabled?'checked':''}> Automatická údržba medzi spojmi</label>
    <label class="f" for="bus-limit">Spoločný mesačný limit v €</label>
    <input type="number" id="bus-limit" min="${a.spent}" step="1" value="${a.limit}">
    <p class="hint">Tento mesiac použité ${eur(a.spent)}. Ručne objednané práce sa do limitu automatiky nerátajú. Každý mechanik v službe skracuje prácu o 10 % a znižuje cenu o 8 % (najviac traja).</p>`,
    foot:()=>'<button class="btn" data-a="mclose">Zrušiť</button><button class="btn pri" data-a="bus-budget-save">Uložiť</button>',
    act(a){if(a==='bus-budget-save')modalAct(()=>E.setBusMaintenance($('#bus-auto').checked,$('#bus-limit').valueAsNumber));}
  });
}
function busTimeBar(period,label){
  if(!period)return '';
  const {start,end}=period,left=Math.max(0,end-S().t),days=Math.floor(left/1440);
  const remaining=left?(days?days+' d '+Math.floor(left%1440/60)+' h':dur(left)):'Zmluva skončila';
  const pct=100*left/Math.max(1,end-start);
  return `<div class="bus-time" style="margin:10px 0;min-width:0"><div class="row sp wrap"><b>${label}</b>
    ${badge(remaining,left<=1440?'bad':pct<=20?'warn':'ok')}</div>
    ${bar(pct,left<=1440?'bad':pct<=20?'warn':'ok')}<span class="sub">${E.fmtT(end)}</span></div>`;
}
function vBus(){
  const p=E.busState(),stats=p.stats,bases=E.busBaseCities(),kind=filters.busKind||'all';
  const group=(title,body)=>'<section class="card"><div class="bd"><h3>'+title+'</h3></div>'+body+'</section>';
  const tab=tabs.autobusy||'overview',now=S().t;
  const routes=E.busRoutes().filter(r=>bases.includes(r.city)&&!p.lines.some(l=>l.route===r.id));
  const tenders=routes.filter(E.busTender).sort((a,b)=>E.busTenderWindow(a).end-E.busTenderWindow(b).end);
  const nav=sectionTabs('autobusy',[
    ['overview','Prehľad'],['lines','Moje linky',p.lines.length],['tenders','Tendre',tenders.length],
    ['offers','Ďalšie ponuky'],['fleet','Autobusy',p.fleet.length],['drivers','Vodiči',p.drivers.length],
    ['service','Servis'],['infra','Depá a zastávky'],['history','História']
  ],tab);
  const board='<button class="btn sm" data-a="bus-board">Odchodová tabuľa</button>';
  const jump=(key,label)=>`<button class="btn sm" data-a="tab" data-g="autobusy" data-v="${key}">${label}</button>`;
  if(tab==='infra')return nav+busInfraPanel();
  const status=filters.busStatus||'all';
  const active=p.lines.map(l=>{
    const b=p.fleet.find(x=>x.id===l.bus),r=E.busLineRoute(l);
    if(!b||!r)return null;
    const state=E.busLineState(l);
    return {l,b,r,state,blocked:!!state.reason||(!l.trip&&b.serviceKm>=D.BUS_MODELS[b.model].serviceKm),
      ending:l.until!=null&&l.until-now<=7*1440};
  }).filter(Boolean).sort((a,b)=>(a.l.until??Infinity)-(b.l.until??Infinity));
  const blocked=active.filter(x=>x.blocked),ending=active.filter(x=>x.ending);
  if(tab==='overview'){
  const top='<section class="card"><div class="bd"><h2>Autobusová doprava</h2><p class="hint">Mestské, prímestské, školské, medzimestské, medzinárodné a zájazdové služby. Všetky sadzby a cestovné poriadky sú herné.</p><div class="row wrap sp"><b>Licencia '+(p.licensed?badge('Aktívna','ok'):badge('Nevydaná','warn'))+'</b>'+(!p.licensed?'<button class="btn pri" data-a="bus-license" '+(!bases.length||S().money<D.BUS_LICENSE?'disabled':'')+'>Získať licenciu · '+eur(D.BUS_LICENSE)+'</button>':'')+'</div>'+(p.licensed?'<div class="row wrap sp" style="margin-top:8px"><b>Medzinárodná licencia '+(p.intlLicensed?badge('Aktívna','ok'):badge('Nevydaná','warn'))+'</b>'+(!p.intlLicensed?'<button class="btn sm" data-a="bus-intl" '+(S().money<E.BUS_INTL_LICENSE?'disabled':'')+'>Získať · '+eur(E.BUS_INTL_LICENSE)+'</button>':'')+'</div>':'')+'<p class="hint">Dostupné depá: '+esc(bases.map(cn).join(', '))+'</p><div class="grid2"><div><span class="hint">Cestujúci</span><h2>'+nf0.format(stats.passengers)+'</h2><span class="hint">'+nf0.format(stats.runs)+' obratov · '+nf0.format(stats.missed)+' nevypravených</span></div><div><span class="hint">Tržby liniek</span><h2>'+eur(stats.tickets+stats.subsidy)+'</h2><span class="hint">'+eur(stats.tickets)+' lístky a zájazdy · '+eur(stats.subsidy)+' objednávky</span></div></div></div></section>';
    const alerts=group('Dispečing',`<div class="bd">
      <div class="row wrap sp">${jump('lines','Moje linky · '+active.length)}${board}</div>
      <p>${badge('Na trase · '+active.filter(x=>x.l.trip).length,'ok')} ${badge('Blokované odchody · '+blocked.length,blocked.length?'bad':'ok')}
      ${badge('Zmluvy do 7 dní · '+ending.length,ending.length?'warn':'ok')}</p>
      ${blocked.slice(0,3).map(x=>'<p>'+esc(x.r.n)+' · '+esc(x.state.label)+'</p>').join('')}
      ${ending.length?busTimeBar({start:ending[0].l.started,end:ending[0].l.until},esc(ending[0].r.n)+' · koniec zmluvy'):''}
      ${tenders.length?busTimeBar(E.busTenderWindow(tenders[0]),esc(tenders[0].n)+' · uzávierka'):''}
      <div class="row wrap">${jump('tenders','Všetky tendre')}${jump('offers','Pridať linku')}${jump('fleet','Vozový park')}</div></div>`);
    return nav+(p.licensed?alerts+top:top+alerts);
  }
  if(tab==='lines'){
    const selected=status==='blocked'?blocked:status==='ending'?ending:status==='running'?active.filter(x=>x.l.trip):active;
    const controls='<div class="bd row wrap sp">'+board+'<select id="bus-status" aria-label="Stav linky" style="width:auto">'+
      [['all','Všetky linky'],['running','Na trase'],['blocked','Blokované'],['ending','Končia do 7 dní']].map(([k,n])=>`<option value="${k}" ${k===status?'selected':''}>${n}</option>`).join('')+'</select></div>';
  const lines=group('Moje aktívne linky',controls+(selected.length?selected.map(({l,b,r,state})=>{
    const name=id=>p.drivers.find(d=>d.id===id)?.name||'—';
    return '<div class="bd" style="border-top:1px solid var(--line)"><div class="row wrap sp"><div><b>'+esc(cn(r.city)+' · '+r.n)+'</b><span class="sub">'+esc(D.BUS_TYPES[E.busKind(r)]+' · '+D.BUS_MODELS[b.model].n)+' #'+b.id+'</span></div>'+badge(esc(state.label),l.trip?'ok':state.reason?'bad':b.serviceUntil!=null?'warn':'')+'</div><p class="hint">'+esc(r.stops.join(' → '))+'</p><p>'+esc(name(l.am))+(l.pm!=null?' / '+esc(name(l.pm)):'')+' · '+esc(busTimetable(r,l.pm!=null))+'</p>'+busTimeBar(l.until?{start:l.started,end:l.until}:null,'Koniec zmluvy')+(l.trip?'<p>Aktuálny obrat · '+l.trip.passengers+' cestujúcich · príchod '+E.fmtT(l.trip.arrive)+'</p>':'')+busDepartureInfo(b,l,state)+'<div class="row wrap sp"><span>'+l.runs+' obratov · '+nf0.format(l.passengers)+' cestujúcich · '+eur(l.tickets+l.subsidy)+' · priame náklady '+eur(l.fuel+(l.fees||0))+'</span><button class="btn sm" data-a="bus-stops" data-v="'+esc(r.id)+'">Zastávky</button><button class="btn sm danger" data-a="bus-cancel" data-id="'+l.id+'" '+(l.trip?'disabled':'')+'>Ukončiť linku</button></div></div>';
  }).join(''):'<div class="empty">Žiadne linky pre tento výber.</div>'));
    return nav+lines;
  }
  if(tab==='offers'||tab==='tenders'){
  const bidding=tab==='tenders',chosen=bidding?(filters.busTenderKind||'all'):kind;
  const available=(bidding?tenders:routes.filter(r=>!E.busTender(r))).filter(r=>chosen==='all'||E.busKind(r)===chosen||chosen==='custom'&&r.custom);
  const filter='<div class="bd row wrap sp"><select id="bus-kind" aria-label="Typ autobusovej dopravy" style="width:auto"><option value="all">Všetky typy</option>'+Object.entries(D.BUS_TYPES).concat([['custom','Vlastné linky']]).filter(([k])=>!bidding||['regional','school'].includes(k)).map(([k,n])=>'<option value="'+k+'" '+(chosen===k?'selected':'')+'>'+esc(n)+'</option>').join('')+'</select>'+(bidding?'<span class="hint">14-dňové kolá · zmluva na 90 dní. Voľné linky sa ponúknu znova.</span>':'<button class="btn sm" data-a="bus-custom"  '+(!p.licensed?'disabled':'')+'>Vlastná linka</button><button class="btn sm" data-a="bus-custom-intl" '+(!p.intlLicensed?'disabled':'')+'>Medzinárodná linka</button><button class="btn sm" data-a="bus-board">Odchodová tabuľa</button>')+'</div>';
  const offers=group(bidding?'Tendre podľa uzávierky':'Ponuky liniek a zájazdov',filter+table([{k:'r',h:'Linka / okruh'},{k:'h',h:'Cestovný poriadok'},{k:'f',h:'Sadzba'},{k:'a',h:'Akcia',act:true}],available.map(r=>({r:'<b>'+esc(cn(r.city)+' · '+r.n)+'</b><span class="sub">'+esc(D.BUS_TYPES[E.busKind(r)])+' · '+kmf(r.length||r.km)+' · '+dur(r.duration)+'</span>'+busTimeBar(E.busTenderWindow(r),'Uzávierka tendra'),h:esc(busTimetable(r,true)),f:r.charterPay?eur(r.charterPay):eur2(r.fare)+(r.subsidy?'<span class="sub">'+eur2(r.subsidy)+'/km</span>':''),a:'<button class="btn sm pri" data-a="bus-sign" data-v="'+esc(r.id)+'" '+(!p.licensed||E.busIntl(r)&&!p.intlLicensed?'disabled':'')+'>'+(E.busTender(r)?'Tender':r.charterPay?'Zájazd':'Prideliť')+'</button> <button class="btn sm" data-a="bus-stops" data-v="'+esc(r.id)+'">Zastávky</button>'+(r.custom?' <button class="btn sm" data-a="bus-custom-del" data-v="'+esc(r.id)+'">Zmazať</button>':'')})),{empty:'Žiadne voľné linky tohto typu vo vašich depách.'}));
    return nav+offers;
  }
  if(tab==='fleet'){
  const assets=group('Autobusový park',table([{k:'m',h:'Autobus'},{k:'c',h:'Depo'},{k:'o',h:'Kilometre / servis'},{k:'s',h:'Stav'},{k:'a',h:'Akcie',act:true}],p.fleet.map(b=>{const m=D.BUS_MODELS[b.model],l=p.lines.find(l=>l.bus===b.id);return {m:'<div class="row" style="flex-wrap:nowrap">'+ic3(shopBusModel(b.model),'md',busSpec(b))+'<div><b>'+esc(m.n)+' #'+b.id+'</b><span class="sub">'+m.capacity+' cestujúcich · '+m.seats+' miest'+(b.leaseUntil?' · nájom do '+E.fmtDate(b.leaseUntil):'')+'</span></div></div>',c:esc(cn(b.city)),o:kmf(b.km)+'<span class="sub">Servis '+kmf(b.serviceKm)+' / '+kmf(m.serviceKm)+'</span>',s:esc(E.busStatus(b)),a:'<button class="btn sm" data-a="bus-map" data-id="'+b.id+'">Mapa</button> <button class="btn sm" data-a="bus-detail" data-id="'+b.id+'">3D detail</button> <button class="btn sm" data-a="bus-service" data-id="'+b.id+'" '+(b.serviceUntil!=null||b.serviceKm===0||l?.trip?'disabled':'')+'>Servis</button> <button class="btn sm" data-a="bus-sell" data-id="'+b.id+'" '+(l||b.serviceUntil!=null?'disabled':'')+'>'+(b.leaseUntil?'Vrátiť':'Predať')+'</button>'+(b.leaseUntil?' <button class="btn sm" data-a="bus-renew" data-id="'+b.id+'" '+(b.leaseUntil-S().t>7*1440?'disabled':'')+'>Predĺžiť</button>':'')};}),{empty:'Zatiaľ nemáte autobus.'}));
  const dealers=group('Obstaranie autobusov','<div class="bd row wrap"><button class="btn pri" data-a="shop-bus">Nové autobusy / prenájom</button><button class="btn" data-a="shop-used-bus">Jazdené autobusy</button></div>');
    return nav+dealers+assets;
  }
  if(tab==='drivers'){
  const staff=group('Vodiči autobusov D','<div class="bd row wrap sp"><span class="hint">'+eur(D.BUS_WAGE)+' mesačne/vodič</span><button class="btn sm pri" data-a="bus-hire" '+(!p.licensed||!bases.length||S().money<D.BUS_HIRE?'disabled':'')+'>Prijať vodiča</button></div>'+table([{k:'n',h:'Vodič'},{k:'c',h:'Depo'},{k:'s',h:'Zmena'},{k:'a',h:'Akcia',act:true}],p.drivers.map(d=>{const l=p.lines.find(l=>l.am===d.id||l.pm===d.id);return {n:'<b>'+esc(d.name)+'</b><span class="sub">D · '+d.runs+' obratov</span>',c:esc(cn(d.city)),s:l?(l.am===d.id?'Prvá':'Druhá'):(d.restUntil>S().t?'Odpočíva':'Voľný'),a:'<button class="btn sm" data-a="bus-fire" data-id="'+d.id+'" '+(l?'disabled':'')+'>Prepustiť</button>'};}),{empty:'Nemáte autobusových vodičov.'}));
    return nav+staff;
  }
  if(tab==='history'){
  const hist=group('Posledné dokončené okruhy',table([{k:'t',h:'Príchod'},{k:'l',h:'Linka'},{k:'p',h:'Cestujúci',num:true},{k:'r',h:'Tržby',num:true},{k:'f',h:'Priame náklady',num:true}],p.history.slice(0,20).map(t=>{const r=t.plan||E.busRoute(t.route);return {t:E.fmtT(t.arrive),l:esc(r?cn(r.city)+' · '+r.n:t.route),p:nf0.format(t.passengers),r:eur2(t.tickets+t.subsidy),f:eur2(t.fuel+(t.fees||0))};}),{empty:'Prvý okruh sa zobrazí po jeho dokončení.'}));
  const past=p.archived.length?group('Ukončené linky a zájazdy',table([{k:'l',h:'Linka'},{k:'s',h:'Stav'},{k:'r',h:'Tržby'}],p.archived.slice(0,15).map(l=>({l:esc(E.busLineRoute(l)?.n||l.route),s:esc({done:'Dokončená',cancelled:'Ukončená','lease-ended':'Koniec nájmu',missed:'Nevypravená'}[l.status]||l.status),r:eur(l.tickets+l.subsidy)})))):'';
    return nav+hist+past;
  }
  const a=E.busMaintenanceInfo();
  const depots=p.facilities.filter(f=>f.type==='depot'&&f.readyAt<=S().t);
  const service=group('Údržba autobusov',`<div class="bd"><div class="row wrap sp">
    ${badge(!a.enabled?'Vypnutá':!depots.length?'Chýba hotové depo':!a.remaining?'Limit vyčerpaný':'Automatická',a.enabled&&depots.length&&a.remaining?'ok':'warn')}
    <button class="btn sm" data-a="bus-budget">Nastaviť limit</button></div>
    <p>Tento mesiac ${eur(a.spent)} / ${eur(a.limit)} · zostáva ${eur(a.remaining)}</p>
    <p class="hint">Depá · ${esc(depots.map(f=>cn(f.city)).join(', ')||'—')} · mechanici v službe ${a.mechanics} · garážmajster ${a.manager?'v službe':'mimo služby'}</p>
    <p class="hint">V miestnom depe sa servis začne od ${a.manager?90:95} % intervalu, ak sa stihne pred ďalším odchodom. Kontrola prebieha každých 5 minút aj v noci.</p></div>`);
  return nav+service+group('Servisné intervaly',p.fleet.map(b=>{
    const m=D.BUS_MODELS[b.model],pct=100*b.serviceKm/m.serviceKm;
    return `<div class="bd"><div class="row wrap sp"><b>${esc(m.n)} #${b.id}</b>${badge(Math.floor(pct)+' %',pct>=100?'bad':pct>=90?'warn':'ok')}</div>
      ${bar(pct,pct>=100?'bad':pct>=90?'warn':'ok')}<p class="hint">${kmf(b.serviceKm)} / ${kmf(m.serviceKm)} · ${esc(cn(b.city))}</p>
      <button class="btn sm" data-a="bus-detail" data-id="${b.id}">Detail autobusu</button></div>`;
  }).join('')||'<div class="empty">Zatiaľ nemáte autobusy.</div>');
}

/* ---------- vlastná železničná doprava ---------- */
let railCity=null,railTab='dispatch',railFilterCity='all',railFilterModel='all',railFilterStatus='all';
const railModel=(kind,key)=>({brand:'EIS',cat:kind==='loco'?'train':'railwagon',id:key,cls:key,n:(kind==='loco'?D.RAIL_LOCOS:D.RAIL_WAGONS)[key].n});
function railTimes(q){
  if(!q)return '';
  return table([{k:'c',h:'Stanica'},{k:'a',h:'Príchod'},{k:'d',h:'Odchod'}],E.railTimetable(q).map(x=>({c:esc(cn(x.city)),a:x.arrive==null?'—':E.fmtT(x.arrive),d:x.depart==null?'—':E.fmtT(x.depart)})));
}
function railScheduleView(group){
  const rows=E.railwayState().jobs.flatMap(j=>(j.sections||[]).filter(x=>x.end>=S().t).map(x=>({...x,loco:j.loco}))).sort((a,b)=>a.start-b.start);
  return group('Rezervované traťové úseky',table([{k:'r',h:'Úsek'},{k:'t',h:'Koľaj'},{k:'s',h:'Obsadenie'},{k:'l',h:'Vlak'}],rows.slice(0,100).map(x=>({r:esc(cn(x.from)+' → '+cn(x.to)),t:(x.track+1)+' / '+E.railEdgeCapacity(x.from,x.to),s:E.fmtT(x.start)+' – '+E.fmtT(x.end),l:'#'+x.loco})),{empty:'Žiadne aktívne rezervácie.'})+(rows.length>100?'<p class="hint">Zobrazených prvých 100 úsekov.</p>':''));
}
function railSpec(l){
  const job=S().railway?.jobs.find(j=>j.id===l.job);
  return spec3(railModel('loco',l.model),{wagons:job?job.wagons.slice(0,2).map(id=>S().railway.wagons.find(w=>w.id===id)?.model).filter(Boolean):[]});
}
function railCityOptions(selected){return E.railCities().sort((a,b)=>cn(a).localeCompare(cn(b),'sk')).map(c=>'<option value="'+esc(c)+'" '+(c===selected?'selected':'')+'>'+esc(cn(c))+'</option>').join('');}
function railDefaultCity(){const s=S();return (E.railCities().includes(railCity)?railCity:null)||s.railway?.locos[0]?.city||(E.railCities().includes(s.company.hq)?s.company.hq:'BA');}
function railFocus(id){
  const l=S().railway?.locos.find(x=>x.id===id);if(!l)return;
  filters.mapF='trains';mapSel={k:'train',id};openMapAt(E.railMapState(l).p,l.job?6:9);
}
function railBuyModal(kind,key){
  const m=(kind==='loco'?D.RAIL_LOCOS:D.RAIL_WAGONS)[key];if(!m)return;
  const model=railModel(kind,key);
  openModal({title:esc(m.n),body:()=>view3(model)+'<dl class="dl"><dt>Cena za kus</dt><dd>'+eur(m.price)+'</dd>'+(kind==='loco'?'<dt>Trakcia</dt><dd>'+(m.traction==='diesel'?'Dieselová':'Elektrická')+'</dd><dt>Max. hmotnosť vlaku</dt><dd>'+m.mass+' t</dd>':(m.seats?'<dt>Kapacita</dt><dd>'+m.seats+' cestujúcich</dd>':'<dt>Nosnosť</dt><dd>'+m.capacity+' t</dd><dt>Náklad</dt><dd>'+esc(m.cargo)+'</dd>'))+'</dl><label class="f" for="rail-buy-city">Terminál prevzatia</label><select id="rail-buy-city">'+railCityOptions(railDefaultCity())+'</select>'+(kind==='wagon'?'<label class="f" for="rail-count">Počet (1–20)</label><input id="rail-count" type="number" min="1" max="20" value="1">':'')+'<label class="f">Dĺžka prípadného nájmu</label><select id="rail-rent-days"><option>7</option><option selected>30</option><option>90</option></select><p class="hint">Nájom za deň '+eur(Math.ceil(m.price*.0016))+' / kus. Vozidlo dostupné v zvolenom termináli.</p>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn" data-a="rail-rent-ok">Prenajať</button><button class="btn pri" data-a="rail-buy-ok">Kúpiť</button>',act(a){if(a==='rail-rent-ok')modalAct(()=>E.railRent(kind,key,$('#rail-buy-city').value,kind==='wagon'?+$('#rail-count').value:1,+$('#rail-rent-days').value));if(a==='rail-buy-ok')modalAct(()=>E.railBuy(kind,key,$('#rail-buy-city').value,kind==='wagon'?+$('#rail-count').value:1));}});
}
function railHireModal(){
  openModal({title:'Prijať rušňovodiča',body:()=>'<p>Nábor '+eur(D.RAIL_HIRE)+' · mesačná mzda '+eur(D.RAIL_WAGE)+'.</p><label class="f" for="rail-hire-city">Terminál nástupu</label><select id="rail-hire-city">'+railCityOptions(railDefaultCity())+'</select>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="rail-hire-ok">Prijať</button>',act(a){if(a==='rail-hire-ok')modalAct(()=>E.railHire($('#rail-hire-city').value));}});
}
function railDispatchModal(offerId,locoId=null){
  const p=E.railwayState(),o=offerId==null?null:p.offers.find(x=>x.id===offerId);if(offerId!=null&&!o)return toast('Ponuka už nie je dostupná.','warn');
  const locos=p.locos.filter(l=>!l.job&&!E.railAssetLocked('loco',l.id)&&l.serviceUntil<=S().t&&(!o||l.city===o.from)&&(!locoId||l.id===locoId));
  let lid=locos[0]?.id,driver=null,kind=o?.model||'bulk',count=o?Math.ceil(o.tonnes/D.RAIL_WAGONS[kind].capacity):0,dest=E.railCities().find(c=>c!==locos[0]?.city),quoted=null,template=null;
  const templates=p.consists.filter(c=>locos.some(l=>l.id===c.loco)&&c.wagons.every(id=>p.wagons.some(w=>w.id===id&&(!o||w.model===o.model)))&&new Set(c.wagons.map(id=>p.wagons.find(w=>w.id===id)?.model)).size<=1);
  const available=()=>p.wagons.filter(w=>w.model===kind&&!w.job&&!(w.serviceUntil>S().t)&&!(w.rent&&w.rent.until<=S().t)&&!E.railAssetLocked('wagon',w.id)&&w.city===locos.find(l=>l.id===lid)?.city);
  const recalc=()=>{
    const l=locos.find(x=>x.id===lid),drivers=p.crew.filter(d=>!d.job&&!E.railAssetLocked('crew',d.id)&&d.ready<=S().t&&d.city===l?.city);
    if(!drivers.some(d=>d.id===driver))driver=drivers[0]?.id;
    const sel=$('#rail-driver');if(sel){sel.innerHTML=drivers.map(d=>'<option value="'+d.id+'" '+(d.id===driver?'selected':'')+'>'+esc(d.name)+'</option>').join('');}
    const ws=available(),ids=template?template.wagons.slice():ws.slice(0,count).map(w=>w.id);
    const qty=$('#rail-wagon-count');if(qty)qty.max=Math.min(ws.length,20);
    const info=$('#rail-available');if(info)info.textContent='Voľné vagóny zvoleného typu: '+ws.length;
    const q=ids.some(id=>!ws.some(w=>w.id===id))||count>ws.length||!Number.isInteger(count)||count<0||count>20?{error:'Nie je k dispozícii zvolený počet vagónov.'}:$('#rail-feeder')?.checked?E.railIntermodalQuote(offerId,lid,driver,ids,$('#rail-pickup').value,$('#rail-delivery').value):E.railQuote(offerId,lid,driver,ids,dest);
    quoted=q.error?null:q;
    const el=$('#rail-quote');if(el)el.innerHTML=q.error?'<p class="err">'+esc(q.error)+'</p>':'<dl class="dl"><dt>Trať</dt><dd>'+esc(q.route.cities.map(cn).join(' → '))+'</dd><dt>Vzdialenosť</dt><dd>'+kmf(q.route.len)+'</dd><dt>Hmotnosť / nosnosť</dt><dd>'+q.mass+' t / '+q.capacity+' t</dd><dt>Príchod</dt><dd>'+E.fmtT(q.arrive)+'</dd><dt>Trakcia, trať a terminál</dt><dd>'+eur(q.cost)+'</dd><dt>Faktúra po dodaní</dt><dd>'+eur(q.pay)+'</dd><dt>Marža pred mzdami a servisom</dt><dd><b>'+eur(q.margin)+'</b></dd></dl>'+(q.feeder?'<p class="hint">Zvoz/rozvoz '+q.feeder.km+' km · '+q.feeder.trucks+' vozidiel · '+eur(q.feeder.cost)+'</p>':'')+railTimes(q);
    const b=$('#modal [data-a="rail-go"]');if(b)b.disabled=!!q.error||S().money<q.cost;
  };
  openModal({title:o?'Zostaviť nákladný vlak':'Presun prázdnej súpravy',sub:o?esc(cn(o.from)+' → '+cn(o.to)+' · '+o.tonnes+' t'):'Bez prepravnej faktúry',body:()=>'<label class="f" for="rail-template">Uložená súprava</label><select id="rail-template"><option value="">Ručný výber</option>'+templates.map(c=>'<option value="'+c.id+'">'+esc(c.name)+' · '+c.wagons.length+' vozňov</option>').join('')+'</select><label class="f" for="rail-loco">Rušeň</label><select id="rail-loco">'+locos.map(l=>'<option value="'+l.id+'" '+(l.id===lid?'selected':'')+'>'+esc(D.RAIL_LOCOS[l.model].n+' #'+l.id+' · '+cn(l.city))+'</option>').join('')+'</select><label class="f" for="rail-driver">Rušňovodič v termináli</label><select id="rail-driver"></select>'+(!o?'<label class="f" for="rail-dest">Cieľový terminál</label><select id="rail-dest">'+railCityOptions(dest)+'</select><label class="f" for="rail-wagon-type">Typ prázdnych vagónov</label><select id="rail-wagon-type">'+Object.entries(D.RAIL_WAGONS).map(([k,m])=>'<option value="'+k+'" '+(k===kind?'selected':'')+'>'+esc(m.n)+'</option>').join('')+'</select>':'<p class="hint">'+esc(D.RAIL_WAGONS[kind].cargo)+' · '+o.tonnes+' t</p>')+(o?.model==='container'?'<label class="row"><input type="checkbox" id="rail-feeder"> Cestný zvoz a rozvoz (subdodávka)</label><label class="f">Miesto vyzdvihnutia</label><select id="rail-pickup">'+Object.keys(E.CITY).map(c=>'<option value="'+esc(c)+'" '+(c===o.from?'selected':'')+'>'+esc(cn(c))+'</option>').join('')+'</select><label class="f">Miesto dodania</label><select id="rail-delivery">'+Object.keys(E.CITY).map(c=>'<option value="'+esc(c)+'" '+(c===o.to?'selected':'')+'>'+esc(cn(c))+'</option>').join('')+'</select>':'')+'<label class="f" for="rail-wagon-count">Počet vagónov</label><input id="rail-wagon-count" type="number" min="'+(o?1:0)+'" max="20" value="'+count+'"><p class="hint" id="rail-available"></p><div id="rail-quote"></div>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="rail-go" disabled>Vypraviť vlak</button>',change(t){if(t.id==='rail-template'){template=templates.find(c=>c.id===+t.value)||null;if(template){lid=template.loco;driver=null;count=template.wagons.length;kind=p.wagons.find(w=>w.id===template.wagons[0])?.model||kind;$('#rail-loco').value=lid;$('#rail-wagon-count').value=count;if($('#rail-wagon-type'))$('#rail-wagon-type').value=kind;}}else if(['rail-loco','rail-wagon-type','rail-wagon-count'].includes(t.id)){template=null;$('#rail-template').value='';}if(t.id==='rail-loco'){lid=+t.value;driver=null;}if(t.id==='rail-driver')driver=+t.value;if(t.id==='rail-dest')dest=t.value;if(t.id==='rail-wagon-type')kind=t.value;if(t.id==='rail-wagon-count')count=+t.value;recalc();},act(a){if(a==='rail-go'&&quoted){const ids=quoted.wagons.slice(),amount=quoted.cost;const err=quoted.feeder?E.railIntermodalDispatch(offerId,lid,driver,ids,$('#rail-pickup').value,$('#rail-delivery').value,amount):E.railDispatch(offerId,lid,driver,ids,dest,amount);if(err){MOD.err=err;$('#merr').textContent=err;recalc();}else{closeModal();saveGame();render();}}}});recalc();
}
function railDetail(id){
  const l=S().railway?.locos.find(l=>l.id===id);if(!l)return;const m=D.RAIL_LOCOS[l.model];
  openModal({title:esc(m.n)+' #'+id,body:()=>view3(railModel('loco',l.model),railSpec(l))+'<dl class="dl"><dt>Stav</dt><dd>'+esc(E.railStatus(l))+'</dd><dt>Najazdené</dt><dd>'+kmf(l.km)+'</dd><dt>Servis</dt><dd>'+kmf(l.serviceKm)+' / '+kmf(m.serviceKm)+'</dd><dt>Hodnota</dt><dd>'+eur(E.railAssetValue(l))+'</dd></dl>'+railTimes(S().railway.jobs.find(j=>j.id===l.job)),foot:()=>'<button class="btn" data-a="rail-map-modal">Mapa</button><button class="btn pri" data-a="mclose">Zavrieť</button>',act(a){if(a==='rail-map-modal'){closeModal();railFocus(id);}}});
}
function railWagonState(w){return w.job?'job':w.serviceUntil>S().t?'service':E.railAssetLocked('wagon',w.id)?'line':w.rent&&w.rent.until<=S().t?'expired':'idle';}
function railWagonGroup(value){
  const [city,model,state]=value.split('|'),p=E.railwayState();
  const wagons=p.wagons.filter(w=>w.city===city&&w.model===model&&railWagonState(w)===state);
  let page=0;
  let body=()=>'<p>'+wagons.length+' vozňov · '+esc(cn(city))+'</p>'+table([{k:'id',h:'Vagón'},{k:'km',h:'Kilometre'},{k:'value',h:'Hodnota'}],wagons.slice(page*15,page*15+15).map(w=>({id:'#'+w.id,km:kmf(w.km),value:eur(E.railAssetValue(w))})))+'<div class="row wrap sp"><button class="btn sm" data-a="rail-wprev" '+(!page?'disabled':'')+'>Predošlé</button><span>'+ (page+1)+' / '+Math.max(1,Math.ceil(wagons.length/15))+'</span><button class="btn sm" data-a="rail-wnext" '+((page+1)*15>=wagons.length?'disabled':'')+'>Ďalšie</button></div>'+(['idle','expired'].includes(state)?'<label class="f">Vybrať konkrétny vozeň</label><select id="rail-sell-wagon">'+wagons.slice(page*15,page*15+15).map(w=>'<option value="'+w.id+'">#'+w.id+' · '+eur(E.railAssetValue(w))+'</option>').join('')+'</select><div class="row wrap"><button class="btn" data-a="rail-group-service">Servis</button><button class="btn" data-a="rail-group-extend">Predĺžiť 30 dní</button><button class="btn" data-a="rail-group-return">Vrátiť nájom</button><button class="btn bad" data-a="rail-group-sell">Predať vybraný</button></div>':'');
  openModal({title:D.RAIL_WAGONS[model].n,body,foot:()=>'<button class="btn pri" data-a="mclose">Zavrieť</button>',act:handler});
  function handler(a){if(['rail-group-service','rail-group-extend','rail-group-return'].includes(a)){const id=+$('#rail-sell-wagon').value;modalAct(()=>a==='rail-group-service'?E.railWagonService(id):a==='rail-group-extend'?E.railRentExtend('wagon',id,30):E.railRentReturn('wagon',id));}else if(a==='rail-group-sell'){const id=+$('#rail-sell-wagon').value;closeModal();confirmModal('Predaj vozňa #'+id,'Predaj je nevratný.','Predať',()=>E.railSell('wagon',id));}else if(a==='rail-wprev'||a==='rail-wnext'){page+=a==='rail-wprev'?-1:1;closeModal();openModal({title:D.RAIL_WAGONS[model].n,body,foot:()=>'<button class="btn pri" data-a="mclose">Zavrieť</button>',act:handler});}}
}
function railBuildView(group){
  const p=E.railwayState();
  return group('Železničná infraštruktúra','<div class="bd"><div class="row wrap"><button class="btn pri" data-a="rail-build" data-v="station">Postaviť stanicu</button><button class="btn pri" data-a="rail-build" data-v="track">Postaviť trať</button><button class="btn" data-a="rail-build" data-v="double">Druhá koľaj</button><button class="btn" data-a="rail-build" data-v="depot">Depo</button><button class="btn" data-a="rail-build" data-v="upgrade">Modernizácia stanice</button><button class="btn" data-a="rail-network">Mapa siete</button></div><p class="hint">Najprv postavte stanicu v novom meste, potom ju pripojte k existujúcej sieti. Trať je dostupná až po dokončení výstavby.</p></div>'+table([{k:'n',h:'Stavba'},{k:'s',h:'Stav / termín'},{k:'c',h:'Investícia'}],p.builds.map(x=>({n:'<b>'+esc(cn(x.from)+(x.to?' → '+cn(x.to):''))+'</b><span class="sub">'+(({station:'Stanica',depot:'Depo',upgrade:'Modernizácia',double:'Druhá koľaj',track:kmf(x.len)+' · '+(x.wire?'Elektrifikovaná':'Neelektrifikovaná')})[x.kind])+'</span>',s:x.done?badge('Dokončená','ok'):bar(Math.min(100,(S().t-x.start)/(x.end-x.start)*100))+'<span class="sub">'+E.fmtT(x.end)+'</span>',c:eur(x.price)})),{empty:'Nemáte objednanú železničnú stavbu.'})) + group('Vlastné stavebné čaty','<div class="bd"><button class="btn pri" data-a="rail-works-hire">Prijať čatu · 12 000 €</button><p class="hint">18 000 € mesačne; nižšia cena vlastných stavieb.</p></div>'+table([{k:'n',h:'Čata'},{k:'s',h:'Stav'},{k:'a',h:'Akcia',act:true}],p.works.map(x=>({n:esc(x.name),s:p.builds.some(b=>b.crewId===x.id&&!b.done)?'Na stavbe':'Voľná',a:'<button class="btn sm" data-a="rail-works-fire" data-id="'+x.id+'"' +(p.builds.some(b=>b.crewId===x.id&&!b.done)?' disabled':'')+'>Prepustiť</button>'})),{empty:'Bez vlastnej čaty.'}));
}
function railBuildModal(kind){
  const cities=Object.keys(E.CITY).sort((a,b)=>cn(a).localeCompare(cn(b),'sk')),all=selected=>cities.map(c=>'<option value="'+esc(c)+'" '+(c===selected?'selected':'')+'>'+esc(cn(c))+'</option>').join('');
  let q;const update=()=>{q=E.railBuildQuote(kind,$('#rail-build-from').value,$('#rail-build-to')?.value,$('#rail-build-wire')?.checked,+$('#rail-build-crew').value||null);$('#rail-build-quote').innerHTML=q.error?'<p class="err">'+esc(q.error)+'</p>':'<dl class="dl"><dt>Investícia</dt><dd>'+eur(q.price)+'</dd><dt>Trvanie</dt><dd>'+q.days+' dní</dd>'+(q.len?'<dt>Dĺžka</dt><dd>'+kmf(q.len)+'</dd>':'')+'</dl>';$('#modal [data-a=rail-build-ok]').disabled=!!q.error||S().money<q.price;};
  openModal({title:({station:'Výstavba stanice',track:'Výstavba úseku',double:'Druhá koľaj',depot:'Výstavba depa',upgrade:'Modernizácia stanice'})[kind],body:()=>'<label class="f">Mesto / východisková stanica</label><select id="rail-build-from">'+(kind==='station'?all(railDefaultCity()):railCityOptions(railDefaultCity()))+'</select>'+(['track','double'].includes(kind)?'<label class="f">Cieľová stanica</label><select id="rail-build-to">'+all(null)+'</select><label class="row"><input type="checkbox" id="rail-build-wire"> Elektrifikovaná trať</label>':'')+'<label class="f">Realizátor</label><select id="rail-build-crew"><option value="0">Externý dodávateľ</option>'+E.railwayState().works.filter(x=>!E.railwayState().builds.some(b=>b.crewId===x.id&&!b.done)).map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('')+'</select><div id="rail-build-quote"></div>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="rail-build-ok" disabled>Objednať stavbu</button>',change:update,act(a){if(a==='rail-build-ok'&&q&&!q.error)modalAct(()=>E.railBuild(q.kind,q.from,q.to,q.wire,q.price,q.crewId));}});update();
}
function railLineButton(l){return '<button class="btn sm" data-a="rail-line-settings" data-id="'+l.id+'" '+(l.closing?'disabled':'')+'>Turnus · '+(l.interval||1440)/60+' h</button>';}
function railLineSettingsModal(id){
  const p=E.railwayState(),line=p.lines.find(l=>l.id===id);if(!line)return;
  const assigned=E.railLineCrew(line),crew=p.crew.filter(d=>assigned.includes(d.id)||!d.job&&!d.transfer&&!E.railAssetLocked('crew',d.id));
  const current=p.jobs.find(j=>j.lineId===id);
  openModal({title:'Turnus a prevádzka linky',sub:esc(cn(line.from)+' ↔ '+cn(line.to)),body:()=>'<dl class="dl"><dt>Odjazdené</dt><dd>'+line.runs+'</dd><dt>Zmeškané</dt><dd>'+line.missed+'</dd><dt>Tržby od zavedenia</dt><dd>'+eur(line.earned||0)+'</dd><dt>Priame náklady od 0.75</dt><dd>'+eur(line.cost||0)+'</dd></dl><label class="f">Interval odchodov</label><select id="rl-interval">'+[6,8,12,24].map(h=>'<option value="'+h+'" '+((line.interval||1440)===h*60?'selected':'')+'>Každých '+h+' h</option>').join('')+'</select><label class="f">Rušňovodiči (1–6)</label><div class="bd">'+crew.map(d=>'<label class="row"><input type="checkbox" class="rl-crew" value="'+d.id+'" '+(assigned.includes(d.id)?'checked':'')+' '+(current?.driver===d.id?'disabled':'')+'> <span>'+esc(d.name)+' · '+esc(cn(d.city))+'<span class="sub">'+(d.job?'Na jazde':d.transfer?'Presun do '+esc(cn(d.transfer.to)):d.ready>S().t?'Odpočinok do '+E.fmtT(d.ready):'Voľný')+'</span></span></label>').join('')+'</div><label class="row"><input type="checkbox" id="rl-transfer" '+(line.autoTransfer?'checked':'')+'> Automatický platený presun rušňovodiča</label><label class="row"><input type="checkbox" id="rl-service" '+(line.autoService?'checked':'')+'> Preventívny servis pred odchodom</label><label class="row"><input type="checkbox" id="rl-pause" '+(line.paused?'checked':'')+'> Pozastaviť odchody (rezervácie zostanú)</label><p class="hint">Odchádza iba voľná súprava s odpočinutým rušňovodičom v správnom termináli. Pri nedostupnosti sa odchod eviduje ako zmeškaný.</p>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="rl-save">Uložiť turnus</button>',act(a){if(a==='rl-save')modalAct(()=>E.railLineSettings(id,[...document.querySelectorAll('.rl-crew:checked')].map(e=>+e.value),+$('#rl-interval').value,$('#rl-transfer').checked,$('#rl-service').checked,$('#rl-pause').checked));}});
}
function railPassengerView(group){
  const p=E.railwayState();return group('Osobná železničná doprava','<div class="bd"><div class="row wrap sp"><b>'+nf0.format(p.passengers)+' prepravených cestujúcich</b><button class="btn pri" data-a="rail-passenger">Vypraviť osobný vlak / linku</button></div><p class="hint">Linka jazdí striedavo z oboch konečných staníc. Turnus, interval, automatický presun posádky a servis nastavíte v detailoch linky.</p></div>'+table([{k:'r',h:'Linka'},{k:'s',h:'Odchod / stav'},{k:'p',h:'Cestujúci'},{k:'a',h:'Akcia',act:true}],p.lines.filter(l=>!l.freight).map(l=>({r:'<b>'+esc((l.stops||[l.from,l.to]).map(cn).join(' ↔ '))+'</b><span class="sub">'+l.wagons.length+' vozňov · rušeň #'+l.loco+'</span>',s:(l.closing?'Ukončuje sa':l.paused?'Pozastavená':E.fmtT(l.next))+(l.reason?'<span class="sub">'+esc(l.reason)+'</span>':'')+'<span class="sub">Odjazdené '+l.runs+' · zmeškané '+l.missed+'</span>',p:l.passengers,a:railLineButton(l)+' <button class="btn sm" data-a="rail-line-close" data-id="'+l.id+'" '+(l.closing?'disabled':'')+'>Ukončiť</button>'})),{empty:'Zatiaľ nemáte pravidelnú osobnú linku.'}));
}
function railPassengerModal(){
  const p=E.railwayState(),locos=p.locos.filter(l=>!l.job&&!E.railAssetLocked('loco',l.id)&&l.serviceUntil<=S().t);
  let q=null,lid=locos[0]?.id,driver=null,dest=E.railCities().find(c=>c!==locos[0]?.city),count=2;
  const opts=()=>({type:$('#rail-p-type').value,via:[...document.querySelectorAll('.rail-via')].map(e=>e.value).filter(Boolean)});
  const recalc=()=>{const l=locos.find(x=>x.id===lid),drivers=p.crew.filter(d=>!d.job&&!E.railAssetLocked('crew',d.id)&&d.city===l?.city&&d.ready<=S().t);if(!drivers.some(d=>d.id===driver))driver=drivers[0]?.id;
    $('#rail-p-driver').innerHTML=drivers.map(d=>'<option value="'+d.id+'" '+(d.id===driver?'selected':'')+'>'+esc(d.name)+'</option>').join('');
    const unit=D.RAIL_LOCOS[l?.model]?.unit,counts=[['coach',count],['sleeper',+$('#rail-p-sleeper').value],['dining',+$('#rail-p-dining').value]],ids=[];
    let bad=false;for(const [model,n] of counts){const ws=p.wagons.filter(w=>w.model===model&&!w.job&&!E.railAssetLocked('wagon',w.id)&&w.city===l?.city);if(!unit){if(!Number.isInteger(n)||n<0||n>ws.length)bad=true;ids.push(...ws.slice(0,n).map(w=>w.id));}}
    for(const id of ['rail-p-count','rail-p-sleeper','rail-p-dining'])$('#'+id).disabled=!!unit;
    $('#rail-p-available').textContent=unit?'Motorová/elektrická jednotka jazdí samostatne.':'Vybraných '+ids.length+' vozňov.';
    q=bad?{error:'Nedostatok vozňov alebo neplatný počet.'}:E.railPassengerQuote(lid,driver,ids,dest,null,opts());
    $('#rail-p-quote').innerHTML=q.error?'<p class="err">'+esc(q.error)+'</p>':'<dl class="dl"><dt>Trať</dt><dd>'+esc(q.route.cities.map(cn).join(' → '))+'</dd><dt>Kapacita / očakávaní cestujúci</dt><dd>'+q.seats+' / '+q.passengers+'</dd><dt>Lístok / tržby</dt><dd>'+eur(q.fare)+' / '+eur(q.pay)+'</dd><dt>Prevádzka / marža</dt><dd>'+eur(q.cost)+' / '+eur(q.margin)+'</dd></dl>'+railTimes(q);
    $('#modal [data-a=rail-p-go]').disabled=!!q.error||S().money<q.cost;$('#modal [data-a=rail-p-line]').disabled=!!q.error||S().money<q.cost||q.arrive-S().t+660>1440;};
  openModal({title:'Osobný vlak',body:()=>'<label class="f">Rušeň</label><select id="rail-p-loco">'+locos.map(l=>'<option value="'+l.id+'">'+esc(D.RAIL_LOCOS[l.model].n+' #'+l.id+' · '+cn(l.city))+'</option>').join('')+'</select><label class="f">Rušňovodič</label><select id="rail-p-driver"></select><label class="f">Cieľová stanica</label><select id="rail-p-to">'+railCityOptions(dest)+'</select><label class="f">Kategória vlaku</label><select id="rail-p-type">'+Object.entries(E.RAIL_PASS_TYPES).map(([k,v])=>'<option value="'+k+'">'+esc(v.name)+'</option>').join('')+'</select><details><summary>Medzistanice (voliteľné)</summary>'+Array.from({length:6},(_,i)=>'<label class="f">Medzistanica '+(i+1)+'</label><select class="rail-via"><option value="">Bez zastavenia</option>'+railCityOptions(null)+'</select>').join('')+'</details><label class="f">Sedadlové vozne (0–8)</label><input id="rail-p-count" type="number" min="0" max="8" value="2"><label class="f">Lôžkové vozne</label><input id="rail-p-sleeper" type="number" min="0" max="8" value="0"><label class="f">Jedálenské vozne</label><input id="rail-p-dining" type="number" min="0" max="8" value="0"><p class="hint" id="rail-p-available"></p><label class="f">Hodina odchodu dennej linky</label><input id="rail-p-hour" type="number" min="0" max="23" value="6"><div id="rail-p-quote"></div>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn" data-a="rail-p-go" disabled>Jednorazový vlak</button><button class="btn pri" data-a="rail-p-line" disabled>Založiť dennú linku</button>',change(t){if(t.id==='rail-p-loco'){lid=+t.value;driver=null;}if(t.id==='rail-p-driver')driver=+t.value;if(t.id==='rail-p-to')dest=t.value;if(t.id==='rail-p-count')count=+t.value;recalc();},act(a){if(q&&!q.error){if(a==='rail-p-go')modalAct(()=>E.railPassengerDispatch(lid,driver,q.wagons,dest,q.cost,opts()));if(a==='rail-p-line')modalAct(()=>E.railOpenLine(lid,driver,q.wagons,dest,+$('#rail-p-hour').value,q.cost,opts()));}}});recalc();
}
function railFreightView(group){
  const p=E.railwayState();
  return group('Pravidelné nákladné kontrakty','<div class="bd"><button class="btn pri" data-a="rail-freight">Nový kontrakt</button><p class="hint">Denná preprava v oboch smeroch, rezervovaná súprava a fakturačné platby po doručení.</p></div>'+table([{k:'r',h:'Relácia'},{k:'s',h:'Termín / stav'},{k:'p',h:'Výkony'},{k:'a',h:'Akcia',act:true}],p.lines.filter(l=>l.freight).map(l=>({r:esc(cn(l.from)+' ↔ '+cn(l.to))+'<span class="sub">'+l.load+' t · '+l.weeks+' týždňov</span>',s:(l.closing?'Ukončuje sa':l.paused?'Pozastavená':E.fmtT(l.next))+'<span class="sub">Do '+E.fmtT(l.until)+'</span>'+(l.reason?'<span class="sub">'+esc(l.reason)+'</span>':''),p:l.runs+' jázd · '+(l.tonnes||0)+' t · '+eur(l.earned||0)+'<span class="sub">Zmeškané '+l.missed+'</span>',a:railLineButton(l)+' <button class="btn sm" data-a="rail-line-close" data-id="'+l.id+'" '+(l.closing?'disabled':'')+'>Ukončiť</button>'})),{empty:'Bez pravidelných nákladných kontraktov.'}));
}
function railFreightModal(){
  const p=E.railwayState(),locos=p.locos.filter(l=>!D.RAIL_LOCOS[l.model].unit&&!l.job&&!E.railAssetLocked('loco',l.id)&&l.serviceUntil<=S().t);
  let q,driver;const recalc=()=>{const l=locos.find(x=>x.id===+$('#rail-f-loco').value),ds=p.crew.filter(d=>!d.job&&!E.railAssetLocked('crew',d.id)&&d.city===l?.city&&d.ready<=S().t);
    if(!ds.some(d=>d.id===driver))driver=ds[0]?.id;
    $('#rail-f-driver').innerHTML=ds.map(d=>'<option value="'+d.id+'" '+(d.id===driver?'selected':'')+'>'+esc(d.name)+'</option>').join('');
    const model=$('#rail-f-model').value,n=+$('#rail-f-count').value,ws=p.wagons.filter(w=>w.model===model&&!w.job&&!E.railAssetLocked('wagon',w.id)&&w.city===l?.city);
    q=!Number.isInteger(n)||n<1||n>20||n>ws.length?{error:'Nedostatok voľných vagónov: '+ws.length}:E.railFreightQuote(l?.id,driver,ws.slice(0,n).map(w=>w.id),$('#rail-f-to').value,model,+$('#rail-f-load').value);
    $('#rail-f-quote').innerHTML=q.error?'<p class="err">'+esc(q.error)+'</p>':'<dl class="dl"><dt>Faktúra za jazdu</dt><dd>'+eur(q.pay)+'</dd><dt>Priame náklady</dt><dd>'+eur(q.cost)+'</dd><dt>Marža</dt><dd>'+eur(q.margin)+'</dd></dl>'+railTimes(q);
    $('#modal [data-a=rail-f-go]').disabled=!!q.error||S().money<q.cost||q.arrive-S().t+660>1440;
  };
  openModal({title:'Pravidelný nákladný kontrakt',body:()=>'<label class="f">Rušeň</label><select id="rail-f-loco">'+locos.map(l=>'<option value="'+l.id+'">'+esc(D.RAIL_LOCOS[l.model].n+' #'+l.id+' · '+cn(l.city))+'</option>').join('')+'</select><label class="f">Rušňovodič</label><select id="rail-f-driver"></select><label class="f">Cieľový terminál</label><select id="rail-f-to">'+railCityOptions(E.railCities().find(c=>c!==locos[0]?.city))+'</select><label class="f">Náklad</label><select id="rail-f-model">'+Object.entries(D.RAIL_WAGONS).filter(([k,m])=>m.capacity).map(([k,m])=>'<option value="'+k+'">'+esc(m.cargo)+'</option>').join('')+'</select><label class="f">Počet vagónov</label><input id="rail-f-count" type="number" min="1" max="20" value="4"><label class="f">Tonáž</label><input id="rail-f-load" type="number" min="1" max="1000" value="168"><label class="f">Hodina odchodu</label><input id="rail-f-hour" type="number" min="0" max="23" value="6"><label class="f">Dĺžka kontraktu</label><select id="rail-f-weeks">'+[4,13,26,52].map(x=>'<option value="'+x+'">'+x+' týždňov</option>').join('')+'</select><div id="rail-f-quote"></div>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="rail-f-go" disabled>Uzavrieť kontrakt</button>',change(t){if(t.id==='rail-f-driver')driver=+t.value;recalc();},act(a){if(a==='rail-f-go'&&q&&!q.error)modalAct(()=>E.railOpenFreightLine(+$('#rail-f-loco').value,driver,q.wagons,$('#rail-f-to').value,$('#rail-f-model').value,+$('#rail-f-load').value,+$('#rail-f-hour').value,+$('#rail-f-weeks').value,q.cost));}});recalc();
}
function chainName(stage){return ({pickup:'Cestný zvoz',load:'Nakládka vlaku',rail:'Železničná preprava',unload:'Prekládka v cieli',delivery:'Cestný rozvoz',settle:'Príjem na sklad',done:'Dokončená',cancelled:'Zrušená'})[stage]||stage;}
function chainPanel(group){
  const p=E.integratedState(),ts=E.chainTerminalInfo();
  return group('Intermodálne terminály','<div class="bd row wrap"><button class="btn pri" data-a="chain-terminal">Postaviť terminál</button><button class="btn pri" data-a="chain-start">Nová kombinovaná preprava</button><button class="btn" data-a="chain-sale">Pravidelný odber materiálu</button></div>'+table([{k:'n',h:'Terminál'},{k:'s',h:'Kapacita'},{k:'a',h:'Vybavenie',act:true}],ts.map(t=>({n:'<b>'+esc(t.name)+'</b><span class="sub">'+(t.readyAt>S().t?'Výstavba do '+E.fmtT(t.readyAt):'Úroveň '+t.level+' · '+t.rate+' t/h')+'</span>',s:tf(t.total)+' / '+tf(t.capacity)+'<span class="sub">Rezervované '+tf(t.reserved)+'</span>'+bar(Math.min(100,(t.total+t.reserved)/t.capacity*100)),a:'<button class="btn sm" data-a="chain-terminal-detail" data-id="'+t.id+'">Sklad / rozšírenie</button>'})),{empty:'Postavte terminál v železničnom meste s vlastnou pobočkou.'}))+group('Kombinované prepravy',table([{k:'r',h:'Náklad / relácia'},{k:'s',h:'Stav'},{k:'c',h:'Náklady'},{k:'a',h:'Akcie',act:true}],p.chains.slice().reverse().slice(0,100).map(x=>({r:'<b>'+esc(D.MATERIAL_PRODUCTS[x.key]?.n||x.key)+' · '+tf(x.qty)+'</b><span class="sub">'+esc(cn(E.materialSite(x.fromId)?.city)+' → '+cn(E.materialSite(x.toId)?.city))+'</span>',s:badge(chainName(x.stage),x.stage==='done'?'ok':x.stage==='cancelled'?'warn':'pri')+'<span class="sub">'+esc(x.reason||'')+(['pickup','delivery'].includes(x.stage)?' · '+tf(x.moved)+' / '+tf(x.qty):'')+'</span>',c:eur(x.cost)+'<span class="sub">Odhad '+eur(x.estimatedCost)+'</span>',a:!['done','cancelled'].includes(x.stage)?'<button class="btn sm" data-a="chain-detail" data-id="'+x.id+'">Detail</button>':''})),{empty:'Bez kombinovaných prepráv.'}))+group('Pravidelné odbery materiálu',table([{k:'n',h:'Kontrakt'},{k:'s',h:'Ďalší odber / stav'},{k:'v',h:'Výkony'},{k:'a',h:'Akcia',act:true}],p.sales.slice().reverse().slice(0,100).map(x=>({n:esc(E.materialSite(x.sid)?.name)+'<span class="sub">'+esc(D.MATERIAL_PRODUCTS[x.key].n)+' · '+tf(x.qty)+' / týždeň · '+eur(x.price)+'/t</span>',s:x.closed||x.until<=S().t?'Ukončený':E.fmtT(x.next)+'<span class="sub">'+esc(x.reason||'')+'</span>',v:tf(x.tonnes)+' · '+eur(x.earned)+'<span class="sub">Zmeškané '+x.missed+'</span>',a:x.closed||x.until<=S().t?'':'<button class="btn sm" data-a="chain-sale-close" data-id="'+x.id+'">Ukončiť</button>'})),{empty:'Zatiaľ žiadny odberateľský kontrakt.'}));
}
function chainTerminalModal(){
  const cities=E.industryCampuses().filter(c=>E.railCities().includes(c));
  openModal({title:'Intermodálny terminál',body:()=>'<p>Výstavba 280 000 € · 7 dní · kapacita 800 t. Vyžaduje sa železničná licencia a vlastná základňa.</p><label class="f">Mesto</label><select id="chain-city">'+calOptions(cities.map(c=>[c,cn(c)]),campusCity(),'')+'</select>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="chain-build-ok" '+(!cities.length?'disabled':'')+'>Postaviť</button>',act(a){if(a==='chain-build-ok')modalAct(()=>E.chainBuildTerminal($('#chain-city').value));}});
}
function chainTerminalDetail(id){
  const t=E.chainTerminalInfo().find(x=>x.id===id);if(!t)return;
  openModal({title:esc(t.name),body:()=>'<dl class="dl"><dt>Kapacita</dt><dd>'+tf(t.total)+' / '+tf(t.capacity)+'</dd><dt>Rezervácie</dt><dd>'+tf(t.reserved)+'</dd><dt>Výkon</dt><dd>'+t.rate+' t/h</dd><dt>Portálové žeriavy</dt><dd>'+(t.equipment.crane||0)+'</dd><dt>Reachstackery</dt><dd>'+(t.equipment.stacker||0)+'</dd></dl>'+table([{k:'n',h:'Materiál'},{k:'s',h:'Voľné zásoby'}],t.products.filter(x=>x.stock>0).map(x=>({n:esc(x.name),s:tf(x.available)})),{empty:'Prázdny sklad.'})+'<div class="row wrap bd"><button class="btn" data-a="chain-upgrade-ok" '+(t.level>=3?'disabled':'')+'>Rozšíriť '+eur((t.level+1)*65000)+'</button><button class="btn" data-a="chain-crane-ok">Žeriav 145 000 €</button><button class="btn" data-a="chain-stacker-ok">Reachstacker 95 000 €</button></div>',foot:()=>'<button class="btn pri" data-a="mclose">Zavrieť</button>',act(a){if(a==='chain-upgrade-ok')modalAct(()=>E.chainTerminalUpgrade(id));if(a==='chain-crane-ok'||a==='chain-stacker-ok')modalAct(()=>E.chainTerminalEquipment(id,a==='chain-crane-ok'?'crane':'stacker'));}});
}
function chainStartModal(){
  const sources=E.chainSources(),terminals=E.chainTerminalInfo().filter(t=>t.readyAt<=S().t);let q=null;
  const choose=(arr,selected)=>calOptions(arr,selected,'');
  const get=id=>$('#'+id).value;
  const refresh=(changed)=>{
    const source=sources.find(x=>x.id===+get('chain-source'));
    if(changed==='chain-source'||!get('chain-key')){$('#chain-key').innerHTML=choose((source?.products||[]).filter(x=>x.available>=1&&['stone32','stone63','gravel','sand','recycled','cement','bitumen','water','rebar','precast','soil','rubble'].includes(x.key)).map(x=>[x.key,x.name+' · '+tf(x.available)]),'');}
    const fromId=+get('chain-from');if(changed==='chain-from'||!get('chain-to'))$('#chain-to').innerHTML=choose(terminals.filter(t=>t.id!==fromId).map(t=>[t.id,t.name]),get('chain-to'));
    const toId=+get('chain-to'),key=get('chain-key'),r=E.chainRailOptions(fromId,key);
    if(['chain-from','chain-key','chain-source'].includes(changed)||!get('chain-loco')){
      $('#chain-loco').innerHTML=choose(r.locos.map(l=>[l.id,D.RAIL_LOCOS[l.model].n+' #'+l.id]),get('chain-loco'));
      $('#chain-driver').innerHTML=choose(r.drivers.map(d=>[d.id,d.name]),get('chain-driver'));
    }
    if(['chain-to','chain-key','chain-source','chain-from'].includes(changed)||!get('chain-dest'))$('#chain-dest').innerHTML=choose([[0,'Uložiť v cieľovom termináli'],...E.chainDestinations(toId,key).map(f=>[f.id,f.name])],get('chain-dest'));
    const count=+get('chain-count'),ids=r.wagons.slice(0,Math.max(0,count)).map(w=>w.id);
    $('#chain-wagons').textContent='Typ '+(D.RAIL_WAGONS[r.model]?.n||'–')+' · voľné '+r.wagons.length;
    q=!Number.isInteger(count)||count<1||count>20||count>r.wagons.length?{error:'Vyberte dostupný počet vhodných vozňov.'}:E.chainQuote(+get('chain-source'),key,fromId,toId,+get('chain-dest'),+get('chain-qty'),+get('chain-loco'),+get('chain-driver'),ids,get('chain-pick'),get('chain-delivery'));
    $('#chain-quote').innerHTML=q.error?'<p class="err">'+esc(q.error)+'</p>':'<dl class="dl"><dt>Železnica</dt><dd>'+eur(q.rail.cost)+'</dd><dt>Cestný zvoz a rozvoz (odhad)</dt><dd>'+eur(q.pick.cost+q.delivery.cost)+'</dd><dt>Manipulácia</dt><dd>'+eur(q.fee)+'</dd><dt>Celkom odhad</dt><dd><b>'+eur(q.total)+'</b></dd></dl><p class="hint">Vlastné kamióny sa vyberajú podľa dostupnosti, nosnosti, vodičov a kalendára. Ak je vozidlo obsadené, náklad počká.</p>'+railTimes(q.rail);
    $('#modal [data-a=chain-go]').disabled=!!q.error;
  };
  openModal({title:'Cesta – železnica – cesta',body:()=>'<label class="f">Vlastný zdroj materiálu</label><select id="chain-source">'+choose(sources.map(t=>[t.id,t.name]),'')+'</select><label class="f">Materiál</label><select id="chain-key"></select><label class="f">Množstvo (t)</label><input id="chain-qty" type="number" min="1" max="500" value="168"><label class="f">Odchodový terminál</label><select id="chain-from">'+choose(terminals.map(t=>[t.id,t.name]),'')+'</select><label class="f">Príchodový terminál</label><select id="chain-to"></select><label class="f">Konečný sklad</label><select id="chain-dest"></select><label class="f">Rušeň</label><select id="chain-loco"></select><label class="f">Rušňovodič</label><select id="chain-driver"></select><label class="f">Počet vagónov</label><input id="chain-count" type="number" min="1" max="20" value="3"><p class="hint" id="chain-wagons"></p><label class="f">Cestný zvoz</label><select id="chain-pick"><option value="own">Vlastné vozidlá</option><option value="external">Subdodávka</option></select><label class="f">Cestný rozvoz</label><select id="chain-delivery"><option value="own">Vlastné vozidlá</option><option value="external">Subdodávka</option></select><div id="chain-quote"></div>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="chain-go" disabled>Objednať prepravu</button>',change(t){refresh(t.id);},act(a){if(a==='chain-go'&&q&&!q.error)modalAct(()=>E.chainStart(q.sourceId,q.key,q.fromId,q.toId,q.destId,q.qty,q.loco,q.driver,q.wagons,q.pickMode,q.deliveryMode,q.total));}});refresh('chain-source');
}
function chainDetail(id){
  const x=E.integratedState().chains.find(a=>a.id===id);if(!x)return;
  openModal({title:'Preprava #'+id,body:()=>'<dl class="dl"><dt>Zdroj</dt><dd>'+esc(E.materialSite(x.sourceId)?.name)+'</dd><dt>Odchodový terminál</dt><dd>'+esc(E.materialSite(x.fromId)?.name)+'</dd><dt>Príchodový terminál</dt><dd>'+esc(E.materialSite(x.toId)?.name)+'</dd><dt>Konečný sklad</dt><dd>'+esc(E.materialSite(x.destId)?.name)+'</dd><dt>Stav</dt><dd>'+chainName(x.stage)+' · '+esc(x.reason||'')+'</dd><dt>Náklad</dt><dd>'+tf(x.qty)+'</dd></dl>'+(['pickup','delivery'].includes(x.stage)&&!x.roadJob&&!x.eta?'<button class="btn" data-a="chain-mode-own">Vlastné vozidlá</button> <button class="btn" data-a="chain-mode-external">Subdodávka</button>':'')+(x.stage==='pickup'&&!x.moved&&!x.roadJob&&!x.eta?'<p><button class="btn danger" data-a="chain-cancel-ok">Zrušiť pred zvozom</button></p>':''),foot:()=>'<button class="btn pri" data-a="mclose">Zavrieť</button>',act(a){if(a==='chain-mode-own'||a==='chain-mode-external')modalAct(()=>E.chainSetMode(id,a==='chain-mode-own'?'own':'external'));if(a==='chain-cancel-ok')modalAct(()=>E.chainCancel(id));}});
}
function chainSaleModal(){
  const ss=E.materialSites().filter(f=>f.own&&(!f.readyAt||f.readyAt<=S().t)&&f.products.length);
  let q;const update=(t)=>{const f=ss.find(x=>x.id===+$('#cs-source').value);if(t==='source'||!$('#cs-key').value)$('#cs-key').innerHTML=calOptions((f?.products||[]).map(x=>[x.key,x.name]),'','');
    q=E.chainSaleQuote(+$('#cs-source').value,$('#cs-key').value,+$('#cs-qty').value,+$('#cs-weeks').value,$('#cs-price').value===''?null:+$('#cs-price').value);
    $('#cs-quote').innerHTML=q.error?'<p class="err">'+esc(q.error)+'</p>':'<p>Odber každý týždeň · '+eur(q.pay)+' · cena '+eur(q.price)+'/t (interval '+eur(q.min)+' – '+eur(q.max)+').</p>';$('#modal [data-a=cs-go]').disabled=!!q.error;
  };
  openModal({title:'Pravidelný odber materiálu',body:()=>'<label class="f">Vlastný sklad</label><select id="cs-source">'+calOptions(ss.map(x=>[x.id,x.name]),'','')+'</select><label class="f">Materiál</label><select id="cs-key"></select><label class="f">Týždenný objem (t)</label><input id="cs-qty" type="number" min="1" max="500" value="100"><label class="f">Platnosť</label><select id="cs-weeks">'+[4,13,26,52].map(x=>'<option value="'+x+'">'+x+' týždňov</option>').join('')+'</select><label class="f">Cena €/t (prázdne = ponuka odberateľa)</label><input id="cs-price" type="number" min="0" step=".01"><p class="hint">Odberateľ vyzdvihne materiál zo skladu; faktúra až pri úspešnom odbere.</p><div id="cs-quote"></div>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="cs-go" disabled>Uzavrieť zmluvu</button>',change(t){update(t.id==='cs-source'?'source':'');},act(a){if(a==='cs-go'&&q&&!q.error)modalAct(()=>E.chainSaleSign(q.sid,q.key,q.qty,q.weeks,q.price));}});update('source');
}
function railConsistsView(group){
  const p=E.railwayState();return group('Uložené súpravy a posun','<div class="bd"><button class="btn pri" data-a="rail-consist-new">Uložiť súpravu</button><p class="hint">Šablóny zoskupujú konkrétne vozne bez blokovania. Posun dočasne obsadí rušeň a vozne.</p></div>'+table([{k:'n',h:'Súprava'},{k:'v',h:'Vozne'},{k:'a',h:'Akcia',act:true}],p.consists.map(c=>({n:esc(c.name)+'<span class="sub">Rušeň #'+c.loco+'</span>',v:c.wagons.length+' · '+c.wagons.map(x=>'#'+x).join(', '),a:'<button class="btn sm" data-a="rail-shunt" data-id="'+c.id+'">Posun</button> <button class="btn sm" data-a="rail-consist-split" data-id="'+c.id+'">Odpojiť</button> <button class="btn sm" data-a="rail-consist-delete" data-id="'+c.id+'">Odstrániť šablónu</button>'})),{empty:'Bez uložených súprav.'}));
}
function railConsistModal(){
  const p=E.railwayState(),locos=p.locos.filter(l=>!l.job&&!E.railAssetLocked('loco',l.id)),update=()=>{const l=locos.find(a=>a.id===+$('#rc-loco').value);$('#rc-wagons').innerHTML=p.wagons.filter(w=>w.city===l?.city&&!w.job&&!E.railAssetLocked('wagon',w.id)).map(w=>'<label class="row"><input type="checkbox" class="rc-wagon" value="'+w.id+'"> #'+w.id+' · '+esc(D.RAIL_WAGONS[w.model].n)+'</label>').join('');};
  openModal({title:'Uložiť súpravu',body:()=>'<label class="f">Názov</label><input id="rc-name" maxlength="48" value="Moja súprava"><label class="f">Rušeň</label><select id="rc-loco">'+calOptions(locos.map(l=>[l.id,D.RAIL_LOCOS[l.model].n+' #'+l.id]),'','')+'</select><div id="rc-wagons" class="bd"></div>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="rc-go">Uložiť</button>',change(t){if(t.id==='rc-loco')update();},act(a){if(a==='rc-go')modalAct(()=>E.railConsistSave($('#rc-name').value,+$('#rc-loco').value,[...document.querySelectorAll('.rc-wagon:checked')].map(e=>+e.value)));}});update();
}
function railConsistSplitModal(id){
  const c=E.railwayState().consists.find(x=>x.id===id);if(!c)return;
  openModal({title:'Odpojiť vozne zo šablóny',body:()=>c.wagons.map(w=>'<label class="row"><input type="checkbox" class="rc-wagon" value="'+w+'"> Vozeň #'+w+'</label>').join(''),foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="rc-split">Odpojiť</button>',act(a){if(a==='rc-split')modalAct(()=>E.railConsistSplit(id,[...document.querySelectorAll('.rc-wagon:checked')].map(e=>+e.value)));}});
}
function railTendersView(group){
  const p=E.railwayState();
  return group('Železničné stroje','<div class="bd row wrap">'+Object.entries(E.RAIL_WORK_MACHINES).map(([k,m])=>'<button class="btn" data-a="rail-work-buy" data-v="'+k+'">'+esc(m.n)+' · '+eur(m.price)+'</button>').join('')+'</div>'+table([{k:'n',h:'Stroj'},{k:'c',h:'Mesto'},{k:'s',h:'Stav'},{k:'a',h:'Akcia',act:true}],p.workMachines.map(x=>({n:esc(E.RAIL_WORK_MACHINES[x.kind].n)+' #'+x.id,c:cn(x.city),s:x.job?'Na zákazke':x.transfer?'Presun do '+esc(cn(x.transfer.to))+'<span class="sub">'+E.fmtT(x.transfer.end)+'</span>':'Voľný',a:'<button class="btn sm" data-a="rail-work-transfer" data-id="'+x.id+'" '+(x.job||x.transfer?'disabled':'')+'>Presun</button>'})),{empty:'Bez vlastnej mechanizácie.'}))+group('Verejné železničné zákazky','<div class="bd"><button class="btn pri" data-a="rail-tender">Nová zákazka</button><p class="hint">Vlastná čata, stroj a zásoba kameniva. Platba faktúrou po odovzdaní.</p></div>'+table([{k:'n',h:'Zákazka'},{k:'s',h:'Stav / termín'},{k:'p',h:'Výnos'}],p.tenders.slice().reverse().map(x=>({n:esc(x.n)+' · '+esc(cn(x.city)),s:x.done?'Odovzdaná':bar((S().t-x.start)/(x.end-x.start)*100)+'<span class="sub">'+E.fmtT(x.end)+'</span>',p:eur(x.pay)})),{empty:'Zatiaľ žiadne zákazky.'}));
}
function railWorkTransferModal(id){
  const m=E.railwayState().workMachines.find(x=>x.id===id);if(!m)return;
  let q;const update=()=>{q=E.railWorkTransferQuote(id,$('#rwt-city').value);$('#rwt-quote').innerHTML=q.error?'<p class="err">'+esc(q.error)+'</p>':'<dl class="dl"><dt>Vzdialenosť</dt><dd>'+kmf(q.len)+'</dd><dt>Príchod</dt><dd>'+E.fmtT(q.end)+'</dd><dt>Cena prevozu</dt><dd>'+eur(q.price)+'</dd></dl>';$('#modal [data-a=rwt-go]').disabled=!!q.error;};
  openModal({title:'Presun železničného stroja',sub:esc(E.RAIL_WORK_MACHINES[m.kind].n+' · '+cn(m.city)),body:()=>'<label class="f">Cieľový terminál</label><select id="rwt-city">'+calOptions(E.railCities().filter(c=>c!==m.city).map(c=>[c,cn(c)]),'','')+'</select><div id="rwt-quote"></div><p class="hint">Počas zmluvného prevozu stroj nemožno prideliť na stavbu.</p>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="rwt-go" disabled>Objednať presun</button>',change:update,act(a){if(a==='rwt-go'&&q&&!q.error)modalAct(()=>E.railWorkTransfer(id,q.to,q.price));}});update();
}
function railWorkBuyModal(kind){
  openModal({title:esc(E.RAIL_WORK_MACHINES[kind].n),body:()=>view3({brand:'EIS',cat:'railwork',id:kind,cls:kind,n:E.RAIL_WORK_MACHINES[kind].n})+'<label class="f">Terminál</label><select id="rw-city">'+railCityOptions(railDefaultCity())+'</select><p>Cena '+eur(E.RAIL_WORK_MACHINES[kind].price)+'</p>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="rw-buy">Kúpiť</button>',act(a){if(a==='rw-buy')modalAct(()=>E.railWorkBuy(kind,$('#rw-city').value));}});
}
function railTenderModal(){
  const p=E.railwayState();let q;const update=()=>{const city=$('#rt-city').value;
    for(const [id,arr] of [['rt-crew',p.works.map(x=>[x.id,x.name])],['rt-machine',p.workMachines.filter(x=>x.city===city&&!x.job&&!x.transfer).map(x=>[x.id,E.RAIL_WORK_MACHINES[x.kind].n+' #'+x.id])],['rt-source',E.chainSources().filter(x=>x.city===city&&x.products.some(y=>y.key==='stone32'&&y.available>0)).map(x=>[x.id,x.name])]]){const el=$('#'+id);el.innerHTML=calOptions(arr,el.value,'');}
    q=E.railTenderQuote(city,$('#rt-kind').value,+$('#rt-crew').value,+$('#rt-machine').value,+$('#rt-source').value);
    $('#rt-quote').innerHTML=q.error?'<p class="err">'+esc(q.error)+'</p>':'<dl class="dl"><dt>Materiál</dt><dd>'+tf(q.qty)+'</dd><dt>Náklady</dt><dd>'+eur(q.cost)+'</dd><dt>Faktúra</dt><dd>'+eur(q.pay)+'</dd><dt>Trvanie</dt><dd>'+q.days+' dní</dd></dl>';$('#modal [data-a=rt-go]').disabled=!!q.error;
  };
  openModal({title:'Železničná zákazka',body:()=>'<label class="f">Mesto</label><select id="rt-city">'+railCityOptions(railDefaultCity())+'</select><label class="f">Druh práce</label><select id="rt-kind"><option value="track">Rekonštrukcia trate</option><option value="platform">Nástupište</option><option value="bridge">Most</option></select><label class="f">Stavebná čata</label><select id="rt-crew"></select><label class="f">Stroj</label><select id="rt-machine"></select><label class="f">Zdroj kameniva</label><select id="rt-source"></select><div id="rt-quote"></div>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="rt-go" disabled>Prijať zákazku</button>',change:update,act(a){if(a==='rt-go'&&q&&!q.error)modalAct(()=>E.railTenderStart(q.city,q.kind,q.crewId,q.machineId,q.sourceId,q.cost));}});update();
}
function railRentExtendModal(kind,id){
  openModal({title:'Predĺžiť nájom',body:()=>'<label class="f">Predĺženie (dni)</label><select id="rr-days"><option>7</option><option>30</option><option>90</option></select>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="rr-go">Predĺžiť</button>',act(a){if(a==='rr-go')modalAct(()=>E.railRentExtend(kind,id,+$('#rr-days').value));}});
}
function railCrewTransferModal(id){
  openModal({title:'Presun rušňovodiča',body:()=>'<label class="f">Cieľový terminál</label><select id="rct-city">'+railCityOptions(railDefaultCity())+'</select><p class="hint">Cestovné sa účtuje pri objednaní presunu; rušňovodič je dostupný po príchode a odpočinku.</p>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="rct-go">Presunúť</button>',act(a){if(a==='rct-go')modalAct(()=>E.railCrewTransfer(id,$('#rct-city').value));}});
}




let waterTab='fleet';

function hubButton(mode,city=''){
  return `<button class="btn sm" data-a="hub-3d" data-v="${mode}" data-city="${esc(city)}">3D ${mode==='rail'?'stanica':mode==='air'?'letisko':'prístav'}</button>`;
}
function weatherNote(q){
  return q.weather?.delay?' · '+esc(cn(q.weather.city))+' · '+esc(E.WEATHER[q.weather.wx].n)+' +'+dur(q.weather.delay):'';
}
function hubView(mode,city){
  const cities=(mode==='air'?Object.keys(E.airports()):mode==='rail'?[...E.railCities()]:[...E.SHIP_PORTS]).sort((a,b)=>cn(a).localeCompare(cn(b),'sk'));
  if(!cities.includes(city))city=cities.includes(S().company.hq)?S().company.hq:cities[0];
  if(!city)return;
  const phase={idle:'Odstavené',load:'Príprava odchodu',unload:'Obsluha po príchode',incoming:'Prichádza',outgoing:'Na trase',waiting:'Čaká na mólo'};
  function state(){
    const snap=E.terminalSnapshot(mode,city);
    const visible=snap.items.filter(x=>x.here).sort((a,b)=>Number(a.phase==='idle')-Number(b.phase==='idle')).slice(0,2).map(x=>({...x,spec:mode==='air'?airSpec(x):mode==='rail'?railSpec(S().railway.locos.find(l=>l.id===x.id)):vesselSpec({...x,job:{goods:x.goods}})}));
    return {...s3dBase(city),...snap,visible};
  }
  function details(){
    const st=state();
    return `<p>${E.fmtT(S().t)} · ${esc(E.WEATHER[st.wx]?.n||st.wx)} · ${esc(st.assets.join(' · '))}</p>`+
      (st.items.map(x=>`<p><b>${esc(x.model)} #${x.id}</b> · ${phase[x.phase]}${x.other?' · '+esc(cn(x.other)):''}${x.eta>S().t?' · '+(['incoming','unload'].includes(x.phase)?'koniec obsluhy ':'odchod ')+E.fmtT(x.eta):''}</p>`).join('')||'<p class="hint">Tu zatiaľ nemáš žiadny spoj ani vozidlo.</p>');
  }
  const modal={wide:true,title:'Živá prevádzka',body:()=>`<label>Miesto<select id="hub-city">${cities.map(c=>`<option value="${esc(c)}" ${c===city?'selected':''}>${esc(cn(c))}</option>`).join('')}</select></label>
    <div class="s3d" id="hub-model" style="height:clamp(230px,43vh,520px)"></div><div id="hub-details">${details()}</div>`};
  openModal(modal);
  const el=$('#hub-model'),info=$('#hub-details');
  $('#hub-city').onchange=e=>{city=e.target.value;info.innerHTML=details();};
  let api;
  try{api=window.SITE3D?.transport(el,state);}catch(err){console.warn(err);}
  if(!api){el.style.height='auto';el.textContent='3D pohľad vyžaduje WebGL. Prevádzku môžeš sledovať v zozname.';}
  const timer=setInterval(()=>{
    if(!el.isConnected||MOD!==modal){clearInterval(timer);api?.destroy?.();return;}
    const html=details();if(info.innerHTML!==html)info.innerHTML=html;
  },800);
}

const vesselSpec=x=>({brand:'EIS',cat:'ship',id:x.model,cls:x.job?.goods||x.model,color:S().company.color||'#176ae3'});
function vesselBuy(model){
  const m=E.SHIPS[model];
  openModal({title:m.name,body:()=>`${view3(vesselSpec({model}))}<p>${tf(m.cap)} · ${m.speed} km/h · ${m.goods.map(k=>E.SHIP_GOODS[k]).join(', ')}</p>
    <label class="f" for="ship-city">Domovský prístav</label><select id="ship-city">${E.SHIP_PORTS.map((c,i)=>`<option value="${c}" ${c==='BA'?'selected':''}>${esc(cn(c))} · ${i<7?'Dunaj':'Severné more'}</option>`).join('')}</select>
    <p class="hint">Obe siete sú samostatné. Loď medzi nimi nepresuniete. Nábor posádky stojí 3 200 €, mzdy ${eur(model==='tow'?20:16)} za hodinu aj pri státí.</p>`,
    foot:()=>`<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="ship-order">Kúpiť · ${eur(m.price)}</button>`,
    act(k){if(k==='ship-order')modalAct(()=>E.shipBuy(model,$('#ship-city').value));}});
}
function vesselMarket(id,empty){
  const x=E.shipState().fleet.find(y=>y.id===id);if(!x)return;
  openModal({title:(empty?'Presun · ':'Zákazky · ')+esc(cn(x.city)),sub:empty?'Bez nákladu a bez tržby':'Zoradené podľa výnosu za hodinu pred mzdami',
    body:()=>E.shipOffers(id,empty).map(q=>`<div style="padding:14px 0;border-bottom:1px solid var(--line)">
      <div class="row wrap sp"><b>${esc(cn(q.to))} · ${kmf(q.path.km)}</b>${badge(eur(q.margin),q.margin>0?'ok':'warn')}</div>
      <p>${E.SHIP_GOODS[q.goods]} ${empty?'':'· '+tf(q.tonnes)} · ${dur(q.duration)}${weatherNote(q)}</p>
      <p class="hint">Čakanie na móla ${dur(q.load.start-S().t+q.unload.start-q.load.end-q.sail)} · dokončenie ${E.fmtT(q.unload.end)}<br>Palivo ${eur(q.fuel)} · poplatky ${eur(q.fees)} · tržba ${eur(q.pay)}</p>
      <button class="btn sm pri" data-a="ship-send" data-v="${q.code}" data-price="${q.cost}" ${q.reason?'disabled':''}>${esc(q.reason||'Vyplávať · '+eur(q.cost))}</button></div>`).join('')||'<p>Ponuky sú vyčerpané. Ďalšie pribudnú o polnoci.</p>',
    foot:()=>'<button class="btn" data-a="mclose">Zavrieť</button>',
    act(k,b){if(k==='ship-send')modalAct(()=>E.shipDispatch(id,b.dataset.v,+b.dataset.price));}});
}
function vesselPolicy(){
  const s=E.shipState();
  openModal({title:'Lodný dispečer',body:()=>`<label class="row"><input id="ship-auto" type="checkbox" style="width:auto" ${s.auto?'checked':''}>Vypravovať lode každých 15 minút</label>
    <p class="hint">Vyberá najvyšší výnos za hodinu po odpočítaní paliva a poplatkov. Prázdne presuny sú ručné.</p>
    <label class="f" for="ship-min">Minimum za plavbu pred mzdami (€)</label><input id="ship-min" type="number" min="0" value="${s.min}">
    <label class="row" style="margin-top:16px"><input id="ship-care" type="checkbox" style="width:auto" ${s.care?'checked':''}>Automaticky dokovať po 9 600 km</label>`,
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="ship-save">Uložiť</button>',
    act(k){if(k==='ship-save')modalAct(()=>E.shipPolicy($('#ship-auto').checked,$('#ship-care').checked,$('#ship-min').valueAsNumber));}});
}
function vesselForward(id){
  const r=E.shipState().transfers.find(x=>x.id===id);if(!r)return;
  const centres=(S().logistics?.centres||[]).filter(h=>h.open&&h.city!==r.city);
  if(!centres.length)return toast('V Logistike postavte centrum v inom meste.','warn');
  openModal({title:'Rozvoz z prístavu · 3 t',body:()=>`<p>Potrebujete skriňu alebo plachtu s prideleným vodičom. Odmena je za cestnú časť.</p><label class="f" for="ship-hub">Cieľové centrum a tržba</label>
    <select id="ship-hub">${centres.map(h=>`<option value="${h.city}">${esc(cn(h.city))} · ${eur(Math.round(300+E.km(r.city,h.city)*2.5))}</option>`).join('')}</select>`,
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="ship-road">Vyslať kamión</button>',
    act(k){if(k==='ship-road')modalAct(()=>E.shipForward(id,$('#ship-hub').value));}});
}
function vesselManage(id,k){
  const x=E.shipState().fleet.find(y=>y.id===id);if(!x)return;
  if(k==='manual'){E.shipManage(id,k);saveGame();render();return;}
  const options={hire:['Prijať posádku','Kapitán s posádkou · 3 200 € a následne '+eur(x.model==='tow'?20:16)+' za každú hodinu vrátane státia.'],
    release:['Uvoľniť posádku','Loď zostane bez posádky.'],care:['Dokovať','Servis trvá 12 hodín a stojí '+eur(E.SHIPS[x.model].service)+'.'],
    sell:['Predať loď','Predajná cena · '+eur(E.shipValue(x))]};
  const [title,txt]=options[k];confirmModal(title+' #'+id+'?',txt,title,()=>E.shipManage(id,k));
}
function vWater(){
  const s=E.shipState(),now=S().t,card=html=>`<section class="card"><div class="bd">${html}</div></section>`;
  const top=`<div class="vh"><div><h1>Vodná doprava</h1>${hubButton('ship')}<p>${s.fleet.length} lodí · ${tf(s.tonnes)} · tržby ${eur(s.revenue)} · náklady ${eur(s.cost)}</p></div></div>
    ${card(`<div class="row wrap sp"><div><b>Dispečer · ${s.auto?'od '+eur(s.min):'ručné plavby'}</b><span class="sub">Automatický servis ${s.care?'zapnutý':'vypnutý'}</span></div><button class="btn sm" data-a="ship-policy">Nastaviť</button></div>`)}
    <div class="row wrap" style="margin:14px 0">${[['fleet','Lode'],['ports','Prístavy'],['road','Rozvoz · '+s.transfers.length],['history','História']].map(([k,n])=>`<button class="btn sm ${k===waterTab?'pri':''}" data-a="ship-tab" data-v="${k}">${n}</button>`).join('')}</div>`;
  let body='';
  if(waterTab==='fleet'){
    for(const x of s.fleet){
      const m=E.SHIPS[x.model],q=E.shipMap(x),j=x.job,busy=j||x.service>now;
      const btn=(key,n,disabled=false)=>`<button class="btn sm" data-a="ship-manage" data-id="${x.id}" data-v="${key}" ${disabled?'disabled':''}>${n}</button>`;
      body+=card(`<div class="row wrap">${ic3(vesselSpec(x),'md')}<div><b>${m.name} #${x.id}</b><span class="sub">${esc(q.status)}</span></div></div>
        <p>${x.crew?'Kapitán '+esc(x.crew.captain)+' · '+x.crew.count+' os. vrátane kapitána · '+eur(x.crew.count*4)+'/h':'Bez posádky'}</p>
        ${j?`<p>${E.SHIP_GOODS[j.goods]} · ${tf(j.tonnes)} · do ${E.fmtT(j.unload.end)}</p>${bar(q.progress*100)}`:`<p>Od servisu ${kmf(x.wear)} / 12 000 km</p>${bar(x.wear/120)}`}
        ${!busy&&x.reason?`<p class="hint">${esc(x.reason)}</p>`:''}
        <div class="row wrap" style="margin-top:12px"><button class="btn sm" data-a="ship-map" data-id="${x.id}">Mapa</button>
        ${s.auto||s.care?btn('manual',x.manual?'Zapnúť automatiku':'Vyradiť z automatiky'):''}
        ${busy?'':x.crew?`<button class="btn sm pri" data-a="ship-market" data-id="${x.id}">Zákazky</button><button class="btn sm" data-a="ship-empty" data-id="${x.id}">Presun</button>${btn('release','Uvoľniť posádku',x.ready>now)}`:btn('hire','Prijať posádku')+btn('sell','Predať')}
        ${!busy&&x.wear?btn('care','Servis · '+eur(m.service)):''}</div>`);
    }
    body+=card(`<h3>Lodenice</h3><p class="hint">Kúpte loď, prijmite posádku a vyberte zákazku. Verejné móla sú dostupné od začiatku. Po každej plavbe posádka odpočíva 8 hodín.</p>${Object.entries(E.SHIPS).map(([k,m])=>`<div class="row wrap sp" style="margin-top:16px">${ic3(vesselSpec({model:k}),'md')}<div class="grow"><b>${m.name}</b><span class="sub">${tf(m.cap)} · ${m.goods.map(x=>E.SHIP_GOODS[x]).join(', ')}</span></div><button class="btn sm" data-a="ship-buy" data-v="${k}">${eur(m.price)}</button></div>`).join('')}`);
  }else if(waterTab==='ports'){
    body=card('Vlastné mólo znižuje poplatky. Žeriav zrýchli prekládku suchého nákladu, terminál zvýhodní kontajnery. Dokončené stavby sa použijú pri ďalšej objednávke.');
    E.SHIP_PORTS.forEach((city,i)=>{
      const p=E.shipPort(city);
      body+=card(`<b>${esc(cn(city))} · ${i<7?'Dunaj':'Severné more'}</b><p class="hint">Rezervované okná · ${p.slots.length}</p>
      ${Object.entries(E.SHIP_WORKS).map(([k,w])=>`<div class="row wrap sp" style="margin-top:10px"><span>${w.n}</span>${p.works[k]?p.works[k].done?badge('Hotovo','ok'):E.fmtT(p.works[k].end):`<button class="btn sm" data-a="ship-build" data-city="${city}" data-v="${k}" ${k!=='berth'&&!p.works.berth?.done?'disabled':''}>${eur(w.price)} · ${w.days} dní</button>`}</div>`).join('')}`);
    });
  }else if(waterTab==='road'){
    body=s.transfers.map(r=>card(`<b>${esc(cn(r.city))} · 3 t · #${r.id}</b><p>${r.sent?'Na ceste do mesta '+esc(cn(r.to)):'Ponuka do '+E.fmtT(r.until)}</p>${r.sent?'':`<button class="btn sm pri" data-a="ship-forward" data-id="${r.id}">Rozviezť do centra</button>`}`)).join('')||card('Po doručení kontajnerov máte 48 hodín na objednanie rozvozu 3 t do vlastného centra v inom meste.');
  }else body=s.history.map(j=>card(`<b>${esc(cn(j.from))} → ${esc(cn(j.to))} · #${j.ship}</b><p>${E.fmtT(j.end)} · ${E.SHIP_GOODS[j.goods]} · ${tf(j.t)}</p>${esc(j.invoice||'Presun')} · tržba ${eur(j.pay)} · náklad ${eur(j.cost)}`)).join('')||card('Zatiaľ bez dokončených plavieb.');
  return top+'<div class="stackv">'+body+'</div>';
}
let logisticsTab='supply';
function logisticsBuild(){
  const cities=E.LOG_CITIES.filter(k=>E.CITY[k]&&!E.logState().centres.some(h=>h.city===k));
  if(!cities.length)return toast('Všetky lokality už majú centrum.');
  openModal({title:'Výstavba centra',body:()=>`<label class="f" for="lg-city">Lokalita</label><select id="lg-city">${cities.map(k=>`<option value="${k}">${esc(cn(k))}</option>`).join('')}</select>
    <p>Dodávateľ dokončí sklad a prekladisko za 10 dní. Centrum bude zásobovať letiská a depá a zvládne jednu aktívnu zmluvu.</p>`,
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="lg-order">Postaviť · 480 000 €</button>',
    act(k){if(k==='lg-order')modalAct(()=>E.logBuild($('#lg-city').value));}});
}
function logisticsSign(city){
  const all=Object.keys(E.airports()),rail=E.railCities();
  const ports=all.filter(k=>!E.isForeign(k)&&(k===city||rail.includes(k)&&rail.includes(city)));
  if(!ports.length)return toast('Potrebujete letisko v meste alebo stanicu pripojenú k železničnej sieti.','warn');
  let via=ports.includes(city)?city:ports[0],to='FRA';
  const options=(keys,v)=>keys.map(k=>`<option value="${k}" ${v===k?'selected':''}>${esc(cn(k))}</option>`).join('');
  openModal({title:'Expresné diely · 90 dní',body:()=>{
    const q=E.logQuote(city,via,to);
    return `<label class="f" for="lg-via">Letisko odletu</label><select id="lg-via">${options(ports,via)}</select>
      <label class="f" for="lg-to">Letisko príletu</label><select id="lg-to">${options(all.filter(k=>k!==via),to)}</select>
      <p>Kamión z mesta ${esc(cn(q.from))} → centrum ${esc(cn(city))} ${city===via?'· miestne letisko':'→ vlak do mesta '+esc(cn(via))} → let do mesta ${esc(cn(to))}</p>
      <h3>${eur(q.pay)} za 3 t</h3><p>Najviac jedna zásielka denne. Po doručení vystavíme faktúru so splatnosťou 14 dní. Prevádzkové náklady hradí firma.</p>
      <p class="hint">Potrebujete skriňu alebo plachtu s vodičom, ${city===via?'':'kontajnerový vozeň, rušeň a rušňovodiča, '}nákladné lietadlo a posádku. Návrat techniky si naplánujte zvlášť. Po podpise môžete povoliť externý vlak a let.</p>`;
  },change(t){if(t.id==='lg-via')via=t.value;else if(t.id==='lg-to')to=t.value;else return;if(to===via)to='FRA';drawModal();},
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="lg-sign">Podpísať</button>',
    act(k){if(k==='lg-sign')modalAct(()=>E.logSign(city,via,to));}});
}
function freightPanel(city){
  const a=E.logState(),cities=city?[city]:[...new Set([...E.industryCampuses(),...a.centres.map(h=>h.city),...(S().materials?.owned||[]).map(f=>f.city)])];
  const hubs=cities.flatMap(E.freightHubs);
  if(!hubs.length)return '';
  return `<section class="card"><div class="hd"><h2>Prekládka nákladov</h2></div><div class="bd">
    <p class="hint">Dispečeri využívajú voľné sklady v mieste odchodu a príchodu. Náklad zákazníkov sa nepočíta do zásob na predaj.</p>
    ${hubs.map(h=>{
      const r=a.freight?.[h.key],jobs=(a.bays||[]).filter(b=>b.key===h.key);
      const trip=b=>esc(({rail:'Vlak',ship:'Loď',air:'Lietadlo'})[b.mode]+' · '+cn(b.from)+' → '+cn(b.to))+' · '+tf(b.qty);
      return `<div class="stack" style="padding:12px 0;border-top:1px solid var(--border)"><b>${esc(h.name)} · ${esc(cn(h.city))}</b>
      <div>Vlaky ${tf(r?.rail||0)} · Lode ${tf(r?.ship||0)} · Lietadlá ${tf(r?.air||0)}</div>
      <div>Úspora ${eur(r?.saving||0)}</div>
      ${jobs.map(b=>`<div>${badge(b.start>S().t?'Rezervované':'Prekládka','pri')} ${trip(b)} · do ${E.fmtT(b.end)}</div>`).join('')}
      ${r?.last?'<div class="sub">Naposledy · '+trip(r.last)+' · '+E.fmtT(r.last.end)+'</div>':jobs.length?'':'<div class="sub">Zatiaľ bez prekládky</div>'}</div>`;
    }).join('')}</div></section>`;
}
function vLogistics(){
  const a=E.logState(),active=a.contracts.filter(c=>c.stage!=='done'),rows=E.logTargets();
  const card=html=>`<section class="card"><div class="bd">${html}</div></section>`;
  const top=`<div class="vh"><div><h1>Logistika</h1><p>${a.centres.filter(h=>h.open).length} otvorených centier · ${a.delivered} dodávok · ${active.length} aktívnych zmlúv</p></div></div>
    ${card(`<div class="row wrap sp"><b>Dispečer · ${a.auto?'automaticky':'ručne'}</b><button class="btn sm" data-a="lg-auto">${a.auto?'Vypnúť':'Zapnúť automatiku'}</button></div>
    <p class="hint">Každých 15 minút kontroluje zásielky, letiská pod 5 000 l a depá s najviac 2 súpravami. Používa voľné vozidlá s prideleným vodičom.</p>`)}
    <div class="row wrap" style="margin:14px 0">${[['supply','Zásobovanie'],['contracts','Centrá a zmluvy'],['history','História']].map(([k,n])=>`<button class="btn sm ${logisticsTab===k?'pri':''}" data-a="lg-view" data-v="${k}">${n}</button>`).join('')}</div>`;
  let body='';
  if(logisticsTab==='supply'){
    body+=card(`<b>Vlastná doprava</b><p class="hint">Jet A-1 vyžaduje cisternu Schwarzmüller, ADR výbavu a vodiča s ADR. Palivo sa účtuje v cene letu. Balenia zabezpečuje letisko cez zmluvné zásobovanie.</p>
    <p class="hint">Do hotových autobusových a železničných dep vozí diely skriňa alebo plachta. Jeden servis spotrebuje jednu súpravu a stojí o 15 % menej. Bez zásob zostáva bežná cena.</p>`);
    for(const r of rows.sort((a,b)=>Number(b.low)-Number(a.low)||a.kind.localeCompare(b.kind))){
      const air=r.kind==='air',job=S().jobs.find(j=>j.id===r.job),name=air?'Letisko':r.kind==='bus'?'Autobusové depo':'Železničné depo';
      body+=card(`<div class="row wrap sp"><b>${name} · ${esc(cn(r.city))}</b>${badge(air?r.stock+' / 16 000 l':r.stock+' / 10 ks',r.low?'warn':'ok')}</div>
        ${bar(r.stock/(air?160:.1))}<div class="row wrap sp" style="margin-top:10px"><span class="hint">Zvoz z mesta ${esc(cn(r.source))}</span>
        ${job?badge('Na ceste · '+esc(E.V(job.vid)?.plate||''),'pri'):r.incoming?'Externá dodávka':!r.amount?'Plný sklad':`<button class="btn sm" data-a="lg-supply" data-v="${r.key}">Vyslať · ${r.amount} ${air?'l':'ks'}</button>`}</div>
        ${r.reason&&a.auto?`<p class="hint">${esc(r.reason)}</p>`:''}`);
    }
  }else if(logisticsTab==='contracts'){
    body+=card(`<div class="row wrap sp"><b>Prekladiská</b><button class="btn sm pri" data-a="lg-build">+ Postaviť centrum</button></div>`+
      a.centres.map(h=>`<div class="row wrap sp" style="margin-top:14px"><b>${esc(cn(h.city))}</b>${!h.open?'Otvorenie '+E.fmtT(h.ready):active.some(c=>c.city===h.city)?'Obsadené':`<button class="btn sm" data-a="lg-contract" data-v="${h.city}">Zmluva na 90 dní</button>`}</div>`).join(''))+freightPanel();
    const stages={waiting:'Čaká na zvoz',road:'Kamión na ceste',sorting:'Prekládka',railReady:'Čaká na vlak',train:'Vo vlaku',airReady:'Čaká na lietadlo',flight:'Letecká preprava',externalRail:'Externý vlak',external:'Externý let'};
    for(const c of active){
      const ready=c.stage==='waiting'?S().t>=c.next:['railReady','airReady'].includes(c.stage);
      body+=card(`<b>${[c.from,c.city,...(c.city===c.via?[]:[c.via]),c.to].map(k=>esc(cn(k))).join(' → ')}</b><p>${stages[c.stage]} ${c.stage==='waiting'&&!ready?'do '+E.fmtT(c.next):['sorting','external','externalRail'].includes(c.stage)?'do '+E.fmtT(c.ready):''}</p>
        <p>${c.closing?'Posledná zásielka':'Zmluva do '+E.fmtT(c.until)} · ${eur(c.pay)} / 3 t</p><p>Doručené ${c.count} · tržby ${eur(c.revenue)} · priame náklady ${eur(c.cost)}</p>
        ${c.reason?`<p class="hint">${esc(c.reason)}</p>`:''}
        <div class="row wrap">${ready?`<button class="btn pri sm" data-a="lg-send" data-id="${c.id}">Vypraviť</button>`:''}
        <button class="btn sm" data-a="lg-external" data-id="${c.id}">${c.external?'Vypnúť subdodávky':'Povoliť subdodávky'}</button>
        ${c.closing?'':`<button class="btn sm ghost" data-a="lg-close" data-id="${c.id}">Ukončiť</button>`}</div>`);
    }
  }else body=a.contracts.slice().reverse().map(c=>card(`<b>#${c.id} · ${esc(cn(c.city))} → ${esc(cn(c.to))}</b><p>${c.stage==='done'?'Ukončená':'Aktívna'} · ${c.count*3} t · ${c.invoice?'Posledná faktúra '+esc(c.invoice):'Bez faktúry'}</p>Tržby ${eur(c.revenue)} · náklady ${eur(c.cost)}`)).join('')||card('Zatiaľ bez zmlúv.');
  return top+'<div class="stackv">'+body+'</div>';
}
let airTab='fleet';
const airSpec=x=>({brand:'EIS',cat:'aircraft',id:x.model,cls:x.model,color:S().company.color||'#176ae3'});
const airCapacity=m=>m.seats?m.seats+' miest':tf(m.capacity);
const airLoad=q=>q.passengers?q.passengers+' osôb · '+eur(q.fare)+'/os.':q.cargo+' · '+tf(q.tonnes);
const airCities=()=>Object.entries(E.airports()).map(([c,k])=>`<option value="${c}">${k} · ${esc(cn(c))}</option>`).join('');
function airShop(model){
  const m=E.AIRCRAFT[model];if(!m)return;
  openModal({title:m.name,body:()=>`${view3(airSpec({model}))}<p>${airCapacity(m)} · ${m.speed} km/h · ${eur(m.price)}</p>
    <label class="f" for="air-base">Letisko dodania</label><select id="air-base">${airCities()}</select>
    <p class="hint">Servis po 60 letových hodinách stojí ${eur(m.service)} a trvá 6 hodín.</p>`,
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="air-order">Kúpiť · '+eur(m.price)+'</button>',
    act(k){if(k==='air-order')modalAct(()=>E.airBuy(model,$('#air-base').value));}
  });
}
function airMarket(id){
  const x=E.airState().planes.find(x=>x.id===id);if(!x)return;
  openModal({title:E.AIRCRAFT[x.model].name+' · '+cn(x.city),body:()=>E.airOffers(id).map(q=>`
    <div style="padding:12px 0;border-bottom:1px solid var(--line)">
    <div class="row wrap sp"><b>${esc(cn(q.to))} · ${kmf(q.distance)}</b>${badge(eur(q.margin),q.margin>0?'ok':'warn')}</div>
    <p>${esc(airLoad(q))} · ${dur(q.duration)}${weatherNote(q)}<br>${q.fuel} l · ${q.kits} bal. · ${q.pilot?'vlastný pilot':'zmluvný pilot'} · ${q.ground?'vlastný tím':'zmluvný tím'}</p>
    <div class="row wrap sp"><span>Tržba ${eur(q.pay)} · náklady ${eur(q.cost)}</span>
    <button class="btn sm pri" data-a="air-send" data-v="${esc(q.code)}" data-cost="${q.cost}" ${q.reason?'disabled':''}>${q.reason||'Vypraviť'}</button></div></div>`).join('')||'<p>Žiadne voľné ponuky. Nové pribúdajú o polnoci.</p>',
    foot:()=>'<button class="btn" data-a="mclose">Späť</button>',
    act(k,b){if(k==='air-send')modalAct(()=>E.airDispatch(id,b.dataset.v,+b.dataset.cost));}
  });
}
function airPolicy(){
  const p=E.airState().policy,items=[['auto','Vyberať ziskové lety každých 15 minút podľa výnosu za hodinu'],['external','Pri nedostatku vlastných ľudí použiť zmluvnú obsluhu'],['supply','Objednať dodávku pri poklese pod 5 000 l alebo 120 balení za 350 €'],['service','Servis po 54 hodinách letu za cenu podľa modelu']];
  openModal({title:'Letecký dispečing',body:()=>items.map(([k,n])=>`<label class="row" style="padding:10px 0"><input type="checkbox" style="width:auto" id="ap-${k}" ${p[k]?'checked':''}>${n}</label>`).join('')+
    `<label class="f" for="ap-min">Minimálny výnos po priamych nákladoch (€ za let)</label><input id="ap-min" type="number" min="0" value="${p.minimum}">`,
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="ap-save">Uložiť</button>',
    act(k){if(k==='ap-save')modalAct(()=>E.airSettings({...Object.fromEntries(items.map(([key])=>[key,$('#ap-'+key).checked])),minimum:$('#ap-min').valueAsNumber}));}
  });
}
function airRecruit(role){
  const pilot=role==='pilot',fee=pilot?3500:1800;
  openModal({title:pilot?'Prijať pilota':'Prijať pozemný tím',body:()=>`<p>${pilot?'Pilot po prílete odpočíva 10 hodín v cieli. Úspora 420 € za let.':'Tím zostáva na letisku. Skráti odbavenie zo 45 na 25 minút a ušetrí 180 € za let.'}</p>
    <label for="air-hq" class="f">Letisko</label><select id="air-hq">${airCities()}</select><p>Mzda ${eur(pilot?4200:2600)} za 30 dní</p>`,
    foot:()=>`<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="ap-hire">Prijať · ${eur(fee)}</button>`,
    act(k){if(k==='ap-hire')modalAct(()=>E.airStaffHire(role,$('#air-hq').value));}
  });
}
function vAir(){
  const a=E.airState(),p=a.policy,now=S().t;
  const card=html=>`<section class="card"><div class="bd">${html}</div></section>`;
  const top=`<div class="vh"><div><h1>Letecká doprava</h1>${hubButton('air')}<p>${a.jobs.length} na linke z ${a.planes.length} · ${a.passengers} cestujúcich · ${tf(a.tonnes)}</p></div></div>
    ${card(`<div class="row wrap sp"><b>Dispečer · ${p.auto?'automaticky od '+eur(p.minimum):'ručné lety'}</b><button class="btn sm" data-a="air-policy">Nastaviť dispečing</button></div><span class="sub">Tržby ${eur(a.revenue)} · náklady ${eur(a.cost)} · ${p.external?'zmluvná výpomoc':'iba vlastný personál'}</span>`)}
    <div class="row wrap" style="margin:14px 0">${[['fleet','Lietadlá'],['bases','Letiská'],['staff','Personál'],['log','História']].map(([k,n])=>`<button class="btn sm ${airTab===k?'pri':''}" data-a="air-view" data-v="${k}">${n}</button>`).join('')}</div>`;
  let body='';
  if(airTab==='bases'){
    body=card('Palivo a balenia sa účtujú v cene letu. Zmluvná dodávka trvá 2 hodiny. Nové letiská nájdeš v časti Stavebné projekty → Verejné obstarávanie.');
    for(const [city,code] of Object.entries(E.airports())){
      const b=E.airBase(city),team=a.staff.filter(d=>d.city===city&&!d.job&&d.ready<=now);
      body+=card(`<div class="row wrap sp"><b>${code} · ${esc(cn(city))}</b>${E.AIRPORTS[city]?'':badge('Vybudované','ok')}</div>
        <p>Palivo ${b.fuel} / 16 000 l</p>${bar(b.fuel/160)}<p>Odbavenie ${b.kits} / 300 bal.</p>${bar(b.kits/3)}
        <p>Voľní piloti ${team.filter(d=>d.role==='pilot').length} · tímy ${team.filter(d=>d.role==='ground').length}</p>
        ${b.delivery?'Dodávka príde '+E.fmtT(b.delivery.eta):`<button class="btn sm" data-a="air-restock" data-v="${city}" ${b.kits===300&&b.fuel===16000?'disabled':''}>Externá dodávka · 350 €</button>`}
        <p>${S().jobs.some(j=>j.supply?.key==='air-'+city)?'Cisterna je na ceste':b.fuel<16000&&!b.delivery?`<button class="btn sm" data-a="lg-supply" data-v="air-${city}">Vyslať vlastnú cisternu</button>`:''}</p>`);
    }
  }else if(airTab==='staff'){
    body=card(`<h3>Mzdy za 30 dní · ${eur(a.staff.reduce((n,d)=>n+d.wage,0))}</h3><div class="row wrap"><button class="btn pri" data-a="air-recruit" data-v="pilot">+ Pilot</button><button class="btn" data-a="air-recruit" data-v="ground">+ Pozemný tím</button></div>`);
    for(const d of a.staff)body+=card(`<div class="row wrap sp"><b>${esc(d.name)} · ${eur(d.wage)}</b><button class="btn sm" data-a="air-release" data-id="${d.id}" ${d.job||d.ready>now?'disabled':''}>Prepustiť</button></div>${esc(cn(d.city))} · ${d.job?'Na lete':d.ready>now?'Dostupný od '+E.fmtT(d.ready):'Voľný'}`);
  }else if(airTab==='log'){
    body=a.history.map(j=>card(`<b>${esc(cn(j.from))} → ${esc(cn(j.to))} · #${j.plane}</b><p>${E.fmtT(j.arrive)} · ${esc(airLoad(j))}</p>${esc(j.invoice)} · ${eur(j.pay)} · po nákladoch ${eur(j.pay-j.cost)}`)).join('')||card('Zatiaľ bez dokončených letov.');
  }else{
    for(const x of a.planes){
      const j=a.jobs.find(y=>y.id===x.job),m=E.AIRCRAFT[x.model],busy=j||x.serviceUntil>now;
      body+=card(`<div class="row wrap">${ic3(airSpec(x),'md')}<div><b>${m.name} #${x.id}</b><span class="sub">${esc(E.airMapState(x).status)} · ${airCapacity(m)}</span></div></div>
        <p>${j?esc(airLoad(j))+' · dokončenie '+E.fmtT(j.arrive):!busy&&x.reason?esc(x.reason):''}</p>
        <p>${kmf(x.km)} · od servisu ${dur(x.minutes)} / 60 h</p>${bar(x.minutes/36)}
        <div class="row wrap" style="margin-top:12px"><button class="btn sm" data-a="air-map" data-id="${x.id}">Mapa</button>
        ${p.auto?`<button class="btn sm" data-a="air-manual" data-id="${x.id}">${x.manual?'Zapnúť automatiku':'Prepnúť na ručné'}</button>`:''}
        ${busy?'':`<button class="btn pri" data-a="air-market" data-id="${x.id}">${m.seats?'Osobné lety':'Nákladné lety'}</button>
        <button class="btn sm" data-a="air-care" data-id="${x.id}" ${x.minutes?'':'disabled'}>Servis · ${eur(m.service)}</button>
        <button class="btn sm ghost" data-a="air-sell" data-id="${x.id}">Predať</button>`}</div>`);
    }
    body+=card(`<h3>Nákup lietadla</h3>${Object.entries(E.AIRCRAFT).map(([k,m])=>`<div class="row wrap sp" style="margin-top:16px">${ic3(airSpec({model:k}),'md')}<div class="grow"><b>${m.name}</b><span class="sub">${airCapacity(m)} · ${m.speed} km/h</span></div><button class="btn sm" data-a="air-buy" data-v="${k}">${eur(m.price)}</button></div>`).join('')}`);
  }
  return top+'<div class="stackv">'+body+'</div>';
}
function railAutoPanel(){
  const a=E.railAutomation(),p=E.railwayState();
  const depots=p.builds.filter(x=>x.kind==='depot'&&x.done).map(x=>cn(x.from));
  return `<section class="card"><div class="bd">
    <div class="row wrap sp"><b>Automatický dispečer ${badge(a.enabled?'Zapnutý':'Vypnutý',a.enabled?'ok':'')}</b>
    <button class="btn pri sm" data-a="rail-auto">Nastavenia</button></div>
    <p>Vypravené tento mesiac · ${a.runs} · minimum ${eur(a.minimum)} po priamych nákladoch</p>
    ${a.last?'<p class="hint">Posledný vlak #'+a.last.loco+' · '+esc(cn(a.last.from)+' → '+cn(a.last.to))+' · '+E.fmtT(a.last.t)+' · '+eur(a.last.margin)+'</p>':''}
    ${a.enabled&&a.notes.length?'<details><summary>Čakajúce rušne ('+a.notes.length+')</summary>'+a.notes.map(n=>'<p class="hint">'+esc(n)+'</p>').join('')+'</details>':''}
    <p><b>Údržba v depách</b> · ${a.maintenance?'zapnutá':'vypnutá'} · ${eur(a.spent)} / ${eur(a.limit)}</p>
    ${bar(a.limit?a.spent*100/a.limit:0)}
    <p class="hint">Depá · ${esc(depots.join(', ')||'žiadne')} · zostáva ${eur(a.limit-a.spent)}</p>
    ${a.serviceNote?'<p class="warn">'+esc(a.serviceNote)+'</p>':''}
  </div></section>`;
}
function railAutoModal(){
  const a=E.railAutomation();
  openModal({title:'Železničný dispečer a servis',body:()=>`
    <label class="chk"><input type="checkbox" id="ra-on" ${a.enabled?'checked':''}> Automaticky vypravovať nákladné vlaky</label>
    <p class="hint">Každých 30 minút vyberie najvýnosnejšiu jazdu za hodinu pre voľný rušeň, vhodné vozne a odpočinutého rušňovodiča. Pravidelné linky a intermodálne rezervácie majú prednosť.</p>
    <label class="f" for="ra-min">Minimálny výnos po priamych nákladoch (€)</label><input id="ra-min" type="number" min="0" value="${a.minimum}">
    <label class="chk"><input type="checkbox" id="ra-care" ${a.maintenance?'checked':''}> Údržba rušňov a vozňov vo vlastných depách</label>
    <label class="f" for="ra-limit">Mesačný limit automatického servisu (€)</label><input id="ra-limit" type="number" min="${a.spent}" value="${a.limit}">
    <p class="hint">Prevencia od 95 % intervalu, s garážmajstrom v službe od 90 %. Mechanici znižujú cenu a trvanie. Samostatne zapnutý servis linky funguje aj mimo depa a čerpá ten istý limit. Ručný servis je mimo limitu.</p>`,
    foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="ra-save">Uložiť</button>',
    act(k){if(k==='ra-save')modalAct(()=>E.setRailAutomation($('#ra-on').checked,$('#ra-care').checked,$('#ra-limit').valueAsNumber,$('#ra-min').valueAsNumber));}
  });
}
function vRailway(){
  const p=E.railwayState(),s=S(),city=railDefaultCity(),group=(t,b)=>'<section class="card rail-section"><div class="hd"><h2>'+t+'</h2></div>'+b+'</section>';
  const top='<section class="card"><div class="hd"><h2>Železničná doprava</h2>'+badge(p.licensed?'Licencia aktívna':'Bez licencie',p.licensed?'ok':'warn')+'</div><div class="bd"><div class="rail-stats"><div><span>Rušne</span><b>'+p.locos.length+'</b></div><div><span>Vagóny</span><b>'+p.wagons.length+'</b></div><div><span>Vlaky na trase</span><b>'+p.jobs.length+'</b></div><div><span>Prepravené</span><b>'+nf0.format(p.tonnes)+' t</b></div></div><div class="row wrap"><button class="btn '+(p.licensed?'':'pri')+'" data-a="rail-license" '+(p.licensed?'disabled':'')+'>Licencia '+eur(D.RAIL_LICENSE)+'</button><button class="btn" data-a="rail-network">Železničná mapa</button></div><p class="hint">'+E.railCities().length+' terminálov · '+E.railwayNetwork().length+' modelových úsekov. Elektrické rušne vyžadujú elektrifikovanú trasu.</p></div></section>';
  const shops=group('Predaj železničnej techniky','<div class="bd rail-shop">'+Object.entries(D.RAIL_LOCOS).map(([k,m])=>'<div class="rail-product">'+ic3(railModel('loco',k))+'<b>'+esc(m.n)+'</b><span class="sub">'+(m.traction==='diesel'?'Diesel':'Elektrický')+' · '+(m.unit?m.seats+' miest':m.mass+' t súprava')+'</span><button class="btn sm pri" data-a="rail-buy" data-k="loco" data-v="'+k+'" '+(!p.licensed?'disabled':'')+'>'+eur(m.price)+'</button></div>').join('')+Object.entries(D.RAIL_WAGONS).map(([k,m])=>'<div class="rail-product">'+ic3(railModel('wagon',k))+'<b>'+esc(m.n)+'</b><span class="sub">'+(m.seats?m.seats+' miest':m.capacity?m.capacity+' t':'Doplnkový vozeň')+' · '+esc(m.cargo)+'</span><button class="btn sm pri" data-a="rail-buy" data-k="wagon" data-v="'+k+'" '+(!p.licensed?'disabled':'')+'>'+eur(m.price)+'</button></div>').join('')+'</div>');
  const active=group('Vypravené vlaky',table([{k:'r',h:'Trasa'},{k:'t',h:'Náklad'},{k:'p',h:'Postup'},{k:'a',h:'Akcia',act:true}],p.jobs.map(j=>({r:'<b>'+esc(cn(j.from)+' → '+cn(j.to))+'</b><span class="sub">'+E.fmtT(j.arrive)+' · '+kmf(j.route.len)+'</span>',t:j.passenger?j.passengers+' cestujúcich · '+j.wagons.length+' voz.':j.tonnes?j.tonnes+' t · '+j.wagons.length+' vag.':'Prázdny presun',p:bar(E.railMapState(p.locos.find(l=>l.id===j.loco)).progress*100),a:'<button class="btn sm" data-a="rail-map" data-id="'+j.loco+'">Mapa</button>'})),{empty:'Momentálne žiadny vlak na trase.'}));
  const market=group('Burza železničných prepráv','<div class="bd"><label class="f" for="rail-market-city">Nakladací terminál</label><select id="rail-market-city">'+railCityOptions(city)+'</select><p class="hint">Ponuky sa obnovujú každý herný deň. Faktúra so splatnosťou 30 dní po doručení.</p></div>'+table([{k:'r',h:'Trasa'},{k:'t',h:'Náklad'},{k:'p',h:'Cena'},{k:'a',h:'Akcia',act:true}],p.offers.filter(o=>o.from===city&&o.exp>s.t).map(o=>({r:'<b>'+esc(cn(o.from)+' → '+cn(o.to))+'</b><span class="sub">do '+E.fmtT(o.exp)+'</span>',t:o.tonnes+' t · '+esc(D.RAIL_WAGONS[o.model].cargo),p:eur(o.pay),a:'<button class="btn sm pri" data-a="rail-sign" data-id="'+o.id+'">Zostaviť vlak</button>'})),{empty:p.licensed?'Žiadna voľná ponuka v tomto termináli.':'Najprv získajte licenciu.'}));
  const fleet=group('Rušne',table([{k:'m',h:'Rušeň'},{k:'s',h:'Stav / kilometre'},{k:'a',h:'Akcie',act:true}],p.locos.map(l=>({m:'<div class="row">'+ic3(railModel('loco',l.model),'md',railSpec(l))+'<b>'+esc(D.RAIL_LOCOS[l.model].n)+' #'+l.id+'</b></div>',s:esc(E.railStatus(l))+(l.rent?'<span class="sub">Nájom do '+E.fmtT(l.rent.until)+'</span>':'')+(E.railAssetLocked('loco',l.id)?'<span class="sub">Pravidelná linka</span>':'')+'<span class="sub">Servis '+kmf(l.serviceKm)+' / '+kmf(D.RAIL_LOCOS[l.model].serviceKm)+'</span>',a:'<button class="btn sm" data-a="rail-map" data-id="'+l.id+'">Mapa</button> <button class="btn sm" data-a="rail-detail" data-id="'+l.id+'">3D</button> <button class="btn sm" data-a="rail-move" data-id="'+l.id+'" '+(l.job||l.serviceUntil>s.t||E.railAssetLocked('loco',l.id)?'disabled':'')+'>Presun</button> <button class="btn sm" data-a="rail-service" data-id="'+l.id+'" '+(l.job||l.serviceUntil>s.t||!l.serviceKm?'disabled':'')+'>Servis</button> <button class="btn sm" data-a="rail-sell" data-k="loco" data-id="'+l.id+'" '+(l.job||l.serviceUntil>s.t||E.railAssetLocked('loco',l.id)?'disabled':'')+'>Predať</button>'+(l.rent?' <button class="btn sm" data-a="rail-rent-extend" data-k="loco" data-id="'+l.id+'">Predĺžiť</button> <button class="btn sm" data-a="rail-rent-return" data-k="loco" data-id="'+l.id+'">Vrátiť nájom</button>':'')})),{empty:'Nemáte zakúpený rušeň.'}));
  const groups=new Map();
  for(const w of p.wagons){const state=railWagonState(w);if(railFilterCity!=='all'&&w.city!==railFilterCity||railFilterModel!=='all'&&w.model!==railFilterModel||railFilterStatus!=='all'&&state!==railFilterStatus)continue;
    const k=w.city+'|'+w.model+'|'+state;let g=groups.get(k);if(!g)groups.set(k,g={city:w.city,model:w.model,state,count:0,ids:[]});g.count++;g.ids.push(w.id);}
  const wagonCities=[...new Set(p.wagons.map(w=>w.city))].sort((a,b)=>cn(a).localeCompare(cn(b),'sk'));
  const opts=(arr,val)=>arr.map(([k,n])=>'<option value="'+esc(k)+'" '+(k===val?'selected':'')+'>'+esc(n)+'</option>').join('');
  const wagons=group('Vagóny podľa typu, terminálu a stavu','<div class="bd rail-filter"><label>Terminál<select id="rail-filter-city">'+opts([['all','Všetky'],...wagonCities.map(c=>[c,cn(c)])],railFilterCity)+'</select></label><label>Typ<select id="rail-filter-model">'+opts([['all','Všetky'],...Object.entries(D.RAIL_WAGONS).map(([k,m])=>[k,m.n])],railFilterModel)+'</select></label><label>Stav<select id="rail-filter-status">'+opts([['all','Všetky'],['idle','Voľné'],['line','Rezervované'],['job','Vo vlaku'],['service','V servise'],['expired','Nájom skončil']],railFilterStatus)+'</select></label></div>'+table([{k:'m',h:'Typ'},{k:'s',h:'Terminál / stav'},{k:'n',h:'Počet'},{k:'a',h:'Akcia',act:true}],[...groups.values()].sort((a,b)=>cn(a.city).localeCompare(cn(b.city),'sk')||a.model.localeCompare(b.model)).map(g=>({m:esc(D.RAIL_WAGONS[g.model].n),s:esc(cn(g.city))+' · '+({job:'Vo vlaku',line:'Rezervované',idle:'Voľné',service:'V servise',expired:'Nájom skončil'})[g.state],n:'<b>'+g.count+'</b>',a:'<button class="btn sm" data-a="rail-wagon-group" data-v="'+esc(g.city+'|'+g.model+'|'+g.state)+'">Detail</button>'})),{empty:'Žiadne vagóny podľa filtra.'}));
  const crew=group('Rušňovodiči','<div class="bd row wrap sp"><span class="hint">'+eur(D.RAIL_WAGE)+' / mesiac</span><button class="btn sm pri" data-a="rail-hire" '+(!p.licensed?'disabled':'')+'>Prijať rušňovodiča</button></div>'+table([{k:'m',h:'Rušňovodič'},{k:'s',h:'Terminál / stav'},{k:'a',h:'Akcia',act:true}],p.crew.map(d=>({m:esc(d.name),s:esc(cn(d.city))+' · '+(d.job?'Na turnuse':d.transfer?'Presun do '+cn(d.transfer.to)+' · '+E.fmtT(d.transfer.end):d.ready>s.t?'Odpočinok do '+E.fmtT(d.ready):'Voľný'),a:'<button class="btn sm" data-a="rail-fire" data-id="'+d.id+'" '+(d.job||E.railAssetLocked('crew',d.id)?'disabled':'')+'>Prepustiť</button> <button class="btn sm" data-a="rail-crew-transfer" data-id="'+d.id+'">Presun</button>'})),{empty:'Nemáte rušňovodiča.'}));
  const hist=group('História prepráv',table([{k:'r',h:'Trasa'},{k:'t',h:'Náklad'},{k:'p',h:'Faktúra'},{k:'c',h:'Priame náklady'}],p.history.slice(0,20).map(j=>({r:esc(cn(j.from)+' → '+cn(j.to))+'<span class="sub">'+E.fmtT(j.done)+'</span>',t:j.passenger?j.passengers+' cestujúcich':j.tonnes+' t',p:eur(j.pay),c:eur(j.cost)})),{empty:'Zatiaľ bez dokončených prepráv.'}));
  const tabs=[['dispatch','Dispečing'],['fleet','Vozový park'],['passenger','Osobná doprava'],['freight','Kontrakty'],['schedule','Grafikon'],['integrated','Intermodál'],['consists','Súpravy'],['tenders','Železničné zákazky'],['build','Výstavba'],['shop','Predajcovia'],['history','História']];
  const nav='<div class="section-nav section-nav-long"><div class="rail-nav">'+tabs.map(([k,n])=>'<button class="btn '+(railTab===k?'pri':'')+'" aria-pressed="'+(railTab===k)+'" data-a="rail-tab" data-v="'+k+'">'+n+'</button>').join('')+'</div><label class="section-picker"><span>Vybrať sekciu</span><select id="rail-section-picker" aria-label="Sekcia železnice">'+tabs.map(([k,n])=>'<option value="'+k+'" '+(railTab===k?'selected':'')+'>'+esc(n)+'</option>').join('')+'</select></label></div>';
  return top+hubButton('rail')+nav+({dispatch:railAutoPanel()+active+market,fleet:railAutoPanel()+fleet+wagons+crew,passenger:railPassengerView(group),freight:railFreightView(group),schedule:railScheduleView(group),integrated:chainPanel(group),consists:railConsistsView(group),tenders:railTendersView(group),build:railBuildView(group),shop:shops,history:hist}[railTab]||active+market);
}

/* ---------- multiplayer: separate server-authoritative business ---------- */
const marketIdentity=()=>CLOUD_ON&&CCFG.market!==false&&USER?.cloud&&Cloud.ses?.uid&&USER.id==='c_'+Cloud.ses.uid&&!isSandbox()?Cloud.ses.uid:null;
const marketClient=window.EISMarket.createClient({
  identity:marketIdentity, store:LS,
  uuid:()=>{const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const x=Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');return x.slice(0,8)+'-'+x.slice(8,12)+'-'+x.slice(12,16)+'-'+x.slice(16,20)+'-'+x.slice(20);},
  async rpc(method,body,uid){await Cloud.token();if(marketIdentity()!==uid)throw new Error('AUTH_REQUIRED');return Cloud.req('/rest/v1/rpc/'+method,{method:'POST',body});}
});
const newMarketState=()=>({uid:null,offset:0,data:null,busy:false,error:''});
let marketState=newMarketState();
const marketLabels={aggregate:'Kamenivo',sand:'Piesok',cement:'Cement',steel:'Oceľ'};
const moneyCents=n=>eur2(n/100);
function marketRedraw(st){if(st===marketState&&S()&&view==='online')render();}
async function marketRefresh(offset=0) {
  const uid=marketIdentity();
  if(!uid)return;
  if(marketState.uid!==uid)marketState={...newMarketState(),uid};
  const st=marketState;
  if(st.busy||marketClient.busy)return;
  st.busy=true;st.error='';marketRedraw(st);
  try{
    const data=await marketClient.read(offset);
    if(marketIdentity()===uid&&marketState===st){st.data=data;st.offset=offset;}
  }catch(e){if(marketIdentity()===uid&&marketState===st){st.data=null;st.error=EISMarket.errorText(e);}}
  finally{st.busy=false;marketRedraw(st);}
}
async function marketRun(operation,payload,retry=false) {
  const uid=marketIdentity(),st=marketState;
  if(!uid||st.uid!==uid||st.busy||marketClient.busy)return;
  const pending=marketClient.pending();
  if(pending&&!retry)return toast('Najprv dokončite nepotvrdenú transakciu.','warn');
  st.busy=true;st.error='';marketRedraw(st);
  try{
    const op=retry?pending?.p_operation:operation;
    if(retry)await marketClient.retry();else await marketClient.command(operation,payload);
    if(marketIdentity()===uid&&marketState===st)toast(EISMarket.messages[op]||'Server potvrdil transakciu.','ok');
  }catch(e){
    if(marketIdentity()===uid&&marketState===st){
      st.error=e.message==='STORAGE'?'Identifikátor transakcie sa nepodarilo uložiť. Obchod nebol odoslaný.':EISMarket.errorText(e);
      toast(st.error,'warn');
    }
  }finally{st.busy=false;marketRedraw(st);}
  if(marketIdentity()===uid&&marketState===st&&!st.error)await marketRefresh(0);
}
function marketRegisterModal(){
  if(!marketIdentity()||marketState.busy||marketClient.pending()||marketState.data?.company)return;
  openModal({title:'Založiť online firmu',body:()=>'<p>Každý účet dostane raz 100 000 € a 100 t každého materiálu. Online majetok je oddelený od kariéry.</p><label class="f" for="online-name">Názov verejnej firmy (bez osobných údajov)</label><input id="online-name" maxlength="48" value="'+esc(S().company.name.slice(0,48))+'">',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="online-ok">Založiť</button>',act(a){if(a!=='online-ok')return;const name=$('#online-name').value.trim();if(name.length<3||name.length>48){$('#merr').textContent='Zadajte názov s 3 – 48 znakmi.';return;}closeModal();marketRun('register',{name});}});
}
function marketListModal(){
  if(!marketIdentity()||marketState.busy||marketClient.pending()||!marketState.data?.company)return;
  const stock=marketState.data.stock;
  openModal({title:'Vystaviť ponuku materiálu',body:()=>'<label class="f" for="online-material">Materiál (dostupnosť)</label><select id="online-material">'+stock.map(s=>'<option value="'+esc(s.material)+'" '+(s.tonnes<1?'disabled':'')+'>'+esc(s.label)+' · '+nf0.format(s.tonnes)+' t</option>').join('')+'</select><label class="f" for="online-qty">Množstvo v tonách</label><input id="online-qty" type="number" min="1" max="10000" step="1" value="10"><label class="f" for="online-price">Cena za tonu (€)</label><input id="online-price" inputmode="decimal" value="25,00"><p class="hint">Materiál sa rezervuje. Kupujúci kupuje celú ponuku naraz.</p>',foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="online-ok">Zverejniť</button>',act(a){if(a!=='online-ok')return;const material=$('#online-material').value,tonnes=Number($('#online-qty').value),unit_cents=EISMarket.cents($('#online-price').value);if(!Number.isInteger(tonnes)||tonnes<1||tonnes>10000||!unit_cents||!stock.some(s=>s.material===material&&s.tonnes>=tonnes)){$('#merr').textContent='Skontrolujte sklad, celé tony a cenu 1 – 10 000 €.';return;}closeModal();marketRun('list',{material,tonnes,unit_cents});}});
}
function marketOfferModal(id,cancel){
  if(!marketIdentity()||marketState.busy||marketClient.pending()||!marketState.data?.company)return;
  const l=(cancel?marketState.data.mine:marketState.data.listings).find(x=>x.id===id);
  if(!l)return;
  const total=l.tonnes*l.unit_cents;
  openModal({title:cancel?'Stiahnuť ponuku':'Potvrdiť nákup',body:()=>'<p><b>'+esc(marketLabels[l.material]||l.material)+' · '+nf0.format(l.tonnes)+' t</b></p>'+(cancel?'<p>Celé množstvo sa vráti do vášho online skladu.</p>':'<p>Predajca: '+esc(l.seller_name)+'</p><p>Cena spolu: <b>'+moneyCents(total)+'</b></p><p>Skladový prevod prebehne na serveri. Fyzická doprava zatiaľ nie je súčasťou online trhu.</p>'),foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="online-ok">'+(cancel?'Stiahnuť':'Kúpiť')+'</button>',act(a){if(a!=='online-ok')return;closeModal();marketRun(cancel?'cancel':'buy',cancel?{listing_id:id}:{listing_id:id,total_cents:total});}});
}
function vOnline(){
  const shell=(body)=>'<section class="card"><div class="bd"><h2>Obchod medzi hráčmi</h2>'+body+'</div></section>';
  if(isSandbox())return shell('<p>Online obchod nie je dostupný v testovacom režime. Prepnite na riadnu kariéru.</p>');
  if(!CLOUD_ON||CCFG.market===false)return shell('<p>Online server ešte nie je nakonfigurovaný. Táto funkcia sa aktivuje po nasadení databázy.</p>');
  if(!marketIdentity())return shell('<p>Na obchodovanie použite online účet. Lokálna firma zostáva samostatná.</p>');
  const st=marketState.uid===marketIdentity()?marketState:newMarketState(),d=st.data,p=marketClient.pending(),disabled=st.busy||!!p;
  const controls='<div class="row wrap sp"><p class="hint">Online kapitál a materiál sú oddelené od vašej kariéry.</p><button class="btn sm" data-a="online-refresh" '+(st.busy?'disabled':'')+'>Obnoviť trh</button></div>'+(st.error?'<p class="err" role="status">'+esc(st.error)+'</p>':'')+(p?'<div class="bd"><p>Čaká nepotvrdená transakcia. Opakovaním odošlete ten istý identifikátor; obchod sa nevykoná dvakrát.</p><button class="btn pri" data-a="online-retry" '+(st.busy?'disabled':'')+'>Dokončiť transakciu</button></div>':'');
  if(!d)return shell(controls+'<p class="hint">'+(st.busy?'Načítavam online údaje…':'Obnovte údaje zo servera.')+'</p>');
  if(!d.company)return shell(controls+'<p>Založte samostatnú online firmu a vstúpte na trh.</p><button class="btn pri" data-a="online-register" '+(disabled?'disabled':'')+'>Založiť online firmu</button>');
  const cols=[{k:'m',h:'Materiál'},{k:'q',h:'Množstvo',num:true},{k:'p',h:'Cena/t',num:true},{k:'t',h:'Spolu',num:true},{k:'a',h:'Akcia'}];
  const offer=(l,mine)=>({m:'<b>'+esc(marketLabels[l.material]||l.material)+'</b>'+(!mine?'<span class="sub">'+esc(l.seller_name)+'</span>':''),q:nf0.format(l.tonnes)+' t',p:moneyCents(l.unit_cents),t:moneyCents(l.tonnes*l.unit_cents),a:'<button class="btn sm '+(mine?'':'pri')+'" data-a="online-'+(mine?'cancel':'buy')+'" data-id="'+esc(l.id)+'" '+(disabled||(!mine&&d.company.balance<l.tonnes*l.unit_cents)?'disabled':'')+'>'+ (mine?'Stiahnuť':'Kúpiť')+'</button>'});
  const section=(title,body)=>'<section class="card"><div class="bd"><h3>'+title+'</h3></div>'+body+'</section>';
  return shell(controls+'<h3>'+esc(d.company.name)+'</h3><div class="row wrap sp"><div><span class="hint">Online účet</span><h2>'+moneyCents(d.company.balance)+'</h2></div><button class="btn pri" data-a="online-list" '+(disabled||!d.stock.some(s=>s.tonnes>0)?'disabled':'')+'>Predať materiál</button></div>')+
    section('Online sklad',table([{k:'m',h:'Materiál'},{k:'q',h:'Voľné množstvo',num:true}],d.stock.map(s=>({m:esc(s.label),q:nf0.format(s.tonnes)+' t'}))))+
    section('Ponuky iných firiem',table(cols,d.listings.map(l=>offer(l,false)),{empty:'Na tejto strane nie sú žiadne ponuky.'})+'<div class="bd row wrap sp"><button class="btn sm" data-a="online-page" data-v="-1" '+(st.busy||st.offset===0?'disabled':'')+'>Predošlé</button><span>Strana '+(st.offset/50+1)+'</span><button class="btn sm" data-a="online-page" data-v="1" '+(st.busy||d.listings.length<50?'disabled':'')+'>Ďalšie</button></div>')+
    section('Moje rezervované ponuky',table(cols,d.mine.map(l=>offer(l,true)),{empty:'Nemáte aktívne ponuky.'}))+
    section('História obchodov',table([{k:'m',h:'Materiál'},{k:'a',h:'Operácia'},{k:'p',h:'Partner'},{k:'q',h:'Množstvo',num:true},{k:'t',h:'Suma',num:true},{k:'d',h:'Dátum'}],d.history.map(l=>({m:esc(marketLabels[l.material]||l.material),a:l.status==='cancelled'?'Stiahnutá ponuka':l.direction==='sale'?'Predaj':'Nákup',p:esc(l.partner||'—'),q:nf0.format(l.tonnes)+' t',t:l.status==='cancelled'?'—':moneyCents(l.unit_cents*l.tonnes),d:esc(new Date(l.closed_at).toLocaleString('sk-SK'))})),{empty:'Zatiaľ bez transakcií.'}));
}

const VIEWS = { vo:vVO, vyroba:vProduction, upozornenia:vUpozornenia, priemysel:vInvestment, letectvo:vAir, plavba:vWater, logistika:vLogistics, zeleznica:vRailway, autobusy:vBus, online:vOnline,  ekonomika:vEkonomika, kalendar:vCalendar, materialy: vMaterialy, kampan: vKampan, areal: vAreal, prirucka: vPrirucka, kariera: vKariera, statistiky: vStatistiky, pobocky: vPobocky, poistenie: vPoistenie, trh: vTrh, projekty: vProjekty, banka: vBanka, dielna: vDielna, naklady: vNaklady, uspechy: vUspechy, prehlad: vPrehlad, mapa: vMapa, dispecing: vDispecing, zakazky: vZakazky, stavby: vStavby, flotila: vFlotila, zamestnanci: vZamestnanci, predajcovia: vPredajcovia, bazar: vBazar, financie: vFinancie, nastavenia: vNastavenia };
/* Prekresľovanie bez výmeny prvkov: zachová tlačidlá pod kurzorom, fokus aj posun stránky,
   aby klik fungoval vždy na prvý raz. Prvky s data-keep sa nemenia (mapa, graf). */
function morph(el, html) {
  const tpl = document.createElement('template'); tpl.innerHTML = html;
  patchChildren(el, tpl.content);
}
function patchChildren(a, b) {
  const an = Array.from(a.childNodes), bn = Array.from(b.childNodes);
  for (let i = 0; i < bn.length; i++) { if (i < an.length) patchNode(an[i], bn[i]); else a.appendChild(bn[i]); }
  for (let i = bn.length; i < an.length; i++) an[i].remove();
}
function patchNode(x, y) {
  if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName || (x.nodeType === 1 && x.id !== y.id)) { x.replaceWith(y); return; }
  if (x.nodeType !== 1) { if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue; return; }
  for (const at of Array.from(x.attributes)) if (!y.hasAttribute(at.name) && !(at.name==='open'&&x.matches('.dispatch-reject,.plant-stock-row details'))) x.removeAttribute(at.name);
  for (const at of Array.from(y.attributes)) if (x.getAttribute(at.name) !== at.value) x.setAttribute(at.name, at.value);
  if (x.hasAttribute('data-keep')) return;
  const focused = x === document.activeElement;
  if (x.nodeName === 'INPUT') { if (!focused && x.type !== 'file' && x.value !== y.value) x.value = y.value; if (!focused && (x.type === 'checkbox' || x.type === 'radio')) x.checked = y.checked; return; }
  if (x.nodeName === 'TEXTAREA') { if (!focused && x.value !== y.value) x.value = y.value; return; }
  patchChildren(x, y);
  if (x.nodeName === 'SELECT' && !focused) { const sel = Array.from(x.options).findIndex(op => op.hasAttribute('selected')); if (sel >= 0 && x.selectedIndex !== sel) x.selectedIndex = sel; }
}
let renderedView = null;
function render() {
  if (!S()) return;
  if (S().pendingLevel && !MOD) { const n = S().pendingLevel; S().pendingLevel = null; saveGame(); setTimeout(() => levelModal(n), 60); }
  if (S().pendingReport && !MOD) { const y = S().pendingReport; S().pendingReport = null; saveGame(); setTimeout(() => yearModal(y), 50); }
  header();
  const v = $('#view'); v.dataset.screen=view;
  const html = VIEWS[view]();
  if (renderedView !== view) { const y = window.scrollY; v.innerHTML = html; renderedView = view; window.scrollTo(0, y); }
  else morph(v, html);
  const slot = $('#eis-partner');
  if(slot && sponsor && !seenSponsors.has(sponsor.id))partnerObserver?.observe(slot);
  const mh = $('#mapHost');
  if (mh && mapView.el.parentNode !== mh) { mh.append(mapView.el); }
  if (mh) mapView.update(mapData());
  if (view === 'financie') drawChart();
}

/* ---------- modálne okná ---------- */
let MOD = null, modalOpener = null;
function openModal(m) {
  if (!MOD) modalOpener = document.activeElement;
  setNavOpen(false); setUserMenu(false);
  MOD = m; $('#modal').hidden = false; drawModal(true);
  $('#modal-title').focus({ preventScroll: true });
}
function drawModal(resetScroll = false) {
  if (!MOD) return;
  const dlg = $('#dlg'); dlg.className = 'dlg' + (MOD.wide ? ' wide' : '') + (MOD.full ? ' full' : '');
  const oldBody = dlg.querySelector(':scope > .bd'), scrollTop = resetScroll ? 0 : oldBody?.scrollTop || 0;
  const active = document.activeElement, focusId = !resetScroll && dlg.contains(active) ? active.id : null;
  dlg.innerHTML = `<div class="hd"><div><h2 id="modal-title" tabindex="-1">${MOD.title}</h2>${MOD.sub ? `<p>${MOD.sub}</p>` : ''}</div>${MOD.noClose ? '' : '<button class="btn sm ghost" data-a="mclose" aria-label="Zavrieť">✕</button>'}</div><div class="bd">${MOD.body()}</div><div class="ft"><p class="err" id="merr">${esc(MOD.err || '')}</p>${MOD.foot ? MOD.foot() : ''}</div>`;
  dlg.querySelector(':scope > .bd').scrollTop = scrollTop;
  if (focusId) { const f = document.getElementById(focusId); if (f && dlg.contains(f)) f.focus({ preventScroll: true }); }
}
function closeModal() {
  MOD = null; $('#modal').hidden = true;
  if (modalOpener?.isConnected) modalOpener.focus({ preventScroll: true });
  modalOpener = null;
}
function modalAct(fn) { const r = fn(); if (r) { MOD.err = r; drawModal(); } else { closeModal(); saveGame(); render(); } }

function orderModal(id,preset=null) {
  const o = S().market.orders.find(x => x.id === id); if (!o) return toast('Zákazka už nie je k dispozícii.', 'warn');
  const vs = S().vehicles.map(v => ({ v, fit: E.orderFit(v, o) })).sort((a, b) => (a.fit ? 1 : 0) - (b.fit ? 1 : 0) || E.km(a.v.city || 'BA', o.from) - E.km(b.v.city || 'BA', o.from));
  const st = { vid: (vs.find(x => !x.fit) || {}).v ? vs.find(x => !x.fit).v.id : null, did: null };
  const pickDriver = v => { if (!v) return null; const d = E.P(v.drv); if (d && !E.driverFit(d, v, o)) return d.id; const f = S().staff.find(p => !E.driverFit(p, v, o)); return f ? f.id : (d ? d.id : null); };
  st.did = pickDriver(st.vid && E.V(st.vid));
  const best = E.bestAssign(o);
  if (best) { st.vid = best.vid; st.did = best.did; }
  if(preset&&E.V(preset.vid)&&E.P(preset.did)){st.vid=preset.vid;st.did=preset.did;}
  openModal({ wide: true, title: esc(o.title), sub: `${esc(o.client)} · ${cn(o.from)} → ${cn(o.to)} · ${kmf(o.km)}`,
    body: () => {
      const v = st.vid && E.V(st.vid), p = st.did && E.P(st.did), p2 = st.did2 && E.P(st.did2), e = v && p ? E.estimate(v, p, o, p2 && p2.id !== st.did ? p2 : null) : null;
      E.ensureTerms(o);
      const crewOk = !o.mkdRecurring && v && ['tractor', 'c12', 'c75'].includes(v.cat) && o.km >= 250;
      const crewBox = crewOk ? `<label class="f" style="margin-top:10px" for="m-drv2">Druhý vodič – dvojposádka (jazda bez nočného odpočinku, dve mzdy a diéty)</label><select id="m-drv2"><option value="">– bez druhého vodiča –</option>${S().staff.filter(x => x.id !== st.did).map(x => { const f = E.driverFit(x, v, o); return `<option value="${x.id}" ${x.id === st.did2 ? 'selected' : ''} ${f ? 'disabled' : ''}>${esc(x.n)}${f ? ' (' + f + ')' : ''}</option>`; }).join('')}</select>` : '';
      const fitT = o.flex ? S().trailers.filter(t => !t.on && t.status === 'idle' && t.city && !D.MI[t.model]?.drawbar && D.MI[t.model] && D.MI[t.model].eq.includes(o.eq) && D.MI[t.model].pay >= o.w) : [];
      if (o.flex && st.tid == null && fitT.length) st.tid = fitT.slice().sort((a, b) => E.km(a.city, o.from) - E.km(b.city, o.from))[0].id;
      const rq = o.flex && st.tid ? E.railQuote(o.id, st.tid) : null;
      const railBox = o.flex ? `<div class="rail"><b>🚆 Alternatíva: náves vlakom</b><span>Zákazník má flexibilný termín. Pošlete len svoj náves – privezenie k terminálu, železnicu a rozvoz zabezpečí partner. Ťahač ani vodič nie sú potrební.</span>${!E.unlocked('rail') ? `<span class="hint">${esc(E.lockMsg('rail'))}</span>` : fitT.length ? `<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px"><select id="m-trl" style="width:auto">${fitT.map(t => `<option value="${t.id}" ${t.id === st.tid ? 'selected' : ''}>${esc(t.plate)} · ${cn(t.city)}</option>`).join('')}</select>${rq && !rq.err ? `<span>Náklady ${eur(rq.fee)} · ${rq.hours} h · zisk <b class="${rq.profit < 0 ? 'bad' : 'ok'}">${eur(rq.profit)}</b></span><button class="btn sm" data-a="m-rail" ${rq.ok ? '' : 'disabled'}>Poslať vlakom</button>` : ''}</div>` : '<span class="hint">Nemáte voľný odpojený náves vhodný pre tento náklad.</span>'}</div>` : '';
      const negBox = o.worldId?'<p class="hint">Pevná sadzba regionálnej operácie. Dodávka sa počíta do cieľa až po vyložení materiálu.</p>':o.mkdRecurring?'':o.neg ? (st.negMsg ? `<div class="note ${st.negRes === 'ok' ? 'okn' : st.negRes === 'counter' ? '' : 'warn'}" style="margin-top:12px">${esc(st.negMsg)}</div>` : '') : `<div class="neg"><span>Vyjednať vyššiu cenu</span><input id="negp" type="number" step="5" min="${Math.round(o.pay + 5)}" max="${Math.round(o.pay * 1.3)}" value="${Math.round(o.pay * 1.1 / 5) * 5}"><button class="btn sm" data-a="m-neg">Navrhnúť</button><span class="hint">Jeden pokus. Čím vyššia spoľahlivosť firmy, tým väčšia šanca. Zákazník môže zákazku dať konkurencii.</span></div>`;
      return `<div class="sum"><div><span>Platiteľ</span><b><span class="payer p${o.payer}">${o.payer}</span> ${esc(E.PAYER[o.payer].n.split(' ')[0])}</b><small class="mute" style="display:block">splatnosť ${o.terms} dní</small></div><div><span>Cena</span><b>${eur(o.pay)}</b></div><div><span>Hmotnosť</span><b>${tf(o.w)}</b></div><div><span>Výbava</span><b>${esc(D.EQUIP[o.eq].split(' (')[0])}</b></div><div><span>Doručiť do</span><b>${o.mkdRecurring?E.fmtT(o.dueAt):o.dh+' h'}</b></div><div><span>Platnosť ponuky</span><b>${dur(o.exp - S().t)}</b></div></div>
      ${negBox}
      <div class="row" style="margin:16px 0 8px;align-items:center"><h3 style="margin:0;flex:1">Vozidlo</h3>${best ? `<button class="btn sm" data-a="m-best">${st.vid === best.vid && st.did === best.did ? '✓ Najlepšia voľba' : 'Vybrať najlepšie'}</button>` : '<span class="hint">Žiadne voľné vozidlo nestihne termín.</span>'}</div><div class="opts">${vs.map(({ v: x, fit }) => `<label class="opt ${fit ? 'dis' : ''}"><input type="radio" name="veh" value="${x.id}" ${fit ? 'disabled' : ''} ${x.id === st.vid ? 'checked' : ''}>${ic3(x)}<div class="grow"><div class="row sp"><span>${plateH(x.plate)} <b>${esc(E.assetName(x))}</b></span>${fit ? badge(fit, 'bad') : badge(kmf(E.km(x.city, o.from)) + ' na nakládku', 'ok')}</div><span class="hint">${x.city ? cn(x.city) : 'na ceste'} · ${esc(D.CATS[x.cat].s)}${x.cat === 'tractor' && x.trl ? ' + ' + esc(E.model(E.T(x.trl)).model) : ''}</span></div></label>`).join('') || '<div class="empty">Nemáte žiadne vozidlá.</div>'}</div>
      ${railBox}
      ${v ? `<h3 style="margin:16px 0 8px">Vodič</h3><select id="m-drv">${S().staff.map(x => { const f = E.driverFit(x, v, o); return `<option value="${x.id}" ${x.id === st.did ? 'selected' : ''} ${f ? 'disabled' : ''}>${esc(x.n)} – ${x.lic.join(', ')}${f ? ' (' + f + ')' : ''}</option>`; }).join('')}</select>${crewBox}` : ''}
      ${e ? `<div class="sum"><div><span>Prázdna jazda</span><b>${kmf(e.empty)}</b></div><div><span>Spolu</span><b>${kmf(e.tot)}</b></div><div><span>Trvanie</span><b>${dur(e.time)}</b></div><div><span>Celkové kalkulované náklady</span><b>${eur(e.cost)}</b></div><div><span>Palivo / mýto</span><b>${eur(e.fuel)} / ${eur(e.toll)}</b></div>${e.ferry?`<div><span>Trajekt</span><b>${eur(e.ferry)}</b><small class="mute" style="display:block">${dur(e.seaMinutes)} plavba a odbavenie</small></div>`:''}<div><span>Mzdy a diéty</span><b>${eur(e.wage+e.diets)}</b></div><div><span>Opotrebenie a odpisy</span><b>${eur(e.wear+e.capital)}</b></div><div><span>Odhad zisku</span><b class="${e.profit < 0 ? 'bad' : 'ok'}">${eur(e.profit)}</b></div><div><span>Termín</span><b class="${e.late ? 'bad' : 'ok'}">${e.late ? 'nestihne' : 'stihne'}</b></div></div>` : ''}`;
    },
    foot: () => `<button class="btn" data-a="mclose">Zrušiť</button>${!o.contractId&&!o.projectId&&!o.worldId?'<button class="btn" data-a="m-plan-order">Naplánovať</button>':''}${!o.contractId&&!o.projectId&&!o.worldId?'<button class="btn" data-a="m-subcontract">Externý dopravca</button>':''}<button class="btn pri" data-a="m-accept" ${st.vid && st.did ? '' : 'disabled'}>Prijať a vypraviť</button>`,
    change(t) { if (t.name === 'veh') { st.vid = +t.value; st.did = pickDriver(E.V(st.vid)); st.did2 = null; } if (t.id === 'm-drv') st.did = +t.value; if (t.id === 'm-drv2') st.did2 = +t.value || null; if (t.id === 'm-trl') st.tid = +t.value; drawModal(); },
    act(a) { if (a === 'm-neg') { const r = E.negotiate(o.id, +($('#negp').value || 0)); if (r.err) return toast(r.err, 'warn'); st.negMsg = r.msg; st.negRes = r.res; if (r.res === 'lost') { closeModal(); toast(r.msg, 'warn'); render(); return; } drawModal(); return; }
      if(a==='m-subcontract')return partnerFreightModal(o.id);
      if(a==='m-plan-order')return calendarModal({kind:'order',offerId:o.id,vid:st.vid,did:st.did});
      if (a === 'm-rail') return modalAct(() => E.acceptRail(o.id, st.tid));
      if (a === 'm-accept') modalAct(() => E.acceptOrder(o.id, st.vid, st.did, st.did2 && st.did2 !== st.did ? st.did2 : null)); if (a === 'm-best') { const b = E.bestAssign(o); if (b) { st.vid = b.vid; st.did = b.did; drawModal(); } } }
  });
}
function siteModal(id) {
  const s = S(), x = s.market.sites.find(q => q.id === id); if (!x) return toast('Ponuka už nie je k dispozícii.', 'warn');
  const tip = x.need === 'tipper';
  const st = { mid: null, op: null, method: null, vid: null, did: null, tippers: [] };
  const machines = tip ? [] : s.machines.map(m => ({ m, ok: E.machineFit(m,x.need,x.attachment), free: m.status === 'idle' }));
  const firstM = machines.find(q => q.ok && q.free); if (firstM) { st.mid = firstM.m.id; st.op = (s.staff.find(p => E.machineOperator(p,firstM.m) && !p.busy && (firstM.m.op === p.id)) || s.staff.find(p => E.machineOperator(p,firstM.m) && !p.busy) || {}).id || null; }
  const tippers = s.vehicles.filter(v => E.haulTipper(v) && !E.winterBound(v));
  const siteDriver=v=>[E.P(v.drv),...s.staff].find(d=>d&&!st.tippers.some(u=>u.did===d.id)&&!E.driverFit(d,v));
  if(tip)for(const v of tippers){
    if(E.haulBlockReason(v))continue;
    const d=siteDriver(v);
    if(d)st.tippers.push({vid:v.id,did:d.id});
    if(st.tippers.length===x.units)break;
  }
  openModal({ wide: true, title: esc(x.kind), sub: `${esc(x.client)} · ${cn(x.city)} · začiatok do ${E.fmtT(x.startBy)}`,
    body: () => {
      let h = `<div class="sum"><div><span>Sadzba</span><b>${eur(x.rate)}/h</b></div><div><span>Rozsah</span><b>${dni(x.days)} × ${x.hours} h</b></div><div><span>Jednotky</span><b>${x.units}</b></div><div><span>Hodnota zákazky</span><b>${eur(x.value)}</b></div><div><span>Pokuta za nenastúpenie</span><b class="bad">${eur(x.value * 0.15)}</b></div></div>`;
      if (tip) {
        h += `<h3 style="margin:16px 0 8px">Sklápače 8x4 (${st.tippers.length} / ${x.units})</h3><div class="opts">${tippers.map(v => { const sel = st.tippers.find(t => t.vid === v.id); const iss=E.haulBlockReason(v)||(!sel&&!siteDriver(v)?'Chýba voľný vodič'+(v.trl?' s CE':''):''); return `<label class="opt ${iss ? 'dis' : ''}"><input type="checkbox" name="tip" value="${v.id}" ${iss ? 'disabled' : ''} ${sel ? 'checked' : ''}>${ic3(v)}<div class="grow"><div class="row sp"><span>${plateH(v.plate)} <b>${esc(E.assetName(v))}</b></span>${iss ? badge(iss, 'bad') : badge(kmf(E.km(v.city, x.city)), 'ok')}</div>${sel ? `<select data-tipdrv="${v.id}" style="margin-top:6px">${s.staff.map(p => { const f = E.driverFit(p, v) || (st.tippers.some(t => t.did === p.id && t.vid !== v.id) ? 'vybraný inde' : ''); return `<option value="${p.id}" ${sel.did === p.id ? 'selected' : ''} ${f ? 'disabled' : ''}>${esc(p.n)}${f ? ' (' + f + ')' : ''}</option>`; }).join('')}</select>` : ''}</div></label>`; }).join('') || '<div class="empty">Nemáte sklápače 8x4. Kúpte ich u predajcu Nákladné vozidlá Východ.</div>'}</div>`;
      } else {
        h += `<h3 style="margin:16px 0 8px">Stroj</h3><div class="opts">${machines.map(({ m, ok, free }) => { const why = !ok ? 'Nevhodný typ' : !free ? E.statusText(m) : ''; return `<label class="opt ${why ? 'dis' : ''}"><input type="radio" name="mach" value="${m.id}" ${why ? 'disabled' : ''} ${m.id === st.mid ? 'checked' : ''}>${ic3(m)}<div class="grow"><div class="row sp"><b>${esc(E.assetName(m))}</b>${why ? badge(why, 'bad') : badge(m.city ? cn(m.city) + ' · ' + kmf(E.km(m.city, x.city)) : '', 'ok')}</div><span class="hint">${esc(E.model(m).spec)}</span></div></label>`; }).join('') || '<div class="empty">Nemáte žiadne stroje. Kúpte ich u predajcu Stavebné stroje Zvolen.</div>'}</div>`;
        const m = st.mid && E.MA(st.mid);
        if (m&&m.city) {
          h += `<div class="grid2" style="margin-top:14px"><div><label class="f" for="m-op">Strojník</label><select id="m-op"><option value="">– vyberte –</option>${s.staff.filter(p => E.machineOperator(p,m)).map(p => `<option value="${p.id}" ${p.id === st.op ? 'selected' : ''} ${p.busy ? 'disabled' : ''}>${esc(p.n)}${p.lic.includes('ZER') ? ' – žeriavnik' : ''}${p.busy ? ' (obsadený)' : ''}</option>`).join('')}</select>${x.need === 'crane' ? '<p class="hint">Žeriav smie obsluhovať len strojník s preukazom žeriavnika (školenie v Zamestnanci).</p>' : ''}${s.staff.some(p => E.isOp(p)) ? '' : '<p class="hint warn">Nemáte strojníka – prijmite ho v Zamestnanci → Nábor.</p>'}</div>`;
          const opts = m.city === x.city ? [{ method: 'none', n: 'Stroj už je na mieste' }] : E.machineTransportOptions(m);
          if (!st.method || !opts.some(q => q.method + (q.vid || '') === st.method)) st.method = opts.find(q => !q.issue) ? (opts.find(q => !q.issue).method + (opts.find(q => !q.issue).vid || '')) : 'external';
          h += `<div><label class="f" for="m-tr">Preprava na stavbu</label><select id="m-tr">${opts.map(q => `<option value="${q.method}${q.vid || ''}" ${st.method === q.method + (q.vid || '') ? 'selected' : ''} ${q.issue ? 'disabled' : ''}>${esc(q.n)}${q.method === 'external' ? ' – ' + eur(E.externalPrice(m.city, x.city, E.model(m).w)) : ''}${q.issue ? ' (' + q.issue + ')' : ''}</option>`).join('')}</select></div></div>`;
          const sel = opts.find(q => q.method + (q.vid || '') === st.method);
          if (sel && sel.method === 'own') { const v = E.V(sel.vid); st.vid = v.id; if (!st.did || E.driverFit(E.P(st.did), v)) { const d = E.P(v.drv); st.did = d && !E.driverFit(d, v) ? d.id : ((s.staff.find(p => !E.driverFit(p, v)) || {}).id || null); }
            h += `<div style="margin-top:12px"><label class="f" for="m-trd">Vodič súpravy</label><select id="m-trd">${s.staff.map(p => { const f = E.driverFit(p, v); return `<option value="${p.id}" ${p.id === st.did ? 'selected' : ''} ${f ? 'disabled' : ''}>${esc(p.n)}${f ? ' (' + f + ')' : ''}</option>`; }).join('')}</select></div>`; }
          const tt = sel && sel.method === 'self' ? E.km(m.city, x.city) / E.model(m).drive * 60 : sel && sel.method === 'external' ? E.km(m.city, x.city) / 55 * 60 + 240 : sel && sel.method === 'own' ? (E.km(E.V(sel.vid).city, m.city) + E.km(m.city, x.city)) / 55 * 60 + 105 : 0;
          h += `<p class="hint" style="margin-top:10px">Odhad presunu na stavbu: ${dur(tt)} · stavba začína do ${E.fmtT(x.startBy)}${S().t + tt > x.startBy ? ' – <b class="bad">nestihne sa</b>' : ''}.</p>`;
        }
      }
      return h+(!tip?'<p><button class="btn sm" data-a="m-hr-site">Prenajať vhodný stroj</button></p>':'');
    },
    foot: () => `<button class="btn" data-a="mclose">Zrušiť</button><button class="btn" data-a="m-plan-site">Naplánovať</button><button class="btn pri" data-a="m-site">Prijať zákazku</button>`,
    change(t) {
      if (t.name === 'mach') { st.mid = +t.value; st.method = null; st.op=(s.staff.find(p=>E.machineOperator(p,E.MA(st.mid))&&!p.busy&&!p.absent)||{}).id||null; }
      if (t.id === 'm-op') st.op = +t.value || null;
      if (t.id === 'm-tr') { st.method = t.value; st.did = null; }
      if (t.id === 'm-trd') st.did = +t.value;
      if (t.name === 'tip') { const vid = +t.value; if (t.checked) { const v = E.V(vid), d = E.P(v.drv); st.tippers.push({ vid, did: d && !E.driverFit(d, v) && !st.tippers.some(q => q.did === d.id) ? d.id : ((s.staff.find(p => !E.driverFit(p, v) && !st.tippers.some(q => q.did === p.id)) || {}).id || null) }); } else st.tippers = st.tippers.filter(q => q.vid !== vid); }
      if (t.dataset.tipdrv) { const q = st.tippers.find(z => z.vid === +t.dataset.tipdrv); if (q) q.did = +t.value; }
      drawModal();
    },
    act(a) {
      if(a==='m-hr-site')return machineHireModal(null,x.city,x.need,x.attachment);
      if(a==='m-plan-site')return calendarModal({kind:'site',offerId:x.id,mid:st.mid,opId:st.op});
      if (a !== 'm-site') return;
      modalAct(() => {
        if (tip) { if (st.tippers.some(q => !q.did)) return 'Každý sklápač potrebuje vodiča.'; return E.acceptSite(x.id, { tippers: st.tippers }); }
        if (!st.mid) return 'Vyberte stroj.';
        if (!st.op) return 'Vyberte strojníka.';
        const meth = (st.method || '').replace(/\d+$/, '');
        const tr = meth === 'own' ? { method: 'own', vid: st.vid, did: st.did } : meth === 'self' ? { method: 'self' } : meth === 'none' ? { method: 'external' } : { method: 'external' };
        return E.acceptSite(x.id, { mid: st.mid, opId: st.op, transport: tr });
      });
    }
  });
}
function buyModal(mid) {
  const m = D.MI[mid], d = D.DEALERS.find(x => x.id === dealerSel) || D.DEALERS.find(x => E.dealerModels(x.id).includes(m));
  if(!m||!d)return;
  const st = { body: m.bodies ? Object.keys(m.bodies)[0] : null, fin: 'cash' };
  openModal({ title: `${esc(m.brand)} ${esc(m.model)}`, sub: `${esc(d.n)} · ${esc(m.spec)}`,
    body: () => {
      const quote=E.dealerQuote(d.id,mid,st.body),price=quote.price;
      return `${view3(m,{body:st.body||undefined})}<div class="row" style="gap:16px;align-items:center"><dl class="dl"><dt>Kategória</dt><dd>${esc(D.CATS[m.cat].n)}</dd><dt>Vodičské oprávnenie</dt><dd>${m.cat === 'machine' ? 'strojnícky preukaz' : m.cat === 'trailer' ? 'ťahá ťahač (CE)' : D.CATS[m.cat].lic}</dd>${m.pay ? `<dt>Užitočná hmotnosť</dt><dd>${tf(m.pay)}</dd>` : ''}${m.w ? `<dt>Hmotnosť</dt><dd>${tf(m.w)}${m.drive ? ', vlastný pojazd' : ', na podvalníku'}</dd>` : ''}<dt>Poistenie</dt><dd>${eur(D.CATS[m.cat].ins)} mesačne</dd></dl></div>
      ${m.bodies && Object.keys(m.bodies).length > 1 ? `<h3 style="margin:16px 0 8px">Nadstavba</h3><div class="opts">${Object.entries(m.bodies).map(([k, p]) => `<label class="opt"><input type="radio" name="body" value="${k}" ${st.body === k ? 'checked' : ''}><div class="grow"><div class="row sp"><b>${D.BODIES[k].n}</b><span>${p ? '+ ' + eur(p*(d.priceFactor||1)) : 'v cene'}</span></div><span class="hint">${D.BODIES[k].eq.map(e => D.EQUIP[e] ? D.EQUIP[e].split(' (')[0] : '').filter(Boolean).join(', ')}</span></div></label>`).join('')}</div>` : ''}
      <h3 style="margin:16px 0 8px">Financovanie</h3><div class="opts"><label class="opt"><input type="radio" name="fin" value="cash" ${st.fin === 'cash' ? 'checked' : ''}><div class="grow"><div class="row sp"><b>Platba prevodom</b><b>${eur(price)}</b></div></div></label><label class="opt"><input type="radio" name="fin" value="lease" ${st.fin === 'lease' ? 'checked' : ''}><div class="grow"><div class="row sp"><b>Leasing 48 mesiacov</b><b>${eur(price * 0.2)} teraz</b></div><span class="hint">a 48 splátok po ${eur2(price * 0.8 * 1.065 / 48)} (úrok 6,5 % z istiny)</span></div></label></div>
      <p class="hint" style="margin-top:12px">Dodanie do sídla ${cn(S().company.hq)} približne ${E.fmtT(S().t + quote.minutes)}. Na účte máte ${eur(S().money)}.</p>`;
    },
    foot: () => `<button class="btn" data-a="mclose">Zrušiť</button><button class="btn pri" data-a="m-buy">Objednať</button>`,
    change(t) { if (t.name === 'body') st.body = t.value; if (t.name === 'fin') st.fin = t.value; drawModal(); },
    act(a) { if (a === 'm-buy') modalAct(() => { const r = E.buy(mid, st.body, st.fin, d.id); if (!r) toast(`Objednané: ${m.brand} ${m.model}. Sledujte v Dispečing → Dodávky.`, 'ok'); return r; }); }
  });
}
function usedModal(id) {
  const u = S().market.used.find(x => x.id === id); if (!u) return;
  if(u.kind==='bus')return usedBusModal(u);
  const m = D.MI[u.model];if(!m)return;
  const rent=E.roadHireQuote(id,7),canRent=!rent.error,lease=['car','van','c75','c12','tractor','tipper','trailer'].includes(m.cat);
  openModal({ title: `${esc(m.brand)} ${esc(m.model)} (${u.year})`, sub: `Bazár · ${cn(u.city)}`,
    body: () => `${view3(m, u.body ? { body: u.body } : null)}<div class="row" style="gap:16px"><dl class="dl"><dt>Rok výroby</dt><dd>${u.year}</dd><dt>Najazdené</dt><dd>${m.cat === 'machine' ? nf0.format(u.odo) + ' mth' : kmf(u.odo)}</dd><dt>Opotrebenie</dt><dd>${u.wear} % servisného intervalu</dd>${u.body ? `<dt>Nadstavba</dt><dd>${D.BODIES[u.body].n}</dd>` : ''}<dt>Cena</dt><dd><b>${eur(u.price)}</b> (nové ${eur(m.price)})</dd></dl></div><p class="hint" style="margin-top:12px">Jazdené vozidlá majú STK s rôznou platnosťou. Prevoz do sídla ${cn(S().company.hq)} je v cene.</p>${lease?`<p class="hint">Leasing: akontácia ${eur(Math.round(u.price*.2))}, 48 splátok po ${eur2(Math.round(u.price*.8*1.065/48*100)/100)}.</p>`:''}${canRent?`<label class="f" for="road-rent-days">Doba prenájmu (vrátane poistenia, bez paliva a servisu)</label><select id="road-rent-days">${[7,14,30].map(d=>`<option value="${d}">${d} dní · ${eur(E.roadHireQuote(id,d).fee)}</option>`).join('')}</select><p class="hint">Nájom začína po dodaní. Odkúpenie alebo vrátenie prebieha v sídle.</p>`:''}`,
    foot: () => `<button class="btn" data-a="mclose">Zrušiť</button>${canRent?'<button class="btn" data-a="m-road-rent">Prenajať</button>':''}${lease?'<button class="btn" data-a="m-used-lease">Leasing</button>':''}<button class="btn pri" data-a="m-used">Kúpiť za ${eur(u.price)}</button>`,
    act(a) { if (a === 'm-used') modalAct(() => E.buyUsed(id,'cash',u.price));if(a==='m-used-lease')modalAct(()=>E.buyUsed(id,'lease',u.price));if(a==='m-road-rent'){const d=+$('#road-rent-days').value,q=E.roadHireQuote(id,d);modalAct(()=>q.error||E.roadHire(id,d,q.fee));} }
  });
}
function changePermanent(kind,id,input){
  const err=E.assignPermanent(kind,id,+input.value||null);
  if(err)toast(err,'warn');else saveGame();
  drawModal();render();
}
function vehModal(id) {
  const s = S(), v = E.V(id); if (!v) return;
  const m = E.model(v);
  openModal({ wide: true, title: `${plateH(v.plate)} ${esc(E.assetName(v))}`, sub: `${esc(D.CATS[v.cat].n)}${v.body ? ' · ' + D.BODIES[v.body].n : ''}`,
    body: () => {
      const e = E.equipOf(v), w = E.wearOf(v), p = E.P(v.drv);
      const free = v.status === 'idle';
      const trailers = s.trailers.filter(t => !t.on && t.city === v.city && t.status === 'idle' && E.trailerFits(v,t));
      return `${view3(v)}<div class="grid2"><dl class="dl"><dt>Stav</dt><dd>${E.statusText(v)}${v.job ? ' – ' + esc(E.jobLabel(E.J(v.job))) : ''}</dd><dt>Poloha</dt><dd>${v.city ? cn(v.city) : 'na ceste'}</dd><dt>Tachometer</dt><dd>${kmf(v.odo)}</dd><dt>Servis</dt><dd>${Math.round(w)} % intervalu ${nf0.format(D.CATS[v.cat].svc)} km</dd><dt>STK a EK</dt><dd>do ${E.fmtDate(v.stk)}</dd><dt>Užitočná hmotnosť</dt><dd>${tf(e.pay)}</dd>${m.ev ? `<dt>Batéria</dt><dd>${Math.round(v.soc)} / ${m.ev} km</dd>` : `<dt>Palivo</dt><dd>${nf0.format(v.fuel)} / ${D.OPS[v.cat].tank} l</dd>`}<dt>Pneumatiky</dt><dd>${D.TYRES[v.tyres.type]}, ${Math.round(E.tyreWear(v))} % životnosti${E.isWinter(s.t) && !E.winterOk(v) ? ' <span class="warn">(v zime treba zimné)</span>' : ''}</dd><dt>ADR výbava</dt><dd>${v.adr ? 'áno' : D.ADR_KIT[v.cat] ? 'nie' : '–'}</dd>${D.WINTER_KIT[v.cat] ? `<dt>Sypač a radlica</dt><dd>${v.winter ? 'áno' : 'nie'}</dd>` : ''}<dt>Náklady spolu</dt><dd>${eur(Object.values(v.cost || {}).reduce((a, b) => a + b, 0))}</dd><dt>Účtovná hodnota</dt><dd>${eur(E.assetValue(v))}</dd></dl>
      <div><label class="f" for="m-vd">Stály vodič${v.status==='delivery'?' · po dodaní':''}</label><select id="m-vd" ${free||v.status==='delivery' ? '' : 'disabled'}><option value="">– bez vodiča –</option>${s.staff.filter(x => E.hasLic(x, E.driveLicence(v)) && (x.role === 'driver' || x.role==='operator'&&x.lic.includes(D.CATS[v.cat].lic))).map(x => `<option value="${x.id}" ${x.id === v.drv ? 'selected' : ''}>${esc(x.n)} (${x.lic.join(', ')})${(() => { const o = s.vehicles.find(y => y !== v && y.drv === x.id); return o ? ` – stály na ${o.plate}` : ''; })()}</option>`).join('')}</select><span class="hint">Vodič môže byť stály len na jednom vozidle. Na iné vozidlo ho dočasne nasadíte, len keď je jeho auto v servise.</span>
      ${(v.cat === 'tractor'||E.drawbarTow(v)) ? `<div style="margin-top:12px"><label class="f">Prípojné vozidlo</label>${v.trl ? `<div class="row">${plateH(E.T(v.trl).plate)} <span>${esc(E.model(E.T(v.trl)).brand + ' ' + E.model(E.T(v.trl)).model)}</span><button class="btn sm" data-a="m-unc" ${free ? '' : 'disabled'}>Odpojiť</button></div>` : trailers.length ? `<div class="row"><select id="m-trl" style="flex:1">${trailers.map(t => `<option value="${t.id}">${esc(t.plate)} – ${esc(E.model(t).brand + ' ' + E.model(t).model)}</option>`).join('')}</select><button class="btn sm pri" data-a="m-cpl" ${free ? '' : 'disabled'}>Pripojiť</button></div>` : `<p class="hint">V meste ${v.city ? cn(v.city) : ''} nie je voľný kompatibilný príves alebo náves.</p>`}</div>` : ''}</div></div>`;
    },
    foot: () => {
      const free = v.status === 'idle';
      return `<button class="btn danger" data-a="m-sell" ${free ? '' : 'disabled'}>Predať za ${eur(E.assetValue(v))}</button>${D.ADR_KIT[v.cat] && !v.adr ? `<button class="btn" data-a="m-adr" ${free ? '' : 'disabled'}>ADR výbava ${eur(D.ADR_KIT[v.cat])}</button>` : ''}${S().auto && S().auto.on ? `<button class="btn" data-a="m-auto">${(S().auto.off || []).includes(v.id) ? 'Zapnúť autodispečer' : 'Vypnúť autodispečer'}</button>` : ''}${D.WINTER_KIT[v.cat] && !v.winter ? `<button class="btn" data-a="m-win" ${free ? '' : 'disabled'}>Sypač a radlica ${eur(D.WINTER_KIT[v.cat])}</button>` : ''}<button class="btn" data-a="m-fuel" ${free && !m.ev ? '' : 'disabled'}>Natankovať</button><button class="btn" data-a="m-tyre" ${free ? '' : 'disabled'}>Pneuservis</button><button class="btn" data-a="m-stk" ${free ? '' : 'disabled'}>STK a EK</button><button class="btn" data-a="m-svc">Servis</button><button class="btn" data-a="m-support" ${free&&v.city?'':'disabled'}>Mobilný servis / odťah</button><button class="btn" data-a="m-reloc" ${free ? '' : 'disabled'}>Presunúť</button><button class="btn pri" data-a="mclose">Hotovo</button>`;
    },
    change(t) { if(t.id==='m-vd')changePermanent('vehicle',v.id,t); },
    act(a) {
      if (a === 'm-unc') return modalStay(E.uncouple(v.id));
      if (a === 'm-cpl') return modalStay(E.couple(v.id, +$('#m-trl').value));
      if (a === 'm-svc') return serviceModal('vehicle',v.id);
      if (a === 'm-support') return supportModal('vehicle',v.id);
      if (a === 'm-fuel') { const r = E.refuelNow(v.id); if (r) { MOD.err = r; drawModal(); } else { MOD.err = ''; toast(`${v.plate}: natankované.`, 'ok'); saveGame(); drawModal(); render(); } return; }
      if (a === 'm-tyre') return tyreModal('vehicle', v.id);
      if (a === 'm-adr') return modalAct(() => E.installAdr(v.id));
      if (a === 'm-win') return modalAct(() => E.installWinter(v.id));
      if (a === 'm-auto') { E.toggleAutoVehicle(v.id); saveGame(); drawModal(); return; }
      if (a === 'm-stk') return modalAct(() => E.stk('vehicle', v.id));
      if (a === 'm-sell') return confirmModal(`Predať ${v.plate}?`, `Vozidlo ${esc(E.assetName(v))} predáte za ${eur(E.assetValue(v))}.`, 'Predať', () => E.sell('vehicle', v.id));
      if (a === 'm-reloc') return relocModal(v.id);
    }
  });
}
function modalStay(r) { if (r) { MOD.err = r; } else { MOD.err = ''; saveGame(); render(); } drawModal(); }
function trlModal(id) {
  const t = E.T(id); if (!t) return;
  openModal({ title: `${plateH(t.plate)} ${esc(E.assetName(t))}`, sub: esc(E.model(t).spec),
    body: () => `${view3(t)}<dl class="dl"><dt>Ťažné vozidlo</dt><dd>${t.on ? esc(E.V(t.on).plate) : 'odpojený'}</dd><dt>Poloha</dt><dd>${t.city ? cn(t.city) : 's ťahačom'}</dd><dt>Najazdené</dt><dd>${kmf(t.odo)}</dd><dt>Servis</dt><dd>${Math.round(E.wearOf(t))} %</dd><dt>STK</dt><dd>do ${E.fmtDate(t.stk)}</dd><dt>Účtovná hodnota</dt><dd>${eur(E.assetValue(t))}</dd></dl><p class="hint" style="margin-top:10px">Pripojenie nájdete v detaile kompatibilného ťahača alebo nákladného vozidla.</p>`,
    foot: () => `<button class="btn danger" data-a="m-sell" ${t.on || t.status !== 'idle' ? 'disabled' : ''}>Predať</button><button class="btn" data-a="m-stk" ${t.status !== 'idle' || !t.city ? 'disabled' : ''}>STK</button><button class="btn" data-a="m-svc">Servis</button><button class="btn pri" data-a="mclose">Hotovo</button>`,
    act(a) { if (a === 'm-svc') serviceModal('trailer',id); if (a === 'm-stk') modalAct(() => E.stk('trailer', id)); if (a === 'm-sell') modalAct(() => E.sell('trailer', id)); }
  });
}
function machModal(id) {
  const s = S(), m = E.MA(id); if (!m) return;
  const servicePlan=E.calendarPlans().find(x=>['planned','waiting'].includes(x.status)&&x.kind==='service'&&x.keys.includes('m:'+id)&&x.serviceCity&&x.serviceCity!==m.city);
  const st = { to: servicePlan?.serviceCity||(s.company.hq===m.city?E.CITY_IDS.find(c=>c!==m.city):s.company.hq), method: null, did: null };
  openModal({ wide: true, title: esc(E.assetName(m)), sub: `${esc(E.model(m).spec)} · v. č. ${esc(m.serial)}`,
    body: () => {
      const free = m.status === 'idle';
      let h = `${view3(m)}<div class="grid2"><dl class="dl"><dt>Stav</dt><dd>${E.statusText(m)}</dd><dt>Poloha</dt><dd>${m.city ? cn(m.city) : 'v preprave'}</dd><dt>Motohodiny</dt><dd>${nf0.format(m.mth)} mth</dd><dt>Servis</dt><dd>${Math.round(E.wearOf(m))} % intervalu 500 mth</dd><dt>Spotreba</dt><dd>${nf1.format(E.machineFuel(m))} l/mth</dd><dt>Účtovná hodnota</dt><dd>${m.hire?'Cudzí majetok':eur(E.assetValue(m))}</dd></dl>
      <div><label class="f" for="m-mop">Stály strojník${m.status==='delivery'?' · po dodaní':''}</label><select id="m-mop" ${m.hire?.operatorId?'disabled':''}><option value="">– bez strojníka –</option>${s.staff.filter(p => E.machineOperator(p,m)).map(p => `<option value="${p.id}" ${p.id === m.op ? 'selected' : ''}>${esc(p.n)}</option>`).join('')}</select></div></div>`;
      if(m.hire){h+=`<div class="log-metrics"><div><span>Požičovňa</span><b>${esc(m.hire.providerName)}</b></div><div><span>Nájom do</span><b>${E.fmtT(m.hire.until)}</b></div><div><span>Uhradené</span><b>${eur(m.hire.paid)}</b></div><div><span>Po termíne za hodinu</span><b>${eur(m.hire.hourly)}</b></div></div><div class="row wrap"><button class="btn" data-a="m-hire-extend">Predĺžiť nájom</button><button class="btn" data-a="m-hire-return" ${E.rentalReturnIssue(m)?'disabled':''}>Vrátiť stroj</button></div><p class="hint">Vrátenie pred termínom bez refundácie. ${esc(E.rentalReturnIssue(m))}</p>`;}
      const at=E.attachmentOptions(m);if(at.length){h+=`<h3 style="margin-top:12px">Pracovné príslušenstvo</h3><div class="row wrap">${at.map(q=>`<button class="btn sm ${q.active?'pri':''}" data-a="m-attach" data-k="${q.key}" ${q.active||!free||m.hire?'disabled':''}>${esc(q.n)}${q.owned?'': ' · '+eur(q.price)}${q.active?' ✓':''}</button>`).join('')}</div><p class="hint">Výmena iba na voľnom stroji bez rezervácie. Kúpené príslušenstvo ostáva na stroji; platí sa iba raz.</p>`;}
      if (free && m.city) {
        const opts = E.machineTransportOptions(m);
        if (!st.method) { const f = opts.find(q => !q.issue); st.method = f.method + (f.vid || ''); }
        const sel = opts.find(q => q.method + (q.vid || '') === st.method) || opts[0];
        h += `<h3 style="margin:16px 0 8px">Presun stroja</h3><div class="grid2"><div><label class="f" for="m-mto">Cieľ</label><select id="m-mto">${cityOptions(st.to, c => c !== m.city)}</select></div><div><label class="f" for="m-mtr">Spôsob</label><select id="m-mtr">${opts.map(q => `<option value="${q.method}${q.vid || ''}" ${st.method === q.method + (q.vid || '') ? 'selected' : ''} ${q.issue ? 'disabled' : ''}>${esc(q.n)}${q.method === 'external' ? ' – ' + eur(E.externalPrice(m.city, st.to, E.model(m).w)) : ''}${q.issue ? ' (' + q.issue + ')' : ''}</option>`).join('')}</select></div></div>`;
        if (sel.method === 'own' || sel.method === 'self') {
          const v = sel.vid && E.V(sel.vid);
          const cand = sel.method === 'self' ? s.staff.filter(p => E.machineOperator(p,m) && !p.busy) : s.staff.filter(p => !E.driverFit(p, v));
          if (!st.did || !cand.some(p => p.id === st.did)) st.did = cand[0] ? cand[0].id : null;
          h += `<div style="margin-top:12px"><label class="f" for="m-mdr">${sel.method === 'self' ? 'Strojník' : 'Vodič súpravy'}</label><select id="m-mdr">${cand.map(p => `<option value="${p.id}" ${p.id === st.did ? 'selected' : ''}>${esc(p.n)}</option>`).join('') || '<option value="">nikto nie je k dispozícii</option>'}</select></div>`;
        }
      }
      return h;
    },
    foot: () => `<button class="btn danger" data-a="m-sell" ${m.status !== 'idle'||m.hire ? 'disabled' : ''}>Predať</button><button class="btn" data-a="m-svc">Servis</button><button class="btn" data-a="m-support" ${m.city&&['idle','site'].includes(m.status)?'':'disabled'}>Mobilný servis</button>${m.status === 'idle' && m.city ? '<button class="btn pri" data-a="m-mmove">Presunúť stroj</button>' : ''}<button class="btn" data-a="mclose">Zavrieť</button>`,
    change(t) { if(t.id==='m-mop')changePermanent('machine',m.id,t); if (t.id === 'm-mto') st.to = t.value; if (t.id === 'm-mtr') { st.method = t.value; st.did = null; } if (t.id === 'm-mdr') st.did = +t.value; drawModal(); },
    act(a) {
      if(a==='m-hire-extend')machineExtendModal(id);
      if(a==='m-hire-return')modalAct(()=>E.returnHiredMachine(id));
      if(a==='m-attach'){const key=arguments[1]?.dataset?.k;const err=E.fitAttachment(id,key);if(err)MOD.err=err;else{MOD.err='';saveGame();render();}drawModal();}
      if (a === 'm-svc') serviceModal('machine',id);
      if (a === 'm-support') supportModal('machine',id);
      if (a === 'm-sell') modalAct(() => E.sell('machine', id));
      if (a === 'm-mmove') modalAct(() => { const meth = st.method.replace(/\d+$/, ''), vid = +st.method.replace(/^\D+/, '') || null; if ((meth === 'own' || meth === 'self') && !st.did) return 'Vyberte vodiča alebo strojníka.'; return E.moveMachine(id, st.to, { method: meth, vid, did: st.did }); });
    }
  });
}
function supportModal(kind,id){
  const a=workAsset(kind,id),s=S();if(!a)return;
  const fleet=()=>s.vehicles.filter(v=>v!==a&&E.model(v).special&&(kind==='vehicle'||kind==='trailer'&&E.model(v).special!=='tow'||E.model(v).special==='service'));
  const st={vid:fleet()[0]?.id||null,did:null,task:'service',to:s.company.hq===a.city?E.CITY_IDS.find(c=>c!==a.city):s.company.hq};
  const get=()=>{const v=E.V(st.vid),special=v&&E.model(v).special,drivers=v?s.staff.filter(d=>!E.driverFit(d,v)).sort((a,b)=>Number(b.job==='mechanik')-Number(a.job==='mechanik')):[],tasks=E.plannedMaintenanceOptions(a).filter(t=>special==='tyre'?t.key.startsWith('tyre:'):!t.key.startsWith('tyre:')&&t.key!=='stk');
    if(E.calendarPlans().some(x=>['planned','waiting'].includes(x.status)&&x.kind==='service'&&x.task==='bundle'&&x.resource===workResource(kind,id)))tasks.unshift({key:'bundle',n:'Existujúci zákazkový list'});
    if(!drivers.some(d=>d.id===st.did))st.did=drivers[0]?.id||null;
    if(!tasks.some(t=>t.key===st.task))st.task=tasks[0]?.key||'service';
    return {special,drivers,tasks,q:E.supportQuote(kind,id,st.vid,st.did,st.task,st.to)};};
  openModal({wide:true,title:'Servisný výjazd – '+esc(E.assetName(a)),sub:a.city?cn(a.city):'Mimo mesta',body:()=>{
    const {special,drivers,tasks,q}=get();
    if(!fleet().length)return '<p class="hint">Nemáte vhodné výjazdové vozidlo. Mobilné dielne, pneuservis a odťahovky kúpite u predajcov dodávok a nákladných vozidiel.</p>';
    return '<div class="cal-form">'+workSelect('sup-vid','Výjazdové vozidlo',fleet().map(v=>[v.id,v.plate+' · '+E.assetName(v)+' · '+(E.vehicleIssue(v)||cn(v.city))]),st.vid)+workSelect('sup-did','Vodič výjazdu',drivers.map(d=>[d.id,d.n]),st.did)+(special==='tow'?workSelect('sup-to','Cieľ odťahu',E.CITY_IDS.filter(c=>c!==a.city).map(c=>[c,cn(c)]),st.to):workSelect('sup-task','Servisný úkon',tasks.map(t=>[t.key,t.n]),st.task))+(q.error?'<p class="err">'+esc(q.error)+'</p>':(E.serviceContract(a)&&!E.contractServiceFree(a,S().t,q.eta)?'<p class="hint warn">Výjazd zasahuje do zmluvnej zmeny. Dispečer vyžiada kompatibilné náhradné vozidlo; ak nie je voľné, dostupnosť môže dočasne klesnúť.</p>':'')+'<div class="sum"><div><span>Cena výjazdu a práce</span><b>'+eur2(q.cash)+'</b></div><div><span>Odhad dokončenia</span><b>'+E.fmtT(q.eta)+'</b></div></div>')+'</div>';
  },foot:()=>'<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="sup-send" '+(get().q.error?'disabled':'')+'>Vyslať vozidlo</button>',
  change(t){if(t.id==='sup-vid'){st.vid=+t.value;st.did=null;}if(t.id==='sup-did')st.did=+t.value;if(t.id==='sup-task')st.task=t.value;if(t.id==='sup-to')st.to=t.value;drawModal();},
  act(x){if(x==='sup-send')modalAct(()=>E.dispatchSupport(kind,id,st.vid,st.did,st.task,st.to));}});
}
function relocModal(vid) {
  const s = S(), v = E.V(vid);
  const st = { to: s.company.hq === v.city ? 'BA' : s.company.hq, did: null };
  const cand = () => s.staff.filter(p => !E.driverFit(p, v));
  st.did = v.drv && !E.driverFit(E.P(v.drv), v) ? v.drv : (cand()[0] || {}).id || null;
  openModal({ title: `Presun vozidla ${esc(v.plate)}`, sub: `Z mesta ${cn(v.city)} naprázdno`,
    body: () => `<div class="grid2"><div><label class="f" for="r-to">Cieľ</label><select id="r-to">${cityOptions(st.to, c => c !== v.city, true)}</select></div><div><label class="f" for="r-d">Vodič</label><select id="r-d">${cand().map(p => `<option value="${p.id}" ${p.id === st.did ? 'selected' : ''}>${esc(p.n)}</option>`).join('') || '<option value="">nikto nie je k dispozícii</option>'}</select></div></div><p class="hint" style="margin-top:10px">Vzdialenosť ${kmf(E.km(v.city, st.to))}, približne ${dur(E.km(v.city, st.to) / E.speedOf(v) * 60)}.</p>`,
    foot: () => `<button class="btn" data-a="mclose">Zrušiť</button><button class="btn pri" data-a="m-rgo">Vypraviť</button>`,
    change(t) { if (t.id === 'r-to') st.to = t.value; if (t.id === 'r-d') st.did = +t.value; drawModal(); },
    act(a) { if (a === 'm-rgo') modalAct(() => st.did ? E.relocate(vid, st.did, st.to) : 'Vyberte vodiča.'); }
  });
}
function confirmModal(title, text, btn, fn) {
  openModal({ title: esc(title), body: () => `<p>${text}</p>`, foot: () => `<button class="btn" data-a="mclose">Späť</button><button class="btn pri" data-a="m-ok">${esc(btn)}</button>`, act(a) { if (a === 'm-ok') modalAct(fn); } });
}

/* ---------- udalosti ---------- */
document.addEventListener('click', e => {
  if(e.target.closest('#bnav a[href="#vyroba"],#nav a[href="#vyroba"]')){filters.plantId=null;tabs.vyroba='plants';if(view==='vyroba')render();}
  if (e.target.closest('#nav a[href^="#"]')) setNavOpen(false, true);
  if (userMenu && !e.target.closest('.user')) setUserMenu(false);
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const a = b.dataset.a, id = +b.dataset.id;
  if (b.tagName === 'SELECT' || (b.tagName === 'INPUT' && b.type !== 'checkbox')) return;
  if (window.AUDIO && b.tagName !== 'INPUT' && AUDIO.cfg().click) AUDIO.play('click', 40);
  if (a === 'snd-on') { AUDIO.set({ on: b.checked }); render(); sndIcon(); return; }
  if (a === 'snd-click') { AUDIO.set({ click: b.checked }); return; }
  if (a === 'snd-test') { AUDIO.play(b.dataset.v); return; }
  if (a === 'snd-mute') { AUDIO.set({ on: !AUDIO.cfg().on }); sndIcon(); if (view === 'nastavenia') render(); return; }
  if (MOD && b.closest('#modal')) {
    if (a === 'mclose') return MOD.noClose ? undefined : closeModal();
    if (MOD.act) MOD.act(a, b);
    return;
  }
  switch (a) {
    case 'chain-terminal': chainTerminalModal();break;
    case 'chain-terminal-detail': chainTerminalDetail(id);break;
    case 'chain-start': chainStartModal();break;
    case 'chain-detail': chainDetail(id);break;
    case 'chain-sale': chainSaleModal();break;
    case 'chain-sale-close': confirmModal('Ukončiť odberateľský kontrakt','Ďalšie odbery už neprebehnú.','Ukončiť',()=>E.chainSaleClose(id));break;
    case 'rail-consist-new': railConsistModal();break;
    case 'rail-consist-split': railConsistSplitModal(id);break;
    case 'rail-consist-delete': confirmModal('Odstrániť šablónu','Vozne zostanú vo vozovom parku.','Odstrániť',()=>E.railConsistDelete(id));break;
    case 'rail-shunt': confirmModal('Posun súpravy','Dočasná rezervácia rušňa a vozňov, cena podľa počtu.','Vykonať posun',()=>E.railShunt(id));break;
    case 'rail-work-transfer': railWorkTransferModal(id);break;
    case 'rail-line-settings': railLineSettingsModal(id);break;
    case 'rail-work-buy': railWorkBuyModal(b.dataset.v);break;
    case 'rail-tender': railTenderModal();break;
    case 'rail-rent-extend': railRentExtendModal(b.dataset.k,id);break;
    case 'rail-rent-return': confirmModal('Vrátiť prenajaté vozidlo','Vozidlo sa vráti prenajímateľovi bez náhrady.','Vrátiť',()=>E.railRentReturn(b.dataset.k,id));break;
    case 'rail-crew-transfer': railCrewTransferModal(id);break;
    case 'rail-auto': railAutoModal();break;
    case 'menu-edit':editMenu();break;

    case 'hub-3d':hubView(b.dataset.v,b.dataset.city);break;
    case 'ship-tab':waterTab=b.dataset.v;render();break;
    case 'ship-policy':vesselPolicy();break;
    case 'ship-buy':vesselBuy(b.dataset.v);break;
    case 'ship-forward':vesselForward(id);break;
    case 'ship-manage':vesselManage(id,b.dataset.v);break;
    case 'ship-market':case 'ship-empty':vesselMarket(id,a==='ship-empty');break;
    case 'ship-map':{const x=E.shipState().fleet.find(x=>x.id===id);if(x){filters.mapF='ships';mapSel={k:'ship',id};openMapAt(E.shipMap(x).p,6);}break;}
    case 'ship-build':{const {city,v}=b.dataset,w=E.SHIP_WORKS[v];confirmModal(w.n+' · '+cn(city),eur(w.price)+' · '+w.days+' dní','Postaviť',()=>E.shipBuild(city,v));break;}
    case 'lg-view':logisticsTab=b.dataset.v;render();break;
    case 'lg-auto':{const a=E.logState();a.auto=!a.auto;a.notes={};saveGame();render();break;}
    case 'lg-build':logisticsBuild();break;
    case 'lg-contract':logisticsSign(b.dataset.v);break;
    case 'lg-supply':
    case 'lg-send':{
      const err=a==='lg-supply'?E.logSupply(b.dataset.v):E.logAction(id,'send');
      if(err)toast(err,'warn');else{saveGame();render();}break;
    }
    case 'lg-close':confirmModal('Ukončiť zmluvu?','Rozbehnutá zásielka sa dokončí. Nové zvozy sa zastavia.','Ukončiť',()=>E.logAction(id,'close'));break;
    case 'lg-external':{
      const c=E.logState().contracts.find(x=>x.id===id);if(!c)break;
      if(c.external){E.logAction(id,'external');saveGame();render();break;}
      confirmModal('Povoliť subdodávky?','Ak vlastná technika nemôže odísť, dispečer objedná externú prepravu. '+(c.city!==c.via?'Vlak · '+eur(Math.round(600+E.km(c.city,c.via)*8))+' za zásielku. ':'')+'Let · '+eur(Math.round(3700+E.km(c.via,c.to)*3))+' za zásielku. Zvoz zostáva vlastný.','Povoliť',()=>E.logAction(id,'external'));break;
    }
    case 'air-view':airTab=b.dataset.v;render();break;
    case 'air-policy':airPolicy();break;
    case 'air-recruit':airRecruit(b.dataset.v);break;
    case 'air-release':confirmModal('Prepustiť pracovníka?', 'Zruší sa pracovný pomer v leteckej divízii.','Prepustiť',()=>E.airStaffRelease(id));break;
    case 'air-restock':confirmModal('Doplniť zásoby?',cn(b.dataset.v)+' · 350 € · 2 hodiny','Objednať',()=>E.airSupply(b.dataset.v));break;
    case 'air-manual':{const x=E.airState().planes.find(x=>x.id===id);if(x){x.manual=!x.manual;x.reason='';saveGame();render();}break;}
    case 'air-map':{const x=E.airState().planes.find(x=>x.id===id);if(x){filters.mapF='planes';mapSel={k:'plane',id};openMapAt(E.airMapState(x).p,6);}break;}
    case 'air-buy': airShop(b.dataset.v);break;
    case 'air-market': airMarket(id);break;
    case 'air-care': {const x=E.airState().planes.find(x=>x.id===id);if(x)confirmModal('Objednať servis?',eur(E.AIRCRAFT[x.model].service)+' · 6 hodín','Objednať',()=>E.airService(id));break;}
    case 'air-sell': {const x=E.airState().planes.find(x=>x.id===id);if(x)confirmModal('Predať lietadlo #'+id+'?',eur(E.airValue(x)),'Predať',()=>E.airSell(id));break;}
    case 'rail-tab': railTab=b.dataset.v;render();break;
    case 'rail-build': railBuildModal(b.dataset.v);break;
    case 'rail-wagon-group': railWagonGroup(b.dataset.v);break;
    case 'rail-passenger': railPassengerModal();break;
    case 'rail-freight': railFreightModal();break;
    case 'rail-works-hire': confirmModal('Prijať stavebnú čatu','Nábor 12 000 €, mesačne 18 000 €.','Prijať',()=>E.railHireWorks());break;
    case 'rail-works-fire': confirmModal('Prepustiť čatu','Ukončiť pracovný pomer?','Prepustiť',()=>E.railFireWorks(id));break;
    case 'rail-line-close': confirmModal('Ukončiť pravidelnú linku','Rozjazdený vlak najprv dokončí jazdu.','Ukončiť',()=>E.railCloseLine(id));break;
    case 'rail-license': confirmModal('Herná železničná licencia','Jednorazový poplatok '+eur(D.RAIL_LICENSE)+'.','Získať licenciu',()=>E.railLicense());break;
    case 'rail-buy': railBuyModal(b.dataset.k,b.dataset.v);break;
    case 'rail-hire': railHireModal();break;
    case 'rail-sign': railDispatchModal(id);break;
    case 'rail-move': railDispatchModal(null,id);break;
    case 'rail-detail': railDetail(id);break;
    case 'rail-map': railFocus(id);break;
    case 'rail-terminal-market': railCity=b.dataset.v;railTab='dispatch';location.hash='zeleznica';break;
    case 'rail-network': {filters.mapF='trains';mapSel=null;const c=E.CITY[railDefaultCity()];openMapAt([c.lon,c.lat],5);break;}
    case 'rail-service': {const l=E.railwayState().locos.find(l=>l.id===id);if(l)confirmModal('Servis rušňa','Cena '+eur(E.railServiceCost(l))+' · '+dur(E.railCareQuote(l).duration),'Objednať',()=>E.railService(id));break;}
    case 'rail-fire': confirmModal('Prepustiť rušňovodiča','Rušňovodič nesmie byť na turnuse.','Prepustiť',()=>E.railFire(id));break;
    case 'rail-sell': {const k=b.dataset.k;confirmModal('Predať železničné vozidlo','Predaj je nevratný.','Predať',()=>E.railSell(k,id));break;}
    case 'bus-budget': busBudgetModal();break;
    case 'bus-license': confirmModal('Herná licencia MHD','Jednorazový poplatok '+eur(D.BUS_LICENSE)+'.','Získať licenciu',()=>E.busLicense()); break;
    case 'bus-buy': busBuyModal(b.dataset.v,false,b.dataset.dealer||null); break;
    case 'bus-rent': busBuyModal(b.dataset.v,true,b.dataset.dealer||null); break;
    case 'bus-detail': busFleetModal(id); break;
    case 'bus-map': focusBusMap(id); break;
    case 'command-toggle': {const on=!command.on;command=newCommand();command.on=on;filters.mapF='all';mapSel=null;render();break;}
    case 'command-mode': if(['move','cargo','site','network'].includes(b.dataset.v)){command.mode=b.dataset.v;if(command.mode!=='site')command.mid=null;render();}break;
    case 'net-suppliers': command.net.showSuppliers=!command.net.showSuppliers;render();break;
    case 'net-new': {const show=command.net.showSuppliers;command.net={...newIndustrialDraft(),showSuppliers:show};render();break;}
    case 'net-edit': industrialEdit(id);break;
    case 'net-vehicle': commandMapPick('vehicle',id);break;
    case 'net-save': {const n=command.net,err=E.industrialSave(n,n.edit);if(err)toast(err,'warn');else{toast('Logistická linka uložená.','ok');command.net={...newIndustrialDraft(),showSuppliers:n.showSuppliers};saveGame();}render();break;}
    case 'net-toggle': {const l=E.industrialLinks().find(x=>x.id===id);if(l){const err=E.industrialToggle(id,!l.enabled);if(err)toast(err,'warn');else saveGame();}render();break;}
    case 'net-remove': confirmModal('Odstrániť logistickú linku','História tejto linky sa odstráni; účtovníctvo a zásoby zostanú nezmenené.','Odstrániť',()=>{const err=E.industrialRemove(id);if(!err&&command.net.edit===id)command.net=newIndustrialDraft();return err;});break;
    case 'command-select': commandMapPick(b.dataset.k,id);break;
    case 'command-clear': if(command.mode==='network'){command.net=newIndustrialDraft();render();break;}if(command.vids.length||command.mid!=null){command.vids=[];command.mid=null;}else {command.stops=[];command.city=command.order=command.site=null;}render();break;
    case 'command-stop-remove': command.stops.splice(id,1);render();break;
    case 'command-stops-clear': command.stops=[];render();break;
    case 'command-project': {const p=E.P_(id);if(p){command.site=id;render();const c=E.CITY[p.city];if(c)mapView.focus([c.lon,c.lat],4);}break;}
    case 'command-order': command.order=id;render();break;
    case 'command-move-run': {const err=E.commandMove(command.vids,command.stops,b.dataset.plan);if(err)toast(err,'warn');else{toast('Skupina je na trase.','ok');command.vids=[];command.stops=[];}saveGame();render();break;}
    case 'command-cargo-run': {const vid=+b.dataset.vid,err=E.commandAcceptOrder(id,vid,+b.dataset.did);if(err)toast(err,'warn');else{toast('Náklad bol pridelený.','ok');command.vids=command.vids.filter(v=>v!==vid);command.order=null;}saveGame();render();break;}
    case 'command-site-run': {const kind=b.dataset.v,err=E.siteDeploy(command.site,kind,kind==='dig'?[command.mid]:command.vids);if(err)toast(err,'warn');else{toast('Technika bola nasadená.','ok');command.vids=[];command.mid=null;}saveGame();render();break;}
    case 'command-follow': {const v=E.V(id);if(v){const p=E.posOf('vehicle',v);if(p)mapView.focus(p,4);}break;}
    case 'map-filter': filters.mapF=b.dataset.v;mapSel=null;render();break;
    case 'shop-bus': dealerSel=null;filters.dealerCat='bus';filters.dealerRegion='all';location.hash='predajcovia';break;
    case 'shop-used-bus': Object.assign(filters,{usedCat:'bus',usedBrand:'all',usedBusType:'all',usedQuery:'',usedRegion:'all',usedPage:0});location.hash='bazar';break;
    case 'bus-intl': confirmModal('Medzinárodná autobusová licencia','Herný jednorazový poplatok '+eur(E.BUS_INTL_LICENSE)+'.','Získať',()=>E.busIntlLicense());break;
    case 'bus-renew': confirmModal('Predĺžiť nájom autobusu?','Ďalších 30 dní za dohodnutú cenu.','Predĺžiť',()=>E.busRenew(id));break;
    case 'supply-contract': supplyContractModal(id,b.dataset.v);break;
    case 'supply-cancel': confirmModal('Ukončiť odber?','Odstupné vo výške polovice týždennej platby.','Ukončiť',()=>E.supplyCancel(id));break;
    case 'bus-custom': busCustomModal();break;
    case 'bus-custom-intl': busCustomModal(true);break;
    case 'bus-board': busBoardModal();break;
    case 'bus-stops': busStopsModal(b.dataset.v);break;
    case 'bus-custom-del': confirmModal('Odstrániť vlastnú linku?','Odstráni sa len nepridelená linka.','Odstrániť',()=>E.busDeleteCustom(b.dataset.v));break;
    case 'bus-build': {const m=D.BUS_INFRA[b.dataset.v];if(m)confirmModal('Postaviť '+m.n+'?',eur(m.price)+' · '+m.days+' herných dní.','Postaviť',()=>E.busBuild(b.dataset.city,b.dataset.v));break;}
    case 'bus-hire': busHireModal(); break;
    case 'bus-sign': busSignModal(b.dataset.v); break;
    case 'bus-cancel': confirmModal('Ukončiť autobusovú linku?','Autobus a vodiči sa uvoľnia. Verejná objednávka ukončená pred termínom má zmluvnú sankciu. Počas jazdy linku nemožno ukončiť.','Ukončiť',()=>E.busCancel(id)); break;
    case 'bus-service': {const q=E.busServiceQuote(id);if(q)confirmModal('Objednať servis autobusu?','Cena '+eur(q.price)+'. Trvanie '+dur(q.duration)+'. Vynechané spoje môžu znamenať pokutu.','Objednať',()=>E.busService(id));break;}
    case 'bus-sell': {const asset=E.busState().fleet.find(x=>x.id===id);if(asset)confirmModal(asset.leaseUntil?'Vrátiť prenajatý autobus?':'Predať autobus?',asset.leaseUntil?'Zvyšok preplateného nájmu sa nevracia.':'Predajná cena '+eur(E.busValue(asset))+'.',asset.leaseUntil?'Vrátiť':'Predať',()=>E.busSell(id));break;}
    case 'bus-fire': confirmModal('Ukončiť pracovný pomer?','Vodič musí byť bez pridelenej linky.','Prepustiť',()=>E.busFire(id)); break;
    case 'online-refresh': marketRefresh(marketState.offset); break;
    case 'online-page': marketRefresh(Math.max(0,marketState.offset+Number(b.dataset.v)*50)); break;
    case 'online-register': marketRegisterModal(); break;
    case 'online-list': marketListModal(); break;
    case 'online-buy': marketOfferModal(b.dataset.id,false); break;
    case 'online-cancel': marketOfferModal(b.dataset.id,true); break;
    case 'online-retry': marketRun(null,null,true); break;
    case 'authtab': authTab = b.dataset.v; authPicked = true; renderAuth(); break;
    case 'logout': logout(); break;
    case 'menu': setNavOpen(!$('#app').classList.contains('nav-open'), true); break;
    case 'nav-close': setNavOpen(false, true); break;
    case 'map-jump': mapJump(b.dataset.v); break;
    case 'yard-toggle': yardMode={city:yardMode.city===campusCity()?null:campusCity(),tile:0,type:'park',from:null};render();break;
    case 'yard-cell': yardSelect(id);break;
    case 'yard-type': if(E.YARD_TYPES[b.dataset.v]){yardMode.type=b.dataset.v;yardMode.from=null;render();}break;
    case 'yard-move': if(E.yardInfo(campusCity()).cells[yardMode.tile]){yardMode.from=yardMode.tile;render();}break;
    case 'yard-unmove': yardMode.from=null;render();break;
    case 'yard-apply': yardApply();break;
    case 'campus-jump': if(['campus-production','campus-buildings'].includes(b.dataset.v)){tabs.areal=b.dataset.v==='campus-production'?'production':'buildings';render();document.getElementById(b.dataset.v)?.scrollIntoView({block:'start',behavior:'instant'});}break;
    case 'umenu': setUserMenu(!userMenu); break;
    case 'go': setUserMenu(false); location.hash = b.dataset.v; break;
    case 'speed': if(E.setSimulationSpeed(b.dataset.v)){simClock?.reset();header(false);saveGame();} break;
    case 'tab': switchSection(b.dataset.g,b.dataset.v); if (b.tagName === 'A') { e.preventDefault(); location.hash = b.dataset.g; } render(); { const on = document.querySelector(`.tabs button.on[data-v="${b.dataset.v}"]`); if (on && on.scrollIntoView) on.scrollIntoView({ inline: 'center', block: 'nearest' }); } break;
    case 'cal-new': calendarModal();break;
    case 'cal-add-day': calendarModal({day:id});break;
    case 'cal-edit': openCalendarEdit(id);break;
    case 'cal-cancel': {const p=E.calendarPlans().find(x=>x.id===id);if(p)confirmModal('Zrušiť rezerváciu?',esc(p.title)+' · '+esc(E.fmtT(p.start)), 'Zrušiť plán',()=>E.cancelCalendar(id));break;}
    case 'cal-prev': filters.calDay=calFocus()-(filters.calMode==='week'?7:1);render();break;
    case 'cal-next': filters.calDay=calFocus()+(filters.calMode==='week'?7:1);render();break;
    case 'cal-now': filters.calDay=calToday();render();break;
    case 'cal-mode': filters.calMode=b.dataset.v;render();break;
    case 'cal-project': calendarModal({kind:b.dataset.v,pid:+b.dataset.p,phase:+b.dataset.i});break;
    case 'order': orderModal(id); break;
    case 'regional-request': {const e=E.regionalRequest(regionalCity(),b.dataset.v);if(e)toast(e,'warn');saveGame();render();break;}
    case 'regional-plan': regionalPlanModal(regionalCity());break;
    case 'regional-contract': regionalContractModal(regionalCity(),b.dataset.v);break;
    case 'regional-depot': {const city=b.dataset.v;confirmModal('Postaviť distribučné prekladisko?',esc(cn(city))+' · '+eur(E.REGIONAL_DEPOT.price)+' · výstavba 1 deň','Postaviť',()=>E.regionalDepotBuild(city));break;}
    case 'small-request': {const err=E.smallRequest(b.dataset.v,regionalCity(),filters.smallClass||$('#small-machine-type')?.value);if(err)toast(err,'warn');saveGame();render();break;}
    case 'small-bid': smallBidModal(b.dataset.k,id);break;
    case 'small-rent': smallRentModal(id);break;
    case 'small-site-extend': confirmModal('Predĺžiť prenájom so strojníkom?','Ďalší pracovný deň za pôvodnú sadzbu; technika aj strojník ostanú rezervovaní.','Predĺžiť',()=>E.smallSiteExtend(id,1));break;
    case 'small-extend': confirmModal('Predĺžiť prenájom?','Stroj zostane u zákazníka o jeden deň dlhšie za pôvodnú dennú sadzbu.','Predĺžiť',()=>E.smallRentExtend(id,1));break;
    case 'local-request': {const err=E.localRequest(b.dataset.v);if(err)toast(err,'warn');saveGame();render();break;}
    case 'local-sign': {const key=b.dataset.v,q=E.localContractQuote(key);if(q.error)toast(q.error,'warn');else confirmModal('Týždňový kontrakt',esc(q.client)+' · '+esc(cn(q.from))+' – '+esc(cn(q.to))+' · '+eur(q.pay)+' za jazdu, päť pracovných dní. Nevypravená jazda = pokuta 30 %, predčasná výpoveď = tri sadzby.', 'Podpísať',()=>E.localSign(key,q.pay));break;}
    case 'road-detail':startupRentModal(id);break;
    case 'cargo-page': filters.cargoPage=Math.max(0,+b.dataset.v||0);render();break;
    case 'cargo-clear': Object.assign(filters,{cargoPage:0,cargoGroup:'',eq:'',cargoDir:'',cc:'',kraj:'',cargoReady:false,q:''});render();break;
    case 'dispatch-order':orderModal(id,{vid:+b.dataset.vid,did:+b.dataset.did});break;
    case 'site': siteModal(id); break;
    case 'eco-detail': ecoDetailModal(b.dataset.id);break;
    case 'shop-home': dealerSel=null;filters.dealerCat='all';if(view==='predajcovia')render();break;
    case 'shop-cat': if(b.dataset.g==='dealer'){dealerSel=null;filters.dealerCat=b.dataset.v;}else Object.assign(filters,{usedCat:b.dataset.v,usedBrand:'all',usedBusType:'all',usedPage:0});render();break;
    case 'shop-clear': if(b.dataset.g==='used')Object.assign(filters,{usedQuery:'',usedBrand:'all',usedRegion:'all',usedBusType:'all',usedOrder:'price',usedPage:0});else Object.assign(filters,{shopQuery:'',shopBrand:'all',shopBusType:'all',shopDetailCat:'all',shopOrder:'name',shopDetailPage:0});render();break;
    case 'shop-page': if(['shopDetailPage','usedPage'].includes(b.dataset.g)){filters[b.dataset.g]=Math.max(0,+b.dataset.v||0);render();window.scrollTo(0,0);}break;
    case 'dealer': dealerSel = b.dataset.id || null; Object.assign(filters,{shopBrand:'all',shopQuery:'',shopBusType:'all',shopDetailCat:dealerSel&&D.DEALERS.some(d=>d.id===dealerSel&&E.dealerModels(d.id).some(m=>shopCategory(m)===filters.dealerCat))?filters.dealerCat:'all',shopOrder:'name',shopDetailPage:0});render();window.scrollTo(0, 0); break;
    case 'buy': buyModal(b.dataset.id); break;
    case 'buyused': usedModal(id); break;
    case 'vehdet': case 'selveh': vehModal(id); break;
    case 'trldet': trlModal(id); break;
    case 'machdet': machModal(id); break;
    case 'relocate': relocModal(id); break;
    case 'autoveh': { const r = E.autoPick(id); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'pend-x': { E.cancelPend(id); saveGame(); render(); break; }
    case 'advert': { const r = E.advertise(b.dataset.id); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'hire': { const r = E.hire(id); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'fire': { const p = E.P(id); confirmModal(`Prepustiť ${p.n}?`, `Odstupné vo výške mesačnej mzdy ${eur(p.sal)} sa uhradí ihneď.`, 'Prepustiť', () => E.fire(id)); break; }
    case 'sitecancel': { const st = E.SITE(id); confirmModal('Zrušiť stavebnú zákazku?', `Zmluvná pokuta ${eur(st.value * 0.15)} a pokles spoľahlivosti. Technika ostane na mieste.`, 'Zrušiť zákazku', () => { E.cancelSite(id); return ''; }); break; }
    case 's3d': s3dModal(b.dataset.k, id); break;
    case 'sitefocus': { const st = E.SITE(id); mapSel = { k: 'site', id }; openMapAt([E.CITY[st.city].lon,E.CITY[st.city].lat],4); break; }
    case 'mapfocus': { const v = E.V(id); mapSel = { k: 'vehicle', id }; filters.mapF='all';openMapAt(E.posOf('vehicle',v),3); break; }
    case 'rival-detail': rivalDetail(id);break;
    case 'rival-map': focusRivalMap(id);break;
    case 'rival-map-all': filters.mapF='competitors';mapSel=null;{const c=E.CITY[S().company.hq];openMapAt([c.lon,c.lat],1);}break;
    case 'mapsel': if(b.dataset.k==='market-region'){mapSel={k:'market-region',id};const c=E.CITY[E.SK_KRAJE[id]];if(c)mapView.focus([c.lon,c.lat],4);render();break;}if(b.dataset.k==='rival'){focusRivalMap(id);break;}mapSel = { k: b.dataset.k, id:b.dataset.k==='port'?b.dataset.id:id }; { if(mapSel.k==='port'){const c=E.CITY[mapSel.id];if(c)mapView.focus([c.lon,c.lat],6);}else if(mapSel.k==='facility'){const f=E.materialSite(id);if(f)mapView.focus([E.CITY[f.city].lon,E.CITY[f.city].lat],4);}else if(mapSel.k==='ship'){const x=S().shipping?.fleet.find(y=>y.id===id);if(x)mapView.focus(E.shipMap(x).p,6);}else if(mapSel.k==='plane'){const x=S().air?.planes.find(y=>y.id===id);if(x)mapView.focus(E.airMapState(x).p,6);}else if(mapSel.k==='train'){const l=S().railway?.locos.find(x=>x.id===id);if(l)mapView.focus(E.railMapState(l).p,l.job?6:9);}else if(mapSel.k==='bus'){const b=S().passenger?.fleet.find(x=>x.id===id);if(b){const q=E.busMapState(b);if(q)mapView.focus(q.p,q.path?.loop||!q.active?14:6);}}else{const a2 = mapSel.k === 'vehicle' ? E.V(id) : E.MA(id); mapView.focus(E.posOf(mapSel.k, a2), 3);} } render(); break;
    case 'mapclear': mapSel = null; render(); break;
    case 'guidehide': S().guideDone = true; saveGame(); render(); break;
    case 'guidebank': S().guideBank = true; break;
    case 'theme': S().settings.theme = b.dataset.v; LS.set(K_THEME, b.dataset.v); applyTheme(b.dataset.v); saveGame(); render(); break;
    case 'export': exportSave(); break;
    case 'upd-check': checkUpdates(false); break;
    case 'd-svc': serviceModal(b.dataset.k,id,b.dataset.v||'service');break;
    case 'clerk-recruit': tabs.zamestnanci='nabor';location.hash='zamestnanci';if(view==='zamestnanci')render();break;
    case 'hire-machine': machineHireModal(b.dataset.model||null);break;
    case 'mg-settings': managementSettings();break;
    case 'mg-shift': managementShift(id);break;
    case 'mg-now': {E.runManagement();saveGame();render();toast('Kontrola delegovaných úloh dokončená.','ok');break;}
    case 'mg-decline': {const err=E.managementResolve(id,false);if(err)toast(err,'warn');saveGame();render();break;}
    case 'mg-approve': {const r=E.managementInfo().requests.find(r=>r.id===id&&r.status==='pending');if(r)confirmModal('Schváliť žiadosť?',esc(r.project+' – '+r.phase+' · '+r.name)+'<br>Odhad: '+eur(r.price)+(r.margin!=null?'<br>Marža po rezerve: '+nf1.format(r.margin)+' %':'')+(r.reason?'<br>'+esc(r.reason):''),'Schváliť',()=>{const err=E.managementResolve(id,true);saveGame();return err;});break;}
    case 'garage-now': {const err=E.runGarageMaster();toast(err||'Garážmajster: kontrola dokončená.',err?'warn':'ok');saveGame();render();break;}
    case 'garage-review': garageReview(id);break;
    case 'clerk-settings': warehouseClerkModal();break;
    case 'clerk-now': {const err=E.runWarehouseClerk();if(err)toast(err,'warn');else{const last=E.warehouseClerkInfo().last;toast('Skladník: '+last.orders+' objednávok · '+last.blocked+' chýbajúcich sád',last.blocked?'warn':'ok');saveGame();render();}break;}
    case 'net-contract': {const p=E.SERVICE_NETWORKS.find(x=>x.id===b.dataset.v),on=b.dataset.on==='1';if(p)confirmModal(on?'Zazmluvniť '+p.name:'Ukončiť zmluvu '+p.name,on?'Bez mesačného paušálu. Diely, práca a zvoz sa platia len pri objednaní konkrétnej servisnej návštevy.':'Aktívne návštevy musia byť dokončené.',on?'Zazmluvniť':'Ukončiť',()=>E.networkContract(p.id,on));break;}
    case 'net-policy': networkPolicyModal();break;
    case 'net-book': networkBookingModal(b.dataset.k,id);break;
    case 'work-support': supportModal(b.dataset.k,id); break;
    case 'work-tab': tabs.dielna=b.dataset.v; if(view!=='dielna')location.hash='dielna';else render();break;
    case 'work-partner': partnerModal(b.dataset.id);break;
    case 'work-diag-order': partnerModal(b.dataset.id,b.dataset.v,+b.dataset.qty||1);break;
    case 'work-bundle': workshopBundleModal(b.dataset.k,id);break;
    case 'work-diag-filter': filters.workDiag=b.dataset.v;render();break;
    case 'work-diag-plan': calendarModal({kind:'service',resource:workResource(b.dataset.k,id),task:b.dataset.v,source:b.dataset.source,hours:+b.dataset.hours,serviceCity:S().company.hq});break;
    case 'work-prefer': {const r=E.workshopPreferred(b.dataset.k,b.dataset.id);toast(r||'Preferencie uložené.',r?'warn':'ok');saveGame();render();break;}
    case 'd-stk': { const r = E.stk(b.dataset.k, id); toast(r || 'Vozidlo je na STK.', r ? 'warn' : 'ok'); saveGame(); render(); break; }
    case 'd-tyre': tyreModal(b.dataset.k, id); break;
    case 'rfq': rfqModal(id); break;
    case 'ntf-on': { const c = notifyCfg(); c.on = !c.on; saveGame(); if (c.on && !notifyPermitted()) notifyRequest().then(() => setTimeout(render, 600)); render(); break; }
    case 'ntf-cat': { const c = notifyCfg(); c[b.dataset.id] = !c[b.dataset.id]; saveGame(); render(); break; }
    case 'ntf-perm': notifyRequest().then(() => setTimeout(render, 600)); break;
    case 'livc': S().company.color = b.dataset.id; saveGame(); render(); break;
    case 'st-rew': { const p = E.P(id); openModal({ title: `Odmena – ${esc(p.n)}`, sub: `Spokojnosť ${Math.round(p.mor || 70)} %`, body: () => '<p>Mimoriadna odmena zvýši spokojnosť a motiváciu. Väčšia odmena = väčší efekt.</p>', foot: () => [100, 250, 500].map(x => `<button class="btn ${x === 250 ? 'pri' : ''}" data-a="rw" data-id="${x}">${eur(x)}</button>`).join(''), act: (a, bb) => { if (a === 'rw') modalAct(() => E.reward(id, +bb.dataset.id)); } }); break; }
    case 'p13': confirmModal('Vyplatiť 13. plat?', `Spolu ${eur(S().staff.reduce((a, p) => a + p.sal, 0))} pre ${S().staff.length} zamestnancov.`, 'Vyplatiť', () => E.thirteenth()); break;
    case 'pteam': { const r = E.teamEvent(); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'pschool': confirmModal('Postaviť školiace stredisko?', `Výstavba ${eur(E.SCHOOL.price)}, prevádzka ${eur(E.SCHOOL.monthly)} mesačne, príjem z kurzov ${eur(E.SCHOOL.income)} mesačne.`, 'Postaviť', () => E.buildSchool()); break;
    case 'wh-build': { const c = $('#whc').value; confirmModal(`Postaviť sklad v meste ${cn(c)}?`, `Výstavba ${eur(D.WAREHOUSE.price)}, prevádzka ${eur(D.WAREHOUSE.monthly)} mesačne.`, 'Postaviť', () => E.buildWarehouse(c)); break; }
    case 'fac': { const r = E.factor(id); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'coll': { const r = E.collect(id); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'recvall': filters.recvAll = !filters.recvAll; render(); break;
    case 'autofac': S().autoFactor = !S().autoFactor; saveGame(); toast(S().autoFactor ? 'Automatický faktoring zapnutý.' : 'Automatický faktoring vypnutý.', 'ok'); render(); break;
    case 'fcard': { const r = E.setFuelCard(b.dataset.id); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'flock': { const r = E.lockFuel(+b.dataset.id); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'ev-open': eventModal(id); break;
    case 'evpop': S().settings.evPopup = !(S().settings.evPopup !== false); saveGame(); render(); break;
    case 'evrate': S().evRate = +b.dataset.id; saveGame(); render(); break;
    case 'stp': filters.stP = b.dataset.id; render(); break;
    case 'auto-toggle': E.setAuto({ on: !(S().auto || {}).on }); saveGame(); toast(S().auto.on ? (E.autoCap() ? `Autodispečer zapnutý – dispečeri riadia ${Math.min(E.autoCap(), S().vehicles.length)} vozidiel.` : 'Autodispečer je zapnutý, ale nemáte dispečera – prijmite ho v Zamestnanci → Nábor.') : 'Autodispečer vypnutý.', E.autoCap() || !S().auto.on ? 'ok' : 'warn'); render(); break;
    case 'yr': yearModal(+b.dataset.id); break;
    case 'sb-enter': sandboxEnter();break;
    case 'sb-reset': confirmModal('Vytvoriť novú testovaciu kópiu?','Doterajší test sa prepíše aktuálnou kariérou. Kariéra zostane nezmenená.','Vytvoriť kópiu',()=>{sandboxEnter(true);return '';});break;
    case 'sb-exit': sandboxExit();break;
    case 'sb-money': sandboxAction(()=>E.sandboxMoney(b.dataset.v));break;
    case 'sb-custom': sandboxAction(()=>E.sandboxMoney($('#sb-amount').value));break;
    case 'sb-unlock': sandboxAction(E.sandboxUnlock);break;
    case 'sb-deliver': sandboxAction(E.sandboxDeliver);break;
    case 'sb-build': sandboxAction(E.sandboxBuild);break;
    case 'sb-stock': sandboxAction(E.sandboxStock);break;
    case 'sb-offers': sandboxAction(E.sandboxOffers);break;
    case 'sb-hire': sandboxAction(()=>E.sandboxHire($('#sb-role').value,$('#sb-count').value));break;
    case 'sb-fault': sandboxAction(()=>{const [k,id]=$('#sb-asset').value.split(':');return E.sandboxFault(k,+id);});break;
    case 'partner-link': if(sponsor)countBeta('click',sponsor.id);break;
    case 'versions': void showVersions();break;
    case 'sync': if(isSandbox())break; saveGame(); Sync.push(true).then(() => { toast(Sync.lost ? 'Hra pokračuje na inom zariadení.' : Sync.state === 'ok' ? 'Postup je uložený online.' : 'Online uloženie zlyhalo – skúsime znova.', Sync.state === 'ok' ? 'ok' : 'warn'); render(); }); break;
    case 'eulic': confirmModal('Požiadať o licenciu Spoločenstva?', `Licencia Spoločenstva (EÚ licencia) oprávňuje firmu na medzinárodnú cestnú dopravu. Poplatky a doklady ${eur(D.EU_LICENSE.price)}, vybavenie trvá ${D.EU_LICENSE.days} dní.`, 'Požiadať', () => E.buyEuLicense()); break;
    case 'w-accept': { const r = E.acceptWinter(id); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'br-open': { const c = filters.brCity; const t = b.dataset.id; confirmModal(`Otvoriť ${E.BRANCH_TYPES[t].n.toLowerCase()} – ${cn(c)}?`, `Zriadenie ${eur(E.branchSetup(t, c))}, nájom ${eur(E.branchRent(t, c))} mesačne.`, 'Otvoriť', () => E.openBranch(c, t)); break; }
    case 'dotm': { const r = E.rewardDotm(id); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'claim': { const r = E.claimMission(b.dataset.v); if (r) toast(r, 'warn'); else if (window.AUDIO) AUDIO.play('coin'); saveGame(); render(); break; }
    case 'tut-restart': S().tut = { i: 0 }; location.hash = 'prehlad'; saveGame(); break;
    case 'cmp-own': { const r = E.campusUpgrade(b.dataset.v, true); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'tank-buy': { const r = E.buyTank(id); if (r) toast(r, 'warn'); else if (window.AUDIO) AUDIO.play('coin'); saveGame(); render(); break; }
    case 'acq': acqModal(id); break;
    case 'camp-wash': {const r=E.branchCampusWash(id);if(r)toast(r,'warn');saveGame();render();break;}
    case 'road-auto': {const p=E.P_(+b.dataset.p);const r=E.setRoadSupply(p.id,!p.roadAuto);if(r)toast(r,'warn');saveGame();render();break;}
    case 'cmp-up': { const r = campusCity()===S().company.hq?E.campusUpgrade(b.dataset.v):E.branchCampusUpgrade(campusCity(),b.dataset.v); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'br-c': { const b2 = S().company.branches.find(x => x.id === id); const r = E.openBranch(b2.city, 'centrum'); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'br-up': { const b = S().company.branches.find(x => x.id === id); const r = E.openBranch(b.city, 'pobocka'); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'br-close': { const b = S().company.branches.find(x => x.id === id); confirmModal(`Zrušiť pobočku ${cn(b.city)}?`, 'Investícia do zriadenia sa nevracia. Nájom sa prestane platiť.', 'Zrušiť pobočku', () => E.closeBranch(id)); break; }
    case 'ins-set': { const r = E.setInsurance(b.dataset.id); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'mkd-spot': tabs.zakazky='mkd';render();break;
    case 'mkd-sign': {const c=S().market.contracts.find(x=>x.id===id&&x.mkdRecurring);if(c)mkdContractModal(c);break;}
    case 'mkd-edit': {const c=S().contracts.find(x=>x.id===id&&x.mkdRecurring);if(c)mkdContractModal(c,true);break;}
    case 'c-accept': { const q=S().market.contracts.find(x=>x.id===id);if(q?.mkdRecurring){mkdContractModal(q);break;}if(q?.dedicated){logModal(q);break;}const r = E.acceptContract(id); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'log-detail': {const c=S().contracts.find(x=>x.id===id);if(c)logModal(c,'detail');break;}
    case 'log-replace': {const c=S().contracts.find(x=>x.id===id);if(c)logModal(c,'replace',+b.dataset.i);break;}
    case 'c-cancel': { const c = S().contracts.find(x => x.id === id); confirmModal('Vypovedať zmluvu?', `Zaplatíte odstupné ${eur(c.dedicated?c.minDaily*c.lanes*3:c.pay * 3)} a klesne spoľahlivosť.`, 'Vypovedať', () => E.cancelContract(id)); break; }
    case 'st-train': trainModal(id); break;
    case 'st-raise': { const p = E.P(id); openModal({ title: `Zvýšiť mzdu – ${esc(p.n)}`, sub: `Teraz ${eur(p.sal)}, trhová mzda ${eur(E.marketSalary(p))}`, body: () => `<p>Vyššia mzda zvýši spokojnosť a zníži riziko výpovede.</p>`, foot: () => `<button class="btn" data-a="mclose">Zrušiť</button><button class="btn" data-a="r5">+5 % (${eur(p.sal * 0.05)})</button><button class="btn pri" data-a="r10">+10 % (${eur(p.sal * 0.1)})</button>`, act(a) { if (a === 'r5' || a === 'r10') modalAct(() => E.raiseSalary(id, a === 'r5' ? 0.05 : 0.1)); } }); break; }
    case 'road-buy':divisionModal(b.dataset.v);break;
    case 'rd-search':{const err=E.findRoadClient();if(err)toast(err);else{saveGame();render();}break;}
    case 'rd-open':tabs.projekty='aktivne';tabs.projectPart='all';filters.projFilter='all';filters.projId=id;render();break;
    case 'rd-edit':pavingModal(id);break;
    case 'rd-focus':tabs.projectPart='all';filters.projId=id;render();break;
    case 'p-accept': projectOfferModal(id); break;
    case 'p-concrete': concreteModal(+b.dataset.p,+b.dataset.i); break;
    case 'crew-stages': constructionStagesModal(+b.dataset.p,+b.dataset.i); break;
    case 'crew-machine': constructionMachineModal(+b.dataset.p,+b.dataset.i); break;
    case 'crew-machine-stop': confirmModal('Uvoľniť stroj?', 'Stroj sa uvoľní, čata pokračuje so základnou výbavou. Automatické nasadzovanie sa pre túto etapu pozastaví.', 'Uvoľniť',()=>E.stopConstructionMachine(+b.dataset.p,+b.dataset.i,+b.dataset.id||null));break;
    case 'crew-create': constructionModal(null); break;
    case 'crew-temp': tempConstructionModal(); break;
    case 'crew-temp-extend': tempConstructionModal(id); break;
    case 'local-extra': localExtraModal(id); break;
    case 'tool-depot': confirmModal('Postaviť sklad náradia?', 'Investícia 6 500 € · dokončenie o jeden deň. Úspora 15 % prevádzkových nákladov čaty na miestnych malých stavbách.', 'Postaviť',()=>E.constructionDepotBuild(campusCity())); break;
    case 'crew-edit': constructionModal(id); break;
    case 'crew-clear': confirmModal('Rozpustiť zostavu čaty?', 'Zamestnanci zostanú vo firme a zakúpená výbava zostane čate. Môžete ich neskôr znovu prideliť.', 'Uvoľniť členov',()=>E.clearConstructionCrew(id)); break;
    case 'crew-assign': constructionAssignModal(+b.dataset.p,+b.dataset.i); break;
    case 'crew-stop': confirmModal('Uvoľniť čatu?', 'Vykonané práce a náklady zostanú. Zvyšok môžete dokončiť inou čatou alebo subdodávateľom.', 'Uvoľniť',()=>E.stopConstruction(+b.dataset.p,+b.dataset.i)); break;
    case 'p-foreman': foremanModal(id); break;
    case 'invest-region':filters.investmentRegion=b.dataset.v;render();break;
    case 'invest-open':filters.investmentRegion=b.dataset.v;location.hash='priemysel';break;
    case 'invest-active':tabs.projekty='aktivne';location.hash='projekty';render();break;
    case 'invest-supply':tabs.vyroba='demand';filters.plantId=null;filters.plantCity='all';location.hash='vyroba';break;
    case 'invest-map':{const x=E.investmentBoard().find(x=>x.id===b.dataset.v);if(!x?.built)break;const c=E.CITY[x.city];filters.mapF='facilities';mapSel={k:'investment',id:x.built.pid};openMapAt([c.lon,c.lat],6);break;}
    case 'east-group': filters.eastGroup=[...new Set(E.eastBoard().map(x=>x.group))][id];render();break;
    case 'vo-watch': E.voAction('watch',id);saveGame();render();break;
    case 'vo-role':confirmModal(E.VO_ROLES[b.dataset.v][0],'Zmena obsadenia oddelenia. Prvých 30 dní sa platí pri nástupe.','Potvrdiť',()=>E.voAction('role',b.dataset.v));break;
    case 'vo-line':confirmModal('Záručný rámec','Limit 2 000 000 €, zriadenie 5 000 €, každá záruka 1 %.','Zriadiť',()=>E.voAction('line'));break;
    case 'vo-rules':voRules();break;
    case 'vo-page':filters.vo.page=id;render();window.scrollTo(0,0);break;
    case 'p-bid': bidModal(id); break;
    case 'road-focus': {const r=E.infrastructureList().find(x=>x.pid===id);if(r){filters.mapF='all';mapSel=null;openMapAt(r.pts[Math.floor(r.pts.length/2)],5);}break;}
    case 'p-bill': {publicProjectModal(id);break;}
    case 'p-sub': { subPartnerModal(+b.dataset.p,+b.dataset.i); break; }
    case 'p-weekend': { const pr = E.P_(id); if (!pr) break; const r = E.setProjectWeekend(id, !pr.weekend); if (r) toast(r, 'warn'); saveGame(); render(); break; }
    case 'p-settings': projectSettingsModal(id); break;
    case 'p-source': sourceModal(+b.dataset.p,+b.dataset.i);break;
    case 'plant-project': plantProjectModal(id,b.dataset.v);break;
    case 'plant-buy-kit': {const err=E.buyPlantPackage(id,b.dataset.v,b.dataset.token);if(err)toast(err,'warn');else{saveGame();toast('Technika bola pridelená závodu.','ok');}render();break;}
    case 'plant-fleet': plantFleetModal(id);break;
    case 'quarry-sales': quarrySalesModal(id);break;
    case 'quarry-config': quarryConfigModal(id);break;
    case 'fac-focus': {const f=E.materialSite(id);if(f){filters.mapF='facilities';mapSel={k:'facility',id};openMapAt([E.CITY[f.city].lon,E.CITY[f.city].lat],4);}break;}
    case 'ind-campus': filters.campusCity=b.dataset.v;location.hash='areal';break;
    case 'plant-campus': filters.plantCity=b.dataset.v;filters.plantId=null;tabs.vyroba='plants';location.hash='vyroba';render();break;
    case 'plant-open': filters.plantId=id;filters.plantStockAll=false;tabs.plantDetail='overview';if(view!=='vyroba')location.hash='vyroba';else{render();window.scrollTo(0,0);}break;
    case 'plant-stock-toggle': filters.plantStockAll=!filters.plantStockAll;render();break;
    case 'plant-back': filters.plantId=null;render();window.scrollTo(0,0);break;
    case 'plant-build': facilityBuyModal(plantCity()==='all'?null:plantCity(),'concrete');break;
    case 'plant-contract': industryContractModal(b.dataset.v);break;
    case 'plant-transfer': plantBatchModal(id,b.dataset.v,'transfer');break;
    case 'plant-market': plantBatchModal(id,b.dataset.v,'sale',b.dataset.offer);break;
    case 'plant-export-rule': plantExportModal(id,b.dataset.v);break;
    case 'plant-concrete': plantConcreteModal(id);break;
    case 'ind-build': facilityBuyModal(campusCity(),'concrete');break;
    case 'ind-contract': industryContractModal(campusCity());break;
    case 'ind-order': industryOrderModal(id,b.dataset.v);break;
    case 'ind-rule': industryRuleModal(id,b.dataset.v);break;
    case 'ind-sale': industrySaleModal(id,b.dataset.v);break;
    case 'ind-assign': industryStaffModal(id);break;
    case 'ind-cancel': confirmModal('Ukončiť rámcovú zmluvu?','Zvyšný objem prepadne, objednané dodávky pokračujú.','Ukončiť',()=>E.industryCancel(id));break;
    case 'ind-service': confirmModal('Servis výrobnej linky?', 'Linka bude odstavená 24 hodín. Cena podľa opotrebenia.', 'Objednať servis',()=>E.industryRepair(id));break;
    case 'fac-buy': facilityBuyModal();break;
    case 'fac-toggle': {const f=E.materialSite(id),key=b.dataset.v;if(f){const r=E.setMaterialFacility(id,key,!f[key]);if(r)toast(r,'warn');saveGame();render();}break;}
    case 'fac-rubble': facilityStockModal(id,'rubble');break;
    case 'fleet-plan': fleetPlanModal(b.dataset.v==='world'?{world:id}:b.dataset.v==='city'?{city:command.city}: {},b.dataset.v==='city'?command.vids:[]);break;
    case 'world-map': {const e=E.worldOperations().active.find(x=>x.id===id);if(!e)break;filters.mapF='market';filters.livingRegion=e.region;filters.livingProduct=e.key;mapSel={k:'market-region',id:E.SK_KRAJE.indexOf(e.region)};command.on=false;const c=E.CITY[e.region];openMapAt([c.lon,c.lat],3.7);break;}
    case 'living-map': {filters.mapF='market';mapSel=null;command.on=false;const c=E.CITY.BB;openMapAt([c.lon,c.lat],3);break;}
    case 'living-open': filters.livingRegion=b.dataset.v;mapSel=null;location.hash='trh';break;
    case 'living-region': filters.livingRegion=b.dataset.v;render();break;
    case 'living-product': filters.livingProduct=b.dataset.v;render();break;
    case 'fac-sell': facilityStockModal(id,b.dataset.v);break;
    case 'p-own': phaseModal(+b.dataset.p, +b.dataset.i); break;
    case 'p-remove-resource': {
      const p=E.P_(+b.dataset.p),ph=p?.phases[+b.dataset.i];if(!ph)break;
      const asset=ph.k==='dig'?E.MA(id):E.V(id);if(!asset)break;
      const when=E.projectReleaseWhen(p,ph,id),name=asset.plate||E.assetName(asset);
      confirmModal('Odobrať zo stavby: '+name+'?',when==='arrival'?'Technika dokončí rozbehnutý presun a potom sa uvoľní spolu s obsluhou.':when==='cycle'?'Sklápač dokončí nakládku, vykládku a návrat na stavbu. Nový cyklus už nezačne.':'Technika aj obsluha sa uvoľnia ihneď. Doterajší postup a náklady zostanú zachované.','Odobrať',()=>E.releaseProjectResource(p.id,ph.i,id));break;
    }
    case 'p-keep-resource': {const err=E.retainProjectResource(+b.dataset.p,+b.dataset.i,id);if(err)toast(err,'warn');saveGame();render();break;}

    case 'p-cancel': { const pr = E.P_(id); confirmModal(pr.src === 'own' ? 'Zastaviť vlastnú stavbu?' : 'Odstúpiť od projektu?', (pr.src === 'own' ? 'Pozemok ani vynaložené náklady sa nevrátia.' : `Zaplatíte zmluvnú pokutu ${eur(pr.price * 0.2)} a klesne spoľahlivosť firmy.`) + ' Uhradia sa aj už vykonané subdodávky.', pr.src === 'own' ? 'Zastaviť' : 'Odstúpiť', () => E.cancelProject(id)); break; }
    case 'p-own-start': { const k = b.dataset.v, city = filters.ownCity || S().company.hq; confirmModal(`Začať: ${D.PROJECTS[k].n}?`, `Kúpite pozemok v meste ${cn(city)} za ${eur(E.landPrice(k, city))}. Fázy potom zadáte vlastnou technikou alebo subdodávkami v karte Rozbehnuté.`, 'Kúpiť pozemok', () => { const r = E.startOwn(k, city); if (!r) tabs.projekty = 'aktivne'; return r; }); break; }
    case 'projfocus': { const pr = E.P_(id); mapSel = { k: 'site', id }; openMapAt([E.CITY[pr.city].lon,E.CITY[pr.city].lat],4); break; }
    case 'projdet': tabs.projekty = 'aktivne'; location.hash = 'projekty'; break;
    case 'development-grant': { const g = E.developmentGrantInfo(); if(g.claimed)break; confirmModal('Čerpať štátny príspevok?', `Na podnikateľský účet dostanete <b>${eur(g.amount)}</b> za herný rok ${g.year}. Bez úrokov, splátok a zvýšenia dlhu. Ďalší príspevok bude dostupný od 1. 1. ${g.nextYear}.`, 'Čerpať príspevok', () => E.claimDevelopmentGrant(g.year)); break; }
    case 'loan-take': { const l = filters.loan; confirmModal('Požiadať o úver?', `Úver ${eur(l.amount)} na ${l.months} mesiacov, mesačná splátka ${eur2(E.annuity(l.amount, E.loanRate(l.months), l.months))}.`, 'Požiadať', () => E.takeLoan(l.amount, l.months)); break; }
    case 'lease-payoff': {
      const q=E.leasePayoffQuote(id);if(q.error){toast(q.error,'bad');break;}
      confirmModal('Predčasne splatiť leasing?',`<b>${esc(q.name)} · ${esc(q.ref)}</b> · zmluva #${id}<br><br>Zostáva ${q.left} splátok po ${eur2(q.monthly)}.<br>Jednorazová úhrada: <b>${eur2(q.amount)}</b><br>Zostatok účtu po úhrade: <b class="${q.affordable?'':'bad'}">${eur2(q.after)}</b><br>Mesačné splátky sa znížia o ${eur2(q.monthly)}.<br><br>Úhrada zodpovedá zvyšným zmluvným splátkam; bez ďalšieho poplatku. Technika zostane vo firme.${q.affordable?'':'<br><b class="bad">Nedostatok peňazí na úhradu.</b>'}`,'Splatiť '+eur2(q.amount),()=>E.settleLease(id,q.amount));
      break;
    }
    case 'loan-repay': confirmModal('Splatiť úver predčasne?', 'Zaplatíte zvyšnú istinu a poplatok 1 %.', 'Splatiť', () => E.repayLoan(id)); break;
    case 'upd-file': ND.update.openFile().then(r => { if (r && r.error) toast(r.error, 'bad'); }); break;
    case 'upd-news': whatsNew(null); break;
    case 'fs': setUserMenu(false); toggleFs(); break;
    case 'quit': saveGame(); if (window.dsk) window.dsk.quit(); else if (window.DSKAndroid) window.DSKAndroid.quit(); else window.close(); break;
    case 'wipe': if(isSandbox())break; confirmModal('Zrušiť firmu?', 'Celý postup firmy sa natrvalo vymaže z tohto zariadenia. Odporúčame najprv stiahnuť zálohu.', 'Zrušiť firmu', () => { stopLoop(); LS.del(K_SAVE(USER.id)); LS.del(K_TEST(USER.id)); LS.del(K_TEST_ACTIVE(USER.id)); E.S = null; setTimeout(() => renderOnboard(), 0); return ''; }); break;
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Tab') {
    const scope = MOD ? $('#dlg') : $('#app')?.classList.contains('nav-open') ? $('#side') : null;
    if (scope) {
      const items = [...scope.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')].filter(el => el.getClientRects().length);
      const first = items[0], last = items[items.length - 1];
      if (first && ((e.shiftKey && (document.activeElement === first || !items.includes(document.activeElement))) || (!e.shiftKey && document.activeElement === last))) {
        e.preventDefault(); (e.shiftKey ? last : first).focus(); return;
      }
    }
  }
  if (e.key === 'Escape') {
    if (MOD) { if (!MOD.noClose) closeModal(); return; }
    if ($('#app')?.classList.contains('nav-open')) { setNavOpen(false, true); return; }
    if (userMenu) { setUserMenu(false); $('#user-menu')?.focus(); return; }
  }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr.click[tabindex]')) { e.preventDefault(); e.target.click(); return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('dealer')) { e.preventDefault(); e.target.click(); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (MOD && t.closest('#modal')) { if (MOD.change) MOD.change(t); return; }
  if(t.id==='rd-select'||t.id==='rd-filter'){
    tabs.projectPart='all';if(t.id==='rd-select')filters.projId=+t.value;else filters.projFilter=t.value;
    render();return;
  }
  if(t.dataset.voFilter){filters.vo[t.dataset.voFilter]=t.type==='checkbox'?t.checked:t.value;filters.vo.page=0;render();return;}
  if(t.dataset.tabPicker&&Object.hasOwn(tabs,t.dataset.tabPicker)){switchSection(t.dataset.tabPicker,t.value);render();return;}
  if(t.id==='map-market-product'){filters.livingProduct=t.value;mapSel=null;render();return;}
  if(t.id==='living-product'){filters.livingProduct=t.value;render();return;}
  if(t.id==='rail-section-picker'){railTab=t.value;render();return;}
  if(t.id==='campus-city'){filters.campusCity=t.value;yardMode={city:null,tile:0,type:'park',from:null};render();return;}
  if(t.id==='cal-date'){const n=calParse(t.value+'T00:00');if(Number.isFinite(n)){filters.calDay=calDay(n);render();}}
  if(t.id==='cal-resource-filter'){filters.calResource=t.value;render();}
  if(t.id==='cal-status-filter'){filters.calStatus=t.value;render();}
  if(t.id==='fgroup'){filters.cargoGroup=t.value;filters.cargoPage=0;render();return;}
  if(t.id==='fcargodir'){filters.cargoDir=t.value;filters.cargoPage=0;render();return;}
  if(t.id==='fcargoready'){filters.cargoReady=t.checked;filters.cargoPage=0;render();return;}
  if (t.id === 'feq') { filters.eq = t.value; filters.cargoPage=0;render(); }
  if (t.id === 'fkraj') { filters.kraj = t.value; filters.cargoPage=0;render(); }
  if (t.id === 'fsort') { filters.sort = t.value; filters.cargoPage=0;render(); }
  if(['eco-kind','eco-state'].includes(t.id)){filters[t.id==='eco-kind'?'ecoKind':'ecoState']=t.value;render();return;}
  const shopSelects={'shop-brand':'shopBrand','shop-detail-cat':'shopDetailCat','shop-bus-type':'shopBusType','shop-order':'shopOrder','used-brand':'usedBrand','used-region':'usedRegion','used-order':'usedOrder','used-bus-type':'usedBusType'};
  if(Object.hasOwn(shopSelects,t.id)){filters[shopSelects[t.id]]=t.value;filters[t.id.startsWith('used-')?'usedPage':'shopDetailPage']=0;render();return;}
  if(['dealer-cat','dealer-region','dealer-sort'].includes(t.id)){filters[{'dealer-cat':'dealerCat','dealer-region':'dealerRegion','dealer-sort':'dealerSort'}[t.id]]=t.value;render();return;}
  if (t.id === 'fled') { filters.ledger = t.value; render(); }
  if(t.id==='bus-status'){filters.busStatus=t.value;render();return;}
  if(t.id==='bus-kind'){filters[tabs.autobusy==='tenders'?'busTenderKind':'busKind']=t.value;render();return;}
  if(t.id.startsWith('net-')&&command.mode==='network'){
    const n=command.net,key=t.id.slice(4);
    if(key==='source'){n.sid=+t.value||null;n.dest=n.kind=n.key=n.phase=null;n.vids=[];const f=E.materialSite(n.sid),c=f&&E.CITY[f.node];if(c)mapView?.focus([c.lon,c.lat],3.2);}
    else if(key==='dest'){if(!t.value){n.dest=n.kind=n.key=n.phase=null;n.vids=[];}else{const [k,v]=t.value.split(':');industrialPick(k,+v);return;}}
    else if(key==='product'){const [k,ph]=t.value.split(':');n.key=k;n.phase=ph===''?null:+ph;n.vids=[];}
    else if(key==='mode')n.mode=t.value;
    else if(['target','reserve','batch','daily','priority'].includes(key))n[key]=t.value===''?NaN:Number(t.value);
    render();return;
  }
  if(t.id==='command-city'){const v=t.value;t.value='';if(v){commandPickCity(v);const c=E.CITY[v];if(c)mapView?.focus([c.lon,c.lat],3.2);}return;}
  if (t.id === 'map-city') {filters.mapCity=t.value;const c=E.CITY[t.value];if(c)mapView?.focus([c.lon,c.lat],3.2);return;}
  if(t.id==='rail-market-city'){railCity=t.value;render();return;}
  if(t.id.startsWith('rail-filter-')){if(t.id==='rail-filter-city')railFilterCity=t.value;if(t.id==='rail-filter-model')railFilterModel=t.value;if(t.id==='rail-filter-status')railFilterStatus=t.value;render();return;}
  if (t.id === 'mapF') { filters.mapF = t.value;mapSel=null; render(); }
  if(t.id==='plant-city'){filters.plantCity=t.value;filters.plantId=null;render();}
  if(t.id==='fac-type'){filters.facType=t.value;render();}if(t.id==='fac-region'){filters.facRegion=t.value;render();}if(t.id==='fac-order'){filters.facOrder=t.value;render();}
  if(t.id==='regional-city'){filters.regionalCity=t.value;render();return;}
  if(t.id==='small-machine-type'){filters.smallClass=t.value;return;}
  if (t.id === 'brc') { filters.brCity = t.value; render(); }
  if (t.id === 'fcc') { filters.cc = t.value; filters.cargoPage=0;render(); }
  if (t.id === 'liv-ini') { S().company.ini = t.value.trim().toUpperCase().slice(0, 3); saveGame(); render(); }
  if(t.id==='dispatch-vehicle'){filters.dispatchVid=+t.value;render();return;}
  if(t.id==='dispatch-days'){filters.dispatchDays=+t.value;render();return;}
  if(t.id==='au-strategy'){E.setAuto({strategy:t.value});saveGame();render();return;}
  if (t.id === 'au-min') { E.setAuto({ minProfit: +t.value }); saveGame(); render(); }
  if (t.id === 'au-empty') { E.setAuto({ maxEmpty: +t.value }); saveGame(); render(); }
  if(t.id==='au-return'||t.id==='au-project'||t.dataset.production){
    const ids=new Set(S().auto?.productionIds||[]);
    if(t.dataset.production){
      const vid=Number(t.dataset.production);
      if(t.checked)ids.add(vid);else ids.delete(vid);
      E.setAuto({productionIds:[...ids]});
    }else E.setAuto(t.id==='au-return'?{backhaul:t.checked}:{projectFirst:t.checked});
    saveGame();render();return;
  }
  if(t.id==='au-factory'||t.id==='au-threshold'||t.dataset.factoryMarket){
    const patch=t.id==='au-factory'?{factorySales:t.checked}:t.id==='au-threshold'?{factoryThreshold:Number(t.value)}:
      {factoryMarkets:E.FACTORY_MARKETS.filter(cc=>cc===t.dataset.factoryMarket?t.checked:(S().auto.factoryMarkets??E.FACTORY_MARKETS).includes(cc))};
    E.setAuto({...patch,factoryStatus:''});saveGame();render();return;
  }
  if (t.id === 'au-intl') { E.setAuto({ intl: t.checked }); saveGame(); render(); }
  if(t.id==='fleet-category'){fleetCategory[tabs.flotila]=t.value;render();return;}
  if (t.id === 'au-maint'||t.id==='garage-auto') { E.setAuto({ maint: t.checked }); if(t.checked&&E.garageInfo().available.length)E.runGarageMaster();saveGame();render();return; }
  if (t.dataset && t.dataset.rent && t.value) { const r = E.rentOut(+t.dataset.rent, +t.value); if (r) toast(r, 'warn'); saveGame(); render(); }
  if (t.dataset && t.dataset.wv) { const r = E.assignWinter(+t.dataset.wv, +t.dataset.i, t.value); if (r) toast(r, 'warn'); saveGame(); render(); }
  if(t.id==='log-type'||t.id==='log-q'||t.id==='log-fit'){if(t.id==='log-type')filters.logType=t.value;if(t.id==='log-q')filters.logQ=t.value;if(t.id==='log-fit')filters.logFit=t.checked;render();return;}
  if (t.dataset.cv) { const c = S().contracts.find(x => x.id === +t.dataset.cv); const err=E.assignContract(c.id, +t.value || null, c.did);if(err)toast(err,'warn'); saveGame(); render();return; }
  if (t.dataset.cd) { const c = S().contracts.find(x => x.id === +t.dataset.cd); const err=E.assignContract(c.id, c.vid, +t.value || null);if(err)toast(err,'warn'); saveGame();render();return; }
  if (t.id === 'owncity') { filters.ownCity = t.value; render(); }
  if (t.id === 'loanA') { filters.loan.amount = Math.max(0, +t.value || 0); render(); }
  if (t.id === 'loanM') { filters.loan.months = +t.value; render(); }
  if (t.id === 'imp') importSave(t.files[0]);
});
document.addEventListener('input', e => { if(['shop-query','used-query'].includes(e.target.id)){const id=e.target.id,isUsed=id==='used-query';filters[isUsed?'usedQuery':'shopQuery']=e.target.value;filters[isUsed?'usedPage':'shopDetailPage']=0;clearTimeout(window.__shopq);window.__shopq=setTimeout(()=>{render();const f=document.getElementById(id);if(f&&document.activeElement===f)f.setSelectionRange(f.value.length,f.value.length);},180);return;} if (/^snd-(master|music|sfx)$/.test(e.target.id) && window.AUDIO) { AUDIO.set({ [e.target.id.slice(4)]: +e.target.value / 100 }); const l = e.target.previousElementSibling && e.target.previousElementSibling.querySelector('.mute'); if (l) l.textContent = e.target.value + ' %'; return; } if (e.target.id === 'help-q') { filters.helpQ = e.target.value; clearTimeout(window.__hq); window.__hq = setTimeout(() => { render(); const f = $('#help-q'); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } }, 250); return; } if (e.target.id === 'fq') { filters.q = e.target.value; filters.cargoPage=0;clearTimeout(window.__fq); window.__fq = setTimeout(() => { render(); const f = $('#fq'); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } }, 250); } });
document.addEventListener('submit', e => {
  if (e.target.id === 'cof') { e.preventDefault(); const n = $('#c-n').value.trim(); if (n.length > 1) { S().company.name = n; saveGame(); render(); toast('Údaje firmy sú uložené.', 'ok'); } }
});
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' && !(MOD && MOD.noClose)) closeModal(); });
window.addEventListener('hashchange', () => { if (S()) route(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && !USER?.cloud) saveGame(); });
window.addEventListener('online', () => Sync.check());
window.addEventListener('pagehide', () => { if (!USER?.cloud) saveGame(); });
let ptr = false;
document.addEventListener('pointerdown', () => { ptr = true; });
document.addEventListener('pointerup', () => setTimeout(() => { ptr = false; }, 120));
document.addEventListener('pointercancel', () => { ptr = false; });

const simulationErrors = new WeakMap();
async function showVersions(){
  const owner=USER;
  if(!owner?.cloud || isSandbox())return;
  const path='/rest/v1/eis_history?user_id=eq.'+owner.id.slice(2);
  async function read(query){
    await Cloud.token();
    if(USER!==owner || isSandbox() || owner.id!=='c_'+Cloud.ses?.uid)throw Error();
    const rows=await Cloud.req(path+query);
    if(USER!==owner || isSandbox())throw Error();
    return rows;
  }
  try{
    const rows=await read('&select=rev,saved_at&order=rev.desc&limit=10');
    openModal({title:'Staršie verzie kariéry',body:()=>rows.length?rows.map(r=>`<p><button class="btn" data-a="version-download" data-id="${Number(r.rev)}">Stiahnuť č. ${Number(r.rev)}</button> · ${new Date(r.saved_at).toLocaleString('sk-SK')}</p>`).join(''):'Prvá záloha vznikne pri ďalšom online uložení.',
      async act(a,b){
        if(a!=='version-download')return;
        try{
          const [row]=await read('&select=data&rev=eq.'+Number(b.dataset.id));
          if(row?.data?.user!==owner.id||row.data.sandbox)throw Error();
          await exportSave(row.data);
        }catch{toast('Verzia už nie je dostupná. Obnovte zoznam.','warn');}
      }});
  }catch{toast('Históriu nemožno načítať. Skontrolujte pripojenie.','warn');}
}
async function exportSave(state=S()) {
  try {
    const diagnostic = simulationErrors.get(state)||state.simulationError;
    const data = JSON.stringify({ app: 'dispecer-sk', v: 2, exported: Date.now(), state,
      ...(diagnostic ? { diagnostics: { simulation: diagnostic } } : {}) });
    const name = 'Dispecer-SK-'+(isSandbox()?'TEST-':'')+'zaloha-' + E.fmtDate(state.t).replace(/\. /g, '-').replace('.', '') + '.json';
    if (ND?.kind === 'android') {
      if (!ND.exportSave) {
        toast('Na export zálohy potrebujete novšiu Android aplikáciu (APK).', 'warn');
        return;
      }
      const result = await ND.exportSave(name, data);
      if (result?.saved) toast('Záloha bola uložená do vybraného priečinka.', 'ok');
      else if (result?.cancelled) toast('Ukladanie zálohy bolo zrušené.', 'warn');
      else toast(result?.error || 'Zálohu sa nepodarilo uložiť.', 'bad');
      return;
    }
    const blob = new Blob([data], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Sťahovanie zálohy bolo spustené.', 'ok');
  } catch (e) {
    console.error('Export zálohy', e);
    toast('Zálohu sa nepodarilo uložiť.', 'bad');
  }
}
function importSave(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const d = JSON.parse(r.result);
      if (d.app !== 'dispecer-sk' || !d.state || d.state.v !== 2) throw new Error('bad');
      if((d.state.sandbox===true)!==isSandbox()){toast('Zálohu obnovte v zodpovedajúcom režime (TEST alebo kariéra).','warn');return;}
      confirmModal('Obnoviť zo zálohy?', `Súčasný postup sa nahradí zálohou firmy ${esc(d.state.company.name)} (${E.fmtT(d.state.t)}).`, 'Obnoviť', () => { d.state.user = USER.id; d.state.last = Date.now(); E.S = E.migrate(d.state); saveGame(); startApp(); return ''; });
    } catch (e) { toast('Súbor nie je platná záloha hry.', 'bad'); }
  };
  r.readAsText(file);
}

/* ---------- slučka simulácie ---------- */
// Krátke dávky ponechávajú WebView čas na dotyky, vykreslenie a uloženie.
function createSimulationClock(now, step){
  let last=now(), debt=0, rate=null;
  return {
    reset(){last=now();debt=0;rate=null;},
    advance(speed,paused=false){
      const t=now(),elapsed=Math.max(0,Math.min(t-last,2000));last=t;
      if(paused||!speed){debt=0;rate=null;return 0;}
      if(rate!==null&&rate!==speed)debt=0;
      rate=speed;
      // Krátke zaseknutia si dobehneme, dlhé uspatie nevytvorí nekonečný rad.
      debt=Math.min(speed*3,debt+elapsed*speed/1000);
      let n=0;
      while(debt+1e-9>=1&&n<24&&(n===0||now()-t<18)){
        step();debt=Math.max(0,debt-1);n++;
      }
      return n;
    }
  };
}
let timer=null,simClock=null,lastR=0,lastSave=0,lastMap=0,lastHeader=0;
function startLoop() {
  stopLoop();
  simClock=createSimulationClock(()=>performance.now(),()=>E.step());
  timer = setInterval(() => {
    const s=S();if(!s)return;
    const now=performance.now();
    try {simClock.advance(E.normalizeSpeed(s),!!MOD?.pause);}
    catch(err){
      // Neopakovať chybnú minútu nekontrolovane; hráč vidí, že nejde o zamrznutie.
      console.error('Chyba simulácie',err);s.speed=0;simClock.reset();
      const previous=simulationErrors.get(s)||s.simulationError;
      const message=String(err?.message||err).slice(0,1000);
      const diagnostic={version:VER,t:s.t,stage:E.simulationStage||'Neznáma časť',message,stack:String(err?.stack||'').slice(0,5000),recorded:Date.now(),platform:ND?.kind||'web',sandbox:isSandbox()};
      simulationErrors.set(s,diagnostic);s.simulationError=diagnostic;try{saveGame();}catch(saveErr){console.warn('Diagnostiku sa nepodarilo uložiť',saveErr);}
      if(!previous||previous.message!==message||Date.now()-previous.recorded>10000) toast('Simulácia pozastavená: '+diagnostic.stage+' – '+message.slice(0,120)+'. Podrobnosti v Nastaveniach.','bad');
    }
    if(now-lastHeader>=200){lastHeader=now;header(false);}
    if (mapView && $('#mapHost') && now - lastMap > 250) { lastMap = now; mapView.update(mapData()); }
    const ae = document.activeElement, typing = ae && (ae.tagName === 'SELECT' || ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') && !ae.closest('#modal');
    if (now - lastR > 1000 && !ptr && !MOD && !typing) { lastR = now; render(); checkEvents(); }
    if (now - lastSave > 5000) { lastSave = now; checkAch(); saveGame(); if (s.money < 0 && (s._negDay || -1) !== Math.floor(s.t / 1440)) { s._negDay = Math.floor(s.t / 1440); sysNotify('bad', `Záporný zostatok na účte: ${Math.round(s.money).toLocaleString('sk-SK')} €.`); } }
  }, 40);
}
function stopLoop() { if (timer!==null) clearInterval(timer); timer=null;simClock=null; }
let quiet = false, lastSimulationToast=0;
function simulationFeedback(type,msg){
  if(quiet)return;
  for(const action of [()=>{if(['ok','warn','bad'].includes(type)){
    const fast=S()?.speed>=20&&compactNav.matches,now=Date.now();
    if(!fast||now-lastSimulationToast>=3500){lastSimulationToast=now;toast(msg,type);}
  }},()=>sysNotify(type,msg),()=>soundFor(type,msg)]){
    try{action();}catch(err){console.warn('Chyba prezentácie udalosti',err);}
  }
}
E.on(simulationFeedback);
/* ---------- systémové upozornenia ---------- */
const NOTIFY_CATS = { arrive: ['Doručenia a voľné vozidlá', /doručené v meste|dorazil vlakom/], events: ['Udalosti a rozhodnutia', /Nová udalosť|Povýšenie|závierka/], problems: ['Problémy (nehody, poruchy, úrazy, zákazy, výpovede)', /nehoda|porucha|Porucha|úraz|zákaz činnosti|výpoveď|nevymožiteľná|odpísaná|nenastúpili/], money: ['Peniaze (faktúry po splatnosti, záporný zostatok)', /po splatnosti|Záporný zostatok/] };
function notifyCfg() { const s = S(); s.settings.notify = s.settings.notify || { on: false, arrive: true, events: true, problems: true, money: true }; return s.settings.notify; }
const canNotify = () => (ND && ND.kind === 'android' && window.DSKAndroid && DSKAndroid.notify) || ('Notification' in window);
function notifyPermitted() { if (window.DSKAndroid && DSKAndroid.notifyAllowed) return DSKAndroid.notifyAllowed(); return 'Notification' in window && Notification.permission === 'granted'; }
async function notifyRequest() {
  if (window.DSKAndroid && DSKAndroid.requestNotify) { DSKAndroid.requestNotify(); return true; }
  if ('Notification' in window) { try { return (await Notification.requestPermission()) === 'granted'; } catch (e) { return false; } }
  return false;
}
let lastNote = 0;
function sysNotify(type, msg) {
  const s = S(); if (!s || !USER || isSandbox()) return;
  const c = notifyCfg(); if (!c.on) return;
  if (!document.hidden && document.hasFocus()) return;
  const cat = Object.keys(NOTIFY_CATS).find(k => c[k] && NOTIFY_CATS[k][1].test(msg)); if (!cat) return;
  const now = Date.now(); if (now - lastNote < 4000) return; lastNote = now;
  const title = GAME_NAME+' – '+s.company.name;
  try {
    if (window.DSKAndroid && DSKAndroid.notify) DSKAndroid.notify(title, msg);
    else if ('Notification' in window && Notification.permission === 'granted') { const n = new Notification(title, { body: msg, tag: 'dsk-' + cat, silent: type === 'info' }); n.onclick = () => { window.focus(); n.close(); }; }
  } catch (e) {}
}

/* ---------- štart ---------- */
(async function boot() {
  showLoader('Spúšťam…');
  await runStages([
    ['Načítavam písma a grafiku…', () => (document.fonts && document.fonts.ready ? Promise.race([document.fonts.ready, wait(1500)]) : null), 400],
    ['Pripravujem 3D modely techniky…', () => window.M3D ? window.M3D.load() : null, 400],
    ['Načítavam mapu Európy…', () => { const tmp = document.createElement('div'); window.MapView(tmp, {}).destroy(); }, 500],
    ['Pripravujem cestnú sieť…', () => { ['KE', 'PO', 'BB', 'ZA', 'NR'].forEach(c => E.route('BA', c)); }, 450],
    ['Načítavam katalóg vozidiel a predajcov…', null, 400],
    ['Pripájam burzu zákaziek…', null, 350]
  ], 0, 100);
  const act = $('#ld-act');
  if (!IS_APP) {
    act.hidden = false;
    $('#ld-st').textContent = 'Pripravené';
    act.innerHTML = `<button class="btn pri ld-go" type="button" id="ld-full">Spustiť na celú obrazovku</button><button class="btn ghost ld-win" type="button" id="ld-win">Pokračovať v okne</button>`;
    await new Promise(res => {
      const go = async fs => { document.removeEventListener('keydown', key); if (fs) await enterFs(); res(); };
      const key = e => { if (e.key === 'Enter') go(true); };
      $('#ld-full').addEventListener('click', () => go(true)); $('#ld-win').addEventListener('click', () => go(false));
      document.addEventListener('keydown', key);
      $('#ld-full').focus();
    });
  } else await wait(200);
  const sid = sessionGet(), accs = LS.get(K_ACC, []);
  const acc = sid && accs.find(a => a.id === sid);
  if (acc && acc.cloud) { if (CLOUD_ON && Cloud.restore(acc.id)) cloudEnter(acc); else { renderAuth(); hideLoader(); } }
  else if (acc) login(acc, false); else { renderAuth(); hideLoader(); }
})();
})();
