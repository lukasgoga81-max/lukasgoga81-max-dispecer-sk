import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(pack='naklad',hq='PO'){
  let seed=81245;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8'),c);
  const {GEO:G,DATA:D,ENGINE:E}=c.window;
  const S=E.newState({id:'industry'},{name:'Industry Test',hq,ico:'12345678'},D.START_PACKS.find(p=>p.id===pack),'normalna','free');S.money=2000000;
  return {E,G,D,S};
}
test('0.70: ojové prívesy, nekompatibilné vozidlo, nosnosť, CE, uloženie súpravy',()=>{
  const {E,D,S}=fixture();const tractor=S.vehicles.find(v=>v.cat==='tractor');
  const v=S.vehicles.find(v=>v.cat==='c12'),rigid=E.model(v);
  assert.ok(v);assert.equal(E.buy('krone-drawbar-curtain',null,'cash','d-navesy'),'');
  const t=S.trailers.find(t=>t.model==='krone-drawbar-curtain');
  S.t=S.deliveries.find(d=>d.aid===t.id).eta-1;E.step();
  assert.ok(t);assert.equal(E.trailerFits(tractor,t),false);
  assert.equal(E.trailerFits(v,t),true);assert.equal(E.couple(v.id,t.id),'');
  assert.equal(E.driveLicence(v),'CE');assert.ok(E.equipOf(v).pay>rigid.pay);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.V(v.id).trl,t.id);
  assert.equal(E.uncouple(v.id),'');assert.equal(E.T(t.id).on,null);
});
test('0.70: MKD quote is pure and revised duration/pay are atomically saved',()=>{
  const {E,S}=fixture('naklad','BA'),v=S.vehicles.find(v=>v.cat==='tractor'),p=E.P(v.drv);
  const line=S.market.contracts.find(c=>c.mkdRecurring&&c.from==='BA'&&c.to==='PRG');
  assert.ok(line);S.company.euLicense=true;const original=JSON.stringify(line);
  const q=E.mkdTerms(line,{weeks:26,premium:-4});assert.ok(!q.error);assert.equal(q.weeks,26);assert.ok(q.weekly<line.pay);assert.equal(JSON.stringify(line),original);
  assert.notEqual(E.acceptContract(line.id,{vid:v.id,did:p.id,weeks:100,premium:0}),'');assert.equal(JSON.stringify(line),original);
  assert.equal(E.acceptContract(line.id,{vid:v.id,did:p.id,weeks:26,premium:-4}),'');assert.equal(line.weeks,26);assert.equal(line.pay,q.weekly);assert.equal(line.until-line.anchor,26*10080);
  const tender=S.market.contracts.find(c=>c.tender&&c.mkdRecurring);assert.ok(tender);
  assert.ok(E.mkdTerms(tender,{weeks:52,premium:-12}).weekly>0);
});
test('0.70: AI carrier prepays cost once, delivers once, invoice survives save migration',()=>{
  const {E,S}=fixture(),c=S.competitors[0];assert.ok(c);
  const o=S.market.orders.find(o=>!o.intl&&!E.partnerFreightQuote(o.id,c.id).error);assert.ok(o);
  const q=E.partnerFreightQuote(o.id,c.id),money=S.money;
  assert.notEqual(E.partnerFreightAccept(o.id,c.id,q.cost+1),'');assert.equal(S.money,money);
  assert.equal(E.partnerFreightAccept(o.id,c.id,q.cost),'');assert.equal(S.money,money-q.cost);
  assert.notEqual(E.partnerFreightAccept(o.id,c.id,q.cost),'');
  const x=E.businessState().freight[0];E.S=E.migrate(JSON.parse(JSON.stringify(S)));E.S.t=x.arrive-1;E.step();
  const saved=E.businessState().freight[0];assert.equal(saved.status,'done');assert.ok(E.S.recv.some(i=>i.id===saved.invoice&&i.amt===q.pay));
  E.step();assert.equal(E.S.recv.filter(i=>i.id===saved.invoice).length,1);
});
test('0.70: weekly supply consumes stock once, survives migration and skips duplicate signing',()=>{
  const {E,S}=fixture(),c=S.competitors[0];
  assert.equal(E.buyMaterialFacility('quarry','PO','stone32'),'');
  const f=S.materials.owned[0],stock=S.materials.sites[f.id];stock.stock.stone32=250;
  assert.equal(E.setMaterialFacility(f.id,'producing',false),'');
  const q=E.supplyQuote(f.id,'stone32',c.id,100,13);assert.ok(!q.error,JSON.stringify(q));
  assert.equal(E.supplySign(f.id,'stone32',c.id,100,13,q.price),'');
  assert.notEqual(E.supplySign(f.id,'stone32',c.id,100,13,q.price),'');
  const x=E.businessState().supply[0];E.S=E.migrate(JSON.parse(JSON.stringify(S)));E.S.t=x.next-1;E.step();
  const a=E.businessState().supply[0];assert.equal(a.sold,100);assert.equal(a.revenue,q.weekly);assert.equal(a.done,1);
  assert.equal(E.S.materials.sites[f.id].stock.stone32,150);E.step();assert.equal(a.done,1);
});
test('0.70: all ports have nodes, bus stop times ordered, international custom timetable',()=>{
  const {E,G,S}=fixture('autobusy','BA');
  for(const port of G.ports)assert.ok(G.graph.n[G.cityNode[port]],port);
  assert.equal(G.ports.length,55);
  const r=E.busRoute('international:BA:VIE')||E.busRoutes().find(r=>r.kind==='international'&&r.city==='BA');
  assert.ok(r);const z=E.busStops(r);assert.ok(z.length>=3);assert.equal(z[0].minute,0);assert.equal(z.at(-1).minute,r.duration);
  assert.ok(z.every((x,i)=>!i||x.minute>=z[i-1].minute));
  S.passenger.intlLicensed=true;
  assert.equal(E.busCustom('BA','VIE',6,240,15,true,true),'');
  const custom=S.passenger.custom.at(-1);assert.equal(custom.kind,'international');
});
test('0.70: station board follows an assigned bus rather than an unassigned offer',()=>{
  const {E,S}=fixture('autobusy','BA'),p=E.busState();
  const r=E.busRoutes().find(r=>!r.kind&&r.city==='BA');
  assert.equal(E.busSign(r.id,p.fleet[0].id,p.drivers[0].id),'');
  const z=E.busStationBoard('BA');assert.ok(z.length>0);
  assert.ok(z.every(t=>t.time>=S.t&&t.time<=S.t+1440&&t.bus===p.fleet[0].id));
  assert.ok(z.every((t,i)=>!i||z[i-1].time<=t.time));
});
