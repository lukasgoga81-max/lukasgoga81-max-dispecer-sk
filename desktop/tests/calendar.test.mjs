import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},{money:1500000,items:[['jcb-3cx'],['jcb-3cx'],['man-tgs-41'],['tatra-phoenix'],['scania-r450'],['krone-profiliner']],staff:[['operator',['B','STROJ']],['operator',['B','STROJ']],['driver',['B','C1','C']],['driver',['B','C1','C']],['driver',['B','C1','C','CE']]]},'normalna','free');
  // Izolované ponuky pre deterministický test.
  S.market.orders=[];S.market.sites=[];S.events=[];
  return {E,S,v:S.vehicles[0],w:S.vehicles[1],m:S.machines[0]};
}
const steps=(E,n)=>{for(let i=0;i<n;i++)E.step();};
const order=(E,S,opts={})=>{const o={id:S.nid++,title:'Štrk na stavbu',cargo:'gravel',eq:'tipper',w:10,from:'PO',to:'KE',km:Math.round(E.km('PO','KE')),pay:500,cls:'tipper',dh:6,exp:S.t+500,client:'Test',...opts};S.market.orders.push(o);return o;};
const makeMove=(v,start,end,to='KE')=>({kind:'move',vid:v.id,did:v.drv,start,end,to});
const block=(key,start,end,note='Rezerva')=>({kind:'block',resource:key,start,end,note});
test('rezervácie kontrolujú vozidlo, náves, vodiča i hraničné minúty; zmeny sú atómové',()=>{
  const {E,S,v}=fixture(),truck=S.vehicles.find(v=>v.cat==='tractor');
  assert.equal(E.saveCalendar(makeMove(v,60,120)),'');
  const p=E.calendarPlans()[0];
  assert.match(E.saveCalendar(block('p:'+v.drv,100,150)),/Konflikt/);
  assert.match(E.saveCalendar(block('v:'+v.id,70,80)),/Konflikt/);
  assert.equal(E.saveCalendar(block('v:'+v.id,120,180)),'');
  const extra=E.calendarPlans()[1],before=JSON.stringify(extra);
  assert.match(E.saveCalendar({...extra,start:100,end:160},extra.id),/Konflikt/);
  assert.equal(JSON.stringify(E.calendarPlans()[1]),before);
  assert.equal(E.cancelCalendar(p.id),'');
  assert.equal(E.saveCalendar({...extra,start:60,end:120},extra.id),'');
  if(truck?.trl){
    assert.equal(E.saveCalendar(makeMove(truck,60,180)),'');
    assert.match(E.saveCalendar(block('t:'+truck.trl,90,120)),/Konflikt/);
  }
  assert.notEqual(E.saveCalendar(makeMove(v,0,20)),'');
});
test('rezervovaná preprava sa odstráni z trhu, po obnove hry sa vypraví raz a zachová termín',()=>{
  let {E,S,v}=fixture();const o=order(E,S);
  assert.equal(E.saveCalendar({kind:'order',offerId:o.id,vid:v.id,did:v.drv,start:60,end:240}),'');
  assert.ok(!S.market.orders.some(x=>x.id===o.id));assert.equal(S.jobs.length,0);
  assert.equal(E.acceptOrder(o.id,v.id,v.drv),'Zákazka už nie je k dispozícii.');
  steps(E,59);assert.equal(S.jobs.length,0);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;v=E.V(v.id);
  steps(E,1);const plan=E.calendarPlans()[0];assert.equal(plan.status,'running');assert.equal(plan.actualStart,60);assert.equal(S.jobs.length,1);assert.equal(S.jobs[0].due,420);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  steps(E,300);assert.equal(E.calendarPlans()[0].status,'done');assert.equal(S.stats.done,1);assert.equal(S.stats.started,1);
});
test('porucha a oneskorenie: automatický štart po uvoľnení, neskorší plán čaká, žiadna dvojitá práca',()=>{
  const {E,S,v}=fixture();v.status='service';v.until=90;v.svcKind='svc';
  assert.equal(E.saveCalendar(makeMove(v,60,75)),'');
  assert.equal(E.saveCalendar(makeMove(v,75,180,'PO')),'');
  steps(E,60);const [a,b]=E.calendarPlans();assert.equal(a.status,'waiting');assert.match(a.reason,/servise/);assert.equal(b.status,'planned');
  steps(E,15);assert.equal(b.status,'waiting');assert.equal(S.jobs.length,0);
  steps(E,15);assert.equal(a.status,'running');assert.equal(a.actualStart,90);assert.equal(S.jobs.length,1);assert.equal(b.status,'waiting');
  for(let i=0;i<500&&b.status!=='done';i++){E.step();assert.ok(S.jobs.filter(j=>j.vid===v.id).length<=1);}
  assert.equal(a.status,'done');assert.equal(b.status,'done');assert.ok(b.actualStart>=a.finished);assert.equal(v.city,'PO');
});
test('čakajúci plán možno presunúť a zrušená rezervácia vráti platnú zákazku na trh',()=>{
  const {E,S,v}=fixture();const o=order(E,S);v.status='service';v.until=90;v.svcKind='svc';
  assert.equal(E.saveCalendar({kind:'order',offerId:o.id,vid:v.id,did:v.drv,start:30,end:90}),'');
  steps(E,30);const a=E.calendarPlans()[0];assert.equal(a.status,'waiting');
  assert.equal(E.saveCalendar({...a,start:120,end:240},a.id),'');const b=E.calendarPlans()[0];assert.equal(b.status,'planned');assert.equal(b.due,390);
  assert.equal(E.cancelCalendar(b.id),'');assert.equal(S.market.orders.filter(x=>x.id===o.id).length,1);assert.equal(b.status,'cancelled');
});
test('ručne ani autodispečingom nemožno začať prepravu prekračujúcu rezerváciu',()=>{
  const {E,S,v,w}=fixture();const o=order(E,S);assert.equal(E.saveCalendar(block('v:'+v.id,60,240)),'');
  assert.match(E.acceptOrder(o.id,v.id,v.drv),/Rezervované/);
  assert.equal(E.bestAssign(o,{vids:[v.id]}),null);
  assert.notEqual(E.bestAssign(o,{vids:[w.id]}),null);
  steps(E,60);assert.equal(E.calendarPlans()[0].status,'running');assert.match(E.relocate(v.id,v.drv,'KE'),/Rezervované/);
  assert.equal(E.cancelCalendar(E.calendarPlans()[0].id),'');assert.equal(E.relocate(v.id,v.drv,'KE'),'');
});
test('viac plánovaných fáz stavby, rezervácia jednej jazdy a zachovaný súbeh',()=>{
  const {E,S,v,w,m}=fixture(),p=E.buildProject('plocha','PO');
  p.status='active';p.price=100000;p.client='Test';S.projects.push(p);
  const [dig,haul,mat,build]=p.phases;dig.qty=haul.qty=30;mat.qty=1;mat.w=10;build.done=build.qty;
  assert.equal(E.saveCalendar({kind:'dig',pid:p.id,phase:0,mid:m.id,opId:m.op,start:60,end:700,transport:{method:'external'}}),'');
  assert.equal(E.saveCalendar({kind:'haul',pid:p.id,phase:1,vid:v.id,did:v.drv,start:60,end:700}),'');
  assert.equal(E.saveCalendar({kind:'material',pid:p.id,phase:2,vid:w.id,did:w.drv,start:60,end:700}),'');
  assert.equal(E.subcontractLeft(mat),0);assert.notEqual(E.subcontract(p.id,2),'');
  steps(E,60);assert.equal(E.calendarPlans().filter(a=>a.status==='running').length,3);
  assert.equal(E.projectMachines(dig).length,1);assert.equal(haul.res.tippers.length,1);assert.equal(mat.transit,1);
  for(let i=0;i<3000&&p.status==='active';i++)E.step();
  steps(E,2);assert.equal(p.status,'done');assert.equal(E.calendarPlans().filter(a=>a.status==='done').length,3);
});
test('hodinová stavba, servis a zrušenie projektu aktualizujú kalendár',()=>{
  const {E,S,v,m}=fixture();
  const o={id:S.nid++,kind:'Odvoz na hodinovke',need:'tipper',city:'PO',units:1,days:1,hours:2,rate:58,startBy:120,exp:500,client:'Test',value:116};S.market.sites.push(o);
  assert.equal(E.saveCalendar({kind:'site',offerId:o.id,units:[{vid:v.id,did:v.drv}],start:60,end:240}),'');
  assert.equal(E.saveCalendar({kind:'service',resource:'m:'+m.id,start:60,end:120}),'');
  steps(E,60);assert.equal(E.calendarPlans()[0].status,'running');assert.equal(E.calendarPlans()[1].status,'running');
  assert.equal(E.SITE(o.id).status,'accepted');assert.equal(m.status,'service');
  steps(E,900);assert.equal(E.calendarPlans()[0].status,'done');assert.equal(E.calendarPlans()[1].status,'done');
  const p=E.buildProject('plocha','PO');p.status='active';p.price=10000;p.client='Test';S.projects.push(p);
  assert.equal(E.saveCalendar({kind:'dig',pid:p.id,phase:0,mid:m.id,opId:m.op,start:S.t+15,end:S.t+250,transport:{method:'external'}}),'');
  assert.equal(E.cancelProject(p.id),'');steps(E,15);assert.equal(E.calendarPlans().at(-1).status,'failed');
});
test('migrácia staršej hry doplní prázdny kalendár',()=>{
  const {E,S}=fixture();delete S.calendar;E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.calendarPlans().length,0);steps(E,5);
});
test('zmeškaný servis neblokuje voľný zdroj navždy, pri obnove hry ani vo výpočte kalendára',()=>{
  let {E,S,v}=fixture();
  // Servis v inom meste sa nemôže vykonať, auto nie je pokazené.
  v.city='KE';assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'tyre:celorocne',serviceCity:'PO',source:'local',start:30,end:180}),'');
  steps(E,30);let plan=E.calendarPlans()[0];assert.equal(plan.status,'waiting');
  assert.match(E.calendarGuard(['v:'+v.id],S.t+60),/Rezervované/);
  const old=JSON.parse(JSON.stringify(S));old.t=plan.end+1440;
  E.S=E.migrate(old);S=E.S;v=E.V(v.id);plan=E.calendarPlans()[0];
  assert.equal(plan.status,'failed');assert.match(plan.reason,/zmeškaný/);
  assert.equal(E.calendarGuard(['v:'+v.id],S.t+600),'');
  assert.equal(E.vehicleIssue(v),'');
  v.tyres.km=1e9;v.tyres.wearKm=1e9;assert.match(E.vehicleIssue(v),/pneumatík/);
});
test('servis po prekročení tolerancie sa ukončí ako zmeškaný, nie ako dokončený',()=>{
  const {E,S,v}=fixture();v.city='KE';
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'service',serviceCity:'PO',source:'local',start:30,end:300}),'');
  steps(E,30);const plan=E.calendarPlans()[0];assert.equal(plan.status,'waiting');
  S.t=plan.end+1439;E.step();assert.equal(plan.status,'failed');assert.equal(v.status,'idle');
  assert.equal(E.calendarGuard(['v:'+v.id],S.t+600),'');
});
