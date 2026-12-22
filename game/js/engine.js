/* Dispečer SK – simulačné jadro: čas, trasy, prepravy, stavby, financie. */
(function () {
'use strict';
const G = window.GEO, D = window.DATA;
const rnd = Math.random;
const pick = a => a[Math.floor(rnd() * a.length)];
const rint = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const round = (x, s = 1) => Math.round(x / s) * s;

/* ---------- čas ---------- */
const START = Date.UTC(2027, 0, 4, 6, 0); // pondelok 4. 1. 2027 06:00
const DAYS = ['Ne', 'Po', 'Ut', 'St', 'Št', 'Pi', 'So'];
const date = t => new Date(START + t * 60000);
const pad = n => String(n).padStart(2, '0');
function fmtT(t, withDay = true) {
  const d = date(t);
  return (withDay ? DAYS[d.getUTCDay()] + ' ' : '') + d.getUTCDate() + '. ' + (d.getUTCMonth() + 1) + '. ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
}
const fmtDate = t => { const d = date(t); return d.getUTCDate() + '. ' + (d.getUTCMonth() + 1) + '. ' + d.getUTCFullYear(); };
const minOfDay = t => { const d = date(t); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const weekday = t => date(t).getUTCDay();
const isWorkday = t => { const w = weekday(t); return w >= 1 && w <= 5; };

/* ---------- geografia a trasy ---------- */
const SK_KRAJE = ['BA', 'TT', 'NR', 'TN', 'ZA', 'BB', 'PO', 'KE'];
const CITY = {}; G.cities.forEach(c => { CITY[c[0]] = { id: c[0], n: c[1], lon: c[2], lat: c[3], kraj: c[4], pop: c[5] }; });
const CITY_IDS = G.cities.map(c => c[0]);
// Modelled local delivery points, not additional selectable cities or real addresses.
for(const id of CITY_IDS){const c=CITY[id];CITY['region-'+id]={...c,id:'region-'+id,n:c.n+' – okolie',base:id,local:16,lon:c.lon+.025,lat:c.lat+.018};}
const SK_CITIES = G.cities.filter(c => SK_KRAJE.includes(c[4])), FOREIGN_CITIES = G.cities.filter(c => !SK_KRAJE.includes(c[4]));
for (const f of D.MATERIAL_SITES) {
  const c=CITY[f.city];
  if(c) CITY[f.node]={...c,id:f.node,n:f.name,base:f.city,local:f.local};
}
// Virtuálne logistické uzly – modelové miestne príjazdy, nie skutočné adresy firiem.
for(const h of D.LOGISTICS_HUBS){
  const put=(key,city,name,local,offset)=>{
    const c=CITY[city];if(c)CITY['lg-'+h.id+'-'+key]={...c,id:'lg-'+h.id+'-'+key,n:name,base:city,local,lon:c.lon+offset,lat:c.lat+offset*.55};
  };
  put('hub',h.city,h.name+' – '+(h.kind==='auto'?'logistický sklad':'centrálny sklad')+' ('+CITY[h.city].n+')',2.2,.018);
  put('works',h.city,h.name+' – výrobná hala ('+CITY[h.city].n+')',1.8,-.012);
  for(const city of h.near)if(CITY[city])put(city,city,(h.kind==='retail'||h.kind==='parcel'?h.name+' – predajňa/depo':h.kind==='bulk'?'Odberateľ materiálu':h.name+' – externý partner')+' ('+CITY[city].n+')',2.5,.021);
}
const POP_TOTAL = SK_CITIES.reduce((s, c) => s + c[5], 0);
function wCity() { let r = rnd() * POP_TOTAL; for (const c of SK_CITIES) { r -= c[5]; if (r <= 0) return c[0]; } return 'BA'; }
const cn = id => (CITY[id] ? CITY[id].n : id);
function hv(a, b) {
  const r = Math.PI / 180, dLa = (b[1] - a[1]) * r, dLo = (b[0] - a[0]) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLo / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
let ADJ = [], ROAD_EDGES = [], roadOwner = null, roadCount = -1;
const RCACHE = {}, SPT = {};let cachedRoutes=0;
function cacheRoute(key,value){
  if(!Object.hasOwn(RCACHE,key)){
    if(cachedRoutes>=4096){delete RCACHE[Object.keys(RCACHE)[0]];cachedRoutes--;}
    cachedRoutes++;
  }
  return RCACHE[key]=value;
}
function infrastructureList(){return S?.infrastructure||[];}
function syncRoadNetwork(){
  const roads=infrastructureList();
  if(roadOwner===S&&roadCount===roads.length)return;
  roadOwner=S;roadCount=roads.length;
  ROAD_EDGES=G.graph.e.map(e=>e.slice());
  const upgraded=new Map();
  for(const item of roads){
    if(item.edge!=null&&ROAD_EDGES[item.edge]){
      upgraded.set(item.edge,Math.max(upgraded.get(item.edge)||1,item.boost||1));
    }else if(item.newEdge&&G.graph.n[item.newEdge[0]]&&G.graph.n[item.newEdge[1]]){
      const idx=ROAD_EDGES.length;ROAD_EDGES.push(item.newEdge);upgraded.set(idx,item.boost||1);
    }
  }
  ADJ=G.graph.n.map(()=>[]);
  ROAD_EDGES.forEach((e,i)=>{const weight=e[7]?.mode==='ferry'?Math.max(e[2],e[7].minutes*1.1):e[2]/(upgraded.get(i)||1);ADJ[e[0]].push([e[1],weight,i]);ADJ[e[1]].push([e[0],weight,i]);});
  for(const k in RCACHE)delete RCACHE[k];cachedRoutes=0;for(const k in SPT)delete SPT[k];
}

function spt(s) { // najkratšie cesty z jedného uzla (Dijkstra s haldou), výsledok sa pamätá
  if (SPT[s]) return SPT[s];
  const n = ADJ.length, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), pe = new Int32Array(n).fill(-1);
  const h = [[0, s]]; dist[s] = 0;
  const push = x => { h.push(x); let i = h.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } };
  const pop = () => { const top = h[0], last = h.pop(); if (h.length) { h[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) break; [h[m], h[i]] = [h[i], h[m]]; i = m; } } return top; };
  while (h.length) {
    const [d, u] = pop(); if (d > dist[u]) continue;
    for (const [v, w, ei] of ADJ[u]) if (d + w < dist[v]) { dist[v] = d + w; prev[v] = u; pe[v] = ei; push([dist[v], v]); }
  }
  return (SPT[s] = { dist, prev, pe });
}
const isForeign = id => !!(CITY[id] && !SK_KRAJE.includes(CITY[id].kraj));
function route(a, b) {
  syncRoadNetwork();
  const key = a + '>' + b;
  if (RCACHE[key]) return RCACHE[key];
  if (a === b) { const p = [CITY[a].lon, CITY[a].lat]; return cacheRoute(key,{ pts: [p, p], cum: [0, 0], len: 0, byCls: [0, 0, 0], byC: {} }); }
  const aa=CITY[a], bb=CITY[b];
  if(aa.base || bb.base) {
    const core=route(aa.base||a,bb.base||b), start=aa.local||0,end=bb.local||0;
    const pts=core.pts.slice(),cum=core.cum.map(x=>x+start);
    if(start){pts.unshift([aa.lon,aa.lat]);cum.unshift(0);}
    if(end){pts.push([bb.lon,bb.lat]);cum.push(core.len+start+end);}
    const byCls=core.byCls.slice();byCls[2]+=start+end;
    const byC={...core.byC};
    for(const [node,extra] of [[aa,start],[bb,end]])if(extra){const cc=SK_KRAJE.includes(node.kraj)?'SK':node.kraj;byC[cc]=(byC[cc]||[0,0,0]).slice();byC[cc][2]+=extra;}
    const len=core.len+start+end;
    const ferries=(core.ferries||[]).map(f=>({...f,start:f.start+start,end:f.end+start}));
    return cacheRoute(key,{pts,cum,len,byCls,byC,ferries,boost:core.boost||1});
  }
  const s = G.cityNode[a], t = G.cityNode[b];
  const { dist, prev, pe } = spt(s);
  if (!isFinite(dist[t])) { // núdzovo priamka
    const A = [CITY[a].lon, CITY[a].lat], B = [CITY[b].lon, CITY[b].lat], L = hv(A, B) * 1.3;
    return cacheRoute(key,{ pts: [A, B], cum: [0, L], len: L, byCls: [0, L, 0], byC: {} });
  }
  const chain = [];
  for (let v = t; v !== s; v = prev[v]) chain.push([prev[v], v, pe[v]]);
  chain.reverse();
  const pts = [], cum = [], byCls = [0, 0, 0], byC = {}, ferries=[];
  let acc = 0;
  for (const [u, v, ei] of chain) {
    const e = ROAD_EDGES[ei], c = e[6] || 'SK';
    const sea=e[7]?.mode==='ferry',start=acc;
    if(!sea){
      if (c === 'SK') byCls[e[3]] += e[2];
      (byC[c] = byC[c] || [0, 0, 0])[e[3]] += e[2];
    }
    let seg = e[5];
    if (e[0] !== u) seg = seg.slice().reverse();
    let geo = 0; for (let i = 1; i < seg.length; i++) geo += hv(seg[i - 1], seg[i]);
    const k = geo > 0 ? e[2] / geo : 1;
    for (let i = 0; i < seg.length; i++) {
      if (i === 0 && pts.length) continue;
      if (i > 0) acc += hv(seg[i - 1], seg[i]) * k;
      pts.push(seg[i]); cum.push(acc);
    }
    if(sea)ferries.push({start,end:acc,minutes:e[7].minutes,fee:e[7].fee,name:e[7].name});
  }
  return cacheRoute(key,{ pts, cum, len: acc, byCls, byC, ferries, boost: acc>0?Math.max(1,Math.min(1.2,acc/Math.max(.001,dist[t]))):1, improved:chain.filter(x=>x[2]>=G.graph.e.length||ADJ[x[0]].some(a=>a[2]===x[2]&&a[1]<ROAD_EDGES[x[2]][2]-.001)).map(x=>x[2]) });
}
const km = (a, b) => route(a, b).len;
// Route distance includes water for map position; odometers, diesel and driving time do not.
function ferryPart(r,done=0){
  let km=0,minutes=0;
  for(const f of r?.ferries||[]){
    const left=Math.max(0,f.end-Math.max(done,f.start));
    km+=left;minutes+=f.minutes*left/Math.max(.0001,f.end-f.start);
  }
  return {km,minutes};
}
function roadKm(r,done=0){return Math.max(0,(r?.len||0)-done-ferryPart(r,done).km);}
function ferryFare(v,f){
  const cat=typeof v==='string'?v:v?.cat;
  return Math.round(f.fee*(cat==='car'?.45:cat==='van'?.60:cat==='c75'?.75:cat==='c12'?.9:cat==='lowbed'?1.25:1));
}
function ferryCost(v,r){return (r?.ferries||[]).reduce((sum,f)=>sum+ferryFare(v,f),0);}
function travelTime(r,spd,done=0){
  return roadKm(r,done)/(Math.max(1,spd)*(r?.boost||1))*60+ferryPart(r,done).minutes;
}
function currentFerry(step){return (step.r?.ferries||[]).find(f=>step.done>=f.start-1e-6&&step.done<f.end-1e-6);}

function along(r, d) {
  const { pts, cum } = r;
  if (d <= 0) return pts[0];
  if (d >= r.len) return pts[pts.length - 1];
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
  const f = (d - cum[lo]) / ((cum[hi] - cum[lo]) || 1);
  return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * f, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * f];
}

/* ---------- stav ---------- */
let S = null;
const listeners = [];
const on = fn => listeners.push(fn);
function emit(type, msg, extra) { (S.log = S.log || []).unshift({ t: S.t, type, msg }); if (S.log.length > 200) S.log.length = 200; listeners.forEach(f => f(type, msg, extra)); }
const nid = () => S.nid++;

/* ---------- rýchlosť simulácie ---------- */
const simulationSpeeds = st => st?.sandbox===true ? [0,1,5,20,60,100] : [0,1,5,20,60];
function normalizeSpeed(st){
  const n=Number(st?.speed);
  return simulationSpeeds(st).includes(n)?n:n===100?60:0;
}
function setSimulationSpeed(value){
  const n=Number(value);
  if(!S||!simulationSpeeds(S).includes(n))return false;
  S.speed=n;return true;
}
function starterCapital(pack, difficulty) {
  const deposit = Math.round(pack.money * (DIFF[difficulty] || DIFF.normalna).money);
  const investment = (pack.railway ? D.RAIL_LICENSE+D.RAIL_LOCOS.diesel.price+4*D.RAIL_WAGONS.bulk.price+D.RAIL_HIRE : 0) + (pack.facility ? D.FACILITY_TYPES[pack.facility]?.price : 0) + (pack.bus ? D.BUS_LICENSE+D.BUS_MODELS[pack.bus]?.price+D.BUS_HIRE*pack.busCrew : 0);
  if (!Number.isFinite(deposit) || !Number.isFinite(investment) || deposit < investment) throw new RangeError('Neplatný štartovací kapitál.');
  return { deposit, investment, available: deposit - investment };
}
function newState(user, company, pack, difficulty, career) {
  const funds = starterCapital(pack, difficulty);
  if (pack.facility && (!CITY_IDS.includes(company.hq) || isForeign(company.hq))) throw new RangeError('Výrobný štart vyžaduje slovenské mesto.');
  if(pack.bus && !D.BUS_CITIES.includes(company.hq)) throw new RangeError('Autobusový štart vyžaduje krajské mesto SR.');
  if(pack.railway&&!D.RAIL_START_CITIES.includes(company.hq))throw new RangeError('Železničný štart vyžaduje slovenský železničný terminál.');
  company.sector = D.businessSector(pack.sector);
  if (D.START_PACKS.some(p => p.id===pack.id)) company.startProfile = pack.id;
  S = {
    v: 2, user: user.id, t: 0, speed: 5, nid: 1, rep: 80, diesel: 1.55,
    company, money: 0,
    vehicles: [], trailers: [], machines: [], staff: [], leases: [],
    jobs: [], deliveries: [], sites: [], calendar: [], workshop:{stock:[],orders:[],preferred:{},history:[],clerk:{enabled:true,diagnostics:true,limit:30000,reserve:20000,month:monthKey(0),spent:0,last:null}},
    market: { orders: [], sites: [], cand: [], used: [] },
    ledger: [], acc: {}, hist: [], stats: { done: 0, late: 0, km: 0, siteHours: 0 }, log: [],
    settings: { theme: 'system' }, last: Date.now()
  };
  const startMoney = funds.deposit;
  post('vklad', 'Vklad spoločníka – základné imanie a kapitál', startMoney);
  for (const it of pack.items) {
    const m = D.MI[it[0]];
    addAsset(m, it[1], company.hq, { wear: 6, odo: m.cat === 'machine' ? 120 : 8000 + rint(0, 12000) });
  }
  for (const st of pack.staff) S.staff.push(genPerson(st[0], st[1]));
  // automaticky prideľ vodičov a náves
  autoAssign();
  const tr = S.vehicles.find(v => v.cat === 'tractor'), tl = S.trailers.find(t=>!model(t).drawbar);
  if (tr && tl) { tr.trl = tl.id; tl.on = tr.id; }
  for (let i = 0; i < 6; i++) genSite();
  S.projects = []; S.bank = { loans: [] }; S.market.projects = []; S.market.tenders = [];
  for (let i = 0; i < 4; i++) genClientProject();
  fillPublicMarket();
  S.contracts = []; S.market.contracts = [];
  S.market.rentals = []; S.market.winter = []; S.winter = [];
  S.career = { level: 1, free: career === 'free' };
  S.recv = []; S.fuel = { card: 'none' };
  S.events = []; S.evLog = [];
  S.perf = { v: {}, p: {}, k: {}, r: {} };
  S.diff = DIFF[difficulty] ? difficulty : 'normalna'; S.auto = { on: false, minProfit: 80, maxEmpty: 150, intl: true, off: [], strategy: 'utilization' };
  S.yearStart = { [date(0).getUTCFullYear()]: { done: 0, km: 0, late: 0 } };
  S.company.branches = []; S.insurance = { plan: 'standard', claims: [] }; S.market.rfq = []; S.rfqResults = [];
  genCompetitors(); genRfq(); genRental();
  if ([9, 10, 11, 0].includes(date(0).getUTCMonth())) { genWinterOffer(); genWinterOffer(); }
  S.traffic = []; S.monthly = {}; rollWeather(); genTrafficEvent(); genTrafficEvent();
  S.guideStart = S.vehicles.length + S.machines.length;
  { const k = monthKey(0); S.monthly[k] = { vklad: startMoney }; }
  installLogistics();
  genCandidates(); genUsed();
  livingEconomy();livingWorld();installFreightPack();
  if (pack.facility) {
    const error = buyMaterialFacility(pack.facility, company.hq);
    if (error) throw new Error(error);
    // The starter budget contains a plant but no complete extraction fleet. Paid outside equipment avoids a dead start.
    plantMode(materialsState().owned.at(-1).id,'external');
  }
  if(pack.bus){
    const err=busLicense()||busBuy(pack.bus,company.hq);
    if(err)throw new Error(err);
    for(let i=0;i<pack.busCrew;i++){const e=busHire(company.hq);if(e)throw new Error(e);}
  }
  if(pack.railway){const err=railLicense()||railBuy('loco','diesel',company.hq)||railBuy('wagon','bulk',company.hq,4)||railHire(company.hq);if(err)throw new Error(err);}
  fillMkdContracts();
  eastRefresh();
  S.hist.push({ t: 0, bal: S.money });
  emit('ok', `Firma ${company.name} bola založená so sídlom v meste ${cn(company.hq)}.`);
  return S;
}
function autoAssign() {
  for (const v of S.vehicles) if (!v.drv) {
    const d = S.staff.find(p => p.role === 'driver' && hasLic(p, D.CATS[v.cat].lic) && !S.vehicles.some(x => x.drv === p.id));
    if (d) v.drv = d.id;
  }
  for (const m of S.machines) if (!m.op) {
    const o = S.staff.find(p => machineOperator(p,m) && !S.machines.some(x => x.op === p.id));
    if (o) m.op = o.id;
  }
}
const plateCode = city => D.PLATE[city] || city;
function plate(city) { const L = 'ABCDEFHJKLMNPRSTUVXYZ'; return plateCode(city) + rint(100, 999) + L[rint(0, L.length - 1)] + L[rint(0, L.length - 1)]; }
function addAsset(m, body, city, o = {}) {
  const base = { id: nid(), model: m.id, cat: m.cat, city, status: 'idle', wear: o.wear || 0, odo: o.odo || 0, odoStart: o.odo || 0, bought: S.t, price: o.price != null ? o.price : m.price, year: o.year || 2027 };
  if (m.cat === 'machine') {
    const a = Object.assign(base, { serial: m.brand.slice(0, 3).toUpperCase() + rint(100000, 999999), mth: o.odo || 0, svcAt: (o.odo || 0) - (o.wear || 0) / 100 * D.CATS.machine.svc, op: null, siteId: null });
    ensureComponents(a); S.machines.push(a); return a;
  }
  const cat = D.CATS[m.cat];
  const a = Object.assign(base, { plate: plate(S.company.hq), svcAt: (o.odo || 0) - (o.wear || 0) / 100 * cat.svc, stk: S.t + (o.stk != null ? o.stk : cat.stk * 30 * 1440) });
  if (m.cat === 'trailer') { a.on = null; a.tyres = { type: o.tyreType || (isWinter(S.t) ? 'zimne' : 'letne'), km: o.tyreKm || 0 }; a.cost = {}; ensureComponents(a); S.trailers.push(a); return a; }
  a.body = body || (m.bodies ? Object.keys(m.bodies)[0] : null);
  a.drv = null; a.trl = null; a.soc = m.ev || 0;
  a.fuel = m.ev ? 0 : D.OPS[m.cat].tank * 0.9;
  a.tyres = { type: o.tyreType || (isWinter(S.t) ? 'zimne' : 'letne'), km: o.tyreKm || 0 };
  a.cost = {};
  ensureComponents(a); S.vehicles.push(a); return a;
}
/* ---------- trh s naftou a firemná nádrž ---------- */
const TANK_CAP = [5000, 30000, 60000];
function tank() { S.fuel = S.fuel || {}; S.fuel.tank = S.fuel.tank || { l: 0, cost: 0 }; return S.fuel.tank; }
const tankCap = () => TANK_CAP[cLv('cerpacia')] || 5000;
const wholesale = () => Math.round((S.diesel - 0.05) * 1000) / 1000;
function dieselDaily() {
  const mo = date(S.t).getUTCMonth(), season = [10, 11, 0, 1].includes(mo) ? 0.035 : [5, 6, 7].includes(mo) ? 0.02 : 0;
  let b = S.dieselBase || 1.55;
  b += (rnd() + rnd() + rnd() - 1.5) * 0.018 + (1.55 + season - b) * 0.05;
  b = Math.max(1.3, Math.min(1.95, b)); S.dieselBase = Math.round(b * 1000) / 1000;
  S.diesel = Math.round(b * (S.dieselShock && S.dieselShock.until > S.t ? S.dieselShock.m : 1) * 1000) / 1000;
  (S.dieselHist = S.dieselHist || []).push([S.t, S.diesel]); if (S.dieselHist.length > 120) S.dieselHist.shift();
}
function buyTank(liters) {
  const t = tank(), free = tankCap() - t.l, L = Math.min(Math.round(liters), Math.floor(free));
  if (L < 500) return 'Nádrž je takmer plná (najmenší nákup je 500 l).';
  const price = wholesale(), amt = round(L * price, 0.01);
  if (S.money < amt) return 'Nedostatok peňazí.';
  post('palivo', `Nákup nafty do firemnej nádrže – ${L.toLocaleString('sk-SK')} l × ${price.toFixed(3).replace('.', ',')} €`, -amt);
  t.l += L; t.cost += amt;
  emit('ok', `Do firemnej nádrže v sídle pribudlo ${L.toLocaleString('sk-SK')} l nafty za ${price.toFixed(3).replace('.', ',')} €/l.`);
  return '';
}
function refuelFromTank(v) {
  const t = tank(), m = model(v); if (m.ev || m.lng || t.l < 1) return 0;
  const need = D.OPS[v.cat].tank - v.fuel; if (need < 1) return 0;
  const L = Math.min(need, t.l), avg = t.cost / t.l, amt = L * avg;
  t.l -= L; t.cost = Math.max(0, t.cost - amt); if (t.l < 1) { t.l = 0; t.cost = 0; }
  v.fuel += L; S.fuel.monthL = (S.fuel.monthL || 0) + L;
  logCost(v, 'palivo', 'firemná nádrž v sídle (nafta už zaplatená)', amt, { l: Math.round(L * 10) / 10, price: Math.round(avg * 1000) / 1000 });
  return L;
}
/* ---------- akvizície konkurentov ---------- */
const acqN = c => Math.min(c.fleet, 30);
const acqPrice = c => round(c.rev * 2.5 + acqN(c) * 22000, 1000);
function buyCompany(id) {
  if (!unlocked('akvizicie')) return lockMsg('akvizicie');
  const c = (S.competitors || []).find(x => x.id === id); if (!c) return 'Firma už nie je na trhu.';
  const issue=rivalAcquisitionIssue(c);if(issue)return issue;
  const price = acqPrice(c); if (S.money < price) return `Na kúpu treba ${price.toLocaleString('sk-SK')} €.`;
  post('nakup', `Kúpa firmy ${c.n}`, -price);
  const n = acqN(c), pool = D.MODELS.filter(m => !m.special&&['van', 'c75', 'c12', 'tractor'].includes(m.cat)), trl = D.MODELS.filter(m => m.cat === 'trailer' && !m.drawbar && !m.eq.includes('lowbed'));
  for (let i = 0; i < n; i++) {
    const u=c.living?.units[i],spec=u&&RIVAL_TYPES[u.type],m=spec?D.MI[spec.model]:pick(pool),year=rint(2018,2024),odo=(u?.odo||0)+rint(120,650)*1000;
    const a = addAsset(m, spec?.body||null, u?.city||c.hq, { odo, wear: rint(10, 70), year, price: round(m.price * Math.max(.3, 1 - (2027 - year) * .09), 100), stk: rint(30, 400) * 1440 });
    if (m.cat === 'tractor') { const t = addAsset(spec?.trailer?D.MI[spec.trailer]:pick(trl), null, u?.city||c.hq, { odo: odo * .8, wear: rint(10, 60), year, price: 15000 }); t.on = a.id; a.trl = t.id; }
    const lic = m.cat === 'tractor' ? ['B', 'C1', 'C', 'CE'] : m.cat === 'van' ? ['B'] : ['B', 'C1', 'C'];
    if(!u||u.driver){const p=genPerson('driver',lic);p.hired=S.t;S.staff.push(p);a.drv=p.id;}
  }
  if (c.hq !== S.company.hq && !(S.company.branches || []).some(b => b.city === c.hq)) (S.company.branches = S.company.branches || []).push({ id: nid(), city: c.hq, type: 'pobocka', since: S.t, rent: branchRent('pobocka', c.hq) });
  for(const b of c.living?.bases||[])if(b.readyAt<=S.t&&b.city!==S.company.hq&&!S.company.branches.some(x=>x.city===b.city))S.company.branches.push({id:nid(),city:b.city,type:'pobocka',since:S.t,rent:branchRent('pobocka',b.city)});
  S.competitors = S.competitors.filter(x => x !== c); S.rep = Math.min(100, S.rep + 2);
  (S.acquired = S.acquired || []).push({ n: c.n, t: S.t, price, fleet: n });
  emit('ok', `Kúpili ste firmu ${c.n} za ${price.toLocaleString('sk-SK')} €: ${n} vozidiel s vodičmi a pobočka v meste ${cn(c.hq)}.`);
  return '';
}
/* ---------- kampaň: kapitoly s príbehom, úlohami a odmenami ---------- */
const fleetN = () => S.vehicles.length + S.machines.filter(m=>!m.hire).length+(S.passenger?.fleet.length||0);
const campLvSum = () => Object.keys(CAMPUS).reduce((a, k) => a + cLv(k), 0), campLvMax = () => Object.values(CAMPUS).reduce((a, B) => a + B.lv.length - 1, 0);
const projDone = f => (S.projects || []).some(p => p.status === 'done' && (!f || f(p)));
const CAMPAIGN = [
  { n: 'Prvé kroky', lvl: 1,
    intro: 'Jozef, starý dispečer, ktorý ti prenechal prvé auto: „Na začiatku je každá zákazka dôležitá. Vozidlá nesmú stáť, vodiči musia byť spokojní a faktúry musia chodiť načas. Ukáž, čo vieš."',
    outro: 'Jozef: „Prvé mesiace máš za sebou. Zákazníci si ťa začínajú pamätať – teraz to chce rásť s rozumom."', bonus: 5000,
    m: [
      ['c1a', 'Doruč prvých 5 zásielok', 'Prijmi prepravy na burze a doruč ich včas.', () => [S.stats.done || 0, 5], { money: 1500 }],
      ['c1b', 'Odpracuj hodinovú stavbu', 'Prijmi stavebnú zákazku pre stroj alebo sklápač a dokonči ju.', () => [S.stats.sitesDone || 0, 1], { money: 2000 }],
      ['c1c', 'Maj 3 vozidlá alebo stroje', 'Kúp vozidlo u predajcu, v bazári alebo na leasing.', () => [fleetN(), 3], { money: 2500 }],
      ['c1d', 'Zamestnaj štvrtého človeka', 'V Zamestnancoch → Nábor si vyber vodiča alebo strojníka podľa povahy.', () => [S.staff.length, 4], { money: 1000 }],
      ['c1e', 'Postav prvú budovu v areáli', 'Areál firmy – napríklad asfaltové parkovisko alebo garáž.', () => [campLvSum(), 1], { money: 3000 }]
    ] },
  { n: 'Malá firma', lvl: 2,
    intro: 'Jozef: „Pravidelný príjem je základ. Podpíš rámcovú zmluvu, skús zahraničie a postav poriadnu kanceláriu – zákazníci chcú vidieť, s kým obchodujú."',
    outro: 'Jozef: „Z garáže je firma. Teraz sa začni poobzerať po regiónoch."', bonus: 12000,
    m: [
      ['c2a', 'Podpíš rámcovú zmluvu', 'Zákazky → Rámcové zmluvy.', () => [(S.contracts || []).length, 1], { money: 4000 }],
      ['c2b', 'Prvá medzinárodná preprava', 'Zákazky → MKD. Na zahraničné jazdy treba licenciu Spoločenstva.', () => [S.stats.intl || 0, 1], { money: 3000 }],
      ['c2c', 'Doruč 100 zásielok', 'Udrž vozidlá v pohybe – pomôže aj autodispečer.', () => [S.stats.done || 0, 100], { money: 5000 }],
      ['c2d', 'Kancelárska budova', 'Areál firmy → Administratívna budova.', () => [cLv('admin'), 1], { rep: 3 }],
      ['c2e', 'Odmeň vodiča mesiaca', 'Zamestnanci → Vodič mesiaca.', () => [(S.dotm || []).some(d => d.rewarded) ? 1 : 0, 1], { money: 1500 }]
    ] },
  { n: 'Regionálny dopravca', lvl: 3,
    intro: 'Jozef: „Jedno mesto ti už nestačí. Pobočky, sklad a vlastná dielňa – a hlavne dokonči prvú stavbu od začiatku do konca."',
    outro: 'Jozef: „Si v kraji známe meno. Štát začína dávať väčšie súťaže – priprav sa."', bonus: 30000,
    m: [
      ['c3a', 'Otvor pobočku', 'Pobočky → Otvoriť pobočku v inom meste.', () => [(S.company.branches || []).length, 1], { money: 6000 }],
      ['c3b', 'Dokonči stavebný projekt', 'Stavebné projekty – klient, súťaž alebo vlastná stavba.', () => [projDone() ? 1 : 0, 1], { money: 8000 }],
      ['c3c', 'Sklad a zberná služba', 'Areál firmy → Sklad a logistika.', () => [S.company.wh ? 1 : 0, 1], { money: 6000 }],
      ['c3d', 'Servisná hala', 'Areál firmy → Dielňa na úroveň 2.', () => [cLv('dielna'), 2], { money: 5000 }],
      ['c3e', 'Maj 8 vozidiel a strojov', 'Rozšír vozový park.', () => [fleetN(), 8], { money: 5000 }]
    ] },
  { n: 'Celoslovenská spoločnosť', lvl: 4,
    intro: 'Jozef: „Mosty, obchvaty, zimná údržba. Teraz hráš s veľkými – a tí neodpúšťajú meškanie."',
    outro: 'Jozef: „Celé Slovensko ťa pozná. Ostáva posledný krok – stať sa jednotkou."', bonus: 80000,
    m: [
      ['c4a', 'Vyhraj štátnu súťaž', 'Stavebné projekty → Verejné súťaže.', () => [(S.tenderResults || []).some(r => r.won) ? 1 : 0, 1], { money: 15000 }],
      ['c4b', 'Regionálne centrum', 'Pobočky → rozšír pobočku s dielňou na regionálne centrum.', () => [(S.company.branches || []).some(b => b.type === 'centrum') ? 1 : 0, 1], { money: 12000 }],
      ['c4c', 'Zimná údržba ciest', 'Zákazky → Zimná údržba (sklápač so zimnou výbavou).', () => [Math.min(1, Math.floor(S.stats.winterH || 0)), 1], { money: 8000 }],
      ['c4d', 'Sídlo firmy', 'Areál firmy → Administratívna budova na úroveň 2.', () => [cLv('admin'), 2], { rep: 5 }],
      ['c4e', 'Maj 15 vozidiel a strojov', 'Bez veľkej flotily veľké zákazky nezvládneš.', () => [fleetN(), 15], { money: 10000 }]
    ] },
  { n: 'Dopravné impérium', lvl: 5,
    intro: 'Jozef: „Kedysi som mal jedno auto a zošit. Ty máš impérium. Postav diaľnicu, distribučné centrum a vystúp na prvé miesto."',
    outro: 'Jozef: „Toto je tvoja firma, tvoje impérium. Som na teba hrdý." – Kampaň je dokončená, ale tvoja firma môže rásť ďalej.', bonus: 200000,
    m: [
      ['c5a', 'Dokonči úsek diaľnice', 'Verejné súťaže – diaľnica.', () => [projDone(p => p.type === 'dialnica') ? 1 : 0, 1], { money: 50000 }],
      ['c5b', 'Distribučné centrum', 'Areál firmy → Sklad a logistika na úroveň 3.', () => [cLv('sklad'), 3], { money: 30000 }],
      ['c5c', '1. miesto na trhu', 'Trh a konkurencia – tržby za 30 dní.', () => [ranking().find(r => r.me).pos === 1 ? 1 : 0, 1], { money: 40000 }],
      ['c5d', 'Maj 30 vozidiel a strojov', 'Najväčšia flotila v krajine.', () => [fleetN(), 30], { money: 30000 }],
      ['c5e', 'Plne rozvinutý areál', 'Všetky budovy areálu na najvyššej úrovni.', () => [campLvSum(), campLvMax()], { money: 50000 }]
    ] }
];
function camp() { S.camp = S.camp || { claimed: {}, chDone: {}, note: {} }; S.camp.note = S.camp.note || {}; S.camp.chDone = S.camp.chDone || {}; return S.camp; }
const chOpen = i => level() >= CAMPAIGN[i].lvl || (i > 0 && !!camp().chDone[i - 1] && S.career && S.career.free);
function missionState(id) {
  for (let i = 0; i < CAMPAIGN.length; i++) for (const m of CAMPAIGN[i].m) if (m[0] === id) {
    let p = [0, 1]; try { p = m[3](); } catch (e) { /* */ }
    return { ch: i, m, cur: p[0], max: p[1], ok: p[0] >= p[1], claimed: !!camp().claimed[id], open: chOpen(i) };
  }
  return null;
}
function claimMission(id) {
  const st = missionState(id); if (!st) return 'Neznáma úloha.';
  if (!st.open) return 'Kapitola ešte nie je odomknutá.';
  if (st.claimed) return 'Odmena už bola vyzdvihnutá.';
  if (!st.ok) return 'Úloha ešte nie je splnená.';
  const r = st.m[4]; camp().claimed[id] = S.t;
  if (r.money) post('ostatne', `Kampaň – odmena za úlohu: ${st.m[1]}`, r.money);
  if (r.rep) S.rep = Math.min(100, S.rep + r.rep);
  emit('ok', `Kampaň: ${st.m[1]} – odmena ${r.money ? r.money.toLocaleString('sk-SK') + ' €' : '+' + r.rep + ' % spoľahlivosti'}.`);
  const ch = CAMPAIGN[st.ch];
  if (ch.m.every(m => camp().claimed[m[0]]) && !camp().chDone[st.ch]) {
    camp().chDone[st.ch] = S.t; post('ostatne', `Kampaň – dokončená kapitola ${st.ch + 1}: ${ch.n}`, ch.bonus);
    emit('ok', `Kapitola ${st.ch + 1} „${ch.n}“ dokončená! Bonus ${ch.bonus.toLocaleString('sk-SK')} €. ${ch.outro}`);
  }
  return '';
}
function tickCampaign() {
  if (S.t % 60 !== 15) return;
  const c = camp();
  CAMPAIGN.forEach((ch, i) => { if (!chOpen(i)) return; for (const m of ch.m) { if (c.claimed[m[0]] || c.note[m[0]]) continue; const st = missionState(m[0]); if (st && st.ok) { c.note[m[0]] = S.t; emit('ok', `Kampaň: úloha „${m[1]}“ splnená. Vyzdvihnite si odmenu v menu Kampaň.`); } } });
}
/* ---------- kancelária a dielňa: dispečeri, účtovníčka, mechanici, údržbár, personalista ---------- */
const OFFICE = {
  dispecer: { n: 'Dispečer', sal: 1500, d: 'Riadi autodispečing – každý dispečer zvládne 5 vozidiel.' },
  uctovnicka: { n: 'Účtovníčka', sal: 1400, d: 'Vedie účtovníctvo (bez nej platíte externú firmu) a sama vymáha faktúry po splatnosti.' },
  mechanik: { n: 'Mechanik', sal: 1450, d: 'V dielni v sídle: servis o 8 % lacnejší a o 10 % rýchlejší, menej porúch na ceste. Najviac 3, potrebuje dielňu v areáli.' },
  udrzbar: { n: 'Údržbár areálu', sal: 1150, d: 'Stará sa o areál: prevádzka areálu o 20 % lacnejšia. Najviac 2.' },
  personalista: { n: 'Personalista', sal: 1350, d: 'Nábor: viac a lepších uchádzačov každý týždeň, spokojnosť ľudí +2.' },
  skladnik: { n: 'Skladník', sal: 1250, d: 'Kontroluje servisné plány a sklad, automaticky objednáva chýbajúce diely v nastavenom rozpočte.' },
  stavbyveduci: { n: 'Stavbyvedúci', sal: 2300, d: 'Riadi vlastnú stavebnú čatu a organizuje výstavbu.' },
  stavmajster: { n: 'Stavebný majster', sal: 1800, d: 'Vedie pracovníkov a kontroluje realizáciu.' },
  zasobovac: { n: 'Dispečer zásobovania', sal: 1650, d: 'Riadi automatické zásobovanie výroby, najviac 5 vlastných jázd súčasne.' },
  vyrobar: { n: 'Obsluha výrobnej linky', sal: 1750, d: 'Obsluhuje jednu výrobnú prevádzku v areáli. Pridelenie v Areáli firmy.' },
  stavprac: { n: 'Stavebný pracovník', sal: 1450, d: 'Vykonáva stavebné a dokončovacie práce vo vlastnej čate.' },
  ekonom: { n: 'Ekonóm', sal: 1900, d: 'Kontroluje rozpočet stavieb, porovnáva subdodávateľov a predkladá objednávky podľa poverenia.' },
  garazmajster: { n: 'Garážmajster', sal: 1700, d: 'Plánuje opravy techniky a preventívny servis autobusov v depe.' }
};
const officeN = job => S.staff.filter(p => p.role === 'office' && p.job === job && !p.absent).length;
const OFFICE_SHIFTS={always:'Bez obmedzenia (pôvodný režim)',day:'Ranná 06:00 – 14:00',late:'Poobedná 14:00 – 22:00',night:'Nočná 22:00 – 06:00',week:'Pracovné dni 06:00 – 14:00'};
const MANAGEMENT_ROLES=['dispecer','garazmajster','mechanik','skladnik','uctovnicka','stavbyveduci','ekonom','vyrobar','zasobovac'];
function officeOnDuty(p,t=S.t){
  if(!p||p.role!=='office'||p.absent||p.busy)return false;
  const h=minOfDay(t),shift=p.officeShift||'always';
  return shift==='always'||shift==='day'&&h>=360&&h<840||shift==='late'&&h>=840&&h<1320||shift==='night'&&(h>=1320||h<360)||shift==='week'&&isWorkday(t)&&h>=360&&h<840;
}
const officeDuty=job=>S.staff.filter(p=>p.job===job&&officeOnDuty(p));
function setOfficeShift(id,shift){
  const p=P(id);if(!p||p.role!=='office'||!MANAGEMENT_ROLES.includes(p.job)||!Object.hasOwn(OFFICE_SHIFTS,shift))return 'Neplatný zamestnanec alebo zmena.';
  p.officeShift=shift;return '';
}
const autoCap = () => officeDuty('dispecer').length * 5;
const mechF = () => cLv('dielna') >= 1 ? Math.min(3,officeDuty('mechanik').length) : 0;
function genOffice(job) {
  const p = genPerson('office', job==='mechanik'?['B']:[]); p.job = job; p.sal = round((OFFICE[job].sal + (p.sk - 3) * 60) * (TRAITS[p.tr].sal || 1), 10); return p;
}
function monthlyOffice() {
  if (!officeN('uctovnicka')) { const fee = round(250 + Math.max(0, playerRev30()) * 0.005, 10); post('ostatne', 'Externé účtovníctvo a mzdová agenda', -fee); }
}
function dailyOffice() {
  if (officeDuty('uctovnicka').length) for (const inv of S.recv || []) if (inv.status === 'open' && !inv.collect && S.t >= inv.due + 14 * 1440) { const r = collect(inv.id); if (!r) emit('info', `Účtovníčka odovzdala faktúru ${inv.no} na vymáhanie.`); }
}
/* rámcová zmluva: kedy musí byť vozidlo voľné na najbližšiu pravidelnú jazdu */
function contractSlots(v) {
  const out = [];
  for (const c of S.contracts || []) {
    if (c.dedicated || c.status !== 'active' || c.vid !== v.id) continue;
    if(c.mkdRecurring){
      const o=(S.market.orders||[]).filter(o=>o.contractId===c.id).sort((a,b)=>a.exp-b.exp)[0];
      if(o){out.push({c:{...c,from:o.from},t:S.t});continue;}
      const next=mkdSlot(c,c.cursor);if(next)out.push({c:{...c,from:next.from},t:next.open});continue;
    }
    if ((S.market.orders || []).some(o => o.contractId === c.id)) { out.push({ c, t: S.t }); continue; }
    const d0 = S.t - minOfDay(S.t);
    for (let i = 0; i < 9; i++) { const t = d0 + i * 1440 + c.hour * 60 - 180; if (t > S.t && t <= c.until && c.days.includes(weekday(t))) { out.push({ c, t }); break; } }
  }
  return out;
}
function contractConflict(v, o) {
  if (o.contractId) return '';
  const sl = contractSlots(v); if (!sl.length) return '';
  const spd = speedOf(v), empty = v.city ? km(v.city, o.from) : 0, drive = (empty + o.km) / spd * 60, breaks = Math.floor(drive / 270) * 45;
  const finish = S.t + drive + breaks + 2 * loadMin(v) + 20;
  for(const {c,t} of sl.filter(x=>x.c.mkdRecurring)){
    const p=P(ctDrv(c)),e=estimate(v,p,o);
    if(S.t+Math.ceil(e.time*1.25)+homeTravel(v,o.to,p,e.tot/spd*60,c.from)>t+360)return 'Pravidelná MKD linka: '+c.client+' – '+fmtT(t);
  }
  for (const { c, t } of sl.filter(x=>!x.c.mkdRecurring)) { const back = km(o.to, c.from) / spd * 60; if (finish + back + 30 > t + 60) return `Rámcová zmluva: ${c.client} – nakládka ${fmtT(t + 180)}`; }
  return '';
}
/* ---------- povahy vodičov a strojníkov, obľúbené vozidlo, vek, vodič mesiaca ---------- */
const TRAITS = {
  setrny: { n: 'Šetrný', d: 'Jazdí plynulo: spotreba o 8 % nižšia, jazda o 3 % pomalšia.', fuel: .92, spd: .97 },
  rychly: { n: 'Rýchly', d: 'Jazdí svižne: o 5 % rýchlejší, ale spotreba +6 %, vyššie riziko nehody a pokút.', spd: 1.05, fuel: 1.06, acc: 1.3, vio: 1.5 },
  spolahlivy: { n: 'Spoľahlivý', d: 'Takmer nebýva chorý a je stabilne spokojný.', pn: .5, mor: 3 },
  nespolahlivy: { n: 'Nespoľahlivý', d: 'Častejšie PN a nižšia spokojnosť, zato lacnejší (plat −8 %).', pn: 1.7, mor: -4, sal: .92 },
  skuseny: { n: 'Skúsený', d: 'Starý harcovník: riziko nehody o 30 % nižšie, menej pokút, plat +6 %.', acc: .7, vio: .7, sal: 1.06 },
  ambiciozny: { n: 'Ambiciózny', d: 'Rýchlo sa učí – kvalifikácia rastie dvakrát rýchlejšie. Zo začiatku o niečo rizikovejší.', acc: 1.15, learn: 2 },
  pohodar: { n: 'Pohodár', d: 'Stále dobrá nálada (+6 spokojnosť), jazdí pokojne (o 2 % pomalšie).', mor: 6, spd: .98 }
};
function pickTrait(age) {
  const w = { setrny: 3, rychly: 3, spolahlivy: 3, nespolahlivy: 2, skuseny: age >= 45 ? 5 : age >= 35 ? 2 : 0, ambiciozny: age <= 30 ? 5 : age <= 40 ? 2 : 0, pohodar: 2 };
  let r = rnd() * Object.values(w).reduce((a, b) => a + b, 0);
  for (const [k, v] of Object.entries(w)) { r -= v; if (r <= 0) return k; }
  return 'spolahlivy';
}
const trF = (p, k) => { const t = p && p.tr && TRAITS[p.tr]; const v = t && t[k]; return v != null ? v : (k === 'mor' ? 0 : 1); };
function favOf(p) { if (!p || !p.vkm) return null; let best = null, km = 2000; for (const [id, k] of Object.entries(p.vkm)) if (k > km && V(+id)) { best = +id; km = k; } return best; }
const favF = (p, v) => p && v && favOf(p) === v.id ? .97 : 1;
function yearlyStaff() {
  for (const p of S.staff) {
    if(p.rentalMachine||p.tempConstruction)continue;
    p.age = (p.age || 35) + 1;
    if (p.age >= 64 && !p.retire) { p.retire = S.t + 30 * 1440; emit('warn', `${p.n} (${p.age} rokov) odchádza o mesiac do dôchodku. Pripravte si náhradu.`); }
  }
}
function monthlySkill() {
  for (const p of S.staff) {
    if(p.rentalMachine||p.tempConstruction)continue;
    if ((p.sk || 3) >= 5 || (p.age || 35) > 56) continue;
    if (rnd() < 0.045 * trF(p, 'learn')) { p.sk++; emit('ok', `${p.n} získal skúsenosti – kvalifikácia ${p.sk}/5. Môže očakávať vyšší plat.`); }
  }
}
function tickRetire() {
  for (const p of S.staff.slice()) {
    if (!p.retire || S.t < p.retire || p.busy) continue;
    S.vehicles.forEach(v => { if (v.drv === p.id) v.drv = null; });
    S.machines.forEach(m => { if (m.op === p.id) m.op = null; });
    S.staff = S.staff.filter(x => x !== p);
    post('mzdy', `Odchodné do dôchodku – ${p.n}`, -round(p.sal * 1, 10));
    (S.retired = S.retired || []).unshift({ n: p.n, t: S.t, years: Math.round((S.t - (p.hired || 0)) / 525600 * 10) / 10 }); S.retired.length = Math.min(S.retired.length, 20);
    emit('info', `${p.n} odišiel do dôchodku. Odchodné ${round(p.sal, 10).toLocaleString('sk-SK')} €. Ďakujeme za odvedenú prácu!`);
  }
}
function driverOfMonth() {
  const prev = monthKey(S.t - 1), P0 = (S.perf || {}).p || {};
  let best = null, bs = -Infinity;
  for (const p of S.staff) { const r = (P0[p.id] || {})[prev]; if (!r || !r[0]) continue; const sc = r[0] - r[2] * 400; if (sc > bs) { bs = sc; best = { p, r }; } }
  if (!best) return;
  const p = best.p; p.boost = Math.min(30, (p.boost || 0) + 6); p.dotm = (p.dotm || 0) + 1;
  (S.dotm = S.dotm || []).unshift({ m: prev, id: p.id, n: p.n, rev: Math.round(best.r[0]), jobs: best.r[1], late: best.r[2], rewarded: false }); S.dotm.length = Math.min(S.dotm.length, 24);
  emit('ok', `Vodič mesiaca: ${p.n} – tržby ${Math.round(best.r[0]).toLocaleString('sk-SK')} €, ${best.r[1]} jázd${best.r[2] ? `, ${best.r[2]} meškaní` : ' bez meškania'}. Môžete ho odmeniť (Zamestnanci).`);
}
function rewardDotm(amt) {
  const d = (S.dotm || [])[0]; if (!d || d.rewarded) return 'Odmena už bola vyplatená.';
  if (!P(d.id)) return 'Zamestnanec už vo firme nie je.';
  const r = reward(d.id, amt); if (r) return r;
  d.rewarded = amt; return '';
}
function genPerson(role, lic) {
  const f = role === 'driver' && rnd() < 0.12;
  const sk = pick([2, 3, 3, 3, 4, 4, 5]);
  const top = lic.includes('STROJ') ? 1600 : lic.includes('CE') ? 1750 : lic.includes('C') ? 1550 : lic.includes('C1') ? 1400 : 1250;
  const age = rint(23, 60), tr = pickTrait(age);
  return { tr, id: nid(), role, n: f ? pick(D.FIRST_F) + ' ' + pick(D.LAST_F) : pick(D.FIRST_M) + ' ' + pick(D.LAST_M), lic, sk, sal: round((top + (sk - 3) * 70) * (TRAITS[tr].sal || 1), 10), day: 0, cont: 0, busy: null, hired: S.t, age, mor: rint(62, 80), vac: 25, wd: 0 };
}
const hasLic = (p, l) => !l || p.lic.includes(l) || (l === 'C1' && (p.lic.includes('C') || p.lic.includes('CE'))) || (l === 'C' && p.lic.includes('CE'));

/* ---------- dielňa 2.0: komponenty, dodávatelia, objednávky a sklad ---------- */
// Všetky názvy, ceny, intervaly a dodacie lehoty sú modelové pre hru.
const WORKSHOP_PARTNERS = [
  {id:'pneu-economy',n:'PneuDepo',type:'tyre',grade:'Ekonomická',price:.80,life:.82,hours:36,desc:'Rozpočtové sady a množstevné objednávky.'},
  {id:'pneu-fleet',n:'FleetPneu',type:'tyre',grade:'Štandard',price:.95,life:1.04,hours:12,desc:'Flotilové pneumatiky pre cestnú a stavebnú dopravu.'},
  {id:'pneu-pro',n:'TerraTread',type:'tyre',grade:'Prémiová',price:1.20,life:1.30,hours:24,desc:'Odolnejšie sady pre vysoké zaťaženie.'},
  {id:'part-economy',n:'Diely Direct',type:'part',grade:'Ekonomická',price:.76,life:.80,hours:36,desc:'Cenovo dostupné náhradné a servisné diely.'},
  {id:'part-fleet',n:'Truck & Stroj Parts',type:'part',grade:'Štandard',price:.95,life:1.04,hours:12,desc:'Servisné súpravy, brzdy, nápravy a hydraulika.'},
  {id:'part-pro',n:'ProMechanika',type:'part',grade:'Prémiová',price:1.22,life:1.28,hours:24,desc:'Komponenty s vyššou modelovou životnosťou.'}
];
const COMP_DEFS = {
  brakes:{n:'Brzdy',life:2.1,price:.85,h:5},suspension:{n:'Podvozok a riadenie',life:3.4,price:1.35,h:7},
  driveline:{n:'Pohon a prevody',life:5.2,price:2.5,h:12},axles:{n:'Nápravy a ložiská',life:3.8,price:1.6,h:7},
  hydraulic:{n:'Hydraulika',life:2.9,price:1.7,h:8},undercarriage:{n:'Podvozok a pojazd',life:4.2,price:2.4,h:12},cooling:{n:'Chladenie',life:5.2,price:2.1,h:10},
  engine:{n:'Motor a vstrekovanie',life:7.8,price:4.2,h:16},turbo:{n:'Turbo a sanie',life:5.1,price:2.3,h:8},
  emissions:{n:'DPF / SCR / AdBlue',life:4.5,price:2.0,h:6},electrical:{n:'Elektroinštalácia a snímače',life:4.1,price:.65,h:4},
  air:{n:'Pneumatika a kompresor',life:4.3,price:1.2,h:5},ebs:{n:'EBS a snímače ABS',life:4.8,price:.85,h:4},
  coupling:{n:'Spojovacie a zaisťovacie prvky',life:5.5,price:1.0,h:5},hoses:{n:'Hydraulické hadice a tesnenia',life:2.5,price:.72,h:4},
  pins:{n:'Čapy, puzdrá a pracovné náradie',life:3.1,price:1.05,h:6},slew:{n:'Otočový mechanizmus a prevody',life:5.0,price:2.2,h:10},
  battery:{n:'Trakčný akumulátor a menič',life:12,price:6,h:16}
};
const componentKeys = cat => cat==='machine'?['hydraulic','undercarriage','cooling','engine','electrical','hoses','pins','slew']:cat==='trailer'?['brakes','suspension','axles','electrical','air','ebs','coupling','hoses']:['brakes','suspension','driveline','cooling','engine','turbo','electrical','battery',...(['tractor','tipper','c12','c75'].includes(cat)?['emissions','air','ebs','axles',...(cat==='tipper'?['hydraulic','hoses']:['coupling'])]:[])];
function assetComponentKeys(a){
  const m=model(a);
  return componentKeys(a.cat).filter(k=>{
    if(k==='battery')return !!m.ev;
    if(m.ev&&['engine','turbo','emissions'].includes(k))return false;
    if(k==='slew')return ['excavator','wheeled','mini','crane'].includes(m.cls);
    if(k==='hoses'&&a.cat==='trailer')return (m.eq||[]).includes('tipper')||(m.eq||[]).includes('lowbed');
    return true;
  });
}
const DIAG_ACTIONS={
  brakes:'Vymeniť brzdovú sadu',suspension:'Vymeniť sadu podvozka a riadenia',driveline:'Vymeniť sadu pohonu a prevodov',axles:'Vymeniť sadu náprav a ložísk',
  hydraulic:'Vymeniť hydraulickú servisnú sadu',undercarriage:'Vymeniť sadu pojazdu',cooling:'Vymeniť sadu chladiaceho systému',engine:'Vymeniť sadu motora a vstrekovania',turbo:'Vymeniť sadu turba a sania',
  emissions:'Vymeniť sadu emisného systému DPF / SCR / AdBlue',electrical:'Vymeniť sadu elektroinštalácie a snímačov',air:'Vymeniť sadu vzduchového systému a kompresora',ebs:'Vymeniť sadu ABS/EBS',
  coupling:'Vymeniť sadu spojovacích a zaisťovacích prvkov',hoses:'Vymeniť hydraulické hadice a tesnenia',pins:'Vymeniť čapy, puzdrá a opotrebované pracovné náradie',
  slew:'Vymeniť sadu otočového mechanizmu',battery:'Vymeniť sadu trakčného akumulátora a meniča'
};
const DIAG_SYMPTOMS={brakes:'Znížený účinok alebo nerovnomerné brzdenie',suspension:'Vibrácie, vôľa alebo nerovnomerné opotrebenie',driveline:'Hluk alebo rázy pri prenose výkonu',cooling:'Riziko zvýšenej teploty',engine:'Pokles výkonu alebo nepravidelný chod',turbo:'Odchýlka plniaceho tlaku',emissions:'Varovanie emisného systému',electrical:'Výpadok snímača alebo elektrického okruhu',air:'Pokles tlaku vzduchu',ebs:'Výstraha ABS/EBS',axles:'Vôľa alebo hluk ložiska',coupling:'Vôľa zaisťovacieho mechanizmu',hydraulic:'Pokles tlaku hydrauliky',hoses:'Netesnosť hydraulického okruhu',undercarriage:'Opotrebenie pojazdu',pins:'Vôľa pracovného náradia',slew:'Vôľa alebo hluk pri otáčaní',battery:'Pokles kapacity alebo výkonu'};

const meterOf = a=>a.cat==='machine'?a.mth:a.odo;
const money2 = x=>Math.round(x*100)/100;
function workshopState(){
  const w=S.workshop||(S.workshop={});
  w.stock=w.stock||[];w.orders=w.orders||[];w.preferred=w.preferred||{};w.history=w.history||[];w.meters=w.meters||{};
  return w;
}
function ensureComponents(a) {
  const meter=meterOf(a),c=D.CATS[a.cat],out=a.components||{};
  for(const k of assetComponentKeys(a)){
    const interval=c.svc*COMP_DEFS[k].life;
    if(!out[k])out[k]={at:meter,used:Math.max(0,Math.min(meter,interval*.7)),life:1,supplier:'local'};
  }
  a.components=out;return out;
}
function componentRows(a){
  const c=D.CATS[a.cat],states=ensureComponents(a);
  return assetComponentKeys(a).map(k=>{
    const d=COMP_DEFS[k],v=states[k],interval=c.svc*d.life*(v.life||1),used=Math.max(0,(v.used||0)+meterOf(a)-v.at);
    return {key:k,n:d.n,wear:used/interval*100,left:Math.max(0,interval-used),interval,supplier:v.supplier||'local'};
  });
}
function criticalComponent(a){return componentRows(a).filter(c=>c.wear>=110).sort((a,b)=>b.wear-a.wear)[0];}
function serviceDue(a){return Math.max(0,D.CATS[a.cat].svc*(a.svcLife||1)-(meterOf(a)-a.svcAt));}
function componentIssue(a){const c=criticalComponent(a);return c?'Nutná výmena: '+c.n:'';}
function tyreData(x){
  if(typeof x==='number')return {km:x,wearKm:x,life:1,supplier:'local'};
  return {km:x?.km||0,wearKm:x?.wearKm??x?.km??0,life:x?.life||1,supplier:x?.supplier||'local'};
}
function advanceTyres(a,k,severe=false){
  if(!a?.tyres||k<=0)return;
  const x=a.tyres;x.wearKm=(x.wearKm??x.km)+k*(severe?1.18:1)*(!isWinter(S.t)&&x.type==='zimne'?1.15:1);x.km+=k;
}
function productInfo(sku){
  const [type,cat,key,...rest]=String(sku).split(':');
  if(rest.length||!Object.hasOwn(D.CATS,cat))return null;
  const c=D.CATS[cat];
  if(type==='tyre'&&D.OPS[cat]&&Object.hasOwn(D.TYRES,key))return {sku,type,cat,key,n:D.TYRES[key]+' – sada',base:money2(D.OPS[cat].tyreNew*(key==='celorocne'?1.12:1)*.84)};
  if(type==='part'&&key==='service')return {sku,type,cat,key,n:cat==='trailer'?'Sada pravidelnej údržby návesu':'Olej, filtre a servisná sada',base:money2(c.svcCost*.60)};
  if(type==='part'&&componentKeys(cat).includes(key))return {sku,type,cat,key,n:COMP_DEFS[key].n+' – sada dielov',base:money2(c.svcCost*COMP_DEFS[key].price*.68)};
  return null;
}
function workshopCatalog(cat,type){
  if(!Object.hasOwn(D.CATS,cat))return [];
  return type==='tyre'?(D.OPS[cat]?Object.keys(D.TYRES).map(k=>productInfo('tyre:'+cat+':'+k)):[]):['service',...componentKeys(cat)].map(k=>productInfo('part:'+cat+':'+k));
}
const workshopPartner = id=>WORKSHOP_PARTNERS.find(x=>x.id===id);
const partnerName=id=>workshopPartner(id)?.n||networkPartner(id)?.name||(id==='stock'?'Vlastný sklad':'Miestny servis');
function partnerQuote(id,sku,qty=1){
  const p=workshopPartner(id),item=productInfo(sku);
  if(!p||!item||p.type!==item.type||!Number.isInteger(qty)||qty<1||qty>50)return null;
  const discount=qty>=8?.08:qty>=3?.04:0,unit=money2(item.base*p.price*(1-discount));
  return {partner:id,sku,qty,unit,total:money2(unit*qty),discount,lead:p.hours*60,life:p.life};
}
function workshopPreferred(type,id){
  if(!['part','tyre'].includes(type)||id!=='local'&&workshopPartner(id)?.type!==type)return 'Neplatný partner.';
  workshopState().preferred[type]=id;return '';
}
function stockCount(sku){return workshopState().stock.filter(x=>x.sku===sku).reduce((n,x)=>n+x.qty,0);}
function taskSku(a,task){
  if(task==='stk')return null;
  return task.startsWith('tyre:')?'tyre:'+a.cat+':'+task.split(':')[1]:'part:'+a.cat+':'+task;
}
function planTasks(x){return x.task==='bundle'?(x.tasks||[]):[{task:x.task||'service',source:x.source||'auto'}];}
function planSkus(x){
  const a=calResource(x.resource);if(!a||x.kind!=='service')return [];
  return planTasks(x).filter(t=>t.source==='stock').map(t=>taskSku(a,t.task)).filter(Boolean);
}
function stockReserved(sku,forPlan=null){
  const current=forPlan==null?null:calList().find(x=>x.id===forPlan&&planSkus(x).includes(sku));
  return calList().filter(x=>calPending(x)&&x.id!==forPlan&&planSkus(x).includes(sku)&&(!current||x.start<current.start||x.start===current.start&&x.id<current.id)).length;
}
// Dostupnosť ku konkrétnemu termínu, nie len súčet všetkých objednávok.
function stockAt(sku,at,exclude=null,priorityAt=at){
  const w=workshopState(),priority=priorityAt,earlier=calList().filter(x=>calPending(x)&&x.id!==exclude&&planSkus(x).includes(sku)&&(x.start<priority||x.start===priority&&(exclude==null||x.id<exclude))).length;
  return stockCount(sku)+w.orders.filter(x=>x.sku===sku&&x.status==='ordered'&&x.eta<=at).reduce((n,x)=>n+x.qty,0)-earlier;
}
function workshopShortages(){
  const plans=calList().filter(calPending).filter(x=>x.kind==='service').sort((a,b)=>a.start-b.start||a.id-b.id),out=new Map();
  for(const x of plans)for(const sku of planSkus(x)){
    const at=Math.max(S.t,x.start),short=Math.max(0,1-stockAt(sku,at,x.id,x.start));
    if(short){const r=out.get(sku)||{sku,qty:0,first:at,plans:[]};r.qty=Math.max(r.qty,short);r.first=Math.min(r.first,at);r.plans.push(x.id);out.set(sku,r);}
  }
  return [...out.values()].sort((a,b)=>a.first-b.first);
}
function stockAvailable(sku){return Math.max(0,stockCount(sku)-stockReserved(sku));}
function stockIncoming(sku){return workshopState().orders.filter(x=>x.sku===sku&&x.status==='ordered').reduce((n,x)=>n+x.qty,0);}

// Automatické obstarávanie: iba herné objednávky v centrálnom sklade.
function warehouseClerkState(){
  const w=workshopState(),c=w.clerk||(w.clerk={enabled:true,diagnostics:true,limit:30000,reserve:20000,month:monthKey(S.t),spent:0,last:null});
  return c;
}
function warehouseClerkAvailable(){
  const staff=officeDuty('skladnik');
  return staff.length&&warehouseClerkState().enabled?staff:[];
}
function warehouseClerkInfo(){
  const c=warehouseClerkState(),staff=S.staff.filter(p=>p.role==='office'&&p.job==='skladnik'),available=warehouseClerkAvailable();
  const spent=c.month===monthKey(S.t)?c.spent:0;
  return {...c,spent,staff,available,budget:money2(Math.max(0,Math.min(c.limit-spent,S.money-c.reserve)))};
}
function setWarehouseClerk(opts){
  const c=warehouseClerkState();
  if(!opts||typeof opts.enabled!=='boolean'||typeof opts.diagnostics!=='boolean'||![opts.limit,opts.reserve].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=1000000000))return 'Zadajte platné celé sumy od 0 do 1 000 000 000 €.';
  c.enabled=opts.enabled;c.diagnostics=opts.diagnostics;c.limit=opts.limit;c.reserve=opts.reserve;
  return '';
}
// Zdroj auto v centrále znamená pripravenie sady skladníkom. Ručne zvolené zdroje zostávajú.
function warehouseManagePlan(x){
  if(x.kind!=='service'||x.serviceCity!==S.company.hq||!warehouseClerkAvailable().length)return false;
  const a=calResource(x.resource);if(!a)return false;
  let changed=false;
  if(x.task==='bundle'){
    for(const t of x.tasks||[])if(t.source==='auto'&&t.task!=='stk'){t.source='stock';changed=true;}
  }else if(x.source==='auto'&&x.task!=='stk'){x.source='stock';changed=true;}
  if(changed)x.warehouseManaged=true;
  return changed;
}
function warehouseClerkNeeds(){
  const plans=calList().filter(calPending).filter(x=>x.kind==='service'&&x.serviceCity===S.company.hq);
  const out=new Map(),add=(sku,planned,at,priority)=>{
    if(!productInfo(sku))return;
    const r=out.get(sku)||{sku,planned:0,diagnostic:0,first:null,priority:3};
    if(planned){r.planned++;r.first=r.first==null?at:Math.min(r.first,at);}
    else{r.diagnostic++;r.priority=Math.min(r.priority,priority);}
    out.set(sku,r);
  };
  for(const x of plans)for(const sku of planSkus(x))add(sku,true,x.start,3);
  if(warehouseClerkState().diagnostics&&!garageStaff().length){
    for(const [kind,assets] of [['vehicle',S.vehicles],['trailer',S.trailers],['machine',S.machines]])for(const a of assets){
      if(a.status==='service'||a.fieldUntil>S.t)continue;
      for(const r of diagnostic(kind,a.id)){
        if(!r.sku||r.plan||r.priority>1)continue;
        if(r.task.startsWith('tyre:')&&a.stored?.[r.task.split(':')[1]]&&r.wear<95)continue;
        add(r.sku,false,null,r.priority);
      }
    }
  }
  return [...out.values()].map(r=>({...r,stock:stockCount(r.sku),incoming:stockIncoming(r.sku)}))
    .map(r=>({...r,qty:Math.max(0,r.planned+r.diagnostic-r.stock-r.incoming)}))
    .filter(r=>r.qty>0).sort((a,b)=>(a.first??Infinity)-(b.first??Infinity)||a.priority-b.priority||a.sku.localeCompare(b.sku));
}
function warehouseClerkPartner(sku,deadline){
  const item=productInfo(sku),partners=WORKSHOP_PARTNERS.filter(p=>p.type===item?.type).sort((a,b)=>a.hours-b.hours||a.price-b.price);
  const preferred=partners.find(p=>p.id===workshopState().preferred[item?.type]);
  return preferred&&(deadline==null||S.t+preferred.hours*60<=deadline)?preferred:partners[0];
}
function runWarehouseClerk(){
  const staff=warehouseClerkAvailable(),c=warehouseClerkState();
  if(!staff.length)return c.enabled?'Skladník nie je k dispozícii.':'Automatické objednávanie je vypnuté.';
  if(c.month!==monthKey(S.t)){c.month=monthKey(S.t);c.spent=0;}
  for(const x of calList().filter(calPending))warehouseManagePlan(x);
  const needs=warehouseClerkNeeds(),w=workshopState();
  let orders=0,sets=0,cost=0,blocked=0,reason='';
  for(const r of needs){
    let left=r.qty;
    while(left>0){
      const available=money2(Math.max(0,Math.min(c.limit-c.spent,S.money-c.reserve)));
      const incoming=w.orders.filter(x=>x.status==='ordered'),capacity=1000-w.stock.reduce((n,x)=>n+x.qty,0)-incoming.reduce((n,x)=>n+x.qty,0);
      if(orders>=staff.length*6||incoming.length>=60||capacity<=0){reason='Kapacita skladu alebo objednávok';break;}
      const p=warehouseClerkPartner(r.sku,r.first),employee=staff[orders%staff.length];
      if(!p){reason='Chýba kompatibilný dodávateľ';break;}
      let qty=Math.min(50,left,capacity),q=null;
      for(;qty>0;qty--){q=partnerQuote(p.id,r.sku,qty);if(q&&q.total<=available&&S.money-q.total>=c.reserve)break;}
      if(!qty){reason='Rozpočtový limit alebo hotovostná rezerva';break;}
      const err=orderWorkshop(p.id,r.sku,qty,employee);
      if(err){reason=err;break;}
      c.spent=money2(c.spent+q.total);cost=money2(cost+q.total);sets+=qty;orders++;left-=qty;
    }
    blocked+=left;
  }
  c.last={t:S.t,orders,sets,cost,blocked,reason:blocked?reason:''};
  return '';
}
function orderWorkshop(id,sku,qty,employee=null){
  const q=partnerQuote(id,sku,qty);if(!q)return 'Neplatná položka alebo množstvo (1 až 50).';
  const w=workshopState(),inbound=w.orders.filter(x=>x.status==='ordered');
  if(inbound.length>=60||w.stock.reduce((n,x)=>n+x.qty,0)+inbound.reduce((n,x)=>n+x.qty,0)+qty>1000)return 'Kapacita skladu (1 000 sád) alebo objednávok je vyčerpaná.';
  if(S.money+1e-7<q.total)return 'Na objednávku nie je dostatok financií.';
  post('servis','Nákup do skladu'+(employee?' (skladník '+employee.n+')':'')+' – '+partnerName(id)+': '+productInfo(sku).n+' × '+qty,-q.total);
  w.orders.unshift({...q,id:nid(),created:S.t,eta:S.t+q.lead,status:'ordered',...(employee?{placedBy:employee.id,placedByName:employee.n}: {})});
  emit('info','Objednané od '+partnerName(id)+' · '+qty+' sada/y, doručenie '+fmtT(S.t+q.lead)+'.');return '';
}
function tickWorkshop(){
  if(!S.workshop)return;
  const w=workshopState();
  if(w.sampledAt==null||S.t-w.sampledAt>=1440){
    const assets=[...S.vehicles,...S.trailers,...S.machines],ids=new Set(assets.map(a=>String(a.id)));
    for(const id of Object.keys(w.meters))if(!ids.has(id))delete w.meters[id];
    for(const a of assets){const rows=w.meters[a.id]||(w.meters[a.id]=[]);rows.push({t:S.t,meter:meterOf(a)});w.meters[a.id]=rows.filter(r=>S.t-r.t<=31*1440).slice(-32);}
    w.sampledAt=S.t;
  }
  for(const x of w.orders)if(x.status==='ordered'&&S.t>=x.eta){
    const same=w.stock.find(y=>y.sku===x.sku&&y.partner===x.partner&&y.unit===x.unit&&y.life===x.life);
    if(same)same.qty+=x.qty;else w.stock.push({sku:x.sku,partner:x.partner,qty:x.qty,unit:x.unit,life:x.life});
    x.status='received';x.received=S.t;
    emit('ok','Sklad: prijatá objednávka od '+partnerName(x.partner)+' · '+productInfo(x.sku).n+' × '+x.qty+'.');
  }
  for(const x of w.history)if(x.status==='field'&&S.t>=x.end)x.status='done';
  if(S.t%1440===0)w.orders=w.orders.filter((x,i)=>x.status==='ordered'||i<200);
  if(S.t%60===0){
    if(garageAvailable().length)runGarageMaster();
    if(warehouseClerkAvailable().length)runWarehouseClerk();
  }
}
// Cenová ponuka je bez mutácie zásob. Pool umožňuje naceniť dve rovnaké sady bez dvojitého použitia.
function sourceKit(sku,source,city,localPrice,pool=[]){
  const item=productInfo(sku),w=workshopState();if(!item)return {error:'Neplatný diel.'};
  const reserved=stockReserved(sku,calExecuting);
  const remaining=stockCount(sku)-reserved-pool.filter(x=>x.sku===sku).length;
  const stock=city===S.company.hq&&remaining>0?w.stock.find(x=>x.sku===sku&&x.qty>pool.filter(y=>y===x).length):null;
  if((source==='auto'||source==='stock')&&stock){pool.push(stock);return {sku,stock,partner:stock.partner,unit:stock.unit,cash:0,life:stock.life,lead:0};}
  if(source==='stock')return {error:city!==S.company.hq?'Sklad je dostupný iba v sídle firmy.':'V sklade nie je voľná vhodná sada (môže byť rezervovaná pre plán).'};
  const id=source==='auto'?(w.preferred[item.type]||'local'):source;
  if(id==='local')return {sku,partner:'local',unit:money2(localPrice),cash:money2(localPrice),life:1,lead:0};
  const q=partnerQuote(id,sku);if(!q)return {error:'Dodávateľ tento sortiment neponúka.'};
  return {sku,partner:id,unit:q.unit,cash:q.unit,life:q.life,lead:q.lead};
}
function commitKit(q){
  if(!q?.stock)return;
  q.stock.qty--;const w=workshopState();w.stock=w.stock.filter(x=>x.qty>0);
}
function serviceAsset(kind,id){return (kind==='vehicle'?S.vehicles:kind==='trailer'?S.trailers:kind==='machine'?S.machines:[]).find(x=>x.id===id);}
function maintenanceKeys(a){
  const keys=[(a.cat==='machine'?'m:':a.cat==='trailer'?'t:':'v:')+a.id];
  if(a.trl)keys.push('t:'+a.trl);
  if(a.cat==='trailer'&&a.on)keys.push('v:'+a.on);
  return keys;
}
function maintenancePlantRoot(a){const root=a?.cat==='trailer'&&a.on?V(a.on):a;return root?.plantId!=null&&plantUnit(root)?root:null;}
function maintenanceIdle(a){return !!a&&(a.status==='idle'||a.status==='plant'&&!!maintenancePlantRoot(a)||a.cat==='trailer'&&a.status==='coupled');}
function maintenanceResume(a){return a.siteId?'site':a.plantId!=null&&plantUnit(a)?'plant':a.on&&V(a.on)?.status==='plant'?'coupled':'idle';}
function serviceFree(a){return !!(a&&a.city&&!(a.fieldUntil>S.t)&&maintenanceIdle(a)&&(!a.on||maintenanceIdle(V(a.on)))&&(!a.trl||!['service','field-service','transport'].includes(T(a.trl)?.status)));}
function workshopCapacity(city){
  const cap=city===S.company.hq?2+cLv('dielna')+mechF():2;
  const used=[...S.vehicles,...S.trailers,...S.machines].filter(x=>x.city===city&&x.status==='service'&&['svc','component','pneu','bundle'].includes(x.svcKind)).length;
  return {cap,used};
}
function maintenanceOptions(a){return [{key:'service',n:'Pravidelný servis'},...componentRows(a).map(x=>({key:x.key,n:'Výmena – '+x.n}))];}
function plannedMaintenanceOptions(a){
  return [...maintenanceOptions(a),...(a.tyres?[{key:'stk',n:'STK a EK'},...Object.entries(D.TYRES).map(([k,n])=>({key:'tyre:'+k,n:'Nové pneumatiky – '+n}))]:[])];
}
function plannedMaintenanceQuote(kind,id,task='service',source='auto',city=null){
  const a=serviceAsset(kind,id);
  if(!a)return {error:'Majetok neexistuje.'};
  if(task==='stk')return a.cat==='machine'?{error:'Stroj nemá tento úkon.'}:{minutes:90,cash:({car:45,van:60,c75:95,c12:115,tractor:135,tipper:135,trailer:70})[a.cat],lead:0};
  if(task.startsWith('tyre:'))return tyreQuote(kind,id,'new',task.split(':')[1],source,false,city);
  return maintenanceQuote(kind,id,task,source,city);
}
function workshopRate(a){
  const rows=workshopState().meters[a.id]||[],first=rows.find(r=>S.t-r.t<=31*1440);
  return first&&S.t-first.t>=1440?Math.max(0,(meterOf(a)-first.meter)*1440/(S.t-first.t)):null;
}
function bundleQuote(kind,id,tasks,{planning=false,start=S.t,exclude=null,city=null}={}){
  const a=serviceAsset(kind,id);
  if(!a||!Array.isArray(tasks)||tasks.length<1||tasks.length>20)return {error:'Vyberte 1 až 20 servisných úkonov.'};
  city=city||contractServiceCity(a,tasks);
  const choices=new Map(plannedMaintenanceOptions(a).map(x=>[x.key,x.n])),seen=new Set(),rows=[];
  for(const t of tasks){
    const task=t?.task;if(typeof task!=='string')return {error:'Neplatný servisný úkon.'};
    const requestedSource=task==='stk'?'local':t?.source||'auto',source=planning&&city===S.company.hq&&requestedSource==='auto'&&warehouseClerkAvailable().length?'stock':requestedSource,family=task.startsWith('tyre:')?'tyre':task;
    if(!choices.has(task)||seen.has(family))return {error:'Neplatný alebo duplicitný servisný úkon.'};
    seen.add(family);
    const sku=taskSku(a,task),type=sku?.split(':')[0],partner=workshopPartner(source);
    if(!['auto','stock','local'].includes(source)&&partner?.type!==type)return {error:'Nevhodný zdroj dielov.'};
    if(source==='stock'&&!sku)return {error:'Úkon nepotrebuje skladový diel.'};
    const assumed=planning&&source==='stock'?'local':source;
    if(source==='stock'&&city!==S.company.hq)return {error:'Centrálny sklad nie je dostupný na zmluvnom depe.'};
    const q=plannedMaintenanceQuote(kind,id,task,assumed,city);
    if(q.error)return q;
    const tr=q.rows?.[0],kit=tr?.kit||q.kit||null,labour=tr?.labour??q.labour??q.cash;
    rows.push({task,source,sku,name:choices.get(task),ready:source!=='stock'||stockAt(sku,start,exclude)>0,cash:planning&&source==='stock'?labour:q.cash,total:q.total??q.cash,minutes:q.minutes,lead:q.lead||0,kit,next:tr?.next,labour});
  }
  // Sady rôznych komponentov majú rôzne SKU. Doručenie priamych objednávok prebieha paralelne, práca postupne.
  const lead=Math.max(...rows.map(r=>r.lead)),work=rows.reduce((n,r)=>n+r.minutes-r.lead,0);
  return {rows,lead,work,minutes:work+lead,cash:money2(rows.reduce((n,r)=>n+r.cash,0)),total:money2(rows.reduce((n,r)=>n+r.total,0)),missing:rows.filter(r=>!r.ready)};
}
function workshopBundle(kind,id,tasks){
  const a=serviceAsset(kind,id);
  const city=calExecuting!=null?calList().find(x=>x.id===calExecuting)?.serviceCity||S.company.hq:contractServiceCity(a,tasks);
  if(!serviceFree(a)||a.city!==city)return 'Technika a súprava musia byť voľné v mieste servisu.';
  const q=bundleQuote(kind,id,tasks,{city});if(q.error)return q.error;
  const slots=workshopCapacity(a.city);if(slots.used>=slots.cap)return 'Dielňa v centrále má obsadené všetky servisné miesta.';
  const guard=calendarMaintenanceGuard(maintenanceKeys(a),S.t+q.minutes);if(guard)return guard;
  if(S.money+1e-7<q.cash)return 'Nedostatok financií na celý zákazkový list.';
  // Všetky položky sú overené pred prvou zmenou skladu a peňazí.
  for(const r of q.rows){
    commitKit(r.kit);
    if(r.cash)post(r.task==='stk'?'stk':'servis',r.name+' – '+(a.plate||assetName(a)),-r.cash);
    logCost(a,r.task.startsWith('tyre:')?'pneu':'servis',r.name+' · zákazkový list',r.total);
  }
  a.status='service';a.until=S.t+q.minutes;a.svcKind='bundle';
  a.pendingBundle=q.rows.map(r=>({task:r.task,name:r.name,life:r.kit?.life||1,partner:r.kit?.partner||'local',next:r.next,price:r.total,cash:r.cash}));
  a.workshopJob=workshopEntry(a,'Zákazkový list · '+q.rows.length+' úkonov',q);
  const history=workshopState().history.find(x=>x.id===a.workshopJob);history.items=a.pendingBundle.map(r=>({...r}));
  emit('info',(a.plate||assetName(a))+': zákazkový list spustený do '+fmtT(a.until)+'.');return '';
}
function finishBundle(a){
  for(const r of a.pendingBundle||[]){
    if(r.task==='service'){a.svcAt=meterOf(a);a.svcLife=r.life;a.recall=false;}
    else if(r.task==='stk')a.stk=S.t+D.CATS[a.cat].stk*30*1440;
    else if(r.task.startsWith('tyre:')){if(a.stored)delete a.stored[r.next.type];a.tyres=r.next;}
    else replaceComponent(a,r.task,r.life,r.partner);
  }
  delete a.pendingBundle;
  emit('ok',(a.plate||assetName(a))+': zákazkový list dokončený.');
}
// Rezervácie kapacity centrály: kontrola súbehu v ľubovoľnom bode intervalu.
function workshopSlotFree(start,end,exclude=null,city=S.company.hq){
  const cap=workshopCapacity(city).cap,spans=[],running=new Set();
  for(const x of calList())if(x.id!==exclude&&calLive(x)&&x.kind==='service'&&!deferredStockPlan(x)){
    const a=calResource(x.resource);if(!a)continue;
    if(x.status==='running'){if(a.city===city&&a.status==='service'&&!['stk','network'].includes(a.svcKind)){spans.push([S.t,a.until]);running.add(a.id);}}
    else if(x.serviceCity===city&&(x.task!=='stk'))spans.push([Math.max(S.t,x.start),Math.max(x.end,S.t+x.end-x.start)]);
  }
  for(const a of [...S.vehicles,...S.trailers,...S.machines])if(a.city===city&&a.status==='service'&&['bundle','svc','component','pneu'].includes(a.svcKind)&&!running.has(a.id))spans.push([S.t,a.until]);
  const events=[[start,1],[end,-1]];
  for(const [a,b] of spans)if(a<end&&b>start){events.push([Math.max(start,a),1],[Math.min(end,b),-1]);}
  let count=0;for(const [,d] of events.sort((a,b)=>a[0]-b[0]||a[1]-b[1])){count+=d;if(count>cap)return false;}return true;
}
function suggestWorkshopSlot(kind,id,tasks,start=S.t+1,exclude=null,forecast=false){
  const a=serviceAsset(kind,id);if(!a)return null;
  const city=contractServiceCity(a,tasks),q=bundleQuote(kind,id,tasks,{planning:true,start,exclude,city});if(q.error)return null;
  const dur=Math.ceil(q.minutes/15)*15;
  if(a.status==='service')start=Math.max(start,a.until||S.t);
  const v=kind==='vehicle'?a:kind==='trailer'&&a.on?V(a.on):null;
  if(v){const ready=projectVehicleReady(v,P(v.drv));
    if(ready)start=Math.max(start,ready.ready+homeTravel(v,ready.from,P(v.drv),0,city));
  }
  let fallback=null;
  for(let t=Math.ceil(Math.max(start,S.t+1)/15)*15;t<=S.t+30*1440;t+=15){
    // Pri skladových dieloch počká návrh na potvrdenú dodávku, nie na fiktívny nákup.
    if(!forecast&&q.rows.some(r=>r.source==='stock'&&stockAt(r.sku,t,exclude)<=0))continue;
    if(fallback&&t>fallback.start+1440)return fallback;
    if(!calendarConflict(maintenanceKeys(a),t,t+dur,exclude)&&workshopSlotFree(t,t+dur,exclude,city)){
      const slot={start:t,end:t+dur,city};
      if(contractServiceFree(a,t,t+dur))return slot;
      if(contractReserveAllowed(a)){if(serviceContract(a)?.shift==='three')return slot;fallback??=slot;}
    }
  }return fallback;
}
function saveWorkshopBundle(kind,id,tasks,start,note='',exclude=null){
  if(!Number.isInteger(start)||start<=S.t)return 'Vyberte budúci termín.';
  const a=serviceAsset(kind,id);if(!a)return 'Majetok neexistuje.';
  const city=contractServiceCity(a,tasks),q=bundleQuote(kind,id,tasks,{planning:true,start,exclude,city});if(q.error)return q.error;
  if(!contractServiceFree(a,start,start+Math.ceil(q.minutes/15)*15)&&!contractReserveAllowed(a))return 'Termín zasahuje do zmluvnej zmeny. Vyberte voľný interval alebo mobilný výjazd.';
  return saveCalendar({kind:'service',resource:(kind==='vehicle'?'v:':kind==='trailer'?'t:':'m:')+id,task:'bundle',tasks,source:'local',serviceCity:city,start,end:start+Math.ceil(q.minutes/15)*15,note},exclude);
}
function diagnostic(kind,id){
  const a=serviceAsset(kind,id);if(!a)return [];
  const key=(kind==='vehicle'?'v:':kind==='trailer'?'t:':'m:')+id,rows=[];
  const add=(task,n,wear,left,unit,level,sku=null)=>{
    const plan=calList().filter(x=>calLive(x)&&x.kind==='service'&&x.resource===key&&planTasks(x).some(t=>t.task===task||task.startsWith('tyre:')&&t.task.startsWith('tyre:'))).sort((a,b)=>a.start-b.start)[0];
    const q=plannedMaintenanceQuote(kind,id,task,'local',S.company.hq);
    const rate=workshopRate(a),due=unit==='dní'?a.stk:wear!=null&&wear>=100?S.t:rate>0?S.t+Math.ceil(left/rate*1440):null;
    const projected=due!=null&&due<=S.t+7*1440;
    if(level==='ok'&&projected)level='soon';
    const symptom=level!=='ok'?DIAG_SYMPTOMS[task]||null:null,code=symptom?'SIM-'+task.toUpperCase():null;
    const seasonal=task.startsWith('tyre:')&&isWinter(S.t)&&!winterOk(a);
    const action=task==='service'?(a.cat==='trailer'?'Vykonať pravidelnú údržbu návesu':'Vymeniť olej, filtre a servisnú sadu'):task==='stk'?(a.cat==='trailer'?'Absolvovať STK':'Absolvovať STK a EK'):task.startsWith('tyre:')?(seasonal?'Prezuť na zimné pneumatiky':'Vymeniť sadu pneumatík') :DIAG_ACTIONS[task];
    const priority=level==='critical'?0:level==='ok'?3:task==='stk'||seasonal||wear>=95?1:2;
    const decision=priority===0?'Neodkladné':priority===1?(task==='stk'?'Naplánovať STK':seasonal?'Prezuť':task==='service'?'Vykonať servis':'Vymeniť'):priority===2?'Pripraviť servis':'Zatiaľ nemeníme';
    const reason=task==='stk'?(a.stk<=S.t?'Platnosť už uplynula.':left<=21?'Platnosť čoskoro uplynie.':'STK je platná.'):seasonal?'Letné pneumatiky v zimnom období.':priority===0?'Prekročený kritický limit.':wear>=100?'Vyčerpaná modelová životnosť.':priority===1?'Blíži sa koniec modelovej životnosti.':priority===2?(projected?'Odhad vyčerpania životnosti do 7 dní.':'Opotrebenie sa blíži k hranici výmeny.'):'Životnosť ešte nevyžaduje výmenu.';
    rows.push({task,n,wear,left,unit,level,priority,decision,action,reason,sku,due,rate,code,symptom,stock:sku?stockAvailable(sku):0,incoming:sku?stockIncoming(sku):0,reserved:sku?stockReserved(sku):0,plan:plan?{id:plan.id,start:plan.start,status:plan.status,place:plan.place,reason:plan.reason}:null,cash:q.cash,minutes:q.minutes});
  };
  const w=wearOf(a);add('service',a.cat==='trailer'?'Pravidelná údržba návesu':'Olej a filtre – pravidelný servis',w,serviceDue(a),a.cat==='machine'?'mth':'km',w>=100?'critical':w>=80?'soon':'ok','part:'+a.cat+':service');
  for(const c of componentRows(a))add(c.key,c.n,c.wear,c.left,a.cat==='machine'?'mth':'km',c.wear>=110?'critical':c.wear>=85?'soon':'ok','part:'+a.cat+':'+c.key);
  if(a.tyres){
    const w=tyreWear(a),season=isWinter(S.t)&&!winterOk(a),type=season?'zimne':a.tyres.type;
    add('tyre:'+type,season?'Zimné pneumatiky – sezónna výmena':'Pneumatiky – '+D.TYRES[type],w,Math.max(0,D.OPS[a.cat].tyreLife*(a.tyres.life||1)*(1-w/100)),'km',w>=100?'critical':w>=85||season?'soon':'ok','tyre:'+a.cat+':'+type);
    const days=(a.stk-S.t)/1440;add('stk',a.cat==='trailer'?'STK':'STK a EK',null,Math.max(0,Math.ceil(days)),'dní',days<=0?'critical':days<=21?'soon':'ok');
  }
  return rows.sort((a,b)=>a.priority-b.priority||(b.wear??0)-(a.wear??0));
}
// Garážmajster: žiadosť je návrh, nie rezervácia, objednávka ani platba.
function garageState(){
  const w=workshopState();
  return w.garage||(w.garage={requests:[],last:null});
}
function garageStaff(){return S.staff.filter(p=>p.role==='office'&&p.job==='garazmajster');}
function garageAvailable(){return officeDuty('garazmajster');}
function garageInfo(){
  const g=garageState(),staff=garageStaff(),available=garageAvailable();
  return {staff,available,last:g.last,requests:g.requests,pending:g.requests.filter(r=>r.status==='pending').length};
}
function garageKind(resource){return {v:'vehicle',t:'trailer',m:'machine'}[resource.split(':')[0]];}
function garageRows(resource){
  const a=calResource(resource);if(!a||a.networkVisit||a.status==='service'||a.fieldUntil>S.t)return [];
  return diagnostic(garageKind(resource),a.id).filter(r=>r.priority<=2&&!r.plan&&!(r.task.startsWith('tyre:')&&a.stored?.[r.task.split(':')[1]]&&r.wear<95&&a.tyres.type!==r.task.split(':')[1]));
}
function garageEstimate(resource,rows){
  const a=calResource(resource),kind=garageKind(resource);
  if(!a||!rows.length)return null;
  const clerk=warehouseClerkInfo(),managed=clerk.enabled&&clerk.staff.length>0&&!serviceContract(a)&&!maintenancePlantRoot(a);
  // Skladník dostane iba schválený plán; návrh odhaduje dodanie, nič neobjednáva.
  const tasks=rows.map(r=>({task:r.task,source:r.sku&&managed?'stock':r.sku&&!serviceContract(a)&&!maintenancePlantRoot(a)?'auto':'local'}));
  let earliest=S.t+1,unconfirmed=0;
  for(const r of rows){
    if(!r.sku||!managed)continue;
    if(stockAt(r.sku,earliest)>0)continue;
    const inbound=workshopState().orders.filter(o=>o.sku===r.sku&&o.status==='ordered').sort((a,b)=>a.eta-b.eta);
    const delivery=inbound.find(o=>stockAt(r.sku,o.eta)>0);
    if(delivery){earliest=Math.max(earliest,delivery.eta);continue;}
    const partner=warehouseClerkPartner(r.sku,S.t);
    if(partner){earliest=Math.max(earliest,S.t+60+partner.hours*60);unconfirmed++;}
  }
  earliest=Math.ceil(earliest/15)*15;
  const q=bundleQuote(kind,a.id,tasks,{planning:true,start:earliest});
  if(q.error)return {error:q.error};
  const slot=suggestWorkshopSlot(kind,a.id,tasks,earliest,null,true);
  // Zimná pohotovosť má vlastné obmedzenia v kalendári; žiadosť nezmizne.
  const keys=maintenanceKeys(a),winter=keys.some(k=>k.startsWith('v:')&&winterBound(calResource(k)));
  return {tasks,earliest,unconfirmed,slot:winter?null:slot,q,managed,winter,city:contractServiceCity(a,tasks),
    manualReturn:!maintenancePlantRoot(a)&&(kind==='machine'||kind==='trailer'&&!a.on)&&a.city!==S.company.hq};
}
function garageRequestDetails(id){
  const r=garageState().requests.find(x=>x.id===id);
  if(!r||r.status!=='pending')return null;
  const rows=garageRows(r.resource).filter(x=>r.tasks.some(y=>y.task===x.task));
  if(!rows.length)return {r,rows,estimate:null};
  return {r,rows,estimate:garageEstimate(r.resource,rows)};
}
function scheduleGarageRepairs(g){
  let planned=0;
  const pending=g.requests.filter(r=>r.status==='pending').sort((a,b)=>a.priority-b.priority||a.created-b.created);
  for(const r of pending){
    const a=calResource(r.resource);
    if(!a||a.status==='delivery')continue;
    const e=garageRequestDetails(r.id)?.estimate;
    if(!e?.slot||e.manualReturn||e.q.total>S.money){
      r.autoIssue=e?.error||(e?.manualReturn?'Treba zabezpečiť presun do dielne.':e?.slot?'Chýbajú peniaze na servis.':'Čaká na voľný termín.');
      continue;
    }
    const err=approveGarageRequest(r.id,e.slot.start);
    if(err){r.autoIssue=err;continue;}
    delete r.autoIssue;r.automatic=true;planned++;
  }
  if(planned)emit('info','Garážmajster naplánoval servis pre '+planned+' ks techniky.');
}
function runGarageMaster(){
  const staff=garageAvailable(),g=garageState();
  if(!staff.length)return 'Garážmajster nie je k dispozícii.';
  const assets=[...S.vehicles.map(a=>['v:',a]),...S.trailers.map(a=>['t:',a]),...S.machines.map(a=>['m:',a])];
  // Zrušené / vyriešené návrhy sa už nedajú schváliť. Návrh sa nesmie duplikovať.
  const wanted=new Map(assets.map(([k,a])=>[k+a.id,garageRows(k+a.id)]));
  let added=0;
  for(const r of g.requests.filter(r=>r.status==='pending')){
    const rows=wanted.get(r.resource)||[];
    if(!rows.length){r.status='obsolete';r.finished=S.t;continue;}
    const tasks=rows.map(x=>({task:x.task,priority:x.priority}));
    if(JSON.stringify(r.tasks)!==JSON.stringify(tasks)||r.suggestedStart!=null&&r.suggestedStart<=S.t){
      const e=garageEstimate(r.resource,rows);r.suggestedStart=e?.slot?.start??null;r.estimate=e?.q?.total??null;
    }
    r.tasks=tasks;r.priority=Math.min(...rows.map(x=>x.priority));
  }
  const eligible=[...wanted].filter(([,rows])=>rows.length).sort((a,b)=>a[1][0].priority-b[1][0].priority);
  for(const [resource,rows] of eligible){
    if(g.requests.some(r=>r.resource===resource&&r.status==='pending'))continue;
    const declined=g.requests.find(r=>r.resource===resource&&r.status==='declined'&&S.t-r.finished<7*1440);
    // Odmietnutá žiadosť sa znovu objaví po 7 dňoch, skôr len pri novom alebo zhoršenom neodkladnom úkone.
    if(declined&&!rows.some(x=>x.priority===0&&!declined.tasks.some(y=>y.task===x.task&&y.priority===0)))continue;
    const p=staff[added%staff.length],e=garageEstimate(resource,rows);
    g.requests.unshift({id:nid(),suggestedStart:e?.slot?.start??null,estimate:e?.q?.total??null,resource,name:calResourceName(resource),created:S.t,author:p.id,authorName:p.n,status:'pending',priority:rows[0].priority,tasks:rows.map(x=>({task:x.task,priority:x.priority}))});
    added++;
  }
  g.requests=g.requests.filter((r,i)=>r.status==='pending'||i<200);
  g.last={t:S.t,checked:assets.length,added};
  if(S.auto?.maint!==false)scheduleGarageRepairs(g);
  else if(added)emit('warn','Garážmajster: '+added+' nových žiadostí o servis na schválenie.');
  return '';
}
function declineGarageRequest(id){
  const r=garageState().requests.find(x=>x.id===id);
  if(!r||r.status!=='pending')return 'Žiadosť už nie je otvorená.';
  r.status='declined';r.finished=S.t;return '';
}
function approveGarageRequest(id,start,acceptedTasks=null){
  const detail=garageRequestDetails(id);
  if(!detail)return 'Žiadosť už nie je otvorená.';
  const {r,rows}=detail,a=calResource(r.resource);
  if(!a||!rows.length)return 'Úkony už nie sú potrebné alebo sú naplánované. Spustite kontrolu znova.';
  if(acceptedTasks!=null&&(!Array.isArray(acceptedTasks)||acceptedTasks.length!==rows.length||rows.some(x=>!acceptedTasks.includes(x.task))))return 'Odporúčania sa zmenili. Otvorte žiadosť ešte raz.';
  const e=detail.estimate;
  if(!e||e.error)return e?.error||'Nie je možné naceniť úkony.';
  if(!Number.isInteger(start)||start<e.earliest||start<=S.t||start>S.t+30*1440)return 'Vyberte termín po '+fmtT(e.earliest)+' a najviac 30 dní dopredu.';
  const slot=suggestWorkshopSlot(garageKind(r.resource),a.id,e.tasks,start,null,true);
  if(!slot||slot.start!==start)return slot?'Najbližší voľný termín je '+fmtT(slot.start)+'.':'Nie je voľný termín do 30 dní.';
  const old=new Set(calList().map(x=>x.id));
  const err=saveWorkshopBundle(garageKind(r.resource),a.id,e.tasks,start,'Garážmajster: '+r.authorName);
  if(err)return err;
  r.planId=calList().find(x=>!old.has(x.id))?.id;r.status='approved';r.finished=S.t;r.start=start;r.estimate=e.q.total;
  return '';
}
function maintenanceQuote(kind,id,task='service',source='auto',city=null){
  const a=serviceAsset(kind,id);if(!a)return {error:'Majetok neexistuje.'};
  if(task!=='service'&&!assetComponentKeys(a).includes(task))return {error:'Nevhodný komponent.'};
  const c=D.CATS[a.cat],d=COMP_DEFS[task];city=city||a.city;
  const branchFactor=baseHasSvc(city)?([1,.85,.75,.6][branchCampusService(city)]||.85):1;
  const perk=S.company.perks?.dielna ? .75 : 1;
  const full=task==='service'?round(c.svcCost*(.75+wearOf(a)/200)*perk*branchFactor*hqSvc(city),10):money2(c.svcCost*d.price*hqSvc(city));
  const localPart=money2(full*.60),labour=money2(full-localPart);
  const kit=sourceKit('part:'+a.cat+':'+task,source,city,localPart);
  if(kit.error)return kit;
  const minutes=Math.max(1,Math.round((task==='service'?c.svcH:d.h)*60*hqSvcTime(city)));
  return {task,kit,labour,total:money2(kit.unit+labour),cash:money2(kit.cash+labour),minutes:minutes+kit.lead,workMin:minutes,lead:kit.lead};
}
function workshopEntry(a,task,q){
  const w=workshopState(),row={id:nid(),aid:a.id,a:a.plate||assetName(a),task,partner:q.kit?.partner||'local',start:S.t,end:S.t+q.minutes,price:q.total,cash:q.cash,status:'running'};
  w.history.unshift(row);w.history=w.history.filter((x,i)=>x.status==='running'||i<400);return row.id;
}
function finishWorkshop(a){
  const row=workshopState().history.find(x=>x.id===a.workshopJob);
  if(row){row.status='done';row.end=S.t;}
  delete a.workshopJob;
}
function replaceComponent(a,key,life=1,supplier='local'){
  ensureComponents(a)[key]={at:meterOf(a),used:0,life,supplier};
}
// Núdzová oprava v teréne po prekročení životnosti. Nerezervuje ani nevydáva fiktívny skladový diel.
function fieldRepair(a,p=null,job=null,site=null){
  if(a.fieldUntil>S.t)return true;
  const c=criticalComponent(a);if(!c)return false;
  const d=COMP_DEFS[c.key],price=money2(D.CATS[a.cat].svcCost*d.price*1.40),minutes=d.h*60;
  post('servis','Núdzová oprava – '+(a.plate||assetName(a))+': '+c.n,-price);
  logCost(a,'servis','núdzová výmena – '+c.n,price);
  if(p)p.cost+=price;if(job){job.cost+=price;ecoData(job).other+=price;}if(site)ecoData(site).other+=price;
  replaceComponent(a,c.key);a.fieldUntil=S.t+minutes;
  const w=workshopState(),row={id:nid(),aid:a.id,a:a.plate||assetName(a),task:'Núdzová výmena – '+c.n,partner:'local',start:S.t,end:a.fieldUntil,price,cash:price,status:'field'};
  w.history.unshift(row);if(w.history.length>400)w.history=w.history.filter((x,i)=>i<400||x.status==='running');
  emit('bad',(a.plate||assetName(a))+': '+c.n+' – núdzová oprava do '+fmtT(a.fieldUntil)+'.');
  if(job)job.pause={left:minutes,label:'Núdzová oprava – '+c.n};
  return true;
}

/* ---------- prevádzkové náklady: palivo, mýto, pneumatiky ---------- */
const isWinter = t => [10, 11, 0, 1, 2].includes(date(t).getUTCMonth());
const winterOk = a => !a.tyres || a.tyres.type !== 'letne';
const tyreWear = a => a.tyres ? (a.tyres.wearKm??a.tyres.km) / (D.OPS[a.cat].tyreLife*(a.tyres.life||1)) * 100 : 0;
/* ---------- štatistiky výkonu: v = vozidlá/stroje [výnos, náklady, km, jazdy, meškania], p = ľudia [výnos, jazdy, meškania, hodiny], k = druh zákazky [výnos, počet], r = trasy [výnos, počet] ---------- */
function perfAdd(g, key, i, amt, mk) {
  if (key == null || !amt) return;
  S.perf = S.perf || { v: {}, p: {}, k: {}, r: {} };
  const G = S.perf[g] = S.perf[g] || {}, m = mk || monthKey(S.t);
  const row = ((G[key] = G[key] || {})[m] = G[key][m] || [0, 0, 0, 0, 0]);
  row[i] = Math.round((row[i] + amt) * 100) / 100;
}
function perfRoute(o, pay) {
  S.perf = S.perf || { v: {}, p: {}, k: {}, r: {} };
  const R = S.perf.r = S.perf.r || {}, key = o.from + '>' + o.to;
  const r = R[key] = R[key] || [0, 0, 0]; r[0] += pay; r[1]++; r[2] = S.t;
  const keys = Object.keys(R);
  if (keys.length > 400) keys.sort((a, b) => R[a][0] - R[b][0]).slice(0, 100).forEach(k => delete R[k]);
}
function logCost(a, k, txt, amt, extra) {
  if (a && amt) perfAdd('v', a.id, 1, amt);
  S.costLog = S.costLog || [];
  S.costLog.unshift(Object.assign({ t: S.t, k, aid: a ? a.id : null, kind: a ? (a.cat === 'trailer' ? 'trailer' : a.cat === 'machine' ? 'machine' : 'vehicle') : null, a: a ? (a.plate || assetName(a)) : '', txt, amt: Math.round(amt * 100) / 100 }, extra || {}));
  if (S.costLog.length > 800) S.costLog.length = 800;
  if (a) { a.cost = a.cost || {}; a.cost[k] = (a.cost[k] || 0) + amt; }
}
function fuelPerKm(v, loaded) {
  const m = model(v); let f = m.f;
  if (v.trl) f += loaded ? (model(T(v.trl))?.drawbar?6:4) : (model(T(v.trl))?.drawbar?3:1.5);
  return f / 100;
}
function tollRates(v) {
  const o = D.OPS[v.cat];
  const f = model(v).tollF || 1, t = v.trl ? (v.cat==='tractor'?o.tollTrailer:o.toll.map(x=>x*1.35)) : o.toll;
  return f === 1 ? t : t.map(x => x * f);
}
function tollFor(v, r) {
  const t = tollRates(v);
  let sum = r.byCls[2] * t[0] + r.byCls[1] * t[1];
  for (const c in r.byC || {}) { if (c === 'SK') continue; const f = D.COUNTRIES[c]?.toll || D.TRANSIT_TOLLS[c] || [1,.5]; sum += (r.byC[c][2] * f[0] + r.byC[c][1] * f[1]) * t[0]; }
  return sum;
}
const tollKmOf = r => Object.values(r.byC || {}).reduce((a, x) => a + x[1] + x[2], 0) || r.byCls[1] + r.byCls[2];
function refuel(v, place, delta) {
  const m = model(v);
  if (m.ev) return 0;
  const liters = D.OPS[v.cat].tank - v.fuel;
  if (liters < 1) return 0;
  const price = Math.round((fuelPrice() + delta) * (m.lng ? 0.72 : 1) * 1000) / 1000, amt = liters * price;
  S.fuel.monthL = (S.fuel.monthL || 0) + liters;
  S.money -= amt;
  ledgerAdd({ t: S.t, cat: 'palivo', txt: `Tankovanie ${v.plate} – ${place}, ${Math.round(liters)} l × ${price.toFixed(3).replace('.', ',')} €`, amt: -Math.round(amt * 100) / 100 });
  logCost(v, 'palivo', place, amt, { l: Math.round(liters * 10) / 10, price });
  v.fuel = D.OPS[v.cat].tank;
  return amt;
}

/* ---------- financie ---------- */
const LEDGER_CAT = { 'trzby-lety':'Tržby – letenky', 'trzby-vlaky':'Tržby – železničné cestovné', 'trzby-autobusy':'Tržby – autobusové lístky','trzby-mhd':'Tržby – objednaná MHD', materialy:'Materiál a spracovanie', 'trzby-materialy':'Tržby – predaj materiálu', 'investicie-materialy':'Investície do materiálových prevádzok', 'trzby-prenajom': 'Tržby – prenájom techniky', 'trzby-zimna': 'Tržby – zimná údržba', prenajom: 'Prenájom a parkovné', dane: 'Dane', vklad: 'Vklad', 'dotacia-rozvoj': 'Štátna podpora rozvoja', 'trzby-preprava': 'Tržby – prepravy', 'trzby-stavby': 'Tržby – stavby', 'trzby-projekty': 'Tržby – projekty', najomne: 'Nájomné', subdodavky: 'Subdodávky', pozemky: 'Pozemky', uver: 'Úvery – čerpanie', splatka: 'Splátky úverov', uroky: 'Úroky', zabezpeka: 'Zábezpeky do súťaží', palivo: 'Palivo a energia', myto: 'Mýto', mzdy: 'Mzdy', servis: 'Servis a opravy', stk: 'STK a EK', poistenie: 'Poistenie', leasing: 'Leasing', nakup: 'Nákup majetku', predaj: 'Predaj majetku', pokuty: 'Zmluvné pokuty', ostatne: 'Ostatné' };
const monthKey = t => { const d = date(t); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); };
// Bounded daily aggregate keeps 30-day reporting correct even when the detailed
// 600-entry transaction log rolls over. Legacy saves recover the known log only.
const ledgerDay=t=>Math.floor((t+360)/1440);
function addLedgerDay(days,e){
  if(e.cat==='vklad')return;
  const k=ledgerDay(e.t),d=days[k]||(days[k]={by:{},inc:0,exp:0});
  d.by[e.cat]=round((d.by[e.cat]||0)+e.amt,0.01);
  if(e.amt>0)d.inc=round(d.inc+e.amt,0.01);else d.exp=round(d.exp+e.amt,0.01);
}
function ledgerDays(){
  if(!S.dailyLedger){S.dailyLedger={};for(const e of S.ledger)addLedgerDay(S.dailyLedger,e);}
  return S.dailyLedger;
}
function ledgerWindow(n=30){
  const cur=ledgerDay(S.t),days=ledgerDays(),by={};let inc=0,exp=0;
  for(const [k,d] of Object.entries(days))if(+k>=cur-n+1&&+k<=cur){
    inc+=d.inc;exp+=d.exp;for(const [cat,amt] of Object.entries(d.by))by[cat]=(by[cat]||0)+amt;
  }
  return {by,inc,exp};
}
function ledgerAdd(e) {
  const days=ledgerDays();addLedgerDay(days,e);
  const cutoff=ledgerDay(S.t)-34;for(const k of Object.keys(days))if(+k<cutoff)delete days[k];
  S.ledger.unshift(e); if (S.ledger.length > 600) S.ledger.length = 600;
  S.monthly = S.monthly || {}; const k = monthKey(e.t); const m = S.monthly[k] = S.monthly[k] || {};
  m[e.cat] = Math.round(((m[e.cat] || 0) + e.amt) * 100) / 100;
}
function post(cat, txt, amt) { S.money += amt; ledgerAdd({ t: S.t, cat, txt, amt: Math.round(amt * 100) / 100 }); }
function cost(cat, amt) { S.money -= amt; S.acc[cat] = (S.acc[cat] || 0) + amt; }
function flushAcc() {
  const names = { palivo: 'Palivo a energia – denný súhrn', myto: 'Mýto – denný súhrn', mzdy: 'Mzdy – denný podiel' };
  for (const k in S.acc) if (S.acc[k] > 0.5) { ledgerAdd({ t: S.t - 1, cat: k, txt: names[k] || k, amt: -Math.round(S.acc[k] * 100) / 100 }); }
  S.acc = {};
}
const repMult = () => (0.9 + S.rep / 500) * (S.diff ? diff().price : 1) * (1 + (S.company && S.company.campus ? campusPay() : 0));

/* ---------- trh: zákazky, stavby, uchádzači, bazár ---------- */
function clientName(city) { const k = CITY[city] && CITY[city].kraj; if (k && D.COUNTRIES[k] && k !== 'SK' && !SK_KRAJE.includes(k)) return pick(INTL_PREFIX) + ' ' + cn(city).split(' ')[0] + ' ' + pick(D.COUNTRIES[k].suf); return pick(D.CLIENT_PREFIX) + ' ' + cn(city).split(' ')[0] + ' ' + pick(D.CLIENT_SUFFIX); }
const INTL_PREFIX = ['Euro', 'Trans', 'Logistik', 'Agro', 'Auto', 'Food', 'Metal', 'Pack', 'Chem', 'Bau', 'Retail', 'Pharma', 'Paper', 'Steel'];
const countryOf = id => { const k = CITY[id] && CITY[id].kraj; return SK_KRAJE.includes(k) ? 'SK' : k; };
// Trh MKD zahŕňa vývoz, dovoz a prepravu medzi rôznymi zahraničnými štátmi.
function genIntlOrder(){
  const {cargo,vehicle}=pickFreightCargo(true);if(!cargo)return false;
  const max=cargo.intlMax||Math.min(cargo.eq==='express'?750:2200,cargo.maxKm?cargo.maxKm*1.8:2200);
  const min=40;let pair=null;
  const fleetCity=vehicle?.city,ports={CY:['CY-LIM','GR-PIR'],IE:['IE-ROS','FR-CER'],MT:['MT-MLA','IT-POZ']};
  const counts={};
  for(const o of S.market.orders)if(o.intl)for(const cc of o.cc||[])counts[cc]=(counts[cc]||0)+1;
  const countries=Object.keys(D.COUNTRIES).filter(c=>c!=='SK'&&(!ports[c]||!cargo.adr&&km(...ports[c])<=max)).sort((a,b)=>(counts[a]||0)-(counts[b]||0)||a.localeCompare(b));
  const missing=countries.filter(c=>!counts[c]);
  for(let n=0;n<8&&!pair;n++){
    let from,to,mode=rnd();
    if(n<3&&countries.length&&(mode<.24||n===0&&missing.length&&mode<.67)){
      // Countries without offers receive priority, with valid ferry gateways for island states.
      const floor=counts[countries[0]]||0,least=missing.length?missing:countries.filter(c=>(counts[c]||0)<=floor+1);
      const target=pick(least),pool=FOREIGN_CITIES.filter(c=>c[4]===target);
      from=pick(pool)?.[0];
      if(from)to=freightCity(from,FOREIGN_CITIES.concat(SK_CITIES).filter(c=>c[4]!==target),min,max);
      if(!to&&ports[target])[from,to]=ports[target];
      if(to&&rnd()<.5)[from,to]=[to,from];
    }else if(fleetCity&&CITY[fleetCity]&&(n===0||rnd()<.55)){
      from=CITY[fleetCity].base||fleetCity;
      if(isForeign(from)){
        const home=S.company.hq;
        to=from!==home&&countryOf(from)!==countryOf(home)&&km(from,home)>=min&&km(from,home)<=max&&rnd()<.65?home:freightCity(from,SK_CITIES,min,max);
        if(!to)to=freightCity(from,FOREIGN_CITIES.filter(c=>c[4]!==countryOf(from)),min,max);
      }else to=freightCity(from,FOREIGN_CITIES,min,max);
    }else if(mode<.45){from=domesticOrigin(cargo);to=freightCity(from,FOREIGN_CITIES,min,max);}
    else if(mode<.90){to=rnd()<.42?pick(baseCities().filter(x=>CITY[x]&&!isForeign(x))):wCity();from=freightCity(to,FOREIGN_CITIES,min,max);}
    else {from=pick(FOREIGN_CITIES)[0];to=freightCity(from,FOREIGN_CITIES.filter(c=>c[4]!==countryOf(from)),min,max);}
    if(from&&to&&countryOf(from)!==countryOf(to)&&!freightDuplicate(cargo,from,to)&&(!cargo.adr||!(route(from,to).ferries||[]).length))pair={from,to};
  }
  if(!pair)return false;
  return publishFreight(cargo,vehicle,pair.from,pair.to,true,null);
}
function buyEuLicense() {
  if (!unlocked('mkd')) return lockMsg('mkd');
  if (S.company.euLicense) return 'Licenciu už máte.';
  if (S.company.euLicensePending) return 'Žiadosť sa vybavuje.';
  if (S.money < D.EU_LICENSE.price) return 'Nedostatok peňazí.';
  post('ostatne', 'Licencia Spoločenstva – správny poplatok, odborná spôsobilosť a finančná spoľahlivosť', -D.EU_LICENSE.price);
  S.company.euLicensePending = S.t + D.EU_LICENSE.days * 1440;
  emit('info', `Žiadosť o licenciu Spoločenstva podaná. Vydanie do ${fmtDate(S.company.euLicensePending)}.`);
  return '';
}
function vehicleClassFor(eq, w) {
  if (eq === 'express') return w <= 0.5 ? 'car' : 'van';
  if (eq === 'tipper') return 'tipper';
  if (eq === 'lowbed') return 'lowbed';
  if (w <= 1.2 && eq !== 'curtain') return 'van';
  if (w <= 3.5) return 'c75';
  if (w <= 6) return 'c12';
  return 'tractor';
}
const LOWBED_ITEMS = [['Rýpadlo CAT 336', 36], ['Rýpadlo Komatsu PC290', 30], ['Dozér Komatsu D61', 19], ['Valec Hamm H13i', 13], ['Kolesový nakladač Volvo L120H', 20], ['Rýpadlo-nakladač JCB 3CX', 8], ['Minirýpadlo Kubota KX080', 8], ['Grejder CAT 140', 18], ['Vibračný valec Bomag BW 213', 14], ['Pásové rýpadlo Liebherr R 945', 46]];
const SEASON_SITES = [0.35, 0.4, 0.75, 1.1, 1.25, 1.25, 1.2, 1.2, 1.15, 1, 0.7, 0.4];
const SEASON_RATE = [0.9, 0.9, 0.97, 1.05, 1.1, 1.1, 1.08, 1.08, 1.05, 1, 0.95, 0.9];
const seasonSites = () => SEASON_SITES[date(S.t).getUTCMonth()];
const seasonRate = () => SEASON_RATE[date(S.t).getUTCMonth()];
function season() { const m = date(S.t).getUTCMonth(); return [11, 0, 1].includes(m) ? { k: 'zima', n: 'Zima', d: 'Stavebná sezóna stojí – menej prác pre stroje, nižšie sadzby. Rastie dopyt po posypovom materiáli a zimnej údržbe ciest.' } : [2, 3, 4].includes(m) ? { k: 'jar', n: 'Jar', d: 'Stavebná sezóna sa rozbieha – pribúda prác pre stroje a sklápače.' } : [5, 6, 7].includes(m) ? { k: 'leto', n: 'Leto', d: 'Vrchol stavebnej sezóny – najviac prác a najlepšie sadzby.' } : { k: 'jesen', n: 'Jeseň', d: 'Stavby sa dokončujú pred zimou. Správy ciest vypisujú zimnú údržbu.' }; }
const peakOf = c => { const p = D.PEAKS[c.id]; return p && p[0].includes(date(S.t).getUTCMonth()) ? p : null; };
function freightGroup(o){
  const c=D.CI[o.cargo];if(c?.group)return c.group;
  if(o.adr)return 'adr';
  return ({express:'express',reefer:'chilled',tipper:'bulk',lowbed:'machines',curtain:'industry',dry:'retail'})[o.eq]||'retail';
}
function weightedPick(list,weight){
  let total=0;const rows=list.map(x=>{const w=Math.max(0,weight(x)||0);total+=w;return [x,w];});
  if(!rows.length||!total)return null;
  let r=rnd()*total;
  for(const [x,w] of rows){r-=w;if(r<=0&&w>0)return x;}
  return rows.at(-1)[0];
}
function intlCargo(c){return c.intlMax>0||['express','dry','curtain','reefer'].includes(c.eq)&&!c.grade;}
function pickFreightCargo(intl){
  let pool=D.CARGO.filter(c=>(!c.winter||isWinter(S.t))&&(!intl||intlCargo(c)));
  let vehicle=null;
  // Časť ponúk vychádza z aktuálnej flotily, nezávisle od existujúcej kapacity vodičov.
  const units=S.vehicles.filter(v=>v.city&&CITY[v.city]&&(intl||!isForeign(v.city)));
  if(units.length&&rnd()<.42){
    const v=pick(units),e=equipOf(v);
    const fit=pool.filter(c=>e.eq.includes(c.eq)&&e.pay>=c.w[0]&&(!c.adr||v.adr)&&
      (c.eq!=='lowbed'||v.cat==='tractor'&&e.trailer&&(!(model(e.trailer).needHeavy||c.w[0]>40)||model(v).heavy)));
    if(fit.length){pool=fit;vehicle=v;}
  }
  const counts={},groups={},sizes={};
  for(const c of pool)sizes[c.group]=(sizes[c.group]||0)+1;
  for(const o of S.market.orders)if(!!o.intl===intl&&!o.contractId&&!o.projectId&&!o.worldId){
    counts[o.cargo]=(counts[o.cargo]||0)+1;
    const g=freightGroup(o);groups[g]=(groups[g]||0)+1;
  }
  const cargo=weightedPick(pool,c=>(peakOf(c)?.[1]||1)/((1+(counts[c.id]||0)*1.8)*Math.sqrt(1+(groups[c.group]||0))*Math.sqrt(sizes[c.group]||1)));
  return {cargo,vehicle};
}
function freightCity(origin,pool,min,max){
  if(!CITY[origin])return null;
  const a=CITY[origin],rows=pool.filter(c=>c[0]!==origin&&hv([a.lon,a.lat],[c[2],c[3]])<=max);
  for(let i=0;i<16&&rows.length;i++){
    const c=weightedPick(rows,c=>Math.pow(Math.max(1,c[5]),.52)*marketFreightIndex(c[0])/(1+hv([a.lon,a.lat],[c[2],c[3]])/Math.max(60,max*.45)));
    if(!c)break;rows.splice(rows.indexOf(c),1);
    const d=km(origin,c[0]);if(Number.isFinite(d)&&d>=min&&d<=max)return c[0];
  }
  return null;
}
function domesticOrigin(cargo,vehicle){
  if(vehicle?.city&&CITY[vehicle.city]&&!isForeign(vehicle.city))return CITY[vehicle.city].base||vehicle.city;
  const hubs=(cargo.hubs||[]).filter(x=>CITY[x]&&!isForeign(x));
  const own=S.vehicles.filter(v=>v.city&&CITY[v.city]&&!isForeign(v.city)).map(v=>CITY[v.city].base||v.city).concat(baseCities().filter(x=>CITY[x]&&!isForeign(x)));
  if(hubs.length&&rnd()<.55)return pick(hubs);
  return own.length&&rnd()<.42?pick(own):wCity();
}
function freightDuplicate(c,from,to){return S.market.orders.some(o=>o.cargo===c.id&&o.from===from&&o.to===to&&!o.contractId&&!o.projectId);}
function freightMaterial(c,from){
  const type=c.facility||(c.id==='gravel'?'quarry':c.id==='sand'?'gravel':null);
  if(!type)return null;
  const grade=c.grade||(c.id==='sand'?'sand':'stone32');
  const f=D.MATERIAL_SITES.filter(x=>x.type===type&&availableMaterial(x,grade)>=c.w[0]).sort((a,b)=>facilityDistance(a,from)-facilityDistance(b,from))[0];
  if(!f)return null;
  return {from:f.node,materialSiteId:f.id,grade,materialPrice:0,transportOnly:true};
}
function publishFreight(cargo,vehicle,from,to,intl,material){
  const distance=km(from,to);if(!Number.isFinite(distance)||distance<10)return false;
  let hi=cargo.w[1],title=cargo.n,w;
  if(vehicle){const e=equipOf(vehicle);hi=Math.min(hi,e.pay);if(cargo.eq==='lowbed'&&!model(vehicle).heavy)hi=Math.min(hi,40);}
  if(material)hi=Math.min(hi,19.5);
  if(material)hi=Math.min(hi,availableMaterial(materialSite(material.materialSiteId),material.grade));
  if(hi<cargo.w[0])return false;
  if(cargo.id==='machine'){
    const items=LOWBED_ITEMS.filter(x=>x[1]>=cargo.w[0]&&x[1]<=hi),it=pick(items);
    if(!it)return false;title='Prevoz: '+it[0];w=it[1];
  }else{
    w=Math.round((cargo.w[0]+rnd()*(hi-cargo.w[0]))*100)/100;
    if(w>=2)w=Math.round(w*10)/10;
    w=Math.max(cargo.w[0],Math.min(hi,w));
  }
  const cls=vehicleClassFor(cargo.eq,w),r=(intl?D.INTL_RATES:D.RATES)[cls];
  if(!r)return false;
  const factor=cargo.eq==='reefer'?(intl?1.15:1.18):cargo.eq==='curtain'?1.05:1;
  let pay=(r[0]+distance*r[1])*factor*(.92+rnd()*.22)*repMult()*(cargo.rate||1);
  if(cargo.adr)pay*=intl?1.3:1.35;
  if(cargo.eq==='lowbed'&&w>38)pay*=1.35;
  if(peakOf(cargo))pay*=peakOf(cargo)[2];
  const rpath=route(from,to),ferries=rpath.ferries||[],sea=ferryPart(rpath);
  // Model ferry freight surcharge and transit time; ADR ferry services are not modelled.
  if(ferries.length&&cargo.adr)return false;
  const spd=cls==='lowbed'?55:(D.CATS[cls]||D.CATS.tractor).spd,h=roadKm(rpath)/spd;
  const dh=Math.ceil(h*1.35+(intl?6:3)+Math.floor(h/8)*11+sea.minutes/60);
  if(!intl)pay*=marketFreightIndex(to);
  pay+=ferryCost(cls,rpath)*1.12;
  const flex=intl&&!ferries.length&&['dry','curtain'].includes(cargo.eq)&&!cargo.adr&&distance>=450&&w>=10&&rnd()<.3;
  const {from:_,...mat}=material||{};
  S.market.orders.push({id:nid(),cargo:cargo.id,title,group:cargo.group,eq:cargo.eq,w,from,to,km:Math.max(1,Math.round(distance)),pay:Math.max(5,round(pay*(flex?.95:1),5)),cls,dh:flex?Math.ceil(distance/D.RAIL.kmh+D.RAIL.wait+24):dh,exp:S.t+(intl?rint(360,1440):rint(240,960)),peak:!!peakOf(cargo),client:clientName(intl&&isForeign(to)?to:from),adr:!!cargo.adr,...mat,...(intl?{intl:true,cc:[countryOf(from),countryOf(to)],flex,...(ferries.length?{ferry:true}:{})}:{} )});
  return true;
}
function genOrder(){
  const {cargo,vehicle}=pickFreightCargo(false);if(!cargo)return false;
  const max=cargo.maxKm||520;
  for(let i=0;i<8;i++){
    let from=domesticOrigin(cargo,i===0?vehicle:null);
    const material=freightMaterial(cargo,from);if(material)from=material.from;else if(cargo.facility||cargo.id==='gravel'||cargo.id==='sand')continue;
    const to=freightCity(from,SK_CITIES,12,max);
    if(to&&!freightDuplicate(cargo,from,to)&&publishFreight(cargo,vehicle,from,to,false,material))return true;
  }
  return false;
}
function freightTargets(){
  const n=S.vehicles.length;
  return {domestic:108+Math.min(52,Math.max(0,n-3)*2),international:72+Math.min(38,Math.max(0,n-3)*2)};
}
function replenishFreight(intl,maxNew=Infinity){
  const targets=freightTargets(),target=intl?targets.international:targets.domestic;
  const count=S.market.orders.filter(o=>!!o.intl===intl&&!o.localKey&&!o.contractId&&!o.projectId&&!o.grp&&!o.lh&&!o.worldId&&o.exp>S.t).length;
  const need=Math.max(0,Math.min(target-count,maxNew));
  let made=0;
  for(let attempts=0;made<need&&attempts<need*5+10;attempts++)if(intl?genIntlOrder():genOrder())made++;
  return made;
}
function installFreightPack(){
  if(S.market.cargoPack>=1)return;
  // Pri migrácii existujúce ponuky, rezervácie, faktúry a jazdy ostávajú bez zmeny.
  replenishFreight(false);replenishFreight(true);S.market.cargoPack=1;
}
function genSite() {
  if (rnd() > seasonSites()) return;
  const k = pick(D.SITE_KINDS), city = wCity();
  const isTip = k.need === 'tipper';
  const units = isTip ? rint(1, 3) : 1;
  const days = rint(k.days[0], k.days[1]), hours = rint(k.hours[0], k.hours[1]);
  const baseRate = isTip ? 58 : ({ excavator: 62, wheeled: 58, backhoe: 45, mini: 40, loader: 66, dozer: 86, roller: 52, crane: 128 }[k.need]||D.MODELS.find(m=>m.cls===k.need)?.rate||60)*(k.attachment?1.20:1);
  const rate = round(baseRate * (0.92 + rnd() * 0.2) * repMult() * seasonRate(), 1);
  // začiatok: najbližší pracovný deň o 7:00 za 1–3 dni
  let st = S.t + rint(1, 3) * 1440; st = st - (minOfDay(st) - 420); while (!isWorkday(st)) st += 1440;
  S.market.sites.push({ id: nid(), kind: k.n, need: k.need, attachment:k.attachment||null, city, units, days, hours, rate, startBy: st, exp: S.t + rint(600, 2200), client: pick(D.BUILDERS) + ' ' + cn(city).split(' ')[0] + ' ' + pick(D.CLIENT_SUFFIX), value: Math.round(rate * hours * days * units) });
}
function genCandidates() {
  S.market.cand = [];
  const pool = [['driver', ['B']], ['driver', ['B', 'C1']], ['driver', ['B', 'C1', 'C']], ['driver', ['B', 'C1', 'C', 'CE']], ['driver', ['B', 'C1', 'C', 'CE']], ['driver', ['B', 'C1', 'C']], ['operator', ['B', 'STROJ']], ['operator', ['B', 'C1', 'C', 'STROJ']], ['operator', ['B', 'C1', 'C', 'STROJ', 'ZER']]];
  const hr = Math.min(2, officeN('personalista'));
  for (let i = 0; i < 8 + hr * 3; i++) { const p = pick(pool); const c = genPerson(p[0], p[1]); if (hr && c.sk < 5 && rnd() < .35 * hr) { c.sk++; c.sal = round(c.sal + 70, 10); } S.market.cand.push(c); }
  const jobs = Object.keys(OFFICE); for (const j of jobs) if (rnd() < .6 + hr * .2) S.market.cand.push(genOffice(j));
}
// inzerát: okamžite privedie uchádzačov na zvolenú pozíciu
const HIRE_POS = { b: ['driver', ['B'], 'Vodič B'], c1: ['driver', ['B', 'C1'], 'Vodič C1'], c: ['driver', ['B', 'C1', 'C'], 'Vodič C'], ce: ['driver', ['B', 'C1', 'C', 'CE'], 'Vodič CE'], stroj: ['operator', ['B', 'STROJ'], 'Strojník'], strojc: ['operator', ['B', 'C1', 'C', 'STROJ'], 'Strojník + vodič C'] };
const adFee = () => officeN('personalista') ? 150 : 300;
function advertise(k) {
  const off = OFFICE[k], pos = HIRE_POS[k]; if (!off && !pos) return 'Neznáma pozícia.';
  S.ads = S.ads || {};
  if ((S.ads[k] || 0) > S.t) return `Inzerát na túto pozíciu už beží. Ďalší môžete podať ${fmtT(S.ads[k])}.`;
  const fee = adFee(); if (S.money < fee) return `Inzerát stojí ${fee} € – nemáte dosť peňazí.`;
  post('ostatne', `Inzerát na pozíciu ${off ? off.n : pos[2]}`, -fee);
  const hr = Math.min(2, officeN('personalista')), n = 3 + hr;
  for (let i = 0; i < n; i++) { const c = off ? genOffice(k) : genPerson(pos[0], pos[1]); if (!off && hr && c.sk < 5 && rnd() < .35 * hr) { c.sk++; c.sal = round(c.sal + 70, 10); } S.market.cand.unshift(c); }
  S.ads[k] = S.t + 2 * 1440;
  emit('ok', `Inzerát zverejnený: ${n} nových uchádzačov na pozíciu ${off ? off.n.toLowerCase() : pos[2]}.`);
  return '';
}
// A single weekly market, with quotas by operational asset class rather than a random mix.
const USED_QUOTAS={car:12,van:10,c75:6,c12:6,tractor:12,tipper:8,trailer:12,drawbar:6,machine:10,bus:14};
function usedModel(u){return u?.kind==='bus'?D.BUS_MODELS[u.model]:D.MI[u?.model];}
function usedCategory(u){const m=usedModel(u);return u?.kind==='bus'?'bus':m?.drawbar?'drawbar':m?.cat;}
function usedOffer(m,kind=null,modelId=m.id){
  const age=rint(2,12),year=date(S.t).getUTCFullYear()-age,isM=m.cat==='machine';
  const odo=isM?rint(age*500,age*1250):m.cat==='car'?rint(age*12000,age*28000):m.cat==='trailer'?rint(age*40000,age*90000):rint(age*30000,age*85000);
  const wear=rint(15,85),body=m.bodies?pick(Object.keys(m.bodies)):null;
  const price=round((m.price+(body?m.bodies[body]:0))*Math.max(.22,.88-age*.065-wear/400),100);
  return {id:nid(),model:modelId,body,year,odo,wear,price,city:wCity(),...(kind?{kind}: {})};
}
function expandUsed(){
  const market=S.market;market.used=Array.isArray(market.used)?market.used:[];
  for(const [cat,quota] of Object.entries(USED_QUOTAS)){
    const pool=cat==='bus'?Object.entries(D.BUS_MODELS).map(([id,m])=>({...m,id})):D.MODELS.filter(m=>cat==='drawbar'?m.drawbar:m.cat===cat&&!m.drawbar);
    // Rotate through distinct models before duplicates; existing listings remain valid on migration.
    const counts=new Map();
    const existing=market.used.filter(u=>usedCategory(u)===cat);
    for(const u of existing)counts.set(u.model,(counts.get(u.model)||0)+1);
    for(let i=existing.length;i<quota;i++){
      const min=Math.min(...pool.map(m=>counts.get(m.id)||0)),m=pick(pool.filter(m=>(counts.get(m.id)||0)===min));
      market.used.push(usedOffer(m,cat==='bus'?'bus':null,m.id));counts.set(m.id,min+1);
    }
  }
  market.usedVersion=3;
}
function genUsed(){S.market.used=[];expandUsed();}

/* ---------- pomocné pre majetok ---------- */
const V = id => S.vehicles.find(x => x.id === id);
const T = id => S.trailers.find(x => x.id === id);
const MA = id => S.machines.find(x => x.id === id);
const P = id => S.staff.find(x => x.id === id);
const J = id => S.jobs.find(x => x.id === id);
const SITE = id => S.sites.find(x => x.id === id);
const model = a => D.MI[a.model];
function assetName(a) { const m = model(a); return m.brand + ' ' + m.model; }
function drawbarTow(v){
  return !!v&&!model(v).special&&(!!model(v).towLight||v.cat==='c12'&&!model(v).ev||v.cat==='tipper'&&(!model(v).eq||model(v).eq.includes('tipper')));
}
function trailerFits(v,t){
  if(!v||!t)return false;const m=model(t);
  if(!m||m.cat!=='trailer')return false;
  if(!m.drawbar)return v.cat==='tractor';
  if(m.light)return !!model(v).towLight&&model(v).towLight>=m.pay;
  if(model(v).towLight)return false;
  if(!drawbarTow(v))return false;
  const eq=v.cat==='tipper'?(model(v).eq||['tipper']):D.BODIES[v.body||'skrina'].eq;
  return m.eq.some(k=>eq.includes(k));
}
function driveLicence(v){return v.trl&&model(T(v.trl))?.drawbar?'CE':D.CATS[v.cat].lic;}
function equipOf(v) {
  const m = model(v);
  if (m.special) return { eq: [], pay: 0 };
  if (v.cat === 'car') return { eq: ['express'], pay: m.pay };
  const t=v.trl&&T(v.trl);
  if (v.cat === 'tractor') {
    if (!t||!trailerFits(v,t)) return { eq: [], pay: 0 };
    return { eq: model(t).eq, pay: model(t).pay, trailer: t };
  }
  let eq=v.cat==='tipper'?(m.eq||['tipper']).slice():(D.BODIES[v.body]||D.BODIES.skrina).eq.slice();
  if (v.cat === 'van') eq = Array.from(new Set(eq.concat(['express'])));
  if (v.cat === 'c12' && v.body === 'plachta') eq.push('mini-machine');
  // The full model payload is offered only for cargo supported by BOTH bodies.

  if(t&&trailerFits(v,t)&&model(t).light)return {eq:['lowbed'],pay:model(t).pay,trailer:t};
  if(t&&trailerFits(v,t))return {eq:eq.filter(k=>model(t).eq.includes(k)),pay:Math.min(v.cat==='tipper'?28:16,m.pay+model(t).pay),trailer:t};
  return {eq,pay:m.pay};
}
function isTipper(v){return !!v&&['tipper','c12','c75','van'].includes(v.cat)&&!v.trl&&equipOf(v).eq.includes('tipper');}
function wearOf(a) {
  const c = D.CATS[a.cat];
  const used = (a.cat === 'machine' ? a.mth : a.odo) - a.svcAt;
  return Math.max(0, Math.min(130, used / (c.svc*(a.svcLife||1)) * 100));
}
const stkOk = a => a.cat === 'machine' || a.stk > S.t;
function personFree(p) { return !p.busy; }
function vehicleIssue(v,returnRental=false) {
  if(v.plantId!=null&&plantAccess!==v.plantId)return 'Pridelené výrobnej prevádzke';
  if(!returnRental&&roadRentalExpired(v))return 'Nájom vypršal – predĺžte ho alebo sa vráťte do sídla.';
  const dedicated=logisticsVehicle(v);if(dedicated&&dedicated.id!==logisticsAccess)return 'Zmluvná flotila: '+dedicated.client;
  if (v.status !== 'idle'&&!(v.status==='plant'&&plantAccess===v.plantId)) return statusText(v);
  if (!v.city) return 'Mimo mesta';
  if(v.fieldUntil>S.t||v.trl&&T(v.trl)?.fieldUntil>S.t)return 'Prebieha núdzová oprava';
  if (!stkOk(v)) return 'Neplatná STK';
  if (v.trl && !stkOk(T(v.trl))) return 'Náves bez platnej STK';
  if (v.trl && ['service','field-service','transport'].includes(T(v.trl).status)) return 'Náves v servise';
  if (v.trl && T(v.trl).status === 'delivery') return 'Náves ešte v dodávke';
  if (wearOf(v) >= 110 || v.trl && wearOf(T(v.trl))>=110) return 'Nutný servis';
  const component=componentIssue(v)||(v.trl?componentIssue(T(v.trl)):'');if(component)return component;
  if (tyreWear(v) >= 125 || (v.trl && tyreWear(T(v.trl)) >= 125)) return 'Nutná výmena pneumatík';
  return '';
}
function statusText(a) {
  if(a.networkVisit)return a.status==='service'?'Zmluvný servis':'Presun do/zo servisu';
  return { plant:'Výrobný závod', idle: 'Voľné', job: 'Na trase', service: 'V servise', 'field-service':'Čaká na mobilný servis', delivery: 'Dodávka', site: 'Na stavbe', transport: 'Prepravuje sa', coupled: 'Pripojený', rented: 'Prenajatý', rail: 'Vo vlaku' }[a.status] || a.status;
}

/* Vhodnosť vozidla pre zákazku */
function orderFit(v, o) {
  if(!v)return 'Vyberte vozidlo.';
  if(o.small&&!o.small.won)return 'Najprv podajte obchodnú ponuku.';
  if(o.worldId&&!worldActive().some(e=>e.id===o.worldId&&e.until>=S.t+o.dh*60))return 'Operačná lehota uplynula.';
  if(o.localPurchase&&S.money<o.localPurchase)return 'Chýba hotovosť na nákup materiálu.';
  if(o.smallSupply){
    const f=materialSite(o.materialSiteId);
    if(!f)return 'Dodávateľ nie je dostupný.';
    if(S.money<smallSupplyCost(o))return 'Chýba hotovosť na nákup materiálu.';
    if(o.concreteBatch&&travelTime(route(o.from,o.to),speedOf(v))*1.5+loadMin(v)>=CONCRETE_FRESH_MIN)return 'Trasa je príliš dlhá pre čerstvý betón.';
  }
  if(o.contractId&&roadRentalBound(v))return 'Na pravidelný kontrakt použite vlastnú techniku.';
  if(o.mkdRecurring&&o.contractId){const c=(S.contracts||[]).find(x=>x.id===o.contractId);if(!c||!['active','closing'].includes(c.status)||v.id!==mkdPair(c).vid)return 'Pre pravidelnú MKD jazdu použite zmluvnú súpravu.';}
  if(mkdVehicle(v)&&!o.mkdRecurring&&(o.contractId||mkdVehicle(v)?.serviceReplacement?.vid===v.id))return 'Vozidlo je viazané pravidelnou MKD linkou.';
  if(o.adr&&CITY[o.from]&&CITY[o.to]&&(route(o.from,o.to).ferries||[]).length)return 'Pre ADR nie je modelovaná trajektová preprava.';
  if(serviceFleet(v))return 'Vozidlo je vyhradené servisnej službe.';
  const iss = vehicleIssue(v);
  if (iss) return iss;
  if(o.materialSiteId){const f=materialSite(o.materialSiteId);if(!f||(o.concreteBatch?concreteMaterialIssue(f,o)!=='':(o.worldId?worldAvailable(f,o.grade):availableMaterial(f,o.grade))<o.w-1e-7))return 'Nedostatok voľného materiálu na prevádzke';}
  if (o.adr && !v.adr) return 'Chýba ADR výbava';
  const e = equipOf(v);
  if (o.eq === 'lowbed') {
    if(v.cat!=='tractor'&&!(e.trailer&&model(e.trailer).light))return 'Treba ťahač s podvalníkom alebo ľahký prepravník';
    if (!e.eq.includes('lowbed')) return 'Ťahač nemá podvalník';
    if (e.pay < o.w) return `Podvalník unesie ${e.pay} t`;
    if ((o.w > 40 || model(e.trailer).needHeavy) && !model(v).heavy) return 'Treba ťahač pre ťažkú dopravu';
    return '';
  }
  if (v.cat === 'tractor' && !e.trailer) return 'Bez návesu';
  if (!e.eq.includes(o.eq)) return 'Nevhodná nadstavba';
  if (e.pay < o.w) return `Unesie ${e.pay} t`;
  return contractConflict(v, o);
}
const isOp = p => !!p?.lic?.includes('STROJ');
function machineOperator(p,m){return !!m&&isOp(p)&&(!p.rentalMachine||p.rentalMachine===m.id)&&(!m.hire?.operatorId||m.hire.operatorId===p.id)&&(model(m).cls!=='crane'||p.lic.includes('ZER'));}
function machineAttachment(m){return m.attachment||'bucket';}
function machineFit(m,need,attachment=null){
  if(!m||!D.MACHINE_FIT[need]?.includes(model(m).cls))return false;
  const a=machineAttachment(m);
  return attachment?a===attachment:!EARTH_RATES[need]||a==='bucket'||a==='wide';
}
function machineFuel(m){return model(m).fh*(D.MACHINE_ATTACHMENTS[machineAttachment(m)]?.fuel||1);}
function attachmentOptions(m){return Object.entries(D.MACHINE_ATTACHMENTS).filter(([k,a])=>a.classes.includes(model(m).cls)).map(([key,a])=>({key,...a,owned:key==='bucket'||(m.attachments||[]).includes(key),active:machineAttachment(m)===key}));}
function fitAttachment(id,key){
  const m=MA(id),q=m&&attachmentOptions(m).find(x=>x.key===key);
  if(!q)return 'Nevhodné príslušenstvo.';
  if(m.hire)return 'Príslušenstvo prenajatého stroja je súčasťou zmluvy.';
  if(m.status!=='idle'||!m.city||m.siteId||m.proj||m.fieldUntil>S.t)return 'Stroj musí byť voľný.';
  if(calList().some(x=>calLive(x)&&x.keys.includes('m:'+id)))return 'Stroj má rezerváciu v kalendári.';
  if(!q.owned){if(S.money<q.price)return 'Nedostatok hotovosti.';post('nakup','Príslušenstvo – '+q.n+' / '+assetName(m),-q.price);(m.attachments||(m.attachments=[])).push(key);}
  m.attachment=key;return '';
}
const ABS = { skolenie: 'Na školení', pn: 'PN', dovolenka: 'Dovolenka', zakaz: 'Zákaz činnosti' };
function driverFit(p, v, o) {
  if (!p) return 'Bez vodiča';
  if(v?.plantId!=null&&(!plantTransportAccess(v)||p.id!==plantUnit(v)?.pid))return 'Použite prideleného vodiča výrobného závodu.';
  if(p.plantId!=null&&!(plantTransportAccess(v)&&p.plantId===v.plantId&&p.plantAsset===v.id))return 'Pridelený výrobnej prevádzke.';
  if(o?.mkdRecurring&&o.contractId){const c=(S.contracts||[]).find(x=>x.id===o.contractId);if(!c||p.id!==mkdPair(c).did)return 'Linka má prideleného zmluvného vodiča.';}
  if(p.rentalMachine)return 'Externý strojník patrí k prenajatému stroju.';
  const mkd=mkdDriver(p);if(mkd&&mkd.vid!==v.id&&mkd.serviceReplacement?.vid!==v.id)return 'Vodič je viazaný pravidelnou MKD linkou.';
  const dc=logisticsDriver(p);if(dc&&dc.id!==logisticsAccess)return 'Vodič v zmluvnej flotile: '+dc.client;
  if (p.absent) return ABS[p.absent.k] + ' do ' + fmtT(p.absent.until, false);
  if (o && o.adr && !p.lic.includes('ADR')) return 'Nemá osvedčenie ADR';
  if (p.role !== 'driver' && !(p.role === 'operator' && p.lic.includes(D.CATS[v.cat].lic)) && !(p.role==='office'&&p.job==='mechanik'&&serviceFleet(v))) return 'Nie je vodič';
  if (!hasLic(p, driveLicence(v))) return 'Chýba oprávnenie ' + driveLicence(v);
  if (p.busy&&!(plantTransportAccess(v)&&p.busy==='plant:'+v.plantId&&p.plantAsset===v.id)) return 'Je obsadený';
  const own = v && S.vehicles.find(x => x.drv === p.id && x.id !== v.id);
  if (own && own.status !== 'service' && !(dc?.id===logisticsAccess&&dc?.slots.some(s=>s.vid===own.id&&s.replacement?.vid===v.id&&s.replacement.active&&s.drivers.includes(p.id)))&&!(mkd?.serviceReplacement?.vid===v.id&&mkd.vid===own.id&&ctDrv(mkd)===p.id)) return `Stály vodič vozidla ${own.plate}`;
  return '';
}
function loadMin(v) { return { car: 10, van: 20, c75: 40, c12: 45, tractor: 60, tipper: 15 }[v.cat] || 30; }
function speedOf(v) { let s = D.CATS[v.cat].spd; if (v.cat === 'tractor' && v.trl && model(T(v.trl)).eq.includes('lowbed')) s = 55; return s; }
/* Manažérske kalkulácie – iba atribúcia, nikdy ďalší pohyb na účte. */
const ECO_KEYS=['fuel','toll','material','other','wage','wear','capital','empty','loaded','hours'];
function ecoNew(legacy=false){return {legacy,...Object.fromEntries(ECO_KEYS.map(k=>[k,0]))};}
function ecoState(){const x=S.economy||(S.economy={});x.rows=x.rows||[];return x;}
function ecoData(a){return a.economy||(a.economy=ecoNew(true));}
function ecoWear(a,units){
  if(!a||units<=0)return 0;
  const c=D.CATS[a.cat],routine=c.svcCost/(c.svc*(a.svcLife||1));
  const parts=componentKeys(a.cat).reduce((sum,k)=>sum+c.svcCost*COMP_DEFS[k].price/(c.svc*COMP_DEFS[k].life*(a.components?.[k]?.life||1)),0);
  const tyres=a.tyres?D.OPS[a.cat].tyreNew/(D.OPS[a.cat].tyreLife*(a.tyres.life||1)):0;
  return (routine+parts+tyres)*units;
}
function ecoCapital(a,minutes){if(a?.roadRental)return a.roadRental.daily/1440*minutes;if(a?.hire)return a.hire.costPerWorkMinute*minutes;return a?((a.price||model(a).price)/(a.cat==='machine'?72:48)+D.CATS[a.cat].ins)/(30*1440)*minutes:0;}
function ecoWage(p,minutes){return p?(p.tempConstruction?p.tempConstruction.daily/PROJECT_SHIFT_MIN:(p.sal||0)/(30*480))*minutes:0;}
function ecoDirect(q){return (q.fuel||0)+(q.toll||0)+(q.material||0)+(q.other||0);}
function ecoAlloc(q){return (q.wage||0)+(q.wear||0)+(q.capital||0);}
function ecoTotal(q){return ecoDirect(q)+ecoAlloc(q);}
function ecoUse(q,a,person,minutes,units=0,loaded=false){
  q.wage+=ecoWage(person,minutes);q.capital+=ecoCapital(a,minutes);q.wear+=ecoWear(a,units);q.hours+=minutes/60;
  if(a?.cat!=='machine')q[loaded?'loaded':'empty']+=units;
}
function ecoMerge(target,q,skipDirect=false){
  for(const k of ECO_KEYS)if(!skipDirect||!['fuel','toll','material','other'].includes(k))target[k]+=(q[k]||0);
  if(q.legacy)target.legacy=true;
}
function ecoJobRef(job,v,m){
  if(job.order?.projectId)return {kind:'project',id:job.order.projectId,material:true};
  const a=m||v;
  if(a?.proj)return {kind:'project',id:a.proj};
  if(a?.siteId)return {kind:'site',id:a.siteId};
  return null;
}
function ecoStore(row){
  const w=ecoState();
  if(w.rows.some(x=>x.key===row.key))return;
  w.rows.unshift(row);w.rows=w.rows.slice(0,1000);
  if(row.kind==='order'&&row.revenue<row.cost)emit('warn','Stratová jazda: '+row.name+' · výsledok '+Math.round(row.revenue-row.cost)+' €.');
}
function ecoInvoice(inv){
  if(inv?.regionalEcoKey){const row=ecoState().rows.find(x=>x.key===inv.regionalEcoKey);if(row)regionalEcoInvoices(row,row.regionalInvoices);return;}
  if(inv?.ecoItems){
    for(const item of inv.ecoItems){
      const record=ecoState().rows.find(x=>x.key===item.key);if(!record)continue;
      const ratio=item.amount/Math.max(.01,inv.amt);
      record.invoice={id:inv.id,no:inv.no,due:inv.due,status:inv.status,fee:(inv.fee||0)*ratio,collectionFee:(inv.collectionFee||0)*ratio};
      record.finance=((inv.fee||0)+(inv.collectionFee||0))*ratio;record.cash=['paid','factored'].includes(inv.status)?item.amount:0;
    }
    return;
  }
  if(!inv?.ecoKey)return;
  const record=ecoState().rows.find(x=>x.key===inv.ecoKey);
  if(record){record.invoice={id:inv.id,no:inv.no,due:inv.due,status:inv.status,fee:inv.fee||0,collectionFee:inv.collectionFee||0};record.finance=(inv.fee||0)+(inv.collectionFee||0);record.cash=inv.status==='paid'||inv.status==='factored'?inv.amt:0;}
}
function ecoJobRow(job){
  const q=ecoData(job),o=job.order,v=V(job.vid),m=MA(job.mid),inv=job.ecoInvoice&&S.recv.find(x=>x.id===job.ecoInvoice);
  const revenue=job.ecoRevenue||0,plan=job.ecoPlan;
  const row={key:'j:'+job.id,kind:o&&!o.industry?'order':'move',name:o?o.dedicated?o.title+' · '+o.client:o.title+' · '+cn(o.from)+' → '+cn(o.to):'Presun '+(v?.plate||m?.serial||''),asset:v?.plate||m?.serial||'',aid:v?.id||m?.id||null,client:o?.client||'',start:job.start,end:job.ecoDone||null,status:job.ecoDone?'done':'active',planRevenue:plan?.revenue??null,planCost:plan?.cost??null,revenue,cost:ecoTotal(q),direct:ecoDirect(q),allocated:ecoAlloc(q),detail:{...q},legacy:!!q.legacy,finance:(inv?.fee||0)+(inv?.collectionFee||0),cash:inv&&['paid','factored'].includes(inv.status)?inv.amt:0,invoice:inv?{id:inv.id,no:inv.no,due:inv.due,status:inv.status,fee:inv.fee||0,collectionFee:inv.collectionFee||0}:null};
  return o?.regionalRun?regionalEcoInvoices(row,job.regionalInvoices):row;
}
function ecoFinishJob(job){
  const v=V(job.vid),m=MA(job.mid),ref=job.ecoRef||ecoJobRef(job,v,m),q=ecoData(job);
  if(ref){const target=ref.kind==='project'?P_(ref.id):SITE(ref.id);if(target){if(!job.ecoMerged)ecoMerge(ecoData(target),q,!!ref.material);if(ref.kind==='site'&&target.status!=='accepted'&&target.status!=='running')saveSiteEconomy(target,true);return;}}
  if(!['order','move','machine','industry'].includes(job.kind))return;
  job.ecoDone=S.t;const row=ecoJobRow(job);
  if(job.productionCost!=null){row.productionCost=job.productionCost;row.factorySale=true;}
  ecoStore(row);
}
function projectEconomy(p){
  const q={...(p.economy||ecoNew(true))},active=p.status==='active',committed=active?projectSubDue(p):0;
  let jobRemaining=0;
  // Rozpracované presuny a dovoz: skutočné náklady sa zobrazia hneď; po zlúčení
  // do projektu už ich druhýkrát nepripočítame. Plán obsahuje iba budúcu časť jazdy.
  for(const j of S.jobs){
    const ref=j.ecoRef||ecoJobRef(j,V(j.vid),MA(j.mid));if(j.ecoMerged||ref?.kind!=='project'||ref.id!==p.id)continue;
    const jq=j.economy||ecoNew(true);ecoMerge(q,jq);
    if(active){
      if(j.ecoPlan)jobRemaining+=Math.max(0,j.ecoPlan.cost-ecoTotal(jq));
      else {const v=V(j.vid),m=MA(j.mid),a=v||m,d=P(j.did);
        if(a)for(const step of j.steps.slice(j.si))if(step.k==='drive'){
          const r=route(step.from,step.to),dist=Math.max(0,r.len-(step.done||0)),minutes=dist/(v?speedOf(v):25)*60;
          jobRemaining+=v?dist*runCostPerKm(v,step.loaded)+tollFor(v,r)*dist/Math.max(.001,r.len)+ecoWear(v,dist)+ecoWear(T(v.trl),dist)+ecoWage(d,minutes)+ecoCapital(v,minutes)+ecoCapital(T(v.trl),minutes):machineFuel(m)*minutes/60*S.diesel+ecoWear(m,minutes/60)+ecoWage(d,minutes)+ecoCapital(m,minutes);
        }
      }
    }
  }
  const plan=p.costPlan,scenario=plan?.scenario||'sub',remainingRows=active?p.phases.map(ph=>{
    const left=subcontractLeft(ph),queued=ph.k==='material'?Math.max(0,ph.qty-ph.done-(ph.subQty||0)-(ph.transit||0)-left):0;
    const sub=ph.k==='build'&&ph.crewId?0:subcontractQuote(ph);
    const own=ph.mode==='own'||(scenario==='own'||scenario==='mixed'&&ph.k==='build')&&!ph.subQty;
    const q=own&&left>EARTH_EPS?projectOwnEstimate(p,ph,left):null;
    const future=queued>0?projectOwnEstimate(p,ph,queued).cost:0;
    return {i:ph.i,name:ph.n,openCost:q?q.cost:sub,remaining:(q?q.cost:sub)+future,commitment:(ph.subDue||0)+(ph.subContract?.price||0),mode:q?'own':'sub',estimated:!!q&&!q.ready};
  }):[];
  const futureStages=active&&p.corridor?p.corridor.stages.reduce((n,x,i)=>i>p.corridor.index?n+(plan?.phases?.[i]?.cost??x.est):n,0):0;
  const remaining=remainingRows.reduce((n,r)=>n+r.remaining,0)+jobRemaining+futureStages;
  const direct=(p.cost||0)+ecoDirect(q),allocated=ecoAlloc(q),cost=direct+allocated;
  const revenue=p.billed||0,expected=p.src==='own'?null:p.price,finance=p.src==='state'?publicProjectFinance(p):null;
  const fees=(finance?.fees||0)+(finance?.invoices.filter(i=>i.status==='bad').reduce((n,i)=>n+i.amt,0)||0);
  const penalty=active&&expected!=null?Math.round(expected*Math.min(p.src==='client'?.2:.15,lateDays(p)*(p.src==='client'?.01:.002))):0;
  const forecast=active?cost+committed+remaining:cost;
  const reserve=active?remaining*(plan?.reserve??0)/100:0,target=plan?.margin??15;
  const forecastProfit=expected==null?null:expected-forecast-fees-penalty;
  const margin=expected>0?forecastProfit/expected*100:null;
  const stressProfit=forecastProfit==null?null:forecastProfit-reserve;
  const risk=active&&margin!=null?(stressProfit<0?'loss':margin<target||stressProfit/expected*100<target?'low':'ok'):null;
  return {key:'p:'+p.id,kind:p.src==='own'?'investment':'project',name:p.n+' · '+cn(p.city),client:p.client||'',start:p.accepted??null,end:p.done??null,status:p.status,asset:'',planRevenue:expected,planCost:plan?.cost??p.est+(p.land||0),revenue,cost,direct,allocated,commitments:committed,forecast,remaining,remainingRows,jobRemaining,plan,forecastProfit,margin,stressProfit,reserve,target,risk,penalty,variance:forecast-(plan?.cost??p.est+(p.land||0)),detail:q,finance:fees,cash:finance?.cash??revenue,legacy:!!q.legacy};
}
function siteEconomy(site){
  const q=site.economy||ecoNew(true);
  return {key:'s:'+site.id,kind:'site',name:site.kind+' · '+cn(site.city),client:site.client||'',start:site.accepted,end:site.done??null,status:site.status==='done'?'done':site.status==='cancelled'?'failed':'active',asset:'',planRevenue:site.value,planCost:site.ecoPlanCost??null,revenue:site.earned||0,cost:ecoTotal(q),direct:ecoDirect(q),allocated:ecoAlloc(q),detail:{...q},finance:0,cash:site.earned||0,legacy:!!q.legacy};
}
function saveSiteEconomy(site,refresh=false){
  const row=siteEconomy(site);
  if(refresh){const w=ecoState(),i=w.rows.findIndex(x=>x.key===row.key);if(i>=0){w.rows[i]=row;return;}}
  ecoStore(row);
}
function economyRows(){
  const rows=[...ecoState().rows,...S.jobs.filter(j=>!j.ecoRef&&!j.order?.projectId&&['order','move','machine','industry'].includes(j.kind)).map(ecoJobRow),...(S.projects||[]).map(projectEconomy),...(S.sites||[]).filter(s=>!['done','cancelled'].includes(s.status)).map(siteEconomy)];
  return rows.sort((a,b)=>(b.end??b.start??0)-(a.end??a.start??0));
}
function economyProfit(r){return (r.revenue||0)-(r.invoice?.status==='bad'?r.revenue:0)-r.cost-(r.finance||0);}
function estimate(v, p, o, p2) {
  if((o.dedicated||o.regionalRun)&&o.legs)return logisticsEstimate(v,p,o,p2);
  const r1 = v.city ? route(v.city,o.from) : null,r2=route(o.from,o.to),empty=r1?.len||0,loaded=r2.len,tot=empty+loaded,spd=speedOf(v);
  const emptyRoad=roadKm(r1),loadedRoad=roadKm(r2),road=emptyRoad+loadedRoad;
  const seaMinutes=ferryPart(r1).minutes+ferryPart(r2).minutes,ferry=ferryCost(v,r1)+ferryCost(v,r2);
  const drive=(emptyRoad/(r1?.boost||1)+loadedRoad/(r2.boost||1))/spd*60;
  let rest = 0, dd = p ? p.day : 0;
  if (p2) { if (dd + drive > 1040) rest = Math.ceil((dd + drive - 1040) / 1040) * 660; }
  else if (dd + drive > 540) rest = Math.ceil((dd + drive - 540) / 540) * 660;
  const breaks = p2 ? 0 : Math.floor(drive / 270) * 45;
  const time = drive + rest + breaks + seaMinutes + loadMin(v) * 2;
  const fuel = model(v).ev ? road * model(v).f / 100 * 0.30 : (emptyRoad * fuelPerKm(v, false) + loadedRoad * fuelPerKm(v, true)) * S.diesel;
  const toll = (r1 ? tollFor(v, r1) : 0) + tollFor(v, r2);
  const diets = o.intl ? Math.max(1, Math.ceil(time / 1440)) * D.DIET_ABROAD * (p2 ? 2 : 1) : 0;
  const wage=ecoWage(p,time-rest-breaks)+ecoWage(p2,time-rest-breaks),tr=v.trl&&T(v.trl);
  const wear=ecoWear(v,road)+ecoWear(tr,road),capital=ecoCapital(v,time)+ecoCapital(tr,time);
  const material=o.materialSiteId&&!o.transportOnly&&!materialSite(o.materialSiteId)?.own?o.w*(o.materialPrice||0):0;
  const c=fuel+toll+ferry+diets+wage+wear+capital+material;
  return { empty, tot, time, cost:c, fuel,toll,ferry,seaMinutes,diets,wage,wear,capital,material,profit:o.pay-c,late:time>(o.mkdRecurring&&o.dueAt!=null?o.dueAt-S.t:o.dh*60) };
}
function runCostPerKm(v, loaded) {
  const m = model(v);
  return m.ev ? m.f / 100 * 0.30 : fuelPerKm(v, loaded) * S.diesel * (m.lng ? 0.72 : 1);
}

/* ---------- úlohy (pohyb po trase) ---------- */
function makeDrive(from, to, loaded, label) { return { k: 'drive', from, to, loaded, label, done: 0 }; }
function makeWait(min, label, ev) { return { k: 'wait', left: min, label, ev }; }
function startJob(job) {
  job.id = nid(); job.si = 0; job.start = S.t; job.cost = 0;
  S.jobs.push(job);
  const v = job.vid && V(job.vid), m = job.mid && MA(job.mid), p = job.did && P(job.did);
  job.economy=ecoNew();job.ecoRef=ecoJobRef(job,v,m);
  if(job.order&&v){const e=estimate(v,p,job.order,P(job.did2));job.ecoPlan={cost:e.cost,revenue:job.order.pay};}
  if (v) { v.status = 'job'; v.job = job.id; }
  if (m && job.selfDrive) { m.status = 'transport'; m.job = job.id; }
  if (p) p.busy = 'job:' + job.id;
  enterStep(job);
  return job;
}
function enterStep(job) {
  const s = job.steps[job.si];
  if (!s) return finishJob(job);
  if (s.k === 'drive') {
    s.r = route(s.from, s.to); s.len = s.r.len; s.toll = 0;
    const v = job.vid && V(job.vid);
    s.tollKm = v ? tollKmOf(s.r) : 0;
    s.tollPerKm = v && roadKm(s.r) > 0 ? tollFor(v, s.r) / roadKm(s.r) : 0;
    if (s.len < 0.01) { job.si++; return enterStep(job); }
  }
  if (s.k === 'evt') { handleEvent(job, s); job.si++; return enterStep(job); }
}
function jobPos(job) {
  const s = job.steps[job.si];
  if (!s) return null;
  if (s.k === 'drive') return along(s.r || route(s.from, s.to), s.done);
  // čakanie: pozícia posledného cieľa
  for (let i = job.si; i >= 0; i--) { const q = job.steps[i]; if (q.k === 'drive') return along(q.r || route(q.from, q.to), q.len || q.done); }
  const c = CITY[job.origin]; return [c.lon, c.lat];
}
function jobLabel(job) {
  const s = job.steps[job.si];
  if (!s) return 'Hotovo';
  if (job.pause) return job.pause.label;
  if (s.k === 'drive') return currentFerry(s)?'Trajekt · '+currentFerry(s).name:s.label || (s.loaded ? 'Jazda s nákladom' : 'Jazda naprázdno');
  return s.label;
}
function jobEta(job) {
  let m = job.pause ? job.pause.left : 0;
  const v = job.vid && V(job.vid);
  const spd = job.selfDrive ? model(MA(job.mid)).drive : v ? speedOf(v) : 60;
  for (let i = job.si; i < job.steps.length; i++) {
    const s = job.steps[i];
    if (s.k === 'drive') m += travelTime(s.r||route(s.from,s.to),spd,i===job.si?s.done:0);
    else if (s.k === 'wait') m += s.left;
  }
  return S.t + Math.round(m);
}
function jobProgress(job) {
  let tot = 0, done = 0;
  job.steps.forEach((s, i) => {
    const L = s.k === 'drive' ? (s.len != null ? s.len : km(s.from, s.to)) : s.k === 'wait' ? (s.total || s.left) / 2 : 0;
    if (s.k === 'wait' && s.total == null) s.total = s.left;
    tot += L;
    if (i < job.si) done += L; else if (i === job.si) done += s.k === 'drive' ? s.done : s.k === 'wait' ? (s.total - s.left) / 2 : 0;
  });
  return tot ? done / tot : 1;
}
function tickJob(job) {
  const s = job.steps[job.si];
  if (!s) return finishJob(job);
  const v = job.vid && V(job.vid), p = job.did && P(job.did), mach = job.mid && MA(job.mid);
  const eq=ecoData(job),tr=v?.trl&&T(v.trl);
  eq.capital+=ecoCapital(v||mach,1)+ecoCapital(tr,1);
  if(!job.pause?.reset){eq.wage+=ecoWage(p,1)+ecoWage(P(job.did2),1);eq.hours+=1/60;}
  if (job.pause) {
    if (--job.pause.left <= 0) {
      if (job.pause.reset === 'day' && p) { p.day = 0; p.cont = 0; }
      if (job.pause.reset === 'cont' && p) p.cont = 0;
      if (job.pause.charge && v) v.soc = model(v).ev * 0.8;
      if (job.pause.refuel && v) refuel(v, 'čerpacia stanica na trase', 0.02 + rnd() * 0.07);
      job.pause = null;
    }
    return;
  }
  if(job.order?.dedicated&&!s.approach)job.contractWork++;
  if (s.k === 'wait') {
    if (s.total == null) s.total = s.left;
    if(s.ev==='loaded'&&job.order?.concreteBatch){
      const o=job.order,p=P_(o.projectId),ph=p?.phases[o.phase],f=materialSite(o.materialSiteId);
      if(!o.smallSupply&&(!p||p.status!=='active'||!ph?.crewId||!ph.concrete||constructionStage(p,ph)?.key!=='concrete')){
        job.si=job.steps.length;finishJob(job);return;
      }
      const issue=concreteLoadIssue(f,o);if(issue){s.label=issue;return;}
    }
    if(s.ev==='delivered'&&job.order?.concreteBatch){
      const o=job.order,p=P_(o.projectId),ph=p?.phases[o.phase];
      if(p?.status==='active'&&ph?.crewId&&ph.concrete&&S.t-(o.concreteBatch.loadedAt??S.t)<CONCRETE_FRESH_MIN&&(!projectWorkNow(p)||concreteInfo(p,ph).capacity+EARTH_EPS<ph.concrete.placed+o.concreteBatch.volume)){s.label='Čaká na betonáž';return;}
    }
    if(s.ev==='loaded'&&job.order?.localPurchase&&!job.order.materialLoaded&&S.money<job.order.localPurchase){s.label='Čaká na hotovosť na materiál';return;}
    if(s.ev==='loaded'&&job.order?.materialSiteId){
      if(job.order.smallSupply&&S.money<smallSupplyCost(job.order)){s.label='Čaká na hotovosť na materiál';return;}
      const f=materialSite(job.order.materialSiteId);
      if(f){
        if(!job.order.concreteBatch&&(siteData(f).stock[job.order.grade]||0)+1e-7<job.order.w){s.label='Nedostatok materiálu – zmeňte zdroj';return;}
        if(!facilityGate(f,'job:'+job.id,s.total)){
          const q=siteData(f).queue,u=q.find(x=>x.token==='job:'+job.id);
          s.left=u?.left||s.left;s.label=!facilityOpen(f)?'Prevádzka zatvorená':q[0]===u?'Nakládka / váženie':'Čaká na váhu / nakládku';return;
        }
        s.label='Nakládka dokončená';s.left=1;
      }
    }
    if(s.ev==='industryDelivered'&&job.order?.industry?.dest){
      const f=materialSite(job.order.industry.dest);
      if(f){
        if(!facilityGate(f,'unload:'+job.id,s.total)){
          const u=siteData(f).queue.find(x=>x.token==='unload:'+job.id);
          s.left=u?.left||s.left;s.label=!facilityOpen(f)?'Areál zatvorený':'Vykládka / váženie';return;
        }
        s.left=1;
      }
    }
    if (--s.left <= 0) { if (s.ev) handleEvent(job, { e: s.ev }); job.si++; enterStep(job); }
    return;
  }
  if (s.k !== 'drive') return;
  const sailing=currentFerry(s);
  if(sailing){
    // Charge once per crossing (stored on the active step, including after reload).
    const paid=s.ferryPaid||(s.ferryPaid=[]);
    if(!paid.includes(sailing.start)){
      paid.push(sailing.start);
      const fee=ferryFare(v,sailing);
      post('ostatne','Trajekt – '+sailing.name,-fee);
      job.cost+=fee;eq.other+=fee;if(v)logCost(v,'ostatne','Trajekt – '+sailing.name,fee);
    }
    s.done=Math.min(sailing.end,s.done+(sailing.end-sailing.start)/sailing.minutes);
    if(sailing.end-s.done<1e-6)s.done=sailing.end;
    if(s.done>=s.len-1e-6)completeDrive(job,s,v,mach);
    else if(v){v.city=null;if(v.trl)T(v.trl).city=null;}
    return;
  }
  if (p && !job.selfDrive) {
    const p2 = job.did2 && P(job.did2);
    if ((p.day >= 540 || p.cont >= 270) && p2 && p2.day < 500 && p2.cont < 240) { job.did = p2.id; job.did2 = p.id; p.cont = 0; job.swaps = (job.swaps || 0) + 1; return; }
    if (p.day >= 540) { job.pause = { left: 660, label: 'Denný odpočinok (11 h)', reset: 'day' }; emit('info', `${p.n}: po 9 h jazdy nasleduje denný odpočinok.`); return; }
    if (p.cont >= 270) { job.pause = { left: 45, label: 'Bezpečnostná prestávka', reset: 'cont' }; return; }
  }
  if (v && model(v).ev && v.soc <= 25) {
    const amt = model(v).ev * 0.6 * model(v).f / 100 * 0.42;
    job.pause = { left: 50, label: 'Nabíjanie', charge: true }; cost('palivo', amt); logCost(v, 'palivo', 'rýchlonabíjačka na trase', amt, { kwh: Math.round(model(v).ev * 0.6 * model(v).f / 100) }); return;
  }
  if (v && !model(v).ev && v.fuel < D.OPS[v.cat].tank * 0.12) { job.pause = { left: 20, label: 'Tankovanie', refuel: true }; return; }
  const rf = roadFactor(krajOfJob(job));
  const spd = (job.selfDrive ? model(mach).drive : speedOf(v)) * rf.spd * (p ? trF(p, 'spd') : 1) * (s.r?.boost||1);
  const nextSea=(s.r?.ferries||[]).find(f=>f.start>s.done+1e-6);
  const k = Math.min(spd / 60, s.len - s.done,nextSea?nextSea.start-s.done:Infinity);
  s.done += k;
  if(job.order?.dedicated&&!s.approach)job.billKm+=k;
  if (p) { p.day++; p.cont++; p.wd = (p.wd || 0) + 1; }
  if (v) {
    v.odo += k; S.stats.km += k;
    if (model(v).ev) v.soc -= k;
    const tl = s.tollPerKm * k;
    const fpk=(job.order?.dedicated||job.order?.regionalRun)&&s.loaded?fuelPerKm(v,false)+(fuelPerKm(v,true)-fuelPerKm(v,false))*Math.min(1,(s.weight||0)/Math.max(.1,equipOf(v).pay)):fuelPerKm(v,s.loaded);
    if (!model(v).ev) v.fuel = Math.max(0, v.fuel - fpk * k * (p ? trF(p, 'fuel') * favF(p, v) : 1));
    if (p) { p.vkm = p.vkm || {}; p.vkm[v.id] = (p.vkm[v.id] || 0) + k; }
    if (tl > 0) { cost('myto', tl); s.toll += tl; }
    job.cost += runCostPerKm(v, s.loaded) * k + tl;
    const fuelM=model(v),litres=fuelM.ev?0:fpk*k*(p?trF(p,'fuel')*favF(p,v):1);
    eq.fuel+=fuelM.ev?runCostPerKm(v,s.loaded)*k:litres*fuelPrice()*(fuelM.lng?.72:1);
    eq.toll+=tl;eq.wear+=ecoWear(v,k)+ecoWear(tr,k);eq[s.loaded?'loaded':'empty']+=k;
    advanceTyres(v,k);
    const trl = v.trl && T(v.trl);
    if (trl) { trl.odo += k; advanceTyres(trl,k); }
    // pneumatiky: defekt pri opotrebení, letné v zime
    const tw = Math.max(tyreWear(v), trl ? tyreWear(trl) : 0);
    if (tw > 105 && rnd() < (tw - 100) / 100 * 0.003 * k) {
      const r = v.cat === 'car' || v.cat === 'van' ? 180 : 620;
      job.cost+=r;eq.other+=r;S.money -= r; ledgerAdd({ t: S.t, cat: 'servis', txt: `Defekt pneumatiky na ceste – ${v.plate}`, amt: -r });
      logCost(tyreWear(v) >= tw ? v : trl, 'pneu', 'defekt opotrebovanej pneumatiky, odťah a oprava', r);
      job.pause = { left: 120, label: 'Defekt pneumatiky' };
      emit('bad', `${v.plate}: defekt opotrebovanej pneumatiky, ${r} €. Treba nové pneumatiky (Dielňa → Pneuservis).`);
    } else if (isWinter(S.t) && (!winterOk(v) || (trl && !winterOk(trl))) && rnd() < 0.0004 * k) {
      job.cost+=60;eq.other+=60;S.money -= 60; ledgerAdd({ t: S.t, cat: 'pokuty', txt: `Pokuta – letné pneumatiky v zime, ${v.plate}`, amt: -60 });
      logCost(v, 'pokuta', 'cestná kontrola: letné pneumatiky v zime', 60);
      emit('warn', `${v.plate}: pokuta 60 € za letné pneumatiky v zimnom období. Prezujte vozidlo.`);
    }
    if(!job.pause && (fieldRepair(v,null,job)||trl&&fieldRepair(trl,null,job)))return;
    const w = wearOf(v);
    const riskTyre = !winterOk(v) && ['sneh', 'polado'].includes((S.weather || {})[krajOfJob(job)]) ? 3 : 1;
    if (rnd() < 0.000007 * k * (S.diff ? diff().risk : 1) * rf.risk * riskTyre * (1.4 - (p ? p.sk : 3) * 0.12) * (p && p.day > 480 ? 1.6 : 1) * trF(p, 'acc')) { accident(job, v, p, rf); return; }
    if (p && !job.selfDrive && rnd() < 0.0000075 * k * (6 - (p.sk || 3)) * ((p.mor || 70) < 40 ? 1.6 : 1) * (S.diff ? diff().risk : 1) * trF(p, 'vio')) violation(job, p, v);
    if (w > 95 && rnd() < (w - 95) / 100 * 0.004 * k * (1 - .1 * mechF()) * (S.diff ? diff().risk : 1) * (v.recall ? 3 : 1)) {
      const assist = INS_PLANS[(S.insurance || {}).plan || 'standard'].assist;
      const r = round(D.CATS[v.cat].svcCost * (0.8 + rnd()) * (assist ? 0.6 : 1), 10);
      job.cost+=r;eq.other+=r;S.money -= r; ledgerAdd({ t: S.t, cat: 'servis', txt: `Oprava poruchy na ceste – ${v.plate}`, amt: -r });
      logCost(v, 'servis', 'oprava poruchy na ceste', r);
      job.pause = { left: assist ? 100 : 180, label: assist ? 'Porucha – asistenčná služba' : 'Porucha – oprava na mieste' };
      emit('bad', `${v.plate}: porucha na ceste, oprava ${Math.round(r)} €. Vozidlo potrebuje servis.`);
    }
  }
  if (mach && job.selfDrive) { mach.mth += k / spd; const amount=machineFuel(mach)*k/spd*S.diesel;cost('palivo',amount);eq.fuel+=amount;eq.wear+=ecoWear(mach,k/spd);job.cost+=amount; if(!job.pause&&fieldRepair(mach,null,job))return; }
  if (s.done >= s.len - 1e-6) completeDrive(job,s,v,mach);
  else if (v) { v.city = null; if (v.trl) T(v.trl).city = null; }
}
function completeDrive(job,s,v,mach){
  const city=s.to;
  if(v&&s.toll>.05)logCost(v,'myto',`${cn(s.from)} → ${cn(s.to)}`,s.toll,{km:Math.round(s.tollKm)});
  if(v)v.city=city;
  if(v&&v.trl)T(v.trl).city=city;
  if(mach&&(job.selfDrive||job.carryMachine))mach.city=city;
  job.si++;enterStep(job);
}
function handleEvent(job, s) {
  const o = job.order, v = job.vid && V(job.vid), m = job.mid && MA(job.mid);
  switch (s.e) {
    case 'industryDelivered': industryDelivered(job); break;
    case 'logDelivered': logDelivered(job); break;
    case 'chainDelivered': chainRoadDone(job); break;
    case 'logisticsStop': logStop(job); break;
    case 'regionalStop': regionalStop(job); break;
    case 'logisticsDone': logStop(job,true); break;
    case 'loaded': {
      if(o.concreteBatch){concreteLoad(job);break;}
      if(o.localPurchase&&!o.materialLoaded){const price=o.localPurchase;post('materialy','Nákup materiálu – '+o.title,-price);job.cost+=price;ecoData(job).material+=price;o.materialLoaded=true;}
      if(o.materialSiteId&&!o.materialLoaded){
        const f=materialSite(o.materialSiteId),a=f&&siteData(f);
        if(a){a.stock[o.grade]=Math.max(0,(a.stock[o.grade]||0)-o.w);a.sold+=o.w;o.materialLoaded=true;
          const price=f.own||o.transportOnly?0:o.w*o.materialPrice;
          if(price){post('materialy','Nákup '+D.MATERIAL_PRODUCTS[o.grade].n+' – '+f.name,-price);job.cost+=price;ecoData(job).material+=price;a.income+=price;}
          siteRecord(f,'Výdaj '+D.MATERIAL_PRODUCTS[o.grade].n+(o.transportOnly?' na prepravu':' na stavbu'),o.w,-price);
        }
      }
      emit('info', `${v.plate}: naložené – ${o.title}, ${o.w} t, smer ${cn(o.to)}.`); break; }
    case 'delivered': {
      { const pd = job.did && P(job.did); if (pd && !pd.absent && rnd() < 0.00018 * (6 - (pd.sk || 3)) * (S.diff ? diff().risk : 1)) injury(pd, 'pri vykládke tovaru'); }
      if (o.projectId) { if(o.concreteBatch)concreteDelivered(o,job);else projectDelivered(o, job); break; }
      if (o.grp && S.company.wh) { S.company.wh.stock = Math.round((S.company.wh.stock + o.w) * 10) / 10; S.company.wh.inT += o.w; }
      if (o.lh && S.company.wh) S.company.wh.outT += o.w;
      const late = S.t > job.due;
      if(o.smallSupply&&o.concreteBatch&&(!o.materialLoaded||S.t-o.concreteBatch.loadedAt>CONCRETE_FRESH_MIN)){
        job.ecoRevenue=0;S.stats.late++;S.rep=Math.max(0,S.rep-4);emit('bad',o.title+' – betón po hernom limite čerstvosti, zákazník odmietol dodávku.');break;
      }
      const pay = o.small?money2(o.pay*(late?.75:1)):round(o.pay * (late ? 0.75 : 1), 1);
      const inv = invoiceIssue(o, pay, `${o.title}, ${cn(o.from)} → ${cn(o.to)}`);
      job.ecoRevenue=pay;job.ecoInvoice=inv.id;inv.ecoKey='j:'+job.id;
      if(o.worldId)worldDelivered(o,pay);
      if(o.localKey)localDelivered(o,pay,late);
      { const kind = o.intl ? 'mkd' : o.eq === 'lowbed' ? 'technika' : o.contractId ? (o.big ? 'vk' : 'zmluvy') : 'preprava';
        if (v) { perfAdd('v', v.id, 0, pay); perfAdd('v', v.id, 3, 1); if (late) perfAdd('v', v.id, 4, 1); }
        if (job.did) { perfAdd('p', job.did, 0, pay); perfAdd('p', job.did, 1, 1); if (late) perfAdd('p', job.did, 2, 1); }
        perfAdd('k', kind, 0, pay); perfAdd('k', kind, 1, 1); perfRoute(o, pay); }
      if (o.contractId) { const c = (S.contracts || []).find(x => x.id === o.contractId); if (c) { c.runs++; if(c.mkdRecurring){c.earned=(c.earned||0)+pay;c.completedLegs[o.mkdLeg]=(c.completedLegs[o.mkdLeg]||0)+1;} if (late) c.late = (c.late || 0) + 1; } }
      S.stats.done++;marketDelivery(o.to);if(o.investment)investmentDelivered(o.investment); if (late) { S.stats.late++; S.rep = Math.max(0, S.rep - 4); } else S.rep = Math.min(100, S.rep + 0.6);
      const st = S.stats; st.byEq = st.byEq || {}; st.byEq[o.eq] = (st.byEq[o.eq] || 0) + 1;
      st.maxKm = Math.max(st.maxKm || 0, o.km); st.kraje = st.kraje || [];
      const kr = CITY[o.to].kraj; if (SK_KRAJE.includes(kr) && !st.kraje.includes(kr)) st.kraje.push(kr);
      if (o.intl) {
        st.intl = (st.intl || 0) + 1; st.countries = st.countries || []; for (const c of o.cc || []) if (c !== 'SK' && !st.countries.includes(c)) st.countries.push(c);
        const days = Math.max(1, Math.ceil((S.t - job.start) / 1440));
        ecoData(job).other+=D.DIET_ABROAD*days*((job.did?1:0)+(job.did2?1:0));
        if (job.did2) post('mzdy', `Zahraničné diéty – ${P(job.did2) ? P(job.did2).n : 'druhý vodič'} (dvojposádka)`, -D.DIET_ABROAD * days);
        if (job.did) { post('mzdy', `Zahraničné diéty – ${P(job.did) ? P(job.did).n : 'vodič'}, ${days} ${days === 1 ? 'deň' : days < 5 ? 'dni' : 'dní'}`, -D.DIET_ABROAD * days); if (v) logCost(v, 'ostatne', 'zahraničné diéty vodiča', D.DIET_ABROAD * days); }
      }
      if (o.eq === 'lowbed') st.maxLowbed = Math.max(st.maxLowbed || 0, o.w);
      emit(late ? 'warn' : 'ok', `${v.plate}: doručené v meste ${cn(o.to)}. Faktúra ${inv.no} na ${pay.toLocaleString('sk-SK')} €${late ? ' (meškanie, zrážka 25 %)' : ''}, ${inv.status === 'factored' ? 'postúpená faktoringu' : 'splatná ' + fmtDate(inv.due)}.`);
      break;
    }
    case 'supportLoad': {const a=serviceAsset(job.support.kind,job.support.id);if(a){a.city=null;job.support.loaded=true;}break;}
    case 'supportDone': finishSupport(job); break;
    case 'machineOn': m.status = 'transport'; m.city = null; job.carryMachine = true; emit('info', `${assetName(m)} naložený na ${v.plate}.`); break;
    case 'machineOff': machineArrived(m, job.dest); job.carryMachine = false; break;
    case 'selfArrived': machineArrived(m, job.dest); break;
    case 'winterDone': winterDone(job); break;
    case 'siteArrived': { if (v.siteId) { v.status = 'site'; emit('info', `${v.plate} dorazil na stavbu v meste ${cn(job.dest)}.`); } break; }
  }
}
function machineArrived(m, city) {
  m.city = city;
  m.status = m.siteId ? 'site' : 'idle';
  m.job = null;
  emit('ok', `${assetName(m)} je na mieste: ${cn(city)}${m.siteId ? ' (stavba)' : ''}.`);
}
function finishJob(job) {
  if(job.order?.regionalRun)regionalFinish(job);
  ecoFinishJob(job);
  fleetFinish(job);
  S.jobs = S.jobs.filter(j => j !== job);
  const v = job.vid && V(job.vid), p = job.did && P(job.did), m = job.mid && MA(job.mid);
  if(v?.cat==='tractor'){
    v.nextLoad=null;
    delete v.returnTrip;
    if(S.auto?.backhaul&&isAuto(v)&&(job.kind==='order'||job.order?.industry?.revenue)){
      const base=job.loopBase||materialSite(job.order?.materialSiteId)?.node||S.company.hq;
      if(v.city!==base)v.returnTrip={base,since:S.t};
    }
  }
  if (v) { v.job = null; if (v.status === 'job') v.status = v.plantId!=null?'plant':'idle'; }
  if (p && p.busy === 'job:' + job.id) p.busy = p.plantId!=null?'plant:'+p.plantId:job.keepDriver ? job.keepDriver : null;
  const p2 = job.did2 && P(job.did2); if (p2 && p2.busy === 'job:' + job.id) p2.busy = null;
  if (m && job.selfDrive) { m.job = null; if (m.status === 'transport') m.status = m.siteId ? 'site' : 'idle'; }
  if (['order','industry'].includes(job.kind) && v) emit('info', `${v.plate} je voľný v meste ${cn(v.city)}.`);
}

/* ---------- akcie dispečera ---------- */
function acceptOrder(oid, vid, did, did2) {
  const o = S.market.orders.find(x => x.id === oid), v = V(vid), p = P(did), p2 = did2 ? P(did2) : null;
  if(!v)return 'Vyberte vozidlo.';
  if (!o||o.exp<=S.t) return 'Zákazka už nie je k dispozícii.';
  if (o.projectId && winterBound(v)) return v.plate + ': Vozidlo je v zimnej pohotovosti.';
  if (did2) { if (!p2 || did2 === did) return 'Vyberte druhého vodiča.'; const f2 = driverFit(p2, v, o); if (f2) return 'Druhý vodič: ' + f2; }
  if(o.worldId&&!worldActive().some(e=>e.id===o.worldId&&e.until>=S.t+o.dh*60))return 'Operačná lehota už neumožňuje túto prepravu.';
  if(o.small&&!o.small.won)return 'Najprv vyhrajte ponuku v Malé zákazky.';
  if(o.mkdRecurring){const c=(S.contracts||[]).find(x=>x.id===o.contractId);if(o.exp<=S.t||!c||c.status!=='active')return 'Zmluvná jazda už nie je dostupná.';if(did!==mkdPair(c).did)return 'Vyberte zmluvného vodiča.';if(did2)return 'Táto linka je plánovaná na jedného vodiča.';}
  if (o.intl && !S.company.euLicense) return 'Na medzinárodnú dopravu potrebujete licenciu Spoločenstva (Zákazky → Medzinárodná).';
  const f = orderFit(v, o); if (f) return f;
  const df = driverFit(p, v, o); if (df) return df;
  const calendar=calendarGuard(calVehicleKeys(vid,did,did2),calOrderEnd(v,p,o,p2));if(calendar)return calendar;
  const returnCheck=homeOrderFit(v,p,o,estimate(v,p,o,p2));if(returnCheck)return returnCheck;
  startAcceptedOrder(o,v,p,p2);
  return '';
}
function startAcceptedOrder(o,v,p,p2=null,group=null){
  const vid=v.id,did=p.id;
  S.market.orders = S.market.orders.filter(x => x !== o);
  const lm = o.eq === 'lowbed' ? 75 : loadMin(v);
  const loadTime=o.concreteBatch?concreteLoadMinutes(o):o.materialSiteId?12:lm;
  const job = { kind: 'order', vid, did, order: o, origin: v.city, due: o.mkdRecurring?o.dueAt:S.t + o.dh * 60,
    steps: [makeDrive(v.city, o.from, false, 'Jazda na nakládku'), makeWait(loadTime, o.materialSiteId?'Nakládka a váženie':'Nakládka', 'loaded'), makeDrive(o.from, o.to, true), makeWait(lm, 'Vykládka', 'delivered')] };
  if (p2) job.did2 = p2.id;
  if(group!=null)job.fleetGroup=group;
  startJob(job);
  if (p2) p2.busy = 'job:' + job.id;
  S.stats.started = (S.stats.started || 0) + 1;
  emit('info', `${v.plate} (${p.n}${p2 ? ' a ' + p2.n : ''}) vypravený: ${o.title}, ${cn(o.from)} → ${cn(o.to)}, termín ${fmtT(job.due)}.`);
  return job;
}
function relocate(vid, did, to, maintenance=false) {
  const v = V(vid), p = P(did);
  if(!v||!CITY[to])return "Vyberte vozidlo a mesto.";
  const iss = vehicleIssue(v,to===S.company.hq); if (iss) return iss;
  const df = driverFit(p, v); if (df) return df;
  if (v.city === to) return 'Vozidlo už je v cieli.';
  const end=S.t+Math.ceil(travelTime(route(v.city,to),speedOf(v))*1.5)+60;
  const calendar=serviceMoveGuard(calVehicleKeys(vid,did),calVehicleKeys(vid),to,end);if(calendar)return calendar;
  startJob({ kind: 'move', vid, did, origin: v.city, maintenance:maintenance||calList().some(x=>calPending(x)&&x.kind==='service'&&x.serviceCity===to&&x.keys.includes('v:'+vid)), steps: [makeDrive(v.city, to, false, 'Presun')] });
  emit('info', `${v.plate}: presun do mesta ${cn(to)}.`);
  return '';
}
/* ---------- Living Europe: príkazy z operačnej mapy ---------- */
const COMMAND_MAX_UNITS=12, COMMAND_MAX_STOPS=6;
const commandCity=id=>typeof id==='string'&&Object.prototype.hasOwnProperty.call(CITY,id);
const commandIds=ids=>Array.isArray(ids)&&ids.length>0&&ids.length<=COMMAND_MAX_UNITS&&ids.every(Number.isSafeInteger)&&new Set(ids).size===ids.length;
function commandVehicleIssue(v){
  if(!v)return 'Vozidlo už neexistuje.';
  return vehicleIssue(v)|| (serviceFleet(v)||contractBound(v)||pendOf(v.id)?'Zmluvná alebo rezervovaná kapacita.':'');
}
function commandMoveQuote(ids,stops){
  const bad=(error,rows=[])=>({error,rows,km:0,cost:0,minutes:0,signature:''});
  if(!commandIds(ids))return bad('Vyberte 1 až '+COMMAND_MAX_UNITS+' rôznych vozidiel.');
  if(!Array.isArray(stops)||!stops.length||stops.length>COMMAND_MAX_STOPS||!stops.every(commandCity)||stops.some((x,i)=>i>0&&x===stops[i-1]))return bad('Pridajte 1 až '+COMMAND_MAX_STOPS+' platných bodov trasy.');
  if(stops.some(isForeign)&&!S.company.euLicense)return bad('Na medzinárodný presun je potrebná licencia Spoločenstva.');
  const rows=[],sets=new Map(),errors=new Map(),to=stops.at(-1);
  for(const id of ids){
    const v=V(id),base=commandVehicleIssue(v);
    if(base){errors.set(id,base);rows.push({vid:id,plate:v?.plate||'#'+id,error:base});continue;}
    const points=[v.city,...stops].filter((c,i,a)=>i===0||c!==a[i-1]);
    if(points.length<2){const error='Vozidlo už je v cieľovom meste.';errors.set(id,error);rows.push({vid:id,plate:v.plate,error});continue;}
    const legs=points.slice(1).map((b,i)=>({from:points[i],to:b,r:route(points[i],b)}));
    const road=legs.reduce((n,x)=>n+roadKm(x.r),0),drive=legs.reduce((n,x)=>n+roadKm(x.r)/(x.r.boost||1)/speedOf(v)*60,0);
    const sea=legs.reduce((n,x)=>n+ferryPart(x.r).minutes,0),km=legs.reduce((n,x)=>n+x.r.len,0);
    const direct=road*runCostPerKm(v,false)+legs.reduce((n,x)=>n+tollFor(v,x.r)+ferryCost(v,x.r),0);
    const candidates=[];let reason='Chýba dostupný vhodný vodič.';
    for(const d of [...new Set([P(v.drv),...S.staff])]){
      if(!d||driverFit(d,v)||mkdDriver(d)||logisticsDriver(d))continue;
      const rest=Math.max(0,Math.ceil(((d.day||0)+drive-540)/540))*660;
      const breaks=Math.max(0,Math.ceil(((d.cont||0)+drive-270)/270))*45;
      const minutes=Math.ceil(drive+sea+rest+breaks);
      const end=S.t+Math.ceil(drive*1.5+sea+rest+breaks)+60;
      const guard=serviceMoveGuard(calVehicleKeys(id,d.id),calVehicleKeys(id),to,end);
      if(guard){reason=guard;continue;}
      const tr=v.trl&&T(v.trl),cost=direct+ecoWage(d,drive)+ecoWear(v,road)+ecoWear(tr,road)+ecoCapital(v,minutes)+ecoCapital(tr,minutes);
      candidates.push({did:d.id,driver:d.n,minutes,cost,direct,km});
    }
    const row={vid:id,plate:v.plate,legs:legs.map(({from,to})=>({from,to})),km};
    if(!candidates.length){row.error=reason;errors.set(id,reason);}
    rows.push(row);sets.set(id,candidates);
  }
  if(errors.size)return bad('Presun celej skupiny nie je možný. Skontrolujte označené vozidlá.',rows);
  // Párovanie vodičov. Voľný vodič s vyšším oprávnením nemá zablokovať vhodnosť celej skupiny.
  const owner=new Map(),chosen=new Map();
  function assign(id,seen){
    for(const c of sets.get(id)||[]){
      if(seen.has(c.did))continue;seen.add(c.did);
      const other=owner.get(c.did);
      if(other==null||assign(other,seen)){owner.set(c.did,id);chosen.set(id,c);return true;}
    }
    return false;
  }
  for(const row of [...rows].sort((a,b)=>sets.get(a.vid).length-sets.get(b.vid).length||a.vid-b.vid)){
    if(!assign(row.vid,new Set())){row.error='Skupina nemá dostatok rôznych voľných vodičov.';return bad('Každé vozidlo potrebuje vlastného vodiča.',rows);}
  }
  for(const row of rows)Object.assign(row,chosen.get(row.vid));
  return {error:'',rows,km:rows.reduce((n,x)=>n+x.km,0),direct:rows.reduce((n,x)=>n+x.direct,0),cost:rows.reduce((n,x)=>n+x.cost,0),minutes:Math.max(...rows.map(x=>x.minutes)),signature:JSON.stringify([stops,rows.map(x=>[x.vid,x.did,x.legs])])};
}
function commandMove(ids,stops,signature){
  const q=commandMoveQuote(ids,stops);if(q.error)return q.error;
  if(signature!==q.signature)return 'Situácia sa zmenila, skontrolujte trasu a pridelených vodičov.';
  // Žiadny čiastočný príkaz: všetky dvojice boli overené ešte pred prvým vypravením.
  for(const row of q.rows){
    const v=V(row.vid),job=startJob({kind:'move',vid:row.vid,did:row.did,origin:v.city,command:true,steps:row.legs.map(l=>makeDrive(l.from,l.to,false,'Operačný presun'))});
    job.ecoPlan={cost:row.cost,revenue:0};
  }
  emit('info','Operačné centrum: '+q.rows.length+' vozidiel vypravených · '+stops.map(cn).join(' → ')+'.');
  return '';
}
function commandSpotOrders(city){
  return S.market.orders.filter(o=>o.exp>S.t&&!o.contractId&&!o.projectId&&!o.dedicated&&!o.regionalRun&&!o.mkdRecurring&&(!o.small||o.small.won)&&commandCity(o.from)&&commandCity(o.to)&&(!city||o.from===city));
}
/* ---------- Fleet Operations: hromadná koordinácia spotových zákaziek ---------- */
const FLEET_MAX_ORDERS=6, FLEET_BEAM=64;
function fleetOrders(scope={}){
  return commandSpotOrders(scope.city).filter(o=>!o.intl&&!isForeign(o.from)&&!isForeign(o.to)&&
    !o.small&&!o.localPurchase&&!o.smallSupply&&!o.concreteBatch&&!o.grp&&!o.lh&&!o.flex&&!o.localKey&&o.eq!=='lowbed'&&
    (!o.materialSiteId||o.transportOnly)&&(!scope.world||o.worldId===scope.world)&&
    !calList().some(x=>calPending(x)&&x.kind==='order'&&(x.offerId===o.id||x.offer?.id===o.id)));
}
function fleetGroups(){return S.fleetGroups||(S.fleetGroups=[]);}
function fleetFinish(job){
  if(job.fleetGroup==null)return;
  const g=fleetGroups().find(x=>x.id===job.fleetGroup),r=g?.rows.find(x=>x.job===job.id);
  if(!r||r.status!=='running')return;
  r.status=job.ecoInvoice?'done':'failed';r.end=S.t;r.late=S.t>job.due;
  r.revenue=money2(job.ecoRevenue||0);r.cost=money2(ecoTotal(ecoData(job)));r.invoice=job.ecoInvoice||null;
  if(g.rows.every(x=>x.status!=='running'))g.end=S.t;
  S.fleetGroups=fleetGroups().filter(x=>x.end==null).concat(fleetGroups().filter(x=>x.end!=null).slice(-30));
}
function fleetGateDelay(f,v,o){
  if(!f)return 0;
  // Approximate opening time, current gate backlog and reserve for up to six loads.
  const arrival=S.t+Math.ceil(km(v.city,o.from)/speedOf(v)*75);
  const backlog=siteInfo(f).wait||0;
  let work=Math.ceil(backlog+FLEET_MAX_ORDERS*12),t=arrival;
  for(;work>0&&t<arrival+8*1440;t++)if(facilityOpen(f,t))work--;
  return work?Infinity:Math.max(0,t-arrival-12);
}
function fleetQuote(orderIds,vids,policy={}){
  const bad=(error,unassigned=[])=>({error,rows:[],unassigned,signature:'',pay:0,cost:0,profit:0,empty:0,tonnes:0});
  const min=policy.minProfit??0,max=policy.maxEmpty??200;
  if(!Array.isArray(orderIds)||!orderIds.length||orderIds.length>FLEET_MAX_ORDERS||!orderIds.every(Number.isSafeInteger)||new Set(orderIds).size!==orderIds.length)return bad('Vyberte 1 až 6 rôznych zákaziek.');
  if(!commandIds(vids))return bad('Vyberte 1 až 12 rôznych vozidiel.');
  if(!Number.isFinite(min)||min<0||min>100000||!Number.isFinite(max)||max<0||max>2000)return bad('Neplatné limity zisku alebo prázdnych kilometrov.');
  const available=new Map(fleetOrders().map(o=>[o.id,o])),stock=new Map(),eventCapacity=new Map(),entries=[];
  for(const id of orderIds){
    const o=available.get(id);
    if(!o)return bad('Niektorá označená ponuka už nie je dostupná. Obnovte výber.');
    const f=o.materialSiteId?materialSite(o.materialSiteId):null,source=f?f.id+'|'+o.grade:null;
    if(source)stock.set(source,worldAvailable(f,o.grade));
    if(o.worldId&&!eventCapacity.has(o.worldId)){
      const e=worldActive().find(x=>x.id===o.worldId);
      eventCapacity.set(o.worldId,e?Math.max(0,e.target-e.delivered-S.jobs.filter(j=>j.order?.worldId===e.id&&!j.order.worldDelivered).reduce((n,j)=>n+j.order.w,0)):0);
    }
    const candidates=[];
    for(const vid of vids){
      const v=V(vid);
      if(commandVehicleIssue(v)||orderFit(v,o)||source&&stock.get(source)<o.w)continue;
      const delay=fleetGateDelay(f,v,o);
      if(!Number.isFinite(delay))continue;
      const choices=[];
      for(const p of S.staff){
        if(driverFit(p,v,o))continue;
        const e=estimate(v,p,o),minutes=Math.ceil(e.time*1.25)+30+delay;
        if(e.empty>max||minutes>o.dh*60||calendarGuard(calVehicleKeys(vid,p.id),S.t+minutes)||homeOrderFit(v,p,o,{...e,time:e.time+delay}))continue;
        const cost=money2(e.cost+ecoWage(p,delay)+ecoCapital(v,delay)+ecoCapital(T(v.trl),delay)),profit=money2(o.pay-cost);
        if(profit<min)continue;
        choices.push({oid:id,vid,did:p.id,trl:v.trl||null,plate:v.plate,driver:p.n,title:o.title,from:o.from,to:o.to,w:o.w,pay:o.pay,cost,profit,empty:e.empty,minutes,source,world:o.worldId||null});
      }
      choices.sort((a,b)=>b.profit-a.profit||a.minutes-b.minutes||Number(b.did===v.drv)-Number(a.did===v.drv)||a.did-b.did);
      candidates.push(...choices.slice(0,12));
    }
    entries.push({o,candidates});
  }
  // Deal with constrained assignments first; bounded beam favors covered loads, then margin.
  entries.sort((a,b)=>a.candidates.length-b.candidates.length||a.o.id-b.o.id);
  const rank=(a,b)=>b.rows.length-a.rows.length||b.profit-a.profit||a.empty-b.empty;
  let states=[{rows:[],vehicles:new Set(),drivers:new Set(),trailers:new Set(),stock:new Map(),events:new Map(),profit:0,empty:0}];
  for(const entry of entries){
    const next=[...states];
    for(const a of states)for(const r of entry.candidates){
      if(a.vehicles.has(r.vid)||a.drivers.has(r.did)||r.trl&&a.trailers.has(r.trl))continue;
      if(r.source&&(a.stock.get(r.source)||0)+r.w>stock.get(r.source)+1e-7)continue;
      if(r.world&&(a.events.get(r.world)||0)+r.w>eventCapacity.get(r.world)+1e-7)continue;
      next.push({rows:[...a.rows,r],vehicles:new Set([...a.vehicles,r.vid]),drivers:new Set([...a.drivers,r.did]),trailers:new Set([...a.trailers,...(r.trl?[r.trl]:[])]),stock:new Map([...a.stock,...(r.source?[[r.source,(a.stock.get(r.source)||0)+r.w]]:[])]),events:new Map([...a.events,...(r.world?[[r.world,(a.events.get(r.world)||0)+r.w]]:[])]),profit:a.profit+r.profit,empty:a.empty+r.empty});
    }
    next.sort(rank);
    // Equivalent resource sets for the same selected orders and aggregate stock keep only best candidate.
    const seen=new Set();states=[];
    for(const a of next){const key=JSON.stringify([a.rows.map(r=>r.oid).sort(),[...a.vehicles].sort(),[...a.drivers].sort(),[...a.trailers].sort()]);if(seen.has(key))continue;seen.add(key);states.push(a);if(states.length>=FLEET_BEAM)break;}
  }
  const best=states[0],rows=best.rows.sort((a,b)=>a.oid-b.oid),assigned=new Set(rows.map(r=>r.oid));
  const unassigned=entries.filter(x=>!assigned.has(x.o.id)).map(x=>({id:x.o.id,title:x.o.title,reason:x.candidates.length?'Kapacita skupiny, spoločný vodič alebo zásoby.':'Bez vhodnej súpravy, vodiča, zisku alebo časovej rezervy.'}));
  if(!rows.length)return bad('Žiadna zákazka sa nedá bezpečne vypraviť pri zadaných limitoch.',unassigned);
  // Terms and assignment must match the shown preview; recalculation checks current availability/limits.
  const signature=JSON.stringify([min,max,orderIds,vids,rows.map(r=>{const o=available.get(r.oid);return [r.oid,r.vid,r.did,r.trl,o.pay,o.exp,o.dh,o.w,o.from,o.to,o.materialSiteId,o.grade,o.worldId,o.eq,o.adr,o.client,o.payer,o.terms];})]);
  return {error:'',rows,unassigned,signature,pay:money2(rows.reduce((n,r)=>n+r.pay,0)),cost:money2(rows.reduce((n,r)=>n+r.cost,0)),profit:money2(best.profit),empty:best.empty,tonnes:rows.reduce((n,r)=>n+r.w,0)};
}
function fleetDispatch(orderIds,vids,policy,signature){
  const q=fleetQuote(orderIds,vids,policy);
  if(q.error)return q.error;
  if(!signature||q.signature!==signature)return 'Plán sa zmenil. Skontrolujte nový návrh a potvrďte ho znova.';
  // Validate all selected assignments and common resources before mutation. No second billing path.
  const g={id:nid(),start:S.t,end:null,rows:[]};fleetGroups().push(g);
  for(const r of q.rows){
    const job=startAcceptedOrder(S.market.orders.find(o=>o.id===r.oid),V(r.vid),P(r.did),null,g.id);
    g.rows.push({...r,job:job.id,due:job.due,status:'running',planCost:r.cost,planProfit:r.profit,revenue:0,cost:0});
  }
  emit('ok','Skupina #'+g.id+': vypravených '+g.rows.length+' vozidiel, '+q.tonnes+' t.');
  return '';
}
function commandOrderQuote(ids,oid){
  const o=commandSpotOrders().find(x=>x.id===oid);
  if(!o)return {error:'Ponuka už nie je dostupná na operačnej mape.'};
  if(!commandIds(ids))return {error:'Vyberte aspoň jedno cestné vozidlo.'};
  const rows=[],rejected=[];
  for(const id of ids){
    const v=V(id),iss=commandVehicleIssue(v);
    if(iss){rejected.push({vid:id,reason:iss});continue;}
    const q=dispatchCandidate(v,o);
    if(q.code)rejected.push({vid:id,reason:q.reason});else rows.push(q);
  }
  rows.sort((a,b)=>b.est.profit-a.est.profit||a.est.empty-b.est.empty||a.vid-b.vid);
  if(!rows.length)return {error:rejected[0]?.reason||'Žiadne vhodné vozidlo.',rejected};
  const best=rows[0];return {error:'',...best,plate:V(best.vid).plate,driver:P(best.did).n,from:o.from,to:o.to,pay:o.pay,rejected};
}
function commandAcceptOrder(oid,vid,did){
  const q=commandOrderQuote([vid],oid);
  if(q.error)return q.error;
  if(q.did!==did)return 'Dostupný vodič sa zmenil. Skontrolujte nový návrh.';
  const err=acceptOrder(oid,vid,did);if(!err){const job=J(V(vid).job);if(job)job.command=true;}return err;
}

/* Preprava stroja: method 'own' (vid + did s podvalníkom alebo 12 t pre minirýpadlo), 'self' (vlastný pojazd), 'external' */
function machineTransportOptions(m) {
  const mm = model(m), out = [];
  if (mm.drive) out.push({ method: 'self', n: `Vlastným pojazdom (${mm.drive} km/h)` });
  for (const v of S.vehicles) {
    const e = equipOf(v);
    const ok = (v.cat === 'tractor' && e.eq.includes('lowbed') && e.pay >= mm.w && (!(mm.w > 40 || model(e.trailer).needHeavy) || model(v).heavy)) || (mm.cls === 'mini' && e.eq.includes('mini-machine')&&e.pay>=mm.w) || (e.trailer&&model(e.trailer).light&&e.pay>=mm.w);
    if (ok) out.push({ method: 'own', vid: v.id, n: `${v.plate} – ${assetName(v)}${e.trailer ? ' + ' + model(e.trailer).brand : ''}`, issue: vehicleIssue(v) });
  }
  out.push({ method: 'external', n: 'Externý prepravca' });
  return out;
}
function externalPrice(from, to, w) { const r=route(from,to);return round(260 + roadKm(r) * 3.4 + ferryCost("lowbed",r)+(w > 38 ? 400 : 0), 10); }
function moveMachine(mid, to, opt) {
  const m = MA(mid);
  if (!m || m.status !== 'idle'||m.fieldUntil>S.t) return 'Stroj nie je voľný.';
  if(m.hire?.until<=S.t&&!m.siteId&&!m.proj)return 'Nájom vypršal, predĺžte ho.';
  const from = m.city;
  if(!from||!CITY[to])return 'Vyberte platný cieľ.';
  if(from===to){if(m.siteId)machineArrived(m,to);return '';}
  if(!opt||!['external','self','own'].includes(opt.method))return 'Vyberte spôsob prepravy.';
  const carrier=opt.method==='own'?V(opt.vid):null;
  const r=route(from,to);
  const travel=opt.method==='self'?travelTime(r,model(m).drive)*1.5:opt.method==='own'?((carrier?.city?travelTime(route(carrier.city,from),speedOf(carrier)):0)+travelTime(r,carrier?speedOf(carrier):55))*1.5+180:travelTime(r,55)+240;
  const calendar=serviceMoveGuard(calMachineKeys(mid,null,opt),['m:'+mid],to,S.t+Math.ceil(travel));if(calendar)return calendar;
  if(opt.method==='self'&&(!model(m).drive||wearOf(m)>=110||componentIssue(m)||(r.ferries||[]).length))return 'Stroj nemôže ísť po vlastnej osi. Použite podvalník alebo externú prepravu.';
  if (opt.method === 'external') {
    const price = externalPrice(from, to, model(m).w);
    if(S.money<price)return 'Nedostatok financií na externú prepravu.';
    post('ostatne', `Externá preprava stroja ${assetName(m)} ${cn(from)} → ${cn(to)}`, -price);
    const target=m.proj?P_(m.proj):m.siteId?SITE(m.siteId):null;if(target)ecoData(target).other+=price;
    const dur = Math.round(travelTime(r,55)+240);
    m.status = 'transport'; m.city = null;
    S.deliveries.push({ id: nid(), kind: 'machine', aid: m.id, from, to, start: S.t, eta: S.t + dur, txt: 'Externá preprava' });
    emit('info', `${assetName(m)}: objednaná externá preprava do mesta ${cn(to)}, cena ${price} €, príchod ${fmtT(S.t + dur)}.`);
    return '';
  }
  if (opt.method === 'self') {
    const op = P(opt.did);
    if (!machineOperator(op,m) || op.absent || logisticsDriver(op) || op.busy && op.busy !== 'site:' + m.siteId && op.busy !== 'proj:' + m.proj) return 'Strojník nie je voľný.';
    startJob({ kind: 'machine', mid, did: op.id, selfDrive: true, dest: to, origin: from, keepDriver: op.busy && /^(site|proj):/.test(op.busy) ? op.busy : null, steps: [makeDrive(from, to, false, 'Presun stroja po ceste'), { k: 'evt', e: 'selfArrived' }] });
    emit('info', `${assetName(m)} sa presúva po vlastnej osi do mesta ${cn(to)}.`);
    return '';
  }
  const v = V(opt.vid), p = P(opt.did);
  if(!v||!machineTransportOptions(m).some(q=>q.method==='own'&&q.vid===v.id))return 'Nevhodný prepravník stroja.';
  const iss = vehicleIssue(v); if (iss) return iss;
  const df = driverFit(p, v); if (df) return df;
  const carrierGuard=serviceMoveGuard(calVehicleKeys(v.id,p.id),calVehicleKeys(v.id),to,S.t+Math.ceil(travel));if(carrierGuard)return carrierGuard;
  startJob({ kind: 'machine', vid: v.id, did: p.id, mid, dest: to, origin: v.city, steps: [
    makeDrive(v.city, from, false, 'Jazda po stroj'), makeWait(60, 'Nakládka stroja', 'machineOn'),
    makeDrive(from, to, true, 'Preprava stroja'), makeWait(45, 'Vykládka stroja', 'machineOff')] });
  m.status='transport';
  emit('info', `${v.plate} ide po ${assetName(m)} do mesta ${cn(from)}.`);
  return '';
}
/* Stavba: plan = { machine: {mid, opId, transport}, tippers: [{vid, did}] } */
function acceptSite(sid, plan) {
  const s = S.market.sites.find(x => x.id === sid);
  if (!s||s.exp<=S.t||s.startBy<=S.t) return 'Ponuka už nie je k dispozícii.';
  if(s.small&&!s.small.won)return 'Najprv vyhrajte ponuku v Malé zákazky.';
  if(!plan)return 'Vyberte techniku.';
  if (s.need === 'tipper') {
    if (!plan.tippers || plan.tippers.length !== s.units) return `Treba ${s.units} sklápač(e).`;
    for (const u of plan.tippers) {
      const v = V(u.vid), p = P(u.did);
      const reason=haulBlockReason(v);if(reason)return (v?v.plate+': ':'')+reason;
      if(s.small&&(contractBound(v)||serviceFleet(v)||roadRentalExpired(v)))return 'Vozidlo je rezervované na inú povinnosť.';
      const df = driverFit(p, v); if (df) return `${p ? p.n : 'Vodič'}: ${df}`;
    }
  } else {
    const m = MA(plan.mid), op = P(plan.opId);
    if (!m) return 'Vyber stroj.';
    if (!machineFit(m,s.need,s.attachment)) return 'Stroj nevyhovuje požiadavke.';
    if (m.status !== 'idle'||!m.city||m.siteId||m.proj||m.hire?.until<=S.t) return 'Stroj nie je voľný alebo nájom vypršal.';
    if(wearOf(m)>=110||componentIssue(m))return componentIssue(m)||'Stroj potrebuje servis.';
    if (!machineOperator(op,m) || logisticsDriver(op) || op.busy || op.absent) return 'Vyber voľného strojníka.';
    if (model(m).cls === 'crane' && !op.lic.includes('ZER')) return 'Mobilný žeriav smie obsluhovať len strojník s preukazom žeriavnika.';
    if(!plan.transport||m.city!==s.city&&!machineTransportOptions(m).some(q=>!q.issue&&q.method===plan.transport.method&&(q.method!=='own'||q.vid===plan.transport.vid)))return 'Vyberte vhodnú prepravu stroja.';
    if(m.city!==s.city&&plan.transport.method==='external'&&S.money<externalPrice(m.city,s.city,model(m).w))return 'Nedostatok hotovosti na prepravu.';
  }
  const calKeys0=s.need==='tipper'?plan.tippers.flatMap(u=>calVehicleKeys(u.vid,u.did)):calMachineKeys(plan.mid,plan.opId,plan.transport);
  const cGuard=calendarGuard(calKeys0,S.t+Math.ceil((s.days*7/5+2)*1440));if(cGuard)return cGuard;
  if(s.need==='tipper'&&(new Set(plan.tippers.map(u=>u.vid)).size!==s.units||new Set(plan.tippers.map(u=>u.did)).size!==s.units))return 'Každá jednotka potrebuje vlastného vodiča a vozidlo.';
  S.market.sites = S.market.sites.filter(x => x !== s);
  const site = Object.assign(s, { status: 'accepted', accepted: S.t, workedDays: 0, dayMin: 0, earned: 0, hoursTotal: 0,res:{},economy:ecoNew() });
  S.sites.push(site);
  const plannedHours=site.days*site.hours;
  if(site.need==='tipper'){
    site.ecoPlanCost=plan.tippers.reduce((sum,u)=>{
      const v=V(u.vid),d=P(u.did),distance=plannedHours*27,access=km(v.city,site.city);
      const haul=estimate(v,d,{from:v.city,to:site.city,km:access,pay:0,dh:96});
      return sum+haul.cost+plannedHours*(model(v).f/100*27*S.diesel+18)+ecoWage(d,plannedHours*60)+ecoWear(v,distance)+ecoCapital(v,plannedHours*60);
    },0);
  }else{
    const m=MA(plan.mid),op=P(plan.opId),access=m.city===site.city?0:plan.transport.method==='external'?externalPrice(m.city,site.city,model(m).w):plan.transport.method==='self'?(km(m.city,site.city)/Math.max(1,model(m).drive||1))*(machineFuel(m)*S.diesel+ecoWage(op,60)+ecoWear(m,1)+ecoCapital(m,60)):plan.transport.vid&&V(plan.transport.vid)?estimate(V(plan.transport.vid),P(plan.transport.did),{from:m.city,to:site.city,km:km(m.city,site.city),pay:0,dh:96}).cost:0;
    site.ecoPlanCost=access+plannedHours*(machineFuel(m)*S.diesel+ecoWear(m,1)+ecoWage(op,60)+ecoCapital(m,60));
  }
  if (s.need === 'tipper') {
    site.res.tippers = plan.tippers.map(u => u.vid); site.res.drivers = plan.tippers.map(u => u.did);
    for (const u of plan.tippers) {
      const v = V(u.vid), p = P(u.did);
      v.siteId = site.id;
      startJob({ kind: 'site', vid: v.id, did: p.id, dest: site.city, origin: v.city, keepDriver: 'site:' + site.id, steps: [makeDrive(v.city, site.city, false, 'Jazda na stavbu'), { k: 'evt', e: 'siteArrived' }] });
    }
  } else {
    const m = MA(plan.mid), op = P(plan.opId);
    site.res.mid = m.id; site.res.op = op.id;
    m.siteId = site.id; op.busy = 'site:' + site.id;
    const r = moveMachine(m.id, site.city, plan.transport.method === 'self' ? { method: 'self', did: op.id } : plan.transport);
    if (r) { // vráť späť
      m.siteId = null; op.busy = null; S.sites = S.sites.filter(x => x !== site); S.market.sites.push(s); delete s.status; return r;
    }
  }
  emit('ok', `Prijatá stavebná zákazka: ${s.kind}, ${cn(s.city)}, začiatok do ${fmtT(s.startBy)}.`);
  return '';
}
function siteReady(site) {
  if (site.need === 'tipper') return site.res.tippers.every(id => { const v = V(id); return v && v.status === 'site' && v.city === site.city; });
  const m = MA(site.res.mid); return m && m.status === 'site' && m.city === site.city;
}
function releaseSite(site) {
  if (site.need === 'tipper') {
    site.res.tippers.forEach(id => { const v = V(id); if (v) { v.siteId = null; if (v.status === 'site') v.status = 'idle'; } });
    site.res.drivers.forEach(id => { const p = P(id); if (p && p.busy === 'site:' + site.id) p.busy = null; });
  } else {
    const m = MA(site.res.mid), op = P(site.res.op);
    if (m) { m.siteId = null; if (m.status === 'site') m.status = 'idle'; }
    if (op && op.busy === 'site:' + site.id) op.busy = null;
  }
}
function cancelSite(id) {
  const site = SITE(id); if (!site || site.status === 'done'||site.status==='cancelled') return;
  const pen = round(site.value * 0.15, 10);
  post('pokuty', `Zmluvná pokuta – zrušená stavba ${site.kind}, ${cn(site.city)}`, -pen);
  S.rep = Math.max(0, S.rep - 8);
  releaseSite(site); site.status = 'cancelled';site.done=S.t;ecoData(site).other+=pen;saveSiteEconomy(site);
  emit('bad', `Stavba ${site.kind} (${cn(site.city)}) zrušená, pokuta ${pen} €.`);
}
function tickSites() {
  const mod = minOfDay(S.t), wd = isWorkday(S.t);
  for (const site of S.sites) {
    if (site.status !== 'accepted' && site.status !== 'running') continue;
    const end = 420 + site.hours * 60 + (site.hours > 6 ? 30 : 0);
    if (site.status === 'accepted' && S.t > site.startBy + 600 && site.hoursTotal === 0) {
      const pen = round(site.value * 0.15, 10);
      post('pokuty', `Zmluvná pokuta – nenastúpenie na stavbu ${site.kind}, ${cn(site.city)}`, -pen);
      S.rep = Math.max(0, S.rep - 10); releaseSite(site); site.status = 'cancelled';site.done=S.t;ecoData(site).other+=pen;saveSiteEconomy(site);
      emit('bad', `Na stavbu ${site.kind} (${cn(site.city)}) sme nenastúpili včas. Zákazka zrušená, pokuta ${pen} €.`);
      continue;
    }
    if (wd && mod >= 420 && mod < end && !(mod >= 660 && mod < 690 && site.hours > 6) && siteReady(site)) {
      const units=site.need==='tipper'?site.res.tippers.map(V):[MA(site.res.mid)];
      if(units.map(a=>fieldRepair(a,null,null,site)).some(Boolean))continue;
      if (site.status === 'accepted') { site.status = 'running'; emit('ok', `Stavba ${site.kind} (${cn(site.city)}) – práce sa začali.`); }
      site.dayMin++;
      if (site.need === 'tipper') {
        site.res.tippers.forEach((id,i)=>{const v=V(id);v.odo+=.45;advanceTyres(v,.45,true);const c=model(v).f/100*.45*S.diesel+.3;cost('palivo',c);const q=ecoData(site);q.fuel+=c;ecoUse(q,v,P(site.res.drivers[i]),1,.45,true);});
      } else {
        const m=MA(site.res.mid);m.mth+=1/60;const c=machineFuel(m)/60*S.diesel;cost('palivo',c);const q=ecoData(site);q.fuel+=c;ecoUse(q,m,P(site.res.op),1,1/60);
      }
    }
    if (mod === end && site.dayMin > 0) {
      { const ids = site.need === 'tipper' ? (site.res.drivers || []) : [site.res.op]; for (const id of ids) { const pp = P(id); if (pp && !pp.absent && rnd() < 0.00025 * (6 - (pp.sk || 3)) * (S.diff ? diff().risk : 1)) injury(pp, 'na stavbe'); } }
      const h = site.dayMin / 60, units = site.need === 'tipper' ? site.units : 1;
      const amt = round(h * site.rate * units, 0.01);
      post('trzby-stavby', `Faktúra ${site.client}: ${site.kind}, ${h.toFixed(1).replace('.', ',')} h × ${units} × ${site.rate} €`, amt);
      site.earned += amt; site.hoursTotal += h * units; S.stats.siteHours += h * units;
      perfAdd('k', site.need === 'tipper' ? 'stavby-sklapace' : 'stavby-stroje', 0, amt);
      if (site.need === 'tipper') { const n = (site.res.tippers || []).length || 1; (site.res.tippers || []).forEach(id => perfAdd('v', id, 0, amt / n)); (site.res.drivers || []).forEach(id => { perfAdd('p', id, 0, amt / n); perfAdd('p', id, 3, h); }); }
      else { perfAdd('v', site.res.mid, 0, amt); perfAdd('p', site.res.op, 0, amt); perfAdd('p', site.res.op, 3, h); }
      if (!site.perfCounted) { site.perfCounted = true; perfAdd('k', site.need === 'tipper' ? 'stavby-sklapace' : 'stavby-stroje', 1, 1); }
      if (h >= site.hours * 0.6) site.workedDays++;
      site.dayMin = 0;
      if (site.workedDays >= site.days) {
        site.status = 'done'; site.done = S.t;saveSiteEconomy(site); releaseSite(site); S.rep = Math.min(100, S.rep + 2); S.stats.sitesDone = (S.stats.sitesDone || 0) + 1;
        emit('ok', `Stavba ${site.kind} (${cn(site.city)}) dokončená. Spolu fakturované ${Math.round(site.earned).toLocaleString('sk-SK')} €.`);
      }
    }
  }
}

/* ---------- majetok: nákup, predaj, servis, STK, návesy ---------- */
function dealerModels(id){
  const d=D.DEALERS.find(x=>x.id===id);if(!d)return [];
  return D.MODELS.filter(m=>!m.used&&(!d.special||m.special)&&d.cats.includes(m.cat)&&(!d.brands||d.brands.includes(m.brand))&&(!d.classes||d.classes.includes(m.cls)));
}
function dealerQuote(id,modelId,body=null){
  const d=D.DEALERS.find(x=>x.id===id),m=D.MI[modelId];
  if(!d||!m||!dealerModels(id).includes(m))return {error:'Predajca tento model neponúka.'};
  if(body&&(!m.bodies||!Object.hasOwn(m.bodies,body)))return {error:'Nevhodná nadstavba.'};
  const b=body||(m.bodies?Object.keys(m.bodies)[0]:null);
  const price=money2((m.price+(b?m.bodies[b]:0))*(d.priceFactor||1));
  return {price,body:b,city:d.city,dealer:d.id,name:d.n,minutes:Math.round(km(d.city,S.company.hq)+(d.leadHours||18)*60)};
}
function buy(modelId, body, finance, dealerId) {
  const m = D.MI[modelId],q=dealerQuote(dealerId,modelId,body);
  if(q.error)return q.error;
  if(!['cash','lease'].includes(finance))return 'Neplatný spôsob financovania.';
  if (m.cls === 'crane' && !unlocked('crane')) return lockMsg('crane');
  const price=q.price;body=q.body;
  if (finance === 'lease') {
    const down = round(price * 0.2, 1);
    if (S.money < down) return 'Nedostatok peňazí na akontáciu.';
    post('nakup', `Akontácia leasingu – ${m.brand} ${m.model}`, -down);
  } else {
    if (S.money < price) return 'Nedostatok peňazí.';
    post('nakup', `Nákup – ${m.brand} ${m.model}${body ? ', ' + D.BODIES[body].n : ''}`, -price);
  }
  const a = addAsset(m, body, null, { price });
  if (finance === 'lease') S.leases.push({ id: nid(), aid: a.id, cat: a.cat, txt: `${m.brand} ${m.model}`, monthly: round(price * 0.8 * 1.065 / 48, 0.01), left: 48 });
  a.dealer=q.dealer;delivery(a,q.city,S.company.hq,'Dodanie – '+q.name,q.minutes);
  return '';
}
function buyUsed(uid,finance='cash',expected=null) {
  const u = S.market.used.find(x => x.id === uid);
  if (!u) return 'Ponuka už nie je dostupná.';
  if(u.kind==='bus')return 'Autobus vyberte s cieľovou základňou.';
  const m = D.MI[u.model];if(!m||!Number.isFinite(u.price)||u.price<=0)return 'Neplatná ponuka.';
  if(m.cls==='crane'&&!unlocked('crane'))return lockMsg('crane');
  if(!['cash','lease'].includes(finance)||finance==='lease'&&!ROAD_RENT_CATS.includes(m.cat))return 'Neplatný spôsob financovania.';
  if(expected!==null&&expected!==u.price)return 'Cena ponuky sa zmenila.';
  const down=finance==='lease'?round(u.price*.2,1):u.price;
  if (S.money < down) return 'Nedostatok peňazí.';
  post('nakup', (finance==='lease'?'Akontácia jazdeného – ':'Nákup jazdeného – ')+m.brand+' '+m.model+' ('+u.year+')',-down);
  S.market.used = S.market.used.filter(x => x !== u);
  const a = addAsset(m, u.body, null, { wear: u.wear, odo: u.odo, price: u.price, year: u.year, stk: rint(20, 300) * 1440, tyreType: pick(['letne', 'zimne', 'celorocne']), tyreKm: m.cat === 'machine' ? 0 : D.OPS[m.cat].tyreLife * (0.2 + rnd() * 0.7) });
  a.usedAgeAtBuy=Math.max(0,date(S.t).getUTCFullYear()-u.year);
  if(finance==='lease')S.leases.push({id:nid(),aid:a.id,cat:a.cat,txt:m.brand+' '+m.model+' (jazdené)',monthly:round(u.price*.8*1.065/48,.01),left:48});
  delivery(a, u.city, S.company.hq, 'Prevoz z bazáru');
  return '';
}
function delivery(a, from, to, txt,minutes=null) {
  const dur = minutes??Math.round(km(from, to) / 60 * 60 + 18 * 60);
  a.status = 'delivery'; a.city = null;
  S.deliveries.push({ id: nid(), kind: a.cat === 'machine' ? 'machine' : a.cat === 'trailer' ? 'trailer' : 'vehicle', aid: a.id, from, to, start: S.t, eta: S.t + dur, txt });
  emit('info', `${assetName(a)}: ${txt.toLowerCase()} do mesta ${cn(to)}, príchod ${fmtT(S.t + dur)}.`);
}
function tickDeliveries() {
  for (const d of S.deliveries.slice()) if (S.t >= d.eta) {
    const a = d.kind === 'machine' ? MA(d.aid) : d.kind === 'trailer' ? T(d.aid) : V(d.aid);
    S.deliveries = S.deliveries.filter(x => x !== d);
    if (!a) continue;
    if (d.kind === 'machine' && d.txt === 'Externá preprava') { machineArrived(a, d.to); continue; }
    a.city = d.to; a.status = a.siteId ? 'site' : 'idle';
    emit('ok', `${assetName(a)} dorazil do mesta ${cn(d.to)} a je pripravený.`);
  }
}
function assetValue(a) {
  if(a.hire||a.roadRental)return 0;
  const ageY = (S.t - a.bought) / 525600 + (a.usedAgeAtBuy ?? Math.max(0,2027 - (a.year || 2027)));
  return round(a.price * Math.max(0.2, 0.85 - ageY * 0.08 - wearOf(a) / 500 - Math.min(120,Math.max(...componentRows(a).map(x=>x.wear)))*.0007), 100);
}
function sell(kind, id) {
  const list = kind === 'vehicle' ? S.vehicles : kind === 'trailer' ? S.trailers : S.machines;
  const a = list.find(x => x.id === id);
  if(a?.hire||a?.roadRental)return 'Prenajatá technika nie je váš majetok.';
  if (!a || a.status !== 'idle'||a.fieldUntil>S.t) return 'Predať sa dá len voľný majetok.';
  if(kind==='vehicle'&&(logisticsVehicle(a)||mkdVehicle(a)))return 'Najprv vymeňte zmluvné vozidlo alebo ukončite kontrakt.';
  if(calList().some(x=>calLive(x)&&x.keys.includes((kind==='vehicle'?'v:':kind==='machine'?'m:':'t:')+id)))return 'Majetok má rezerváciu v kalendári. Najprv ju zrušte.';
  if (S.leases.some(l => l.aid === id && l.left > 0)) return 'Majetok je na leasing – najprv ho splať.';
  if (kind === 'vehicle' && a.trl) return 'Najprv odpoj náves.';
  if (kind === 'trailer' && a.on) return 'Náves je pripojený.';
  const val = assetValue(a);
  post('predaj', `Predaj – ${assetName(a)}`, val);
  if (kind === 'vehicle') S.vehicles = S.vehicles.filter(x => x !== a);
  else if (kind === 'trailer') S.trailers = S.trailers.filter(x => x !== a);
  else S.machines = S.machines.filter(x => x !== a);
  emit('info', `Predané: ${assetName(a)} za ${val.toLocaleString('sk-SK')} €.`);
  return '';
}
function service(kind,id,task='service',source='auto') {
  const a=serviceAsset(kind,id);
  if(!serviceFree(a))return 'Servis je možný len pri voľnom majetku v meste a voľnej súprave.';
  const q=maintenanceQuote(kind,id,task,source);if(q.error)return q.error;
  const slots=workshopCapacity(a.city);if(slots.used>=slots.cap)return 'Dielňa v meste má obsadené všetky servisné miesta.';
  const guard=calendarMaintenanceGuard(maintenanceKeys(a),S.t+q.minutes);if(guard)return guard;
  if(S.money+1e-7<q.cash)return 'Nedostatok financií na servis.';
  commitKit(q.kit);
  const label=task==='service'?'Pravidelný servis':'Výmena – '+COMP_DEFS[task].n;
  if(q.cash)post('servis',label+' – '+(a.plate||assetName(a))+' ('+partnerName(q.kit.partner)+')',-q.cash);
  logCost(a,'servis',label+' · '+partnerName(q.kit.partner),q.total);
  a.status='service';a.until=S.t+q.minutes;a.svcKind=task==='service'?'svc':'component';
  a.pendingMaintenance={task,life:q.kit.life,partner:q.kit.partner};a.workshopJob=workshopEntry(a,label,q);
  emit('info',assetName(a)+': '+label+' do '+fmtT(a.until)+'.');return '';
}
// Výjazd má vlastnú trasu, vodiča, náklady a zablokovaný cieľ až do vykonania práce.
const serviceFleet=v=>!!(v&&model(v)?.special);
const workshopJourney=j=>!!(j&&(j.kind==='support'||j.maintenance||j.vid&&serviceFleet(V(j.vid))));
function serviceContract(a){return a?logisticsVehicle(a.cat==='trailer'?V(a.on):a):null;}
function contractServiceCity(a,tasks=[]){
  const c=serviceContract(a);
  const root=maintenancePlantRoot(a);
  if(root&&!tasks.some(t=>t.source==='stock'))return root.city||J(root.job)?.dest||materialSite(root.plantId)?.city||S.company.hq;
  return c&&!tasks.some(t=>t.source==='stock')?c.from:mkdVehicle(a?.cat==='trailer'?V(a.on):a)&&a.city&&!tasks.some(t=>t.source==='stock')?a.city:S.company.hq;
}
function contractServiceFree(a,start,end){
  const c=serviceContract(a);
  if(!c){
    const mk=mkdVehicle(a?.cat==='trailer'?V(a.on):a);if(!mk)return true;
    for(let i=0;i<mk.weeks*mk.legs.length;i++){const slot=mkdSlot(mk,i);if(slot&&slot.open<end&&slot.dueAt>start)return false;}
    return true;
  }
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return false;
  start=Math.max(start,c.start);end=Math.min(end,c.until);
  for(let t=start;t<end;){
    const base=t-minOfDay(t),limit=Math.min(end,base+1440);
    if(c.days.includes(weekday(t))&&(LOG_SHIFT[c.shift]||[]).some(([a,b])=>t<base+b&&limit>base+a))return false;
    t=limit;
  }
  return true;
}
function supportQuote(kind,id,vid,did,task='service',to=S.company.hq){
  const a=serviceAsset(kind,id),v=V(vid),d=P(did),special=v&&model(v).special;
  if(!a||!v||a===v||!special)return {error:'Vyberte vhodné výjazdové vozidlo.'};
  if(!a.city||a.fieldUntil>S.t||!['idle','site','coupled','plant'].includes(a.status))return {error:'Cieľ musí stáť v dostupnom meste.'};
  if(a.trl&&!['idle','coupled'].includes(T(a.trl)?.status)||a.on&&!maintenanceIdle(V(a.on)))return {error:'Súprava musí byť odstavená.'};
  if(kind==='vehicle'&&winterBound(a))return {error:'Najprv uvoľnite vozidlo zo zimnej pohotovosti.'};
  if(special==='tow'&&(a.trl||a.on||serviceContract(a)))return {error:'Odťah vyžaduje samostatné vozidlo mimo zmluvnej kapacity.'};
  if(a.status==='site'&&kind!=='machine')return {error:'Najprv uvoľnite vozidlo zo stavby.'};
  const issue=vehicleIssue(v)||driverFit(d,v);if(issue)return {error:issue};
  const distance=km(v.city,a.city);
  const keys=[...maintenanceKeys(a),...calVehicleKeys(vid,did)];
  let q,planned=null,minutes,fee;
  if(special==='tow'){
    if(kind!=='vehicle'||!CITY[to]||a.city===to||a.status!=='idle')return {error:'Odťah je pre samostatné vozidlo do iného mesta.'};
    const weight={car:2,van:3.5,c75:7.5,c12:12,tractor:20,tipper:32}[a.cat];
    if(!weight||weight>model(v).towLimit)return {error:'Odťahovka nemá dostatočnú kapacitu.'};
    minutes=90;fee=money2(110+distance*.8+km(a.city,to)*1.3);
    const end=S.t+Math.ceil((distance+km(a.city,to))/speedOf(v)*90)+minutes+90;
    const guard=serviceMoveGuard(keys,maintenanceKeys(a),to,end);if(guard)return {error:guard};
  }else{
    const matching=calList().filter(x=>calPending(x)&&x.kind==='service'&&x.resource===maintenanceKeys(a)[0]&&x.task===task);
    planned=matching[0]||null;
    const compatible=t=>special==='tyre'?t.startsWith('tyre:'):!t.startsWith('tyre:')&&t!=='stk'&&t!=='bundle';
    if(task==='bundle'){
      if(!planned?.tasks?.length||!planned.tasks.every(t=>compatible(t.task)))return {error:'Zákazkový list obsahuje úkony, ktoré vybrané výjazdové vozidlo nevykonáva.'};
      const items=planned.tasks.map(t=>({task:t.task,quote:plannedMaintenanceQuote(kind,id,t.task,'local',a.city)}));
      if(items.some(t=>t.quote.error))return items.find(t=>t.quote.error).quote;
      q={items,minutes:items.reduce((n,t)=>n+t.quote.minutes,0),cash:items.reduce((n,t)=>n+t.quote.cash,0)};
    }else{
      if(!compatible(task))return {error:'Nevhodný typ výjazdu.'};
      q=plannedMaintenanceQuote(kind,id,task,'local',a.city);if(q.error)return q;
    }
    minutes=q.minutes;fee=money2(75+distance*.8);
    const end=S.t+Math.ceil(distance/speedOf(v)*90)+minutes+60;
    const guard=calendarGuard(keys,end,planned?.id??null);if(guard)return {error:guard};
  }
  const cash=money2((q?.cash||0)+fee);
  return {a,v,d,special,q,planned,minutes,fee,cash,to,eta:S.t+Math.ceil(distance/speedOf(v)*60)+minutes+(special==='tow'?Math.ceil(km(a.city,to)/speedOf(v)*60):0)};
}
function dispatchSupport(kind,id,vid,did,task='service',to=S.company.hq){
  const r=supportQuote(kind,id,vid,did,task,to);if(r.error)return r.error;
  if(S.money<r.cash)return 'Nedostatok financií na výjazd.';
  const {a,v,q,special,minutes,planned}=r,city=a.city;
  post('servis',(special==='tow'?'Odťah':'Mobilný servis')+' – '+assetName(a),-r.cash);
  logCost(a,special==='tyre'?'pneu':'servis',special==='tow'?'Odťah':'Mobilný servis',r.cash);
  const support={kind,id,task,special,to,prior:a.status,planId:planned?.id??null,historyId:workshopEntry(a,special==='tow'?'Odťah':'Mobilný servis – '+task,{minutes:r.eta-S.t,total:r.cash,cash:r.cash})};
  if(task==='bundle')support.items=q.items.map(t=>({task:t.task,next:t.quote.rows?.[0]?.next}));
  else if(special==='tyre')support.next=q.rows[0].next;
  a.status=special==='tow'?'transport':'field-service';
  const steps=[makeDrive(v.city,city,false,'Servisný výjazd')];
  if(special==='tow')steps.push(makeWait(45,'Naloženie / zaistenie','supportLoad'),makeDrive(city,to,true,'Odťah vozidla'),makeWait(45,'Odovzdanie vozidla','supportDone'));
  else steps.push(makeWait(minutes,'Oprava na mieste','supportDone'));
  const job=startJob({kind:'support',vid,did,origin:v.city,dest:special==='tow'?to:city,support,steps});
  if(planned){planned.status='running';planned.actualStart=S.t;planned.actualEnd=r.eta;planned.jobs=[job.id];planned.reason='Mobilný servis';}
  emit('info',v.plate+': výjazd k '+assetName(a)+' · '+cn(city)+'.');
  return '';
}
function finishSupport(job){
  const x=job.support,a=serviceAsset(x.kind,x.id);if(!a)return;
  if(x.special==='tow'){a.city=x.to;a.status='idle';}
  else{
    for(const item of x.items||[x]){
      if(item.task==='service'){a.svcAt=meterOf(a);a.svcLife=1;a.recall=false;}
      else if(item.task.startsWith('tyre:')){a.tyres=item.next;if(a.stored)delete a.stored[item.next.type];}
      else replaceComponent(a,item.task,1,'local');
    }
    a.status=maintenanceResume(a);
  }
  const row=workshopState().history.find(r=>r.id===x.historyId);if(row){row.status='done';row.end=S.t;}
  emit('ok',assetName(a)+': '+(x.special==='tow'?'odťah dokončený':'mobilný servis dokončený')+'.');
}
function stk(kind, id) {
  const a = (kind === 'vehicle' ? S.vehicles : S.trailers).find(x => x.id === id);
  if (!serviceFree(a)) return 'STK je možná len pri voľnej súprave v meste.';
  const guard=calendarMaintenanceGuard(maintenanceKeys(a),S.t+90);if(guard)return guard;
  const price = { car: 45, van: 60, c75: 95, c12: 115, tractor: 135, tipper: 135, trailer: 70 }[a.cat];
  post('stk', `STK a EK – ${a.plate}`, -price);
  logCost(a, 'servis', 'STK a emisná kontrola', price);
  a.status = 'service'; a.until = S.t + 90; a.svcKind = 'stk';a.workshopJob=workshopEntry(a,'STK a EK',{minutes:90,total:price,cash:price});
  return '';
}
function tickService() {
  for (const a of [...S.vehicles, ...S.trailers, ...S.machines]) if (a.status === 'service' && a.svcKind!=='network' && S.t >= a.until) {
    a.status = maintenanceResume(a);
    if (a.svcKind === 'winter') emit('ok', `${a.plate}: sypač a snehová radlica namontované.`);
    else if (a.svcKind === 'adr') { a.adr = true; emit('ok', `${a.plate}: ADR výbava namontovaná a schválená.`); }
    else if (a.svcKind === 'pneu') { a.tyres = a.newTyres; delete a.newTyres; emit('ok', `${a.plate || assetName(a)}: pneuservis hotový (${D.TYRES[a.tyres.type].toLowerCase()} pneumatiky).`); }
    else if (a.svcKind === 'recall') emit('ok', `${a.plate}: oprava v rámci zvolávacej akcie hotová.`);
    else if(a.svcKind==='bundle')finishBundle(a);
    else if (a.svcKind === 'stk') { a.stk = S.t + D.CATS[a.cat].stk * 30 * 1440; emit('ok', `${a.plate}: STK a EK vykonané, platné do ${fmtDate(a.stk)}.`); }
    else if(a.svcKind==='component'&&a.pendingMaintenance){const q=a.pendingMaintenance;replaceComponent(a,q.task,q.life,q.partner);emit('ok',assetName(a)+': výmena – '+COMP_DEFS[q.task].n+' dokončená.');}
    else { a.svcAt=meterOf(a);a.svcLife=a.pendingMaintenance?.life||1;a.recall=false;emit('ok',assetName(a)+': servis dokončený.'); }
    if(a.workshopJob)finishWorkshop(a);delete a.pendingMaintenance;
  }
}
function tyreQuote(kind,id,action,type,source='auto',withTrailer=true,city=null){
  const a=serviceAsset(kind,id);
  if(!a||!a.tyres||!['new','swap'].includes(action)||!Object.hasOwn(D.TYRES,type))return {error:'Neplatné pneumatiky.'};
  const items=[a,...(kind==='vehicle'&&withTrailer&&a.trl?[T(a.trl)]:[])],pool=[],rows=[];
  for(const x of items){
    if(!x)return {error:'Náves chýba.'};
    if(action==='swap'&&x.tyres.type===type)continue;
    const o=D.OPS[x.cat],factor=hqTyre(city||a.city),stored=action==='swap'&&x.stored&&Object.hasOwn(x.stored,type)?tyreData(x.stored[type]):null;
    const next=stored?{type,...stored}:null;
    if(stored){
      const labour=money2(o.tyreSwap*factor);rows.push({a:x,kit:null,next,labour,total:labour,cash:labour,minutes:90,lead:0});continue;
    }
    const full=o.tyreNew*(type==='celorocne'?1.12:1)*factor,labour=money2(full*.16);
    const kit=sourceKit('tyre:'+x.cat+':'+type,source,city||a.city,full-labour,pool);
    if(kit.error)return kit;
    rows.push({a:x,kit,next:{type,km:0,wearKm:0,life:kit.life,supplier:kit.partner},labour,total:money2(kit.unit+labour),cash:money2(kit.cash+labour),minutes:kit.lead+120,lead:kit.lead});
  }
  if(!rows.length)return {error:'Vozidlo už má tento druh pneumatík.'};
  return {rows,total:money2(rows.reduce((n,x)=>n+x.total,0)),cash:money2(rows.reduce((n,x)=>n+x.cash,0)),minutes:Math.max(...rows.map(x=>x.minutes)),lead:Math.max(...rows.map(x=>x.lead))};
}
function tyreService(kind,id,action,type,source='auto',withTrailer=true){
  const a=serviceAsset(kind,id);if(!a||!a.tyres||!serviceFree(a))return 'Pneuservis je možný len pri voľnej súprave v meste.';
  // Pripojený náves sa môže servisovať samostatne, ak je ťahač voľný.
  const q=tyreQuote(kind,id,action,type,source,withTrailer);if(q.error)return q.error;
  if(q.rows.some(x=>!serviceFree(x.a)))return 'Niektorá jednotka súpravy nie je voľná.';
  const slots=workshopCapacity(a.city);if(slots.used+q.rows.length>slots.cap)return 'Dielňa nemá dostatok voľných servisných miest pre súpravu.';
  const guard=calendarMaintenanceGuard([...new Set(q.rows.flatMap(x=>maintenanceKeys(x.a)))],S.t+q.minutes);if(guard)return guard;
  if(S.money+1e-7<q.cash)return 'Nedostatok financií na pneuservis.';
  if(q.cash)post('servis','Pneuservis – '+a.plate+' · '+D.TYRES[type],-q.cash);
  for(const row of q.rows){
    const x=row.a;commitKit(row.kit);
    if(action==='swap'){x.stored=x.stored||{};x.stored[x.tyres.type]=tyreData(x.tyres);delete x.stored[type];}
    else if(x.stored)delete x.stored[type]; // nový komplet nahrádza starú sezónnu sadu
    x.newTyres=row.next;
    const label=(row.kit?'Nová sada':'Prezutie')+' – '+D.TYRES[type];
    logCost(x,'pneu',label+' · '+(row.kit?partnerName(row.kit.partner):'uskladnené'),row.total);
    x.status='service';x.until=S.t+q.minutes;x.svcKind='pneu';x.workshopJob=workshopEntry(x,label,{...row,minutes:q.minutes});
  }
  emit('info',a.plate+': pneuservis do '+fmtT(S.t+q.minutes)+'.');return '';
}
function refuelNow(vid) {
  const v = V(vid);
  if (!v || v.status !== 'idle' || !v.city) return 'Tankovať možno len voľné vozidlo v meste.';
  if (model(v).ev) return 'Elektrické vozidlo sa nabíja samo počas jazdy.';
  const fromTank = v.city === S.company.hq ? refuelFromTank(v) : 0;
  const own = baseHasFuel(v.city);
  const amt = refuel(v, own ? 'vlastná čerpacia stanica' : 'čerpacia stanica ' + cn(v.city), own ? -ownFuelDisc(v.city) : 0.03);
  return amt || fromTank ? '' : 'Nádrž je plná.';
}
function migrate(st) {
  const prev = S; S = st;
  if(st.passenger)busState();
  st.speed=normalizeSpeed(st);
  st.costLog = st.costLog || [];
  workshopState();warehouseClerkState();garageState();ecoState();livingEconomy();livingWorld();
  for(const j of st.jobs||[])if(!j.economy){j.economy=ecoNew(true);j.economy.other=j.cost||0;j.ecoRef=ecoJobRef(j,V(j.vid),MA(j.mid));}
  for (const p of [...(st.staff || []), ...((st.market && st.market.cand) || [])]) { if (!p.tr) p.tr = pickTrait(p.age || 35); if (p.age == null) p.age = 35; if(p.role==='office'&&p.job==='mechanik'&&!p.lic?.length)p.lic=['B']; }
  if (st.auto && st.auto.on && !(st.staff || []).some(p => p.role === 'office' && p.job === 'dispecer')) { const d = genOffice('dispecer'); d.hired = st.t; st.staff.push(d); (st.log = st.log || []).unshift({ t: st.t, type: 'info', msg: `Autodispečer teraz potrebuje dispečerov (každý riadi 5 vozidiel). Prijali sme dispečera ${d.n}.` }); }
  if(st.market.usedVersion!==3){if(st.market.usedVersion===2){const existing=st.market.used.slice();for(let i=0;i<6;i++)existing.push(usedOffer(D.MODELS.filter(m=>m.drawbar)[i%5]));st.market.used=existing;st.market.usedVersion=3;}else expandUsed();}
  st.market.projects = st.market.projects || []; st.market.tenders = st.market.tenders || [];
  st.materials = st.materials || {sites:{},owned:[],entries:[]};
  st.calendar = Array.isArray(st.calendar)?st.calendar:[];
  st.construction=Array.isArray(st.construction)?st.construction:[];
  st.projects = st.projects || []; st.bank = st.bank || { loans: [] };
  for (const p of [...st.market.projects, ...st.market.tenders]) enableEarthwork(p);
  // Staršie uloženia majú jeden stroj; staré subdodávky už boli uhradené.
  for (const p of st.projects) {
    p.weekend = !!p.weekend;
    if(p.src==='state'){publicContract(p);if(p.status==='active'&&!p.roadPlan)p.roadPlan=planInfrastructure(p);if(p.status==='done')openInfrastructure(p,true);}
    for (const ph of p.phases || []) if (ph.k === 'dig' && ph.res && ph.res.mid != null && !ph.res.machines) {
      ph.res = { machines: [{ mid: ph.res.mid, op: ph.res.op }] };
    }
  }
  st.contracts = st.contracts || []; st.market.contracts = st.market.contracts || [];
  st.traffic = st.traffic || []; st.monthly = st.monthly || {};
  st.company.sector = D.businessSector(st.company.sector);
  st.company.branches = st.company.branches || []; st.insurance = st.insurance || { plan: 'standard', claims: [] };
  st.market.rfq = st.market.rfq || []; st.rfqResults = st.rfqResults || [];
  st.career = st.career || { level: 1, free: true };
  st.recv = st.recv || []; st.fuel = st.fuel || { card: 'none' };
  if (!st.career.synced) { st.career.synced = true; for (let i = 0; i < 4; i++) { const pr = careerProgress(); if (pr.next && pr.reqs.every(r => r.ok)) st.career.level++; else break; } }
  st.events = st.events || []; st.evLog = st.evLog || [];
  st.perf = st.perf || { v: {}, p: {}, k: {}, r: {} }; for (const v of st.vehicles) if (v.odoM == null) v.odoM = v.odo;
  st.diff = st.diff || 'normalna'; st.auto = st.auto || { on: false, minProfit: 80, maxEmpty: 150, intl: true, off: [] }; st.auto.strategy=st.auto.strategy==='utilization'?'utilization':'profit'; st.yearReports = st.yearReports || {};
  st.market.rentals = st.market.rentals || []; st.market.winter = st.market.winter || []; st.winter = st.winter || [];
  if (!st.competitors) genCompetitors();
  if (st.guideStart == null) { st.guideStart = st.vehicles.length + st.machines.length; st.guideDone = st.stats.done > 3; }
  rollWeather(true);
  for (const p of st.staff) { if (p.mor == null) p.mor = 72; if (p.vac == null) p.vac = 25; if (p.wd == null) p.wd = 0; }
  for (const v of st.vehicles) {
    const o = D.OPS[v.cat], m = D.MI[v.model];
    if (v.fuel == null) v.fuel = m.ev ? 0 : o.tank * 0.8;
    if (!v.tyres) v.tyres = { type: 'zimne', km: Math.min(v.odo * 0.3, o.tyreLife * 0.3) };
    v.cost = v.cost || {};
  }
  for (const a of [...st.vehicles, ...st.trailers]) if (a.odoStart == null) a.odoStart = a.odo;
  for (const t of st.trailers) { if (!t.tyres) t.tyres = { type: 'zimne', km: Math.min(t.odo * 0.3, D.OPS.trailer.tyreLife * 0.3) }; t.cost = t.cost || {}; }
  for (const m of st.machines) m.cost = m.cost || {};
  for(const a of [...st.vehicles,...st.trailers,...st.machines])ensureComponents(a);
  installFreightPack();installLogistics();fillMkdContracts();
  if(!st.publicMarketV2)fillPublicMarket();
  eastRefresh();
  for(const f of materialsState().owned){const fleet=plantFleet(f);for(const u of fleet?.units||[]){const a=u.kind==='machine'?MA(u.id):V(u.id);if(a?.plantId===f.id&&a.status==='idle')a.status='plant';}}
  S = prev;
  return st;
}
function couple(vid, tid) {
  const v = V(vid), t = T(tid);
  if (!trailerFits(v,t)) return 'Nekompatibilné vozidlo a typ prípojného vozidla.';
  if (v.status !== 'idle' || t.status !== 'idle') return 'Vozidlo aj prípojné vozidlo musia byť voľné.';
  if (v.city !== t.city) return 'Náves musí byť v rovnakom meste ako ťahač.';
  if (v.trl) return 'Vozidlo už má príves alebo náves.';
  if(logisticsVehicle(v)||mkdVehicle(v)||t.roadRental&&contractBound(v))return 'Vozidlo je súčasťou zmluvnej kapacity.';
  if (t.on) return 'Náves je pripojený k inému ťahaču.';
  if(calList().some(x=>calLive(x)&&calIntersect(['v:'+vid,'t:'+tid],x.keys||[])))return 'Súprava má rezerváciu v kalendári. Najprv upravte alebo zrušte plán.';
  v.trl = t.id; t.on = v.id;
  emit('info', `${v.plate} + náves ${t.plate} spojené.`);
  return '';
}
function uncouple(vid) {
  const v = V(vid); if (!v || !v.trl) return 'Ťahač nemá náves.';
  if(logisticsVehicle(v)||mkdVehicle(v))return 'Náves je súčasťou zmluvnej kapacity. Najprv vymeňte vozidlo.';
  if (v.status !== 'idle') return 'Ťahač musí byť voľný.';
  const t = T(v.trl); if(!t||t.status!=='idle')return 'Náves musí byť voľný.';
  if(calList().some(x=>calLive(x)&&calIntersect(calVehicleKeys(vid),x.keys||[])))return 'Súprava má rezerváciu v kalendári. Najprv upravte alebo zrušte plán.';
  t.on = null; t.city = v.city; v.trl = null;
  emit('info', `Náves ${t.plate} odpojený v meste ${cn(v.city)}.`);
  return '';
}
function hire(cid) {
  const c = S.market.cand.find(x => x.id === cid); if (!c) return 'Uchádzač už nie je k dispozícii.';
  S.market.cand = S.market.cand.filter(x => x !== c); c.hired = S.t; S.staff.push(c);
  emit('ok', `${c.n} nastupuje ako ${c.role === 'office' ? OFFICE[c.job].n.toLowerCase() : c.role === 'driver' ? 'vodič' : 'strojník'} (${c.sal} € mesačne).`);
  if(c.role==='office'&&c.job==='garazmajster')runGarageMaster();
  return '';
}
function fire(pid) {
  const p = P(pid); if (!p) return '';
  if(p.plantId!=null)return 'Najprv odoberte zamestnanca z techniky výrobného závodu.';
  if(p.tempConstruction)return 'Agentúrna zmluva uplynie automaticky; predplatné sa nevracia.';
  if(p.rentalMachine)return 'Externý strojník je súčasťou nájomnej zmluvy.';
  if(logisticsDriver(p)||mkdDriver(p))return 'Najprv nahraďte vodiča v zmluvnej flotile.';
  if (p.busy) return 'Zamestnanec je práve nasadený.';
  if(materialsState().owned.some(f=>f.operatorId===pid))return 'Najprv odoberte zamestnanca z výrobnej prevádzky.';
  if(constructionCrews().some(c=>c.members.includes(pid)))return 'Najprv odoberte zamestnanca zo stavebnej čaty.';
  if(calList().some(x=>calLive(x)&&x.keys.includes('p:'+pid)))return 'Zamestnanec má rezerváciu v kalendári. Najprv ju zrušte.';
  post('mzdy', `Odstupné – ${p.n}`, -p.sal);
  S.vehicles.forEach(v => { if (v.drv === pid) v.drv = null; });
  S.machines.forEach(m => { if (m.op === pid) m.op = null; });
  S.staff = S.staff.filter(x => x !== p);
  emit('info', `${p.n} ukončil pracovný pomer.`);
  return '';
}









/* ---------- faktúry, splatnosť, faktoring, vymáhanie ---------- */
const PAYER = { A: { n: 'Spoľahlivý platiteľ', late: 0.08, bad: 0, terms: [14, 30] }, B: { n: 'Bežný platiteľ', late: 0.3, bad: 0.005, terms: [30, 30] }, C: { n: 'Rizikový platiteľ', late: 0.55, bad: 0.05, terms: [45, 60] } };
function ensureTerms(o) {
  if (o.terms) return o;
  const r = rnd();
  o.payer = o.big || o.contractId ? 'A' : r < 0.45 ? 'A' : r < 0.85 ? 'B' : 'C';
  const t = PAYER[o.payer].terms; o.terms = o.big ? 60 : t[0] + Math.round(rnd() * (t[1] - t[0]) / 15) * 15;
  if (o.payer === 'C' && !o.payBoost) { o.pay = round(o.pay * 1.08, 5); o.payBoost = true; }
  if (S.diff === 'lahka') o.terms = Math.min(o.terms, 30);
  return o;
}
function invoiceIssue(o, amt, txt) {
  ensureTerms(o);
  const pr = PAYER[o.payer], due = S.t + o.terms * 1440;
  let pay = due;
  const r = rnd();
  if (r < pr.bad) pay = null; else if (r < pr.bad + pr.late) pay = due + rint(2, o.payer === 'C' ? 45 : 20) * 1440;
  S.recv = S.recv || [];
  const inv = { id: nid(), no: 'FA' + date(S.t).getUTCFullYear() + String(S.invNo = (S.invNo || 0) + 1).padStart(5, '0'), client: o.client, payer: o.payer, txt, amt: Math.round(amt * 100) / 100, issued: S.t, due, payAt: pay, status: 'open', ...(o.projectId?{projectId:o.projectId,projectKind:o.projectKind}: {}) };
  S.recv.push(inv);
  if (S.autoFactor) factorInv(inv, true);
  return inv;
}
function factorFee(inv) { const days = Math.max(0, (inv.due - S.t) / 1440); return Math.round(inv.amt * (0.012 + days * 0.0006 + (inv.payer === 'C' ? 0.01 : 0)) * 100) / 100; }
function factor(id, silent) { const inv = (S.recv || []).find(x => x.id === id) || (silent ? S.recv[S.recv.length - 1] : null); return factorInv(inv, silent); }
function factorInv(inv, silent) {
  if (!inv) return 'Faktúra neexistuje.';
  if (inv.status !== 'open') return 'Faktúru už nemožno postúpiť.';
  if (S.t > inv.due + 15 * 1440) return 'Faktoringová spoločnosť neodkupuje faktúry viac ako 15 dní po splatnosti.';
  const fee = factorFee(inv);
  post(inv.projectId?'trzby-projekty':'trzby-preprava', `Faktoring ${inv.no} – ${inv.client}`, inv.amt);
  post('uroky', `Poplatok za faktoring ${inv.no}`, -fee);
  inv.status = 'factored'; inv.closed = S.t;inv.fee=fee;ecoInvoice(inv);
  if (!silent) emit('info', `Faktúra ${inv.no} postúpená faktoringovej spoločnosti: prijaté ${Math.round(inv.amt - fee).toLocaleString('sk-SK')} € (poplatok ${fee.toLocaleString('sk-SK')} €).`);
  return '';
}
function collect(id) {
  const inv = (S.recv || []).find(x => x.id === id); if (!inv || inv.status !== 'open') return 'Faktúra nie je otvorená.';
  if (S.t < inv.due + 14 * 1440) return 'Vymáhať možno až 14 dní po splatnosti.';
  if (inv.collect) return 'Vymáhanie už prebieha.';
  const fee = Math.max(80, round(inv.amt * 0.05, 1));
  post('ostatne', `Vymáhanie pohľadávky ${inv.no} – advokátska kancelária`, -fee);
  inv.collectionFee=fee;ecoInvoice(inv);inv.collect = { at: S.t, ok: rnd() < 0.75 }; inv.payAt = inv.collect.ok ? S.t + rint(5, 15) * 1440 : null;
  emit('info', `Pohľadávka ${inv.no} (${inv.client}) odovzdaná na vymáhanie.`);
  return '';
}
function tickRecv() {
  for (const inv of S.recv || []) {
    if (inv.status !== 'open') continue;
    if (inv.payAt != null && S.t >= inv.payAt) {
      post(inv.projectId?'trzby-projekty':'trzby-preprava', `Úhrada faktúry ${inv.no} – ${inv.client}${S.t > inv.due + 1440 ? ` (${Math.round((S.t - inv.due) / 1440)} dní po splatnosti)` : ''}`, inv.amt);
      inv.status = 'paid'; inv.closed = S.t;ecoInvoice(inv);
    } else if (S.t > inv.due + (inv.collect ? 120 : 100) * 1440) {
      inv.status = 'bad'; inv.closed = S.t;ecoInvoice(inv); S.stats.badDebt = (S.stats.badDebt || 0) + inv.amt;
      emit('bad', `Pohľadávka ${inv.no} voči ${inv.client} (${Math.round(inv.amt).toLocaleString('sk-SK')} €) je nevymožiteľná a bola odpísaná.`);
    } else if (inv.collect && !inv.collect.ok && S.t > inv.collect.at + 20 * 1440 && !inv.collect.told) {
      inv.collect.told = true; emit('warn', `Vymáhanie pohľadávky ${inv.no} zatiaľ neúspešné – dlžník neplatí.`);
    }
  }
  if (S.recv && S.recv.length > 400) S.recv = S.recv.filter(x => x.projectId || x.status === 'open' || S.t - x.closed < 90 * 1440);
}
const recvOpen = () => (S.recv || []).filter(x => x.status === 'open');

/* ---------- vyjednávanie ceny ---------- */
function negotiate(id, price) {
  const o = S.market.orders.find(x => x.id === id); if (!o) return { err: 'Zákazka už nie je k dispozícii.' };
  if(o.mkdRecurring||o.small||o.worldId)return {err:'Cena tejto zákazky je zmluvne dohodnutá.'};
  if (o.neg) return { err: 'O tejto zákazke ste už vyjednávali.' };
  price = round(price, 5);
  const ratio = price / o.pay;
  if (!Number.isFinite(ratio)||ratio <= 1) return { err: 'Navrhnite vyššiu platnú cenu, než je ponuka.' };
  if (ratio > 1.3) return { err: 'Zákazník nebude rokovať o viac ako +30 %.' };
  o.neg = true;
  const k = Math.max(1.2,4.2 - S.rep / 40-(o.localKey?(localClient(o.localKey)?.trust||50)*.008:0)), pAcc = Math.max(0.03, 1 - (ratio - 1) * k * 2.2), r = rnd();
  if (r < pAcc) { o.pay = price; return { res: 'ok', pay: price, msg: `${o.client} súhlasí s cenou ${price.toLocaleString('sk-SK')} €.` }; }
  if (r < pAcc + (1 - pAcc) * 0.55) { const mid = round((o.pay + price) / 2, 5); o.pay = mid; return { res: 'counter', pay: mid, msg: `${o.client} ponúka kompromis: ${mid.toLocaleString('sk-SK')} €.` }; }
  if (rnd() < 0.35) { S.market.orders = S.market.orders.filter(x => x !== o); return { res: 'lost', msg: `${o.client} odmietol a zákazku zadal konkurencii.` }; }
  return { res: 'no', pay: o.pay, msg: `${o.client} trvá na pôvodnej cene ${o.pay.toLocaleString('sk-SK')} €.` };
}

/* ---------- palivové karty a fixácia ceny nafty ---------- */
const FUEL_CARDS = {
  none: { n: 'Bez karty', d: 'Platba pri stojane za bežné ceny.', fee: 0, disc: 0, tiers: [] },
  regio: { n: 'TatraFuel Regio', d: 'Zľava na sieti čerpacích staníc po Slovensku.', fee: 9, disc: 0.025, tiers: [[3000, 0.035], [8000, 0.045]] },
  euro: { n: 'EuroTank Business', d: 'Karta pre medzinárodnú dopravu – vyšší poplatok, vyššie zľavy pri veľkom odbere.', fee: 25, disc: 0.03, tiers: [[6000, 0.05], [15000, 0.065]] }
};
function cardDisc() { const c = FUEL_CARDS[(S.fuel && S.fuel.card) || 'none']; let d = c.disc; for (const [l, x] of c.tiers) if ((S.fuel.lastMonthL || 0) >= l) d = x; return d; }
function setFuelCard(k) { if (!FUEL_CARDS[k]) return 'Neznáma karta.'; S.fuel = S.fuel || {}; S.fuel.card = k; emit('info', k === 'none' ? 'Palivová karta zrušená.' : `Aktivovaná palivová karta ${FUEL_CARDS[k].n}.`); return ''; }
function lockFuel(days) {
  S.fuel = S.fuel || {};
  if (S.fuel.lock && S.fuel.lock.until > S.t) return 'Cenu už máte zafixovanú.';
  const price = Math.round((S.diesel + 0.025 + days * 0.0006) * 1000) / 1000;
  S.fuel.lock = { price, until: S.t + days * 1440, from: S.t };
  emit('info', `Cena nafty zafixovaná na ${price.toFixed(3).replace('.', ',')} €/l na ${days} dní.`);
  return '';
}
function fuelPrice() {
  S.fuel = S.fuel || {};
  const base = S.fuel.lock && S.fuel.lock.until > S.t ? S.fuel.lock.price : S.diesel;
  return base - cardDisc();
}
function monthlyFuel() {
  S.fuel = S.fuel || {};
  S.fuel.lastMonthL = Math.round(S.fuel.monthL || 0); S.fuel.monthL = 0;
  const c = FUEL_CARDS[S.fuel.card || 'none'];
  if (c.fee) { const n = S.vehicles.filter(v => !model(v).ev).length; if (n) post('palivo', `Palivové karty ${c.n} – ${n} ks`, -c.fee * n); }
}


/* ---------- sklad a zberná služba ---------- */
function buildWarehouse(city) {
  if (!unlocked('sklad')) return lockMsg('sklad');
  if (S.company.wh) return 'Sklad už máte.';
  if (campusBuilding('sklad')) return 'Sklad sa už stavia v areáli sídla.';
  if (!isBase(city)) return 'Sklad sa dá postaviť len na vlastnej základni (sídlo, pobočka, depo).';
  if (S.money < D.WAREHOUSE.price) return 'Nedostatok peňazí.';
  post('nakup', `Výstavba skladu a prekladiska – ${cn(city)}`, -D.WAREHOUSE.price);
  S.company.wh = { city, stock: 0, built: S.t, inT: 0, outT: 0 };
  emit('ok', `Sklad v meste ${cn(city)} je v prevádzke. Zberné zásielky sa objavia na burze každý pracovný deň ráno.`);
  return '';
}
function tickWarehouse() {
  const wh = S.company.wh; if (!wh) return;
  if (minOfDay(S.t) === 360 && isWorkday(S.t)) {
    const near = SK_CITIES.filter(c => c[0] !== wh.city && km(c[0], wh.city) <= 75).map(c => c[0]);
    const n = Math.min(near.length * 2, rint(3, 5) * (wh.lv || 1));
    for (let i = 0; i < n; i++) {
      const from = pick(near), d = km(from, wh.city), w = Math.round((0.3 + rnd() * 2.2) * 10) / 10, cls = w > 1.1 ? 'c75' : 'van', r = D.RATES[cls];
      S.market.orders.push({ id: nid(), cargo: 'parcels', title: 'Zberná služba – kusové zásielky do skladu', eq: 'dry', w, from, to: wh.city, km: Math.round(d), pay: round((r[0] + d * r[1]) * 1.15 * repMult(), 5), cls, dh: 8, exp: S.t + 420, client: 'Zákazníci zbernej služby', grp: true, payer: 'A', terms: 14 });
    }
  }
  if (S.t % 60 === 0 && wh.stock >= 10 && !S.market.orders.some(o => o.lh) && !S.jobs.some(j => j.order && j.order.lh)) {
    const hubs = ((wh.lv || 1) >= 3 ? ['BA', 'KE', 'ZA', 'BB', 'NR', 'PO', 'TT', 'TN', 'LM', 'PD', 'MI', 'RS', 'SN'] : ['BA', 'KE', 'ZA', 'BB', 'NR', 'PO', 'TT']).filter(c => CITY[c] && c !== wh.city && km(c, wh.city) > 80);
    const to = pick(hubs), d = km(wh.city, to), w = Math.min(24, Math.round(wh.stock * 10) / 10), cls = w > 12 ? 'tractor' : 'c12', r = D.RATES[cls];
    wh.stock = Math.round((wh.stock - w) * 10) / 10;
    S.market.orders.push({ id: nid(), cargo: 'pallets', title: 'Zberná služba – linková preprava zo skladu', eq: 'curtain', w, from: wh.city, to, km: Math.round(d), pay: round((r[0] + d * r[1]) * 1.2 + w * 9, 5), cls, dh: Math.ceil(d / 60 * 1.35 + 6), exp: S.t + 10 * 1440, client: 'Zberná služba – rozvoz', lh: true, payer: 'A', terms: 14 });
    emit('info', `Sklad ${cn(wh.city)}: pripravená linková preprava ${w} t do mesta ${cn(to)}.`);
  }
}
function monthlyWarehouse() {
  const wh = S.company.wh; if (!wh) return;
  post('ostatne', `Prevádzka skladu ${cn(wh.city)} – energie, ostraha, manipulácia`, -D.WAREHOUSE.monthly);
  post('najomne', `Skladné od zákazníkov – sklad ${cn(wh.city)}`, D.WAREHOUSE.income * (wh.lv || 1));
  perfAdd('k', 'sklad', 0, D.WAREHOUSE.income * (wh.lv || 1));
}

/* ---------- intermodálna preprava po železnici ---------- */
function railQuote(oid, tid) {
  const o = S.market.orders.find(x => x.id === oid); if (!o) return { err: 'Zákazka už nie je k dispozícii.' };
  if (!unlocked('rail')) return { err: lockMsg('rail') };
  if (!o.flex) return { err: 'Zákazník potrebuje presný termín – železnica sa nehodí.' };
  const t = tid && T(tid);
  const pos = t && t.city ? km(t.city, o.from) : 0;
  const fee = Math.round(pos * 1.2 + o.km * D.RAIL.perKm + D.RAIL.terminal + D.RAIL.lastMile);
  const hours = Math.ceil(o.km / D.RAIL.kmh + D.RAIL.wait + pos / 60);
  return { fee, hours, pos, ok: hours <= o.dh, profit: o.pay - fee };
}
function acceptRail(oid, tid) {
  const q = railQuote(oid, tid); if (q.err) return q.err;
  const o = S.market.orders.find(x => x.id === oid), t = T(tid);
  if (!t||model(t).drawbar) return 'Vyberte kompatibilný náves, nie ojový príves.';
  if (t.on || t.status !== 'idle' || !t.city) return 'Náves musí byť voľný a odpojený.';
  if (!model(t).eq.includes(o.eq) || model(t).pay < o.w) return 'Náves nevyhovuje nákladu.';
  if (!q.ok) return 'Železnica nestihne termín.';
  const cGuard=calendarGuard(['t:'+tid],S.t+q.hours*60);if(cGuard)return cGuard;
  S.market.orders = S.market.orders.filter(x => x !== o);
  post('subdodavky', `Intermodálna preprava ${cn(o.from)} → ${cn(o.to)} – privezenie, železnica, terminál`, -q.fee);
  t.status = 'rail'; t.city = null;
  S.rail = S.rail || []; S.rail.push({ id: nid(), o, tid, until: S.t + q.hours * 60, start: S.t });
  S.stats.rail = (S.stats.rail || 0) + 1;
  emit('info', `Náves ${t.plate} ide vlakom: ${cn(o.from)} → ${cn(o.to)}, príchod ${fmtT(S.t + q.hours * 60)}.`);
  return '';
}
function tickRail() {
  for (const r of (S.rail || []).filter(x => x.until <= S.t)) {
    const t = T(r.tid); if (t) { t.status = 'idle'; t.city = r.o.to; }
    const inv = invoiceIssue(r.o, r.o.pay, `${r.o.title}, ${cn(r.o.from)} → ${cn(r.o.to)} (železnica)`);
    S.stats.done++; S.stats.intl = (S.stats.intl || 0) + 1; S.rep = Math.min(100, S.rep + 0.4);
    perfAdd('k', 'zeleznica', 0, r.o.pay); perfAdd('k', 'zeleznica', 1, 1); perfRoute(r.o, r.o.pay);
    emit('ok', `Náves ${t ? t.plate : ''} dorazil vlakom do mesta ${cn(r.o.to)}. Faktúra ${inv.no} na ${r.o.pay.toLocaleString('sk-SK')} €.`);
  }
  S.rail = (S.rail || []).filter(x => x.until > S.t);
}

/* ---------- nabíjanie elektrických vozidiel cez noc ---------- */
function nightCharge() {
  for (const v of S.vehicles) {
    const m = model(v); if (!m.ev || v.status !== 'idle' || !v.city || v.soc >= m.ev * 0.95) continue;
    const kwh = (m.ev - v.soc) * m.f / 100, base = isBase(v.city), price = (base ? 0.24 : 0.45) * (v.city === S.company.hq && cLv('park') >= 2 ? 0.7 : 1), amt = kwh * price;
    v.soc = m.ev; cost('palivo', amt); logCost(v, 'palivo', base ? 'nabíjanie cez noc na základni' : 'nabíjanie cez noc – verejná nabíjačka', amt, { kwh: Math.round(kwh) });
  }
}


/* ---------- ľudia: body vodičov, úrazy, odmeny, školiace stredisko ---------- */
function violation(job, p, v) {
  const r = rnd(), tacho = r < 0.3;
  const pts = tacho ? 3 : rint(2, 4);
  p.pts = (p.pts || 0) + pts; p.ptsAt = S.t; S.stats.violations = (S.stats.violations || 0) + 1;
  let txt;
  if (tacho) { const f = round(rint(200, 650), 10);job.cost+=f;ecoData(job).other+=f; post('pokuty', `Pokuta – porušenie režimu práce a odpočinku (tachograf), ${p.n}`, -f); txt = `${p.n}: kontrola tachografu zistila porušenie doby jazdy. Pokuta pre firmu ${f} €, vodič +${pts} body.`; }
  else { p.mor = Math.max(0, (p.mor || 70) - 4); txt = `${p.n} (${v.plate}) prekročil rýchlosť – pokutu zaplatil sám, +${pts} body (spolu ${p.pts}/12).`; }
  emit('warn', txt);
  if (p.pts >= 12) {
    p.pts = 0; p.absent = { k: 'zakaz', until: S.t + 90 * 1440 }; if (!p.busy || p.busy === 'job:' + job.id) p.busyAfter = 'abs';
    emit('bad', `${p.n} dosiahol 12 bodov – zákaz činnosti (vedenia vozidla) na 3 mesiace. Po skončení jazdy nesmie šoférovať.`);
  }
}
function injury(p, where) {
  if(p.rentalMachine)return; // dodávateľ zabezpečuje personálnu náhradu
  const d = rint(7, 35), pay = round(p.sal / 30 * Math.min(10, d) * 0.45, 1);
  p.absent = { k: 'pn', until: S.t + d * 1440, injury: true }; p.busyAfter = 'abs';
  post('mzdy', `Náhrada príjmu pri dočasnej PN (pracovný úraz) – ${p.n}`, -pay);
  S.stats.injuries = (S.stats.injuries || 0) + 1; p.mor = Math.max(0, (p.mor || 70) - 6);
  emit('bad', `Pracovný úraz: ${p.n} sa zranil ${where}. PN ${d} dní, náhrada príjmu ${pay} €. Kurz bezpečnej jazdy znižuje riziko.`);
}
function reward(pid, amt) {
  const p = P(pid); if (!p) return '';if(p.tempConstruction)return 'Agentúrna odmena je súčasťou zmluvy.';if(p.rentalMachine)return 'Externý strojník má odmenu v cene nájmu.';
  if (S.money < amt) return 'Nedostatok peňazí.';
  post('mzdy', `Mimoriadna odmena – ${p.n}`, -amt);
  const gain = amt >= 500 ? 16 : amt >= 250 ? 10 : 5;
  p.boost = Math.min(30, (p.boost || 0) + gain); p.mor = Math.min(100, (p.mor || 70) + gain * 0.6);
  emit('ok', `${p.n} dostal odmenu ${amt} € – spokojnosť stúpla.`);
  return '';
}
function thirteenth() {
  const y = date(S.t).getUTCFullYear();
  if (S.paid13 === y) return 'Trinásty plat ste tento rok už vyplatili.';
  const sum = S.staff.reduce((a, p) => a + p.sal, 0);
  if (S.money < sum) return 'Nedostatok peňazí.';
  post('mzdy', `13. plat – ${S.staff.length} zamestnancov`, -sum);
  S.paid13 = y; S.staff.forEach(p => { p.boost = Math.min(30, (p.boost || 0) + 18); p.mor = Math.min(100, (p.mor || 70) + 12); });
  emit('ok', `Vyplatený 13. plat (${Math.round(sum).toLocaleString('sk-SK')} €). Zamestnanci sú spokojnejší.`);
  return '';
}
function teamEvent() {
  if (S.teamAt && S.t - S.teamAt < 60 * 1440) return 'Firemná akcia bola nedávno – ďalšia je možná o ' + Math.ceil((S.teamAt + 60 * 1440 - S.t) / 1440) + ' dní.';
  const cost_ = Math.max(300, S.staff.length * 65);
  if (S.money < cost_) return 'Nedostatok peňazí.';
  post('ostatne', `Firemná akcia – guláš a grilovačka (${S.staff.length} ľudí)`, -cost_);
  S.teamAt = S.t; S.staff.forEach(p => { p.boost = Math.min(30, (p.boost || 0) + 9); p.mor = Math.min(100, (p.mor || 70) + 6); });
  emit('ok', `Firemná akcia sa vydarila (${cost_} €). Spokojnosť tímu stúpla.`);
  return '';
}
const SCHOOL = { price: 120000, disc: 0.4, faster: 0.3, monthly: 1300, income: 2900 };
function buildSchool() {
  if (!unlocked('skola')) return lockMsg('skola');
  if (S.company.school) return 'Školiace stredisko už máte.';
  if (campusBuilding('skola')) return 'Stredisko sa už stavia v areáli sídla.';
  if (S.money < SCHOOL.price) return 'Nedostatok peňazí.';
  post('nakup', `Výstavba školiaceho strediska – ${cn(S.company.hq)}`, -SCHOOL.price);
  S.company.school = { built: S.t };
  emit('ok', 'Školiace stredisko je otvorené: vlastné školenia o 40 % lacnejšie a o 30 % kratšie, zarábate aj na kurzoch pre iné firmy.');
  return '';
}
/* ---------- firemný areál v sídle (budovy s úrovňami) ---------- */
const CAMPUS = {
  admin: { n: 'Administratívna budova', lv: [
    { n: 'Kontajnerová kancelária', d: 'Začiatok firmy – dispečing v stavebnej bunke.' },
    { n: 'Kancelárska budova', price: 65000, days: 14, lvl: 2, up: 300, d: 'Obchodné oddelenie: zákazky o 3 % lepšie zaplatené, spokojnosť ľudí +3.' },
    { n: 'Sídlo firmy', price: 240000, days: 30, lvl: 4, up: 900, req: { dielna: 2 }, d: 'Reprezentatívne sídlo: zákazky o 6 % lepšie zaplatené, spokojnosť ľudí +6.' }] },
  dielna: { n: 'Dielňa', lv: [
    { n: 'Bez dielne', d: 'Servis robia externé servisy.' },
    { n: 'Garáž s montážnou jamou', price: 45000, days: 10, lvl: 1, up: 250, d: 'Servis v sídle o 15 % lacnejší.' },
    { n: 'Servisná hala', price: 150000, days: 21, lvl: 2, up: 600, d: 'Servis v sídle o 30 % lacnejší a o 30 % rýchlejší, pneuservis o 15 % lacnejší.' },
    { n: 'Servisné centrum s umyvárkou', price: 330000, days: 35, lvl: 3, up: 1300, req: { admin: 1 }, d: 'Servis o 40 % lacnejší a o 50 % rýchlejší, pneuservis o 25 % lacnejší, umyvárka – spokojnosť vodičov +3.' }] },
  park: { n: 'Parkovisko', lv: [
    { n: 'Štrková plocha', cap: 8, d: 'Miesto pre 8 vozidiel a strojov. Nad kapacitu sa platí parkovné ako mimo základne.' },
    { n: 'Asfaltové parkovisko', price: 38000, days: 8, lvl: 1, up: 120, cap: 20, d: 'Miesto pre 20 vozidiel a strojov.' },
    { n: 'Strážené parkovisko s nabíjačkami', price: 110000, days: 14, lvl: 3, up: 450, cap: 50, d: '50 miest, ostraha – poistné o 5 % nižšie, nabíjanie elektrických vozidiel v sídle o 30 % lacnejšie.' }] },
  cerpacia: { n: 'Čerpacia stanica', lv: [
    { n: 'Mobilná nádrž', d: 'Nafta v sídle o 6 centov lacnejšia.' },
    { n: 'Firemná čerpacia stanica', price: 55000, days: 8, lvl: 2, up: 200, d: 'Nafta v sídle o 10 centov lacnejšia.' },
    { n: 'Stanica s LNG a rýchlonabíjaním', price: 160000, days: 18, lvl: 4, up: 500, income: 1900, d: 'Nafta o 12 centov lacnejšia a predaj paliva cudzím dopravcom (príjem asi 1 900 € mesačne).' }] },
  sklad: { n: 'Sklad a logistika', lv: [
    { n: 'Bez skladu', d: 'Zberná služba nie je k dispozícii.' },
    { n: 'Sklad s prekladiskom', price: 65000, days: 12, lvl: 3, d: 'Zberná služba: kusové zásielky z okolia 75 km každý pracovný deň a linkové prepravy.' },
    { n: 'Logistické centrum', price: 260000, days: 30, lvl: 4, up: 700, d: 'Dvojnásobok zberných zásielok, skladné dvojnásobné.' },
    { n: 'Distribučné centrum', price: 620000, days: 45, lvl: 5, up: 1600, req: { admin: 2 }, d: 'Trojnásobok zberných zásielok aj skladného, linky do celého Slovenska.' }] },
  skola: { n: 'Školiace stredisko', lv: [
    { n: 'Bez strediska', d: 'Školenia v externých strediskách.' },
    { n: 'Školiace stredisko', price: 120000, days: 14, lvl: 3, d: 'Školenia o 40 % lacnejšie a o 30 % kratšie, príjem z kurzov pre iné firmy.' },
    { n: 'Dopravná akadémia', price: 190000, days: 28, lvl: 5, up: 800, d: 'Školenia o 60 % lacnejšie a o 50 % kratšie, príjem z kurzov dvojnásobný.' }] }
};
function campus() { S.company.campus = S.company.campus || { admin: 0, dielna: 0, park: 0, cerpacia: 0, build: [] }; S.company.campus.build = S.company.campus.build || []; return S.company.campus; }
function cLv(k) {
  if (k === 'sklad') return S.company.wh ? (S.company.wh.lv || 1) : 0;
  if (k === 'skola') return S.company.school ? (S.company.school.lv || 1) : 0;
  return (campus()[k]) || 0;
}
const campusBuilding = k => campus().build.find(b => b.k === k);
function campusCan(k) {
  const B = CAMPUS[k]; if (!B) return 'Neznáma budova.';
  const cur = cLv(k), nx = B.lv[cur + 1];
  if (!nx) return 'Budova je na najvyššej úrovni.';
  if (campusBuilding(k)) return 'Táto budova sa už stavia.';
  if (campus().build.length >= 2) return 'Naraz sa dajú stavať najviac dve budovy.';
  if (!(!S.career || S.career.free) && level() < nx.lvl) return `Odomkne sa na úrovni ${nx.lvl} – ${LEVELS[nx.lvl - 1].n}.`;
  for (const [rk, rv] of Object.entries(nx.req || {})) if (cLv(rk) < rv) return `Najprv treba: ${CAMPUS[rk].n} – ${CAMPUS[rk].lv[rv].n}.`;
  if (S.money < nx.price) return 'Nedostatok peňazí.';
  return '';
}
function ownCrew() {
  const hq = S.company.hq;
  const m = S.machines.find(x => x.status === 'idle' && x.city === hq && ['excavator', 'wheeled', 'backhoe', 'mini', 'loader'].includes(model(x).cls));
  const v = S.vehicles.find(x => x.status === 'idle' && x.city === hq && (isTipper(x) || x.body === 'sklapac'));
  return m && v ? { m, v } : null;
}
function campusUpgrade(k, own) {
  const err = campusCan(k); if (err) return err;
  const B = CAMPUS[k], to = cLv(k) + 1, nx = B.lv[to];
  let price = nx.price, days = nx.days, crew = null;
  if (own) { crew = ownCrew(); if (!crew) return 'V sídle treba voľný stroj na zemné práce (rýpadlo alebo nakladač) a voľný sklápač.'; price = round(price * .88, 100); days = Math.max(2, Math.round(days * .9)); }
  post('nakup', `Areál ${cn(S.company.hq)} – výstavba: ${nx.n}${own ? ' (zemné práce vlastnými strojmi)' : ''}`, -price);
  const b = { k, to, start: S.t, end: S.t + days * 1440, price };
  if (crew) { b.own = { mid: crew.m.id, vid: crew.v.id, until: S.t + Math.round(days * .3) * 1440 }; crew.m.status = 'site'; crew.v.status = 'site'; }
  campus().build.push(b);
  emit('ok', `Začala sa výstavba: ${nx.n}. Hotové ${fmtT(b.end)}.${crew ? ` Zemné práce robia vaše stroje do ${fmtT(b.own.until)}.` : ''}`);
  return '';
}
function tickCampus() {
  tickBranchCampuses();
  const c = campus();
  for (const b of c.build) if (b.own && !b.own.done && S.t >= b.own.until) { b.own.done = true; const m = MA(b.own.mid), v = V(b.own.vid); if (m && m.status === 'site') m.status = 'idle'; if (v && v.status === 'site') v.status = 'idle'; emit('info', 'Areál: zemné práce vlastnými strojmi sú hotové, stroj a sklápač sú opäť voľné.'); }
  for (const b of c.build.slice()) if (S.t >= b.end) {
    c.build = c.build.filter(x => x !== b);
    if (b.k === 'sklad') { if (!S.company.wh) S.company.wh = { city: S.company.hq, stock: 0, built: S.t, inT: 0, outT: 0, lv: 1 }; else S.company.wh.lv = b.to; }
    else if (b.k === 'skola') { if (!S.company.school) S.company.school = { built: S.t, lv: 1 }; else S.company.school.lv = b.to; }
    else c[b.k] = b.to;
    c.value = (c.value || 0) + b.price;
    emit('ok', `Areál: ${CAMPUS[b.k].lv[b.to].n} je dokončená a v prevádzke.`);
  }
}
// Rozšírenie areálu: 12 modulárnych parciel, jedna spoločná prístupová komunikácia.
const YARD_TYPES = Object.freeze({
  road:{n:'Obslužná cesta',price:1200,up:25,icon:'↔',desc:'Predĺži prístup k ďalším parcelám.'},
  park:{n:'Odstavná plocha',price:3600,up:60,icon:'P',desc:'+3 parkovacie miesta pre stroje a vozidlá.'},
  stock:{n:'Skladová plocha',price:6800,up:100,icon:'▦',desc:'+180 t kapacity vlastného materiálového skladu v areáli.'},
  loading:{n:'Nakladacia plocha',price:8200,up:125,icon:'⇄',desc:'O 25 % vyšší výkon obsluhy brány vlastného materiálového skladu; účinok najviac raz.'}
});
const YARD_CELLS=12, YARD_COLS=4;
const yardType=k=>typeof k==='string'&&Object.prototype.hasOwnProperty.call(YARD_TYPES,k);
function yardNeighbors(i){return [i-YARD_COLS,i+YARD_COLS,...(i%YARD_COLS?[i-1]:[]),...(i%YARD_COLS<YARD_COLS-1?[i+1]:[])].filter(n=>n>=0&&n<YARD_CELLS);}
function yardAccess(cells){
  const roads=new Set(),pending=[];
  for(let i=0;i<YARD_COLS;i++)if(cells[i]==='road'){roads.add(i);pending.push(i);}
  while(pending.length)for(const n of yardNeighbors(pending.shift()))if(cells[n]==='road'&&!roads.has(n)){roads.add(n);pending.push(n);}
  return cells.map((k,i)=>i<YARD_COLS||roads.has(i)|| (k!=='road'&&yardNeighbors(i).some(n=>roads.has(n))));
}
function yardLayout(city){
  const raw=isBase(city)?S.company.yardLayouts?.[city]:null;
  const cells=Array.from({length:YARD_CELLS},(_,i)=>Array.isArray(raw)&&yardType(raw[i])?raw[i]:null);
  const access=yardAccess(cells);
  return cells.map((k,i)=>access[i]?k:null);
}
function yardEffects(cells){
  const count=k=>cells.filter(x=>x===k).length;
  return {park:count('park')*3,stock:count('stock')*180,loading:count('loading')>0?1.25:1,upkeep:cells.reduce((n,k)=>n+(YARD_TYPES[k]?.up||0),0),value:cells.reduce((n,k)=>n+(YARD_TYPES[k]?.price||0),0)};
}
function yardInfo(city){
  const cells=yardLayout(city),access=yardAccess(cells),warehouse=materialsState().owned.find(f=>f.type==='warehouse'&&f.city===city);
  return {city,cells,access,...yardEffects(cells),warehouse:!!warehouse,warehouseReady:!!warehouse&&!(warehouse.readyAt>S.t)};
}
function yardQuote(city,action,index,type=null,from=null){
  const bad=error=>({error});
  const valid=i=>Number.isInteger(i)&&i>=0&&i<YARD_CELLS;
  if(!isBase(city)||!valid(index)||!['place','move','remove'].includes(action))return bad('Neplatná parcela alebo areál.');
  const cells=yardLayout(city),before=yardEffects(cells);let price=0,k;
  if(action==='place'){
    if(!yardType(type)||cells[index])return bad('Vyberte voľnú parcelu a platný objekt.');
    k=type;cells[index]=k;price=YARD_TYPES[k].price;
  }else if(action==='move'){
    if(!valid(from)||from===index||!cells[from]||cells[index])return bad('Vyberte existujúci objekt a inú voľnú parcelu.');
    k=cells[from];cells[from]=null;cells[index]=k;price=Math.ceil(YARD_TYPES[k].price*.1);
  }else{
    if(!cells[index])return bad('Na parcele nie je objekt.');
    k=cells[index];cells[index]=null;
  }
  const access=yardAccess(cells);
  if(cells.some((v,i)=>v&&!access[i]))return bad('Každý objekt aj cesta musia mať súvislé napojenie na vjazd. Najprv upravte komunikáciu.');
  const after=yardEffects(cells);
  if(after.stock<before.stock){
    const f=materialsState().owned.find(f=>f.type==='warehouse'&&f.city===city);
    if(f&&totalSiteStock(f)+industryIncoming(f.id).reduce((n,x)=>n+x.qty,0)>facilityCapacity(f)-before.stock+after.stock+1e-7)return bad('Najprv uvoľnite sklad vrátane rezervovanej kapacity dodávok na ceste.');
  }
  if(price>0&&S.money<price)return bad('Nedostatok hotovosti.');
  return {error:'',cells,price,type:k,...after};
}
function yardEdit(city,action,index,type=null,from=null){
  const q=yardQuote(city,action,index,type,from);if(q.error)return q.error;
  const all=S.company.yardLayouts||(S.company.yardLayouts={});
  if(q.cells.some(Boolean))all[city]=q.cells;else delete all[city];
  if(q.price)post('nakup','Areál '+cn(city)+' – '+(action==='move'?'presun: ':'')+YARD_TYPES[q.type].n,-q.price);
  return '';
}

// Local campus additions are independent of the rented branch package.
function branchCampusBase(city){
  const b=(S.company.branches||[]).find(x=>x.city===city),type=b?.type;
  return {admin:type==='centrum'?1:0,dielna:type==='centrum'?2:type==='pobocka'?1:0,park:type==='centrum'?2:type==='pobocka'||(S.company.depots||[]).includes(city)?1:0,cerpacia:['centrum','pobocka'].includes(type)?1:0,sklad:type==='centrum'?1:0,skola:0};
}
function branchCampusInfo(city){
  const base=branchCampusBase(city),x=S.company.branchCampuses?.[city],lv={...base};
  if(x)for(const k of Object.keys(base))lv[k]=Math.max(base[k],x.lv[k]||0);
  const build=x?.build||[];
  const upkeep=Object.keys(base).reduce((n,k)=>n+Math.max(0,(CAMPUS[k].lv[lv[k]].up||0)-(CAMPUS[k].lv[base[k]].up||0)),0);
  return {city,base,lv,build,upkeep,value:x?.value||0,capacity:CAMPUS.park.lv[lv.park].cap+yardEffects(yardLayout(city)).park};
}
function branchCampusQuote(city,k){
  if(city===S.company.hq||!baseCities().includes(city)||!['admin','dielna','park','cerpacia','sklad'].includes(k))return {error:'Vyberte existujúcu pobočku a typ budovy.'};
  const x=branchCampusInfo(city),next=CAMPUS[k].lv[x.lv[k]+1];
  if(!next)return {error:'Budova je na najvyššej úrovni.'};
  if(x.build.some(b=>b.k===k))return {error:'Táto budova sa už stavia.'};
  if(x.build.length>=2)return {error:'Naraz možno stavať dve budovy v areáli.'};
  if(!S.career?.free&&S.career&&level()<next.lvl)return {error:'Požadovaná kariérna úroveň '+next.lvl+'.'};
  for(const [rk,rv] of Object.entries(next.req||{}))if(x.lv[rk]<rv)return {error:'Najprv rozšírte '+CAMPUS[rk].n+'.'};
  return {error:S.money<next.price?'Nedostatok hotovosti.':'',price:next.price,days:next.days,to:x.lv[k]+1,name:next.n};
}
function branchCampusUpgrade(city,k){
  const q=branchCampusQuote(city,k);if(q.error)return q.error;
  const all=S.company.branchCampuses||(S.company.branchCampuses={}),x=all[city]||(all[city]={lv:{},build:[],value:0});
  post('nakup','Areál '+cn(city)+' – '+q.name,-q.price);
  x.build.push({k,to:q.to,start:S.t,end:S.t+q.days*1440,price:q.price});
  return '';
}
function tickBranchCampuses(){
  for(const [city,x] of Object.entries(S.company.branchCampuses||{})){
    for(const b of x.build.slice())if(b.end<=S.t){x.lv[b.k]=Math.max(x.lv[b.k]||0,b.to);x.value+=b.price;x.build=x.build.filter(y=>y!==b);emit('ok',cn(city)+' – '+CAMPUS[b.k].lv[b.to].n+' dokončená.');}
  }
}
function branchCampusFuel(city){
  return baseCities().includes(city)&&city!==S.company.hq&&branchCampusInfo(city).lv.cerpacia>0;
}
function branchCampusService(city){return baseCities().includes(city)&&city!==S.company.hq?branchCampusInfo(city).lv.dielna:0;}
function branchCampusWash(vid){
  const v=V(vid);
  if(!v||v.status!=='idle'||!v.city||(v.city===S.company.hq?cLv('dielna'):branchCampusService(v.city))<3)return 'Umyvárka je dostupná iba voľnému vozidlu v servisnom centre.';
  if(v.lastWash!=null&&S.t-v.lastWash<1440)return 'Vozidlo už bolo dnes umyté.';
  if(S.money<15)return 'Nedostatok hotovosti.';
  post('servis','Umytie '+v.plate,-15);v.lastWash=S.t;
  const d=P(v.drv);if(d)d.mor=Math.min(100,(d.mor||70)+2);
  return '';
}
function campusValue() { return round((campus().value || 0)+Object.values(S.company.branchCampuses||{}).reduce((n,x)=>n+(x.value||0),0)+baseCities().reduce((n,city)=>n+yardEffects(yardLayout(city)).value,0), 100); }
function campusUpkeep() { return round(campusUpkeep0() * (1 - .2 * Math.min(2, officeN('udrzbar'))), 10); }
function campusUpkeep0() { let u = 0; for (const k of Object.keys(CAMPUS)) { if (k === 'sklad' || k === 'skola') { const l = cLv(k); if (l >= 2) u += CAMPUS[k].lv[l].up || 0; } else u += CAMPUS[k].lv[cLv(k)].up || 0; } return u; }
function monthlyCampus() {
  for(const city of baseCities()){const u=yardEffects(yardLayout(city)).upkeep;if(u)post('ostatne','Rozšírenie areálu – '+cn(city),-u);}
  const u = campusUpkeep(); if (u) post('ostatne', `Areál ${cn(S.company.hq)} – energie, údržba a ostraha`, -u);
  for(const city of Object.keys(S.company.branchCampuses||{})){const x=branchCampusInfo(city);if(x.upkeep)post('ostatne','Areál '+cn(city)+' – energie a údržba',-x.upkeep);const inc=CAMPUS.cerpacia.lv[x.lv.cerpacia].income;if(inc){post('najomne','Predaj paliva – '+cn(city),inc);perfAdd('k','areal',0,inc);}}
  const inc = CAMPUS.cerpacia.lv[cLv('cerpacia')].income; if (inc) { post('najomne', 'Predaj paliva cudzím dopravcom – firemná čerpacia stanica', inc); perfAdd('k', 'areal', 0, inc); }
}
const campusPay = () => [0, .03, .06][cLv('admin')] || 0;
const campusMorale = () => ([0, 3, 6][cLv('admin')] || 0) + (cLv('dielna') >= 3 ? 3 : 0);
const parkCap = () => CAMPUS.park.lv[cLv('park')].cap+yardEffects(yardLayout(S.company.hq)).park;
const hqSvc = c => c === S.company.hq ? [1, .85, .7, .6][cLv('dielna')] * (1 - .08 * mechF()) : 1;
const hqSvcTime = c => c === S.company.hq ? [1, 1, .7, .5][cLv('dielna')] * (1 - .1 * mechF()) : [1,1,.7,.5][branchCampusService(c)]||1;
const hqTyre = c => c === S.company.hq ? [1, 1, .85, .75][cLv('dielna')] : [1,1,.85,.75][branchCampusService(c)]||1;
function ownFuelDisc(c) { if (c === S.company.hq) return [.06, .10, .12][cLv('cerpacia')]; return S.company.branchCampuses?.[c]?.lv?.cerpacia?[.06,.10,.12][branchCampusInfo(c).lv.cerpacia]:((S.company.branches||[]).some(b=>b.city===c&&b.type==='centrum')?.08:.06); }
// regionálne centrá: denné zberné a rozvozové zásielky okolo pobočky
function tickHubs() {
  if (minOfDay(S.t) !== 370 || !isWorkday(S.t)) return;
  for (const b of S.company.branches || []) {
    if (b.type !== 'centrum') continue;
    const foreign=isForeign(b.city),near = (foreign?FOREIGN_CITIES.filter(c=>countryOf(c[0])===countryOf(b.city)):SK_CITIES).filter(c => c[0] !== b.city && km(c[0], b.city) <= (foreign?120:70)).map(c => c[0]); if (!near.length) continue;
    for (let i = 0, n = rint(2, 4); i < n; i++) {
      const other = pick(near), out = rnd() < .5, from = out ? b.city : other, to = out ? other : b.city, d = km(from, to);
      if(S.market.orders.some(o=>o.hubBranch===b.id&&o.from===from&&o.to===to))continue;
      const w = Math.round((0.5 + rnd() * 5) * 10) / 10, cls = w > 3 ? 'c12' : w > 1.1 ? 'c75' : 'van', r = D.RATES[cls];
      S.market.orders.push({ id: nid(), cargo: 'parcels', title: out ? 'Regionálne centrum – rozvoz zásielok' : 'Regionálne centrum – zber zásielok', eq: 'dry', w, from, to, km: Math.round(d), pay: round((r[0] + d * r[1]) * 1.18 * repMult(), 5), cls, dh: 8, exp: S.t + 420, client: `${CLIENT_HUB} ${cn(b.city)}`, payer: 'A', terms: 14,hubBranch:b.id,...(foreign?{intl:true,cc:[countryOf(from),countryOf(to)]}:{}) });
    }
  }
}
const CLIENT_HUB = 'Regionálne centrum';
function monthlyPeople() {
  if (S.company.school) { post('mzdy', 'Školiace stredisko – lektori a prevádzka', -SCHOOL.monthly); post('najomne', 'Kurzy a školenia pre iné firmy', SCHOOL.income * (S.company.school.lv || 1)); perfAdd('k', 'skola', 0, SCHOOL.income); }
}
function dailyPoints() {
  for (const p of S.staff) {
    if (p.pts && p.ptsAt && S.t - p.ptsAt > 45 * 1440) { p.pts--; p.ptsAt = S.t; }
    if (p.boost) p.boost = Math.max(0, p.boost * 0.96 - 0.1);
    if (p.busyAfter && !p.busy) { p.busy = p.busyAfter; p.busyAfter = null; }
  }
}

/* ---------- kariéra: úrovne firmy, ciele a odomykanie ---------- */
const LEVELS = [
  { n: 'Živnostník', d: 'Začiatok podnikania – domáce prepravy, hodinové stavby a malé zákazky.', loan: 80000, req: [] },
  { n: 'Malá firma', d: 'Rámcové zmluvy, medzinárodná doprava a väčšie úvery.', loan: 180000,
    req: [['done', 'Dokončené prepravy a spoje', 30], ['fleet', 'Vozidlá a stroje', 3], ['rev30', 'Tržby za 30 dní', 20000]] },
  { n: 'Regionálny dopravca', d: 'Veľkí odberatelia, pobočky s dielňou a menšie štátne zákazky.', loan: 450000,
    req: [['done', 'Dokončené prepravy a spoje', 150], ['fleet', 'Vozidlá a stroje', 5], ['rev30', 'Tržby za 30 dní', 55000], ['rep', 'Spoľahlivosť (%)', 85]] },
  { n: 'Celoslovenská spoločnosť', d: 'Mosty, obchvaty, ťažká technika a zimná údržba ciest.', loan: 1100000,
    req: [['done', 'Dokončené prepravy a spoje', 450], ['fleet', 'Vozidlá a stroje', 10], ['bases', 'Základne (sídlo a pobočky)', 2], ['rev30', 'Tržby za 30 dní', 120000], ['profit3', 'Zisk za posledné 3 mesiace', 1]] },
  { n: 'Medzinárodná spoločnosť', d: 'Diaľnice a najväčšie zákazky na trhu.', loan: 3000000,
    req: [['done', 'Dokončené prepravy a spoje', 1200], ['fleet', 'Vozidlá a stroje', 20], ['intl', 'Medzinárodné prepravy', 200], ['rev30', 'Tržby za 30 dní', 260000], ['rank', 'Poradie na trhu', 3]] }
];
const FEATURES = {
  zmluvy: [2, 'Rámcové zmluvy'], mkd: [2, 'Medzinárodná doprava'], prenajom: [2, 'Prenájom techniky'], parkovisko: [2, 'Odstavné plochy'],
  vk: [3, 'Výberové konania veľkých odberateľov'], pobocka: [3, 'Pobočky s dielňou'], sklad: [3, 'Sklad a zberná služba'], skola: [3, 'Vlastné školiace stredisko'], rail: [3, 'Preprava po železnici'], state3: [3, 'Štátne zákazky – chodníky a cesty III. triedy'],
  state4: [4, 'Štátne zákazky – mosty a obchvaty'], centrum: [4, 'Regionálne centrá'], akvizicie: [4, 'Kúpa konkurenčných firiem'], zimna: [4, 'Zimná údržba ciest'], crane: [4, 'Mobilné žeriavy'],
  state5: [5, 'Štátne zákazky – diaľnice']
};
const STATE_LVL = {refinery:'state5',airport:"state4",eastAuto:'state5',eastHub:'state3',eastParts:'state4',railBed:'state3',railStation:'state4',krizovatka:'state3',stanica:'state3',protipovoden:'state4',obecneCesty:'state3', chodnik: 'state3', cesta3: 'state3', most: 'state4', obchvat: 'state4', dialnica: 'state5', tunel:'state5', novyMost:'state4' };
const level = () => (S.career && S.career.level) || 1;
const unlocked = f => !S.career || S.career.free || !FEATURES[f] || level() >= FEATURES[f][0];
const lockMsg = f => `Odomkne sa na úrovni ${FEATURES[f][0]} – ${LEVELS[FEATURES[f][0] - 1].n}. Pozrite si Kariéru.`;
function careerMetric(k) {
  switch (k) {
    case 'done': return (S.stats.done||0)+(S.passenger?.stats.runs||0);
    case 'fleet': return fleetN();
    case 'rev30': return Math.round(playerRev30());
    case 'rep': return Math.round(S.rep);
    case 'bases': return baseCities().length;
    case 'intl': return S.stats.intl || 0;
    case 'rank': return ranking().find(r => r.me).pos;
    case 'profit3': { const cur = monthKey(S.t), ks = Object.keys(S.monthly || {}).filter(k => k < cur).sort().slice(-3); if (ks.length < 3) return 0; return Math.round(ks.reduce((a, k) => { const r = monthResult(k); return a + r.rev - r.opex - r.dep; }, 0)); }
  }
  return 0;
}
const reqMet = (k, target, v) => k === 'rank' ? v <= target : v >= target;
function careerProgress() {
  const lv = level(), next = LEVELS[lv];
  return { level: lv, cur: LEVELS[lv - 1], next, reqs: next ? next.req.map(([k, n, t]) => { const v = careerMetric(k); return { k, n, target: t, val: v, ok: reqMet(k, t, v) }; }) : [] };
}
function tickCareer() {
  S.career = S.career || { level: 1, free: true };
  const pr = careerProgress();
  if (pr.next && pr.reqs.every(r => r.ok)) {
    S.career.level++; S.career.at = S.career.at || {}; S.career.at[S.career.level] = S.t;
    S.rep = Math.min(100, S.rep + 3);
    const un = Object.entries(FEATURES).filter(([, f]) => f[0] === S.career.level).map(([, f]) => f[1]);
    S.pendingLevel = S.career.level;
    emit('ok', `Povýšenie! Vaša firma je teraz ${LEVELS[S.career.level - 1].n} (úroveň ${S.career.level}).${un.length && !S.career.free ? ' Odomknuté: ' + un.join(', ') + '.' : ''}`);
  }
}

/* ---------- udalosti s rozhodnutím ---------- */
const freeDriver = () => S.staff.filter(p => p.role === 'driver' && !p.busy && !p.absent);
const EVENTS = {
  expres() {
    const o = S.market.orders.filter(o => !o.intl && !o.projectId && !o.hot && o.eq !== 'lowbed' && o.km > 60 && S.vehicles.some(v => !orderFit(v, o) && km(v.city || S.company.hq, o.from) < 120)).sort((a, b) => b.pay - a.pay)[0];
    if (!o) return null;
    const pay = round(o.pay * 1.6, 5), dh = Math.max(4, Math.ceil(o.dh * 0.7));
    return { title: 'Expresná zákazka s prémiou', text: `${o.client} súrne potrebuje prepraviť ${o.title.toLowerCase()} z mesta ${cn(o.from)} do mesta ${cn(o.to)} (${Math.round(o.km)} km). Ak to stihnete do ${dh} hodín, zaplatí ${pay.toLocaleString('sk-SK')} € namiesto ${o.pay.toLocaleString('sk-SK')} €. Za meškanie však zrazí 25 %.`, data: { oid: o.id, pay, dh },
      opts: [{ id: 'ok', n: 'Prijať a vybrať vozidlo', d: 'Zákazka bude 3 hodiny vyhradená pre vás.' }, { id: 'no', n: 'Odmietnuť' }], def: 'no' };
  },
  inspekcia() {
    if (S.staff.length < 3) return null;
    return { title: 'Ohlásená kontrola z inšpektorátu práce', text: 'Inšpektorát práce oznámil na zajtra kontrolu pracovných zmlúv, evidencie pracovného času a záznamov z tachografov. Nájdené nedostatky môžu znamenať pokutu.', data: {},
      opts: [{ id: 'coop', n: 'Pripraviť doklady sami', d: 'Bez nákladov, ale vyššie riziko pokuty.' }, { id: 'adv', n: 'Najať poradcu (450 €)', d: 'Poradca skontroluje doklady – riziko a výška pokuty klesnú.' }], def: 'coop' };
  },
  volno() {
    const p = pick(freeDriver()); if (!p) return null;
    return { title: `${p.n} žiada o voľno`, text: `${p.n} potrebuje kvôli rodinnej situácii 3 dni voľna, nástup hneď zajtra. Odmietnutie zníži spokojnosť a môže viesť k výpovedi.`, data: { pid: p.id },
      opts: [{ id: 'ok', n: 'Schváliť 3 dni voľna', d: 'Spokojnosť +12.' }, { id: 'no', n: 'Zamietnuť', d: 'Spokojnosť −18.' }], def: 'ok' };
  },
  hranice() {
    if (!S.company.euLicense) return null;
    const c = pick(['HU', 'AT', 'PL', 'CZ']);
    return { title: `Blokáda hraničných priechodov – ${D.COUNTRIES[c].n}`, text: `Farmári ohlásili na 2 dni blokádu hraničných priechodov a hlavných ciest (${D.COUNTRIES[c].n}). Kamióny budú stáť v kolónach, jazdy cez túto krajinu sa výrazne predĺžia.`, data: { c },
      opts: [{ id: 'ok', n: 'Beriem na vedomie' }], def: 'ok' };
  },
  nafta() {
    if (S.dieselShock && S.dieselShock.until > S.t) return null;
    const up = rnd() < 0.7, pct = up ? rint(6, 11) : rint(5, 8);
    return { title: up ? 'Nafta od polnoci zdražie' : 'Nafta od polnoci zlacnie', text: up ? `Distribútori ohlásili zdraženie nafty o ${pct} % od polnoci na približne 10 dní. Natankovať teraz sa oplatí.` : `Distribútori ohlásili zlacnenie nafty o ${pct} % od polnoci na približne 10 dní. S tankovaním sa oplatí počkať.`, data: { m: up ? 1 + pct / 100 : 1 - pct / 100 },
      opts: up ? [{ id: 'fill', n: 'Natankovať voľné vozidlá teraz', d: 'Plné nádrže za dnešnú cenu.' }, { id: 'no', n: 'Nechať tak' }] : [{ id: 'no', n: 'Beriem na vedomie' }], def: 'no' };
  },
  odporucanie() {
    const top = rint(1850, 2050);
    return { title: 'Skúsený vodič hľadá prácu', text: `Kolega z konkurencie vám odporučil skúseného vodiča s oprávnením CE a ADR (hodnotenie 5/5). Za prechod k vám chce ${top} € mesačne – viac než je bežné, ale jazdí rýchlo, bezpečne a nemešká.`, data: { sal: top },
      opts: [{ id: 'ok', n: `Prijať (${top} €/mes.)` }, { id: 'no', n: 'Poďakovať a odmietnuť' }], def: 'no' };
  },
  zvolavacka() {
    const byM = {}; for (const v of S.vehicles) (byM[v.model] = byM[v.model] || []).push(v);
    const mid = pick(Object.keys(byM)); if (!mid) return null;
    const m = D.MI[mid], n = byM[mid].length;
    return { title: `Zvolávacia akcia – ${m.brand} ${m.model}`, text: `Výrobca zvoláva vozidlá ${m.brand} ${m.model} na bezplatnú výmenu dielu riadenia. Týka sa ${n} ${n === 1 ? 'vášho vozidla' : 'vašich vozidiel'}. Kým oprava neprebehne, hrozia častejšie poruchy.`, data: { mid },
      opts: [{ id: 'now', n: 'Poslať voľné vozidlá hneď', d: 'Zadarmo, každé stojí 5 hodín.' }, { id: 'later', n: 'Odložiť na najbližší servis', d: 'Poruchy sú 3× častejšie až do servisu.' }], def: 'later' };
  },
  kradez() {
    if (S.company.cameras) return null;
    const v = pick(S.vehicles.filter(v => v.status === 'idle' && v.city && !isBase(v.city) && !model(v).ev && v.fuel > 120)); if (!v) return null;
    const l = Math.min(Math.round(v.fuel * 0.8), rint(150, 320));
    v.fuel -= l;
    return { title: 'Krádež nafty', text: `Z vozidla ${v.plate}, ktoré nocovalo v meste ${cn(v.city)} mimo základne, niekto v noci odčerpal približne ${l} litrov nafty (asi ${Math.round(l * S.diesel)} €).`, data: { vid: v.id, l },
      opts: [{ id: 'police', n: 'Nahlásiť polícii', d: 'Bez nákladov.' }, { id: 'cam', n: 'Kamery a GPS alarm (1 800 €)', d: 'Krádeže nafty sa už nebudú opakovať.' }], def: 'police' };
  },
  sponzor() {
    const club = pick(['FK', 'MFK', 'TJ', 'HK']) + ' ' + cn(S.company.hq).split(' ')[0];
    return { title: 'Žiadosť o sponzorstvo', text: `Miestny klub ${club} hľadá partnera na novú sezónu. Za 1 500 € dostanete logo na dresy a mantinely – firma bude známejšia a o niečo viac zákazníkov vás osloví.`, data: { club },
      opts: [{ id: 'ok', n: 'Podporiť klub (1 500 €)', d: 'Spoľahlivosť +3.' }, { id: 'no', n: 'Odmietnuť' }], def: 'no' };
  },
  vazenie() {
    const j = pick(S.jobs.filter(j => j.order && !j.order.projectId && V(j.vid) && j.steps[j.si] && j.steps[j.si].loaded)); if (!j) return null;
    const v = V(j.vid), fine = round(rint(400, 1600), 50);
    return { title: 'Váhová kontrola', text: `Hliadka pri váhovej kontrole zistila, že súprava ${v.plate} má prekročené zaťaženie nápravy (zle rozložený náklad ${j.order.title.toLowerCase()}). Navrhuje pokutu ${fine} € na mieste.`, data: { fine, vid: v.id },
      opts: [{ id: 'pay', n: `Zaplatiť ${fine} €` }, { id: 'appeal', n: 'Odvolať sa', d: '50 % šanca na zrušenie, inak pokuta a 250 € poplatky.' }], def: 'pay' };
  },
  vernost() {
    if (S.stats.done < 40 || S.rep < 75) return null;
    genContract(); const c = S.market.contracts[S.market.contracts.length - 1]; if (!c) return null;
    c.pay = round(c.pay * 1.1, 5); c.exp = S.t + 4 * 1440; c.loyal = true;
    return { title: 'Spokojný zákazník ponúka zmluvu', text: `${c.client} si všimol vašu spoľahlivosť a ponúka rámcovú zmluvu bez súťaže: ${c.title.toLowerCase()} ${cn(c.from)} → ${cn(c.to)}, ${c.pay} € za jazdu (o 10 % nad trhom).`, data: { cid: c.id },
      opts: [{ id: 'ok', n: 'Pozrieť ponuku', d: 'Nájdete ju v Zákazky → Rámcové zmluvy.' }], def: 'ok' };
  }
};
const EV_W = { expres: 3, inspekcia: 1, volno: 2, hranice: 1, nafta: 2, odporucanie: 1, zvolavacka: 1, kradez: 1, sponzor: 1, vazenie: 2, vernost: 1 };
function genEvent(kind) {
  if (!kind) { const ks = Object.keys(EV_W).filter(k => !(S.evCool || {})[k] || S.evCool[k] < S.t); let tot = ks.reduce((a, k) => a + EV_W[k], 0), r = rnd() * tot; for (const k of ks) { r -= EV_W[k]; if (r <= 0) { kind = k; break; } } }
  if (!kind) return null;
  const e = EVENTS[kind](); if (!e) return null;
  Object.assign(e, { id: nid(), kind, t: S.t, exp: S.t + 18 * 60 });
  S.events.push(e); S.evCool = S.evCool || {}; S.evCool[kind] = S.t + 6 * 1440;
  emit('info', `Nová udalosť: ${e.title}.`);
  return e;
}
function resolveEvent(id, opt, auto) {
  const e = (S.events || []).find(x => x.id === id); if (!e) return 'Udalosť už nie je aktuálna.';
  const d = e.data; let res = '';
  const k = e.kind + ':' + opt;
  if (k === 'expres:ok') { const o = S.market.orders.find(x => x.id === d.oid); if (o) { o.pay = d.pay; o.dh = d.dh; o.hot = true; o.exp = S.t + 180; res = 'Zákazka je pre vás vyhradená 3 hodiny – vyberte vozidlo.'; } else res = 'Zákazku medzitým vzal niekto iný.'; }
  else if (k.startsWith('inspekcia:')) {
    const lowMor = S.staff.filter(p => (p.mor || 70) < 45).length, risk = Math.min(0.85, 0.18 + lowMor * 0.1 + S.staff.length * 0.01) * (opt === 'adv' ? 0.4 : 1);
    if (opt === 'adv') post('ostatne', 'Poradca – príprava na kontrolu inšpektorátu práce', -450);
    if (rnd() < risk) { const f = round(rint(600, 2800) * (opt === 'adv' ? 0.3 : 1), 50); post('pokuty', 'Pokuta – inšpektorát práce (evidencia pracovného času)', -f); res = `Kontrola našla nedostatky v evidencii pracovného času. Pokuta ${f} €.`; }
    else res = 'Kontrola prebehla bez zistení.';
  }
  else if (k === 'volno:ok') { const p = P(d.pid); if (p && !p.busy) { p.absent = { k: 'dovolenka', until: S.t + 3 * 1440 }; p.busy = 'abs'; S.vehicles.forEach(v => { if (v.drv === p.id && v.status === 'idle') {} }); } if (p) p.mor = Math.min(100, (p.mor || 70) + 12); res = 'Voľno schválené.'; }
  else if (k === 'volno:no') { const p = P(d.pid); if (p) { p.mor = Math.max(0, (p.mor || 70) - 18); if (p.mor < 30 && rnd() < 0.35 && !p.busy) { S.staff = S.staff.filter(x => x !== p); S.vehicles.forEach(v => { if (v.drv === p.id) v.drv = null; }); res = `${p.n} sa urazil a dal výpoveď.`; } else res = `${p.n} nie je spokojný.`; } }
  else if (k === 'hranice:ok') { S.traffic = S.traffic || []; S.traffic.push({ id: nid(), kraj: d.c, type: 'kolona', txt: `Blokáda hraničných priechodov – ${D.COUNTRIES[d.c].n}`, f: 0.45, until: S.t + 2 * 1440 }); res = 'Kolóny potrvajú 2 dni.'; }
  else if (e.kind === 'nafta') { S.dieselShock = { m: d.m, until: S.t + 11 * 1440, from: S.t + (1440 - minOfDay(S.t)) }; if (opt === 'fill') { let n = 0; for (const v of S.vehicles) if (v.status === 'idle' && v.city && !refuelNow(v.id)) n++; res = `Natankovaných ${n} vozidiel.`; } else res = 'Cena nafty sa zmení o polnoci.'; }
  else if (k === 'odporucanie:ok') { const p = genPerson('driver', ['B', 'C1', 'C', 'CE', 'ADR']); p.sk = 5; p.sal = d.sal; p.mor = 85; S.staff.push(p); res = `${p.n} nastupuje.`; }
  else if (k === 'zvolavacka:now') { let n = 0; for (const v of S.vehicles) if (v.model === d.mid) { if (v.status === 'idle' && v.city) { v.status = 'service'; v.svcKind = 'recall'; v.until = S.t + 300; v.recall = false; n++; } else v.recall = true; } res = `${n} vozidiel ide na opravu${S.vehicles.some(v => v.recall) ? ', ostatné pri najbližšom servise' : ''}.`; }
  else if (k === 'zvolavacka:later') { for (const v of S.vehicles) if (v.model === d.mid) v.recall = true; res = 'Oprava prebehne pri najbližšom servise.'; }
  else if (k === 'kradez:cam') { post('nakup', 'Kamerový systém a GPS alarmy pre vozidlá', -1800); S.company.cameras = true; res = 'Kamery a alarmy sú nainštalované.'; }
  else if (k === 'kradez:police') res = 'Polícia vec prešetruje.';
  else if (k === 'sponzor:ok') { post('ostatne', `Sponzorstvo – ${d.club}`, -1500); S.rep = Math.min(100, S.rep + 3); res = 'Logo firmy bude na dresoch.'; }
  else if (k === 'vazenie:pay') { post('pokuty', 'Pokuta – prekročené zaťaženie nápravy', -d.fine); res = `Pokuta ${d.fine} € zaplatená.`; }
  else if (k === 'vazenie:appeal') { if (rnd() < 0.5) res = 'Odvolanie uspelo, pokuta zrušená.'; else { post('pokuty', 'Pokuta – prekročené zaťaženie nápravy (po odvolaní)', -(d.fine + 250)); res = `Odvolanie neuspelo, pokuta ${d.fine} € + 250 € poplatky.`; } }
  else if (k === 'vernost:ok') res = 'Ponuka čaká v Zákazkách → Rámcové zmluvy.';
  if (!res) res = opt === 'no' ? 'Odmietnuté.' : 'Hotovo.';
  S.events = S.events.filter(x => x !== e);
  S.evLog = [{ t: S.t, title: e.title, opt: (e.opts.find(o => o.id === opt) || {}).n || opt, res, auto: !!auto }, ...(S.evLog || [])].slice(0, 40);
  if (res) emit(auto ? 'info' : 'ok', `${e.title}: ${auto ? 'bez rozhodnutia – ' : ''}${res}`);
  return '';
}
function tickEvents() {
  S.events = S.events || [];
  for (const e of S.events.filter(x => x.exp <= S.t)) resolveEvent(e.id, e.def, true);
  if (S.t % 60 === 0 && S.t > 720 && S.events.length < 2 && rnd() < 1 / 54 * (S.evRate == null ? 1 : S.evRate)) genEvent();
}

/* ---------- obtiažnosť ---------- */
const DIFF = {
  lahka: { n: 'Ľahká', d: 'Viac peňazí na štart, o 10 % lepšie ceny, menej porúch a nehôd.', money: 1.5, price: 1.1, risk: 0.6 },
  normalna: { n: 'Normálna', d: 'Vyvážená hra – odporúčané.', money: 1, price: 1, risk: 1 },
  tazka: { n: 'Ťažká', d: 'Menej peňazí, o 8 % nižšie ceny, viac porúch a nehôd, silnejšia konkurencia.', money: 0.7, price: 0.92, risk: 1.4 }
};
const diff = () => DIFF[S.diff || 'normalna'];

/* ---------- najlepšie vozidlo a autodispečer ---------- */
function assignPermanent(kind,id,pid){
  const machine=kind==='machine',a=machine?MA(id):V(id),p=pid==null?null:P(pid);
  if(!a||pid!=null&&!p)return 'Technika alebo zamestnanec neexistuje.';
  if(a.plantId!=null||p?.plantId!=null||a.hire?.operatorId||!machine&&(logisticsVehicle(a)||mkdVehicle(a))||p&&(logisticsDriver(p)||mkdDriver(p)))
    return 'Pridelenie je viazané na výrobu, prenájom alebo zmluvu.';
  if(!machine&&!['idle','delivery'].includes(a.status))return 'Vozidlo už pracuje.';
  if(p){
    if(machine?!machineOperator(p,a):!hasLic(p,driveLicence(a))||!['driver','operator'].includes(p.role))
      return 'Chýba potrebné oprávnenie.';
    const other=S.vehicles.find(v=>v!==a&&v.drv===pid)||S.machines.find(m=>m!==a&&m.op===pid);
    if(other)return 'Najprv zrušte stále pridelenie na '+(other.plate||assetName(other))+'.';
  }
  a[machine?'op':'drv']=pid;
  return '';
}
function assignedDriver(v,o,taken){
  const p=P(v.drv);
  return p&&!taken?.has(p.id)&&!driverFit(p,v,o)?p:null;
}
function freeDriverFor(v, o, taken) {
  const d = P(v.drv);
  if (d && !(taken && taken.has(d.id)) && !driverFit(d, v, o)) return d;
  return S.staff.find(p => !(taken && taken.has(p.id)) && (p.role === 'driver' || p.role === 'operator') && !driverFit(p, v, o) && !S.vehicles.some(x => x !== v && x.drv === p.id && x.status === 'idle' && isAuto(x))) || null;
}
const contractBound = v => !!logisticsVehicle(v) || !!mkdVehicle(v) || (S.contracts || []).some(c => c.status === 'active' && c.vid === v.id) || winterBound(v);
// Jednotný filter pre návrhy aj automatické pridelenie. Ručný výber nepoužíva limity automatiky.
function dispatchCandidate(v,o,opt={}){
  const reject=(code,reason)=>({code,reason});
  if(!v||!o||o.exp<=S.t)return reject('expired','Ponuka už vypršala.');
  if(o.intl&&!S.company.euLicense)return reject('intl','Chýba licencia Spoločenstva.');
  if(opt.policy){
    if(o.projectId||o.eq==='lowbed')return reject('special','Špeciálna preprava sa zadáva samostatne.');
    if(o.intl&&!opt.policy.intl)return reject('intl','Medzinárodné jazdy sú vypnuté.');
    if(winterBound(v))return reject('reserved','Zimná pohotovosť.');
    if(pendOf(v.id))return reject('reserved','Vozidlo má čakajúce pridelenie.');
  }
  const f=orderFit(v,o);if(f)return reject('vehicle',f);
  if((opt.policy||opt.assignedOnly)&&!P(v.drv))return reject('driver','Chýba stály vodič.');
  const p=(opt.policy||opt.assignedOnly?assignedDriver:freeDriverFor)(v,o,opt.taken);if(!p)return reject('driver','Nie je dostupný vhodný vodič.');
  const e=estimate(v,p,o);
  const home=homeService(v),returning=!!(home&&home.start-S.t<=48*60&&v.city!==home.serviceCity);
  const check=homeOrderFit(v,p,o,e,!!opt.homeward);
  if(check)return reject('home',check);
  const end=S.t+Math.ceil(e.time*1.25)+30;
  const cal=calendarGuard(calVehicleKeys(v.id,p.id),end);
  if(cal)return reject('reserved',cal);
  if(e.late||(opt.margin&&e.time*opt.margin+30>o.dh*60))return reject('time','Termín doručenia bez potrebnej rezervy.');
  // Platený návrat na servis smie mať nižšiu, ale nie zápornú maržu.
  const allowedEmpty=opt.policy?returning?Math.max(opt.policy.maxEmpty,150):opt.policy.maxEmpty:opt.maxEmpty;
  if(allowedEmpty!=null&&e.empty>allowedEmpty)return reject('empty','Príliš veľa prázdnych kilometrov na nakládku.');
  const min=opt.policy?returning?0:opt.policy.minProfit:opt.minProfit;
  if(min!=null&&e.profit<min)return reject('profit','Zisk je pod požadovaným minimom.');
  const saved=returning?Math.max(0,km(v.city,home.serviceCity)-km(o.to,home.serviceCity)-e.empty):0;
  const profit=e.profit+saved*runCostPerKm(v,false);
  const share=e.tot>0?Math.max(0,Math.min(1,(e.tot-e.empty)/e.tot)):0;
  const hourly=profit/Math.max(1,e.time/60);
  // Vyťaženie: hodinovú maržu násobíme podielom jazdy s nákladom; nepodporujeme stratové prepravy.
  const score=opt.perHour?hourly*(opt.strategy==='utilization'?.25+.75*share:1):profit;
  return {vid:v.id,did:p.id,oid:o.id,est:e,score,share,saved,returning,deadline:returning?home.start:null};
}
function dispatchRank(a,b){
  return Number(b.returning)-Number(a.returning)||(a.returning&&b.returning?a.deadline-b.deadline:0)||b.score-a.score||a.est.empty-b.est.empty||a.oid-b.oid||a.vid-b.vid;
}
function bestAssign(o,opt={}){
  let best=null;
  for(const v of S.vehicles){
    if(opt.vids&&!opt.vids.includes(v.id))continue;
    const c=dispatchCandidate(v,o,opt);
    if(!c.code&&(!best||c.score>best.score))best=c;
  }
  return best;
}
function dispatchPolicy(){
  const a=S.auto||{};
  return {minProfit:Number.isFinite(a.minProfit)?Math.max(0,a.minProfit):80,maxEmpty:Number.isFinite(a.maxEmpty)?Math.max(0,a.maxEmpty):150,intl:a.intl!==false,strategy:a.strategy==='utilization'?'utilization':'profit'};
}
function dispatchAdvice(vid){
  const v=V(vid),policy=dispatchPolicy(),rejected={},candidates=[];
  if(!v)return {candidates,eligible:0,rejected,total:0};
  const orders=S.market.orders.filter(o=>!o.projectId&&o.eq!=='lowbed'&&o.exp>S.t);
  for(const o of orders){
    const c=dispatchCandidate(v,o,{policy,perHour:true,margin:1.25,homeward:true,strategy:policy.strategy});
    if(c.code){const q=rejected[c.code]||(rejected[c.code]={n:0,reason:c.reason});q.n++;}else candidates.push(c);
  }
  candidates.sort(dispatchRank);
  return {candidates:candidates.slice(0,5),eligible:candidates.length,rejected,total:orders.length};
}
// Len ukončené, samostatne merané cestné jazdy súčasnej flotily; bez vymýšľania starých údajov.
function dispatchUtilization(days=30){
  const since=S.t-(days===7?7:30)*1440;
  const rows=S.vehicles.map(v=>({vid:v.id,loaded:0,empty:0,orders:0,moves:0,profit:0,partial:0}));
  const byId=new Map(rows.map(r=>[r.vid,r]));
  const total={loaded:0,empty:0,orders:0,moves:0,profit:0,partial:0};
  for(const r of S.economy?.rows||[]){
    const q=byId.get(r.aid);
    if(!q||r.status!=='done'||!['order','move'].includes(r.kind)||r.end==null||r.end<since||r.end>S.t)continue;
    if(r.legacy||!r.detail||!Number.isFinite(r.detail.loaded)||!Number.isFinite(r.detail.empty)){q.partial++;total.partial++;continue;}
    const vals={loaded:r.detail.loaded,empty:r.detail.empty,orders:Number(r.kind==='order'||!!r.factorySale),moves:Number(r.kind==='move'&&!r.factorySale),profit:economyProfit(r)-(r.productionCost||0)};
    for(const k of Object.keys(vals)){q[k]+=vals[k];total[k]+=vals[k];}
  }
  for(const r of [...rows,total])r.share=r.loaded+r.empty>0?r.loaded/(r.loaded+r.empty):null;
  return {days:days===7?7:30,rows,total,limited:(S.economy?.rows||[]).length>=1000};
}
const winterBound = v => !!v && (S.winter || []).some(w => w.status === 'active' && w.vids?.includes(v.id));
const autoList = () => S.vehicles.filter(v => v.drv!=null&&!pavingOwner(v.id) && !model(v).special && !(S.auto.off || []).includes(v.id) && !winterBound(v) && !logisticsVehicle(v) && !mkdVehicle(v) && !industrialVehicleReserved(v)).sort((a, b) => { const pr = S.auto.pri || [], ia = pr.indexOf(a.id), ib = pr.indexOf(b.id); return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib) || a.id - b.id; }).slice(0, autoCap()).map(v => v.id);
const isAuto = v => !!(S.auto && S.auto.on && autoList().includes(v.id));
function setAuto(patch) { S.auto = Object.assign({ on: false, minProfit: 80, maxEmpty: 150, intl: true, maint: true, off: [], strategy: 'profit' }, S.auto || {}, patch); S.auto.strategy=S.auto.strategy==='utilization'?'utilization':'profit'; return ''; }
function autoPick(vid) {
  setAuto({}); const a = S.auto, was = isAuto(V(vid));
  if(!was&&!P(V(vid)?.drv))return 'Najprv priraďte stáleho vodiča.';
  a.off = a.off.filter(x => x !== vid);
  if (was) { a.off.push(vid); a.pri = (a.pri || []).filter(x => x !== vid); return ''; }
  a.pri = [vid, ...(a.pri || []).filter(x => x !== vid)];
  if (!autoCap()) return 'Autodispečing potrebuje dispečera – prijmite ho v Nábore.';
  return '';
}
function toggleAutoVehicle(vid) { setAuto({}); const off = S.auto.off; const i = off.indexOf(vid); if (i >= 0) off.splice(i, 1); else off.push(vid); return ''; }
function autoMaint(v) {
  if(garageStaff().length&&(v.city===S.company.hq||!vehicleIssue(v))){
    const tr=v.trl?T(v.trl):null;
    // Prezutie už vlastnených sád nie je objednávka novej opravy.
    if(isWinter(S.t)&&(!winterOk(v)||tr&&!winterOk(tr))&&v.stored?.zimne&&(!tr||winterOk(tr)||tr.stored?.zimne))return !tyreService('vehicle',v.id,'swap','zimne');
    return false;
  }
  const soon = S.t + 3 * 1440, tr = v.trl ? T(v.trl) : null;
  const done = (what) => { S.stats.autoMaint = (S.stats.autoMaint || 0) + 1; emit('info', `Autodispečer: ${v.plate} – ${what}.`); return true; };
  if (v.stk < soon || (tr && tr.stk < soon)) { let ok = false; if (v.stk < soon && !stk('vehicle', v.id)) ok = true; if (tr && tr.stk < soon && !stk('trailer', tr.id)) ok = true; if (ok) return done('STK a emisná kontrola'); }
  const vc=componentRows(v).find(x=>x.wear>=95);if(vc&&!service('vehicle',v.id,vc.key))return done('výmena – '+vc.n);
  const tc=tr&&componentRows(tr).find(x=>x.wear>=95);if(tc&&!service('trailer',tr.id,tc.key))return done('výmena – '+tc.n);
  if (wearOf(v) >= 92 && !service('vehicle', v.id)) return done('pravidelný servis');
  if (tr && wearOf(tr) >= 92 && tr.status === 'idle' && !service('trailer', tr.id)) return done('servis návesu');
  const winter = isWinter(S.t), need = tyreWear(v) >= 100 || (tr && tyreWear(tr) >= 100);
  if (need && !tyreService('vehicle', v.id, 'new', winter ? 'zimne' : 'letne')) return done('nové pneumatiky');
  if (winter && (!winterOk(v)||tr&&!winterOk(tr)) && !tyreService('vehicle', v.id, 'swap', 'zimne')) return done('prezutie na zimné pneumatiky');
  return false;
}
function productionTruck(v){
  return !!(S.auto?.factorySales&&S.auto?.productionIds?.includes(v.id)&&v.cat==='tractor');
}
function projectLoads(f,key){
  if(!S.auto?.on||!S.auto.factorySales||!S.auto.projectFirst)return [];
  return S.projects.filter(p=>p.status==='active').flatMap(p=>p.phases
    .filter(ph=>ph.k==='material'&&ph.sourceId===f.id&&ph.grade===key&&subcontractLeft(ph)>0&&phaseAvailable(p,ph))
    .map(ph=>({p,ph})));
}
function protectedLoads(f,key){
  if(!S.auto?.on||!S.auto.factorySales||!S.auto.projectFirst)return 0;
  return marketReserve(f,key)-materialReserved(f.id,key)+projectLoads(f,key).reduce((n,{ph})=>n+ph.w*subcontractLeft(ph),0);
}
function returnOffer(v,city,base,eta,claimed){
  const policy=dispatchPolicy(),p=P(v.drv),preview=v.status!=='idle';
  if(!city||!base||!p||city===base||pendOf(v.id)||contractBound(v))return null;
  const truck=preview?{...v,city,status:'idle',job:null}:v,driver=preview?{...p,busy:null}:p;
  const distance=km(city,base);
  let best=null;
  for(const o of S.market.orders){
    if(claimed.has(o.id)||o.exp<=eta||o.projectId||o.contractId||o.eq==='lowbed'||o.dedicated||o.regionalRun)continue;
    if((o.intl||isForeign(city)||isForeign(o.to)||isForeign(o.from))&&(!policy.intl||!S.company.euLicense))continue;
    if(km(city,o.from)>policy.maxEmpty||km(o.to,base)>=distance||orderFit(truck,o)||driverFit(driver,truck,o))continue;
    const e=estimate(truck,driver,o),saved=distance-km(o.to,base)-e.empty;
    if(saved<=0||e.empty>policy.maxEmpty||e.profit<policy.minProfit||e.late||e.time*1.25+30>o.dh*60)continue;
    if(calendarGuard(calVehicleKeys(v.id,p.id),eta+Math.ceil(e.time*1.25)+30))continue;
    if(!preview&&dispatchCandidate(v,o,{policy,margin:1.25,homeward:true}).code)continue;
    const score=(e.profit+saved*runCostPerKm(v,false))/Math.max(1,e.time)*(policy.strategy==='utilization'?1-e.empty/Math.max(1,e.tot):1);
    if(!best||score>best.score)best={oid:o.id,from:o.from,to:o.to,empty:e.empty,profit:e.profit,score,exp:o.exp};
  }
  return best;
}
function tickRoutes(){
  const a=S.auto;
  if(!a?.on||S.t%15||(!a.backhaul&&!(a.factorySales&&a.projectFirst)))return;
  const claimed=new Set();
  for(const vid of autoList()){
    const v=V(vid);
    if(v.cat!=='tractor')continue;
    v.nextLoad=null;
    const j=S.jobs.find(x=>x.vid===vid),o=j?.order;
    if(j){
      if(a.backhaul&&o&&o.to&&CITY[o.to]&&j.did===v.drv&&(o.industry?.revenue||o.projectId||j.loopBase||j.kind==='order')){
        const base=j.loopBase||materialSite(o.materialSiteId)?.node||S.company.hq;
        const plan=returnOffer(v,o.to,base,jobEta(j),claimed);
        if(plan){v.nextLoad=plan;claimed.add(plan.oid);}
      }
      continue;
    }
    if(!industryDispatchEligible(v))continue;
    const r=v.returnTrip;
    if(r&&(!a.backhaul||v.city===r.base||S.t-r.since>1440))delete v.returnTrip;
    if(v.returnTrip){
      const plan=returnOffer(v,v.city,r.base,S.t,new Set());
      if(plan&&!acceptOrder(plan.oid,vid,v.drv)){
        const job=S.jobs.find(x=>x.vid===vid);
        job.loopBase=r.base;job.backhaul=true;
        delete v.returnTrip;
        S.stats.auto=(S.stats.auto||0)+1;
        emit('ok',v.plate+' · Spätný náklad '+cn(plan.from)+' → '+cn(plan.to));
        continue;
      }
    }
    if(a.factorySales&&a.projectFirst){
      for(const f of S.materials.owned){
        if(f.readyAt>S.t||km(v.city,f.node)>dispatchPolicy().maxEmpty)continue;
        const sent=facilityProducts(f).some(key=>projectLoads(f,key).some(({p,ph})=>
          !industrialLinks().some(l=>l.enabled&&l.kind==='project'&&l.dest===p.id&&l.phase===ph.i)&&
          (!isForeign(v.city)&&!isForeign(p.city)||dispatchPolicy().intl&&S.company.euLicense)&&
          !materialRun(p.id,ph.i,vid,v.drv)));
        if(sent){delete v.returnTrip;S.stats.auto=(S.stats.auto||0)+1;break;}
      }
    }
    if(productionTruck(v)&&v.returnTrip&&v.status==='idle'&&S.t-r.since>=120&&!homeService(v)&&!contractSlots(v).length){
      if(!relocate(vid,v.drv,r.base))delete v.returnTrip;
    }
  }
}
function autoDispatch() {
  if (!S.auto || !S.auto.on) return;
  const a = S.auto, taken = new Set();
  if (a.maint !== false) for (const v of S.vehicles) if (isAuto(v) && v.status === 'idle' && v.city && (!homeService(v)||v.city!==S.company.hq&&vehicleIssue(v)) && !calList().some(x=>x.kind==='block'&&calLive(x)&&calIntersect(calVehicleKeys(v.id),x.keys)&&x.start<=S.t+120&&x.end>S.t)) autoMaint(v);
  const idle = S.vehicles.filter(v => isAuto(v) && v.status === 'idle' && v.city && assignedDriver(v) && !vehicleIssue(v) && !pendOf(v.id));
  if (!idle.length) return;
  const policy=dispatchPolicy(),options={policy,perHour:true,taken,margin:1.25,homeward:true,strategy:policy.strategy},cand=[];
  // Všetky reálne dvojice, nie iba najlepšie auto pre každú zákazku.
  // Po pridelení znova overujeme dostupnosť vozidla, vodiča, ponuky aj rezervácií.
  for(const o of S.market.orders)for(const v of idle){
    if(productionTruck(v))continue;
    const c=dispatchCandidate(v,o,options);if(!c.code)cand.push(c);
  }
  cand.sort(dispatchRank);
  const usedV=new Set(),offers=new Map(S.market.orders.map(o=>[o.id,o]));
  for(const initial of cand){
    if(usedV.has(initial.vid)||!offers.has(initial.oid))continue;
    const v=V(initial.vid),o=offers.get(initial.oid),c=dispatchCandidate(v,o,options);
    if(c.code)continue;
    if(!acceptOrder(o.id,c.vid,c.did)){
      offers.delete(o.id);usedV.add(c.vid);taken.add(c.did);S.stats.auto=(S.stats.auto||0)+1;
      emit('info','Autodispečer: '+v.plate+(c.returning?' – vyťažený návrat na servis, ':' berie ')+o.title.toLowerCase()+' '+cn(o.from)+' → '+cn(o.to)+' (zisk '+Math.round(c.est.profit)+' €, prázdne '+Math.round(c.est.empty)+' km).');
    }
    if(usedV.size>=idle.length)break;
  }
  // vozidlá v zahraničí: hľadaj ďalej (aj s nižším ziskom), inak po 4 h bez práce domov
  a.idle = a.idle || {};
  for (const v of idle) {
    if (usedV.has(v.id) || v.status !== 'idle') { delete a.idle[v.id]; continue; }
    const home=homeService(v);
    if(home){
      delete a.idle[v.id];
      if(v.city===home.serviceCity)continue;
      const d=assignedDriver(v,null,taken);
      if(!d)continue;
      if(S.t+homeTravel(v,v.city,d)+30>=home.start&&!relocate(v.id,d.id,home.serviceCity)){
        taken.add(d.id);emit('warn','Autodispečer: '+v.plate+' – bez vhodného nákladu, posledný možný návrat na servis.');
      }
      continue;
    }
    if (productionTruck(v)||!isForeign(v.city)) { delete a.idle[v.id]; continue; }
    a.idle[v.id] = a.idle[v.id] || S.t;
    let best = null;
    for (const o of S.market.orders) {
      if (o.eq === 'lowbed' || o.projectId || (o.intl && (!a.intl || !S.company.euLicense))) continue;
      const b = bestAssign(o, { vids: [v.id], assignedOnly:true, maxEmpty: Math.max(450, a.maxEmpty * 3), perHour: true, taken, margin: 1.2, strategy:policy.strategy });
      if (b && b.est.profit >= Math.min(0, a.minProfit) && (!best || b.score > best[0])) best = [b.score, o, b];
    }
    if (best && !acceptOrder(best[1].id, best[2].vid, best[2].did)) { usedV.add(v.id); taken.add(best[2].did); delete a.idle[v.id]; S.stats.auto = (S.stats.auto || 0) + 1; emit('info', `Autodispečer: ${v.plate} zo zahraničia berie ${best[1].title.toLowerCase()} ${cn(best[1].from)} → ${cn(best[1].to)} za ${best[1].pay} €.`); continue; }
    if (S.t - a.idle[v.id] >= 240) {
      const home = baseCities().slice().sort((x, y) => km(v.city, x) - km(v.city, y))[0];
      const d=assignedDriver(v,null,taken);
      if (home && d && !relocate(v.id, d.id, home)) { taken.add(d.id); delete a.idle[v.id]; emit('warn', `Autodispečer: ${v.plate} nemá v zahraničí prácu – vracia sa prázdny na základňu ${cn(home)}.`); }
    }
  }
}

/* ---------- ročná účtovná závierka ---------- */
function yearReport(y) {
  const months = Object.entries(S.monthly || {}).filter(([k]) => k.startsWith(y + '-'));
  const cats = {};
  for (const [, m] of months) for (const [c, v] of Object.entries(m)) if (!c.startsWith('_')) cats[c] = Math.round(((cats[c] || 0) + v) * 100) / 100;
  const rev = REV.reduce((a, c) => a + (cats[c] || 0), 0), opex = -OPEX.reduce((a, c) => a + (cats[c] || 0), 0);
  const dep = months.reduce((a, [, m]) => a + (m._dep || 0), 0), tax = (cats.dane ? -cats.dane : 0);
  const st0 = (S.yearStart || {})[y] || { done: 0, km: 0, late: 0 };
  const assets = Math.round([...S.vehicles, ...S.trailers, ...S.machines].reduce((a, x) => a + assetValue(x), 0)+(S.passenger?.fleet||[]).reduce((a,b)=>a+busValue(b),0)+busInfraValue()+railwayValue()+airFleetValue()+shippingAssets());
  const debt = Math.round(((S.bank || {}).loans || []).reduce((a, l) => a + (l.left || 0), 0));
  return { y, rev, opex, dep, ebt: rev - opex - dep, tax, net: rev - opex - dep - tax, cats, done: S.stats.done - st0.done, km: Math.round(S.stats.km - st0.km), late: (S.stats.late || 0) - (st0.late || 0), fleet: S.vehicles.length+(S.passenger?.fleet.length||0), machines: S.machines.filter(m=>!m.hire).length, staff: S.staff.filter(p=>!p.rentalMachine).length+(S.passenger?.drivers.length||0), money: Math.round(S.money), assets, debt, rep: Math.round(S.rep), rank: ranking().find(r => r.me).pos, of: ranking().length };
}

/* ---------- pobočky ---------- */
const BRANCH_TYPES = {
  parkovisko: { n: 'Odstavná plocha', d: 'Strážené parkovanie a základňa vodičov. Vozidlá tu neplatia parkovné.', setup: 2500, rent: 380 },
  pobocka: { n: 'Pobočka s dielňou', d: 'Parkovanie, vlastná čerpacia stanica (nafta o 6 centov lacnejšia) a servisný bod (servis o 15 % lacnejší).', setup: 18000, rent: 1450, fuel: true, svc: true },
  centrum: { n: 'Regionálne centrum', d: 'Areál s halou, skladom a čerpacou stanicou: nafta o 8 centov lacnejšia, servis o 25 % lacnejší a každý pracovný deň 2 až 4 zásielky zberu a rozvozu v okolí 70 km.', setup: 95000, rent: 3200, fuel: true, svc: true, hub: true }
};
const isBase = c => c === S.company.hq || (S.company.depots || []).includes(c) || (S.company.branches || []).some(b => b.city === c);
const baseHasFuel = c => c === S.company.hq || branchCampusFuel(c) || (S.company.depots || []).includes(c) || (S.company.branches || []).some(b => b.city === c && BRANCH_TYPES[b.type].fuel);
const baseHasSvc = c => branchCampusService(c)>0 || (S.company.branches || []).some(b => b.city === c && BRANCH_TYPES[b.type].svc);
const baseCities = () => [S.company.hq, ...(S.company.depots || []), ...(S.company.branches || []).map(b => b.city)];
function branchRent(type, city) { return round(BRANCH_TYPES[type].rent * (0.75 + Math.min(CITY[city].pop, 450000) / 450000 * 0.6), 10); }
function branchSetup(type, city) { return round(BRANCH_TYPES[type].setup * (0.8 + Math.min(CITY[city].pop, 450000) / 450000 * 0.5), 100); }
function openBranch(city, type) {
  if (!CITY[city] || !BRANCH_TYPES[type]) return 'Neplatná voľba.';
  if(isForeign(city)){const freight=S.company.euLicense&&unlocked('mkd');if(!freight&&!(S.passenger?.intlLicensed&&type!=='centrum'))return 'Zahraničná základňa vyžaduje medzinárodnú dopravnú licenciu; logistické centrum vyžaduje MKD.';}
  const fk = type === 'centrum' ? 'centrum' : type === 'pobocka' ? 'pobocka' : 'parkovisko';
  if (!unlocked(fk)) return lockMsg(fk);
  S.company.branches = S.company.branches || [];
  const ex = S.company.branches.find(b => b.city === city);
  if (city === S.company.hq) return 'V sídle firmy už základňu máte.';
  const rank = { parkovisko: 0, pobocka: 1, centrum: 2 };
  if (ex && rank[type] <= rank[ex.type]) return 'V tomto meste už pobočku máte.';
  const price = branchSetup(type, city) - (ex ? branchSetup(ex.type, city) : 0);
  if (S.money < price) return 'Nedostatok peňazí na zriadenie.';
  post('nakup', `${ex ? 'Rozšírenie' : 'Zriadenie'} – ${BRANCH_TYPES[type].n}, ${cn(city)}`, -price);
  if (ex) { ex.type = type; ex.rent = branchRent(type, city); }
  else S.company.branches.push({ id: nid(), city, type, since: S.t, rent: branchRent(type, city) });
  emit('ok', `${BRANCH_TYPES[type].n} v meste ${cn(city)} je v prevádzke.`);
  return '';
}
function closeBranch(id) {
  const b = (S.company.branches || []).find(x => x.id === id); if (!b) return '';
  if(S.regionalDistribution&&(S.regionalDistribution.depots[b.city]||S.regionalDistribution.contracts.some(c=>c.city===b.city&&c.status==='active')||S.regionalDistribution.shipments.some(x=>x.base===b.city&&(['running','loaded'].includes(x.status)||regionalOpen(x)))))return 'Pobočku s regionálnym prekladiskom, zmluvou alebo otvorenou zásielkou nemožno zrušiť.';
  if((S.passenger?.fleet||[]).some(a=>a.city===b.city)||(S.passenger?.drivers||[]).some(a=>a.city===b.city)||(S.passenger?.facilities||[]).some(a=>a.city===b.city))return 'Pobočku s autobusmi alebo vodičmi MHD nemožno zrušiť.';
  if(yardLayout(b.city).some(Boolean))return 'Najprv odstráňte objekty vlastného rozšírenia areálu.';
  if(S.company.branchCampuses?.[b.city]?.value||S.company.branchCampuses?.[b.city]?.build?.length)return 'Pobočku s vlastnou vybudovanou infraštruktúrou nemožno zrušiť.';
  if(materialsState().owned.some(f=>f.city===b.city&&(D.FACILITY_TYPES[f.type]?.recipe||['terminal','warehouse','distribution'].includes(f.type))))return 'Pobočku s výrobnou prevádzkou nemožno zrušiť.';
  if(industryContracts(b.city).some(c=>c.until>S.t&&c.remaining>0))return 'Najprv ukončite platné dodávateľské zmluvy.';
  S.company.branches = S.company.branches.filter(x => x !== b);
  emit('info', `Pobočka ${cn(b.city)} bola zrušená.`);
  return '';
}
function parkingFees() {
  let sum = 0, n = 0;
  for (const v of S.vehicles) {
    if (v.status !== 'idle' || !v.city || isBase(v.city) || v.cat === 'car') continue;
    const f = v.cat === 'van' ? 6 : 14; sum += f; n++;
    logCost(v, 'ostatne', `parkovné mimo základne – ${cn(v.city)}`, f);
  }
  if (sum) post('prenajom', `Parkovné mimo základní – ${n} vozidiel`, -sum);
  for(const city of baseCities().filter(c=>c!==S.company.hq&&S.company.branchCampuses?.[c])){
    const cap=branchCampusInfo(city).capacity,at=[...S.vehicles,...S.machines].filter(a=>a.status==='idle'&&a.city===city&&a.cat!=='car');
    if(at.length>cap)post('prenajom','Parkovné – plná pobočka '+cn(city),-at.slice(cap).reduce((n,a)=>n+(a.cat==='van'?6:14),0));
  }
  // kapacita parkoviska v sídle
  const atHq = [...S.vehicles.filter(v => v.status === 'idle' && v.city === S.company.hq && v.cat !== 'car'), ...S.machines.filter(m => m.status === 'idle' && m.city === S.company.hq)];
  const over = atHq.length - parkCap();
  if (over > 0) { const f = atHq.slice(-over).reduce((a, x) => a + (x.cat === 'van' ? 6 : 14), 0); post('prenajom', `Parkovné – plné parkovisko v sídle, ${over} ${over === 1 ? 'vozidlo' : over < 5 ? 'vozidlá' : 'vozidiel'} navyše`, -f); }
}

/* ---------- poistenie ---------- */
const INS_PLANS = {
  pzp: { n: 'Len povinné zmluvné (PZP)', d: 'Najlacnejšie. Škody na vlastných vozidlách pri nehode platíte celé.', mult: 0.42, ded: 1, min: 0 },
  standard: { n: 'Havarijné – štandard', d: 'Spoluúčasť 10 %, najmenej 500 €.', mult: 1, ded: 0.1, min: 500 },
  premium: { n: 'Havarijné – prémium', d: 'Spoluúčasť 5 %, najmenej 150 €, asistenčná služba: oprava poruchy na ceste o 40 % lacnejšia a rýchlejšia.', mult: 1.38, ded: 0.05, min: 150, assist: true }
};
function insMalus() { const n = ((S.insurance || {}).claims || []).filter(t => S.t - t < 365 * 1440).length; return Math.min(1.6, 1 + n * 0.12); }
function insMonthly() { return round(insMonthly0() * (cLv('park') >= 2 ? 0.95 : 1), 1); }
function insMonthly0() { const pl = INS_PLANS[(S.insurance || {}).plan || 'standard']; return round([...S.vehicles, ...S.trailers, ...S.machines].reduce((a, x) => a + (x.hire||x.roadRental?0:D.CATS[x.cat].ins), 0) * pl.mult * insMalus(), 1); }
function setInsurance(plan) { if (!INS_PLANS[plan]) return 'Neznámy program.'; S.insurance = S.insurance || { claims: [] }; S.insurance.plan = plan; emit('info', `Poistenie zmenené na „${INS_PLANS[plan].n}“. Nové poistné platí od najbližšieho mesiaca.`); return ''; }

/* ---------- konkurencia ---------- */
const COMP_NAMES = ['Tatra Trans', 'Váh Logistik', 'Karpaty Cargo', 'Danubia Freight', 'Hron Spedícia', 'Šariš Express', 'Záhorie Trucking', 'Gemer Transport', 'Orava Haul', 'Poprad Logistics'];
function genCompetitors() {
  const names = COMP_NAMES.slice().sort(() => rnd() - 0.5).slice(0, 7);
  S.competitors = names.map((n, i) => { const fleet = [4, 7, 11, 16, 24, 35, 52][i]; return { id: nid(), n: n + ' ' + pick(['s.r.o.', 'a.s.', 'spol. s r.o.']), hq: pick(['BA', 'ZA', 'KE', 'BB', 'NR', 'PO', 'TT', 'TN'].filter(k => CITY[k]) || ['BA']), fleet, rev: round(fleet * (11000 + rnd() * 3500), 100), rep: rint(62, 92), trend: 0 }; });
}
/* Living Competition: independent companies; bounded, persistent road fleet and project economy. */
const RIVAL_TYPES={
  curtain:{model:'daf-xf480',trailer:'krone-profiliner',eq:['dry','curtain'],pay:24,price:62000,lic:'CE',fuel:.29},
  tipper:{model:'man-tgs-41',eq:['tipper'],pay:19.5,price:68000,lic:'C',fuel:.37},
  reefer:{model:'daf-xf480',trailer:'schmitz-sko',eq:['dry','reefer'],pay:22,price:76000,lic:'CE',fuel:.32},
  van:{model:'mb-sprinter',body:'furgon',eq:['express','dry'],pay:1.2,price:23000,lic:'B',fuel:.105}
};
const RIVAL_MAX_FLEET=80,RIVAL_MAX_BASES=4;
function rivalEvent(c,text,kind='info'){
  const l=rivalState(c);l.events.unshift({t:S.t,text,kind});l.events.length=Math.min(40,l.events.length);
}
function rivalUnit(l,type,city,driver=true){
  return {id:l.nextUnit++,type,city,driver,job:null,odo:0,availableAt:0};
}
function rivalState(c){
  if(c.living)return c.living;
  const fleet=Math.max(0,Math.min(RIVAL_MAX_FLEET,Math.floor(c.fleet||0))),rev=Math.max(0,c.rev||0),day=ledgerDay(S.t);
  const l=c.living={version:1,cash:money2(fleet*23500+15000),start:S.t,lastDay:day,nextUnit:1,status:'active',units:[],crews:Math.max(1,Math.floor(fleet/12)),bases:[{city:c.hq,readyAt:S.t,cost:0}],projects:[],invoices:[],events:[],history:{},destinations:{},completed:0,projectsDone:0,totalKm:0,won:0,investment:0,hires:0,lastGrowth:S.t,lastHire:S.t,insolventDays:0,prevRev:rev};
  // Legacy turnover is a historical opening balance, not cash or new fictional revenue.
  for(let i=1;i<=29;i++)l.history[day-i]={revenue:money2(rev/29),cost:money2(rev/29*.92)};
  const mix=c.id%3===0?['tipper','curtain','tipper','van','curtain','reefer']:c.id%3===1?['curtain','reefer','curtain','van','tipper','curtain']:['curtain','tipper','curtain','reefer','van','curtain'];
  for(let i=0;i<fleet;i++)l.units.push(rivalUnit(l,mix[i%mix.length],c.hq));
  c.fleet=l.units.length;
  return l;
}
function rivalActive(c){return !!c&&(!c.living||c.living.status==='active');}
function rivalPartnerJobs(c){return (S.business?.freight||[]).filter(x=>x.cid===c.id&&x.status==='active').length;}
function rivalPartnerSupply(c){return (S.business?.supply||[]).some(x=>x.cid===c.id&&x.status==='active');}
function rivalBook(c,revenue=0,cost=0,when=S.t){
  const l=rivalState(c),day=ledgerDay(when),h=l.history[day]||(l.history[day]={revenue:0,cost:0});
  h.revenue=money2(h.revenue+revenue);h.cost=money2(h.cost+cost);
}
function rivalCash(c,amount){const l=rivalState(c);l.cash=money2(l.cash+amount);}
function rivalRoll(c){
  const l=rivalState(c),day=ledgerDay(S.t);let rev=0,prev=0;
  for(const [k,h] of Object.entries(l.history)){
    if(+k<day-59){delete l.history[k];continue;}
    if(+k>=day-29&&+k<=day)rev+=h.revenue;
    else if(+k>=day-59&&+k<day-29)prev+=h.revenue;
  }
  c.rev=money2(rev);c.trend=prev>0?(rev-prev)/prev:l.prevRev>0?(rev-l.prevRev)/l.prevRev:0;
  c.fleet=l.units.length;
}
function rivalFree(c){
  if(!rivalActive(c))return 0;
  if(!c.living)return c.fleet;
  return Math.max(0,c.living.units.filter(u=>u.driver&&!u.job&&u.availableAt<=S.t).length-rivalPartnerJobs(c));
}
function rivalOngoing(c){
  return !!c.living&&(c.living.units.some(u=>u.job)||c.living.projects.some(p=>p.status==='active')||c.living.invoices.length>0)||rivalPartnerJobs(c)>0||rivalPartnerSupply(c);
}
function rivalAcquisitionIssue(c){
  if(!rivalActive(c))return 'Firma je v úpadku.';
  if(c.living&&(c.living.units.some(u=>u.job)||c.living.projects.some(p=>p.status==='active'))||rivalPartnerJobs(c)||rivalPartnerSupply(c))return 'Firma má rozpracované zákazky alebo záväzky. Počkajte na uvoľnenie.';
  return '';
}
function rivalFixed(l){
  return l.units.reduce((n,u)=>n+28+(u.driver?70:0),0)+l.crews*105+Math.max(0,l.bases.length-1)*65+55;
}
function rivalStats(c){
  const l=rivalState(c),day=ledgerDay(S.t),h=Object.entries(l.history).filter(([k])=>+k>=day-29&&+k<=day).map(([,h])=>h);
  const revenue=money2(h.reduce((n,x)=>n+x.revenue,0)),cost=money2(h.reduce((n,x)=>n+x.cost,0));
  return {id:c.id,name:c.n,hq:c.hq,status:l.status,rep:c.rep,cash:l.cash,revenue,cost,profit:money2(revenue-cost),fleet:l.units.length,drivers:l.units.filter(u=>u.driver).length,crews:l.crews,free:rivalFree(c),deployed:l.units.filter(u=>u.job).length,partnerJobs:rivalPartnerJobs(c),bases:l.bases,projects:l.projects,receivables:money2(l.invoices.reduce((n,x)=>n+x.amount,0)),completed:l.completed,projectsDone:l.projectsDone,investment:l.investment,hires:l.hires,events:l.events,units:l.units,fixed:rivalFixed(l),acqIssue:rivalAcquisitionIssue(c)};
}
function rivalCompany(id){const c=(S.competitors||[]).find(x=>x.id===id);return c?rivalStats(c):null;}
function rivalCompanies(){return (S.competitors||[]).map(rivalStats);}
function rivalCanOrder(o){
  return !!(o&&o.exp>S.t&&o.exp<=S.t+90&&Number.isFinite(o.pay)&&o.pay>0&&Number.isFinite(o.w)&&o.w>0&&CITY[o.from]&&CITY[o.to]&&!o.contractId&&!o.projectId&&!o.materialSiteId&&!o.small&&!o.localKey&&!o.grp&&!o.lh&&!o.adr&&!o.neg);
}
function rivalJobQuote(c,u,o){
  const l=rivalState(c),type=RIVAL_TYPES[u.type];
  if(!type||!u.driver||u.job||u.availableAt>S.t||!type.eq.includes(o.eq)||o.w>type.pay+1e-7)return null;
  if(o.intl&&(u.type==='tipper'||u.type==='van'||c.fleet<7))return null;
  const a=CITY[u.city],b=CITY[o.from];if(!a||!b||Math.hypot((a.lon-b.lon)*70,(a.lat-b.lat)*111)>(u.type==='van'?80:o.intl?240:105))return null;
  const empty=route(u.city,o.from),loaded=route(o.from,o.to),dist=roadKm(empty)+roadKm(loaded);
  if(empty.len>(u.type==='van'?80:o.intl?240:105))return null;
  const effective=(dist/(u.type==='van'?72:62))*60+ferryPart(empty).minutes+ferryPart(loaded).minutes;
  const start=S.t,loadAt=start+Math.ceil((roadKm(empty)/(u.type==='van'?72:62))*60+ferryPart(empty).minutes)+20;
  const duration=Math.ceil(effective+50+Math.floor(effective/270)*45+Math.floor(effective/540)*660);
  const arrive=start+duration;
  if(!Number.isFinite(duration)||!Number.isFinite(o.dh)||duration>o.dh*60)return null;
  const cost=money2(dist*(S.diesel*type.fuel+(u.type==='van'?.065:.30))+ferryCost(u.type==='van'?'van':'tractor',empty)+ferryCost(u.type==='van'?'van':'tractor',loaded)+15);
  const margin=o.pay-cost,threshold=duration/60*(u.type==='van'?7:9);
  if(margin<Math.max(8,threshold)||l.cash<cost+Math.max(500,rivalFixed(l)*2))return null;
  return {start,loadAt,arrive,cost,km:money2(empty.len+loaded.len),gain:margin/Math.max(1,duration),from:o.from,to:o.to,origin:u.city,pay:o.pay,title:o.title||'Náklad',oid:o.id};
}
function rivalComplete(c){
  const l=rivalState(c);
  for(const u of l.units)if(u.job&&u.job.arrive<=S.t){
    const j=u.job;u.city=j.to;u.odo=money2(u.odo+j.km);u.job=null;u.availableAt=j.arrive+45;
    l.completed++;marketDelivery(j.to);if(j.investment)investmentDelivered(j.investment,true);l.totalKm=money2(l.totalKm+j.km);l.destinations[j.to]=(l.destinations[j.to]||0)+1;
    rivalBook(c,j.pay,0,j.arrive);l.invoices.push({amount:j.pay,due:j.arrive+7*1440,kind:'freight'});c.rep=Math.min(98,c.rep+.035);
  }
  for(const inv of l.invoices.slice())if(inv.due<=S.t){rivalCash(c,inv.amount);l.invoices=l.invoices.filter(x=>x!==inv);}
  for(const p of l.projects)if(p.status==='active'&&p.end<=S.t){
    p.status='done';l.projectsDone++;marketProject(p.city);c.rep=Math.min(98,c.rep+.8);
    const rest=money2(p.price-p.advance);rivalBook(c,rest,0,p.end);l.invoices.push({amount:rest,due:p.end+30*1440,kind:'project'});
    rivalEvent(c,'Odovzdaná stavba '+p.name+' – '+cn(p.city),'ok');
  }
  if(l.projects.length>40)l.projects=l.projects.filter((p,i)=>p.status==='active'||i<40);
}
function rivalProjectEligible(c,p,price){
  if(!rivalActive(c))return false;
  const l=rivalState(c),cost=money2(p.est*1.04),advance=money2(price*.1);
  return Number.isFinite(cost)&&cost>0&&price>=cost*1.035&&c.rep>=(p.minRep||0)&&l.crews*2>=(p.minMachines||0)&&l.projects.filter(x=>x.status==='active').length<l.crews&&l.cash+advance>=cost+rivalFixed(l)*7;
}
function rivalProjectAward(cid,p,price){
  const c=(S.competitors||[]).find(x=>x.id===cid);if(!c||!rivalProjectEligible(c,p,price))return false;
  const l=rivalState(c);if(l.projects.some(x=>x.id===p.id))return false;
  const cost=money2(p.est*1.04),advance=money2(price*.10),days=Math.max(2,Math.ceil((p.days||10)*.9));
  rivalCash(c,advance-cost);rivalBook(c,advance,cost);l.won++;
  l.projects.unshift({id:p.id,name:p.n,city:p.city,type:p.type,no:p.no,start:S.t,end:S.t+days*1440,price,cost,advance,materialNeed:marketRivalNeed(p),status:'active'});
  rivalEvent(c,'Získaná verejná zákazka '+p.n+' – '+cn(p.city),'ok');return true;
}
function rivalGrow(c){
  const l=rivalState(c);if(!rivalActive(c))return;
  const day=ledgerDay(S.t),reserve=rivalFixed(l)*30,unpaid=l.units.filter(u=>!u.driver);
  // One ordinary recruitment per week, from the same applicant pool, only while ample candidates remain.
  if(unpaid.length&&S.t-l.lastHire>=7*1440&&l.cash>=reserve&&S.market.cand.length>6){
    for(const u of unpaid){const spec=RIVAL_TYPES[u.type],p=S.market.cand.find(x=>x.role==='driver'&&x.lic.includes(spec.lic));if(!p)continue;
      u.driver=true;S.market.cand=S.market.cand.filter(x=>x!==p);l.lastHire=S.t;l.hires++;rivalEvent(c,'Prijatý vodič ('+spec.lic+') do '+cn(u.city),'ok');break;}
  }
  if(day-ledgerDay(l.lastGrowth)<7||l.cash<reserve+90000)return;
  if(l.crews<8&&l.units.length>=10&&l.projects.filter(p=>p.status==='active').length>=l.crews&&l.cash>=reserve+170000){
    const price=75000;rivalCash(c,-price);l.investment+=price;l.crews++;l.lastGrowth=S.t;
    rivalEvent(c,'Rozšírenie stavebnej kapacity – nová stavebná čata','ok');return;
  }
  // Actual paid investments: choose a heavily used destination for expansion, otherwise add a vehicle.
  const growthSites=new Set(operatingSites().map(x=>x.city));
  const places=Object.entries(l.destinations).filter(([city,n])=>n>=(growthSites.has(city)?5:8)&&CITY[city]&&!isForeign(city)&&!l.bases.some(b=>b.city===city)).sort((a,b)=>b[1]-a[1]);
  if(l.bases.length<RIVAL_MAX_BASES&&places.length&&l.cash>=reserve+160000&&l.units.length>=12){
    const city=places[0][0],cost=95000;l.bases.push({city,readyAt:S.t+3*1440,cost});rivalCash(c,-cost);l.investment+=cost;l.lastGrowth=S.t;
    rivalEvent(c,'Investícia do nového logistického depa – '+cn(city),'ok');return;
  }
  const utilization=l.units.length?l.units.filter(u=>u.job).length/l.units.length:0;
  if(l.units.length<RIVAL_MAX_FLEET&&!unpaid.length&&utilization>=.30){
    const hits=l.units.reduce((a,u)=>(a[u.type]=(a[u.type]||0)+(u.job?1:0),a),{}),type=Object.keys(RIVAL_TYPES).sort((a,b)=>(hits[b]||0)-(hits[a]||0))[0],spec=RIVAL_TYPES[type];
    const city=l.bases.filter(b=>b.readyAt<=S.t).at(-1).city;
    if(l.cash>=reserve+spec.price){rivalCash(c,-spec.price);l.investment+=spec.price;l.units.push(rivalUnit(l,type,city,false));l.lastGrowth=S.t;c.fleet=l.units.length;rivalEvent(c,'Nákup '+D.MI[spec.model].brand+' – čaká na vodiča','ok');}
  }
}
function rivalDaily(c){
  const l=rivalState(c),day=ledgerDay(S.t);if(l.lastDay>=day||l.status==='bankrupt')return;
  // No retroactive fee for pre-migration history. Normal simulation advances one day at a time.
  const days=Math.min(30,day-l.lastDay),fixed=rivalFixed(l)*days;l.lastDay=day;rivalCash(c,-fixed);rivalBook(c,0,fixed);
  if(l.cash<0){
    l.insolventDays+=days;
    // Liquidate idle assets before bankruptcy; never sell an in-flight truck or break paid contracts.
    const idle=l.units.filter(u=>!u.job).sort((a,b)=>Number(a.driver)-Number(b.driver));
    for(const u of idle){if(l.cash>=rivalFixed(l)*7||l.units.length<=1||rivalPartnerJobs(c)>=l.units.length-1)break;const sale=money2(RIVAL_TYPES[u.type].price*.48);rivalCash(c,sale);l.units=l.units.filter(x=>x!==u);rivalEvent(c,'Núdzový predaj vozidla za '+sale+' €','warn');}
    if(l.cash<0&&l.insolventDays>=3&&!rivalOngoing(c)){
      l.status='bankrupt';l.units=[];c.fleet=0;rivalEvent(c,'Platobná neschopnosť – firma ukončila prevádzku.','bad');
    }
  }else l.insolventDays=0;
  rivalRoll(c);
}
function tickLivingCompetition(){
  if(!S.competitors?.length)return;
  const companies=S.competitors;
  for(const c of companies){rivalState(c);rivalComplete(c);rivalDaily(c);}
  const candidates=S.market.orders.filter(rivalCanOrder).sort((a,b)=>a.exp-b.exp||b.pay-a.pay).slice(0,40);
  const blocked=new Set((S.calendar||[]).filter(calLive).map(p=>p.offerId));
  let dispatched=0;
  // Rotate order fairly by game hour, not by player wealth.
  const shift=Math.floor(S.t/60)%companies.length;
  for(let i=0;i<companies.length&&dispatched<6;i++){
    const c=companies[(i+shift)%companies.length],l=rivalState(c);
    if(!rivalActive(c))continue;
    const capacity=Math.min(2,rivalFree(c));if(!capacity)continue;
    for(let n=0;n<capacity&&dispatched<6;n++){
      let best=null,unit=null,offer=null;
      for(const o of candidates){if(!o||blocked.has(o.id))continue;
        // Limit routing work to 3 closest compatible idle units per offer.
        const pool=l.units.filter(u=>{const t=RIVAL_TYPES[u.type];return u.driver&&!u.job&&u.availableAt<=S.t&&t?.eq.includes(o.eq)&&t.pay>=o.w;}).sort((a,b)=>{const x=CITY[o.from],y=CITY[a.city],z=CITY[b.city];return ((x.lon-y.lon)**2+(x.lat-y.lat)**2)-((x.lon-z.lon)**2+(x.lat-z.lat)**2);}).slice(0,3);
        for(const u of pool){const q=rivalJobQuote(c,u,o);if(q&&(!best||q.gain>best.gain)){best=q;unit=u;offer=o;}}
      }
      if(!best)break;
      rivalCash(c,-best.cost);rivalBook(c,0,best.cost);if(offer.investment)best.investment=offer.investment;unit.job=best;l.won++;dispatched++;
      S.market.orders=S.market.orders.filter(o=>o!==offer);candidates[candidates.indexOf(offer)]=null;
    }
  }
  for(const c of companies){rivalGrow(c);rivalRoll(c);}
}
function rivalMapState(id=null){
  const out=[];
  for(const c of S.competitors||[]){
    if(id!=null&&c.id!==id)continue;
    const l=rivalState(c);if(l.status==='bankrupt')continue;
    for(const b of l.bases){const x=CITY[b.city];if(x)out.push({id:c.id,kind:'base',p:[x.lon,x.lat],name:c.n+' – '+(b.readyAt>S.t?'výstavba depa':'depo')+' '+cn(b.city)});}
    for(const p of l.projects.filter(x=>x.status==='active')){const x=CITY[p.city];if(x)out.push({id:c.id,kind:'project',p:[x.lon-.03,x.lat-.025],name:c.n+' – '+p.name});}
    if(id!=null)for(const u of l.units.filter(u=>u.job)){
      const j=u.job,first=S.t<j.loadAt,r=route(first?j.origin:j.from,first?j.from:j.to),fraction=Math.max(0,Math.min(1,(S.t-(first?j.start:j.loadAt))/Math.max(1,(first?j.loadAt:j.arrive)-(first?j.start:j.loadAt))));
      out.push({id:c.id,kind:'trip',p:along(r,r.len*fraction),name:c.n+' – '+j.title,pts:r.pts});
    }
  }
  return out;
}

function playerRev30() { const totals=ledgerWindow(30).by; return REV.reduce((n,k)=>n+(totals[k]||0),0); }
function ranking() {
  const me = { me: true, n: S.company.name, hq: S.company.hq, fleet: S.vehicles.length, rev: playerRev30(), rep: S.rep };
  const all = [...(S.competitors || []).filter(rivalActive), me].sort((a, b) => b.rev - a.rev);
  const tot = all.reduce((a, x) => a + Math.max(0, x.rev), 0) || 1;
  return all.map((x, i) => Object.assign({}, x, { pos: i + 1, share: Math.max(0, x.rev) / tot }));
}

/* ---------- Offline B2B partnerships ---------- */
function businessState(){
  return S.business||(S.business={freight:[],supply:[]});
}
function partnerFreightQuote(oid,cid){
  const o=S.market.orders.find(o=>o.id===oid),c=S.competitors.find(r=>r.id===cid);
  if(!o||!Number.isFinite(o.pay)||o.pay<=0||o.exp<=S.t||o.small||o.contractId||o.projectId||o.materialSiteId||o.adr||o.eq==='lowbed'||!rivalActive(c))return {error:'Zákazku nemožno zadať tomuto dopravcovi.'};
  if(o.intl&&(!S.company.euLicense||!unlocked('mkd')))return {error:'Potrebujete licenciu MKD.'};
  if(calList().some(x=>calLive(x)&&x.offerId===oid))return {error:'Zákazka je rezervovaná v kalendári.'};
  if(rivalFree(c)<1||businessState().freight.filter(x=>x.cid===cid&&x.status==='active').length>=Math.max(1,Math.floor(c.fleet/5)))return {error:'Dopravca nemá voľnú externú kapacitu.'};
  const r=route(o.from,o.to),hours=Math.ceil(roadKm(r)/64*1.22+Math.floor(Math.max(0,roadKm(r)/64-.001)/8)*9+1.5+ferryPart(r).minutes/60);
  if(!Number.isFinite(hours)||hours>o.dh)return {error:'Partner nedodrží termín zákazky.'};
  const cost=Math.max(50,round(Math.max(o.pay*(.76+(cid%9)*.018),roadKm(r)*(.64+S.diesel*.23)+ferryCost(o.cls,r)),5));
  return {cost,pay:o.pay,margin:o.pay-cost,arrive:S.t+hours*60,client:o.client,order:o,partner:c.n};
}
function partnerFreightAccept(oid,cid,expected){
  const q=partnerFreightQuote(oid,cid);if(q.error)return q.error;
  if(q.cost!==expected)return 'Ponuka sa zmenila, obnovte kalkuláciu.';
  if(S.money<q.cost)return 'Chýba hotovosť na úhradu subdodávky.';
  const o=q.order; // Freeze the agreed revenue and payment terms without rerolling the market offer.
  S.market.orders=S.market.orders.filter(x=>x!==o);
  const r={id:nid(),cid,partner:q.partner,from:o.from,to:o.to,title:o.title,client:o.client,order:{client:o.client,payer:o.payer||'A',terms:o.terms||30},pay:q.pay,cost:q.cost,arrive:q.arrive,start:S.t,status:'active'};
  post('subdodavky','Externá preprava – '+r.partner+' / '+r.title,-q.cost);businessState().freight.unshift(r);
  return '';
}
function supplyQuote(fid,key,cid,quantity,weeks){
  const f=materialSite(fid),c=S.competitors.find(r=>r.id===cid);
  if(!f?.own||f.readyAt>S.t||!facilityProducts(f).includes(key)||!rivalActive(c))return {error:'Vyberte vlastnú funkčnú prevádzku a odberateľa.'};
  if(!Number.isInteger(quantity)||quantity<20||quantity>500||![13,26,52].includes(weeks))return {error:'Množstvo 20–500 t za týždeň a platnosť 13, 26 alebo 52 týždňov.'};
  if(businessState().supply.some(x=>x.status==='active'&&x.fid===fid&&x.key===key&&x.cid===cid))return {error:'Partner už má na túto komoditu zmluvu.'};
  if(businessState().supply.filter(x=>x.status==='active'&&x.fid===fid).reduce((n,x)=>n+x.quantity,0)+quantity>500)return {error:'Týždenná kapacita pravidelného odberu je 500 t na prevádzku.'};
  const price=money2(sitePrice(f,key)*(.90-(quantity>200?.025:0)-(weeks===52?.025:0)));
  return {price,weekly:money2(price*quantity),quantity,weeks,partner:c.n,facility:f.name};
}
function supplySign(fid,key,cid,quantity,weeks,expected){
  const q=supplyQuote(fid,key,cid,quantity,weeks);if(q.error)return q.error;
  if(q.price!==expected)return 'Cena sa zmenila.';
  businessState().supply.unshift({id:nid(),fid,key,cid,...q,status:'active',start:S.t,next:(Math.floor(S.t/MKD_WEEK)+1)*MKD_WEEK+120,done:0,sold:0,missed:0,revenue:0});
  return '';
}
function supplyCancel(id){
  const c=businessState().supply.find(x=>x.id===id&&x.status==='active');if(!c)return 'Zmluva už nie je aktívna.';
  post('pokuty','Výpoveď odberateľskej zmluvy – '+c.partner,-money2(c.weekly*.5));c.status='cancelled';return '';
}
function tickBusiness(){
  const b=S.business;if(!b)return;
  for(const x of b.freight)if(x.status==='active'&&x.arrive<=S.t){
    x.status='done';x.closed=S.t;marketDelivery(x.order.to);if(x.order.investment)investmentDelivered(x.order.investment);x.invoice=invoiceIssue(x.order,x.pay,'Subdodaná preprava – '+x.title).id;
    const c=S.competitors.find(r=>r.id===x.cid);if(c){const operating=money2(x.cost*.68);rivalCash(c,x.cost-operating);rivalBook(c,x.cost,operating);rivalRoll(c);}
    emit('ok','Partner '+x.partner+' doručil zákazku '+x.title+'.');
  }
  if(b.freight.length>120)b.freight=b.freight.filter((x,i)=>x.status==='active'||i<120);
  for(const x of b.supply)if(x.status==='active'&&x.next<=S.t){
    // One scheduled collection per week; never consume stock reserved for own trips.
    const buyer=S.competitors.find(r=>r.id===x.cid);
    if(!rivalActive(buyer)||buyer.living&&buyer.living.cash<x.quantity*x.price){x.status='cancelled';emit('warn','Odberateľ '+x.partner+' ukončil zmluvu pre nedostatok kapacity alebo hotovosti.');continue;}
    const f=materialSite(x.fid),a=f&&siteData(f),day=ledgerDay(S.t);
    const used=a&&a.saleDay===day?a.saleToday:0;
    const qty=f&&facilityOpen(f)?Math.max(0,Math.floor(Math.min(x.quantity,availableMaterial(f,x.key),saleRemaining(f))*10+1e-7)/10):0;
    if(qty){
      a.saleDay=day;a.saleToday=used+qty;a.stock[x.key]-=qty;a.sold+=qty;
      const amt=money2(qty*x.price);rivalCash(buyer,-amt);rivalBook(buyer,0,amt);a.income+=amt;x.sold+=qty;x.revenue+=amt;marketPlayerSale(buyer.hq,x.key,qty);
      post('trzby-materialy','Zmluvný odber – '+x.partner+' / '+f.name,amt);siteRecord(f,'Zmluvný odber '+D.MATERIAL_PRODUCTS[x.key].n,qty,amt);
    }
    if(qty<x.quantity){x.missed++;post('pokuty','Chýbajúci zmluvný odber – '+x.partner,-money2((x.quantity-qty)*x.price*.10));S.rep=Math.max(0,S.rep-.15);}
    x.done++;x.next+=MKD_WEEK;if(x.done>=x.weeks)x.status='done';
  }
  if(b.supply.length>100)b.supply=b.supply.filter((x,i)=>x.status==='active'||i<100);
}
/* ---------- výberové konania veľkých odberateľov ---------- */
const BIG_CLIENTS = ['Potraviny Jednota Slovensko', 'Stavebniny Domov', 'Mliekareň Tatranská', 'Pivovar Šariš – distribúcia', 'Kaufpark retail', 'AutoParts Žilina', 'Papierne Ružomberok', 'Agro Podunajsko', 'Drogéria Kvet', 'Nábytok Lesník'];
function genRfq() {
  const pool = D.CARGO.filter(c => ['dry', 'curtain', 'reefer'].includes(c.eq) && !c.maxKm && !c.adr);
  const cargo = pick(pool), lanes = rint(1, 3), from = cargo.hubs ? pick(cargo.hubs) : pick(['BA', 'ZA', 'KE', 'NR', 'BB', 'TT', 'TN', 'PO'].filter(k => CITY[k]));
  let to, d, n = 0; do { to = wCity(); d = km(from, to); n++; } while ((to === from || d < 60 || d > 420) && n < 60);
  if (to === from) return;
  const w = Math.round((cargo.w[0] + rnd() * (cargo.w[1] - cargo.w[0])) * 10) / 10;
  const cls = vehicleClassFor(cargo.eq, w), r = D.RATES[cls];
  const base = round((r[0] + d * r[1]) * (cargo.eq === 'reefer' ? 1.18 : 1) * 1.08, 5);
  const weeks = pick([13, 26, 39, 52]);
  const f = FREQ[0];
  const minRep = weeks >= 39 ? 75 : 65;
  S.market.rfq = S.market.rfq || [];
  S.market.rfq.push({ id: nid(), client: pick(BIG_CLIENTS), cargo: cargo.id, title: cargo.n, eq: cargo.eq, adr: false, w, from, to, km: Math.round(d), cls, base, lanes, days: f[0], freqN: f[1], hour: rint(5, 10), weeks, minRep, deadline: S.t + rint(3, 6) * 1440, spd: (D.CATS[cls] || D.CATS.tractor).spd });
}
function rfqBid(id, price, allocation=null) {
  if (!unlocked('vk')) return lockMsg('vk');
  const q = (S.market.rfq || []).find(x => x.id === id); if (!q) return 'Výberové konanie už skončilo.';
  if(q.deadline<=S.t)return 'Výberové konanie už skončilo.';
  if (S.rep < q.minRep) return `Odberateľ vyžaduje spoľahlivosť aspoň ${q.minRep} %.`;
  if(q.dedicated){
    const plan=logisticsPlan(q,allocation);if(plan.error)return plan.error;
    price=Math.round(+price);if(!(price>=q.base*.6&&price<=q.base*1.6))return 'Cena musí byť v povolenom rozsahu.';
    q.myBid=price;q.procureCap=plan.upfront;q.allocation=allocation.map(a=>({vid:+a.vid||null,lease:a.lease||null,drivers:a.drivers.map(id=>id==='hire'?'hire':Number(id))}));
    emit('info','Ponuka '+q.client+': '+price+' €/deň za vozidlo. Kapacita sa overí pri uzávierke.');return '';
  }
  const fit = S.vehicles.filter(v => !orderFit(v, q)).length;
  if (fit < q.lanes) return `Na ${q.lanes} ${q.lanes === 1 ? 'linku' : 'linky'} potrebujete ${q.lanes === 1 ? 'vhodné vozidlo' : q.lanes + ' vhodné vozidlá'}: ${D.CATS[q.cls] ? D.CATS[q.cls].s.toLowerCase() : q.cls}, ${D.EQUIP[q.eq].split(' (')[0].toLowerCase()}, nosnosť aspoň ${String(q.w).replace('.', ',')} t.`;
  price = Math.round(+price);
  if (!(price >= q.base * 0.6 && price <= q.base * 1.6)) return `Cena musí byť medzi ${Math.round(q.base * 0.6)} € a ${Math.round(q.base * 1.6)} € za jazdu.`;
  q.myBid = price; emit('info', `Ponuka do výberového konania ${q.client} odoslaná: ${price} € za jazdu.`);
  return '';
}
function resolveRfq(q) {
  const rivals = (S.competitors || []).filter(c => rivalActive(c)&&rivalFree(c)>=(q.lanes||1)&&rnd()<0.6).map(c => ({ n: c.n, price: round(q.base * (0.84 + rnd() * 0.22), 5), rep: c.rep }));
  // All simulated competitors can be acquired by the player. Keep the existing
  // fallback market bid, but do not attempt to pick from an empty roster.
  if (!rivals.length) rivals.push({ n: (S.competitors?.length ? pick(S.competitors)?.n : null) || 'Externý uchádzač', price: round(q.base * 0.97, 5), rep: 80 });
  const score = (p, rep) => p * (1 + (85 - rep) / 250);
  const best = rivals.reduce((a, b) => score(a.price, a.rep) < score(b.price, b.rep) ? a : b);
  const res = { id: q.id, client: q.client, t: S.t, my: q.myBid, winner: best.n, wprice: best.price, won: false, n: rivals.length + 1 };
  if(q.dedicated){
    if(q.myBid&&S.rep>=q.minRep&&score(q.myBid,S.rep)<=score(best.price,best.rep)){
      const c={...q,id:nid()},err=activateLogistics(c,q.allocation,q.myBid);
      if(!err){res.won=true;res.winner=S.company.name;res.wprice=q.myBid;S.rep=Math.min(100,S.rep+2);}
      else{res.reason=err;emit('warn','Výberové konanie '+q.client+': kapacita pri uzávierke nie je dostupná – '+err);}
    }else if(q.myBid)emit('warn','Výberové konanie '+q.client+' vyhral '+best.n+'.');
    S.rfqResults=[res,...(S.rfqResults||[])].slice(0,20);return;
  }
  if (q.myBid && score(q.myBid, S.rep) <= score(best.price, best.rep)) {
    res.won = true;
    S.contracts = S.contracts || [];
    for (let i = 0; i < q.lanes; i++) {
      const hour = q.hour + i;
      S.contracts.push({ id: nid(), cargo: q.cargo, title: q.title, eq: q.eq, adr: false, w: q.w, from: q.from, to: q.to, km: q.km, cls: q.cls, pay: q.myBid, days: q.days, freqN: q.freqN, hour, weeks: q.weeks, dh: Math.ceil(3 + q.km / q.spd * 1.4 + 2), client: q.client, big: true, exp: S.t, status: 'active', start: S.t, until: S.t + q.weeks * 7 * 1440, vid: null, did: null, runs: 0, missed: 0 });
    }
    S.rep = Math.min(100, S.rep + 2);
    emit('ok', `Vyhrali ste výberové konanie ${q.client}: ${q.lanes} ${q.lanes === 1 ? 'linka' : 'linky'} ${cn(q.from)} → ${cn(q.to)}, ${q.myBid} € za jazdu, ${q.weeks} týždňov. Priraďte vozidlá v Zákazky → Rámcové zmluvy.`, { kind: 'rfq' });
  } else if (q.myBid) emit('warn', `Výberové konanie ${q.client} vyhrala firma ${best.n} s cenou ${best.price} € za jazdu (vaša ponuka ${q.myBid} €).`);
  S.rfqResults = [res, ...(S.rfqResults || [])].slice(0, 20);
}
function tickRfq() {
  S.market.rfq = S.market.rfq || [];
  for (const q of S.market.rfq.filter(x => x.deadline <= S.t)) resolveRfq(q);
  S.market.rfq = S.market.rfq.filter(x => x.deadline > S.t);
  if (S.t % 1440 === 540 && S.market.rfq.filter(x=>x.dedicated).length < 5) generateLogistics(true);
}


/* ---------- prenájom techniky ---------- */
const RENTERS = ['Požičovňa strojov', 'Stavby', 'Inžinierske stavby', 'Cestné stavby', 'Zemné práce', 'Demolácie'];
function rentDayRate(cls) { const ms = D.MODELS.filter(m => m.cat === 'machine' && m.cls === cls); return round(ms.reduce((a, m) => a + m.rate, 0) / ms.length * 8 * 0.55 * seasonRate(), 10); }
function genRental() {
  const cls = pick([...Object.keys(D.MCLS_N),'excavator','mini']);
  const city = wCity(), days = pick([3, 5, 7, 10, 14, 21, 30]);
  const rd = round(rentDayRate(cls) * (0.9 + rnd() * 0.25) * (days >= 14 ? 0.9 : 1), 10);
  S.market.rentals.push({ id: nid(), cls, city, days, rd, client: pick(RENTERS) + ' ' + cn(city).split(' ')[0] + ' ' + pick(D.CLIENT_SUFFIX), exp: S.t + rint(720, 2880) });
}
function rentOut(id, mid) {
  const r = (S.market.rentals || []).find(x => x.id === id && x.exp>S.t); if (!r) return 'Dopyt už nie je aktuálny.';
  if(!r.small&&!unlocked('prenajom'))return lockMsg('prenajom');
  if(r.small&&!r.small.won)return 'Najprv vyhrajte ponuku v Malé zákazky.';
  const m = MA(mid); if (!m) return 'Vyberte stroj.';
  if(m.hire)return 'Cudzí stroj nemožno prenajať ďalej.';
  if(r.small&&!smallRentOptions(id).some(x=>x.id===mid))return 'Vyberte voľný vlastný stroj z regiónu.';
  if (model(m).cls !== r.cls) return 'Stroj nevyhovuje dopytu.';
  if (m.status !== 'idle' || !m.city||m.siteId||m.proj||m.fieldUntil>S.t) return 'Stroj musí byť voľný.';
  if (wearOf(m) >= 100||componentIssue(m)) return componentIssue(m)||'Stroj potrebuje servis pred prenájmom.';
  const cGuard=calendarGuard(['m:'+mid],S.t+r.days*1440+1440);if(cGuard)return cGuard;
  S.market.rentals = S.market.rentals.filter(x => x !== r);
  m.status = 'rented'; m.rent = { client: r.client, city: r.city, rd: r.rd, from: S.t, until: S.t + r.days * 1440, home: m.city, days: r.days, paid: 0, ...(r.small?{small:true,base:r.small.city}:{}) };
  emit('ok', `${assetName(m)} prenajatý firme ${r.client} na ${r.days} dní za ${r.rd} € denne. Odvoz a dovoz zabezpečí nájomca.`);
  return '';
}
// Externé požičovne: simulované ceny, jeden kus každého modelu na poskytovateľa.
const MACHINE_HIRE_PROVIDERS=[{id:'east',n:'Šariš Rent',city:'PO',factor:1},{id:'center',n:'Hron Rent',city:'ZV',factor:.96},{id:'west',n:'Dunaj Rent',city:'NR',factor:1.04}];
const MACHINE_HIRE_TERMS={4:'4 hodiny',8:'8 hodín',24:'1 deň',72:'3 dni',168:'7 dní',336:'14 dní',720:'30 dní'};
function machineHireQuote(modelId,providerId,city,hours,withOperator=false,attachment='bucket'){
  const m=D.MI[modelId],p=MACHINE_HIRE_PROVIDERS.find(x=>x.id===providerId);
  if(!m||m.cat!=='machine'||!p||!CITY_IDS.includes(city)||!Object.hasOwn(MACHINE_HIRE_TERMS,hours)||typeof withOperator!=='boolean')return {error:'Neplatná ponuka prenájmu.'};
  if(attachment!=='bucket'&&!D.MACHINE_ATTACHMENTS[attachment]?.classes.includes(m.cls))return {error:'Nevhodné príslušenstvo.'};
  if(S.machines.some(a=>a.hire?.provider===p.id&&a.model===m.id))return {error:'Tento kus je v požičovni obsadený.'};
  const h=Number(hours),days=h/24,working=h<=8?h:days*8;
  const daily=Math.max(70,m.rate*8*.53)*p.factor;
  const rate=money2(h<=8?daily/8*1.25*h:daily*days*(days>=30?.73:days>=7?.85:1));
  const operator=withOperator?money2(working*(m.cls==='crane'?29:23)):0;
  const accessory=attachment==='bucket'?0:money2(working*D.MACHINE_ATTACHMENTS[attachment].price/1200);
  const delivery=externalPrice(p.city,city,m.w)*2;
  const minutes=Math.ceil(km(p.city,city)/55*60+180);
  return {model:m.id,provider:p.id,providerName:p.n,city,hours:h,withOperator,attachment,working,rate,operator,accessory,delivery,minutes,from:S.t+minutes,until:S.t+minutes+h*60,total:money2(rate+operator+accessory+delivery),hourly:money2(daily/8*1.25+(withOperator?(m.cls==='crane'?29:23):0)+(attachment==='bucket'?0:D.MACHINE_ATTACHMENTS[attachment].price/1200))};
}
function hireMachine(modelId,provider,city,hours,withOperator,attachment,expected){
  const q=machineHireQuote(modelId,provider,city,hours,withOperator,attachment);
  if(q.error)return q.error;if(!Number.isFinite(Number(expected))||q.total!==Number(expected))return 'Cena sa zmenila, obnovte ponuku.';
  if(!unlocked('prenajom'))return lockMsg('prenajom');
  if(S.money<q.total)return 'Nedostatok hotovosti na prenájom.';
  const m=addAsset(D.MI[modelId],null,null,{price:0,odo:100,wear:10});
  m.hire={...q,costPerWorkMinute:q.total/(q.working*60),nextBill:q.until,paid:q.total,operatorId:null};
  m.attachment=attachment;
  if(withOperator){
    const op=genPerson('operator',D.MI[modelId].cls==='crane'?['STROJ','ZER']:['STROJ']);
    op.n='Strojník – '+q.providerName;op.sal=0;op.hired=S.t;op.rentalMachine=m.id;op.sk=4;op.mor=85;op.age=35;
    S.staff.push(op);m.op=op.id;m.hire.operatorId=op.id;
  }
  post('prenajom','Nájom stroja – '+assetName(m)+' · '+q.providerName,-q.total);
  delivery(m,MACHINE_HIRE_PROVIDERS.find(x=>x.id===provider).city,city,'Dodanie prenajatého stroja',q.minutes);
  return '';
}
function rentalReturnIssue(m){
  if(!m?.hire)return 'Stroj nie je prenajatý.';
  if(m.status!=='idle'||!m.city||m.proj||m.siteId||m.job||m.fieldUntil>S.t||P(m.hire.operatorId)?.busy)return 'Stroj alebo strojník je nasadený.';
  if(calList().some(x=>calLive(x)&&x.keys.some(k=>k==='m:'+m.id||m.hire.operatorId&&k==='p:'+m.hire.operatorId)))return 'Stroj alebo strojník má rezerváciu v kalendári.';
  return '';
}
function returnHiredMachine(id){
  const m=MA(id),err=rentalReturnIssue(m);if(err)return err;
  const h=m.hire;S.machines=S.machines.filter(a=>a!==m);
  S.staff=S.staff.filter(p=>p.id!==h.operatorId);
  (S.machineHireHistory||(S.machineHireHistory=[])).unshift({model:m.model,provider:h.providerName,from:h.from,returned:S.t,paid:h.paid});
  S.machineHireHistory.length=Math.min(100,S.machineHireHistory.length);
  emit('ok',assetName(m)+' – vrátený do požičovne.');return '';
}
function extendMachineHire(id,hours){
  const m=MA(id),h=m?.hire,n=Number(hours);
  if(!h||!Object.hasOwn(MACHINE_HIRE_TERMS,n))return 'Neplatné predĺženie nájmu.';
  // Predĺženie je v pôvodnej hodinovej sadzbe; žiadny druhý poplatok za prepravu.
  const fee=money2(h.hourly*(n<=8?n:n/24*8));
  if(S.money<fee)return 'Nedostatok hotovosti na predĺženie.';
  post('prenajom','Predĺženie nájmu – '+assetName(m),-fee);
  h.until=Math.max(h.until,S.t,h.nextBill)+n*60;h.nextBill=h.until;h.paid=money2(h.paid+fee);h.working+=n<=8?n:n/24*8;h.costPerWorkMinute=h.paid/(h.working*60);h.overdue=false;return '';
}
function tickMachineHire(){
  for(const m of S.machines.slice()){
    const h=m.hire;if(!h||S.t<h.until)continue;
    if(!rentalReturnIssue(m)){returnHiredMachine(m.id);continue;}
    // Pri prestoji alebo práci, ktorá presiahla termín, sa stroj neodoberie pod rukami.
    if(S.t>=h.nextBill){const fee=h.hourly;post('prenajom','Nadčas nájmu – '+assetName(m),-fee);h.paid=money2(h.paid+fee);const work=m.proj?P_(m.proj):m.siteId?SITE(m.siteId):null;if(work)ecoData(work).other+=fee;h.nextBill=S.t+60;if(!h.overdue){h.overdue=true;emit('warn',assetName(m)+' – nájom vypršal, do vrátenia sa účtuje každá začatá hodina.');}}
  }
}
function machineInvestment(modelId,provider,city,hours,withOperator=false,attachment='bucket'){
  const q=machineHireQuote(modelId,provider,city,hours,withOperator,attachment),m=D.MI[modelId];if(q.error)return q;
  const staff=q.working*(m.cls==='crane'?1900:1600)/160,consumption=q.working*m.fh*S.diesel*(D.MACHINE_ATTACHMENTS[attachment]?.fuel||1);
  const wear=q.working*D.CATS.machine.svcCost/D.CATS.machine.svc;
  const a=attachment==='bucket'?0:D.MACHINE_ATTACHMENTS[attachment].price;
  const own=m.price+a,leaseDown=round(m.price*.2,1)+a,leaseMonthly=round(m.price*.8*1.065/48,.01);
  return {...q,staff,consumption,wear,buy:own,leaseDown,leaseMonthly,ownPeriod:money2(own/72*(q.hours/720)+D.CATS.machine.ins*q.hours/720+staff+consumption+wear),hirePeriod:money2(q.total+consumption+wear+(withOperator?0:staff)),subPeriod:money2(m.rate*q.working),leasePeriod:money2((leaseMonthly+m.price*.2/48+a/72)*q.hours/720+D.CATS.machine.ins*q.hours/720+staff+consumption+wear)};
}
function dailyRentals() {
  for (const m of S.machines) {
    if (m.status !== 'rented' || !m.rent || S.t < m.rent.from+((m.rent.paid||0)+1)*1440) continue;
    post('trzby-prenajom', `Prenájom – ${assetName(m)}, ${m.rent.client} (${m.rent.paid + 1}/${m.rent.days || '?'})`, m.rent.rd);
    perfAdd('v', m.id, 0, m.rent.rd); perfAdd('k', 'prenajom', 0, m.rent.rd); if (!m.rent.paid) perfAdd('k', 'prenajom', 1, 1);
    m.rent.paid = (m.rent.paid || 0) + 1;
    m.mth += rint(5, 9);
    if (m.rent.paid >= (m.rent.days || 1)) {
      const dmg = rnd() < 0.07;
      m.status = 'idle'; m.city = m.rent.home;
      emit(dmg ? 'warn' : 'ok', `${assetName(m)} sa vrátil z prenájmu (${m.rent.client})${dmg ? ' s dodatočným opotrebením – skontrolujte servis.' : '.'}`);
      if (dmg) m.svcAt -= D.CATS.machine.svc * 0.4;
      S.stats.rentDays = (S.stats.rentDays || 0) + m.rent.paid;
      m.rent = null;
    }
  }
}

/* ---------- zimná údržba ciest ---------- */
const KRAJ_CAP = { BA: 'BA', TT: 'TT', NR: 'NR', TN: 'TN', ZA: 'ZA', BB: 'BB', PO: 'PO', KE: 'KE' };
const KRAJ_GEN = { BA: 'Bratislavského', TT: 'Trnavského', NR: 'Nitrianskeho', TN: 'Trenčianskeho', ZA: 'Žilinského', BB: 'Banskobystrického', PO: 'Prešovského', KE: 'Košického' };
function winterSeasonEnd() { const d = date(S.t), y = d.getUTCMonth() >= 9 ? d.getUTCFullYear() + 1 : d.getUTCFullYear(); return Math.round((Date.UTC(y, 3, 1) - START) / 60000); }
function genWinterOffer() {
  const used = (S.winter || []).filter(w => w.status === 'active').map(w => w.kraj).concat((S.market.winter || []).map(w => w.kraj));
  const k = pick(KRAJE.filter(x => !used.includes(x))); if (!k) return;
  const n = rint(1, 3), mount = MOUNT[k];
  S.market.winter.push({ id: nid(), kraj: k, city: KRAJ_CAP[k], client: `Správa ciest ${KRAJ_GEN[k]} kraja`, n, standby: round(1500 + 700 * mount, 50), rate: round(66 + 14 * mount + rnd() * 8, 1), until: winterSeasonEnd(), exp: S.t + rint(3, 8) * 1440 });
}
function installWinter(vid) {
  const v = V(vid); if (!v) return '';
  const price = D.WINTER_KIT[v.cat];
  if (!price) return 'Sypač a radlicu možno namontovať len na nákladné vozidlo 12 t alebo sklápač 8x4.';
  if (v.winter) return 'Vozidlo už má zimnú výbavu.';
  if (v.status !== 'idle' || !v.city) return 'Vozidlo musí byť voľné v meste.';
  post('nakup', `Sypač a snehová radlica – ${v.plate}`, -price);
  logCost(v, 'servis', 'montáž sypača a snehovej radlice', price);
  v.winter = true; v.status = 'service'; v.svcKind = 'winter'; v.until = S.t + 480;
  return '';
}
function acceptWinter(id) {
  if (!unlocked('zimna')) return lockMsg('zimna');
  const o = (S.market.winter || []).find(x => x.id === id); if (!o) return 'Ponuka už nie je aktuálna.';
  if (S.vehicles.filter(v => v.winter).length < o.n) return `Potrebujete ${o.n} ${o.n === 1 ? 'vozidlo' : 'vozidlá'} so sypačom a radlicou (Vozový park → vozidlo → Zimná výbava).`;
  S.market.winter = S.market.winter.filter(x => x !== o);
  S.winter.push(Object.assign(o, { status: 'active', start: S.t, vids: [], calls: 0, missed: 0, hours: 0 }));
  emit('ok', `Podpísaná zmluva o zimnej údržbe s ${o.client}: ${o.n} ${o.n === 1 ? 'vozidlo' : 'vozidlá'} v pohotovosti do ${fmtDate(o.until)}. Priraďte vozidlá.`);
  return '';
}
function assignWinter(id, idx, vid) {
  const w = (S.winter || []).find(x => x.id === id); if (!w) return '';
  vid = +vid || null;
  if (vid) { const v = V(vid); if(v?.plantId!=null)return 'Vozidlo patrí výrobnému závodu.';if(roadRentalBound(v))return 'Zimná pohotovosť vyžaduje vlastnú techniku.';if (!v || !v.winter) return 'Vozidlo nemá zimnú výbavu.'; if(v.siteId||v.proj||pendOf(vid)||pavingOwner(vid))return 'Vozidlo je pridelené na stavbu.'; if(logisticsVehicle(v)||mkdVehicle(v))return 'Vozidlo má zmluvný kontrakt.'; if(calList().some(x=>calLive(x)&&x.keys.includes('v:'+vid)))return 'Vozidlo má rezerváciu v kalendári.'; if (S.winter.some(x => x.status === 'active' && x.vids.includes(vid) && (x !== w || x.vids.indexOf(vid) !== idx))) return 'Vozidlo je už priradené k inej pohotovosti.'; }
  w.vids[idx] = vid; return '';
}
function winterCall(w) {
  w.calls++;
  let ok = 0;
  for (let i = 0; i < w.n; i++) {
    const v = V(w.vids[i]);
    const p = v && (v.drv && P(v.drv) && !P(v.drv).busy && !P(v.drv).absent ? P(v.drv) : S.staff.find(x => !x.busy && !x.absent && !driverFit(x, v)));
    if (v && !vehicleIssue(v) && CITY[v.city].kraj === w.kraj && p && !driverFit(p, v)) {
      const h = rint(4, 7);
      if(calendarGuard(calVehicleKeys(v.id,p.id),S.t+h*60)){const pen=380;post('pokuty','Nevýjazd zimnej údržby – konflikt kalendára '+w.client,-pen);w.missed++;continue;}
      startJob({ kind: 'winter', vid: v.id, did: p.id, winterId: w.id, hours: h, origin: v.city, steps: [makeWait(h * 60, 'Zimná údržba – posyp a pluhovanie', 'winterDone')] });
      ok++;
    } else {
      const pen = 380;
      post('pokuty', `Zmluvná pokuta – nevýjazd na zimnú údržbu, ${w.client}`, -pen);
      w.missed++; S.rep = Math.max(0, S.rep - 1.5);
    }
  }
  emit(ok === w.n ? 'info' : 'bad', `${w.client}: výjazd na zimnú údržbu (${WEATHER[S.weather[w.kraj]].n.toLowerCase()}). Vyrazilo ${ok} z ${w.n} vozidiel${ok < w.n ? ', za chýbajúce pokuta 380 €' : ''}.`);
}
function winterDone(job) {
  const w = (S.winter || []).find(x => x.id === job.winterId), v = V(job.vid);
  const km = job.hours * 24;
  v.odo += km; advanceTyres(v,km,true); S.stats.km += km;
  const fuel = fuelPerKm(v, true) * km * 1.25;
  v.fuel = Math.max(D.OPS[v.cat].tank * 0.15, v.fuel - fuel); cost('palivo', fuel * S.diesel); logCost(v, 'palivo', 'zimná údržba – posyp a pluhovanie', fuel * S.diesel, { l: Math.round(fuel) });
  const pay = round(job.hours * (w ? w.rate : 90), 1);
  post('trzby-zimna', `Zimná údržba ${w ? w.client : ''} – ${v.plate}, ${job.hours} h`, pay);
  perfAdd('v', v.id, 0, pay); perfAdd('v', v.id, 3, 1); perfAdd('p', job.did, 0, pay); perfAdd('p', job.did, 3, job.hours); perfAdd('k', 'zimna', 0, pay); perfAdd('k', 'zimna', 1, 1);
  if (w) w.hours += job.hours;
  S.stats.winterH = (S.stats.winterH || 0) + job.hours;
}
function tickWinter() {
  S.market.winter = (S.market.winter || []).filter(x => x.exp > S.t);
  const mo = date(S.t).getUTCMonth();
  if (S.t % 1440 === 480 && [9, 10, 11, 0].includes(mo) && S.market.winter.length < 3 && rnd() < 0.5) genWinterOffer();
  for (const w of S.winter || []) if (w.status === 'active' && S.t >= w.until) { w.status = 'done'; S.rep = Math.min(100, S.rep + (w.missed ? 0 : 3)); emit('ok', `Zimná sezóna s ${w.client} skončila: ${w.calls} výjazdov, ${Math.round(w.hours)} h, ${w.missed} nevýjazdov.`); }
}
function winterWeatherCheck(prevW) {
  for (const w of S.winter || []) {
    if (w.status !== 'active') continue;
    const now = S.weather[w.kraj];
    if (['sneh', 'polado'].includes(now) && !(['sneh', 'polado'].includes(prevW[w.kraj]) && rnd() < 0.45)) winterCall(w);
  }
}
function monthlyWinter() {
  for (const w of S.winter || []) if (w.status === 'active') {
    const assigned = w.vids.filter(Boolean).length;
    if (assigned) { post('trzby-zimna', `Pohotovosť zimnej údržby – ${w.client}, ${assigned} ${assigned === 1 ? 'vozidlo' : 'vozidlá'}`, w.standby * assigned); w.vids.filter(Boolean).forEach(id => perfAdd('v', id, 0, w.standby)); perfAdd('k', 'zimna', 0, w.standby * assigned); }
  }
}

/* ---------- počasie, doprava, nehody ---------- */
const WEATHER = { jasno: { n: 'Jasno', spd: 1, risk: 1 }, oblacno: { n: 'Zamračené', spd: 1, risk: 1 }, dazd: { n: 'Dážď', spd: 0.92, risk: 1.6 }, hmla: { n: 'Hmla', spd: 0.85, risk: 1.8 }, sneh: { n: 'Sneženie', spd: 0.72, risk: 3 }, polado: { n: 'Poľadovica', spd: 0.65, risk: 4 }, burka: { n: 'Búrka', spd: 0.88, risk: 2 } };
const KRAJE = ['BA', 'TT', 'NR', 'TN', 'ZA', 'BB', 'PO', 'KE'];
const MOUNT = { ZA: 1.5, BB: 1.3, PO: 1.4, KE: 1.1, TN: 1.1, NR: 0.7, TT: 0.6, BA: 0.6 };
const EU_WEATHER = Object.keys(D.COUNTRIES).filter(k=>k!=='SK');
const SNOW_FACTOR = {...MOUNT, CZ:1.15, PL:1.1, AT:1.4, FI:1.6, SE:1.5, EE:1.4, LV:1.3, LT:1.2,
  DE:.85, HU:.75, NL:.45, BE:.45, FR:.5, IE:.25, HR:.5, IT:.3, ES:.15, PT:.05, GR:.1, CY:0, MT:0};
function rollWeather(missingOnly=false) {
  const mo = date(S.t).getUTCMonth(), winter = [11, 0, 1].includes(mo), shoulder = [10, 2].includes(mo), summer = [5, 6, 7].includes(mo);
  S.weather = S.weather || {};
  // Samostatná postupnosť pre zahraničie zachová generovanie trhu aj pri migrácii.
  let seed=Math.imul(Math.floor(S.t/720)+1,2654435761)>>>0;
  for (const k of [...KRAJE,...EU_WEATHER]) {
    const domestic=KRAJE.includes(k);
    if(!domestic)seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    if(missingOnly && WEATHER[S.weather[k]])continue;
    const m = SNOW_FACTOR[k] ?? 1; const r = domestic ? rnd() : seed/4294967296;
    let w = 'jasno';
    if (winter) w = r < 0.22 * m ? 'sneh' : r < 0.22 * m + 0.06 * m ? 'polado' : r < 0.45 ? 'hmla' : r < 0.6 ? 'oblacno' : 'jasno';
    else if (shoulder) w = r < 0.08 * m ? 'sneh' : r < 0.25 ? 'dazd' : r < 0.38 ? 'hmla' : r < 0.6 ? 'oblacno' : 'jasno';
    else if (summer) w = r < 0.1 ? 'burka' : r < 0.22 ? 'dazd' : r < 0.4 ? 'oblacno' : 'jasno';
    else w = r < 0.28 ? 'dazd' : r < 0.36 ? 'hmla' : r < 0.6 ? 'oblacno' : 'jasno';
    S.weather[k] = w;
  }
}
const ROADS_BY_KRAJ = { BA: ['D1', 'D2', 'D4', 'I/61'], TT: ['D1', 'R1', 'I/51'], NR: ['R1', 'I/64', 'I/75'], TN: ['D1', 'I/61', 'I/50'], ZA: ['D1', 'D3', 'I/18', 'I/59'], BB: ['R1', 'R2', 'I/66'], PO: ['D1', 'I/18', 'I/68'], KE: ['D1', 'R4', 'I/16', 'I/19'] };
function genTrafficEvent() {
  const k = pick(KRAJE), road = pick(ROADS_BY_KRAJ[k]), cc = pick(G.cities.filter(c => c[4] === k)), city = cc[1];
  const t = pick([['nehoda', 'Nehoda', 0.55, [60, 240]], ['uzavierka', 'Uzávierka – oprava vozovky', 0.7, [360, 2880]], ['kolona', 'Kolóna', 0.75, [60, 180]], ['kontrola', 'Kontrola nákladných vozidiel', 0.85, [120, 360]]]);
  S.traffic = S.traffic || [];
  S.traffic.push({ id: nid(), kraj: k, city: cc[0], type: t[0], txt: `${t[1]} na ${road} pri meste ${city}`, f: t[2], until: S.t + rint(t[3][0], t[3][1]) });
}
function krajOfJob(job) { const s = job.steps[job.si]; const c = s && (s.to || s.from); return c && CITY[c] ? CITY[c].kraj : null; }
function roadFactor(kraj) {
  if (!kraj) return { spd: 1, risk: 1 };
  const w = WEATHER[(S.weather || {})[kraj] || 'jasno'];
  let spd = w.spd; for (const e of S.traffic || []) if (e.kraj === kraj && e.until > S.t) spd *= e.f;
  return { spd, risk: w.risk, w };
}
function accident(job, v, p, r) {
  const dmg = round((D.CATS[v.cat].svcCost * 2 + rnd() * 2500), 10);
  const pl = INS_PLANS[(S.insurance || {}).plan || 'standard'];
  const own = pl.ded >= 1 ? dmg : Math.min(dmg, Math.max(pl.min, round(dmg * pl.ded, 10)));
  if (pl.ded < 1) { S.insurance = S.insurance || { plan: 'standard', claims: [] }; (S.insurance.claims = S.insurance.claims || []).push(S.t); }
  job.cost+=own;ecoData(job).other+=own;S.money -= own; ledgerAdd({ t: S.t, cat: 'servis', txt: `Dopravná nehoda ${v.plate} – ${pl.ded >= 1 ? 'oprava bez havarijného poistenia' : 'spoluúčasť poistenia'} (škoda ${dmg.toLocaleString('sk-SK')} €)`, amt: -own });
  logCost(v, 'servis', `dopravná nehoda – ${pl.ded >= 1 ? 'celá škoda' : 'spoluúčasť'} (škoda ${dmg} €)`, own);
  v.svcAt -= D.CATS[v.cat].svc * 0.25;
  S.rep = Math.max(0, S.rep - 2);
  job.pause = { left: rint(180, 360), label: 'Nehoda – polícia a odťah' };
  emit('bad', `${v.plate}: dopravná nehoda${r.w && r.risk > 1 ? ' (' + r.w.n.toLowerCase() + ')' : ''}. Vodič ${p ? p.n : ''} je v poriadku, ${pl.ded >= 1 ? 'oprava' : 'spoluúčasť'} ${own.toLocaleString('sk-SK')} €.`);
}

/* ---------- dane a výkaz ---------- */
const REV = ['trzby-lety','trzby-vlaky','trzby-autobusy','trzby-mhd','trzby-materialy','trzby-preprava', 'trzby-stavby', 'trzby-projekty', 'najomne', 'trzby-prenajom', 'trzby-zimna'];
const OPEX = ['materialy','palivo', 'myto', 'mzdy', 'servis', 'stk', 'poistenie', 'leasing', 'subdodavky', 'uroky', 'pokuty', 'ostatne', 'prenajom'];
function depreciationMonth() { return [...S.vehicles, ...S.trailers, ...S.machines].reduce((a, x) => a + (x.hire||x.roadRental?0:x.price) / (x.cat === 'machine' ? 72 : 48), 0)+(S.passenger?.fleet||[]).reduce((a,b)=>a+b.price/72,0)+busInfraValue()/120+(S.railway?.locos||[]).reduce((a,x)=>a+(x.rent?0:x.price/180),0)+(S.railway?.wagons||[]).reduce((a,x)=>a+(x.rent?0:x.price/240),0); }
function monthResult(key) {
  const m = (S.monthly || {})[key] || {};
  const rev = REV.reduce((a, c) => a + (m[c] || 0), 0);
  const opex = -OPEX.reduce((a, c) => a + (m[c] || 0), 0);
  const sale = m.predaj || 0;
  return { rev, opex, sale, dep: m._dep || 0, tax: -(m.dane || 0) };
}
function quarterTax() {
  const d = date(S.t), y = d.getUTCFullYear(), q = Math.floor(d.getUTCMonth() / 3); // aktuálny kvartál (začína)
  const pq = (q + 3) % 4, py = q === 0 ? y - 1 : y;
  let base = 0;
  for (let i = 0; i < 3; i++) { const key = py + '-' + String(pq * 3 + i + 1).padStart(2, '0'); const r = monthResult(key); base += r.rev - r.opex - r.dep; }
  S.taxLoss = S.taxLoss || 0;
  base -= S.taxLoss;
  if (base <= 0) { S.taxLoss = -base; emit('info', `Daňové priznanie za ${pq + 1}. štvrťrok: strata, daň 0 €.`); return; }
  S.taxLoss = 0;
  const yrRev = Object.entries(S.monthly || {}).filter(([k]) => k.startsWith(py + '-')).reduce((a, [, m]) => a + REV.reduce((x, c) => x + (m[c] || 0), 0), 0);
  const rate = yrRev <= 100000 ? 0.10 : 0.21;
  const tax = round(base * rate, 1);
  post('dane', `Daň z príjmov právnických osôb za ${pq + 1}. štvrťrok ${py} (${Math.round(rate * 100)} % zo ${Math.round(base).toLocaleString('sk-SK')} €)`, -tax);
  emit('info', `Zaplatená daň z príjmov za ${pq + 1}. štvrťrok: ${tax.toLocaleString('sk-SK')} €.`);
}

/* ---------- sprievodca ---------- */
const GUIDE = [
  ['order', 'Prijmite prvú prepravu', 'Zákazky → Prepravy → Ponuka → Prijať a vypraviť.', 'zakazky', s => s.stats.started > 0 || s.stats.done > 0 || s.jobs.length > 0],
  ['done', 'Doručte náklad a vystavte faktúru', 'Sledujte jazdu na mape. Platba príde po vykládke.', 'mapa', s => s.stats.done > 0],
  ['shop', 'Rozšírte vozový park', 'Kúpte vozidlo u predajcu alebo v bazári, prípadne na leasing.', 'predajcovia', s => s.vehicles.length + s.machines.length > (s.guideStart || 0)],
  ['workshop', 'Skontrolujte dielňu', 'Servis, pneumatiky a STK – v zime treba zimné pneumatiky.', 'dielna', s => (s.costLog || []).some(c => c.k === 'servis' || c.k === 'pneu')],
  ['contract', 'Podpíšte rámcovú zmluvu', 'Pravidelné prepravy za lepšiu cenu: Zákazky → Rámcové zmluvy.', 'zakazky', s => (s.contracts || []).length > 0],
  ['project', 'Začnite stavebný projekt', 'Ponuka klienta, verejná súťaž alebo vlastná stavba.', 'projekty', s => (s.projects || []).length > 0 || (s.tenderResults || []).length > 0],
  ['bank', 'Pozrite si banku', 'Úver pomôže pri väčších investíciách.', 'banka', s => (s.bank && s.bank.loans || []).length > 0 || s.guideBank]
];

/* ---------- zamestnanci: školenia, spokojnosť, PN, dovolenky ---------- */
function marketSalary(p) { if (p.role === 'office') return (OFFICE[p.job] || OFFICE.dispecer).sal + (p.sk - 3) * 60; const top = p.lic.includes('STROJ') && p.role === 'operator' ? 1600 : p.lic.includes('CE') ? 1750 : p.lic.includes('C') ? 1550 : p.lic.includes('C1') ? 1400 : 1250; return top + (p.sk - 3) * 70 + (p.lic.includes('ADR') ? 90 : 0); }
function trainOptions(p) {
  const o = [];
  if (p.role === 'office'||p.rentalMachine) return o;
  if (!hasLic(p, 'C1')) o.push('C1');
  if (!hasLic(p, 'C')) o.push('C');
  if (hasLic(p, 'C') && !p.lic.includes('CE')) o.push('CE');
  if (hasLic(p, 'C1') && !p.lic.includes('ADR')) o.push('ADR');
  if (!p.lic.includes('STROJ')) o.push('STROJ');
  if (p.lic.includes('STROJ') && !p.lic.includes('ZER')) o.push('ZER');
  if (p.sk < 5) o.push('SAFE');
  return o;
}
function train(pid, key) {
  const p = P(pid), c = D.TRAINING[key];
  if (!p || !c) return 'Neplatné školenie.';if(p.tempConstruction)return 'Agentúrny pracovník nemá vlastné školenie.';
  if (p.busy || p.absent) return 'Zamestnanec je práve nasadený alebo neprítomný.';
  if (!trainOptions(p).includes(key)) return 'Toto školenie teraz nemožno absolvovať.';
  const sch = S.company.school, sl = sch ? (sch.lv || 1) : 0, price = Math.round(c.price * (sch ? 1 - (sl >= 2 ? .6 : SCHOOL.disc) : 1)), days = Math.max(1, Math.round(c.days * (sch ? 1 - (sl >= 2 ? .5 : SCHOOL.faster) : 1)));
  const guard=calendarGuard(['p:'+pid],S.t+days*1440);if(guard)return guard;
  if (S.money - price < -bankInfo().overdraft) return 'Na školenie nemáte dosť peňazí.';
  post('ostatne', `Školenie – ${c.n}, ${p.n}${sch ? ' (vlastné stredisko)' : ''}`, -price);
  p.absent = { k: 'skolenie', until: S.t + days * 1440, course: key }; p.busy = 'abs';
  emit('info', `${p.n} nastúpil na školenie: ${c.n} (do ${fmtT(p.absent.until)}).`);
  return '';
}
function raiseSalary(pid, pct) {
  const p = P(pid); if (!p) return '';if(p.tempConstruction)return 'Agentúrny pracovník má dohodnutú sadzbu.';if(p.rentalMachine)return 'Externý strojník má odmenu v cene nájmu.';
  const add = round(p.sal * pct, 10);
  p.sal += add; p.mor = Math.min(100, (p.mor || 70) + pct * 160);
  emit('ok', `${p.n}: mzda zvýšená o ${add} € na ${p.sal} € mesačne.`);
  return '';
}
function tickStaff() {
  expireConstructionTemps();
  for (const p of S.staff) if (p.absent && S.t >= p.absent.until) {
    const a = p.absent; p.absent = null; p.busy = null;
    if(p.plantId!=null)p.busy='plant:'+p.plantId;
    const assigned = (S.projects || []).find(pr => pr.status === 'active' && pr.phases.some(ph => projectMachines(ph).some(u => u.op === p.id) || ph.res?.drivers?.includes(p.id) || constructionCrew(ph.crewId)?.members.includes(p.id)));
    if (assigned) p.busy = 'proj:' + assigned.id;
    if (a.k === 'skolenie') {
      if (a.course === 'SAFE') { p.sk = Math.min(5, p.sk + 1); emit('ok', `${p.n} absolvoval kurz bezpečnej jazdy – hodnotenie ${p.sk}/5.`); }
      else { if (!p.lic.includes(a.course)) p.lic.push(a.course); if (a.course === 'C' && !p.lic.includes('C1')) p.lic.push('C1'); p.lic.sort((x, y) => ['B', 'C1', 'C', 'CE', 'ADR', 'STROJ'].indexOf(x) - ['B', 'C1', 'C', 'CE', 'ADR', 'STROJ'].indexOf(y)); emit('ok', `${p.n} získal: ${D.TRAINING[a.course].n}.`); }
      p.mor = Math.min(100, (p.mor || 70) + 5);
    } else emit('info', `${p.n} sa vrátil ${a.k === 'pn' ? 'z PN' : 'z dovolenky'}.`);
  }
}
function dailyStaff() {
  const monday = weekday(S.t) === 1;
  for (const p of S.staff.slice()) {
    if(p.rentalMachine||p.tempConstruction)continue;
    if (p.mor == null) { p.mor = 70; p.vac = 25; p.wd = 0; }
    const ratio = p.sal / marketSalary(p);
    let target = 68 + (p.boost || 0) + campusMorale() + (officeN('personalista') ? 2 : 0) + trF(p, 'mor') + (favOf(p) && S.vehicles.some(v => v.id === favOf(p) && v.drv === p.id) ? 4 : 0) + (ratio - 1) * 220 - Math.max(0, (p.wd || 0) / 60 - 45) * 1.5 + (p.absent && p.absent.k === 'dovolenka' ? 10 : 0);
    target = Math.max(5, Math.min(100, target));
    p.mor += (target - p.mor) * 0.12;
    if (monday) p.wd = 0;
    if (!p.busy && !p.absent) {
      if (rnd() < 0.0035 * trF(p, 'pn')) { const d = rint(2, 8); p.absent = { k: 'pn', until: S.t + d * 1440 }; p.busy = 'abs'; emit('warn', `${p.n} je na PN (${d} dní).`); continue; }
      if (p.vac >= 5 && rnd() < 0.012) { p.vac -= 5; p.absent = { k: 'dovolenka', until: S.t + 5 * 1440 }; p.busy = 'abs'; emit('info', `${p.n} čerpá 5 dní dovolenky.`); continue; }
      if (p.mor < 25 && rnd() < 0.08) {
        S.vehicles.forEach(v => { if (v.drv === p.id) v.drv = null; }); S.machines.forEach(m => { if (m.op === p.id) m.op = null; });
        S.staff = S.staff.filter(x => x !== p);
        emit('bad', `${p.n} dal výpoveď – bol nespokojný (mzda alebo nadčasy). Sledujte spokojnosť v module Zamestnanci.`);
      }
    }
  }
  if (date(S.t).getUTCMonth() === 0 && date(S.t).getUTCDate() === 1) S.staff.forEach(p => { p.vac = 25; });
}
/* ADR výbava vozidla */
function installAdr(vid) {
  const v = V(vid); if (!v) return '';
  const price = D.ADR_KIT[v.cat];
  if (!price) return 'Tento druh vozidla ADR výbavu nemá.';
  if (v.adr) return 'Vozidlo už má ADR výbavu.';
  if (v.status !== 'idle' || !v.city) return 'Vozidlo musí byť voľné v meste.';
  post('servis', `ADR výbava a schválenie – ${v.plate}`, -price);
  logCost(v, 'servis', 'montáž ADR výbavy a schválenie', price);
  v.status = 'service'; v.svcKind = 'adr'; v.until = S.t + 240;
  return '';
}

/* ---------- zmluvná flotila a logistické okruhy (0.39) ---------- */
const LOG_SHIFT = {one:[[360,840]],two:[[360,840],[840,1320]],three:[[0,480],[480,960],[960,1440]]};
const LOG_SHIFT_N = {one:'1 × 8 h',two:'2 × 8 h',three:'3 × 8 h / 24 h'};
const LOG_BILL_N = {hourly:'Hodinová sadzba',km:'Za km + manipulácie',cycle:'Za okruh'};
const logDay = t => Math.floor((t+360)/1440);
const logShift = (c,t=S.t) => c.days.includes(weekday(t))?(LOG_SHIFT[c.shift]||[]).findIndex(([a,b])=>minOfDay(t)>=a&&minOfDay(t)<b):-1;
const logLocked = c => c?.dedicated&&['active','closing'].includes(c.status);
function logisticsVehicle(v){if(!v)return null;return (S.contracts||[]).find(c=>logLocked(c)&&c.slots.some(s=>s.vid===v.id||s.replacement?.vid===v.id))||null;}
// Náhradná technika je dočasne viazaná na pôvodnú kapacitu, nie ďalšiu linku.
function contractPrimary(a){
  const v=a?.cat==='trailer'?V(a.on):a,c=logisticsVehicle(v),slot=c?.slots.find(s=>s.vid===v?.id);
  return slot?{c,slot}:null;
}
function contractReserveAllowed(a){return !!contractPrimary(a)||!!mkdVehicle(a?.cat==='trailer'?V(a.on):a);}
function logRepairing(v){
  return [v,T(v?.trl)].some(a=>a&&(['service','field-service'].includes(a.status)||a.networkVisit||a.fieldUntil>S.t));
}
function logVehicleWorking(v){return v&&(v.status==='job'||S.jobs.some(j=>j.vid===v.id));}
function logReserveRequest(c,slot,reason,planId=null){
  const original=V(slot.vid);
  if(!slot.replacement){
    slot.replacement={vid:null,active:true,requested:S.t,retryAt:S.t,reason,planId};
    emit('warn','Dispečer '+c.client+' žiada náhradné vozidlo za '+original.plate+' – '+reason+'.');
  }
  const r=slot.replacement;r.active=true;
  if(planId!=null)r.planId=planId;
  const current=V(r.vid);
  if(r.vid&&(!current||(!logVehicleWorking(current)&&(vehicleIssue(current)||calList().some(x=>calLive(x)&&calIntersect(calVehicleKeys(current.id),x.keys)))))){
    r.vid=null;r.retryAt=S.t;
  }
  if(!r.vid&&S.t>=r.retryAt){
    r.retryAt=S.t+10;
    const candidate=S.vehicles.filter(v=>!logisticsFit(c,v)&&!calList().some(x=>calLive(x)&&calIntersect(calVehicleKeys(v.id),x.keys)))
      .sort((a,b)=>km(a.city,c.from)-km(b.city,c.from)||a.id-b.id)[0];
    if(candidate){r.vid=candidate.id;emit('info','Dispečer rezervoval '+candidate.plate+' ako náhradu za '+original.plate+' ('+c.client+').');}
  }
  return r;
}
function logReserveSync(c,slot){
  const original=V(slot.vid);if(!original)return;
  const r=slot.replacement;
  const plan=r?.planId!=null&&calList().find(x=>x.id===r.planId&&calPending(x));
  const needed=!S.jobs.some(j=>j.vid===original.id&&j.order?.contractId===c.id)&&(logRepairing(original)||!!plan||S.jobs.some(j=>j.vid===original.id&&j.maintenance));
  if(needed&&(r||logShift(c)>=0))logReserveRequest(c,slot,logRepairing(original)?'servis alebo oprava':'plánovaný servis',plan?plan.id:null);
  else if(r&&!logVehicleWorking(V(r.vid))){
    if(r.vid)emit('info','Dispečer uvoľnil náhradné vozidlo '+(V(r.vid)?.plate||'')+'; kapacitu '+c.client+' preberá '+original.plate+'.');
    delete slot.replacement;
  }
}
function logServiceCoverage(a,x){
  const ctx=contractPrimary(a);
  if(!ctx||ctx.c.status!=='active'||S.t<ctx.c.start)return false;
  const {c,slot}=ctx,original=V(slot.vid);
  if(logVehicleWorking(original))return false;
  return logisticsDo(c,()=>{
    const r=logReserveRequest(c,slot,'plánovaný servis',x.id),v=V(r.vid);
    return !!(v&&(S.jobs.some(j=>j.vid===v.id&&j.order?.contractId===c.id&&j.steps[j.si]&&!j.steps[j.si].approach)||v.city===c.from&&!vehicleIssue(v)));
  });
}
function logisticsDriver(p){if(!p)return null;return (S.contracts||[]).find(c=>logLocked(c)&&c.slots.some(s=>s.drivers.includes(p.id)))||null;}
let logisticsAccess=null;
function logisticsDo(c,fn){const old=logisticsAccess;logisticsAccess=c.id;try{return fn();}finally{logisticsAccess=old;}}
const logisticsNode=(h,k)=>'lg-'+h.id+'-'+k;
function logisticsSpecs(){
  const rows=[];
  for(const h of D.LOGISTICS_HUBS){
    const add=(type,cls,eq,w,shiftPref=null)=>rows.push({key:h.id+'-'+type+'-'+cls+'-'+eq+(shiftPref?'-'+shiftPref:''),hub:h.id,type,cls,eq,w,shiftPref});
    if(h.kind==='auto'){for(const shift of ['one','two','three'])add('plant','c12','curtain',4,shift);add('shuttle','tractor','curtain',18);}
    else if(h.kind==='retail'){add('retail','c12','dry',4);add('retail','tractor','reefer',16);add('depot','tractor','dry',18);}
    else if(h.kind==='bulk')add('bulk','tipper','tipper',18);
    else if(h.kind==='parcel'){add('parcel','van','express',.8);add('parcel','c75','dry',2.4);}
    else{add('shuttle','tractor','curtain',17);add('shuttle','c12','curtain',4);}
  }
  return rows;
}
function makeLogisticsOffer(spec,big=false){
  const h=D.LOGISTICS_HUBS.find(x=>x.id===spec.hub),type=D.LOGISTICS_TYPES[spec.type],hub=logisticsNode(h,'hub');
  let visits=[];
  if(spec.type==='plant')visits=[logisticsNode(h,'works')];
  else if(spec.type==='retail'||spec.type==='parcel'){
    const cities=h.near.filter(id=>CITY[id]).sort((a,b)=>km(h.city,a)-km(h.city,b));
    visits=cities.slice(0,spec.cls==='tractor'?2:3).map(id=>logisticsNode(h,id));
  }else{
    const cities=h.near.filter(id=>CITY[id]).sort((a,b)=>km(h.city,a)-km(h.city,b));
    visits=[logisticsNode(h,cities[rint(0,Math.min(1,cities.length-1))])];
  }
  if(!visits.length||visits.some(x=>!CITY[x]))return null;
  const [cap,handling]=[spec.w,type.handling];
  const commodity=h.kind==='auto'?(spec.type==='plant'?'Montážne komponenty, palety a vratné stojany':'Automobilové diely a vratné prepravky'):h.kind==='retail'?(spec.eq==='reefer'?'Chladené potraviny a vratné prepravky':'Paletovaný tovar, potraviny a vratné palety'):h.kind==='parcel'?'Zásielky a vratné transportné boxy':h.id==='agro'?'Obilie a poľnohospodárske komodity':h.id==='recycle'?'Recyklát a triedený stavebný materiál':h.kind==='bulk'?'Kamenivo a stavebné materiály':'Priemyselné komponenty a vratné obaly';
  const stops=[{node:hub,drop:0,pick:cap,minutes:handling,ops:1,label:'Nakládka – '+cn(hub)}];
  let remaining=cap,added=0;
  visits.forEach((node,i)=>{
    const drop=i===visits.length-1?remaining:Math.round(cap/visits.length*100)/100;
    const back=type.returnLoad?Math.round(drop*.16*100)/100:0;
    remaining=Math.max(0,remaining-drop);added+=back;
    stops.push({node,drop,pick:back,minutes:handling,ops:back?2:1,label:cn(node)+(back?' – vykládka + vratné obaly':' – vykládka')});
  });
  stops.push({node:hub,drop:Math.round(added*100)/100,pick:0,minutes:added?handling:5,ops:added?1:0,label:added?'Vykládka vratných obalov – '+cn(hub):'Návrat – '+cn(hub)});
  let w=0,distance=0;const legs=[];
  for(let i=0;i<stops.length;i++){
    const stop=stops[i];w=Math.round((w-stop.drop+stop.pick)*100)/100;
    if(i+1<stops.length){const to=stops[i+1].node,d=km(stop.node,to);legs.push({from:stop.node,to,km:d,w,loaded:w>0});distance+=d;}
  }
  const time=distance/D.CATS[spec.cls].spd*60+stops.reduce((s,x)=>s+x.minutes,0);
  // Drahšie alebo dlhšie relácie sa nepodpisujú, ak sa okruh nezmestí do jednej zmeny.
  if(time*1.25+20>470)return null;
  const months=big?pick([6,12,24]):pick([1,3,6,12,24]),shift=spec.shiftPref||(big&&rnd()<.3?'two':'one');
  const days=(spec.type==='retail'||spec.type==='parcel')?[1,2,3,4,5,6]:shift==='three'?[0,1,2,3,4,5,6]:[1,2,3,4,5];
  const lanes=big?rint(2,3):spec.type==='depot'&&rnd()<.5?2:1;
  const hourly=({van:27,c75:38,c12:49,tractor:61,tipper:58})[spec.cls];
  const kmRate=({van:1.04,c75:1.28,c12:1.48,tractor:1.54,tipper:1.78})[spec.cls];
  const opRate=({van:10,c75:18,c12:23,tractor:34,tipper:17})[spec.cls];
  const ops=stops.reduce((s,x)=>s+x.ops,0);
  const cycleRate=round(distance*kmRate+ops*opRate,5);
  const pay=type.billing==='hourly'?round(hourly*time/60,1):type.billing==='km'?round(distance*kmRate+ops*opRate,1):cycleRate;
  const shifts=LOG_SHIFT[shift].length;
  const minDaily=round(Math.min(hourly*5.5,Math.max(pay,hourly*4))*shifts,5);
  return {...spec,id:nid(),dedicated:true,commodity,client:h.name,hubName:cn(hub),title:type.n,billing:type.billing,from:hub,to:hub,km:Math.round(distance*10)/10,stops,legs,time:Math.ceil(time),shifts,shift,days,lanes,months,weeks:Math.ceil(months*30/7),hourly,kmRate,opRate,cycleRate,minDaily,pay,base:minDaily,terms:30,payer:'A',exp:S.t+rint(3,8)*1440,deadline:S.t+rint(3,6)*1440,minRep:big?70:0,big};
}
function generateLogistics(big=false,spec=null){
  const market=big?S.market.rfq:S.market.contracts;
  const used=new Set([...market,...(S.contracts||[]).filter(logLocked)].filter(x=>x.dedicated).map(x=>x.key));
  let choices=logisticsSpecs().filter(x=>!used.has(x.key));
  if(big)choices=choices.filter(x=>['plant','shuttle','retail','depot'].includes(x.type));
  if(spec)choices=choices.filter(x=>x.key===spec.key);
  while(choices.length){
    const x=pick(choices);choices=choices.filter(y=>y!==x);
    const o=makeLogisticsOffer(x,big);if(o){market.push(o);return o;}
  }
  return null;
}
function fillLogistics(){
  const specs=logisticsSpecs(),base=S.market.contracts;
  for(const type of Object.keys(D.LOGISTICS_TYPES)){
    if(base.some(c=>c.dedicated&&c.type===type))continue;
    for(const spec of specs.filter(x=>x.type===type)){if(generateLogistics(false,spec))break;}
  }
  for(const h of D.LOGISTICS_HUBS)if(!base.some(c=>c.dedicated&&c.hub===h.id)){for(const spec of specs.filter(x=>x.hub===h.id)){if(generateLogistics(false,spec))break;}}
  for(const shift of ['one','two','three'])if(!base.some(c=>c.dedicated&&c.shift===shift)){for(const spec of specs.filter(x=>x.shiftPref===shift)){if(generateLogistics(false,spec))break;}}
  for(let i=0;i<40&&base.filter(x=>x.dedicated).length<32;i++)if(!generateLogistics())break;
  for(let i=0;i<10&&S.market.rfq.filter(x=>x.dedicated).length<5;i++)if(!generateLogistics(true))break;
}
function installLogistics(){
  if(S.market.logisticsPack>=1)return;
  // Rozpracované zmluvy a už odoslané tendrové ponuky zostávajú v pôvodnom režime.
  S.market.contracts=(S.market.contracts||[]).filter(x=>x.dedicated);
  S.market.rfq=(S.market.rfq||[]).filter(x=>x.dedicated||x.myBid);
  fillLogistics();S.market.logisticsPack=1;
}
function logisticsFit(c,v,slot=null){
  if(v?.plantId!=null)return 'Vozidlo patrí výrobnému závodu.';
  if(roadRentalBound(v))return 'Zmluvná flotila vyžaduje vlastnú techniku.';
  if(!v)return 'Vyberte vozidlo.';
  if(serviceFleet(v))return 'Vozidlo je vyhradené servisnej službe.';
  if(v.cat!==c.cls)return 'Vyžaduje sa '+D.CATS[c.cls].s+'.';
  const dc=logisticsVehicle(v);
  if(dc&&(dc.id!==c.id||!slot||slot.vid!==v.id))return 'Vozidlo je vyhradené inému kontraktu.';
  if((S.contracts||[]).some(x=>!x.dedicated&&['active','closing'].includes(x.status)&&(x.vid===v.id||x.serviceReplacement?.vid===v.id))||winterBound(v))return 'Vozidlo je viazané inou zmluvou.';
  const e=calCompatible(v,c);if(e)return e;
  if(slot?.vid===v.id){if(v.status==='job'||v.status==='site'||v.status==='delivery')return 'Najprv dokončite aktuálne nasadenie.';}
  else{const issue=vehicleIssue(v);if(issue)return issue;}
  if(pendOf(v.id))return 'Vozidlo má čakajúce pridelenie.';
  if(calList().some(x=>calLive(x)&&!['service','block'].includes(x.kind)&&calIntersect(calVehicleKeys(v.id),x.keys)))return 'Vozidlo má rezervovanú inú prácu.';
  return '';
}
function logisticsDriverFit(c,v,p,slot=null){
  if(p?.plantId!=null)return 'Vodič patrí výrobnému závodu.';
  if(!v||!p)return 'Vyberte vodiča.';
  if(!['driver','operator'].includes(p.role)||!hasLic(p,D.CATS[v.cat].lic))return 'Vodič nemá príslušné oprávnenie.';
  if(p.busy||p.absent)return 'Vodič nie je dostupný.';
  const dc=logisticsDriver(p);
  if(dc&&(dc.id!==c.id||!slot?.drivers.includes(p.id)))return 'Vodič je vyhradený inému kontraktu.';
  if(S.vehicles.some(x=>x.id!==v.id&&x.drv===p.id&&!(slot?.vid===x.id&&slot.drivers.includes(p.id))))return 'Vodič patrí k inému vozidlu.';
  if((S.contracts||[]).some(x=>!x.dedicated&&['active','closing'].includes(x.status)&&(ctDrv(x)===p.id||x.serviceReplacement?.did===p.id)))return 'Vodič je viazaný pôvodnou rámcovou zmluvou.';
  if(calList().some(x=>calLive(x)&&!['service','block'].includes(x.kind)&&x.keys.includes('p:'+p.id)))return 'Vodič má rezervovanú inú prácu.';
  return '';
}
// Ponuka využíva existujúci katalóg, predajcov, akontáciu a splátky.
const LOG_HIRE_SAL={B:1250,C1:1400,C:1550,CE:1750};
function logisticsHireQuote(c){const lic=D.CATS[c.cls]?.lic;return {lic,salary:LOG_HIRE_SAL[lic]||0,fee:adFee()*2};}
function logisticsLeaseOptions(c){
  const quotes=[];
  for(const m of D.MODELS){
    if(m.used||m.cat!==c.cls||m.ev||m.lng)continue;
    for(const body of m.bodies?Object.keys(m.bodies):[null]){
      if(m.cat!=='tractor'){
        const eq=m.cat==='tipper'?(m.eq||['tipper']):m.cat==='van'?[...(D.BODIES[body]?.eq||[]),'express']:D.BODIES[body]?.eq||[];
        if(!eq.includes(c.eq)||m.pay<c.w)continue;
      }
      const q=D.DEALERS.filter(d=>dealerModels(d.id).includes(m)).map(d=>dealerQuote(d.id,m.id,body)).filter(x=>!x.error).sort((a,b)=>a.price-b.price||a.minutes-b.minutes)[0];
      if(!q)continue;
      const items=[{...q,model:m.id,label:m.brand+' '+m.model+(body?' / '+D.BODIES[body].n:'')}];
      if(m.cat==='tractor'){
        const trailer=D.MODELS.filter(t=>t.cat==='trailer'&&!t.drawbar&&!t.used&&t.eq.includes(c.eq)&&t.pay>=c.w).flatMap(t=>D.DEALERS.filter(d=>dealerModels(d.id).includes(t)).map(d=>({...dealerQuote(d.id,t.id),model:t.id,label:t.brand+' '+t.model}))).filter(x=>!x.error).sort((a,b)=>a.price-b.price||a.minutes-b.minutes)[0];
        if(!trailer)continue;items.push(trailer);
      }
      const down=items.reduce((n,x)=>n+round(x.price*.2,1),0),monthly=money2(items.reduce((n,x)=>n+round(x.price*.8*1.065/48,.01),0));
      quotes.push({key:m.id+'|'+(body||'-'),label:items.map(x=>x.label).join(' + '),items,down,monthly,minutes:Math.max(...items.map(x=>x.minutes)),price:items.reduce((n,x)=>n+x.price,0)});
    }
  }
  return quotes.sort((a,b)=>a.down-b.down||a.minutes-b.minutes||a.key.localeCompare(b.key));
}
function logisticsPlan(c,allocation,replacement=null){
  const fail=error=>({error});
  if(!Array.isArray(allocation)||allocation.length!==(replacement?1:c.lanes))return fail('Priraďte všetky požadované vozidlá.');
  const vs=new Set(),ds=new Set(),rows=[],hq=logisticsHireQuote(c);let options=null,down=0,monthly=0,fees=0,salary=0,minutes=0,nHire=0;
  for(const a of allocation){
    if(!a||typeof a!=='object')return fail('Neplatná kapacita.');
    let v,q=null;
    if(a.lease){
      if(a.vid)return fail('Vyberte buď existujúce vozidlo, alebo leasing.');
      options=options||logisticsLeaseOptions(c);q=options.find(x=>x.key===a.lease);
      if(!q)return fail('Leasingová ponuka nie je kompatibilná.');
      v={id:null,cat:c.cls};down+=q.down;monthly+=q.monthly;minutes=Math.max(minutes,q.minutes);
    }else{
      v=V(Number(a.vid));const f=logisticsFit(c,v,replacement);if(f)return fail(f);
      if(vs.has(v.id))return fail('Každá kapacita musí mať samostatné vozidlo.');vs.add(v.id);
    }
    if(!Array.isArray(a.drivers)||a.drivers.length!==c.shifts)return fail('Priraďte samostatného vodiča pre každú zmenu.');
    const drivers=[];
    for(const id of a.drivers){
      if(id==='hire'){
        if(!hq.salary)return fail('Pre túto kategóriu nie je dostupný agentúrny nábor.');
        nHire++;fees+=hq.fee;salary+=hq.salary;drivers.push('hire');continue;
      }
      const p=P(Number(id)),r=logisticsDriverFit(c,v,p,replacement);if(r)return fail(r);
      if(ds.has(p.id))return fail('Každá zmena potrebuje vlastného vodiča.');ds.add(p.id);drivers.push(p.id);
    }
    rows.push({vid:q?null:v.id,lease:q,drivers});
  }
  const upfront=money2(down+fees),available=money2(S.money);
  return {rows,down:money2(down),monthly:money2(monthly),fees,salary,nHire,minutes,upfront,available,error:upfront>0&&S.money<upfront?'Nedostatok hotovosti: na akontácie a nábor potrebujete '+upfront+' €.':''};
}
// Nič sa neobjedná, kým celý plán, cena a hotovosť neprešli kontrolou. Rezervácia nastáva v tom istom hernom kroku.
function procureLogistics(c,plan){
  const hq=logisticsHireQuote(c),out=[],assets=[],hires=[];
  for(const row of plan.rows){
    let vid=row.vid;
    if(row.lease){
      let v=null,t=null;
      for(const q of row.lease.items){
        const m=D.MI[q.model];buy(q.model,q.body,'lease',q.dealer);
        const a=m.cat==='trailer'?S.trailers.at(-1):S.vehicles.at(-1);assets.push(a.id);a.contractOrigin=c.id;
        if(m.cat==='trailer')t=a;else v=a;
      }
      if(t){v.trl=t.id;t.on=v.id;}
      vid=v.id;
    }
    const drivers=row.drivers.map(id=>{
      if(id!=='hire')return id;
      const pos=HIRE_POS[hq.lic.toLowerCase()];const p=genPerson('driver',pos[1].slice());p.sal=hq.salary;p.contractOrigin=c.id;
      post('ostatne','Agentúrny nábor – '+c.client+' / '+p.n,-hq.fee);S.staff.push(p);hires.push(p.id);
      emit('ok',p.n+' nastupuje pre '+c.client+' ('+p.sal+' €/mes.).');return p.id;
    });
    out.push({vid,drivers});
  }
  if(assets.length||hires.length){c.procurement=c.procurement||[];c.procurement.push({t:S.t,assets,hires,upfront:plan.upfront,down:plan.down,fees:plan.fees,monthly:plan.monthly,salary:plan.salary,ready:S.t+plan.minutes});}
  return out;
}
function activateLogistics(c,allocation,bid=null){
  const plan=logisticsPlan(c,allocation);if(plan.error)return plan.error;
  if(bid!=null&&c.procureCap!=null&&plan.upfront>c.procureCap)return 'Cena obstarania presiahla schválený rozpočet ponuky.';
  const ready=S.t+plan.minutes;
  const allocated=procureLogistics(c,plan);
  if(bid!=null){const f=bid/c.base;for(const k of ['hourly','kmRate','opRate','cycleRate','pay'])c[k]=Math.round(c[k]*f*100)/100;c.minDaily=bid;}
  Object.assign(c,{status:'active',start:ready,until:ready+c.months*30*1440,slots:allocated.map(a=>({vid:+a.vid,drivers:a.drivers.map(Number),days:{},runs:0})),runs:0,missed:0,late:0,revenue:0,cost:0,pending:[],billed:0,invoiceCount:0,loaded:0,empty:0,returns:0,stopsDone:0,nextBill:ready+7*1440});
  S.contracts.push(c);
  emit('ok','Zmluvná flotila '+c.client+' – '+c.lanes+' vozidiel, '+c.months+' mesiacov.'+(plan.minutes?' Začiatok po dodaní '+fmtT(ready)+'.':''));
  return '';
}
function replaceLogistics(id,index,allocation){
  const c=(S.contracts||[]).find(x=>x.id===id&&x.dedicated&&x.status==='active'),slot=c?.slots[index];
  if(!slot)return 'Kapacita neexistuje.';
  if(slot.replacement?.vid)return 'Najprv dokončite dočasné nasadenie náhradného vozidla.';
  const old=V(slot.vid);
  if(S.jobs.some(j=>j.order?.contractId===id&&j.vid===slot.vid)||old?.status==='job')return 'Najprv dokončite rozpracovaný okruh alebo presun.';
  const plan=logisticsPlan(c,[allocation],slot);if(plan.error)return plan.error;
  const [a]=procureLogistics(c,plan);
  // Denná dostupnosť patrí k pôvodnej kapacite, nie k novej EČV.
  if(old&&old.id!==a.vid&&a.drivers.includes(old.drv))old.drv=null;
  delete slot.replacement;slot.vid=a.vid;slot.drivers=a.drivers;
  emit('info','Vymenená zmluvná kapacita '+c.client+' – '+V(slot.vid).plate+'.');
  return '';
}
function logBucket(slot,day){return slot.days[day]||(slot.days[day]={available:0,earned:0,idleCost:0,idleWage:0,idleCapital:0});}
function logCharge(c,key,amount){
  amount=Math.round(amount*100)/100;
  if(amount<=0)return;
  c.pending.push({key,amount});c.revenue=Math.round((c.revenue+amount)*100)/100;
}
function settleLogistics(c){
  if(!c.pending.length)return;
  const items=c.pending.slice(),amt=Math.round(items.reduce((s,x)=>s+x.amount,0)*100)/100;
  const inv=invoiceIssue(c,amt,'Týždenné zúčtovanie '+c.title+' – '+items.length+' položiek');
  inv.contractId=c.id;inv.ecoItems=items;ecoInvoice(inv);
  c.billed=Math.round((c.billed+amt)*100)/100;c.invoiceCount++;c.pending=[];
  emit('ok',c.client+': zmluvná faktúra '+inv.no+' · '+amt+' €.');
}
function closeLogDays(c,force=false){
  c.slots.forEach((slot,i)=>{
    for(const [k,d] of Object.entries(slot.days)){
      const day=+k;
      if(!force&&day>=logDay(S.t))continue;
      if(S.jobs.some(j=>j.order?.contractId===c.id&&j.contractSlot===i&&j.contractDay===day))continue;
      if(d.scheduled>=240&&d.available<d.scheduled*.25)c.missed++;
      const floor=c.minDaily*Math.min(1,d.available/(c.shifts*480)),top=Math.max(0,Math.round((floor-d.earned)*100)/100);
      const key='lg:'+c.id+':'+i+':'+day;
      if(top>0||d.idleCost>0){
        const q=ecoNew();q.wage=d.idleWage||0;q.capital=d.idleCapital||0;q.hours=d.available/60;
        ecoStore({key,kind:'contract',name:'Garantovaná dostupnosť – '+c.client,client:c.client,asset:V(slot.vid)?.plate||'',aid:slot.vid,start:day*1440-360,end:S.t,status:'done',revenue:top,cost:d.idleCost,direct:0,allocated:d.idleCost,detail:q,legacy:false,finance:0,cash:0});
        logCharge(c,key,top);c.cost+=d.idleCost;
      }
      delete slot.days[k];
    }
  });
}
function logisticsOrder(c){
  return {id:null,contractId:c.id,dedicated:true,client:c.client,title:c.title,from:c.from,to:c.from,eq:c.eq,cls:c.cls,w:c.w,km:c.km,pay:c.pay,adr:false,legs:c.legs,stops:c.stops,payer:'A',terms:30,dh:12,exp:S.t+60,big:c.big};
}
function logisticsEstimate(v,p,o,p2){
  const r1=v.city?route(v.city,o.from):null,first=r1?.len||0,legs=o.legs;
  const routes=legs.map(x=>route(x.from,x.to)),all=[r1,...routes].filter(Boolean);
  const tot=first+legs.reduce((s,x)=>s+x.km,0),empty=first+legs.filter(x=>!x.loaded).reduce((s,x)=>s+x.km,0);
  const road=all.reduce((s,r)=>s+roadKm(r),0),seaMinutes=all.reduce((s,r)=>s+ferryPart(r).minutes,0),ferry=all.reduce((s,r)=>s+ferryCost(v,r),0);
  const drive=road/speedOf(v)*60,handling=o.stops.reduce((s,x)=>s+x.minutes,0);
  const rest=Math.max(0,Math.ceil(((p?.day||0)+drive-540)/540))*660,breaks=Math.max(0,Math.floor(((p?.cont||0)+drive)/270))*45,time=drive+seaMinutes+handling+rest+breaks;
  const fuel=model(v).ev?road*model(v).f/100*.30:(road*fuelPerKm(v,false)+legs.reduce((s,x,i)=>s+roadKm(routes[i])*(fuelPerKm(v,true)-fuelPerKm(v,false))*Math.min(1,x.w/Math.max(.1,equipOf(v).pay)),0))*S.diesel;
  const toll=all.reduce((s,r)=>s+tollFor(v,r),0);
  const tr=v.trl&&T(v.trl),wage=ecoWage(p,time-rest-breaks),wear=ecoWear(v,road)+ecoWear(tr,road),capital=ecoCapital(v,time)+ecoCapital(tr,time),cost=fuel+toll+ferry+wage+wear+capital;
  return {empty,tot,time,cost,fuel,toll,ferry,seaMinutes,wage,wear,capital,material:0,diets:0,profit:o.pay-cost,late:time>o.dh*60};
}
function startLogisticsCycle(c,slot,index,v,p,end){
  const o=logisticsOrder(c),est=estimate(v,p,o),pred=S.t+Math.ceil(est.time*1.25)+15;
  if(pred>end||calendarGuard(calVehicleKeys(v.id,p.id),pred)||homeOrderFit(v,p,o,est))return false;
  const steps=[{...makeDrive(v.city,c.from,false,'Priestavenie k zákazníkovi'),approach:true}];
  for(let i=0;i<o.stops.length;i++){
    const st=o.stops[i];steps.push({...makeWait(st.minutes,st.label,i===o.stops.length-1?'logisticsDone':'logisticsStop'),stopIndex:i});
    if(i<o.legs.length){const l=o.legs[i];steps.push({...makeDrive(l.from,l.to,l.loaded,l.loaded?'Zmluvná preprava s nákladom':'Zmluvný návrat naprázdno'),weight:l.w});}
  }
  o.id=nid();
  const job=startJob({kind:'order',vid:v.id,did:p.id,order:o,origin:v.city,due:end,steps,contractSlot:index,contractDay:logDay(S.t),contractWork:0,billKm:0,ops:0,onboard:0,returned:0,dropCount:0});
  S.stats.started=(S.stats.started||0)+1;return !!job;
}
function logStop(job,final=false){
  const o=job.order,st=o.stops[job.steps[job.si].stopIndex];
  if(!st)return;
  job.onboard=Math.max(0,Math.round((job.onboard-st.drop+st.pick)*100)/100);
  job.ops+=st.ops;
  if(st.drop>0&&!final)job.dropCount++;
  if(st.pick>0&&job.steps[job.si].stopIndex>0)job.returned+=st.pick;
  if(!final)return;
  const c=(S.contracts||[]).find(x=>x.id===o.contractId),slot=c?.slots[job.contractSlot];
  if(!c||!slot)return;
  const late=S.t>job.due;
  const raw=c.billing==='hourly'?job.contractWork/60*c.hourly:c.billing==='km'?job.billKm*c.kmRate+job.ops*c.opRate:c.cycleRate;
  const pay=Math.round(raw*100)/100;job.ecoRevenue=pay;
  logBucket(slot,job.contractDay).earned+=pay;logCharge(c,'j:'+job.id,pay);
  const q=ecoData(job);c.cost+=ecoTotal(q);c.loaded+=q.loaded;c.empty+=q.empty;c.returns+=job.returned;c.stopsDone+=job.dropCount;c.runs++;slot.runs++;if(late)c.late++;
  S.stats.done++;if(late)S.stats.late++;S.stats.byEq=S.stats.byEq||{};S.stats.byEq[o.eq]=(S.stats.byEq[o.eq]||0)+1;
  perfAdd('v',job.vid,0,pay);perfAdd('v',job.vid,3,1);perfAdd('p',job.did,0,pay);perfAdd('p',job.did,1,1);perfAdd('k',c.big?'vk':'zmluvy',0,pay);perfAdd('k',c.big?'vk':'zmluvy',1,1);
  emit('ok',V(job.vid).plate+': okruh '+c.client+' dokončený · '+pay+' € do týždennej faktúry.');
}
function logisticsReturnService(c,v,p){
  const home=homeService(v);
  if(!home||home.start-S.t>48*60)return false;
  if(v.city===home.serviceCity)return home.start-S.t<=180;
  if(!p||driverFit(p,v))return true;
  // Iba táto výslovná servisná výnimka dovolí zmluvnému vozidlu jednorazovú platenú prepravu.
  const offers=S.market.orders.filter(o=>!o.contractId&&!o.projectId&&o.eq!=='lowbed'&&o.exp>S.t&&(!o.intl||S.company.euLicense));
  let best=null;
  for(const o of offers){
    if(orderFit(v,o)||driverFit(p,v,o))continue;
    const est=estimate(v,p,o);
    if(est.late||est.profit<0||homeOrderFit(v,p,o,est,true)||calendarGuard(calVehicleKeys(v.id,p.id),calOrderEnd(v,p,o)))continue;
    if(!best||est.profit>best.est.profit)best={o,est};
  }
  if(best&&!acceptOrder(best.o.id,v.id,p.id))return true;
  if(S.t+homeTravel(v,v.city,p)>=home.start)relocate(v.id,p.id,home.serviceCity,true);
  return true;
}
function tickLogistics(c){
  if(c.status==='active'&&S.t>=c.until)c.status='closing';
  if(c.status==='closing'){
    if(S.jobs.some(j=>j.order?.contractId===c.id||c.slots.some(s=>s.replacement?.vid&&s.replacement.vid===j.vid)))return;
    for(const slot of c.slots)delete slot.replacement;
    closeLogDays(c,true);settleLogistics(c);c.status=c.cancelRequested?'cancelled':'done';
    emit('ok','Ukončený kontrakt '+c.client+' – '+c.runs+' okruhov. Kapacity uvoľnené.');return;
  }
  if(S.t<c.start)return;
  const shift=logShift(c),day=logDay(S.t);
  for(let i=0;i<c.slots.length;i++){
    const slot=c.slots[i],p=shift>=0?P(slot.drivers[shift]):P(slot.drivers[0]);
    logisticsDo(c,()=>{
      logReserveSync(c,slot);
      const v=V(slot.replacement?.active?slot.replacement.vid:slot.vid);
      if(!v){if(shift>=0){const d=logBucket(slot,day);d.scheduled=(d.scheduled||0)+1;}return;}
      const active=S.jobs.find(j=>j.vid===v.id&&j.order?.contractId===c.id);
      if(shift>=0){
        const dayRecord=logBucket(slot,day);dayRecord.scheduled=(dayRecord.scheduled||0)+1;
        const available=active?(!active.pause||active.pause.reset||active.pause.refuel||active.pause.charge)&&active.steps[active.si]&&!active.steps[active.si].approach:
          v.status==='idle'&&v.city===c.from&&p&&!vehicleIssue(v)&&!driverFit(p,v)&&!calendarGuard(calVehicleKeys(v.id,p.id),S.t+1);
        if(available){const d=logBucket(slot,day);d.available++;if(!active){const wage=ecoWage(p,1),capital=ecoCapital(v,1)+ecoCapital(T(v.trl),1);d.idleWage=(d.idleWage||0)+wage;d.idleCapital=(d.idleCapital||0)+capital;d.idleCost+=wage+capital;}}
      }
      if(S.t%10||v.status!=='idle'||!v.city||v.trl&&T(v.trl)?.status==='delivery')return;
      if(logisticsReturnService(c,v,p))return;
      if(!homeService(v)&&(shift<0||!!vehicleIssue(v))&&autoMaint(v))return;
      if(shift<0||!p||vehicleIssue(v)||driverFit(p,v))return;
      const end=S.t+(LOG_SHIFT[c.shift][shift][1]-minOfDay(S.t));
      if(startLogisticsCycle(c,slot,i,v,p,end))return;
      if(v.city!==c.from){
        const est=km(v.city,c.from)/speedOf(v)*90+60;
        if(end-S.t>=60&&!calendarGuard(calVehicleKeys(v.id,p.id),S.t+Math.ceil(est*1.35)+660))relocate(v.id,p.id,c.from);
      }
    });
  }
  if(S.t%10===0){
    closeLogDays(c);
    if(S.t>=c.nextBill){settleLogistics(c);c.nextBill=S.t+7*1440;}
  }
}
function logisticsView(c){
  return {shift:LOG_SHIFT_N[c.shift],billing:LOG_BILL_N[c.billing],pending:(c.pending||[]).reduce((s,x)=>s+x.amount,0),day:logDay(S.t),minimum:c.minDaily*c.lanes,shiftIndex:logShift(c)};
}

/* ---------- pravidelné medzinárodné linky ---------- */
const MKD_WEEK=7*1440;
const MKD_LANES=[
 ['BA','PRG','pallets','auto'],['TT','MUC','auto','pallets'],['ZA','DRS','auto','pallets'],
 ['NR','IT-VEN','build-mat','tyres'],['KE','RO-CLU','pallets','drinks'],['PO','WAW','dairy','veg'],
 ['BA','IT-MIL','dairy','veg'],['ZA','BER','bodyparts','engine-blocks'],
 ['TT','FR-STR','pallets','auto'],['KE','ZAG','build-mat','tyres'],
 ['BER','NL-RTM','pallets','drinks'],['PRG','BE-BRU','auto','pallets'],
 ['MUC','IT-BOG','bodyparts','engine-blocks'],['DK-CPH','SE-MAL','dairy','veg'],
 ['VIE','LJU','pallets','drinks'],['WAW','BUD','build-mat','tyres'],
 // Short corridors can support four departures per week, longer contracts retain two.
 ['BA','VIE','pallets','drinks',4,12],['BA','GYR','auto','pallets',4,12],
 ['TT','BRE','pallets','drinks',4,12],['ZA','OVA','auto','pallets',4,12],
 ['KE','MIS','pallets','drinks',4,12],['PO','NSA','dairy','veg',4,12],
 ['PRG','DRS','auto','pallets',4,12],['NL-RTM','BE-ANT','pallets','drinks',4,12],
 ['LU-LUX','FR-MET','pallets','drinks',4,12],['IT-TRI','SI-KOP','auto','pallets',4,12],
 ['FR-LIL','BE-BRU','pallets','drinks',4,12],['SE-MAL','DK-CPH','dairy','veg',4,12],
 ['BA','FR-LYO','auto','pallets',2,12],['NR','DE-HAM','auto','pallets',2,12],
 ['PO','LT-KAU','pallets','drinks',2,12],['KE','BG-SOF','dairy','veg',2,12],
 ['DE-HAM','DK-CPH','pallets','drinks',2,8],['FR-BOD','ES-BIL','pallets','drinks',2,8],
 ['ES-VIG','PT-POR','pallets','drinks',4,12],['LT-VIL','LV-RIX','dairy','veg',2,8],
 ['LV-RIX','EE-TAL','pallets','drinks',2,8],['EE-TAL','FI-HEL','pallets','drinks',2,12],
 ['IT-POZ','MT-MLA','pallets','drinks',2,12],['IE-ROS','FR-CER','pallets','drinks',2,12],
 ['RO-BUC','BG-RUS','pallets','drinks',4,12],['BG-SOF','GR-THE','pallets','drinks',2,8],
 ['FR-NCE','IT-GEN','pallets','drinks',2,8],['RO-ARA','HU-SZO','pallets','drinks',2,8],['GR-PIR','CY-LIM','pallets','drinks',2,12],
 ['DE-LUB','SE-TRE','pallets','auto',2,13],['PL-GDY','SE-KAR','pallets','drinks',2,26],
 ['NL-VLI','BE-ZEE','pallets','drinks',4,13],['DE-EMD','NL-GRO','auto','pallets',4,26],
 ['FR-DUN','BE-ZEE','pallets','drinks',4,13],['ES-HUE','PT-FAR','dairy','veg',4,26],
 ['HU-SZO','RO-ARA','pallets','drinks',4,26],['ZAG','SI-NM','pallets','drinks',4,13],
 ['BA','BRN','auto','pallets',4,13],['KE','RO-BAI','dairy','veg',4,26],
 ['CZ-CHB','DE-TRI','pallets','drinks',2,13],['IT-TRI','HR-RIJ','pallets','drinks',4,26]
];
function mkdVehicle(v){return v&&(S.contracts||[]).find(c=>c.mkdRecurring&&['active','closing'].includes(c.status)&&(c.vid===v.id||c.serviceReplacement?.vid===v.id));}
function mkdDriver(p){return p&&(S.contracts||[]).find(c=>c.mkdRecurring&&['active','closing'].includes(c.status)&&(ctDrv(c)===p.id||c.serviceReplacement?.did===p.id));}
function mkdPair(c){return c.serviceReplacement?.vid?{vid:c.serviceReplacement.vid,did:c.serviceReplacement.did}:{vid:c.vid,did:ctDrv(c)};}
function mkdLeg(from,to,cargo,offset,domestic=false){
  const c=D.CI[cargo]||D.CARGO.find(x=>x.id===cargo),r=route(from,to),d=roadKm(r)/D.CATS.tractor.spd;
  if(!c||!Number.isFinite(r.len)||r.len<25)return null;
  const [base,rate]=(domestic?D.RATES:D.INTL_RATES).tractor,km=Math.round(r.len),w=Math.min(16,c.w[1]);
  const dh=Math.ceil(d*1.45+Math.ceil(d/8)*11+6+ferryPart(r).minutes/60);
  const pay=round((base+km*rate)*(c.eq==='reefer'?1.2:1.04)*1.12+ferryCost('tractor',r)*1.12,5);
  return {from,to,cargo,title:c.n,eq:c.eq,group:c.group,w,adr:false,cls:'tractor',km,pay,dh,offset,intl:!domestic,cc:[countryOf(from),countryOf(to)],ferry:!!r.ferries?.length};
}
function fillMkdContracts(){
  const market=S.market.contracts||(S.market.contracts=[]),used=new Set([...market,...(S.contracts||[]).filter(c=>['active','closing'].includes(c.status))].filter(c=>c.mkdRecurring).map(c=>c.key));
  const domesticLanes=[['BA','TT','auto','pallets',4,26],['TT','NR','pallets','auto',4,26],['ZA','TN','auto','pallets',4,26],['KE','PO','pallets','drinks',4,26],['BB','ZV','pallets','drinks',4,13],['BA','KE','pallets','drinks',2,26],['NR','BB','pallets','drinks',4,13],['PO','HE','pallets','drinks',4,13]];
  for(const [a,b,x,y,frequency=2,weeks=8] of [...MKD_LANES,...domesticLanes]){
    if(!CITY[a]||!CITY[b])continue;
    const domestic=countryOf(a)===countryOf(b);if(domestic&&!domesticLanes.some(l=>l[0]===a&&l[1]===b))continue;
    const key=(domestic?'sk-turnus:':'mkd:')+a+':'+b;if(used.has(key))continue;
    const first=mkdLeg(a,b,x,0,domestic),second=mkdLeg(b,a,y,4*1440,domestic);
    if(!first||!second||first.eq!==second.eq||first.dh*60+720>4*1440||second.dh*60+720>3*1440)continue;
    let legs=[first,second];
    if(frequency===4&&Math.max(first.dh,second.dh)*60+720<=2160)legs=[first,{...second,offset:2880},{...first,offset:5760},{...second,offset:7920}];
    const days=legs.length===4?[1,3,5,6]:[1,5];
    market.push({...first,id:nid(),key,mkdRecurring:true,legs,domestic,client:(domestic?'Priemysel Link ':'EuroLink ')+cn(a)+' – '+cn(b),title:domestic?'Pravidelný vnútroštátny turnus':'Pravidelná medzinárodná linka',pay:legs.reduce((a,l)=>a+l.pay,0),weeks,days,...(weeks>=13?{tender:true}:{}),freqN:legs.length===4?'Po / St / Pi / So':'Pondelok / piatok',hour:6,exp:S.t+7*1440});
  }
}

function mkdSlot(c,i){
  if(!c.mkdRecurring||!Number.isInteger(i)||i<0||i>=c.weeks*c.legs.length||!Number.isFinite(c.anchor))return null;
  const n=i%c.legs.length,leg=c.legs[n],open=c.anchor+Math.floor(i/c.legs.length)*MKD_WEEK+leg.offset;
  return {...leg,index:i,legIndex:n,open,exp:open+720,dueAt:open+720+leg.dh*60};
}
function mkdAllocation(c,vid,did){
  const v=V(vid),p=P(did);
  if(roadRentalBound(v))return 'Pravidelná linka vyžaduje vlastnú techniku.';
  if(!v||!p)return 'Vyberte súpravu a vodiča.';
  if(v.cat!=='tractor')return 'Linka vyžaduje ťahač s návesom.';
  if((S.contracts||[]).some(x=>x.id!==c.id&&['active','closing'].includes(x.status)&&(x.dedicated?x.slots?.some(z=>z.vid===vid||z.replacement?.vid===vid||z.drivers.includes(did)):x.vid===vid||x.serviceReplacement?.vid===vid||ctDrv(x)===did||x.serviceReplacement?.did===did))||winterBound(v))return 'Súprava alebo vodič sú už viazaní inou zmluvou.';
  const e=c.legs.map(l=>calCompatible(v,l)||calLegalDriver(v,p,l)).find(Boolean);
  if(e)return e;
  const plan={...c,anchor:c.anchor??(Math.floor(S.t/MKD_WEEK)+1)*MKD_WEEK},keys=calVehicleKeys(vid,did);
  for(let i=0;i<plan.weeks*plan.legs.length;i++){const slot=mkdSlot(plan,i);if(!slot||slot.dueAt<=S.t||i<(c.cursor||0)&&!(S.market.orders||[]).some(o=>o.contractId===c.id&&o.index===i))continue;
    const conflict=calendarConflict(keys,slot.open,slot.dueAt);if(conflict)return 'Budúca MKD jazda koliduje s plánom: '+conflict.title+' – '+fmtT(conflict.start)+'.';
  }
  return '';
}
function mkdContractView(c){
  const next=mkdSlot(c,c.cursor),pending=(S.market.orders||[]).filter(o=>o.contractId===c.id);
  return {next,pending,weekly:money2(c.legs.reduce((s,x)=>s+mkdIndexedPay(c,x),0)),km:c.legs.reduce((s,x)=>s+x.km,0),
    planned:c.weeks*c.legs.length,earned:c.earned||0};
}
// The negotiated fuel index is frozen per issued order, not retroactively invoiced.
function mkdIndexedPay(c,leg){
  if(!c.fuelIndex||!Number.isFinite(c.fuelBase))return leg.pay;
  const delta=Math.max(-leg.pay*.2,Math.min(leg.pay*.2,leg.km*.32*(S.diesel-c.fuelBase)));
  return money2(leg.pay+delta);
}
// Quote is pure: price, duration, workload and tender score are validated before reserving resources.
function mkdTerms(c,opt={}){
  if(!c?.mkdRecurring||!Array.isArray(c.legs)||!c.legs.length)return {error:'Neplatná linka.'};
  const weeks=opt.weeks??c.weeks,premium=opt.premium??0,fuelIndex=opt.fuelIndex??false;
  if(typeof fuelIndex!=='boolean')return {error:'Neplatný palivový index.'};
  if(![c.weeks,13,26,52].includes(weeks)||!Number.isInteger(weeks))return {error:'Neplatná dĺžka kontraktu.'};
  const min=c.tender?-12:-5;
  if(!Number.isInteger(premium)||premium<min||premium>8)return {error:'Sadzba musí byť v povolenom rozsahu.'};
  const max=Math.min(8,Math.floor(Math.max(0,S.rep-45)/6));
  if(premium>max)return {error:'Objednávateľ neakceptoval požadovanú sadzbu. Znížte príplatok.'};
  const legs=c.legs.map(l=>({...l,pay:round(l.pay*(1+premium/100),5)})),weekly=legs.reduce((a,l)=>a+l.pay,0);
  const km=legs.reduce((a,l)=>a+l.km,0);
  if(c.tender){
    const rivals=S.competitors||[],threshold=Math.min(...rivals.map(r=>.94+((r.id%7)/100)+(S.rep-r.rep)/250),1.01);
    if(weekly>c.pay*threshold)return {error:'Konkurenčná ponuka je výhodnejšia. Upravte sadzbu alebo zvýšte reputáciu.',maxFactor:threshold};
  }
  return {weeks,premium,fuelIndex,fuelBase:S.diesel,legs,weekly,km,rate:weekly/km,total:weekly*weeks,planned:weeks*legs.length};
}
function activateMkd(c,allocation){
  if(!c.domestic&&!unlocked('mkd'))return lockMsg('mkd');
  if(!c.domestic&&!S.company.euLicense)return 'Najprv získajte licenciu Spoločenstva.';
  const {vid,did}=allocation||{},q=mkdTerms(c,allocation||{});if(q.error)return q.error;
  const err=mkdAllocation({...c,weeks:q.weeks,legs:q.legs},vid,did);if(err)return err;
  Object.assign(c,{weeks:q.weeks,legs:q.legs,pay:q.weekly,premium:q.premium,fuelIndex:q.fuelIndex,fuelBase:q.fuelBase});
  const anchor=(Math.floor(S.t/MKD_WEEK)+1)*MKD_WEEK;
  Object.assign(c,{vid,did,status:'active',start:S.t,anchor,cursor:0,until:anchor+c.weeks*MKD_WEEK,runs:0,missed:0,late:0,earned:0,completedLegs:c.legs.map(()=>0)});
  S.contracts.push(c);S.market.contracts=S.market.contracts.filter(x=>x!==c);
  emit('ok','Pravidelná MKD linka podpísaná: '+c.client+' – prvé vypravenie '+fmtT(anchor)+'.');
  return '';
}
function mkdCover(c,o){
  const v=V(c.vid),d=P(ctDrv(c)),r=c.serviceReplacement;
  if(S.jobs.some(j=>j.order?.contractId===c.id))return;
  const usable=(v,p)=>v&&p&&!vehicleIssue(v)&&!p.busy&&!p.absent&&(!o.adr||hasLic(p,'ADR'))&&!calCompatible(v,o)&&hasLic(p,driveLicence(v))&&!calendarGuard(calVehicleKeys(v.id,p.id),calOrderEnd(v,p,o))&&!homeOrderFit(v,p,o,estimate(v,p,o));
  if(usable(v,d)){if(r){emit('info','MKD '+c.client+' – pôvodná súprava opäť dostupná.');delete c.serviceReplacement;}return;}
  if(r?.vid&&usable(V(r.vid),P(r.did)))return;
  if(r?.vid){r.vid=null;r.did=null;}
  if(!c.serviceReplacement){c.serviceReplacement={vid:null,did:null,requested:S.t,reason:'Pôvodná súprava alebo vodič nie je dostupný.'};emit('warn','Dispečer žiada náhradu pre MKD '+c.client+'.');}
  const out=c.serviceReplacement;
  const candidates=S.vehicles.filter(a=>a.id!==c.vid&&!contractBound(a)&&!pendOf(a.id)&&!serviceFleet(a)&&c.legs.every(l=>!calCompatible(a,l)));
  for(const a of candidates.sort((a,b)=>km(a.city||o.from,o.from)-km(b.city||o.from,o.from)||a.id-b.id)){
    const drivers=S.staff.filter(p=>p.id===d?.id?!p.busy&&!p.absent:!mkdDriver(p)&&!logisticsDriver(p)&&!driverFit(p,a)&&!(S.contracts||[]).some(x=>x.status==='active'&&ctDrv(x)===p.id));
    for(const p of drivers){
      if(!usable(a,p))continue;
      if(p.id===d?.id&&S.vehicles.some(x=>x.drv===p.id&&x.id!==a.id&&x.id!==c.vid))continue;
      if(estimate(a,p,o).late)continue;
      out.vid=a.id;out.did=p.id;out.reason='Náhradná zmluvná súprava';emit('info','MKD '+c.client+' – náhrada '+a.plate+' / '+p.n+'.');return;
    }
  }
}
function mkdReleaseCover(c){
  const r=c.serviceReplacement;if(!r||S.jobs.some(j=>j.order?.contractId===c.id)||S.market.orders.some(o=>o.contractId===c.id))return;
  const v=V(c.vid),d=P(ctDrv(c));
  if(v&&!vehicleIssue(v)&&d&&!d.busy&&!d.absent&&!calendarGuard(calVehicleKeys(v.id,d.id),S.t+1)){delete c.serviceReplacement;emit('info','MKD '+c.client+' – návrat pôvodnej kapacity.');}
}
function mkdServiceReturn(c){
  const v=V(c.vid),plan=homeService(v);
  if(!v||!plan||!v.city||v.city===plan.serviceCity||vehicleIssue(v)||plan.start-S.t>48*60)return;
  const p=P(ctDrv(c)),driver=p&&!driverFit(p,v)?p:freeDriverFor(v,null);
  if(!driver||plan.start-S.t>homeTravel(v,v.city,driver,0,plan.serviceCity)+120)return;
  if(!relocate(v.id,driver.id,plan.serviceCity,true))emit('info','MKD '+c.client+' – presun na objednaný servis.');
}
function tickMkd(c){
  if(c.status==='closing'){
    if(!S.jobs.some(j=>j.order?.contractId===c.id)){delete c.serviceReplacement;c.status=c.cancelRequested?'cancelled':'done';if(c.status==='done'){if(!c.missed&&!c.late)S.rep=Math.min(100,S.rep+3);emit('ok','MKD linka skončila: '+c.client+' · '+c.runs+' jázd.');}}
    return;
  }
  if(c.status!=='active')return;
  if(S.t%10===0){mkdServiceReturn(c);mkdReleaseCover(c);}
  let slot;
  while((slot=mkdSlot(c,c.cursor))&&slot.open<=S.t){
    c.cursor++;
    const o={...slot,pay:mkdIndexedPay(c,slot),basePay:slot.pay,id:nid(),contractId:c.id,mkdRecurring:true,mkdLeg:slot.legIndex,client:c.client,payer:'A',terms:30};
    if(o.exp<=S.t){missedRun(o);continue;}
    S.market.orders.push(o);
    emit('info','MKD linka: '+cn(o.from)+' → '+cn(o.to)+'; vypraviť do '+fmtT(o.exp)+'.');
  }
  if(S.t>=c.until){c.status='closing';tickMkd(c);}
}
/* ---------- rámcové zmluvy – pôvodné podpísané zmluvy ---------- */
const FREQ = [[[1, 2, 3, 4, 5], 'každý pracovný deň'], [[1, 3, 5], 'pondelok, streda, piatok'], [[2, 4], 'utorok a štvrtok'], [[1], 'každý pondelok'], [[5], 'každý piatok']];
function genContract() {
  const pool = D.CARGO.filter(c => ['dry', 'curtain', 'reefer'].includes(c.eq) && !c.maxKm);
  const cargo = pick(pool);
  const from = cargo.hubs && rnd() < 0.6 ? pick(cargo.hubs) : rnd() < 0.4 ? pick(baseCities()) : wCity();
  let to, d, n = 0; do { to = wCity(); d = km(from, to); n++; } while ((to === from || d < 40 || d > 380) && n < 50);
  if (to === from) return;
  const w = Math.round((cargo.w[0] + rnd() * (cargo.w[1] - cargo.w[0])) * 10) / 10;
  const cls = vehicleClassFor(cargo.eq, w), r = D.RATES[cls];
  const pay = round((r[0] + d * r[1]) * (cargo.eq === 'reefer' ? 1.18 : 1) * (cargo.adr ? 1.35 : 1) * 1.1 * repMult(), 5);
  const f = pick(FREQ), weeks = rint(4, 12), hour = rint(6, 13);
  const spd = (D.CATS[cls] || D.CATS.tractor).spd;
  S.market.contracts.push({ id: nid(), cargo: cargo.id, title: cargo.n, eq: cargo.eq, adr: !!cargo.adr, w, from, to, km: Math.round(d), cls, pay, days: f[0], freqN: f[1], hour, weeks, dh: Math.ceil(3 + d / spd * 1.4 + 2), client: clientName(from), exp: S.t + rint(1440, 3 * 1440) });
}
function acceptContract(id,allocation=null) {
  const c = S.market.contracts.find(x => x.id === id); if (!c||c.exp<=S.t) return 'Ponuka už nie je k dispozícii.';
  if (!c.localDirect&&!unlocked('zmluvy')) return lockMsg('zmluvy');
  if(c.mkdRecurring)return activateMkd(c,allocation);
  if(c.dedicated){
    const err=activateLogistics(c,allocation);if(err)return err;
    S.market.contracts=S.market.contracts.filter(x=>x!==c);return '';
  }
  S.market.contracts = S.market.contracts.filter(x => x !== c);
  S.contracts = S.contracts || [];
  Object.assign(c, { status: 'active', start: S.t, until: S.t + c.weeks * 7 * 1440, vid: null, did: null, runs: 0, missed: 0 });
  S.contracts.push(c);
  emit('ok', `Podpísaná rámcová zmluva s ${c.client}: ${c.title}, ${cn(c.from)} → ${cn(c.to)}, ${c.freqN}, ${c.weeks} týždňov.`);
  return '';
}
function assignContract(id, vid, did) { if(V(vid)?.plantId!=null||P(did)?.plantId!=null)return 'Kapacita patrí výrobnému závodu.'; if(vid&&roadRentalBound(V(vid)))return 'Na pravidelný kontrakt použite vlastnú techniku.';const c = (S.contracts || []).find(x => x.id === id); if (!c) return ''; if(c.dedicated)return 'Použite výmenu zmluvnej kapacity.';if(c.mkdRecurring){if(c.status!=='active')return 'Linka nie je aktívna.';if(S.jobs.some(j=>j.order?.contractId===id))return 'Najprv dokončite rozpracovanú zmluvnú jazdu.';const err=mkdAllocation(c,vid,did);if(err)return err;delete c.serviceReplacement;c.vid=vid;c.did=did;return '';}if(mkdVehicle(V(vid))||mkdDriver(P(did)))return 'Kapacita je viazaná pravidelnou MKD linkou.';if(vid&&(logisticsVehicle(V(vid))||serviceFleet(V(vid)))||did&&logisticsDriver(P(did)))return 'Kapacita je viazaná novým kontraktom.';c.vid = vid || null; c.did = did || null; return ''; }
function cancelContract(id) {
  const c = (S.contracts || []).find(x => x.id === id); if (!c || c.status !== 'active') return 'Zmluva nie je aktívna.';
  if(c.dedicated){
    const pen=round(c.minDaily*c.lanes*3,10);
    post('pokuty','Výpoveď kontraktu – '+c.client,-pen);c.cancelRequested=true;c.status='closing';S.rep=Math.max(0,S.rep-5);
    tickLogistics(c);return '';
  }
  if(c.mkdRecurring){S.market.orders=S.market.orders.filter(o=>o.contractId!==c.id);c.cancelRequested=true;c.status='closing';post('pokuty','Výpoveď MKD linky – '+c.client,-round(c.pay*3,10));S.rep=Math.max(0,S.rep-5);tickMkd(c);return '';}
  const pen = round(c.pay * 3, 10);
  post('pokuty', `Výpoveď rámcovej zmluvy – ${c.client}`, -pen);
  c.status = 'cancelled'; S.rep = Math.max(0, S.rep - 5);
  emit('warn', `Zmluva s ${c.client} vypovedaná, odstupné ${pen.toLocaleString('sk-SK')} €.`);
  return '';
}
function missedRun(o) {
  const c = (S.contracts || []).find(x => x.id === o.contractId); if (!c) return;
  const pen = round(o.pay * 0.3, 5);
  post('pokuty', `Zmluvná pokuta – nevypravená pravidelná jazda, ${c.client}`, -pen);
  c.missed++; S.rep = Math.max(0, S.rep - 2);
  if(c.localKey){const client=localClient(c.localKey);if(client){client.missed++;client.trust=Math.max(0,client.trust-12);localMessage(client,'Nevypravená zmluvná jazda – účtovaná pokuta.');}}
  emit('bad', `Pravidelná jazda pre ${c.client} (${cn(o.from)} → ${cn(o.to)}) nebola vypravená. Pokuta ${pen} €.`);
}
// vodič zmluvy: ak nie je vybraný ručne, jazdí stály vodič priradeného vozidla
function ctDrv(c) { if (c.did) return c.did; const v = c.vid && V(c.vid); return v && v.drv || null; }
function tickContracts() {
  S.market.contracts = (S.market.contracts || []).filter(c => c.exp > S.t);
  if (S.t % 1440 === 600) {fillLogistics();fillMkdContracts();}
  const mod = minOfDay(S.t), wd = weekday(S.t);
  for (const c of S.contracts || []) {
    if(c.dedicated){if(logLocked(c))tickLogistics(c);continue;}
    if(c.mkdRecurring){tickMkd(c);continue;}
    if (c.status !== 'active') continue;
    if (S.t > c.until) { c.status = 'done'; S.rep = Math.min(100, S.rep + (c.missed ? 0 : 3)); emit('ok', `Rámcová zmluva s ${c.client} skončila: ${c.runs} jázd, ${c.missed} zmeškaných.`); continue; }
    if (!c.days.includes(wd) || mod !== c.hour * 60 - 180) continue;
    const o = { id: nid(), cargo: c.cargo, title: c.title, eq: c.eq, adr: c.adr, w: c.w, from: c.from, to: c.to, km: c.km, pay: c.pay, cls: c.cls, dh: c.dh, exp: S.t + 240, client: c.client, contractId: c.id, ...(c.localKey?{localKey:c.localKey,payer:c.payer,terms:c.terms,group:c.group,...(c.materialSiteId?{materialSiteId:c.materialSiteId,grade:c.grade,materialPrice:c.materialPrice,transportOnly:c.transportOnly}:{})}:{}) };
    S.market.orders.push(o);
    if (c.vid && ctDrv(c)) {
      const r = acceptOrder(o.id, c.vid, ctDrv(c));
      if (r) emit('warn', `Pravidelná jazda pre ${c.client}: stále vozidlo nemožno vypraviť (${r}). Vypravte iné do ${fmtT(o.exp)}.`);
    } else emit('info', `Pravidelná jazda pre ${c.client} čaká na vypravenie (do ${fmtT(o.exp)}).`);
  }
  // stále vozidlo zmluvy: keď sa uvoľní, samo prevezme čakajúcu pravidelnú jazdu
  if (S.t % 10 === 0) for (const o of (S.market.orders || []).filter(x => x.contractId)) {
    const c = (S.contracts || []).find(x => x.id === o.contractId); if(!c||c.status!=='active'||!c.vid||!ctDrv(c))continue;
    if(c.mkdRecurring)mkdCover(c,o);
    const pair=c.mkdRecurring?mkdPair(c):{vid:c.vid,did:ctDrv(c)},v=V(pair.vid),p=P(pair.did);
    if(v&&p&&!acceptOrder(o.id,pair.vid,pair.did)){emit('info',v.plate+': prednostne vypravený na pravidelnú jazdu pre '+c.client+'.');continue;}
    if(!c.mkdRecurring){
      const backup=S.vehicles.filter(a=>a.id!==c.vid&&!contractBound(a)&&!pendOf(a.id)).map(a=>dispatchCandidate(a,o)).filter(x=>!x.code).sort(dispatchRank)[0];
      if(backup&&!acceptOrder(o.id,backup.vid,backup.did))emit('info','Dispečer nasadil náhradné vozidlo '+V(backup.vid).plate+' pre '+c.client+'.');
    }
  }
}

/* ---------- banka ---------- */
// Leasing zatiaľ eviduje pevné zmluvné splátky, nie samostatnú istinu a úroky.
function leasePayoffQuote(id) {
  const l = S.leases.find(x => x.id === id);
  if (!l || !(l.left > 0)) return {error:'Leasing už nie je aktívny.'};
  if (!Number.isInteger(l.left) || !Number.isFinite(l.monthly) || l.monthly <= 0) return {error:'Neplatný zostatok leasingu.'};
  const asset = [...S.vehicles, ...S.trailers, ...S.machines].find(a => a.id === l.aid);
  const ref = asset?.plate || asset?.serial || 'Majetok #' + l.aid;
  const amount = money2(l.monthly * l.left), monthly = money2(l.monthly);
  if (!Number.isFinite(amount) || amount <= 0) return {error:'Neplatný zostatok leasingu.'};
  return {id:l.id,ref,name:l.txt,amount,monthly,left:l.left,after:money2(S.money-amount),affordable:S.money>=amount};
}
function settleLease(id, expectedAmount) {
  const q = leasePayoffQuote(id);
  if (q.error) return q.error;
  if (expectedAmount !== undefined && expectedAmount !== q.amount) return 'Zostatok sa zmenil. Zatvorte okno a vyžiadajte nové vyčíslenie.';
  if (!q.affordable) return 'Nedostatok peňazí na predčasné splatenie leasingu.';
  const l = S.leases.find(x => x.id === id);
  post('leasing', 'Predčasné splatenie leasingu – ' + q.name + ' (' + q.ref + ')', -q.amount);
  l.payoff = {t:S.t,amount:q.amount,ref:q.ref,remaining:q.left};
  l.left = 0;
  emit('ok', 'Leasing ' + q.ref + ' bol splatený. Mesačné splátky sa už neúčtujú.');
  return '';
}
function debt() { return (S.bank && S.bank.loans || []).reduce((a, l) => a + l.left, 0) + S.leases.reduce((a, l) => a + l.monthly * l.left, 0); }
function fleetValue() { return [...S.vehicles, ...S.trailers, ...S.machines].reduce((a, x) => a + assetValue(x), 0) + (S.buildings || []).reduce((a, b) => a + (b.value || 0), 0)+(S.passenger?.fleet||[]).reduce((a,b)=>a+busValue(b),0)+busInfraValue()+railwayValue()+airFleetValue()+shippingAssets(); }
const DEVELOPMENT_GRANT = 1000000;
function developmentGrantInfo() {
  const year = date(S.t).getUTCFullYear();
  const record = S.bank?.developmentGrants?.[year];
  const posted = Object.entries(S.monthly || {}).some(([k,m]) => k.startsWith(year + '-') && (m['dotacia-rozvoj'] || 0) > 0);
  return {year, amount:DEVELOPMENT_GRANT, claimed:!!record || posted, claimedAt:record?.t ?? null, nextYear:year+1};
}
function claimDevelopmentGrant(expectedYear) {
  const q = developmentGrantInfo();
  if (expectedYear !== undefined && expectedYear !== q.year) return 'Herný rok sa zmenil. Vyžiadajte novú žiadosť.';
  if (q.claimed) return 'Štátny príspevok za tento rok už bol vyčerpaný.';
  S.bank = S.bank || {loans:[]};
  S.bank.developmentGrants = S.bank.developmentGrants || {};
  post('dotacia-rozvoj', 'Nenávratný štátny príspevok na rozvoj podnikania – ' + q.year, q.amount);
  S.bank.developmentGrants[q.year] = {t:S.t,amount:q.amount};
  emit('ok', 'Štát schválil nenávratný príspevok na rozvoj podnikania vo výške 1 000 000 €.');
  return '';
}
function bankInfo() {
  S.bank = S.bank || { loans: [] };
  const fv = fleetValue(), d = debt();
  const od = round(30000 + fv * 0.1, 1000);
  const limit = Math.max(0, round(fv * 0.6 + 80000 * S.rep / 100 + Math.max(0, S.money) * 0.3 - (S.bank.loans || []).reduce((a, l) => a + l.left, 0), 1000));
  const cap = S.career && !S.career.free ? Math.max(0, LEVELS[level() - 1].loan - d) : Infinity;
  const lim2 = Math.min(limit, cap);
  return { fleetValue: fv, debt: d, overdraft: od, limit: lim2, levelCap: cap === Infinity ? null : cap, odRate: 0.119 };
}
function loanRate(months) { return Math.round((0.059 + (100 - S.rep) * 0.0006 + (months > 36 ? 0.006 : 0)) * 10000) / 10000; }
function annuity(P, rate, n) { const r = rate / 12; return r ? P * r / (1 - Math.pow(1 + r, -n)) : P / n; }
function takeLoan(amount, months) {
  const b = bankInfo();
  amount = round(amount, 1000);
  if (amount < 5000) return 'Najnižší úver je 5 000 €.';
  if (amount > b.limit) return `Banka vám teraz požičia najviac ${b.limit.toLocaleString('sk-SK')} €.`;
  if (S.career && !S.career.free && debt() + amount > LEVELS[level() - 1].loan) return `Pre firmu na úrovni ${level()} (${LEVELS[level() - 1].n}) banka požičia spolu najviac ${LEVELS[level() - 1].loan.toLocaleString('sk-SK')} €.`;
  const rate = loanRate(months), monthly = Math.round(annuity(amount, rate, months) * 100) / 100;
  const id = nid();
  S.bank.loans.push({ id, no: 'U' + String(id).padStart(5, '0'), amount, left: amount, rate, months, paid: 0, monthly, start: S.t });
  post('uver', `Čerpanie úveru ${amount.toLocaleString('sk-SK')} € na ${months} mesiacov (${(rate * 100).toFixed(2).replace('.', ',')} % p. a.)`, amount);
  emit('ok', `Banka schválila úver ${amount.toLocaleString('sk-SK')} €. Mesačná splátka ${monthly.toLocaleString('sk-SK')} €.`);
  return '';
}
function repayLoan(id) {
  const l = (S.bank.loans || []).find(x => x.id === id); if (!l) return 'Úver neexistuje.';
  const amt = Math.round(l.left * 1.01 * 100) / 100;
  if (S.money < amt) return `Na predčasné splatenie treba ${Math.round(amt).toLocaleString('sk-SK')} € (istina + poplatok 1 %).`;
  post('splatka', `Predčasné splatenie úveru ${l.no} vrátane poplatku 1 %`, -amt);
  S.bank.loans = S.bank.loans.filter(x => x !== l);
  emit('ok', `Úver ${l.no} je splatený.`);
  return '';
}
function monthlyBank() {
  S.bank = S.bank || { loans: [] };
  for (const l of S.bank.loans.slice()) {
    const interest = l.left * l.rate / 12;
    let principal = Math.min(l.left, l.monthly - interest);
    post('splatka', `Splátka úveru ${l.no} (${l.paid + 1}/${l.months}): istina ${Math.round(principal)} €, úrok ${Math.round(interest)} €`, -(principal + interest));
    l.left = Math.max(0, l.left - principal); l.paid++;
    if (l.left < 0.5 || l.paid >= l.months) { S.bank.loans = S.bank.loans.filter(x => x !== l); emit('ok', `Úver ${l.no} je splatený.`); }
  }
  for (const r of S.rentals || []) { post('najomne', `Nájomné – ${r.n}`, r.monthly); perfAdd('k', 'najomne', 0, r.monthly); }
}
function dailyBank() {
  if (S.money < 0) {
    const i = -S.money * 0.119 / 365;
    post('uroky', 'Úrok z prečerpania účtu (kontokorent 11,9 % p. a.)', -i);
    const b = bankInfo();
    if (-S.money > b.overdraft) emit('bad', `Prekročený kontokorent (limit ${b.overdraft.toLocaleString('sk-SK')} €). Doplňte peniaze alebo si vezmite úver v module Banka.`);
  }
}

/* ---------- stavebné projekty ---------- */
const P_ = id => (S.projects || []).find(p => p.id === id);
const cityFactor = c => Math.min(2.2, 0.75 + CITY[c].pop / 150);
/* Stavebná divízia: znovupoužiteľné čaty, vybavenie a náklady po minútach.
   Vybavenie je modelový balík malej/specializovanej mechanizácie, nie náhrada
   rýpadiel či sklápačov používaných v samostatných fázach. */
const CONSTRUCTION_KITS={
  compact:{n:'Kompaktná výbava – náradie a vibračná doska',price:4200,workers:1,level:0,rate:.85,run:9},
  basic:{n:'Základná stavebná výbava',price:14000,workers:3,level:1,rate:1,run:18},
  road:{n:'Cestárska a betonárska výbava',price:48000,workers:5,level:2,rate:1,run:48},
  heavy:{n:'Ťažká stavebná výbava',price:135000,workers:8,level:3,rate:1,run:120}
};
// Podetapy sa odvodzujú z pôvodného rozsahu fázy, nemenia indexy projektu ani jeho zmluvnú cenu.
const CONSTRUCTION_SPECIALITIES={general:'Univerzálna čata',roads:'Cestárska čata',concrete:'Betonárska čata',assembly:'Montážna čata',finish:'Dokončovacia čata',utilities:'Inžinierske siete'};
const BUILD_TASKS={
  surfacing:{n:'Pokládka a zhutnenie asfaltu',group:'roads',classes:['paver','roller']},
  grading:{n:'Profilovanie podložia',group:'roads',classes:['grader','dozer','loader']},
  milling:{n:'Frézovanie vozovky',group:'roads',classes:['milling']},
  compact:{n:'Hutnenie podložia',group:'roads',classes:['roller']},
  paving:{n:'Pokládka asfaltu',group:'roads',classes:['paver']},
  rolling:{n:'Zhutnenie asfaltu',group:'roads',classes:['roller']},
  concrete:{n:'Debnenie, výstuž a betonáž',group:'concrete',classes:['pump','mixer']},
  assembly:{n:'Montáž nosnej konštrukcie',group:'assembly',classes:['crane','telehandler']},
  walls:{n:'Murovanie a hrubá stavba',group:'assembly',classes:['telehandler','crane']},
  utilities:{n:'Rozvody a inžinierske siete',group:'utilities',classes:['backhoe','mini','wheeled']},
  finishing:{n:'Dokončovacie práce a kontrola',group:'finish',classes:['sweeper','telehandler']},
  cleaning:{n:'Čistenie a odovzdanie',group:'finish',classes:['sweeper','water','dumper']},
  blockPaving:{n:'Pokládka dlažby a škárovanie',group:'finish',classes:['roller','dumper']},
  fencing:{n:'Osadenie stĺpikov, plotu a brány',group:'assembly',classes:['mini','dumper']},
  landscaping:{n:'Úprava a vyrovnanie plochy',group:'finish',classes:['mini','loader','dumper']},
  debrisClear:{n:'Triedenie a vyčistenie plochy',group:'finish',classes:['mini','dumper']}
};
const ROAD_V2_PROFILES={dialnica:[['grading',30],['compact',25],['surfacing',40],['cleaning',5]],obchvat:[['grading',30],['compact',25],['surfacing',40],['cleaning',5]],cesta3:[['milling',20],['grading',20],['compact',15],['surfacing',40],['cleaning',5]],krizovatka:[['grading',20],['compact',25],['surfacing',45],['cleaning',10]],obecneCesty:[['grading',25],['compact',25],['surfacing',45],['cleaning',5]]};
const BUILD_PROFILES={
  busStop:[['compact',20],['concrete',30],['assembly',35],['finishing',15]],
  railBed:[['utilities',30],['grading',35],['compact',30],['cleaning',5]],
  railPlatform:[['compact',20],['concrete',45],['assembly',25],['finishing',10]],
  railStation:[['concrete',25],['walls',30],['assembly',25],['finishing',20]],
  localDrive:[['grading',20],['compact',30],['blockPaving',40],['cleaning',10]],
  localFence:[['fencing',75],['finishing',15],['cleaning',10]],
  localDrain:[['utilities',65],['compact',25],['cleaning',10]],
  localSlab:[['compact',25],['concrete',65],['cleaning',10]],
  localGarden:[['landscaping',65],['compact',20],['cleaning',15]],
  localDemo:[['debrisClear',55],['landscaping',35],['cleaning',10]],
  plocha:[['grading',25],['compact',45],['finishing',30]],
  pripojka:[['utilities',65],['compact',20],['cleaning',15]],
  mur:[['concrete',55],['assembly',30],['finishing',15]],
  garaz:[['concrete',50],['walls',30],['finishing',20]],
  parkovisko:[['grading',20],['compact',25],['paving',35],['rolling',15],['cleaning',5]],
  cesta3:[['milling',25],['grading',15],['paving',35],['rolling',20],['cleaning',5]],
  chodnik:[['grading',20],['compact',25],['paving',35],['rolling',15],['cleaning',5]],
  obchvat:[['grading',55],['compact',35],['cleaning',10]],
  dialnica:[['grading',55],['compact',40],['cleaning',5]],
  most:[['concrete',40],['assembly',35],['paving',15],['rolling',5],['cleaning',5]],
  novyMost:[['concrete',45],['assembly',35],['paving',10],['rolling',5],['cleaning',5]],
  tunel:[['concrete',45],['assembly',20],['utilities',15],['paving',10],['rolling',5],['cleaning',5]],
  rd:[['concrete',20],['walls',35],['utilities',20],['finishing',25]],
  bytovy:[['concrete',25],['assembly',20],['walls',20],['utilities',15],['finishing',20]],
  hala:[['concrete',25],['assembly',45],['utilities',15],['finishing',15]],
  dielna:[['concrete',25],['assembly',40],['utilities',20],['finishing',15]],
  depo:[['grading',20],['compact',25],['paving',25],['rolling',10],['utilities',15],['cleaning',5]]
};
function constructionStages(p,ph){
  if(ph?.k!=='build')return [];
  const original=BUILD_PROFILES[p.type];
  const combined=original?.flatMap(([k,w],i)=>k==='paving'&&original[i+1]?.[0]==='rolling'?[['surfacing',w+original[i+1][1]]]:k==='rolling'&&original[i-1]?.[0]==='paving'?[]:[[k,w]]);
  const profile=p.airport?(ph.airportTerminal?[['concrete',35],['assembly',45],['finishing',20]]:ROAD_V2_PROFILES.dialnica):(p.roadV2&&(ROAD_V2_PROFILES[p.type]||combined))||original||[['concrete',45],['assembly',35],['finishing',20]];
  let sum=0;
  const progress=projectPhaseProgress(ph);
  return profile.map(([key,weight],i)=>{
    const start=ph.qty*sum/100;sum+=weight;
    const end=i===profile.length-1?ph.qty:ph.qty*sum/100;
    return {i,key,...BUILD_TASKS[key],start,end,qty:end-start,done:Math.min(end-start,Math.max(0,progress-start))};
  });
}
function constructionStage(p,ph){return constructionStages(p,ph).find(x=>x.qty-x.done>EARTH_EPS)||null;}
function constructionAsset(id){return MA(id)||V(id);}
const CONSTRUCTION_MAX_UNITS=4;
function constructionUnits(ph){
  return projectMachines(ph).map(u=>({u,m:constructionAsset(u.mid),op:P(u.op)})).filter(x=>x.m&&x.op);
}
function constructionActiveUnits(p,ph,stage){
  return constructionUnits(ph).filter(({m,op})=>constructionMachineFit(m,stage)&&m.city===p.city&&m.status==='site'&&!op.absent&&op.busy==='proj:'+p.id&&!(m.fieldUntil>S.t));
}
function constructionMachineFit(m,stage){
  if(m?.cat==='tipper')return !!stage&&!m.trl&&stage.classes.includes('mixer')&&equipOf(m).eq.includes('mixer');
  return !!m&&m.cat==='machine'&&!!stage&&stage.classes.includes(model(m).cls)&&
    (!['backhoe','mini','wheeled'].includes(model(m).cls)||['bucket','wide'].includes(machineAttachment(m)));
}
// Cestný domiešavač ostáva vozidlom; na stavbe sa používa vodič s príslušnou skupinou VP.
function constructionOperator(op,m){return m?.cat==='tipper'?!!op&&!driverFit(op,m):machineOperator(op,m);}
function constructionTransportOptions(m,city){
  if(m?.cat==='tipper')return [{method:'self',n:m.city===city?'Vozidlo je na mieste':'Vlastnou jazdou s vodičom'}];
  return m.city===city?[{method:'external',n:'Stroj je na mieste'}]:machineTransportOptions(m);
}
const constructionKeys=(m,op)=>m.cat==='machine'?calMachineKeys(m.id,op.id):calVehicleKeys(m.id,op.id);
// Modelovaná lokálna prevádzka vozidla vrátane miešania a obslužných jázd (20 km/h).
const constructionRoadKm=20;
const constructionFuel=m=>m.cat==='machine'?machineFuel(m):model(m).f*constructionRoadKm/100;
const constructionWearUnits=(m,h)=>m.cat==='machine'?h:h*constructionRoadKm;
const constructionCrews=()=>S.construction||(S.construction=[]);
const constructionCrew=id=>id==null?null:constructionCrews().find(c=>c.id===id);
function constructionNeed(p,ph){
  if(D.PROJECTS[p.type]?.localBuild)return CONSTRUCTION_KITS.compact;
  const level=['refinery','airport','eastAuto','eastParts','tunel','dialnica','novyMost','most','bytovy','obchvat'].includes(p.type)?3:
    ['eastHub','chodnik','cesta3','parkovisko','hala','dielna','depo','rd','krizovatka','obecneCesty'].includes(p.type)?2:1;
  return Object.values(CONSTRUCTION_KITS).find(k=>k.level===level);
}
function crewPeople(c){return c.members.map(P).filter(Boolean);}
function crewStaffCheck(ids,need,exclude){
  const people=ids.map(P);
  if(new Set(ids).size!==ids.length||people.some(p=>!p||p.role!=='office'))return 'Vyberte platných a rôznych zamestnancov.';
  const supervisors=people.filter(p=>p.job==='stavbyveduci').length,foremen=people.filter(p=>p.job==='stavmajster').length;
  if((need.level===0?supervisors+foremen!==1:supervisors!==1||foremen!==1)||people.filter(p=>p.job==='stavprac').length<need.workers||people.some(p=>!['stavbyveduci','stavmajster','stavprac'].includes(p.job)))return need.level===0?'Kompaktná čata potrebuje jedného majstra alebo stavbyvedúceho a aspoň jedného pracovníka.':'Čata potrebuje jedného stavbyvedúceho, jedného majstra a aspoň '+need.workers+' pracovníkov.';
  if(people.some(p=>p.tempConstruction&&p.tempConstruction.until<=S.t))return 'Agentúrnemu pracovníkovi vypršala zmluva.';
  if(people.some(p=>p.busy||p.absent))return 'Niektorý člen je nasadený alebo neprítomný.';
  if(constructionCrews().some(c=>c.id!==exclude&&c.members.some(id=>ids.includes(id))))return 'Zamestnanec už patrí do inej čaty.';
  return '';
}
function saveConstructionCrew(name,kit,ids,id=null,options=null){
  const k=CONSTRUCTION_KITS[kit],old=constructionCrew(id);
  if(!k||!Array.isArray(ids)||typeof name!=='string'||!name.trim()||name.trim().length>60)return 'Zadajte názov a platnú výbavu.';
  if(id!=null&&!old)return 'Čata neexistuje.';
  if(old?.assignment)return 'Najprv uvoľnite čatu z projektu.';
  if(old&&CONSTRUCTION_KITS[old.kit].level>k.level)return 'Už zakúpenú výbavu nemožno znížiť.';
  const err=crewStaffCheck(ids,k,id);if(err)return err;
  const speciality=options?.speciality??old?.speciality??'general',autoEquipment=options?.autoEquipment??old?.autoEquipment??false;
  if(!Object.hasOwn(CONSTRUCTION_SPECIALITIES,speciality)||typeof autoEquipment!=='boolean')return 'Neplatné zameranie alebo automatika čaty.';
  const price=k.price-(old?CONSTRUCTION_KITS[old.kit].price:0);
  if(S.money<price)return 'Na výbavu nemáte dosť hotovosti.';
  if(price)post('nakup','Stavebná výbava – '+name.trim(),-price);
  if(old)Object.assign(old,{name:name.trim(),kit,members:ids.slice(),speciality,autoEquipment});
  else constructionCrews().push({id:nid(),name:name.trim(),kit,members:ids.slice(),speciality,autoEquipment,assignment:null,hours:0});
  return '';
}
function clearConstructionCrew(id){
  const c=constructionCrew(id);if(!c||c.assignment)return 'Najprv uvoľnite čatu z projektu.';
  c.members=[];return '';
}
function constructionStageQuote(p,ph,c,stage,unit=null,left=stage.qty-stage.done){
  const need=constructionNeed(p,ph),k=c?CONSTRUCTION_KITS[c.kit]:need,people=c?crewPeople(c):[];
  const workers=c?people.filter(x=>x.job==='stavprac').length:need.workers;
  const skill=c&&people.length?people.reduce((n,x)=>n+(x.sk||3),0)/people.length:3;
  const specialist=c?.speciality===stage.group?1.18:1;
  const units=Array.isArray(unit)?unit:unit?[unit]:[];
  const boost=1+Math.min(1.05,units.reduce((n,{m},i)=>n+Math.min(.65,Math.max(.25,(model(m).rate||(m.cat==='tipper'?90:60))/240))*Math.pow(.7,i),0));
  const rate=Math.max(.15,Math.min(2.5,workers/need.workers)*(.85+.05*skill))*k.rate*specialist*boost*siteProductivity(p);
  const minutes=Math.max(0,left)*PROJECT_SHIFT_MIN/rate;
  const wage=(c?people.reduce((n,x)=>n+ecoWage(x,minutes),0):
    ((need.level===0?0:OFFICE.stavbyveduci.sal)+OFFICE.stavmajster.sal+need.workers*OFFICE.stavprac.sal)/(30*480)*minutes)+units.reduce((n,{m,op})=>n+ecoWage(m.hire?.operatorId===op.id?null:op,minutes),0);
  // Kit covers small equipment and modelled spot equipment costs; actual machine replaces part of the kit's running charge.
  const material=Math.max(0,left)*ph.unitSub*.34*(ph.concrete&&stage.key==='concrete'?.55:1),operating=k.run*(units.length?0.55:1)*((p.localBuild&&toolDepotReady(p.city))?.85:1)*minutes/60;
  const fuel=units.reduce((n,{m})=>n+constructionFuel(m)*minutes/60*S.diesel,0),wear=units.reduce((n,{m})=>n+ecoWear(m,constructionWearUnits(m,minutes/60)),0);
  const capital=k.price/(60*30*480)*minutes+units.reduce((n,{m})=>n+ecoCapital(m,minutes),0);
  return {rate,minutes,wage,material,operating,fuel,wear,capital,total:wage+material+operating+fuel+wear+capital};
}
function constructionQuote(p,ph,c=null){
  const stages=constructionStages(p,ph),current=stages.find(x=>x.qty-x.done>EARTH_EPS),units=constructionUnits(ph);
  const out={rate:0,minutes:0,wage:0,material:0,operating:0,fuel:0,wear:0,capital:0,total:0};
  for(const stage of stages){
    if(stage.qty-stage.done<=EARTH_EPS)continue;
    const q=constructionStageQuote(p,ph,c,stage,stage.i===current?.i?units.filter(x=>constructionMachineFit(x.m,stage)):null);
    if(!out.rate)out.rate=q.rate;
    for(const k of Object.keys(out))if(k!=='rate')out[k]+=q[k];
  }
  if(ph.concrete&&current?.key==='concrete'){const x=concreteInfo(p,ph);out.material+=x?.forecast||0;out.total+=x?.forecast||0;}
  return out;
}
function constructionMachineCheck(p,ph,m,op,transport={method:'external'}){
  const c=constructionCrew(ph?.crewId),stage=ph&&constructionStage(p,ph);
  if(!c||!stage||!phaseAvailable(p,ph)||ph.mode!=='own')return 'Najprv spustite technologickú etapu vlastnou čatou.';
  if(m&&pavingOwner(m.id,p.id))return 'Stroj je rezervovaný na inej ceste.';
  if(projectMachines(ph).length>=CONSTRUCTION_MAX_UNITS)return 'Etapa má všetky štyri miesta obsadené.';
  if(ph.concrete&&stage.key==='concrete'&&m?.cat==='tipper')return 'Autodomiešavač vypravte v zásobovaní betónom.';
  if(!constructionMachineFit(m,stage))return 'Nevhodný stroj pre etapu '+stage.n+'.';
  const road=m.cat==='tipper';
  if(road){
    const issue=vehicleIssue(m);if(issue)return issue;
    if(m.proj||m.siteId||pendOf(m.id)||winterBound(m)||serviceFleet(m)||mkdVehicle(m)||(S.contracts||[]).some(c=>c.status==='active'&&c.vid===m.id))return 'Vozidlo má iné nasadenie alebo zmluvu.';
    const df=driverFit(op,m);if(df)return df;
    if(transport.method!=='self'&&m.city!==p.city)return 'Autodomiešavač presuňte vlastnou jazdou.';
    const trip=m.city===p.city?0:Math.ceil(travelTime(route(m.city,p.city),speedOf(m))*1.5)+60;
    const end=projectWorkEnd(p,constructionStageQuote(p,ph,c,stage,{m,op}).minutes,S.t+trip);
    return calendarGuard(constructionKeys(m,op),end);
  }
  if(m.status!=='idle'||!m.city||m.siteId||m.proj||m.fieldUntil>S.t||m.hire?.until<=S.t||wearOf(m)>=110||componentIssue(m))return 'Stroj nie je dostupný alebo potrebuje servis.';
  if(!machineOperator(op,m)||op.busy||op.absent||logisticsDriver(op))return 'Vyberte voľného oprávneného strojníka.';
  if(m.city!==p.city){
    if(!machineTransportOptions(m).some(q=>!q.issue&&q.method===transport.method&&(q.method!=='own'||q.vid===transport.vid)))return 'Nevhodný spôsob prepravy.';
    if(transport.method==='own'&&(transport.did===op.id||driverFit(P(transport.did),V(transport.vid))))return 'Vyberte iného voľného vodiča prepravníka.';
  }
  const carrier=transport.method==='own'?V(transport.vid):null;
  const trip=m.city===p.city?0:transport.method==='self'?km(m.city,p.city)/Math.max(1,model(m).drive)*90:carrier?((carrier.city?km(carrier.city,m.city):0)+km(m.city,p.city))/Math.max(1,speedOf(carrier))*90+180:km(m.city,p.city)/55*60+240;
  const end=projectWorkEnd(p,constructionStageQuote(p,ph,c,stage,{m,op}).minutes,S.t+Math.ceil(trip));
  if(m.hire&&m.hire.until<end)return 'Nájom nevydrží do odhadovaného konca etapy. Predĺžte ho.';
  return calendarGuard(calMachineKeys(m.id,op.id),end)|| (m.city!==p.city&&transport.method==='own'?calendarGuard(calVehicleKeys(transport.vid,transport.did),S.t+Math.ceil(trip)): '');
}
function assignConstructionMachine(pid,i,mid,opId,transport={method:'external'}){
  const p=P_(pid),ph=p?.phases[i],m=constructionAsset(mid),op=P(opId);
  const err=constructionMachineCheck(p,ph,m,op,transport);if(err)return err;
  m.siteId=p.id;m.proj=p.id;op.busy='proj:'+p.id;
  if(m.cat==='tipper'){
    if(m.city===p.city)m.status='site';
    else startJob({kind:'site',vid:m.id,did:op.id,dest:p.city,origin:m.city,keepDriver:'proj:'+p.id,steps:[makeDrive(m.city,p.city,false,'Jazda na stavbu'),{k:'evt',e:'siteArrived'}]});
  }else{
    const r=moveMachine(mid,p.city,transport.method==='self'?{method:'self',did:op.id}:transport);
    if(r){m.siteId=null;m.proj=null;op.busy=null;return r;}
  }
  ph.res={machines:[...projectMachines(ph),{mid,op:opId}]};emit('ok',assetName(m)+' – nasadený na '+constructionStage(p,ph).n+' / '+p.n+'.');return '';
}
function releaseConstructionMachine(p,ph,mid=null){
  for(const u of projectMachines(ph).filter(u=>mid==null||u.mid===mid)){
    const m=constructionAsset(u.mid),op=P(u.op);
    for(const job of S.jobs)if((job.mid===u.mid||job.vid===u.mid)&&job.keepDriver==='proj:'+p.id)job.keepDriver=null;
    if(m?.proj===p.id){m.siteId=null;m.proj=null;if(m.status==='site')m.status='idle';}
    if(op?.busy==='proj:'+p.id&&!op.absent)op.busy=null;
  }
  const remaining=mid==null?[]:projectMachines(ph).filter(u=>u.mid!==mid);
  ph.res=remaining.length?{...ph.res,machines:remaining}:null;
}
function stopConstructionMachine(pid,i,mid=null){
  const p=P_(pid),ph=p?.phases[i];
  if(!p||p.status!=='active'||ph?.k!=='build'||!projectMachines(ph).some(u=>mid==null||u.mid===mid))return 'Etapa nemá nasadený stroj.';
  const stage=constructionStage(p,ph);if(stage)ph.autoMachineSkip=stage.i;
  releaseConstructionMachine(p,ph,mid);return '';
}
function autoConstructionMachine(p,ph,c,stage){
  if(p.paving||!c.autoEquipment||projectMachines(ph).length>=CONSTRUCTION_MAX_UNITS||ph.autoMachineSkip===stage.i||stage.done>EARTH_EPS&&S.t%15!==0)return;
  // Výlučne existujúca vlastná technika na mieste. Žiadny automatický nákup, nájom ani platený presun.
  const pool=[...S.machines,...S.vehicles].filter(m=>m.city===p.city&&!m.hire&&m.status==='idle'&&!m.proj&&!m.siteId&&constructionMachineFit(m,stage));
  const units=constructionUnits(ph),baseline=constructionStageQuote(p,ph,c,stage,units).total,candidates=[];
  for(const m of pool)for(const op of S.staff.filter(op=>constructionOperator(op,m)&&!op.busy&&!op.absent)){
    const q=constructionStageQuote(p,ph,c,stage,[...units,{m,op}]);
    if(q.total<=baseline&&!constructionMachineCheck(p,ph,m,op))candidates.push({m,op,cost:q.total});
  }
  candidates.sort((a,b)=>a.cost-b.cost||a.m.id-b.m.id||a.op.id-b.op.id);
  if(candidates.length)assignConstructionMachine(p.id,ph.i,candidates[0].m.id,candidates[0].op.id);
}
function constructionCheck(p,ph,c){
  if(!p||p.status!=='active'||ph?.k!=='build'||ph.done>=ph.qty-EARTH_EPS||ph.subQty||ph.crewId||ph.mode==='own')return 'Fáza už nie je voľná.';
  if(c&&pavingOwner(c.id,p.id))return 'Čata je rezervovaná na inej ceste.';
  if(c?.members.some(id=>foremanElsewhere(id,p)))return 'Stavbyvedúci čaty riadi inú stavbu.';
  if(!c||c.assignment)return 'Čata nie je voľná.';
  const need=constructionNeed(p,ph);
  if(CONSTRUCTION_KITS[c.kit].level<need.level)return 'Projekt vyžaduje: '+need.n+'.';
  const err=crewStaffCheck(c.members,CONSTRUCTION_KITS[c.kit],c.id);if(err)return err;
  // Do prípravy možno vstúpiť vopred; neberieme ľudí s inými budúcimi záväzkami.
  if(calList().some(x=>calLive(x)&&c.members.some(id=>x.keys.includes('p:'+id))))return 'Člen čaty má rezerváciu v kalendári.';
  return '';
}
function assignConstruction(pid,i,cid){
  const p=P_(pid),ph=p?.phases[i],c=constructionCrew(cid),err=constructionCheck(p,ph,c);
  if(err)return err;
  ph.mode='own';ph.crewId=c.id;c.assignment={pid,i};c.members.forEach(id=>P(id).busy='proj:'+pid);
  emit('ok',c.name+' – nasadená na '+p.n+'.');return '';
}
function releaseConstruction(p,ph){
  releaseConstructionMachine(p,ph);
  const c=constructionCrew(ph.crewId);
  if(c?.assignment?.pid===p.id&&c.assignment.i===ph.i){
    for(const person of crewPeople(c))if(person.busy==='proj:'+p.id&&!person.absent)person.busy=null;
    c.assignment=null;
  }
  ph.crewId=null;ph.constructionPause=null;
}
function stopConstruction(pid,i){
  const p=P_(pid),ph=p?.phases[i];
  if(!p||p.status!=='active'||!ph?.crewId)return 'Fáza nemá nasadenú čatu.';
  releaseConstruction(p,ph);ph.mode=null;return '';
}
function tickConstruction(p,ph){
  const c=constructionCrew(ph.crewId),people=c?crewPeople(c):[];
  if(!c||people.length!==c.members.length||people.some(x=>x.absent||x.busy!=='proj:'+p.id)){
    ph.constructionPause='Chýba člen čaty.';return;
  }
  const stage=constructionStage(p,ph);
  if(!stage){phaseDone(p,ph);return;}
  autoConstructionMachine(p,ph,c,stage);
  // Pomocná technika sa môže presúvať alebo servisovať; dostupné stroje a čata pracujú ďalej.
  const units=constructionActiveUnits(p,ph,stage).filter(({m})=>!fieldRepair(m,p));
  const q=constructionStageQuote(p,ph,c,stage,units),limit=concreteWorkLimit(p,ph,stage);
  const amount=Math.min(stage.end-ph.done,q.rate/PROJECT_SHIFT_MIN,constructionReadiness(p,ph).remaining,limit),fraction=amount/Math.max(EARTH_EPS,stage.end-ph.done);
  if(limit<=EARTH_EPS){ph.constructionPause='Čaká na čerstvý betón.';return;}
  if(amount<=EARTH_EPS)return;
  const material=q.material*fraction,operating=q.operating*fraction,fuel=q.fuel*fraction;
  if(S.money<material+operating+fuel){ph.constructionPause='Nedostatok hotovosti na materiál a prevádzku.';return;}
  ph.constructionPause=null;cost('materialy',material);cost('servis',operating);if(fuel)cost('palivo',fuel);p.cost+=material+operating+fuel;
  const minutes=fraction*q.minutes,eco=ecoData(p);eco.wage+=q.wage*fraction;eco.capital+=q.capital*fraction;eco.wear+=q.wear*fraction;eco.hours+=minutes/60;
  for(const person of [...people,...units.map(u=>u.op)]){projectPremium(p,person,minutes);person.wd=(person.wd||0)+minutes;person.constructionMinutes=(person.constructionMinutes||0)+minutes;const log=ph.workLog||(ph.workLog={});log[person.id]={name:person.n,minutes:(log[person.id]?.minutes||0)+minutes};}
  for(const unit of units){if(unit.m.cat==='machine')unit.m.mth+=minutes/60;else{const distance=constructionWearUnits(unit.m,minutes/60);unit.m.odo+=distance;advanceTyres(unit.m,distance,true);perfAdd('v',unit.m.id,2,distance);}perfAdd('p',unit.op.id,3,minutes/60);}
  c.hours=(c.hours||0)+minutes/60;ph.ownBuilt=(ph.ownBuilt||0)+amount;ph.done+=amount;
  if(stage.end-ph.done<=EARTH_EPS){ph.done=stage.end;releaseConstructionMachine(p,ph);emit('ok',p.n+' – '+stage.n+' dokončené.');}
  if(ph.qty-ph.done<=EARTH_EPS)phaseDone(p,ph);
}
// Vlastný výkon: cena z reálneho herného modelu techniky, ľudí, paliva,
 // mýta, manipulácie a materiálu. Ak kapacita chýba, iba označený orientačný odhad.
function projectOwnEstimate(p,ph,left=ph.qty){
  if(left<=EARTH_EPS)return {cost:0,ready:true,minutes:0};
  const fallback=(ratio)=>({cost:ph.unitSub*left*ratio,ready:false,minutes:null});
  const choices=[];
  if(ph.k==='build'){
    const need=constructionNeed(p,ph),crew=constructionCrew(ph.crewId)||constructionCrews().filter(c=>!c.assignment&&CONSTRUCTION_KITS[c.kit].level>=need.level&&!crewStaffCheck(c.members,CONSTRUCTION_KITS[c.kit],c.id)&&!calList().some(x=>calLive(x)&&c.members.some(id=>x.keys.includes('p:'+id)))).sort((a,b)=>constructionQuote(p,ph,a).total-constructionQuote(p,ph,b).total||a.id-b.id)[0];
    const q=constructionQuote(p,Math.abs(left-(ph.qty-ph.done))<EARTH_EPS?ph:{...ph,qty:left,done:0,res:null},crew);
    return {cost:q.total,ready:!!crew,minutes:q.minutes,investment:crew?0:need.price};
  }
  const freeDriver=v=>[P(v.drv),...S.staff].find(d=>d&&!driverFit(d,v)&&!calList().some(x=>calLive(x)&&x.keys.includes('p:'+d.id)));
  const freeVehicle=v=>!vehicleIssue(v)&&!winterBound(v)&&!(S.contracts||[]).some(c=>!c.dedicated&&c.status==='active'&&c.vid===v.id)&&!v.proj&&!v.siteId&&!pendOf(v.id)&&!calList().some(x=>calLive(x)&&calIntersect(calVehicleKeys(v.id),x.keys));
  if(ph.k==='dig'){
    const units=projectMachines(ph).filter(u=>!projectReleasePending(ph,u.mid)&&siteLoadingUnit(p)?.mid!==u.mid);
    const pool=units.length?units.map(u=>({m:MA(u.mid),op:P(u.op)})):S.machines.filter(m=>m.status==='idle'&&m.city&&!m.proj&&!m.siteId&&!(m.hire?.until<=S.t)&&wearOf(m)<110&&!componentIssue(m)&&machineFit(m,ph.need)&&!calList().some(x=>calLive(x)&&x.keys.includes('m:'+m.id))).map(m=>({m,op:S.staff.find(d=>machineOperator(d,m)&&!d.busy&&!d.absent&&!logisticsDriver(d)&&!calList().some(x=>calLive(x)&&x.keys.includes('p:'+d.id)))}));
    for(const {m,op} of pool)if(m&&op){
      const h=ph.unit==='m3'?left/(machineOutput(m)*siteProductivity(p)):left,minutes=h*60;
      const mobilize=!units.length&&m.city!==p.city?externalPrice(m.city,p.city,model(m).w):0;
      choices.push({cost:machineFuel(m)*h*S.diesel+ecoWear(m,h)+ecoWage(op,minutes)+ecoCapital(m,minutes)+mobilize,minutes,ready:true});
    }
  }else if(ph.k==='haul'){
    const ids=(ph.res?.tippers||[]).filter(id=>!projectReleasePending(ph,id));
    const pool=ids.length?ids.map(id=>({v:V(id),d:P(ph.res.drivers[ph.res.tippers.indexOf(id)])})):S.vehicles.filter(v=>haulTipper(v)&&freeVehicle(v)).map(v=>({v,d:freeDriver(v)}));
    for(const {v,d} of pool)if(v&&d){
      const dist=p.earthwork?.distance||12,dest=haulDestination(p),trips=ph.unit==='m3'?Math.ceil(left/tipperCapacity(v)):null;
      const kmRun=trips!=null?trips*dist*2:left*27,minutes=trips!=null?trips*(soilHandling(v).loading+soilHandling(v).unloading+(dest?4:0)+120*dist/EARTH_SPEED):left*60;
      const fuel=trips!=null?trips*dist*(fuelPerKm(v,true)+fuelPerKm(v,false)*.86)*S.diesel:kmRun*model(v).f/100*S.diesel;
      const mobilize=!ids.length&&v.city!==p.city?km(v.city,p.city)*(runCostPerKm(v,false)+ecoWear(v,1))+tollFor(v,route(v.city,p.city)):0;
      const lu=siteLoadingUnit(p),lm=MA(lu?.mid),lop=P(lu?.op),extraMinutes=lm&&trips!=null?Math.ceil(trips/2)*EARTH_LOAD:0;
      const extra=extraMinutes?machineFuel(lm)*extraMinutes/60*S.diesel+ecoWear(lm,extraMinutes/60)+ecoWage(lop,extraMinutes)+ecoCapital(lm,extraMinutes):0;
      choices.push({cost:fuel+ecoWear(v,kmRun)+(v.trl?ecoWear(T(v.trl),kmRun):0)+ecoWage(d,minutes)+ecoCapital(v,minutes)+(dest&&trips!=null?left*soilDensity*soilFee(dest):0)+mobilize+extra,minutes,ready:true});
    }
  }else if(ph.k==='material'){
    const f=projectSource(p,ph),o={eq:ph.eq,w:ph.w,from:ph.from,to:p.city,km:km(ph.from,p.city),pay:0,dh:96,materialSiteId:f?.id,materialPrice:f?sitePrice(f,ph.grade):0};
    for(const v of S.vehicles)if(freeVehicle(v)&&!calCompatible(v,o)){
      const d=freeDriver(v);if(!d)continue;
      const first=estimate(v,{...d,day:0},o),again=estimate({...v,city:p.city},{...d,day:0},o);
      // Pri starších všeobecných zdrojoch nie je nákupná cena evidovaná samostatne.
      const material=f?0:(ph.localPurchase||ph.unitSub*.55)*left;
      choices.push({cost:first.cost+again.cost*Math.max(0,left-1)+material,minutes:first.time+again.time*Math.max(0,left-1),ready:true});
    }
  }
  if(!choices.length)return fallback({dig:.64,haul:.78,material:.86}[ph.k]||1);
  return choices.sort((a,b)=>a.cost-b.cost)[0];
}
function projectComparison(p,price=p.price||p.budget||0){
  if(p.corridor)return motorwayComparison(p,price);
  let sub=0,mixed=0,own=0,investment=0,crewReady=true,ownReady=true;const details=[];
  for(const ph of p.phases){
    const a=ph.subPrice,q=projectOwnEstimate(p,{...ph,mode:null,res:null,crewId:null,done:0},ph.qty),b=ph.k==='build'?q.cost:a;
    if(ph.k==='build'){crewReady&&=q.ready;investment=Math.max(investment,q.investment||0);}
    ownReady&&=q.ready;sub+=a;mixed+=b;own+=q.cost;details.push({i:ph.i,name:ph.n,sub:a,mixed:b,own:q.cost,ready:q.ready,minutes:q.minutes});
  }
  return {price,sub,mixed,own,investment,crewReady,ownReady,details};
}
function projectPlan(p,price,options={}){
  const scenario=['sub','mixed','own'].includes(options.scenario)?options.scenario:'sub',margin=Number(options.margin??15),reserve=Number(options.reserve??10);
  if(!Number.isFinite(margin)||margin<0||margin>50||!Number.isFinite(reserve)||reserve<0||reserve>50)return null;
  const q=projectComparison(p,price),cost=q[scenario]+(p.land||0),contingency=cost*reserve/100;
  return {scenario,margin,reserve,cost,price,contingency,minPrice:Math.ceil((cost+contingency)/(1-margin/100)/100)*100,ready:scenario==='sub'||(scenario==='mixed'?q.crewReady:q.ownReady),created:S.t,phases:q.details.map(x=>({i:x.i,cost:x[scenario]}))};
}
function projectBudgetWarning(p){
  if(!p.costPlan||p.src==='own')return;
  const r=projectEconomy(p);
  if(r.risk===p.budgetRisk)return;p.budgetRisk=r.risk;
  if(r.risk==='loss'||r.risk==='low')emit('warn',p.n+': '+(r.risk==='loss'?'riziko straty':'marža pod cieľom')+' · odhad výsledku '+Math.round(r.forecastProfit)+' €, cieľ '+r.target+' %.');
}
function buildProject(type, city, opt = {}) {
  let T0 = eastIndustry[type]?{...eastIndustry[type],src:"state",n:opt.eastName}:D.PROJECTS[type];
  const roadV2=!opt.legacy&&['parkovisko','chodnik','cesta3','obchvat','dialnica','most','novyMost','tunel','obecneCesty','krizovatka','depo'].includes(type);
  if(roadV2&&['dialnica','obchvat'].includes(type))T0={...T0,n:type==='dialnica'?'Výstavba diaľničného úseku':'Výstavba obchvatu obce',phases:T0.phases.flatMap(x=>x[0]==='build'?[['material',type==='dialnica'?[20,30]:[10,16],'asphalt'],x]:[x])};
  if(roadV2&&type==='most')T0={...T0,phases:[...T0.phases.filter(x=>x[0]!=='build'),...T0.phases.filter(x=>x[0]==='build')]};
  const phases = T0.phases.map(([k, q, x], i) => {
    const qty = rint(q[0], q[1]);
    const ph = { i, k, qty, done: 0, transit: 0, mode: null };
    if (k === 'dig') { ph.need = x; ph.unitSub = Math.round(D.PHASE.dig.sub * (0.95 + rnd() * 0.2)); ph.subDays = Math.ceil(qty / 9) + 1; ph.n = 'Výkopové a zemné práce'; }
    if (k === 'haul') { ph.unitSub = Math.round(D.PHASE.haul.sub * (0.95 + rnd() * 0.2)); ph.subDays = Math.ceil(qty / 18) + 1; ph.n = 'Odvoz zeminy a návoz kameniva'; }
    if (k === 'material') {
      const m = D.MATERIALS[x]; ph.mat = x; ph.eq = m[1]; ph.w = rint(m[2][0], m[2][1]);
      ph.from = pick(D.MAT_SOURCES[x].filter(c => c !== city).concat(D.MAT_SOURCES[x].length === 1 ? [] : []));
      ph.unitSub = round(190 + km(ph.from, city) * 2.7, 10); ph.subDays = 2; ph.n = `${m[0]} z ${cn(ph.from)}`;
    }
    if (k === 'build') { ph.unitSub = round(x * (0.92 + rnd() * 0.2), 10); ph.subDays = qty; ph.n = T0.src === 'state' ? 'Stavebné práce – betonáž, asfaltovanie, osadenie' : T0.src === 'own' ? 'Hrubá stavba a dokončovacie práce' : 'Stavebné práce'; }
    ph.subPrice = ph.unitSub * qty + (k === 'dig' ? 350 : 0);
    return ph;
  });
  const est = phases.reduce((a, ph) => a + ph.subPrice, 0);
  const project = { id: nid(), type, src: T0.src, n: T0.n, city, phases, est, status: 'offer', cost: 0, billed: 0, weekend: false };
  if(opt.legacy)return project; if(roadV2)project.roadV2=true; enableEarthwork(project); initProjectMaterials(project); if(T0.localBuild)initLocalBuild(project); return project;
}
function genClientProject() {
  const keys = Object.keys(D.PROJECTS).filter(k => D.PROJECTS[k].src === 'client'&&!D.PROJECTS[k].micro);
  const type = pick(keys), T0 = D.PROJECTS[type], city = wCity();
  const p = buildProject(type, city);
  p.client = pick(['Rodina ', 'Obec ', 'Firma ']) === 'Obec ' ? 'Obec ' + cn(city) : clientName(city);
  p.price = round(p.est * (1.18 + rnd() * 0.17) * repMult(), 100);
  p.days = rint(T0.days[0], T0.days[1]);
  p.exp = S.t + rint(1440, 3 * 1440);
  S.market.projects.push(p);
}
const railAuthority=c=>'Správa železničnej infraštruktúry – '+cn(c);
const STATE_CLIENTS = {busStop:c=>'Mesto '+cn(c),railStation:railAuthority,railBed:railAuthority,railPlatform:railAuthority,krizovatka:c=>'Mesto '+cn(c),stanica:c=>'Mestský dopravný podnik '+cn(c),protipovoden:c=>'Správa povodia – '+cn(c),obecneCesty:c=>'Mesto '+cn(c), tunel: () => 'Národná diaľničná spoločnosť', novyMost: c => 'Správa ciest ' + KRAJ_N[CITY[c].kraj], chodnik: c => 'Mesto ' + cn(c), cesta3: c => 'Správa ciest ' + KRAJ_N[CITY[c].kraj], most: c => 'Správa ciest ' + KRAJ_N[CITY[c].kraj], obchvat: () => 'Slovenská správa ciest', dialnica: () => 'Národná diaľničná spoločnosť' };
const KRAJ_N = { BA: 'Bratislavského kraja', TT: 'Trnavského kraja', NR: 'Nitrianskeho kraja', TN: 'Trenčianskeho kraja', ZA: 'Žilinského kraja', BB: 'Banskobystrického kraja', PO: 'Prešovského kraja', KE: 'Košického kraja' };
const PUBLIC_TRANSIT=['busStop','railPlatform','stanica','railBed','railStation'];
function fillPublicMarket(){
  S.publicMarketV2=true;
  const list=S.market.tenders;
  for(const key of PUBLIC_TRANSIT)if(!list.some(p=>p.type===key)&&list.length<15)genTender(key);
  while(list.length<12)genTender();
}
// Modelový investičný program. Trvalé identifikátory sú súčasťou uložených kariér.
const EAST = [
  {id:'d1mi',group:'D1 · Ukrajina',city:'KE',to:'MI',via:[21.655,48.705],type:'dialnica',n:'D1 Košice – Michalovce'},
  {id:'d1so',group:'D1 · Ukrajina',city:'MI',to:'SO',type:'dialnica',n:'D1 Michalovce – Sobrance',needs:['d1mi']},
  {id:'d1ua',group:'D1 · Ukrajina',city:'SO',border:[22.3853,48.6797],type:'dialnica',n:'D1 Sobrance – hranica UA pri Vyšnom Nemeckom',needs:['d1so']},
  {id:'mi',group:'D1 · Ukrajina',city:'MI',type:'eastHub',n:'Logistické centrum Zemplín pri D1',needs:['d1ua'],dest:['KE','PO','SO']},
  {id:'ke',group:'D1 · Ukrajina',city:'KE',type:'eastAuto',n:'Výstavba automobilky Košice-východ',needs:['mi'],dest:['MI','HE']},
  {id:'r4sk',group:'R4 · Poľsko',city:'PO',to:'SK',via:[21.487,49.116],type:'dialnica',n:'R4 Prešov – Svidník cez Giraltovce'},
  {id:'r4pl',group:'R4 · Poľsko',city:'SK',border:[21.7106,49.4011],type:'dialnica',n:'R4 Svidník – hranica PL pri Vyšnom Komárniku',needs:['r4sk']},
  {id:'sk',group:'R4 · Poľsko',city:'SK',type:'eastHub',n:'Prekladisko Dukla pri R4',needs:['r4pl','skWater'],dest:['RZE','PO','SP']},
  {id:'sbRoad',group:'Okolie Prešova',city:'SB',type:'obecneCesty',n:'Sabinov – prístup do priemyselnej zóny'},
  {id:'heRoad',group:'Okolie Prešova',city:'HE',type:'krizovatka',n:'Humenné – križovatka pri priemyselnom parku'},
  {id:'skWater',group:'Okolie Prešova',city:'SK',type:'protipovoden',n:'Svidník – odvodnenie plôch pri budúcom prekladisku'},
  {id:'spRoad',group:'Okolie Prešova',city:'SP',type:'cesta3',n:'Stropkov – obnova privádzača k Svidníku'},
  {id:'mlRoad',group:'Okolie Prešova',city:'ML',type:'most',n:'Medzilaborce – most na prístupe k nákladisku'},
  {id:'sb',group:'Okolie Prešova',city:'SB',type:'eastHub',n:'Distribučný sklad Šariš',needs:['sbRoad'],dest:['PO','KE','BJ']},
  {id:'he',group:'Okolie Prešova',city:'HE',type:'eastHub',n:'Logistický park Humenné',needs:['heRoad','d1mi'],dest:['MI','KE','ML']},
  {id:'sp',group:'Okolie Prešova',city:'SP',type:'eastHub',n:'Stropkov – sklad pre severný koridor',needs:['spRoad','sk'],dest:['SK','PO','RZE']},
  {id:'ml',group:'Okolie Prešova',city:'ML',type:'eastHub',n:'Medzilaborce – regionálne prekladisko',needs:['mlRoad','sp'],dest:['SP','HE','SK']},
  {id:'parts',group:'Priemysel',city:'HE',type:'eastParts',n:'Humenné – výroba dielov pre automobilku',needs:['he','ke'],dest:['KE']}
];
const eastById=new Map(EAST.map(x=>[x.id,x]));
const eastIndustry={
  refinery:{days:[210,250],minRep:83,minMachines:2,phases:[['dig',[280,350],'excavator'],['haul',[290,380]],['material',[36,46],'gravel'],['material',[38,55],'concrete'],['material',[55,68],'steel'],['material',[24,32],'pallets'],['build',[80,96],31500]]},
  eastHub:{days:[65,95],minRep:65,minMachines:1,phases:[['dig',[65,90],'excavator'],['haul',[55,80]],['material',[10,15],'gravel'],['material',[8,12],'concrete'],['material',[8,12],'steel'],['build',[18,25],6700]]},
  eastAuto:{days:[160,220],minRep:85,minMachines:2,phases:[['dig',[340,470],'excavator'],['haul',[310,450]],['material',[38,55],'gravel'],['material',[35,50],'concrete'],['material',[40,60],'steel'],['material',[18,26],'pallets'],['build',[65,85],24500]]},
  eastParts:{days:[90,130],minRep:75,minMachines:1,phases:[['dig',[110,160],'excavator'],['haul',[100,135]],['material',[15,22],'concrete'],['material',[18,26],'steel'],['material',[10,16],'pallets'],['build',[30,45],10500]]}
};
function eastRoad(p){
  const x=eastById.get(p.eastId);
  if(!x||!x.to&&!x.border)return null;
  const a=G.cityNode[x.city],b=x.to?G.cityNode[x.to]:G.graph.n.findIndex(pt=>hv(pt,x.border)<.1);
  if(b==null||b<0)throw new Error('Chýba hraničný uzol '+x.id);
  const pts=[G.graph.n[a],...(x.via?[x.via]:[]),G.graph.n[b]];
  const len=pts.slice(1).reduce((sum,pt,i)=>sum+hv(pts[i],pt),0);
  syncRoadNetwork();
  const old=spt(a).dist[b];
  return {kind:'dialnica',from:x.city,to:x.to||null,pts,len,previous:Number.isFinite(old)?old:len,boost:1.24,newEdge:[a,b,len,2,x.n.split(' ')[0],pts,'SK']};
}
function eastBoard(){
  const state=S.east;
  return EAST.map(x=>{
    const built=state.built[x.id],rival=state.rivals[x.id],offer=state.offers.find(p=>p.eastId===x.id);
    const active=S.projects.find(p=>p.eastId===x.id&&p.status==='active');
    const missing=(x.needs||[]).filter(k=>!state.built[k]).map(k=>eastById.get(k).n);
    return {...x,built,rival,active,offer,missing};
  });
}
function eastRefresh(){
  S.east??={built:{},rivals:{},offers:[]};
  const state=S.east;
  for(const p of S.projects)if(p.eastId&&p.status==='done'&&!state.built[p.eastId])
    state.built[p.eastId]={pid:p.id,opened:p.done};
  for(const x of eastBoard()){
    if(x.built||x.active||x.rival||x.offer||x.missing.length)continue;
    genTender(x.type,x);
  }
}
function eastFreight(){
  for(const x of EAST){
    if(!x.dest||!S.east.built[x.id])continue;
    if(S.market.orders.some(o=>o.eastId===x.id&&o.exp>S.t))continue;
    const inbound=x.type==='eastAuto',parts=inbound||x.type==='eastParts';
    const target=pick(x.dest),from=inbound?target:x.city,to=inbound?x.city:target;
    const cargo=D.CARGO.find(c=>c.id===(parts?'auto':'pallets'));
    if(!publishFreight(cargo,null,from,to,isForeign(to),null))continue;
    const o=S.market.orders.at(-1);
    o.eastId=x.id;o.client=x.n;o.title=(parts?'Autodiely':'Paletový tovar')+' · '+cn(x.city)+' – '+(parts?'automobilový priemysel':'logistika');
  }
}
function tickEast(){
  const state=S.east;
  if(!state)return;
  let changed=false;
  for(const t of state.offers.slice()){
    if(S.t<t.bidUntil)continue;
    if(!t.myBid){t.bidUntil=S.t+7*1440;continue;}
    state.offers=state.offers.filter(o=>o!==t);
    resolveTender(t);
    if(!S.tenderResults[0].won){
      const winner=S.tenderResults[0];
      const contract=S.competitors?.find(c=>c.id===winner.rivalId)?.living?.projects.find(p=>p.id===t.id);
      state.rivals[t.eastId]={id:t.id,n:t.n,type:t.type,city:t.city,eastId:t.eastId,company:winner.rivalName,end:contract?.end??(S.t+t.days*1440)};
    }
    changed=true;
  }
  for(const [key,r] of Object.entries(state.rivals)){
    if(S.t<r.end)continue;
    openInfrastructure(r);
    state.built[key]={pid:r.id,opened:S.t,company:r.company};
    delete state.rivals[key];changed=true;
    emit('info',r.company+' odovzdáva stavbu '+r.n+'.');
  }
  if(changed||S.t%180===0)eastRefresh();
  if(changed||S.t%360===0)eastFreight();
}
// Modelové celoštátne zmluvy. Jediný projekt vlastní vždy len rozpracovanú etapu.
const MOTORWAYS=[
  {key:'north',code:'D1',name:'D1 sever · Košice – Bratislava',cities:['KE','PO','PP','LM','RK','ZA','PB','TN','TT','BA']},
  {key:'south',code:'JH',name:'Južná spojka · Košice – Bratislava',cities:['KE','RV','RS','LC','ZV','ZH','NR','GA','SC','BA']},
  {key:'sk-d4',code:'D4',name:'SK · D4/D1 · Napojenie obchvatu Bratislavy smer Senec',cities:['BA','SC']},
  {key:'cz-d1',code:'D1',name:'CZ · D1 · Modernizácia Praha – Brno',cities:['PRG','JIH','BRN']},
  {key:'cz-d5',code:'D5',name:'CZ · D5 · Rozšírenie Praha – Plzeň',cities:['PRG','PLZ']},
  {key:'pl-a4',code:'A4',name:'PL · A4 · Rekonštrukcia Katovice – Krakov',cities:['KAT','KRK'],client:'Diaľničná správa · Poľsko'},
  {key:'at-a1',code:'A1',name:'AT · A1 · Modernizácia Linz – Salzburg',cities:['LNZ','SZG'],client:'Diaľničná správa · Rakúsko'},
  {key:'hu-m1',code:'M1',name:'HU · M1 · Rozšírenie Budapešť – Győr',cities:['BUD','GYR'],client:'Diaľničná správa · Maďarsko'}
];
function motorwayOffer(route){
  const built=infrastructureList().filter(r=>r.corridor===route.key);
  const stages=route.cities.slice(0,-1).map((city,i)=>{
    if(built.some(r=>r.from===city&&r.to===route.cities[i+1]))return null;
    const to=route.cities[i+1],q=buildProject('dialnica',city);
    // Externá obaľovňa má kapacitu 500 t vrátane rezervácií.
    const asphalt=q.phases.find(ph=>ph.mat==='asphalt');
    asphalt.qty=Math.min(asphalt.qty,Math.floor(400/asphalt.w));
    asphalt.subPrice=asphalt.qty*asphalt.unitSub;
    const build=q.phases.find(ph=>ph.k==='build');
    build.qty=build.subDays=48+Math.min(14,Math.round(km(city,to)/6));
    build.unitSub=26000;build.subPrice=build.qty*build.unitSub;
    build.n='Diaľničné teleso, vozovka a sprevádzkovanie';
    const est=q.phases.reduce((v,ph)=>v+ph.subPrice,0);
    return {id:q.id,city,to,n:cn(city)+' – '+cn(to),phases:q.phases,earthwork:q.earthwork,est};
  }).filter(Boolean);
  if(!stages.length)return null;
  const id=nid(),est=stages.reduce((v,x)=>v+x.est,0);
  const p={id,type:'dialnica',src:'state',roadV2:true,n:route.name,client:route.client||(countryOf(route.cities[0])==='CZ'?'Ředitelství silnic a dálnic':'Národná diaľničná spoločnosť'),
    no:'VO-'+route.code+'-'+id,status:'offer',cost:0,billed:0,weekend:false,days:1095,minRep:85,minMachines:2,
    est,budget:Math.ceil(est*1.72/10000)*10000,bidUntil:S.t+14*1440,
    corridor:{key:route.key,code:route.code,stages,index:0}};
  loadMotorwayStage(p,0);
  return p;
}
function loadMotorwayStage(p,index){
  const x=p.corridor.stages[index],shift=p.earthwork?.shift;
  p.corridor.index=index;p.city=x.city;p.phases=x.phases;p.earthwork=x.earthwork;
  delete x.phases;delete x.earthwork;
  if(shift)p.earthwork.shift=shift;
}
function motorwayOffers(){
  if(!S.motorways)S.motorways={offers:[],retry:{}};
  const m=S.motorways;
  for(const route of MOTORWAYS){
    if(m.retry[route.key]>S.t||m.offers.some(x=>x.corridor.key===route.key)||
      S.projects.some(x=>x.corridor?.key===route.key&&['active','done'].includes(x.status)))continue;
    const offer=motorwayOffer(route);
    if(offer)m.offers.push(offer);
  }
  return m.offers;
}
function tickMotorways(){
  const m=S.motorways;if(!m)return;
  for(const p of m.offers.slice())if(S.t>=p.bidUntil){
    m.offers=m.offers.filter(x=>x!==p);
    if(p.myBid)resolveTender(p);
    if(p.status!=='active')m.retry[p.corridor.key]=S.t+(p.myBid?30:1)*1440;
  }
  if(S.t%1440===0)motorwayOffers();
}
function motorwayRoad(p){
  const c=p.corridor,x=c.stages[c.index],a=G.cityNode[x.city],b=G.cityNode[x.to];
  const old=route(x.city,x.to),stride=Math.max(1,Math.ceil(old.pts.length/10));
  const pts=old.pts.filter((pt,i)=>i===old.pts.length-1||i%stride===0);
  const len=pts.slice(1).reduce((sum,pt,i)=>sum+hv(pts[i],pt),0);
  return {kind:'dialnica',from:x.city,to:x.to,pts,len,previous:old.len,boost:1.24,
    newEdge:[a,b,len,2,c.code,pts,countryOf(x.city)],corridor:c.key,section:c.index};
}
function openMotorwayStage(p){
  const c=p.corridor,x=c.stages[c.index];
  if(x.opened!=null)return;
  x.opened=S.t;
  S.infrastructure||=[];
  if(!S.infrastructure.some(r=>r.corridor===c.key&&r.from===x.city&&r.to===x.to))
    S.infrastructure.push({...p.roadPlan,pid:x.id,projectId:p.id,name:c.code+' · '+x.n,opened:S.t});
  emit('ok',c.code+' · '+x.n+' je otvorený pre dopravu.');
}
function advanceMotorway(p){
  const c=p.corridor,x=c.stages[c.index];
  openMotorwayStage(p);
  if(c.index===c.stages.length-1)return false;
  const amount=publicProjectFinance(p).available;
  if(amount>0)billPublicProject(p.id,amount);
  x.completed=p.phases;
  for(const r of S.management?.requests||[])if(r.pid===p.id&&r.status==='pending'){r.status='obsolete';r.closed=S.t;}
  loadMotorwayStage(p,c.index+1);voPlants(p);
  p.roadPlan=motorwayRoad(p);
  emit('info',p.n+' · etapa '+(c.index+1)+'/'+c.stages.length+' · '+c.stages[c.index].n+'. Vyberte vlastné kapacity alebo subdodávky.');
  return true;
}
function contractedPhases(p){
  return p.corridor?[...p.corridor.stages.flatMap(x=>x.completed||[]),...p.phases]:p.phases;
}
function motorwayComparison(p,price){
  const c=p.corridor,details=[];
  let investment=0,crewReady=true,ownReady=true,sub=0,mixed=0,own=0;
  for(const [i,x] of c.stages.entries()){
    const stage={...p,corridor:null,city:x.city,phases:x.phases||x.completed||p.phases,earthwork:x.earthwork||p.earthwork};
    const q=projectComparison(stage,price);
    investment=Math.max(investment,q.investment);crewReady&&=q.crewReady;ownReady&&=q.ownReady;
    sub+=q.sub;mixed+=q.mixed;own+=q.own;
    details.push({i,name:x.n,sub:q.sub,mixed:q.mixed,own:q.own,ready:q.ownReady});
  }
  return {price,sub,mixed,own,investment,crewReady,ownReady,details};
}
function genTender(requested,east=null,regional=false) {
  const keys = Object.keys(D.PROJECTS).filter(k => D.PROJECTS[k].src === 'state');
  const open=S.market.tenders.filter(p=>!p.myBid);
  const missing=keys.filter(k=>!open.some(p=>p.type===k));
  const type=requested||PUBLIC_TRANSIT.find(k=>missing.includes(k))||pick(missing.length?missing:keys);
  const T0=eastIndustry[type]||D.PROJECTS[type],city=east?east.city:type.startsWith('rail')?pick(railCities().filter(c=>countryOf(c)==='SK')):wCity();
  const p = buildProject(type, city,{eastName:east?.n});
  if(east){
    p.eastId=east.id;p.n=east.n;
    if(eastIndustry[type])p.phases.at(-1).n=type==='eastHub'?'Základy, montáž skladu a nakladacích rámp':'Výrobné haly, montáž liniek a skúšobná prevádzka';
  }
  if(type==='railBed')p.phases.at(-1).n='Odvodnenie, profilácia a zhutnenie železničného spodku';
  if(type==='railPlatform')p.phases.at(-1).n='Betonáž a montáž nástupišťa';
  if(type==='busStop')p.phases.at(-1).n='Nástupná plocha a montáž prístreškov';
  if(type==='railStation')p.phases.at(-1).n='Staničná budova a prístupové plochy';
  p.client = eastIndustry[type]?'Rozvojový park – '+cn(city):STATE_CLIENTS[type](city);
  p.budget = Math.ceil(p.est * (1.53 + rnd() * .09) / 1000)*1000;
  p.days = rint(T0.days[0], T0.days[1]);
  p.minRep = T0.minRep || 0; p.minMachines = T0.minMachines || 0;
  p.bidUntil = S.t + rint(2, 4) * 1440;
  p.no = 'VO-' + new Date(START).getUTCFullYear() + '/' + String(p.id).padStart(4, '0');
  if(regional){
    delete p.eastId;p.investment=east.id;p.bidUntil=S.t+7*1440;p.client='Regionálna rozvojová agentúra · '+cn(east.region);
    p.phases.at(-1).n=REGION_SECTORS[east.sector].phase;investmentState().offers.push(p);
  }else if(east){p.bidUntil=S.t+7*1440;S.east.offers.push(p);}
  else S.market.tenders.push(p);
}
function acceptProject(id,options=null) {
  const p = S.market.projects.find(x => x.id === id); if (!p||p.exp<=S.t) return 'Ponuka už nie je k dispozícii.';
  if(p.small&&!p.small.won)return 'Najprv vyhrajte ponuku v Malé zákazky.';
  options=options||p.localBuild?.plan||null;const plan=options?projectPlan(p,p.price,options):null;if(options&&!plan)return 'Neplatný cieľ marže alebo rezerva.';
  if(options?.paving){
    const err=roadCheck(p,options.paving);if(err)return err;
    roadApply(p,options.paving);
  }
  if(plan)p.costPlan=plan;
  S.market.projects = S.market.projects.filter(x => x !== p);
  enableEarthwork(p); activate(p, p.price);
  const adv = round(p.price * 0.3, 1);
  post('trzby-projekty', `Záloha 30 % – ${p.n}, ${p.client}`, adv); perfAdd('k', 'projekty', 0, adv); perfAdd('k', 'projekty', 1, 1); p.billed += adv;
  emit('ok', `Prijatý projekt ${p.n} (${cn(p.city)}). Termín ${fmtT(p.deadline)}. Záloha ${adv.toLocaleString('sk-SK')} €.`);
  return '';
}
function activate(p, price) {
  S.projects = S.projects || [];
  p.status = 'active'; p.price = price; p.accepted = S.t;p.economy=ecoNew();
  if(p.src==='state'){p.publicContract={original:price,baseline:p.billed||0,amendments:[]};p.roadPlan=planInfrastructure(p);}
  p.deadline = p.days ? S.t + p.days * 1440 : null;
  S.projects.push(p);
}
// Position reflects turnover. On-time delivery is the evidence for construction quality.
function tenderProfile(p,board=ranking()){
  const jobs=(S.projects||[]).filter(x=>['client','state'].includes(x.src)&&['done','failed'].includes(x.status)).sort((a,b)=>(a.done||0)-(b.done||0)).slice(-20);
  let onTime=0,similar=0,late=0,failed=0;
  for(const x of jobs){
    if(x.status==='failed'){failed++;continue;}
    if(x.deadline!=null&&x.done>x.deadline){late++;continue;}
    onTime++;if(x.type===p.type)similar++;
  }
  const pos=board.find(x=>x.me)?.pos||board.length||1;
  return {rep:S.rep,pos,onTime,similar,late,failed,
    equipment:Math.min(10,8-Math.min(4,p.minMachines||0)+S.machines.filter(m=>!m.hire).length*2+S.vehicles.filter(haulTipper).length),
    deadlines:Math.max(0,Math.min(10,7+onTime-late-2*failed)),
    finance:Math.max(0,Math.min(5,Math.round(S.money/Math.max(1,p.budget*.02)))),refs:Math.max(0,Math.min(15,7+Math.min(8,onTime*1.35+similar*.65)-late*1.5-failed*3))};
}
const VO_ROLES={scout:['Špecialista VO',1800],budget:['Rozpočtár',2200],prep:['Prípravár stavieb',2100],legal:['Zmluvný manažér',2400],director:['Riaditeľ divízie',3600]};
const VO_CIVIC=[
 ['Nemocnica','BA','bytovy','Operačné sály a zdravotnícke rozvody'],
 ['Školský areál','PO','bytovy','Učebne, telocvičňa a kolaudácia'],
 ['Mestské nájomné byty','KE','bytovy','Bytové jadrá a dokončovacie práce'],
 ['Vodovod a kanalizácia','ZA','protipovoden','Pokládka potrubia a tlakové skúšky'],
 ['Priehrada','BB','protipovoden','Hrádza a bezpečnostný prepad'],
 ['Obnova cesty I. triedy','TN','cesta3','Výmena vozovky a značenia'],
 ['Obnova cesty II. triedy','TT','cesta3','Sanácia podložia a asfaltovanie'],
 ['Letná údržba ciest','NR','cesta3','Opravy výtlkov a čistenie krajníc']
];
function voState(){
  return S.vo??={watch:{},draft:{},staff:{},civic:[],retry:{},policy:{mode:'off',country:'all',min:500000,max:50000000,margin:20,limit:3,cash:2000000,own:false,security:'cash'}};
}
function voList(){
  return [...S.market.tenders,...(S.east?.offers||[]),...(S.motorways?.offers||[]),...(S.airBoard?.offers||[]),...(S.investments?.offers||[]),...voState().civic];
}
function voOpen(){
  motorwayOffers();airportOffers();investmentRefresh();
  const v=voState();
  VO_CIVIC.forEach(([name,city,type,work],i)=>{
    if(v.retry[i]>S.t||v.civic.some(p=>p.civic===i)||S.projects.some(p=>p.civic===i&&p.status==='active'))return;
    const p=buildProject(type,city),factor=[5,3,2,2,6,3,2,1][i];
    for(const ph of p.phases){
      ph.qty*=factor;ph.subPrice*=factor;ph.subDays*=factor;
    }
    p.phases.at(-1).n=work;
    const est=p.phases.reduce((a,x)=>a+x.subPrice,0);
    v.civic.push({...p,src:'state',civic:i,n:name+' · '+cn(city),client:'Verejný investor · '+cn(city),no:'VO-M-'+p.id,est,budget:Math.ceil(est*1.6/1000)*1000,days:factor*120,minRep:40+factor*5,minMachines:factor>2?2:1,bidUntil:S.t+(4+i)*1440});
  });
  const list=voList();
  for(const p of list)p.voStart??=S.t;
  return list;
}
function voSecurity(price,method='cash',share=1){
  const amount=round(price*.02*share,10),held=voList().reduce((a,p)=>a+(p.security?.method==='line'?p.security.amount:0),0);
  const limit=voState().line||0;
  const fee=money2(amount*(method==='cash'?0:method==='line' ? .01 : .015));
  return {method,amount,fee,deposit:method==='cash'?amount:0,limit,held};
}
function voTeam(p,ids=[]){
  if(!Array.isArray(ids)||ids.length>2||new Set(ids).size!==ids.length)return null;
  const firms=ids.map(id=>SUB_PARTNERS.find(f=>f.id===id));
  if(firms.some(f=>!f||!p.phases.some(ph=>f.k.includes(ph.k))||subCapacity(f.id)>=f.cap))return null;
  return {ids:[...ids],share:[1,.7,.55][ids.length],refs:firms.reduce((n,f)=>n+f.rep/100,0)};
}
function voCheck(p){
  if(STATE_LVL[p.type]&&!unlocked(STATE_LVL[p.type]))return lockMsg(STATE_LVL[p.type]);
  if(S.rep<p.minRep)return 'Potrebná reputácia '+p.minRep+' %';
  if(S.machines.filter(m=>!m.hire).length<p.minMachines)return 'Vlastné stroje · min. '+p.minMachines;
  return '';
}
function voAnalyse(p,price){
  const q=projectComparison(p,price),weather=roadFactor(CITY[p.city].kraj);
  const trucks=S.vehicles.filter(v=>haulTipper(v)&&projectVehicleAvailable(v)&&!busyForQueue(v)&&!contractBound(v));
  const drivers=new Set();
  for(const v of trucks){
    const d=[P(v.drv),...S.staff].find(x=>x&&!drivers.has(x.id)&&!x.busy&&!driverFit(x,v)&&!calList().some(z=>calLive(z)&&calIntersect(calVehicleKeys(v.id,x.id),z.keys)));
    if(d)drivers.add(d.id);
  }
  const plants=p.phases.filter(ph=>ph.k==='material').map(ph=>{
    const o=sourceOptions(p,ph).filter(o=>o.own).sort((a,b)=>a.distance-b.distance)[0];
    if(!o)return null;
    const f=materialSite(o.id);
    return {...o,i:ph.i,name:f.name,rate:plantPlan(f).rate,stock:availableMaterial(f,o.grade),need:ph.qty*ph.w};
  }).filter(Boolean);
  const stages=p.corridor?p.corridor.stages.map(x=>x.phases||p.phases):[p.phases];
  const rows=['own','mixed','sub'].map(k=>{
    const ready=k==='own'?q.ownReady&&(!p.phases.some(ph=>ph.k==='haul')||drivers.size>0):k==='mixed'?q.crewReady:true;
    const days=Math.ceil(stages.reduce((n,phases)=>n+phases.reduce((d,ph)=>{
      const own=k==='own'||k==='mixed'&&ph.k==='build';
      const minutes=own&&!p.corridor?q.details[ph.i]?.minutes:null;
      return d+(minutes!=null?minutes/480:Math.max(1,ph.subDays||1));
    },0),0)/weather.spd);
    return {k,ready,days,cost:q[k],capital:Math.max(0,Math.ceil(q[k]*Math.min(1,30/days)-price*.1))};
  });
  return {rows,plants,trucks:trucks.length,drivers:drivers.size,weather:weather.w?.n||"—",recommended:rows.filter(r=>r.ready&&r.days<=p.days).sort((a,b)=>a.cost-b.cost)[0]?.k};
}
function voPlants(p){
  if(!p.preferPlant)return;
  for(const ph of p.phases)if(ph.k==='material'){
    const o=sourceOptions(p,ph).find(x=>x.own&&x.stock>0);
    if(o)setProjectSupplier(p.id,ph.i,o.id,o.grade);
  }
}
function voSet(policy){
  if(!['off','review','auto'].includes(policy.mode)||!['all','SK','CZ','PL','AT','HU','eu'].includes(policy.country)||!['cash','bank','line'].includes(policy.security)||
    !['min','max','margin','cash','limit'].every(k=>Number.isSafeInteger(policy[k])&&policy[k]>=0)||policy.max<policy.min||policy.margin>50||!policy.limit)return 'Skontrolujte rozsah cien, rezervu, limit a maržu (0–50 %).';
  voState().policy={...policy};return '';
}
function voAction(key,id){
  const v=voState();
  if(key==='watch'){if(v.watch[id])delete v.watch[id];else v.watch[id]=true;}
  if(key==='role'&&Object.hasOwn(VO_ROLES,id)){
    if(v.staff[id])delete v.staff[id];
    else{
      const fee=VO_ROLES[id][1];
      if(S.money<fee)return 'Chýbajú peniaze na prvých 30 dní.';
      post('mzdy',VO_ROLES[id][0],-fee);v.staff[id]=S.t+43200;
    }
  }
  if(key==='line'&&!v.line){
    if(S.money<5000)return 'Chýba 5 000 € na zriadenie rámca.';
    post('zabezpeka','Zriadenie záručného rámca',-5000);v.line=2000000;
  }
  return '';
}
function voSettle(p){
  if(!p.team||p.team.settled)return;
  p.team.settled=true;
  const result=p.billed-projectEconomy(p).cost;
  p.team.transfer=money2(result*(1-p.team.share));
  for(const m of p.team.members)m.transfer=money2(result*m.share);
  post('trzby-projekty','Vyrovnanie združenia · '+p.no,-p.team.transfer);
  ecoData(p).other+=p.team.transfer;
}
function voTick(){
  const v=S.vo;if(!v)return;
  for(const p of v.civic.slice())if(p.bidUntil<=S.t){
    v.civic=v.civic.filter(x=>x!==p);v.retry[p.civic]=S.t+14400;resolveTender(p);
  }
  if(S.t%60)return;
  for(const [id,due] of Object.entries(v.staff))if(due<=S.t){
    const [name,pay]=VO_ROLES[id];
    if(S.money<pay){delete v.staff[id];emit('warn',name+' · chýba mzda, spolupráca skončila.');}
    else{post('mzdy',name,-pay);v.staff[id]+=43200;}
  }
  const rules=v.policy,staff=v.staff;
  const offers=staff.scout&&S.t%1440===0?voOpen():voList();
  const current=new Set(offers.map(p=>String(p.id)));
  for(const map of [v.watch,v.draft])for(const id of Object.keys(map))if(!current.has(id))delete map[id];
  for(const p of offers){
    if(p.myBid||p.bidUntil<=S.t)continue;
    const left=p.bidUntil-S.t;
    if(v.watch[p.id]||v.draft[p.id]){
      const mark=[120,1440,10080].find(t=>left<=t);
      if(mark&&mark!==(p.voMark||0)){emit('warn',p.n+' · uzávierka '+fmtT(p.bidUntil));p.voMark=mark;}
    }
    if(!staff.scout||rules.mode==='off'||p.budget<rules.min||p.budget>rules.max||rules.country!=='eu'&&!(rules.country==='all'?['SK','CZ'].includes(countryOf(p.city)):countryOf(p.city)===rules.country)||voCheck(p))continue;
    v.watch[p.id]=true;
    if(!staff.budget||v.draft[p.id]&&!v.draft[p.id].auto||S.t%360!==0)continue;
    if(v.draft[p.id]?.auto)delete v.draft[p.id];
    const price=round(p.budget*.9,100),a=voAnalyse(p,price);
    const k=staff.prep?a.recommended:a.rows.find(x=>x.k==='sub'&&x.days<=p.days)?.k;
    if(!k||rules.own&&!a.plants.some(x=>x.stock>0))continue;
    const row=a.rows.find(x=>x.k===k),sec=voSecurity(price,rules.security);
    if(price-row.cost*1.1-sec.fee<price*rules.margin/100)continue;
    const draft={price,scenario:k,margin:rules.margin,reserve:10,security:rules.security,prefer:rules.own,auto:true};
    v.draft[p.id]=draft;
    if(rules.mode!=='auto')continue;
    if(!Object.keys(VO_ROLES).every(id=>staff[id])){draft.reason='Neúplný tím VO';continue;}
    const live=S.projects.filter(x=>x.status==='active'),pending=offers.filter(x=>x.myBid);
    if(live.length+pending.length>=rules.limit||k!=='sub'&&(live.length||pending.length)){
      draft.reason='Limit alebo súbeh kapacít';continue;
    }
    if(S.money-sec.deposit-sec.fee-row.capital-pending.reduce((n,x)=>n+(x.voCapital||0),0)<rules.cash){draft.reason='Nedostatočná rezerva';continue;}
    const err=bid(p.id,price,draft);
    if(!err)p.voCapital=row.capital;
    else draft.reason=err;
  }
  if(staff.legal)for(const p of S.projects)if(p.status==='active'&&p.src==='state'&&p.deadline-S.t<=10080&&p.legalNotice!==p.deadline){
    emit('warn',p.n+' · termín '+fmtT(p.deadline)+'. Skontrolujte dodatky a možné sankcie.');p.legalNotice=p.deadline;
  }
}

function tenderScore(p,price,profile=tenderProfile(p)){
  const cost=money2(Math.max(0,30-Math.max(0,(price-round(p.budget*.85,100))/p.budget)*100));
  const reliability=money2(Math.max(0,Math.min(100,profile.rep))*.15);
  const references=money2(Math.min(30,profile.refs*2+(p.team?.refs&&profile.onTime!=null?p.team.refs:0)));
  const position=Math.max(0,6-profile.pos);
  const equipment=profile.equipment??Math.min(10,6+Math.floor(profile.refs/3));
  const deadlines=profile.deadlines??Math.min(10,Math.floor(profile.rep/10));
  const finance=profile.finance??Math.min(5,Math.round(profile.rep/20));
  return {cost,reliability,references,position,equipment,deadlines,finance,total:money2(cost+reliability+references+equipment+deadlines+finance)};
}
function tenderRivals(p,board){
  // Stable field across reloads. Every contractor uses the same published scale.
  let seed=(Math.imul(p.id,2654435761)^p.budget^p.bidUntil)>>>0;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const pool=p.corridor||p.airport?[]:board.filter(x=>!x.me&&x.rep>=(p.minRep||0)&&(!x.living||rivalProjectEligible(S.competitors.find(c=>c.id===x.id),p,Math.max(p.est*1.10,p.budget*.85))));
  const small=p.budget<120000;
  const bids=[],count=2+Math.floor(random()*(small?2:4));
  for(let i=0;i<count;i++){
    const specialist=random()<(small ? .08 : .28);
    const c=!specialist&&pool.length?pool.splice(Math.floor(random()*pool.length),1)[0]:null;
    const profile=specialist
      ?{rep:90+Math.floor(random()*11),pos:2+Math.floor(random()*4),refs:13+Math.floor(random()*3)}
      :{rep:c?.rep??Math.max(p.minRep||0,72+Math.floor(random()*27)),pos:c?.pos??6,refs:Math.min(15,7+Math.floor(random()*(small?5:9))+(c?.living?Math.min(3,c.living.projectsDone*.5):0))};
    const floor=Math.max(p.est*1.10,p.budget*.85);
    const price=Math.min(p.budget,Math.ceil(Math.max(floor,p.budget*(specialist ? .845+random()*.065 : small ? .89+random()*.11 : .845+random()*.155))/100)*100);
    bids.push({cid:c?.id??null,name:c?.n||(specialist?'Špecializovaný zhotoviteľ ':'Regionálny zhotoviteľ ')+(i+1),price,score:tenderScore(p,price,profile)});
  }
  return bids.sort((a,b)=>b.score.total-a.score.total||b.score.references-a.score.references||b.score.reliability-a.score.reliability||a.price-b.price);
}
function tenderEvaluation(p,settle=false){
  const board=ranking(),mine=p.bidScore||tenderScore(p,p.myBid,tenderProfile(p,board));
  let rivals=p.rivals||tenderRivals(p,board);
  // Frozen bid prices and scores are unchanged, but firms without funding/capacity cannot win at closure.
  if(settle)rivals=rivals.filter(r=>r.cid==null||rivalProjectEligible((S.competitors||[]).find(c=>c.id===r.cid),p,r.price));
  const best=rivals[0]||{cid:null,name:'Žiadna platná konkurenčná ponuka',price:p.budget,score:{cost:0,reliability:0,references:0,position:0,total:0}};
  const won=mine.total>best.score.total||mine.total===best.score.total&&
    (mine.references>best.score.references||mine.references===best.score.references&&
    (mine.reliability>best.score.reliability||mine.reliability===best.score.reliability&&p.myBid<best.price));
  return {won,mine,rival:best.score,best:best.price,rivalName:best.name,rivalId:best.cid??null,bidders:rivals.length+1};
}
function bid(id, price,options=null) {
  const p = S.market.tenders.find(x => x.id === id)||S.east?.offers.find(x=>x.id===id)||S.motorways?.offers.find(x=>x.id===id)||S.airBoard?.offers.find(x=>x.id===id)||S.investments?.offers.find(x=>x.id===id)||S.vo?.civic.find(x=>x.id===id); if (!p||S.t>=p.bidUntil) return 'Súťaž už nie je otvorená.';
  if (p.myBid) return 'Ponuku ste už podali.';
  if (STATE_LVL[p.type] && !unlocked(STATE_LVL[p.type])) return lockMsg(STATE_LVL[p.type]);
  if (S.rep < p.minRep) return `Súťaž vyžaduje spoľahlivosť aspoň ${p.minRep} %.`;
  if (S.machines.filter(m=>!m.hire).length < p.minMachines) return `Súťaž vyžaduje vlastné stroje (aspoň ${p.minMachines}).`;
  price = round(Number(price), 100);
  if(!Number.isFinite(price))return 'Zadajte platnú cenu.';
  const plan=options?projectPlan(p,price,options):null;if(options&&!plan)return 'Neplatný cieľ marže alebo rezerva.';
  if (price > p.budget) return 'Ponuka nesmie prekročiť predpokladanú hodnotu zákazky.';
  if (price < p.budget * 0.6) return 'Ponuka je mimoriadne nízka – obstarávateľ by ju vylúčil.';
  if(options?.paving){const issue=roadCheck(p,options.paving);if(issue)return issue;}
  const team=voTeam(p,options?.partners);
  if(!team)return 'Partner nemá kapacitu alebo vhodnú špecializáciu.';
  const security=voSecurity(price,options?.security,team.share),dep=security.deposit;
  if(!['cash','bank','line'].includes(security.method)||security.method==='line'&&security.held+security.amount>security.limit)return 'Nedostatočný záručný rámec.';
  if (S.money - dep-security.fee < -bankInfo().overdraft) return 'Na zábezpeku nemáte dosť peňazí.';
  if(team.ids.length){
    p.team=team;
    team.members=team.ids.map((id,i)=>{
      const f=SUB_PARTNERS.find(x=>x.id===id);
      return {id,name:f.name,share:i ? .15 : .30,scope:f.k};
    });
  }
  if(options?.paving)roadApply(p,options.paving);
  p.security=security;p.preferPlant=!!options?.prefer;
  if(S.vo)delete S.vo.draft[id];
  if(security.fee)post('zabezpeka','Poplatok za záruku '+p.no,-security.fee);
  const board=ranking();
  p.bidScore=tenderScore(p,price,tenderProfile(p,board));p.rivals=tenderRivals(p,board);
  if(dep)post('zabezpeka', `Zábezpeka 2 % – súťaž ${p.no} ${p.n}`, -dep);
  if(plan)p.costPlan=plan;
  p.myBid = price; p.deposit = dep; p.bidAt = S.t;
  emit('info', `Ponuka ${price.toLocaleString('sk-SK')} € do súťaže ${p.no} podaná. Výsledok ${fmtT(p.bidUntil)}.`);
  return '';
}
function resolveTender(p) {
  if(S.vo){delete S.vo.draft[p.id];delete S.vo.watch[p.id];}
  if(p.settled)return;
  if(!p.myBid){const winner=tenderRivals(p,ranking()).find(r=>r.cid==null||rivalProjectEligible((S.competitors||[]).find(c=>c.id===r.cid),p,r.price));if(winner?.cid)rivalProjectAward(winner.cid,p,winner.price);return;}
  S.tenderResults = S.tenderResults || [];
  const evaluation=tenderEvaluation(p,true),best=evaluation.best;
  const refund=Number.isFinite(p.deposit)?p.deposit:round(p.myBid*.02,10);
  const res={t:S.t,no:p.no,n:p.n,city:p.city,budget:p.budget,myBid:p.myBid,security:p.security,refund,...evaluation};
  p.settled=true;
  if(refund)post('zabezpeka', 'Vrátenie zábezpeky – súťaž '+p.no,refund);
  delete p.rivals;
  if(res.won){
      if(p.paving){
        const issue=roadCheck(p,p.paving);
        if(issue){p.pavingDraft=p.paving;delete p.paving;emit('warn',p.n+' · upravte zostavu: '+issue);}
      }
      activate(p, p.myBid);
      if(p.security?.fee)ecoData(p).other+=p.security.fee;
      voPlants(p);
      if(p.team&&p.team.ids.some(id=>SUB_PARTNERS.find(f=>f.id===id).rep<90)){
        p.team.ready=S.t+2880;emit('warn','Združenie · mobilizácia partnera potrvá 2 dni.');
      }
      const adv = round(p.price * 0.1, 1); post('trzby-projekty', `Preddavok 10 % – ${p.no} ${p.n}`, adv); perfAdd('k', 'projekty', 0, adv); perfAdd('k', 'projekty', 1, 1); p.billed += adv;p.publicContract.baseline+=adv;
      emit('ok', `Vyhrali ste súťaž ${p.no}: ${p.n} (${cn(p.city)}) za ${p.myBid.toLocaleString('sk-SK')} €. Termín ${fmtT(p.deadline)}.`);
  }else{if(evaluation.rivalId)rivalProjectAward(evaluation.rivalId,p,best);emit('warn','Súťaž '+p.no+' vyhral '+res.rivalName+' za '+best.toLocaleString('sk-SK')+' €. Body '+res.rival.total+' oproti vašim '+res.mine.total+'. Vrátená zábezpeka '+refund.toLocaleString('sk-SK')+' €.');}
  S.tenderResults.unshift(res);S.tenderResults.length=Math.min(60,S.tenderResults.length);
}
function landPrice(type, city) { const T0 = D.PROJECTS[type]; return round(T0.land * cityFactor(city), 1000); }
function startOwn(type, city) {
  const T0 = D.PROJECTS[type];
  if (T0.once && (S.projects || []).some(p => p.type === type && p.status !== 'failed')) return 'Vlastnú dielňu už máte alebo sa stavia.';
  if (type === 'depo' && (city === S.company.hq || (S.company.depots || []).includes(city) || (S.projects || []).some(p => p.type === 'depo' && p.city === city && p.status === 'active'))) return 'V tomto meste už pobočku máte.';
  const land = landPrice(type, city);
  if (S.money - land < -bankInfo().overdraft) return 'Na pozemok nemáte dosť peňazí. Pomôže úver v module Banka.';
  const p = buildProject(type, city);
  p.client = S.company.name; p.land = land;
  post('pozemky', `Kúpa pozemku – ${p.n}, ${cn(city)}`, -land); p.cost += land;
  activate(p, 0);
  emit('ok', `Začíname vlastnú stavbu: ${p.n} v meste ${cn(city)}. Pozemok ${land.toLocaleString('sk-SK')} €.`);
  return '';
}

// ---------- Materiálové prevádzky (herné ceny a kapacity) ----------
const MATERIAL_KIND_PRODUCTS={quarry:['stone32','stone63'],gravel:['gravel','sand'],recycle:['recycled','soil'],soil:[],asphalt:['asphalt'],concrete:['readymix'],precast:['precast'],industrial:['cement','bitumen','water','rebar']};
const QUARRY_GRADES=['stone32','stone63','stone04','stone48','stone816','stone1632','stone3263'];
const SOURCE_PRODUCTS={gravel:[...QUARRY_GRADES,'gravel','sand','recycled'],asphalt:['asphalt'],concrete:['precast'],steel:['rebar']};
const soilDensity=1.65;
function materialsState(){
  S.materials=S.materials||{sites:{},owned:[],entries:[]};S.materials.contracts||=[];S.materials.inbound||=[];S.materials.rules||=[];return S.materials;
}
function materialSite(id){return D.MATERIAL_SITES.find(f=>f.id===Number(id))||materialsState().owned.find(f=>f.id===Number(id))||(Number(id)<=-1000?foreignSupplySites().find(f=>f.id===Number(id)):undefined);}
function allMaterialSites(){return D.MATERIAL_SITES.concat(materialsState().owned);}
const storageFacility=f=>!!f&&['warehouse','distribution'].includes(f.type);
const STORAGE_KEYS=[...QUARRY_GRADES,'gravel','sand','recycled','cement','bitumen','water','rebar','precast','rubble'];
function facilityProducts(f){if(f.foreign)return f.products;if(storageFacility(f))return STORAGE_KEYS;if(f.type==='terminal')return CHAIN_KEYS;if(f.own&&D.FACILITY_TYPES[f.type]?.recipe)return [D.FACILITY_TYPES[f.type].output];return f.own?(f.type==='quarry'?QUARRY_GRADES:f.type==='recycle'?['recycled','soil']:['soil']):MATERIAL_KIND_PRODUCTS[f.type]||[];}
function soilAccepts(f){return !!f&&['soil','recycle'].includes(f.type);}
/* Dedicated industrial fleet and quarry processing. Fixed plant technology is included in construction. */
const PLANT_ROLES={
  dig:{n:'Ťažba / podávanie',kind:'machine',classes:['excavator','wheeled'],required:true,external:1.75},
  load:{n:'Nakladač – manipulácia',kind:'machine',classes:['loader','backhoe'],required:true,external:1.15},
  handle:{n:'Manipulácia prefabrikátov',kind:'machine',classes:['loader','telehandler','crane'],required:true,external:1.6},
  yard:{n:'Úprava a manipulácia',kind:'machine',classes:['loader','dozer','excavator','wheeled','backhoe','telehandler'],required:false},
  tipper:{n:'Sklápač – kamenivo / asfalt',kind:'vehicle',eq:'tipper'},
  bitumen:{n:'Cisterna na bitúmen',kind:'vehicle',eq:'bitumen'},
  cement:{n:'Silo na cement',kind:'vehicle',eq:'cement'},
  water:{n:'Cisterna na vodu',kind:'vehicle',eq:'water'},
  mixer:{n:'Autodomiešavač',kind:'vehicle',eq:'mixer'},
  curtain:{n:'Plachta – prefabrikáty / oceľ',kind:'vehicle',eq:'curtain'}
};
const PLANT_TYPES={quarry:['dig','load','tipper'],recycle:['dig','load','tipper'],asphalt:['load','tipper','bitumen'],concrete:['load','tipper','cement','water','mixer'],precast:['handle','mixer','curtain'],soil:['yard','tipper'],warehouse:['yard','tipper','cement','water','bitumen','curtain'],distribution:['yard','tipper','cement','water','bitumen','curtain'],terminal:['yard','tipper','curtain','cement','bitumen','water']};
let plantAccess=null;
function plantFleet(f){
  if(!f?.own||!PLANT_TYPES[f.type])return null;
  if(!f.plantFleet)f.plantFleet={mode:'external',units:[]}; // Existing saves keep working with paid external machinery.
  if(f.type==='quarry'){
    if(!f.quarryLevel)f.quarryLevel=1;
    if(!f.quarryMix)f.quarryMix=Object.fromEntries(QUARRY_GRADES.map((k,i)=>[k,[30,25,10,10,10,10,5][i]]));
  }
  return f.plantFleet;
}
function plantUnit(a){const f=a?.plantId!=null?materialSite(a.plantId):null;return f&&plantFleet(f)?.units.find(u=>u.id===a.id);}
function plantTransportAccess(v){return !!v&&v.plantId!=null&&plantAccess===v.plantId&&plantUnit(v)?.kind==='vehicle';}
function plantWithVehicle(v,ids,fn){
  if(v?.plantId==null)return fn();
  if(!ids.includes(v.plantId)||!plantUnit(v)||v.status!=='plant')return null;
  const previous=plantAccess;plantAccess=v.plantId;
  try{return fn();}finally{plantAccess=previous;}
}
function plantRoleFits(a,r){return !!a&&(r.kind==='machine'?a.cat==='machine'&&r.classes.includes(model(a).cls):a.cat!=='machine'&&equipOf(a).eq.includes(r.eq));}
function plantCandidateIssue(f,role,a,p){
  const r=PLANT_ROLES[role];if(!r||!PLANT_TYPES[f.type]?.includes(role)||!plantRoleFits(a,r))return 'Nevhodný druh techniky.';
  if(a.status!=='idle'||a.plantId!=null||a.city!==f.city||a.siteId||a.proj||a.hire||a.roadRental||a.fieldUntil>S.t)return 'Technika musí byť voľná v meste závodu, bez prenájmu alebo iného pridelenia.';
  if(r.kind==='vehicle'&&(commandVehicleIssue(a)||industrialVehicleReserved(a)||a.trl&&T(a.trl)?.roadRental))return 'Vozidlo je rezervované, zmluvné alebo technicky nedostupné.';
  if(r.kind==='machine'&&(wearOf(a)>=110||componentIssue(a)))return 'Stroj potrebuje servis.';
  return plantWorkerIssue(r,a,p);
}
function plantWorkerIssue(r,a,p){
  if(!p||p.busy||p.absent||p.plantId!=null||S.contracts?.some(c=>['active','closing'].includes(c.status)&&ctDrv(c)===p.id)||p.rentalMachine||p.tempConstruction||logisticsDriver(p)||mkdDriver(p)||constructionCrews().some(c=>c.members.includes(p.id))||materialsState().owned.some(x=>x.operatorId===p.id))return 'Vyberte voľného vodiča alebo strojníka.';
  if(r.kind==='vehicle'?driverFit(p,a):!machineOperator(p,a))return 'Chýba oprávnenie alebo je pracovník pridelený inej technike.';
  if(S.vehicles.some(x=>x.id!==a.id&&x.drv===p.id)||S.machines.some(x=>x.id!==a.id&&x.op===p.id))return 'Pracovník je stálym pracovníkom inej techniky.';
  const keys=r.kind==='vehicle'?calVehicleKeys(a.id,p.id):['m:'+a.id,'p:'+p.id];
  if(calList().some(x=>calLive(x)&&calIntersect(keys,x.keys||[])))return 'Technika alebo pracovník má rezerváciu v kalendári.';
  return '';
}
function plantOptions(id,role){
  const f=materialSite(id),r=PLANT_ROLES[role];if(!f?.own||!r||!PLANT_TYPES[f.type]?.includes(role))return [];
  return (r.kind==='machine'?S.machines:S.vehicles).filter(a=>plantRoleFits(a,r)&&a.city===f.city&&a.status==='idle'&&a.plantId==null).flatMap(a=>S.staff.filter(p=>!plantCandidateIssue(f,role,a,p)).map(p=>({id:a.id,pid:p.id,name:(a.plate?a.plate+' · ':'')+assetName(a),person:p.n})));
}
function plantAssign(id,role,aid,pid){
  const f=materialSite(id),r=PLANT_ROLES[role],fleet=plantFleet(f);if(!fleet||!r)return 'Neplatný výrobný závod.';
  if(fleet.units.length>=30)return 'Kapacita priradenia je 30 jednotiek.';
  const a=r.kind==='machine'?MA(aid):V(aid),p=P(pid),err=plantCandidateIssue(f,role,a,p);if(err)return err;
  return bindPlantUnit(f,fleet,role,a,p);
}
function bindPlantUnit(f,fleet,role,a,p){
  const r=PLANT_ROLES[role];
  fleet.units.push({id:a.id,kind:r.kind,role,pid:p.id});a.plantId=f.id;a.status='plant';
  p.plantId=f.id;p.plantAsset=a.id;p.busy='plant:'+f.id;if(r.kind==='vehicle')a.drv=p.id;else a.op=p.id;
  return '';
}
const PLANT_PACKAGE={
  dig:['cat-320'],load:['cat-938'],handle:['cat-938'],yard:['cat-938'],
  tipper:['man-tgs-41'],mixer:['man-tgs-mixer'],water:['tatra-water-tank'],
  cement:['daf-xg480','feldbinder-cement'],bitumen:['daf-xg480','kassbohrer-bitumen'],
  curtain:['daf-xg480','krone-profiliner']
};
function plantPackageQuote(id,scope='machines'){
  const f=materialSite(id),fleet=plantFleet(f);
  if(!fleet||!['machines','transport','all'].includes(scope))return {error:'Neplatný závod alebo balík.'};
  const items=[],taken=new Set();
  for(const key of PLANT_TYPES[f.type]){
    const r=PLANT_ROLES[key],machine=r.kind==='machine';
    if(scope!=='all'&&machine!==(scope==='machines'))continue;
    const ids=f.type==='quarry'&&key==='dig'?['cat-330']:f.type==='quarry'&&key==='load'?['volvo-l120h']:PLANT_PACKAGE[key];
    const models=ids.map(k=>D.MI[k]);
    if(models.some(m=>!m||!(m.price>0)))return {error:'Cena techniky nie je dostupná.'};
    const m=models[0],lic=machine?'STROJ':D.CATS[m.cat].lic;
    const assigned=fleet.units.filter(u=>u.role===key);
    const target=f.type==='quarry'?quarryRate(f):D.FACILITY_TYPES[f.type].rate;
    const capacity=r.required?assigned.reduce((n,u)=>n+(MA(u.id)?plantModelCapacity(model(MA(u.id))):0),0):0;
    const count=r.required?Math.ceil((target-capacity-1e-7)/plantModelCapacity(m)):Number(!assigned.length);
    for(let i=0;i<count;i++){
      const preview={id:-1,cat:m.cat,model:m.id,city:f.city,status:'idle'};
      const person=S.staff.find(p=>!taken.has(p.id)&&p.role===(machine?'operator':'driver')&&!plantWorkerIssue(r,preview,p));
      if(person)taken.add(person.id);
      items.push({key,ids,lic,pid:person?.id,name:models.map(m=>m.brand+' '+m.model).join(' + '),
        price:models.reduce((n,m)=>n+m.price,0),salary:person?0:machine?1600:LOG_HIRE_SAL[lic],fee:person?0:2*adFee()});
    }
  }
  const sum=k=>items.reduce((n,x)=>n+x[k],0),price=sum('price'),fee=sum('fee'),salary=sum('salary');
  const error=fleet.units.length+items.length>30?'Kapacita závodu je 30 jednotiek.':'';
  return {items,price,fee,salary,total:price+fee,error,token:[id,scope,...items.map(x=>[x.key,x.pid||0,x.price,x.fee,x.salary].join('-'))].join('_')};
}
function buyPlantPackage(id,scope,token){
  const q=plantPackageQuote(id,scope);
  if(q.error)return q.error;
  if(!q.items.length)return 'Závod už má všetku techniku z balíka.';
  if(token!==q.token)return 'Ponuka sa zmenila. Skontrolujte novú cenu a obsadenie.';
  if(S.money<q.total)return 'Na nákup chýba '+money2(q.total-S.money)+' €.';
  const f=materialSite(id);
  for(const item of q.items){
    const [a,t]=item.ids.map(k=>addAsset(D.MI[k],null,f.city));
    if(t){a.trl=t.id;t.on=a.id;}
    let p=P(item.pid);
    if(!p){
      const [role,lic]=HIRE_POS[item.lic.toLowerCase()];
      p=genPerson(role,lic.slice());p.sal=item.salary;S.staff.push(p);
    }
    bindPlantUnit(f,plantFleet(f),item.key,a,p);
  }
  post('nakup','Technika závodu – '+f.name,-q.price);
  if(q.fee)post('ostatne','Nábor obsluhy techniky – '+f.name,-q.fee);
  emit('ok',f.name+' · Zakúpená a pridelená technika: '+q.items.length+' za '+q.total+' € vrátane náboru.');
  return '';
}
function fleetVehicleType(v){
  const m=model(v);
  if(m.special)return 'Špeciálne vozidlá';
  if(v.cat==='tipper'){
    if(m.eq?.includes('mixer'))return 'Domiešavače';
    if(m.eq?.includes('water'))return 'Cisterny na vodu';
    return 'Sklápače';
  }
  return D.CATS[v.cat].n;
}
function plantRelease(id,aid){
  const f=materialSite(id),fleet=plantFleet(f),u=fleet?.units.find(x=>x.id===aid);if(!u)return 'Technika nie je pridelená.';
  const a=u.kind==='machine'?MA(aid):V(aid),p=P(u.pid);
  if(a&&a.status!=='plant')return 'Najprv dokončite rozpracovanú jazdu.';
  fleet.units=fleet.units.filter(x=>x!==u);
  if(a){delete a.plantId;a.status='idle';}
  if(p&&p.plantAsset===aid){delete p.plantId;delete p.plantAsset;if(p.busy==='plant:'+id)p.busy=p.absent?'abs':null;}
  return '';
}
function plantMode(id,mode){
  const f=materialSite(id),fleet=plantFleet(f);if(!fleet||!['own','external'].includes(mode))return 'Neplatný režim.';
  fleet.mode=mode;return '';
}
function quarryRate(f){return D.FACILITY_TYPES.quarry.rate*(1+.5*((f.quarryLevel||1)-1));}
function quarryMix(id,mix){
  const f=materialSite(id);if(!f?.own||f.type!=='quarry'||!mix||!QUARRY_GRADES.every(k=>Number.isInteger(mix[k])&&mix[k]>=0&&mix[k]<=100)||QUARRY_GRADES.reduce((n,k)=>n+mix[k],0)!==100)return 'Súčet všetkých frakcií musí byť presne 100 %.';
  plantFleet(f);f.quarryMix=Object.fromEntries(QUARRY_GRADES.map(k=>[k,mix[k]]));return '';
}
function quarryUpgrade(id){
  const f=materialSite(id);if(!f?.own||f.type!=='quarry')return 'Neplatný lom.';
  plantFleet(f);if(f.quarryLevel>=3)return 'Maximálna kapacita technológie.';
  const price=f.quarryLevel===1?180000:260000;if(S.money<price)return 'Nedostatok hotovosti.';
  f.quarryLevel++;f.investment=(f.investment||D.FACILITY_TYPES.quarry.price)+price;
  post('investicie-materialy','Rozšírenie drviacej a triediacej technológie – '+f.name,-price);
  siteRecord(f,'Rozšírenie kapacity lomu',0,-price);return '';
}
function plantMachineReady(f,u){
  const a=MA(u.id);
  return !!a&&a.status==='plant'&&a.plantId===f.id&&a.city===f.city&&!(a.fieldUntil>S.t);
}
function plantModelCapacity(m){return Math.max(10,m.rate*1.6||m.w*4);}
function plantMachineCapacity(f,u){
  const a=MA(u.id),p=P(u.pid);
  if(!plantMachineReady(f,u)||!p||p.plantAsset!==a.id||p.busy!=='plant:'+f.id||p.absent||!machineOperator(p,a)||wearOf(a)>=110||componentIssue(a)||calendarGuard(['m:'+a.id,'p:'+p.id],S.t+60))return 0;
  return plantModelCapacity(model(a));
}
function plantPlan(f){
  const fleet=plantFleet(f),opt=D.FACILITY_TYPES[f.type],base=f.type==='quarry'?quarryRate(f):opt.rate;
  const stages=[],missing=[];let rate=base,perTon=opt.cost;
  for(const key of PLANT_TYPES[f.type]||[]){
    const r=PLANT_ROLES[key];if(!r.required)continue;
    const units=fleet.units.filter(u=>u.role===key).map(u=>({u,cap:plantMachineCapacity(f,u)})).filter(x=>x.cap>0);
    const capacity=units.reduce((n,x)=>n+x.cap,0);
    if(!capacity){
      if(fleet.mode==='external'){stages.push({key,external:true,cap:base,units:[]});perTon+=r.external;continue;}
      missing.push(r.n);rate=0;stages.push({key,external:false,cap:0,units:[]});continue;
    }
    const fuel=units.reduce((n,x)=>n+machineFuel(MA(x.u.id))*S.diesel,0)/capacity;
    rate=Math.min(rate,capacity);perTon+=fuel;
    stages.push({key,external:false,cap:capacity,units});
  }
  return {rate,base,perTon,missing,stages};
}
function plantConsume(f,q,n){
  for(const stage of q.stages)for(const x of stage.units){
    const a=MA(x.u.id),p=P(x.u.pid),h=n/stage.cap;
    a.mth+=h;p.wd=(p.wd||0)+h*60;
    const fuel=h*machineFuel(a)*S.diesel;if(fuel)logCost(a,'palivo','Výroba – '+f.name,fuel,{l:h*machineFuel(a)});
  }
}
function plantInfo(id){
  const f=materialSite(id),fleet=plantFleet(f);if(!fleet)return null;
  const q=plantPlan(f);
  return {mode:fleet.mode,units:fleet.units.map(u=>{const a=u.kind==='machine'?MA(u.id):V(u.id);return {...u,name:a?(a.plate?a.plate+' · ':'')+assetName(a):'Nedostupná technika',person:P(u.pid)?.n||'Bez pracovníka',state:a?(u.kind==='vehicle'&&a.status==='plant'?plantWithVehicle(a,[f.id],()=>vehicleIssue(a))||statusText(a):statusText(a)):'Nedostupné',city:a?.city||null,capacity:u.kind==='machine'?plantMachineCapacity(f,u):0,ready:u.kind==='machine'?plantMachineCapacity(f,u)>0:a?.status==='plant'&&plantWithVehicle(a,[f.id],()=>!vehicleIssue(a))===true};}),roles:PLANT_TYPES[f.type].map(key=>({key,...PLANT_ROLES[key]})),rate:q.rate,base:q.base,cost:q.perTon,missing:q.missing,stages:q.stages.map(x=>({key:x.key,cap:x.cap,external:x.external})),mix:f.quarryMix||null,level:f.quarryLevel||null,upgrade:f.type==='quarry'&&f.quarryLevel<3?f.quarryLevel===1?180000:260000:null};
}
function siteData(f){
  const m=materialsState();
  if(!m.sites[f.id]){
    const stock={};for(const k of facilityProducts(f))stock[k]=f.own?0:(k==='asphalt'?500:k==='soil'?300:1800);
    m.sites[f.id]={stock,queue:[],received:0,sold:0,processed:0,income:0,expense:0,waste:0,saleDay:0,saleToday:0};
  }
  return m.sites[f.id];
}
function sitePrice(f,k){return Math.round(D.MATERIAL_PRODUCTS[k].price*(f.m||1)*marketIndex(f.city,k)*100)/100;}
/* Living Economy – daily clearing from actual external stock; player's accounting and quotes stay authoritative. */
const MARKET_KEYS=['stone32','stone63','gravel','sand','recycled','asphalt','readymix','precast','cement','bitumen','water','rebar'];
const MARKET_CAP=k=>k==='asphalt'?500:k==='soil'?300:1800;
const MARKET_RECIPES={asphalt:D.FACILITY_TYPES.asphalt.recipe,readymix:D.FACILITY_TYPES.concrete.recipe,precast:D.FACILITY_TYPES.precast.recipe};
const MARKET_BASE={stone32:110,stone63:80,gravel:75,sand:100,recycled:45,asphalt:70,readymix:130,precast:20,cement:30,bitumen:10,water:15,rebar:10};
const marketBound=(n,min,max)=>Math.max(min,Math.min(max,n));

// Modelové investície. Trvalé identifikátory sa ukladajú do kariéry.
const REGION_SECTORS={
  park:{title:'Priemyselný park',type:'eastHub',jobs:480,needs:{stone32:75,gravel:42,cement:12},cargo:['pallets','steel'],phase:'Haly, siete, nakladacie rampy a vnútorné cesty'},
  auto:{title:'Automobilka',type:'eastAuto',jobs:2400,needs:{rebar:65,recycled:28,water:20},cargo:['auto','parts-exp'],phase:'Karosáreň, lakovňa a montážne linky'},
  refinery:{title:'Rafinéria',type:'refinery',jobs:1250,needs:{water:55,rebar:18,sand:25},cargo:['adr-fuel','adr-chem'],phase:'Nádrže, potrubné rozvody a skúšky technológie'},
  parts:{title:'Výroba komponentov',type:'eastParts',jobs:850,needs:{rebar:32,recycled:24,stone63:30},cargo:['auto','steel'],phase:'Výrobná hala, lisovňa a expedícia'}
};
const REGION_SITES=[
  ['pk-park','PK','park','TT'],['ba-oil','BA','refinery','NR','pk-park'],
  ['ds-park','DS','park','BA'],['tt-auto','TT','auto','TN','ds-park'],
  ['nz-park','NZ','park','KN'],['nr-auto','NR','auto','ZA','nz-park'],
  ['pd-park','PD','park','ZA'],['pu-parts','PU','parts','TT','pd-park'],
  ['mt-park','MT','park','LM'],['za-auto','ZA','auto','BA','mt-park'],
  ['rs-park','RS','park','BB'],['zv-oil','ZV','refinery','TN','rs-park'],
  ['sb-park','SB','park','PO'],['po-auto','PO','auto','HE','sb-park'],
  ['sn-park','SN','park','PP'],['mi-oil','MI','refinery','KE','sn-park'],
  ['sp-parts','SP','parts','PO','po-auto'],['vt-park','VT','park','MI','mi-oil']
].map(([id,city,sector,dest,requires])=>{
  const spec=REGION_SECTORS[sector];
  return {id,city,sector,dest,requires,type:spec.type,n:spec.title+' · '+cn(city),region:marketRegion(city)};
});
const regionSpec=id=>REGION_SITES.find(x=>x.id===id);
function investmentState(){
  return S.investments??={offers:[],rivals:{},built:{},stats:{}};
}
function investmentRefresh(){
  const a=investmentState();
  for(const x of REGION_SITES){
    if(a.built[x.id]||a.rivals[x.id]||x.requires&&!a.built[x.requires]||a.offers.some(p=>p.investment===x.id)||S.projects.some(p=>p.investment===x.id&&p.status==='active'))continue;
    genTender(x.type,x,true);
  }
  return a.offers;
}
function investmentBoard(){
  const a=investmentState();investmentRefresh();
  return REGION_SITES.map(x=>({...x,spec:REGION_SECTORS[x.sector],built:a.built[x.id],rival:a.rivals[x.id],
    offer:a.offers.find(p=>p.investment===x.id),active:S.projects.find(p=>p.investment===x.id&&p.status==='active'),
    missing:x.requires&&!a.built[x.requires]?regionSpec(x.requires).n:null,
    orders:S.market.orders.filter(o=>o.investment===x.id&&o.exp>S.t),stats:a.stats[x.id]}));
}
function investmentOrders(x){
  const a=investmentState(),stats=a.stats[x.id],spec=REGION_SECTORS[x.sector];
  const day=Math.floor(S.t/1440);
  if(stats.day!==day){stats.day=day;stats.issued=0;}
  const limit=Math.floor(stats.utilization*4+.0001);
  if(stats.issued>=limit||S.market.orders.some(o=>o.investment===x.id&&o.exp>S.t))return;
  const n=stats.issued,source=x.requires?regionSpec(x.requires).city:x.dest;
  const inbound=n%2===1,from=inbound?source:x.city,to=inbound?x.city:x.dest;
  const cargo=D.CARGO.find(c=>c.id===spec.cargo[n%2]);
  if(!publishFreight(cargo,null,from,to,false,null))return;
  const o=S.market.orders.at(-1);
  o.client=x.n;o.investment=x.id;o.title=x.n+' · '+cargo.n;
  o.exp=S.t+360;o.pay=round(o.pay*(1.12+.15*(1-stats.utilization)),5);
  stats.issued++;stats.offered++;
}
function investmentDelivered(id,rival=false){
  const stats=S.investments?.stats[id];if(!stats)return;
  stats[rival?'rivalTrips':'trips']++;
  const r=livingEconomy().regions[regionSpec(id).region];r.activity+=2;
}
function investmentOpen(id,pid,company=null){
  const a=investmentState(),x=regionSpec(id);
  if(!x||a.built[id])return;
  a.built[id]={pid,opened:S.t,company};
  a.stats[id]={day:-1,issued:0,offered:0,trips:0,rivalTrips:0,utilization:1,limiting:null};
  const r=livingEconomy().regions[x.region];
  r.development=Math.round(Math.min(1.35,r.development+REGION_SECTORS[x.sector].jobs/100000)*10000)/10000;
  investmentOrders(x);investmentRefresh();
  emit('ok',x.n+' · otvorené. Nové odbery a prepravy nájdete v Priemysle.');
}
function tickInvestments(){
  const a=S.investments;if(!a)return;
  for(const p of a.offers.slice())if(p.bidUntil<=S.t){
    if(!p.myBid){p.bidUntil=S.t+7*1440;continue;}
    a.offers=a.offers.filter(o=>o!==p);resolveTender(p);
    const result=S.tenderResults[0];
    if(!result.won){
      const job=S.competitors?.find(c=>c.id===result.rivalId)?.living?.projects.find(q=>q.id===p.id);
      a.rivals[p.investment]={pid:p.id,company:result.rivalName,end:job?.end??(S.t+p.days*1440),tracked:!!job};
    }
  }
  for(const [id,p] of Object.entries(a.rivals))if(p.end<=S.t){
    delete a.rivals[id];if(!p.tracked)marketProject(regionSpec(id).city);
    investmentOpen(id,p.pid,p.company);
  }
  if(S.t%360===0){
    investmentRefresh();
    for(const x of REGION_SITES)if(a.built[x.id])investmentOrders(x);
  }
}
function operatingSites(){
  return REGION_SITES.filter(x=>S.investments?.built[x.id]).concat(EAST.filter(x=>x.dest&&S.east?.built[x.id]).map(x=>({
    city:x.city,region:marketRegion(x.city),sector:x.type==='eastAuto'?'auto':x.type==='eastParts'?'parts':'park',n:x.n,id:'east-'+x.id})));
}
function investmentInputs(f,key){
  const out=[],day=Math.floor(S.t/1440),history=plantDemandState();
  for(const x of operatingSites()){
    const total=REGION_SECTORS[x.sector].needs[key];if(!total)continue;
    const distance=facilityDistance(f,x.city);if(distance>180)continue;
    const id='plant:'+x.id+':'+day+':'+key,remaining=money2(Math.max(0,total-(history.find(d=>d.id===id)?.sent||0)));
    if(remaining<1)continue;
    const pickupUnit=money2(D.MATERIAL_PRODUCTS[key].price*marketIndex(x.city,key)*1.06);
    out.push({id,key,city:x.city,cc:'SK',country:'Slovensko',customer:x.n,project:x.n,total,remaining,pickupUnit,
      unit:money2(pickupUnit+(40+distance*2.15)/20),distance,until:(day+1)*1440,licensed:true,rival:true,factory:true});
  }
  return out;
}
function investmentOutput(sites,market){
  for(const x of sites){
    const stats=S.investments?.stats[x.id];if(!stats)continue;
    const r=market.regions[x.region];stats.utilization=1;stats.limiting=null;
    for(const key of Object.keys(REGION_SECTORS[x.sector].needs)){
      const row=r.products[key],share=Math.max(0,1-row.shortage/Math.max(1,row.demand));
      if(share<stats.utilization){stats.utilization=share;stats.limiting=key;}
    }
    stats.utilization=money2(stats.utilization);
  }
}

function marketRegion(city){const k=CITY[city]?.kraj;return SK_KRAJE.includes(k)?k:null;}
/* Living World: bounded regional response operations using actual road jobs and external site stocks. */
const WORLD_DURATION=5*1440, WORLD_INTERVAL=7, WORLD_LOAD=18, WORLD_OFFERS=3;
function livingWorld(){
  if(S.livingWorld?.version===1)return S.livingWorld;
  return S.livingWorld={version:1,nextDay:Math.floor(S.t/1440)+1,sequence:0,events:[],resolved:0,expired:0,tonnes:0,invoiced:0};
}
function worldActive(region=null){
  return livingWorld().events.filter(e=>e.status==='active'&&e.until>S.t&&(!region||e.region===region));
}
function worldClose(e,status){
  if(e.status!=='active')return;
  e.status=status;e.closed=S.t;
  const w=livingWorld();w[status==='resolved'?'resolved':'expired']++;
  // Withdraw only offers belonging to this incident; already dispatched jobs retain their agreed terms.
  S.market.orders=S.market.orders.filter(o=>o.worldId!==e.id);
  emit(status==='resolved'?'ok':'info',e.name+' – '+(status==='resolved'?'zásobovacia operácia dokončená.':'skončila operačná lehota.'));
}
function worldStartDay(){
  const w=livingWorld(),day=Math.floor(S.t/1440);
  for(const e of w.events)if(e.status==='active'&&S.t>=e.until)worldClose(e,'expired');
  if(day<w.nextDay)return;
  // No retroactive incidents after migration or a long time jump.
  w.nextDay=day+WORLD_INTERVAL;
  if(worldActive().length>=2)return;
  const seq=w.sequence++,home=marketRegion(S.company.hq)||'PO',region=SK_KRAJE[(SK_KRAJE.indexOf(home)+seq*3)%SK_KRAJE.length];
  const local=D.MATERIAL_SITES.filter(f=>marketRegion(f.city)===region&&['quarry','gravel'].includes(f.type));
  const affected=seq%2===0&&local.length?local[seq%local.length]:null;
  const key=affected?.type==='gravel'?'gravel':seq%3===2?'stone63':'stone32';
  const name=affected?'Obnova prístupu k lomu / štrkovni':'Rozbeh regionálnej stavby';
  const e={id:nid(),kind:affected?'access':'mobilization',name,region,key,siteId:affected?.id??null,target:WORLD_LOAD*(5+seq%3),delivered:0,trips:0,invoiced:0,start:S.t,until:S.t+WORLD_DURATION,status:'active'};
  w.events.unshift(e);
  // Keep a small, bounded history, never discard an incident with a dispatched vehicle.
  w.events=w.events.filter((x,i)=>i<16||x.status==='active'||S.jobs.some(j=>j.order?.worldId===x.id));
  emit('warn','Nová regionálna operácia: '+name+' – '+cn(region)+'. Trh a konkurencia / Mapa trhu.');
}
function worldProductionFactor(f){
  return worldActive().some(e=>e.kind==='access'&&e.siteId===f.id)?0.45:1;
}
function worldExtraDemand(region,key){
  return worldActive(region).filter(e=>e.key===key).reduce((n,e)=>n+Math.max(0,e.target-e.delivered)*1.5,0);
}
function worldAvailable(f,k){return Math.max(0,(siteData(f).stock[k]||0)-marketReserve(f,k));}
function worldOffers(){
  const w=livingWorld();
  for(const e of w.events){
    if(e.status==='active'&&S.t>=e.until)worldClose(e,'expired');
    if(e.status!=='active')continue;
    // Offers are fixed, not reservations. Invalid stock offers are withdrawn; accepted jobs are protected by materialReserved.
    const all=S.market.orders.filter(o=>o.worldId===e.id);
    for(const o of all){
      const f=materialSite(o.materialSiteId);
      if(o.exp<=S.t||!f||worldAvailable(f,o.grade)<o.w)S.market.orders=S.market.orders.filter(x=>x!==o);
    }
    const running=S.jobs.filter(j=>j.order?.worldId===e.id&&!j.order.worldDelivered);
    let list=S.market.orders.filter(o=>o.worldId===e.id&&o.exp>S.t),left=e.target-e.delivered-running.reduce((n,j)=>n+j.order.w,0)-list.reduce((n,o)=>n+o.w,0);
    if(e.until-S.t<=1440||left<1||list.length>=WORLD_OFFERS)continue;
    const sources=D.MATERIAL_SITES.filter(f=>f.id!==e.siteId&&facilityProducts(f).includes(e.key)&&marketRegion(f.city)!==e.region)
      .map(f=>({f,d:facilityDistance(f,e.region)})).filter(x=>Number.isFinite(x.d)&&x.d>0&&x.d<320).sort((a,b)=>a.d-b.d||a.f.id-b.f.id);
    for(let i=list.length;i<WORLD_OFFERS&&left>=1;i++){
      const load=Math.min(WORLD_LOAD,left);
      const source=sources.find(({f})=>worldAvailable(f,e.key)-list.filter(o=>o.materialSiteId===f.id).reduce((n,o)=>n+o.w,0)>=load);
      if(!source)break;
      const f=source.f,distance=Math.max(1,Math.round(km(f.node,e.region))),o={id:nid(),worldId:e.id,title:'Regionálna operácia: '+D.MATERIAL_PRODUCTS[e.key].n,cargo:'world-'+e.key,group:'bulk',eq:'tipper',cls:'tipper',w:load,from:f.node,to:e.region,km:distance,pay:Math.max(100,round(110+distance*2.7,5)),dh:24,exp:Math.min(S.t+720,e.until-1440),client:'Regionálne zásobovacie centrum – '+cn(e.region),payer:'A',terms:14,materialSiteId:f.id,grade:e.key,materialPrice:0,transportOnly:true};
      if(o.exp<=S.t)break;
      S.market.orders.push(o);list.push(o);left-=load;
    }
  }
}
function worldDelivered(o,amount){
  if(!o.worldId||o.worldDelivered)return;
  o.worldDelivered=true;
  const w=livingWorld(),e=w.events.find(x=>x.id===o.worldId);
  if(!e||e.status!=='active'||S.t>=e.until||!o.materialLoaded)return;
  const delivered=Math.min(o.w,Math.max(0,e.target-e.delivered));if(delivered<=0)return;
  e.delivered=money2(e.delivered+delivered);e.trips++;e.invoiced=money2(e.invoiced+amount);
  w.tonnes=money2(w.tonnes+delivered);w.invoiced=money2(w.invoiced+amount);
  if(e.delivered>=e.target-1e-7)worldClose(e,'resolved');
}
function worldOperations(region=null){
  const w=livingWorld(),events=(region?w.events.filter(e=>e.region===region):w.events).map(e=>{
    const orders=S.market.orders.filter(o=>o.worldId===e.id&&o.exp>S.t).map(o=>({id:o.id,from:o.from,to:o.to,w:o.w,pay:o.pay,km:o.km,exp:o.exp,source:materialSite(o.materialSiteId)?.name||cn(o.from)}));
    const trips=S.jobs.filter(j=>j.order?.worldId===e.id&&!j.order.worldDelivered).map(j=>({id:j.id,vid:j.vid,from:j.order.from,to:j.order.to,w:j.order.w,loaded:!!j.order.materialLoaded,plate:V(j.vid)?.plate||'',due:j.due}));
    return {...e,affected:e.siteId?materialSite(e.siteId)?.name:null,material:D.MATERIAL_PRODUCTS[e.key]?.n||e.key,completedTrips:e.trips,orders,trips,inTransit:trips.reduce((n,j)=>n+j.w,0),remaining:Math.max(0,e.target-e.delivered),progress:e.delivered/e.target};
  });
  return {events,active:events.filter(e=>e.status==='active'&&e.until>S.t),nextDay:w.nextDay,resolved:w.resolved,expired:w.expired,tonnes:w.tonnes,invoiced:w.invoiced};
}

function livingEconomy(){
  if(S.livingEconomy?.version===1)return S.livingEconomy;
  const regions={};
  for(const region of SK_KRAJE){const products={};for(const key of MARKET_KEYS)products[key]={index:1,demand:0,fulfilled:0,player:0,stock:0,capacity:0,produced:0,shortage:0,rivalDemand:0,history:[]};regions[region]={development:1,freight:1,deliveries:0,projects:0,activity:0,completed:0,products};}
  return S.livingEconomy={version:1,lastDay:Math.floor(S.t/1440),lastUpdate:null,regions,pending:{},plants:{}};
}
function marketGrade(key){return key==='stone3263'?'stone63':QUARRY_GRADES.includes(key)&&key!=='stone63'?'stone32':key;}
function marketIndex(city,key){key=marketGrade(key);return livingEconomy().regions[marketRegion(city)]?.products[key]?.index??1;}
function marketFreightIndex(city){return livingEconomy().regions[marketRegion(city)]?.freight??1;}
function marketDelivery(city){const r=livingEconomy().regions[marketRegion(city)];if(r){r.deliveries++;r.activity=Math.min(10000,r.activity+1);}}
function marketProject(city){const r=livingEconomy().regions[marketRegion(city)];if(r){r.projects++;r.completed=Math.min(1000,r.completed+1);}}
function marketPlayerSale(city,key,qty){key=marketGrade(key);const area=marketRegion(city);if(!area||!MARKET_KEYS.includes(key)||!Number.isFinite(qty)||qty<=0)return;const m=livingEconomy(),bucket=m.pending[area]||(m.pending[area]={});bucket[key]=money2((bucket[key]||0)+qty);}
function marketReserve(f,key){
  let reserve=materialReserved(f.id,key);
  for(const plan of S.calendar||[])if(calPending(plan)){
    const o=plan.offer||S.market.orders.find(o=>o.id===plan.offerId);
    if(plan.kind==='order'&&o?.materialSiteId===f.id&&o.grade===key)reserve+=o.w;
    if(plan.kind==='material'){const ph=P_(plan.pid)?.phases[plan.phase];if(ph?.sourceId===f.id&&ph.grade===key)reserve+=ph.w;}
  }
  for(const plan of S.pend||[])if(plan.kind==='material'){const ph=P_(plan.pid)?.phases[plan.i];if(ph?.sourceId===f.id&&ph.grade===key)reserve+=ph.w;}
  return reserve;
}
function marketRivalNeed(p){const need={};for(const ph of p.phases||[])if(ph.k==='material'){const k=ph.grade||({steel:'rebar',concrete:'precast',gravel:'stone32',asphalt:'asphalt'})[ph.mat];if(MARKET_KEYS.includes(k))need[k]=(need[k]||0)+Math.max(0,ph.qty*ph.w);}return need;}
function marketNearest(facilities,region,key){
  const city=CITY[region];return facilities.filter(f=>facilityProducts(f).includes(key)).map(f=>({f,dist:hv([city.lon,city.lat],[CITY[f.city].lon,CITY[f.city].lat])})).filter(x=>x.dist<=(key==='readymix'?85:250)).sort((a,b)=>a.dist-b.dist||a.f.id-b.f.id).map(x=>x.f);
}
function tickLivingEconomy(){
  const market=livingEconomy(),day=Math.floor(S.t/1440);if(day<=market.lastDay)return;
  market.lastDay=day;market.lastUpdate=S.t;
  const sites=D.MATERIAL_SITES,work=isWorkday(S.t),seasonal=[0,1,11].includes(date(S.t).getUTCMonth())?.87:[4,5,6,7,8].includes(date(S.t).getUTCMonth())?1.12:1;
  const factories=operatingSites(),industrialDemand={};
  for(const x of factories){
    const inputs=industrialDemand[x.region]??={};
    for(const [key,n] of Object.entries(REGION_SECTORS[x.sector].needs))inputs[key]=(inputs[key]||0)+n;
  }
  const pools={},room={},produced={},rivalDemand={},local={},reserves={};
  for(const region of SK_KRAJE){pools[region]={};produced[region]={};rivalDemand[region]={};local[region]={};for(const k of MARKET_KEYS){pools[region][k]=marketNearest(sites,region,k);local[region][k]=sites.filter(f=>marketRegion(f.city)===region&&facilityProducts(f).includes(k));}}
  // Rival construction budgets were prepaid on award; no extra rival debit for this aggregate material model.
  for(const c of S.competitors||[])for(const p of c.living?.projects||[])if(p.status==='active'&&p.end>S.t){const r=marketRegion(p.city);if(!r)continue;const days=Math.max(1,(p.end-p.start)/1440);for(const [k,n] of Object.entries(p.materialNeed||{}))if(MARKET_KEYS.includes(k)&&Number.isFinite(n))rivalDemand[r][k]=(rivalDemand[r][k]||0)+Math.max(0,n-(plantDemandState().find(d=>d.id==='rival:'+c.id+':'+p.id+':'+k)?.delivered||0))/days;}
  const delta=(f,k,qty)=>{const a=siteData(f);a.stock[k]=Math.round(Math.max(0,(a.stock[k]||0)+qty)*1e6)/1e6;};
  for(const f of sites)for(const k of facilityProducts(f))reserves[f.id+'|'+k]=marketReserve(f,k);
  const free=(f,k)=>Math.max(0,(siteData(f).stock[k]||0)-(reserves[f.id+'|'+k]||0)-MARKET_CAP(k)*.10);
  const production=(f,k,qty)=>{if(qty<=0)return;delta(f,k,qty);const r=marketRegion(f.city);produced[r][k]=(produced[r][k]||0)+qty;market.plants[f.id].produced+=qty;market.plants[f.id].output[k]=qty;};
  for(const f of sites){const info=market.plants[f.id]={produced:0,inputMissing:false,capacity:0,inputs:{},offtake:{},output:{}};for(const k of facilityProducts(f)){
    if(!MARKET_KEYS.includes(k))continue;
    const cap=MARKET_CAP(k),rate=MARKET_RECIPES[k]?(k==='asphalt'?45:k==='readymix'?32:12)*12:cap*.58;
    const limit=work?Math.floor(rate*(.85+.15*Math.sin(day*.34+Math.abs(f.id)*.8))*worldProductionFactor(f)):0;
    room[f.id+'|'+k]=Math.min(limit,Math.max(0,cap-(siteData(f).stock[k]||0)));info.capacity+=limit;
    if(!MARKET_RECIPES[k])production(f,k,room[f.id+'|'+k]);
  }}
  // Recipe inputs come from nearby external inventories only, not the player's production or stocks.
  for(const f of sites){const r=marketRegion(f.city);for(const k of facilityProducts(f)){
    const recipe=MARKET_RECIPES[k];if(!recipe)continue;let qty=room[f.id+'|'+k]||0;
    if(qty<=0)continue;const wanted=qty;
    for(const [input,ratio] of Object.entries(recipe)){const list=pools[r][input]||[];qty=Math.min(qty,list.reduce((n,x)=>n+free(x,input),0)/ratio);}
    qty=Math.floor(qty*10)/10;if(qty+0.1<wanted)market.plants[f.id].inputMissing=true;
    if(qty<=0)continue;
    for(const [input,ratio] of Object.entries(recipe)){let left=qty*ratio;for(const x of pools[r][input]||[]){const take=Math.min(left,free(x,input));if(take<=0)continue;delta(x,input,-take);const inputs=market.plants[x.id].inputs;inputs[input]=(inputs[input]||0)+take;left-=take;if(left<=1e-7)break;}}
    production(f,k,qty);
  }}
  // Rotate regional buying priority daily, avoiding systematic preference for one region.
  const regions=SK_KRAJE.slice(day%8).concat(SK_KRAJE.slice(0,day%8));
  for(const region of regions){const r=market.regions[region],pulse=1+.13*Math.sin(day*.24+SK_KRAJE.indexOf(region)*1.6);
    r.development=Math.round(marketBound(r.development+Math.min(.01,r.activity*.00018+r.completed*.002),1,1.35)*10000)/10000;
    r.activity=0;r.completed=0;
    let demandTotal=0,shortageTotal=0;
    for(const key of MARKET_KEYS){const row=r.products[key],list=pools[region][key],near=local[region][key];
      const cap=near.reduce((n,f)=>n+MARKET_CAP(key),0),baseline=MARKET_BASE[key]+cap*.36;
      const rival=Math.min(2500,Math.max(0,rivalDemand[region][key]||0)),player=Math.max(0,market.pending[region]?.[key]||0);
      const extra=money2(worldExtraDemand(region,key)*(work?1:.22));
      const factoryDemand=industrialDemand[region]?.[key]||0;
      const demand=money2(baseline*seasonal*pulse*r.development*(work?1:.22)+rival*(work?1:.22)+extra+factoryDemand);
      const refinerySupply=key==='bitumen'?money2(factories.filter(x=>x.sector==='refinery'&&x.region===region).reduce((n,x)=>n+30*(S.investments?.stats[x.id]?.utilization??0),0)):0;
      let fulfilled=Math.min(refinerySupply,Math.max(0,demand-player)),left=Math.max(0,demand-player-fulfilled);
      for(const f of list){const take=Math.min(left,free(f,key));if(take<=0)continue;delta(f,key,-take);const off=market.plants[f.id].offtake;off[key]=(off[key]||0)+take;fulfilled+=take;left-=take;if(left<=1e-7)break;}
      Object.assign(row,{demand,fulfilled:money2(fulfilled),player,shortage:money2(Math.max(0,left)),rivalDemand:money2(rival),worldDemand:extra,factoryDemand,refinerySupply,capacity:cap,produced:money2((produced[region][key]||0)+refinerySupply)});
      demandTotal+=demand;shortageTotal+=row.shortage;
    }
    r.freight=money2(marketBound(r.freight*.65+(.9+r.development*.10+shortageTotal/Math.max(1,demandTotal)*.22)*.35,.90,1.30));
  }
  // Update prices after ALL regions have cleared, from remaining stocks and unmet demand.
  for(const region of SK_KRAJE){const r=market.regions[region];for(const key of MARKET_KEYS){const row=r.products[key],list=pools[region][key],near=local[region][key];
    row.stock=money2(near.reduce((n,f)=>n+Math.max(0,siteData(f).stock[key]||0),0));
    const availability=row.capacity?row.stock/row.capacity:list.length?list.reduce((n,f)=>n+Math.max(0,siteData(f).stock[key]||0),0)/(list.length*MARKET_CAP(key)):0;
    const shortage=row.shortage/Math.max(1,row.demand),surplus=Math.max(0,row.player+row.refinerySupply-row.demand)/Math.max(1,row.demand);
    const target=marketBound(1+(.58-availability)*.28+shortage*.35-Math.min(.22,surplus*.12),.76,1.55);
    row.index=Math.round(marketBound(row.index*.64+target*.36,.76,1.55)*1000)/1000;
    row.history.push({day,index:row.index,player:row.player,fulfilled:row.fulfilled,shortage:row.shortage});if(row.history.length>30)row.history.shift();
  }}
  investmentOutput(factories,market);
  market.pending={};
}
function livingMarketMap(key='stone32'){
  if(!MARKET_KEYS.includes(key))key='stone32';
  const m=livingEconomy();return SK_KRAJE.map((region,id)=>{const r=m.regions[region],x=r.products[key];return {id,region,key,name:D.MATERIAL_PRODUCTS[key].n,price:money2(D.MATERIAL_PRODUCTS[key].price*x.index),index:x.index,shortage:x.shortage,demand:x.demand,freight:r.freight};});
}
function livingMarket(region){
  const m=livingEconomy(),key=SK_KRAJE.includes(region)?region:marketRegion(S.company.hq)||'PO',r=m.regions[key];
  const products=MARKET_KEYS.map(k=>{const x=r.products[k],sites=D.MATERIAL_SITES.filter(f=>marketRegion(f.city)===key&&facilityProducts(f).includes(k));
    const stock=money2(sites.reduce((n,f)=>n+availableMaterial(f,k),0)),base=D.MATERIAL_PRODUCTS[k].price;
    const player30=x.history.reduce((n,h)=>n+(h.player||0),0),external30=x.history.reduce((n,h)=>n+(h.fulfilled||0),0);
    return {...x,key:k,name:D.MATERIAL_PRODUCTS[k].n,price:money2(base*x.index),stock,player30:money2(player30),playershare:player30+external30>0?player30/(player30+external30):0};});
  return {region:key,lastUpdate:m.lastUpdate,development:r.development,freight:r.freight,deliveries:r.deliveries,projects:r.projects,products,regions:SK_KRAJE.map(k=>({key:k,development:m.regions[k].development,freight:m.regions[k].freight,shortage:money2(Object.values(m.regions[k].products).reduce((n,x)=>n+x.shortage,0))})),pending:{...(m.pending[key]||{})}};
}

function soilFee(f){return f.own?(f.type==='soil'?1.2:1.5):Math.round((f.type==='recycle'?6:8)*(f.m||1)*100)/100;}
function facilityOpen(f,t=S.t){const m=minOfDay(t);return (!f.readyAt||f.readyAt<=t)&&(isWorkday(t)||f.own&&f.weekend)&&m>=360&&m<1080;}
function facilityDistance(f,city){return Math.max(1,Math.round(km(f.node||f.city,city)*10)/10);}
function materialReserved(id,k){
  return S.jobs.reduce((a,j)=>{
    const o=j.order;if(o?.materialSiteId!==id||o.materialLoaded)return a;
    if(o.concreteBatch&&materialSite(id)?.own)return a+(k==='readymix'?concreteStockPart(o):(o.w-concreteStockPart(o))*(D.FACILITY_TYPES.concrete.recipe[k]||0));
    return a+(o.grade===k?o.w:0);
  },0)
    +(S.projects||[]).filter(p=>p.status==='active').reduce((n,p)=>n+p.phases.reduce((v,ph)=>{const c=ph.subContract;return v+(c?.materialSiteId===id&&c.grade===k?c.materialTonnes:0);},0),0);
}
function availableMaterial(f,k){return Math.max(0,(siteData(f).stock[k]||0)-materialReserved(f.id,k));}
function activeSoilLoads(id){
  return (S.projects||[]).filter(p=>p.status==='active'&&p.earthwork?.destination===id).reduce((a,p)=>a+earthworkStock(p).onTruck*soilDensity,0);
}
function totalSiteStock(f){return Object.values(siteData(f).stock).reduce((a,b)=>a+b,0);}
function freeSoil(f){return f.own?Math.max(0,D.FACILITY_TYPES[f.type].capacity-totalSiteStock(f)-activeSoilLoads(f.id)):Infinity;}
function gateQueue(f){const a=siteData(f);a.queue=a.queue.filter(q=>q.seen>=S.t-1);return a.queue;}
function facilityGate(f,token,minutes){
  const a=siteData(f),q=gateQueue(f);let u=q.find(x=>x.token===token);
  if(!u){u={token,left:minutes,seen:S.t,worked:-1};q.push(u);}
  u.seen=S.t;
  if(!facilityOpen(f)||q[0]!==u||a.lastGate===S.t)return false;
  u.worked=a.lastGate=S.t;
  u.left-=f.own&&f.type==='warehouse'?yardEffects(yardLayout(f.city)).loading:1;if(u.left>0)return false;
  q.shift();return true;
}
function siteInfo(f){
  if(f.own)plantFleet(f);
  const v=siteData(f), q=v.queue.filter(x=>x.seen>=S.t-1);
  return {...f,kind:D.SITE_TYPES[f.type],products:facilityProducts(f).map(k=>({key:k,name:D.MATERIAL_PRODUCTS[k].n,price:sitePrice(f,k),stock:v.stock[k]||0,available:availableMaterial(f,k)})),market:f.own?null:livingEconomy().plants[f.id]||null,open:facilityOpen(f),queue:q.length,wait:q.reduce((a,x)=>a+x.left,0),received:v.received,sold:v.sold,processed:v.processed,waste:v.waste,expense:v.expense,income:v.income,soil:soilAccepts(f),fee:soilAccepts(f)?soilFee(f):null,free:soilAccepts(f)&&f.own?freeSoil(f):null,capacity:f.own?facilityCapacity(f):null,total:totalSiteStock(f),raw:v.stock.rubble||0};
}
function materialSites(){return allMaterialSites().map(siteInfo);}
function siteRecord(f,txt,tonnes,amount){
  const m=materialsState();m.entries.unshift({t:S.t,id:f.id,txt,tonnes,amount});
  if(m.entries.length>150)m.entries.length=150;
}
function buyMaterialFacility(type,city,product='stone32'){
  if(type==='terminal')return chainBuildTerminal(city);
  const opt=D.FACILITY_TYPES[type];
  if(!opt||!CITY_IDS.includes(city)||isForeign(city))return 'Vyberte typ prevádzky a slovenské mesto.';
  if((opt.recipe||['warehouse','distribution'].includes(type))&&!isBase(city))return 'Najprv otvorte pobočku v tomto meste.';
  if(type==='quarry'&&!['stone32','stone63'].includes(product))return 'Vyberte frakciu lomového kameniva.';
  if(materialsState().owned.some(f=>f.type===type&&f.city===city))return 'Takúto prevádzku v tomto meste už máte.';
  if(S.money<opt.price)return 'Nedostatok prostriedkov na investíciu.';
  const f={id:nid(),type,name:opt.n+' – '+cn(city),city,node:city,local:0,m:1,own:true,product:type==='quarry'?product:null,weekend:false,producing:true,investment:opt.price};
  if(['warehouse','distribution'].includes(type))Object.assign(f,{readyAt:S.t+opt.days*1440,buildStart:S.t});
  if(opt.recipe)Object.assign(f,{readyAt:S.t+opt.days*1440,buildStart:S.t,operatorId:null,wear:0,maintenanceUntil:0,producing:false,lastRun:null});
  f.plantFleet={mode:'own',units:[]};plantFleet(f);
  materialsState().owned.push(f);siteData(f);post('investicie-materialy','Investícia – '+f.name,-opt.price);siteRecord(f,'Otvorenie prevádzky',0,-opt.price);return '';
}
function setMaterialFacility(id,key,value){
  const f=materialSite(id);if(!f||!f.own||!['weekend','producing'].includes(key))return 'Prevádzku nemožno meniť.';
  if(value&&key==='producing'&&f.readyAt>S.t)return 'Prevádzka sa ešte stavia.';
  f[key]=!!value;return '';
}
function buyRubble(id,amount){
  const f=materialSite(id),n=Number(amount);if(!f?.own||f.type!=='recycle'||!Number.isFinite(n)||n<=0||n>500)return 'Vyberte množstvo sute od 0 do 500 t.';
  const a=siteData(f),k=Math.round(n*10)/10,price=k*D.MATERIAL_PRODUCTS.rubble.price;
  if(k<=0||totalSiteStock(f)+activeSoilLoads(f.id)+k>D.FACILITY_TYPES[f.type].capacity)return 'Nedostatok priestoru v areáli.';
  if(S.money<price)return 'Nedostatok peňazí.';
  a.stock.rubble=(a.stock.rubble||0)+k;a.expense+=price;post('materialy','Dovezená triedená suť – '+f.name,-price);siteRecord(f,'Príjem sute od externého dodávateľa',k,-price);return '';
}
const DAILY_SALE_LIMIT=1000;
function saleRemaining(f){
  const a=siteData(f);
  const used=a.saleDay===ledgerDay(S.t)?a.saleToday||0:0;
  return Math.max(0,(DAILY_SALE_LIMIT*10-Math.round(used*10))/10);
}
// Automatický odber priamo v lome. Rozpočet rozdeľujeme v desatinách tony.
function quarrySales(id){
  const f=materialSite(id);
  if(!f?.own||f.type!=='quarry')return null;
  const cfg=f.autoSales,day=ledgerDay(S.t),today=cfg?.day===day;
  const rows=QUARRY_GRADES.map(key=>({
    key,target:cfg?.targets[key]??150,reserve:cfg?.reserves[key]??0,
    sold:today?cfg.sold[key]||0:0,available:availableMaterial(f,key)
  }));
  return {enabled:!!cfg?.enabled,rows,remaining:saleRemaining(f),revenue:today?cfg.revenue:0};
}
function quarrySalesSet(id,enabled,targets,reserves){
  const f=materialSite(id),info=quarrySales(id);
  if(!info||typeof enabled!=='boolean')return 'Vyberte vlastný kameňolom.';
  const valid=(n,max)=>Number.isFinite(n)&&n>=0&&n<=max&&Number.isInteger(n);
  if(QUARRY_GRADES.some(k=>!valid(targets?.[k],DAILY_SALE_LIMIT)||!valid(reserves?.[k],1000000)))
    return 'Zadajte celé tony. Denný cieľ je 0 až '+DAILY_SALE_LIMIT+' t, rezerva nesmie byť záporná.';
  const copy=obj=>Object.fromEntries(QUARRY_GRADES.map(k=>[k,obj[k]]));
  f.autoSales={enabled,targets:copy(targets),reserves:copy(reserves),day:ledgerDay(S.t),
    sold:Object.fromEntries(info.rows.map(r=>[r.key,r.sold])),revenue:info.revenue};
  return '';
}
function tickQuarrySales(){
  if(S.t%60!==0)return;
  for(const f of S.materials?.owned||[]){
    const cfg=f.autoSales;
    if(f.type!=='quarry'||!cfg?.enabled||!facilityOpen(f))continue;
    const day=ledgerDay(S.t);
    if(cfg.day!==day){cfg.day=day;cfg.sold={};cfg.revenue=0;}
    const {rows,remaining}=quarrySales(f.id);
    if(remaining<.1)continue;
    const wants=rows.map(r=>Math.max(0,Math.floor(Math.min(r.target-r.sold,r.available-r.reserve-protectedLoads(f,r.key))*10+1e-7)));
    const total=wants.reduce((a,b)=>a+b,0);
    if(!total)continue;
    const budget=Math.min(total,Math.round(remaining*10));
    const shares=wants.map((n,i)=>({i,amount:Math.floor(n*budget/total),rest:n*budget%total}));
    let extra=budget-shares.reduce((a,b)=>a+b.amount,0);
    shares.sort((a,b)=>b.rest-a.rest||(a.i+day)%rows.length-(b.i+day)%rows.length);
    for(const share of shares){
      if(extra>0){share.amount++;extra--;}
      if(!share.amount)continue;
      const key=rows[share.i].key,qty=share.amount/10,before=siteData(f).income;
      if(sellMaterial(f.id,key,qty))continue;
      cfg.sold[key]=money2((cfg.sold[key]||0)+qty);
      cfg.revenue=money2(cfg.revenue+siteData(f).income-before);
    }
  }
}
function sellMaterial(id,k,amount,expectedUnit=null){
  const f=materialSite(id),n=Number(amount);if(!f?.own||f.readyAt>S.t||!facilityProducts(f).includes(k)||!Number.isFinite(n)||n<=0||n>DAILY_SALE_LIMIT)return 'Neplatný predaj (najviac '+DAILY_SALE_LIMIT+' t).';
  const a=siteData(f),v=Math.round(n*10)/10,day=Math.floor((S.t+360)/1440);
  if(a.saleDay!==day){a.saleToday=0;a.saleDay=day;}
  if(v<=0||v>availableMaterial(f,k)+1e-7)return 'Materiál nie je voľný na sklade.';
  if(v>saleRemaining(f))return 'Denný limit odberu je '+DAILY_SALE_LIMIT+' t. Dnes zostáva '+saleRemaining(f)+' t.';
  const unit=sitePrice(f,k)*.85;if(expectedUnit!=null&&Math.abs(unit-expectedUnit)>1e-7)return 'Trhová cena sa zmenila, potvrďte novú cenu.';
  const price=round(v*unit,.01);
  a.stock[k]=Math.max(0,a.stock[k]-v);a.sold+=v;a.saleToday+=v;a.income+=price;marketPlayerSale(f.city,k,v);
  post('trzby-materialy','Predaj s odberom zákazníka – '+D.MATERIAL_PRODUCTS[k].n+' · '+f.name,price);siteRecord(f,'Predaj '+D.MATERIAL_PRODUCTS[k].n,v,price);return '';
}
// Výrobné prevádzky používajú spoločné zásoby materiálového modulu, s oddelenými kontraktmi pre mesto.
function industryCampuses(){return [...new Set(baseCities())];}
function industryContracts(city){return materialsState().contracts.filter(c=>c.city===city);}
function industryQuote(city,sid,key,volume,days,offer){
  const f=materialSite(sid),n=Number(volume),d=Number(days),price=Number(offer),list=f&&D.MATERIAL_PRODUCTS[key]?sitePrice(f,key):0;
  if(!isBase(city)||!f||f.own||!facilityProducts(f).includes(key)||!list||!Number.isInteger(n)||n<100||n>10000||![30,90,180].includes(d))return {error:'Vyberte dodávateľa, frakciu, 100 – 10 000 t a platnosť.'};
  const discount=Math.min(.18,.025+Math.log10(n/100)*.055+(d===180?.035:d===90?.02:0));
  const min=money2(list*(1-discount)),ask=offer==null?min:price;
  if(!Number.isFinite(ask)||ask<min||ask>list)return {list,min,discount,error:'Dodávateľ prijme cenu od '+min.toFixed(2)+' do '+list.toFixed(2)+' €/t.'};
  return {list,min,price:money2(ask),discount:1-ask/list,volume:n,days:d,error:''};
}
function industrySign(city,sid,key,volume,days,offer){
  const q=industryQuote(city,sid,key,volume,days,offer);if(q.error)return q.error;
  if(industryContracts(city).some(c=>c.sid===+sid&&c.key===key&&c.until>S.t&&c.remaining>0))return 'Na túto komoditu už máte platnú zmluvu.';
  materialsState().contracts.push({id:nid(),city,sid:+sid,key,price:q.price,volume:q.volume,remaining:q.volume,start:S.t,until:S.t+q.days*1440});
  return '';
}
function industryCancel(id){
  const c=materialsState().contracts.find(x=>x.id===id);if(!c||c.until<=S.t)return 'Zmluva už nie je aktívna.';
  c.until=S.t;return '';
}
function industrySources(id,key){
  const f=materialSite(id);if(!f?.own||!(D.FACILITY_TYPES[f.type]?.recipe?.[key]||storageFacility(f)&&STORAGE_KEYS.includes(key)))return [];
  return allMaterialSites().concat(storageFacility(f)?foreignSupplySites():[]).filter(x=>x.id!==f.id&&facilityProducts(x).includes(key)&&(!x.readyAt||x.readyAt<=S.t)).map(x=>{
    const c=industryContracts(f.city).find(c=>c.sid===x.id&&c.key===key&&c.until>S.t&&c.remaining>0);
    return {id:x.id,name:x.name,city:x.city,foreign:!!x.foreign,own:x.own,price:x.own?0:c?.price??sitePrice(x,key),stock:availableMaterial(x,key),remaining:c?.remaining??null,contractId:c?.id??null,distance:facilityDistance(x,f.city)};
  }).sort((a,b)=>a.price-b.price||a.distance-b.distance);
}
/* Explicit, opt-in concrete logistics. Volume is placed, not stored as fresh concrete on site. */
const CONCRETE_DENSITY=2.35,CONCRETE_FRESH_MIN=150;
function concreteJobs(p,ph){return S.jobs.filter(j=>j.order?.concreteBatch&&j.order.projectId===p.id&&j.order.phase===ph.i);}
function concreteStockPart(o){return Math.max(0,Math.min(o.w,Number(o.concreteBatch?.stockTonnes)||0));}
function concreteRawAvailable(f){
  return !f?.own?0:Math.max(0,Math.min(...Object.entries(D.FACILITY_TYPES.concrete.recipe).map(([k,r])=>availableMaterial(f,k)/r)));
}
function concreteAvailable(f){
  if(!f||f.type!=='concrete')return 0;
  const stock=availableMaterial(f,'readymix');
  return f.own?stock+concreteRawAvailable(f):stock;
}
function concreteGateReady(f){return !!f&&f.type==='concrete'&&facilityOpen(f)&&(!f.own||plantPlan(f).rate>0);}
function concreteDispatchAvailable(f){return concreteGateReady(f)?availableMaterial(f,'readymix')+(f.own&&concretePlantReady(f)?concreteRawAvailable(f):0):0;}
function concreteMaterialIssue(f,o,physical=false){
  if(!f)return 'Betonáreň už nie je dostupná.';
  const amount=k=>physical?(siteData(f).stock[k]||0):availableMaterial(f,k);
  const own=f.own,stock=own?concreteStockPart(o):o.w,fresh=own?o.w-stock:0;
  if(amount('readymix')+EARTH_EPS<stock)return 'Nedostatok rezervovanej betónovej zmesi.';
  if(fresh>EARTH_EPS){
    const missing=Object.entries(D.FACILITY_TYPES.concrete.recipe).filter(([k,r])=>amount(k)+EARTH_EPS<fresh*r);
    if(missing.length)return 'Chýbajú suroviny: '+missing.map(([k])=>D.MATERIAL_PRODUCTS[k].n).join(', ')+'.';
  }
  return '';
}
function concreteLoadIssue(f,o){
  if(!f||!facilityOpen(f))return 'Betonáreň zatvorená';
  if(!concreteGateReady(f))return 'Čaká na nakladaciu techniku';
  if(f.own&&o.w-concreteStockPart(o)>EARTH_EPS&&!concretePlantReady(f))return 'Čaká na výrobu alebo obsluhu';
  return concreteMaterialIssue(f,o,true)||(S.money+EARTH_EPS<concreteBatchPrice(f,o)?'Čaká na hotovosť':'');
}
function concretePlantReady(f){
  if(!f||f.type!=='concrete'||!facilityOpen(f))return false;
  if(!f.own)return true;
  const op=P(f.operatorId);
  return !!(f.producing&&f.readyAt<=S.t&&!(f.maintenanceUntil>S.t)&&f.wear<100&&plantPlan(f).rate>0&&op&&officeOnDuty(op)&&!calendarGuard(['p:'+op.id],S.t+15));
}
function concreteSources(p){
  return allMaterialSites().filter(f=>f.type==='concrete'&&(!f.readyAt||f.readyAt<=S.t))
    .map(f=>({id:f.id,name:f.name,own:f.own,distance:facilityDistance(f,p.city),stock:concreteAvailable(f),readyStock:availableMaterial(f,'readymix'),rawStock:concreteRawAvailable(f),dispatchStock:concreteDispatchAvailable(f),price:f.own?plantPlan(f).perTon:sitePrice(f,'readymix')}))
    .filter(x=>x.distance<=90).sort((a,b)=>a.distance-b.distance||a.price-b.price);
}
function concreteInfo(p,ph){
  const plan=ph.concrete,stage=constructionStages(p,ph).find(x=>x.key==='concrete');
  if(!stage)return null;
  const jobs=concreteJobs(p,ph),pending=jobs.reduce((n,j)=>n+(j.order.concreteBatch.volume||0),0);
  const total=plan?.total??Math.max(1,Math.ceil((stage.qty-stage.done)*8));
  const baseline=plan?.baseline??stage.done,span=Math.max(EARTH_EPS,stage.qty-baseline);
  const cap=total*Math.max(0,Math.min(1,(Math.min(stage.end,constructionReadiness(p,ph).limit)-stage.start-baseline)/span));
  const placed=plan?.placed||0,remaining=Math.max(0,total-placed-pending);
  const source=plan&&concreteSources(p).find(x=>x.id===plan.sid);
  const forecast=source?remaining*CONCRETE_DENSITY*source.price+Math.ceil(remaining/7.6)*source.distance*2.15:0;
  return {stage,plan,total,placed,pending,remaining,capacity:cap,dispatchable:Math.max(0,Math.min(remaining,cap-placed-pending)),forecast,source,jobs:jobs.map(j=>({id:j.id,vid:j.vid,plate:V(j.vid)?.plate,volume:j.order.concreteBatch.volume,stage:jobLabel(j),eta:jobEta(j),loaded:!!j.order.materialLoaded,unloading:j.steps[j.si]?.ev==='delivered'}))};
}
function setConcretePlan(pid,i,sid,quantity,auto=false){
  const p=P_(pid),ph=p?.phases[i],stage=ph&&constructionStage(p,ph),n=Number(quantity);
  if(p?.status!=='active'||!ph?.crewId||stage?.key!=='concrete')return 'Najprv nasaďte vlastnú čatu na betonáž.';
  if(!concreteSources(p).some(x=>x.id===+sid)||!Number.isInteger(n)||n<1||n>5000)return 'Vyberte blízku betonáreň a objem 1 – 5 000 m³.';
  if(projectMachines(ph).some(u=>constructionAsset(u.mid)?.cat==='tipper'))return 'Uvoľnite domiešavač z technologickej etapy, aby mohol jazdiť po betón.';
  if(ph.concrete){
    if(n!==ph.concrete.total)return 'Objem už nastaveného projektu nemožno meniť.';
    if(concreteJobs(p,ph).length&&ph.concrete.sid!==+sid)return 'Najprv dokončite rozbehnuté jazdy.';
    Object.assign(ph.concrete,{sid:+sid,auto:!!auto});return '';
  }
  ph.concrete={sid:+sid,total:n,baseline:stage.done,placed:0,waste:0,trips:0,auto:!!auto};
  return '';
}
function clearConcretePlan(pid,i){
  const p=P_(pid),ph=p?.phases[i];
  if(p?.status!=='active'||!ph?.concrete)return 'Betonáž nemá podrobný plán.';
  if(concreteJobs(p,ph).length)return 'Najprv dokončite rozbehnuté jazdy.';
  if(ph.concrete.placed>EARTH_EPS)return 'Po prvej dodávke ostáva detailný režim až do dokončenia etapy.';
  delete ph.concrete;return '';
}
function concreteWorkLimit(p,ph,stage){
  if(!ph.concrete||stage.key!=='concrete')return Infinity;
  const x=ph.concrete,span=Math.max(0,stage.qty-x.baseline);
  return Math.max(0,stage.start+x.baseline+span*Math.min(1,x.placed/x.total)-ph.done);
}
function concreteLoadMinutes(o){const f=materialSite(o.materialSiteId),rate=f?.own?plantPlan(f).rate:D.FACILITY_TYPES.concrete.rate;return Math.max(12,Math.ceil((f?.own?o.w-concreteStockPart(o):o.w)/Math.max(1,rate)*60));}
function concreteBatchPrice(f,o){return f.own?(o.w-concreteStockPart(o))*plantPlan(f).perTon:o.w*o.materialPrice;}
function concreteContract(p,f,w){
  return materialsState().contracts.find(c=>c.sid===f.id&&c.key==='readymix'&&c.until>S.t&&(c.city===p.city||c.city===S.company.hq)&&
    c.remaining-S.jobs.reduce((n,j)=>n+(j.order?.concreteBatch?.contractId===c.id&&!j.order.materialLoaded?j.order.w:0),0)>=w-EARTH_EPS);
}
function concreteDispatchQuote(p,ph,v,d){return plantWithVehicle(v,[ph?.concrete?.sid],()=>concreteDispatchQuoteCore(p,ph,v,d))||{error:'Vozidlo patrí inému závodu alebo je na ceste.'};}
function concreteDispatchQuoteCore(p,ph,v,d){
  if(p?.status!=='active'||!ph?.crewId||!ph.concrete||constructionStage(p,ph)?.key!=='concrete')return {error:'Betonáž nie je aktívna.'};
  const info=concreteInfo(p,ph),f=materialSite(ph.concrete.sid);
  if(!v||!d||!equipOf(v).eq.includes('mixer')||v.trl||(!projectVehicleAvailable(v)&&!plantTransportAccess(v))||busyForQueue(v))return {error:'Vyberte voľný cestný autodomiešavač a vodiča.'};
  if(!f||!facilityOpen(f))return {error:'Betonáreň je mimo otváracích hodín.'};
  if(!concreteGateReady(f))return {error:'Betonáreň nemá dostupnú nakladaciu mechanizáciu.'};
  if(!projectWorkNow(p))return {error:'Stavba je mimo pracovnej zmeny.'};
  const volume=Math.floor(Math.min(info.dispatchable,equipOf(v).pay/CONCRETE_DENSITY,concreteDispatchAvailable(f)/CONCRETE_DENSITY)*10+EARTH_EPS)/10;
  if(volume<.1){if(info.dispatchable<.1)return {error:'Stavba zatiaľ neprijme ďalší objem.'};if(f.own&&concreteRawAvailable(f)>.235&&!concretePlantReady(f))return {error:'Výroba stojí alebo obsluha nie je dostupná; hotová zásoba je vyčerpaná.'};return {error:f.own?'Hotová zásoba je vyčerpaná a chýbajú suroviny: '+Object.entries(D.FACILITY_TYPES.concrete.recipe).filter(([k,r])=>availableMaterial(f,k)<.235*r).map(([k])=>D.MATERIAL_PRODUCTS[k].n).join(', ')+'.':'Dodávateľ nemá voľnú zásobu betónu.'};}
  const w=volume*CONCRETE_DENSITY,c=concreteContract(p,f,w);
  const o={title:'Čerstvý betón – '+p.n,cargo:'project',client:p.client,from:f.node,to:p.city,eq:'mixer',cls:'tipper',w,km:km(f.node,p.city),pay:0,dh:4,projectId:p.id,phase:ph.i,materialSiteId:f.id,grade:'readymix',materialPrice:f.own?0:c?.price??sitePrice(f,'readymix'),concreteBatch:{volume,contractId:c?.id??null,...(f.own?{stockTonnes:Math.min(w,availableMaterial(f,'readymix'))}:{})}};
  if(travelTime(route(o.from,o.to),speedOf(v))*1.25+15>=CONCRETE_FRESH_MIN)return {error:'Trasa je príliš dlhá pre čerstvý betón.'};
  const error=orderFit(v,o)||driverFit(d,v,o);
  if(error)return {error};
  const est=estimate(v,d,o);
  const drive=Math.ceil(est.tot/speedOf(v)*81),rest=Math.max(0,Math.ceil(((d.day||0)+drive-540)/540))*660+Math.max(0,Math.ceil(((d.cont||0)+drive-270)/270))*45;
  const end=S.t+Math.ceil(est.time*1.25)+Math.max(0,concreteLoadMinutes(o)-12)+siteInfo(f).wait+rest+30;
  if(!projectWorkNow(p,end)||!facilityOpen(f,S.t+Math.ceil(est.empty/speedOf(v)*81)+siteInfo(f).wait+concreteLoadMinutes(o)))return {error:'Dodávka by nestihla pracovný čas.'};
  const guard=calendarGuard(calVehicleKeys(v.id,d.id),end)||homeOrderFit(v,d,o,{...est,time:end-S.t});
  if(guard)return {error:guard};
  const price=concreteBatchPrice(f,o);
  if(S.money<price+est.fuel+est.toll)return {error:'Nedostatok hotovosti na betón a jazdu.'};
  return {error:'',o,volume,stockVolume:f.own?concreteStockPart(o)/CONCRETE_DENSITY:0,price,freight:est.fuel+est.toll,eta:end};
}
function concreteDispatch(pid,i,vid,did){
  const p=P_(pid),ph=p?.phases[i],v=V(vid),d=P(did),q=concreteDispatchQuote(p,ph,v,d);
  if(q.error)return q.error;
  const o={...q.o,id:nid(),exp:S.t+60};
  S.market.orders.push(o);const error=plantWithVehicle(v,[ph.concrete.sid],()=>acceptOrder(o.id,vid,did))??'Vozidlo je nedostupné.';
  if(error)S.market.orders=S.market.orders.filter(x=>x!==o);
  return error;
}
function tickConcreteSupply(p,ph){
  if(!ph.concrete?.auto||constructionStage(p,ph)?.key!=='concrete'||!officeDuty('dispecer').length)return;
  // Max. jedna nová jazda na 10 minút; kapacitu rezervujú existujúce objednávky.
  for(const v of S.vehicles.filter(v=>(v.status==='idle'||v.status==='plant'&&v.plantId===ph.concrete.sid)&&equipOf(v).eq.includes('mixer')).sort((a,b)=>Number(b.plantId===ph.concrete.sid)-Number(a.plantId===ph.concrete.sid))){
    const drivers=v.plantId!=null?[P(plantUnit(v)?.pid)].filter(Boolean):[P(v.drv),...S.staff].filter(Boolean);
    for(const d of drivers)if(!concreteDispatch(p.id,ph.i,v.id,d.id))return;
  }
}
function concreteLoad(job){
  const o=job.order,f=materialSite(o.materialSiteId),a=siteData(f);
  if(o.materialLoaded)return;
  if(f.own){
    const stocked=concreteStockPart(o),fresh=o.w-stocked;
    if(stocked>0)a.stock.readymix=Math.max(0,(a.stock.readymix||0)-stocked);
    if(fresh>EARTH_EPS){
      for(const [k,r] of Object.entries(D.FACILITY_TYPES.concrete.recipe))a.stock[k]=Math.max(0,(a.stock[k]||0)-fresh*r);
      plantConsume(f,plantPlan(f),fresh);a.processed+=fresh;f.wear=Math.min(100,(f.wear||0)+fresh/D.FACILITY_TYPES.concrete.rate*.45);
      f.lastRun=S.t;
    }
  }else a.stock.readymix=Math.max(0,(a.stock.readymix||0)-o.w);
  const price=concreteBatchPrice(f,o);
  a.sold+=o.w;o.materialLoaded=true;o.concreteBatch.loadedAt=S.t;
  if(f.own)a.expense+=price;else a.income+=price;
  if(price){post('materialy',(f.own?'Výroba':'Nákup')+' čerstvého betónu – '+f.name,-price);job.cost+=price;ecoData(job).material+=price;}
  const c=materialsState().contracts.find(c=>c.id===o.concreteBatch.contractId);if(c)c.remaining=Math.max(0,c.remaining-o.w);
  siteRecord(f,concreteStockPart(o)>0?'Expedícia pripravenej zmesi':'Namiešaná dávka na stavbu',o.w,-price);
}
function concreteDelivered(o,job){
  const p=P_(o.projectId);if(!p||o.concreteBatch.delivered)return;o.concreteBatch.delivered=true;
  p.cost+=job.cost||0;ecoMerge(ecoData(p),ecoData(job),true);job.ecoMerged=true;
  const ph=p.phases[o.phase],x=ph?.concrete,b=o.concreteBatch;
  if(!x||!o.materialLoaded)return;
  const valid=p.status==='active'&&ph.crewId&&constructionStage(p,ph)?.key==='concrete'&&S.t-b.loadedAt<=CONCRETE_FRESH_MIN&&projectWorkNow(p);
  const volume=valid?Math.max(0,Math.min(b.volume,x.total-x.placed,concreteInfo(p,ph).capacity-x.placed)):0;
  x.placed=Math.min(x.total,x.placed+volume);x.waste+=b.volume-volume;x.trips++;
  emit(volume>=b.volume-EARTH_EPS?'ok':'warn',p.n+': '+Math.round(volume*10)/10+' m³ čerstvého betónu'+(b.volume-volume>EARTH_EPS?' · odpad '+Math.round((b.volume-volume)*10)/10+' m³':'')+'.');
}
function industryIncoming(id){return materialsState().inbound.filter(o=>o.id===id).map(o=>{
  const j=o.jobId&&J(o.jobId);
  return j?{...o,eta:jobEta(j),vid:j.vid,plate:V(j.vid)?.plate,stage:jobLabel(j),progress:jobProgress(j),unloading:j.steps[j.si]?.ev==='industryDelivered',unloadProgress:j.steps[j.si]?.ev==='industryDelivered'?1-(j.steps[j.si].left/Math.max(1,j.steps[j.si].total||15)):0,near:j.si>=3||j.si===2&&(j.steps[2].len-j.steps[2].done)<=2}:o;
}).concat(chainIncoming(id));}
function industryEquip(key){return ({cement:'cement',bitumen:'bitumen',water:'water',readymix:'mixer',precast:'curtain',rebar:'curtain'})[key]||'tipper';}
function industryTransportFit(id,key,sid,quantity,vid,did,saleCity=null){
  const v=V(vid);return plantWithVehicle(v,saleCity?[+sid]:[+id,+sid],()=>industryTransportFitCore(id,key,sid,quantity,vid,did,saleCity))||{error:'Vozidlo patrí inému závodu alebo je na ceste.'};
}
function industryTransportFitCore(id,key,sid,quantity,vid,did,saleCity=null){
  const v=V(vid),p=P(did),src=materialSite(sid),dst=materialSite(id),n=Number(quantity);
  if(!v||!p||!src||!D.MATERIAL_PRODUCTS[key]||(!dst&&!saleCity)||!Number.isFinite(n)||n<1||n>500)return {error:'Vyberte vozidlo, vodiča a množstvo.'};
  const from=src.node,to=saleCity||dst.node;
  const intl=isForeign(src.city)||isForeign(saleCity||dst?.city)||isForeign(v.city);
  if(intl&&!S.company.euLicense)return {error:'Na medzinárodnú dopravu potrebujete licenciu Spoločenstva.'};
  if(intl&&['readymix','asphalt'].includes(key))return {error:'Čerstvý betón a horúci asfalt vyžadujú lokálne dodanie.'};
  const o={title:(saleCity?'Predaj a doprava: ':'Zásobovanie: ')+D.MATERIAL_PRODUCTS[key].n,client:saleCity?'Odberateľ materiálu':dst.name,from,to,eq:industryEquip(key),w:n,km:km(from,to),pay:0,dh:48,materialSiteId:src.id,grade:key,transportOnly:true,...(intl?{intl:true,cc:[countryOf(src.city),countryOf(saleCity||dst?.city)]}:{})};
  const error=orderFit(v,o)||driverFit(p,v,o);
  if(error)return {error};
  const est=estimate(v,p,o);
  const r1=route(v.city,from),r2=route(from,to),drive1=Math.ceil(roadKm(r1)/speedOf(v)*81),drive2=Math.ceil(roadKm(r2)/speedOf(v)*81),drive=drive1+drive2;
  const rest=Math.max(0,Math.ceil(((p.day||0)+drive-540)/540))*660+Math.max(0,Math.ceil(((p.cont||0)+drive-270)/270))*45;
  // Predbežný čas zohľadňuje aj zatvorené brány, prestávky a obslužný rad.
  const gateEnd=(f,t,work)=>{let left=Math.ceil(work),end=t;for(;left>0&&end<t+8*1440;end++)if(facilityOpen(f,end))left--;return left?Infinity:end;};
  const loaded=gateEnd(src,S.t+drive1+rest+ferryPart(r1).minutes,12+siteInfo(src).wait),arrive=loaded+drive2+ferryPart(r2).minutes;
  const end=(dst?gateEnd(dst,arrive,15+siteInfo(dst).wait):arrive+15)+45;
  if(!Number.isFinite(end))return {error:'Prevádzka nemá dostupnú zmenu.'};
  for(const {c,t} of contractSlots(v))if(end+homeTravel(v,o.to,p,drive,c.from)>t+60)return {error:'Jazda ohrozuje rámcovú zmluvu: '+c.client+' – '+fmtT(t+180)};
  const guard=calendarGuard(calVehicleKeys(vid,did),end)||homeOrderFit(v,p,o,{...est,time:end-S.t});
  if(guard)return {error:guard};
  return {error:'',o,est,end,freight:money2(est.fuel+est.toll+est.ferry+est.diets+est.wage+est.wear+est.capital),eta:end};
}
function industryTransportOptions(id,key,sid,n,saleCity=null){
  const out=[];
  for(const v of S.vehicles){
    const e=equipOf(v);if(!e.eq.includes(industryEquip(key))||e.pay<Number(n)-1e-7)continue;
    const people=v.plantId!=null?(plantWithVehicle(v,saleCity?[+sid]:[+id,+sid],()=>[P(plantUnit(v)?.pid)].filter(p=>p&&!driverFit(p,v,null)))||[]):S.staff.filter(p=>!driverFit(p,v,null)).sort((a,b)=>Number(b.id===v.drv)-Number(a.id===v.drv));
    for(const p of people){const q=industryTransportFit(id,key,sid,n,v.id,p.id,saleCity);out.push({vid:v.id,did:p.id,plate:v.plate,driver:p.n,name:assetName(v),pay:e.pay,...q});}
  }
  return out.sort((a,b)=>Number(!!a.error)-Number(!!b.error)||Number(V(b.vid)?.plantId!=null)-Number(V(a.vid)?.plantId!=null)||(a.freight||0)-(b.freight||0));
}
function industryDispatch(o,vid,did,details){
  const v=V(vid);o.industry=details;o.pay=details.revenue||0;
  return startJob({kind:'industry',vid,did,order:o,origin:v.city,steps:[makeDrive(v.city,o.from,false,'Jazda na nakládku'),makeWait(12,'Nakládka a váženie','loaded'),makeDrive(o.from,o.to,true),makeWait(15,'Vykládka a váženie','industryDelivered')]});
}
function industryDelivered(j){
  const o=j.order,x=o.industry;if(!x||x.delivered)return;
  x.delivered=true;
  if(o.intl){
    const days=Math.max(1,Math.ceil((S.t-j.start)/1440)),amount=days*D.DIET_ABROAD;
    post('mzdy','Zahraničné diéty – priemyselná doprava',-amount);ecoData(j).other+=amount;j.cost+=amount;logCost(V(j.vid),'ostatne','zahraničné diéty vodiča',amount);
  }
  const m=materialsState(),f=materialSite(x.dest||o.materialSiteId);
  if(x.dest){
    const a=siteData(f);a.stock[o.grade]=(a.stock[o.grade]||0)+o.w;a.received+=o.w;
    m.inbound=m.inbound.filter(k=>k.jobId!==j.id);
    siteRecord(f,'Vlastná doprava – dodané '+D.MATERIAL_PRODUCTS[o.grade].n,o.w,0);
  }else{
    const a=siteData(f);a.income+=x.revenue;post('trzby-materialy','Predaj s vlastnou dopravou – '+f.name,x.revenue);j.ecoRevenue=x.revenue;
    if(x.demandId)plantDemandDelivered(x.demandId,o.w,x.revenue);
    marketPlayerSale(o.to,o.grade,o.w);marketDelivery(o.to);siteRecord(f,'Predaj s dopravou '+D.MATERIAL_PRODUCTS[o.grade].n,o.w,x.revenue);
  }
  const q=ecoData(j);if(j.networkLinkId)industrialRecord(j.networkLinkId,o.w,ecoTotal(q));siteData(f).expense+=money2(q.fuel+q.toll+q.other);
  emit('ok',V(j.vid).plate+': '+o.title+' – dodané '+o.w+' t.');
}
function industrySaleQuote(id,key,city,qty,vid,did){
  const f=materialSite(id),n=Number(qty);
  if(!f?.own||f.readyAt>S.t||!CITY_IDS.includes(city)||!D.COUNTRIES[countryOf(city)]||!facilityProducts(f).includes(key)||!Number.isFinite(n)||n<1||n>500||Math.abs(n*10-Math.round(n*10))>1e-6)return {error:'Vyberte výrobok, cieľ a množstvo 1 – 500 t.'};

  if(n>availableMaterial(f,key)+1e-7||n>saleRemaining(f))return {error:'Nedostatok voľného materiálu alebo denný limit predaja.'};
  const q=industryTransportFit(null,key,id,n,vid,did,city);if(q.error)return q;
  const revenue=money2(n*D.MATERIAL_PRODUCTS[key].price*(f.m||1)*marketIndex(city,key)*.85+Math.ceil(n/20)*(35+facilityDistance(f,city)*2.15));
  return {...q,revenue,margin:money2(revenue-q.freight)};
}
function industrySale(id,key,city,qty,vid,did){
  const q=industrySaleQuote(id,key,city,qty,vid,did);if(q.error)return q.error;
  const a=siteData(materialSite(id)),day=Math.floor((S.t+360)/1440);
  if(a.saleDay!==day){a.saleDay=day;a.saleToday=0;}a.saleToday+=Number(qty);
  industryDispatch(q.o,vid,did,{revenue:q.revenue});return '';
}

function industryOrderQuote(id,key,sid,quantity,mode='external',vid=null,did=null){
  id=Number(id);const f=materialSite(id),n=Number(quantity),src=industrySources(id,key).find(x=>x.id===+sid);
  if(!f?.own||!src||!Number.isFinite(n)||n<1||n>500||Math.abs(n*10-Math.round(n*10))>1e-6||!['external','own'].includes(mode))return {error:'Vyberte dodávateľa a množstvo 1 – 500 t (na desatiny).'};
  if(f.readyAt>S.t)return {error:'Výrobná prevádzka sa ešte stavia.'};
  if(n>src.stock+1e-7)return {error:'Dodávateľ nemá voľné zásoby.'};
  if(src.remaining!=null&&n>src.remaining+1e-7)return {error:'Objednávka prevyšuje zostávajúci zmluvný objem.'};
  if(totalSiteStock(f)+industryIncoming(id).reduce((a,b)=>a+b.qty,0)+n>facilityCapacity(f)+1e-7)return {error:'Nedostatočná kapacita skladu vrátane objednávok na ceste.'};
  const local=src.own&&materialSite(sid).city===f.city;
  if(mode==='own'){
    if(local)return {error:'V rovnakom areáli použite interný presun.'};
    const q=industryTransportFit(id,key,sid,n,vid,did);if(q.error)return q;
    const material=money2(n*src.price);
    return {...q,src,n,material,total:material,error:S.money<material+q.freight?'Nedostatok hotovosti na materiál a odhad dopravy.':''};
  }
  const freight=local?0:money2(Math.ceil(n/20)*(35+src.distance*2.15)),material=money2(n*src.price);
  return {error:S.money<freight+material?'Nedostatok hotovosti.':'',src,n,freight,material,total:freight+material,eta:local?S.t:S.t+Math.ceil(src.distance/45*60+90),local};
}
function industryOrder(id,key,sid,qty,mode='external',vid=null,did=null){
  id=Number(id);const q=industryOrderQuote(id,key,sid,qty,mode,vid,did);if(q.error)return q.error;
  const f=materialSite(id),src=materialSite(sid),a=siteData(src),v=siteData(f);
  if(mode!=='own'){a.stock[key]=Math.max(0,(a.stock[key]||0)-q.n);a.sold+=q.n;}
  if(q.src.contractId){const c=materialsState().contracts.find(c=>c.id===q.src.contractId);c.remaining=Math.max(0,c.remaining-q.n);}
  if(q.total){v.expense+=q.total;post('materialy','Objednávka '+D.MATERIAL_PRODUCTS[key].n+' – '+f.name,-q.total);}
  if(mode==='own'){
    const job=industryDispatch(q.o,vid,did,{dest:f.id});ecoData(job).material=q.material;
    materialsState().inbound.push({deliveryId:nid(),id:f.id,key,qty:q.n,start:S.t,eta:q.eta,sid:+sid,jobId:job.id});siteRecord(f,'Vypravená vlastná doprava '+D.MATERIAL_PRODUCTS[key].n,q.n,-q.material);
  }
  else if(q.local){v.stock[key]=(v.stock[key]||0)+q.n;v.received+=q.n;siteRecord(f,'Interný presun '+D.MATERIAL_PRODUCTS[key].n,q.n,0);}
  else{materialsState().inbound.push({deliveryId:nid(),id:f.id,key,qty:q.n,start:S.t,eta:q.eta,sid:+sid});siteRecord(f,'Objednané '+D.MATERIAL_PRODUCTS[key].n,q.n,-q.total);}
  return '';
}
/* Production Logistics: outbound transfer and real multi-vehicle customer demand. */
function plantTransferDestinations(id,key){
  const f=materialSite(id);
  if(!f?.own||f.readyAt>S.t||!facilityProducts(f).includes(key))return [];
  return materialsState().owned.filter(x=>x.id!==f.id&&!(x.readyAt>S.t))
    .filter(x=>storageFacility(x)&&STORAGE_KEYS.includes(key)||D.FACILITY_TYPES[x.type]?.recipe?.[key])
    .map(x=>({id:x.id,name:x.name,city:x.city,type:x.type,local:x.city===f.city,free:Math.max(0,facilityCapacity(x)-totalSiteStock(x)-industryIncoming(x.id).reduce((n,o)=>n+o.qty,0))}))
    .sort((a,b)=>Number(b.local)-Number(a.local)||Number(storageFacility(materialSite(b.id)))-Number(storageFacility(materialSite(a.id)))||facilityDistance(f,a.city)-facilityDistance(f,b.city));
}
function plantDemandState(){const m=materialsState();m.demandSales??=[];return m.demandSales;}
function plantDemandHistory(){return plantDemandState().slice().reverse().slice(0,80).map(x=>({...x}));}
function demandHash(s){let h=2166136261;for(const c of s){h=Math.imul(h^c.charCodeAt(0),16777619);}return h>>>0;}
const PLANT_DEMAND_CITIES=Object.fromEntries(Object.keys(D.COUNTRIES).map(cc=>[cc,CITY_IDS.filter(c=>countryOf(c)===cc)]));
let foreignSupplyCache;
function foreignSupplySites(){
  return foreignSupplyCache??=Object.entries(PLANT_DEMAND_CITIES).filter(([cc])=>cc!=='SK').flatMap(([cc,cities],i)=>cities.slice(0,3).map((city,j)=>({id:-1000-i*3-j,name:'Priemyselný dodávateľ '+cn(city)+' · '+cc,type:'industrial',city,node:city,foreign:true,own:false,m:.95+((i+j)%7)*.035,products:['rebar','precast','cement','stone32','stone63','sand','gravel']})));
}
// Rival offers originate exclusively in awarded, still active construction contracts.
function plantRivalOffers(id,key){
  const f=materialSite(id);if(!f?.own||f.readyAt>S.t||!facilityProducts(f).includes(key)||['soil','rubble','readymix','bitumen','water'].includes(key))return [];
  const history=plantDemandState(),out=investmentInputs(f,key);
  for(const c of S.competitors||[])if(rivalActive(c))for(const p of c.living?.projects||[]){
    if(p.status!=='active'||p.end<=S.t||!(p.materialNeed?.[key]>0))continue;
    const distance=facilityDistance(f,p.city);if(distance>(key==='asphalt'?50:150))continue;
    const total=Math.floor(p.materialNeed[key]*10)/10,offerId='rival:'+c.id+':'+p.id+':'+key,record=history.find(x=>x.id===offerId),remaining=Math.max(0,total-(record?.sent||0));
    const pickupUnit=money2(sitePrice(f,key)*.93),unit=money2(pickupUnit+(40+distance*2.15)/20);
    out.push({id:offerId,key,city:p.city,cc:countryOf(p.city),country:'Slovensko',customer:c.n+' · '+p.name,project:p.name,cid:c.id,pid:p.id,total,remaining,unit,pickupUnit,distance,until:p.end,licensed:true,rival:true});
  }
  return out.sort((a,b)=>a.distance-b.distance||b.remaining-a.remaining);
}
function plantDemandRecord(offer,qty){
  const list=plantDemandState();let d=list.find(x=>x.id===offer.id);
  if(!d){d={id:offer.id,key:offer.key,city:offer.city,customer:offer.customer,total:offer.total,sent:0,delivered:0,revenue:0,until:offer.until,cid:offer.cid,pid:offer.pid};list.push(d);}
  d.sent=money2(d.sent+qty);
  const active=new Set(S.jobs.map(j=>j.order?.industry?.demandId));
  for(let i=list.length-1;i>=0&&list.length>160;i--)if(list[i].until<S.t&&!active.has(list[i].id)&&list[i]!==d)list.splice(i,1);
  return d;
}
function plantDemandDelivered(id,qty,revenue){
  const d=plantDemandState().find(x=>x.id===id);if(!d)return;
  d.delivered=money2(d.delivered+qty);d.revenue=money2(d.revenue+revenue);
  if(d.cid!=null){const c=(S.competitors||[]).find(x=>x.id===d.cid),p=c?.living?.projects.find(p=>p.id===d.pid);
    // Construction budgets were prepaid on award; book only the difference to the allocated baseline.
    if(c&&p){const baseline=money2(qty*(D.MATERIAL_PRODUCTS[d.key].price+8));rivalCash(c,baseline-revenue);rivalBook(c,0,revenue-baseline);rivalEvent(c,'Odber materiálu '+D.MATERIAL_PRODUCTS[d.key].n+' pre '+p.name+' ('+qty+' t).','ok');}
  }
}
function plantPickupQuote(id,key,offerId,quantity){
  const f=materialSite(id),offer=plantRivalOffers(id,key).find(x=>x.id===offerId),n=Number(quantity);
  if(!offer||!Number.isFinite(n)||n<1||n>DAILY_SALE_LIMIT||Math.abs(n*10-Math.round(n*10))>1e-6||n>offer.remaining+1e-7)return {error:'Neplatné množstvo alebo odberateľ.'};

  if(!facilityOpen(f))return {error:'Odber zákazníka je možný počas otvorenia prevádzky.'};
  if(n>availableMaterial(f,key)+1e-7||n>saleRemaining(f))return {error:'Nedostatok voľných zásob alebo denný limit predaja.'};
  return {error:'',offer,qty:n,rows:[],freight:0,revenue:money2(n*offer.pickupUnit),margin:money2(n*offer.pickupUnit),eta:S.t,pickup:true};
}
function plantPickup(id,key,offerId,quantity,expected){
  const q=plantPickupQuote(id,key,offerId,quantity);if(q.error)return q.error;if(q.revenue!==expected)return 'Cena sa zmenila, potvrďte odber znovu.';
  const f=materialSite(id),a=siteData(f),day=Math.floor((S.t+360)/1440);
  if(a.saleDay!==day){a.saleDay=day;a.saleToday=0;}
  a.stock[key]-=q.qty;a.sold+=q.qty;a.saleToday+=q.qty;a.income+=q.revenue;
  plantDemandRecord(q.offer,q.qty);plantDemandDelivered(offerId,q.qty,q.revenue);
  post('trzby-materialy',(q.offer.factory?'Odber pre závod – ':'Odber na stavbu – ')+q.offer.customer,q.revenue);siteRecord(f,(q.offer.factory?'Odber pre závod ':'Odber na stavbu ')+q.offer.customer,q.qty,q.revenue);
  marketPlayerSale(q.offer.city,key,q.qty);return '';
}
function plantDemandOffers(id,key){
  const f=materialSite(id);
  if(!f?.own||f.readyAt>S.t||!facilityProducts(f).includes(key))return [];const rival=plantRivalOffers(id,key);if(['soil','rubble','readymix','asphalt','bitumen'].includes(key))return rival;
  const week=Math.floor(S.t/(7*1440)),until=(week+1)*7*1440,history=plantDemandState();
  return rival.concat(Object.entries(D.COUNTRIES).flatMap(([cc,country])=>{
    const candidates=PLANT_DEMAND_CITIES[cc];
    if(!candidates.length)return [];
    const keyId=week+':'+key+':'+cc,h=demandHash(keyId),city=candidates[h%candidates.length];
    const record=history.find(x=>x.id===keyId),total=40+(h%5)*20,remaining=Math.max(0,total-(record?.sent||0));
    const distance=facilityDistance(f,city),unit=money2(D.MATERIAL_PRODUCTS[key].price*(cc==='SK'?marketIndex(city,key):1.12)*.95+(55+distance*1.72)/22);
    return [{id:keyId,key,city,cc,country:country.n,customer:'Odberateľ '+cn(city)+' · '+country.n,total,remaining,unit,distance,until,licensed:cc==='SK'||!!S.company.euLicense}];
  })).sort((a,b)=>Number(b.remaining>0)-Number(a.remaining>0)||Number(b.rival===true)-Number(a.rival===true)||Number(b.licensed)-Number(a.licensed)||a.distance-b.distance);
}
function plantConcreteProjects(id){
  const f=materialSite(id);if(!f?.own||f.type!=='concrete'||f.readyAt>S.t)return [];
  return S.projects.filter(p=>p.status==='active'&&concreteSources(p).some(x=>x.id===f.id)).flatMap(p=>p.phases.filter(ph=>ph.crewId&&constructionStage(p,ph)?.key==='concrete').map(ph=>({pid:p.id,i:ph.i,name:p.n,city:p.city})));
}
function plantBatchPlan(id,key,kind,target,quantity,trucks=1,offerId=null,approvedRows=null){
  const f=materialSite(id),n=Number(quantity),count=Number(trucks),bad=error=>({error,rows:[]});
  if(!f?.own||f.readyAt>S.t||!facilityProducts(f).includes(key)||!Number.isFinite(n)||n<1||n>500||Math.abs(n*10-Math.round(n*10))>1e-6||!Number.isInteger(count)||count<1||count>6)return bad('Vyberte 1 – 500 t a 1 – 6 vozidiel.');
  if(availableMaterial(f,key)+1e-7<n)return bad('Nedostatok voľného materiálu.');
  let offer=null,dest=null,city=null;
  if(kind==='transfer'){
    dest=plantTransferDestinations(id,key).find(x=>x.id===Number(target));
    if(!dest||dest.free+1e-7<n)return bad('Cieľ neprijíma materiál alebo nemá dostatočnú voľnú kapacitu.');
    if(dest.local){const q=industryOrderQuote(dest.id,key,id,n);return q.error?bad(q.error):{error:'',kind,local:true,rows:[],qty:n,freight:0,revenue:0,eta:S.t};}
  }else if(kind==='sale'){
    offer=plantDemandOffers(id,key).find(x=>x.id===offerId&&x.city===target);
    if(!offer||offer.remaining+1e-7<n)return bad('Dopyt zákazníka sa zmenil alebo už bol vyčerpaný.');
    if(!offer.licensed)return bad('Na medzinárodnú dopravu potrebujete licenciu Spoločenstva.');
    city=offer.city;
    if(n>saleRemaining(f))return bad('Denný limit predaja '+DAILY_SALE_LIMIT+' t.');
  }else return bad('Neplatný typ expedície.');
  const tenths=Math.round(n*10),part=Math.floor(tenths/count),extra=tenths%count;
  if(part<10)return bad('Jedna jazda musí mať minimálne 1 t.');
  const rows=[],usedV=new Set(),usedP=new Set(),usedT=new Set();
  for(let i=0;i<count;i++){
    const qty=(part+(i<extra?1:0))/10;
    let x;
    if(approvedRows){const a=approvedRows[i];if(!a||a.qty!==qty)return bad('Plán sa zmenil. Skontrolujte množstvo a potvrďte znovu.');
      const q=industryTransportFit(dest?.id??null,key,id,qty,a.vid,a.did,city);
      if(!q.error)x={vid:a.vid,did:a.did,plate:V(a.vid)?.plate,driver:P(a.did)?.n,...q};
    }else x=industryTransportOptions(dest?.id??null,key,id,qty,city).find(x=>!x.error&&!usedV.has(x.vid)&&!usedP.has(x.did)&&(!V(x.vid)?.trl||!usedT.has(V(x.vid).trl)));
    if(offer?.rival&&x?.eta>offer.until)return bad('Vozidlo nestihne termín odberu.');
    if(!x||usedV.has(x.vid)||usedP.has(x.did)||V(x.vid)?.trl&&usedT.has(V(x.vid).trl))return bad('Chýba '+count+' voľných kompatibilných vozidiel a vodičov pre '+qty+' t na jazdu. Znížte množstvo alebo upravte počet vozidiel.');
    usedV.add(x.vid);usedP.add(x.did);if(V(x.vid)?.trl)usedT.add(V(x.vid).trl);
    rows.push({vid:x.vid,did:x.did,plate:x.plate,driver:x.driver,qty,freight:x.freight,eta:x.eta,o:x.o,revenue:offer?money2(qty*offer.unit):0});
  }
  const freight=money2(rows.reduce((a,x)=>a+x.freight,0)),revenue=money2(rows.reduce((a,x)=>a+x.revenue,0));
  if(S.money<freight)return bad('Nedostatok hotovosti na odhad dopravy.');
  return {error:'',kind,local:false,rows,qty:n,freight,revenue,margin:money2(revenue-freight),eta:Math.max(...rows.map(r=>r.eta)),offer};
}
function plantBatchDispatch(id,key,kind,target,quantity,trucks,offerId,approvedRows){
  const f=materialSite(id),q=plantBatchPlan(id,key,kind,target,quantity,trucks,offerId,approvedRows);
  if(q.error)return q.error;
  if(q.local)return industryOrder(Number(target),key,id,q.qty);
  if(!Array.isArray(approvedRows)||approvedRows.length!==q.rows.length)return 'Najprv potvrďte vypočítaný plán.';
  if(kind==='sale'&&q.rows.some((r,i)=>Math.abs(r.revenue-approvedRows[i].revenue)>1e-7))return 'Cena dopytu sa zmenila, prepočítajte a potvrďte plán.';
  const group=nid();
  if(kind==='sale'){
    const a=siteData(f),day=Math.floor((S.t+360)/1440);if(a.saleDay!==day){a.saleDay=day;a.saleToday=0;}a.saleToday+=q.qty;
    plantDemandRecord(q.offer,q.qty);
  }
  for(const row of q.rows){
    const o={...row.o,industryGroup:group};
    if(kind==='sale'){o.client=q.offer.customer;industryDispatch(o,row.vid,row.did,{revenue:row.revenue,demandId:offerId,group});}
    else{
      const job=industryDispatch(o,row.vid,row.did,{dest:Number(target),group});
      materialsState().inbound.push({deliveryId:nid(),id:Number(target),key,qty:row.qty,start:S.t,eta:row.eta,sid:+id,jobId:job.id});siteRecord(materialSite(target),'Vypravená expedícia '+D.MATERIAL_PRODUCTS[key].n,row.qty,0);
    }
  }
  return '';
}
function tickIndustryDeliveries(){
  const m=materialsState();
  for(const o of m.inbound.slice())if(!o.jobId&&o.eta<=S.t){
    const f=materialSite(o.id);if(f){const a=siteData(f);a.stock[o.key]=(a.stock[o.key]||0)+o.qty;a.received+=o.qty;siteRecord(f,'Dodané '+D.MATERIAL_PRODUCTS[o.key].n,o.qty,0);if(o.networkLinkId)industrialRecord(o.networkLinkId,o.qty,o.networkCost);}
    m.inbound=m.inbound.filter(x=>x!==o);
  }
}
function industryAssign(id,pid){
  const f=materialSite(id),p=P(pid);if(!f?.own||!D.FACILITY_TYPES[f.type]?.recipe)return 'Neplatná linka.';
  if(pid==null){f.operatorId=null;return '';}
  if(!p||p.job!=='vyrobar'||p.busy||p.absent||materialsState().owned.some(x=>x.id!==id&&x.operatorId===pid))return 'Vyberte dostupnú nepridelenú obsluhu.';
  f.operatorId=pid;return '';
}
function industryStatus(f){
  const opt=D.FACILITY_TYPES[f.type],a=siteData(f),p=P(f.operatorId);
  if(f.readyAt>S.t)return 'Vo výstavbe';
  if(f.maintenanceUntil>S.t)return 'V servise';
  if((f.wear||0)>=100)return 'Potrebuje servis';
  if(!f.producing)return 'Odstavená';
  if(!facilityOpen(f))return 'Mimo zmeny';
  if(!p||!officeOnDuty(p)||calendarGuard(['p:'+p.id],S.t+60))return 'Chýba dostupná obsluha';
  const plant=plantPlan(f);if(plant.rate<=0)return 'Chýba technika: '+plant.missing.join(', ');
  if(Object.entries(opt.recipe).some(([k,q])=>availableMaterial(f,k)<q*.1))return 'Chýbajú suroviny';
  if(S.money<plant.perTon*.1)return 'Nedostatok hotovosti';
  return 'V prevádzke';
}
function tickIndustry(f){
  if(industryStatus(f)!=='V prevádzke')return;
  if(f.type==='concrete'&&S.jobs.some(j=>j.order?.concreteBatch&&j.order.materialSiteId===f.id&&!j.order.materialLoaded))return;
  const a=siteData(f),opt=D.FACILITY_TYPES[f.type];
  const q=plantPlan(f),n=Math.floor(Math.min(q.rate,Math.max(0,S.money)/q.perTon,...Object.entries(opt.recipe).map(([k,q])=>availableMaterial(f,k)/q))*10)/10;
  if(n<.1)return;
  for(const [k,q] of Object.entries(opt.recipe))a.stock[k]=Math.max(0,(a.stock[k]||0)-n*q);
  a.stock[opt.output]=(a.stock[opt.output]||0)+n;a.processed+=n;
  const amount=money2(n*q.perTon);plantConsume(f,q,n);a.expense+=amount;cost('materialy',amount);f.wear=Math.min(100,(f.wear||0)+n/opt.rate*.45);f.lastRun=S.t;
  siteRecord(f,'Výroba '+D.MATERIAL_PRODUCTS[opt.output].n,n,-amount);
}
function industryRepair(id){
  const f=materialSite(id),opt=f&&D.FACILITY_TYPES[f.type];if(!f?.own||!opt?.recipe||f.readyAt>S.t||f.maintenanceUntil>S.t)return 'Servis teraz nie je dostupný.';
  if(!(f.wear>0))return 'Linka nepotrebuje servis.';
  const amount=money2(opt.price*.035*f.wear/100);if(S.money<amount)return 'Nedostatok hotovosti.';
  post('servis','Servis výrobnej linky – '+f.name,-amount);siteData(f).expense+=amount;f.wear=0;f.maintenanceUntil=S.t+1440;return '';
}
function monthlyIndustry(){
  for(const f of materialsState().owned){const opt=D.FACILITY_TYPES[f.type];if((!opt?.recipe&&!['terminal','warehouse','distribution'].includes(f.type))||f.readyAt>S.t)continue;const a=siteData(f);a.expense+=opt.upkeep;post('ostatne','Prevádzka – '+f.name,-opt.upkeep);}
}
function industryInfo(city){
  const facilities=materialsState().owned.filter(f=>f.city===city).map(f=>{
    const a=siteData(f),opt=D.FACILITY_TYPES[f.type],info=siteInfo(f);
    return {...info,status:f.readyAt>S.t?'Vo výstavbe':storageFacility(f)?facilityOpen(f)?'Otvorený sklad':'Mimo zmeny':opt.recipe?industryStatus(f):f.producing&&facilityOpen(f)?plantPlan(f).missing.length?'Chýba technika: '+plantPlan(f).missing.join(', '):'V prevádzke':'Odstavená',recipe:opt.recipe||null,stock:{...a.stock},incoming:industryIncoming(f.id),investment:f.investment??opt.price,operator:P(f.operatorId)?.n||null,rate:f.type==='quarry'?quarryRate(f):opt.rate,upkeep:opt.upkeep||0};
  });
  const outgoing=S.jobs.filter(j=>(j.order?.industry||j.order?.concreteBatch)&&j.steps[j.si]?.ev==='loaded'&&materialSite(j.order.materialSiteId)?.city===city).map(j=>({id:j.id,vid:j.vid,type:materialSite(j.order.materialSiteId).type,progress:1-(j.steps[j.si].left/Math.max(1,j.steps[j.si].total||12))}));
  return {city,facilities,outgoing,contracts:industryContracts(city),monthlyPayroll:facilities.reduce((n,f)=>n+(P(f.operatorId)?.sal||0),0),income:facilities.reduce((n,f)=>n+f.income,0),expense:facilities.reduce((n,f)=>n+f.expense,0),investment:facilities.reduce((n,f)=>n+f.investment,0)};
}
function industryRules(id){return materialsState().rules.filter(x=>x.id===Number(id));}
function industryRule(id,key,sid,threshold,batch,mode='own',options={}){
  id=Number(id);const f=materialSite(id),n=Number(threshold),b=Number(batch),limit=Number(options?.limit??0);
  if(!f?.own||!(D.FACILITY_TYPES[f.type]?.recipe?.[key]||storageFacility(f)&&STORAGE_KEYS.includes(key)))return 'Neplatná surovina.';
  const m=materialsState(),old=m.rules.find(x=>x.id===id&&x.key===key);
  if(mode==='off'){m.rules=m.rules.filter(x=>x!==old);return '';}
  if(!['own','external','dispatch'].includes(mode)||!(+sid===0&&mode==='dispatch'||industrySources(id,key).some(x=>x.id===+sid))||!Number.isInteger(n)||n<0||n>facilityCapacity(f)||!Number.isInteger(b)||b<1||b>500||!Number.isFinite(limit)||limit<0||limit>1000000)return 'Neplatné nastavenie zásobovania.';
  const rule={id,key,sid:+sid,threshold:n,batch:b,mode,limit:money2(limit),contractOnly:options?.contractOnly===true,status:'Čaká na kontrolu'};
  if(old)Object.assign(old,rule);else m.rules.push(rule);return '';
}
/* Industrial Network – persistent, explicit material links; existing jobs and accounting remain authoritative. */
const INDUSTRIAL_LINK_LIMIT=32;
function industrialLinks(){return materialsState().links||(materialsState().links=[]);}
function industrialVehicleReserved(v){return (S.materials?.links||[]).some(l=>l.enabled&&l.mode==='own'&&l.vids.includes(v.id));}
function industrialNodes(){
  return allMaterialSites().filter(f=>!f.readyAt||f.readyAt<=S.t).map(f=>({
    kind:'facility',id:f.id,name:f.name,city:f.city,node:f.node,own:!!f.own,
    source:facilityProducts(f).some(k=>k!=='readymix'),
    receiver:!!(f.own&&(storageFacility(f)||D.FACILITY_TYPES[f.type]?.recipe))
  })).concat(S.projects.filter(p=>p.status==='active'&&p.phases.some(ph=>ph.k==='material'&&ph.done<ph.qty)).map(p=>({kind:'project',id:p.id,name:p.n,city:p.city,node:p.city,own:true,source:false,receiver:true})));
}
function industrialOptions(sid,kind,id){
  const src=materialSite(sid);if(!src||src.readyAt>S.t)return [];
  const products=facilityProducts(src).filter(k=>k!=='readymix');
  if(kind==='facility'){
    const f=materialSite(id);
    if(!f?.own||f.id===src.id||f.readyAt>S.t)return [];
    return products.filter(k=>storageFacility(f)&&STORAGE_KEYS.includes(k)||D.FACILITY_TYPES[f.type]?.recipe?.[k]).map(key=>({key,phase:null,name:D.MATERIAL_PRODUCTS[key].n,eq:industryEquip(key)}));
  }
  if(kind!=='project')return [];
  const p=P_(id);if(p?.status!=='active'||p.localBuild&&(countryOf(src.city)!==countryOf(p.city)||facilityDistance(src,p.city)>120))return [];
  return p.phases.filter(ph=>ph.k==='material'&&ph.done<ph.qty&&(!ph.mode&&!ph.done&&!ph.transit&&!ph.queued&&!ph.subQty||ph.sourceId===src.id)).flatMap(ph=>products.filter(key=>(SOURCE_PRODUCTS[ph.mat]||[]).includes(key)&&(!ph.mode&&!ph.done&&!ph.transit&&!ph.queued&&!ph.subQty||ph.grade===key)).map(key=>({key,phase:ph.i,name:D.MATERIAL_PRODUCTS[key].n+' · fáza '+(ph.i+1),eq:ph.eq,weight:ph.w})));
}
function industrialMode(sid,kind,id,mode){
  return kind==='project'?'own':materialSite(sid)?.own&&materialSite(sid)?.city===materialSite(id)?.city?'internal':mode;
}
function industrialSave(c,edit=null){
  const links=industrialLinks(),old=edit==null?null:links.find(l=>l.id===edit);
  if(!c||edit!=null&&!old||!old&&links.length>=INDUSTRIAL_LINK_LIMIT)return 'Linka už neexistuje alebo je dosiahnutý limit '+INDUSTRIAL_LINK_LIMIT+'.';
  const sid=Number(c.sid),dest=Number(c.dest),kind=c.kind,key=c.key,phase=c.phase==null?null:Number(c.phase);
  const option=industrialOptions(sid,kind,dest).find(o=>o.key===key&&o.phase===phase);
  if(!option)return 'Zdroj a cieľ nemajú kompatibilný materiál alebo fáza už nie je dostupná.';
  if(old&&(old.sid!==sid||old.dest!==dest||old.kind!==kind||old.key!==key||old.phase!==phase))return 'Koncové body existujúcej linky sa nemenia. Vytvorte novú linku.';
  if(links.some(l=>l!==old&&l.kind===kind&&l.dest===dest&&(kind==='project'?l.phase===phase:l.key===key)))return 'Tento cieľ už má pre daný materiál alebo fázu vlastnú linku.';
  const mode=industrialMode(sid,kind,dest,c.mode),target=kind==='project'?0:Number(c.target),reserve=Number(c.reserve),batch=kind==='project'?option.weight:Number(c.batch),daily=Number(c.daily),priority=Number(c.priority);
  const valid=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max&&Math.abs(n*10-Math.round(n*10))<1e-6;
  if(!['own','external','internal'].includes(mode)||mode==='internal'&&industrialMode(sid,kind,dest,'external')!=='internal'||!valid(target,kind==='project'?0:1,kind==='project'?0:facilityCapacity(materialSite(dest)))||!valid(reserve,0,1000000)||!valid(batch,1,500)||!valid(daily,batch,100000)||![1,2,3].includes(priority))return 'Skontrolujte cieľovú zásobu, rezervu, dávku, denný limit a prioritu.';
  const vids=mode==='own'?c.vids:[];
  if(mode==='own'&&(!commandIds(vids)||!vids.every(id=>{const v=V(id),eq=v&&equipOf(v);return eq&&v.plantId==null&&eq.eq.includes(option.eq)&&eq.pay>=(option.weight||1); })))return 'Vyberte 1 až 12 vhodných vozidiel pre túto komoditu.';
  if(kind==='project'){
    const p=P_(dest),ph=p.phases[phase];
    if(ph.sourceId!==sid||ph.grade!==key){const err=setProjectSupplier(dest,phase,sid,key);if(err)return err;}
  }
  const settings={sid,dest,kind,key,phase,mode,target,reserve,batch,daily,priority,vids:[...vids]};
  if(old)Object.assign(old,settings);
  else links.push({id:nid(),...settings,enabled:true,sent:0,delivered:0,loads:0,cost:0,day:-1,today:0,lastDispatch:-1,status:'Čaká na kontrolu.'});
  return '';
}
function industrialInTransit(l){
  return materialsState().inbound.filter(o=>o.networkLinkId===l.id).reduce((n,o)=>n+o.qty,0)+S.jobs.filter(j=>j.networkLinkId===l.id&&j.order?.projectId&&j.order.phase===l.phase&&!j.networkDelivered).reduce((n,j)=>n+j.order.w,0);
}
function industrialInfo(l){
  const src=materialSite(l.sid),f=l.kind==='facility'?materialSite(l.dest):null,p=l.kind==='project'?P_(l.dest):null,ph=p?.phases[l.phase];
  return {...l,source:src?.name||'Nedostupný zdroj',destination:f?.name||p?.n||'Nedostupný cieľ',stock:f?siteData(f).stock[l.key]||0:(ph?.done||0)*l.batch,goal:f?l.target:(ph?.qty||0)*l.batch,sourceStock:src?availableMaterial(src,l.key):0,inTransit:industrialInTransit(l),today:l.day===Math.floor((S.t+360)/1440)?l.today:0};
}
function industrialToggle(id,on){
  const l=industrialLinks().find(x=>x.id===id);if(!l)return 'Linka neexistuje.';
  if(on&&!industrialOptions(l.sid,l.kind,l.dest).some(o=>o.key===l.key&&o.phase===l.phase))return 'Cieľ už nie je dostupný.';
  l.enabled=!!on;l.status=on?'Čaká na kontrolu.':'Pozastavená – objednané dodávky dojazdia.';return '';
}
function industrialRemove(id){
  const l=industrialLinks().find(x=>x.id===id);if(!l)return 'Linka neexistuje.';
  if(l.enabled||industrialInTransit(l)>1e-7)return 'Najprv pozastavte linku a počkajte na dodanie rozpracovaných jázd.';
  materialsState().links=industrialLinks().filter(x=>x!==l);return '';
}
function industrialRecord(id,qty,cost){
  const l=(S.materials?.links||[]).find(x=>x.id===id);if(!l)return;
  l.delivered=money2(l.delivered+qty);l.cost=money2(l.cost+(cost||0));
}
function tickIndustrialNetwork(){
  const m=materialsState();if(!m.links?.length)return;
  const day=Math.floor((S.t+360)/1440);
  for(const l of m.links.filter(x=>x.enabled).sort((a,b)=>b.priority-a.priority||a.lastDispatch-b.lastDispatch||a.id-b.id)){
    const status=msg=>{l.status=msg;};
    if(l.day!==day){l.day=day;l.today=0;}
    const src=materialSite(l.sid),f=l.kind==='facility'?materialSite(l.dest):null,p=l.kind==='project'?P_(l.dest):null,ph=p?.phases[l.phase];
    if(!src||(!f&&!ph)||ph&&(p.status!=='active'||ph.done>=ph.qty)){l.enabled=false;status('Cieľ dokončený alebo nedostupný.');continue;}
    if(ph&&(ph.sourceId!==l.sid||ph.grade!==l.key)){l.enabled=false;status('Zdroj fázy sa zmenil.');continue;}
    if(src.readyAt>S.t||f?.readyAt>S.t){status('Prevádzka sa ešte stavia.');continue;}
    if(f&&f.type!=='warehouse'&&!f.producing){status('Výroba je odstavená.');continue;}
    if(!facilityOpen(src)||f&&!facilityOpen(f)){status('Čaká na otvorenie brány.');continue;}
    if(l.daily-l.today<1){status('Denný limit dosiahnutý.');continue;}
    const free=availableMaterial(src,l.key)-l.reserve;
    let qty;
    if(f){
      const orders=industryIncoming(f.id),incoming=orders.filter(x=>x.key===l.key).reduce((n,x)=>n+x.qty,0);
      const need=l.target-(siteData(f).stock[l.key]||0)-incoming;
      if(need<1){status('Cieľová zásoba pokrytá vrátane dodávok.');continue;}
      const source=industrySources(f.id,l.key).find(x=>x.id===src.id);
      if(!source){status('Zdroj nie je dostupný.');continue;}
      qty=Math.floor(Math.min(need,l.batch,l.daily-l.today,free,source.remaining??Infinity,facilityCapacity(f)-totalSiteStock(f)-orders.reduce((n,x)=>n+x.qty,0))*10+1e-7)/10;
      if(qty<1){status(free<1?'Rezerva zdroja chránená.':'Limit skladu alebo zmluvy.');continue;}
    }else{
      if(!phaseAvailable(p,ph)||subcontractLeft(ph)<1){status('Všetky potrebné jazdy sú už zadané.');continue;}
      qty=ph.w;if(free+1e-7<qty||l.daily-l.today+1e-7<qty){status('Nedostatok zásob nad rezervou alebo denný limit.');continue;}
    }
    let selected=null,reason='Čaká na voľnú kompatibilnú súpravu a vodiča.';
    if(l.mode==='own'){
      for(const id of l.vids){
        const v=V(id);if(commandVehicleIssue(v))continue;
        const n=f?Math.floor(Math.min(qty,equipOf(v).pay)*10+1e-7)/10:qty;if(n<1)continue;
        for(const d of S.staff.filter(d=>!driverFit(d,v,null)).sort((a,b)=>Number(b.id===v.drv)-Number(a.id===v.drv))){
          if(f){
            const q=industryOrderQuote(f.id,l.key,src.id,n,'own',id,d.id);
            if(q.error){reason=q.error;continue;}
            const err=industryOrder(f.id,l.key,src.id,n,'own',id,d.id);if(err){reason=err;continue;}
            const o=m.inbound.at(-1);o.networkLinkId=l.id;J(o.jobId).networkLinkId=l.id;
          }else{
            const o={from:ph.from,to:p.city,km:km(ph.from,p.city),eq:ph.eq,w:ph.w,dh:96,pay:0,materialSiteId:src.id,grade:l.key,materialPrice:src.own?0:sitePrice(src,l.key)};
            if(isForeign(p.city)&&!S.company.euLicense){reason='Vyžaduje sa licencia Spoločenstva.';continue;}
            const error=orderFit(v,o)||driverFit(d,v,o)||projectMaterialFit(v,d,p,ph);
            if(error){reason=error;continue;}
            const est=estimate(v,d,o);
            if(S.money<est.cost){reason='Nedostatok hotovosti na jazdu.';continue;}
            const err=materialRun(p.id,ph.i,id,d.id);if(err){reason=err;continue;}
            const j=J(v.job);if(!j){reason='Jazda čaká na pridelenie.';continue;}j.networkLinkId=l.id;
          }
          selected=n;break;
        }
        if(selected)break;
      }
    }else if(f){
      const q=industryOrderQuote(f.id,l.key,src.id,qty,'external');
      if(q.error)reason=q.error;
      else{
        const err=industryOrder(f.id,l.key,src.id,qty,'external');
        if(err)reason=err;
        else{selected=qty;if(q.local)industrialRecord(l.id,qty,q.total);else Object.assign(m.inbound.at(-1),{networkLinkId:l.id,networkCost:q.total});}
      }
    }
    if(!selected){status(reason);continue;}
    l.sent=money2(l.sent+selected);l.today=money2(l.today+selected);l.loads++;l.lastDispatch=S.t;
    status(l.mode==='internal'?'Interný presun dokončený.':'Dodávka vypravená.');
  }
}

function plantExportRules(id){return (materialsState().exportRules??=[]).filter(r=>r.id===Number(id));}
function plantExportRule(id,key,reserve,batch,minimum,enabled=true){
  id=Number(id);const f=materialSite(id),n=Number(reserve),b=Number(batch),min=Number(minimum),m=materialsState(),rules=m.exportRules??=[];
  if(!f?.own||!facilityProducts(f).includes(key)||['soil','rubble','readymix','asphalt','bitumen'].includes(key))return 'Tento materiál nie je vhodný na automatický export.';
  if(!enabled){m.exportRules=rules.filter(r=>r.id!==id||r.key!==key);return '';}
  if(!Number.isInteger(n)||n<0||n>facilityCapacity(f)||!Number.isInteger(b)||b<1||b>500||!Number.isFinite(min)||min<0)return 'Neplatná minimálna zásoba, objem alebo minimálny výnos.';
  const r={id,key,reserve:n,batch:b,minimum:min,status:'Čaká na dispečera.'},old=rules.find(x=>x.id===id&&x.key===key);if(old)Object.assign(old,r);else rules.push(r);return '';
}
function industryDispatchEligible(v){
  return !!v&&isAuto(v)&&!!assignedDriver(v)&&v.status==='idle'&&v.city&&!contractBound(v)&&!pendOf(v.id)&&!vehicleIssue(v);
}
function autoSupplyCandidate(f,r,src,qty){
  const policy=dispatchPolicy(),vlist=S.vehicles.filter(v=>industryDispatchEligible(v)&&equipOf(v).eq.includes(industryEquip(r.key))).map(v=>({v,empty:km(v.city,materialSite(src.id).node)})).filter(x=>x.empty<=policy.maxEmpty&&(!src.foreign&&!isForeign(x.v.city)||policy.intl&&S.company.euLicense)).sort((a,b)=>a.empty-b.empty||a.v.id-b.v.id);
  for(const {v,empty} of vlist){
    const n=Math.floor(Math.min(qty,equipOf(v).pay)*10)/10;if(n<1)continue;
    const people=[assignedDriver(v)].filter(Boolean);
    for(const p of people){
      const q=industryOrderQuote(f.id,r.key,src.id,n,'own',v.id,p.id);if(q.error)continue;
      const estimate=money2(q.material+q.freight);if(r.limit>0&&estimate>r.limit)continue;
      return {n,vid:v.id,did:p.id,estimate,empty,sid:src.id,mode:'own'};
    }
  }return null;
}
const FACTORY_MARKETS=['SK','CZ','HU','PL','AT'];
function tickFactorySales(){
  const a=S.auto;
  if(!a?.on||!a.factorySales||S.t%30)return;
  a.factoryStatus='Čaká na dispečera v službe.';
  if(!autoCap())return;
  const policy=dispatchPolicy(),intl=policy.intl&&S.company.euLicense;
  const markets=FACTORY_MARKETS.filter(cc=>(a.factoryMarkets??FACTORY_MARKETS).includes(cc)&&(cc==='SK'||intl));
  if(!markets.length){a.factoryStatus='Vyberte dostupný trh alebo povoľte zahraničie s licenciou.';return;}
  const threshold=a.factoryThreshold??100;
  const m=materialsState(),sources=[];
  for(const f of m.owned){
    const type=D.FACILITY_TYPES[f.type];
    if(!type?.rate||f.readyAt>S.t||totalSiteStock(f)+1e-6<facilityCapacity(f)*threshold/100)continue;
    const cost=plantPlan(f).perTon+(type.recipe?Object.entries(type.recipe).reduce((sum,[k,n])=>sum+n*D.MATERIAL_PRODUCTS[k].price,0):0);
    for(const key of facilityProducts(f)){
      if(key==='soil'||availableMaterial(f,key)<1)continue;
      const rule=plantExportRules(f.id).find(r=>r.key===key);
      if(rule)continue; // Individuálne pravidlo riadi celý produkt.
      const supply=m.rules.find(r=>r.id===f.id&&r.key===key);
      const reserve=Math.max(supply?supply.threshold+supply.batch:0,f.autoSales?.reserves?.[key]||0,
        ...industrialLinks().filter(l=>l.enabled&&l.sid===f.id&&l.key===key).map(l=>l.reserve||0));
      sources.push({f,key,reserve,cost:f.type==='recycle'?cost/.9:cost});
    }
  }
  a.factoryStatus='Čaká na naplnenie skladu a voľný výrobok bez individuálneho pravidla.';
  if(!sources.length)return;
  let sent=0,matched=false;
  for(const vid of autoList()){
    const v=V(vid);
    if(v.cat!=='tractor'||!v.trl||!industryDispatchEligible(v)||isForeign(v.city)&&!intl)continue;
    const eq=equipOf(v),did=assignedDriver(v).id;
    let best=null;
    for(const {f,key,reserve,cost} of sources){
      if(!eq.eq.includes(industryEquip(key))||km(v.city,f.node)>policy.maxEmpty)continue;
      matched=true;
      const free=Math.min(eq.pay,availableMaterial(f,key)-reserve-protectedLoads(f,key),saleRemaining(f));
      if(free<1)continue;
      for(const offer of plantDemandOffers(f.id,key)){
        if(!offer.licensed||!markets.includes(offer.cc))continue;
        const qty=Math.floor(Math.min(free,offer.remaining)*10+1e-7)/10;
        if(qty<1)continue;
        const q=industryTransportFit(null,key,f.id,qty,vid,did,offer.city);
        if(q.error||q.freight>S.money||offer.rival&&q.eta>offer.until)continue;
        const revenue=money2(qty*offer.unit),net=money2(revenue-q.freight-qty*cost);
        if(net<=0||net<policy.minProfit)continue;
        const score=policy.strategy==='profit'?net/Math.max(1,q.eta-S.t):-km(v.city,f.node);
        if(!best||score>best.score||score===best.score&&net>best.net)
          best={f,key,offer,score,net,row:{vid,did,qty,revenue}};
      }
    }
    if(!best)continue;
    const {f,key,offer,row,net}=best;
    if(plantBatchDispatch(f.id,key,'sale',offer.city,row.qty,1,offer.id,[row]))continue;
    const sale=S.jobs.find(j=>j.vid===vid);
    if(sale)sale.productionCost=money2(row.qty*sources.find(x=>x.f===f&&x.key===key).cost);
    sent++;
    a.factoryLast=v.plate+' · '+f.name+' → '+cn(offer.city)+' ('+offer.cc+') · '+D.MATERIAL_PRODUCTS[key].n+' · '+row.qty+' t · odhad +'+net+' €';
    emit('info','Predaj s dopravou · '+a.factoryLast);
  }
  a.factoryStatus=sent?'Vypravené súpravy: '+sent:matched?'Čaká na výhodný dopyt, voľné zásoby alebo denný limit.':'Čaká na voľnú kompatibilnú súpravu s vodičom v dosahu.';
}
function tickPlantExports(){
  const m=materialsState(),policy=dispatchPolicy();if(!S.auto?.on||!autoCap())return;
  for(const r of m.exportRules||[]){
    const f=materialSite(r.id);if(!f?.own||f.readyAt>S.t)continue;
    if(S.jobs.some(j=>j.order?.industry?.autoExport&&j.order.materialSiteId===f.id&&j.order.grade===r.key)){r.status='Expedícia je na ceste.';continue;}
    const replenish=m.rules.find(x=>x.id===r.id&&x.key===r.key),reserve=Math.max(r.reserve,replenish?replenish.threshold+replenish.batch:0);
    const surplus=Math.floor(Math.min(r.batch,availableMaterial(f,r.key)-reserve-protectedLoads(f,r.key))*10)/10;
    if(surplus<1){r.status='Chránená minimálna zásoba.';continue;}
    let selected=null;
    const vehicles=S.vehicles.filter(v=>industryDispatchEligible(v)&&equipOf(v).eq.includes(industryEquip(r.key))&&km(v.city,f.node)<=policy.maxEmpty&&(!isForeign(v.city)||policy.intl&&S.company.euLicense));
    if(!vehicles.length){r.status='Čaká na voľné vozidlo v blízkosti.';continue;}
    const offers=plantDemandOffers(f.id,r.key).filter(o=>o.remaining>=1&&o.licensed&&(o.cc==='SK'||policy.intl));
    // Prefer nearby buyers; compare total contribution after freight and a baseline material cost.
    for(const offer of offers.slice(0,12))for(const v of vehicles){
      const n=Math.floor(Math.min(surplus,offer.remaining,equipOf(v).pay)*10)/10;if(n<1)continue;
      for(const p of [assignedDriver(v)].filter(Boolean)){
        const q=industryTransportFit(null,r.key,f.id,n,v.id,p.id,offer.city);if(q.error)continue;
        const revenue=money2(n*offer.unit),net=money2(revenue-q.freight-n*D.MATERIAL_PRODUCTS[r.key].price);
        if(net>=Math.max(r.minimum,policy.minProfit)&&(!selected||net>selected.net)&&(!offer.rival||q.eta<=offer.until))selected={offer,n,row:{vid:v.id,did:p.id,qty:n,revenue},net};break;
      }
    }
    if(!selected){r.status='Žiadna dostatočne výnosná expedícia.';continue;}
    const a=selected,error=plantBatchDispatch(f.id,r.key,'sale',a.offer.city,a.n,1,a.offer.id,[a.row]);
    if(error){r.status=error;continue;}
    const job=S.jobs.find(j=>j.vid===a.row.vid);if(job)job.order.industry.autoExport=true;
    r.last={t:S.t,qty:a.n,customer:a.offer.customer,net:a.net};r.status='Expedícia vypravená.';emit('info','Autodispečer: '+V(a.row.vid).plate+' – export '+D.MATERIAL_PRODUCTS[r.key].n+' ('+a.n+' t).');
  }
}
function tickIndustryRules(){
  const m=materialsState(),cap=officeDuty('zasobovac').length*5;
  let active=m.inbound.filter(o=>o.auto).length;
  for(const r of m.rules){
    const status=msg=>{r.status=msg;};
    const f=materialSite(r.id);
    if((m.links||[]).some(l=>l.enabled&&l.kind==='facility'&&l.dest===r.id&&l.key===r.key)){status('Riadené priemyselnou sieťou.');continue;}
    if(!f?.own||!(D.FACILITY_TYPES[f.type]?.recipe?.[r.key]||storageFacility(f)&&STORAGE_KEYS.includes(r.key))){status('Prevádzka alebo surovina už nie je dostupná.');continue;}
    if(f.readyAt>S.t){status('Prevádzka sa ešte stavia.');continue;}
    if(!storageFacility(f)&&!f.producing){status('Výroba je odstavená.');continue;}
    const dispatch=r.mode==='dispatch';
    if(dispatch?(!S.auto?.on||!autoCap()):!cap){status(dispatch?'Čaká na zapnutého autodispečera.':'Čaká na zásobovača v službe.');continue;}
    if(!dispatch&&!facilityOpen(f)){status('Prevádzka je zatvorená.');continue;}
    const incoming=industryIncoming(f.id),stock=availableMaterial(f,r.key);
    if(incoming.some(o=>o.key===r.key)){status('Dodávka je už na ceste.');continue;}
    if(stock>r.threshold){status('Zásoba je dostatočná.');continue;}
    if(!dispatch&&active>=cap){status('Všetky kapacity zásobovačov sú obsadené.');continue;}
    const room=facilityCapacity(f)-totalSiteStock(f)-incoming.reduce((a,b)=>a+b.qty,0);
    if(room<1){status('Sklad nemá voľnú kapacitu.');continue;}
    if(dispatch){
      const sources=industrySources(f.id,r.key).filter(src=>(r.sid===0||src.id===r.sid)&&(!r.contractOnly||src.own||src.contractId!=null)&&src.stock>=1);
      const candidates=[];
      for(const src of sources){
        const qty=Math.floor(Math.min(r.batch,room,src.stock,src.remaining??Infinity)*10)/10;if(qty<1)continue;
        if(src.own&&src.city===f.city){const q=industryOrderQuote(f.id,r.key,src.id,qty);if(!q.error)candidates.push({n:qty,sid:src.id,mode:'external',estimate:q.total,empty:-1});continue;}
        const q=autoSupplyCandidate(f,r,src,qty);if(q)candidates.push(q);
      }
      candidates.sort((a,b)=>a.empty-b.empty||a.estimate-b.estimate||b.n-a.n||a.sid-b.sid);
      const q=candidates[0];if(!q){status('Čaká na kompatibilný voľný kamión pri dodávateľovi alebo cenový limit.');continue;}
      const before=m.inbound.length,error=industryOrder(f.id,r.key,q.sid,q.n,q.mode,q.vid,q.did);
      if(error){status(error);continue;}if(m.inbound.length>before)m.inbound.at(-1).autoDispatch=true;
      r.last={t:S.t,qty:q.n,cost:q.estimate,mode:q.mode,sid:q.sid,vid:q.vid,empty:q.empty};status(q.vid?'Autodispečer: '+V(q.vid).plate+' · '+Math.round(q.empty)+' km prázdny.':'Interný presun dokončený.');
      if(q.vid)emit('info','Autodispečer: '+V(q.vid).plate+' – doplnenie '+D.MATERIAL_PRODUCTS[r.key].n+' do '+f.name+' ('+q.n+' t, '+Math.round(q.empty)+' km prázdny).');
      continue;
    }
    const src=industrySources(f.id,r.key).find(x=>x.id===r.sid);
    if(!src){status('Zvolený dodávateľ nie je dostupný.');continue;}
    if(r.contractOnly&&!src.own&&src.contractId==null){status('Chýba platná dodávateľská zmluva.');continue;}
    const qty=Math.floor(Math.min(r.batch,room,src.stock,src.remaining??Infinity)*10)/10;
    if(qty<1){status(src.stock<1?'Dodávateľ nemá voľné zásoby.':'Zostávajúci zmluvný objem je nedostatočný.');continue;}
    const local=src.own&&materialSite(r.sid).city===f.city,mode=r.mode==='own'&&!local?'own':'external';
    let selected=null,reason='Žiadna voľná kompatibilná súprava s vodičom.';
    const consider=(n,vid=null,did=null)=>{
      const q=industryOrderQuote(f.id,r.key,r.sid,n,mode,vid,did);
      if(q.error){reason=q.error;return false;}
      const estimate=money2(q.material+q.freight);
      if(r.limit>0&&estimate>r.limit){reason='Odhad ceny '+estimate.toFixed(2)+' € prekračuje limit objednávky.';return false;}
      selected={n,vid,did,estimate};return true;
    };
    if(mode==='own'){
      const loads=[...new Set(S.vehicles.filter(v=>!industrialVehicleReserved(v)&&equipOf(v).eq.includes(industryEquip(r.key))).map(v=>Math.floor(Math.min(qty,equipOf(v).pay||0)*10)/10).filter(n=>n>=1))].sort((a,b)=>b-a);
      for(const n of loads){
        for(const q of industryTransportOptions(f.id,r.key,r.sid,n).filter(x=>!x.error&&!industrialVehicleReserved(V(x.vid)))){
          if(consider(n,q.vid,q.did))break;
        }
        if(selected)break;
      }
    }else consider(qty);
    if(!selected){status(reason);continue;}
    const before=m.inbound.length,result=industryOrder(f.id,r.key,r.sid,selected.n,mode,selected.vid,selected.did);
    if(result){status(result);continue;}
    if(m.inbound.length>before)m.inbound.at(-1).auto=true;
    active++;
    r.last={t:S.t,qty:selected.n,cost:selected.estimate,mode:local?'internal':mode};
    status(local?'Interný presun dokončený.':'Objednávka vypravená.');
  }
}
function tickMaterials(){
  tickIndustryDeliveries();
  if(S.t%60!==0)return;
  if(minOfDay(S.t)===360&&isWorkday(S.t))for(const f of foreignSupplySites()){const a=materialsState().sites[f.id];if(a)for(const k of f.products)a.stock[k]=Math.min(1800,(a.stock[k]||0)+360);}
  for(const f of allMaterialSites()){
    const a=siteData(f);
    if(f.own&&D.FACILITY_TYPES[f.type]?.recipe){tickIndustry(f);continue;}
    if(!f.own){if(minOfDay(S.t)===360&&isWorkday(S.t)&&facilityProducts(f).includes('soil'))a.stock.soil=Math.min(300,(a.stock.soil||0)+195);continue;}
    if(!f.producing||!facilityOpen(f)||['soil','terminal','warehouse','distribution'].includes(f.type))continue;
    const opt=D.FACILITY_TYPES[f.type],q=plantPlan(f),space=Math.max(0,facilityCapacity(f)-totalSiteStock(f)-activeSoilLoads(f.id));
    let n=0,key='recycled';
    if(f.type==='quarry')n=Math.min(q.rate,space,Math.max(0,S.money)/q.perTon);
    else n=Math.min(q.rate,availableMaterial(f,'rubble'),Math.max(0,S.money)/q.perTon);
    if(n<.1)continue;n=Math.floor(n*10)/10;
    const cost0=money2(n*q.perTon);plantConsume(f,q,n);
    if(f.type==='recycle'){a.stock.rubble-=n;a.stock[key]=(a.stock[key]||0)+n*.9;a.waste+=n*.1;}else for(const k of QUARRY_GRADES)a.stock[k]=(a.stock[k]||0)+n*f.quarryMix[k]/100;
    a.processed+=n;f.lastRun=S.t;a.expense+=cost0;cost('materialy',cost0);siteRecord(f,f.type==='quarry'?'Drvenie a triedenie – '+QUARRY_GRADES.filter(k=>f.quarryMix[k]>0).length+' frakcií':'Výroba '+D.MATERIAL_PRODUCTS[key].n,f.type==='recycle'?n*.9:n,-cost0);
  }
}
function sourceOptions(p,ph){
  const products=SOURCE_PRODUCTS[ph.mat]||[];
  return allMaterialSites().filter(f=>(!p.localBuild||countryOf(f.city)===countryOf(p.city)&&(f.own||facilityDistance(f,p.city)<=120))&&!(f.readyAt>S.t)&&facilityProducts(f).some(k=>products.includes(k))).flatMap(f=>facilityProducts(f).filter(k=>products.includes(k)).map(k=>({id:f.id,grade:k,name:f.name,product:D.MATERIAL_PRODUCTS[k].n,distance:facilityDistance(f,p.city),price:f.own?0:sitePrice(f,k),stock:availableMaterial(f,k),own:f.own,queue:siteData(f).queue.filter(q=>q.seen>=S.t-1).length}))).sort((a,b)=>a.distance-b.distance||a.price-b.price);
}
function projectSource(p,ph){const f=ph.sourceId&&materialSite(ph.sourceId);return f&&ph.from===f.node?f:null;}
function projectSupplierEditable(p,ph){
  return !!p&&p.status==='active'&&ph?.k==='material'&&ph.done<ph.qty&&(!ph.mode||ph.mode==='own')&&!ph.queued&&!ph.subQty&&!ph.subContract&&!calList().some(x=>calPending(x)&&x.kind==='material'&&x.pid===p.id&&x.phase===ph.i);
}
function projectSupplierJobs(p,ph){
  return S.jobs.filter(j=>j.order?.projectId===p.id&&j.order.phase===ph.i&&!j.order.concreteBatch);
}
function projectSupplierChangeQuote(pid,i,id,grade,redirect=true){
  const p=P_(pid),ph=p?.phases[i],f=materialSite(id),bad=error=>({error,rows:[],loaded:0,waiting:0});
  if(!projectSupplierEditable(p,ph))return bad('Najprv zrušte čakajúce rezervácie alebo dokončite dohodnutú subdodávku.');
  if(!f||p.localBuild&&(countryOf(f.city)!==countryOf(p.city)||!f.own&&facilityDistance(f,p.city)>120)||f.readyAt>S.t||!facilityProducts(f).includes(grade)||!(SOURCE_PRODUCTS[ph.mat]||[]).includes(grade)||isForeign(f.city))return bad('Nevhodný materiál alebo prevádzka.');
  const jobs=projectSupplierJobs(p,ph),rows=[];
  let stock=availableMaterial(f,grade),funds=S.money,loaded=0;
  // Waiting vehicles first. Preserve the current road leg if it is already underway.
  for(const j of jobs.slice().sort((a,b)=>Number(b.steps[b.si]?.k==='wait')-Number(a.steps[a.si]?.k==='wait')||a.id-b.id)){
    const o=j.order,at=j.steps.findIndex(x=>x.ev==='loaded'),step=j.steps[j.si],v=V(j.vid),d=P(j.did);
    if(o.materialLoaded||at<0||j.si>at){loaded++;continue;}
    const row={jid:j.id,plate:v?.plate||'',qty:o.w,reason:''};
    if(o.materialSiteId===f.id&&o.grade===grade){row.reason='Už smeruje na zvolený zdroj.';rows.push(row);continue;}
    if(!redirect){row.reason='Ponechaná pôvodná jazda.';rows.push(row);continue;}
    if(!v||!d||!step||j.networkLinkId||v.plantId!=null&&v.plantId!==f.id||calList().some(x=>x.status==='running'&&x.jobs?.includes(j.id))){row.reason='Vyhradená jazda závodu, siete alebo kalendára.';rows.push(row);continue;}
    if(stock+1e-7<o.w){row.reason='Na novom zdroji nie je voľná zásoba pre túto jazdu.';rows.push(row);continue;}
    const price=f.own?0:o.w*sitePrice(f,grade);
    if(funds<price){row.reason='Nedostatok hotovosti na nový materiál.';rows.push(row);continue;}
    const keep=step.k==='drive'&&step.done>1e-7,from=keep?step.to:v.city||step.from||o.from;
    if(!CITY[from]){row.reason='Poloha vozidla nie je dostupná.';rows.push(row);continue;}
    const extra=route(from,f.node),loadedRoute=route(f.node,p.city);
    const remaining=keep?travelTime(step.r||route(step.from,step.to),speedOf(v),step.done):0;
    const drive=remaining+travelTime(extra,speedOf(v))+travelTime(loadedRoute,speedOf(v));
    const time=(j.pause?.left||0)+Math.ceil(drive*1.35)+12+loadMin(v)+Math.ceil(Math.max(0,(d.day||0)+drive-540)/540)*660+Math.ceil(Math.max(0,(d.cont||0)+drive-270)/270)*45;
    // Include a conservative gate-opening allowance rather than risk a scheduled service or contract.
    let gate=S.t+time;for(let n=0;n<8*1440&&!facilityOpen(f,gate);n++)gate++;
    const end=gate+60,o2={...o,from:f.node,to:p.city,km:Math.round(loadedRoute.len)};
    const guard=calendarGuard(calVehicleKeys(v.id,d.id,j.did2),end)||homeOrderFit(v,d,o2,{time:end-S.t,tot:roadKm(extra)+roadKm(loadedRoute)})||contractSlots(v).find(({c,t})=>end+homeTravel(v,p.city,d,drive,c.from)>t+60)&&'Jazda ohrozuje rámcovú zmluvu.';
    if(guard){row.reason=typeof guard==='string'?guard:'Jazda ohrozuje rámcovú zmluvu.';rows.push(row);continue;}
    stock-=o.w;funds-=price;rows.push({...row,move:true,keep,from,price});
  }
  return {error:'',rows,loaded,redirected:rows.filter(r=>r.move).length,waiting:rows.length,stock};
}
function plantProjectOptions(id,key){
  const f=materialSite(id);if(!f?.own||!facilityProducts(f).includes(key)||f.readyAt>S.t)return [];
  return S.projects.filter(p=>p.status==='active').flatMap(p=>p.phases.filter(ph=>projectSupplierEditable(p,ph)&&(SOURCE_PRODUCTS[ph.mat]||[]).includes(key)&&(!p.localBuild||countryOf(f.city)===countryOf(p.city))).map(ph=>({pid:p.id,i:ph.i,name:p.n,city:p.city,phase:ph.n,remaining:Math.max(0,subcontractLeft(ph)),w:ph.w,stock:availableMaterial(f,key)})));
}
function setProjectSupplier(pid,i,id,grade,options={}){
  const p=P_(pid),ph=p?.phases[i],f=materialSite(id);
  if(!projectSupplierEditable(p,ph))return 'Najprv dokončite alebo zrušte rezervácie a subdodávky.';
  if(!options.allowActive&&projectSupplierJobs(p,ph).length)return 'Potvrďte zmenu zdroja pri rozpracovaných jazdách.';
  const q=projectSupplierChangeQuote(pid,i,id,grade,options.redirect===true);
  if(q.error)return q.error;
  // Every retained job has its own source, price, route and grade. Changing the phase does not rewrite it.
  for(const row of q.rows.filter(x=>x.move)){
    const j=J(row.jid),o=j.order,old=materialSite(o.materialSiteId),step=j.steps[j.si];
    if(old)siteData(old).queue=siteData(old).queue.filter(x=>x.token!=='job:'+j.id);
    o.from=f.node;o.materialSiteId=f.id;o.grade=grade;o.materialPrice=sitePrice(f,grade);delete o.localPurchase;
    o.title=D.MATERIAL_PRODUCTS[grade].n+' – '+p.n;o.km=Math.round(km(f.node,p.city));delete o.materialLoaded;
    const next=[makeDrive(row.from,f.node,false,'Presmerovanie na nový zdroj'),makeWait(12,'Nakládka a váženie','loaded'),makeDrive(f.node,p.city,true),makeWait(loadMin(V(j.vid)),'Vykládka','delivered')];
    if(row.keep){
      // Finish the in-progress road segment (never teleport or charge distance twice), then continue without loading at the previous source.
      j.steps.splice(j.si+1,j.steps.length,next[0],...next.slice(1));step.label='Presmerovanie – dojazd aktuálneho úseku';
    }else{
      j.steps.splice(j.si,j.steps.length,...next);enterStep(j);
    }
    emit('info',row.plate+': zmena odberu na '+f.name+' pre '+p.n+'.');
  }
  ph.sourceId=f.id;ph.grade=grade;ph.from=f.node;delete ph.localPurchase;ph.n=D.MATERIAL_PRODUCTS[grade].n+' – '+f.name;
  ph.unitSub=round((p.localBuild?50:190)+facilityDistance(f,p.city)*2.7+ph.w*(f.own?0:sitePrice(f,grade)),10);
  return '';
}
function initProjectMaterials(p){
  for(const ph of p.phases)if(ph.k==='material'&&SOURCE_PRODUCTS[ph.mat]){
    const opt=sourceOptions(p,ph).filter(x=>!x.own && (ph.mat!=='gravel'||x.grade==='stone32'||x.grade==='gravel'))[0];
    if(!opt)continue;const f=materialSite(opt.id);
    // Nová ponuka: náklad prispôsobený bežnému 8×4. Už prijaté zmluvy sa nemenia.
    ph.w=Math.min(ph.w,19.5);ph.sourceId=f.id;ph.grade=opt.grade;ph.from=f.node;
    ph.n=D.MATERIAL_PRODUCTS[opt.grade].n+' – '+f.name;ph.unitSub=round(190+opt.distance*2.7+ph.w*opt.price,10);ph.subPrice=ph.unitSub*ph.qty;
  }
  p.est=p.phases.reduce((a,ph)=>a+ph.subPrice,0);
}
function destinationOptions(p){
  return allMaterialSites().filter(soilAccepts).map(f=>({id:f.id,name:f.name,distance:facilityDistance(f,p.city),fee:soilFee(f),free:f.own?freeSoil(f):null,queue:siteData(f).queue.filter(q=>q.seen>=S.t-1).length,own:f.own})).sort((a,b)=>a.distance-b.distance||a.fee-b.fee);
}
function haulDestination(p){return p.earthwork?.destination?materialSite(p.earthwork.destination):null;}
function haulQuoteUnit(p,haul,newDistance,f){
  const cost0=haul.baseUnitSub??(haul.unitSub/( (15+120*p.earthwork.distance/45)/(15+120*12/45)));
  haul.baseUnitSub=cost0;
  haul.unitSub=cost0*((15+120*newDistance/45+(f?4:0))/(15+120*12/45))+(f?soilFee(f)*soilDensity:0);
}
function setProjectDestination(pid,id){
  const p=P_(pid),haul=p?.phases.find(x=>x.k==='haul'),f=materialSite(id);
  if(!p||p.status!=='active'||!p.earthwork||!haul||!soilAccepts(f))return 'Vyberte vhodné úložisko.';
  if(haul.mode||haul.subQty||haul.done||(S.pend||[]).some(q=>q.pid===pid&&q.i===haul.i))return 'Cieľ nastavte pred nasadením odvozu.';
  const dist=facilityDistance(f,p.city);haulQuoteUnit(p,haul,dist,f);p.earthwork.destination=f.id;p.earthwork.distance=dist;return '';
}
function receiveSoil(p,ph,f,volume,charge){
  if(!f||volume<=0)return;const a=siteData(f),tonnes=volume*soilDensity;
  a.received+=tonnes;if(f.own)a.stock.soil=(a.stock.soil||0)+tonnes;
  const price=tonnes*soilFee(f);
  if(charge){cost('materialy',price);p.cost+=price;ph.haulStats=ph.haulStats||{};ph.haulStats.disposal=(ph.haulStats.disposal||0)+price;if(f.own)a.expense+=price;}
  // Vlastný odvoz eviduje konkrétnu vykládku; subdodávky sa účtujú v celku pri odovzdaní.
  if(charge)siteRecord(f,'Príjem zeminy – '+p.n,tonnes,-price);
  else if(ph.subContract){ph.subContract.soilReceived=(ph.subContract.soilReceived||0)+tonnes;ph.subContract.soilSiteId=f.id;}
}

// ---------- Stavebné projekty 2.0: materiálová bilancia a pracovné cykly ----------
// Modelové výkony (m³ voľne loženej zeminy za mth), nie výkonové údaje výrobcu.
const EARTH_RATES = { mini: 16, backhoe: 26, wheeled: 36, excavator: 48 };
const EARTH_DENSITY = 1.65, EARTH_SPEED = 45, EARTH_LOAD = 8, EARTH_UNLOAD = 7, EARTH_EPS = 1e-7;
function machineOutput(m) {
  const x = model(m), base = EARTH_RATES[x.cls] || 25;
  return Math.round((x.output||base * (x.cls === 'excavator' && x.w >= 28 ? 1.30 : 1))*(D.MACHINE_ATTACHMENTS[machineAttachment(m)]?.output||1));
}
function haulTipper(v){
  if(isTipper(v))return true;
  const t=v?.trl&&T(v.trl);
  return !!(t&&t.on===v.id&&model(t).drawbar&&trailerFits(v,t)&&equipOf(v).eq.includes('tipper'));
}
function soilHandling(v,load=tipperCapacity(v)){
  const solo=soloCapacity(v);
  if(!v.trl||load<=solo+EARTH_EPS)return {loading:EARTH_LOAD,unloading:EARTH_UNLOAD};
  return {loading:Math.ceil(EARTH_LOAD*load/solo),unloading:EARTH_UNLOAD+4};
}
function tipperCapacity(v){
  if(!v.trl||!haulTipper(v))return soloCapacity(v);
  const eq=equipOf(v);
  return Math.floor(Math.min(soloCapacity(v)+model(eq.trailer).pay/EARTH_DENSITY,eq.pay/EARTH_DENSITY)*10)/10;
}
function soloCapacity(v) {
  const x = model(v), body = v.cat==='van'?1.2:v.cat==='c75'?3.5:v.cat==='c12'?6:x.id === 'tatra-phoenix' ? 14 : 12;
  // Limit korby aj limit užitočnej hmotnosti; herný odhad voľne loženej zeminy.
  return Math.floor(Math.min(body, (x.pay || 19.5) / EARTH_DENSITY) * 10) / 10;
}
function enableEarthwork(p) {
  if (p.earthwork || p.status !== 'offer' || p.myBid) return p;
  const dig = p.phases.find(ph => ph.k === 'dig'), haul = p.phases.find(ph => ph.k === 'haul');
  if (!dig || !EARTH_RATES[dig.need] || p.phases.some(ph => ph.done || ph.subQty || ph.res)) return p;
  const volume = Math.max(10, Math.round(dig.qty * EARTH_RATES[dig.need] / 10) * 10);
  p.earthwork = { version: 1, distance: 12, shift: 'standard', density: EARTH_DENSITY };
  // Rozpočet ponuky zostáva zachovaný; ide o novú jednotku merania, nie preceňovanie zmluvy.
  dig.qty = volume; dig.unit = 'm3'; dig.unitSub = Math.max(0, (dig.subPrice - 350) / volume);
  dig.n = 'Výkopové a zemné práce';
  if (haul) {
    haul.qty = volume; haul.unit = 'm3'; haul.unitSub = haul.subPrice / volume;
    haul.n = 'Odvoz výkopovej zeminy'; haul.haulStats = { trips: 0, km: 0, waiting: 0, litres: 0 };
  }
  return p;
}
function projectPhaseFinished(ph) {
  return ph.done >= ph.qty - EARTH_EPS && !(ph.unit === 'm3' && ph.k === 'haul' && ph.res && Object.values(ph.res.cycles || {}).some(c => c.stage !== 'waiting'));
}
function projectPhaseProgress(ph){
  const c=ph.subContract;
  // Dokončovacie práce sa vizualizujú podľa vykonaných minút, nie ako hotová fáza pred odovzdaním.
  const delta=ph.k==='build'&&c&&c.workTotal>0?ph.subQty*Math.max(0,Math.min(1,1-c.workLeft/c.workTotal)):0;
  return Math.min(ph.qty,ph.done+delta);
}
// Modelové pracovné úseky: iba dokončený výkop, odvezená zemina a dodaný
// materiál odomykajú prácu. Kapacita je odvodená zo stavu, nie zo samostatnej
// rezervácie; funguje aj v existujúcich uloženiach a pri subdodávkach.
function constructionReadiness(p,ph){
  const sections=10,stage=p.roadV2?constructionStage(p,ph):null,prior=p.phases.slice(0,ph.i).filter(x=>!stage||['surfacing','cleaning'].includes(stage.key)||x.mat!=='asphalt');
  const items=prior.map(x=>({kind:x.k,name:x.n,ratio:x.qty<=EARTH_EPS?1:Math.max(0,Math.min(1,x.done/x.qty))}));
  const ratio=Math.min(1,...items.map(x=>x.ratio));
  // Zaokrúhlenie iba na celé pripravené úseky, nie na najbližší úsek.
  const ready=Math.min(sections,Math.floor(ratio*sections+EARTH_EPS));
  const limit=stage?stage.start+stage.qty*ready/sections:ph.qty*ready/sections,progress=projectPhaseProgress(ph);
  return {sections,ready,limit,progress,remaining:Math.max(0,limit-progress),
    blockers:items.filter(x=>x.ratio<1-EARTH_EPS&&Math.floor(x.ratio*sections+EARTH_EPS)===ready)};
}
function phaseAvailable(p, ph) {
  if(p.team?.ready>S.t)return false;
  if (p.status !== 'active' || ph.done >= ph.qty - EARTH_EPS) return false;
  if(ph.k!=='build')return true;
  const r=constructionReadiness(p,ph);return r.ready===r.sections||r.remaining>EARTH_EPS;
}
const PROJECT_SHIFTS = [[420, 660], [690, 960]];
const PROJECT_SHIFT_MIN = PROJECT_SHIFTS.reduce((total, [from, to]) => total + to - from, 0);
const PROJECT_SHIFT_OPTIONS = {
  standard: { n: '07:00 – 16:00', shifts: PROJECT_SHIFTS },
  early: { n: '05:00 – 15:00', shifts: [[300, 600], [630, 900]] },
  extended: { n: '06:00 – 18:00', shifts: [[360, 660], [690, 1080]] }
};
function projectShifts(p) { return PROJECT_SHIFT_OPTIONS[p.earthwork?.shift || 'standard']?.shifts || PROJECT_SHIFTS; }
function projectShiftMinutes(p) { return projectShifts(p).reduce((a, [from,to]) => a + to-from, 0); }
function projectWorkday(p, t) { return !!p.weekend || isWorkday(t); }
function projectWorkNow(p, t = S.t) { const mod = minOfDay(t); return projectWorkday(p, t) && projectShifts(p).some(([from, to]) => mod >= from && mod < to); }
function siteProductivity(p){
  const wx=S.weather?.[CITY[p.city]?.kraj]||'jasno';
  return ({dazd:.9,hmla:.95,sneh:.8,polado:.7,burka:.6})[wx]||1;
}
function siteReport(p){
  const working=projectWorkNow(p),issues=[];
  if(working)for(const ph of p.phases){
    if(ph.k!=='build'||!ph.crewId||projectPhaseFinished(ph))continue;
    if(!phaseAvailable(p,ph)||constructionReadiness(p,ph).remaining<=EARTH_EPS)issues.push(ph.n+' – čaká na prípravu ďalšieho úseku.');
    else if(ph.constructionPause)issues.push(ph.n+' – '+ph.constructionPause);
  }
  return {working,next:working?null:projectWorkEnd(p,1),factor:siteProductivity(p),issues};
}
function projectWorkEnd(p, minutes, start = S.t) {
  let t = start + 1, remaining = Math.ceil(minutes);
  if (!Number.isFinite(remaining)) return null;
  while (remaining > 0) {
    const base = t - minOfDay(t);
    if (projectWorkday(p, t)) for (const [from, to] of projectShifts(p)) {
      const first = Math.max(t, base + from), n = Math.max(0, base + to - first);
      if (remaining <= n) return first + remaining - 1;
      remaining -= n;
    }
    t = base + 1440;
  }
  return start;
}
function setProjectShift(pid, shift) {
  const p = P_(pid);
  if (!p || p.status !== 'active' || !p.earthwork || !Object.hasOwn(PROJECT_SHIFT_OPTIONS, shift)) return 'Neplatný pracovný režim.';
  p.earthwork.shift = shift;
  for (const ph of p.phases) if (ph.subContract) ph.subEnd = subWorkEnd(p,ph);
  return '';
}
function setProjectDistance(pid, distance) {
  const p = P_(pid), haul = p && p.phases.find(ph => ph.k === 'haul');
  if (!p || p.status !== 'active' || !p.earthwork || !haul) return 'Projekt nemá objemový odvoz.';
  if (haul.mode || haul.subQty || haul.done || (S.pend || []).some(q => q.pid === pid && q.i === haul.i)) return 'Vzdialenosť nastavte pred nasadením odvozu.';
  const raw = Number(distance);
  if (!Number.isFinite(raw) || raw < 1 || raw > 100) return 'Vzdialenosť musí byť 1 až 100 km jedným smerom.';
  const km = Math.round(raw * 10) / 10;
  haulQuoteUnit(p,haul,km,null);p.earthwork.destination=null;
  p.earthwork.distance = Math.round(km * 10) / 10;
  return '';
}
function earthworkRate(p, ph) {
  if (ph.k === 'dig') return EARTH_RATES[ph.need] || 26;
  // Subdodávateľ poskytne dvojicu 12 m³ vozidiel, jedno nakladacie miesto.
  const cycle = EARTH_LOAD + EARTH_UNLOAD + (haulDestination(p)?4:0) + 120 * p.earthwork.distance / EARTH_SPEED;
  return Math.min(120 * 12 / cycle, 60 * 12 / EARTH_LOAD);
}
function earthworkStock(p) {
  const dig = p.phases.find(ph => ph.k === 'dig'), haul = p.phases.find(ph => ph.k === 'haul');
  const onTruck = haul ? Object.values(haul.res?.cycles || {}).reduce((a,c) => a + (c.load || 0), 0) : 0;
  const dug = dig?.done || 0, hauled = haul?.done || 0;
  return { dug, total: dig?.qty || 0, hauled, onTruck, stock: Math.max(0, dug - hauled - onTruck), digDone: !!dig && dig.done >= dig.qty - EARTH_EPS };
}
/* Živé stavenisko: príkazy pracujú s existujúcimi zdrojmi a cyklami. */
function loadingAfterDig(p,dig){
  if(!p.earthwork||p.status!=='active'||dig?.k!=='dig'||dig.unit!=='m3'||!projectPhaseFinished(dig))return false;
  return p.phases.some(h=>h.k==='haul'&&h.unit==='m3'&&h.mode==='own'&&!projectPhaseFinished(h));
}
function loadingCrew(p,work=false){
  const dig=p.phases.find(q=>q.k==='dig');
  if(!loadingAfterDig(p,dig))return null;
  const units=projectMachines(dig);
  if(!units.length)return null;
  return units.filter(u=>{
    const m=MA(u.mid);
    if(projectReleasePending(dig,u.mid))return false;
    if(work&&m?.status==='site'&&m.proj===p.id&&fieldRepair(m,p))return false;
    return siteLoadingReady(p,u);
  });
}
function siteLoadingUnit(p){
  const ph=p.phases.find(q=>q.k==='dig'&&q.unit==='m3'),units=ph?projectMachines(ph).filter(u=>!projectReleasePending(ph,u.mid)):[];
  const haul=p.phases.find(q=>q.k==='haul'&&q.unit==='m3');
  return units.length>=2&&!projectPhaseFinished(ph)&&haul&&haul.done<haul.qty-EARTH_EPS&&haul.mode==='own'?units.find(u=>u.mid===ph.res?.loadingMid)||null:null;
}
function siteLoadingReady(p,u=siteLoadingUnit(p)){
  const m=MA(u?.mid),op=P(u?.op);
  return !!(m&&m.status==='site'&&m.city===p.city&&m.proj===p.id&&op&&!op.absent&&op.busy==='proj:'+p.id&&!(m.fieldUntil>S.t)&&!criticalComponent(m));
}
function siteSetLoading(pid,mid){
  const p=P_(pid),dig=p?.phases.find(x=>x.k==='dig'&&x.unit==='m3'),haul=p?.phases.find(x=>x.k==='haul'&&x.unit==='m3');
  if(p?.status!=='active'||!dig?.res||!haul||haul.done>=haul.qty-EARTH_EPS||dig.done>=dig.qty-EARTH_EPS||haul.mode!=='own')return 'Druhé nakladacie miesto je možné použiť pri vlastnom výkope a odvoze.';
  if(mid==null){delete dig.res.loadingMid;return '';}
  const units=projectMachines(dig).filter(u=>!projectReleasePending(dig,u.mid)),u=units.find(u=>u.mid===mid);
  if(!u||units.length<2||!siteLoadingReady(p,u))return 'Potrebujete dve pripravené rýpadlá so strojníkmi. Jedno zostane pracovať na výkope.';
  dig.res.loadingMid=mid;return '';
}
function siteSetTruck(pid,vid,action){
  const p=P_(pid),ph=p?.phases.find(x=>x.k==='haul'&&x.unit==='m3');
  if(p?.status!=='active'||ph?.mode!=='own'||!ph.res?.tippers?.includes(vid)||projectReleasePending(ph,vid))return 'Sklápač už nie je nasadený na odvoze.';
  const rs=ph.res,held=new Set(rs.held||[]);
  if(action==='hold'){held.add(vid);if(rs.priority===vid)delete rs.priority;}
  else if(action==='resume')held.delete(vid);
  else if(action==='priority'&&!held.has(vid)){if(rs.priority===vid)delete rs.priority;else rs.priority=vid;}
  else return 'Príkaz teraz nie je dostupný.';
  rs.held=[...held];return '';
}
function siteDeploy(pid,kind,ids){
  const p=P_(pid),ph=p?.phases.find(x=>x.k===kind&&x.unit==='m3');
  if(p?.status!=='active'||!p.earthwork||!ph||!['dig','haul'].includes(kind)||!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)return 'Vyberte techniku a pracovnú plochu.';
  if(kind==='dig'){
    if(ids.length!==1)return 'Rýpadlá nasadzujte jednotlivo.';
    const m=MA(ids[0]);if(!m||m.city!==p.city||m.status!=='idle')return 'Príkaz je určený pre voľný stroj v meste stavby.';
    const op=[P(m.op),...S.staff].find(o=>o&&machineOperator(o,m)&&!o.busy&&!o.absent&&!logisticsDriver(o));
    if(!op)return 'Chýba voľný strojník.';
    return ownDig(pid,ph.i,{mid:m.id,opId:op.id,transport:{method:'external'}});
  }
  const units=[],chosen=new Set();
  for(const id of ids){
    const v=V(id);
    if(!v||v.status!=='idle'||!v.city||!haulTipper(v)||!projectVehicleAvailable(v)||contractBound(v)||mkdVehicle(v))return 'Niektorý sklápač už nie je voľný.';
    const op=[P(v.drv),...S.staff].find(d=>d&&!chosen.has(d.id)&&!driverFit(d,v)&&!mkdDriver(d)&&!logisticsDriver(d)&&!projectHaulConflicts(p,ph,v,d).length);
    if(!op)return 'Chýba voľný vodič alebo existuje rezervácia.';
    chosen.add(op.id);units.push({vid:id,did:op.id});
  }
  return ownHaul(pid,ph.i,units);
}
function projectLogistics(p) {
  if (!p.earthwork) return null;
  const dig = p.phases.find(ph => ph.k === 'dig'), haul = p.phases.find(ph => ph.k === 'haul'), stock = earthworkStock(p);
  const excavators = dig ? projectMachines(dig).filter(u=>!projectReleasePending(dig,u.mid)).map(u => ({ m: MA(u.mid), d: P(u.op) })).filter(x => x.m && x.d && !x.d.absent) : [];
  const loadingUnit=siteLoadingUnit(p),crew=loadingCrew(p),loadingBays=crew?crew.length:siteLoadingReady(p,loadingUnit)?2:1;
  const fleet = haul?.res?.tippers || [], drivers = haul?.res?.drivers || [];
  const trucks = fleet.map((id,i) => {
    const v = V(id), d = P(drivers[i]), c = haul.res.cycles?.[id];
    return v && { id, plate: v.plate, held:!!haul.res.held?.includes(id),priority:haul.res.priority===id,bay:c?.bay??1,releasing:projectReleasePending(haul,id), trailer:v.trl?T(v.trl)?.plate:null,loadMinutes:c?.loadMinutes||EARTH_LOAD,capacity: tipperCapacity(v), attached: v.status === 'site', available: !!d && !d.absent, stage: c?.stage || (v.status === 'site' ? 'waiting' : 'arrival'), rest: c?.rest || 0, remaining: c?.remaining || 0, routeKm: c?.routeKm || p.earthwork.distance, load: c?.load || 0, trips: c?.trips || 0 };
  }).filter(Boolean);
  const digRate = stock.digDone ? 0 : dig?.subQty ? (dig.subContract?.volumeRate?dig.subContract.volumeRate*60:earthworkRate(p,dig)) : excavators.filter(x=>x.m.id!==loadingUnit?.mid).reduce((a,x)=>a+machineOutput(x.m),0)*siteProductivity(p);
  const dest=haulDestination(p),travel=(dest?4:0)+p.earthwork.distance*120/EARTH_SPEED;
  for(const t of trucks){
    const h=soilHandling(V(t.id));t.cycle=travel+h.loading+h.unloading;t.fullLoadMinutes=h.loading;
  }
  const cycle=trucks.length?trucks.reduce((s,t)=>s+t.cycle,0)/trucks.length:travel+EARTH_LOAD+EARTH_UNLOAD;
  const activeTrucks=trucks.filter(t=>t.available&&!t.releasing&&!t.held);
  const haulRate = haul?.subQty ? (haul.subContract?.volumeRate?haul.subContract.volumeRate*60:earthworkRate(p,haul)) : Math.min(activeTrucks.reduce((a,t)=>a+t.capacity*60/t.cycle,0), activeTrucks.length?loadingBays*60*Math.max(...activeTrucks.map(t=>t.capacity/t.fullLoadMinutes)):0);
  const digRemaining = Math.max(0,(dig?.qty||0)-stock.dug), haulRemaining = Math.max(0,(haul?.qty||0)-stock.hauled);
  const digMins = digRemaining <= EARTH_EPS ? 0 : digRate ? Math.ceil(digRemaining/digRate*60) : null, haulMins = haulRemaining <= EARTH_EPS ? 0 : haulRate ? Math.ceil(haulRemaining/haulRate*60) : null;
  // Kapacitný odhad, agregovaný: nie garantovaný termín, nezahŕňa prestoje ani príjazd.
  const eta = digMins != null && haulMins != null ? projectWorkEnd(p,Math.max(digMins,haulMins) + (haulRemaining > 0 ? Math.ceil(cycle) : 0)) : null;
  return { ...stock, loaderIds:crew?.map(u=>u.mid)||[], loadingMid:loadingUnit?.mid??null,loadingBays,destination:dest?siteInfo(dest):null, trucks, digRate, haulRate, cycle, eta, distance:p.earthwork.distance, shift:p.earthwork.shift || 'standard', hasHaul:!!haul, stats:haul?.haulStats || {trips:0,km:0,waiting:0,litres:0}, returning: !!haul && haul.done >= haul.qty-EARTH_EPS && !projectPhaseFinished(haul) };
}
function setProjectWeekend(pid, enabled) {
  const p = P_(pid);
  if (!p || p.status !== 'active') return 'Projekt nie je aktívny.';
  p.weekend = !!enabled;
  for (const ph of p.phases) if (ph.subContract) ph.subEnd = subWorkEnd(p,ph);
  emit('info', p.n + (p.weekend ? ': práce povolené aj v sobotu a nedeľu.' : ': práce len v pracovné dni.'));
  return '';
}
function projectMachines(ph) {
  return ph.res ? ph.res.machines || (ph.res.mid != null ? [{ mid: ph.res.mid, op: ph.res.op }] : []) : [];
}
// Uvoľnenie jednotlivého zdroja zachová vykonaný objem, náklady a históriu jázd.
function projectReleasePending(ph,id){return !!ph?.res?.releasing?.includes(id);}
function projectReleaseWhen(p,ph,id){
  if(ph.k==='dig'){
    const m=MA(id);
    return m&&(m.status==='transport'||S.jobs.some(j=>j.mid===id)||S.deliveries.some(d=>d.kind==='machine'&&d.aid===id))?'arrival':'now';
  }
  const v=V(id),c=ph.res?.cycles?.[id];
  if(v&&(v.status==='job'||S.jobs.some(j=>j.vid===id)||v.status==='delivery'||v.status==='rail'))return 'arrival';
  return ph.unit==='m3'&&c&&(c.stage!=='waiting'||c.load>EARTH_EPS)?'cycle':'now';
}
function resetEmptyProjectPhase(p,ph){
  if(!p||!ph||ph.mode!=='own'||!['dig','haul'].includes(ph.k))return;
  if(projectMachines(ph).length||(ph.res?.tippers||[]).length||(S.pend||[]).some(q=>q.pid===p.id&&q.i===ph.i&&q.kind==='haul'))return;
  ph.res=null;ph.mode=null;
}
function detachProjectResource(p,ph,id){
  const rs=ph.res;if(!rs)return;
  const isMachine=ph.k==='dig';
  let a,person;
  if(isMachine){
    const units=projectMachines(ph),u=units.find(x=>x.mid===id);if(!u)return;
    a=MA(id);person=P(u.op);rs.machines=units.filter(x=>x.mid!==id);delete rs.mid;delete rs.op;
  }else{
    const i=rs.tippers?.indexOf(id)??-1;if(i<0)return;
    a=V(id);person=P(rs.drivers[i]);rs.tippers.splice(i,1);rs.drivers.splice(i,1);
    // Odovzdaný cyklus už je v súhrnnej štatistike. Náklad nesmie zmiznúť.
    if(rs.cycles)delete rs.cycles[id];if(rs.held)rs.held=rs.held.filter(x=>x!==id);if(rs.priority===id)delete rs.priority;
  }
  if(rs.releasing)rs.releasing=rs.releasing.filter(x=>x!==id);
  if(a?.proj===p.id){a.proj=null;a.siteId=null;if(a.status==='site')a.status='idle';}
  if(person?.busy==='proj:'+p.id)person.busy=null;
  for(const plan of calList())if(plan.status==='running'&&plan.pid===p.id&&plan.phase===ph.i&&(isMachine?plan.kind==='dig'&&plan.mid===id:plan.kind==='haul'&&plan.vid===id)){
    calDone(plan,projectPhaseFinished(ph)?'done':'cancelled','Zdroj uvoľnený zo stavby.');
  }
  resetEmptyProjectPhase(p,ph);
  if(a)emit('info',(a.plate||assetName(a))+': uvoľnené zo stavby '+p.n+'.');
}
function releaseProjectResource(pid,i,id){
  const p=P_(pid),ph=p?.phases[i];
  if(!ph||p.status!=='active'||!['dig','haul'].includes(ph.k))return 'Projekt alebo fáza nie je aktívna.';
  const pending=(S.pend||[]).find(q=>q.pid===pid&&q.i===i&&q.vid===id&&q.kind==='haul');
  if(ph.k==='haul'&&pending){cancelPend(pending.id);return '';}
  if(ph.mode!=='own'||!(ph.k==='dig'?projectMachines(ph).some(u=>u.mid===id):ph.res?.tippers?.includes(id)))return 'Zdroj nie je nasadený na tejto fáze.';
  if(projectReleasePending(ph,id))return 'Uvoľnenie je už naplánované.';
  if(projectReleaseWhen(p,ph,id)==='now'){
    detachProjectResource(p,ph,id);if(ph.k==='haul'&&projectPhaseFinished(ph))phaseDone(p,ph);
  }else{
    (ph.res.releasing||(ph.res.releasing=[])).push(id);
    const a=ph.k==='dig'?MA(id):V(id);emit('info',(a?.plate||(a?assetName(a):'Zdroj'))+': uvoľní sa po dokončení presunu alebo odvozného cyklu.');
  }
  return '';
}
function retainProjectResource(pid,i,id){
  const p=P_(pid),ph=p?.phases[i];if(!p||p.status!=='active'||!projectReleasePending(ph,id))return 'Zdroj nemá naplánované uvoľnenie.';
  ph.res.releasing=ph.res.releasing.filter(x=>x!==id);return '';
}
function tickProjectReleases(p,ph){
  for(const id of (ph.res?.releasing||[]).slice())if(projectReleaseWhen(p,ph,id)==='now')detachProjectResource(p,ph,id);
}

function subcontractLeft(ph) {
  const p=ph.k==='material'?(S.projects||[]).find(p=>p.phases.includes(ph)):null;
  return Math.max(0,ph.qty-ph.done-(ph.transit||0)-(ph.queued||0)-(ph.subQty||0)-(p?calendarMaterialCount(p.id,ph.i):0));
}
function subcontractQuote(ph) {
  const left = subcontractLeft(ph);
  return left > 0 ? round(ph.unitSub * left + (ph.k === 'dig' && ph.done === 0 ? 350 : 0), 10) : 0;
}
function projectSubDue(p) {
  return contractedPhases(p).reduce((total, ph) => total + (ph.subDue || 0) + (ph.subContract ? ph.subContract.price : 0), 0);
}
/* Subdodávatelia – fiktívny model nezávislých dodávateľov; ceny sa dohadujú bilaterálne. */
const SUB_PARTNERS=[
 {id:'terra',name:'TerraMost Stavby',city:'BA',k:['dig','haul','build'],rate:1.04,speed:1.25,lead:18,cap:3,rep:94},
 {id:'stavlink',name:'StavLink Západ',city:'TT',k:['build','material','haul'],rate:.94,speed:1.02,lead:24,cap:3,rep:86},
 {id:'dunaj',name:'Dunaj Inžiniering',city:'NR',k:['build','dig'],rate:1.12,speed:1.42,lead:12,cap:2,rep:96},
 {id:'karpat',name:'Karpat Zemné práce',city:'TN',k:['dig','haul'],rate:.91,speed:.96,lead:36,cap:2,rep:84},
 {id:'sever',name:'Sever Projektmont',city:'ZA',k:['build','material','dig'],rate:1.01,speed:1.16,lead:20,cap:3,rep:91},
 {id:'centrala',name:'Stredoslovenský Stavservis',city:'BB',k:['build','dig','haul','material'],rate:.97,speed:1.04,lead:28,cap:4,rep:89},
 {id:'zvolen',name:'Zvolen Transportservis',city:'ZV',k:['haul','material'],rate:.88,speed:.91,lead:30,cap:3,rep:83},
 {id:'tatramont',name:'TatraMont Plus',city:'PP',k:['build','dig'],rate:1.06,speed:1.30,lead:18,cap:2,rep:93},
 {id:'vychod',name:'Východ Stavpartner',city:'PO',k:['build','dig','haul','material'],rate:.95,speed:1.08,lead:24,cap:4,rep:90},
 {id:'hornad',name:'Hornád Infra',city:'KE',k:['build','haul','material'],rate:1.08,speed:1.36,lead:16,cap:3,rep:95},
 {id:'zemplin',name:'Zemplín Zemtrans',city:'MI',k:['dig','haul','material'],rate:.89,speed:.93,lead:32,cap:3,rep:82},
 {id:'nova',name:'NovaBet Projekt',city:'HE',k:['build','material'],rate:.92,speed:1.00,lead:36,cap:2,rep:87}
];
const subPartner = id=>SUB_PARTNERS.find(x=>x.id===id);
const subStats = id=>S.subnetwork?.partners?.[id]||{trust:45,completed:0,cancelled:0,volume:0,referrals:0,nextReferral:0};
function subState(){return S.subnetwork||(S.subnetwork={partners:{},history:[]});}
function subRelation(id){return subStats(id).trust>=70?'Spriatelená firma':subStats(id).trust>=55?'Overený partner':'Nový kontakt';}
function subCapacity(id){
  const bids=S.vo?voList().filter(x=>x.team?.ids.includes(id)).length:0;
  return (S.projects||[]).filter(p=>p.status==='active').reduce((n,p)=>n+Math.max(p.team?.ids.includes(id)?1:0,p.phases.filter(ph=>ph.subContract?.partner===id).length),bids);
}
function subPartnerList(){return SUB_PARTNERS.map(f=>({...f,...subStats(f.id),relation:subRelation(f.id),busy:subCapacity(f.id)}));}
function subCanOrder(p,ph){
  if(!p||!ph||p.status!=='active'||(!phaseAvailable(p,ph)&&ph.k!=='build'))return 'Fázu teraz nemožno zadať.';
  if(ph.subQty)return 'Subdodávka už je objednaná.';
  if(ph.concrete&&concreteJobs(p,ph).length)return 'Najprv dokončite rozbehnuté jazdy betónu.';
  if(ph.mode==='own'&&ph.k!=='material')return 'Fázu už robí vlastná technika.';
  if(subcontractLeft(ph)<=EARTH_EPS)return 'Zvyšok fázy je už rozbehnutý.';
  const source=ph.k==='material'?projectSource(p,ph):null;
  if(source&&availableMaterial(source,ph.grade)<subcontractLeft(ph)*ph.w-1e-7)return 'Prevádzka nemá dostatok materiálu pre celú subdodávku.';
  return '';
}
function subWorkMinutes(p,ph,left){return p.earthwork&&ph.unit==='m3'?Math.max(1,Math.ceil(left/earthworkRate(p,ph)*60)):Math.max(1,Math.ceil(ph.subDays*left/ph.qty))*(p.earthwork?projectShiftMinutes(p):PROJECT_SHIFT_MIN);}
function subScope(p,ph){return [subcontractLeft(ph).toFixed(5),subcontractQuote(ph),ph.from,ph.grade,ph.sourceId,ph.w,ph.unitSub,p.earthwork?.distance,p.earthwork?.destination,p.earthwork?.shift,!!p.weekend].join('|');}
function subOffers(pid,i){
  const p=P_(pid),ph=p?.phases[i];if(!p||!ph)return [];
  const err=subCanOrder(p,ph),base=Math.max(10,subcontractQuote(ph)),left=subcontractLeft(ph),scope=subScope(p,ph);
  if(!left)return [];
  const source=ph.k==='material'?projectSource(p,ph):null,dest=ph.k==='haul'?haulDestination(p):null;
  const fixed=source&&!source.own?left*ph.w*sitePrice(source,ph.grade):dest&&ph.unit==='m3'?left*soilDensity*soilFee(dest):0;
  return SUB_PARTNERS.filter(f=>f.k.includes(ph.k)&&f.id!==p.partnerRef).map(f=>{
    const st=subStats(f.id),distance=km(f.city,p.city),travel=Math.min(.07,distance/5000),discount=Math.max(0,st.trust-45)*.002;
    // Minimálna cena kryje modelové priame náklady, vrátane materiálu a skládky, a kladnú maržu partnera.
    const cost=fixed+Math.max(0,base-fixed)*Math.max(.5,f.rate-.24+travel);
    const floor=Math.max(10,Math.ceil(cost*1.03));
    const ask=Math.max(floor,round(base*(f.rate+travel-discount),10));
    const saved=ph.subNegotiations?.[f.id],n=saved&&saved.scope===scope&&saved.exp>S.t?saved:null;
    const minutes=Math.max(1,Math.ceil(subWorkMinutes(p,ph,left)/f.speed));
    const lead=Math.max(60,Math.round((f.lead+distance/70+(100-f.rep)/10)*60)),ready=S.t+lead,waiting=!phaseAvailable(p,ph);
    const reserved=p.team?.ids.includes(f.id)&&!p.phases.some(x=>x.subContract?.partner===f.id);
    const price=n?n.price:ask,busy=subCapacity(f.id)-(reserved?1:0);
    return {id:f.id,name:f.name,city:f.city,dist:Math.round(distance),rep:f.rep,trust:st.trust,relation:subRelation(f.id),busy,cap:f.cap,base,ask:n?n.ask:ask,price,floor:n?n.floor:floor,saving:base-price,minutes,lead,ready,end:waiting?null:projectWorkEnd(p,minutes,ready),waiting,rounds:n?.rounds||0,feedback:n?.feedback||'',exp:n?.exp||null,scope,error:err|| (busy>=f.cap?'Všetky partie sú obsadené.':'')};
  }).sort((a,b)=>a.price-b.price||a.lead-b.lead);
}
function negotiateSub(pid,i,id,amount){
  const p=P_(pid),ph=p?.phases[i],q=subOffers(pid,i).find(x=>x.id===id);
  if(!q||!ph)return 'Ponuka už nie je k dispozícii.';if(q.error)return q.error;
  if(q.rounds>=3)return 'Vyčerpali ste tri kolá rokovania. Môžete prijať poslednú ponuku.';
  const raw=Number(amount);if(!Number.isFinite(raw)||raw<1||raw>=q.price)return 'Zadajte kladnú protinávrhovú cenu nižšiu ako aktuálna ponuka.';
  const requested=Math.max(1,Math.round(raw)),threshold=Math.min(q.price,Math.ceil(q.floor+(q.price-q.floor)*Math.max(0,.35-q.rounds*.12)));
  let price=q.price,feedback;
  if(requested<q.floor*.7){feedback='Partner odmietol výrazne podnákladový návrh. Cena zostáva bez zmeny.';}
  else if(requested>=threshold){price=requested;feedback='Dohodnuté – partner akceptuje vašu cenu. Potvrďte objednávku.';}
  else {price=Math.max(threshold,Math.min(q.price,Math.ceil((q.price+Math.max(requested,q.floor))/2)));feedback='Protinávrh partnera: '+price.toLocaleString('sk-SK')+' €. Môžete ho prijať alebo rokovať ďalej.';}
  ph.subNegotiations=ph.subNegotiations||{};ph.subNegotiations[id]={scope:q.scope,ask:q.ask,floor:q.floor,price,rounds:q.rounds+1,feedback,exp:q.exp||S.t+3*1440};
  return '';
}
function subWorkEnd(p,ph){const c=ph.subContract;if(!c)return ph.subEnd;return projectWorkEnd(p,c.workLeft,Math.max(S.t,c.ready||S.t));}
function subcontract(pid, i, partner=null, expected=null) {
  const p=P_(pid),ph=p?.phases[i];
  // Pôvodný interný spôsob zostáva pre staršie uloženia a integrácie; nové ponuky sa zadávajú cez partnera.
  if(!ph||(!partner&&!phaseAvailable(p,ph)))return 'Fázu teraz nemožno zadať.';
  const issue=subCanOrder(p,ph);if(issue)return issue;
  const q=partner?subOffers(pid,i).find(x=>x.id===partner):null;
  if(partner&&(!q||q.error))return q?.error||'Dodávateľ nie je k dispozícii.';
  if(q&&expected!=null&&Number(expected)!==q.price)return 'Cena sa zmenila, skontrolujte aktuálnu ponuku.';
  const left=subcontractLeft(ph),price=q?q.price:subcontractQuote(ph),source=ph.k==='material'?projectSource(p,ph):null;
  const volume=p.earthwork&&ph.unit==='m3',minutes=q?q.minutes:subWorkMinutes(p,ph,left);
  ph.sub=(ph.sub||0)+left;ph.mode=ph.mode||'sub';ph.subQty=left;
  ph.subContract={price,workTotal:minutes,workLeft:minutes};
  if(q)Object.assign(ph.subContract,{partner:q.id,partnerName:q.name,base:q.base,ask:q.ask,ready:q.ready,ordered:S.t,started:null});
  if(source)Object.assign(ph.subContract,{materialSiteId:source.id,grade:ph.grade,materialTonnes:left*ph.w});
  if(volume){ph.subContract.volumeTotal=left;ph.subContract.volumeRate=left/minutes;}
  ph.subEnd=subWorkEnd(p,ph);delete ph.subNegotiations;
  projectBudgetWarning(p);
  emit('info',p.n+': '+(q?q.name+' – ':'')+'subdodávka „'+ph.n+'“ objednaná; '+(q?.waiting?'nástup po pripravení stavby': 'odhad dokončenia '+fmtT(ph.subEnd))+'; '+price.toLocaleString('sk-SK')+' € sa uhradí pri ukončení projektu.');
  return '';
}
function subDeal(p,ph,c,earned,completed){
  if(!c?.partner)return;
  (ph.subDeals||(ph.subDeals=[])).push({id:c.partner,partnerName:c.partnerName,base:c.base,ask:c.ask,price:c.price,earned,ordered:c.ordered,done:S.t,completed,paid:false});
}
function subPaid(p,ph,deal){
  if(deal.paid)return;deal.paid=true;
  const state=subState(),r=state.partners[deal.id]||(state.partners[deal.id]={...subStats(deal.id)});
  r.volume=money2(r.volume+deal.earned);r.trust=Math.max(0,Math.min(100,r.trust+(deal.completed?9:-5)));
  if(deal.completed)r.completed++;else r.cancelled++;
  state.history.unshift({t:S.t,id:deal.id,project:p.n,phase:ph.n,price:deal.earned,saving:deal.completed?deal.base-deal.price:0,completed:deal.completed,trust:r.trust});state.history=state.history.slice(0,100);
}
function partnerReferrals(){
  const open=S.market.projects.filter(p=>p.partnerRef&&p.exp>S.t);
  if(open.length>=3)return;
  const f=SUB_PARTNERS.find(f=>{const r=subStats(f.id);return r.trust>=70&&r.completed>=3&&S.t>=r.nextReferral&&!open.some(p=>p.partnerRef===f.id);});
  if(!f)return;
  // Prebytočné súkromné zákazky partner ponúka vlastnému kontaktu, s transparentným obchodným rozdielom.
  const type=pick(['plocha','pripojka','mur','parkovisko','garaz']),p=buildProject(type,f.city),r=subState().partners[f.id];
  p.client=f.name;p.partnerRef=f.id;p.price=round(p.est*1.22,10);p.partnerGross=round(p.price/.95,10);p.days=D.PROJECTS[type].days[1]+3;p.exp=S.t+5*1440;
  S.market.projects.push(p);r.referrals++;r.nextReferral=S.t+14*1440;
  emit('ok',f.name+' vám posiela súkromnú zákazku: '+p.n+'. Pozrite ponuky klientov.');
}

function consumeSubMaterial(p,ph,fraction){
  const c=ph.subContract,f=c?.materialSiteId&&materialSite(c.materialSiteId);
  if(c?.soilReceived){const d=materialSite(c.soilSiteId);if(d)siteRecord(d,'Príjem zeminy subdodávkou – '+p.n,c.soilReceived,0);}
  if(!f||fraction<=0)return;
  const a=siteData(f),n=c.materialTonnes*fraction;
  a.stock[c.grade]=Math.max(0,(a.stock[c.grade]||0)-n);a.sold+=n;
  siteRecord(f,'Výdaj subdodávke – '+p.n,n,0);
}
function finishSubcontract(p, ph) {
  // Bez novej zmluvy ide o starý, vopred zaplatený nákup zo staršieho uloženia.
  if (ph.subContract) {
    consumeSubMaterial(p,ph,1);
    ph.subDue = (ph.subDue || 0) + ph.subContract.price;
    subDeal(p,ph,ph.subContract,ph.subContract.price,true);
    delete ph.subContract;
  }
  ph.done = Math.min(ph.qty, ph.done + ph.subQty); ph.subQty = 0;
  if (ph.done >= ph.qty) phaseDone(p, ph);
  else emit('info', `${p.n}: subdodávka „${ph.n}“ odovzdaná.`);
}
function settleProjectSubs(p, cancelled = false) {
  // Na odovzdaní sa uhradia všetky záväzky naraz. Pri predčasnom ukončení
  // sa vyúčtuje hotová časť, nie neodpracovaný zvyšok; staré zálohy sa neúčtujú znova.
  for (const ph of contractedPhases(p)) {
    const c = ph.subContract;
    const earned = c ? (cancelled ? round(c.price * Math.max(0, Math.min(1, (c.volumeTotal ? (c.volumeTotal - ph.subQty) / c.volumeTotal : (c.workTotal - c.workLeft) / c.workTotal))), 0.01) : c.price) : 0;
    if(c?.materialSiteId||c?.soilReceived)consumeSubMaterial(p,ph,cancelled?Math.max(0,Math.min(1,(c.workTotal-c.workLeft)/c.workTotal)):1);
    const due = round((ph.subDue || 0) + earned, 0.01);
    if (due > 0) {
      const names=[...new Set([...(ph.subDeals||[]).filter(x=>!x.paid).map(x=>x.partnerName),c?.partnerName].filter(Boolean))];
      post('subdodavky', `Úhrada subdodávky – ${ph.n}, ${p.n} (${cn(p.city)})${names.length?' · '+names.join(', '):''}`, -due);
      p.cost += due; p.subPaid = (p.subPaid || 0) + due;
    }
    if(c?.partner)subDeal(p,ph,c,earned,!cancelled);
    for(const deal of ph.subDeals||[])subPaid(p,ph,deal);
    ph.subDue = 0; delete ph.subContract;
    if (cancelled) ph.subQty = 0;
  }
}
function ownDig(pid, i, plan) {
  const p = P_(pid), ph = p && p.phases[i];
  if (!ph || ph.k !== 'dig' || (!phaseAvailable(p, ph)&&!loadingAfterDig(p,ph)) || (ph.mode && ph.mode !== 'own')) return 'Fázu teraz nemožno zadať.';
  if (!plan || !plan.transport) return 'Vyberte stroj a spôsob prepravy.';
  const m = MA(plan.mid), op = P(plan.opId);
  if(m&&pavingOwner(m.id,p.id))return 'Stroj je rezervovaný na inej ceste.';
  if (!m || m.status !== 'idle' || !m.city || m.hire?.until<=S.t || m.proj || m.siteId || projectMachines(ph).some(x => x.mid === m.id)) return 'Stroj nie je voľný.';
  if(wearOf(m)>=110||componentIssue(m))return componentIssue(m)||'Stroj potrebuje servis.';
  if (!machineFit(m,ph.need)) return 'Stroj nevyhovuje fáze.';
  if (!machineOperator(op,m) || logisticsDriver(op) || op.busy || op.absent || projectMachines(ph).some(x => x.op === op.id)) return 'Vyberte voľného strojníka.';
  if (m.city !== p.city && !machineTransportOptions(m).some(q => !q.issue && q.method === plan.transport.method && (q.method !== 'own' || q.vid === plan.transport.vid))) return 'Nevhodný spôsob prepravy stroja.';
  const cGuard=calendarGuard(calMachineKeys(m.id,op.id,plan.transport),loadingAfterDig(p,ph)?projectHaulEnd(p,p.phases.find(h=>h.k==='haul')):calendarPhaseEnd(p,ph,machineOutput(m)*(ph.unit==='m3'?siteProductivity(p):1),m.city===p.city?0:km(m.city,p.city)/35*60+240));if(cGuard)return cGuard;
  m.siteId = p.id; m.proj = p.id; op.busy = 'proj:' + p.id;
  const r = moveMachine(m.id, p.city, plan.transport.method === 'self' ? { method: 'self', did: op.id } : plan.transport);
  if (r) { m.siteId = null; m.proj = null; op.busy = null; return r; }
  ph.mode = 'own'; ph.res = { ...(ph.res||{}), machines: [...projectMachines(ph), { mid: m.id, op: op.id }] };delete ph.res.mid;delete ph.res.op;
  return '';
}
function projectHaulEnd(p,ph){
  return calendarPhaseEnd(p,ph,p.earthwork?earthworkRate(p,ph)/2:1,240);
}
function projectHaulConflicts(p,ph,v,d=null){
  if(!v)return [];
  const keys=calVehicleKeys(v.id,d?.id);
  return calendarBlockingPlans(keys,projectHaulEnd(p,ph)).filter(plan=>!networkCanInterrupt(v,plan,p.city)).map(plan=>({id:plan.id,keys:keys.filter(k=>plan.keys.includes(k)),text:calendarBlockText(plan,keys),editable:calPending(plan)}));
}
function haulBlockReason(v,p=null) {
  if (!haulTipper(v)) return 'Vyberte sklápač so sklápacím prívesom alebo bez prívesu.';
  if (winterBound(v)) return 'Vozidlo je v zimnej pohotovosti.';
  const owner=pavingOwner(v.id,p?.id);
  if(owner)return 'Cestárska zostava – '+owner.n;
  if(v.proj||v.siteId)return 'Pridelené na stavbu – '+(P_(v.proj)?.n||S.sites.find(x=>x.id===v.siteId)?.kind||'prebiehajúce práce');
  const pending=pendOf(v.id);
  if(pending)return 'Čaká na nasadenie – '+(P_(pending.pid)?.n||'stavba');
  if(v.plantId!=null)return 'Pridelené výrobnej prevádzke';
  if(logisticsVehicle(v))return 'Vozidlo je v zmluvnej flotile.';
  if(p&&busyForQueue(v)){
    if(logisticsDriver(P(v.drv)))return 'Vodič je v zmluvnej flotile.';
    return v.trl&&!P(v.drv)?.lic.includes('CE')?'Súprava vyžaduje vodiča s CE.':'';
  }
  return vehicleIssue(v);
}
function ownHaul(pid, i, units) {
  const p = P_(pid), ph = p && p.phases[i];
  if (!ph || ph.k !== 'haul' || !phaseAvailable(p, ph) || (ph.mode && ph.mode !== 'own')) return 'Fázu teraz nemožno zadať.';
  if (!units.length) return 'Vyberte aspoň jeden sklápač.';
  const now = [], later = [], vids = new Set(), dids = new Set();
  for (const u of units) {
    const v = V(u.vid), d = P(u.did);
    const reason=haulBlockReason(v,p);if(reason)return (v?v.plate+': ':'')+reason;
    if (vids.has(v.id)) return 'Každý sklápač možno zadať len raz.';
    vids.add(v.id);
    const cGuard=projectHaulConflicts(p,ph,v,d||P(v.drv))[0];if(cGuard)return v.plate+': '+cGuard.text;
    if ((ph.res?.tippers||[]).includes(v.id)) return `${v.plate} už je na túto stavbu zadaný.`;
    if(logisticsDriver(d))return 'Zdroj je vyhradený zmluvnej flotile.';
    if (busyForQueue(v)) { later.push(u); continue; }
    const df = driverFit(d, v); if (df) return `${d ? d.n : 'Vodič'}: ${df}`; if (dids.has(d.id)) return 'Každý sklápač potrebuje vlastného vodiča.'; dids.add(d.id); now.push(u);
  }
  ph.mode = 'own'; ph.res = ph.res || { tippers: [], drivers: [] };
  for (const u of now) haulGo(p, ph, u.vid, u.did);
  for (const u of later) queueProj('haul', p, ph, u.vid, u.did);
  return '';
}
function haulGo(p, ph, vid, did) {
  const v = V(vid); v.siteId = p.id; v.proj = p.id;
  ph.res.tippers.push(vid); ph.res.drivers.push(did);
  startJob({ kind: 'site', vid: v.id, did, dest: p.city, origin: v.city, keepDriver: 'proj:' + p.id, steps: [makeDrive(v.city, p.city, false, 'Jazda na stavbu'), { k: 'evt', e: 'siteArrived' }] });
}
/* ---------- žiadosť o nasadenie na projekt počas jazdy ----------
   Vozidlo dokončí aktuálnu prepravu. Ak je ďalej ako 150 km od stavby, max. 2 h hľadá zákazku končiacu do 50 km od stavby, potom ide na stavbu. */
const pendOf = vid => (S.pend || []).find(q => q.vid === vid);
const busyForQueue = v => ['job', 'rail', 'delivery'].includes(v.status);
function projectVehicleAvailable(v){
  return !!v&&!winterBound(v)&&v.plantId==null&&!logisticsVehicle(v)&&!logisticsDriver(P(v.drv))&&!v.proj&&!v.siteId&&!pendOf(v.id)&&(busyForQueue(v)||!vehicleIssue(v));
}

// Odhad konca rozbehnutej jazdy/dodávky – poloha vozidla na trase je null, nie nekonečná nedostupnosť.
function projectVehicleReady(v,p){
  const job=v.job&&J(v.job);
  if(job&&busyForQueue(v)){
    const drives=job.steps.slice(job.si).filter(x=>x.k==='drive');
    const from=job.order?.to||drives.at(-1)?.to||job.dest||v.city;
    if(!from)return null;
    const drive=drives.reduce((n,x)=>n+Math.max(0,(x.len??km(x.from,x.to))-(x===job.steps[job.si]?x.done||0:0))/speedOf(v)*60,0);
    const duty=job.did2?1040:540,rest=Math.max(0,Math.ceil(((p?.day||0)+drive-duty)/duty))*660,breaks=job.did2?0:Math.floor(drive/270)*45;
    return {from,ready:S.t+Math.ceil(Math.max(0,jobEta(job)-S.t)*1.25)+rest+breaks+30};
  }
  const delivery=S.deliveries.find(x=>x.kind==='vehicle'&&x.aid===v.id);
  if(delivery)return {from:delivery.to,ready:Math.max(S.t,delivery.eta)};
  return v.city?{from:v.city,ready:S.t}:null;
}
function projectMaterialFit(v,d,p,ph,forecast=null,conflict=null){
  if(!v)return 'Vyberte vozidlo.';
  if(pavingOwner(v.id,p.id))return 'Sklápač je rezervovaný na inej ceste.';
  const ready=forecast||projectVehicleReady(v,d),home=homeService(v);
  if(!ready)return calendarGuard(calVehicleKeys(v.id,d?.id),Infinity);
  const o={from:ph.from,to:p.city,km:km(ph.from,p.city),eq:ph.eq,w:ph.w,pay:0,dh:96};
  const e=estimate({...v,city:ready.from},d,o);
  const end=ready.ready+Math.ceil(e.time*1.25)+30;
  const keys=calVehicleKeys(v.id,d?.id),guard=calendarGuard(keys,end);
  if(guard){
    if(conflict)conflict.plan=calendarBlockingPlans(keys,end)[0];
    return guard;
  }
  if(home&&end+homeTravel(v,p.city,d,e.tot/speedOf(v)*60,home.serviceCity)>home.start){
    if(conflict)conflict.plan=home;
    return 'Dovoz ohrozuje návrat na servis v '+cn(home.serviceCity)+' ('+fmtT(home.start)+').';
  }
  return '';
}
function materialAfterService(v,d,p,ph){
  const conflict={};
  const reason=projectMaterialFit(v,d,p,ph,null,conflict);
  const plan=conflict.plan;
  return {reason,service:plan?.kind==='service'&&calPending(plan)?plan:null};
}
function queueProj(kind, p, ph, vid, did, afterService=false) {
  S.pend = S.pend || [];
  S.pend.push({ id: nid(), kind, pid: p.id, i: ph.i, vid, did, afterService, wait: null, t: S.t });
  if (kind === 'material') ph.queued = (ph.queued || 0) + 1;
  if(afterService)emit('info',V(vid).plate+': dovoz pre '+p.n+' je v poradí. Ak sa nestihne, počká na servis.');
  else emit('info', `${V(vid).plate}: po dokončení jazdy pôjde na stavbu ${p.n} (${cn(p.city)}).`);
  return '';
}
function cancelPend(id) { const q = (S.pend || []).find(x => x.id === id); if (!q) return ''; const p = P_(q.pid), ph = p && p.phases[q.i]; if (ph && q.kind === 'material') ph.queued = Math.max(0, (ph.queued || 0) - 1); S.pend = S.pend.filter(x => x !== q); if(q.kind==='haul')resetEmptyProjectPhase(p,ph); return ''; }
function tickPend() {
  for (const q of (S.pend || []).slice()) {
    const p = P_(q.pid), ph = p && p.phases[q.i], v = V(q.vid);
    if (!p || !ph || !v || !phaseAvailable(p, ph) || (q.kind === 'haul' && (ph.mode !== 'own' || !ph.res))) { cancelPend(q.id); continue; }
    if (v.status !== 'idle' || !v.city) continue;
    if(winterBound(v)){cancelPend(q.id);emit('info',v.plate+': Vyslanie na stavbu sa zrušilo pre zimnú pohotovosť.');continue;}
    if(q.kind==='haul'&&!haulTipper(v)){cancelPend(q.id);continue;}
    let d = P(q.did); if (!d || d.busy || driverFit(d, v)) { const alt = [v.drv && P(v.drv), ...S.staff].find(x => x && !x.busy && !driverFit(x, v)); if (!alt) continue; d = alt; q.did = d.id; }
    if(q.kind==='material'){
      const {reason:fit,service}=materialAfterService(v,d,p,ph);
      if(q.afterService&&service){
        q.wait=null;
        if(q.serviceId!==service.id){
          q.serviceId=service.id;
          emit('info',v.plate+': dovoz čaká na servis '+fmtT(service.start)+' – '+fmtT(service.end)+'.');
        }
        if(service.serviceCity&&v.city!==service.serviceCity){
          const error=relocate(v.id,d.id,service.serviceCity,true);
          if(error&&q.moveError!==error){q.moveError=error;emit('warn',v.plate+': presun na servis – '+error);}
        }
        continue;
      }
      if(fit){cancelPend(q.id);emit('warn',v.plate+': čakajúci dovoz zrušený – '+fit);continue;}
    }
    const maySearch=q.kind!=='material'||!projectMaterialFit(v,d,p,ph,{from:v.city,ready:S.t+120});
    if (km(v.city, p.city) > 150&&maySearch) {
      if (q.wait == null) q.wait = S.t;
      if (S.t - q.wait < 120) {
        const o = S.market.orders.filter(o => !o.projectId && !o.contractId && o.eq !== 'lowbed' && km(o.to, p.city) <= 50 && km(v.city, o.from) <= 120 && !orderFit(v, o) && !driverFit(d, v, o)&&(q.kind!=='material'||!projectMaterialFit(v,d,p,ph,{from:o.to,ready:calOrderEnd(v,d,o)}))).sort((a, b) => b.pay - a.pay)[0];
        if (o && !acceptOrder(o.id, v.id, d.id)) { q.wait = null; emit('info', `${v.plate}: cestou na stavbu ${p.n} berie ${o.title.toLowerCase()} ${cn(o.from)} → ${cn(o.to)} za ${o.pay} €.`); }
        continue;
      }
    }
    if (vehicleIssue(v)) continue;
    if(q.kind==='haul'){
      const conflict=projectHaulConflicts(p,ph,v,d)[0];
      if(conflict){cancelPend(q.id);emit('warn',v.plate+': čakajúci odvoz zrušený – '+conflict.text);continue;}
    }
    S.pend = S.pend.filter(x => x !== q);
    if (q.kind === 'haul') { haulGo(p, ph, v.id, d.id); emit('info', `${v.plate}: ide pracovať na stavbu ${p.n}.`); }
    else { ph.queued = Math.max(0, (ph.queued || 0) - 1); const r = materialRun(p.id, q.i, v.id, d.id); if (r) emit('warn', `${v.plate}: dovoz materiálu pre ${p.n} sa nepodarilo vypraviť (${r}).`); }
  }
}
function plantProjectVehicle(v,p,ph){return v?.plantId!=null&&plantWithVehicle(v,[projectSource(p,ph)?.id],()=>!vehicleIssue(v))===true;}
function plantProjectFit(v,p,ph,o){return plantWithVehicle(v,[projectSource(p,ph)?.id],()=>orderFit(v,o))??'Vozidlo patrí inému závodu alebo je na ceste.';}
function plantProjectDriver(p,v,project,ph){return plantWithVehicle(v,[projectSource(project,ph)?.id],()=>driverFit(p,v))??'Vodič patrí výrobnému závodu.';}
// Rovnaký výber pre sklápače aj plachtové súpravy. null = všetky vhodné.
function materialDispatchPlan(pid,i,selection=null){
  const p=P_(pid),ph=p?.phases[i];
  if(ph?.k!=='material'||!phaseAvailable(p,ph))return {rows:[],units:[],left:0};
  const left=Math.floor(subcontractLeft(ph)),used=new Set(),units=[];
  const wanted=selection===null?null:new Map(selection.map(u=>[u.vid,u]));
  const f=projectSource(p,ph);
  let stock=f?availableMaterial(f,ph.grade):Infinity;
  const price=f?(f.own?0:ph.w*sitePrice(f,ph.grade)):ph.localPurchase||0;
  let money=S.money;
  const o={eq:ph.eq,w:ph.w,from:ph.from,to:p.city,km:km(ph.from,p.city),pay:0,dh:96};
  const rows=S.vehicles.filter(v=>equipOf(v).eq.includes(ph.eq)&&(projectVehicleAvailable(v)||plantProjectVehicle(v,p,ph)))
    .map(v=>({v,queue:busyForQueue(v)})).sort((a,b)=>Number(a.queue)-Number(b.queue));
  for(const row of rows){
    const {v,queue}=row,request=wanted?.get(v.id);
    row.fit=queue?orderFit({...v,status:'idle',city:v.city||S.company.hq},o):plantProjectFit(v,p,ph,o);
    if(row.fit)continue;
    const selected=!wanted||!!request;
    let driver=P(v.drv);
    if(!queue){
      const valid=d=>d&&!used.has(d.id)&&!plantProjectDriver(d,v,p,ph);
      if(request?.did!=null)driver=P(request.did);
      else if(!valid(driver))driver=S.staff.find(valid);
      if(!valid(driver)){row.fit='Chýba voľný vodič s oprávnením.';continue;}
    }
    const check=materialAfterService(v,driver,p,ph);
    if(check.reason){
      if(!queue||!check.service){row.fit=check.reason;continue;}
      row.service=check.reason;
    }
    if(!queue&&stock+1e-7<ph.w){row.fit='Nedostatok voľného materiálu.';continue;}
    if(!queue&&price>0&&money+1e-7<price){row.fit='Nedostatok peňazí na materiál.';continue;}
    if(units.length>=left){row.fit='Všetky zostávajúce jazdy sú vybrané.';continue;}
    if(!selected)continue;
    row.selected=true;row.did=driver?.id??null;
    units.push({vid:v.id,did:row.did,queue});
    if(!queue){used.add(row.did);stock-=ph.w;money-=price;}
  }
  return {rows,units,left};
}
function dispatchMaterials(pid,i,selection){
  if(!Array.isArray(selection)||!selection.length)return {error:'Vyberte vozidlá.'};
  const {units}=materialDispatchPlan(pid,i,selection);
  const old=new Map(selection.map(u=>[u.vid,u]));
  if(units.length!==selection.length||units.some(u=>u.queue!==old.get(u.vid).queue))
    return {error:'Dostupnosť alebo počet jázd sa zmenili. Skontrolujte výber.'};
  const sent=[],errors=[];
  for(const u of units){
    const reason=materialRun(pid,i,u.vid,u.did,true);
    if(reason)errors.push(V(u.vid).plate+' – '+reason);
    else sent.push(u);
  }
  return {sent,error:errors.join(' ')};
}
function materialRun(pid,i,vid,did,afterService=false){
  const p=P_(pid),ph=p?.phases[i],v=V(vid);
  if (winterBound(v)) return v.plate + ': Vozidlo je v zimnej pohotovosti.';
  return plantWithVehicle(v,[ph&&projectSource(p,ph)?.id],()=>materialRunCore(pid,i,vid,did,afterService))??'Vozidlo patrí inému závodu alebo je na ceste.';
}
function materialRunCore(pid, i, vid, did, afterService=false) {
  const p = P_(pid), ph = p && p.phases[i];
  if (!ph || ph.k !== 'material' || !phaseAvailable(p, ph)) return 'Fázu teraz nemožno zadať.';
  if (subcontractLeft(ph) <= 0) return 'Všetky jazdy už sú zadané.';
  const cv=V(vid);if(!cv)return 'Vyberte vozidlo.';if(logisticsVehicle(cv)||logisticsDriver(P(did)))return 'Zdroj je vyhradený zmluvnej flotile.';
  const {reason,service}=materialAfterService(cv,P(did)||P(cv.drv),p,ph);
  if(reason&&!(afterService&&busyForQueue(cv)&&service))return reason;
  { const v = V(vid); if (v && busyForQueue(v)) { if (pendOf(vid)) return `${v.plate} už má naplánovanú stavbu.`; return queueProj('material', p, ph, vid, did, afterService); } }
  const f=projectSource(p,ph);
  if(f&&availableMaterial(f,ph.grade)<ph.w-1e-7)return 'Prevádzka momentálne nemá dosť voľného materiálu.';
  if(f&&!f.own&&S.money<ph.w*sitePrice(f,ph.grade))return 'Nedostatok prostriedkov na materiál.';
  const o = { id: nid(), cargo: 'project', title: (f?D.MATERIAL_PRODUCTS[ph.grade].n:D.MATERIALS[ph.mat][0]) + ' – ' + p.n, eq: ph.eq, w: ph.w, from: ph.from, to: p.city, km: Math.round(km(ph.from, p.city)), pay: 0, cls: ph.eq === 'tipper' ? 'tipper' : 'tractor', dh: 96, exp: S.t + 60, client: p.client, projectId: p.id, phase: i };
  if(f){o.materialSiteId=f.id;o.grade=ph.grade;o.materialPrice=sitePrice(f,ph.grade);}
  else if(ph.localPurchase){if(S.money<ph.localPurchase)return 'Nedostatok hotovosti na materiál.';o.localPurchase=ph.localPurchase;}
  S.market.orders.push(o);
  const r = acceptOrder(o.id, vid, did);
  if (r) { S.market.orders = S.market.orders.filter(x => x !== o); return r; }
  ph.transit++; ph.mode = ph.mode || 'own';
  return '';
}
function projectDelivered(o, job) {
  const p = P_(o.projectId); if (!p) return;
  const ph = p.phases[o.phase];
  ph.transit = Math.max(0, ph.transit - 1);
  p.cost += job.cost || 0;ecoMerge(ecoData(p),ecoData(job),true);job.ecoMerged=true;
  if (p.status !== 'active') return;
  ph.done = Math.min(ph.qty, ph.done + 1);
  if(job.networkLinkId&&!job.networkDelivered){job.networkDelivered=true;industrialRecord(job.networkLinkId,o.w,ecoTotal(ecoData(job)));}
  emit('info', `${p.n}: dovezený materiál (${ph.done}/${ph.qty}).`);
  if (ph.done >= ph.qty) phaseDone(p, ph);
}
function releasePhase(p, ph) {
  if(ph.crewId)releaseConstruction(p,ph);
  for (const q of (S.pend || []).filter(q => q.pid === p.id && q.i === ph.i)) cancelPend(q.id);
  if (!ph.res) return;
  const machines = projectMachines(ph);
  // Rozbehnutý presun už dojazdí, ale nesmie znovu obsadiť uvoľneného vodiča/strojníka.
  for (const job of S.jobs) {
    if (job.keepDriver === 'proj:' + p.id && (machines.some(x => x.mid === job.mid) || (ph.res.tippers || []).includes(job.vid))) job.keepDriver = null;
  }
  for (const unit of machines) {
    const m = MA(unit.mid), op = P(unit.op);
    if (m && m.proj === p.id) { m.siteId = null; m.proj = null; if (m.status === 'site') m.status = 'idle'; }
    if (op && op.busy === 'proj:' + p.id) op.busy = null;
  }
  if (ph.res.tippers) {
    ph.res.tippers.forEach(id => { const v = V(id); if (v && v.proj === p.id) { v.siteId = null; v.proj = null; if (v.status === 'site') v.status = 'idle'; } });
    ph.res.drivers.forEach(id => { const d = P(id); if (d && d.busy === 'proj:' + p.id) d.busy = null; });
  }
  ph.res = null;
}
// Verejné zákazky: herné zmluvné podmienky, nie simulácia zákonných limitov.
function publicContract(p){
  if(!p.publicContract)p.publicContract={original:p.price,baseline:p.billed||0,amendments:[]};
  return p.publicContract;
}
const moneyRound=n=>Math.round((n+Number.EPSILON)*100)/100;
function publicProjectFinance(p){
  const c=p.publicContract||{original:p.price,baseline:p.billed||0,amendments:[]};
  const invoices=(S.recv||[]).filter(i=>i.projectId===p.id);
  const completed=p.phases.reduce((v,ph)=>v+ph.subPrice*Math.min(1,Math.max(0,projectPhaseProgress(ph)/Math.max(.001,ph.qty))),0);
  const local=Math.min(1,completed/Math.max(.001,p.phases.reduce((n,ph)=>n+ph.subPrice,0)));
  const progress=p.corridor?(p.corridor.index+local)/p.corridor.stages.length:local;
  const limit=moneyRound(p.price*.85*progress+Math.min(c.baseline,c.original*.1));
  const cash=moneyRound(c.baseline+invoices.filter(i=>['paid','factored'].includes(i.status)).reduce((n,i)=>n+i.amt,0)-(c.refund||0));
  return {original:c.original,cash,progress,available:p.status==='active'?Math.max(0,moneyRound(Math.min(p.price*.95,limit)-(p.billed||0))):0,open:moneyRound(invoices.filter(i=>i.status==='open').reduce((n,i)=>n+i.amt,0)),fees:invoices.reduce((n,i)=>n+(i.fee||0)+(i.collectionFee||0),0),invoices,amendments:c.amendments,road:p.roadPlan};
}
function billPublicProject(id,amount,final=false){
  const p=P_(id);
  if(!p||p.src!=='state'||(!final&&p.status!=='active')||(final&&p.status!=='done'))return 'Zákazka nie je vhodná na fakturáciu.';
  publicContract(p);
  amount=moneyRound(Number(amount));const max=final?Math.max(0,moneyRound(p.price-(p.publicContract.penalty||0)-p.billed)):publicProjectFinance(p).available;
  if(!Number.isFinite(amount)||amount<=0||amount>max+.001)return 'Suma musí byť kladná a neprekročiť hodnotu vykonaných nefakturovaných prác.';
  const i=invoiceIssue({client:p.client,payer:'A',terms:30,projectId:p.id,projectKind:final?'final':'progress'},amount,(final?'Záverečné vyúčtovanie':'Čiastková faktúra')+' – '+(p.no||p.n));
  p.billed=moneyRound((p.billed||0)+amount);perfAdd('k','projekty',0,amount);
  emit('ok',i.no+' · '+p.n+' · '+amount.toLocaleString('sk-SK')+' € · splatnosť '+fmtDate(i.due));
  return '';
}
function publicAmendmentQuote(p,kind,days){
  const c=p?.publicContract||{original:p?.price||0,amendments:[]};
  const accepted=c.amendments.filter(a=>a.status==='approved'),pending=c.amendments.some(a=>a.status==='pending');
  const used=accepted.reduce((n,a)=>n+a.amount,0),usedDays=accepted.reduce((n,a)=>n+a.days,0);
  const unit=Math.max(500,p?.phases.find(x=>x.k==='build')?.unitSub||2000),cost=kind==='extra'?unit*days:0;
  const amount=moneyRound(cost*1.18),max=Math.max(0,c.original*.20-used);
  const error=!p||p.src!=='state'||p.status!=='active'?'Zákazka nie je aktívna.':pending?'Čaká sa na schválenie predchádzajúceho dodatku.':!['extra','delay'].includes(kind)||!Number.isInteger(days)||days<1||days>30-usedDays?'Neplatný počet dní; herný limit je 30 dní spolu.':amount>max?'Herný rozpočtový limit dodatkov je 20 % pôvodnej ceny.':'';
  return {amount,cost,unit,remaining:max,days,error};
}
function requestPublicAmendment(id,kind,days,reason){
  const p=P_(id),q=publicAmendmentQuote(p,kind,days);
  if(q.error)return q.error;
  reason=String(reason||'').trim();if(reason.length<8||reason.length>300)return 'Uveďte vecný dôvod (8 až 300 znakov).';
  publicContract(p).amendments.push({id:nid(),kind,days,reason,amount:q.amount,cost:q.cost,unit:q.unit,status:'pending',requested:S.t,decision:S.t+1440});return '';
}
function tickPublicAmendments(p){
  if(!p.publicContract)return;
  for(const a of p.publicContract.amendments){
    if(a.status!=='pending'||S.t<a.decision)continue;
    if(p.status!=='active'){a.status='expired';continue;}
    a.status='approved';a.approved=S.t;p.price=moneyRound(p.price+a.amount);if(p.deadline!=null)p.deadline+=a.days*1440;
    if(a.kind==='extra'){
      p.phases.push({i:p.phases.length,k:'build',qty:a.days,done:0,transit:0,mode:null,subDays:a.days,unitSub:a.unit,subPrice:a.cost,n:'Naviac práce – dodatok č. '+(p.publicContract.amendments.indexOf(a)+1)});
      p.est+=a.cost;
    }
    emit('ok','Schválený dodatok – '+p.n+' · +'+a.days+' dní · '+a.amount.toLocaleString('sk-SK')+' €.');
  }
}
function planInfrastructure(p){
  if(p.corridor)return motorwayRoad(p);
  if(p.eastId&&p.type==='dialnica')return eastRoad(p);
  if(!['cesta3','most','novyMost','obchvat','dialnica','tunel','krizovatka','obecneCesty'].includes(p.type))return null;
  const c=CITY[p.city],node=G.cityNode[p.city];if(!c||node==null)return null;
  const a=G.graph.n[node],fresh=['novyMost','obchvat','dialnica','tunel'].includes(p.type);
  if(fresh){
    // Konce nového úseku sú skutočné uzly Herného grafu. Krátke mosty/tunely
    // sa nevytvárajú ako spojenie vzdialených miest; koridor je modelový.
    const max={novyMost:4,tunel:9,obchvat:17,dialnica:40}[p.type],min={novyMost:.3,tunel:1,obchvat:2,dialnica:5}[p.type];
    const radius=p.type==='dialnica'?35:18;
    const nodes=G.graph.n.map((pos,i)=>({i,pos,d:hv(a,pos)})).filter(x=>x.d<=radius).sort((x,y)=>x.d-y.d).slice(0,35);
    const used=new Set(infrastructureList().filter(x=>x.newEdge).map(x=>[x.newEdge[0],x.newEdge[1]].sort((a,b)=>a-b).join(':')));
    syncRoadNetwork();let best=null;
    for(let i=0;i<nodes.length;i++){
      const u=nodes[i],tree=spt(u.i);
      for(const v of nodes.slice(i+1)){
        const key=[u.i,v.i].sort((a,b)=>a-b).join(':');if(used.has(key))continue;
        const direct=hv(u.pos,v.pos);if(direct<min||direct>max)continue;
        const old=tree.dist[v.i];if(!Number.isFinite(old)||old<direct*1.10||old>direct*4+10)continue;
        const score=(old-direct)/(1+(u.d+v.d)/15);
        if(!best||score>best.score)best={u,v,old,score};
      }
    }
    if(best){
      const {u,v,old}=best,pts=[u.pos,v.pos],len=hv(u.pos,v.pos),to=SK_CITIES.find(x=>G.cityNode[x[0]]===v.i&&x[0]!==p.city)?.[0]||null;
      return {kind:p.type,from:p.city,to,pts,len,previous:old,boost:p.type==='dialnica'||p.type==='tunel'?1.18:1.10,newEdge:[u.i,v.i,len,p.type==='dialnica'?2:1,'H-'+p.id,pts,'SK']};
    }
  }
  // Rekonštrukcia existujúceho modelového úseku, nie vymyslené skrátenie kilometrov.
  const used=new Set(infrastructureList().map(x=>x.edge));
  const candidates=G.graph.e.map((e,i)=>({e,i,d:Math.min(hv(a,e[5][0]),hv(a,e[5].at(-1)))})).filter(x=>x.e[6]==='SK'&&x.e[2]>=.3&&x.e[2]<=30&&!used.has(x.i)).sort((x,y)=>x.d-y.d);
  const q=candidates.find(x=>!fresh||!infrastructureList().some(r=>r.newEdge&&[r.newEdge[0],r.newEdge[1]].sort().join(':')===[x.e[0],x.e[1]].sort().join(':')));if(!q)return null;
  if(fresh){
    // Ak je graf riedky, nový most/tunel je súčasťou existujúceho
    // modelového koridoru. Otvorí paralelnú rýchlejšiu hranu, nie fiktívny 20 km most.
    const e=q.e,cap={novyMost:.9,tunel:3,obchvat:8,dialnica:20}[p.type],len=Math.min(cap,e[2]);
    const pts=e[5],cum=[0];for(let i=1;i<pts.length;i++)cum.push(cum[i-1]+hv(pts[i-1],pts[i]));
    const total=cum.at(-1),loc={pts,cum,len:total},half=total*len/e[2]/2,start=total/2-half,end=total/2+half;
    const segment=[along(loc,start),...pts.filter((x,i)=>cum[i]>start&&cum[i]<end),along(loc,end)];
    const boost=1/(1-(len/e[2])*.18);
    return {kind:p.type,from:p.city,to:null,pts:segment,len,previous:len,boost,newEdge:[e[0],e[1],e[2],p.type==='dialnica'?2:e[3],'H-'+p.id,pts,'SK']};
  }
  return {kind:p.type,from:p.city,to:null,pts:q.e[5],len:q.e[2],edge:q.i,boost:p.type==='cesta3'?1.08:1.13,previous:q.e[2]};
}
function openInfrastructure(p,silent=false){
  if(p.corridor)return openMotorwayStage(p);
  if((S.infrastructure||[]).some(x=>x.pid===p.id))return;
  let plan=p.roadPlan||planInfrastructure(p);
  const duplicate=q=>infrastructureList().some(r=>q.edge!=null?r.edge===q.edge:q.newEdge&&r.newEdge&&[r.newEdge[0],r.newEdge[1]].sort().join(':')===[q.newEdge[0],q.newEdge[1]].sort().join(':'));
  if(plan&&duplicate(plan))plan=planInfrastructure(p);if(!plan)return;
  p.roadPlan=plan;S.infrastructure=S.infrastructure||[];
  S.infrastructure.push({...plan,pid:p.id,name:p.n+' – '+cn(p.city),opened:p.done??S.t});
  if(!silent)emit('ok','Cestná sieť: '+p.n+' · úsek sprístupnený pre jazdy.');
}
function phaseDone(p, ph) {
  ph.done = ph.qty;
  if(loadingAfterDig(p,ph)&&ph.mode==='own'&&ph.res){
    delete ph.res.loadingMid;
    emit('info',p.n+' · Rýpadlá zostávajú na nakládku zeminy.');
  }else releasePhase(p,ph);
  if(ph.k==='haul'&&p.earthwork){
    const dig=p.phases.find(q=>q.k==='dig');
    if(dig?.res&&projectPhaseFinished(dig))releasePhase(p,dig);
  }
  invalidateCalendarProject(p.id,ph.i,'Fáza už bola dokončená.');
  emit('ok', `${p.n} (${cn(p.city)}): fáza „${ph.n}“ dokončená.`);
  if (p.status==='active'&&p.phases.includes(ph)&&p.phases.every(projectPhaseFinished)){
    if(p.corridor&&advanceMotorway(p))return;
    finishProject(p);
  }
}
function lateDays(p) { return p.deadline ? Math.max(0, Math.ceil((S.t - p.deadline) / 1440)) : 0; }
function finishProject(p) {
  p.status = 'done'; p.done = S.t;marketProject(p.city);
  const ld = lateDays(p);
  if (p.src === 'client' || p.src === 'state') {
    const penRate = Math.min(p.src === 'client' ? 0.2 : 0.15, ld * (p.src === 'client' ? 0.01 : 0.002));
    const pen = round(p.price * penRate, 1);
    const rest = round(p.price - p.billed - pen, 1);
    if(p.src==='state'){
      const c=publicContract(p);c.penalty=pen;for(const a of c.amendments)if(a.status==='pending')a.status='expired';
      const balance=moneyRound(p.price-p.billed-pen);
      if(balance>0)billPublicProject(p.id,balance,true);
      else if(balance<0){post('trzby-projekty','Vyúčtovanie pokuty – '+p.n,balance);p.billed=moneyRound(p.billed+balance);c.refund=-balance;}
      openInfrastructure(p);
      if(p.investment)investmentOpen(p.investment,p.id);
      if(p.airport)emit('ok','Letisko '+cn(p.city)+' je otvorené pre osobné aj nákladné lety.');
      if(p.eastId){eastRefresh();eastFreight();emit("ok","Východ · "+p.n+" – odovzdané. Skontrolujte nadväzujúce súťaže.");}
    }else{perfAdd('k','projekty',0,rest);post('trzby-projekty','Doplatok – '+p.n,rest);p.billed+=rest;}
    settleProjectSubs(p);voSettle(p);
    if(projectEconomy(p).cost>p.billed)emit('warn','Stratový projekt: '+p.n+' – náklady po priradení prevádzky prekročili výnos.');
    S.rep = Math.max(0, Math.min(100, S.rep + (ld ? -3 : p.src === 'state' ? 4 : 2)));
    emit(ld ? 'warn' : 'ok', `Projekt ${p.n} (${cn(p.city)}) odovzdaný${ld ? ` s omeškaním ${ld} dní` : ' načas'}. Spolu fakturované ${Math.round(p.billed).toLocaleString('sk-SK')} €, náklady ${Math.round(p.cost).toLocaleString('sk-SK')} €.`);
    return;
  }
  settleProjectSubs(p);
  const T0 = D.PROJECTS[p.type];
  // Trhová hodnota vlastnej nehnuteľnosti neznižuje úsporu dosiahnutú vlastnou čatou.
  const valuation=p.phases.some(ph=>ph.ownBuilt>0)?p.est+(p.land||0):p.cost;
  if (T0.sale) {
    const sale = round(valuation * (T0.sale[0] + rnd() * (T0.sale[1] - T0.sale[0])) * Math.pow(cityFactor(p.city), 0.25), 1000);
    post('predaj', `Predaj – ${p.n}, ${cn(p.city)}`, sale); p.billed = sale;
    emit('ok', `${p.n} v meste ${cn(p.city)} je predaný za ${sale.toLocaleString('sk-SK')} €. Náklady boli ${Math.round(p.cost).toLocaleString('sk-SK')} €.`);
  } else if (T0.rent) {
    S.rentals = S.rentals || []; const monthly = round(valuation * T0.rent, 10);
    S.rentals.push({ pid: p.id, n: `${p.n}, ${cn(p.city)}`, monthly });
    S.buildings = S.buildings || []; S.buildings.push({ pid: p.id, n: p.n, city: p.city, value: round(valuation * 1.15, 1000) });
    emit('ok', `${p.n} v meste ${cn(p.city)} je hotová a prenajatá za ${monthly.toLocaleString('sk-SK')} € mesačne.`);
  } else if (T0.perk === 'dielna') {
    S.company.perks = S.company.perks || {}; S.company.perks.dielna = true;
    S.buildings = S.buildings || []; S.buildings.push({ pid: p.id, n: p.n, city: p.city, value: round(p.cost, 1000) });
    emit('ok', `Vlastná dielňa v meste ${cn(p.city)} je otvorená: servis o 25 % a pneuservis o 15 % lacnejší.`);
  } else if (T0.perk === 'depo') {
    S.company.depots = S.company.depots || []; S.company.depots.push(p.city);
    S.buildings = S.buildings || []; S.buildings.push({ pid: p.id, n: p.n, city: p.city, value: round(p.cost, 1000) });
    emit('ok', `Pobočka v meste ${cn(p.city)} je otvorená: lacnejšie tankovanie a parkovanie vozidiel.`);
  }
}
function failProject(p) {
  p.status = 'failed'; p.done = S.t;
  for(const a of p.publicContract?.amendments||[])if(a.status==='pending')a.status='expired';
  invalidateCalendarProject(p.id,null,'Projekt bol zrušený.');
  settleProjectSubs(p, true);
  p.phases.forEach(ph => releasePhase(p, ph));
  if (p.src !== 'own') {
    const pen = round(p.price * 0.2, 10);
    post('pokuty', `Odstúpenie od zmluvy – ${p.n} (${cn(p.city)})`, -pen);ecoData(p).other+=pen;voSettle(p);
    S.rep = Math.max(0, S.rep - 15);
    emit('bad', `Objednávateľ odstúpil od projektu ${p.n} pre veľké omeškanie. Pokuta ${pen.toLocaleString('sk-SK')} €.`);
  }
}
function cancelProject(id) { const p = P_(id); if (!p || p.status !== 'active') return 'Projekt nie je aktívny.'; if (p.src === 'own') { p.status = 'failed'; p.done = S.t; invalidateCalendarProject(p.id,null,'Projekt bol zrušený.'); settleProjectSubs(p, true); p.phases.forEach(ph => releasePhase(p, ph)); emit('warn', `Vlastná stavba ${p.n} zastavená. Pozemok a vynaložené náklady sa nevracajú.`); return ''; } failProject(p); return ''; }
// Prémiové náklady nadčasov/víkendu – herná ekonomika, nie mzdové sadzby podľa zákona.
function projectPremium(p, person, minute = 1) {
  if (!p.earthwork || !person || minute <= 0) return;
  const t = minOfDay(S.t), extra = (t < 420 || t >= 960 ? .25 : 0) + (!isWorkday(S.t) ? .50 : 0);
  if (extra) { const c = (person.sal || 0) / 30 / 480 * extra * minute; cost('mzdy',c); p.cost += c; }
}
function tickVolumeSub(p, ph, work) {
  const c = ph.subContract;
  if (!ph.subQty || !c || !c.volumeTotal || !work) return;
  const f=ph.k==='haul'?haulDestination(p):null;
  if(f&&!facilityOpen(f)){if(S.t%30===0)ph.subEnd=projectWorkEnd(p,c.workLeft);return;}
  const cap = ph.k === 'haul' ? Math.min(earthworkStock(p).stock,f?freeSoil(f)/soilDensity:Infinity) : Infinity;
  const amount = Math.min(ph.subQty, c.volumeRate, cap, ph.qty-ph.done);
  if (amount > EARTH_EPS) {
    ph.done = Math.min(ph.qty,ph.done+amount); ph.subQty = Math.max(0,ph.subQty-amount);
    c.workLeft = ph.subQty / c.volumeRate;if(f)receiveSoil(p,ph,f,amount,false);
  }
  // Čakajúca subdodávka nesmie vytvoriť zeminu. Termín sa posunie o prestoj.
  if (S.t % 30 === 0 || amount <= EARTH_EPS && S.t >= ph.subEnd) ph.subEnd = projectWorkEnd(p,c.workLeft);
  if (ph.subQty <= EARTH_EPS || ph.qty-ph.done <= EARTH_EPS) { ph.subQty = Math.max(0,ph.qty-ph.done); finishSubcontract(p,ph); }
}
function tickVolumeDig(p, ph, work) {
  if (!work || !ph.res || ph.mode !== 'own' || ph.done >= ph.qty-EARTH_EPS) return;
  const loadingMid=siteLoadingUnit(p)?.mid;
  for (const u of projectMachines(ph)) {
    const m = MA(u.mid), op = P(u.op);
    if(projectReleasePending(ph,u.mid)||loadingMid===u.mid)continue;
    if (!m || m.status !== 'site' || m.city !== p.city || !op || op.absent || op.busy !== 'proj:'+p.id) continue;
    if(fieldRepair(m,p))continue;
    const rate = machineOutput(m)*siteProductivity(p), amount = Math.min(rate/60, ph.qty-ph.done);
    if (amount <= EARTH_EPS) break;
    const h = amount/rate;
    ph.done += amount; m.mth += h; op.wd=(op.wd||0)+h*60;
    const c=machineFuel(m)*h*S.diesel; cost('palivo',c);p.cost+=c;ecoUse(ecoData(p),m,op,h*60,h);projectPremium(p,op,h*60);
  }
  if (ph.qty-ph.done <= EARTH_EPS) phaseDone(p,ph);
}
function tickVolumeHaul(p, ph, work) {
  if (!ph.res || ph.mode !== 'own') return;
  const rs=ph.res, cycles=rs.cycles=rs.cycles||{}, stats=ph.haulStats=ph.haulStats||{trips:0,km:0,waiting:0,litres:0};
  const day=Math.floor((S.t + 360)/1440),dest=haulDestination(p);
  // Pri výkope je prvé miesto spoločné. Po výkope má každý pripravený stroj vlastné miesto.
  const crew=loadingCrew(p,work),lu=siteLoadingUnit(p);
  if(work&&lu&&MA(lu.mid)?.status==='site')fieldRepair(MA(lu.mid),p);
  const loaders=crew||[null,...(siteLoadingReady(p,lu)?[lu]:[])];
  const occupied=new Set();
  // Po výpadku stroja prerozdeľ rozpracované nakládky bez zmeny rezervovaného objemu.
  for(const c of Object.values(cycles))if(c.stage==='loading'){
    c.bay=occupied.size<loaders.length?occupied.size+1:0;
    if(c.bay)occupied.add(c.bay);
  }
  const order=rs.tippers.map((_,i)=>i).sort((a,b)=>Number(rs.tippers[b]===rs.priority)-Number(rs.tippers[a]===rs.priority));
  for(const i of order){
    const v=V(rs.tippers[i]),d=P(rs.drivers[i]);
    if(!v || v.status!=='site' || v.city!==p.city)continue;
    const c=cycles[v.id] ||= {stage:'waiting',load:0,trips:0,remaining:0,day,driven:Math.ceil(d?.day || 0),continuous:Math.ceil(d?.cont || 0),rest:0};
    if(c.day!==day){c.day=day;c.driven=0;c.continuous=0;c.rest=0;}
    // 45-min odpočinok po súvislej jazde sa započítava aj mimo zmeny.
    if(c.rest>0){c.rest--;if(!c.rest)c.continuous=0;continue;}
    if(!work || !d || d.absent || d.busy!=='proj:'+p.id||fieldRepair(v,p))continue;
    ecoUse(ecoData(p),v,d,1,0);
    if(c.stage==='waiting'){
      if(projectReleasePending(ph,v.id)||rs.held?.includes(v.id))continue;
      const st=earthworkStock(p),capacity=tipperCapacity(v),remaining=Math.max(0,ph.qty-ph.done-st.onTruck);
      const load=Math.min(capacity,remaining,st.stock,dest?freeSoil(dest)/soilDensity:Infinity);
      if(occupied.size>=loaders.length || load<=EARTH_EPS || load<capacity-EARTH_EPS && !st.digDone && load<remaining-EARTH_EPS){if(remaining>EARTH_EPS)stats.waiting++;continue;}
      // Na konci zmeny sa cyklus obnoví nasledujúci pracovný deň.
      const handling=soilHandling(v,load);c.loadMinutes=handling.loading;c.unloadMinutes=handling.unloading;
      c.stage='loading';c.load=load;c.remaining=c.loadMinutes;c.routeKm=p.earthwork.distance;c.bay=occupied.size+1;occupied.add(c.bay);
    }
    if(c.stage==='loading'||c.stage==='unloading'){
      if(c.stage==='loading'){
        if(!c.bay){stats.waiting++;continue;}
        const unit=loaders[c.bay-1];
        if(unit){
          const lm=MA(unit.mid),lop=P(unit.op);
          lm.mth+=1/60;lop.wd=(lop.wd||0)+1;
          const fuel=machineFuel(lm)*S.diesel/60;cost('palivo',fuel);p.cost+=fuel;ecoUse(ecoData(p),lm,lop,1,1/60);projectPremium(p,lop);
        }
      }
      d.wd=(d.wd||0)+1;projectPremium(p,d);
      if(c.stage==='unloading'&&dest){
        if(!facilityGate(dest,'haul:'+p.id+':'+v.id,(c.unloadMinutes||EARTH_UNLOAD)+4)){stats.siteWaiting=(stats.siteWaiting||0)+1;continue;}
        c.remaining=0;
      }else if(--c.remaining>0)continue;
      if(c.stage==='loading'){c.stage='out';c.remaining=c.routeKm;}
      else {if(dest)receiveSoil(p,ph,dest,c.load,true);ph.done=Math.min(ph.qty,ph.done+c.load);c.load=0;c.trips++;stats.trips++;c.stage='return';c.remaining=c.routeKm;}
      continue;
    }
    if(c.stage==='out'||c.stage==='return'){
      // Jednoduché herné pravidlá odpočinku rovnakého typu ako bežné jazdy.
      if(c.driven>=540)continue;
      if(c.continuous>=270){c.rest=45;continue;}
      const k=Math.min(EARTH_SPEED/60,c.remaining);
      const litres=k*fuelPerKm(v,c.stage==='out')*(c.stage==='out'?1:.86);
      const fuel=litres*S.diesel;cost('palivo',fuel);p.cost+=fuel;stats.litres+=litres;stats.km+=k;const q=ecoData(p);q.wear+=ecoWear(v,k);q[c.stage==='out'?'loaded':'empty']+=k;
      if(v.trl){const t=T(v.trl);t.odo+=k;advanceTyres(t,k,true);q.wear+=ecoWear(t,k);}
      v.odo+=k;advanceTyres(v,k,true);S.stats.km+=k;d.vkm=d.vkm||{};d.vkm[v.id]=(d.vkm[v.id]||0)+k;
      d.wd=(d.wd||0)+1;c.driven++;c.continuous++;d.day=c.driven;d.cont=c.continuous;
      projectPremium(p,d);
      c.remaining-=k;
      if(c.remaining<=EARTH_EPS){
        if(c.stage==='out'){c.stage='unloading';c.remaining=c.unloadMinutes||EARTH_UNLOAD;}
        else{c.stage='waiting';c.remaining=0;}
      }
    }
  }
  tickProjectReleases(p,ph);
  if(projectPhaseFinished(ph))phaseDone(p,ph);
}
// Jedna cestárska zostava na pobočku. Závody zostávajú samostatnými prevádzkami.
const ROAD_KIT=['cat-320','cat-140','wirtgen-w120','vogele-1800','bomag-bw213','hamm-hd90','bucher-citycat'];
const roadEligible=p=>!!p&&!p.airport&&Array.isArray(p.phases)&&p.phases.some(ph=>ph.mat==='asphalt')&&p.phases.some(ph=>ph.k==='build');
function roadBoard(){
  const tenders=voOpen().filter(p=>roadEligible(p)&&p.bidUntil>S.t&&!p.settled).sort((a,b)=>a.bidUntil-b.bidUntil);
  return {
    active:S.projects.filter(p=>p.status==='active'&&roadEligible(p)),
    direct:S.market.projects.filter(p=>roadEligible(p)&&p.exp>S.t&&(!p.small||p.small.won)).sort((a,b)=>a.exp-b.exp),
    open:tenders.filter(p=>!p.myBid),sent:tenders.filter(p=>p.myBid)
  };
}
function findRoadClient(){
  if(S.market.projects.some(p=>p.accessRoad&&p.exp>S.t))return 'Najprv vybavte otvorenú ponuku na prístupovú cestu.';
  if(S.market.nextRoadSearch>S.t)return 'Ďalší dopyt od '+fmtT(S.market.nextRoadSearch);
  const city=pick(industryCampuses().filter(c=>!isForeign(c)))||wCity();
  const p=buildProject('cesta3',city);
  Object.assign(p,{accessRoad:true,src:'client',n:'Prístupová cesta do priemyselného areálu',client:clientName(city),
    price:round(p.est*(1.18+rnd()*.17)*repMult(),100),days:45,exp:S.t+2880});
  S.market.projects.push(p);
  S.market.nextRoadSearch=S.t+1440;
  return '';
}
function divisionQuote(city,count=4,plants=false){
  if(!industryCampuses().includes(city)||!Number.isInteger(count)||count<1||count>20)return {error:'Vyberte areál a 1 až 20 sklápačov.'};
  if(S.roadBases?.[city])return {error:'V areáli už máte cestársku divíziu.'};
  const items=[...ROAD_KIT,...Array(count).fill('man-tgs-41')];
  const jobs=['stavbyveduci','stavmajster',...Array(CONSTRUCTION_KITS.heavy.workers).fill('stavprac')];
  const existing=materialsState().owned.filter(f=>f.city===city);
  const build=plants?['quarry','asphalt'].filter(k=>!existing.some(f=>f.type===k)):[];
  if(build.length&&(isForeign(city)||!isBase(city)))return {error:'Výrobné závody vyžadujú slovenskú pobočku.'};
  const plantUnits=[];
  for(const type of build)for(const role of PLANT_TYPES[type].filter(k=>PLANT_ROLES[k].required)){
    const modelId=type==='quarry'?(role==='dig'?'cat-330':'volvo-l120h'):PLANT_PACKAGE[role][0];
    const m=D.MI[modelId],n=Math.ceil(D.FACILITY_TYPES[type].rate/plantModelCapacity(m));
    for(let i=0;i<n;i++)plantUnits.push({type,role,modelId});
  }
  if(build.includes('asphalt'))jobs.push('vyrobar');
  const tech=items.concat(plantUnits.map(x=>x.modelId)).reduce((sum,k)=>sum+D.MI[k].price,0),kit=CONSTRUCTION_KITS.heavy.price;
  const facilities=build.reduce((n,k)=>n+D.FACILITY_TYPES[k].price,0),fee=(items.length+jobs.length+plantUnits.length)*2*adFee();
  const salary=jobs.reduce((n,k)=>n+OFFICE[k].sal,0)+(ROAD_KIT.length+plantUnits.length)*1600+count*1750;
  return {items,jobs,build,plantUnits,tech,facilities,fee,kit,salary,total:tech+facilities+kit+fee,token:[city,count,build.join(','),tech,kit,fee,facilities].join('|')};
}
function buyRoadBase(city,count,plants,token){
  const q=divisionQuote(city,count,plants);
  if(q.error)return q.error;
  if(q.token!==token)return 'Cena sa zmenila, obnovte kalkuláciu.';
  if(S.money<q.total)return 'Na zriadenie divízie nemáte dostatok peňazí.';
  const members=q.jobs.map(job=>{const p=genOffice(job);p.sal=OFFICE[job].sal;S.staff.push(p);return p.id;});
  const err=saveConstructionCrew('Cestári · '+cn(city),'heavy',members.filter(id=>P(id).job!=='vyrobar'),null,{speciality:'roads'});
  if(err){S.staff=S.staff.filter(p=>!members.includes(p.id));return err;}
  const plan={crew:constructionCrews().at(-1).id,machines:[],trucks:[],sources:{}};
  for(const key of q.items){
    const a=addAsset(D.MI[key],null,city),machine=a.cat==='machine';
    const p=machine?genPerson('operator',['B','STROJ']):genPerson('driver',['B','C1','C','CE']);
    p.sal=machine?1600:1750;S.staff.push(p);
    if(machine){a.op=p.id;plan.machines.push(a.id);}
    else{a.drv=p.id;plan.trucks.push(a.id);}
  }
  post('nakup','Cestárska technika · '+cn(city),-q.tech);
  post('ostatne','Nábor cestárskej divízie · '+cn(city),-q.fee);
  for(const k of q.build){
    buyMaterialFacility(k,city);
    const f=materialsState().owned.find(x=>x.city===city&&x.type===k);
    for(const u of q.plantUnits.filter(x=>x.type===k)){
      const a=addAsset(D.MI[u.modelId],null,city),op=genPerson('operator',['B','STROJ']);
      op.sal=1600;S.staff.push(op);bindPlantUnit(f,plantFleet(f),u.role,a,op);
    }
    if(k==='asphalt'){
      industryAssign(f.id,members.find(id=>P(id).job==='vyrobar'));
      f.producing=true;
    }
  }
  for(const f of materialsState().owned.filter(f=>f.city===city)){
    if(f.type==='quarry')plan.sources.gravel=f.id+'|stone32';
    if(f.type==='asphalt')plan.sources.asphalt=f.id+'|asphalt';
  }
  (S.roadBases??={})[city]=plan;return '';
}
function pavingOwner(id,except){
  return (S.projects||[]).find(p=>p.status==='active'&&p.id!==except&&p.paving&&
    (p.paving.crew===id||p.paving.machines.includes(id)||p.paving.trucks.includes(id)));
}
function roadChoices(p){
  const ph=p.phases.find(x=>x.k==='dig'),build=p.phases.find(x=>x.k==='build');
  const stages=constructionStages(p,build);
  const machines=S.machines.filter(m=>!m.plantId&&(ph&&machineFit(m,ph.need)||stages.some(s=>constructionMachineFit(m,s))));
  const sources={};
  for(const x of p.phases)if(x.k==='material'&&['gravel','asphalt'].includes(x.mat)){
    sources[x.mat]=sourceOptions(p,x).filter(o=>!isForeign(materialSite(o.id).city));
  }
  return {machines,trucks:S.vehicles.filter(v=>haulTipper(v)&&!v.plantId&&!winterBound(v)&&!contractBound(v)&&!serviceFleet(v)),
    crews:constructionCrews().filter(c=>CONSTRUCTION_KITS[c.kit].level>=constructionNeed(p,build).level),sources};
}
function roadCheck(p,r){
  if(!roadEligible(p)||!r||!Array.isArray(r.machines)||!Array.isArray(r.trucks))return 'Neplatný cestný projekt.';
  const q=roadChoices(p);
  for(const [ids,pool] of [[[r.crew],q.crews],[r.trucks,q.trucks],[r.machines,q.machines]]){
    if(new Set(ids).size!==ids.length||ids.some(id=>!pool.some(x=>x.id===id)))return 'Neplatná alebo nedostupná technika či čata. Skontrolujte výber.';
    for(const id of ids){const owner=pavingOwner(id,p.id);if(owner)return 'Zostava už pracuje na projekte '+owner.n+'.';}
  }
  const c=constructionCrew(r.crew);
  if(c.assignment&&c.assignment.pid!==p.id)return 'Čata už pracuje inde.';
  if(!r.trucks.length)return 'Vyberte aspoň jeden sklápač.';
  if(r.trucks.some(id=>!P(V(id)?.drv)))return 'Priraďte vodiča každému vybranému sklápaču.';
  if([...r.trucks,...r.machines].some(id=>{
    const a=constructionAsset(id);return (a.proj&&a.proj!==p.id)||(a.siteId&&a.siteId!==p.id);
  }))return 'Technika pracuje na inej stavbe.';
  const dig=p.phases.find(x=>x.k==='dig'&&x.done<x.qty);
  if(dig&&!r.machines.some(id=>machineFit(MA(id),dig.need)))return 'Vyberte vhodné rýpadlo.';
  for(const [mat,opts] of Object.entries(q.sources)){
    if(r.sources?.[mat]&&!opts.some(o=>o.id+'|'+o.grade===r.sources[mat]))return 'Zvolený závod ešte nie je pripravený alebo nemá vhodný produkt.';
  }
  return '';
}
function roadApply(p,r){
  p.paving={crew:r.crew,trucks:r.trucks.slice(),machines:r.machines.slice(),sources:{...r.sources},notice:''};
  p.roadAuto=false;
}
function roadAssign(pid,r){
  const p=P_(pid);if(p?.status!=='active')return 'Projekt už nie je aktívny.';
  if(!r){delete p.paving;delete p.pavingDraft;return '';}
  const err=roadCheck(p,r);if(err)return err;
  delete p.pavingDraft;roadApply(p,r);roadRun(p);return '';
}
function roadRun(p){
  const r=p.paving;if(!r||p.status!=='active'||p.team?.ready>S.t)return;
  const issues=new Set(),transport={method:'external'};
  const dig=p.phases.find(x=>x.k==='dig'),haul=p.phases.find(x=>x.k==='haul'),build=p.phases.find(x=>x.k==='build');
  const machines=r.machines.map(MA).filter(Boolean);
  function operator(m){
    return [P(m.op),...S.staff].find(o=>machineOperator(o,m)&&!o.busy&&!o.absent&&!logisticsDriver(o)&&!calList().some(z=>calLive(z)&&z.keys.includes('p:'+o.id)));
  }
  function deploy(ph,m){
    if(m.proj===p.id||m.siteId===p.id)return;
    const op=operator(m);
    const err=!op?'Chýba strojník.':ph.k==='dig'?ownDig(p.id,ph.i,{mid:m.id,opId:op.id,transport}):assignConstructionMachine(p.id,ph.i,m.id,op.id,transport);
    if(err)issues.add(assetName(m)+' · '+err);
  }
  if(dig&&(!dig.mode||dig.mode==='own')&&(phaseAvailable(p,dig)||loadingAfterDig(p,dig))){
    for(const m of machines)if(machineFit(m,dig.need))deploy(dig,m);
  }
  if(build&&!build.crewId&&!build.mode&&!build.subQty&&build.done<build.qty){
    const err=assignConstruction(p.id,build.i,r.crew);if(err)issues.add(err);
  }
  if(build?.crewId===r.crew&&phaseAvailable(p,build)){
    const stage=constructionStage(p,build);
    for(const m of machines)if(constructionMachineFit(m,stage)&&projectMachines(build).length<CONSTRUCTION_MAX_UNITS)deploy(build,m);
  }
  const materials=[];
  for(const ph of p.phases){
    if(ph.k!=='material'||ph.eq!=='tipper'||!phaseAvailable(p,ph)||subcontractLeft(ph)<1)continue;
    const src=r.sources[ph.mat];
    if(src&&src!==ph.sourceId+'|'+ph.grade){
      const [id,grade]=src.split('|'),err=setProjectSupplier(p.id,ph.i,+id,grade);
      if(err){issues.add(err);continue;}
    }
    materials.push(ph);
  }
  const available=r.trucks.map(V).filter(v=>v&&v.status==='idle'&&v.city&&haulTipper(v)&&!contractBound(v)&&!winterBound(v)&&!pendOf(v.id)&&!serviceFleet(v)&&!v.siteId&&!v.proj&&v.plantId==null);
  const needsHaul=haul&&phaseAvailable(p,haul)&&(!haul.mode||haul.mode==='own')&&!haul.subQty;
  const section=roadSections(p);
  const wants=ph=>subcontractLeft(ph)>=1&&(ph!==section?.asphalt||ph.done+ph.transit+(ph.queued||0)+(ph.subQty||0)<Math.floor(ph.qty*section.prepared/10+EARTH_EPS));
  for(const v of available){
    const d=P(v.drv);if(!d||d.busy||d.absent){issues.add(v.plate+' · chýba voľný vodič.');continue;}
    if(needsHaul&&(!haul.res?.tippers?.length||!materials.some(wants)||haul.res.tippers.length<Math.max(1,r.trucks.length-1))){
      const err=ownHaul(p.id,haul.i,[{vid:v.id,did:d.id}]);if(!err)continue;
      issues.add(err);
    }
    if(!projectWorkNow(p))continue;
    for(const ph of materials.filter(wants)){
      const err=materialRun(p.id,ph.i,v.id,d.id);
      if(!err)break;
      issues.add(err);
    }
  }
  if(!available.length&&!r.trucks.some(id=>V(id)?.proj===p.id||S.jobs.some(j=>j.vid===id&&j.order?.projectId===p.id))&&(needsHaul||materials.some(wants)))issues.add('Čaká na sklápače.');
  if(machines.length!==r.machines.length||r.trucks.some(id=>!V(id)))issues.add('Technika bola vyradená. Upravte zostavu.');
  r.notice=[...issues].slice(0,3).join(' ');
}

function roadSections(p){
  const ph=p?.phases.find(x=>x.k==='build'),asphalt=p?.phases.find(x=>x.mat==='asphalt');
  if(!p?.roadV2||!ph)return null;
  const stages=constructionStages(p,ph),surface=stages.find(x=>x.key==='surfacing'),before=p.phases.slice(0,ph.i).filter(x=>x.mat!=='asphalt');
  const prepared=Math.floor(Math.min(1,...before.map(x=>x.done/Math.max(EARTH_EPS,x.qty)))*10+EARTH_EPS);
  return {prepared,laid:surface?Math.min(10,Math.floor(surface.done/Math.max(EARTH_EPS,surface.qty)*10+EARTH_EPS)):0,asphalt,auto:!!p.roadAuto};
}
function setRoadSupply(pid,on){const p=P_(pid);if(p?.paving)return 'Zásobovanie riadi cestárska zostava.';if(p?.status!=='active'||!roadSections(p)?.asphalt)return 'Projekt nemá asfaltovú fázu.';p.roadAuto=!!on;return '';}
function tickRoadSupply(p){
  if(!p.roadAuto||!officeDuty('dispecer').length||!projectWorkNow(p))return;
  const r=roadSections(p),ph=r?.asphalt;
  if(!ph||!phaseAvailable(p,ph)||ph.done+ph.transit+(ph.queued||0)+(ph.subQty||0)>=Math.floor(ph.qty*r.prepared/10+EARTH_EPS))return;
  const vs=S.vehicles.filter(v=>v.status==='idle'&&v.city&&!pavingOwner(v.id,p.id)&&!contractBound(v)&&!pendOf(v.id)&&!serviceFleet(v)).sort((a,b)=>km(a.city,ph.from)-km(b.city,ph.from));
  for(const v of vs){const d=assignedDriver(v);if(d&&!mkdDriver(d)&&!logisticsDriver(d)&&!projectMaterialFit(v,d,p,ph)&&!materialRun(p.id,ph.i,v.id,d.id))return;}
}
function tickProjects() {
  tickEast();tickMotorways();tickAirportOffers();tickInvestments();voTick();
  S.market.projects = S.market.projects || []; S.market.tenders = S.market.tenders || [];
  if (S.t % 360 === 0 && S.market.projects.filter(p=>!p.partnerRef&&!p.small).length < 5) genClientProject();
  if(S.t%1440===180)partnerReferrals();

  S.market.projects = S.market.projects.filter(p => p.exp > S.t);
  for (const t of S.market.tenders.slice()) if (S.t >= t.bidUntil) { S.market.tenders = S.market.tenders.filter(x => x !== t); resolveTender(t); }
  if(S.t%180===0&&S.market.tenders.length<16&&S.market.tenders.filter(t=>!t.myBid).length<12)genTender();
  for (const p of S.projects || []) {
    if (p.status !== 'active') continue;
    tickPublicAmendments(p);
    if(p.paving){if(S.t%5===0)roadRun(p);}
    else if(S.t%10===0)tickRoadSupply(p);
    if(p.costPlan&&S.t%60===0)projectBudgetWarning(p);
    const work = projectWorkNow(p);
    for (const ph of p.phases) {
      if (p.status !== 'active'||p.corridor&&p.phases[ph.i]!==ph) break;
      tickProjectReleases(p,ph);
      if(ph.k==='build'&&ph.crewId){if(work&&phaseAvailable(p,ph)){if(S.t%10===0)tickConcreteSupply(p,ph);tickConstruction(p,ph);}continue;}
      const sc=ph.subContract,subReady=(!sc?.partner||S.t>=sc.ready&&phaseAvailable(p,ph))&&(ph.k!=='build'||phaseAvailable(p,ph));
      if(sc?.partner&&subReady&&work&&sc.started==null){sc.started=S.t;ph.subEnd=subWorkEnd(p,ph);}
      if (p.earthwork && ph.unit === 'm3') {
        if (ph.subQty && ph.subContract?.volumeTotal) tickVolumeSub(p,ph,work&&subReady);
        else if (ph.k === 'dig') tickVolumeDig(p,ph,work);
        else if (ph.k === 'haul') tickVolumeHaul(p,ph,work);
        continue;
      }
      if (ph.subQty) {
        const c = ph.subContract;
        const source=c?.materialSiteId&&materialSite(c.materialSiteId);
        if (c && work && subReady && c.workLeft > 0 && (!source||facilityOpen(source))) {
          // Aj zmluvná partia odpracuje len minúty, ktoré má pripravené.
          const prep=ph.k==='build'?constructionReadiness(p,ph):null;
          const allowed=prep&&(prep.ready<prep.sections||p.roadV2)?prep.remaining*c.workTotal/Math.max(EARTH_EPS,ph.subQty):Infinity;
          c.workLeft=Math.max(0,c.workLeft-Math.min(1,allowed));
        }
        if(c&&(source||ph.k==='build')&&S.t%30===0)ph.subEnd=projectWorkEnd(p,c.workLeft,Math.max(S.t,c.ready||S.t));
        // Staré predplatené subdodávky bez merania minút sa odovzdajú až po plnej príprave.
        if (c ? c.workLeft <= EARTH_EPS : S.t >= ph.subEnd&&(ph.k!=='build'||constructionReadiness(p,ph).ready===10)) finishSubcontract(p, ph);
      }
      if (!work || ph.mode !== 'own' || !ph.res || ph.done >= ph.qty) continue;
      for (const unit of projectMachines(ph)) {
        const m = MA(unit.mid), op = P(unit.op);
        if(projectReleasePending(ph,unit.mid))continue;
        if (!m || m.status !== 'site' || m.city !== p.city || !op || op.absent) continue;
        if(fieldRepair(m,p))continue;
        const h = Math.min(1 / 60, ph.qty - ph.done);
        if (h <= 0) break;
        ph.done += h; m.mth += h; const c = machineFuel(m) * h * S.diesel; cost('palivo', c); p.cost += c;ecoUse(ecoData(p),m,op,h*60,h);
      }
      if (ph.res.tippers) {
        for (const id of ph.res.tippers) {
          if(projectReleasePending(ph,id))continue;
          const v = V(id);
          if (!v || v.status !== 'site' || v.city !== p.city) continue;
          if(fieldRepair(v,p))continue;
          const h = Math.min(1 / 60, ph.qty - ph.done);
          if (h <= 0) break;
          const distance = 27 * h;
          ph.done += h; v.odo += distance; advanceTyres(v,distance,true); const c = model(v).f / 100 * distance * S.diesel; cost('palivo', c); p.cost += c;ecoUse(ecoData(p),v,P(ph.res.drivers[ph.res.tippers.indexOf(id)]),h*60,distance,true);
        }
      }
      if (ph.qty - ph.done < 1e-8) phaseDone(p, ph);
    }
    if (p.status === 'active' && p.deadline && S.t > p.deadline + 30 * 1440) failProject(p);
  }
}

/* ---------- Dispečerský kalendár ---------- */
const CAL_KINDS={order:'Preprava',move:'Presun vozidla',machine:'Presun stroja',dig:'Výkop na projekte',haul:'Odvoz zeminy',material:'Dovoz materiálu',site:'Hodinová stavba',service:'Plánovaný servis',block:'Blokácia kapacity'};
const calList=()=>S.calendar||(S.calendar=[]);
const calPending=x=>x.status==='planned'||x.status==='waiting';
const calLive=x=>(calPending(x)||x.status==='running')&&!(x.kind==='block'&&calPending(x)&&x.end<=S.t);
let calExecuting=null;
function calResource(key){
  const [k,n]=String(key).split(':'),id=Number(n);
  return k==='v'?V(id):k==='t'?T(id):k==='m'?MA(id):k==='p'?P(id):null;
}
function calResourceName(key){
  const a=calResource(key);
  if(!a)return 'Odstránený zdroj';
  if(key.startsWith('p:'))return a.n;
  return a.plate? a.plate+' · '+assetName(a):assetName(a)+' · '+(a.serial||'');
}
function calVehicleKeys(vid,did,did2){
  const v=V(vid);
  return ['v:'+vid,...(v?.trl?['t:'+v.trl]:[]),...(did?['p:'+did]:[]),...(did2?['p:'+did2]:[])];
}
function calMachineKeys(mid,opId,transport={}){
  return ['m:'+mid,...(opId?['p:'+opId]:[]),...(transport.method==='own'?calVehicleKeys(transport.vid,transport.did):[]),...(transport.method==='self'&&!opId&&transport.did?['p:'+transport.did]:[])];
}
function calKeys(x){
  if(['order','move','haul','material'].includes(x.kind))return calVehicleKeys(x.vid,x.did,x.did2);
  if(x.kind==='dig'||x.kind==='machine')return calMachineKeys(x.mid,x.opId,x.transport);
  if(x.kind==='site')return x.units?.length?x.units.flatMap(u=>calVehicleKeys(u.vid,u.did)):calMachineKeys(x.mid,x.opId,x.transport);
  if(x.kind==='service'){const a=calResource(x.resource);return a&&a.cat?maintenanceKeys(a):[x.resource];}
  if(x.kind==='block')return x.resource?.startsWith('v:')?calVehicleKeys(+x.resource.split(':')[1]):[x.resource];
  return [];
}
function calIntersect(a,b){return a.some(k=>b.includes(k));}
function calOverlap(a,b,c,d){return a<d&&c<b;}
function calendarConflict(keys,start,end,exclude=null){
  const visit=activeNetwork().find(v=>calIntersect(keys,v.keys)&&calOverlap(start,end,S.t,Math.max(S.t+1,v.stageEnd+(v.stage==='out'?v.duration+(v.site?v.travel:0):v.stage==='repair'&&v.site?v.travel:0))));
  if(visit)return {title:'Zmluvný servis – '+cn(visit.city),start:S.t,end:Math.max(S.t+1,visit.end),keys:visit.keys};
  return calList().find(x=>x.id!==exclude&&calLive(x)&&calIntersect(keys,x.keys||[])&&calOverlap(start,end,x.status==='running'?Math.min(x.start,x.actualStart):x.start,x.status==='running'?Math.max(x.end,x.actualEnd||S.t+1):x.end))||null;
}
// Jediný zdroj pravdy pre kontrolu aj zobrazenie kolízií v dialógoch.
function calendarBlockingPlans(keys,end=S.t+1,exclude=null){
  if(calExecuting!=null)return [];
  return calList().filter(x=>x.id!==exclude&&!(exclude instanceof Set&&exclude.has(x.id))&&calLive(x)&&!deferredStockPlan(x)&&calIntersect(keys,x.keys||[])&&
    (calPending(x)&&x.start<=S.t||x.status==='running'&&x.kind==='block'&&S.t<(x.actualEnd||x.end)||
     x.status==='planned'&&calOverlap(S.t,end,x.start,x.end)))
    .sort((a,b)=>a.start-b.start||a.id-b.id);
}
function calendarBlockText(x,keys){
  const names=keys.filter(k=>(x.keys||[]).includes(k)).map(calResourceName).join(', ');
  const overdue=calPending(x)&&x.end<=S.t;
  return 'Rezervované v kalendári: '+names+' – '+x.title+' ('+fmtT(x.start)+' – '+fmtT(x.end)+', '+(overdue?'po termíne, čaká':x.status==='waiting'?'čaká':x.status==='running'?'prebieha':'naplánované')+').'+(x.reason?' '+x.reason:'');
}
function calendarGuard(keys,end=S.t+1,exclude=null){
  if(calExecuting!=null)return '';
  const expired=keys.find(k=>k.startsWith('m:')&&MA(+k.slice(2))?.hire?.until<=S.t);if(expired)return 'Nájom vypršal. Predĺžte ho pred ďalším nasadením.';
  const c=calendarBlockingPlans(keys,end,exclude)[0];
  return c?calendarBlockText(c,keys):'';
}
// Výnimka je len pre presun majetku do miesta jeho vlastného servisu.
function serviceMoveGuard(keys,assets,to,end){
  const plans=calList().filter(x=>calPending(x)&&x.kind==='service'&&x.serviceCity&&!deferredStockPlan(x)&&calIntersect(assets,x.keys||[]));
  const exclude=new Set(plans.filter(x=>x.serviceCity===to).map(x=>x.id));
  for(const x of plans){
    if(exclude.has(x.id))continue;
    const a=calResource(x.resource);
    if(!a||!CITY[x.serviceCity])continue;
    const back=Math.ceil(km(to,x.serviceCity)/Math.max(1,a.cat==='machine'?55:speedOf(a.cat==='trailer'?V(a.on)||{cat:'tractor'}:a))*90)+240;
    if(end+back>x.start)return 'Presun ohrozuje návrat na servis v '+cn(x.serviceCity)+' ('+fmtT(x.start)+').';
  }
  return calendarGuard(keys,end,exclude);
}
// Opravu čakajúcej techniky možno vykonať, inak rešpektujeme explicitné blokácie a budúce termíny.
function calendarMaintenanceGuard(keys,end){
  if(calExecuting!=null)return '';
  const c=calList().find(x=>calLive(x)&&calIntersect(keys,x.keys||[])&&
    (x.status==='running'&&x.kind==='block'&&S.t<x.actualEnd||x.status==='planned'&&calOverlap(S.t,end,x.start,x.end)));
  return c?'Termín sa prekrýva s rezerváciou: '+c.title+'. Upravte plán.':'';
}
// Plán v centrále je kotvou pre jazdy; návrat sa odhaduje aj s povinnými prestávkami.
function homeService(v){
  if(!v)return null;
  return calList().filter(x=>calPending(x)&&x.kind==='service'&&!deferredStockPlan(x)&&(x.serviceCity===S.company.hq||mkdVehicle(v)&&x.serviceCity)&&x.keys.includes('v:'+v.id)).sort((a,b)=>a.start-b.start||a.id-b.id)[0]||null;
}
function homeTravel(v,from,p,afterDrive=0,city=S.company.hq){
  if(from===city)return 0;
  const r=route(from,city),drive=roadKm(r)/speedOf(v)*60;
  const day=Math.min(540,(p?.day||0)+afterDrive),cont=Math.min(270,(p?.cont||0)+afterDrive);
  return Math.ceil(drive*1.35+ferryPart(r).minutes+Math.max(0,Math.ceil((day+drive-540)/540))*660+Math.max(0,Math.ceil((cont+drive-270)/270))*45+60);
}
function homeOrderFit(v,p,o,est,auto=false){
  const plan=homeService(v);if(!plan)return '';
  const end=S.t+Math.ceil(est.time*1.25)+30;
  if(end+homeTravel(v,o.to,p,est.tot/speedOf(v)*60,plan.serviceCity)>plan.start)return 'Jazda ohrozuje návrat na servis v '+cn(plan.serviceCity)+' ('+fmtT(plan.start)+').';
  if(auto&&plan.start-S.t<=48*60&&v.city!==plan.serviceCity){
    const before=km(v.city,plan.serviceCity),after=km(o.to,plan.serviceCity);
    if(after>=before-1||est.empty+after>=before+Math.max(20,before*.15))return 'Autodispečer hľadá vyťaženie smerom k centrále.';
  }
  return '';
}
function homeReturnStatus(v){
  const plan=homeService(v);if(!plan)return null;
  const p=freeDriverFor(v,null),job=v.job&&J(v.job),from=v.city||job?.order?.to||job?.steps?.filter(x=>x.k==='drive').at(-1)?.to;
  const remaining=from?homeTravel(v,from,p,0,plan.serviceCity):null;
  return {plan,from,remaining,latest:remaining==null?null:plan.start-remaining,auto:isAuto(v)||!!logisticsVehicle(v)||!!mkdVehicle(v),atHQ:v.city===plan.serviceCity};
}
function calOrderEnd(v,p,o,p2){
  return S.t+Math.ceil(estimate(v,p,o,p2).time*1.25)+30;
}
function calendarPhaseEnd(p,ph,rate=1,travel=0){
  const min=ph.unit==='m3'?(ph.qty-ph.done)/Math.max(1,rate)*60:(ph.qty-ph.done)*60;
  return projectWorkEnd(p,Math.ceil(Math.max(1,min)),S.t+Math.ceil(travel));
}
function calendarMaterialCount(pid,i,exclude=calExecuting){
  return calList().filter(x=>calPending(x)&&x.id!==exclude&&x.kind==='material'&&x.pid===pid&&x.phase===i).length;
}
function calOffer(x,old=null){
  if(x.kind==='order')return old?.offer||S.market.orders.find(o=>o.id===x.offerId);
  if(x.kind==='site')return old?.offer||S.market.sites.find(o=>o.id===x.offerId);
  return null;
}
function calLegalDriver(v,p,o){
  if(p?.plantId!=null)return 'Pracovník patrí výrobnému závodu.';
  if(!v||!p)return 'Vyberte vozidlo a vodiča.';
  if(p.rentalMachine)return 'Externý strojník patrí k prenajatému stroju.';
  if(logisticsVehicle(v)||logisticsDriver(p))return 'Zdroj je vyhradený zmluvnej flotile.';
  if(!hasLic(p,driveLicence(v))||!['driver','operator'].includes(p.role))return 'Vodič nemá platný typ oprávnenia.';
  if(o?.adr&&!p.lic.includes('ADR'))return 'Vodič potrebuje ADR.';
  const fixed=S.vehicles.find(a=>a.drv===p.id&&a.id!==v.id);
  if(fixed&&fixed.status!=='service')return 'Vodič patrí k inému vozidlu.';
  return '';
}
function calCompatible(v,o){
  if(v?.plantId!=null)return 'Vozidlo patrí výrobnému závodu.';
  if(!v||!o)return 'Vyberte vhodné vozidlo.';
  if(serviceFleet(v))return 'Vozidlo je vyhradené servisnej službe.';
  const e=equipOf(v);
  if(o.adr&&!v.adr)return 'Vozidlo potrebuje ADR.';
  if(!e.eq.includes(o.eq)||e.pay<o.w)return 'Nevhodná výbava alebo nosnosť.';
  if(o.eq==='lowbed'&&((v.cat!=='tractor'&&!(e.trailer&&model(e.trailer).light))||((o.w>40||model(e.trailer).needHeavy)&&!model(v).heavy)))return 'Nevhodný ťahač pre ťažkú dopravu.';
  return '';
}
function calTransport(m,x,op){
  const tr=x.transport;
  if(!m||!tr||!['external','self','own'].includes(tr.method))return 'Vyberte spôsob prepravy stroja.';
  if(tr.method==='self'&&(!model(m).drive||!(op||P(tr.did))||!machineOperator(op||P(tr.did),m)))return 'Stroj potrebuje vhodný vlastný pojazd a strojníka.';
  if(tr.method==='own'){
    const v=V(tr.vid),d=P(tr.did);
    if(!v||!machineTransportOptions(m).some(q=>q.method==='own'&&q.vid===v.id))return 'Nevhodný prepravník stroja.';
    if(op?.id===d?.id)return 'Strojník a vodič prepravníka musia byť dve osoby.';
    return calLegalDriver(v,d);
  }
  return '';
}
function calNormalize(input,old){
  const x={kind:input.kind,start:Number(input.start),end:Number(input.end),vid:+input.vid||null,did:+input.did||null,did2:+input.did2||null,mid:+input.mid||null,opId:+input.opId||null,to:input.to||null,pid:+input.pid||null,phase:Number(input.phase),offerId:+input.offerId||null,resource:input.resource||null,note:String(input.note||'').trim().slice(0,120),task:input.task||'service',source:input.source||'auto',serviceCity:input.serviceCity||null,transport:{method:input.transport?.method||'external',vid:+input.transport?.vid||null,did:+input.transport?.did||null},units:Array.isArray(input.units)?input.units.map(u=>({vid:+u.vid,did:+u.did})):[]};
  if(typeof x.task!=='string'||typeof x.source!=='string')return {error:'Neplatný servisný úkon.'};
  if(!Object.hasOwn(CAL_KINDS,x.kind))return {error:'Neplatný typ plánu.'};
  if(!Number.isInteger(x.start)||!Number.isInteger(x.end)||x.start<=S.t||x.start>S.t+30*1440||x.end<=x.start||x.end-x.start>30*1440)return {error:'Zvoľte budúci začiatok do 30 dní a trvanie 1 min až 30 dní.'};
  if(old&&(x.kind!==old.kind||(['order','site'].includes(x.kind)&&x.offerId!==old.offerId)))return {error:'Typ a rezervovanú ponuku nemožno zmeniť. Zrušte pôvodný plán.'};
  const v=V(x.vid),d=P(x.did),m=MA(x.mid),op=P(x.opId),p=P_(x.pid),ph=p?.phases[x.phase],o=calOffer(x,old);
  let error='',title=CAL_KINDS[x.kind],place='';
  if(['order','move','haul','material'].includes(x.kind)){
    error=calLegalDriver(v,d,o);
    if(x.did2&&x.kind!=='order')error='Druhý vodič je len pre prepravy.';
    if(x.did2&&x.kind==='order')error=error||calLegalDriver(v,P(x.did2),o)||(x.did===x.did2?'Vyberte dvoch rôznych vodičov.':'');
    if(v&&winterBound(v))error='Vozidlo je v zimnej pohotovosti.';
  }
  if(x.kind==='order'){
    if(!o||o.contractId||o.projectId||o.worldId)return {error:'Vyberte voľnú jednorazovú prepravu mimo regionálnej operácie.'};
    if((!old&&(o.exp<=S.t||x.start>o.exp))||(old&&x.start>old.due))return {error:'Začiatok musí byť pred platnosťou ponuky alebo pôvodným termínom doručenia.'};
    x.due=old?.due??x.start+o.dh*60;
    if(o.intl&&!S.company.euLicense)return {error:'Potrebujete licenciu Spoločenstva.'};
    error=error||calCompatible(v,o);title=o.title;place=cn(o.from)+' → '+cn(o.to);
  }else if(x.kind==='move'||x.kind==='machine'){
    if(!CITY_IDS.includes(x.to))return {error:'Vyberte cieľové mesto.'};
    if(x.kind==='machine')error=calTransport(m,x,null);
    place=cn(x.to);
  }else if(['dig','haul','material'].includes(x.kind)){
    if(!ph||ph.k!==x.kind||!phaseAvailable(p,ph)||x.kind!=='material'&&ph.mode&&ph.mode!=='own')return {error:'Projekt alebo fázu už nemožno zadať.'};
    if(x.kind==='dig'){
      if(!machineOperator(op,m)||!machineFit(m,ph.need))error='Vyberte vhodný stroj a strojníka.';
      else error=calTransport(m,x,op);
    }
    if(x.kind==='haul'&&!haulTipper(v))error='Vyberte sklápač 8×4.';
    if(x.kind==='material'){
      error=error||calCompatible(v,{eq:ph.eq,w:ph.w});
      const left=ph.qty-ph.done-(ph.transit||0)-(ph.queued||0)-(ph.subQty||0)-calendarMaterialCount(p.id,ph.i,old?.id??null);
      if(left<=0)error='Všetky jazdy už sú zadané alebo rezervované.';
    }
    title=ph.n+' – '+p.n;place=cn(p.city);
  }else if(x.kind==='site'){
    if(!o||(!old&&(o.exp<=S.t||x.start>o.exp))||x.start>o.startBy)return {error:'Vyberte platnú hodinovú stavbu a začiatok pred vypršaním ponuky.'};
    if(o.need==='tipper'){
      if(x.units.length!==o.units||new Set(x.units.map(u=>u.vid)).size!==o.units||new Set(x.units.map(u=>u.did)).size!==o.units)error='Vyberte všetky sklápače a rôznych vodičov.';
      for(const u of x.units){if(!haulTipper(V(u.vid))||winterBound(V(u.vid)))error='Nevhodný sklápač.';else error=error||calLegalDriver(V(u.vid),P(u.did));}
    }else{
      x.units=[];
      if(!machineOperator(op,m)||!machineFit(m,o.need,o.attachment))error='Vyberte vhodný stroj a oprávneného strojníka.';else error=calTransport(m,x,op);
    }
    title=o.kind;place=cn(o.city);
  }else{
    const a=calResource(x.resource);
    if(!a||x.kind==='service'&&x.resource.startsWith('p:'))error='Vyberte platný zdroj.';
    if(x.kind==='service'&&a){
      const kind=a.cat==='machine'?'machine':a.cat==='trailer'?'trailer':'vehicle';
      if(x.serviceCity&&x.serviceCity!==S.company.hq&&x.serviceCity!==serviceContract(a)?.from&&!(maintenancePlantRoot(a)&&x.serviceCity===contractServiceCity(a))&&!(mkdVehicle(a.cat==='trailer'?V(a.on):a)&&x.serviceCity===a.city))return {error:'Vyberte centrálu alebo zmluvné depo.'};
      if(x.task==='bundle'){
        x.tasks=Array.isArray(input.tasks)?input.tasks.map(t=>({task:t?.task,source:t?.source||'auto'})):null;
        x.serviceCity=x.serviceCity||contractServiceCity(a,x.tasks||[]);
        const q=bundleQuote(kind,a.id,x.tasks,{planning:true,start:x.start,exclude:old?.id??null,city:x.serviceCity});
        if(q.error)return {error:q.error};
        if(calList().some(y=>y.id!==old?.id&&calLive(y)&&y.kind==='service'&&y.resource===x.resource&&planTasks(y).some(t=>x.tasks.some(z=>z.task===t.task||z.task.startsWith('tyre:')&&t.task.startsWith('tyre:')))))return {error:'Niektorý úkon už má samostatný plán alebo je v zákazkovom liste.'};
        if(x.end-x.start<q.minutes)return {error:'Zarezervujte celý odhadovaný čas zákazkového listu.'};
        if(!workshopSlotFree(x.start,x.end,old?.id??null,x.serviceCity))return {error:'Dielňa má v tomto intervale obsadené servisné miesta.'};
        if(!contractServiceFree(a,x.start,x.end)&&!contractReserveAllowed(a))return {error:'Termín zasahuje do zmluvnej zmeny.'};
        title='Zákazkový list – '+x.tasks.length+' úkonov';
      }else{
      if(calList().some(y=>y.id!==old?.id&&calLive(y)&&y.kind==='service'&&y.resource===x.resource&&y.task==='bundle'&&planTasks(y).some(t=>t.task===x.task||t.task.startsWith('tyre:')&&x.task.startsWith('tyre:'))))return {error:'Úkon už je v zákazkovom liste.'};
      if(x.source==='stock'&&x.task!=='stk')x.serviceCity=S.company.hq;
      const q=plannedMaintenanceQuote(kind,a.id,x.task,x.source==='stock'?'local':x.source,x.serviceCity);
      if(q.error)error=q.error;
      if(!error&&x.serviceCity===S.company.hq&&x.task!=='stk'&&!workshopSlotFree(x.start,x.end,old?.id??null))return {error:'Centrála má v tomto intervale obsadené servisné miesta.'};
      title=plannedMaintenanceOptions(a).find(row=>row.key===x.task)?.n||'Plánovaný servis';
      if(x.task==='service')title='Plánovaný servis';
      }
    }
    if(x.kind==='block'&&x.note)title=x.note;
    place=x.kind==='service'&&x.serviceCity?cn(x.serviceCity):a?.city?cn(a.city):'';
  }
  if(error)return {error};
  x.title=title;x.place=place;x.keys=[...new Set(calKeys(x))];
  if(!x.keys.length||x.keys.some(k=>!calResource(k)))return {error:'Niektorý zdroj chýba.'};
  if(x.kind!=='service'&&x.keys.some(k=>calResource(k)?.plantId!=null||k.startsWith('t:')&&V(calResource(k)?.on)?.plantId!=null))return {error:'Najprv uvoľnite techniku alebo pracovníka z výrobného závodu.'};
  if(x.keys.some(k=>{const a=k.startsWith('m:')?calResource(k):k.startsWith('p:')?MA(calResource(k)?.rentalMachine):null;return a?.hire&&(x.start<a.hire.from||x.end>a.hire.until);} ))return {error:'Rezervácia presahuje uhradenú dobu prenájmu.'};
  if(!['service','block'].includes(x.kind)&&x.keys.some(k=>k.startsWith('v:')?logisticsVehicle(calResource(k)):k.startsWith('p:')?logisticsDriver(calResource(k)):false))return {error:'Zdroj je vyhradený zmluvnej flotile.'};
  if(!['service','block'].includes(x.kind)&&x.keys.some(k=>k.startsWith('v:')&&pendOf(calResource(k).id)))return {error:'Vozidlo má staršiu žiadosť o nasadenie po jazde. Najprv ju zrušte.'};
  if(x.keys.some(k=>k.startsWith('v:')&&winterBound(calResource(k))))return {error:'Vozidlo je v zimnej pohotovosti.'};
  const mkd=logisticsCalendar(x.start,x.end).find(z=>z.id.startsWith('mkd:')&&calIntersect(x.keys,z.keys));
  if(mkd&&x.kind!=='service')return {error:'Konflikt pravidelnej MKD linky: '+mkd.title+' · '+fmtT(mkd.start)+' – '+fmtT(mkd.end)+'.'};
  const c=calendarConflict(x.keys,x.start,x.end,old?.id);
  if(c)return {error:'Konflikt rezervácie: '+c.title+' · '+fmtT(c.start)+' – '+fmtT(c.end)+'.'};
  return {x,o};
}
function saveCalendar(input,id=null){
  const old=id!=null?calList().find(x=>x.id===id):null;
  if(id!=null&&(!old||!calPending(old)))return 'Upraviť možno iba čakajúci plán.';
  if(!old&&calList().filter(calLive).length>=250)return 'Najviac 250 otvorených plánov.';
  const r=calNormalize(input,old);if(r.error)return r.error;
  const x=r.x;x.id=old?.id??nid();x.status='planned';x.created=old?.created??S.t;
  warehouseManagePlan(x);
  if(r.o){
    x.offer=r.o;
    if(!old){const k=x.kind==='order'?'orders':'sites';S.market[k]=S.market[k].filter(o=>o.id!==r.o.id);}
  }
  if(old)S.calendar=S.calendar.map(y=>y===old?x:y);else calList().push(x);
  emit('info','Kalendár: '+x.title+' – '+fmtT(x.start)+'.');
  return '';
}
function calReturnOffer(x){
  if(x.actualStart!=null||!x.offer||x.offer.exp<=S.t||x.kind==='site'&&x.offer.startBy<=S.t+120)return;
  const k=x.kind==='order'?'orders':'sites';
  if(!S.market[k].some(o=>o.id===x.offer.id))S.market[k].push(x.offer);
}
function cancelCalendar(id){
  const x=calList().find(p=>p.id===id);
  if(!x||!calPending(x)&&!(x.kind==='block'&&x.status==='running'))return 'Rozbehnutá práca sa ruší v pôvodnom module.';
  calReturnOffer(x);x.status='cancelled';x.finished=S.t;delete x.reason;
  return '';
}
function calDone(x,status,reason=''){
  x.status=status;x.finished=S.t;x.reason=reason;
  if(status==='failed'){calReturnOffer(x);emit('warn','Kalendár: '+x.title+' – '+reason);}
  else if(status==='done')emit('ok','Kalendár: '+x.title+' dokončené.');
}
function invalidateCalendarProject(pid,i,reason){
  for(const x of calList())if(calPending(x)&&['dig','haul','material'].includes(x.kind)&&x.pid===pid&&(i==null||x.phase===i))calDone(x,'failed',reason);
}
function calReady(x){
  if(x.keys.some(k=>!calResource(k)))return {fail:'Zdroj už nie je vo firme.'};
  if(['dig','haul','material'].includes(x.kind)){
    const p=P_(x.pid),ph=p?.phases[x.phase];
    if(!p||!ph||p.status!=='active'||!phaseAvailable(p,ph))return {fail:'Projekt alebo fáza už nie je aktívna.'};
    if(x.kind!=='material'&&ph.mode&&ph.mode!=='own')return {fail:'Fázu prevzala subdodávka.'};
  }
  if(x.kind==='site'&&S.t>x.offer.startBy)return {fail:'Termín nástupu na stavbu uplynul.'};
  if(x.kind==='order'&&S.t>=(x.due??x.start+x.offer.dh*60))return {fail:'Termín rezervovanej prepravy uplynul.'};
  if(x.kind==='service'&&x.serviceCity&&calResource(x.resource)?.city!==x.serviceCity&&(!maintenancePlantRoot(calResource(x.resource))||planTasks(x).some(t=>t.source==='stock')))return {wait:'Čaká na návrat do '+cn(x.serviceCity)+'.'};
  if(!calKeys(x).every(k=>x.keys.includes(k))||calKeys(x).length!==x.keys.length)return {wait:'Zmenila sa súprava. Upravte rezerváciu.'};
  for(const key of x.keys){
    const a=calResource(key);
    if(key.startsWith('p:')){if(a.busy||a.absent)return {wait:calResourceName(key)+': obsadený alebo neprítomný.'};}
    else if(a.fieldUntil>S.t)return {wait:calResourceName(key)+': núdzová oprava.'};
    else if(key.startsWith('t:')&&a.on&&!(x.kind==='service'?maintenanceIdle(V(a.on)):V(a.on)?.status==='idle'))return {wait:calResourceName(key)+': súprava je obsadená.'};
    else if(!(x.kind==='service'?maintenanceIdle(a):['idle','coupled'].includes(a.status))||!a.city)return {wait:calResourceName(key)+': '+statusText(a)+'.'};
    else if(key.startsWith('v:')&&x.kind!=='service'&&x.kind!=='block'){const f=vehicleIssue(a);if(f)return {wait:a.plate+': '+f+'.'};}
  }
  if(x.kind==='service'){
    const a=calResource(x.resource);
    if(!contractServiceFree(a,S.t,S.t+x.end-x.start)){
      if(contractReserveAllowed(a)){logServiceCoverage(a,x);}
      else if(x.task==='bundle')return {wait:'Čaká na prestávku medzi zmluvnými zmenami.'};
    }
  }
  return {};
}
function calRun(x){
  const before=new Set(S.jobs.map(j=>j.id)),deliveries=new Set(S.deliveries.map(d=>d.id));
  let r='';
  calExecuting=x.id;
  try{
    if(x.kind==='order'||x.kind==='site'){
      const k=x.kind==='order'?'orders':'sites',o=x.offer;
      if(S.market[k].some(y=>y.id===o.id))return 'Ponuka už bola pridelená.';
      S.market[k].push(o);
      if(x.kind==='order')r=acceptOrder(o.id,x.vid,x.did,x.did2);
      else r=acceptSite(o.id,x.units.length?{tippers:x.units}:{mid:x.mid,opId:x.opId,transport:x.transport});
      if(r)S.market[k]=S.market[k].filter(y=>y.id!==o.id);
    }else if(x.kind==='move')r=V(x.vid).city===x.to?'':relocate(x.vid,x.did,x.to);
    else if(x.kind==='machine')r=moveMachine(x.mid,x.to,x.transport);
    else if(x.kind==='dig')r=ownDig(x.pid,x.phase,{mid:x.mid,opId:x.opId,transport:x.transport});
    else if(x.kind==='haul')r=ownHaul(x.pid,x.phase,[{vid:x.vid,did:x.did}]);
    else if(x.kind==='material')r=materialRun(x.pid,x.phase,x.vid,x.did);
    else if(x.kind==='service'){const asset=calResource(x.resource);if(maintenancePlantRoot(asset)&&!planTasks(x).some(t=>t.source==='stock')){x.serviceCity=asset.city;x.place=cn(asset.city);}const [k,i]=x.resource.split(':');const kind={v:'vehicle',t:'trailer',m:'machine'}[k];r=x.task==='bundle'?workshopBundle(kind,+i,x.tasks):x.task==='stk'?stk(kind,+i):x.task?.startsWith('tyre:')?tyreService(kind,+i,'new',x.task.split(':')[1],x.source||'auto',false):service(kind,+i,x.task||'service',x.source||'auto');}
    if(r)return r;
    x.jobs=S.jobs.filter(j=>!before.has(j.id)).map(j=>j.id);x.deliveries=S.deliveries.filter(d=>!deliveries.has(d.id)).map(d=>d.id);
    // Termín pôvodnej rezervácie sa oneskoreným štartom neposunie.
    if(x.kind==='order')for(const j of S.jobs.filter(j=>x.jobs.includes(j.id)))j.due=x.due??x.start+x.offer.dh*60;
    x.actualStart=S.t;x.status='running';x.reason='';
    if(x.kind==='block')x.actualEnd=x.end;
    if(x.kind==='service')x.actualEnd=calResource(x.resource).until;
    emit('info','Kalendár: '+x.title+' spustené'+(S.t>x.start?' s oneskorením '+(S.t-x.start)+' min.':'.'));
    return '';
  }finally{calExecuting=null;}
}
function calCheckRunning(x){
  if(x.kind==='block')return S.t>=x.actualEnd?{done:true}:{};
  if(x.kind==='service'){if(x.networkVisit&&activeNetwork().some(v=>v.id===x.networkVisit))return {};const a=calResource(x.resource);return !a?{fail:'Zdroj už nie je vo firme.'}:['service','field-service'].includes(a.status)?{}:{done:true};}
  if(x.kind==='site'){
    const a=SITE(x.offerId);return !a||a.status==='cancelled'?{fail:'Hodinová stavba zrušená.'}:a.status==='done'?{done:true}:{};
  }
  if(['dig','haul','material'].includes(x.kind)){
    const p=P_(x.pid),ph=p?.phases[x.phase];
    if(!p||p.status==='failed'||!ph)return {fail:'Projekt bol zrušený.'};
    if(x.kind==='dig'||x.kind==='haul'){
      const a=x.kind==='dig'?MA(x.mid):V(x.vid);
      if(!a)return {fail:'Zdroj už nie je vo firme.'};
      return a.proj===p.id?{}:projectPhaseFinished(ph)?{done:true}:{fail:'Nasadenie ukončené pred dokončením fázy.'};
    }
  }
  return (x.jobs||[]).some(id=>J(id))||(x.deliveries||[]).some(id=>S.deliveries.some(d=>d.id===id))?{}:{done:true};
}
function tickCalendar(){
  const all=calList();
  // Odchod zamestnanca, dokončenie fázy či vypršanie termínu uvoľní zdroj aj pred plánovaným štartom.
  for(const x of all.filter(calPending)){
    if(x.keys.some(k=>k.startsWith('m:')&&MA(+k.slice(2))?.hire?.until<=S.t||k.startsWith('p:')&&MA(P(+k.slice(2))?.rentalMachine)?.hire?.until<=S.t)){calDone(x,'failed','Nájom zdroja vypršal pred začiatkom.');continue;}
    if(x.kind==='block'&&x.end<=S.t){calDone(x,'failed','Interval blokácie uplynul.');continue;}
    if(x.keys.some(k=>!calResource(k))){calDone(x,'failed','Zdroj už nie je vo firme.');continue;}
    if(['dig','haul','material'].includes(x.kind)){
      const p=P_(x.pid),ph=p?.phases[x.phase];
      if(!p||p.status!=='active'||!ph||ph.done>=ph.qty-1e-7||x.kind!=='material'&&ph.mode&&ph.mode!=='own')calDone(x,'failed','Projekt alebo fázu už nemožno zadať.');
    }
  }
  for(const x of all.filter(x=>x.status==='running')){
    const r=calCheckRunning(x);if(r.done)calDone(x,'done');else if(r.fail)calDone(x,'failed',r.fail);
  }
  const due=all.filter(x=>calPending(x)&&x.start<=S.t).sort((a,b)=>a.start-b.start||a.id-b.id),held=[];
  for(const x of due){
    // Staršia úloha má prednosť, ďalšia čaká na uvoľnenie zdrojov.
    if(deferredStockPlan(x)){x.status='waiting';x.reason='Po termíne: čaká na skladový diel. Technicky spôsobilá súprava je uvoľnená; po dodaní sa servis vykoná pri najbližšom voľnom termíne.';continue;}
    const locked=all.some(y=>y.id!==x.id&&y.status==='running'&&y.kind==='block'&&calIntersect(x.keys,y.keys));
    const r=calReady(x);
    if(r.fail){calDone(x,'failed',r.fail);continue;}
    const blocked=held.some(y=>calIntersect(x.keys,y.keys)&&!(y.kind==='service'&&y.serviceCity===x.to&&['move','machine'].includes(x.kind)&&calPending(y)&&calIntersect(x.kind==='machine'?['m:'+x.mid]:calVehicleKeys(x.vid),y.keys)));
    const wait=locked||blocked?'Predchádzajúca rezervácia ešte nie je ukončená.':r.wait||calRun(x);
    if(x.kind==='order'&&wait?.startsWith('Jazda ohrozuje návrat na servis')){calDone(x,'failed',wait);continue;}
    if(wait){if(x.status!=='waiting'||x.reason!==wait){x.status='waiting';x.reason=wait;}held.push(x);}
    else {held.push(x);const done=calCheckRunning(x);if(done.done)calDone(x,'done');else if(done.fail)calDone(x,'failed',done.fail);}
  }
  if(S.t%1440===0)S.calendar=all.filter(x=>calLive(x)||S.t-(x.finished||S.t)<=60*1440);
}
function logisticsCalendar(from,to){
  const rows=[];
  for(const c of S.contracts||[])if(logLocked(c))for(let day=logDay(Math.max(from,c.start));day<=logDay(Math.min(to,c.until));day++){
    const d0=day*1440-360;if(!c.days.includes(weekday(d0)))continue;
    for(let i=0;i<c.slots.length;i++){
      const slot=c.slots[i];
      for(const [j,[a,b]] of LOG_SHIFT[c.shift].entries()){
        const begin=Math.max(d0+a,c.start,from),end=Math.min(d0+b,c.until,to);
        if(end<=begin)continue;
        rows.push({id:'lg:'+c.id+':'+day+':'+i+':'+j,kind:'contract',status:'contract',title:c.client+' · zmluvná zmena',place:c.hubName,keys:calVehicleKeys(slot.replacement?.vid||slot.vid,slot.drivers[j]),start:begin,end});
      }
    }
  }
  for(const c of S.contracts||[])if(c.mkdRecurring&&c.status==='active')for(let i=0;i<c.weeks*c.legs.length;i++){
    const slot=mkdSlot(c,i);
    if(slot&&slot.open<to&&slot.dueAt>from)rows.push({id:'mkd:'+c.id+':'+i,kind:'contract',status:'contract',title:'MKD – '+c.client,place:cn(slot.from)+' → '+cn(slot.to),keys:[...new Set([...calVehicleKeys(c.vid,ctDrv(c)),...calVehicleKeys(mkdPair(c).vid,mkdPair(c).did)])],start:Math.max(from,slot.open),end:Math.min(to,slot.dueAt)});
  }
  return rows;
}
function calendarActual(){
  const rows=activeNetwork().map(v=>({title:'Zmluvný servis – '+calResourceName(v.keys[0]),place:cn(v.city),keys:v.keys,start:v.start,end:Math.max(S.t+1,v.stageEnd+(v.stage==='out'?v.duration+(v.site?v.travel:0):v.stage==='repair'&&v.site?v.travel:0)),kind:'service',status:'running'}));
  for(const c of constructionCrews())if(c.assignment){
    const p=P_(c.assignment.pid),ph=p?.phases[c.assignment.i];
    if(p?.status==='active'&&ph?.crewId===c.id){
      const ready=phaseAvailable(p,ph)&&!ph.constructionPause,units=constructionUnits(ph),stage=constructionStage(p,ph);
      rows.push({title:c.name+' – '+p.n,place:cn(p.city),keys:c.members.map(id=>'p:'+id),start:S.t,end:ready&&constructionReadiness(p,ph).ready===10?projectWorkEnd(p,constructionQuote(p,ph,c).minutes):null,kind:'site',status:'running'});
      for(const unit of units)if(stage)rows.push({title:stage.n+' – '+p.n,place:cn(p.city),keys:constructionKeys(unit.m,unit.op),start:S.t,end:ready&&constructionReadiness(p,ph).ready===10&&unit.m.status==='site'?projectWorkEnd(p,constructionStageQuote(p,ph,c,stage,unit).minutes):null,kind:'site',status:'running'});
    }
  }
  for(const p of S.staff)if(p.absent)rows.push({title:ABS[p.absent.k]||'Neprítomnosť',place:'',keys:['p:'+p.id],start:S.t,end:p.absent.until,kind:'block',status:'running'});
  for(const j of S.jobs){
    const keys=[...(j.vid?calVehicleKeys(j.vid,j.did,j.did2):j.did?['p:'+j.did]:[]),...(j.mid?['m:'+j.mid]:[]),...(j.support?[({vehicle:'v',machine:'m',trailer:'t'}[j.support.kind])+':'+j.support.id]:[])];
    rows.push({title:j.order?.title||jobLabel(j),place:j.order?cn(j.order.to):j.dest?cn(j.dest):'',keys,start:j.start,end:jobEta(j),kind:'order',status:'running'});
  }
  for(const a of [...S.vehicles,...S.machines,...S.trailers]){
    const key=(a.cat==='machine'?'m:':a.cat==='trailer'?'t:':'v:')+a.id;
    if(a.networkVisit)continue;
    if(a.fieldUntil>S.t&&!['job','transport'].includes(a.status))rows.push({title:'Núdzová oprava – '+assetName(a),place:cn(a.city),keys:[key],start:S.t,end:a.fieldUntil,kind:'service',status:'running'});
    else if(a.status==='service')rows.push({title:'Servis – '+assetName(a),place:cn(a.city),keys:[key],start:S.t,end:a.until,kind:'service',status:'running'});
    else if(a.status==='site'&&!rows.some(x=>x.kind==='site'&&x.keys.includes(key))){
      const p=a.proj?P_(a.proj):SITE(a.siteId),person=a.cat==='machine'?(p?.phases?.flatMap(projectMachines).find(x=>x.mid===a.id)?.op||p?.res?.op):(p?.phases?.find(ph=>ph.res?.tippers?.includes(a.id))?.res?.drivers?.[p.phases.find(ph=>ph.res?.tippers?.includes(a.id)).res.tippers.indexOf(a.id)]||p?.res?.drivers?.[p.res.tippers?.indexOf(a.id)]);
      rows.push({title:p?.n||p?.kind||'Nasadenie na stavbe',place:cn(a.city),keys:[key,...(person?['p:'+person]:[])],start:S.t,end:null,kind:'site',status:'running'});
    }else if(['rented','transport','delivery','rail'].includes(a.status)&&!rows.some(x=>x.keys.includes(key)))rows.push({title:statusText(a)+' – '+assetName(a),place:a.city?cn(a.city):'',keys:[key],start:S.t,end:a.rent?.until||S.deliveries.find(d=>d.aid===a.id)?.eta||null,kind:'machine',status:'running'});
  }
  return rows;
}

/* ---------- hlavný krok: 1 minúta ---------- */

/* ---------- Passenger services, stations and depots (offline) ---------- */
function busState(){
  const p=S.passenger||(S.passenger={version:2,licensed:false,fleet:[],drivers:[],lines:[],history:[],stats:{runs:0,missed:0,passengers:0,km:0,tickets:0,subsidy:0,fuel:0}});
  p.version=2;p.custom||=[];p.facilities||=[];p.archived||=[];p.intlLicensed=!!p.intlLicensed;
  return p;
}
const BUS_INTL_LICENSE=12000;
const busBaseCities=()=>[...new Set(baseCities())].filter(c=>CITY[c]&&(!isForeign(c)||busState().intlLicensed));
const busAsset=id=>busState().fleet.find(b=>b.id===id);
const busDriver=id=>busState().drivers.find(d=>d.id===id);
const busAssigned=id=>busState().lines.find(l=>l.bus===id);
const driverAssigned=id=>busState().lines.find(l=>l.am===id||l.pm===id);
const busKind=r=>r.kind||'urban';
const busLong=r=>r.duration>480;
const busTender=r=>['regional','school'].includes(busKind(r))&&!r.custom;
const busIntl=r=>!!r.to&&countryOf(r.city)!==countryOf(r.to);
const busFacility=(city,type)=>busState().facilities.find(f=>f.city===city&&f.type===type);
const busFacilityReady=(city,type)=>!!(busFacility(city,type)?.readyAt<=S.t);
const busInfraValue=()=> (S.passenger?.facilities||[]).reduce((a,f)=>a+(D.BUS_INFRA[f.type]?.price||0),0);
function busBuild(city,type){
  if(!Object.hasOwn(D.BUS_INFRA,type)||!busBaseCities().includes(city)||!busState().licensed)return 'Potrebujete licenciu a základňu v danom meste.';
  if(busFacility(city,type))return 'Táto prevádzka už existuje.';
  const m=D.BUS_INFRA[type];if(S.money<m.price)return 'Nedostatok financií.';
  post('nakup','Výstavba – '+m.n+' '+cn(city),-m.price);
  busState().facilities.push({id:nid(),city,type,start:S.t,readyAt:S.t+m.days*1440,externalRuns:0,externalRevenue:0});
  return '';
}
function busLicense(){
  const p=busState();if(p.licensed)return 'Licencia MHD už bola získaná.';
  if(!busBaseCities().length)return 'Potrebujete dopravnú základňu.';
  if(S.money<D.BUS_LICENSE)return 'Nedostatok financií.';
  post('ostatne','Herná licencia autobusovej dopravy',-D.BUS_LICENSE);p.licensed=true;return '';
}
function busIntlLicense(){
  const p=busState();if(!p.licensed)return 'Najprv získajte základnú autobusovú licenciu.';
  if(p.intlLicensed)return 'Medzinárodná autobusová licencia už je aktívna.';
  if(S.money<BUS_INTL_LICENSE)return 'Nedostatok financií.';
  post('ostatne','Herná licencia medzinárodnej autobusovej dopravy',-BUS_INTL_LICENSE);p.intlLicensed=true;return '';
}
// Round trip including layover and, on multiday services, modelled daily rest.
// Snapshotted on signature: road works or catalogue changes never alter an active schedule.
function busMakeRoute(kind,city,to,opt={}){
  if(!Object.hasOwn(D.BUS_TYPES,kind)||kind==='urban'||!Object.hasOwn(G.cityNode,city)||!Object.hasOwn(G.cityNode,to)||city===to)return null;
  const path=route(city,to),road=roadKm(path)*2,sea=ferryPart(path),total=path.len*2;
  const spd=kind==='regional'||kind==='school'?49:68;
  const drive=Math.ceil(road/spd*60),days=Math.max(1,Math.ceil(drive/480));
  const duration=Math.ceil((drive+Math.ceil(drive/240)*30+40+(days-1)*660+sea.minutes*2)/5)*5;
  if(!Number.isFinite(duration)||duration>5*1440||total<5||['regional','school'].includes(kind)&&duration>480)return null;
  const headway=opt.headway??Math.max(60,Math.ceil((duration+10)/60)*60);
  const fare=opt.fare??round(Math.max(2,total*(['regional','school'].includes(kind)?.085:.11)),.1);
  const r={id:opt.id||kind+':'+city+':'+to,kind,city,to,path:{pts:path.pts,cum:path.cum,len:path.len},n:cn(city)+' – '+cn(to),stops:[cn(city)+' · stanica',cn(to)+' · stanica',cn(city)+' · stanica'],km:round(road,.1),length:round(total,.1),duration,drive,days,headway,startHour:opt.startHour??6,workdays:opt.workdays??kind==='school',fare,subsidy:kind==='regional'?1.1:kind==='school'?1.45:0,demand:kind==='school'?48:kind==='regional'?42:kind==='charter'?49:50,extra:round(road*(busIntl({city,to})?.12:.025)+2*ferryCost('bus',path)+(days-1)*65,.01),custom:!!opt.custom};
  if(kind==='charter')r.charterPay=round(total*2.15+days*250+r.extra,5);
  return r;
}
// Modelované zastávky iba pri mestách na cestnom grafe: nie skutočný CP.
function busStops(r){
  if(!r)return [];
  if(r.kind==null||r.kind==='urban'){
    const path=busMapPath(r),names=r.stops||[];return names.map((name,i)=>({name,km:round((path?.len||r.km)*i/Math.max(1,names.length-1),.1),minute:Math.round(r.duration*i/Math.max(1,names.length-1))}));
  }
  const path=r.path||route(r.city,r.to),hits=[];
  const towns=new Map(G.cities.map(c=>[c[2].toFixed(4)+','+c[3].toFixed(4),c[0]]));
  for(let i=1;i<path.pts.length-1;i++){const p=path.pts[i],id=towns.get(p[0].toFixed(4)+','+p[1].toFixed(4)),km=path.cum[i];
    if(id&&id!==r.city&&id!==r.to&&km-(hits.at(-1)?.km||0)>=25&&path.len-km>=20)hits.push({id,km});
  }
  // Up to 6 intermediate stops per direction. Estimates are proportional to
  // the existing travel time incl. modeled breaks; no unmodeled detours.
  const intermediate=hits.length>6?Array.from({length:6},(_,i)=>hits[Math.floor(i*hits.length/6)]):hits;
  const half=Math.floor(r.duration/2),points=[{id:r.city,km:0},...intermediate,{id:r.to,km:path.len}];
  return [...points,...points.slice(0,-1).reverse().map(p=>({...p,km:path.len*2-p.km}))].map(p=>({city:p.id,name:cn(p.id)+' · stanica',km:round(p.km,.1),minute:Math.round(r.duration*p.km/(path.len*2))}));
}
function busStationBoard(city,days=1){
  days=Math.min(7,Math.max(1,Math.floor(Number(days)||1)));
  const p=busState(),out=[],today=ledgerDay(S.t),horizon=S.t+days*1440;
  for(const l of p.lines){
    const r=busLineRoute(l);if(!r)continue;const stops=busStops(r);
    for(let d=today-5;d<=today+days;d++){
      const first=d*1440-360;if(!busDayAllowed(r,first+360))continue;
      for(const slot of busSlots(r,l.pm!=null)){
        const depart=first+slot.minute;if(depart<=l.started||l.until&&depart>=l.until)continue;
        for(const z of stops)if((z.city===city||!z.city&&r.city===city)&&depart+z.minute>=S.t&&depart+z.minute<=horizon)
          out.push({time:depart+z.minute,line:r.n,bus:l.bus,stop:z.name});
      }
    }
  }
  return out.sort((a,b)=>a.time-b.time).slice(0,60);
}
function busRoutes(){
  const p=busState();
  return [...D.BUS_ROUTES,...D.BUS_CORRIDORS.map(([kind,city,to])=>busMakeRoute(kind,city,to)).filter(Boolean),...p.custom];
}
function busRoute(id){
  const u=D.BUS_ROUTES.find(r=>r.id===id);if(u)return u;
  const custom=busState().custom.find(r=>r.id===id);if(custom)return custom;
  const spec=D.BUS_CORRIDORS.find(([kind,city,to])=>kind+':'+city+':'+to===id);
  return spec?busMakeRoute(...spec):null;
}
const busLineRoute=l=>l.plan||busRoute(l.route);
function busCustom(city,to,startHour,headway,fare,workdays,international=false){
  if(!busState().licensed||!busBaseCities().includes(city)||!Object.hasOwn(G.cityNode,to))return 'Linka potrebuje základňu a cieľ.';
  if(international&&(!busState().intlLicensed||countryOf(city)===countryOf(to)))return 'Linka potrebuje medzinárodnú licenciu a cieľ v inom štáte.';
  if(!international&&(isForeign(city)||isForeign(to)))return 'Vlastná vnútroštátna linka potrebuje slovenskú základňu a cieľ.';
  if(!Number.isInteger(startHour)||startHour<6||startHour>10||!Number.isInteger(headway)||headway<60||headway>480||headway%30||!Number.isFinite(fare)||fare<1||fare>(international?120:40))return 'Neplatný cestovný poriadok alebo tarifa (najviac '+(international?120:40)+' €).';
  const r=busMakeRoute(international?'international':'intercity',city,to,{id:'custom:pending',headway,startHour,workdays:!!workdays,fare:round(fare,.1),custom:true});
  if(!r||!international&&busLong(r)||r&&!busLong(r)&&(headway<r.duration+10||startHour*60+r.duration>840))return 'Obrat sa musí zmestiť do zmeny vrátane najmenej 10 minút prestávky medzi obratmi.';
  if(busState().custom.length>=60)return 'Limit je 60 vlastných liniek.';
  r.id='custom:'+nid();busState().custom.push(r);return '';
}
function busDeleteCustom(id){
  const p=busState();if(p.lines.some(l=>l.route===id))return 'Najprv ukončite vlastnú linku.';
  const i=p.custom.findIndex(r=>r.id===id);if(i<0)return 'Linka neexistuje.';p.custom.splice(i,1);return '';
}
function busFits(r,m){
  const k=busKind(r);
  return k==='urban'?!m.kind:k==='regional'||k==='school'?m.kind==='regional'||m.kind==='coach':m.kind==='coach';
}
function busLeasePrice(model){const m=D.BUS_MODELS[model];return m?round(m.price*.047,10):0;}
function busDealerModels(id){
  const d=D.BUS_DEALERS.find(x=>x.id===id);
  return d?Object.keys(D.BUS_MODELS).filter(k=>d.brands.includes(D.BUS_MODELS[k].brand||'EIS')):[];
}
function busDealerQuote(id,model,rent=false){
  if(!busDealerModels(id).includes(model))return {error:'Predajca tento autobus neponúka.'};
  return {price:rent?busLeasePrice(model):D.BUS_MODELS[model].price};
}
function busBuy(model,city,rent=false,dealerId=null){
  const m=Object.hasOwn(D.BUS_MODELS,model)?D.BUS_MODELS[model]:null,p=busState();
  if(!p.licensed)return 'Najprv získajte licenciu autobusovej dopravy.';
  if(!m||!busBaseCities().includes(city))return 'Neplatný autobus alebo základňa.';
  if(dealerId&&busDealerQuote(dealerId,model,rent).error)return 'Predajca tento autobus neponúka.';
  const price=rent?busLeasePrice(model):m.price;
  if(!Number.isFinite(S.money)||S.money<price)return 'Nedostatok financií.';
  if(p.fleet.length>=100)return 'Kapacita autobusovej divízie je 100 vozidiel.';
  post(rent?'prenajom':'nakup',(rent?'Prenájom autobusu na 30 dní ':'Nákup autobusu ')+m.n,-price);
  p.fleet.push({id:nid(),model,city,price:rent?0:m.price,bought:S.t,km:0,serviceKm:0,serviceUntil:null,...(dealerId?{dealer:dealerId}:{}),...(rent?{leaseUntil:S.t+30*1440,leasePrice:price}:{})});
  return '';
}
function buyUsedBus(uid,city){
  const u=S.market.used.find(x=>x.id===uid&&x.kind==='bus'),m=u&&Object.hasOwn(D.BUS_MODELS,u.model)&&D.BUS_MODELS[u.model];
  if(!u||!m||!Number.isFinite(u.price)||u.price<=0||!Number.isFinite(u.odo)||u.odo<0||!Number.isFinite(u.wear)||u.wear<0||u.wear>100)return 'Ponuka už nie je dostupná.';
  const p=busState();
  if(!p.licensed)return 'Najprv získajte licenciu autobusovej dopravy.';
  if(!busBaseCities().includes(city))return 'Neplatná základňa.';
  if(p.fleet.length>=100)return 'Kapacita autobusovej divízie je 100 vozidiel.';
  if(!Number.isFinite(S.money)||S.money<u.price)return 'Nedostatok financií.';
  post('nakup','Nákup jazdeného autobusu '+m.n+' ('+u.year+')',-u.price);
  S.market.used=S.market.used.filter(x=>x!==u);
  p.fleet.push({id:nid(),model:u.model,city,price:u.price,bought:S.t,year:u.year,km:u.odo,kmStart:u.odo,serviceKm:Math.round(m.serviceKm*u.wear/100),serviceUntil:null,used:true});
  return '';
}
function busRenew(id){
  const b=busAsset(id);if(!b?.leaseUntil)return 'Nejde o prenajatý autobus.';
  if(b.leaseUntil-S.t>7*1440)return 'Nájom možno predĺžiť najskôr 7 dní pred koncom.';
  if(S.money<b.leasePrice)return 'Nedostatok financií.';
  post('prenajom','Predĺženie prenájmu autobusu na 30 dní',-b.leasePrice);b.leaseUntil+=30*1440;return '';
}
function busHire(city){
  const p=busState();
  if(!p.licensed||!busBaseCities().includes(city))return 'Potrebujete licenciu a miestnu základňu.';
  if(S.money<D.BUS_HIRE)return 'Nedostatok financií.';
  if(p.drivers.length>=200)return 'Kapacita autobusovej divízie je 200 vodičov.';
  post('ostatne','Nábor vodiča skupiny D',-D.BUS_HIRE);
  p.drivers.push({id:nid(),name:pick(D.FIRST_M)+' '+pick(D.LAST_M),city,lic:'D',hired:S.t,runs:0,km:0});
  return '';
}
function busFire(id){
  const d=busDriver(id);if(!d)return 'Vodič neexistuje.';
  if(driverAssigned(id))return 'Vodič je pridelený na linku. Najprv ukončite linku.';
  busState().drivers=busState().drivers.filter(x=>x.id!==id);return '';
}
function busValue(b){return b.leaseUntil?0:Math.max(Math.round(b.price*0.2),Math.round(b.price*(1-Math.min(0.8,Math.max(0,b.km-(b.kmStart||0))/600000))));}
function busSell(id){
  const b=busAsset(id);if(!b)return 'Autobus neexistuje.';
  if(busAssigned(id)||b.serviceUntil!=null)return 'Autobus je pridelený na linku alebo v servise.';
  if(!b.leaseUntil)post('predaj','Predaj autobusu '+D.BUS_MODELS[b.model].n,busValue(b));
  busState().fleet=busState().fleet.filter(x=>x.id!==id);return '';
}
function busStatus(b){
  if(b.serviceUntil!=null)return 'Servis do '+fmtT(b.serviceUntil);
  if(b.serviceKm>=D.BUS_MODELS[b.model].serviceKm)return 'Nutný servis';
  const l=busAssigned(b.id);
  if(l?.trip)return 'Na linke · do '+fmtT(l.trip.arrive);
  return l?'Pridelený na linku':'Voľný v depe';
}
function busMaintenance(){
  const p=busState(),month=monthKey(S.t);
  const a=p.maintenance||(p.maintenance={enabled:true,limit:20000,month,spent:0});
  if(a.month!==month){a.month=month;a.spent=0;}
  return a;
}
function busMaintenanceInfo(){
  const a=busMaintenance();
  return {...a,remaining:Math.max(0,a.limit-a.spent),mechanics:Math.min(3,officeDuty('mechanik').length),
    manager:garageAvailable().length>0};
}
function setBusMaintenance(enabled,limit){
  if(typeof enabled!=='boolean'||!Number.isSafeInteger(limit)||limit<0)return 'Zadajte nezáporný limit v celých eurách.';
  const a=busMaintenance();
  if(limit<a.spent)return 'Limit nemôže byť nižší ako už čerpaná suma.';
  a.enabled=enabled;a.limit=limit;return '';
}
function busServiceQuote(id){
  const b=busAsset(id);if(!b)return null;
  const own=busFacilityReady(b.city,'depot'),m=D.BUS_MODELS[b.model];
  const mechanics=own?Math.min(3,officeDuty('mechanik').length):0;
  return {price:logServicePrice('bus',b.city,round(m.servicePrice*(own?.8:1)*(1-.08*mechanics))),duration:Math.round(own?120*(1-.1*mechanics):240)};
}
function tickBusMaintenance(p){
  const a=busMaintenance();
  if(!a.enabled||!p.facilities.some(f=>f.type==='depot'&&f.readyAt<=S.t))return;
  const threshold=garageAvailable().length ? .90 : .95;
  const ratio=b=>b.serviceKm/D.BUS_MODELS[b.model].serviceKm;
  const candidates=p.fleet.filter(b=>b.serviceUntil==null&&ratio(b)>=threshold&&busFacilityReady(b.city,'depot'))
    .sort((x,y)=>ratio(y)-ratio(x)||x.id-y.id);
  for(const b of candidates){
    const l=busAssigned(b.id);
    if(l?.trip)continue;
    const q=busServiceQuote(b.id),next=l&&busNext(l);
    if(next!=null&&S.t+q.duration>next||b.leaseUntil&&S.t+q.duration>b.leaseUntil)continue;
    if(p.fleet.filter(x=>x.city===b.city&&x.serviceUntil!=null).length>=D.BUS_INFRA.depot.bays)continue;
    if(a.spent+q.price>a.limit||S.money<q.price)continue;
    if(!busService(b.id)){
      a.spent+=q.price;
      emit('info','Depo '+cn(b.city)+' · autobus #'+b.id+' v servise do '+fmtT(b.serviceUntil)+' · '+q.price+' €.');
    }
  }
}
function busService(id){
  const b=busAsset(id);if(!b)return 'Autobus neexistuje.';
  if(busAssigned(id)?.trip||b.serviceUntil!=null)return 'Autobus momentálne nie je voľný.';
  if(b.serviceKm===0)return 'Autobus servis nepotrebuje.';
  const {price,duration}=busServiceQuote(id),m=D.BUS_MODELS[b.model];
  if(S.money<price)return 'Nedostatok financií na servis.';
  logUsePart('bus',b.city);post('servis','Servis autobusu '+m.n,-price);b.serviceUntil=S.t+duration;return '';
}
// Slots in local game time. Long round trips use one driver and depart on Monday;
// the remaining week is reserved for rest and maintenance. Charters are one-off.
// City loops have symbolic, geographically anchored closed paths: not real street navigation.
const BUS_VISUAL_CACHE=new Map();
function busMapPath(r){
  if(!r)return null;
  if(r.path)return r.path;
  const c=CITY[r.city];if(!c||busKind(r)!=='urban')return null;
  if(BUS_VISUAL_CACHE.has(r.id))return BUS_VISUAL_CACHE.get(r.id);
  const local=r.id.endsWith('-2')?[[0,0],[.7,.35],[1.45,.1],[1.6,-.65],[.65,-1.05],[-.3,-.55],[0,0]]:[[0,0],[-.8,.4],[-1.2,1.3],[-.15,1.65],[.75,.65],[.5,-.35],[0,0]];
  const units=local.slice(1).reduce((n,p,i)=>n+Math.hypot(p[0]-local[i][0],p[1]-local[i][1]),0);
  const scale=r.km/units,cos=Math.cos(c.lat*Math.PI/180);
  const pts=local.map(([x,y])=>[c.lon+x*scale/(111*Math.max(.2,cos)),c.lat+y*scale/111]);
  const cum=[0];for(let i=1;i<local.length;i++)cum.push(cum.at(-1)+Math.hypot(local[i][0]-local[i-1][0],local[i][1]-local[i-1][1])*scale);
  const path={pts,cum,len:cum.at(-1),loop:true};BUS_VISUAL_CACHE.set(r.id,path);return path;
}
function busMapState(b){
  const c=CITY[b.city],l=busAssigned(b.id),r=l&&busLineRoute(l),path=busMapPath(r);
  if(!c)return null;
  const cls=b.serviceUntil!=null?'service':b.serviceKm>=D.BUS_MODELS[b.model].serviceKm?'issue':l?.trip?'job':'idle';
  if(!l?.trip||!path)return {p:[c.lon,c.lat],dir:null,path,cls,progress:0,active:false};
  const f=Math.max(0,Math.min(1,(S.t-l.trip.depart)/Math.max(1,l.trip.arrive-l.trip.depart)));
  const at=t=>path.len*(path.loop?t:1-Math.abs(2*t-1));
  const p=along(path,at(f)),a=along(path,at(Math.max(0,f-.003))),z=along(path,at(Math.min(1,f+.003)));
  const dx=(z[0]-a[0])*Math.cos(p[1]*Math.PI/180),dy=z[1]-a[1];
  return {p,dir:dx||dy?Math.atan2(dy,dx):null,path,cls,progress:f,active:true};
}
function busPosition(b){return busMapState(b)?.p||null;}
function busSlots(r,pm=false){
  if(busLong(r))return [{minute:360,shift:'am'}];
  const out=[];
  const h=r.headway||60,start=(r.startHour||6)*60;
  for(let m=start;m+r.duration<=840;m+=h)out.push({minute:m,shift:'am'});
  if(pm&&busKind(r)!=='charter')for(let m=840;m+r.duration<=1320;m+=h)out.push({minute:m,shift:'pm'});
  if(busKind(r)==='school')return out.filter((s,i)=>s.shift==='am'?i===0:s.minute===840);
  if(busKind(r)==='charter')return out.slice(0,1);
  return out;
}
function busDayAllowed(r,t){return (!r.workdays||isWorkday(t))&&(!busLong(r)||weekday(t)===1);}
function busFees(r){return (r.extra||0)+(r.to?(busFacilityReady(r.city,'terminal')?0:8)+(busFacilityReady(r.to,'terminal')?0:8):0);}
function busLineQuote(routeId,bid,am,pm=null,bidFactor=1){
  const p=busState(),r=busRoute(routeId),b=busAsset(bid),a=busDriver(am),d=pm==null?null:busDriver(pm);
  const fail=error=>({error});
  if(!p.licensed)return fail('Najprv získajte licenciu autobusovej dopravy.');
  if(!r||!busBaseCities().includes(r.city))return fail('Linka vyžaduje miestnu základňu.');
  if(busIntl(r)&&!p.intlLicensed)return fail('Potrebujete medzinárodnú autobusovú licenciu.');
  if(p.lines.some(x=>x.route===r.id))return fail('Túto linku už obsluhujete.');
  if(!b||b.city!==r.city||busAssigned(bid)||b.serviceUntil!=null||b.serviceKm>=D.BUS_MODELS[b.model].serviceKm)return fail('Vyberte voľný autobus z príslušného depa.');
  const m=D.BUS_MODELS[b.model];if(!busFits(r,m))return fail('Tento typ autobusu nie je vhodný na danú linku.');
  if(b.leaseUntil&&b.leaseUntil<=S.t+r.duration)return fail('Nájom autobusu čoskoro končí.');
  if(!a||a.city!==r.city||driverAssigned(am))return fail('Vyberte voľného vodiča D na rannú zmenu.');
  if(pm!=null&&(busLong(r)||busKind(r)==='charter'||!d||d.city!==r.city||d.id===a.id||driverAssigned(pm)))return fail('Popoludňajšia zmena vyžaduje druhého voľného vodiča D a jednodňovú linku.');
  const today=ledgerDay(S.t);
  if(a.workDay===today&&a.workShift!=='am'||d&&d.workDay===today&&d.workShift!=='pm'||a.restUntil>S.t||d?.restUntil>S.t)return fail('Vodič už dnes pracoval v inej zmene alebo odpočíva. Zmenu preplánujte až nasledujúci deň.');
  if(busTender(r)&&(!Number.isFinite(bidFactor)||bidFactor<.8||bidFactor>1))return fail('Ponuka musí byť 80–100 % objednávateľovej sadzby.');
  const maxBid=round(.88+.0012*Math.min(100,S.rep),.01);
  if(busTender(r)&&bidFactor>maxBid)return fail('Tender nevyhrávate. Konkurenčný limit je '+Math.round(maxBid*100)+' %.');
  const factor=busTender(r)?bidFactor:1,runs=busSlots(r,pm!=null).length,activeDays=busLong(r)?1:r.workdays?5:7,passengers=Math.min(busKind(r)==='urban'?m.capacity:m.seats,Math.round(r.demand*.7));
  const tickets=round((r.charterPay||passengers*r.fare)*runs,0.01),subsidy=round(r.km*r.subsidy*factor*runs,0.01),fuel=round(r.km*m.litres/100*S.diesel*runs,0.01);
  return {runs,activeDays,passengers,tickets,subsidy,fuel,fees:round(busFees(r)*runs,.01),wages:round((pm!=null?2:1)*D.BUS_WAGE/30,0.01),insurance:round(m.insurance/30,0.01),maintenance:round(r.km*runs/m.serviceKm*m.servicePrice,0.01),rent:round((b.leasePrice||0)/30,.01),factor};
}
// Voľná linka sa po uzávierke ponúka v ďalšom kole. Stabilné aj po načítaní kariéry.
function busTenderWindow(r){
  if(!r||!busTender(r))return null;
  let offset=0;
  for(const ch of String(r.id))offset=(offset*31+ch.charCodeAt(0))%14;
  const period=14*1440;
  const first=(offset+1)*1440;
  const end=first+(Math.floor((S.t-first)/period)+1)*period;
  return {start:end-period,end};
}
function busSign(routeId,bid,am,pm=null,bidFactor=1,deadline=null){
  if(deadline!=null&&busTenderWindow(busRoute(routeId))?.end!==deadline)
    return 'Kolo tendra skončilo. Zatvorte okno a otvorte novú ponuku.';
  const q=busLineQuote(routeId,bid,am,pm,bidFactor);if(q.error)return q.error;
  const r=busRoute(routeId);
  busState().lines.push({id:nid(),route:routeId,...(r.kind?{plan:JSON.parse(JSON.stringify(r))}:{}),bus:bid,am,pm,started:S.t,trip:null,runs:0,missed:0,passengers:0,tickets:0,subsidy:0,fuel:0,fees:0,bidFactor:q.factor,...(busTender(r)?{until:S.t+90*1440}:{}),...(busKind(r)==='charter'?{oneOff:true}:{})});
  return '';
}
function busArchive(l,status){
  const p=busState();p.archived.unshift({...l,status,closed:S.t,trip:null});p.archived.length=Math.min(100,p.archived.length);
  p.lines=p.lines.filter(x=>x!==l);
}
function busCancel(id){
  const p=busState(),l=p.lines.find(x=>x.id===id);
  if(!l)return 'Linka neexistuje.';
  if(l.trip)return 'Najprv nechajte autobus dokončiť aktuálny spoj.';
  if(l.until>S.t){post('pokuty','Predčasná výpoveď autobusovej objednávky',-round(busLineRoute(l).km*busLineRoute(l).subsidy*5,10));S.rep=Math.max(0,S.rep-2);}
  busArchive(l,'cancelled');return '';
}
function busNext(l){
  const r=busLineRoute(l);if(!r)return null;
  const now=minOfDay(S.t),midnight=S.t-now;
  for(let d=0;d<=7;d++)for(const slot of busSlots(r,l.pm!=null)){
    const t=midnight+d*1440+slot.minute;
    if(t>S.t&&t>l.started&&busDayAllowed(r,t)&&(!l.until||t<l.until)&&(!l.trip||t>=l.trip.arrive))return t;
  }
  return null;
}
// Rovnaké podmienky pre cestovný poriadok aj skutočné vypravenie.
function busDepartureReason(b,r,d,shift,t,trip){
  if(trip&&trip.arrive>t)return 'Predchádzajúci obrat do '+fmtT(trip.arrive);
  if(b.serviceUntil!=null){
    if(b.serviceUntil>t)return 'Servis do '+fmtT(b.serviceUntil);
  }else if(b.serviceKm>=D.BUS_MODELS[b.model].serviceKm)return 'Nutný servis';
  if(!d)return 'Chýba vodič';
  if(d.restUntil>t)return 'Odpočinok vodiča do '+fmtT(d.restUntil);
  if(d.workDay===ledgerDay(t)&&d.workShift!==shift)return 'Vodič už pracoval na inej zmene';
  if(!busBaseCities().includes(r.city))return 'Chýba miestna základňa';
  if(b.leaseUntil&&t+r.duration>b.leaseUntil)return 'Nájom skončí pred návratom';
  return '';
}
function busLineState(l){
  const b=busAsset(l.bus),r=busLineRoute(l),next=busNext(l);
  if(l.trip)return {next,label:'Na linke',reason:''};
  const slot=next==null?null:busSlots(r,l.pm!=null).find(s=>s.minute===minOfDay(next));
  const reason=slot?busDepartureReason(b,r,busDriver(l[slot.shift]),slot.shift,next,null):'';
  const label=b.serviceUntil!=null?'Servis do '+fmtT(b.serviceUntil):
    b.serviceKm>=D.BUS_MODELS[b.model].serviceKm?'Nutný servis':
    reason|| (next==null?'Bez ďalšieho odchodu':'Čaká na odchod');
  return {next,label,reason};
}
function busReservations(l){
  const r=busLineRoute(l),b=busAsset(l.bus);
  if(!r||!b||!['intercity','international','charter'].includes(busKind(r)))return 0;
  if(l.trip)return l.trip.reserved||0;
  const next=busNext(l);if(next==null)return 0;
  const hours=Math.max(0,(next-S.t)/60);
  const target=Math.min(D.BUS_MODELS[b.model].seats,Math.round(r.demand*(isWorkday(next)?.68:.48)));
  return Math.round(target*Math.max(.2,1-Math.min(1,hours/72)*.75));
}
function tickPassenger(){
  if(!S.passenger)return;const p=busState();
  if(p.drivers.length)cost('mzdy',p.drivers.length*D.BUS_WAGE/30/1440);
  const ins=p.fleet.reduce((v,b)=>v+D.BUS_MODELS[b.model].insurance,0);
  if(ins)cost('poistenie',ins/30/1440);
  const mod=minOfDay(S.t),h=Math.floor(mod/60);
  for(const f of p.facilities){
    if(f.readyAt>S.t)continue;
    cost('prenajom',D.BUS_INFRA[f.type].upkeep/30/1440);
    // Modelled third-party departures (not our own ticket income), subject to local demand and bay limit.
    if(f.type==='terminal'&&mod===1200&&isWorkday(S.t)){
      const runs=Math.min(D.BUS_INFRA.terminal.bays*8,Math.max(8,Math.round((CITY[f.city].pop||10)/12)));
      const revenue=runs*8;f.externalRuns+=runs;f.externalRevenue+=revenue;
      post('trzby-mhd','Staničné poplatky externých dopravcov – '+cn(f.city),revenue);
    }
  }
  for(const b of p.fleet)if(b.serviceUntil!=null&&S.t>=b.serviceUntil){b.serviceUntil=null;b.serviceKm=0;}
  for(const l of [...p.lines]){
    const r=busLineRoute(l),b=busAsset(l.bus);
    if(!r||!b)continue;
    const m=D.BUS_MODELS[b.model];
    if(l.trip&&S.t>=l.trip.arrive){
      const t=l.trip;l.trip=null;b.km+=r.km;b.serviceKm+=r.km;
      if(b.serviceKm>=m.serviceKm&&!l.oneOff)emit('warn',m.n+' #'+b.id+' · '+r.n+' – nutný servis. Ďalšie odchody sú zablokované.');
      const d=busDriver(t.driver);if(d){d.runs++;d.km+=r.km;if(busLong(r))d.restUntil=S.t+1440;}
      post('trzby-autobusy',cn(r.city)+' – '+r.n+' · '+t.passengers+' cestujúcich',t.tickets);
      if(t.subsidy)post('trzby-mhd',cn(r.city)+' – objednaný spoj',t.subsidy);
      post('palivo','Palivo autobusu – '+m.n,-t.fuel);
      if(t.fees)post('ostatne','Staničné poplatky, mýto a turnus – '+r.n,-t.fees);
      for(const stats of [l,p.stats]){stats.runs++;stats.passengers+=t.passengers;for(const k of ['tickets','subsidy','fuel','fees'])stats[k]=round((stats[k]||0)+(t[k]||0),.01);}
      p.stats.km+=r.km;S.rep=Math.min(100,S.rep+0.015);
      p.history.unshift({route:r.id,bus:b.id,driver:t.driver,depart:t.depart,arrive:t.arrive,passengers:t.passengers,tickets:t.tickets,subsidy:t.subsidy,fuel:t.fuel,fees:t.fees||0,plan:r.kind?r:undefined});
      if(p.history.length>120)p.history.length=120;
      if(l.oneOff){busArchive(l,'done');continue;}
    }
    if(!l.trip&&(l.until&&S.t>=l.until||b.leaseUntil&&S.t>=b.leaseUntil)){
      const leaseEnded=b.leaseUntil&&S.t>=b.leaseUntil;if(leaseEnded&&l.until>S.t){post('pokuty','Ukončenie autobusovej objednávky pred termínom – nájom',-round(r.km*r.subsidy*5,10));S.rep=Math.max(0,S.rep-2);}busArchive(l,leaseEnded?'lease-ended':'done');continue;
    }
    if(S.t<=l.started||!busDayAllowed(r,S.t))continue;
    const slot=busSlots(r,l.pm!=null).find(s=>s.minute===mod);if(!slot)continue;
    const driver=slot.shift==='am'?l.am:l.pm,d=busDriver(driver),today=ledgerDay(S.t),shift=slot.shift;
    const reason=busDepartureReason(b,r,d,shift,S.t,l.trip);
    if(reason){
      l.lastMiss={time:S.t,reason};
      l.missed++;p.stats.missed++;S.rep=Math.max(0,S.rep-.1);
      post('pokuty','Nevykonaný spoj '+D.BUS_TYPES[busKind(r)]+' – '+r.n,-(r.kind?Math.max(40,round(r.km*.7,5)):40));
      if(l.oneOff)busArchive(l,'missed');continue;
    }
    const peak=busKind(r)==='urban'?([6,7,8,15,16,17].includes(h)?1:.68):.85;
    const multiplier=(isWorkday(S.t)?1:.65)*peak;
    const booked=['intercity','international','charter'].includes(busKind(r))?Math.min(m.seats,Math.round(r.demand*(isWorkday(S.t)?.68:.48))):0;
    const passengers=busKind(r)==='charter'?Math.min(m.seats,r.demand):Math.min(busKind(r)==='urban'?m.capacity:m.seats,Math.max(1,booked,Math.round(r.demand*multiplier*(.9+.2*rnd()))));
    d.workDay=today;d.workShift=shift;
    l.trip={depart:S.t,arrive:S.t+r.duration,driver,passengers,reserved:booked,tickets:round(r.charterPay||passengers*r.fare,.01),subsidy:round(r.km*r.subsidy*(l.bidFactor||1),.01),fuel:round(r.km*m.litres/100*S.diesel,.01),fees:busFees(r)};
  }
  if(S.t%5===0)tickBusMaintenance(p);
  p.fleet=p.fleet.filter(b=>!b.leaseUntil||S.t<b.leaseUntil||busAssigned(b.id)||b.serviceUntil!=null);
}

/* ---------- vlastná nákladná železnica (oddelená od externej intermodálnej dopravy) ---------- */

// Logistics jobs share the road calendar, train scheduler and flight manifest.
const LOG_CITIES=['PO','KE','BA','ZA','NR','ZV','PP','HE','TT','TN','BB','MI'];
const logState=()=>S.logistics??={centres:[],parts:{},contracts:[],auto:false,notes:{},delivered:0};
// Transit freight belongs to the customer. Reserve a handling bay, never add it to saleable stock.
function freightHubs(city){
  const rows=[];
  const add=(key,name,capacity,rate)=>rows.push({city,key:city+':'+key,name,capacity,rate});
  for(const f of S.materials?.owned||[]){
    if(f.city!==city||f.readyAt>S.t||(!storageFacility(f)&&f.type!=='terminal'))continue;
    const terminal=f.type==='terminal';
    const used=totalSiteStock(f)+(terminal?chainTerminalReserved(f.id):industryIncoming(f.id).reduce((n,x)=>n+x.qty,0));
    add('site'+f.id,f.name,Math.max(0,facilityCapacity(f)-used),terminal?chainTerminalRate(f):100);
    if(terminal)Object.assign(rows.at(-1),{terminal:f.id,busy:f.handlingUntil||0});
  }
  if(S.logistics?.centres.some(h=>h.city===city&&h.open))add('centre','Logistické centrum',800,240);
  if(S.company.branches?.some(b=>b.city===city&&b.type==='centrum'))add('branch','Regionálne centrum',400,160);
  if(S.company.wh?.city===city){
    const lv=S.company.wh.lv||1;
    add('wh','Sklad a prekladisko',Math.max(0,160*lv-S.company.wh.stock),80*lv);
  }
  const level=S.company.branchCampuses?.[city]?.lv?.sklad;
  if(level&&S.company.wh?.city!==city)add('yard','Areálový sklad',160*level,80*level);
  return rows;
}
function freightPlan(mode,from,to,tonnes,load,unload,fee){
  if(!tonnes)return [];
  const plan=[];
  for(const [city,slot,side] of [[from,load,'out'],[to,unload,'in']]){
    let left=tonnes;
    const hubs=freightHubs(city).sort((a,b)=>Number(!!b.terminal)-Number(!!a.terminal)||b.rate-a.rate);
    for(const h of hubs){
      if(h.busy>slot.start||(S.logistics?.bays||[]).some(b=>b.key===h.key&&b.start<slot.end&&b.end>slot.start))continue;
      const qty=Math.floor(Math.min(left,h.capacity,h.rate*(slot.end-slot.start)/60)*10+1e-6)/10;
      if(qty<=0)continue;
      const saving=Math.floor(fee*.2*qty/tonnes);
      if(!saving)continue;
      plan.push({key:h.key,city,name:h.name,terminal:h.terminal,mode,side,qty,saving,start:slot.start,end:slot.end,from,to});
      left-=qty;if(left<.01)break;
    }
  }
  return plan;
}
const freightSaving=plan=>plan.reduce((n,b)=>n+b.saving,0);
function bookFreight(plan){
  if(!plan?.length)return;
  (logState().bays??=[]).push(...plan);
}
function tickFreight(a){
  if(!a.bays?.length)return;
  a.bays=a.bays.filter(b=>{
    if(b.end>S.t)return true;
    const stats=a.freight??={},r=stats[b.key]??={rail:0,ship:0,air:0,saving:0};
    r[b.mode]=money2(r[b.mode]+b.qty);r.saving+=b.saving;r.last=b;
    return false;
  });
}
function logBuild(city){
  const a=logState();
  if(!LOG_CITIES.includes(city)||!CITY[city]||a.centres.some(h=>h.city===city))return 'Neplatné miesto alebo centrum už existuje.';
  if(S.money<480000)return 'Na výstavbu potrebujete 480 000 €.';
  post('nakup','Logistické centrum · '+cn(city),-480000);
  a.centres.push({city,ready:S.t+14400,open:false});return '';
}
function logSources(){
  return [...new Set(['BA','KE','ZV',...logState().centres.filter(h=>h.open).map(h=>h.city)])];
}
function logTargets(){
  const rows=[],a=logState();
  for(const city of Object.keys(airports())){
    const b=airBase(city);
    rows.push({key:'air-'+city,city,kind:'air',amount:16000-b.fuel,low:b.fuel<5000,stock:b.fuel,incoming:!!b.delivery});
  }
  function depot(kind,city){
    const key=kind+'-'+city,stock=a.parts[key]||0;
    if(!rows.some(x=>x.key===key))rows.push({key,kind,city,amount:10-stock,low:stock<=2,stock});
  }
  for(const f of S.passenger?.facilities||[])if(f.type==='depot'&&f.readyAt<=S.t)depot('bus',f.city);
  for(const b of S.railway?.builds||[])if(b.kind==='depot'&&b.done)depot('rail',b.from);
  for(const r of rows){
    r.job=S.jobs.find(j=>j.supply?.key===r.key)?.id;
    r.source=logSources().filter(c=>c!==r.city).sort((a,b)=>km(a,r.city)-km(b,r.city))[0];
    r.reason=a.notes[r.key]||'';
  }
  return rows;
}
function logRoad(from,to,title,w,fuel,fields){
  const o={from,to,title,w,client:'Firemná logistika',km:km(from,to),pay:0,dh:120,exp:S.t+60,
    eq:fuel?'jetfuel':'dry',adr:fuel,intl:isForeign(to)||isForeign(from),transportOnly:true};
  if(o.intl&&!S.company.euLicense)return 'Chýba licencia Spoločenstva.';
  const candidates=S.vehicles.filter(v=>v.status==='idle'&&!mkdVehicle(v)&&!pendOf(v.id)&&!winterBound(v)&&equipOf(v).eq.includes(o.eq));
  if(!candidates.length)return fuel?'Chýba voľný ťahač s cisternou Jet A-1.':'Chýba voľná skriňa alebo plachta.';
  const options=candidates.map(v=>dispatchCandidate(v,o,{assignedOnly:true}));
  const q=options.filter(x=>!x.code).sort((a,b)=>a.est.cost-b.est.cost)[0];
  if(!q)return options[0].reason;
  if(S.money<q.est.fuel+q.est.toll)return 'Chýba hotovosť na jazdu.';
  const v=V(q.vid);
  startJob({kind:'industry',...fields,vid:v.id,did:q.did,origin:v.city,order:o,steps:[
    makeDrive(v.city,from,false,'Pristavenie'),makeWait(loadMin(v),'Nakládka · '+title),
    makeDrive(from,to,true,title),makeWait(loadMin(v),'Vykládka','logDelivered')]});
  emit('info',v.plate+' · '+title+' → '+cn(to));return '';
}
function logSupply(key){
  const r=logTargets().find(r=>r.key===key);
  if(!r||r.job||r.incoming||r.amount<=0)return 'Cieľ je plný, neexistuje alebo dodávka už prebieha.';
  const fuel=r.kind==='air';
  return logRoad(r.source,r.city,fuel?'Jet A-1 · '+r.amount+' l':'Servisné súpravy · '+r.amount+' ks',
    fuel?Math.ceil(r.amount*.008)/10:r.amount*.3,fuel,{supply:{key,city:r.city,amount:r.amount,kind:r.kind}});
}
function logDelivered(j){
  if(j.logReceived)return;
  j.logReceived=true;
  if(j.portTransfer){shipRoadDone(j);return;}
  const a=logState(),r=j.supply;
  if(r){
    if(r.kind==='air'){const b=airBase(r.city);b.fuel=Math.min(16000,b.fuel+r.amount);}
    else a.parts[r.key]=Math.min(10,(a.parts[r.key]||0)+r.amount);
    a.delivered++;delete a.notes[r.key];emit('ok',j.order.title+' · vyložené v meste '+cn(r.city));
  }else{
    const c=a.contracts.find(c=>c.id===j.logId&&c.stage==='road');
    if(c){c.stage='sorting';c.ready=S.t+60;c.cost+=money2(j.cost||0);}
  }
}
function logServicePrice(kind,city,price){
  return S.logistics?.parts[kind+'-'+city]>0?Math.round(price*.85):price;
}
function logUsePart(kind,city){
  const key=kind+'-'+city;if(S.logistics?.parts[key]>0)S.logistics.parts[key]--;
}
function logQuote(city,via,to){
  const from=logSources().filter(k=>k!==city).sort((x,y)=>km(x,city)-km(y,city))[0];
  return {from,pay:Math.round(5800+km(from,city)*2+km(city,via)*9+km(via,to)*4)};
}
function logSign(city,via,to){
  const a=logState(),net=airports();
  if(!a.centres.some(h=>h.city===city&&h.open)||!Object.hasOwn(net,via)||isForeign(via)||!Object.hasOwn(net,to)||via===to)return 'Skontrolujte centrum a letiská.';
  if(city!==via&&(!railCities().includes(city)||!railCities().includes(via)||!railPath([city,via],'diesel')))return 'Chýba železničné spojenie do odletového mesta.';
  if(a.contracts.some(c=>c.city===city&&c.stage!=='done'))return 'Centrum už má aktívnu zmluvu.';
  const {from,pay}=logQuote(city,via,to);
  a.contracts.push({id:nid(),from,city,via,to,pay,until:S.t+90*1440,next:S.t,stage:'waiting',count:0,cost:0,revenue:0,reason:'',external:false});
  return '';
}
function logRail(c){
  const p=railwayState();
  if(!p.licensed)return 'Chýba železničná licencia.';
  const local=x=>x.city===c.city&&!x.job&&!(x.serviceUntil>S.t)&&!(x.rent&&x.rent.until<=S.t);
  const w=p.wagons.find(x=>local(x)&&x.model==='container'&&!railAssetLocked('wagon',x.id));
  const d=p.crew.find(x=>local(x)&&!x.transfer&&x.ready<=S.t&&!railAssetLocked('crew',x.id));
  if(!w||!d)return 'Chýba kontajnerový vozeň alebo rušňovodič v meste '+cn(c.city)+'.';
  const freight={model:'container',tonnes:3,from:c.city,to:c.via,client:'Logistika #'+c.id};
  let reason='Chýba voľný rušeň v meste '+cn(c.city)+'.';
  for(const l of p.locos.filter(local)){
    const q=railQuote(null,l.id,d.id,[w.id],c.via,null,{freight});
    if(q.error){reason=q.error;continue;}
    if(S.money<q.cost)return 'Chýbajú peniaze na vlak.';
    railStartJob({...q,logId:c.id},l.id,d.id,freight);
    c.stage='train';c.cost+=q.cost;return '';
  }
  return reason;
}
function logFinish(c){
  if(!c||!['flight','external'].includes(c.stage))return;
  c.invoice=invoiceIssue({client:'EIS Express · '+cn(c.to),payer:'A',terms:14},c.pay,'Zmluvná logistika #'+c.id).no;
  c.revenue+=c.pay;c.count++;c.stage=c.closing||S.t>=c.until?'done':'waiting';c.reason='';
  emit('ok','Zásielka #'+c.id+' · '+cn(c.to)+' · faktúra '+c.invoice+' na '+c.pay+' €.');
}
function logAction(id,action){
  const a=logState(),c=a.contracts.find(x=>x.id===id);
  if(!c||c.stage==='done')return 'Zmluva nie je aktívna.';
  if(action==='close'){c.closing=true;if(c.stage==='waiting')c.stage='done';return '';}
  if(action==='external'){c.external=!c.external;return '';}
  if(action!=='send')return 'Neplatný pokyn.';
  if(c.stage==='waiting'){
    if(S.t>=c.until||S.t<c.next)return 'Ďalšia zásielka zatiaľ nie je pripravená.';
    const error=logRoad(c.from,c.city,'Expresné diely #'+c.id,3,false,{logId:c.id});
    if(!error){c.stage='road';c.next=S.t+1440;}return error;
  }
  if(c.stage==='railReady'||c.stage==='airReady'){
    const rail=c.stage==='railReady';
    let reason='Chýba voľné nákladné lietadlo v meste '+cn(c.via)+'.';
    if(rail){reason=logRail(c);if(!reason)return '';}
    else for(const x of airState().planes){
      if(x.city!==c.via||x.job||x.serviceUntil>S.t||AIRCRAFT[x.model].capacity<3)continue;
      const q=airOffers(x.id,c).find(q=>q.logId===id);
      if(!q)continue;
      reason=airDispatch(x.id,q.code);if(!reason)return '';
    }
    if(!c.external)return reason;
    const cost=Math.round(rail?600+km(c.city,c.via)*8:3700+km(c.via,c.to)*3);
    if(S.money<cost)return 'Chýbajú peniaze na subdodávku.';
    post('subdodavky','Zásielka #'+id+(rail?' · vlak':' · lietadlo'),-cost);
    c.cost+=cost;c.stage=rail?'externalRail':'external';
    c.ready=S.t+Math.ceil(rail?180+km(c.city,c.via):120+km(c.via,c.to)/8);return '';
  }
  return 'Preprava alebo prekládka práve prebieha.';
}
function tickSupplyNetwork(){
  const a=S.logistics;if(!a)return;tickFreight(a);if(S.t%15)return;
  for(const h of a.centres)if(!h.open&&h.ready<=S.t){h.open=true;emit('ok','Otvorené logistické centrum · '+cn(h.city));}
  if(a.auto)for(const r of logTargets()){
    if(r.low&&!r.job&&!r.incoming)a.notes[r.key]=logSupply(r.key);
    else delete a.notes[r.key];
  }
  for(const c of a.contracts){
    if(c.stage==='waiting'&&S.t>=c.until)c.stage='done';
    if(c.stage==='sorting'&&S.t>=c.ready)c.stage=c.city===c.via?'airReady':'railReady';
    if(c.stage==='externalRail'&&S.t>=c.ready)c.stage='airReady';
    if(c.stage==='external'&&S.t>=c.ready)logFinish(c);
    c.reason='';
    if(a.auto&&(['railReady','airReady'].includes(c.stage)||c.stage==='waiting'&&S.t>=c.next))c.reason=logAction(c.id,'send');
  }
}


// Modelové plavebné koridory. Body medzi mestami patria vždy k nasledujúcemu úseku.

// Conditions are sampled at dispatch. Never change a booked slot or an airborne ETA.
function transitWeather(from,to,mode){
  const costs=mode==='air'?{dazd:5,hmla:25,sneh:20,polado:30,burka:45}:{dazd:10,hmla:60,sneh:35,polado:40,burka:75};
  const options=[from,to].map(city=>{
    const wx=S.weather?.[CITY[city]?.kraj]||'jasno';
    return {city,wx,delay:costs[wx]||0};
  });
  return options.sort((a,b)=>b.delay-a.delay)[0];
}
function terminalSnapshot(mode,city){
  const t=S.t,items=[],assets=[],clamp01=n=>Math.min(1,Math.max(0,n));
  function add(x,j,start,end,approach,leave){
    const from=j?.from===city,to=j?.to===city;
    if(j?(!from&&!to):x.city!==city)return;
    const inbound=!!to,phase=!j?'idle':inbound?t<approach?'incoming':'unload':t<start?'load':'outgoing';
    const progress=!j?0:inbound?clamp01((t-approach)/Math.max(1,end-approach)):clamp01((t-j.start)/Math.max(1,start-j.start));
    const distance=!j?0:inbound?clamp01((approach-t)/Math.max(1,leave)):clamp01((t-start)/Math.max(1,leave));
    items.push({id:x.id,model:x.model,phase,progress,distance,here:distance<1,eta:j?(inbound?end:start):null,other:j?(inbound?j.from:j.to):null,goods:j?.goods,wagons:j?.wagons||[]});
  }
  if(mode==='air'){
    const a=S.air;
    for(const x of a?.planes||[]){
      const j=a.jobs.find(y=>y.id===x.job);
      add(x,j,j&&j.start+(j.handling??45),j?.arrive,j&&j.arrive-45,6);
    }
    const b=a?.bases?.[city];assets.push((b?.fuel??16000)+' l paliva',(b?.kits??300)+' balení');
  }else if(mode==='ship'){
    const p=S.shipping?.ports?.[city];
    for(const x of S.shipping?.fleet||[]){
      const j=x.job;add(x,j,j?.load.end,j?.unload.end,j?.unload.start,35);
      if(j&&items.at(-1)?.id===x.id){
        const r=items.at(-1),slot=j.from===city?j.load:j.unload;
        if(t<slot.start&&r.phase==='load'){r.phase='waiting';r.here=false;}
        if(r.phase==='load')r.progress=clamp01((t-slot.start)/(slot.end-slot.start));
      }
    }
    for(const [k,w] of Object.entries(p?.works||{}))if(w.done)assets.push(SHIP_WORKS[k].n);
    if(!assets.length)assets.push('Verejné mólo');
  }else if(mode==='rail'){
    const p=S.railway;
    for(const x of p?.locos||[]){
      const j=p.jobs.find(y=>y.id===x.job);
      add(x,j,j?.depart,j?.arrive,j?.travelEnd,10);
    }
    for(const x of p?.builds||[])if(x.done&&x.from===city&&['depot','station','upgrade'].includes(x.kind))assets.push(({depot:'Depo',station:'Vlastná stanica',upgrade:'Modernizácia'})[x.kind]);
    if(!assets.length)assets.push('Verejná stanica');
  }
  const score=x=>!x.here?4:x.phase==='idle'?3:x.distance>0?0:1;
  items.sort((a,b)=>score(a)-score(b)||a.id-b.id);
  return {mode,city,items,assets,crane:!!S.shipping?.ports?.[city]?.works.crane?.done,terminal:!!S.shipping?.ports?.[city]?.works.terminal?.done};
}

const SHIPPING_ROUTES=[
  [['LNZ'],['VIE',[14.6,48.23],[14.9,48.22],[15.34,48.24],[15.6,48.39],[16.02,48.33]],
   ['BA',[16.6,48.1],[16.94,48.13]],['KN',[17.32,48.01],[17.59,47.82],[17.78,47.74]],
   ['ST',[18.4,47.75]],['BUD',[18.95,47.81],[19.13,47.77],[19.08,47.61]],
   ['RO-CON',[18.94,47.12],[18.91,46.6],[18.97,46.19],[18.84,45.67],[19.04,45.36],[19.28,45.22],[19.84,45.24],[20.45,44.82],[21.4,44.82],[22.14,44.53],[22.53,44.71],[22.68,44.51],[22.63,44.05],[22.97,43.8],[23.74,43.73],[24.85,43.71],[25.94,43.86],[26.63,44.05],[27.36,44.09],[28.03,44.34],[28.35,44.24]]],
  [['BE-ANT'],['NL-RTM',[4.24,51.4],[3.85,51.38],[3.45,51.42],[3.35,51.78],[3.96,52],[4.12,51.98]],
   ['DE-EMD',[4.1,51.98],[3.93,52.07],[4.43,52.96],[4.85,53.42],[6.36,53.66],[6.75,53.51],[6.97,53.33]],
   ['DE-HAM',[6.97,53.33],[6.75,53.51],[6.58,53.73],[7.83,53.95],[8.65,53.9],[9.2,53.86],[9.54,53.56]]]
];
const SHIP_PORTS=SHIPPING_ROUTES.flatMap(r=>r.map(x=>x[0]));
const SHIPS={
  bulk:{name:'Dunaj 750',price:485000,cap:750,speed:19,km:6,service:9400,goods:['stone','steel']},
  tow:{name:'Remorkér Atlas + čln',price:690000,cap:1400,speed:15,km:8,service:13500,goods:['stone','steel','boxes']},
  box:{name:'Meridian 1100',price:940000,cap:1100,speed:23,km:9,service:16500,goods:['boxes','steel']},
  oil:{name:'Tanker Delta 900',price:1210000,cap:900,speed:21,km:11,service:22500,goods:['fuel']}
};
const SHIP_GOODS={stone:'Kamenivo',steel:'Oceľ',boxes:'Kontajnery',fuel:'Palivo',empty:'Prázdna plavba'};
const SHIP_WORKS={berth:{n:'Vlastné mólo',price:175000,days:5},terminal:{n:'Kontajnerový terminál',price:285000,days:8},crane:{n:'Prístavný žeriav',price:115000,days:3}};
function shipState(){
  return S.shipping??={fleet:[],ports:{},history:[],used:[],day:-1,auto:false,care:false,min:1000,tonnes:0,revenue:0,cost:0,transfers:[]};
}
function shipPort(city){
  if(!SHIP_PORTS.includes(city))return null;
  return shipState().ports[city]??={works:{},slots:[]};
}
function shipPath(from,to){
  const line=SHIPPING_ROUTES.find(r=>r.some(x=>x[0]===from));
  if(!line||from===to)return null;
  const i=line.findIndex(x=>x[0]===from),j=line.findIndex(x=>x[0]===to);
  if(j<0)return null;
  const pts=[];
  for(let n=Math.min(i,j);n<=Math.max(i,j);n++){
    const [city,...mid]=line[n],c=CITY[city];
    if(pts.length)pts.push(...mid);
    pts.push([c.lon,c.lat]);
  }
  if(i>j)pts.reverse();
  const cum=[0];for(let n=1;n<pts.length;n++)cum.push(cum[n-1]+hv(pts[n-1],pts[n]));
  return {pts,cum,km:Math.ceil(cum.at(-1)),sea:line===SHIPPING_ROUTES[1],upstream:line===SHIPPING_ROUTES[0]&&j<i};
}
function shipBuild(city,key){
  const p=shipPort(city),w=Object.hasOwn(SHIP_WORKS,key)&&SHIP_WORKS[key];
  if(!w||!p||p.works[key])return 'Neplatná alebo už objednaná stavba.';
  if(key!=='berth'&&!p.works.berth?.done)return 'Najprv dokončite mólo.';
  if(S.money<w.price)return 'Chýbajú peniaze na stavbu.';
  post('nakup',w.n+' · '+cn(city),-w.price);p.works[key]={end:S.t+w.days*1440,done:false};return '';
}
function shipBuy(model,city){
  const s=shipState(),m=Object.hasOwn(SHIPS,model)&&SHIPS[model];
  if(!m||!shipPort(city)||s.fleet.length>=30)return 'Skontrolujte prístav, typ lode a limit 30 lodí.';
  if(S.money<m.price)return 'Nedostatok financií na plavidlo.';
  post('nakup',m.name+' · '+cn(city),-m.price);
  s.fleet.push({id:nid(),model,city,km:0,wear:0,ready:0,service:0,crew:null,job:null,manual:false,reason:''});return '';
}
const shipValue=x=>Math.round(SHIPS[x.model].price*Math.max(.25,.82-x.km/850000));
function shippingAssets(){
  if(!S.shipping)return 0;
  return S.shipping.fleet.reduce((n,x)=>n+shipValue(x),0)+Object.values(S.shipping.ports).reduce((n,p)=>n+Object.keys(p.works).reduce((v,k)=>v+SHIP_WORKS[k].price,0),0);
}
function shipManage(id,key){
  const s=shipState(),x=s.fleet.find(x=>x.id===id);
  if(!x)return 'Loď nie je dostupná.';
  if(key==='manual'){x.manual=!x.manual;x.reason='';return '';}
  if(x.job||x.service>S.t)return 'Loď je na plavbe alebo v servise.';
  const m=SHIPS[x.model];
  if(key==='hire'){
    if(x.crew||S.money<3200)return 'Posádka je už pridelená alebo chýba 3 200 €.';
    post('mzdy','Nábor posádky #'+id,-3200);s.cost+=3200;
    x.crew={captain:pick(D.FIRST_M)+' '+pick(D.LAST_M),count:x.model==='tow'?5:4};
  }else if(key==='release'){
    if(!x.crew||x.ready>S.t)return 'Posádka nie je voľná.';
    x.crew=null;
  }else if(key==='care'){
    if(!x.wear||S.money<m.service)return 'Servis zatiaľ netreba alebo chýbajú peniaze.';
    post('servis','Dokovanie #'+id,-m.service);s.cost+=m.service;x.service=S.t+720;
  }else if(key==='sell'){
    if(x.crew)return 'Najprv uvoľnite posádku.';
    post('predaj','Predaj lode #'+id,shipValue(x));s.fleet=s.fleet.filter(y=>y!==x);
  }else return 'Neplatný pokyn.';
  x.reason='';return '';
}
function shipPolicy(auto,care,min){
  if(typeof auto!=='boolean'||typeof care!=='boolean'||!Number.isSafeInteger(min)||min<0)return 'Skontrolujte minimálny výnos.';
  const s=shipState();Object.assign(s,{auto,care,min});for(const x of s.fleet)x.reason='';return '';
}
function shipSlot(city,at,goods,t){
  const p=shipPort(city),w=p.works,own=w.berth?.done,boxes=goods==='boxes';
  const rate=goods==='fuel'?200:(w.crane?.done?300:135)*(boxes&&w.terminal?.done?1.6:1);
  const duration=20+Math.ceil(t/rate*60);
  let start=at;
  for(const z of p.slots)if(z.end>start&&z.start<start+duration)start=z.end;
  return {start,end:start+duration,fee:Math.round((own?110:390)+t*(boxes&&w.terminal?.done?.46:1.15))};
}
function shipOffers(id,empty=false){
  const s=shipState(),x=s.fleet.find(x=>x.id===id);
  if(!x||x.job||x.service>S.t)return [];
  const day=ledgerDay(S.t),m=SHIPS[x.model],out=[];
  if(s.day!==day){s.day=day;s.used=[];}
  for(const [i,to] of SHIP_PORTS.entries()){
    const path=shipPath(x.city,to);if(!path)continue;
    for(const goods of empty?['empty']:m.goods){
      const code=[day,x.city,to,goods].join('/');
      if(!empty&&s.used.includes(code))continue;
      const seed=day*17+i*31+SHIP_PORTS.indexOf(x.city)*13+goods.length;
      const tonnes=empty?0:Math.min(m.cap,420+seed%9*70);
      const load=shipSlot(x.city,S.t,goods,tonnes),speed=m.speed+(path.upstream?-4:path.sea?0:2);
      const weather=transitWeather(x.city,to,"ship"),sail=weather.delay+Math.ceil(path.km*60/speed),unload=shipSlot(to,load.end+sail,goods,tonnes);
      const fuel=Math.ceil(path.km*m.km*(path.upstream?1.25:1)*(empty?.65:1));
      const bays=goods==='fuel'?[]:freightPlan('ship',x.city,to,tonnes,load,unload,load.fee+unload.fee);
      const fees=load.fee+unload.fee+(x.model==='tow'?950:0)-freightSaving(bays),cost=fuel+fees;
      const pay=empty?0:Math.round(2300+tonnes*(3.6+path.km*({stone:.033,steel:.044,boxes:.05,fuel:.062}[goods]))*(.91+seed%15/100));
      const reason=!x.crew?'Chýba kapitán a posádka.':x.ready>S.t?'Odpočinok do '+fmtT(x.ready):x.wear+path.km>12000?'Pred plavbou treba servis.':S.money<cost?'Chýbajú peniaze na odchod.':'';
      out.push({bays,code,from:x.city,to,goods,tonnes,path,load,unload,sail,weather,fuel,fees,pay,cost,margin:pay-cost,duration:unload.end-S.t,reason});
    }
  }
  return out.sort((a,b)=>b.margin/b.duration-a.margin/a.duration);
}
function shipDispatch(id,code,price){
  const s=shipState(),x=s.fleet.find(x=>x.id===id),empty=typeof code==='string'&&code.endsWith('/empty');
  const q=shipOffers(id,empty).find(q=>q.code===code);
  if(!q||price!==q.cost)return 'Ponuka alebo cena sa zmenila.';
  if(q.reason)return q.reason;
  for(const [city,slot] of [[q.from,q.load],[q.to,q.unload]]){
    const slots=shipPort(city).slots;slots.push({...slot,id});slots.sort((a,b)=>a.start-b.start);
  }
  post('palivo','Plavba #'+id,-q.fuel);post('ostatne','Prístavy a manipulácia #'+id,-q.fees);
  if(!empty)s.used.push(code);
  bookFreight(q.bays);s.cost+=q.cost;x.job={...q,id:nid(),start:S.t};x.reason='';return '';
}
function shipMap(x){
  const c=CITY[x.city],j=x.job;
  if(!j)return {p:[c.lon,c.lat],pts:[],dir:null,status:x.service>S.t?'Servis do '+fmtT(x.service):x.ready>S.t?'Odpočinok do '+fmtT(x.ready):cn(x.city)};
  const {pts,cum}=j.path,f=Math.max(0,Math.min(1,(S.t-j.load.end)/j.sail)),dist=f*cum.at(-1);
  let n=1;while(n<pts.length-1&&cum[n]<dist)n++;
  const a=pts[n-1],b=pts[n],u=(dist-cum[n-1])/(cum[n]-cum[n-1]);
  const status=S.t<j.load.start?'Čaká na mólo':S.t<j.load.end?'Odbavenie':f<1?'Plavba':S.t<j.unload.start?'Čaká na vykládku':'Vykládka';
  return {p:a.map((v,k)=>v+(b[k]-v)*u),dir:Math.atan2(b[1]-a[1],(b[0]-a[0])*Math.cos(a[1]*Math.PI/180)),pts,status:status+' → '+cn(j.to),progress:f};
}
function shipForward(id,city){
  const s=shipState(),r=s.transfers.find(r=>r.id===id);
  if(!r||r.sent||r.until<=S.t||city===r.city||!S.logistics?.centres.some(h=>h.open&&h.city===city))return 'Neplatná zásielka alebo cieľové centrum.';
  const err=logRoad(r.city,city,'Rozvoz z prístavu #'+id,3,false,{portTransfer:id});
  if(!err){r.sent=true;r.to=city;r.pay=Math.round(300+km(r.city,city)*2.5);}
  return err;
}
function shipRoadDone(j){
  const s=shipState(),r=s.transfers.find(x=>x.id===j.portTransfer&&x.sent);
  if(!r)return;
  invoiceIssue({client:'Port Express',payer:'A',terms:14},r.pay,'Rozvoz z prístavu #'+r.id);
  s.transfers=s.transfers.filter(x=>x!==r);emit('ok','Prístavný rozvoz doručený · '+r.pay+' €.');
}
function tickShipping(){
  const s=S.shipping;if(!s)return;
  if(S.t%60===0){
    const wage=s.fleet.reduce((n,x)=>n+(x.crew?x.crew.count*4:0),0);
    if(wage){cost('mzdy',wage);s.cost+=wage;}
    s.transfers=s.transfers.filter(r=>r.sent||r.until>S.t);
  }
  for(const [city,p] of Object.entries(s.ports)){
    if(p.slots.length&&p.slots[0].end<=S.t)p.slots=p.slots.filter(r=>r.end>S.t);
    for(const [key,w] of Object.entries(p.works))if(!w.done&&w.end<=S.t){w.done=true;emit('ok',SHIP_WORKS[key].n+' · '+cn(city)+' je v prevádzke.');}
  }
  for(const x of s.fleet){
    if(x.service&&x.service<=S.t){x.wear=0;x.service=0;}
    const j=x.job;
    if(j&&j.unload.end<=S.t){
      x.job=null;x.city=j.to;x.km+=j.path.km;x.wear+=j.path.km;x.ready=S.t+480;
      if(j.pay){
        j.invoice=invoiceIssue({client:'River Cargo · '+cn(j.to),payer:'A',terms:14},j.pay,'Lodná preprava #'+j.id).no;
        s.revenue+=j.pay;s.tonnes+=j.tonnes;
        if(j.goods==='boxes')s.transfers.push({id:j.id,city:j.to,until:S.t+2880,sent:false});
      }
      s.history.unshift({ship:x.id,from:j.from,to:j.to,goods:j.goods,t:j.tonnes,end:S.t,pay:j.pay,cost:j.cost,invoice:j.invoice});s.history.length=Math.min(60,s.history.length);
      emit('ok','Loď #'+x.id+' · '+cn(j.to)+' · '+(j.invoice||'presun dokončený'));
    }
    if(x.job||x.service>S.t||S.t%15||x.manual)continue;
    if(s.care&&x.wear>=9600){x.reason=shipManage(x.id,'care');if(x.service>S.t)continue;}
    if(!s.auto||x.ready>S.t)continue;
    const offers=shipOffers(x.id),q=offers.find(y=>!y.reason&&y.margin>=s.min);
    x.reason=q?shipDispatch(x.id,q.code,q.cost):offers.find(y=>y.reason)?.reason||(!offers.length?'Denné ponuky vyčerpané.':'Nízky výnos po nákladoch.');
  }
}

let railGraphCache=null;
/* Letecká nákladná doprava – modelové tarify, zmluvná posádka a pozemná obsluha. */
const AIRPORTS={KE:'KSC',BA:'BTS',PP:'TAT',PRG:'PRG',VIE:'VIE',BUD:'BUD',WAW:'WAW',FRA:'FRA',LEJ:'LEJ'};
const AIRCRAFT={
  commuter:{name:'EIS Link 48',capacity:0,seats:48,speed:515,price:1480000,perKm:3.5,handling:1100,service:12000},
  jet:{name:'EIS Jet 104',capacity:0,seats:104,speed:780,price:3450000,perKm:6,handling:1900,service:22000},
  feeder:{name:'EIS Cargo 4',capacity:4,speed:410,price:420000,perKm:2.7,handling:1100,service:5600},
  regional:{name:'EIS Cargo 12',capacity:12,speed:560,price:1150000,perKm:4.7,handling:1900,service:10800}
};
const AIR_PROJECTS={PO:'EPO',ZA:'EZA',NR:'ENR',ZV:'EZV'};
function airports(){
  const network={...AIRPORTS};
  for(const p of S.projects||[])if(p.airport&&p.status==='done'&&Object.hasOwn(AIR_PROJECTS,p.city))network[p.city]=AIR_PROJECTS[p.city];
  return network;
}
function airportOffers(){
  const board=S.airBoard??={offers:[],retry:{}};
  for(const city of Object.keys(AIR_PROJECTS)){
    if(board.retry[city]>S.t||board.offers.some(x=>x.city===city)||S.projects.some(p=>p.airport&&p.city===city&&['active','done'].includes(p.status)))continue;
    const p=buildProject('dialnica',city);
    p.airport=true;p.type='airport';p.n='Regionálne letisko – '+cn(city);
    const runway=p.phases.at(-1);
    runway.qty=runway.subDays=40;runway.unitSub=22000;runway.subPrice=runway.qty*runway.unitSub;
    runway.n='Vzletová dráha, rolovacie dráhy a osvetlenie';
    p.phases.push({i:p.phases.length,k:'build',airportTerminal:true,n:'Terminál, hangár a sklad paliva',qty:32,done:0,transit:0,mode:null,unitSub:19500,subPrice:624000,subDays:32});
    p.est=p.phases.reduce((v,ph)=>v+ph.subPrice,0);
    Object.assign(p,{budget:Math.ceil(p.est*1.65/1000)*1000,client:'Správa regionálnych letísk',days:270,minRep:75,minMachines:1,bidUntil:S.t+10*1440,no:'VO-AIR-'+p.id});
    board.offers.push(p);
  }
  return board.offers;
}
function tickAirportOffers(){
  const board=S.airBoard;if(!board)return;
  for(const p of board.offers.slice())if(p.bidUntil<=S.t){
    if(!p.myBid){p.bidUntil=S.t+10*1440;continue;}
    board.offers=board.offers.filter(x=>x!==p);resolveTender(p);
    if(p.status!=='active')board.retry[p.city]=S.t+14*1440;
  }
  if(S.t%1440===0)airportOffers();
}
function airState(){
  const a=S.air??={planes:[],jobs:[],history:[],used:[],day:-1,tonnes:0,revenue:0,cost:0};
  a.passengers??=0;a.staff??=[];a.bases??={};
  a.policy??={auto:false,minimum:500,supply:false,external:true,service:false};
  return a;
}
function airBase(city){
  if(!Object.hasOwn(airports(),city))return null;
  return airState().bases[city]??={fuel:16000,kits:300,delivery:null};
}
function airSettings(opts){
  if(!opts||!['auto','supply','external','service'].every(k=>typeof opts[k]==='boolean')||!Number.isSafeInteger(opts.minimum)||opts.minimum<0)return 'Skontrolujte nastavenia a minimálny výnos.';
  const a=airState();a.policy={...opts};for(const x of a.planes)x.reason='';return '';
}
function airStaffHire(role,city){
  const a=airState(),pilot=role==='pilot';
  if(!airBase(city)||!['pilot','ground'].includes(role)||a.staff.length>=160)return 'Neplatné letisko alebo kapacita personálu.';
  const fee=pilot?3500:1800;if(S.money<fee)return 'Chýbajú peniaze na nábor.';
  post('mzdy','Letecká doprava · nábor '+cn(city),-fee);a.cost+=fee;
  const id=nid();
  a.staff.push({id,role,city,name:pilot?pick(D.FIRST_M)+' '+pick(D.LAST_M):'Pozemný tím #'+id,wage:pilot?4200:2600,ready:S.t,job:null});return '';
}
function airStaffRelease(id){
  const a=airState(),d=a.staff.find(x=>x.id===id);
  if(!d||d.job||d.ready>S.t)return 'Člen posádky je na lete, pracuje alebo odpočíva.';
  a.staff=a.staff.filter(x=>x!==d);return '';
}
function airSupply(city){
  const b=airBase(city);if(!b||b.delivery)return 'Dodávka už je na ceste alebo letisko neexistuje.';
  const own=S.jobs.some(j=>j.supply?.key==='air-'+city);
  const fuel=own?0:16000-b.fuel,kits=300-b.kits;
  if(own&&!kits)return 'Cisterna už je na ceste.';
  if(!fuel&&!kits)return 'Sklad je plný.';
  if(S.money<350)return 'Chýba 350 € na dopravu.';
  post('subdodavky','Cisterna a zásobovanie letiska · '+cn(city),-350);
  airState().cost+=350;b.delivery={fuel,kits,eta:S.t+120};return '';
}
function airMapState(x){
  const j=airState().jobs.find(j=>j.id===x.job),start=CITY[x.city],end=CITY[j?.to]||start;
  const dx=end.lon-start.lon,dy=end.lat-start.lat;
  const f=j?Math.min(1,Math.max(0,(S.t-j.start-(j.handling??45))/j.flight)):0;
  const point=t=>[start.lon+dx*t-dy*.3*t*(1-t),start.lat+dy*t+dx*.2*t*(1-t)];
  return {p:point(f),dir:j?Math.atan2(dy+dx*.2*(1-2*f),(dx-dy*.3*(1-2*f))*Math.cos(start.lat*Math.PI/180)):null,
    pts:j?Array.from({length:25},(_,i)=>point(i/24)):[],status:j?(f===0?'Odbavenie':f===1?'Prílet':'Vo vzduchu')+' → '+cn(j.to):x.serviceUntil>S.t?'Servis do '+fmtT(x.serviceUntil):cn(x.city)};
}
function airBuy(model,city){
  const m=Object.hasOwn(AIRCRAFT,model)&&AIRCRAFT[model],a=airState();
  if(!m||!Object.hasOwn(airports(),city))return 'Neplatný model alebo letisko.';
  if(a.planes.length>=30)return 'Limit divízie je 30 lietadiel.';
  if(S.money<m.price)return 'Nedostatok financií na lietadlo.';
  post('nakup','Lietadlo '+m.name+' · '+cn(city),-m.price);
  a.planes.push({id:nid(),model,city,km:0,minutes:0,job:null,serviceUntil:0});return '';
}
function airValue(x){return Math.round(AIRCRAFT[x.model].price*Math.max(.25,.82-x.km/1500000));}
function airFleetValue(){return (S.air?.planes||[]).reduce((n,x)=>n+airValue(x),0);}
function airSell(id){
  const a=airState(),x=a.planes.find(x=>x.id===id);
  if(!x||x.job||x.serviceUntil>S.t)return 'Lietadlo nie je voľné.';
  post('predaj','Predaj lietadla #'+id,airValue(x));a.planes=a.planes.filter(y=>y!==x);return '';
}
function airOffers(id,shipment=null){
  const a=airState(),x=a.planes.find(x=>x.id===id);
  if(!x||x.job||x.serviceUntil>S.t)return [];
  const day=ledgerDay(S.t),m=AIRCRAFT[x.model],from=x.city,b=airBase(from);
  if(a.day!==day){a.used=[];a.day=day;}
  const staff=role=>a.staff.find(d=>d.role===role&&d.city===from&&!d.job&&d.ready<=S.t);
  const pilot=staff('pilot'),ground=staff('ground'),handling=ground?25:45;
  const cargo=['Expresné zásielky','Elektronika','Náhradné diely','Diely pre automobilky'];
  const offers=[],cities=Object.keys(airports());
  for(const [i,to] of cities.entries()){
    if(to===from)continue;
    const distance=Math.ceil(hv([CITY[from].lon,CITY[from].lat],[CITY[to].lon,CITY[to].lat])*1.06);
    const weather=transitWeather(from,to,"air"),flight=25+weather.delay+Math.ceil(distance/m.speed*60);
    if(shipment&&(shipment.via!==from||shipment.to!==to||m.seats||shipment.stage!=='airReady'))continue;
    for(const k of shipment?[3]:m.seats?[2]:[0,1]){
      const code=shipment?'log-'+shipment.id+'-'+shipment.count:day+'-'+from+'-'+to+'-'+k,seed=day*7+i*13+k*17+cities.indexOf(from);
      const tonnes=shipment?3:m.seats?0:(k?70+seed%51:24+seed%17)/10;
      if(tonnes>m.capacity||a.used.includes(code))continue;
      const passengers=m.seats?Math.floor(m.seats*(.58+(seed%42)/100)):0;
      const fare=passengers?Math.round(51+distance*.115):0;
      const fuel=Math.ceil((distance+75)*m.perKm*.54),kits=passengers||Math.ceil(tonnes*2);
      const pay=shipment?shipment.pay:passengers?passengers*fare:Math.round(1300+tonnes*(280+distance*(1.15+(seed%7)*.07)));
      const bays=shipment?[]:freightPlan('air',from,to,tonnes,{start:S.t,end:S.t+handling},{start:S.t+handling+flight,end:S.t+handling+flight+45},m.handling);
      const cost=Math.round(m.handling+distance*m.perKm+tonnes*65+passengers*5-(pilot?420:0)-(ground?180:0))-freightSaving(bays);
      const needsService=x.minutes+flight>3600;
      const reason=needsService?'Pred letom treba servis.':!a.policy.external&&!pilot?'Chýba pilot.':!a.policy.external&&!ground?'Chýba pozemný tím.':
        fuel>b.fuel?'Chýba palivo.':kits>b.kits?'Chýbajú zásoby na odbavenie.':S.money<cost?'Chýbajú peniaze na let.':'';
      offers.push({bays,code,from,to,logId:shipment?.id,cargo:shipment?'Expresné diely #'+shipment.id:passengers?'Osobný let':cargo[seed%4],distance,flight,weather,tonnes,passengers,fare,pay,cost,margin:pay-cost,
        duration:flight+handling+45,handling,needsService,reason,fuel,kits,pilot:pilot?.id,ground:ground?.id});
    }
  }
  return offers.sort((a,b)=>b.margin-a.margin);
}
function airDispatch(id,code,expected=null){
  const a=airState(),x=a.planes.find(x=>x.id===id),shipment=S.logistics?.contracts.find(c=>code==='log-'+c.id+'-'+c.count),q=airOffers(id,shipment).find(q=>q.code===code);
  if(!q)return 'Ponuka vypršala alebo je lietadlo obsadené.';
  if(q.reason)return q.reason;
  if(expected!=null&&expected!==q.cost)return 'Cena letu sa zmenila. Skontrolujte posádku a náklady.';
  const b=airBase(x.city);b.fuel-=q.fuel;b.kits-=q.kits;
  post('ostatne','Let #'+id+' · palivo, posádka a odbavenie',-q.cost);
  bookFreight(q.bays);a.cost+=q.cost;a.used.push(code);x.job=nid();x.reason='';
  for(const d of a.staff){
    if(d.id===q.pilot)d.job=x.job;
    if(d.id===q.ground)d.ready=S.t+q.handling;
  }
  if(shipment){shipment.stage='flight';shipment.cost+=q.cost;}
  a.jobs.push({...q,id:x.job,plane:id,start:S.t,arrive:S.t+q.duration});return '';
}
function airService(id){
  const a=airState(),x=a.planes.find(x=>x.id===id);
  if(!x||x.job||x.serviceUntil>S.t||!x.minutes)return 'Servis teraz nie je možný.';
  const price=AIRCRAFT[x.model].service;if(S.money<price)return 'Chýbajú peniaze na servis.';
  post('servis','Údržba lietadla #'+id,-price);a.cost+=price;x.serviceUntil=S.t+360;return '';
}
function tickAir(){
  if(!S.air)return;
  const a=airState(),policy=a.policy;
  if(a.staff.length&&S.t%60===0){
    const wages=money2(a.staff.reduce((n,d)=>n+d.wage,0)/720);
    cost('mzdy',wages);a.cost=money2(a.cost+wages);
  }
  for(const [city,b] of Object.entries(a.bases)){
    if(b.delivery&&b.delivery.eta<=S.t){
      b.fuel+=b.delivery.fuel;b.kits+=b.delivery.kits;b.delivery=null;
      emit('info','Zásobovanie · '+cn(city)+' – dodávka prijatá.');
    }
    if(policy.supply&&S.t%15===0&&!b.delivery&&(b.kits<120||b.fuel<5000&&!S.jobs.some(j=>j.supply?.key==='air-'+city)))airSupply(city);
  }
  for(const x of a.planes)if(x.serviceUntil&&x.serviceUntil<=S.t){x.minutes=0;x.serviceUntil=0;}
  for(const j of a.jobs.slice()){
    if(j.arrive>S.t)continue;
    const x=a.planes.find(x=>x.id===j.plane);
    if(!x||x.job!==j.id)continue;
    x.city=j.to;x.job=null;x.km+=j.distance;x.minutes+=j.flight;
    const pilot=a.staff.find(d=>d.id===j.pilot);
    if(pilot){pilot.job=null;pilot.city=j.to;pilot.ready=S.t+600;}
    let receipt;
    if(j.logId){const c=S.logistics.contracts.find(c=>c.id===j.logId);logFinish(c);receipt=c.invoice;}
    else if(j.passengers){
      post('trzby-lety','Letenky '+cn(j.from)+' – '+cn(j.to),j.pay);
      receipt='Letenky';a.passengers+=j.passengers;
    }else{
      receipt=invoiceIssue({client:cn(j.to)+' Air Cargo',payer:'A',terms:14},j.pay,'Letecká preprava '+cn(j.from)+' – '+cn(j.to)).no;
    }
    a.jobs=a.jobs.filter(y=>y!==j);a.history.unshift({...j,invoice:receipt});a.history.length=Math.min(60,a.history.length);
    a.tonnes=money2(a.tonnes+j.tonnes);a.revenue+=j.pay;
    emit('ok','Lietadlo #'+x.id+' · '+cn(j.to)+' · '+receipt+' na '+j.pay+' €.');
  }
  if(S.t%15!==0)return;
  for(const x of a.planes){
    if(x.job||x.serviceUntil>S.t)continue;
    if(policy.service&&x.minutes>=3240){x.reason=airService(x.id);if(!x.reason)continue;}
    if(!policy.auto||x.manual)continue;
    const offers=airOffers(x.id),q=offers.filter(o=>!o.reason&&o.margin>=policy.minimum&&o.margin>0)
      .sort((a,b)=>b.margin/b.duration-a.margin/a.duration)[0];
    x.reason=q?airDispatch(x.id,q.code):!offers.length?'Denné ponuky vyčerpané.':offers.every(o=>o.reason)?offers[0].reason:'Nízky výnos po nákladoch.';
    if(q&&!x.reason)emit('info','Dispečer · lietadlo #'+x.id+' → '+cn(q.to)+' · '+q.margin+' € po priamych nákladoch.');
  }
}
function railGraph(){
  const ready=(S?.railway?.builds||[]).filter(x=>x.kind==='track'&&x.done);
  if(railGraphCache?.state===S&&railGraphCache.count===ready.length)return railGraphCache.adj;
  const adj=new Map(),add=(a,b,len,wire)=>{if(!adj.has(a))adj.set(a,[]);if(!adj.has(b))adj.set(b,[]);adj.get(a).push({to:b,len,wire});adj.get(b).push({to:a,len,wire});};
  for(const [a,b,len,wire] of D.RAIL_LINKS)add(a,b,len,wire);
  for(const x of ready)add(x.from,x.to,x.len,x.wire);
  railGraphCache={state:S,count:ready.length,adj};return adj;
}
const railCities=()=>[...railGraph().keys()];
const railPoint=c=>[CITY[c].lon,CITY[c].lat];
function railRoute(from,to,traction='diesel'){
  const adj=railGraph();
  if(!adj.has(from)||!adj.has(to)||!['diesel','electric'].includes(traction)||from===to)return null;
  const ds=new Map([[from,0]]),prev=new Map(),open=new Set(adj.keys());
  while(open.size){
    let u=null,best=Infinity;for(const c of open){const d=ds.get(c)??Infinity;if(d<best){best=d;u=c;}}
    if(u===null)return null;if(u===to)break;open.delete(u);
    for(const e of adj.get(u)){if(!open.has(e.to)||(traction==='electric'&&!e.wire))continue;
      const d=best+e.len;if(d<(ds.get(e.to)??Infinity)){ds.set(e.to,d);prev.set(e.to,u);}
    }
  }
  if(!ds.has(to))return null;
  const cities=[to];while(cities[0]!==from)cities.unshift(prev.get(cities[0]));
  const cum=cities.map(c=>ds.get(c));return {cities,pts:cities.map(railPoint),cum,len:ds.get(to),traction};
}
function railwayState(){
  const p=S.railway||(S.railway={licensed:false,locos:[],wagons:[],crew:[],offers:[],jobs:[],history:[],day:-1,done:0,tonnes:0,km:0});
  p.builds??=[];p.lines??=[];p.passengers??=0;p.works??=[];p.consists??=[];p.shunts??=[];p.workMachines??=[];p.tenders??=[];return p;
}
function railwayNetwork(){return [...D.RAIL_LINKS.map(([a,b,len,wire])=>({from:a,to:b,len,wire:!!wire,pts:[railPoint(a),railPoint(b)]})),...(S?.railway?.builds||[]).filter(x=>x.kind==='track'&&x.done).map(x=>({...x,owned:true,pts:[railPoint(x.from),railPoint(x.to)]}))];}
function railBuildQuote(kind,from,to,wire=false,crewId=null){
  const p=railwayState(),bad=error=>({error});
  if(!p.licensed)return bad('Vyžaduje sa železničná licencia.');
  if(!Object.hasOwn(CITY,from)||!['station','track','depot','upgrade','double'].includes(kind))return bad('Neplatná stavba.');
  if(p.builds.length>=180)return bad('Dosiahli ste limit infraštruktúry.');
  const crew=crewId==null?null:p.works.find(c=>c.id===crewId);
  if(crewId!=null&&(!crew||(p.builds.some(x=>x.crewId===crewId&&!x.done)||p.tenders.some(x=>x.crewId===crewId&&!x.done))))return bad('Stavebná čata je obsadená alebo neexistuje.');
  const quote=q=>({...q,crewId:crew?.id||null,price:crew?Math.round(q.price*.78/1000)*1000:q.price,days:crew?Math.ceil(q.days*1.15):q.days});
  if(kind==='depot'||kind==='upgrade'){
    if(!railCities().includes(from))return bad('Najprv pripojte stanicu k sieti.');
    if(kind==='upgrade'&&!p.builds.some(x=>x.kind==='station'&&x.from===from&&x.done))return bad('Najprv postavte vlastnú stanicu.');
    if(p.builds.some(x=>x.kind===kind&&x.from===from))return bad('Táto stavba už existuje alebo prebieha.');
    return quote({kind,from,to:null,wire:false,len:0,price:kind==='depot'?320000:220000,days:kind==='depot'?8:6});
  }
  if(kind==='double'){
    const edge=railGraph().get(from)?.find(x=>x.to===to);
    if(!edge||p.builds.some(x=>x.kind==='double'&&railEdgeKey(x.from,x.to)===railEdgeKey(from,to)))return bad('Vyberte existujúci úsek bez rozšírenia.');
    return quote({kind,from,to,wire:edge.wire,len:edge.len,price:Math.round((80000+edge.len*22000)/1000)*1000,days:Math.ceil(4+edge.len/10)});
  }
  if(kind==='station'){
    if(p.builds.some(x=>x.kind==='station'&&x.from===from))return bad('V tomto meste už máte objednanú alebo hotovú stanicu.');
    return quote({kind,from,to:null,wire:false,len:0,price:railCities().includes(from)?180000:260000,days:5});
  }
  if(!Object.hasOwn(CITY,to)||from===to||!railCities().includes(from))return bad('Vyberte východiskovú stanicu pripojenú k sieti a iné cieľové mesto.');
  if(!railCities().includes(to)&&!p.builds.some(x=>x.kind==='station'&&x.from===to&&x.done))return bad('V cieľovom meste najprv dokončite výstavbu stanice.');
  if(railGraph().get(from).some(x=>x.to===to)||p.builds.some(x=>x.kind==='track'&&((x.from===from&&x.to===to)||(x.from===to&&x.to===from))))return bad('Priamy úsek už existuje alebo sa stavia.');
  const r=route(from,to),len=Math.round(r.len);
  if(!Number.isFinite(len)||len<5||len>350||r.ferries?.length)return bad('Modelový úsek musí mať 5–350 km bez trajektu.');
  return quote({kind,from,to,wire:!!wire,len,price:Math.round((120000+len*(wire?48000:32000))/1000)*1000,days:Math.ceil(5+len/8)});
}
function railBuild(kind,from,to,wire,price,crewId=null){
  const p=railwayState(),q=railBuildQuote(kind,from,to,wire,crewId);if(q.error)return q.error;
  if(q.price!==price)return 'Cena sa zmenila, prepočítajte ponuku.';
  if(S.money<q.price)return 'Nedostatok financií.';
  post('nakup','Železničná výstavba – '+cn(q.from)+(q.to?' → '+cn(q.to):''),-q.price);
  p.builds.push({...q,id:nid(),start:S.t,end:S.t+q.days*1440,done:false});return '';
}
function railHireWorks(){
  const p=railwayState();if(!p.licensed||p.works.length>=12||S.money<12000)return 'Vyžaduje sa licencia, voľná kapacita a 12 000 €.';
  post('mzdy','Nábor železničnej stavebnej čaty',-12000);p.works.push({id:nid(),name:'Stavebná čata '+(p.works.length+1),wage:18000});return '';
}
function railFireWorks(id){
  const p=railwayState();if(!p.works.some(x=>x.id===id)||(p.builds.some(x=>x.crewId===id&&!x.done)||p.tenders.some(x=>x.crewId===id&&!x.done)))return 'Čata je obsadená alebo neexistuje.';
  p.works=p.works.filter(x=>x.id!==id);return '';
}
const railEdgeKey=(a,b)=>[a,b].sort().join('|');
function railEdgeCapacity(a,b){return (S?.railway?.builds||[]).some(x=>x.kind==='double'&&x.done&&railEdgeKey(x.from,x.to)===railEdgeKey(a,b))?2:1;}
function railPath(stops,traction){
  if(!Array.isArray(stops)||stops.length<2||stops.length>8||new Set(stops).size!==stops.length)return null;
  let cities=[],cum=[],len=0;
  for(let i=1;i<stops.length;i++){const r=railRoute(stops[i-1],stops[i],traction);if(!r)return null;
    const skip=i===1?0:1;cities.push(...r.cities.slice(skip));cum.push(...r.cum.slice(skip).map(v=>v+len));len+=r.len;
  }
  if(new Set(cities).size!==cities.length)return null;
  return {cities,cum,len,traction,pts:cities.map(railPoint)};
}
function railSections(job){
  if(Array.isArray(job.sections))return job.sections;
  // Staršie uloženie: konzervatívne blokovať dotknuté úseky po celý zvyšok jazdy.
  return job.route.cities.slice(1).map((b,i)=>({from:job.route.cities[i],to:b,start:job.depart,end:job.travelEnd,track:0}));
}
function railSchedule(r,speed,start,stops=[],dwell=0){
  const p=railwayState(),sections=[],booked=p.jobs.flatMap(railSections).filter(x=>x.end+5>S.t);
  let t=start,drive=0,rest=0,wait=0,drivenSinceRest=0;
  for(let i=1;i<r.cities.length;i++){
    const from=r.cities[i-1],to=r.cities[i],distance=r.cum[i]-r.cum[i-1],duration=Math.max(1,Math.ceil(distance/speed*60*1.35));
    if(drivenSinceRest+duration>540&&drivenSinceRest){t+=660;rest+=660;drivenSinceRest=0;}
    const earliest=t,capacity=railEdgeCapacity(from,to),matches=booked.filter(x=>railEdgeKey(x.from,x.to)===railEdgeKey(from,to));
    let best=null;
    for(let track=0;track<capacity;track++){
      let begin=earliest;
      for(const x of matches.filter(x=>(x.track||0)===track).sort((a,b)=>a.start-b.start)){
        if(begin>=x.end+5)continue;if(begin+duration+5<=x.start)break;begin=x.end+5;
      }
      if(!best||begin<best.start)best={start:begin,end:begin+duration,track};
    }
    wait+=best.start-earliest;sections.push({...best,from,to,distance,km0:r.cum[i-1],km1:r.cum[i]});t=best.end;drive+=duration;drivenSinceRest+=duration;
    if(i<r.cities.length-1&&stops.includes(to))t+=dwell;
  }
  return {sections,depart:sections[0].start,travelEnd:t,movement:drive,rest,wait};
}
function railTimetable(job){
  const ss=railSections(job),stops=job.stops||[job.from,job.to];
  return stops.map((city,i)=>({city,arrive:i?ss.find(x=>x.to===city)?.end:null,depart:i<stops.length-1?ss.find(x=>x.from===city)?.start:null}));
}
function railAssetLocked(kind,id,except=null){return (S?.railway?.shunts||[]).some(x=>x.end>S.t&&(kind==='loco'?x.loco===id:kind==='wagon'?x.wagons.includes(id):false))||(S?.railway?.lines||[]).some(x=>x.id!==except&&(kind==='loco'?x.loco===id:kind==='crew'?railLineCrew(x).includes(id):x.wagons.includes(id)))||(S?.integrated?.chains||[]).some(x=>x.id!==except&&['pickup','load','rail'].includes(x.stage)&&(kind==='loco'?x.loco===id:kind==='crew'?x.driver===id:x.wagons.includes(id)));}

function railLicense(){
  const p=railwayState();if(p.licensed)return 'Železničná licencia už bola získaná.';
  if(S.money<D.RAIL_LICENSE)return 'Nedostatok financií.';
  post('ostatne','Herná železničná licencia',-D.RAIL_LICENSE);p.licensed=true;railRefresh();return '';
}
function railBuy(kind,model,city,count=1){
  const p=railwayState(),catalog=kind==='loco'?D.RAIL_LOCOS:kind==='wagon'?D.RAIL_WAGONS:null,m=catalog&&Object.hasOwn(catalog,model)&&catalog[model];
  if(!p.licensed)return 'Najprv získajte licenciu.';
  if(!m||!railCities().includes(city)||!Number.isInteger(count)||count<1||count>(kind==='loco'?1:20))return 'Neplatný nákup.';
  const stock=kind==='loco'?p.locos:p.wagons;
  if(stock.length+count>(kind==='loco'?80:800))return 'Dosiahli ste limit vozidlového parku.';
  if(S.money<m.price*count)return 'Nedostatok financií.';
  post('nakup','Železnica – '+m.n+' × '+count,-m.price*count);
  for(let i=0;i<count;i++)stock.push({id:nid(),model,city,km:0,serviceKm:0,price:m.price,job:null,serviceUntil:0});
  return '';
}
function railHire(city){
  const p=railwayState();if(!p.licensed||!railCities().includes(city))return 'Vyžaduje sa licencia a železničný terminál.';
  if(p.crew.length>=120)return 'Dosiahli ste limit rušňovodičov.';
  if(S.money<D.RAIL_HIRE)return 'Nedostatok financií.';
  post('mzdy','Nábor rušňovodiča',-D.RAIL_HIRE);
  p.crew.push({id:nid(),name:D.FIRST_M[rint(0,D.FIRST_M.length-1)]+' '+D.LAST_M[rint(0,D.LAST_M.length-1)],city,job:null,ready:S.t});return '';
}
function railFire(id){
  const p=railwayState(),d=p.crew.find(x=>x.id===id);if(!d||d.job||d.transfer||railAssetLocked('crew',id))return 'Rušňovodič nie je voľný.';
  p.crew=p.crew.filter(x=>x!==d);return '';
}
function railAssetValue(x){if(x.rent)return 0;return Math.round(x.price*Math.max(.2,1-(x.km||0)/900000));}
function railwayValue(){const p=S.railway;return p?[...p.locos,...p.wagons].reduce((a,x)=>a+railAssetValue(x),0)+(p.builds||[]).reduce((a,x)=>a+x.price,0)+(p.workMachines||[]).reduce((a,x)=>a+x.price,0):0;}
function railSell(kind,id){
  const p=railwayState(),stock=kind==='loco'?p.locos:kind==='wagon'?p.wagons:null,x=stock?.find(x=>x.id===id);
  if(!x||x.rent||x.job||x.serviceUntil>S.t||railAssetLocked(kind,id))return 'Predať možno len voľnú techniku mimo servisu a pravidelnej linky.';
  post('predaj','Predaj železničnej techniky #'+id,railAssetValue(x));stock.splice(stock.indexOf(x),1);return '';
}
function railAutomation(){
  const p=railwayState(),month=monthKey(S.t);
  const a=p.automation??={enabled:false,maintenance:true,limit:20000,month,spent:0,minimum:500,runs:0,notes:[]};
  if(a.month!==month){a.month=month;a.spent=0;a.runs=0;}
  return a;
}
function setRailAutomation(enabled,maintenance,limit,minimum){
  const a=railAutomation();
  if(typeof enabled!=='boolean'||typeof maintenance!=='boolean'||![limit,minimum].every(x=>Number.isSafeInteger(x)&&x>=0))
    return 'Zadajte celé nezáporné sumy.';
  if(limit<a.spent)return 'Limit nemôže byť nižší ako čerpanie v tomto mesiaci.';
  Object.assign(a,{enabled,maintenance,limit,minimum,notes:[]});return '';
}
function railCareQuote(x,wagon=false){
  const depot=railwayState().builds.some(b=>b.kind==='depot'&&b.done&&b.from===x.city);
  const mechanics=depot?Math.min(3,officeDuty('mechanik').length):0;
  const base=wagon?D.RAIL_WAGONS[x.model].price*.035:D.RAIL_LOCOS[x.model].serviceCost;
  const price=logServicePrice('rail',x.city,Math.round(base*(depot?.7:1)*(1-.08*mechanics)));
  return {depot,price,duration:Math.round((wagon?360:720)*(depot?.5:1)*(1-.1*mechanics))};
}
function railServiceCost(l){return railCareQuote(l).price;}
function railService(id){return railCare(id,false);}
function railCare(id,wagon){
  const p=railwayState(),x=(wagon?p.wagons:p.locos).find(x=>x.id===id);
  if(!x||x.job||x.serviceUntil>S.t)return 'Technika nie je voľná.';
  const q=railCareQuote(x,wagon);
  if(S.money<q.price)return 'Nedostatok financií.';
  logUsePart('rail',x.city);post('servis',(wagon?'Údržba železničného vozňa #':'Servis rušňa #')+id,-q.price);
  x.serviceUntil=S.t+q.duration;return '';
}
function railPreventive(p){
  const a=railAutomation(),threshold=garageAvailable().length ? .90 : .95;
  a.serviceNote='';
  const candidates=[];
  for(const wagon of [false,true])for(const x of wagon?p.wagons:p.locos){
    if(x.job||x.serviceUntil>S.t||x.rent&&x.rent.until<=S.t)continue;
    const max=wagon?RAIL_WAGON_INTERVAL:D.RAIL_LOCOS[x.model].serviceKm;
    const line=p.lines.find(l=>wagon?l.wagons.includes(x.id):l.loco===x.id);
    if(railAssetLocked(wagon?'wagon':'loco',x.id,line?.id))continue;
    const q=railCareQuote(x,wagon);
    // Mimo vlastného depa ostáva výslovná voľba servisu na konkrétnej linke.
    if(!(a.maintenance&&q.depot)&&!line?.autoService)continue;
    if(x.rent&&S.t+q.duration>x.rent.until)continue;
    let required=false;
    if(line&&!line.paused&&!line.closing){
      const l=p.locos.find(y=>y.id===line.loco);if(!l||l.job||l.city!==x.city)continue;
      const stops=line.stops||[line.from,line.to];
      const route=railPath(l.city===line.from?stops:stops.slice().reverse(),D.RAIL_LOCOS[l.model].traction);
      required=!!route&&x.serviceKm+route.len>max;
      if(S.t+q.duration>line.next&&!required)continue;
    }
    if(!required&&(x.serviceKm||0)<max*(line?.autoService ? .90 : threshold))continue;
    candidates.push({x,wagon,q,required,ratio:x.serviceKm/max});
  }
  candidates.sort((a,b)=>Number(b.required)-Number(a.required)||b.ratio-a.ratio);
  for(const {x,wagon,q} of candidates){
    const err=a.spent+q.price>a.limit?'Nedostatok v mesačnom limite.':railCare(x.id,wagon);
    if(err){a.serviceNote||='#'+x.id+' · '+err;continue;}
    a.spent+=q.price;
    emit('info','Železnica · servis #'+x.id+' do '+fmtT(x.serviceUntil)+' · '+q.price+' €.');
  }
}
function railAutoDispatch(p){
  const a=railAutomation();if(!a.enabled)return;
  a.notes=[];
  const free=(x,kind)=>!x.job&&!(x.serviceUntil>S.t)&&(!x.rent||x.rent.until>S.t)&&!railAssetLocked(kind,x.id);
  for(const l of p.locos){
    if(D.RAIL_LOCOS[l.model].unit||!free(l,'loco'))continue;
    const note=text=>a.notes.push('#'+l.id+' · '+cn(l.city)+' · '+text);
    const d=p.crew.find(x=>x.city===l.city&&!x.transfer&&x.ready<=S.t&&free(x,'crew'));
    if(!d){note('Chýba odpočinutý rušňovodič.');continue;}
    const stock=p.wagons.filter(w=>w.city===l.city&&free(w,'wagon')).sort((a,b)=>(a.serviceKm||0)-(b.serviceKm||0));
    let best=null,reason='Chýba náklad alebo vhodné vagóny.';
    for(const o of p.offers){
      if(o.from!==l.city||o.exp<=S.t)continue;
      const count=Math.ceil(o.tonnes/D.RAIL_WAGONS[o.model].capacity);
      const cars=stock.filter(w=>w.model===o.model).slice(0,count);
      if(!count||cars.length<count)continue;
      const ids=cars.map(w=>w.id),q=railQuote(o.id,l.id,d.id,ids);
      if(q.error){reason=q.error;continue;}
      if(q.margin<a.minimum||q.margin<=0){reason='Výnos po nákladoch je príliš nízky.';continue;}
      if(q.cost>S.money){reason='Chýbajú peniaze na jazdu.';continue;}
      if([l,...cars].some(x=>x.rent&&x.rent.until<q.arrive)){reason='Nájom skončí pred príchodom.';continue;}
      const score=q.margin/(q.arrive-S.t+660);
      if(!best||score>best.score)best={score,o,q,ids};
    }
    if(!best){note(reason);continue;}
    const {o,q,ids}=best,err=railDispatch(o.id,l.id,d.id,ids,null,q.cost);
    if(err){note(err);continue;}
    a.runs++;a.last={t:S.t,loco:l.id,from:l.city,to:o.to,margin:q.margin};
    emit('info','Železničný dispečer · #'+l.id+' → '+cn(o.to)+' · '+o.tonnes+' t.');
  }
}
function railRefresh(){
  const p=railwayState(),day=Math.floor(S.t/1440);
  if(!p.licensed||p.day===day)return;
  p.day=day;p.offers=[];
  const cities=railCities();for(const from of cities){
    const paths=railGraph().get(from),near=paths[day%paths.length].to;
    const far=cities[(cities.indexOf(from)+9+day%17)%cities.length];
    const dests=[near,far].filter((x,i,a)=>x!==from&&a.indexOf(x)===i);
    for(const to of dests)for(const model of Object.keys(D.RAIL_WAGONS).filter(k=>D.RAIL_WAGONS[k].capacity>0)){
      const r=railRoute(from,to);if(!r)continue;
      const tonnes=model==='bulk'?168: model==='covered'?165:180;
      // Spotová cena pokrýva trať, manipuláciu a trakciu; zohľadňuje dĺžku aj obtiažnosť.
      const pay=Math.round((1200+tonnes*5+r.len*(4.6+tonnes*.018))*diff().price/10)*10;
      p.offers.push({id:nid(),from,to,model,tonnes,pay,client:cn(from)+' Cargo',exp:(day+1)*1440});
    }
  }
}
function railQuote(offerId,locoId,driverId,wagonIds,destination,lineId=null,options={}){
  const p=railwayState(),l=p.locos.find(x=>x.id===locoId),d=p.crew.find(x=>x.id===driverId);
  const o=options.freight||(offerId==null?null:p.offers.find(x=>x.id===offerId&&x.exp>S.t));
  const error=message=>({error:message});
  if(!p.licensed)return error('Vyžaduje sa železničná licencia.');
  if(offerId!=null&&!o)return error('Ponuka už nie je dostupná.');
  if(!l||l.job||l.serviceUntil>S.t||l.rent&&l.rent.until<=S.t||railAssetLocked('loco',locoId,lineId))return error('Vyberte voľný rušeň.');
  if(!d||d.job||d.transfer||d.ready>S.t||d.city!==l.city||railAssetLocked('crew',driverId,lineId))return error('Vyberte odpočinutého rušňovodiča v rovnakom termináli.');
  if(o&&o.from!==l.city)return error('Rušeň sa musí nachádzať v nakladacom termináli.');
  if(!Array.isArray(wagonIds)||wagonIds.length>20||new Set(wagonIds).size!==wagonIds.length)return error('Neplatná súprava.');
  const wagons=wagonIds.map(id=>p.wagons.find(w=>w.id===id));
  if(wagons.some(w=>!w||w.job||w.serviceUntil>S.t||w.rent&&w.rent.until<=S.t||w.city!==l.city||railAssetLocked('wagon',w.id,lineId)||o&&w.model!==o.model))return error('Vagóny musia byť voľné, v rovnakom termináli a vhodné pre náklad.');
  const m=D.RAIL_LOCOS[l.model],tonnes=o?.tonnes||0,to=o?.to||destination,stops=[l.city,...(options.via||[]),to],r=railPath(stops,m.traction);
  if(m.unit&&(o||wagons.length))return error('Motorová alebo elektrická jednotka neťahá náklad ani samostatné vozne.');
  if(!r)return error('Pre tento typ trakcie nie je dostupná trať.');
  const capacity=wagons.reduce((a,w)=>a+D.RAIL_WAGONS[w.model].capacity,0);
  const mass=m.empty+tonnes+wagons.reduce((a,w)=>a+D.RAIL_WAGONS[w.model].tare,0);
  if(capacity<tonnes)return error('Nedostatočná nosnosť vagónov.');
  if(mass>m.mass)return error('Prekročená prípustná hmotnosť vlaku.');
  if(l.serviceKm+r.len>m.serviceKm)return error('Pred jazdou je potrebný servis rušňa.');
  if(wagons.some(w=>(w.serviceKm||0)+r.len>RAIL_WAGON_INTERVAL))return error('Pred jazdou je potrebný servis vozňa.');
  const handling=o?90:15,feeder=options.feeder||null;
  const schedule=railSchedule(r,m.speed,S.t+handling+(feeder?.before||0),stops,options.dwell||0);
  const arrive=schedule.travelEnd+handling+(feeder?.after||0);
  const energy=Math.round(r.len*(m.kmCost+mass*.002)),fees=Math.round(r.len*1.65+180),owned=[l.city,to].filter(c=>p.builds.some(x=>x.kind==='station'&&x.done&&x.from===c)).length,baseTerminal=Math.round((o?tonnes*2.7+200:100)*(1-owned*.15)*(p.builds.some(x=>x.kind==='upgrade'&&x.done&&[l.city,to].includes(x.from)) ? 0.85 : 1));
  const bays=offerId==null||feeder?[]:freightPlan('rail',l.city,to,tonnes,{start:S.t,end:S.t+handling},{start:arrive-handling,end:arrive},baseTerminal);
  const terminal=baseTerminal-freightSaving(bays),cost=energy+fees+terminal+(feeder?.cost||0);
  return {bays,route:r,stops,...schedule,tonnes,capacity,mass,energy,fees,terminal,cost,pay:o?.pay||0,arrive,handling,margin:(o?.pay||0)-cost,from:l.city,to,wagons:wagonIds.slice(),feeder};
}
function railDispatch(offerId,locoId,driverId,wagonIds,destination,expectedCost){
  const p=railwayState(),q=railQuote(offerId,locoId,driverId,wagonIds,destination);if(q.error)return q.error;
  if(expectedCost!==q.cost)return 'Cena sa zmenila, prepočítajte ponuku.';
  if(S.money<q.cost)return 'Nedostatok financií na prevádzku vlaku.';
  const o=offerId==null?null:p.offers.find(x=>x.id===offerId);return railStartJob(q,locoId,driverId,o);
}
function railStartJob(q,locoId,driverId,o=null){
  const p=railwayState(),id=nid();
  bookFreight(q.bays);
  post('palivo','Trakcia vlaku #'+id,-q.energy);post('myto','Železničná dopravná cesta #'+id,-q.fees);post('ostatne','Terminál a manipulácia #'+id,-q.terminal);if(q.feeder?.cost)post('subdodavky','Cestný zvoz a rozvoz vlaku #'+id,-q.feeder.cost);
  const job={...q,id,loco:locoId,driver:driverId,client:o?.client||null,model:o?.model||null,start:S.t,status:'running',invoice:null};
  p.jobs.push(job);
  p.locos.find(x=>x.id===locoId).job=id;p.crew.find(x=>x.id===driverId).job=id;
  for(const w of p.wagons)if(q.wagons.includes(w.id))w.job=id;
  if(o)p.offers=p.offers.filter(x=>x!==o);return '';
}
const RAIL_PASS_TYPES={regional:{name:'Regionálny vlak',fare:.105,dwell:5},express:{name:'Rýchlik',fare:.145,dwell:8},international:{name:'Medzinárodný vlak',fare:.17,dwell:12}};
function railPassengerQuote(locoId,driverId,ids,to,lineId=null,options={}){
  const p=railwayState(),bad=error=>({error}),l=p.locos.find(x=>x.id===locoId),m=D.RAIL_LOCOS[l?.model],type=options.type||'regional',spec=RAIL_PASS_TYPES[type];
  if(!spec||!m||!Array.isArray(ids)||ids.length>8||ids.some(id=>{const w=p.wagons.find(w=>w.id===id),v=D.RAIL_WAGONS[w?.model];return !v||!(v.seats||v.passenger);}))return bad('Vyberte osobný vlak a najviac 8 osobných vozňov.');
  const seats=(m.seats||0)+ids.reduce((n,id)=>n+(D.RAIL_WAGONS[p.wagons.find(w=>w.id===id).model].seats||0),0);
  if(!seats||m.unit&&ids.length)return bad('Súprava musí mať miesta pre cestujúcich; jednotka jazdí samostatne.');
  const via=options.via||[];
  if(!Array.isArray(via)||via.length>6)return bad('Najviac šesť medzistaníc.');
  if(type==='international'&&new Set([l.city,...via,to].map(countryOf)).size<2)return bad('Medzinárodný vlak musí prekročiť hranicu.');
  const q=railQuote(null,locoId,driverId,ids,to,lineId,{via,dwell:spec.dwell});if(q.error)return q;
  if(q.movement>540||q.travelEnd-q.depart>720)return bad('Osobná linka s jedným rušňovodičom môže trvať najviac 9 hodín jazdy a 12 hodín vrátane čakania.');
  const dining=ids.some(id=>p.wagons.find(w=>w.id===id).model==='dining'),beds=ids.reduce((sum,id)=>sum+(p.wagons.find(w=>w.id===id).model==='sleeper'?36:0),0);
  let passengers=0,pay=0;const segments=[];
  for(let i=1;i<q.stops.length;i++){
    const from=q.stops[i-1],to=q.stops[i],len=q.route.cum[q.route.cities.indexOf(to)]-q.route.cum[q.route.cities.indexOf(from)];
    const pop=Math.min(CITY[from].pop||20,CITY[to].pop||20),n=Math.min(seats,Math.max(20,Math.round(45+Math.sqrt(pop)*12+len*.35)));
    const fare=money2(2.5+len*spec.fare),extra=money2((dining?n*1.2:0)+Math.min(beds,n)*Math.min(15,len*.045));
    passengers+=n;pay+=money2(n*fare+extra);segments.push({from,to,len,passengers:n,fare,extra});
  }
  return {...q,passengers,seats,fare:segments[0].fare,segments,pay:money2(pay),margin:money2(pay-q.cost),passenger:true,lineId,type};
}
function railPassengerDispatch(locoId,driverId,ids,to,expectedCost,options={}){
  const q=railPassengerQuote(locoId,driverId,ids,to,null,options);if(q.error)return q.error;
  if(q.cost!==expectedCost)return 'Cena sa zmenila, prepočítajte ponuku.';
  if(S.money<q.cost)return 'Nedostatok financií.';
  return railStartJob(q,locoId,driverId);
}
function railRegisterLine(q,locoId,driverId,ids,hour,expectedCost,extra={}){
  const p=railwayState();if(q.error)return q.error;
  if(!Number.isInteger(hour)||hour<0||hour>23||q.cost!==expectedCost)return 'Neplatný čas alebo zmenená cena.';
  if(q.arrive-S.t+660>1440)return 'Denná linka potrebuje aj čas na odpočinok rušňovodiča.';
  if(S.money<q.cost||p.lines.length>=40)return 'Nedostatok financií alebo kapacity liniek.';
  const delta=(hour*60-minOfDay(S.t)+1440)%1440||1440;
  p.lines.push({id:nid(),loco:locoId,driver:driverId,wagons:ids.slice(),from:q.from,to:q.to,stops:q.stops.slice(),hour,next:S.t+delta,runs:0,passengers:0,tonnes:0,earned:0,missed:0,reason:'',...extra});return '';
}
function railOpenLine(locoId,driverId,ids,to,hour,expectedCost,options={}){
  const q=railPassengerQuote(locoId,driverId,ids,to,null,options);
  return railRegisterLine(q,locoId,driverId,ids,hour,expectedCost,{type:options.type||'regional'});
}
function railFreightQuote(locoId,driverId,ids,to,model,tonnes,lineId=null){
  const p=railwayState(),l=p.locos.find(x=>x.id===locoId),m=D.RAIL_WAGONS[model];
  if(!l||!m?.capacity||!Number.isInteger(tonnes)||tonnes<1||tonnes>1000)return {error:'Neplatný náklad.'};
  const r=railRoute(l.city,to,D.RAIL_LOCOS[l.model].traction);if(!r)return {error:'Nedostupná trať.'};
  const pay=Math.round((1200+tonnes*5+r.len*(4.6+tonnes*.018))*diff().price*1.07/10)*10;
  const order={from:l.city,to,model,tonnes,pay,client:cn(l.city)+' Cargo – pravidelný kontrakt'};
  const q=railQuote(null,locoId,driverId,ids,to,lineId,{freight:order});return q.error?q:{...q,order,lineId,freight:true};
}
function railOpenFreightLine(locoId,driverId,ids,to,model,tonnes,hour,weeks,expectedCost){
  if(![4,13,26,52].includes(weeks))return 'Neplatná dĺžka kontraktu.';
  const q=railFreightQuote(locoId,driverId,ids,to,model,tonnes);
  return railRegisterLine(q,locoId,driverId,ids,hour,expectedCost,{freight:true,model,load:tonnes,weeks,until:S.t+weeks*7*1440});
}
function railIntermodalQuote(offerId,locoId,driverId,ids,pickup,delivery){
  const o=railwayState().offers.find(x=>x.id===offerId&&x.exp>S.t);if(!o||o.model!=='container')return {error:'Vyberte kontajnerovú prepravu.'};
  const road=(a,b)=>{if(!CITY[a]||!CITY[b])return null;if(a===b)return 0;const r=route(a,b);return !Number.isFinite(r.len)||r.len>200||r.ferries?.length?null:Math.round(r.len);};
  const a=road(pickup,o.from),b=road(o.to,delivery);if(a==null||b==null||!(a+b))return {error:'Cestný zvoz alebo rozvoz musí byť 1–200 km bez trajektu.'};
  const trucks=Math.ceil(o.tonnes/22),cost=Math.round(trucks*(75+(a+b)*1.5)),before=a?Math.ceil(60+a/48*60):0,after=b?Math.ceil(60+b/48*60):0,feeder={pickup,delivery,km:a+b,trucks,cost,before,after};
  const q=railQuote(offerId,locoId,driverId,ids,o.to,null,{feeder});return q.error?q:{...q,pay:q.pay+Math.round(cost*1.15),margin:q.pay+Math.round(cost*1.15)-q.cost};
}
function railIntermodalDispatch(offerId,locoId,driverId,ids,pickup,delivery,expectedCost){
  const q=railIntermodalQuote(offerId,locoId,driverId,ids,pickup,delivery);if(q.error)return q.error;
  if(q.cost!==expectedCost||S.money<q.cost)return 'Zmenená cena alebo nedostatok financií.';
  return railStartJob(q,locoId,driverId,railwayState().offers.find(x=>x.id===offerId));
}
function railCloseLine(id){
  const p=railwayState(),line=p.lines.find(x=>x.id===id);if(!line)return 'Linka neexistuje.';
  if(p.jobs.some(j=>j.lineId===id))line.closing=true;else p.lines=p.lines.filter(x=>x!==line);return '';
}
function railLineCrew(line){return Array.isArray(line.crewIds)&&line.crewIds.length?line.crewIds:[line.driver];}
function railLineSettings(id,crewIds,hours,autoTransfer=false,autoService=false,paused=false){
  const p=railwayState(),line=p.lines.find(x=>x.id===id);
  if(!line||line.closing)return 'Linka nie je dostupná.';
  if(!Array.isArray(crewIds)||!crewIds.length||crewIds.length>6||new Set(crewIds).size!==crewIds.length||![6,8,12,24].includes(hours))return 'Vyberte 1–6 rušňovodičov a platný interval.';
  if(hours<24&&crewIds.length<2)return 'Kratší interval vyžaduje aspoň dvoch rušňovodičov.';
  const active=p.jobs.find(j=>j.lineId===id);
  if(active&&!crewIds.includes(active.driver))return 'Aktuálne jazdiaceho rušňovodiča nemožno odobrať.';
  if(crewIds.some(i=>{const d=p.crew.find(x=>x.id===i);return !d||d.job&&d.job!==active?.id||railAssetLocked('crew',i,id)||d.transfer&&!railLineCrew(line).includes(i);}))return 'Niektorý rušňovodič je obsadený alebo na inej linke.';
  const old=line.interval||1440,wasPaused=!!line.paused;
  line.crewIds=crewIds.slice();line.driver=crewIds[0];line.interval=hours*60;line.autoTransfer=!!autoTransfer;line.autoService=!!autoService;line.paused=!!paused;
  if(old!==line.interval||wasPaused&&!line.paused){line.next=Math.max(S.t+1,active?.arrive||0);const phase=(line.hour||0)*60;line.next+=((phase-line.next%line.interval)%line.interval+line.interval)%line.interval;}
  line.reason=line.paused?'Pozastavená – súprava a personál zostávajú rezervované.':'';
  return '';
}
function railLinePrepare(p,line,l,to,via){
  if(l.job||line.paused||line.closing)return;
  const drivers=railLineCrew(line).map(id=>p.crew.find(d=>d.id===id)).filter(Boolean);
  if(line.autoTransfer&&!drivers.some(d=>!d.job&&(d.city===l.city&&!d.transfer||d.transfer?.to===l.city)&&d.ready<=line.next)&&!drivers.some(d=>d.transfer?.to===l.city)){
    const local=drivers.filter(d=>d.city===l.city&&!d.transfer&&!d.job).sort((a,b)=>a.ready-b.ready)[0];
    const candidates=drivers.filter(d=>d.city!==l.city&&!d.job&&!d.transfer).map(d=>({d,r:railRoute(d.city,l.city)})).filter(x=>x.r).map(x=>({...x,ready:Math.max(x.d.ready,S.t+Math.ceil(x.r.len/80*60+45)+660)})).sort((a,b)=>a.ready-b.ready||a.r.len-b.r.len);
    const best=candidates[0];if(best&&(!local||best.ready<local.ready)&&best.ready<=line.next)railCrewTransferForLine(best.d.id,l.city,line.id);
  }

}
function tickRailLines(p){
  for(const x of p.lines.slice()){
    if(x.until&&x.until<=S.t)x.closing=true;
    if(x.closing){if(!p.jobs.some(j=>j.lineId===x.id))p.lines=p.lines.filter(l=>l!==x);continue;}
    if(x.paused)continue;
    const l=p.locos.find(l=>l.id===x.loco),forward=l?.city===x.from,to=forward?x.to:x.from,stops=x.stops||[x.from,x.to],via=(forward?stops:stops.slice().reverse()).slice(1,-1),interval=x.interval||1440;
    if(l&&(S.t%15===0||x.next<=S.t)&&(x.autoTransfer||x.autoService))railLinePrepare(p,x,l,to,via);
    if(x.next>S.t)continue;
    x.next+=Math.max(1,Math.floor((S.t-x.next)/interval)+1)*interval;
    const drivers=railLineCrew(x).map(id=>p.crew.find(d=>d.id===id)).filter(d=>d&&!d.job&&!d.transfer&&d.city===l?.city&&d.ready<=S.t).sort((a,b)=>(a.id===x.lastDriver)-(b.id===x.lastDriver)||a.ready-b.ready||a.id-b.id);
    const d=drivers[0];
    if(!d||!l||l.job){x.missed++;x.reason=l?.job?'Súprava ešte jazdí.':'V termináli nie je odpočinutý rušňovodič.';continue;}
    const q=x.freight?railFreightQuote(x.loco,d.id,x.wagons,to,x.model,x.load,x.id):railPassengerQuote(x.loco,d.id,x.wagons,to,x.id,{type:x.type||'regional',via});
    if(q.error||S.money<q.cost||q.arrive-S.t+(railLineCrew(x).length===1?660:0)>interval){x.missed++;x.reason=q.error||(S.money<q.cost?'Nedostatok financií.':'Jazda sa nezmestí do intervalu vrátane potrebného odpočinku.');continue;}
    x.reason='';x.lastDriver=d.id;x.cost=(x.cost||0)+q.cost;railStartJob(q,x.loco,d.id,q.order||null);
  }
}
function railMapState(l){
  const j=S.railway?.jobs.find(x=>x.id===l.job);
  if(!j)return {p:railPoint(l.city),active:false,progress:0,cls:l.serviceUntil>S.t?'issue':'idle'};
  // Po každých najviac 9 hodinách modelovej jazdy nasleduje odpočinok.
  let elapsed=Math.max(0,S.t-j.depart),driven=0;
  while(elapsed>0&&driven<j.movement){const run=Math.min(540,j.movement-driven);driven+=Math.min(run,elapsed);elapsed-=run;if(elapsed<=0)break;elapsed-=660;}
  let distance=j.route.len*Math.min(1,driven/j.movement);if(j.sections){distance=0;for(const x of j.sections){if(S.t<x.start)break;if(S.t>=x.end){distance=x.km1;continue;}distance=x.km0+x.distance*(S.t-x.start)/(x.end-x.start);break;}}
  const progress=distance/j.route.len,p=along(j.route,distance);
  const a=along(j.route,Math.max(0,distance-1)),b=along(j.route,Math.min(j.route.len,distance+1));
  return {p,active:true,progress,cls:'job',path:j.route,dir:Math.atan2(b[1]-a[1],(b[0]-a[0])*Math.cos(p[1]*Math.PI/180)),job:j};
}
function railStatus(l){
  if(l.serviceUntil>S.t)return 'V servise';
  const j=S.railway?.jobs.find(x=>x.id===l.job);
  if(!j)return cn(l.city)+' · voľný';
  const sections=j.sections||[],next=sections.find(x=>x.start>S.t),moving=sections.some(x=>x.start<=S.t&&S.t<x.end);
  const phase=S.t<j.depart?(j.feeder?.before?'zvoz / príprava':'príprava / čakanie'):S.t>=j.travelEnd?(j.feeder?.after?'cestný rozvoz':'vykládka / ukončenie'):!moving&&next?'čaká v stanici '+cn(next.from):'na trase';
  return (j.passenger?'Osobný vlak · ':'')+cn(j.from)+' → '+cn(j.to)+' · '+phase;
}
function tickRailway(){
  if(!S.railway)return;const p=railwayState();
  for(const x of p.builds)if(!x.done&&S.t>=x.end){x.done=true;if(x.kind==='track'){p.day=-1;railGraphCache=null;}emit('ok','Dokončená železničná stavba: '+cn(x.from)+(x.to?' → '+cn(x.to):''));}
  if(p.crew.length)cost('mzdy',p.crew.length*D.RAIL_WAGE/30/1440);if(p.works.length)cost('mzdy',p.works.reduce((sum,c)=>sum+c.wage,0)/30/1440);
  if(p.locos.length)cost('poistenie',p.locos.length*1100/30/1440);
  for(const d of p.crew)if(d.transfer&&d.transfer.end<=S.t){d.city=d.transfer.to;d.transfer=null;}
  for(const m of p.workMachines)if(m.transfer&&m.transfer.end<=S.t){m.city=m.transfer.to;m.transfer=null;emit('ok','Železničný stroj #'+m.id+' dorazil do '+cn(m.city));}
  p.shunts=p.shunts.filter(x=>x.end>S.t);
  for(const l of [...p.locos,...p.wagons])if(l.serviceUntil&&l.serviceUntil<=S.t){l.serviceUntil=0;l.serviceKm=0;}
  for(const j of p.jobs.slice()){
    if(j.arrive>S.t)continue;
    const l=p.locos.find(x=>x.id===j.loco),d=p.crew.find(x=>x.id===j.driver);
    if(l){l.city=j.to;l.job=null;l.km+=j.route.len;l.serviceKm+=j.route.len;}
    if(d){d.city=j.to;d.job=null;d.ready=S.t+660;}
    for(const w of p.wagons)if(j.wagons.includes(w.id)){w.city=j.to;w.job=null;w.km+=j.route.len;w.serviceKm=(w.serviceKm||0)+j.route.len;}
    if(j.logId){const c=S.logistics.contracts.find(c=>c.id===j.logId);if(c&&c.stage==='train')c.stage='airReady';p.tonnes+=j.tonnes;p.done++;}
    else if(j.chainId){chainRailDone(j);p.tonnes+=j.tonnes;p.done++;}
    else if(j.passenger){post('trzby-vlaky','Cestovné lístky '+cn(j.from)+' – '+cn(j.to),j.pay);p.passengers+=j.passengers;const line=p.lines.find(x=>x.id===j.lineId);if(line){line.runs++;line.passengers+=j.passengers;line.earned=(line.earned||0)+j.pay;}}
    else if(j.pay){j.invoice=invoiceIssue({client:j.client,payer:'A',terms:30},j.pay,'Železničná preprava '+cn(j.from)+' – '+cn(j.to)).id;p.done++;p.tonnes+=j.tonnes;const line=p.lines.find(x=>x.id===j.lineId);if(line){line.runs++;line.tonnes=(line.tonnes||0)+j.tonnes;line.earned=(line.earned||0)+j.pay;}}
    p.km+=j.route.len;j.status='done';j.done=S.t;p.history.unshift(j);p.history=p.history.slice(0,100);p.jobs=p.jobs.filter(x=>x!==j);
    emit('ok','Vlak #'+j.loco+' dorazil do '+cn(j.to)+'.'+(j.invoice?' Faktúra bola vystavená.':''));
  }
  if(p.licensed&&S.t%15===0)railPreventive(p);
  tickRailLines(p);tickRailTenders(p);if(p.licensed&&p.day!==Math.floor(S.t/1440))railRefresh();
  if(p.licensed&&S.t%30===0)railAutoDispatch(p);
}

/* ---------- Integrated Logistics 0.74 (local economy) ---------- */
const CHAIN_KEYS=[...QUARRY_GRADES,'gravel','sand','recycled','cement','bitumen','water','rebar','precast','soil','rubble'];
const RAIL_WAGON_INTERVAL=60000;
const CHAIN_MODELS={cement:'hopper',bitumen:'tank',water:'tank',rebar:'covered',precast:'covered'};
const CHAIN_TERMINAL_EQUIPMENT={crane:{n:'Portálový žeriav',price:145000,rate:65},stacker:{n:'Reachstacker',price:95000,rate:45}};
const integratedState=()=>{const p=S.integrated||(S.integrated={});p.chains??=[];p.sales??=[];p.history??=[];return p;};
const activeChain=x=>!['done','cancelled'].includes(x.stage);
function facilityCapacity(f){return D.FACILITY_TYPES[f.type]?.capacity*(f.type==='quarry'?1+.5*((f.quarryLevel||1)-1):f.type==='terminal'?(f.level||1):storageFacility(f)?1+.5*(f.city===S.company.hq?cLv('sklad'):branchCampusInfo(f.city).lv.sklad):1)+(f.own&&f.type==='warehouse'?yardEffects(yardLayout(f.city)).stock:0);}
function chainTerminalReserved(id){
  const transit=(S.logistics?.bays||[]).reduce((n,b)=>n+(b.terminal===id&&b.end>S.t?b.qty:0),0);
  return transit+(S.integrated?.chains||[]).filter(activeChain).reduce((n,x)=>n+(x.fromId===id&&['pickup','load'].includes(x.stage)?x.qty:0)+(x.toId===id?x.qty:0),0);
}
function chainIncoming(id){
  return (S?.integrated?.chains||[]).filter(x=>activeChain(x)&&x.destId===id).map(x=>({deliveryId:x.id,id,key:x.key,qty:x.qty,sid:x.sourceId,start:x.start,eta:Math.max(S.t,x.estimate||S.t),chain:true,stage:x.stage}));
}
function chainTerminalRate(f){return 35+Object.entries(f.equipment||{}).reduce((n,[k,v])=>n+(CHAIN_TERMINAL_EQUIPMENT[k]?.rate||0)*v,0);}
function chainBuildTerminal(city){
  if(!S.railway?.licensed||!isBase(city)||!railCities().includes(city))return 'Vyžaduje sa železničná licencia, pobočka a pripojené železničné mesto.';
  if(materialsState().owned.some(f=>f.type==='terminal'&&f.city===city))return 'Terminál v tomto meste už existuje.';
  const opt=D.FACILITY_TYPES.terminal;if(S.money<opt.price)return 'Nedostatok financií.';
  const f={id:nid(),type:'terminal',name:'Intermodálny terminál – '+cn(city),city,node:city,local:0,m:1,own:true,weekend:true,producing:false,investment:opt.price,level:1,equipment:{},buildStart:S.t,readyAt:S.t+opt.days*1440,handlingUntil:0};
  materialsState().owned.push(f);siteData(f);post('investicie-materialy','Výstavba – '+f.name,-opt.price);return '';
}
function chainTerminalInfo(){
  return materialsState().owned.filter(f=>f.type==='terminal').map(f=>({...siteInfo(f),level:f.level||1,rate:chainTerminalRate(f),reserved:chainTerminalReserved(f.id),equipment:{...f.equipment},handlingUntil:f.handlingUntil||0}));
}
function chainTerminalUpgrade(id){
  const f=materialSite(id);if(f?.type!=='terminal'||!f.own||f.readyAt>S.t||(f.level||1)>=3)return 'Terminál musí byť dokončený a mať voľnú úroveň.';
  if(chainTerminalReserved(f.id)>0||f.handlingUntil>S.t)return 'Najprv dokončite rozpracované prepravy.';
  const next=(f.level||1)+1,price=next*65000;if(S.money<price)return 'Nedostatok financií.';
  post('investicie-materialy','Rozšírenie – '+f.name,-price);f.investment+=price;f.level=next;f.buildStart=S.t;f.readyAt=S.t+4*1440;return '';
}
function chainTerminalEquipment(id,kind){
  const f=materialSite(id),m=Object.hasOwn(CHAIN_TERMINAL_EQUIPMENT,kind)?CHAIN_TERMINAL_EQUIPMENT[kind]:null;
  if(f?.type!=='terminal'||!f.own||f.readyAt>S.t||!m)return 'Vyberte dokončený terminál a vybavenie.';
  f.equipment||={};if((f.equipment[kind]||0)>=3)return 'Najviac tri zariadenia z jedného typu.';
  if(S.money<m.price)return 'Nedostatok financií.';
  post('investicie-materialy',m.n+' – '+f.name,-m.price);f.equipment[kind]=(f.equipment[kind]||0)+1;f.investment+=m.price;return '';
}
function chainSources(){return materialsState().owned.filter(f=>(!f.readyAt||f.readyAt<=S.t)&&facilityProducts(f).some(k=>CHAIN_KEYS.includes(k)&&availableMaterial(f,k)>=1)).map(siteInfo);}
function chainDestinations(terminalId,key){
  const t=materialSite(terminalId);if(t?.type!=='terminal')return [];
  return materialsState().owned.filter(f=>f!==t&&f.readyAt<=S.t&&D.FACILITY_TYPES[f.type]?.recipe?.[key]&&km(t.city,f.node)<=200).map(siteInfo);
}
function chainRoadOrder(from,to,key,n){
  return {title:'Integrovaná logistika – '+D.MATERIAL_PRODUCTS[key].n,client:'Interná logistika',from,to,eq:industryEquip(key),w:n,km:km(from,to),pay:0,dh:96,transportOnly:true};
}
function chainRoadOption(from,to,key,left){
  const options=[];
  for(const v of S.vehicles){
    const e=equipOf(v);if(!e.eq.includes(industryEquip(key))||e.pay<1)continue;
    const n=Math.min(left,Math.floor(e.pay*10)/10),o=chainRoadOrder(from,to,key,n);
    if(orderFit(v,o)||mkdVehicle(v))continue;
    for(const d of S.staff){
      if(driverFit(d,v,o)||mkdDriver(d))continue;
      const est=estimate(v,d,o),end=S.t+Math.ceil(est.time*1.35)+120;
      if(calendarGuard(calVehicleKeys(v.id,d.id),end)||homeOrderFit(v,d,o,{...est,time:end-S.t}))continue;
      options.push({vid:v.id,did:d.id,n,o,est,end});
    }
  }
  return options.sort((a,b)=>a.est.cost/a.n-b.est.cost/b.n||b.n-a.n)[0]||null;
}
function chainRailOptions(fromId,key){
  const t=materialSite(fromId),p=railwayState(),model=CHAIN_MODELS[key]||'bulk';if(t?.type!=='terminal')return {model,locos:[],drivers:[],wagons:[]};
  const free=(kind,x)=>!x.job&&!railAssetLocked(kind,x.id)&&!(x.serviceUntil>S.t)&&!(x.rent&&x.rent.until<=S.t);
  return {model,locos:p.locos.filter(x=>x.city===t.city&&!D.RAIL_LOCOS[x.model].unit&&free('loco',x)),drivers:p.crew.filter(x=>x.city===t.city&&x.ready<=S.t&&free('crew',x)),wagons:p.wagons.filter(x=>x.city===t.city&&x.model===model&&free('wagon',x))};
}
function chainExternalRoad(from,to,n){
  const r=route(from,to);if(!Number.isFinite(r.len)||r.len>200||r.ferries?.length)return null;
  if(from===to)return {cost:Math.round(n*1.2),duration:30};
  return {cost:Math.round(Math.ceil(n/22)*(55+r.len*1.8)),duration:Math.ceil(r.len/45*60+90)};
}
function chainQuote(sourceId,key,fromId,toId,destId,qty,loco,driver,wagonIds,pickMode='own',deliveryMode='own'){
  const bad=error=>({error}),source=materialSite(sourceId),from=materialSite(fromId),to=materialSite(toId),dest=destId?materialSite(destId):to,n=Number(qty);
  if(!source?.own||!from?.own||!to?.own||!dest?.own||from.type!=='terminal'||to.type!=='terminal'||from===to||source===to||source===dest)return bad('Vyberte vlastný zdroj a dva odlišné terminály.');
  if([source,from,to,dest].some(f=>f.readyAt>S.t)||!CHAIN_KEYS.includes(key)||!facilityProducts(source).includes(key)||!Number.isInteger(n)||n<1||n>500)return bad('Prevádzky musia byť dokončené; vyberte 1–500 t vhodného materiálu.');
  if(dest!==to&&!D.FACILITY_TYPES[dest.type]?.recipe?.[key])return bad('Cieľová výroba tento materiál nepoužíva.');
  if(!['own','external'].includes(pickMode)||!['own','external'].includes(deliveryMode))return bad('Neplatný režim cestnej dopravy.');
  if(availableMaterial(source,key)<n)return bad('Nedostatok voľných zásob zdroja.');
  const fromSpace=facilityCapacity(from)-totalSiteStock(from)-chainTerminalReserved(from.id)+(source===from?n:0);
  const toSpace=facilityCapacity(to)-totalSiteStock(to)-chainTerminalReserved(to.id);
  if(fromSpace<n||toSpace<n)return bad('Nedostatočná kapacita terminálov vrátane rezervovaného nákladu.');
  if(dest!==to&&facilityCapacity(dest)-totalSiteStock(dest)-industryIncoming(dest.id).reduce((a,b)=>a+b.qty,0)<n)return bad('Nedostatočná kapacita cieľovej výroby.');
  const pick=source===from?{cost:0,duration:0}:chainExternalRoad(source.node,from.city,n),delivery=to===dest?{cost:0,duration:0}:chainExternalRoad(to.city,dest.node,n);
  if(!pick||!delivery)return bad('Cestný úsek musí mať najviac 200 km a nesmie využívať trajekt.');
  if(source.node!==from.city&&pickMode==='own'&&!chainRoadOption(source.node,from.city,key,n))return bad('Pre zvoz nie je dostupný vhodný kamión a vodič; zvoľte externú dopravu.');
  if(to.city!==dest.node&&deliveryMode==='own'&&!S.vehicles.some(v=>equipOf(v).eq.includes(industryEquip(key))&&equipOf(v).pay>=1))return bad('Na rozvoz potrebujete vhodný typ vozidla.');
  const model=CHAIN_MODELS[key]||'bulk',o={from:from.city,to:to.city,model,tonnes:n,pay:0,client:'Interný presun'};
  const q=railQuote(null,loco,driver,wagonIds,to.city,null,{freight:o});if(q.error)return q;
  const handling=Math.ceil(n/chainTerminalRate(from)*60)+Math.ceil(n/chainTerminalRate(to)*60),fee=Math.round(n*2);
  const total=q.cost+pick.cost+delivery.cost+fee;
  return {error:S.money<total?'Nedostatok financií na predbežnú kalkuláciu.':'',sourceId:source.id,fromId:from.id,toId:to.id,destId:dest.id,key,qty:n,loco,driver,wagons:wagonIds.slice(),pickMode,deliveryMode,rail:q,pick,delivery,fee,total,estimate:q.arrive+pick.duration+delivery.duration+handling};
}
function chainStart(sourceId,key,fromId,toId,destId,qty,loco,driver,wagonIds,pickMode,deliveryMode,expected){
  const q=chainQuote(sourceId,key,fromId,toId,destId,qty,loco,driver,wagonIds,pickMode,deliveryMode);if(q.error)return q.error;
  if(q.total!==expected)return 'Cena sa zmenila, prepočítajte ponuku.';
  const p=integratedState();if(p.chains.filter(activeChain).length>=30)return 'Maximálne 30 rozpracovaných prepráv.';
  const source=materialSite(q.sourceId),stock=siteData(source);stock.stock[key]-=q.qty;stock.sold+=q.qty;
  siteRecord(source,'Rezervovaný výdaj na integrovanú prepravu',q.qty,0);
  post('ostatne','Manipulácia integrovaného nákladu',-q.fee);
  const {rail,pick,delivery,error,total,...fields}=q;
  p.chains.push({...fields,id:nid(),stage:'pickup',start:S.t,moved:source.id===q.fromId?q.qty:0,cost:q.fee,estimatedCost:total,roadJob:null,railJob:null,eta:null,reason:''});return '';
}
function chainRoadDone(j){
  const x=integratedState().chains.find(a=>a.id===j.chainId&&a.roadJob===j.id);
  if(!x||!['pickup','delivery'].includes(x.stage))return;
  x.moved=Math.min(x.qty,x.moved+j.order.w);x.cost+=money2(j.cost||0);x.roadJob=null;x.reason='';
}
function chainRailDone(j){
  const x=integratedState().chains.find(a=>a.id===j.chainId&&a.railJob===j.id&&a.stage==='rail');
  if(!x)return;x.stage='unload';x.railJob=null;x.moved=0;x.eta=null;x.reason='';
}
function chainSetMode(id,mode){
  const x=integratedState().chains.find(a=>a.id===id);
  if(!x||!['pickup','delivery'].includes(x.stage)||x.roadJob||x.eta||!['own','external'].includes(mode))return 'Režim možno zmeniť medzi cestnými jazdami.';
  x[x.stage==='pickup'?'pickMode':'deliveryMode']=mode;x.reason='';return '';
}
function chainCancel(id){
  const x=integratedState().chains.find(a=>a.id===id);
  if(!x||x.stage!=='pickup'||x.moved||x.roadJob||x.eta)return 'Zrušenie je možné iba pred začiatkom zvozu.';
  const f=materialSite(x.sourceId);if(totalSiteStock(f)+x.qty>facilityCapacity(f))return 'Zdroj nemá miesto na vrátenie zásob.';
  const a=siteData(f);a.stock[x.key]=(a.stock[x.key]||0)+x.qty;a.sold=Math.max(0,a.sold-x.qty);x.stage='cancelled';x.done=S.t;siteRecord(f,'Vrátený rezervovaný náklad',x.qty,0);return '';
}
function chainHandle(x,f,next){
  if(x.eta==null){
    if(f.readyAt>S.t||f.handlingUntil>S.t||(S.logistics?.bays||[]).some(b=>b.terminal===f.id&&b.end>S.t&&b.start<S.t+Math.ceil(x.qty/chainTerminalRate(f)*60))){x.reason='Čaká na manipulačnú kapacitu terminálu.';return;}
    x.eta=S.t+Math.max(1,Math.ceil(x.qty/chainTerminalRate(f)*60));f.handlingUntil=x.eta;x.reason='Manipulácia v termináli';return;
  }
  if(x.eta>S.t)return;x.eta=null;x.stage=next;x.moved=0;x.reason='';
}
function chainRoadTick(x,from,to,mode,next){
  if(x.roadJob)return;
  if(x.eta!=null){if(x.eta>S.t)return;x.moved=x.qty;x.eta=null;}
  if(x.moved>=x.qty||from===to){x.stage=next;x.moved=0;x.reason='';return;}
  if(mode==='external'){
    const q=chainExternalRoad(from,to,x.qty-x.moved);if(!q||S.money<q.cost){x.reason='Čaká na hotovosť na cestnú subdodávku.';return;}
    post('subdodavky','Integrovaný cestný úsek #'+x.id,-q.cost);x.cost+=q.cost;x.eta=S.t+q.duration;x.reason='Externý cestný úsek';return;
  }
  const q=chainRoadOption(from,to,x.key,x.qty-x.moved);if(!q){x.reason='Čaká na voľnú kompatibilnú súpravu a vodiča.';return;}
  if(S.money<q.est.fuel+q.est.toll){x.reason='Čaká na prevádzkovú hotovosť.';return;}
  const v=V(q.vid),j=startJob({kind:'industry',chainId:x.id,vid:q.vid,did:q.did,origin:v.city,order:q.o,steps:[makeDrive(v.city,from,false,'Zvoz – pristavenie'),makeWait(loadMin(v),'Nakládka '+q.n+' t'),makeDrive(from,to,true,'Integrovaná preprava'),makeWait(loadMin(v),'Vykládka','chainDelivered')]});
  x.roadJob=j.id;x.reason='';
}
function tickIntegrated(){
  if(!S.integrated||S.t%5!==0)return;const p=integratedState();
  for(const x of p.chains.filter(activeChain)){
    const source=materialSite(x.sourceId),from=materialSite(x.fromId),to=materialSite(x.toId),dest=materialSite(x.destId);if(!source||!from||!to||!dest){x.reason='Chýba prevádzka.';continue;}
    if(x.stage==='pickup')chainRoadTick(x,source.node,from.city,x.pickMode,'load');
    else if(x.stage==='load')chainHandle(x,from,'rail');
    else if(x.stage==='rail'){
      if(x.railJob)continue;
      const o={from:from.city,to:to.city,model:CHAIN_MODELS[x.key]||'bulk',tonnes:x.qty,pay:0,client:'Interný presun'},q=railQuote(null,x.loco,x.driver,x.wagons,to.city,x.id,{freight:o});
      if(q.error||S.money<q.cost){x.reason=q.error||'Čaká na hotovosť na železničnú prepravu.';continue;}
      railStartJob({...q,chainId:x.id},x.loco,x.driver,o);x.railJob=railwayState().jobs.at(-1).id;x.cost+=q.cost;x.reason='';
    }else if(x.stage==='unload')chainHandle(x,to,'delivery');
    else if(x.stage==='delivery')chainRoadTick(x,to.city,dest.node,x.deliveryMode,'settle');
    else if(x.stage==='settle'){
      const a=siteData(dest);if(totalSiteStock(dest)+x.qty>facilityCapacity(dest)+1e-7){x.reason='Cieľ nemá voľný sklad, náklad čaká.';continue;}
      a.stock[x.key]=(a.stock[x.key]||0)+x.qty;a.received+=x.qty;a.expense+=x.cost;siteRecord(dest,'Integrovaná dodávka – '+D.MATERIAL_PRODUCTS[x.key].n,x.qty,-x.cost);
      x.stage='done';x.done=S.t;x.reason='';emit('ok','Integrovaná preprava #'+x.id+' – '+x.qty+' t dodaných.');
    }
  }
  const completed=p.chains.filter(x=>!activeChain(x));if(completed.length>100)p.chains=p.chains.filter(x=>activeChain(x)||completed.slice(-100).includes(x));
  for(const c of p.sales){
    if(c.until<=S.t||c.closed||c.next>S.t)continue;
    const f=materialSite(c.sid);
    if(!f||f.readyAt>S.t||availableMaterial(f,c.key)<c.qty){c.missed++;c.reason='Nedostatočná zásoba';}
    else{
      const a=siteData(f);a.stock[c.key]-=c.qty;a.sold+=c.qty;
      const pay=money2(c.qty*c.price);a.income+=pay;const inv=invoiceIssue({client:'Pravidelný odberateľ '+cn(f.city),payer:'A',terms:30},pay,'Rámcový odber '+D.MATERIAL_PRODUCTS[c.key].n);
      marketPlayerSale(f.city,c.key,c.qty);siteRecord(f,'Pravidelný odber – faktúra '+inv.no,c.qty,pay);c.runs++;c.tonnes+=c.qty;c.earned+=pay;c.reason='';
    }
    c.next+=7*1440;if(c.next<=S.t)c.next=S.t+7*1440;
  }
}
function chainSaleQuote(sid,key,qty,weeks,price){
  const f=materialSite(sid),n=Number(qty),w=Number(weeks),ask=Number(price),max=f&&D.MATERIAL_PRODUCTS[key]?money2(sitePrice(f,key)*(.95+Math.min(.10,w/520))):0,min=money2(max*.8);
  if(!f?.own||f.readyAt>S.t||!facilityProducts(f).includes(key)||!CHAIN_KEYS.includes(key)||!Number.isInteger(n)||n<1||n>500||![4,13,26,52].includes(w))return {error:'Vyberte vlastný zdroj, 1–500 t a 4/13/26/52 týždňov.'};
  const p=price==null?max:ask;if(!Number.isFinite(p)||p<min||p>max)return {error:'Cena musí byť '+min+' – '+max+' €/t.',min,max};
  return {error:'',sid:f.id,key,qty:n,weeks:w,price:money2(p),min,max,pay:money2(n*p)};
}
function chainSaleSign(sid,key,qty,weeks,price){
  const q=chainSaleQuote(sid,key,qty,weeks,price);if(q.error)return q.error;
  const p=integratedState();if(p.sales.filter(c=>!c.closed&&c.until>S.t).length>=40||p.sales.some(c=>!c.closed&&c.until>S.t&&c.sid===q.sid&&c.key===key))return 'Kontrakt pre tento výrobok už existuje alebo je dosiahnutý limit.';
  const {error,...x}=q;p.sales.push({...x,id:nid(),start:S.t,next:S.t+5,until:S.t+q.weeks*7*1440,runs:0,missed:0,tonnes:0,earned:0,reason:''});return '';
}
function chainSaleClose(id){const c=integratedState().sales.find(x=>x.id===id&&!x.closed&&x.until>S.t);if(!c)return 'Kontrakt nie je aktívny.';c.closed=true;return '';}
/* Rail asset management: owned/leased stock, preventive service and saved consists. */
function railRent(kind,model,city,count,days){
  const p=railwayState(),cat=kind==='loco'?D.RAIL_LOCOS:kind==='wagon'?D.RAIL_WAGONS:null,m=cat&&Object.hasOwn(cat,model)&&cat[model],stock=kind==='loco'?p.locos:p.wagons;
  if(!p.licensed||!m||!railCities().includes(city)||![7,30,90].includes(days)||!Number.isInteger(count)||count<1||count>(kind==='loco'?1:20)||stock.length+count>(kind==='loco'?80:800))return 'Neplatný prenájom.';
  const rate=Math.ceil(m.price*.0016),price=rate*days*count;if(S.money<price)return 'Nedostatok financií.';
  post('prenajom','Prenájom železničnej techniky – '+m.n,-price);
  for(let i=0;i<count;i++)stock.push({id:nid(),model,city,km:0,serviceKm:0,price:m.price,job:null,serviceUntil:0,rent:{rate,until:S.t+days*1440}});return '';
}
function railRentExtend(kind,id,days){
  const p=railwayState(),x=(kind==='loco'?p.locos:kind==='wagon'?p.wagons:[]).find(a=>a.id===id);
  if(!x?.rent||![7,30,90].includes(days))return 'Neplatný nájom.';
  const price=x.rent.rate*days;if(S.money<price)return 'Nedostatok financií.';post('prenajom','Predĺženie nájmu #'+id,-price);x.rent.until=Math.max(S.t,x.rent.until)+days*1440;return '';
}
function railRentReturn(kind,id){
  const p=railwayState(),xs=kind==='loco'?p.locos:kind==='wagon'?p.wagons:[],x=xs.find(a=>a.id===id);
  if(!x?.rent||x.job||x.serviceUntil>S.t||railAssetLocked(kind,id))return 'Vrátiť možno iba voľné prenajaté vozidlo.';
  xs.splice(xs.indexOf(x),1);p.consists=p.consists.filter(c=>c.loco!==id&&!c.wagons.includes(id));return '';
}
function railWagonService(id){return railCare(id,true);}
function railConsistSave(name,loco,wagons){
  const p=railwayState(),l=p.locos.find(x=>x.id===loco),n=String(name||'').trim();
  if(!l||l.job||railAssetLocked('loco',loco)||!n||n.length>48||!Array.isArray(wagons)||wagons.length>20||new Set(wagons).size!==wagons.length||wagons.some(id=>!p.wagons.some(w=>w.id===id&&w.city===l.city&&!w.job&&!railAssetLocked('wagon',id)))||D.RAIL_LOCOS[l.model].unit&&wagons.length)return 'Vyberte voľný rušeň a kompatibilné vozne v rovnakom termináli.';
  if(p.consists.length>=100)return 'Príliš veľa šablón súprav.';
  p.consists.push({id:nid(),name:n,loco,wagons:wagons.slice()});return '';
}
function railConsistDelete(id){const p=railwayState();p.consists=p.consists.filter(c=>c.id!==id);return '';}
function railConsistSplit(id,wagonIds){
  const c=railwayState().consists.find(x=>x.id===id);
  if(!c||!Array.isArray(wagonIds)||!wagonIds.length||!wagonIds.every(w=>c.wagons.includes(w)))return 'Neplatný výber vozňov.';
  c.wagons=c.wagons.filter(x=>!wagonIds.includes(x));return '';
}
function railCrewTransfer(id,to){return railCrewTransferForLine(id,to,null);}
function railCrewTransferForLine(id,to,lineId){
  const p=railwayState(),d=p.crew.find(x=>x.id===id);if(!d||d.job||d.transfer||railAssetLocked('crew',id,lineId)||d.city===to)return 'Rušňovodič nie je dostupný na presun.';
  const r=railRoute(d.city,to);if(!r)return 'Nedostupná železničná trasa.';
  const price=Math.round(15+r.len*.15),end=S.t+Math.ceil(r.len/80*60+45);if(S.money<price)return 'Nedostatok financií.';
  post('mzdy','Presun rušňovodiča '+d.name,-price);d.transfer={to,end};d.ready=Math.max(d.ready,end+660);return '';
}
function railShunt(id){
  const p=railwayState(),c=p.consists.find(x=>x.id===id),l=c&&p.locos.find(x=>x.id===c.loco);
  if(!l||l.job||l.serviceUntil>S.t||l.rent&&l.rent.until<=S.t||railAssetLocked('loco',l.id)||c.wagons.some(id=>!p.wagons.some(w=>w.id===id&&w.city===l.city&&!w.job&&w.serviceUntil<=S.t&&(!w.rent||w.rent.until>S.t)&&!railAssetLocked('wagon',id))))return 'Súprava musí byť voľná v rovnakom termináli.';
  const fee=40+c.wagons.length*18;if(S.money<fee)return 'Nedostatok financií.';
  post('ostatne','Posun a zostavenie súpravy '+c.name,-fee);p.shunts.push({loco:l.id,wagons:c.wagons.slice(),end:S.t+15+c.wagons.length*5});return '';
}
/* Public railway tenders: one owned crew and dedicated machinery, material drawn from owned stock. */
const RAIL_WORK_MACHINES={tamper:{n:'Podbíjačka',price:260000,kind:'track'},layer:{n:'Pokladač koľají',price:390000,kind:'track'},crane:{n:'Koľajový žeriav',price:285000,kind:'bridge'}};
function railWorkBuy(kind,city){
  const p=railwayState(),m=Object.hasOwn(RAIL_WORK_MACHINES,kind)?RAIL_WORK_MACHINES[kind]:null;
  if(!p.licensed||!m||!railCities().includes(city)||p.workMachines.length>=30)return 'Neplatná technika alebo terminál.';
  if(S.money<m.price)return 'Nedostatok financií.';post('nakup','Železničný stavebný stroj – '+m.n,-m.price);p.workMachines.push({id:nid(),kind,city,price:m.price,job:null});return '';
}
function railWorkTransferQuote(id,to){
  const p=railwayState(),m=p.workMachines.find(x=>x.id===id);
  if(!m||m.job||m.transfer||m.city===to||!railCities().includes(to))return {error:'Stroj musí byť voľný a cieľ musí byť iný pripojený terminál.'};
  const r=railRoute(m.city,to);if(!r)return {error:'Nedostupná železničná trasa.'};
  const price=Math.round(300+r.len*6),duration=Math.ceil(90+r.len/45*60);
  return {id,to,from:m.city,len:r.len,price,duration,end:S.t+duration,error:S.money<price?'Nedostatok financií.':''};
}
function railWorkTransfer(id,to,expected){
  const q=railWorkTransferQuote(id,to);if(q.error)return q.error;if(q.price!==expected)return 'Cena sa zmenila, prepočítajte ponuku.';
  const m=railwayState().workMachines.find(x=>x.id===id);post('subdodavky','Prevoz železničného stroja #'+id,-q.price);m.transfer={to,end:q.end,start:S.t,from:m.city,len:q.len};return '';
}
function railTenderOptions(city){return railCities().includes(city)?[{kind:'track',n:'Rekonštrukcia traťového úseku',qty:180,days:5,pay:72000,cost:28000},{kind:'platform',n:'Výstavba nástupišťa',qty:100,days:4,pay:48000,cost:16500},{kind:'bridge',n:'Rekonštrukcia železničného mosta',qty:240,days:8,pay:120000,cost:48000}]:[];}
function railTenderQuote(city,kind,crewId,machineId,sourceId){
  const p=railwayState(),q=railTenderOptions(city).find(x=>x.kind===kind),c=p.works.find(x=>x.id===crewId),m=p.workMachines.find(x=>x.id===machineId),f=materialSite(sourceId);
  if(!q||!c||p.builds.some(x=>x.crewId===crewId&&!x.done)||p.tenders.some(x=>x.crewId===crewId&&!x.done)||!m||m.job||m.transfer||m.city!==city||!f?.own||f.city!==city||!facilityProducts(f).includes('stone32')||availableMaterial(f,'stone32')<q.qty)return {error:'Vyžaduje sa voľná čata, stroj a zásoba kameniva v meste zákazky.'};
  if((kind==='track'&&RAIL_WORK_MACHINES[m.kind].kind!=='track')||(kind!=='track'&&m.kind!=='crane'))return {error:'Nevhodný stroj pre tento typ zákazky.'};
  if(p.tenders.some(x=>x.city===city&&x.kind===kind&&(!x.done||x.done+14*1440>S.t)))return {error:'Táto zákazka je rozpracovaná alebo bude ešte dostupná neskôr.'};
  return {...q,city,crewId,machineId,sourceId:f.id,error:S.money<q.cost?'Nedostatok financií.':''};
}
function railTenderStart(city,kind,crewId,machineId,sourceId,expected){
  const q=railTenderQuote(city,kind,crewId,machineId,sourceId);if(q.error)return q.error;if(q.cost!==expected)return 'Cena sa zmenila.';
  const p=railwayState(),f=materialSite(sourceId),a=siteData(f);a.stock.stone32-=q.qty;a.sold+=q.qty;siteRecord(f,'Výdaj na železničnú stavbu',q.qty,0);
  post('ostatne','Náklady železničnej stavby – '+q.n,-q.cost);const x={...q,id:nid(),start:S.t,end:S.t+q.days*1440,done:null};p.tenders.push(x);p.workMachines.find(m=>m.id===machineId).job=x.id;return '';
}
function tickRailTenders(p){
  for(const x of p.tenders)if(!x.done&&x.end<=S.t){x.done=S.t;const m=p.workMachines.find(a=>a.id===x.machineId);if(m)m.job=null;x.invoice=invoiceIssue({client:'Správa železničnej infraštruktúry',payer:'A',terms:30},x.pay,x.n+' – '+cn(x.city)).id;emit('ok','Železničná stavba odovzdaná – '+cn(x.city));}
}

/* ---------- Zmluvné servisné siete (offline, modeloví partneri) ---------- */
const SERVICE_NETWORKS=[
 {id:'sk-road',name:'Slovak Road Service',cities:['BA','TT','TN','NR','ZA','MT','BB','ZV','PP','PO','KE','MI','HE','VT','BJ','SN','LV','NZ','LC','RV'],rate:.90,slots:3,hours:18},
 {id:'central',name:'Central Fleet Service',cities:['PRG','BRN','OVA','OLO','PLZ','VIE','LNZ','GRZ','SZG','BUD','GYR','MIS','DEB','KAT','KRK','WAW','WRO','PL-GDN','BER','DRS','MUC','NUE','DE-HAM','FRA','LJU','ZAG','RO-ARA','RO-BUC','BG-SOF'],rate:.92,slots:3,hours:24},
 {id:'euro',name:'Euro Transit Service',cities:['DE-DOR','DE-KOL','DE-HAN','STR','NL-RTM','NL-AMS','BE-ANT','BE-BRU','LU-LUX','FR-PAR','FR-LIL','FR-LYO','FR-MRS','FR-BOD','FR-STR','ES-MAD','ES-BCN','ES-VAL','ES-SEV','PT-LIS','PT-POR','IT-MIL','IT-VEN','IT-ROM','IT-NAP','DK-CPH','SE-MAL','SE-GOT','SE-STO','FI-HEL','EE-TAL','LV-RIX','LT-KAU','GR-THE','GR-ATH','IE-DUB','IE-COR','MT-MLA','CY-NIC'],rate:.94,slots:2,hours:24}
];
const networkPartner=id=>SERVICE_NETWORKS.find(n=>n.id===id);
const networkState=()=>workshopState().network||(workshopState().network={contracts:[],auto:false,reserve:20000,limit:20000,visits:[],history:[],last:null});
const activeNetwork=()=>S.workshop?.network?.visits||[];
function networkContract(id,on){
  if(!networkPartner(id))return 'Neznáma servisná sieť.';
  const n=networkState();
  if(on){if(!n.contracts.includes(id))n.contracts.push(id);}
  else{if(n.visits.some(v=>v.partner===id))return 'Najprv dokončite otvorené servisné návštevy.';n.contracts=n.contracts.filter(x=>x!==id);if(!n.contracts.length)n.auto=false;}
  return '';
}
function setNetworkPolicy(auto,reserve,limit){
  const n=networkState();
  if(!Number.isSafeInteger(reserve)||reserve<0||reserve>10000000||!Number.isSafeInteger(limit)||limit<100||limit>1000000)return 'Neplatný limit alebo finančná rezerva.';
  if(auto&&!n.contracts.length)return 'Najprv zazmluvnite aspoň jednu servisnú sieť.';
  Object.assign(n,{auto:!!auto,reserve,limit});return '';
}
function networkRoot(kind,id){
  const a=serviceAsset(kind,id);
  if(kind==='trailer'&&a?.on)return V(a.on)||null;
  return a||null;
}
const networkKind=a=>a.cat==='machine'?'machine':a.cat==='trailer'?'trailer':'vehicle';
const networkMembers=a=>[a,...(a.trl&&T(a.trl)?[T(a.trl)]:[])];
const networkAssetKeys=a=>networkMembers(a).map(x=>maintenanceKeys(x)[0]);
function networkSite(a){
  if(!a.siteId)return null;
  if(a.proj){
    const p=P_(a.proj);if(p?.status!=='active')return null;
    const ph=p.phases.find(f=>f.res&&(f.res.tippers?.includes(a.id)||projectMachines(f).some(u=>u.mid===a.id)));
    if(!ph||projectReleasePending(ph,a.id))return null;
    const cycle=ph.res.cycles?.[a.id];
    return {type:'project',id:p.id,phase:ph.i,city:p.city,ready:!cycle||cycle.stage==='waiting'&&!(cycle.load>1e-7)};
  }
  const s=SITE(a.siteId);if(s?.status!=='running')return null;
  if(s.need==='tipper'?!s.res?.tippers?.includes(a.id):s.res?.mid!==a.id)return null;
  return {type:'site',id:s.id,city:s.city,ready:true};
}
function networkSiteActive(a,x){
  if(!x||!a.siteId||a.siteId!==x.id)return false;
  if(x.type==='site')return SITE(x.id)?.status==='running';
  const p=P_(x.id),ph=p?.phases[x.phase];
  return p?.status==='active'&&!!ph?.res&&(ph.res.tippers?.includes(a.id)||projectMachines(ph).some(u=>u.mid===a.id))&&!projectReleasePending(ph,a.id);
}
function serviceTechnicallySafe(a){
  if(!a)return false;
  const root=a.cat==='trailer'&&a.on?V(a.on)||a:a;
  return networkMembers(root).every(x=>stkOk(x)&&wearOf(x)<110&&!componentIssue(x)&&(!x.tyres||tyreWear(x)<125));
}
// Po skončení rezervovaného času nedostupná skladová sada nie je obsadené servisné miesto.
// Plán sa zachová a dostane prednosť, keď diel príde. Technicky nespôsobilá súprava ostáva blokovaná.
function deferredStockPlan(x){
  if(x.kind!=='service'||!calPending(x)||x.end>S.t)return false;
  const a=calResource(x.resource);
  return !!a&&serviceTechnicallySafe(a)&&planSkus(x).some(sku=>stockAt(sku,S.t,x.id,x.start)<=0);
}
function networkCandidates(city){
  if(!CITY[city])return [];
  const n=S.workshop?.network;if(!n?.contracts.length)return [];
  const out=[];
  for(const id of n.contracts){
    const p=networkPartner(id);if(!p)continue;
    for(const c of p.cities){
      if(!CITY[c])continue;
      const a=CITY[city],b=CITY[c];if(Math.abs(a.lat-b.lat)>3.2||Math.abs(a.lon-b.lon)*Math.cos((a.lat+b.lat)*Math.PI/360)>3.2)continue;
      // Žiadny fiktívny prevoz medzi ostrovmi alebo cez neprimerane vzdialenú dielňu.
      const distance=city===c?0:km(city,c);
      if(!Number.isFinite(distance)||distance>300||city!==c&&(route(city,c).ferries||[]).length)continue;
      const used=n.visits.filter(v=>v.partner===id&&v.city===c&&['out','repair'].includes(v.stage)).length;
      if(used<p.slots)out.push({partner:p,city:c,distance});
    }
  }
  return out.sort((a,b)=>a.distance-b.distance||a.partner.rate-b.partner.rate||a.city.localeCompare(b.city));
}
function networkEligible(a){
  if(!a||!a.city||a.hire||a.fieldUntil>S.t||!['idle','site','plant'].includes(a.status))return false;
  if(a.cat!=='machine'&&a.cat!=='trailer'&&(winterBound(a)||serviceFleet(a)))return false;
  if(a.status==='site'&&!networkSite(a)?.ready)return false;
  if(a.status==='idle'&&(a.siteId||a.proj))return false;
  return networkMembers(a).every(x=>x.fieldUntil<=S.t||!x.fieldUntil)&&networkMembers(a).slice(1).every(x=>['idle','coupled'].includes(x.status)&&x.city===a.city&&!x.hire);
}
function networkTasks(a,manual=false){
  const memberKeys=networkAssetKeys(a),members=networkMembers(a),plans=calList().filter(x=>calPending(x)&&x.kind==='service'&&memberKeys.includes(x.resource));
  const selected=plans.filter(x=>x.start<=S.t+1440&&(manual||a.status==='site'||a.city!==x.serviceCity||deferredStockPlan(x)));
  const items=[];
  for(const m of members){
    const resource=maintenanceKeys(m)[0],kind=networkKind(m),rows=diagnostic(kind,m.id),chosen=selected.filter(x=>x.resource===resource),blocked=plans.filter(x=>x.resource===resource&&!chosen.includes(x)),tasks=new Map();
    const family=t=>t.startsWith('tyre:')?'tyre':t;
    for(const x of chosen)for(const t of planTasks(x))tasks.set(family(t.task),t.task);
    for(const r of rows){
      // Približujúca sa pravidelná údržba, STK a komponenty: nie preventívna výmena všetkých nových dielov.
      const soon=r.priority===0||r.task==='service'&&r.wear>=80||r.task==='stk'&&r.left<=3||r.task.startsWith('tyre:')&&r.wear>=95||r.wear!=null&&r.task!=='service'&&!r.task.startsWith('tyre:')&&r.wear>=95||r.due!=null&&r.due<=S.t+3*1440;
      if(soon&&!blocked.some(p=>planTasks(p).some(t=>family(t.task)===family(r.task)))&&!tasks.has(family(r.task)))tasks.set(family(r.task),r.task);
    }
    if(manual&&m===a&&!tasks.size&&!blocked.length)tasks.set('service','service');
    if(tasks.size)items.push({resource,kind,id:m.id,tasks:[...tasks.values()].map(task=>({task,source:'local'}))});
  }
  return {items,plans:selected.filter(x=>items.some(i=>i.resource===x.resource&&planTasks(x).every(t=>i.tasks.some(z=>z.task===t.task)))).map(x=>x.id)};
}
function networkQuote(kind,id,manual=true){
  const a=networkRoot(kind,id),n=S.workshop?.network;
  if(!n?.contracts.length)return {error:'Najprv zazmluvnite servisnú sieť.'};
  if(!networkEligible(a))return {error:'Technika musí byť voľná v meste alebo na bezpečne prerušenom stavebnom cykle. Nájom a zimná pohotovosť sa riešia osobitne.'};
  const {items,plans}=networkTasks(a,manual);if(!items.length)return {error:'Žiadny aktuálny servisný úkon.'};
  const site=networkSite(a),plant=maintenancePlantRoot(a)?.plantId??null,returns=!!site||plant!=null,keys=networkAssetKeys(a),candidates=networkCandidates(a.city);
  const ownPlans=new Set(plans);
  for(const c of candidates){
    const rows=[];let work=0;
    for(const i of items){
      const q=bundleQuote(i.kind,i.id,i.tasks,{city:c.city});if(q.error)return q;
      for(const r of q.rows){
        rows.push({resource:i.resource,task:r.task,name:r.name,life:r.kit?.life||1,next:r.next||null,price:money2(r.total*c.partner.rate)});
      }
      work+=q.minutes;
    }
    const distance=c.distance,road=a.cat!=='machine'&&a.cat!=='trailer'&&serviceTechnicallySafe(a);
    const travel=distance?Math.ceil(distance/(road?65:48)*60+60):0;
    const fee=distance?money2(road?45+distance*.9:170+distance*(a.cat==='machine'?3.4:2.1)):0;
    const duration=Math.max(work,(site?Math.max(24,c.partner.hours):c.partner.hours)*60);
    const end=S.t+travel+duration+(returns?travel:0);
    // Iný skutočný plán a explicitná blokácia majú prednosť; vybrané servisné úkony sa presúvajú spolu.
    const conflict=calList().find(x=>!ownPlans.has(x.id)&&calLive(x)&&calIntersect(keys,x.keys||[])&&
      (x.status==='running'&&x.kind==='block'||calPending(x)&&!deferredStockPlan(x)&&calOverlap(S.t,end,x.start,x.end)));
    if(conflict)continue;
    const repair=money2(rows.reduce((sum,r)=>sum+r.price,0)),returnFee=returns?fee:0;
    return {kind:networkKind(a),id:a.id,partner:c.partner.id,city:c.city,origin:a.city,site,plant,keys,plans,rows,distance,road,travel,duration,repair,fee,returnFee,total:money2(repair+fee+returnFee),end,partnerName:c.partner.name};
  }
  return {error:'Žiadny dostupný zmluvný servis do 300 km bez kolízie s iným plánom.'};
}
function networkSignature(q){return q.error?'':JSON.stringify([q.id,q.partner,q.city,q.origin,q.plans,q.rows.map(r=>[r.resource,r.task,r.price]),q.total]);}
function networkBook(kind,id,signature,manual=true){
  const q=networkQuote(kind,id,manual);if(q.error)return q.error;
  const n=networkState(),a=networkRoot(kind,id);
  if(signature!==networkSignature(q))return 'Ponuka sa zmenila, prepočítajte servis.';
  if(S.money<q.total+(manual?0:n.reserve)||!manual&&q.total>n.limit)return 'Nedostatok financií alebo prekročený limit automatickej údržby.';
  const visit={...q,id:nid(),asset:a.id,start:S.t,stage:q.travel?'out':'repair',stageStart:S.t,stageEnd:S.t+(q.travel||q.duration),historyIds:[]};
  delete visit.partnerName;
  // Účtovanie len raz. Cena zahŕňa diely, prácu i objednaný zvoz; sklad firmy sa neodpisuje.
  post('servis','Zmluvný servis – '+q.partnerName+' · '+(a.plate||assetName(a)),-q.total);
  for(const r of q.rows){
    const obj=calResource(r.resource);if(obj)logCost(obj,r.task.startsWith('tyre:')?'pneu':'servis',r.name+' · '+q.partnerName,r.price);
  }
  if(q.fee+q.returnFee)logCost(a,'servis','Zvoz / návrat zo servisu',q.fee+q.returnFee);
  if(q.site){const p=q.site.type==='project'?P_(q.site.id):SITE(q.site.id);if(p){ecoData(p).other+=q.total;if(q.site.type==='project')p.cost+=q.total;}}
  for(const i of q.plans){
    const p=calList().find(x=>x.id===i);if(!p)continue;
    p.originalServiceCity=p.originalServiceCity||p.serviceCity;p.serviceCity=q.city;p.place=cn(q.city);p.networkVisit=visit.id;p.status='running';p.actualStart=S.t;p.actualEnd=q.end;p.reason='Presunuté do zmluvného servisu '+q.partnerName+'.';
  }
  for(const m of networkMembers(a)){
    const rows=q.rows.filter(r=>r.resource===maintenanceKeys(m)[0]);
    if(rows.length){
      const hist=workshopEntry(m,'Zmluvný servis · '+rows.length+' úkonov',{minutes:q.travel+q.duration,total:rows.reduce((s,r)=>s+r.price,0),cash:rows.reduce((s,r)=>s+r.price,0),kit:{partner:q.partner}});
      const h=workshopState().history.find(x=>x.id===hist);if(h)h.items=rows;visit.historyIds.push(hist);
    }
    m.status=q.travel?'transport':'service';m.city=q.travel?null:q.city;m.networkVisit=visit.id;m.until=visit.stageEnd;m.svcKind='network';
  }
  n.visits.push(visit);
  emit('info',(a.plate||assetName(a))+': objednaný zmluvný servis v '+cn(q.city)+' · '+q.partnerName+'.');
  return '';
}
function networkOdometer(visit,a){
  if(!visit.road||!visit.distance)return;
  for(const m of networkMembers(a)){m.odo+=visit.distance;advanceTyres(m,visit.distance);}
  S.stats.km+=visit.distance;
}
function networkSetStage(x,a,stage,minutes,city){
  x.stage=stage;x.stageStart=S.t;x.stageEnd=S.t+minutes;
  for(const m of networkMembers(a)){m.status=stage==='repair'?'service':'transport';m.city=city;m.until=x.stageEnd;m.svcKind='network';}
}
function networkClose(x,a){
  const n=networkState(),resume=networkSiteActive(a,x.site),city=x.stage==='back'?x.origin:x.city;
  for(const m of networkMembers(a)){
    m.city=city;m.status=m===a&&resume?'site':maintenanceResume(m);delete m.networkVisit;delete m.svcKind;delete m.until;
  }
  x.stage='done';x.finished=S.t;n.visits=n.visits.filter(v=>v!==x);n.history.unshift(x);n.history=n.history.slice(0,200);
  emit('ok',(a.plate||assetName(a))+': servis dokončený'+(resume?' a technika opäť na stavbe.':' v '+cn(city)+'.'));
}
function tickNetwork(){
  const n=S.workshop?.network;if(!n)return;
  for(const x of n.visits.slice()){
    const a=serviceAsset(x.kind,x.asset);
    if(!a){n.visits=n.visits.filter(v=>v!==x);for(const plan of calList().filter(p=>p.networkVisit===x.id&&p.status==='running'))calDone(plan,'failed','Technika už nie je vo firme.');continue;}
    if(S.t<x.stageEnd)continue;
    if(x.stage==='out'){
      networkOdometer(x,a);networkSetStage(x,a,'repair',x.duration,x.city);
    }else if(x.stage==='repair'){
      for(const r of x.rows){
        const m=calResource(r.resource);if(!m)continue;
        if(r.task==='service'){m.svcAt=meterOf(m);m.svcLife=r.life;m.recall=false;}
        else if(r.task==='stk')m.stk=S.t+D.CATS[m.cat].stk*30*1440;
        else if(r.task.startsWith('tyre:')){if(m.stored)delete m.stored[r.next.type];m.tyres=r.next;}
        else replaceComponent(m,r.task,r.life,x.partner);
      }
      for(const h of workshopState().history.filter(h=>x.historyIds.includes(h.id))){h.status='done';h.end=S.t;}
      for(const p of calList().filter(p=>p.networkVisit===x.id&&p.status==='running'))calDone(p,'done');
      const returnPlant=x.plant!=null&&a.plantId===x.plant;if((networkSiteActive(a,x.site)||returnPlant)&&x.travel){networkSetStage(x,a,'back',x.travel,null);continue;}
      if(x.returnFee&&!networkSiteActive(a,x.site)&&!returnPlant){post('servis','Vrátenie nevyužitého zvozu – '+(a.plate||assetName(a)),x.returnFee);const p=x.site?(x.site.type==='project'?P_(x.site.id):SITE(x.site.id)):null;if(p){ecoData(p).other-=x.returnFee;if(x.site.type==='project')p.cost-=x.returnFee;}x.refund=x.returnFee;}
      networkClose(x,a);
    }else if(x.stage==='back'){networkOdometer(x,a);networkClose(x,a);}
  }
  if(!n.auto||!n.contracts.length||S.t%15!==0||!officeN('dispecer'))return;
  const assets=[...S.vehicles,...S.machines,...S.trailers.filter(x=>!x.on)].filter(networkEligible);
  // Prednostne kritický stav, následne termín. Neprideľovať neobmedzené servisné výdavky.
  assets.sort((a,b)=>Number(serviceTechnicallySafe(a))-Number(serviceTechnicallySafe(b))||wearOf(b)-wearOf(a));
  for(const a of assets){
    if(n.visits.length>=30)break;
    const q=networkQuote(networkKind(a),a.id,false);if(q.error)continue;
    if(!networkBook(networkKind(a),a.id,networkSignature(q),false))n.last={t:S.t,asset:a.id,city:q.city};
  }
}
function networkPosition(a){
  const n=S.workshop?.network,x=n?.visits.find(v=>v.id===a.networkVisit);
  if(!x||!['out','back'].includes(x.stage))return null;
  const r=route(x.stage==='out'?x.origin:x.city,x.stage==='out'?x.city:x.origin);
  return along(r,r.len*Math.max(0,Math.min(1,(S.t-x.stageStart)/(x.stageEnd-x.stageStart))));
}
function networkCanInterrupt(v,plan,city=v.city){
  const n=S.workshop?.network;if(!n?.auto||!officeN('dispecer')||!v.city||!n.contracts.length||winterBound(v)||serviceFleet(v))return false;
  return plan.kind==='service'&&networkAssetKeys(v).includes(plan.resource)&&networkCandidates(city).length>0;
}

let simulationStage=null;
function step() {
  simulationStage="Čas";S.t++;
  const mod = minOfDay(S.t);
  simulationStage='Živý svet';if(S.t%1440===0)worldStartDay();simulationStage='Živá ekonomika';if(S.t%1440===0)tickLivingEconomy();simulationStage='Materiály';tickMaterials();simulationStage='Dielňa';tickWorkshop();simulationStage='Autobusy';tickPassenger();simulationStage='Obchod';tickBusiness();tickRoutes();tickFactorySales();tickQuarrySales();simulationStage='Vodná doprava';tickShipping();simulationStage='Logistika';tickSupplyNetwork();simulationStage='Železnica';tickRailway();simulationStage='Letecká doprava';tickAir();simulationStage='Intermodálna doprava';tickIntegrated();
  simulationStage='Jazdy';for (const job of S.jobs.slice()) tickJob(job);
  simulationStage='Dodávky techniky';tickDeliveries();simulationStage='Servis';tickService();simulationStage='Servisná sieť';tickNetwork();simulationStage='Hodinové stavby';tickSites();
  simulationStage='Odpočinok vodičov';// odpočinok vodičov mimo jazdy
  for (const p of S.staff) {
    const driving = p.busy && p.busy.startsWith('job:') && (() => { const j = J(+p.busy.slice(4)); const s = j && j.steps[j.si]; return s && s.k === 'drive' && !j.pause; })();
    if (!driving) { p.cont = Math.max(0, p.cont - 6); p.day = Math.max(0, p.day - 0.82); }
  }
  simulationStage='Burza prepráv';// trh
  for (const o of S.market.orders) if (o.contractId && o.exp <= S.t) missedRun(o);
  S.market.orders = S.market.orders.filter(o => o.exp > S.t);
  simulationStage='Regionálne operácie';if(S.t%60===0)worldOffers();
  simulationStage='Regionálna distribúcia';if(S.t%15===0)tickRegional();
  simulationStage='Kalendár';tickCalendar();simulationStage='Kontrakty';tickContracts();simulationStage='Zamestnanci';tickStaff();simulationStage='Výberové konania';tickRfq();
  simulationStage='Zásobovanie';if(S.t%15===0){tickIndustrialNetwork();tickIndustryRules();}
  simulationStage='Autodispečer';if (S.t % 30 === 0) {tickPlantExports();autoDispatch();}
  simulationStage='Živá konkurencia';if(S.t%60===0)tickLivingCompetition();
  if (S.t % 5 === 0 && S.pend && S.pend.length) tickPend();
  simulationStage='Udalosti';tickEvents();
  if (S.t % 60 === 30) tickCareer();
  if (S.t % 60 === 0) tickRecv();
  simulationStage='Sklady';tickWarehouse();simulationStage='Železničné zásielky';tickRail();simulationStage='Areály';tickCampus();simulationStage='Pobočky';tickHubs();simulationStage='Kampaň';tickCampaign();
  if (S.t % 720 === 0) { const pw = Object.assign({}, S.weather); rollWeather(); winterWeatherCheck(pw); }
  simulationStage='Zimná údržba';tickWinter();
  simulationStage='Trh a ponuky';S.market.rentals = (S.market.rentals || []).filter(x => x.exp > S.t);
  if (S.t % 240 === 0 && S.market.rentals.filter(r=>!r.small).length < 6 && rnd() < 0.5 * seasonSites()) genRental();
  S.traffic = (S.traffic || []).filter(e => e.until > S.t);
  if (rnd() < 1 / 600 && S.traffic.length < 6) genTrafficEvent();
  S.market.sites = S.market.sites.filter(o => o.exp > S.t && o.startBy > S.t + 120);
  if (S.t % 12 === 0) replenishFreight(false,4);
  if (S.t % 20 === 0) replenishFreight(true,4);
  if (S.company.euLicensePending && S.t >= S.company.euLicensePending) { S.company.euLicense = true; S.company.euLicensePending = null; emit('ok', 'Licencia Spoločenstva vydaná. Môžete vykonávať medzinárodnú kamiónovú dopravu.'); }
  if (S.t % 150 === 0 && S.market.sites.filter(r=>!r.small).length < 8) genSite();
  simulationStage='Cestný prenájom';if(S.t%60===0)tickRoadHire();simulationStage='Lokálny obchod';if(S.t%360===0)tickLocalMarket();simulationStage='Stavebné projekty';tickProjects();simulationStage='Prenájom strojov';tickMachineHire();dailyRentals();
  simulationStage='Vedenie firmy';if(S.t%60===0){dailyOffice();if(S.projects?.some(p=>p.status==='active'&&p.foreman)||S.management&&(S.management.policy.subMode!=='manual'||S.management.policy.crewMode!=='manual'||S.management.requests.some(r=>r.status==='pending')))runManagement();}
  // mzdy priebežne
  const daySal = S.staff.reduce((s, p) => s + p.sal, 0) / 30 / 1440;
  cost('mzdy', daySal);
  simulationStage='Denná uzávierka';if (mod === 0) midnight();
  simulationStage=null;
}
function midnight() {
  flushAcc();
  { const d = date(S.t); if (d.getUTCMonth() === 0 && d.getUTCDate() === 1 && S.t > 1440) { const y = d.getUTCFullYear() - 1; S.yearReports = S.yearReports || {}; if (!S.yearReports[y]) { S.yearReports[y] = yearReport(y); S.pendingReport = y; emit('ok', `Ročná účtovná závierka za rok ${y} je hotová – nájdete ju vo Financiách.`); } S.yearStart = S.yearStart || {}; S.yearStart[y + 1] = { done: S.stats.done, km: S.stats.km, late: S.stats.late || 0 }; } }
  { const d = date(S.t); if (d.getUTCDate() === 1) { const pm = monthKey(S.t - 1); for (const v of S.vehicles) { perfAdd('v', v.id, 2, Math.round(v.odo - (v.odoM == null ? (v.odoStart || 0) : v.odoM)), pm); v.odoM = v.odo; } } }
  { const d = date(S.t); if (d.getUTCDate() === 1) { S.monthly = S.monthly || {}; const prev = monthKey(S.t - 1); const m = S.monthly[prev] = S.monthly[prev] || {}; m._dep = Math.round(depreciationMonth()); if ([0, 3, 6, 9].includes(d.getUTCMonth())) quarterTax(); } }
  dailyStaff(); tickRetire();
  { const d0 = date(S.t); if (d0.getUTCMonth() === 0 && d0.getUTCDate() === 1 && S.t > 1440) yearlyStaff(); }
  dailyBank();
  parkingFees();
  nightCharge();
  dailyPoints();
  const d = date(S.t);
  dieselDaily();
  if (d.getUTCDate() === 1) {
    const ins = insMonthly(), pl = INS_PLANS[(S.insurance || {}).plan || 'standard'], mf = pl.mult * insMalus();
    if (ins) post('poistenie', `Poistenie vozidiel – ${pl.n}${insMalus() > 1 ? ` (malus +${Math.round((insMalus() - 1) * 100)} %)` : ''}`, -ins);
    for (const a of [...S.vehicles, ...S.trailers, ...S.machines].filter(a=>!a.hire&&!a.roadRental)) logCost(a, 'poistenie', `${pl.n} – mesačne`, Math.round(D.CATS[a.cat].ins * mf * 100) / 100);
    const rent = (S.company.branches || []).reduce((a, b) => a + b.rent, 0);
    if (rent) post('prenajom', `Prenájom pobočiek (${S.company.branches.length})`, -rent);
    monthlyBank(); monthlyWinter(); monthlyFuel(); monthlyWarehouse(); monthlyPeople(); monthlyCampus(); monthlyIndustry(); monthlySkill(); driverOfMonth(); monthlyOffice();
    for (const l of S.leases) if (l.left > 0) { post('leasing', `Leasingová splátka – ${l.txt} (${49 - l.left}/48)`, -l.monthly); l.left--; }
  }
  if (weekday(S.t) === 1) { genCandidates(); genUsed(); }
  S.hist.push({ t: S.t, bal: Math.round(S.money) }); if (S.hist.length > 120) S.hist.shift();
  S.sites = S.sites.filter(s => !(s.status === 'done' || s.status === 'cancelled') || S.t - (s.done || s.accepted) < 7 * 1440);
}
function catchUp(maxMin) {
  const mins = Math.min(maxMin, Math.floor((Date.now() - S.last) / 1000));
  for (let i = 0; i < mins; i++) step();
  return mins;
}

/* ---------- delegovanie právomocí vedenia ---------- */
const MANAGEMENT_DEFAULT={subMode:'manual',crewMode:'manual',maxOrder:10000,monthLimit:30000,reserve:20000};
function managementState(){
  return S.management||(S.management={policy:{...MANAGEMENT_DEFAULT},requests:[],month:monthKey(S.t),spent:0,last:null});
}
function setManagement(opts){
  if(!opts||!['manual','approval','auto'].includes(opts.subMode)||!['manual','approval','auto'].includes(opts.crewMode)||
      ![opts.maxOrder,opts.monthLimit,opts.reserve].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=1000000000))return 'Neplatný režim alebo finančné limity.';
  managementState().policy={subMode:opts.subMode,crewMode:opts.crewMode,maxOrder:opts.maxOrder,monthLimit:opts.monthLimit,reserve:opts.reserve};return '';
}
function managementInfo(){
  const m=managementState();
  return {policy:{...m.policy},requests:m.requests,spent:m.month===monthKey(S.t)?m.spent:0,last:m.last,
    roles:MANAGEMENT_ROLES.map(job=>({job,staff:S.staff.filter(p=>p.role==='office'&&p.job===job),available:officeDuty(job)})),
    commitments:(S.projects||[]).filter(p=>p.status==='active').reduce((n,p)=>n+projectSubDue(p),0)};
}
function foremanElsewhere(id,p){
  return S.projects.some(x=>x!==p&&x.status==='active'&&x.foreman?.id===id);
}
function foremanStatus(p){
  const f=p.foreman,a=P(f?.id);
  if(!f)return '';
  if(f.mode==='paused')return 'Pozastavené';
  if(!a||a.job!=='stavbyveduci'||a.tempConstruction?.until<=S.t)return 'Vyberte náhradu';
  if(a.absent)return 'Neprítomnosť';
  if(a.busy&&a.busy!=='proj:'+p.id)return 'Obsadený';
  if(!projectWorkNow(p)||!officeOnDuty({...a,busy:null}))return 'Mimo zmeny';
  if(calendarGuard(['p:'+a.id],S.t+1))return 'Rezervácia v kalendári';
  return '';
}
function setForeman(pid,id,mode,limit){
  const p=P_(pid),a=P(id);
  if(!p||p.status!=='active'||p.src==='own')return 'Vyberte aktívnu zákazku.';
  if(mode!=='company'){
    if(!['approval','auto','paused'].includes(mode)||!Number.isSafeInteger(limit)||limit<0||limit>1e9)return 'Skontrolujte režim a limit.';
    if(!a||a.job!=='stavbyveduci'||a.role!=='office'||a.tempConstruction?.until<=S.t)return 'Vyberte stavbyvedúceho.';
    if(foremanElsewhere(id,p)||a.busy&&a.busy!=='proj:'+pid)return 'Stavbyvedúci už pracuje inde.';
    p.foreman={id,mode,limit};
  }else delete p.foreman;
  for(const r of managementState().requests)if(r.pid===pid&&r.status==='pending'){
    r.status='obsolete';r.closed=S.t;r.reason='Zmenené poverenie stavby.';
  }
  return '';
}
function decisionMode(p,kind){
  if(p.foreman)return foremanStatus(p)?'manual':p.foreman.mode;
  return managementState().policy[kind+'Mode'];
}
function decisionEmployee(p,kind){
  if(p.foreman)return foremanStatus(p)?null:P(p.foreman.id);
  return officeDuty(kind==='sub'?'ekonom':'stavbyveduci').find(a=>!foremanElsewhere(a.id,p));
}
function deliveryCandidate(p,ph,selection){
  if(subcontractLeft(ph)<1||ph.mode&&ph.mode!=='own')return null;
  const r=roadSections(p);
  if(r?.asphalt===ph&&(p.roadAuto||ph.done+ph.transit+(ph.queued||0)>=Math.floor(ph.qty*r.prepared/10+EARTH_EPS)))return null;
  const f=projectSource(p,ph);
  if(ph.sourceId&&!f)return null;
  const o={from:ph.from,to:p.city,eq:ph.eq,w:ph.w,km:Math.round(km(ph.from,p.city)),pay:0,dh:96,projectId:p.id,phase:ph.i,
    materialSiteId:f?.id,grade:ph.grade,materialPrice:f?sitePrice(f,ph.grade):0,localPurchase:f?0:ph.localPurchase||0};
  let best=null;
  for(const v of S.vehicles){
    if(selection!=null&&selection!==v.id||v.status!=='idle'||!v.city||pendOf(v.id)||contractBound(v)||mkdVehicle(v)||logisticsVehicle(v)||roadRentalBound(v)||orderFit(v,o))continue;
    const d=P(v.drv);
    if(!d||mkdDriver(d)||logisticsDriver(d)||driverFit(d,v,o)||projectMaterialFit(v,d,p,ph))continue;
    const e=estimate(v,d,o),price=money2(e.cost+o.localPurchase);
    if(homeOrderFit(v,d,o,e,true)||best&&best.price<=price)continue;
    best={selection:v.id,did:d.id,name:'1 jazda · '+v.plate+' · '+d.n,price,cash:price,
      scope:[v.city,d.id,o.from,o.materialSiteId,o.grade,o.w,ph.done,ph.transit,ph.qty,o.materialPrice,o.localPurchase].join('|')};
  }
  return best;
}
function managementKind(p,ph){
  if(p.paving)return null;
  if(p.foreman&&p.costPlan?.scenario==='own'&&ph.k==='material')return 'delivery';
  const scenario=p.costPlan?.scenario||'sub';
  if(ph.k==='build'&&['mixed','own'].includes(scenario))return 'crew';
  return scenario==='sub'||scenario==='mixed'&&ph.k!=='build'?'sub':null;
}
function managementCandidate(p,ph,kind,selection=null){
  if(!p||!ph||p.src==='own'||!phaseAvailable(p,ph)||ph.mode&&kind!=='delivery'||ph.subQty||managementKind(p,ph)!==kind)return null;
  if(calList().some(x=>calLive(x)&&x.pid===p.id&&x.phase===ph.i))return null;
  if(kind==='delivery')return deliveryCandidate(p,ph,selection);
  if(kind==='crew'){
    const c=constructionCrews().filter(c=>(selection==null||selection===c.id)&&!constructionCheck(p,ph,c)).sort((a,b)=>constructionQuote(p,ph,a).total-constructionQuote(p,ph,b).total||a.id-b.id)[0];
    if(!c)return null;
    const q=constructionQuote(p,ph,c);
    return {selection:c.id,name:c.name,price:money2(q.total),cash:money2(q.material+q.operating+q.fuel),scope:[ph.qty,ph.done,c.kit,c.speciality||'general',!!c.autoEquipment,...c.members].join('|')};
  }
  const q=subOffers(p.id,ph.i).find(q=>!q.error&&(selection==null||selection===q.id));
  return q?{selection:q.id,name:q.name,price:q.price,cash:q.price,scope:q.scope}:null;
}
function managementImpact(p,ph,q,kind){
  const e=projectEconomy(p),row=e.remainingRows.find(r=>r.i===ph.i);
  if(kind==='delivery'){
    const planned=(row?.openCost||0)/Math.max(1,subcontractLeft(ph));
    return e.stressProfit==null||!(p.price>0)?null:(e.stressProfit+planned-q.price)/p.price*100;
  }
  const remaining=Math.max(0,e.remaining-(row?.openCost||0)+(kind==='sub'?0:q.price));
  const profit=e.forecastProfit==null?null:e.forecastProfit+(row?.openCost||0)-q.price-remaining*(p.costPlan?.reserve||0)/100;
  return profit==null||!(p.price>0)?null:profit/p.price*100;
}
function managementAutoBlock(p,q,kind,margin){
  const m=managementState(),v=m.policy,spent=m.month===monthKey(S.t)?m.spent:0;
  if(!p.costPlan)return 'Staršia stavba bez schváleného rozpočtu vyžaduje súhlas vedenia.';
  if(margin==null||margin+1e-8<p.costPlan.margin)return 'Odhadovaná marža po rezerve je pod cieľom.';
  if(p.foreman&&(!Number.isFinite(q.cash)||!Number.isSafeInteger(p.foreman.limit)||money2((p.foremanSpent||0)+q.cash)>p.foreman.limit))return 'Prekročený limit stavbyvedúceho na tejto stavbe.';
  if(q.cash>v.maxOrder)return 'Prekročený limit jedného rozhodnutia.';
  if(spent+q.cash>v.monthLimit)return 'Prekročený mesačný limit delegovaných záväzkov.';
  const obligations=(S.projects||[]).filter(x=>x.status==='active').reduce((n,x)=>n+projectSubDue(x),0);
  if(S.money-obligations-q.cash<v.reserve)return 'Nedostatočná hotovostná rezerva po záväzkoch.';
  return '';
}
function managementResolve(id,approve,automatic=false){
  const m=managementState(),r=m.requests.find(q=>q.id===id&&q.status==='pending');
  if(!r)return 'Žiadosť už nie je otvorená.';
  const close=(status,reason='')=>{r.status=status;r.closed=S.t;r.reason=reason;};
  if(!approve){close('declined','Zamietlo vedenie.');return '';}
  const p=P_(r.pid),ph=p?.phases[r.i],q=managementCandidate(p,ph,r.kind,r.selection);
  if(!q||S.t>=r.expires||q.price!==r.price||q.scope!==r.scope||q.cash!==r.cash){
    const reason='Ponuka, rozsah alebo kapacita sa zmenili. Vyžiadajte si nový návrh.';close('obsolete',reason);return reason;
  }
  r.margin=managementImpact(p,ph,q,r.kind);
  if(automatic){
    if(decisionMode(p,r.kind)!=='auto'||!decisionEmployee(p,r.kind))return 'Poverený pracovník nie je na zmene.';
    const block=managementAutoBlock(p,q,r.kind,r.margin);
    if(block){r.reason=block;return block;}
  }
  const err=r.kind==='sub'?subcontract(r.pid,r.i,r.selection,r.price):r.kind==='delivery'?materialRun(r.pid,r.i,q.selection,q.did):assignConstruction(r.pid,r.i,r.selection);
  if(err){close('obsolete',err);return err;}
  if(automatic){if(p.foreman)p.foremanSpent=money2((p.foremanSpent||0)+q.cash);const month=monthKey(S.t);if(m.month!==month){m.month=month;m.spent=0;}m.spent=money2(m.spent+r.cash);}
  r.automatic=automatic;close('approved',automatic?'Schválené v rámci poverenia.':'Schválilo vedenie.');return '';
}
function runManagement(){
  const m=managementState();
  // Zmenené, expirované alebo ručne vybavené návrhy nezostávajú v schvaľovaní.
  for(const r of m.requests.filter(r=>r.status==='pending')){
    const p=P_(r.pid),ph=p?.phases[r.i],q=managementCandidate(p,ph,r.kind,r.selection);
    if(!q||r.expires<=S.t||q.price!==r.price||q.scope!==r.scope||q.cash!==r.cash){
      r.status='obsolete';r.closed=S.t;r.reason='Ponuka alebo dostupnosť sa zmenila.';
    }else{
      r.margin=managementImpact(p,ph,q,r.kind);
      if(decisionMode(p,r.kind)==='auto'&&decisionEmployee(p,r.kind))managementResolve(r.id,true,true);
    }
  }
  let created=0;
  for(const p of (S.projects||[]).filter(p=>p.status==='active'&&p.src!=='own')){
    // Najviac jedna nová žiadosť na stavbu pri každej kontrole.
    for(const ph of p.phases){
      const kind=managementKind(p,ph);if(!kind||decisionMode(p,kind)==='manual')continue;
      const employee=decisionEmployee(p,kind);if(!employee)continue;
      if(m.requests.some(r=>r.pid===p.id&&r.i===ph.i&&(r.status==='pending'||r.status==='declined'&&r.closed>S.t-1440)))continue;
      const q=managementCandidate(p,ph,kind);if(!q)continue;
      const margin=managementImpact(p,ph,q,kind),r={id:nid(),kind,pid:p.id,i:ph.i,project:p.n,phase:ph.n,employee:employee.n,employeeId:employee.id,...q,margin,created:S.t,expires:S.t+1440,status:'pending'};
      m.requests.unshift(r);created++;
      if(decisionMode(p,kind)==='auto')managementResolve(r.id,true,true);
      if(r.status==='pending')emit('info',employee.n+': žiadosť na schválenie – '+p.n+' / '+ph.n+'.');
      break;
    }
  }
  m.requests=[...m.requests.filter(r=>r.status==='pending'),...m.requests.filter(r=>r.status!=='pending').slice(0,100)].sort((a,b)=>b.id-a.id);
  m.last={t:S.t,created};return '';
}

/* ---------- pozície pre mapu ---------- */
function posOf(kind, a) {
  if(a.networkVisit){const p=networkPosition(a);if(p)return p;}
  if (a.city) { const c = CITY[a.city]; return [c.lon, c.lat]; }
  const tow=S.jobs.find(j=>j.support?.special==='tow'&&j.support.loaded&&j.support.id===a.id&&j.support.kind===kind);if(tow)return jobPos(tow);
  if (kind === 'vehicle' && a.job) { const j = J(a.job); if (j) return jobPos(j); }
  if (kind === 'machine') {
    if (a.job) { const j = J(a.job); if (j) return jobPos(j); }
    const carrier = S.jobs.find(j => j.mid === a.id && j.carryMachine);
    if (carrier) return jobPos(carrier);
  }
  if (kind === 'trailer' && a.on) return posOf('vehicle', V(a.on));
  const dl = S.deliveries.find(d => d.aid === a.id);
  if (dl) { const r = route(dl.from, dl.to); return along(r, r.len * Math.min(1, (S.t - dl.start) / (dl.eta - dl.start))); }
  const c = CITY[S.company.hq]; return [c.lon, c.lat];
}

/* ---------- izolované testovacie prostredie ---------- */
const sandboxGuard = () => S?.sandbox===true ? '' : 'Táto akcia je dostupná iba v testovacom režime.';
function sandboxClone(st){
  if(!st||st.v!==2||st.sandbox===true)throw new Error('Neplatný zdroj testovacej kópie.');
  const copy=JSON.parse(JSON.stringify(st));
  delete copy.simulationError;copy.sandbox=true;copy.speed=0;copy.settings={...copy.settings,notify:{...copy.settings?.notify,on:false},evPopup:false};
  return copy;
}
function sandboxMoney(amount){
  const err=sandboxGuard();if(err)return err;
  const n=Number(amount);
  if(!Number.isSafeInteger(n)||n<1||n>100000000||S.money+n>1000000000)return 'Zadajte vklad 1 až 100 000 000 € (najviac 1 mld. na účte).';
  post('vklad','TEST – vklad testovacích prostriedkov',n);return '';
}
function sandboxUnlock(){
  const err=sandboxGuard();if(err)return err;
  S.career={...S.career,free:true,level:LEVELS.length};S.company.euLicense=true;S.company.euLicensePending=null;return '';
}
function sandboxDeliver(){
  const err=sandboxGuard();if(err)return err;
  const pending=S.deliveries.filter(d=>d.txt!=='Externá preprava');
  if(!pending.length)return 'Žiadna technika nečaká na dodanie.';
  for(const d of pending)d.eta=S.t;
  tickDeliveries();return '';
}
function sandboxBuild(){
  const err=sandboxGuard();if(err)return err;
  const building=campus().build,branches=Object.values(S.company.branchCampuses||{}).flatMap(x=>x.build||[]),facilities=materialsState().owned.filter(f=>f.readyAt>S.t);
  if(!building.length&&!branches.length&&!facilities.length)return 'Nie je rozostavaný areál ani výrobná linka.';
  for(const b of building){b.end=S.t;if(b.own)b.own.until=S.t;}
  for(const b of branches)b.end=S.t;tickCampus();for(const f of facilities)f.readyAt=S.t;return '';
}
function sandboxStock(){
  const err=sandboxGuard();if(err)return err;
  let added=0;
  for(const f of materialsState().owned){
    const opt=D.FACILITY_TYPES[f.type];if(!opt?.recipe||f.readyAt>S.t)continue;
    const a=siteData(f);
    const space=Math.max(0,opt.capacity-totalSiteStock(f)-industryIncoming(f.id).reduce((n,o)=>n+o.qty,0));
    const missing=Object.entries(opt.recipe).map(([k,q])=>[k,Math.max(0,opt.rate*4*q-(a.stock[k]||0))]);
    const total=missing.reduce((n,[,q])=>n+q,0);if(!total)continue;
    for(const [k,q] of missing){
      const n=Math.floor(q*Math.min(1,space/total)*10)/10;if(!n)continue;
      a.stock[k]=(a.stock[k]||0)+n;a.received+=n;added+=n;
      siteRecord(f,'TEST – doplnenie '+D.MATERIAL_PRODUCTS[k].n,n,0);
    }
  }
  return added?'':'Žiadna dokončená výrobná linka s voľným priestorom a chýbajúcimi surovinami.';
}
function sandboxFault(kind,id){
  const err=sandboxGuard();if(err)return err;
  const a=kind==='vehicle'?V(id):kind==='machine'?MA(id):kind==='trailer'?T(id):null;
  if(!a||a.status!=='idle'||!a.city||a.fieldUntil>S.t||a.job||a.on||a.hire)return 'Vyberte voľnú, nepoužívanú vlastnú techniku.';
  const rows=componentRows(a),r=rows.find(x=>x.key===(kind==='machine'?'hydraulic':'brakes'))||rows[0];
  if(!r)return 'Technika nemá servisovateľný komponent.';
  Object.assign(a.components[r.key],{used:r.interval*1.12,at:meterOf(a)});return '';
}
function sandboxHire(k,count){
  const err=sandboxGuard();if(err)return err;
  const n=Number(count),off=Object.hasOwn(OFFICE,k),pos=Object.hasOwn(HIRE_POS,k)?HIRE_POS[k]:null;
  if((!off&&!pos)||!Number.isInteger(n)||n<1||n>10)return 'Vyberte pozíciu a počet 1 až 10.';
  for(let i=0;i<n;i++){const p=off?genOffice(k):genPerson(pos[0],pos[1]);S.market.cand.push(p);hire(p.id);}return '';
}
function sandboxOffers(){
  const err=sandboxGuard();if(err)return err;
  if(S.market.orders.length>400||S.market.sites.length>100||S.market.projects.length>100||S.market.tenders.length>100)return 'Burza je plná. Najprv využite existujúce ponuky.';
  for(let i=0;i<10;i++){genOrder();genIntlOrder();genSite();}
  for(let i=0;i<3;i++){genClientProject();genTender();}return '';
}


/* ---------- 0.82 – Start & Grow ---------- */
const LOCAL_CLIENTS={express:'Regionálny expres',dry:'Lokálny veľkoobchod',curtain:'Regionálna distribúcia',reefer:'Regionálne potraviny',tipper:'Stavebniny a kamenivo',lowbed:'Prenájom stavebnej techniky'};
function startupState(){const x=S.startGrow||(S.startGrow={contacts:{},messages:[]});x.contacts=x.contacts||{};x.messages=Array.isArray(x.messages)?x.messages:[];return x;}
function localBases(){return [...new Set(baseCities())].filter(c=>CITY_IDS.includes(c));}
function localKeyFor(eq,city){return city===S.company.hq?eq:eq+'@'+city;}
function localClient(key){
  if(typeof key!=='string')return null;
  const [eq,city=S.company.hq,...rest]=key.split('@');
  if(rest.length||!Object.hasOwn(LOCAL_CLIENTS,eq)||!CITY_IDS.includes(city))return null;
  const st=startupState(),existing=st.contacts[key];
  if(existing){existing.city=existing.city||city;existing.equip=eq;return existing;}
  if(!localBases().includes(city))return null;
  return st.contacts[key]={key,city,equip:eq,name:LOCAL_CLIENTS[eq]+' '+cn(city),trust:50,done:0,late:0,missed:0,revenue:0,next:0};
}
function localMessage(c,text){const m=startupState().messages;m.unshift({t:S.t,key:c.key,client:c.name,text});m.splice(60);}
function localOpen(key){return S.market.orders.find(o=>o.localKey===key&&!o.contractId&&o.exp>S.t);}
function localActive(key){return S.jobs.some(j=>j.order?.localKey===key);}
function localAgreement(key){return S.contracts.find(c=>c.localKey===key&&c.status==='active');}
function localContacts(city=S.company.hq){if(!localBases().includes(city))return [];return Object.keys(LOCAL_CLIENTS).map(eq=>{const key=localKeyFor(eq,city),c=localClient(key),offer=localOpen(key),inProgress=localActive(key),agreement=localAgreement(key),fit=S.vehicles.some(v=>!serviceFleet(v)&&equipOf(v).eq.includes(eq)&&v.city&&countryOf(v.city)===countryOf(city));return {...c,offer,inProgress,agreement,fit,canRequest:!offer&&!inProgress&&!agreement&&S.t>=c.next,canSign:!offer&&!inProgress&&!agreement&&c.done-c.late>=2&&c.trust>=65&&!!c.last};});}
function localRequest(key){
  const c=localClient(key);if(!c||!localBases().includes(c.city))return 'Neznámy alebo nedostupný zákazník.';
  if(localOpen(key)||localActive(key)||localAgreement(key))return 'Klient už má otvorenú objednávku alebo zmluvu.';
  if(S.t<c.next)return 'Ďalší dopyt najskôr '+fmtT(c.next)+'.';
  const base=c.city,eq=c.equip,cc=countryOf(base);
  const cars=S.vehicles.filter(v=>!serviceFleet(v)&&equipOf(v).eq.includes(eq)&&v.city&&countryOf(v.city)===cc).sort((a,b)=>equipOf(b).pay-equipOf(a).pay),car=cars[0]||null;
  const cargos=D.CARGO.filter(x=>x.eq===eq&&!x.adr&&(!x.winter||isWinter(S.t))&&(!car||equipOf(car).pay>=x.w[0]));
  if(!cargos.length)return 'Klient momentálne nemá dostupný vhodný tovar.';
  const pool=G.cities.filter(x=>countryOf(x[0])===cc);
  for(let i=0;i<24;i++){
    const cargo=pick(cargos);let from=base;let mat=freightMaterial(cargo,base);
    // Foreign ordinary freight is a customer's cargo, not a fictional supply from a Slovak quarry.
    if(mat&&countryOf(mat.from)!==cc)mat=null;
    if(mat){from=mat.from;if(km(base,from)>120)continue;}
    const max=Math.min(120,cargo.maxKm||120),dest=freightCity(from,pool,12,max);
    const to=dest||(km(from,'region-'+base)<=max?'region-'+base:null);
    if(!to||!publishFreight(cargo,car,from,to,false,mat))continue;
    const o=S.market.orders.at(-1);Object.assign(o,{localKey:key,client:c.name,payer:'A',terms:c.trust>=80?7:14,exp:S.t+720});
    o.pay=round(o.pay*(1+Math.max(0,c.trust-50)*.002),5);c.next=S.t+720;
    startupState().active=true;localMessage(c,'Nový dopyt: '+o.title+', '+cn(from)+' → '+cn(to)+' · '+o.pay+' €.');return '';
  }
  return 'Momentálne sa nenašla vhodná regionálna trasa. Skúste neskôr.';
}
function tickLocalMarket(){if(!S.startGrow?.active)return;const x=localBases().flatMap(c=>localContacts(c)).filter(c=>c.fit&&c.canRequest).sort((a,b)=>a.next-b.next)[0];if(x)localRequest(x.key);}
function localDelivered(o,pay,late){
  const c=localClient(o.localKey);if(!c)return;
  c.done++;c.late+=late?1:0;c.trust=Math.max(0,Math.min(100,c.trust+(late?-10:8)));c.revenue=money2(c.revenue+pay);
  c.last={cargo:o.cargo,title:o.title,group:o.group,eq:o.eq,w:o.w,from:o.from,to:o.to,km:o.km,pay:o.pay,cls:o.cls,dh:o.dh,adr:!!o.adr,payer:o.payer||'A',terms:o.terms||14,...(o.materialSiteId?{materialSiteId:o.materialSiteId,grade:o.grade,materialPrice:o.materialPrice,transportOnly:o.transportOnly}:{})};
  c.next=Math.max(c.next,S.t+(late?24:6)*60);localMessage(c,late?'Reklamácia: dodávka prišla neskoro. Dôvera poklesla.':'Dodávka prevzatá načas. Ďakujeme za spoluprácu.');
}
function localContractQuote(key){
  const c=localClient(key);if(!c||!localBases().includes(c.city)||!c.last||c.done-c.late<2||c.trust<65||localAgreement(key)||localOpen(key)||localActive(key))return {error:'Najprv dokončite dve včasné jazdy a nemajte otvorený dopyt.'};
  const o={...c.last,client:c.name,localKey:key,localDirect:true,pay:Math.max(5,round(c.last.pay*1.05,5)),days:[1,2,3,4,5],freqN:'jeden pracovný týždeň',hour:9,weeks:1,terms:c.trust>=80?7:14,payer:'A'};
  const available=p=>!p.busy&&!S.contracts.some(x=>x.status==='active'&&ctDrv(x)===p.id);const v=S.vehicles.find(v=>!roadRentalBound(v)&&!contractBound(v)&&!orderFit(v,o)&&S.staff.some(p=>available(p)&&!driverFit(p,v,o)));
  if(!v)return {error:'Na pravidelnú jazdu potrebujete vhodné voľné vlastné vozidlo a vodiča.'};
  const p=S.staff.find(p=>available(p)&&!driverFit(p,v,o));return {...o,vid:v.id,did:p.id};
}
function localSign(key,expected){
  const q=localContractQuote(key);if(q.error)return q.error;if(q.pay!==expected)return 'Ponuka sa zmenila, obnovte kalkuláciu.';
  const {vid,did,...terms}=q,c={...terms,id:nid(),exp:S.t+60};S.market.contracts.push(c);
  const err=acceptContract(c.id);if(err){S.market.contracts=S.market.contracts.filter(x=>x!==c);return err;}
  c.vid=vid;c.did=did;localMessage(localClient(key),'Potvrdený týždňový kontrakt: 5 pracovných dní, '+c.pay+' € za jazdu.');return '';
}
/* ---------- 0.83 – regional small business, shared dispatch and accounting ---------- */
const SMALL_KINDS={
  dig:{kind:'site',name:'Výkop základov a prípojok',need:'mini',days:1,hours:6,rate:52},
  earth:{kind:'site',name:'Terénne úpravy',need:'backhoe',days:2,hours:6,rate:65},
  haul:{kind:'site',name:'Odvoz zeminy – subdodávka',need:'tipper',days:2,hours:8,rate:72},
  haulTon:{kind:'supply',name:'Vývoz zeminy – cena za tonu',transport:true,billing:'tona'},
  haulTrip:{kind:'supply',name:'Odvoz stavebnej sute – cena za jazdu',transport:true,billing:'jazda'},

  demolition:{kind:'site',name:'Menšia demolácia',need:'mini',attachment:'hammer',days:1,hours:6,rate:77},
  compactRoll:{kind:'site',name:'Hutnenie malej plochy',need:'roller',days:1,hours:6,rate:43},
  compactDumper:{kind:'site',name:'Vnútrostaveniskový presun materiálu',need:'dumper',days:1,hours:6,rate:44},
  localDrive:{kind:'project',name:'Príjazd a zámková dlažba',type:'localDrive'},
  localFence:{kind:'project',name:'Plot a brána',type:'localFence'},
  localDrain:{kind:'project',name:'Odvodnenie pozemku',type:'localDrain'},
  localSlab:{kind:'project',name:'Základová doska',type:'localSlab'},
  localGarden:{kind:'project',name:'Záhradné úpravy',type:'localGarden'},
  localDemo:{kind:'project',name:'Malá demolácia a obnova plochy',type:'localDemo'},
  foundation:{kind:'project',name:'Základy rodinného domu',type:'microFoundation'},
  landscape:{kind:'project',name:'Úprava pozemku a príjazdu',type:'microLandscape'},
  utility:{kind:'project',name:'Výkop pre inžiniersku sieť',type:'microUtility'},
  debris:{kind:'project',name:'Odvoz stavebného odpadu a úprava plochy',type:'microDebris'},
  gravel:{kind:'supply',name:'Kamenivo – súkromný zákazník',grade:'stone32'},
  sand:{kind:'supply',name:'Piesok – súkromný zákazník',grade:'sand'},
  concrete:{kind:'supply',name:'Čerstvý betón – súkromný zákazník',grade:'readymix'},
  rent:{kind:'rent',name:'Prenájom vlastného stroja bez strojníka'},
  operator:{kind:'site',name:'Prenájom stroja so strojníkom',need:'mini',days:2,hours:8,rate:64,day:true}
};
function smallState(){const x=S.smallBusiness||(S.smallBusiness={next:{},results:[]});x.next=x.next||{};x.results=Array.isArray(x.results)?x.results:[];return x;}
function smallMarketList(){return [['site',S.market.sites],['project',S.market.projects],['supply',S.market.orders],['rent',S.market.rentals]].flatMap(([kind,list])=>(list||[]).filter(o=>o.small&&o.exp>S.t).map(o=>({kind,o})));}
function smallOffers(city=S.company.hq){return smallMarketList().filter(({o})=>o.small.city===city).map(({kind,o})=>({...o,marketKind:kind}));}
function smallOptionList(city=S.company.hq){
  const h=smallState();
  return Object.entries(SMALL_KINDS).map(([key,k])=>({key,...k,next:h.next[city+'|'+key]||0,open:smallOffers(city).some(o=>o.small.key===key)}));
}
function smallSupplyCost(o){if(!o.smallSupply)return 0;const f=materialSite(o.materialSiteId);return !f?Infinity:o.concreteBatch?concreteBatchPrice(f,o):f.own?0:money2(o.w*o.materialPrice);}
function smallCompetition(base,city,price){
  const nearest=(S.competitors||[]).filter(c=>rivalActive(c)&&c.fleet>0&&countryOf(c.hq)===countryOf(city)).sort((a,b)=>km(a.hq,city)-km(b.hq,city)).slice(0,3);
  const pool=nearest.length?nearest:[{n:'Regional Works '+cn(city),rep:68,fleet:2},{n:'Local Industrial '+cn(city),rep:76,fleet:5},{n:'City Service '+cn(city),rep:72,fleet:3}];
  return pool.map((c,i)=>({name:c.n,rep:c.rep,available:rnd()<.85&&(!c.living||rivalFree(c)>0),days:i===0?0:1,price:money2(price*(.88+rnd()*.24))}));
}
function smallRequest(key,city=S.company.hq,cls=null){
  const k=SMALL_KINDS[key];if(!k||!localBases().includes(city))return 'Vyberte platnú prevádzku a zákazku.';
  const state=smallState(),cool=city+'|'+key;
  if((state.next[cool]||0)>S.t||smallOffers(city).some(o=>o.small.key===key))return 'Ďalší dopyt bude po '+fmtT(state.next[cool]||S.t+1440)+'.';
  let o,list,price,scale=1;
  const localClientName=(k.kind==='site'?'Stavebný partner ':k.kind==='rent'?'Požičovňa ': 'Súkromný klient ')+cn(city);
  if(k.kind==='site'){
    const need=key==='operator'&&cls&&Object.hasOwn(D.MACHINE_FIT,cls)?cls:k.need;
    const rate=money2((key==='operator'?Math.max(k.rate,D.MODELS.find(m=>m.cls===need)?.rate||0):k.rate)*repMult());
    let start=S.t+2*1440;start=start-(minOfDay(start)-420);while(!isWorkday(start))start+=1440;
    o={id:nid(),kind:k.name,need,attachment:k.attachment||null,city,units:1,days:k.days,hours:k.hours,rate,startBy:start,exp:S.t+1440,client:localClientName,value:money2(rate*k.hours*k.days)};
    list=S.market.sites;price=o.value;
  }else if(k.kind==='project'){
    o=buildProject(k.type,city);o.client=localClientName;o.days=D.PROJECTS[k.type].localBuild?D.PROJECTS[k.type].days[1]:k.type==='microDebris'?5:7;o.exp=S.t+1440;o.price=money2(o.est*1.35);price=o.price;list=S.market.projects;
  }else if(k.kind==='rent'){
    const own=S.machines.find(m=>!m.hire&&m.city===city);const chosen=cls||(own?model(own).cls:'mini');
    if(!D.MODELS.some(m=>m.cat==='machine'&&m.cls===chosen))return 'Vyberte vhodný typ stroja.';
    const rd=rentDayRate(chosen),days=2;o={id:nid(),cls:chosen,city,days,rd,client:localClientName,exp:S.t+1440};list=S.market.rentals;price=rd*days;
  }else if(k.transport){
    const cc=countryOf(city),v=S.vehicles.filter(v=>v.city&&countryOf(v.city)===cc&&equipOf(v).eq.includes('tipper')).sort((a,b)=>equipOf(b).pay-equipOf(a).pay)[0];
    const w=Math.min(16,v?equipOf(v).pay:16);
    if(w<1)return 'Potrebujete vozidlo s dostatočnou nosnosťou.';
    const to=freightCity(city,G.cities.filter(c=>countryOf(c[0])===cc),12,65)||'region-'+city;
    const distance=km(city,to);
    o={id:nid(),title:k.name,cargo:'soil',group:'recycle',eq:'tipper',w,from:city,to,km:distance,cls:'tipper',pay:money2(85+distance*3),dh:12,exp:S.t+1440,client:'Stavebný partner '+cn(city),payer:'A',terms:7,smallHaul:true};
    price=o.pay;list=S.market.orders;
  }else{
    const concrete=k.grade==='readymix',eq=industryEquip(k.grade);
    const v=S.vehicles.filter(v=>v.city&&countryOf(v.city)===countryOf(city)&&equipOf(v).eq.includes(eq)).sort((a,b)=>equipOf(b).pay-equipOf(a).pay)[0];
    const w=concrete?Math.floor(Math.min(14.1,v?equipOf(v).pay:14.1)/CONCRETE_DENSITY*10)/10*CONCRETE_DENSITY:Math.min(12,v?equipOf(v).pay:12);
    if(w<1)return 'Potrebujete vozidlo s dostatočnou nosnosťou.';
    const fs=allMaterialSites().filter(f=>(!f.readyAt||f.readyAt<=S.t)&&countryOf(f.city)===countryOf(city)&&facilityProducts(f).includes(k.grade)&&(concrete?concreteAvailable(f):availableMaterial(f,k.grade))>=w-EARTH_EPS)
      .map(f=>({f,d:facilityDistance(f,city)})).filter(x=>x.d<=(concrete?45:120)).sort((a,b)=>a.d-b.d);
    if(!fs.length)return 'V regióne nie je vhodný modelovaný dodávateľ alebo zásoba.';
    const f=fs[0].f,to=city,from=f.node,km0=km(from,to),materialPrice=f.own?0:sitePrice(f,k.grade);
    o={id:nid(),title:k.name+' · '+D.MATERIAL_PRODUCTS[k.grade].n,cargo:'small-'+k.grade,group:'building',eq,w,from,to,km:km0,cls:'tipper',dh:36,exp:S.t+1440,client:localClientName,payer:'A',terms:7,materialSiteId:f.id,grade:k.grade,materialPrice,transportOnly:false,smallSupply:true,...(concrete?{concreteBatch:{volume:w/CONCRETE_DENSITY,contractId:null,...(f.own?{stockTonnes:Math.min(w,availableMaterial(f,'readymix'))}:{})}}:{})};
    o.pay=money2(smallSupplyCost(o)*1.22+90+km0*3.1);price=o.pay;list=S.market.orders;
  }
  if(!Number.isFinite(price)||price<=0)return 'Nepodarilo sa vytvoriť platnú ponuku.';
  o.small={key,city,name:k.name,base:money2(price),billing:k.kind==='supply'?(k.billing||(key==='concrete'?'jazda':'tona')):k.kind==='rent'||k.day?'deň':k.kind==='site'?'hodina':'dielo',competitors:smallCompetition(key,city,price),won:false};
  list.push(o);state.next[cool]=S.t+1440;return '';
}
function smallLookup(kind,id){return smallMarketList().find(x=>x.kind===kind&&x.o.id===Number(id))?.o;}
function smallCapacity(kind,o){
  const cc=countryOf(o.small.city);
  const driver=v=>S.staff.some(p=>!driverFit(p,v,o));
  if(kind==='supply')return S.vehicles.some(v=>v.city&&countryOf(v.city)===cc&&!orderFit(v,{...o,small:{...o.small,won:true}})&&driver(v));
  if(kind==='rent')return S.machines.some(m=>!m.hire&&m.status==='idle'&&m.city&&countryOf(m.city)===cc&&model(m).cls===o.cls&&!m.siteId&&!m.proj&&wearOf(m)<100&&!componentIssue(m)&&!calendarGuard(['m:'+m.id],S.t+(o.days+1)*1440));
  if(kind==='site')return o.need==='tipper'?S.vehicles.some(v=>v.city&&countryOf(v.city)===cc&&haulTipper(v)&&!haulBlockReason(v)&&driver(v)):S.machines.some(m=>m.city&&countryOf(m.city)===cc&&m.status==='idle'&&!m.siteId&&!m.proj&&!(m.hire?.until<=S.t)&&machineFit(m,o.need,o.attachment)&&S.staff.some(p=>machineOperator(p,m)&&!p.busy&&!p.absent&&!logisticsDriver(p)));
  // A project may also be completed using existing subcontractor mechanics.
  return S.machines.some(m=>m.status==='idle'&&m.city&&countryOf(m.city)===cc);
}
function smallEstimatedCost(kind,o){
  const cc=countryOf(o.small.city);
  const local=a=>a.city&&countryOf(a.city)===cc;
  const min=values=>values.length?money2(Math.min(...values)):null;
  if(kind==='project')return money2(o.est);
  if(kind==='rent')return min(smallRentOptions(o.id).map(m=>ecoWear(m,o.days*7)+ecoCapital(m,o.days*1440)));
  const hours=o.days*o.hours;
  if(kind==='supply'){
    const q={...o,small:{...o.small,won:true}};
    return min(S.vehicles.filter(v=>local(v)&&!orderFit(v,q)).flatMap(v=>S.staff.filter(p=>!driverFit(p,v,q)).map(p=>{const est=estimate(v,p,q);return est.cost-est.material+smallSupplyCost(q);})));
  }
  if(o.need==='tipper')return min(S.vehicles.filter(v=>local(v)&&haulTipper(v)&&!haulBlockReason(v)).flatMap(v=>S.staff.filter(p=>!driverFit(p,v)).map(p=>estimate(v,p,{from:v.city,to:o.city,pay:0,dh:96}).cost+hours*(model(v).f/100*27*S.diesel+18)+ecoWage(p,hours*60)+ecoWear(v,hours*27)+ecoCapital(v,hours*60))));
  return min(S.machines.filter(m=>local(m)&&m.status==='idle'&&!m.siteId&&!m.proj&&machineFit(m,o.need,o.attachment)).flatMap(m=>S.staff.filter(p=>machineOperator(p,m)&&!p.busy&&!p.absent).map(p=>hours*(machineFuel(m)*S.diesel+ecoWear(m,1))+ecoWage(p,hours*60)+ecoCapital(m,hours*60)+(m.city===o.city?0:externalPrice(m.city,o.city,model(m).w)))));
}
function smallQuote(kind,id){
  const o=smallLookup(kind,id);if(!o)return {error:'Ponuka už nie je dostupná.'};
  const b=o.small,units=kind==='site'?o.days*(b.billing==='deň'?1:o.hours):kind==='rent'?o.days:kind==='supply'&&b.billing==='tona'?o.w:1;
  const material=kind==='supply'?smallSupplyCost(o):0;
  return {kind,id:o.id,base:b.base,units,billing:b.billing,material,cost:smallEstimatedCost(kind,o),available:smallCapacity(kind,o),won:b.won,competitors:b.competitors,minimum:money2(Math.max(b.base*.65,material)),maximum:money2(b.base*1.35)};
}
function smallBid(kind,id,total,options=null){
  const o=smallLookup(kind,id),q=smallQuote(kind,id),n=money2(Number(total));
  if(q.error)return q.error;if(q.won)return 'Cena už je dohodnutá.';
  const plan=o.localBuild&&options?projectPlan(o,n,options):null;if(o.localBuild&&options&&!plan)return 'Neplatný cieľ marže alebo rezerva.';
  if(!Number.isFinite(n)||n<q.minimum||n>q.maximum)return 'Cena musí byť v povolenom rozsahu.';
  if(kind!=='project'&&!q.available)return 'Potrebujete voľnú vhodnú techniku a obsluhu.';
  const score=(price,rep,wait)=>price*(1+(100-rep)*.003+wait*.06);
  const rival=q.competitors.filter(x=>x.available).sort((a,b)=>score(a.price,a.rep,a.days)-score(b.price,b.rep,b.days))[0];
  const won=!rival||score(n,S.rep,q.available?0:2)<=score(rival.price,rival.rep,rival.days);
  const r={t:S.t,kind,id:o.id,name:o.small.name,city:o.small.city,my:n,won,winner:won?S.company.name:rival.name,price:won?n:rival.price};
  const h=smallState().results;h.unshift(r);h.splice(50);
  if(!won){const key={site:'sites',project:'projects',supply:'orders',rent:'rentals'}[kind];S.market[key]=S.market[key].filter(x=>x!==o);emit('warn','Ponuku vyhrala konkurencia: '+r.winner+' · '+r.price+' €.');return '';}
  o.small.won=true;o.small.agreed=n;if(plan)o.localBuild.plan={scenario:plan.scenario,margin:plan.margin,reserve:plan.reserve};
  if(kind==='site'){o.rate=n/(o.days*o.hours*o.units);o.value=n;}else if(kind==='rent')o.rd=n/o.days;else if(kind==='supply')o.pay=n;else o.price=n;
  emit('ok','Vyhraná malá zákazka: '+o.small.name+' · '+n+' €. Potvrďte nasadenie pred uplynutím ponuky.');return '';
}
function smallRentOptions(id){
  const o=smallLookup('rent',id);if(!o)return [];
  return S.machines.filter(m=>!m.hire&&model(m).cls===o.cls&&m.status==='idle'&&m.city&&countryOf(m.city)===countryOf(o.city)&&!m.siteId&&!m.proj&&!m.job&&!(m.fieldUntil>S.t)&&wearOf(m)<100&&!componentIssue(m)&&!calendarGuard(['m:'+m.id],S.t+(o.days+1)*1440));
}
function smallSiteExtend(id,days){
  const site=SITE(id);
  if(!site?.small?.won||site.small.key!=='operator'||!['accepted','running'].includes(site.status)||![1,2,3].includes(days))return 'Neplatný alebo ukončený prenájom s obsluhou.';
  const m=MA(site.res.mid),op=P(site.res.op);
  if(!m||!op||m.siteId!==site.id)return 'Stroj alebo strojník nie je rezervovaný.';
  const end=S.t+Math.ceil(((site.days-site.workedDays+days)*7/5+2)*1440);
  const guard=calendarGuard(['m:'+m.id,'p:'+op.id],end);if(guard)return guard;
  const extra=money2(site.rate*site.hours*days);
  site.days+=days;site.value=money2(site.value+extra);site.small.agreed=site.value;
  site.ecoPlanCost=(site.ecoPlanCost||0)+days*site.hours*(machineFuel(m)*S.diesel+ecoWear(m,1))+ecoWage(op,days*site.hours*60)+ecoCapital(m,days*site.hours*60);
  emit('ok','Predĺžený prenájom so strojníkom o '+days+' dní za pôvodnú sadzbu.');return '';
}
function smallRentExtend(mid,days){
  const m=MA(mid),r=m?.rent;
  if(!r?.small||m.status!=='rented'||![1,2,3].includes(days)||S.t>=r.until)return 'Neplatný alebo ukončený prenájom.';
  const end=r.until+days*1440,guard=calendarGuard(['m:'+mid],end+1440);if(guard)return guard;
  r.days+=days;r.until=end;emit('ok','Predĺžený prenájom '+assetName(m)+' do '+fmtT(end)+'.');return '';
}

/* ---------- 0.84 – complete regional construction, labor and tool depot ---------- */
function initLocalBuild(p){
  p.localBuild={version:1,base:p.city,extras:[]};
  if(p.earthwork){p.earthwork.distance=5;const dig=p.phases.find(ph=>ph.k==='dig'),haul=p.phases.find(ph=>ph.k==='haul');const volume=Math.max(10,Math.min(25,Math.round(dig.qty*.4/5)*5));dig.qty=volume;dig.unitSub=Math.max(0,(dig.subPrice-350)/volume);if(haul){haul.qty=volume;haul.unitSub=haul.subPrice/volume;}}
  // One modelled batch is one tonne. Local vans can supply it without exceeding payload.
  for(const ph of p.phases.filter(x=>x.k==='material')){
    ph.w=1;delete ph.sourceId;delete ph.grade;
    const near=sourceOptions(p,ph).filter(x=>!x.own&&x.distance<=120&&countryOf(materialSite(x.id)?.city)===countryOf(p.city)).find(x=>ph.mat!=='gravel'||['stone32','gravel'].includes(x.grade));
    if(near){const f=materialSite(near.id);ph.sourceId=f.id;ph.grade=near.grade;ph.from=f.node;ph.n=D.MATERIAL_PRODUCTS[near.grade].n+' – '+f.name;ph.unitSub=money2(50+near.distance*2.7+near.price*ph.w);delete ph.localPurchase;}
    else{ph.from=p.city;ph.n=D.MATERIALS[ph.mat][0]+' – modelový miestny predajca';ph.localPurchase={gravel:18,pallets:290,pipes:380,steel:760,asphalt:90,concrete:180}[ph.mat]||250;ph.unitSub=ph.localPurchase+55;}
    if(ph.eq==='curtain')ph.eq='dry';ph.subPrice=ph.unitSub*ph.qty;
  }
  p.est=money2(p.phases.reduce((n,ph)=>n+ph.subPrice,0));
}
function localBuildQuote(id,scenario='sub',margin=15,reserve=5){
  const p=S.market.projects.find(p=>p.id===id&&p.exp>S.t&&p.localBuild);
  if(!p||!['sub','mixed','own'].includes(scenario))return {error:'Stavba už nie je dostupná.'};
  const plan=projectPlan(p,p.price,{scenario,margin,reserve});if(!plan)return {error:'Neplatná marža alebo rezerva.'};
  const cmp=projectComparison(p,p.price);
  const rows=p.phases.map((ph,i)=>({name:ph.n,qty:ph.qty,unit:ph.unit||D.PHASE[ph.k].unit,cost:money2(plan.phases[i].cost),ready:scenario==='sub'||scenario==='mixed'&&ph.k!=='build'||cmp.details[i].ready}));
  return {rows,plan,price:money2((plan.cost+plan.contingency)/(1-plan.margin/100)),deposit:money2(p.price*.3),investment:cmp.investment,ready:plan.ready};
}
function localExtraQuote(id,margin=15){
  const p=P_(id);if(!p?.localBuild||p.status!=='active'||p.localBuild.extras.length)return {error:'Dodatok už bol dohodnutý alebo projekt nie je aktívny.'};
  if(!Number.isFinite(margin)||margin<0||margin>25)return {error:'Marža musí byť od 0 do 25 %.'};
  const build=p.phases.find(ph=>ph.k==='build'),mat=p.phases.filter(ph=>ph.k==='material').at(-1);
  const free=ph=>ph&&!ph.done&&!ph.mode&&!ph.res&&!ph.subQty&&!ph.transit&&!ph.queued&&!calList().some(x=>calLive(x)&&x.pid===p.id&&x.i===ph.i);
  if(!free(build)||!free(mat))return {error:'Rozšírenie možno dohodnúť len pred zahájením dotknutých etáp.'};
  const cost=money2(build.unitSub+mat.unitSub),price=money2(cost/(1-margin/100));
  return {pid:id,margin,cost,price,days:3,build:build.i,material:mat.i,description:'Rozšírenie rozsahu – '+mat.n+' (+1 dávka), '+build.n+' (+1 pracovný deň)'};
}
function localExtraAccept(id,margin,expected){
  const q=localExtraQuote(id,margin);if(q.error)return q.error;if(q.price!==expected)return 'Ponuka sa zmenila, obnovte kalkuláciu.';
  const p=P_(id);for(const i of [q.build,q.material]){const ph=p.phases[i];ph.qty++;ph.subDays++;ph.subPrice=money2(ph.subPrice+ph.unitSub);}
  p.price=money2(p.price+q.price);p.est=money2(p.est+q.cost);p.days+=q.days;p.deadline+=q.days*1440;
  p.localBuild.extras.push({...q,t:S.t});if(p.costPlan)p.costPlan=projectPlan(p,p.price,p.costPlan);delete p.budgetRisk;
  emit('ok',p.n+' – zákazník schválil dodatok '+q.price+' €, termín +3 dni. Úhrada pri odovzdaní.');return '';
}
const TEMP_CONSTRUCTION_RATE={stavprac:94,stavmajster:135};
function tempConstructionList(){return S.staff.filter(p=>p.tempConstruction);}
function tempConstructionHire(role,days,count=1){
  const daily=Object.hasOwn(TEMP_CONSTRUCTION_RATE,role)?TEMP_CONSTRUCTION_RATE[role]:null;if(!daily||![7,14,30].includes(days)||!Number.isInteger(count)||count<1||count>3)return 'Vyberte profesiu, 1–3 pracovníkov a dĺžku 7/14/30 dní.';
  if(tempConstructionList().length+count>12)return 'Najviac 12 dočasných pracovníkov.';
  const fee=daily*days*count;if(S.money<fee)return 'Nedostatok hotovosti na agentúrnu zmluvu.';
  post('mzdy','Agentúrni pracovníci – '+OFFICE[role].n+' × '+count+' / '+days+' dní',-fee);
  for(let i=0;i<count;i++){const p=genOffice(role);p.sal=0;p.tempConstruction={daily,until:S.t+days*1440,paid:daily*days};S.staff.push(p);}
  return '';
}
function tempConstructionExtend(id,days){
  const p=P(id),t=p?.tempConstruction;if(!t||t.until<=S.t||![7,14,30].includes(days))return 'Zmluva nie je platná.';
  const fee=t.daily*days;if(S.money<fee)return 'Nedostatok hotovosti.';
  post('mzdy','Predĺženie agentúrnej zmluvy – '+p.n,-fee);t.until+=days*1440;t.paid+=fee;return '';
}
function expireConstructionTemps(){
  for(const p of tempConstructionList().filter(p=>p.tempConstruction.until<=S.t)){
    const c=constructionCrews().find(c=>c.members.includes(p.id));
    if(c){const a=c.assignment,pr=a&&P_(a.pid),ph=pr?.phases[a.i];if(ph?.crewId===c.id){releaseConstruction(pr,ph);ph.mode=null;emit('warn',pr.n+' – čata uvoľnená po uplynutí agentúrnej zmluvy. Hotové práce zostali.');}c.members=c.members.filter(id=>id!==p.id);}
    S.staff=S.staff.filter(x=>x!==p);emit('info',p.n+' – agentúrna zmluva skončila.');
  }
}
function toolDepotReady(city){const d=S.company.localToolDepots?.[city];return !!d&&d.readyAt<=S.t;}
function constructionDepot(city){
  const base=(S.company.localToolDepots||{})[city];
  return {city,exists:!!base,ready:!!base&&base.readyAt<=S.t,readyAt:base?.readyAt||null,price:6500,parked:S.machines.filter(m=>m.city===city&&m.status==='idle'&&model(m).w<=6).map(m=>m.id),kits:constructionCrews().filter(c=>c.kit==='compact').length};
}
function constructionDepotBuild(city){
  if(!localBases().includes(city))return 'Zvoľte vlastnú základňu.';
  const d=constructionDepot(city);if(d.exists)return 'Sklad náradia už existuje.';if(S.money<d.price)return 'Nedostatok hotovosti.';
  post('nakup','Sklad náradia – '+cn(city),-d.price);(S.company.localToolDepots||(S.company.localToolDepots={}))[city]={readyAt:S.t+1440,price:d.price};return '';
}

function startupForecast(days=30){
  if(![7,14,30].includes(days))days=30;
  const end=S.t+days*1440,recv=(S.recv||[]).filter(i=>i.status==='open'&&i.due<=end).reduce((n,i)=>n+i.amt,0),overdue=(S.recv||[]).filter(i=>i.status==='open'&&i.due<S.t).reduce((n,i)=>n+i.amt,0),payroll=(S.staff.reduce((n,p)=>n+(p.sal||0),0)+(S.passenger?.drivers.length||0)*D.BUS_WAGE+(S.railway?.crew.length||0)*D.RAIL_WAGE+(S.railway?.works||[]).reduce((n,c)=>n+c.wage,0))*days/30;
  let months=0,d=new Date(date(S.t));d.setUTCDate(1);d.setUTCHours(0,0,0,0);d.setUTCMonth(d.getUTCMonth()+1);while(d.getTime()<=date(end).getTime()){months++;d.setUTCMonth(d.getUTCMonth()+1);}
  let lease=0,loans=0,insurance=((S.passenger?.fleet||[]).reduce((n,b)=>n+D.BUS_MODELS[b.model].insurance,0)+(S.railway?.locos.length||0)*1100)*days/30,branches=0,campus=(S.passenger?.facilities||[]).filter(f=>f.readyAt<=S.t).reduce((n,f)=>n+D.BUS_INFRA[f.type].upkeep,0)*days/30;
  for(let i=0;i<months;i++){lease+=(S.leases||[]).filter(l=>l.left>i).reduce((n,l)=>n+l.monthly,0);loans+=(S.bank?.loans||[]).filter(l=>l.months-(l.paid||0)>i).reduce((n,l)=>n+l.monthly,0);insurance+=insMonthly();branches+=(S.company.branches||[]).reduce((n,b)=>n+b.rent,0);campus+=campusUpkeep();}
  const fixed=payroll+lease+loans+insurance+branches+campus,base=S.money-fixed;
  return {days,now:money2(S.money),receivable:money2(recv),overdue:money2(overdue),payroll:money2(payroll),lease:money2(lease),loans:money2(loans),insurance:money2(insurance),branches:money2(branches),campus:money2(campus),fixed:money2(fixed),conservative:money2(base),expected:money2(base+recv),reserve:money2(fixed)};
}
const ROAD_RENT_CATS=['car','van','c75','c12','tractor','tipper','trailer'];
function roadRentalBound(v){return !!(v?.roadRental||v?.trl&&T(v.trl)?.roadRental);}
function roadRentalExpired(v){return !!(v?.roadRental&&v.roadRental.until<=S.t||v?.trl&&T(v.trl)?.roadRental?.until<=S.t);}
function roadHireQuote(uid,days=7){
  const u=S.market.used.find(x=>x.id===uid),m=u&&D.MI[u.model];
  if(!m||u.kind||!ROAD_RENT_CATS.includes(m.cat)||m.special||![7,14,30].includes(days)||!Number.isFinite(u.price)||u.price<=0)return {error:'Vyberte cestné vozidlo alebo náves a dobu 7, 14 alebo 30 dní.'};
  const daily=Math.max(12,round(u.price*.0018,1)),fee=money2(daily*days),minutes=Math.round(km(u.city,S.company.hq)+18*60);
  return {uid,days,daily,fee,minutes,buyPrice:u.price};
}
function roadHire(uid,days,expected){
  const q=roadHireQuote(uid,days);if(q.error)return q.error;if(q.fee!==expected)return 'Cena nájmu sa zmenila.';if(S.money<q.fee)return 'Nedostatok hotovosti na nájom.';
  const u=S.market.used.find(x=>x.id===uid),m=D.MI[u.model];post('prenajom','Nájom cestnej techniky – '+m.brand+' '+m.model,-q.fee);S.market.used=S.market.used.filter(x=>x!==u);
  const a=addAsset(m,u.body,null,{wear:Math.min(u.wear,45),odo:u.odo,price:u.price,year:u.year,stk:(days+60)*1440});
  a.usedAgeAtBuy=Math.max(0,date(S.t).getUTCFullYear()-u.year);a.roadRental={daily:q.daily,until:S.t+q.minutes+days*1440,paidUntil:S.t+q.minutes+days*1440,paid:q.fee,buyPrice:q.buyPrice};
  delivery(a,u.city,S.company.hq,'Dodanie prenajatej techniky',q.minutes);return '';
}
function roadHireAccrue(a){const h=a.roadRental;if(!h)return;const n=Math.max(0,Math.ceil((S.t-h.paidUntil)/1440));if(!n)return;const fee=money2(n*h.daily);post('prenajom','Nájom po termíne – '+a.plate,-fee);h.paid=money2(h.paid+fee);h.paidUntil+=n*1440;}
function tickRoadHire(){for(const a of [...S.vehicles,...S.trailers])if(a.roadRental)roadHireAccrue(a);}
function roadHireList(){return [...S.vehicles,...S.trailers].filter(a=>a.roadRental);}
function roadHireAsset(id){const a=V(id)||T(id);return a?.roadRental?a:null;}
function roadHireReturnIssue(a){
  if(!a?.roadRental)return 'Technika nie je v nájme.';
  if(a.status!=='idle'||a.job||a.fieldUntil>S.t||a.city!==S.company.hq||a.trl||a.on||a.proj||a.siteId||a.networkVisit)return 'Technika musí byť voľná, odpojená a v sídle firmy.';
  if(a.cat!=='trailer'&&(contractBound(a)||logisticsVehicle(a)||mkdVehicle(a)||pendOf(a.id)))return 'Najprv ukončite rezervácie a zmluvy.';
  if(calList().some(x=>calLive(x)&&x.keys.includes((a.cat==='trailer'?'t:':'v:')+a.id)))return 'Najprv zrušte rezerváciu kalendára.';return '';
}
function roadHireExtend(id,days,expected){
  const a=roadHireAsset(id);if(!a||![7,14,30].includes(days))return 'Neplatný nájom alebo obdobie.';
  const h=a.roadRental,fee=money2(h.daily*days);if(expected!==fee)return 'Cena sa zmenila.';roadHireAccrue(a);if(S.money<fee)return 'Nedostatok peňazí.';
  post('prenajom','Predĺženie nájmu – '+a.plate,-fee);h.paid=money2(h.paid+fee);h.until=Math.max(S.t,h.paidUntil)+days*1440;h.paidUntil=h.until;return '';
}
function roadHireReturn(id){const a=roadHireAsset(id),err=roadHireReturnIssue(a);if(err)return err;roadHireAccrue(a);if(a.cat==='trailer')S.trailers=S.trailers.filter(x=>x!==a);else S.vehicles=S.vehicles.filter(x=>x!==a);emit('ok','Technika '+a.plate+' vrátená prenajímateľovi.');return '';}
function roadHireBuyoutQuote(id){
  const a=roadHireAsset(id);if(!a)return {error:'Technika nie je v nájme.'};const h=a.roadRental,fee=money2(Math.max(0,Math.ceil((S.t-h.paidUntil)/1440))*h.daily),price=money2(h.buyPrice-Math.min(h.buyPrice*.10,(h.paid+fee)*.25));return {price,fee,after:money2(S.money-price-fee),error:roadHireReturnIssue(a)};
}
function roadHireBuyout(id,expected){const a=roadHireAsset(id),q=roadHireBuyoutQuote(id);if(q.error)return q.error;if(q.price!==expected)return 'Cena odkúpenia sa zmenila.';if(S.money<q.price+q.fee)return 'Nedostatok financií.';roadHireAccrue(a);post('nakup','Odkúpenie prenajatej techniky – '+a.plate,-q.price);a.price=q.price;delete a.roadRental;return '';}

/* Regionálna distribúcia: zásielky, spoločné okruhy a prekladiská. Bez kariérnej brány. */
const REGIONAL_TYPES={
  parcel:{name:'Balíkový rozvoz',client:'Parcel servis',kg:90,litres:550,pieces:12,minutes:10,hours:12},
  retail:{name:'Zásobovanie predajní',client:'Maloobchod',kg:350,litres:1800,pieces:3,minutes:20,hours:18},
  building:{name:'Stavebný rozvoz',client:'Stavebniny',kg:480,litres:1100,pieces:2,minutes:20,hours:18,returns:2},
  collection:{name:'Zvoz zásielok',client:'Regionálny zber',kg:220,litres:950,pieces:5,minutes:15,hours:14,inbound:true},
  express:{name:'Expresné doručenie',client:'Expres servis',kg:35,litres:180,pieces:1,minutes:8,hours:6}
};
const REGIONAL_BILLING={parcel:'Za balík / manipulačnú jednotku',stop:'Za zastávku u zákazníka',km:'Za kilometer okruhu',circuit:'Za celý okruh'};
const REGIONAL_DEPOT={price:16000,kg:4000,litres:20000,minutes:1440};
function regionalState(){
  return S.regionalDistribution||(S.regionalDistribution={shipments:[],runs:[],contracts:[],contacts:{},depots:{}});
}
function regionalContact(city,type){return regionalState().contacts[city+'|'+type]||{done:0,late:0,missed:0,next:0};}
function regionalContactSave(city,type){const r=regionalState();return r.contacts[city+'|'+type]||(r.contacts[city+'|'+type]=regionalContact(city,type));}
const regionalTargetCache=new Map();
function regionalTargets(city){
  if(regionalTargetCache.has(city))return regionalTargetCache.get(city);
  const targets=CITY_IDS.filter(c=>c!==city&&countryOf(c)===countryOf(city))
   .map(c=>({city:c,km:km(city,c)})).filter(c=>c.km>=5&&c.km<=110).sort((a,b)=>a.km-b.km||a.city.localeCompare(b.city));
  regionalTargetCache.set(city,targets);return targets;
}
function regionalOpen(s){return s.status==='offer'&&s.due>S.t;}
function regionalOutstanding(city,type){return regionalState().shipments.some(s=>s.base===city&&s.type===type&&(regionalOpen(s)||['running','loaded'].includes(s.status)));}
function regionalContract(city,type){return regionalState().contracts.find(c=>c.city===city&&c.type===type&&c.status==='active');}
function regionalMarket(city,type){
  if(!localBases().includes(city)||!Object.hasOwn(REGIONAL_TYPES,type))return {error:'Neplatná pobočka alebo druh rozvozu.'};
  const targets=regionalTargets(city);if(!targets.length)return {error:'V okolí pobočky nie je modelované miestne mesto do 110 km.'};
  const t=REGIONAL_TYPES[type],c=regionalContact(city,type);
  const remote=targets[(Object.keys(REGIONAL_TYPES).indexOf(type)+c.done+c.missed+c.late)%Math.min(5,targets.length)];
  const market=money2(22+remote.km*1.35+t.kg*.045+t.pieces*1.8+(type==='express'?28:0)+((t.returns||0)*3));
  return {remote:remote.city,market,client:t.client+' '+cn(city)};
}
function regionalCreate(city,type,c=null){
  const q=regionalMarket(city,type);if(q.error)return q.error;
  const t=REGIONAL_TYPES[type],s={id:nid(),base:city,type,client:q.client,from:t.inbound?q.remote:city,to:t.inbound?city:q.remote,
    kg:t.kg,litres:t.litres,pieces:t.pieces,returns:t.returns||0,market:q.market,created:S.t,due:S.t+t.hours*60,status:'offer',contract:c?.id||null,price:c?.price||null};
  regionalState().shipments.push(s);return '';
}
function regionalRequest(city,type){
  const q=regionalMarket(city,type);if(q.error)return q.error;
  if(regionalContract(city,type))return 'Zákazník objednáva automaticky podľa zmluvy.';
  if(regionalOutstanding(city,type))return 'Zákazník už má otvorenú alebo rozvezenú zásielku.';
  const c=regionalContactSave(city,type);if(c.next>S.t)return 'Ďalší dopyt od '+fmtT(c.next)+'.';
  const e=regionalCreate(city,type);if(!e)c.next=S.t+360;return e;
}
function regionalContacts(city){
  return Object.entries(REGIONAL_TYPES).map(([type,t])=>{
    const c=regionalContact(city,type),q=regionalMarket(city,type),contract=regionalContract(city,type),busy=regionalOutstanding(city,type);
    return {type,name:t.name,...c,...q,contract,canRequest:!q.error&&!contract&&!busy&&S.t>=c.next,canSign:!q.error&&!contract&&!busy&&c.done-c.late>=2&&S.rep>=65};
  });
}
function regionalSign(city,type,price){
  const x=regionalContacts(city).find(c=>c.type===type);
  if(!x?.canSign)return 'Zmluva vyžaduje dve včasné dodávky, reputáciu 65 % a bez otvorenej zásielky.';
  price=price==null?x.market:Number(price);
  if(!Number.isFinite(price)||price<x.market*.65||price>x.market*1.35)return 'Cena je mimo dohodnuteľného rozpätia.';
  const c={id:nid(),city,type,client:x.client,price:money2(price),status:'active',start:S.t,next:S.t,until:S.t+7*1440,issued:0,done:0,late:0,missed:0};
  regionalState().contracts.push(c);tickRegional();return '';
}
function regionalDepot(city){
  const d=regionalState().depots[city];if(!d)return null;
  const occupied=d.stock.filter(x=>x.releaseAt>S.t),reserved=Object.values(d.reservations);
  return {...d,ready:d.readyAt<=S.t,stockKg:occupied.reduce((a,x)=>a+x.kg,0),stockLitres:occupied.reduce((a,x)=>a+x.litres,0),
    reservedKg:reserved.reduce((a,x)=>a+x.kg,0),reservedLitres:reserved.reduce((a,x)=>a+x.litres,0),...REGIONAL_DEPOT};
}
function regionalDepotBuild(city){
  if(!localBases().includes(city))return 'Vyberte vlastnú základňu.';
  if(regionalDepot(city))return 'Prekladisko už existuje.';
  if(S.money<REGIONAL_DEPOT.price)return 'Nedostatok hotovosti.';
  post('nakup','Regionálne prekladisko – '+cn(city),-REGIONAL_DEPOT.price);
  regionalState().depots[city]={city,readyAt:S.t+REGIONAL_DEPOT.minutes,stock:[],reservations:{}};
  return '';
}
function regionalCapacity(v){
  if(!v||!['van','c75','c12','tractor'].includes(v.cat))return null;
  const e=equipOf(v);if(e.eq.includes('tipper')||v.trl&&v.cat!=='tractor')return null;
  const eq=['dry','curtain','reefer'].find(x=>e.eq.includes(x));if(!eq||e.pay<=0)return null;
  const volumes={'peugeot-epartner':3300,'vw-caddy-cargo':3300,'renault-trafic':6000,'vw-crafter':14400,'vw-crafter-2e':11300,'mb-sprinter':14000,'mb-esprinter':14000,'iveco-daily':16000,'ford-transit':11600,'eis-transit-tow':10000};
  return {eq,kg:Math.floor(e.pay*1000),litres:volumes[v.model]||({van:6000,c75:28000,c12:42000,tractor:82000}[v.cat])};
}
function regionalQuote(city,ids,vid,did,billing='circuit',rate=null){
  const err=error=>({error});if(!localBases().includes(city))return err('Vyberte vlastnú základňu.');
  if(!Array.isArray(ids)||ids.length===0||ids.length>8||new Set(ids).size!==ids.length)return err('Vyberte 1 až 8 rôznych zásielok.');
  if(!Object.hasOwn(REGIONAL_BILLING,billing))return err('Neplatný spôsob účtovania.');
  const r=regionalState(),ss=ids.map(id=>r.shipments.find(x=>x.id===id));
  if(ss.some(s=>!s||s.base!==city||!regionalOpen(s)))return err('Niektorá zásielka už nie je dostupná na tejto pobočke.');
  const v=V(vid),p=P(did),cap=regionalCapacity(v);
  if(!cap)return err('Potrebujete dodávku, skriňu, plachtu alebo vhodný náves.');
  const issue=vehicleIssue(v)||driverFit(p,v);if(issue)return err(issue);
  if(countryOf(v.city)!==countryOf(city))return err('Vozidlo musí byť v rovnakej krajine ako pobočka.');
  if(ss.some(s=>s.contract)&&roadRentalBound(v))return err('Pravidelné zmluvy vyžadujú vlastné vozidlo.');
  const depot=regionalDepot(city),out=ss.filter(s=>s.from===city),inbound=ss.filter(s=>s.to===city);
  const summed=(a,k)=>a.reduce((n,s)=>n+s[k],0),returns=summed(out,'returns');
  const reserve={kg:summed(ss,'kg')+returns*25,litres:summed(ss,'litres')+returns*100};
  if(depot?.ready&&(depot.stockKg+depot.reservedKg+reserve.kg>depot.kg||depot.stockLitres+depot.reservedLitres+reserve.litres>depot.litres))return err('Prekladisko nemá voľnú kapacitu na zásielky.');
  let kg=summed(out,'kg'),litres=summed(out,'litres'),peakKg=kg,peakLitres=litres;
  const fits=(k,l)=>k<=cap.kg&&l<=cap.litres&&k>=0&&l>=0;
  if(!fits(kg,litres))return err('Odchádzajúce zásielky prekračujú nosnosť alebo objem vozidla.');
  const stops=[{node:city,picks:out.map(s=>s.id),drops:[],returned:0,minutes:Math.max(5,(depot?.ready?5:12)+out.length*3),label:'Nakládka – '+cn(city),kg,litres}],legs=[];
  const nodes=[...new Set(ss.map(s=>s.from===city?s.to:s.from))];let current=city,circuitKm=0;
  while(nodes.length){
    const choices=nodes.map(node=>{
      const drops=out.filter(s=>s.to===node),picks=inbound.filter(s=>s.from===node),ret=summed(drops,'returns');
      return {node,drops,picks,ret,km:km(current,node),kg:kg-summed(drops,'kg')+summed(picks,'kg')+ret*25,litres:litres-summed(drops,'litres')+summed(picks,'litres')+ret*100};
    }).filter(x=>fits(x.kg,x.litres)).sort((a,b)=>a.km-b.km||a.node.localeCompare(b.node));
    if(!choices.length)return err('Žiadne zostávajúce poradie zastávok sa nezmestí do vozidla.');
    const x=choices[0];legs.push({from:current,to:x.node,km:x.km,w:kg/1000,loaded:kg>0,kg,litres});circuitKm+=x.km;
    kg=x.kg;litres=x.litres;peakKg=Math.max(peakKg,kg);peakLitres=Math.max(peakLitres,litres);
    stops.push({node:x.node,picks:x.picks.map(s=>s.id),drops:x.drops.map(s=>s.id),returned:x.ret,minutes:[...x.drops,...x.picks].reduce((a,s)=>a+REGIONAL_TYPES[s.type].minutes,0),label:'Obsluha – '+cn(x.node),kg,litres});
    current=x.node;nodes.splice(nodes.indexOf(current),1);
  }
  const back=km(current,city);legs.push({from:current,to:city,km:back,w:kg/1000,loaded:kg>0,kg,litres});circuitKm+=back;
  stops.push({node:city,picks:[],drops:inbound.map(s=>s.id),returned:-returns,minutes:(depot?.ready?5:12)+3*(inbound.length+returns),label:'Návrat a odovzdanie – '+cn(city),kg:0,litres:0});
  const fixed=ss.filter(s=>s.contract),spot=ss.filter(s=>!s.contract),market=summed(spot,'market'),fixedPay=summed(fixed,'price');
  const units=billing==='parcel'?summed(spot,'pieces'):billing==='stop'?new Set(spot.map(s=>s.from===city?s.to:s.from)).size:billing==='km'?Math.round(circuitKm*100)/100:1;
  const recommended=spot.length?money2(market/Math.max(.01,units)):0;
  const chosen=rate==null||rate===''?recommended:Number(rate),spotPay=spot.length?money2(chosen*units):0;
  if(spot.length&&(!Number.isFinite(chosen)||chosen<=0||spotPay<market*.65||spotPay>market*1.35))return err('Sadzba musí byť v rozpätí 65–135 % trhovej ceny.');
  const prices={};let remaining=Math.round(spotPay*100);
  spot.forEach((s,i)=>{const cents=i===spot.length-1?remaining:Math.min(remaining,Math.round(spotPay*100*s.market/market));prices[s.id]=cents/100;remaining-=cents;});
  fixed.forEach(s=>prices[s.id]=s.price);
  const due=Math.min(...ss.map(s=>s.due)),pay=money2(spotPay+fixedPay),order={regionalRun:true,title:'Regionálny rozvoz',client:'Regionálna distribúcia '+cn(city),from:city,to:city,eq:cap.eq,w:peakKg/1000,km:circuitKm,pay,terms:7,payer:'A',dh:(due-S.t)/60,exp:due,legs,stops};
  const fit=orderFit(v,order);if(fit)return err(fit);
  const est=estimate(v,p,order),end=S.t+Math.ceil(est.time*1.25)+30;
  if(end>due)return err('Okruh s časovou rezervou nestihne termín najskoršej zásielky.');
  const conflict=calendarGuard(calVehicleKeys(vid,did),end)||homeOrderFit(v,p,order,est);if(conflict)return err(conflict);
  // Pravidelné linky používajú rezervu skutočnej dĺžky celého okruhu, vrátane obsluhy.
  for(const slot of contractSlots(v))if(end+homeTravel(v,city,p,est.tot/speedOf(v)*60,slot.c.from)>slot.t+60)return err('Okruh koliduje s pravidelnou linkou '+slot.c.client+'.');
  return {order,ids:[...ids],prices,billing,rate:chosen,recommended,units,market,fixedPay,spotPay,pay,cap,peakKg,peakLitres,reserve,depot:!!depot?.ready,returns,end,due,est};
}
function regionalRecommend(city,vid,did){
  const ids=[];for(const s of regionalState().shipments.filter(s=>s.base===city&&regionalOpen(s)).sort((a,b)=>a.due-b.due||a.id-b.id)){
    if(ids.length<8&&!regionalQuote(city,[...ids,s.id],vid,did).error)ids.push(s.id);
  }return ids;
}
function regionalDispatch(city,ids,vid,did,billing,rate){
  const q=regionalQuote(city,ids,vid,did,billing,rate);if(q.error)return q.error;
  const r=regionalState(),v=V(vid),id=nid(),o={...q.order,id:nid(),regionalRun:id};
  const run={id,city,vid,did,ids:q.ids,stops:o.stops.map(x=>({...x})),km:o.km,pay:q.pay,billing:q.billing,rate:q.rate,start:S.t,status:'running',completed:0,returned:0,invoiceIds:[],depot:q.depot};
  r.runs.push(run);
  for(const sid of q.ids){const s=r.shipments.find(x=>x.id===sid);s.status='running';s.run=id;s.price=q.prices[sid];}
  if(q.depot)r.depots[city].reservations[id]={...q.reserve};
  const steps=[{...makeDrive(v.city,city,false,'Pristavenie na pobočku'),approach:true}];
  for(let i=0;i<o.stops.length;i++){steps.push({...makeWait(o.stops[i].minutes,o.stops[i].label,'regionalStop'),stopIndex:i});const l=o.legs[i];if(l)steps.push({...makeDrive(l.from,l.to,l.loaded,l.loaded?'Regionálny rozvoz / zvoz':'Prázdny návrat'),weight:l.w});}
  const job=startJob({kind:'order',vid,did,order:o,origin:v.city,due:q.due,steps,regionalInvoices:[],onboard:0});run.job=job.id;
  S.stats.started=(S.stats.started||0)+ids.length;
  emit('info',v.plate+': regionálny okruh – '+ids.length+' zásielok, '+(o.stops.length-2)+' zákazníckych zastávok.');return '';
}
function regionalStop(job){
  const r=regionalState(),run=r.runs.find(x=>x.id===job.order.regionalRun),st=job.order.stops[job.steps[job.si].stopIndex];if(!run||!st)return;
  const index=job.steps[job.si].stopIndex;
  if(index<run.completed)return; // idempotentné pri obnovení uloženej hry.
  let inboundKg=0,inboundLitres=0;
  for(const id of st.drops){
    const s=r.shipments.find(x=>x.id===id);if(!s||s.run!==run.id||s.status!=='loaded')continue;
    const late=S.t>s.due,pay=money2(s.price*(late?.75:1)),inv=invoiceIssue({client:s.client,payer:'A',terms:7},pay,REGIONAL_TYPES[s.type].name+' – '+cn(s.from)+' → '+cn(s.to));
    s.status='delivered';s.deliveredAt=S.t;s.late=late;s.earned=pay;s.invoice=inv.id;run.invoiceIds.push(inv.id);job.regionalInvoices.push(inv.id);inv.regionalEcoKey='j:'+job.id;
    job.ecoRevenue=money2((job.ecoRevenue||0)+pay);
    const c=regionalContactSave(s.base,s.type);c.done++;if(late)c.late++;
    const contract=r.contracts.find(x=>x.id===s.contract);if(contract){contract.done++;if(late)contract.late++;}
    S.stats.done++;marketDelivery(s.to);if(late)S.stats.late++;S.rep=Math.max(0,Math.min(100,S.rep+(late?-2:.6)));
    const o={...s,eq:job.order.eq,km:km(s.from,s.to)};S.stats.byEq=S.stats.byEq||{};S.stats.byEq[o.eq]=(S.stats.byEq[o.eq]||0)+1;
    S.stats.maxKm=Math.max(S.stats.maxKm||0,o.km);const kr=CITY[s.to].kraj;S.stats.kraje=S.stats.kraje||[];if(SK_KRAJE.includes(kr)&&!S.stats.kraje.includes(kr))S.stats.kraje.push(kr);
    perfAdd('v',job.vid,0,pay);perfAdd('v',job.vid,3,1);perfAdd('p',job.did,0,pay);perfAdd('p',job.did,1,1);if(late){perfAdd('v',job.vid,4,1);perfAdd('p',job.did,2,1);}perfAdd('k','preprava',0,pay);perfAdd('k','preprava',1,1);perfRoute(o,pay);
    if(s.to===run.city){inboundKg+=s.kg;inboundLitres+=s.litres;}
    emit(late?'warn':'ok',V(job.vid).plate+': '+REGIONAL_TYPES[s.type].name+' doručené · '+inv.no+' · '+pay+' €.');
  }
  for(const id of st.picks){const s=r.shipments.find(x=>x.id===id);if(s?.status==='running'&&s.run===run.id)s.status='loaded';}
  if(st.returned<0){run.returned=-st.returned;inboundKg+=run.returned*25;inboundLitres+=run.returned*100;}
  const d=run.depot?r.depots[run.city]:null,reservation=d?.reservations?.[run.id];
  if(d&&reservation){
    if(index===0){reservation.kg-=st.kg;reservation.litres-=st.litres;}
    if(index===run.stops.length-1){delete d.reservations[run.id];if(inboundKg||inboundLitres)d.stock.push({run:run.id,kg:inboundKg,litres:inboundLitres,releaseAt:S.t+120});}
  }
  run.completed=index+1;job.onboard=st.kg/1000;run.onboardKg=st.kg;run.onboardLitres=st.litres;
}
function regionalMiss(s){const c=regionalContactSave(s.base,s.type);c.missed++;if(s.contract){const contract=regionalState().contracts.find(x=>x.id===s.contract);if(contract){contract.missed++;post('pokuty','Nevybavená distribúcia – '+s.client,-money2(contract.price*.3));S.rep=Math.max(0,S.rep-1);}}}
function regionalFinish(job){
  const r=regionalState(),run=r.runs.find(x=>x.id===job.order.regionalRun);if(!run||run.status!=='running')return;
  const missed=r.shipments.filter(s=>s.run===run.id&&['running','loaded'].includes(s.status));
  missed.forEach(s=>{s.status='failed';s.closed=S.t;regionalMiss(s);});
  run.status=missed.length||run.completed!==run.stops.length?'failed':'done';run.end=S.t;run.earned=job.ecoRevenue||0;
  const d=r.depots[run.city];if(d)delete d.reservations[run.id];
}
function tickRegional(){
  const r=S.regionalDistribution;if(!r)return;
  for(const s of r.shipments)if(s.status==='offer'&&s.due<=S.t){s.status='expired';s.closed=S.t;regionalMiss(s);}
  for(const c of r.contracts)if(c.status==='active'){
    if(S.t>=c.until){if(!r.shipments.some(s=>s.contract===c.id&&['offer','running','loaded'].includes(s.status)))c.status='done';continue;}
    if(S.t>=c.next){c.next+=1440;if(!regionalOutstanding(c.city,c.type)&&!regionalCreate(c.city,c.type,c))c.issued++;else{c.missed++;post('pokuty','Vynechaný denný rozvoz – '+c.client,-money2(c.price*.3));S.rep=Math.max(0,S.rep-1);}}
  }
  for(const d of Object.values(r.depots))d.stock=d.stock.filter(x=>x.releaseAt>S.t);
  if(S.t%60===0){
    // Nedotknúť sa otvorených zásielok ani faktúr aktívneho okruhu.
    const active=new Set(r.runs.filter(x=>x.status==='running').map(x=>x.id));
    r.shipments=r.shipments.filter(s=>['offer','running','loaded'].includes(s.status)||active.has(s.run)).concat(r.shipments.filter(s=>!['offer','running','loaded'].includes(s.status)&&!active.has(s.run)).slice(-80));
    r.runs=r.runs.filter(x=>x.status==='running').concat(r.runs.filter(x=>x.status!=='running').slice(-60));
    r.contracts=r.contracts.filter(x=>x.status==='active').concat(r.contracts.filter(x=>x.status!=='active').slice(-50));
  }
}
function regionalList(city){const r=regionalState();return {shipments:r.shipments.filter(s=>s.base===city),runs:r.runs.filter(x=>x.city===city),contracts:r.contracts.filter(x=>x.city===city),depot:regionalDepot(city)};}
function regionalEcoInvoices(row,ids){
  const invs=(ids||[]).map(id=>S.recv.find(x=>x.id===id)).filter(Boolean);
  row.regionalInvoices=ids||[];row.finance=invs.reduce((a,x)=>a+(x.fee||0)+(x.collectionFee||0),0);
  row.cash=invs.filter(x=>['paid','factored'].includes(x.status)).reduce((a,x)=>a+x.amt,0);
  // Účtovný detail má iba jedno pole faktúra; jednotlivé čísla sú v zásielkach a vo financiách.
  return row;
}

window.ENGINE = {
  investmentBoard,investmentRefresh,operatingSites,
  rivalCompany,rivalCompanies,rivalMapState,rivalAcquisitionIssue,livingMarket,livingMarketMap,marketIndex,marketFreightIndex,worldOperations,
  industrialLinks,industrialNodes,industrialOptions,industrialMode,industrialSave,industrialInfo,industrialToggle,industrialRemove,industrialVehicleReserved,
  FLEET_MAX_ORDERS,fleetOrders,fleetQuote,fleetDispatch,fleetGroups,
  COMMAND_MAX_UNITS,COMMAND_MAX_STOPS,commandVehicleIssue,commandMoveQuote,commandMove,commandSpotOrders,commandOrderQuote,commandAcceptOrder,
  YARD_TYPES,YARD_CELLS,YARD_COLS,yardInfo,yardQuote,yardEdit,
  VO_ROLES,voState,voOpen,voSet,voAction,voTeam,voCheck,voAnalyse,voSecurity,voList,STATE_LVL,motorwayOffers,eastBoard,tenderProfile,tenderScore,tenderEvaluation,
  REGIONAL_TYPES,REGIONAL_BILLING,REGIONAL_DEPOT,regionalState,regionalContacts,regionalRequest,regionalSign,regionalDepot,regionalDepotBuild,regionalCapacity,regionalQuote,regionalRecommend,regionalDispatch,regionalList,
  localBases,localContacts,localRequest,localContractQuote,localSign,startupState,smallState,smallOffers,smallOptionList,smallRequest,smallQuote,smallBid,smallRentOptions,smallRentExtend,smallSiteExtend,startupForecast,roadHireQuote,roadHire,roadHireList,roadHireExtend,roadHireReturn,roadHireReturnIssue,roadHireBuyoutQuote,roadHireBuyout,
  SERVICE_NETWORKS,networkState,networkContract,setNetworkPolicy,networkCandidates,networkQuote,networkSignature,networkBook,networkPosition,deferredStockPlan,
  integratedState,chainBuildTerminal,chainTerminalInfo,chainTerminalUpgrade,chainTerminalEquipment,chainQuote,chainStart,chainSetMode,chainCancel,chainSources,chainDestinations,chainRailOptions,chainSaleQuote,chainSaleSign,chainSaleClose,railRent,railRentExtend,railRentReturn,railWagonService,railConsistSave,railConsistDelete,railConsistSplit,railShunt,railCrewTransfer,railLineCrew,railLineSettings,RAIL_WORK_MACHINES,railWorkBuy,railWorkTransferQuote,railWorkTransfer,railTenderQuote,railTenderStart,railTenderOptions,
  terminalSnapshot,transitWeather,SHIPS,SHIP_PORTS,SHIP_GOODS,SHIP_WORKS,shipState,shipPort,shipBuild,shipBuy,shipManage,shipPolicy,shipValue,shipOffers,shipDispatch,shipForward,shipMap,
  LOG_CITIES,freightHubs,logQuote,logState,logBuild,logTargets,logSupply,logSign,logAction,
  airports,airportOffers,airMapState,airBase,airSettings,airStaffHire,airStaffRelease,airSupply,AIRPORTS,AIRCRAFT,airState,airBuy,airSell,airValue,airOffers,airDispatch,airService,
  railAutomation,setRailAutomation,railCareQuote,railwayState,railwayNetwork,railCities,railBuildQuote,railBuild,railHireWorks,railFireWorks,railEdgeCapacity,railTimetable,railServiceCost,RAIL_PASS_TYPES,railFreightQuote,railOpenFreightLine,railIntermodalQuote,railIntermodalDispatch,railAssetLocked,railPassengerQuote,railPassengerDispatch,railOpenLine,railCloseLine,railRoute,railLicense,railBuy,railHire,railFire,railSell,railAssetValue,railwayValue,railService,railRefresh,railQuote,railDispatch,railMapState,railStatus,
  busState,busMaintenanceInfo,setBusMaintenance,busBaseCities,busLicense,busIntlLicense,BUS_INTL_LICENSE,busBuy,busRenew,busLeasePrice,busDealerModels,busDealerQuote,buyUsedBus,busHire,busFire,busSell,busService,busSign,busCancel,busLineQuote,busNext,busLineState,busStatus,busValue,busRoutes,busRoute,busLineRoute,busKind,busLong,busTender,busTenderWindow,busIntl,busSlots,busFits,busCustom,busDeleteCustom,busBuild,busFacilityReady,busInfraValue,busPosition,busMapPath,busMapState,busServiceQuote,busReservations,busStops,busStationBoard,
  simulationSpeeds,normalizeSpeed,setSimulationSpeed,get simulationStage(){return simulationStage;},
  sandboxClone,sandboxMoney,sandboxUnlock,sandboxDeliver,sandboxBuild,sandboxStock,sandboxFault,sandboxHire,sandboxOffers,
  get S() { return S; }, set S(v) { S = v; },
  CITY, CITY_IDS, cn, km, route, along, roadKm, ferryPart, ferryCost, travelTime, fmtT, fmtDate, date, minOfDay, isWorkday,
  starterCapital, newState, step, catchUp, on, emit, post, publicProjectFinance,projectVehicleAvailable,billPublicProject,publicAmendmentQuote,requestPublicAmendment,infrastructureList,planInfrastructure,
  V, T, MA, P, J, SITE, model, assetName, equipOf, wearOf, stkOk, statusText, vehicleIssue, orderFit, driverFit, estimate, hasLic,
  jobLabel, jobEta, jobProgress, jobPos, posOf, economyRows, economyProfit, projectEconomy,
  serviceFleet,workshopJourney,serviceContract,contractServiceCity,contractServiceFree,supportQuote, dispatchSupport, acceptOrder, relocate, moveMachine, machineTransportOptions, externalPrice, acceptSite, cancelSite, siteReady,
  buy, dealerModels, dealerQuote, buyUsed, usedCategory, usedModel, sell, service, stk, couple, uncouple, hire, fire, assetValue, autoAssign,
  businessState,partnerFreightQuote,partnerFreightAccept,supplyQuote,supplySign,supplyCancel,drawbarTow,trailerFits,driveLicence,
  LEDGER_CAT, ledgerWindow, pendOf, cancelPend, busyForQueue, materialAfterService, autoPick, ctDrv, HIRE_POS, adFee, advertise, speedOf, isOp, WEATHER, KRAJE, EU_WEATHER, roadFactor, reward, thirteenth, teamEvent, buildSchool, SCHOOL, buildWarehouse, OFFICE, officeN, autoCap, autoList, contractSlots, tank, tankCap, wholesale, buyTank, acqPrice, buyCompany, CAMPAIGN, camp, chOpen, missionState, claimMission, TRAITS, favOf, rewardDotm, CAMPUS, cLv, campus, campusCan, campusUpgrade, campusBuilding, branchCampusInfo, branchCampusQuote, branchCampusUpgrade, branchCampusFuel, branchCampusWash, ownCrew, campusValue, campusUpkeep, parkCap, railQuote, acceptRail, PAYER, ensureTerms, factor, factorFee, collect, recvOpen, negotiate, FUEL_CARDS, setFuelCard, lockFuel, fuelPrice, cardDisc, LEVELS, FEATURES, unlocked, lockMsg, careerProgress, level, genEvent, resolveEvent, EVENTS, DIFF, bestAssign, dispatchAdvice, dispatchUtilization, freightGroup, freightTargets, replenishFreight, setAuto, toggleAutoVehicle, isAuto, contractBound, yearReport, isForeign, countryOf, buyEuLicense, SK_KRAJE, season, rentOut, rentDayRate, installWinter, acceptWinter, assignWinter, winterBound, BRANCH_TYPES, branchRent, branchSetup, openBranch, closeBranch, isBase, INS_PLANS, insMonthly, insMalus, setInsurance, ranking, rfqBid, playerRev30, monthResult, monthKey, depreciationMonth, REV, OPEX, GUIDE, marketSalary, trainOptions, train, raiseSalary, installAdr, acceptContract, assignContract, cancelContract, mkdContractView, mkdTerms, mkdIndexedPay, mkdAllocation, mkdSlot, mkdVehicle, mkdDriver, FREQ, logisticsVehicle, logisticsDriver, logisticsFit, logisticsDriverFit, logisticsView, logisticsLeaseOptions, logisticsHireQuote, logisticsPlan, replaceLogistics, LOG_SHIFT, LOG_SHIFT_N, LOG_BILL_N, logisticsCalendar, bankInfo, developmentGrantInfo, claimDevelopmentGrant, loanRate, annuity, takeLoan, repayLoan, debt, leasePayoffQuote, settleLease,
  WORKSHOP_PARTNERS, COMP_DEFS, workshopState, assignPermanent, garageInfo, garageRequestDetails, runGarageMaster, approveGarageRequest, declineGarageRequest, warehouseClerkInfo, setWarehouseClerk, runWarehouseClerk, warehouseClerkNeeds, componentRows, serviceDue, maintenanceOptions, maintenanceQuote, plannedMaintenanceOptions, plannedMaintenanceQuote, diagnostic, workshopRate, bundleQuote, workshopBundle, workshopSlotFree, suggestWorkshopSlot, saveWorkshopBundle, workshopShortages, stockAt, planTasks, homeReturnStatus, tyreQuote, workshopCatalog, productInfo, partnerQuote, workshopPreferred, partnerName, stockCount, stockReserved, stockAvailable, stockIncoming, orderWorkshop, serviceFree, workshopCapacity,
  MACHINE_HIRE_PROVIDERS, MACHINE_HIRE_TERMS, machineHireQuote, hireMachine, returnHiredMachine, rentalReturnIssue, extendMachineHire, machineInvestment, machineAttachment, attachmentOptions, fitAttachment, machineFuel, machineFit, machineOperator,
  OFFICE_SHIFTS, officeOnDuty, officeDuty, setOfficeShift, foremanStatus, setForeman, managementInfo, setManagement, runManagement, managementResolve,
  roadBoard,findRoadClient,roadEligible,roadChoices,roadAssign,roadCheck,divisionQuote,buyRoadBase,CONSTRUCTION_KITS, CONSTRUCTION_SPECIALITIES, localBuildQuote, localExtraQuote, localExtraAccept, tempConstructionHire, tempConstructionExtend, tempConstructionList, constructionDepot, constructionDepotBuild, constructionStages, constructionStage, constructionReadiness, roadSections, setRoadSupply, concreteInfo, concreteSources, setConcretePlan, clearConcretePlan, concreteDispatchQuote, concreteDispatch, CONSTRUCTION_MAX_UNITS, constructionUnits, constructionAsset, constructionOperator, constructionTransportOptions, constructionMachineFit, constructionMachineCheck, assignConstructionMachine, stopConstructionMachine, constructionCrews, constructionCrew, constructionNeed, constructionQuote, constructionCheck, saveConstructionCrew, clearConstructionCrew, assignConstruction, stopConstruction, projectComparison, projectPlan, projectOwnEstimate,
  CAL_KINDS, calendarPlans:calList, calendarConflict, calendarGuard, calendarBlockingPlans, calendarBlockText, projectHaulConflicts, calendarActual, calResourceName, saveCalendar, cancelCalendar, calendarMaterialCount,
  fleetVehicleType,plantPackageQuote,buyPlantPackage,plantInfo,plantOptions,plantAssign,plantRelease,plantMode,quarryMix,quarryUpgrade,plantProjectVehicle,plantProjectFit,plantProjectDriver,projectSupplierEditable,plantProjectOptions,QUARRY_GRADES,
  FACTORY_MARKETS, DAILY_SALE_LIMIT, saleRemaining, quarrySales, quarrySalesSet, materialSite, materialSites, siteInfo, storageFacility, plantTransferDestinations, plantDemandOffers, plantRivalOffers, plantPickupQuote, plantPickup, plantExportRules, plantExportRule, plantDemandHistory, plantBatchPlan, plantBatchDispatch, plantConcreteProjects, isTipper, haulTipper, haulBlockReason, soilHandling, industryStatus, industryContracts, industryQuote, industrySign, industryCancel, industrySources, industryOrderQuote, industryOrder, industryTransportOptions, industrySaleQuote, industrySale, industryRules, industryRule, industryEquip, industryAssign, industryRepair, industryInfo, industryCampuses, facilityDistance, sourceOptions, projectSource, projectSupplierChangeQuote, setProjectSupplier, destinationOptions, haulDestination, setProjectDestination, buyMaterialFacility, setMaterialFacility, buyRubble, sellMaterial, P_, buildProject, acceptProject, bid, startOwn, landPrice, phaseAvailable, projectMachines, projectReleasePending,projectReleaseWhen,releaseProjectResource,retainProjectResource, siteReport, projectWorkNow, projectWorkEnd, setProjectWeekend, PROJECT_SHIFT_OPTIONS, projectShiftMinutes, setProjectShift, setProjectDistance, machineOutput, tipperCapacity, projectPhaseFinished, projectPhaseProgress, siteDeploy, loadingAfterDig, siteSetLoading, siteSetTruck, projectLogistics, projectSubDue, subcontractLeft, subcontractQuote, subCanOrder, subOffers, negotiateSub, subPartnerList, subRelation, subPartner, subcontract, ownDig, ownHaul, materialRun, materialDispatchPlan, dispatchMaterials, cancelProject, lateDays, cityFactor, tyreService, refuelNow, migrate, tyreWear, isWinter, winterOk, tollFor, fuelPerKm
};
})();
