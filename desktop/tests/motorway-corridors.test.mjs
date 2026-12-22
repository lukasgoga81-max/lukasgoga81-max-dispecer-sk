import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const root=new URL('../app/game/js/',import.meta.url);
function fixture(items=[['jcb-3cx'],['cat-320'],['man-tgs-41']],hq='PO'){
  let seed=81234;const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL(f,root),'utf8'),c);
  const E=c.window.ENGINE,D=c.window.DATA;
  const S=E.newState({id:'sme-test'},{name:'Test',hq,ico:'12345678'},{money:2000000,items,staff:[['operator',['B','STROJ']],['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','free');
  S.rep=100;return {E,D,S};
}

function win(E,S,p){
  const price=Math.round(p.budget*.9/100)*100;
  const money=S.money;
  assert.equal(E.bid(p.id,price,{scenario:'mixed'}),'');
  assert.ok(E.bid(p.id,price));
  assert.equal(S.money,money-p.deposit);
  p.rivals=[];p.bidUntil=S.t+1;E.step();
  assert.equal(p.status,'active');
  assert.equal(p.billed,price*.1);
  assert.equal(p.deadline-p.accepted,1095*1440);
}
test('Jedna súťaž a rozpočet za všetkých deväť etáp oboch trás',()=>{
  const {E,S}=fixture(),offers=E.motorwayOffers();
  assert.equal(offers.length,8);
  for(const p of offers.slice(0,2)){
    assert.equal(p.corridor.stages.length,9);
    assert.equal(p.city,'KE');assert.equal(p.corridor.stages.at(-1).to,'BA');
    const q=E.projectComparison(p);
    assert.equal(q.sub,p.est);assert.ok(q.mixed<q.sub);
    assert.ok(p.budget*.85-q.sub>5000000);
    for(const x of p.corridor.stages){
      const asphalt=(x.phases||p.phases).find(ph=>ph.mat==='asphalt');
      assert.ok(asphalt.qty*asphalt.w<=400);
    }
  }
  win(E,S,offers[0]);
  assert.equal(E.motorwayOffers().length,7);
  assert.equal(E.projectSubDue(offers[0]),0);
  assert.ok(E.projectEconomy(offers[0]).remaining>5000000);
});
for(const key of ['north','south','sk-d4','cz-d1','cz-d5','at-a1','pl-a4','hu-m1'])test('Postup, mapa a vyúčtovanie celej trasy '+key,()=>{
  const {E,S}=fixture();
  let p=E.motorwayOffers().find(x=>x.corridor.key===key);
  win(E,S,p);
  const deadline=p.deadline;
  S.t=65;
  let committed=0;
  const count=p.corridor.stages.length;
  assert.equal(count,key==='cz-d1'?2:key.includes('-')?1:9);
  for(let i=0;i<count;i++){
    assert.equal(p.roadPlan.newEdge[6],key.includes('-')?key.slice(0,2).toUpperCase():'SK');
    const c=p.corridor,x=c.stages[i];
    assert.equal(p.city,x.city);assert.equal(c.index,i);
    assert.equal(p.deadline,deadline);
    // Urýchlené odovzdanie pripraveného podložia, posledná minúta zmluvnej čaty.
    for(const ph of p.phases.slice(0,-1))ph.done=ph.qty;
    const ph=p.phases.at(-1),q=E.subOffers(p.id,ph.i).find(x=>!x.error);
    assert.ok(q);assert.equal(E.subcontract(p.id,ph.i,q.id,q.price),'');
    committed+=q.price;ph.subContract.ready=0;ph.subContract.workLeft=1;
    E.step();
    assert.equal(E.infrastructureList().filter(r=>r.corridor===key).length,i+1);
    assert.ok(Math.abs(E.publicProjectFinance(p).progress-(i+1)/count)<1e-7);
    if(i<count-1){
      assert.equal(p.status,'active');assert.equal(E.projectSubDue(p),committed);
      assert.equal(p.subPaid||0,0);assert.equal(E.publicProjectFinance(p).available,0);
    }
    if(i===3||i===count-1){
      E.S=E.migrate(JSON.parse(JSON.stringify(E.S)));p=E.S.projects.find(x=>x.id===p.id);
      assert.equal(E.infrastructureList().filter(r=>r.corridor===key).length,i+1);
    }
  }
  assert.equal(p.status,'done');assert.equal(p.billed,p.price);
  assert.equal(p.subPaid,committed);assert.equal(E.projectSubDue(p),0);
  assert.equal(E.publicProjectFinance(p).invoices.length,count);
  assert.ok(!E.motorwayOffers().some(x=>x.corridor.key===key));
});

test('Vlastný sklápač a partner na zvyšok rovnakého dovozu, zrušenie projektu',()=>{
  const {E,S}=fixture(undefined,'KE'),p=E.motorwayOffers()[0];
  win(E,S,p);
  const v=S.vehicles[0],ph=p.phases.find(x=>x.mat==='gravel');
  assert.equal(E.materialRun(p.id,ph.i,v.id,v.drv),'');
  assert.equal(ph.transit,1);
  const q=E.subOffers(p.id,ph.i).find(x=>!x.error);assert.ok(q);
  assert.equal(E.subcontract(p.id,ph.i,q.id,q.price),'');
  assert.equal(ph.subQty,ph.qty-1);
  assert.equal(E.projectSubDue(p),q.price);
  assert.equal(E.cancelProject(p.id),'');
  assert.equal(E.projectSubDue(p),0);
  assert.equal(E.infrastructureList().length,0);
});
test('Neúspešná súťaž vráti zábezpeku len raz a nevytvorí stavbu',()=>{
  const {E,S}=fixture(),p=E.motorwayOffers()[0];
  assert.equal(E.bid(p.id,p.budget),'');
  p.rivals=[{cid:null,name:'Test',price:p.budget*.85,score:{total:100}}];
  p.bidUntil=1;E.step();E.step();
  assert.equal(S.projects.length,0);
  assert.equal(S.tenderResults.filter(x=>x.no===p.no).length,1);
  assert.equal(S.tenderResults[0].refund,p.deposit);
  assert.equal(E.motorwayOffers().length,7);
});

test('Počasie EÚ sa doplní aj v starých kariérach a zachová slovenské kraje',()=>{
  const {E,S}=fixture();
  assert.equal(E.EU_WEATHER.length,26);
  S.weather={PO:'sneh',CZ:'polado'};
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));
  assert.equal(E.S.weather.PO,'sneh');
  assert.equal(E.roadFactor('CZ').spd,.65);
  for(const k of [...E.KRAJE,...E.EU_WEATHER])assert.ok(E.WEATHER[E.S.weather[k]]);
});
