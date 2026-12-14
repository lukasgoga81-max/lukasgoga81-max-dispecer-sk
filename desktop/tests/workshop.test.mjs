import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,D=c.window.DATA,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},{money:1500000,items:[['jcb-3cx'],['jcb-3cx'],['man-tgs-41'],['tatra-phoenix'],['scania-r450'],['krone-profiliner']],staff:[['operator',['B','STROJ']],['operator',['B','STROJ']],['driver',['B','C1','C']],['driver',['B','C1','C']],['driver',['B','C1','C','CE']]]},'normalna','free');
  S.market.orders=[];S.market.sites=[];S.events=[];
  return {E,D,S,v:S.vehicles[0],w:S.vehicles[1],truck:S.vehicles[2],tr:S.trailers[0],m:S.machines[0]};
}
const steps=(E,n)=>{for(let i=0;i<n;i++)E.step();};
const close=(a,b)=>assert.ok(Math.abs(a-b)<.011,a+' != '+b);
const sku=(a,key)=>'part:'+a.cat+':'+key;
test('dodávatelia majú kompatibilitu, množstevnú zľavu, kvalitu a rôzne dodacie lehoty',()=>{
  const {E,v,S}=fixture(),k=sku(v,'brakes'),a=E.partnerQuote('part-economy',k,1),b=E.partnerQuote('part-pro',k,8);
  assert.equal(E.WORKSHOP_PARTNERS.length,6);assert.ok(b.life>a.life);assert.equal(b.discount,.08);
  assert.ok(E.partnerQuote('part-economy',k,3).unit<a.unit);
  assert.equal(E.partnerQuote('pneu-fleet',k,1),null);
  assert.equal(E.partnerQuote('part-fleet','part:machine:brakes',1),null);
  assert.equal(E.partnerQuote('part-fleet',k,0),null);
  const old=S.money;assert.notEqual(E.orderWorkshop('part-fleet',k,1.5),'');assert.equal(S.money,old);
  S.money=1;assert.notEqual(E.orderWorkshop('part-fleet',k,1),'');assert.equal(E.stockCount(k),0);assert.equal(E.workshopState().orders.length,0);
});
test('objednávka prežije migráciu, dodá sa iba raz, pri spotrebe sa zaplatí iba práca',()=>{
  let {E,S,v}=fixture();const k=sku(v,'brakes'),p=E.partnerQuote('part-pro',k,3),start=S.money;
  assert.equal(E.orderWorkshop('part-pro',k,3),'');close(start-S.money,p.total);assert.equal(E.stockCount(k),0);
  steps(E,p.lead-1);assert.equal(E.stockCount(k),0);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;v=E.V(v.id);
  steps(E,1);assert.equal(E.stockCount(k),3);steps(E,2);assert.equal(E.stockCount(k),3);
  const prev=v.components.suspension,q=E.maintenanceQuote('vehicle',v.id,'brakes','stock'),before=S.money;
  assert.equal(q.kit.partner,'part-pro');close(q.cash,q.labour);
  assert.equal(E.service('vehicle',v.id,'brakes','stock'),'');close(before-S.money,q.cash);assert.equal(E.stockCount(k),2);
  assert.equal(v.components.brakes.life,1);assert.notEqual(E.service('vehicle',v.id,'brakes','stock'),'');
  steps(E,q.minutes);assert.equal(v.status,'idle');assert.equal(v.components.brakes.life,p.life);assert.equal(v.components.brakes.used,0);assert.equal(v.components.suspension,prev);
  assert.equal(E.workshopState().history[0].status,'done');close(E.workshopState().history[0].price,q.total);
  close(S.costLog.find(x=>x.aid===v.id&&x.k==='servis').amt,q.total);
});
test('preferovaný dodávateľ sa použije na priamu dodávku s odstávkou; servis obnoví len svoj interval',()=>{
  const {E,S,v}=fixture();v.odo+=1000;const old=v.components.brakes;
  assert.equal(E.workshopPreferred('part','part-economy'),'');assert.notEqual(E.workshopPreferred('part','pneu-pro'),'');
  const q=E.maintenanceQuote('vehicle',v.id);assert.equal(q.kit.partner,'part-economy');assert.equal(q.lead,36*60);
  const before=S.money;assert.equal(E.service('vehicle',v.id),'');close(before-S.money,q.cash);
  steps(E,q.minutes-1);assert.equal(v.status,'service');steps(E,1);
  assert.equal(v.status,'idle');assert.equal(v.svcAt,v.odo);assert.equal(v.svcLife,.8);assert.equal(v.components.brakes,old);assert.equal(E.stockCount(sku(v,'service')),0);
});
test('sezónne prezutie bez uskladnenej sady kúpi novú, ďalšie prezutie zachová opotrebovanie',()=>{
  const {E,S,v}=fixture();v.tyres={type:'zimne',km:23000,wearKm:26000,life:1.04,supplier:'pneu-fleet'};
  const q=E.tyreQuote('vehicle',v.id,'swap','letne','local');assert.ok(q.total>1000);let money=S.money;
  assert.equal(E.tyreService('vehicle',v.id,'swap','letne','local'),'');close(money-S.money,q.cash);steps(E,q.minutes);
  assert.equal(v.tyres.type,'letne');assert.equal(v.stored.zimne.km,23000);assert.equal(v.stored.zimne.wearKm,26000);
  const r=E.tyreQuote('vehicle',v.id,'swap','zimne','local');assert.ok(r.total<q.total);money=S.money;
  assert.equal(E.tyreService('vehicle',v.id,'swap','zimne','local'),'');close(money-S.money,r.cash);steps(E,r.minutes);
  assert.equal(v.tyres.type,'zimne');assert.equal(v.tyres.km,23000);assert.equal(v.tyres.wearKm,26000);assert.equal(v.tyres.life,1.04);assert.equal(v.stored.zimne,undefined);
});
test('súprava: chýbajúca skladová sada nespôsobí čiastočnú transakciu; montáž odpisuje každú sadu raz',()=>{
  const {E,S,truck,tr}=fixture();assert.equal(truck.trl,tr.id);
  const a='tyre:tractor:zimne',b='tyre:trailer:zimne';
  assert.equal(E.orderWorkshop('pneu-pro',a,1),'');steps(E,24*60);
  const before=S.money;assert.notEqual(E.tyreService('vehicle',truck.id,'new','zimne','stock'),'');assert.equal(S.money,before);assert.equal(E.stockCount(a),1);assert.equal(truck.status,'idle');
  assert.equal(E.orderWorkshop('pneu-pro',b,1),'');steps(E,24*60);
  const q=E.tyreQuote('vehicle',truck.id,'new','zimne','stock'),balance=S.money;
  assert.equal(q.rows.length,2);assert.equal(E.tyreService('vehicle',truck.id,'new','zimne','stock'),'');close(balance-S.money,q.cash);assert.equal(E.stockCount(a),0);assert.equal(E.stockCount(b),0);
  assert.equal(truck.status,'service');assert.equal(tr.status,'service');
  steps(E,q.minutes);assert.equal(truck.tyres.life,1.3);assert.equal(tr.tyres.life,1.3);assert.equal(truck.tyres.km,0);
});
test('kapacita dielne a plánovaná výmena čakajúca na kompatibilný diel',()=>{
  const {E,S,v,w,m}=fixture(),key=sku(v,'brakes'),qt=E.partnerQuote('part-fleet',key);
  assert.equal(E.orderWorkshop('part-fleet',key,1),'');
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'brakes',source:'stock',start:60,end:400}),'');
  assert.equal(E.service('vehicle',w.id,'service','local'),'');assert.equal(E.service('machine',m.id,'service','local'),'');
  const cap=E.workshopCapacity('PO');assert.equal(cap.cap,cap.used);
  const last=S.machines[1];assert.match(E.service('machine',last.id,'service','local'),/obsadené/);
  steps(E,60);assert.equal(E.calendarPlans()[0].status,'waiting');assert.match(E.calendarPlans()[0].reason,/sklade/);
  steps(E,qt.lead-60);assert.equal(E.calendarPlans()[0].status,'running');assert.equal(E.stockCount(key),0);assert.equal(v.svcKind,'component');
  steps(E,600);assert.equal(E.calendarPlans()[0].status,'done');assert.equal(v.components.brakes.life,1.04);
});
test('pneumatiky a komponenty sa opotrebúvajú skutočným nájazdom; kritický komponent bráni novej jazde',()=>{
  const {E,D,S,v}=fixture(),start=v.odo,tk=v.tyres.km,b=E.componentRows(v).find(x=>x.key==='brakes').wear;
  assert.equal(E.relocate(v.id,v.drv,'KE'),'');for(let i=0;i<400&&v.status!=='idle';i++)E.step();
  assert.ok(v.odo>start);close(v.tyres.km-tk,v.odo-start);assert.ok(E.componentRows(v).find(x=>x.key==='brakes').wear>b);
  v.components.brakes.used=D.CATS[v.cat].svc*E.COMP_DEFS.brakes.life*1.12;assert.match(E.vehicleIssue(v),/Brzdy/);
  assert.notEqual(E.relocate(v.id,v.drv,'PO'),'');assert.equal(E.service('vehicle',v.id,'brakes','local'),'');
  steps(E,600);assert.equal(E.vehicleIssue(v),'');
});
test('porucha hydrauliky počas projektu spôsobí prestoj, náklad a pokračovanie bez dvojitého nasadenia',()=>{
  const {E,D,S,m}=fixture(),p=E.buildProject('plocha','PO');p.status='active';p.price=100000;p.client='Test';S.projects.push(p);
  const ph=p.phases[0];ph.qty=50000;
  assert.equal(E.ownDig(p.id,0,{mid:m.id,opId:m.op,transport:{method:'external'}}),'');
  steps(E,60);assert.equal(m.status,'site');const done=ph.done,before=p.cost;
  m.components.hydraulic.used=D.CATS.machine.svc*E.COMP_DEFS.hydraulic.life*1.12;
  steps(E,1);assert.ok(m.fieldUntil>S.t);assert.equal(ph.done,done);assert.ok(p.cost>before);
  steps(E,30);assert.equal(ph.done,done);assert.equal(m.status,'site');assert.equal(E.P(m.op).busy,'proj:'+p.id);
  const until=m.fieldUntil;steps(E,until-S.t+1);assert.ok(ph.done>done);assert.equal(E.workshopState().history[0].status,'done');
});
test('migrácia staršej hry zachová nájazd, interval, sezónne sady a existujúci servis',()=>{
  const {E,S,v,m}=fixture();delete S.workshop;delete v.components;delete m.components;v.tyres={type:'letne',km:12345};v.stored={zimne:6789};
  v.status='service';v.svcKind='svc';v.until=5;
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));const a=E.V(v.id),machine=E.MA(m.id);
  assert.equal(a.tyres.km,12345);assert.equal(a.stored.zimne,6789);assert.equal(machine.mth,m.mth);
  assert.equal(E.workshopState().stock.length,0);assert.equal(E.componentRows(a).length,3);steps(E,5);assert.equal(a.status,'idle');assert.equal(a.svcAt,a.odo);
});
