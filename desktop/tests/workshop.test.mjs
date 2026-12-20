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
  assert.equal(E.workshopState().stock.length,0);assert.ok(E.componentRows(a).length>3);steps(E,5);assert.equal(a.status,'idle');assert.equal(a.svcAt,a.odo);
});
test('diagnostika ukáže konkrétny diel, stav, rezerváciu a plánovanú STK aj pneumatiky',()=>{
  const {E,D,S,v}=fixture();
  v.components.brakes.used=D.CATS[v.cat].svc*E.COMP_DEFS.brakes.life*1.11;
  v.stk=30;
  const rows=E.diagnostic('vehicle',v.id),brake=rows.find(x=>x.task==='brakes');
  assert.equal(brake.level,'critical');assert.equal(brake.sku,sku(v,'brakes'));
  assert.equal(rows.find(x=>x.task==='stk').level,'soon');assert.ok(rows.some(x=>x.task.startsWith('tyre:')));
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'brakes',source:'stock',start:100,end:500}),'');
  const plan=E.calendarPlans()[0];assert.equal(plan.serviceCity,'PO');
  assert.equal(E.diagnostic('vehicle',v.id).find(x=>x.task==='brakes').plan.id,plan.id);
  assert.equal(E.stockReserved(sku(v,'brakes')),1);
});
test('rezervované sady nemôže minúť iné vozidlo; skoršia rezervácia dostane prvú a zrušenie uvoľní sklad',()=>{
  const {E,S,v,w}=fixture(),k=sku(v,'brakes');
  assert.equal(E.orderWorkshop('part-pro',k,1),'');steps(E,E.partnerQuote('part-pro',k).lead);
  assert.equal(E.stockCount(k),1);
  const t=S.t;
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+w.id,task:'brakes',source:'stock',start:t+500,end:t+900}),'');
  const late=E.calendarPlans()[0];
  assert.equal(E.stockAvailable(k),0);
  assert.match(E.service('vehicle',v.id,'brakes','stock'),/voľná/);
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'brakes',source:'stock',start:t+1,end:t+400}),'');
  steps(E,1);assert.equal(v.status,'service');assert.equal(E.stockCount(k),0);
  assert.equal(E.cancelCalendar(late.id),'');assert.equal(E.stockReserved(k),0);
});
function roadOffer(E,S,from,to,pay=1000){
  const o={id:S.nid++,title:'Náklad – test',cargo:'gravel',eq:'tipper',w:10,from,to,km:Math.round(E.km(from,to)),pay,cls:'tipper',dh:18,exp:S.t+500,client:'Test'};
  S.market.orders.push(o);return o;
}
function autoOnly(E,S,v){
  E.setAuto({on:true,minProfit:80,maint:false,off:S.vehicles.filter(w=>w.id!==v.id).map(w=>w.id)});
  E.S=E.migrate(S);
}
test('autodispečing uprednostní platený návrat do centrály pred výnosnejšou jazdou opačným smerom',()=>{
  const {E,S,v}=fixture();v.city='KE';autoOnly(E,S,v);
  const away=roadOffer(E,S,'KE','BA',100000),back=roadOffer(E,S,'KE','PO',400);
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,serviceCity:'PO',start:600,end:900,source:'local'}),'');
  steps(E,30);assert.equal(S.jobs.find(j=>j.vid===v.id)?.order.id,back.id);
  assert.ok(S.market.orders.some(o=>o.id===away.id));
  for(let i=0;i<570;i++)E.step();
  const x=E.calendarPlans()[0];assert.equal(x.status,'running');assert.equal(x.actualStart,600);assert.equal(v.city,'PO');
  assert.equal(S.jobs.some(j=>j.vid===v.id),false);
});
test('bez nákladu dispečer čaká a presunie vozidlo až pred termínom; po omeškaní sa neopravuje na zlom mieste',()=>{
  const {E,S,v}=fixture();v.city='KE';autoOnly(E,S,v);
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,serviceCity:'PO',start:360,end:640,source:'local'}),'');
  for(let i=0;i<30;i++){S.market.orders=[];E.step();}assert.equal(v.city,'KE');assert.equal(S.jobs.length,0);
  // Izolovaný trh: odstrániť priebežne generované náklady.
  for(let i=0;i<330;i++){S.market.orders=[];E.step();}
  assert.equal(v.city,'PO');assert.equal(E.calendarPlans()[0].status,'running');
  const f=fixture();f.v.city='KE';assert.equal(f.E.saveCalendar({kind:'service',resource:'v:'+f.v.id,serviceCity:'PO',start:30,end:300,source:'local'}),'');
  steps(f.E,30);const plan=f.E.calendarPlans()[0];assert.equal(plan.status,'waiting');assert.match(plan.reason,/návrat/);assert.notEqual(f.v.status,'service');
  assert.equal(f.E.relocate(f.v.id,f.v.drv,'PO'),'');steps(f.E,240);assert.equal(f.v.city,'PO');assert.ok(['running','done'].includes(plan.status));
});
test('kalendár skutočne vykoná plánovanú STK a pneuservis, aj po načítaní uloženia',()=>{
  let {E,S,v}=fixture();v.stk=60;
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,serviceCity:'PO',task:'stk',start:30,end:120,source:'local'}),'');
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,serviceCity:'PO',task:'tyre:zimne',start:150,end:300,source:'local'}),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));v=E.V(v.id);
  steps(E,150);assert.ok(v.stk>150);assert.equal(v.svcKind,'pneu');steps(E,180);assert.equal(v.tyres.type,'zimne');assert.equal(v.tyres.km,0);
  assert.ok(E.calendarPlans().every(x=>x.status==='done'));
});

