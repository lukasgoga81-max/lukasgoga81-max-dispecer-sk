import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function fixture(type = 'plocha', city = 'PO', articulated = false) {
  let seed = 123456789;
  const math = Object.create(Math);
  math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const ctx = { window: {}, console, Intl, Math: math, Date, JSON, Float64Array, Int32Array, Uint8Array, Infinity };
  vm.createContext(ctx);
  for (const file of ['geo.js', 'data.js', 'engine.js']) vm.runInContext(readFileSync(new URL('../app/game/js/' + file, import.meta.url), 'utf8'), ctx);
  const E = ctx.window.ENGINE, D = ctx.window.DATA;
  const pack = {
    money: 300000,
    items: [['jcb-3cx'], ['jcb-3cx'], ['man-tgs-41'], ['man-tgs-41']],
    staff: [['operator', ['B', 'STROJ']], ['operator', ['B', 'STROJ']], ['driver', ['B', 'C1', 'C']], ['driver', ['B', 'C1', 'C']]]
  };
  if(articulated){
    pack.items=[['daf-xg480'],['krone-profiliner']];
    pack.staff=[['driver',['B','C1','C','CE']]];
    if(articulated===2){pack.items.push(['scania-r450'],['krone-profiliner']);pack.staff.push(['driver',['B','C1','C','CE']]);}
  }
  const S = E.newState({ id: 'test' }, { name: 'Stavby Test', hq: 'PO', ico: '12345678' }, pack, 'normalna', 'free');
  if(articulated===2)assert.equal(E.couple(S.vehicles[1].id,S.trailers[1].id),'');
  const p = E.buildProject(type, city, {legacy:true});
  p.status = 'active'; p.price = 100000; p.client = 'Testovací klient';
  S.projects.push(p);
  return { E, S, p, D, ctx, machines: S.machines, tippers: S.vehicles };
}
const equalFloat = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} ≠ ${expected}`);
const steps = (E, count) => { for (let i = 0; i < count; i++) E.step(); };
test('Počasie a začiatok ďalšej pracovnej zmeny',()=>{
  const {E,S,p}=fixture();
  const region=E.CITY[p.city].kraj;
  S.weather[region]='burka';
  assert.equal(E.siteReport(p).factor,.6);
  S.weather[region]='jasno';
  assert.equal(E.siteReport(p).factor,1);
  while(E.projectWorkNow(p))S.t++;
  const {next}=E.siteReport(p);
  assert.ok(next>S.t&&E.projectWorkNow(p,next)&&!E.projectWorkNow(p,next-1));
});
const until = (E, S, target) => steps(E, target - S.t);
const subPayments = S => S.ledger.filter(x => x.cat === 'subdodavky');
const assign = (E, p, m) => E.ownDig(p.id, 0, { mid: m.id, opId: m.op, transport: { method: 'external' } });
test('výkop, odvoz a materiál bežia súčasne; výstavba začne po prvom pripravenom úseku', () => {
  const { E, S, p, machines, tippers } = fixture();
  const [dig, haul, material, build] = p.phases;
  dig.qty = 50; haul.qty = 30; material.qty = 4; material.from = 'KE'; material.w = 10;
  assert.ok(E.phaseAvailable(p, dig));
  assert.ok(E.phaseAvailable(p, haul));
  assert.ok(E.phaseAvailable(p, material));
  assert.equal(E.phaseAvailable(p, build), false);
  assert.notEqual(E.subcontract(p.id, build.i), '');
  assert.equal(assign(E, p, machines[0]), '');
  assert.equal(assign(E, p, machines[1]), '');
  assert.equal(E.ownHaul(p.id, haul.i, [{ vid: tippers[0].id, did: tippers[0].drv }]), '');
  assert.equal(E.materialRun(p.id, material.i, tippers[1].id, tippers[1].drv), '');
  assert.equal(material.transit, 1);
  S.t = 59; steps(E, 60);
  equalFloat(dig.done, 2);
  equalFloat(haul.done, 1);
  assert.equal(E.projectMachines(dig).length, 2);
  assert.ok(material.done + material.transit >= 1);
  until(E, S, 400);
  assert.ok(material.done >= 1, 'dovoz skončí ešte počas výkopových prác');
  assert.ok(dig.done < dig.qty);
  assert.equal(E.phaseAvailable(p, build), true);
  assert.ok(E.constructionReadiness(p,build).ready>=1);
  assert.ok(E.constructionReadiness(p,build).ready<10);
  assert.equal(E.subcontract(p.id,build.i),'');
});
test('viac rýpadiel dokončí fázu rýchlejšie a uvoľní všetky jednotky bez nadpráce', () => {
  const { E, S, p, machines } = fixture();
  const dig = p.phases[0]; dig.qty = 1;
  for (const m of machines) assert.equal(assign(E, p, m), '');
  assert.notEqual(assign(E, p, machines[0]), '');
  const before = machines.map(m => m.mth);
  S.t = 59;
  steps(E, 29);
  assert.ok(dig.done < dig.qty);
  steps(E, 1);
  assert.equal(dig.done, dig.qty);
  assert.equal(dig.res, null);
  machines.forEach((m, i) => {
    equalFloat(m.mth - before[i], 0.5);
    assert.equal(m.status, 'idle');
    assert.equal(m.proj, null);
    assert.equal(E.P(m.op).busy, null);
  });
});
test('zrušenie projektu uvoľní všetky nasadené rýpadlá aj pri presune', () => {
  const { E, S, p, machines } = fixture('plocha', 'KE');
  for (const m of machines) assert.equal(E.ownDig(p.id, 0, { mid: m.id, opId: m.op, transport: { method: 'self' } }), '');
  assert.equal(S.jobs.length, 2);
  assert.equal(E.cancelProject(p.id), '');
  for (let i = 0; i < 1800 && S.jobs.length; i++) E.step();
  assert.equal(S.jobs.length, 0);
  for (const m of machines) {
    assert.equal(m.status, 'idle'); assert.equal(m.proj, null); assert.equal(E.P(m.op).busy, null);
  }
});
test('víkendové práce sú voliteľné pre konkrétny projekt', () => {
  const { E, S, p, machines } = fixture();
  p.phases[0].qty = 100;
  assert.equal(assign(E, p, machines[0]), '');
  S.t = 5 * 1440 + 59; // sobota 06:59
  assert.equal(E.projectWorkNow(p, S.t + 1), false);
  steps(E, 60);
  equalFloat(p.phases[0].done, 0);
  assert.equal(E.setProjectWeekend(p.id, true), '');
  assert.equal(E.projectWorkNow(p), true);
  steps(E, 60);
  equalFloat(p.phases[0].done, 1);
  assert.equal(E.setProjectWeekend(p.id, false), '');
  steps(E, 60);
  equalFloat(p.phases[0].done, 1);
});
test('subdodávky oboch fáz sa zaplatia iba raz pri odovzdaní celého projektu', () => {
  const { E, S, p } = fixture();
  const [dig, haul, material, build] = p.phases;
  dig.subDays = 1; haul.subDays = 2;
  material.done = material.qty; build.done = build.qty;
  const price1 = E.subcontractQuote(dig), price2 = E.subcontractQuote(haul);
  const money = S.money;
  assert.equal(E.subcontract(p.id, dig.i), '');
  assert.equal(E.subcontract(p.id, haul.i), '');
  assert.notEqual(E.subcontract(p.id, dig.i), '', 'bez duplicitnej objednávky');
  assert.equal(S.money, money);
  assert.equal(p.cost, 0);
  assert.equal(subPayments(S).length, 0);
  equalFloat(E.projectSubDue(p), price1 + price2);
  until(E, S, dig.subEnd);
  assert.equal(dig.done, dig.qty);
  assert.equal(p.status, 'active');
  assert.equal(subPayments(S).length, 0, 'dokončená fáza ešte nie je zaplatená');
  equalFloat(dig.subDue, price1);
  equalFloat(E.projectSubDue(p), price1 + price2);
  until(E, S, haul.subEnd);
  assert.equal(p.status, 'done');
  equalFloat(p.cost, price1 + price2);
  equalFloat(p.subPaid, price1 + price2);
  equalFloat(E.projectSubDue(p), 0);
  assert.equal(subPayments(S).length, 2);
  equalFloat(subPayments(S).reduce((a, x) => a - x.amt, 0), price1 + price2);
  steps(E, 120);
  assert.equal(subPayments(S).length, 2);
});
test('víkendový prepínač prepočíta termín rozpracovanej subdodávky', () => {
  const { E, S, p } = fixture();
  const dig = p.phases[0]; dig.subDays = 1;
  S.t = 4 * 1440 + 599; // piatok 15:59
  assert.equal(E.subcontract(p.id, dig.i), '');
  const monday = dig.subEnd;
  assert.equal(E.date(monday).getUTCDay(), 1);
  assert.equal(E.setProjectWeekend(p.id, true), '');
  const saturday = dig.subEnd;
  assert.equal(E.date(saturday).getUTCDay(), 6);
  assert.ok(saturday < monday);
  until(E, S, saturday);
  assert.equal(dig.done, dig.qty);
  assert.equal(subPayments(S).length, 0);
});
test('staré vopred zaplatené subdodávky sa po migrácii neuhradia druhýkrát', () => {
  const { E, S, p } = fixture();
  const [dig, ...rest] = p.phases; for (const ph of rest) ph.done = ph.qty;
  dig.subQty = dig.qty; dig.mode = 'sub'; dig.subEnd = S.t + 1;
  const legacyPrice = 1230;
  E.post('subdodavky', 'Už zaplatené v starej verzii', -legacyPrice);
  p.cost += legacyPrice;
  E.S = E.migrate(S);
  steps(E, 1);
  assert.equal(p.status, 'done'); assert.equal(p.cost, legacyPrice);
  assert.equal(subPayments(S).length, 1);
});
test('migrácia jedného rýpadla zachová nasadenie a umožní doplniť druhé', () => {
  const { E, S, p, machines } = fixture();
  const dig = p.phases[0]; dig.qty = 100;
  assert.equal(assign(E, p, machines[0]), '');
  dig.res = { mid: machines[0].id, op: machines[0].op }; // pôvodný formát uloženia
  E.S = E.migrate(S);
  assert.equal(E.projectMachines(dig).length, 1);
  assert.equal(assign(E, p, machines[1]), '');
  S.t = 59; steps(E, 60); equalFloat(dig.done, 2);
  assert.equal(E.cancelProject(p.id), '');
  for (const m of machines) assert.equal(m.status, 'idle');
});
test('pri zrušení sa uhradí len už vykonaná časť subdodávky', () => {
  const { E, S, p } = fixture('rd');
  const dig = p.phases[0]; dig.subDays = 1;
  const price = E.subcontractQuote(dig);
  assert.equal(E.subcontract(p.id, dig.i), '');
  S.t = 59; steps(E, 60);
  assert.equal(subPayments(S).length, 0);
  const expected = Math.round(price * 60 / 510 * 100) / 100;
  assert.equal(E.cancelProject(p.id), '');
  equalFloat(p.cost, expected);
  equalFloat(p.subPaid, expected);
  equalFloat(E.projectSubDue(p), 0);
  assert.equal(subPayments(S).length, 1);
  steps(E, 120);
  assert.equal(subPayments(S).length, 1);
});
test('objednávka subdodávky nezablokuje cashflow ani nepridelí už rezervované jazdy', () => {
  const { E, S, p, tippers } = fixture();
  const material = p.phases[2]; material.qty = 2; material.from = 'KE'; material.w = 10; material.subDays = 1;
  const v = tippers[0];
  assert.equal(E.relocate(v.id, v.drv, 'KE'), '');
  assert.equal(E.materialRun(p.id, material.i, v.id, v.drv), '');
  assert.equal(material.queued, 1);
  assert.equal(E.subcontractLeft(material), 1);
  S.money = 1;
  assert.equal(E.subcontract(p.id, material.i), '');
  assert.equal(S.money, 1);
  assert.equal(material.subQty, 1);
  assert.equal(material.queued, 1);
  assert.equal(E.subcontractLeft(material), 0);
  S.money = 100000;
  steps(E, 1600);
  assert.equal(material.queued, 0);
  assert.equal(material.done, 2, 'vlastný dovoz i subdodávka dokončené');
});

test('vlastná dokončená stavba zahrnie záväzky do ceny predaja', () => {
  const { E, S, p } = fixture('rd');
  const [dig, ...rest] = p.phases; for (const ph of rest) ph.done = ph.qty;
  p.cost = 20000; dig.subDays = 1;
  const price = E.subcontractQuote(dig);
  assert.equal(E.subcontract(p.id, dig.i), '');
  until(E, S, dig.subEnd);
  assert.equal(p.status, 'done');
  equalFloat(p.cost, 20000 + price);
  assert.equal(subPayments(S).length, 1);
  assert.ok(p.billed > p.cost);
});
test('uloženie a obnova rozpracovanej subdodávky zachová záväzok aj víkend', () => {
  const { E, S, p } = fixture();
  for (const ph of p.phases.slice(1)) ph.done = ph.qty;
  const dig = p.phases[0]; dig.subDays = 1;
  const price = E.subcontractQuote(dig);
  assert.equal(E.setProjectWeekend(p.id, true), '');
  assert.equal(E.subcontract(p.id, dig.i), '');
  S.t = 59; steps(E, 60);
  E.S = E.migrate(JSON.parse(JSON.stringify(S)));
  const restored = E.P_(p.id);
  assert.equal(restored.weekend, true);
  equalFloat(E.projectSubDue(restored), price);
  assert.equal(restored.phases[0].subContract.workLeft, 450);
  until(E, E.S, restored.phases[0].subEnd);
  assert.equal(restored.status, 'done');
  equalFloat(restored.cost, price);
  assert.equal(subPayments(E.S).length, 1);
});
test('projektové UI zobrazí súbežné akcie, viac strojov, víkend a záväzok', () => {
  const { E, S, p, machines, ctx } = fixture();
  const ui = readFileSync(new URL('../app/game/js/ui.js', import.meta.url), 'utf8');
  // Skutočné renderovacie funkcie bez potreby WebView/Electron.
  Object.assign(ctx, {
    E, D: ctx.window.DATA, S: () => S, nf1: {format: x => String(x)}, dni: String,
    esc: String, cn: E.cn, eur: n => n + ' €', tf: String,
    bar: () => '', badge: text => text, table: (_cols, rows) => JSON.stringify(rows),
    coIni: () => 'T', workNow: t => E.projectWorkNow({weekend:false}, t),
    s3dBase: () => ({}), spec3: m => ({id:m.id}),
    subSpec: (cat, cls) => ({cat,cls}), PROJ_ARCH: {plocha:'parking'}
  });
  vm.runInContext(ui.slice(ui.indexOf('function projProgress(p)'), ui.indexOf('function vProjekty()')), ctx);
  vm.runInContext(ui.slice(ui.indexOf('function projectPayablesCard()'), ui.indexOf('function vFinancie()')), ctx);
  vm.runInContext(ui.slice(ui.indexOf('function projState(id)'), ui.indexOf('function s3dModal(')), ctx);
  assert.match(ctx.projectCard(p), /Vlastné sklápače/);
  assert.match(ctx.projectCard(p), /Pripravené úseky: 0 \/ 10/);
  assert.match(ctx.projectCard(p), /Vypraviť vozidlo/);
  assert.match(ctx.projectCard(p), /Víkend: Nie/);
  assert.equal(assign(E, p, machines[0]), '');
  assert.equal(assign(E, p, machines[1]), '');
  assert.equal(E.setProjectWeekend(p.id, true), '');
  assert.equal(E.subcontract(p.id, 1), '');
  assert.match(ctx.projectCard(p), /Nasadené stroje: 2/);
  assert.match(ctx.projectCard(p), /Pridať rýpadlo/);
  assert.match(ctx.projectCard(p), /Víkend: Áno/);
  assert.match(ctx.projectPayablesCard(), /Záväzky voči subdodávateľom/);
  const sceneState = ctx.projState(p.id);
  assert.equal(sceneState.actors.digs.length, 2);
  assert.equal(sceneState.weekend, true);
});
test('3D synchronizácia spravuje viac rýpadiel a korektne ich odstráni', () => {
  const js = readFileSync(new URL('../app/game/js/site3d.js', import.meta.url), 'utf8');
  const scene = new Set();
  const context = vm.createContext({window:{M3D:{build: spec => ({spec, userData:{rig:{}}})}}, Math});
  vm.runInContext(js.slice(js.indexOf('function syncActors(R, st)'), js.indexOf('// pózy bagra')), context);
  const R={S:{add:obj=>scene.add(obj),remove:obj=>scene.delete(obj)},actors:{},trucks:[],workers:[]};
  const digs=[{spec:{id:'a'},on:true},{spec:{id:'b'},on:false}];
  context.syncActors(R,{actors:{digs}});
  assert.equal(R.digs.length,2);
  assert.equal(scene.size,2);
  assert.equal(R.digs[0].on,true);
  assert.equal(R.digs[1].on,false);
  context.syncActors(R,{actors:{digs:[digs[1]]}});
  assert.equal(scene.size,1);
  context.syncActors(R,{actors:{}});
  assert.equal(scene.size,0);
});
test('dovoz materiálu po jazde s budúcim servisom: jazdu povolí ak sa stihne návrat',()=>{
  const {E,S,p,tippers}=fixture(),ph=p.phases[2],v=tippers[0];
  ph.qty=3;ph.w=10;ph.from='KE';S.market.orders=[];
  const serviceStart=S.t+8*1440;
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'brakes',source:'local',serviceCity:S.company.hq,start:serviceStart,end:serviceStart+420}),'');
  assert.equal(E.relocate(v.id,v.drv,'KE'),'');steps(E,2);
  assert.equal(v.city,null,'vozidlo je fyzicky na trase');
  assert.equal(E.materialRun(p.id,ph.i,v.id,v.drv),'');assert.equal(ph.queued,1);
  steps(E,1800);assert.equal(ph.queued,0);assert.equal(ph.done,1);assert.equal(E.calendarPlans()[0].status,'planned');
});
test('dovoz po jazde sa zamietne pri skutočnom konflikte; oneskorená požiadavka uvoľní vozidlo pre servis',()=>{
  const {E,S,p,tippers}=fixture(),ph=p.phases[2],v=tippers[0],w=tippers[1];
  ph.qty=3;ph.w=10;ph.from='KE';
  assert.equal(E.relocate(v.id,v.drv,'KE'),'');steps(E,2);
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'brakes',source:'local',serviceCity:S.company.hq,start:S.t+70,end:S.t+500}),'');
  assert.match(E.materialRun(p.id,ph.i,v.id,v.drv),/kalendári|servis/);assert.equal(ph.queued||0,0);
  assert.equal(E.relocate(w.id,w.drv,'KE'),'');steps(E,2);
  assert.equal(E.materialRun(p.id,ph.i,w.id,w.drv),'');assert.equal(ph.queued,1);
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+w.id,task:'brakes',source:'local',serviceCity:S.company.hq,start:S.t+70,end:S.t+500}),'');
  steps(E,600);assert.equal(ph.queued,0);assert.ok(!E.pendOf(w.id));assert.equal(ph.done,0);assert.ok(S.log.some(x=>x.msg.includes('čakajúci dovoz zrušený')));
});

for(const days of [0,4])test('0.98.2: dovoz po jazde '+(days?'pred servisom o štyri dni':'po blízkom servise bez straty poradia'),()=>{
  const {E,S,p,tippers}=fixture(),ph=p.phases[2],v=tippers[0];
  ph.qty=3;ph.w=10;ph.from='KE';S.market.orders=[];
  assert.equal(E.relocate(v.id,v.drv,'KE'),'');steps(E,2);
  const start=S.t+(days?days*1440:130);
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'brakes',source:'local',serviceCity:S.company.hq,start,end:start+420}),'');
  assert.equal(!!E.materialAfterService(v,E.P(v.drv),p,ph).service,!days);
  assert.equal(E.materialRun(p.id,ph.i,v.id,v.drv,true),'');
  assert.equal(ph.queued,1);
  assert.notEqual(E.materialRun(p.id,ph.i,v.id,v.drv,true),'');
  if(!days){until(E,S,start+5);assert.equal(ph.queued,1);assert.equal(ph.done,0);}
  steps(E,2000);
  assert.equal(ph.queued,0);assert.equal(ph.done,1);
  assert.equal(E.calendarPlans()[0].status,days?'planned':'done');
});

test('0.98.2: DAF + Krone, servis návesu a následný dovoz 8 t zo Žiliny do Prešova',()=>{
  const {E,S,p,tippers:[v]}=fixture('plocha','PO',true),ph=p.phases[2];
  assert.ok(v.trl);
  Object.assign(ph,{qty:3,w:8,from:'ZA',eq:'curtain',sourceId:null});
  S.market.orders=[];
  assert.equal(E.relocate(v.id,v.drv,'KE'),'');steps(E,2);
  const start=S.t+160;
  assert.equal(E.saveCalendar({kind:'service',resource:'t:'+v.trl,task:'brakes',source:'local',serviceCity:'PO',start,end:start+420}),'');
  assert.ok(E.materialAfterService(v,E.P(v.drv),p,ph).service);
  assert.equal(E.materialRun(p.id,ph.i,v.id,v.drv,true),'');
  until(E,S,start+5);assert.equal(ph.queued,1);
  steps(E,2500);
  assert.equal(E.calendarPlans()[0].status,'done');
  assert.equal(ph.done,1);assert.equal(ph.queued,0);
});

for(const mat of ['gravel','asphalt','steel'])test('0.99.4: viac vozidiel na dovoz – '+mat,()=>{
  const curtain=mat==='steel';
  const {E,S,p,tippers:[v,w]}=fixture('plocha','PO',curtain?2:false),ph=p.phases[2];
  Object.assign(ph,{qty:4,w:curtain?8:19.5,from:'KE',eq:curtain?'curtain':'tipper',mat,sourceId:null});
  S.market.orders=[];
  assert.equal(E.relocate(v.id,v.drv,'KE'),'');steps(E,2);
  const plan=()=>E.materialDispatchPlan(p.id,ph.i);
  const q=plan();assert.equal(q.units.length,2,JSON.stringify(q.rows.map(r=>r.fit)));
  assert.equal(q.units[0].vid,w.id);assert.equal(q.units[1].queue,true);
  const result=E.dispatchMaterials(p.id,ph.i,q.units);
  assert.equal(result.error,'');assert.equal(result.sent.length,2);
  assert.equal(ph.transit,1);assert.equal(ph.queued,1);
  assert.ok(E.dispatchMaterials(p.id,ph.i,q.units).error);
  assert.equal(ph.transit,1);assert.equal(ph.queued,1);
  steps(E,1800);assert.equal(ph.done,2);assert.equal(ph.queued,0);
});
test('0.99.4: výber podľa zostávajúcich jázd, vodiča a zmeny dostupnosti',()=>{
  const {E,p,tippers:[v,w]}=fixture(),ph=p.phases[2];
  Object.assign(ph,{qty:1,w:10,from:'KE'});
  const all=()=>E.materialDispatchPlan(p.id,ph.i).units;
  assert.equal(all().length,1);
  assert.equal(E.materialDispatchPlan(p.id,ph.i,[{vid:w.id}]).units[0].vid,w.id);
  ph.qty=2;const units=all();assert.equal(units.length,2);
  assert.ok(E.dispatchMaterials(p.id,ph.i,[units[0],units[0]]).error);
  assert.ok(E.dispatchMaterials(p.id,ph.i,units.map(u=>({...u,did:v.drv}))).error);
  assert.equal(E.relocate(w.id,w.drv,'KE'),'');
  assert.ok(E.dispatchMaterials(p.id,ph.i,units).error);
  assert.equal(v.status,'idle');assert.equal(ph.transit,0);
  assert.equal(E.relocate(v.id,v.drv,'KE'),'');
  const queue=all();assert.equal(queue.length,2);assert.ok(queue.every(u=>u.queue));
  assert.equal(E.dispatchMaterials(p.id,ph.i,queue).error,'');assert.equal(ph.queued,2);
  assert.equal(all().length,0);
});

test('Výkop v búrke zníži objem, odpracovaná minúta zostáva',()=>{
  const {E,S,machines}=fixture(),p=E.buildProject('plocha','PO');
  p.status='active';S.projects.push(p);
  assert.equal(assign(E,p,machines[0]),'');
  const dig=p.phases[0],region=E.CITY.PO.kraj;
  for(let i=0;i<1800&&!dig.done;i++)E.step();
  assert.ok(dig.done>0);
  const measure=wx=>{
    S.weather[region]=wx;
    const before=dig.done,rate=E.projectLogistics(p).digRate,h=machines[0].mth;
    E.step();
    equalFloat(machines[0].mth-h,1/60);
    equalFloat(dig.done-before,rate/60);
    return rate;
  };
  const full=measure('jasno');
  equalFloat(measure('burka'),full*.6);
});
