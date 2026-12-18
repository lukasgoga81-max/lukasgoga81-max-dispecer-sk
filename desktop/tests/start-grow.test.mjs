import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const root=new URL('../app/game/js/',import.meta.url);
function fixture(pack='kurier'){
  const math=Object.create(Math);let seed=123456;math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL(f,root),'utf8'),c);
  const E=c.window.ENGINE,D=c.window.DATA;
  const S=E.newState({id:'local-test'},{name:'Test',hq:'PO',ico:'12345678'},D.START_PACKS.find(x=>x.id===pack),'normalna','career');
  return {E,D,S};
}
test('0.82: miestny dopyt na úrovni 1, riadny dispečing, jedna faktúra, dôvera a týždňový kontrakt',()=>{
  let {E,S}=fixture();assert.equal(S.career.level,1);
  const balance=S.money;
  assert.equal(E.localContacts().length,6);
  assert.equal(E.localRequest('express'),'');
  assert.equal(S.money,balance);
  assert.notEqual(E.localRequest('express'),'');
  const deliver=()=>{
    const o=E.localContacts().find(c=>c.key==='express').offer;
    assert.ok(o&&o.km<=120&&o.terms===14&&o.payer==='A');
    const best=E.bestAssign(o);assert.ok(best);assert.equal(E.acceptOrder(o.id,best.vid,best.did),'');
    assert.notEqual(E.acceptOrder(o.id,best.vid,best.did),'');
    let elapsed=0;while(S.jobs.length&&elapsed++<1000)E.step();
    assert.equal(S.jobs.length,0);
  };
  deliver();assert.equal(S.recv.length,1);assert.equal(E.localContacts()[0].trust,58);
  S.t=E.localContacts()[0].next;
  assert.equal(E.localRequest('express'),'');deliver();
  const client=E.localContacts()[0];assert.equal(client.done,2);assert.equal(client.trust,66);assert.equal(S.recv.length,2);
  const q=E.localContractQuote('express');assert.equal(q.error,undefined);
  assert.notEqual(E.localSign('express',q.pay+1),'');assert.equal(E.localSign('express',q.pay),'');
  assert.equal(S.contracts.filter(c=>c.localDirect).length,1);assert.equal(S.career.level,1);
  assert.notEqual(E.localSign('express',q.pay),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  assert.equal(E.localContacts()[0].done,2);assert.equal(E.localContacts()[0].agreement.pay,q.pay);
  assert.equal(E.startupState().messages.length,5);
});
test('0.82: plán hotovosti neúčtuje a rozlišuje otvorené faktúry od uzavretých',()=>{
  const {E,S}=fixture();
  const bal=S.money,len=S.ledger.length;
  S.recv.push({id:9001,amt:700,due:S.t+1440,status:'open'},{id:9002,amt:500,due:S.t+1440,status:'paid'},{id:9003,amt:600,due:S.t+60*1440,status:'open'});
  const q=E.startupForecast(7);
  assert.equal(q.receivable,700);assert.ok(q.payroll>0);
  assert.ok(Math.abs((q.expected-q.conservative)-700)<.011);
  assert.equal(S.money,bal);assert.equal(S.ledger.length,len);
  assert.ok(E.startupForecast(30).fixed>=q.fixed);
});
test('0.82: prenájom – cena, jedno účtovanie, vlastníctvo, expirácia a návrat',()=>{
  let {E,S}=fixture('prazdna');const u=S.market.used.find(x=>E.usedCategory(x)==='car'),q=E.roadHireQuote(u.id,7),before=S.money;
  assert.equal(q.error,undefined);assert.notEqual(E.roadHire(u.id,7,q.fee+1),'');assert.equal(S.money,before);
  assert.equal(E.roadHire(u.id,7,q.fee),'');assert.equal(S.money,before-q.fee);
  assert.notEqual(E.roadHire(u.id,7,q.fee),'');
  let a=E.roadHireList()[0];assert.equal(E.assetValue(a),0);assert.notEqual(E.sell('vehicle',a.id),'');
  assert.match(E.roadHireReturn(a.id),/sídle/);
  const delivery=S.deliveries.find(d=>d.aid===a.id);S.t=delivery.eta-1;E.step();assert.equal(a.city,S.company.hq);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;a=E.roadHireList()[0];assert.equal(a.roadRental.daily,q.daily);
  S.t=a.roadRental.until+1;assert.match(E.vehicleIssue(a),/Nájom vypršal/);
  const cost=S.money;assert.equal(E.roadHireReturn(a.id),'');assert.equal(S.money,cost-q.daily);assert.equal(E.roadHireList().length,0);
  assert.notEqual(E.roadHireReturn(a.id),'');assert.equal(S.money,cost-q.daily);
});
test('0.82: odkúpenie prenajatej techniky alebo leasing jazdeného vozidla',()=>{
  const {E,S}=fixture('prazdna');
  let u=S.market.used.find(x=>E.usedCategory(x)==='car'),q=E.roadHireQuote(u.id,14);
  assert.equal(E.roadHire(u.id,14,q.fee),'');const a=E.roadHireList()[0];
  S.t=S.deliveries.find(d=>d.aid===a.id).eta-1;E.step();
  const b=E.roadHireBuyoutQuote(a.id);assert.equal(b.error,'');assert.ok(b.price<q.buyPrice);
  const money=S.money;assert.equal(E.roadHireBuyout(a.id,b.price),'');assert.equal(S.money,money-b.price);assert.equal(E.roadHireList().length,0);assert.ok(E.assetValue(a)>0);
  u=S.market.used.find(x=>E.usedCategory(x)==='van');const before=S.money;
  assert.equal(E.buyUsed(u.id,'lease',u.price),'');assert.equal(S.money,before-Math.round(u.price*.2));assert.equal(S.leases.at(-1).left,48);
});
test('0.82: prístup z prehľadu a bazáru, mobilné ovládanie a finančný prehľad',()=>{
  const ui=readFileSync(new URL('ui.js',root),'utf8');
  assert.match(ui,/data-v="lokalne">Otvoriť zákazníkov/);
  assert.match(ui,/function startupLocalPanel/);
  assert.match(ui,/data-a="m-road-rent"/);
  assert.match(ui,/data-a="m-used-lease"/);
  assert.match(ui,/\$\{startupFinanceCard\(\)\}/);
});