test('detailná diagnostika: nové skupiny, simulované kódy a odhad z nameraného nájazdu, nie z veku',()=>{
  const {E,D,S,v,m,tr}=fixture();
  assert.ok(E.componentRows(v).some(r=>r.key==='emissions'));
  assert.ok(E.componentRows(v).some(r=>r.key==='hydraulic'));
  assert.ok(E.componentRows(m).some(r=>r.key==='hoses'));
  assert.ok(E.componentRows(tr).some(r=>r.key==='ebs'));
  assert.equal(E.workshopRate(v),null);
  v.components.brakes.used=D.CATS[v.cat].svc*E.COMP_DEFS.brakes.life*1.12;
  assert.equal(E.diagnostic('vehicle',v.id).find(r=>r.task==='brakes').code,'SIM-BRAKES');
  E.step();v.odo+=500;steps(E,1440);
  close(E.workshopRate(v),500);
  v.svcAt=v.odo-D.CATS[v.cat].svc+1000;
  const r=E.diagnostic('vehicle',v.id).find(r=>r.task==='service');
  assert.equal(r.due,S.t+2880);assert.equal(r.level,'soon');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));close(E.workshopRate(E.V(v.id)),500);
});
test('zákazkový list je atomický, rezervuje diely, zachová stav po uložení a obnoví len vykonané úkony',()=>{
  let {E,S,v}=fixture();
  const brake=sku(v,'brakes'),svc=sku(v,'service'),tyre='tyre:'+v.cat+':zimne';
  const tasks=[{task:'brakes',source:'stock'},{task:'service',source:'stock'},{task:'tyre:zimne',source:'stock'},{task:'stk',source:'local'}];
  assert.equal(E.orderWorkshop('part-fleet',brake,1),'');
  assert.equal(E.orderWorkshop('part-fleet',svc,1),'');
  assert.equal(E.orderWorkshop('pneu-fleet',tyre,1),'');
  const before=S.money;assert.notEqual(E.workshopBundle('vehicle',v.id,tasks),'');assert.equal(S.money,before);assert.equal(v.status,'idle');
  assert.equal(E.saveWorkshopBundle('vehicle',v.id,tasks,60),'');
  const id=E.calendarPlans()[0].id;
  for(const k of [brake,svc,tyre])assert.equal(E.stockReserved(k),1);
  assert.equal(E.workshopShortages().length,3);
  assert.equal(E.diagnostic('vehicle',v.id).find(x=>x.task==='brakes').plan.id,id);
  steps(E,60);assert.equal(E.calendarPlans()[0].status,'waiting');assert.equal(v.status,'idle');
  steps(E,660);assert.equal(E.calendarPlans()[0].status,'running');assert.equal(v.svcKind,'bundle');assert.equal(E.workshopCapacity('PO').used,1);
  for(const k of [brake,svc,tyre])assert.equal(E.stockCount(k),0);
  const oldEngine=JSON.stringify(v.components.engine),oldStk=v.stk,end=v.until,paid=S.ledger.filter(x=>x.cat==='servis').length;
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;v=E.V(v.id);
  steps(E,end-S.t+1);
  assert.equal(v.status,'idle');assert.equal(v.svcAt,v.odo);assert.equal(v.components.brakes.life,1.04);assert.equal(v.tyres.life,1.04);assert.ok(v.stk>oldStk);assert.equal(JSON.stringify(v.components.engine),oldEngine);
  assert.equal(E.calendarPlans()[0].status,'done');assert.equal(E.workshopState().history[0].items.length,4);assert.equal(E.workshopState().history[0].status,'done');
  assert.equal(S.ledger.filter(x=>x.cat==='servis').length,paid);
});
test('návrh termínu rešpektuje dostupnosť skladu, kapacitu dielne, rezerváciu a zrušenie',()=>{
  const {E,S,v,w,m,truck}=fixture(),k=sku(v,'brakes'),tasks=[{task:'brakes',source:'stock'}];
  assert.equal(E.suggestWorkshopSlot('vehicle',v.id,tasks),null);
  assert.equal(E.orderWorkshop('part-fleet',k,2),'');
  const q=E.suggestWorkshopSlot('vehicle',v.id,tasks);assert.ok(q.start>=720);
  assert.equal(E.saveWorkshopBundle('vehicle',v.id,tasks,q.start),'');
  assert.equal(E.saveWorkshopBundle('vehicle',w.id,tasks,q.start),'');
  assert.equal(E.workshopShortages().length,0);
  const machine=[{task:'hydraulic',source:'local'}];
  assert.match(E.saveWorkshopBundle('machine',m.id,machine,q.start),/obsadené/);
  const slot=E.suggestWorkshopSlot('machine',m.id,machine,q.start);assert.ok(slot.start>=q.end);
  assert.equal(E.cancelCalendar(E.calendarPlans()[0].id),'');assert.equal(E.stockReserved(k),1);
  assert.equal(E.saveWorkshopBundle('machine',m.id,machine,q.start),'');
  assert.equal(E.workshopSlotFree(q.start,q.end),false);
});
test('validácia zamedzí duplicitným úkonom, nekompatibilným dielom a dvojitej rezervácii',()=>{
  const {E,S,v}=fixture(),tasks=[{task:'brakes',source:'local'},{task:'service',source:'local'}];
  const before=S.money;
  for(const rows of [[tasks[0],tasks[0]],[{task:'tyre:zimne',source:'local'},{task:'tyre:letne',source:'local'}],[{task:'brakes',source:'pneu-pro'}],[{task:1}],[{task:'battery',source:'local'}]])assert.ok(E.bundleQuote('vehicle',v.id,rows).error);
  assert.equal(E.saveWorkshopBundle('vehicle',v.id,tasks,600),'');
  const plan=E.calendarPlans()[0];
  assert.match(E.saveWorkshopBundle('vehicle',v.id,[tasks[0]],2000),/už má/);
  assert.match(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'brakes',source:'local',start:2000,end:2400}),/už je/);
  assert.equal(E.saveWorkshopBundle('vehicle',v.id,[tasks[1]],800,'Upravené',plan.id),'');
  assert.equal(E.calendarPlans().length,1);assert.equal(E.calendarPlans()[0].tasks.length,1);assert.equal(S.money,before);
});
test('diely sa posudzujú voči termínu dodania a skorším plánom, nie voči celkovým objednávkam',()=>{
  const {E,S,v,w}=fixture(),k=sku(v,'brakes'),tasks=[{task:'brakes',source:'stock'}];
  assert.equal(E.orderWorkshop('part-fleet',k,1),'');
  assert.equal(E.saveWorkshopBundle('vehicle',v.id,tasks,360),'');
  assert.equal(E.saveWorkshopBundle('vehicle',w.id,tasks,720),'');
  const missing=E.workshopShortages().find(x=>x.sku===k);
  assert.equal(missing.qty,1);assert.equal(missing.first,360);assert.equal(missing.plans.length,2);
  assert.equal(E.cancelCalendar(E.calendarPlans()[0].id),'');
  assert.equal(E.workshopShortages().length,0);
});

