import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(type='plocha',items=[],staff=[],workers=3){
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const ctx={window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity};
  vm.createContext(ctx);
  for(const f of ['geo.js','data.js','engine.js']) vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),ctx);
  const E=ctx.window.ENGINE,S=E.newState({id:'test'},{name:'Stavby',hq:'PO',ico:'12345678'},{money:300000,items,staff},'normalna','free');
  const p=E.buildProject(type,'PO',{legacy:true});p.status='active';p.price=350000;p.client='Test';S.projects.push(p);
  const ph=p.phases.find(x=>x.k==='build');
  const ids=[];
  for(const [role,count] of [['stavbyveduci',1],['stavmajster',1],['stavprac',workers]]){
    assert.equal(E.advertise(role),'');
    for(const c of S.market.cand.filter(x=>x.job===role).slice(0,count)){assert.equal(E.hire(c.id),'');ids.push(c.id);}
  }
  return {E,S,p,ph,ids};
}
test('čata: nábor, nákup iba raz, kontrola profesií a dvojitého členstva',()=>{
  const {E,S,ids}=fixture();const cash=S.money;
  assert.notEqual(E.saveConstructionCrew('A','road',ids),'');
  assert.equal(S.money,cash);
  assert.equal(E.saveConstructionCrew('A','basic',ids),'');
  const c=E.constructionCrews()[0];
  assert.equal(cash-S.money,14000);
  assert.notEqual(E.saveConstructionCrew('B','basic',ids),'');
  assert.notEqual(E.fire(ids[0]),'');
  assert.equal(E.saveConstructionCrew('A2','basic',ids,c.id),'');
  assert.equal(cash-S.money,14000);
  assert.equal(E.clearConstructionCrew(c.id),'');
  assert.equal(E.fire(ids[0]),'');
});
test('čata: rezervácia, príprava, náklady, uvoľnenie a migrácia',()=>{
  const {E,S,p,ph,ids}=fixture();assert.equal(E.saveConstructionCrew('A','basic',ids),'');
  const c=E.constructionCrews()[0];ph.qty=1;ph.subPrice=ph.unitSub;
  assert.equal(E.assignConstruction(p.id,ph.i,c.id),'');
  assert.notEqual(E.subCanOrder(p,ph),'');
  assert.notEqual(E.assignConstruction(p.id,ph.i,c.id),'');
  S.t=59;for(let i=0;i<60;i++)E.step();assert.equal(ph.done,0);
  for(const x of p.phases)if(x!==ph)x.done=x.qty;
  assert.ok(E.calendarActual().some(x=>x.keys.includes('p:'+ids[0])));
  const before=E.projectEconomy(p).forecast;
  for(let i=0;i<60;i++)E.step();assert.ok(ph.done>0);assert.ok(p.cost>0);
  assert.ok(Math.abs(E.projectEconomy(p).forecast-before)<.01);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));
  const saved=E.P_(p.id),phase=saved.phases[ph.i];
  assert.equal(phase.crewId,c.id);assert.equal(E.P(ids[0]).busy,'proj:'+p.id);
  for(let i=0;i<1800&&saved.status==='active';i++)E.step();
  assert.equal(saved.status,'done');assert.equal(phase.done,phase.qty);
  assert.equal(E.constructionCrew(c.id).assignment,null);
  assert.equal(E.P(ids[0]).busy,null);assert.equal(E.projectSubDue(saved),0);
  assert.ok(E.projectEconomy(saved).detail.wage>0);assert.ok(E.projectEconomy(saved).detail.capital>0);
});
test('čata: hotovosť, zrušenie, zachovanie vykonanej práce a požiadavka ťažkej výbavy',()=>{
  const {E,S,p,ph,ids}=fixture();E.saveConstructionCrew('A','basic',ids);
  const c=E.constructionCrews()[0];
  for(const x of p.phases)if(x!==ph)x.done=x.qty;
  assert.equal(E.assignConstruction(p.id,ph.i,c.id),'');S.t=59;S.money=0;E.step();
  assert.equal(ph.done,0);assert.ok(ph.constructionPause);
  S.money=200000;for(let i=0;i<10;i++)E.step();const done=ph.done,cost=p.cost;assert.ok(done>0);
  assert.equal(E.stopConstruction(p.id,ph.i),'');assert.equal(ph.done,done);assert.equal(p.cost,cost);
  assert.equal(E.subCanOrder(p,ph),'');
  const heavy=E.buildProject('tunel','PO');heavy.status='active';S.projects.push(heavy);
  assert.notEqual(E.assignConstruction(heavy.id,heavy.phases.find(x=>x.k==='build').i,c.id),'');
  assert.equal(E.assignConstruction(p.id,ph.i,c.id),'');assert.equal(E.cancelProject(p.id),'');
  assert.equal(c.assignment,null);assert.equal(E.P(ids[0]).busy,null);
});
test('porovnanie: náklady na každú fázu, rezerva na výbavu a žiadny zásah do ponuky',()=>{
  const {E,p,ph}=fixture();const before=JSON.stringify(p);
  const q=E.projectComparison(p,350000);assert.equal(JSON.stringify(p),before);assert.equal(q.price,350000);
  assert.equal(q.sub,p.phases.reduce((n,x)=>n+x.subPrice,0));
  assert.ok(q.own<q.mixed&&q.mixed<q.sub);assert.equal(q.investment,14000);assert.equal(q.crewReady,false);
  assert.ok(q.details.find(x=>x.name===ph.n).mixed>0);
});

