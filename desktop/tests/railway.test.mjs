import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const js=new URL('../app/game/js/',import.meta.url);
function fixture(pack='zeleznica',hq='PO',difficulty='normalna'){
  let seed=81245;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL(name+'.js',js),'utf8'),c);
  const {DATA:D,ENGINE:E}=c.window;
  const S=E.newState({id:'rail-test'},{name:'Rail Test',hq,ico:'12345678'},D.START_PACKS.find(p=>p.id===pack),difficulty,'free');
  return {E,D,S,p:S.railway};
}
test('0.71: railway graph is connected, independent of roads and honours traction',()=>{
  const {E,D}=fixture('naklad');
  const network=E.railwayNetwork();assert.ok(network.length>=60);
  for(const c of D.RAIL_CITIES){assert.ok(E.CITY[c],c);if(c==='BA')continue;const r=E.railRoute('BA',c);assert.ok(r?.len>0,c);assert.equal(r.cities.at(-1),c);assert.equal(r.cum.at(-1),r.len);assert.equal(E.railRoute(c,'BA').len,r.len);}
  assert.equal(E.railRoute('NR','BA','electric'),null);assert.ok(E.railRoute('NR','BA','diesel'));
  const r=E.railRoute('BA','PO','electric');assert.ok(r.len>400);assert.equal(r.cities[0],'BA');
  for(let i=1;i<r.cities.length;i++)assert.ok(network.some(n=>n.wire&&[n.from,n.to].includes(r.cities[i-1])&&[n.from,n.to].includes(r.cities[i])));
  assert.equal(E.railRoute('BA','IE-DUB'),null);assert.equal(E.railRoute('BA','BA'),null);
});
test('0.71: every start difficulty has exact capital, licence, locomotive and available bulk order',()=>{
  for(const difficulty of ['lahka','normalna','tazka']){
    const {E,D,S,p}=fixture('zeleznica','PO',difficulty);
    const pack=D.START_PACKS.find(p=>p.railway);
    assert.equal(S.money,E.starterCapital(pack,difficulty).available);
    assert.ok(S.money>0);assert.equal(S.company.sector,'railway');assert.ok(p.licensed);
    assert.equal(p.locos.length,1);assert.equal(p.wagons.length,4);assert.equal(p.crew.length,1);
    const o=p.offers.find(x=>x.from==='PO'&&x.model==='bulk');
    assert.ok(o);assert.ok(!E.railQuote(o.id,p.locos[0].id,p.crew[0].id,p.wagons.map(w=>w.id)).error);
  }
  assert.throws(()=>fixture('zeleznica','SP'),/terminál/);
});
test('0.71: old company is not charged until explicit licence and order',()=>{
  const {E,D,S}=fixture('naklad');
  const old=JSON.parse(JSON.stringify(S));assert.equal(old.railway,undefined);
  E.S=E.migrate(old);
  const money=E.S.money,p=E.railwayState();assert.equal(E.S.money,money);assert.equal(p.licensed,false);
  assert.notEqual(E.railBuy('loco','diesel','PO'),'');assert.equal(E.S.money,money);
  assert.equal(E.railLicense(),'');assert.equal(E.S.money,money-D.RAIL_LICENSE);
  assert.notEqual(E.railLicense(),'');assert.equal(E.S.money,money-D.RAIL_LICENSE);
  E.S.money=2000000;const m=E.S.money;
  for(const bad of [['x','diesel','PO',1],['wagon','constructor','PO',1],['loco','diesel','SP',1],['wagon','bulk','PO',0],['wagon','bulk','PO',21],['wagon','bulk','PO',1.5]])assert.notEqual(E.railBuy(...bad),'');
  assert.equal(E.S.money,m);assert.equal(E.railBuy('wagon','bulk','PO',3),'');assert.equal(p.wagons.length,3);assert.equal(E.S.money,m-3*D.RAIL_WAGONS.bulk.price);
});
test('0.71: rail quote validates crew, cargo, technical limits and does not change state',()=>{
  const {E,S,p,D}=fixture();const l=p.locos[0],d=p.crew[0],ids=p.wagons.map(w=>w.id),o=p.offers.find(x=>x.from==='PO'&&x.model==='bulk');
  const before=JSON.stringify(S);assert.ok(E.railQuote(o.id,l.id,d.id,ids.slice(0,1)).error);
  assert.ok(E.railQuote(o.id,l.id,d.id,[ids[0],ids[0],ids[1],ids[2]]).error);
  assert.ok(E.railQuote(o.id,l.id,0,ids).error);assert.ok(E.railQuote(o.id,l.id,d.id,[...ids,999999]).error);
  const q=E.railQuote(o.id,l.id,d.id,ids);assert.ok(!q.error);assert.equal(JSON.stringify(S),before);
  assert.ok(q.margin>0);assert.equal(q.tonnes,168);assert.ok(q.mass<=D.RAIL_LOCOS.diesel.mass);
  assert.notEqual(E.railDispatch(o.id,l.id,d.id,ids,null,q.cost+1),'');assert.equal(JSON.stringify(S),before);
  l.serviceKm=D.RAIL_LOCOS.diesel.serviceKm;assert.ok(E.railQuote(o.id,l.id,d.id,ids).error);
  l.serviceKm=0;d.ready=S.t+100;assert.ok(E.railQuote(o.id,l.id,d.id,ids).error);d.ready=0;
  p.wagons[0].model='covered';assert.ok(E.railQuote(o.id,l.id,d.id,ids).error);
  p.wagons[0].model='bulk';p.wagons[0].city='KE';assert.ok(E.railQuote(o.id,l.id,d.id,ids).error);
});
test('0.71: dispatch pays once, moves along rail route and invoices once after restoring save',()=>{
  const {E,S,p}=fixture();const l=p.locos[0],d=p.crew[0],ids=p.wagons.map(w=>w.id),o=p.offers.find(x=>x.from==='PO'&&x.model==='bulk');
  const q=E.railQuote(o.id,l.id,d.id,ids),cash=S.money;
  const oldExternalRail=JSON.stringify(S.rail);
  assert.equal(E.railDispatch(o.id,l.id,d.id,ids,null,q.cost),'');assert.equal(S.money,cash-q.cost);
  assert.notEqual(E.railDispatch(o.id,l.id,d.id,ids,null,q.cost),'');assert.equal(S.money,cash-q.cost);
  const job=p.jobs[0];assert.ok(p.wagons.every(w=>w.job===job.id));assert.equal(l.job,job.id);
  assert.notEqual(E.railSell('loco',l.id),'');assert.notEqual(E.railSell('wagon',ids[0]),'');assert.notEqual(E.railFire(d.id),'');assert.notEqual(E.railService(l.id),'');
  assert.equal(E.railMapState(l).progress,0);S.t=job.depart+Math.floor(job.movement/2);
  assert.ok(E.railMapState(l).progress>0);assert.ok(E.railMapState(l).progress<1);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));const r=E.S.railway;assert.equal(JSON.stringify(E.S.rail),oldExternalRail);
  E.S.t=job.arrive-1;E.step();
  assert.equal(r.jobs.length,0);assert.equal(r.locos[0].city,o.to);assert.equal(r.crew[0].city,o.to);assert.ok(r.crew[0].ready>E.S.t);
  assert.ok(r.wagons.every(w=>w.city===o.to&&!w.job));assert.equal(r.km,q.route.len);assert.equal(r.tonnes,o.tonnes);assert.equal(r.done,1);
  const h=r.history[0];assert.equal(h.status,'done');assert.ok(E.S.recv.some(i=>i.id===h.invoice&&i.amt===q.pay&&i.due-i.issued===30*1440));
  E.step();assert.equal(E.S.recv.filter(i=>i.id===h.invoice).length,1);assert.equal(r.done,1);
});
test('0.71: empty relocation costs money but never creates a transport invoice',()=>{
  const {E,S,p}=fixture();const l=p.locos[0],d=p.crew[0],ids=p.wagons.map(w=>w.id);
  const q=E.railQuote(null,l.id,d.id,ids,'KE');assert.ok(!q.error);assert.equal(q.pay,0);
  assert.equal(E.railDispatch(null,l.id,d.id,ids,'KE',q.cost),'');E.S.t=q.arrive-1;E.step();
  assert.equal(p.locos[0].city,'KE');assert.equal(p.history[0].invoice,null);assert.equal(p.done,0);assert.equal(p.tonnes,0);
  assert.equal(S.recv.length,0);assert.equal(p.wagons[0].city,'KE');
});
test('0.71: locomotive servicing, crew cost, fleet value and daily renewal',()=>{
  const {E,D,S,p}=fixture();const l=p.locos[0],value=E.railwayValue(),cash=S.money;l.serviceKm=100;
  assert.equal(E.railService(l.id),'');assert.equal(S.money,cash-D.RAIL_LOCOS[l.model].serviceCost);
  assert.notEqual(E.railService(l.id),'');assert.equal(E.railMapState(l).cls,'issue');
  S.t=l.serviceUntil-1;E.step();assert.equal(l.serviceKm,0);assert.equal(l.serviceUntil,0);assert.ok(S.acc.mzdy>0);
  const ids=p.offers.map(o=>o.id);S.t=1439;E.step();assert.ok(p.offers.every(o=>!ids.includes(o.id)));assert.ok(p.offers.every(o=>o.exp>S.t));
  assert.equal(E.railwayValue(),value);const old=S.money,w=p.wagons[0];
  assert.equal(E.railSell('wagon',w.id),'');assert.equal(S.money,old+E.railAssetValue(w));assert.equal(E.railwayValue(),value-E.railAssetValue(w));
});
