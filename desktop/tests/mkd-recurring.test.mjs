import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const WEEK=10080;
function fixture(seed=42){
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8'),c);
  const {DATA:D,ENGINE:E}=c.window;
  const S=E.newState({id:'mkd-test'},{name:'Test MKD',hq:'BA',ico:'12345678'},D.START_PACKS[1],'normalna','free');
  const v=S.vehicles.find(v=>v.cat==='tractor'),p=E.P(v.drv),offers=S.market.contracts.filter(c=>c.mkdRecurring&&!c.domestic);
  const line=offers.find(c=>c.from==='BA'&&c.to==='PRG');
  S.money=500000;
  return {E,S,D,v,p,line,offers};
}
const stepN=(E,n)=>{for(let i=0;i<n;i++)E.step();};
function sign(x){x.S.company.euLicense=true;assert.equal(x.E.acceptContract(x.line.id,{vid:x.v.id,did:x.p.id}),'');}
test('MKD: rozšírené obojsmerné linky, 2 alebo 4 jazdy týždenne s vlastným nákladom a pevným harmonogramom',()=>{
  const {E,offers,D}=fixture();assert.equal(offers.length,55);assert.deepEqual([...new Set(offers.flatMap(c=>c.legs.flatMap(l=>l.cc)))].sort(),Object.keys(D.COUNTRIES).sort());assert.ok(offers.some(c=>c.legs.length===4));
  assert.equal(new Set(offers.map(c=>c.key)).size,offers.length);
  for(const c of offers){const [a,b]=c.legs;assert.equal(a.from,b.to);assert.equal(a.to,b.from);assert.notEqual(a.cc[0],a.cc[1]);assert.equal(a.km,Math.round(E.route(a.from,a.to).len));assert.equal(c.pay,c.legs.reduce((s,l)=>s+l.pay,0));for(const [i,l] of c.legs.entries()){assert.ok(l.dh*60+720<=(c.legs[i+1]?.offset??WEEK)-l.offset);assert.equal(l.eq,a.eq);}}
});
test('podpis vyžaduje licenciu, ťahač s kompatibilným návesom a CE vodiča; kapacitu nemožno vyhradiť dvakrát',()=>{
  const x=fixture(),{E,S,v,p,line,offers}=x;const count=S.contracts.length;
  assert.match(E.acceptContract(line.id,{vid:v.id,did:p.id}),/licenciu/);
  S.company.euLicense=true;assert.notEqual(E.acceptContract(line.id,{vid:v.id,did:999999}),'');assert.equal(S.contracts.length,count);
  sign(x);assert.equal(line.anchor,WEEK);
  const second=offers.find(c=>c.id!==line.id&&c.eq===line.eq);
  assert.notEqual(E.acceptContract(second.id,{vid:v.id,did:p.id}),'');
  assert.match(E.uncouple(v.id),/zmluvnej/);assert.match(E.fire(p.id),/zmluvnej/);
  assert.equal(E.mkdVehicle(v).id,line.id);assert.equal(E.mkdDriver(p).id,line.id);
  assert.ok(E.logisticsCalendar(WEEK,WEEK+WEEK).some(z=>z.id==='mkd:'+line.id+':0'));
});
test('pevný termín, vlastné dve jazdy, migrácia počas turnusu, dve samostatné faktúry bez duplicít',()=>{
  const x=fixture();sign(x);let {E,S,v,p,line}=x;
  S.t=line.anchor-1;E.step(); // pondelok 06:00, automatický štart
  assert.equal(line.cursor,1);const j=S.jobs.find(j=>j.order?.contractId===line.id);
  assert.ok(j);assert.equal(j.order.mkdLeg,0);assert.equal(j.due,line.anchor+720+line.legs[0].dh*60);
  assert.equal(j.order.intl,true);assert.equal(j.order.payer,'A');assert.equal(j.order.terms,30);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  v=E.V(v.id);line=S.contracts.find(c=>c.id===line.id);
  for(let i=0;i<2400&&line.runs===0;i++)E.step();
  assert.equal(line.runs,1);assert.equal(line.completedLegs[0],1);assert.equal(v.city,'PRG');assert.equal(S.stats.intl,1);
  assert.equal(S.recv.filter(i=>i.client===line.client).length,1);
  // Friday departure from the foreign terminal, same tractor.
  S.t=line.anchor+4*1440-1;E.step();assert.equal(line.cursor,2);
  assert.equal(S.jobs.filter(j=>j.order?.contractId===line.id).length,1);
  for(let i=0;i<2400&&line.runs===1;i++)E.step();
  assert.equal(line.completedLegs[1],1);assert.equal(line.runs,2);assert.equal(v.city,'BA');assert.equal(S.stats.intl,2);
  assert.equal(S.recv.filter(i=>i.client===line.client).length,2);
  assert.ok(Math.abs(S.recv.filter(i=>i.client===line.client).reduce((a,i)=>a+i.amt,0)-line.earned)<.01);
});
test('zmeškaná jazda má jednu pokutu, výpoveď neúčtuje odstránenú budúcu jazdu druhýkrát',()=>{
  const x=fixture();sign(x);const {E,S,v,p,line}=x;v.status='service';v.until=line.anchor+5000;S.t=line.anchor-1;E.step();
  assert.equal(S.market.orders.filter(o=>o.contractId===line.id).length,1);
  S.t=line.anchor+720-1;E.step();assert.equal(line.missed,1);assert.equal(S.market.orders.filter(o=>o.contractId===line.id).length,0);
  const n=S.ledger.filter(l=>l.txt.includes('Zmluvná pokuta')).length;assert.equal(n,1);
  stepN(E,10);assert.equal(S.ledger.filter(l=>l.txt.includes('Zmluvná pokuta')).length,n);
  S.t=line.anchor+4*1440-1;v.status='service';v.until=S.t+2000;E.step();
  assert.equal(line.cursor,2);assert.equal(S.market.orders.filter(o=>o.contractId===line.id).length,1);
  assert.equal(E.cancelContract(line.id),'');assert.equal(line.status,'cancelled');assert.equal(S.market.orders.filter(o=>o.contractId===line.id).length,0);assert.equal(E.mkdVehicle(v),undefined);
  S.t+=721;E.step();assert.equal(line.missed,1);assert.equal(S.ledger.filter(l=>l.txt.includes('Zmluvná pokuta')).length,n);
});
test('zahraničná základňa vyžaduje licenciu; cena, nájom, migrácia a servisné funkcie',()=>{
  const {E,S}=fixture();assert.notEqual(E.openBranch('PRG','parkovisko'),'');
  S.company.euLicense=true;const m=S.money,price=E.branchSetup('parkovisko','PRG');assert.equal(E.openBranch('PRG','parkovisko'),'');assert.equal(S.money,m-price);assert.ok(E.isBase('PRG'));
  assert.equal(E.openBranch('PRG','pobocka'),'');assert.equal(E.openBranch('PRG','centrum'),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.ok(E.isBase('PRG'));assert.equal(E.S.company.branches.find(b=>b.city==='PRG').type,'centrum');
});
test('MKD blokuje kolízie plánov pred podpisom aj po podpise, medzi turnusmi ponechá servisný čas',()=>{
  const x=fixture();const {E,S,v,p,line}=x;S.company.euLicense=true;
  const block=(start,end)=>({kind:'block',resource:'v:'+v.id,start,end,note:'Rezerva'});
  assert.equal(E.saveCalendar(block(WEEK+20,WEEK+40)),'');
  assert.match(E.acceptContract(line.id,{vid:v.id,did:p.id}),/koliduje/);
  const x2=fixture();sign(x2);
  assert.match(x2.E.saveCalendar({kind:'block',resource:'v:'+x2.v.id,start:WEEK+20,end:WEEK+40,note:'Rezerva'}),/MKD/);
  assert.equal(x2.E.saveCalendar({kind:'block',resource:'v:'+x2.v.id,start:WEEK+3*1440,end:WEEK+3*1440+60,note:'Rezerva'}),'');
});

test('four-departure MKD turnus: fixed offsets, complete count, premium and calendar',()=>{
  const {E,S,v,p,offers}=fixture();S.company.euLicense=true;S.rep=100;
  const c=offers.find(c=>c.key==='mkd:BA:VIE');assert.equal(c.legs.length,4);const original=c.pay;
  assert.notEqual(E.acceptContract(c.id,{vid:v.id,did:p.id,premium:9}),'');assert.equal(c.pay,original);
  assert.equal(E.acceptContract(c.id,{vid:v.id,did:p.id,premium:4}),'');assert.ok(c.pay>original);
  assert.equal(E.mkdContractView(c).planned,48);
  for(let i=0;i<48;i++){const slot=E.mkdSlot(c,i);assert.equal(slot.legIndex,i%4);assert.ok(slot.dueAt<=(E.mkdSlot(c,i+1)?.open??c.until));}
  assert.equal(E.mkdSlot(c,48),null);assert.equal(E.logisticsCalendar(c.anchor,c.anchor+WEEK).filter(x=>x.id.startsWith('mkd:'+c.id+':')).length,4);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));const saved=E.S.contracts.find(x=>x.id===c.id);assert.equal(saved.legs.length,4);assert.equal(saved.pay,c.pay);
});
test('foreign logistics centre generates local international distribution orders in its own country',()=>{
  const {E,S}=fixture();S.company.euLicense=true;assert.equal(E.openBranch('PRG','centrum'),'');
  const b=S.company.branches.find(b=>b.city==='PRG');
  S.t=9;E.step();const orders=S.market.orders.filter(o=>o.hubBranch===b.id);
  assert.ok(orders.length>=1&&orders.length<=4);
  for(const o of orders){assert.ok(o.intl);assert.equal(E.countryOf(o.from),'CZ');assert.equal(E.countryOf(o.to),'CZ');assert.ok(o.from==='PRG'||o.to==='PRG');}
});
test('0.75: planned tyre service overlaps MKD slot; spare tractor takes real order and primary returns after service',()=>{
  let x=fixture();sign(x);let {E,S,v,p,line}=x;
  const spare=JSON.parse(JSON.stringify(v));spare.id=S.nid++;spare.plate='BA-SPARE';spare.drv=null;spare.job=null;spare.status='idle';S.vehicles.push(spare);
  const old=E.T(v.trl),tr=JSON.parse(JSON.stringify(old));tr.id=S.nid++;tr.plate='BA-TRL';tr.on=spare.id;S.trailers.push(tr);spare.trl=tr.id;
  const start=line.anchor-1;S.t=start-1;
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'tyre:zimne',source:'local',serviceCity:v.city,start,end:start+180}),'');
  E.step();assert.equal(v.status,'service');assert.equal(E.calendarPlans()[0].status,'running');
  E.step();const j=S.jobs.find(j=>j.order?.contractId===line.id);assert.ok(j,'náhradná súprava musí vyraziť');assert.equal(j.vid,spare.id);
  assert.equal(E.mkdVehicle(spare).id,line.id);assert.equal(E.mkdVehicle(v).id,line.id);assert.ok(E.sell('vehicle',spare.id));assert.equal(line.vid,v.id);
  const cid=line.id,vid=v.id;E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;line=S.contracts.find(c=>c.id===cid);v=E.V(vid);assert.equal(line.serviceReplacement.vid,spare.id);
  for(let i=0;i<2400&&line.runs===0;i++)E.step();assert.equal(line.runs,1);assert.equal(v.tyres.type,'zimne');assert.equal(S.recv.filter(i=>i.client===line.client).length,1);
  stepN(E,15);assert.equal(line.serviceReplacement,undefined);assert.equal(E.mkdVehicle(E.V(spare.id)),undefined);assert.equal(line.vid,vid);
});
test('0.75: assigned MKD vehicle can use contracted service network while retaining contract',()=>{
  const x=fixture();sign(x);const {E,S,v,line}=x;
  assert.equal(E.networkContract('sk-road',true),'');v.svcAt=v.odo-15000;
  const q=E.networkQuote('vehicle',v.id);assert.ok(!q.error,q.error);
  assert.equal(E.networkBook('vehicle',v.id,E.networkSignature(q)),'');assert.equal(E.mkdVehicle(v).id,line.id);
  const visit=E.networkState().visits[0];for(let i=0;i<4&&E.networkState().visits.length;i++){S.t=visit.stageEnd-1;E.step();}
  assert.equal(v.status,'idle');assert.equal(E.mkdVehicle(v).id,line.id);assert.equal(E.wearOf(v),0);
});
test('0.75: MKD automatically returns to a booked workshop before the plan, retaining the line',()=>{
  const x=fixture();sign(x);const {E,S,v,line}=x;
  const start=2000;
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'tyre:zimne',source:'local',serviceCity:'BA',start,end:start+180}),'');
  v.city='PRG';E.T(v.trl).city='PRG';
  S.t=start-900;let moved=false;
  for(let i=0;i<1250;i++){E.step();if(S.jobs.some(j=>j.vid===v.id&&j.maintenance))moved=true;if(E.calendarPlans()[0].status==='done')break;}
  assert.ok(moved,'must move road vehicle to service');assert.equal(v.city,'BA');assert.equal(E.calendarPlans()[0].status,'done');assert.equal(E.mkdVehicle(v).id,line.id);
});
