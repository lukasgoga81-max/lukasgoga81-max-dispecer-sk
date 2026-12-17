import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=123456789;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,D=c.window.DATA,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},{money:1000000,items:[['cat-320'],['jcb-3cx']],staff:[['operator',['B','STROJ']]]},'normalna','free');
  S.market.orders=[];S.market.sites=[];S.events=[];
  const hire=(model='cat-336',hours=24,operator=true,attachment='bucket')=>{
    const q=E.machineHireQuote(model,'east','PO',hours,operator,attachment);assert.ok(!q.error,q.error);
    assert.equal(E.hireMachine(model,'east','PO',hours,operator,attachment,q.total),'');return S.machines.at(-1);
  };
  return {E,D,S,hire};
}
function steps(E,n){for(let i=0;i<n;i++)E.step();}
test('katalóg: všetky triedy majú predajcu, zákazku, platný výkon a cena je kladná',()=>{
  const {E,D}=fixture();
  const ms=D.MODELS.filter(m=>m.cat==='machine');
  assert.equal(new Set(ms.map(m=>m.id)).size,ms.length);
  for(const m of ms){
    assert.ok(D.DEALERS.some(d=>E.dealerModels(d.id).includes(m)),m.id);
    assert.ok(D.SITE_KINDS.some(k=>D.MACHINE_FIT[k.need]?.includes(m.cls)),m.id);
    assert.ok(m.rate>0&&m.fh>0&&m.price>0&&m.w>0);
  }
  for(const x of D.SITE_KINDS.filter(k=>k.need!=='tipper'))assert.ok(ms.some(m=>D.MACHINE_FIT[x.need]?.includes(m.cls)&&(!x.attachment||D.MACHINE_ATTACHMENTS[x.attachment].classes.includes(m.cls))));
});
test('prenájom: ponuka, platba presne raz, dedikovaný strojník, dodávka, migrácia a vrátenie',()=>{
  const {E,S,hire}=fixture(),cash=S.money,dep=E.depreciationMonth(),insurance=E.insMonthly();
  const q=E.machineHireQuote('cat-336','east','PO',24,true,'bucket');
  assert.notEqual(E.hireMachine('cat-336','east','PO',24,true,'bucket',q.total+1),'');assert.equal(S.money,cash);
  const m=hire(),op=E.P(m.op);assert.ok(Math.abs(cash-S.money-q.total)<.001);assert.equal(m.status,'delivery');assert.equal(E.assetValue(m),0);assert.equal(E.depreciationMonth(),dep);assert.equal(E.insMonthly(),insurance);
  assert.ok(E.machineHireQuote('cat-336','east','PO',24,true,'bucket').error);
  assert.equal(E.machineOperator(op,S.machines[0]),false);assert.equal(E.machineOperator(S.staff[0],m),false);assert.equal(E.machineOperator(op,m),true);assert.notEqual(E.fire(op.id),'');
  assert.notEqual(E.sell('machine',m.id),'');assert.notEqual(E.returnHiredMachine(m.id),'');
  steps(E,q.minutes);assert.equal(m.status,'idle');assert.equal(m.city,'PO');
  S.market.rentals.push({id:9000,cls:'excavator',city:'PO',days:1,rd:100,exp:S.t+100});
  assert.notEqual(E.rentOut(9000,m.id),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.MA(m.id).hire.operatorId,op.id);
  assert.equal(E.returnHiredMachine(m.id),'');assert.equal(E.MA(m.id),undefined);assert.equal(E.P(op.id),undefined);
  assert.ok(!E.machineHireQuote('cat-336','east','PO',24,true,'bucket').error);
});
test('prenájom: práca na projekte, automatické vrátenie až po uvoľnení a účtovanie nadčasu',()=>{
  const {E,S,hire}=fixture(),m=hire('cat-336',4),h=m.hire;
  steps(E,h.from-S.t);const op=E.P(m.op),p=E.buildProject('mur','PO');p.status='active';p.price=350000;p.days=30;S.projects.push(p);
  const ph=p.phases.find(x=>x.k==='dig');assert.equal(E.ownDig(p.id,ph.i,{mid:m.id,opId:op.id,transport:{method:'external'}}),'');
  S.t=h.until-1;E.step();assert.equal(E.MA(m.id),m);assert.ok(h.overdue);assert.ok(h.paid>h.total);
  const paid=h.paid;steps(E,30);assert.equal(h.paid,paid);
  assert.notEqual(E.returnHiredMachine(m.id),'');assert.equal(E.extendMachineHire(m.id,24),'');assert.ok(h.until>S.t+24*60);
  assert.equal(E.cancelProject(p.id),'');assert.equal(E.returnHiredMachine(m.id),'');
});
test('prenájom: kalendár mimo zmluvy odmietnutý, pri nevyužití automaticky vrátený',()=>{
  const {E,S,hire}=fixture(),m=hire('jcb-3cx',24,false),h=m.hire;
  const x={kind:'block',resource:'m:'+m.id,start:h.from+30,end:h.until+10,note:'Test'};
  assert.notEqual(E.saveCalendar(x),'');assert.equal(E.saveCalendar({...x,end:h.from+60}),'');
  assert.notEqual(E.returnHiredMachine(m.id),'');
  steps(E,h.until-S.t);assert.equal(E.MA(m.id),undefined);assert.ok(S.machineHireHistory.some(r=>r.model===m.model));
});
test('príslušenstvo: nákup len raz, výmena ovplyvní výkon, zákazka vyžaduje správnu výbavu',()=>{
  const {E,S}=fixture(),m=S.machines[0],cash=S.money,base=E.machineOutput(m);
  assert.equal(E.fitAttachment(m.id,'wide'),'');assert.equal(Math.round(cash-S.money),3900);assert.ok(E.machineOutput(m)>base);assert.equal(E.machineFit(m,'excavator'),true);
  assert.equal(E.fitAttachment(m.id,'hammer'),'');assert.equal(E.machineFit(m,'excavator'),false);assert.equal(E.machineFit(m,'excavator','hammer'),true);
  assert.ok(E.machineFuel(m)>E.model(m).fh);
  const b=S.money;assert.equal(E.fitAttachment(m.id,'wide'),'');assert.equal(S.money,b);
  assert.notEqual(E.fitAttachment(S.machines[1].id,'invalid'),'');
});
test('špecializovaný stroj skutočne vykonáva hodinovú zákazku',()=>{
  const {E,S,hire}=fixture(),m=hire('cat-140',168),h=m.hire;steps(E,h.from-S.t);
  const o={id:S.nid++,kind:'Nivelácia',need:'grader',city:'PO',units:1,days:1,hours:2,rate:91,startBy:S.t+5*1440,exp:S.t+1000,client:'Test',value:182};S.market.sites.push(o);
  assert.equal(E.acceptSite(o.id,{mid:m.id,opId:m.op,transport:{method:'external'}}),'');
  for(let i=0;i<5*1440&&E.SITE(o.id).status!=='done';i++)E.step();
  assert.equal(E.SITE(o.id).status,'done');assert.ok(m.mth>100);assert.ok(E.economyRows().find(x=>x.kind==='site').detail.capital>0);
});
test('investičné porovnanie je bez vedľajších účinkov, sumy a sadzby sú konečné',()=>{
  const {E,S}=fixture(),before=JSON.stringify(S);
  for(const hours of [4,8,24,72,168,336,720]){
    const q=E.machineInvestment('cat-320','east','PO',hours,true,'hammer');assert.ok(!q.error);
    for(const k of ['total','ownPeriod','leasePeriod','hirePeriod','subPeriod','leaseDown','leaseMonthly'])assert.ok(Number.isFinite(q[k])&&q[k]>0,k);
  }
  assert.equal(JSON.stringify(S),before);
});
test('prenájom vlastného stroja: platba až po úplnom dni, návrat v skutočnom termíne',()=>{
  const {E,S}=fixture(),m=S.machines[0];S.t=1000;
  S.market.rentals.push({id:9000,cls:'excavator',city:'PO',days:1,rd:100,exp:S.t+100});
  assert.equal(E.rentOut(9000,m.id),'');steps(E,440);assert.equal(m.status,'rented');assert.equal(m.rent.paid,0);
  steps(E,1000);assert.equal(m.status,'idle');assert.equal(m.rent,null);assert.equal(S.ledger.filter(l=>l.cat==='trzby-prenajom').length,1);
});
