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
test('0.72: station and new track require completion, persist and connect new market, no duplicate payment',()=>{
  let {E,S,p}=fixture();S.money=30000000;
  assert.ok(E.railBuildQuote('track','KE','HE',true).error);
  const a=E.railBuildQuote('station','HE');assert.ok(!a.error,a.error);
  const cash=S.money;assert.notEqual(E.railBuild('station','HE',null,false,a.price+1),'');assert.equal(S.money,cash);
  assert.equal(E.railBuild('station','HE',null,false,a.price),'');assert.equal(S.money,cash-a.price);
  assert.ok(E.railBuildQuote('station','HE').error);assert.equal(E.railRoute('KE','HE'),null);
  S.t=p.builds[0].end-1;E.step();assert.ok(p.builds[0].done);assert.ok(!E.railCities().includes('HE'));
  const b=E.railBuildQuote('track','KE','HE',true);assert.ok(!b.error,b.error);assert.equal(E.railBuild('track','KE','HE',true,b.price),'');
  assert.equal(E.railRoute('KE','HE'),null);assert.ok(E.railBuildQuote('track','KE','HE',true).error);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;p=S.railway;
  S.t=p.builds[1].end-1;E.step();assert.ok(p.builds[1].done);
  assert.equal(E.railRoute('KE','HE','electric').len,b.len);assert.ok(E.railCities().includes('HE'));assert.ok(p.offers.some(o=>o.from==='HE'));
  assert.ok(E.railwayNetwork().some(x=>x.owned&&x.to==='HE'));assert.equal(E.railBuy('wagon','coach','HE',1),'');
  assert.equal(E.railHire('HE'),'');assert.ok(E.railBuildQuote('track','HE','KE',true).error);
});
test('0.72: passenger trip carries seats, pays tickets exactly once, no invoice or freight statistics',()=>{
  let {E,S,p}=fixture();S.money=2000000;assert.equal(E.railBuy('wagon','coach','PO',3),'');
  const ids=p.wagons.filter(w=>w.model==='coach').map(w=>w.id),l=p.locos[0],d=p.crew[0];
  assert.ok(E.railPassengerQuote(l.id,d.id,[p.wagons[0].id],'KE').error);
  const q=E.railPassengerQuote(l.id,d.id,ids,'KE');assert.ok(!q.error,q.error);assert.equal(q.seats,240);assert.ok(q.passengers<=q.seats&&q.pay>0);
  const old=S.money;assert.equal(E.railPassengerDispatch(l.id,d.id,ids,'KE',q.cost),'');assert.equal(S.money,old-q.cost);
  assert.ok(E.railPassengerDispatch(l.id,d.id,ids,'KE',q.cost));assert.ok(p.jobs[0].passenger);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;p=S.railway;S.t=q.arrive-1;E.step();
  assert.equal(p.passengers,q.passengers);assert.equal(p.history[0].passenger,true);assert.equal(p.done,0);assert.equal(p.tonnes,0);assert.equal(S.recv.length,0);
  assert.equal(S.ledger.filter(x=>x.cat==='trzby-vlaky').length,1);E.step();assert.equal(S.ledger.filter(x=>x.cat==='trzby-vlaky').length,1);
});
test('0.72: daily passenger line locks assets, runs both directions and releases after closure',()=>{
  const {E,S,p}=fixture();S.money=2000000;assert.equal(E.railBuy('wagon','coach','PO',2),'');
  const ids=p.wagons.filter(w=>w.model==='coach').map(w=>w.id),l=p.locos[0],d=p.crew[0],q=E.railPassengerQuote(l.id,d.id,ids,'KE');
  assert.equal(E.railOpenLine(l.id,d.id,ids,'KE',6,q.cost),'');const line=p.lines[0];
  assert.ok(E.railQuote(null,l.id,d.id,[],'KE').error);assert.notEqual(E.railSell('wagon',ids[0]),'');assert.notEqual(E.railFire(d.id),'');
  S.t=line.next-1;E.step();assert.equal(p.jobs.length,1);assert.equal(p.jobs[0].to,'KE');assert.equal(p.jobs[0].lineId,line.id);
  S.t=p.jobs[0].arrive-1;E.step();assert.equal(line.runs,1);assert.equal(l.city,'KE');
  S.t=line.next-1;E.step();assert.equal(p.jobs[0].to,'PO');assert.equal(E.railCloseLine(line.id),'');assert.ok(line.closing);
  S.t=p.jobs[0].arrive-1;E.step();assert.equal(p.lines.length,0);assert.equal(l.city,'PO');assert.equal(E.railAssetLocked('loco',l.id),false);
});
test('0.73: opposite trains reserve separate time windows; doubled track allows parallel trains',()=>{
  for(const doubled of [false,true]){
    const {E,S,p}=fixture();S.money=30000000;
    if(doubled){const b=E.railBuildQuote('double','PO','KE');assert.ok(!b.error,b.error);assert.equal(E.railBuild(b.kind,b.from,b.to,b.wire,b.price),'');S.t=p.builds[0].end-1;E.step();assert.equal(E.railEdgeCapacity('PO','KE'),2);}
    assert.equal(E.railBuy('loco','diesel','KE'),'');assert.equal(E.railHire('KE'),'');
    const [a,b]=p.locos,[d,e]=p.crew,q=E.railQuote(null,a.id,d.id,[],'KE');assert.ok(!q.error,q.error);
    assert.equal(E.railDispatch(null,a.id,d.id,[],'KE',q.cost),'');const r=E.railQuote(null,b.id,e.id,[],'PO');assert.ok(!r.error,r.error);
    if(doubled){assert.equal(r.depart,q.depart);assert.notEqual(r.sections[0].track,q.sections[0].track);}
    else{assert.ok(r.depart>=q.sections[0].end+5);assert.ok(r.wait>0);}
    assert.equal(E.railDispatch(null,b.id,e.id,[],'PO',r.cost),'');E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.S.railway.jobs[1].sections[0].track,r.sections[0].track);
  }
});
test('0.73: multi-stop timetable, sleeper and dining revenue, independent passenger unit',()=>{
  const {E,S,p}=fixture();S.money=30000000;for(const m of ['coach','sleeper','dining'])assert.equal(E.railBuy('wagon',m,'PO'),'');
  const l=p.locos[0],d=p.crew[0],ids=p.wagons.filter(w=>['coach','sleeper','dining'].includes(w.model)).map(w=>w.id);
  const q=E.railPassengerQuote(l.id,d.id,ids,'MI',null,{type:'express',via:['KE']});assert.ok(!q.error,q.error);
  assert.equal(q.seats,116);assert.equal(q.segments.length,2);assert.ok(q.segments.every(x=>x.passengers<=q.seats&&x.extra>0));
  const times=E.railTimetable(q);assert.equal(times.length,3);assert.ok(times[1].depart-times[1].arrive>=8);
  assert.ok(E.railPassengerQuote(l.id,d.id,ids,'MI',null,{via:['KE','KE']}).error);assert.ok(E.railPassengerQuote(l.id,d.id,ids,'KE',null,{type:'international'}).error);
  assert.equal(E.railBuy('loco','dmu','PO'),'');const u=p.locos.at(-1),r=E.railPassengerQuote(u.id,d.id,[],'KE');assert.ok(!r.error,r.error);assert.equal(r.seats,100);assert.ok(E.railPassengerQuote(u.id,d.id,ids,'KE').error);
});
test('0.73: regular freight reserves assets and invoices each completed run',()=>{
  const {E,S,p}=fixture();S.money=30000000;const l=p.locos[0],d=p.crew[0],ids=p.wagons.map(w=>w.id);
  const q=E.railFreightQuote(l.id,d.id,ids,'KE','bulk',168);assert.ok(!q.error,q.error);
  assert.equal(E.railOpenFreightLine(l.id,d.id,ids,'KE','bulk',168,6,4,q.cost),'');const line=p.lines[0];
  assert.ok(E.railAssetLocked('loco',l.id));S.t=line.next-1;E.step();assert.equal(p.jobs.length,1);assert.equal(p.jobs[0].lineId,line.id);
  S.t=p.jobs[0].arrive-1;E.step();assert.equal(line.runs,1);assert.equal(line.tonnes,168);assert.equal(line.earned,q.pay);assert.ok(S.recv.some(x=>x.amt===q.pay));
  S.t=line.next-1;E.step();assert.equal(p.jobs[0].to,'PO');assert.equal(E.railCloseLine(line.id),'');S.t=p.jobs[0].arrive-1;E.step();assert.equal(p.lines.length,0);
});
test('0.73: intermodal contracted road feeder changes schedule and invoices only after delivery',()=>{
  const {E,S,p}=fixture();S.money=30000000;assert.equal(E.railBuy('wagon','container','PO',3),'');
  const o=p.offers.find(x=>x.from==='PO'&&x.model==='container'),l=p.locos[0],d=p.crew[0],ids=p.wagons.filter(w=>w.model==='container').map(w=>w.id);
  const base=E.railQuote(o.id,l.id,d.id,ids),q=E.railIntermodalQuote(o.id,l.id,d.id,ids,'HE',o.to);assert.ok(!q.error,q.error);assert.ok(q.depart>base.depart);assert.ok(q.cost>base.cost);
  assert.equal(E.railIntermodalDispatch(o.id,l.id,d.id,ids,'HE',o.to,q.cost),'');assert.equal(p.jobs[0].feeder.pickup,'HE');assert.equal(S.recv.length,0);
  S.t=q.arrive-1;E.step();assert.ok(S.recv.some(i=>i.amt===q.pay));
});
test('0.73: own construction crew is reserved and depot lowers servicing price',()=>{
  const {E,D,S,p}=fixture();S.money=30000000;assert.equal(E.railHireWorks(),'');const c=p.works[0],l=p.locos[0],a=E.railBuildQuote('depot','PO'),b=E.railBuildQuote('depot','PO',null,false,c.id);
  assert.ok(b.price<a.price&&b.days>a.days);assert.equal(E.railBuild(b.kind,b.from,b.to,b.wire,b.price,c.id),'');assert.ok(E.railBuildQuote('station','KE',null,false,c.id).error);assert.ok(E.railFireWorks(c.id));
  S.t=p.builds[0].end-1;E.step();assert.equal(E.railServiceCost(l),Math.round(D.RAIL_LOCOS[l.model].serviceCost*.7));assert.equal(E.railFireWorks(c.id),'');
});
test('0.74: integrated cargo reserves both terminal capacities, transfers exactly once after save/load',()=>{
  let {E,S,p,D}=fixture();S.money=40000000;assert.equal(E.openBranch('KE','pobocka'),'');
  assert.equal(E.chainBuildTerminal('PO'),'');assert.equal(E.chainBuildTerminal('KE'),'');
  assert.equal(E.buyMaterialFacility('quarry','PO','stone32'),'');
  const src=S.materials.owned.find(f=>f.type==='quarry'),[a,b]=E.chainTerminalInfo();
  S.t=Math.max(a.readyAt,b.readyAt)+1;S.materials.sites[src.id].stock.stone32=200;
  const l=p.locos[0],d=p.crew[0],ids=p.wagons.slice(0,3).map(w=>w.id),q=E.chainQuote(src.id,'stone32',a.id,b.id,0,168,l.id,d.id,ids,'external','external');assert.ok(!q.error,q.error);
  assert.equal(E.chainStart(src.id,'stone32',a.id,b.id,0,168,l.id,d.id,ids,'external','external',q.total),'');
  const id=E.integratedState().chains[0].id;assert.equal(S.materials.sites[src.id].stock.stone32,32);assert.ok(E.railAssetLocked('loco',l.id));assert.equal(E.chainTerminalInfo().find(x=>x.id===b.id).reserved,168);
  assert.ok(E.chainTerminalUpgrade(b.id));assert.ok(E.chainQuote(src.id,'stone32',a.id,b.id,0,168,l.id,d.id,ids,'external','external').error);
  function stepUntil(stage){let x=E.integratedState().chains.find(x=>x.id===id);for(let i=0;i<5000&&x.stage!==stage;i++){E.step();x=E.integratedState().chains.find(x=>x.id===id);}assert.equal(x.stage,stage,x.reason);return x;}
  stepUntil('rail');E.S=E.migrate(JSON.parse(JSON.stringify(E.S)));S=E.S;stepUntil('done');
  assert.equal(S.materials.sites[b.id].stock.stone32,168);assert.equal(S.recv.length,0);assert.equal(E.chainTerminalInfo().find(x=>x.id===b.id).reserved,0);
  E.step();assert.equal(S.materials.sites[b.id].stock.stone32,168);assert.equal(E.railAssetLocked('loco',l.id),false);
  assert.equal(E.chainSaleSign(b.id,'stone32',100,4,null),'');S.t=E.integratedState().sales[0].next-1;for(let i=0;i<5;i++)E.step();
  assert.equal(S.materials.sites[b.id].stock.stone32,68);assert.equal(S.recv.length,1);assert.equal(E.integratedState().sales[0].runs,1);
});
test('0.74: terminal upgrades and machinery increase capacity and handling without duplicate investment',()=>{
  const {E,S}=fixture();S.money=3000000;assert.equal(E.chainBuildTerminal('PO'),'');assert.ok(E.chainBuildTerminal('PO'));
  let t=E.chainTerminalInfo()[0];assert.ok(E.chainTerminalEquipment(t.id,'crane'));S.t=t.readyAt;
  assert.equal(E.chainTerminalEquipment(t.id,'crane'),'');assert.equal(E.chainTerminalInfo()[0].rate,100);
  assert.equal(E.chainTerminalUpgrade(t.id),'');assert.equal(E.chainTerminalInfo()[0].capacity,1600);assert.ok(E.chainTerminalUpgrade(t.id));
});
test('0.74: leased rail stock cannot be sold, expiry blocks dispatch, extension and return work',()=>{
  const {E,S,p}=fixture();S.money=3000000;assert.equal(E.railRent('loco','diesel','PO',1,7),'');const l=p.locos.at(-1),d=p.crew[0];
  assert.equal(E.railAssetValue(l),0);assert.ok(E.railSell('loco',l.id));assert.ok(!E.railQuote(null,l.id,d.id,[],'KE').error);
  S.t=l.rent.until;assert.ok(E.railQuote(null,l.id,d.id,[],'KE').error);assert.equal(E.railRentExtend('loco',l.id,7),'');assert.ok(!E.railQuote(null,l.id,d.id,[],'KE').error);assert.equal(E.railRentReturn('loco',l.id),'');
  const w=p.wagons[0];w.serviceKm=60000;assert.ok(E.railQuote(null,p.locos[0].id,d.id,[w.id],'KE').error);assert.equal(E.railWagonService(w.id),'');S.t=w.serviceUntil-1;E.step();assert.equal(w.serviceKm,0);
});
test('0.74: rail tender consumes local stock, reserves crew and machine and invoices once',()=>{
  const {E,S,p}=fixture();S.money=3000000;assert.equal(E.buyMaterialFacility('quarry','PO','stone32'),'');const f=S.materials.owned[0];S.materials.sites[f.id].stock.stone32=200;
  assert.equal(E.railHireWorks(),'');assert.equal(E.railWorkBuy('tamper','PO'),'');const c=p.works[0],m=p.workMachines[0],q=E.railTenderQuote('PO','track',c.id,m.id,f.id);
  assert.ok(!q.error,q.error);assert.equal(E.railTenderStart('PO','track',c.id,m.id,f.id,q.cost),'');assert.equal(S.materials.sites[f.id].stock.stone32,20);assert.ok(E.railFireWorks(c.id));assert.ok(E.railBuildQuote('depot','PO',null,false,c.id).error);
  S.t=p.tenders[0].end-1;E.step();assert.ok(p.tenders[0].done);assert.equal(m.job,null);assert.ok(S.recv.some(x=>x.amt===q.pay));const n=S.recv.length;E.step();assert.equal(S.recv.length,n);
});
test('0.74: saved consist shunting blocks assets then releases them; crew transfer takes time',()=>{
  const {E,S,p}=fixture();S.money=3000000;const l=p.locos[0],d=p.crew[0],ws=p.wagons.map(w=>w.id);
  assert.equal(E.railConsistSave('Nákladná súprava',l.id,ws),'');const c=p.consists[0];assert.equal(E.railConsistSplit(c.id,[ws[0]]),'');assert.equal(c.wagons.length,3);assert.equal(E.railShunt(c.id),'');assert.ok(E.railAssetLocked('loco',l.id));S.t=p.shunts[0].end-1;E.step();assert.ok(!E.railAssetLocked('loco',l.id));
  assert.equal(E.railCrewTransfer(d.id,'KE'),'');assert.ok(E.railFire(d.id));assert.ok(E.railQuote(null,l.id,d.id,[],'KE').error);S.t=d.transfer.end-1;E.step();assert.equal(d.city,'KE');assert.equal(d.transfer,null);
});
test('0.74: own road truck performs multiple loads through the real dispatcher and respects resource occupancy',()=>{
  const {E,S}=fixture('materialy','PO');S.money=40000000;assert.equal(E.railLicense(),'');assert.equal(E.railBuy('loco','diesel','PO'),'');assert.equal(E.railBuy('wagon','bulk','PO',3),'');assert.equal(E.railHire('PO'),'');
  assert.equal(E.openBranch('KE','pobocka'),'');assert.equal(E.chainBuildTerminal('PO'),'');assert.equal(E.chainBuildTerminal('KE'),'');
  assert.equal(E.buyMaterialFacility('quarry','HE','stone32'),'');
  const src=S.materials.owned.find(f=>f.type==='quarry'&&f.city==='HE'),[a,b]=E.chainTerminalInfo();S.t=b.readyAt+1;S.materials.sites[src.id].stock.stone32=80;E.setMaterialFacility(src.id,'producing',false);
  const p=S.railway,truck=S.vehicles[0],driver=S.staff.find(x=>x.role==='driver'),l=p.locos[0],d=p.crew[0],ids=p.wagons.map(w=>w.id);
  // Start date moves forward without simulating insurance/inspection; maintain valid inspection.
  const q=E.chainQuote(src.id,'stone32',a.id,b.id,0,40,l.id,d.id,ids,'own','external');assert.ok(!q.error,q.error);
  assert.equal(E.chainStart(src.id,'stone32',a.id,b.id,0,40,l.id,d.id,ids,'own','external',q.total),'');
  const chain=E.integratedState().chains[0];for(let i=0;i<5;i++)E.step();
  assert.ok(chain.roadJob);assert.equal(truck.status,'job');assert.ok(driver.busy);assert.ok(E.vehicleIssue(truck));
  const first=chain.roadJob;let seen=new Set([first]);for(let i=0;i<6000&&chain.stage!=='done';i++){E.step();if(chain.roadJob)seen.add(chain.roadJob);}
  assert.equal(chain.stage,'done',chain.reason);assert.ok(seen.size>=2);assert.equal(S.materials.sites[b.id].stock.stone32,40);assert.ok(truck.odo>0);assert.equal(S.materials.sites[src.id].stock.stone32,40);
});
test('0.75: roster reserves each driver and actually alternates at both endpoints, with migration and pause',()=>{
  let {E,S,p}=fixture();S.money=30000000;assert.equal(E.railHire('KE'),'');
  const l=p.locos[0],d=p.crew[0],other=p.crew[1],ids=p.wagons.map(w=>w.id);
  const q=E.railFreightQuote(l.id,d.id,ids,'KE','bulk',168);assert.ok(!q.error,q.error);
  assert.equal(E.railOpenFreightLine(l.id,d.id,ids,'KE','bulk',168,6,4,q.cost),'');let line=p.lines[0];
  assert.ok(E.railLineSettings(line.id,[d.id],8));assert.ok(E.railLineSettings(line.id,[d.id,d.id],8));
  assert.equal(E.railLineSettings(line.id,[d.id,other.id],8,false,false,false),'');assert.ok(E.railAssetLocked('crew',other.id));assert.ok(E.railFire(other.id));
  const lineId=line.id;S.t=line.next-1;E.step();assert.equal(p.jobs[0].driver,d.id);
  assert.ok(E.railLineSettings(lineId,[other.id],24));S.t=p.jobs[0].arrive-1;E.step();assert.equal(l.city,'KE');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;p=S.railway;line=p.lines[0];assert.equal(line.crewIds.length,2);
  S.t=line.next-1;E.step();assert.equal(p.jobs[0].driver,other.id);assert.equal(p.jobs[0].to,'PO');
  S.t=p.jobs[0].arrive-1;E.step();assert.equal(line.runs,2);assert.ok(line.cost>0&&line.earned>0);
  assert.equal(E.railLineSettings(lineId,[d.id,other.id],8,false,false,true),'');const missed=line.missed;S.t=line.next+100;E.step();assert.equal(p.jobs.length,0);assert.equal(line.missed,missed);assert.ok(E.railAssetLocked('crew',other.id));
  assert.equal(E.railLineSettings(lineId,[d.id,other.id],8,false,false,false),'');assert.ok(line.next>S.t);
  assert.equal(E.railCloseLine(lineId),'');assert.ok(!E.railAssetLocked('crew',other.id));
});
test('0.75: auto transfer repositions an assigned driver once and respects travel and rest',()=>{
  const {E,S,p}=fixture();S.money=30000000;assert.equal(E.railHire('KE'),'');const l=p.locos[0],d=p.crew[0],e=p.crew[1],ids=p.wagons.map(w=>w.id);
  const q=E.railFreightQuote(l.id,d.id,ids,'KE','bulk',168);assert.ok(!q.error,q.error);
  assert.equal(E.railOpenFreightLine(l.id,d.id,ids,'KE','bulk',168,6,4,q.cost),'');const line=p.lines[0];
  assert.equal(E.railLineSettings(line.id,[d.id,e.id],24,true,false,false),'');
  d.ready=S.t+4*1440;line.next=S.t+1440;
  S.t+=14-S.t%15;E.step();assert.ok(e.transfer);assert.equal(e.transfer.to,'PO');const end=e.transfer.end,ready=e.ready;assert.ok(ready>=end+660);
  const cash=S.money;for(let i=0;i<30;i++)E.step();assert.equal(e.transfer.end,end);assert.ok(cash-S.money<2000);assert.ok(E.railFire(e.id));
  S.t=end-1;E.step();assert.equal(e.city,'PO');assert.equal(e.transfer,null);assert.ok(e.ready>S.t);
  S.t=line.next-1;E.step();assert.equal(p.jobs[0].driver,e.id);
});
test('0.75: scheduled maintenance stops dispatch, restores both intervals and avoids double booking',()=>{
  const {E,D,S,p}=fixture();S.money=30000000;const l=p.locos[0],d=p.crew[0],ids=p.wagons.map(w=>w.id),q=E.railFreightQuote(l.id,d.id,ids,'KE','bulk',168);
  assert.equal(E.railOpenFreightLine(l.id,d.id,ids,'KE','bulk',168,6,4,q.cost),'');const line=p.lines[0];
  assert.equal(E.railLineSettings(line.id,[d.id],24,false,true,false),'');line.next=S.t+1440;l.serviceKm=D.RAIL_LOCOS[l.model].serviceKm-1;p.wagons[0].serviceKm=59999;
  S.t+=14-S.t%15;E.step();assert.ok(l.serviceUntil>S.t&&p.wagons[0].serviceUntil>S.t);assert.ok(E.railService(l.id));assert.ok(E.railWagonService(p.wagons[0].id));
  const end=l.serviceUntil;S.t=end-1;E.step();assert.equal(l.serviceKm,0);assert.equal(p.wagons[0].serviceKm,0);
  S.t=line.next-1;E.step();assert.equal(p.jobs.length,1);
});
test('0.75: railway machine transfer charges once, cannot be tendered or transferred in transit, survives reload',()=>{
  let {E,S,p}=fixture();S.money=3000000;assert.equal(E.railHireWorks(),'');assert.equal(E.railWorkBuy('tamper','PO'),'');const m=p.workMachines[0];
  assert.equal(E.buyMaterialFacility('quarry','PO','stone32'),'');const f=S.materials.owned[0];S.materials.sites[f.id].stock.stone32=200;
  const q=E.railWorkTransferQuote(m.id,'KE');assert.ok(!q.error,q.error);assert.ok(E.railWorkTransfer(m.id,'KE',q.price+1));
  assert.equal(E.railWorkTransfer(m.id,'KE',q.price),'');assert.ok(E.railWorkTransferQuote(m.id,'MI').error);assert.ok(E.railTenderQuote('PO','track',p.works[0].id,m.id,f.id).error);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;p=S.railway;const mm=p.workMachines[0];assert.equal(mm.city,'PO');assert.equal(mm.transfer.to,'KE');
  S.t=mm.transfer.end-1;E.step();assert.equal(mm.city,'KE');assert.equal(mm.transfer,null);assert.ok(!E.railWorkTransferQuote(m.id,'PO').error);
});