test('technologické etapy: rozpracovaný projekt a špecializácia bez zmeny rozpočtu',()=>{
  const {E,p,ph,ids}=fixture();
  const original=ph.qty;const stages=E.constructionStages(p,ph);
  assert.equal(stages.map(x=>x.key).join(','),'grading,compact,finishing');
  assert.equal(stages.reduce((n,x)=>n+x.qty,0),original);
  ph.done=original*.4;
  assert.equal(E.constructionStage(p,ph).key,'compact');
  assert.ok(Math.abs(E.constructionStage(p,ph).done-original*.15)<1e-8);
  assert.equal(E.saveConstructionCrew('Cestári','basic',ids,null,{speciality:'roads',autoEquipment:false}),'');
  const c=E.constructionCrews()[0],q=E.constructionQuote(p,ph,c);
  assert.ok(q.minutes<E.constructionQuote(p,ph,{...c,speciality:'general'}).minutes);
  assert.equal(ph.qty,original);assert.equal(p.price,350000);assert.equal(ph.done,original*.4);
});
test('stroj na etape: kompatibilita, rezervácia, prevádzka, migrácia a uvoľnenie',()=>{
  const {E,S,p,ph,ids}=fixture('plocha',[['cat-140'],['hamm-h13i'],['wirtgen-w120']],[['operator',['B','STROJ']]]);
  E.saveConstructionCrew('A','basic',ids);ph.qty=1;
  for(const x of p.phases)if(x!==ph)x.done=x.qty;
  assert.equal(E.assignConstruction(p.id,ph.i,E.constructionCrews()[0].id),'');
  const [grader,roller,mill]=S.machines,op=S.staff.find(x=>x.role==='operator');
  S.t=59;
  assert.notEqual(E.assignConstructionMachine(p.id,ph.i,mill.id,op.id),'');
  assert.equal(E.saveCalendar({kind:'block',resource:'p:'+op.id,start:60,end:120,note:'Rezerva'}),'');
  assert.match(E.assignConstructionMachine(p.id,ph.i,grader.id,op.id),/Rezerv|kalendár/);
  assert.equal(E.cancelCalendar(E.calendarPlans()[0].id),'');
  assert.equal(E.assignConstructionMachine(p.id,ph.i,grader.id,op.id),'');
  assert.equal(grader.status,'site');assert.equal(op.busy,'proj:'+p.id);
  assert.ok(E.calendarActual().some(x=>x.keys.includes('m:'+grader.id)));
  const hours=grader.mth,before=E.projectEconomy(p).forecast;
  E.step();assert.ok(grader.mth>hours);assert.ok(Math.abs(E.projectEconomy(p).forecast-before)<.02);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));
  const saved=E.P_(p.id),phase=saved.phases[ph.i];
  assert.equal(E.MA(grader.id).proj,p.id);
  for(let i=0;i<500&&E.constructionStage(saved,phase)?.key==='grading';i++)E.step();
  assert.equal(E.constructionStage(saved,phase).key,'compact');
  assert.equal(E.MA(grader.id).status,'idle');assert.equal(E.P(op.id).busy,null);
  assert.equal(E.assignConstructionMachine(p.id,ph.i,roller.id,op.id),'');
  assert.equal(E.cancelProject(p.id),'');assert.equal(E.MA(roller.id).status,'idle');assert.equal(E.P(op.id).busy,null);
});
test('automatika čaty používa iba úsporný voľný vlastný stroj a rešpektuje ručné uvoľnenie',()=>{
  const {E,S,p,ph,ids}=fixture('plocha',[['cat-140'],['cat-140']],[['operator',['B','STROJ']]],8);
  // Izolované testovacie rozšírenie personálu bez čakania na ďalšiu kampaň náboru.
  while(ids.length<10){const a={...S.staff.find(x=>x.job==='stavprac'),id:S.nid++};S.staff.push(a);ids.push(a.id);}
  assert.equal(E.saveConstructionCrew('A','heavy',ids,null,{speciality:'roads',autoEquipment:true}),'');
  for(const x of p.phases)if(x!==ph)x.done=x.qty;
  assert.equal(E.assignConstruction(p.id,ph.i,E.constructionCrews()[0].id),'');
  const [remote,local]=S.machines;remote.city='KE';S.t=59;E.step();
  assert.equal(local.proj,p.id);assert.equal(remote.proj??null,null);
  assert.equal(E.stopConstructionMachine(p.id,ph.i),'');
  for(let i=0;i<20;i++)E.step();
  assert.equal(local.proj,null);assert.equal(remote.city,'KE');assert.ok(ph.done>0);
});
test('0.76: vlastná čata buduje pripravené úseky, zastaví na limite a pokračuje aj po uložení',()=>{
  let {E,S,p,ph,ids}=fixture();
  const [dig,haul,mat]=p.phases;
  ph.qty=1;ph.subPrice=ph.unitSub;mat.qty=10;mat.done=10;dig.done=dig.qty*.35;haul.done=haul.qty*.25;
  assert.equal(E.saveConstructionCrew('A','basic',ids),'');
  const cid=E.constructionCrews()[0].id,pid=p.id,idx=ph.i;assert.equal(E.assignConstruction(pid,idx,cid),'');
  assert.equal(E.constructionReadiness(p,ph).ready,2);S.t=59;
  for(let i=0;i<200;i++)E.step();
  assert.ok(Math.abs(ph.done-.2)<1e-7);assert.equal(E.phaseAvailable(p,ph),false);
  assert.equal(p.status,'active');const cost=p.cost,hours=E.constructionCrew(cid).hours;
  for(let i=0;i<30;i++)E.step();
  assert.equal(p.cost,cost);assert.equal(E.constructionCrew(cid).hours,hours);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;p=E.P_(pid);ph=p.phases[idx];
  p.phases[0].done=p.phases[0].qty*.65;p.phases[1].done=p.phases[1].qty*.55;
  p.phases[2].done=3;assert.equal(E.constructionReadiness(p,ph).ready,3);
  assert.equal(E.phaseAvailable(p,ph),true);for(let i=0;i<200;i++)E.step();
  assert.ok(Math.abs(ph.done-.3)<1e-7);assert.equal(E.constructionCrew(cid).assignment.pid,pid);
  for(const x of p.phases)if(x!==ph)x.done=x.qty;
  for(let i=0;i<3000&&p.status==='active';i++)E.step();
  assert.equal(p.status,'done');assert.equal(ph.done,ph.qty);assert.equal(E.constructionCrew(cid).assignment,null);
});