test('servisné odporúčania odlišujú urgentnú opravu, výmenu, prípravu a zdravé diely',()=>{
  const {E,D,S,v,tr}=fixture();
  const set=(k,w)=>{v.components[k].at=v.odo;v.components[k].used=D.CATS[v.cat].svc*E.COMP_DEFS[k].life*w;v.components[k].life=1;};
  for(const k of Object.keys(v.components))set(k,0);
  v.svcAt=v.odo;v.stk=S.t+365*1440;v.tyres.type='celorocne';
  set('brakes',1.12);set('turbo',.97);set('electrical',.87);set('cooling',.4);
  const rows=E.diagnostic('vehicle',v.id),r=k=>rows.find(x=>x.task===k);
  assert.equal(rows[0].task,'brakes');assert.equal(r('brakes').decision,'Neodkladné');assert.equal(r('brakes').action,'Vymeniť brzdovú sadu');
  assert.equal(r('turbo').priority,1);assert.match(r('turbo').action,/turba a sania/);
  assert.equal(r('electrical').priority,2);assert.equal(r('cooling').priority,3);
  assert.ok(r('brakes').reason&&r('brakes').cash>0&&r('brakes').minutes>0);
  assert.match(r('service').action,/olej, filtre/);
  assert.match(E.diagnostic('trailer',tr.id).find(x=>x.task==='service').action,/údržbu návesu/);
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'brakes',source:'local',start:100,end:500}),'');
  assert.ok(E.diagnostic('vehicle',v.id).find(x=>x.task==='brakes').plan);
});

