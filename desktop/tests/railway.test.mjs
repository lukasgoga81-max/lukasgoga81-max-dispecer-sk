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