test('jazdený cestný autodomiešavač s vodičom: betonáž, rezervácie, uloženie a uvoľnenie',()=>{
  let {E,S,p,ph,ids}=fixture('mur',[],[['driver',['C']]],3);
  S.money=500000;
  S.market.used.push({id:999999,model:'man-tgs-mixer',city:'PO',price:45000,year:2018,odo:350000,wear:25});
  assert.equal(E.buyUsed(999999),'');
  const mixer=S.vehicles.find(v=>v.model==='man-tgs-mixer'),d=S.staff.find(x=>x.role==='driver');
  S.deliveries.find(x=>x.aid===mixer.id).eta=S.t+1;E.step();
  assert.equal(mixer.status,'idle');assert.equal(mixer.city,'PO');mixer.drv=d.id;
  assert.equal(E.saveConstructionCrew('Betonári','basic',ids),'');
  for(const x of p.phases)if(x!==ph)x.done=x.qty;
  ph.qty=1;assert.equal(E.assignConstruction(p.id,ph.i,E.constructionCrews()[0].id),'');
  const stage=E.constructionStage(p,ph);assert.equal(stage.key,'concrete');
  assert.equal(E.constructionMachineFit(mixer,stage),true);
  assert.equal(E.constructionMachineFit(mixer,{classes:['roller']}),false);
  assert.equal(E.constructionOperator(d,mixer),true);
  assert.equal(E.saveCalendar({kind:'block',resource:'v:'+mixer.id,start:S.t+1,end:S.t+60,note:'Rezerva'}),'');
  assert.match(E.assignConstructionMachine(p.id,ph.i,mixer.id,d.id,{method:'self'}),/Rezerv|kalendár/);
  assert.equal(E.cancelCalendar(E.calendarPlans()[0].id),'');
  assert.equal(E.assignConstructionMachine(p.id,ph.i,mixer.id,d.id,{method:'self'}),'');
  assert.equal(mixer.status,'site');assert.equal(d.busy,'proj:'+p.id);
  assert.ok(E.calendarActual().some(x=>x.keys.includes('v:'+mixer.id)&&x.keys.includes('p:'+d.id)));
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;p=E.P_(p.id);ph=p.phases[ph.i];
  const saved=E.V(mixer.id),before=saved.odo;
  S.t=59;for(let i=0;i<30;i++)E.step();
  assert.ok(ph.done>0);assert.ok(saved.odo>before);assert.ok(Number.isFinite(p.cost));assert.ok(Number.isFinite(E.projectEconomy(p).forecast));
  for(let i=0;i<500&&E.constructionStage(p,ph)?.key==='concrete';i++)E.step();
  assert.equal(E.constructionStage(p,ph)?.key,'assembly');assert.equal(saved.status,'idle');assert.equal(saved.proj,null);assert.equal(E.P(d.id).busy,null);
  assert.equal(saved.drv,d.id);
});