function hireClerk(E,S){
  assert.equal(E.advertise('skladnik'),'');
  const c=S.market.cand.find(p=>p.job==='skladnik');assert.ok(c&&c.sal>0);
  assert.equal(E.hire(c.id),'');assert.equal(E.officeN('skladnik'),1);return c;
}
const clerkConfig=(E,over={})=>assert.equal(E.setWarehouseClerk({enabled:true,diagnostics:false,limit:30000,reserve:20000,...over}),'');
const clerkOrder=(S,sku)=>S.workshop.orders.filter(o=>o.sku===sku&&o.placedBy);
test('skladník: nábor, automatický zdroj na centrále, ručné zdroje nedotknuté, dve rezervácie jedna objednávka',()=>{
  const {E,S,v,w,tr}=fixture();const k=sku(v,'brakes');assert.ok(E.runWarehouseClerk());
  const a=hireClerk(E,S);clerkConfig(E);
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'brakes',source:'auto',serviceCity:S.company.hq,start:1800,end:2400}),'');
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+w.id,task:'brakes',source:'stock',serviceCity:S.company.hq,start:1800,end:2400}),'');
  assert.equal(E.saveCalendar({kind:'service',resource:'t:'+tr.id,task:'brakes',source:'local',serviceCity:S.company.hq,start:2800,end:3400}),'');
  assert.equal(E.calendarPlans()[0].source,'stock');assert.equal(E.calendarPlans()[2].source,'local');
  const money=S.money;assert.equal(E.runWarehouseClerk(),'');const orders=clerkOrder(S,k);assert.equal(orders.length,1);assert.equal(orders[0].qty,2);assert.equal(orders[0].placedBy,a.id);
  close(money-S.money,orders[0].total);assert.equal(E.stockReserved(k),2);assert.equal(E.warehouseClerkInfo().spent,orders[0].total);
  assert.equal(E.runWarehouseClerk(),'');assert.equal(clerkOrder(S,k).length,1);assert.equal(E.warehouseClerkInfo().last.sets,0);
  steps(E,orders[0].eta-S.t);assert.equal(E.stockCount(k),2);assert.equal(E.stockAvailable(k),0);
  steps(E,1200);assert.equal(E.stockCount(k),0);assert.equal(clerkOrder(S,k).length,1);
});
test('skladník: existujúci automatický plán sa preberie, rozpočet, rezerva a neprítomnosť blokujú nákup',()=>{
  const {E,S,v,w}=fixture(),k=sku(v,'brakes');
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'brakes',source:'auto',serviceCity:S.company.hq,start:1800,end:2400}),'');
  const a=hireClerk(E,S);clerkConfig(E,{limit:0});let balance=S.money;
  assert.equal(E.runWarehouseClerk(),'');assert.equal(E.calendarPlans()[0].source,'stock');assert.equal(clerkOrder(S,k).length,0);assert.equal(S.money,balance);
  clerkConfig(E,{reserve:Math.ceil(balance)});assert.equal(E.runWarehouseClerk(),'');assert.equal(clerkOrder(S,k).length,0);
  clerkConfig(E);a.absent={k:'dovolenka',until:S.t+1440};assert.ok(E.runWarehouseClerk());assert.equal(clerkOrder(S,k).length,0);a.absent=null;
  assert.equal(E.runWarehouseClerk(),'');const old=clerkOrder(S,k)[0];assert.ok(old);
  clerkConfig(E,{limit:Math.ceil(old.total)});
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+w.id,task:'brakes',source:'stock',start:2800,end:3400}),'');
  assert.equal(E.runWarehouseClerk(),'');assert.equal(clerkOrder(S,k).length,1);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.warehouseClerkInfo().spent,old.total);assert.equal(E.runWarehouseClerk(),'');assert.equal(clerkOrder(E.S,k).length,1);
  assert.equal(E.fire(a.id),'');assert.ok(E.runWarehouseClerk());
});
test('skladník: voľné zásoby a aj oneskorené dodávky sa počítajú, diagnostika nekupuje zdravé diely',()=>{
  const {E,D,S,v}=fixture(),k=sku(v,'brakes'),turbo=sku(v,'turbo');hireClerk(E,S);
  clerkConfig(E,{diagnostics:true});
  for(const a of [...S.vehicles,...S.machines,...S.trailers]){
    const meter=a.cat==='machine'?a.mth:a.odo;a.svcAt=meter;if(a.tyres){a.tyres.type='celorocne';a.tyres.km=0;a.tyres.wearKm=0;}
    for(const c of Object.values(a.components)){c.used=0;c.at=meter;}
  }
  v.components.brakes.used=D.CATS[v.cat].svc*E.COMP_DEFS.brakes.life*.97;
  v.components.turbo.used=D.CATS[v.cat].svc*E.COMP_DEFS.turbo.life*.98;
  assert.equal(E.orderWorkshop('part-economy',k,1),'');
  assert.equal(E.runWarehouseClerk(),'');assert.equal(clerkOrder(S,k).length,0);assert.equal(clerkOrder(S,turbo).length,1);
  assert.equal(S.workshop.orders.filter(o=>o.placedBy&&o.sku.startsWith('part:')).length,1);
  assert.equal(E.runWarehouseClerk(),'');assert.equal(clerkOrder(S,turbo).length,1);
});
test('skladník vykoná periodickú kontrolu počas simulácie a mesačný limit sa resetuje',()=>{
  let {E,S,v,w}=fixture(),k=sku(v,'brakes');hireClerk(E,S);clerkConfig(E);
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'brakes',source:'stock',start:1800,end:2400}),'');
  steps(E,60);assert.equal(clerkOrder(S,k).length,1);const o=clerkOrder(S,k)[0];
  clerkConfig(E,{limit:Math.ceil(o.total)});
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+w.id,task:'brakes',source:'stock',start:2800,end:3400}),'');
  assert.equal(E.runWarehouseClerk(),'');assert.equal(clerkOrder(S,k).length,1);
  S.t=(Date.UTC(2027,1,1)-E.date(0).getTime())/60000;
  assert.equal(E.warehouseClerkInfo().spent,0);assert.equal(E.runWarehouseClerk(),'');assert.equal(clerkOrder(S,k).length,2);
});
test('skladník vyberie rýchlejšieho dodávateľa ak preferovaný nestihne termín, vypnutie zachová objednávky',()=>{
  let {E,S,v}=fixture(),k=sku(v,'brakes');hireClerk(E,S);clerkConfig(E);
  assert.equal(E.workshopPreferred('part','part-economy'),'');
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'brakes',source:'auto',serviceCity:S.company.hq,start:1000,end:1600}),'');
  assert.equal(E.runWarehouseClerk(),'');const o=clerkOrder(S,k)[0];assert.equal(o.partner,'part-fleet');assert.ok(o.eta<=1000);
  clerkConfig(E,{enabled:false});assert.match(E.runWarehouseClerk(),/vypnuté/);
  assert.equal(clerkOrder(S,k).length,1);assert.equal(E.stockReserved(k),1);
  const old=JSON.parse(JSON.stringify(S));delete old.workshop.clerk;E.S=E.migrate(old);S=E.S;
  assert.equal(E.warehouseClerkInfo().limit,30000);assert.equal(E.runWarehouseClerk(),'');assert.equal(clerkOrder(S,k).length,1);
});
function hireGarage(E,S){
  // Explicit manual mode for the approval, deferral and stale proposal scenarios.
  E.setAuto({maint:false});
  assert.equal(E.advertise('garazmajster'),'');
  const p=S.market.cand.find(x=>x.job==='garazmajster');assert.ok(p);
  assert.equal(E.hire(p.id),'');return p;
}
function healthyGarageFleet(E,S){
  for(const a of [...S.vehicles,...S.machines,...S.trailers]){
    const meter=a.cat==='machine'?a.mth:a.odo;a.svcAt=meter;
    if(a.tyres){a.tyres.type='celorocne';a.tyres.km=0;a.tyres.wearKm=0;a.stk=S.t+180*1440;}
    for(const c of Object.values(a.components)){c.used=0;c.at=meter;}
  }
}
function setGarageWear(E,D,a,task,ratio){a.components[task].used=D.CATS[a.cat].svc*E.COMP_DEFS[task].life*ratio;}
test('garážmajster: požiadavka bez výdavku, schválenie až potom plán, diely a dokončenie',()=>{
  let {E,D,S,v}=fixture();healthyGarageFleet(E,S);hireClerk(E,S);clerkConfig(E,{diagnostics:true});
  setGarageWear(E,D,v,'brakes',.97);setGarageWear(E,D,v,'turbo',.89);
  const p=hireGarage(E,S),info=E.garageInfo(),r=info.requests.find(r=>r.resource==='v:'+v.id);
  assert.ok(r);assert.equal(r.author,p.id);assert.equal(r.tasks.length,2);
  const money=S.money;assert.equal(E.runGarageMaster(),'');assert.equal(E.garageInfo().pending,1);assert.equal(E.calendarPlans().length,0);
  assert.equal(E.runWarehouseClerk(),'');assert.equal(S.workshop.orders.length,0);assert.equal(S.money,money);
  let d=E.garageRequestDetails(r.id);assert.equal(d.estimate.unconfirmed,2);assert.ok(d.estimate.slot.start>=d.estimate.earliest);assert.ok(d.estimate.q.total>0);
  assert.ok(E.approveGarageRequest(r.id,S.t+1));assert.equal(r.status,'pending');
  assert.equal(E.approveGarageRequest(r.id,d.estimate.slot.start,d.rows.map(x=>x.task)),'');assert.equal(S.money,money);
  assert.equal(r.status,'approved');const plan=E.calendarPlans().find(x=>x.id===r.planId);assert.ok(plan);assert.equal(plan.tasks.length,2);assert.ok(plan.tasks.every(t=>t.source==='stock'));
  assert.ok(E.approveGarageRequest(r.id,d.estimate.slot.start));assert.equal(E.calendarPlans().length,1);
  assert.equal(E.runWarehouseClerk(),'');assert.equal(S.workshop.orders.length,2);
  assert.ok(S.workshop.orders.every(o=>o.eta<=plan.start));
  steps(E,plan.end+60-S.t);assert.equal(plan.status,'done');assert.ok(E.componentRows(v).find(x=>x.key==='brakes').wear<1);assert.ok(E.componentRows(v).find(x=>x.key==='turbo').wear<1);assert.equal(E.garageInfo().pending,0);
});
test('garážmajster: neprítomnosť, odloženie a kritická eskalácia bez duplicít, migrácia',()=>{
  let {E,D,S,m,v}=fixture();healthyGarageFleet(E,S);const p=hireGarage(E,S);assert.equal(E.garageInfo().pending,0);
  p.absent={k:'dovolenka',until:S.t+1440};setGarageWear(E,D,m,'hydraulic',.89);assert.ok(E.runGarageMaster());steps(E,60);assert.equal(E.garageInfo().pending,0);
  p.absent=null;steps(E,60);const r=E.garageInfo().requests[0];assert.equal(r.resource,'m:'+m.id);assert.equal(E.declineGarageRequest(r.id),'');assert.equal(E.runGarageMaster(),'');assert.equal(E.garageInfo().pending,0);
  setGarageWear(E,D,m,'hydraulic',1.12);assert.equal(E.runGarageMaster(),'');assert.equal(E.garageInfo().pending,1);const next=E.garageInfo().requests[0];assert.notEqual(next.id,r.id);assert.equal(next.priority,0);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;assert.equal(E.garageInfo().pending,1);assert.equal(E.runGarageMaster(),'');assert.equal(E.garageInfo().pending,1);
  assert.equal(E.declineGarageRequest(next.id),'');S.t+=7*1440;assert.equal(E.runGarageMaster(),'');assert.equal(E.garageInfo().pending,1);
  const newR=E.garageInfo().requests.find(x=>x.status==='pending');assert.equal(E.fire(p.id),'');
  assert.ok(E.runGarageMaster());assert.equal(E.declineGarageRequest(newR.id),'');assert.equal(E.garageInfo().pending,0);
  const old=JSON.parse(JSON.stringify(S));delete old.workshop.garage;E.S=E.migrate(old);assert.equal(E.garageInfo().pending,0);
});
test('garážmajster: nový konflikt a ručne naplánovaný úkon zneplatňujú schválenie',()=>{
  const {E,D,S,v}=fixture();healthyGarageFleet(E,S);setGarageWear(E,D,v,'brakes',.98);hireGarage(E,S);
  const r=E.garageInfo().requests[0],d=E.garageRequestDetails(r.id);assert.ok(d.estimate.slot);
  const {start,end}=d.estimate.slot;assert.equal(E.saveCalendar({kind:'block',resource:'v:'+v.id,start,end,note:'Práca'}),'');
  assert.ok(E.approveGarageRequest(r.id,start));assert.equal(r.status,'pending');
  const next=E.garageRequestDetails(r.id).estimate.slot;assert.ok(next.start>=end);
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'brakes',source:'local',serviceCity:S.company.hq,start:next.start,end:next.end}),'');
  assert.ok(E.approveGarageRequest(r.id,next.start));assert.equal(E.runGarageMaster(),'');assert.equal(r.status,'obsolete');assert.equal(E.garageInfo().pending,0);
});
