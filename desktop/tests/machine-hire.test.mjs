import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const ctx=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),ctx);
  const E=ctx.window.ENGINE,D=ctx.window.DATA,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},{money:200000,items:[['jcb-3cx']],staff:[['operator',['B','STROJ']],['operator',['B','STROJ']]]},'normalna','free');
  return {E,D,S};
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<.001,`${a} != ${b}`);
const model='cat-140',provider='rent-po';
function rent(E,S,days=7,modelId=model,r=provider,city='PO'){
  const q=E.machineHireQuote(r,modelId,days,city),before=S.money;
  assert.ok(!q.error,q.error);assert.equal(E.machineHireStart(r,modelId,days,city),'');
  near(before-S.money,q.total);return {m:S.machines.at(-1),q};
}
function arrive(E,S,m){S.t=m.hire.from-1;E.step();assert.equal(m.status,'idle');}
test('požičovňa: validácia, úhrada, dva kusy, dovoz, žiadna vlastnícka hodnota alebo ďalší prenájom',()=>{
  const {E,D,S}=fixture();assert.equal(E.RENTAL_PROVIDERS.length,5);
  for(const invalid of [[provider,model,0,'PO'],[provider,model,1.5,'PO'],[provider,'wirtgen-w210',7,'PO'],['x',model,7,'PO'],[provider,model,7,'neexistuje']])assert.ok(E.machineHireQuote(...invalid).error);
  const q=E.machineHireQuote(provider,model,7,'PO'),bal=S.money;
  S.money=q.total-1;assert.notEqual(E.machineHireStart(provider,model,7,'PO'),'');assert.equal(S.machines.length,1);S.money=bal;
  const dep=E.depreciationMonth(),ins=E.insMonthly(),{m}=rent(E,S);
  assert.equal(m.hire.until-m.hire.from,7*1440);assert.equal(m.status,'delivery');assert.equal(E.assetValue(m),0);assert.equal(E.depreciationMonth(),dep);assert.equal(E.insMonthly(),ins);
  rent(E,S);assert.equal(E.machineHireStock(provider,model),0);assert.notEqual(E.machineHireStart(provider,model,7,'PO'),'');
  arrive(E,S,m);assert.equal(m.city,'PO');assert.match(E.sell('machine',m.id),/Prenajatý/);
  S.market.rentals.push({id:999,cls:'grader',city:'PO',days:7,rd:400});assert.notEqual(E.rentOut(999,m.id),'');
});
test('predĺženie, zmeškanie termínu, uloženie, odvoz a uvoľnenie kusu bez opätovného účtovania',()=>{
  let {E,S}=fixture();let {m}=rent(E,S,1);arrive(E,S,m);
  const id=m.id,h=m.hire,old=h.until,q=E.machineHireExtendQuote(id,2),before=S.money;
  assert.equal(E.machineHireExtend(id,2),'');near(before-S.money,q.total);assert.equal(h.until,old+2880);
  S.t=h.until;const charged=h.charged;E.step();near(h.charged-charged,h.rate*1.25);assert.equal(E.machineHireUsable(m),false);
  assert.match(E.moveMachine(id,'KE',{method:'external'}),/Prenájom skončil/);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;m=E.MA(id);
  const charge=m.hire.charged;E.step();near(charge,m.hire.charged);
  const ext=E.machineHireExtendQuote(id,1);assert.equal(E.machineHireExtend(id,1),'');assert.equal(m.hire.until,ext.until);assert.ok(E.machineHireUsable(m));
  // reservation prevents pickup until released
  assert.equal(E.saveCalendar({kind:'block',resource:'m:'+id,start:S.t+60,end:S.t+120}),'');
  assert.match(E.machineHireReturn(id),/rezervácie/);assert.equal(E.cancelCalendar(E.calendarPlans()[0].id),'');
  const r=E.machineHireReturnQuote(id),oldmoney=S.money;
  assert.equal(E.machineHireReturn(id),'');near(oldmoney-S.money,r.total);assert.equal(m.status,'returning');assert.equal(E.machineHireStock(provider,model),1);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;S.t=r.eta-1;E.step();assert.equal(E.MA(id),undefined);assert.equal(E.machineHireStock(provider,model),2);assert.equal(S.machineHireHistory.length,1);assert.equal(S.machineHireHistory[0].model,model);
});
test('špecializácie: všetky majú kompatibilitu, predajcu, požičovňu a hodinové zákazky; projekt dodrží poradie a účtuje motohodiny',()=>{
  const {E,D,S}=fixture();
  for(const cls of Object.keys(D.SPECIAL_MACHINES)){
    const models=D.MODELS.filter(m=>m.cls===cls);assert.equal(models.length,2);
    assert.ok(D.SITE_KINDS.some(k=>k.need===cls));assert.equal(D.MACHINE_FIT[cls][0],cls);
    for(const m of models){assert.ok(D.DEALERS.some(d=>E.dealerModels(d.id).includes(m)));assert.ok(E.RENTAL_PROVIDERS.some(r=>r.classes.includes(cls)));}
  }
  const p=E.buildProject('asphaltRenewal','PO');p.status='active';p.price=p.est*1.3;p.client='Test';p.weekend=true;S.projects.push(p);
  assert.ok(!p.earthwork);assert.equal(E.phaseAvailable(p,p.phases[0]),true);assert.equal(E.phaseAvailable(p,p.phases[1]),true);assert.equal(E.phaseAvailable(p,p.phases[2]),false);
  const {m}=rent(E,S,2,'wirtgen-w210','rent-ke','PO');arrive(E,S,m);
  const op=S.staff.find(x=>E.isOp(x)&&!x.busy);const phase=p.phases[0];phase.qty=1;
  assert.equal(E.ownDig(p.id,0,{mid:m.id,opId:op.id,transport:{method:'external'}}),'');
  assert.match(E.machineHireReturn(m.id),/nasadenie/);
  // Complete one hour in a work window; the next machine remains gated by material.
  for(let i=0;i<1800&&phase.done<phase.qty-1e-7;i++)E.step();
  near(phase.done,phase.qty);near(m.mth,1);assert.equal(m.status,'idle');assert.equal(E.phaseAvailable(p,p.phases[2]),false);
  p.phases[1].done=p.phases[1].qty;assert.equal(E.phaseAvailable(p,p.phases[2]),true);
  assert.ok(E.projectEconomy(p).allocated>0);
});
test('prenajatý špeciálny stroj funguje aj v hodinovej stavbe',()=>{
  const {E,S}=fixture(),{m}=rent(E,S,7);arrive(E,S,m);
  const o={id:S.nid++,kind:'Profilovanie a nivelácia podložia',need:'grader',city:'PO',units:1,days:1,hours:8,rate:102,startBy:S.t+1440,exp:S.t+1440,client:'Test',value:816};S.market.sites.push(o);
  const op=S.staff.find(x=>E.isOp(x)&&!x.busy);
  assert.equal(E.acceptSite(o.id,{mid:m.id,opId:op.id,transport:{method:'external'}}),'');
  assert.equal(m.status,'site');assert.equal(E.machineHireReturnQuote(m.id).error!==undefined,true);
});