test('cestný autodomiešavač má reálny presun a pri odvolaní nepríde do zrušenej rezervácie',()=>{
  const {E,S,p,ph,ids}=fixture('mur',[['mb-arocs-mixer']],[['driver',['C']]],3);
  const v=S.vehicles[0],d=S.staff.find(x=>x.role==='driver');v.city='KE';v.drv=d.id;
  assert.equal(E.saveConstructionCrew('Betonári','basic',ids),'');for(const x of p.phases)if(x!==ph)x.done=x.qty;
  assert.equal(E.assignConstruction(p.id,ph.i,E.constructionCrews()[0].id),'');
  assert.equal(E.assignConstructionMachine(p.id,ph.i,v.id,d.id,{method:'self'}),'');
  assert.equal(v.status,'job');assert.ok(S.jobs.some(j=>j.vid===v.id&&j.keepDriver==='proj:'+p.id));
  assert.equal(E.stopConstructionMachine(p.id,ph.i),'');
  assert.equal(v.proj,null);assert.equal(S.jobs.find(j=>j.vid===v.id).keepDriver,null);
  for(let i=0;i<2000&&v.status==='job';i++)E.step();
  assert.equal(v.status,'idle');assert.equal(v.city,p.city);assert.equal(d.busy,null);
});

test('0.77 – betonáž má skutočné dodávky, rezervácie a opakované jazdy',()=>{
  let {E,S,p,ph,ids}=fixture('mur',[['man-tgs-mixer']],[['driver',['C']]],3);
  const v=S.vehicles[0],d=S.staff.find(x=>x.role==='driver');
  assert.equal(E.saveConstructionCrew('Betonári','basic',ids),'');
  for(const x of p.phases)if(x!==ph)x.done=x.qty;
  ph.qty=1;assert.equal(E.assignConstruction(p.id,ph.i,E.constructionCrews()[0].id),'');
  S.t=60;
  assert.equal(E.setConcretePlan(p.id,ph.i,-141,16,false),'');
  for(let i=0;i<5;i++)E.step();assert.equal(ph.done,0);
  assert.equal(E.concreteDispatch(p.id,ph.i,v.id,d.id),'');
  assert.ok(E.concreteInfo(p,ph).pending>0);
  assert.notEqual(E.concreteDispatch(p.id,ph.i,v.id,d.id),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;p=E.P_(p.id);ph=p.phases[ph.i];
  for(let i=0;i<180&&E.V(v.id).status!=='idle';i++)E.step();
  assert.ok(ph.concrete.placed>0);assert.ok(ph.concrete.placed<16);
  assert.equal(E.concreteDispatch(p.id,ph.i,v.id,d.id),'');
  for(let i=0;i<180&&E.V(v.id).status!=='idle';i++)E.step();
  assert.ok(Math.abs(ph.concrete.placed-16)<1e-6);
  assert.equal(ph.concrete.trips,2);assert.equal(ph.concrete.waste,0);
  assert.notEqual(E.concreteDispatch(p.id,ph.i,v.id,d.id),'');
  assert.ok(Number.isFinite(E.projectEconomy(p).forecast));
});

test('0.77 – dva stroje na etape, individuálne uvoľnenie a migrácia',()=>{
  let {E,S,p,ph,ids}=fixture('mur',[['putzmeister-m36'],['putzmeister-m36']],[['operator',['STROJ']],['operator',['STROJ']]],3);
  assert.equal(E.saveConstructionCrew('Betonári','basic',ids),'');
  for(const x of p.phases)if(x!==ph)x.done=x.qty;
  assert.equal(E.assignConstruction(p.id,ph.i,E.constructionCrews()[0].id),'');
  const ops=S.staff.filter(x=>x.role==='operator'),ms=S.machines;
  for(let i=0;i<2;i++)assert.equal(E.assignConstructionMachine(p.id,ph.i,ms[i].id,ops[i].id),'');
  assert.equal(E.projectMachines(ph).length,2);
  assert.notEqual(E.assignConstructionMachine(p.id,ph.i,ms[0].id,ops[0].id),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;p=E.P_(p.id);ph=p.phases[ph.i];
  assert.equal(E.projectMachines(ph).length,2);
  assert.equal(E.stopConstructionMachine(p.id,ph.i,ms[0].id),'');
  assert.equal(E.MA(ms[0].id).status,'idle');assert.equal(E.MA(ms[1].id).status,'site');
  assert.equal(E.projectMachines(ph).length,1);
});


test('own concrete stock with no raw materials: dispatch reserved paid mix, reload, automatic continuation',()=>{
  let {E,S,p,ph,ids}=fixture('mur',[['man-tgs-mixer'],['man-tgs-mixer'],['cat-938']],[['driver',['C']],['driver',['C']],['operator',['STROJ']]],3);
  S.money=5000000;assert.equal(E.buyMaterialFacility('concrete','PO'),'');const f=S.materials.owned.at(-1),a=S.materials.sites[f.id];f.readyAt=0;f.producing=true;f.weekend=true;
  const loader=E.plantOptions(f.id,'load')[0];assert.ok(loader);assert.equal(E.plantAssign(f.id,'load',loader.id,loader.pid),'');
  const vs=S.vehicles.slice();const ds=vs.map(v=>{const q=E.plantOptions(f.id,'mixer').find(q=>q.id===v.id);assert.ok(q);assert.equal(E.plantAssign(f.id,'mixer',v.id,q.pid),'');return q.pid;});
  a.stock.readymix=117.3;a.processed=117.3;
  assert.equal(E.saveConstructionCrew('Betonári','basic',ids),'');for(const x of p.phases)if(x!==ph)x.done=x.qty;
  ph.qty=1;assert.equal(E.assignConstruction(p.id,ph.i,E.constructionCrews()[0].id),'');S.t=60;
  assert.equal(E.setConcretePlan(p.id,ph.i,f.id,40,false),'');
  const q=E.concreteDispatchQuote(p,ph,vs[0],E.P(ds[0]));
  assert.equal(q.error,'');assert.equal(q.price,0);assert.equal(q.o.concreteBatch.stockTonnes,q.o.w);
  assert.equal(E.concreteDispatch(p.id,ph.i,vs[0].id,ds[0]),'');
  assert.ok(Math.abs(E.siteInfo(f).products.find(x=>x.key==='readymix').available-(117.3-q.o.w))<1e-6);
  assert.equal(E.concreteDispatch(p.id,ph.i,vs[1].id,ds[1]),'');
  const pending=E.concreteInfo(p,ph).pending;
  assert.ok(pending>q.volume);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;p=E.P_(p.id);ph=p.phases[ph.i];
  for(let i=0;i<240&&E.concreteInfo(p,ph).pending;i++)E.step();
  assert.ok(Math.abs(ph.concrete.placed-pending)<1e-6);
  assert.ok(Math.abs(S.materials.sites[f.id].stock.readymix-(117.3-pending*2.35))<1e-6);
  assert.equal(S.materials.sites[f.id].processed,117.3);
  assert.ok(vs.every(v=>E.V(v.id).status==='plant'));
  assert.equal(S.ledger.filter(x=>x.cat==='materialy'&&x.txt.includes('Výroba čerstvého')).length,0);
  assert.equal(E.advertise('dispecer'),'');const dispatcher=S.market.cand.find(x=>x.job==='dispecer');assert.equal(E.hire(dispatcher.id),'');
  assert.equal(E.setConcretePlan(p.id,ph.i,f.id,40,true),'');
  for(let i=0;i<600&&ph.concrete.placed<40;i++)E.step();
  assert.ok(ph.concrete.placed>pending);
});
