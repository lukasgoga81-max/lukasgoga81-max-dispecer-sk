import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=71931;const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f+'.js',import.meta.url),'utf8'),c);
  const {ENGINE:E,DATA:D}=c.window,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},D.START_PACKS[1],'normalna','free');
  S.money=2000000;S.events=[];return {E,D,S};
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<.00001,a+' != '+b);
function buy(E,S,model,dealer){
  assert.equal(E.buy(model,null,'lease',dealer),'');
  return S.leases.at(-1);
}
test('dve rovnaké vozidlá: vyčíslenie na cent, úhrada len jednej zmluvy a história po uložení',()=>{
  let {E,S}=fixture();const a=buy(E,S,'man-tgs-41','d-truck-po'),b=buy(E,S,'man-tgs-41','d-truck-po');
  a.left=23;b.left=30;const v=E.V(a.aid),w=E.V(b.aid),before=JSON.stringify(v),other=JSON.stringify(b);assert.notEqual(v.plate,w.plate);
  const q=E.leasePayoffQuote(a.id),money=S.money,debt=E.debt(),n=S.ledger.length;
  assert.equal(q.ref,v.plate);assert.equal(q.left,23);close(q.amount,Math.round(a.monthly*23*100)/100);assert.equal(q.monthly,a.monthly);assert.ok(q.affordable);
  assert.equal(S.money,money);assert.equal(S.ledger.length,n);
  assert.equal(E.settleLease(a.id,q.amount),'');
  close(money-S.money,q.amount);close(debt-E.debt(),q.amount);assert.equal(a.left,0);assert.equal(a.payoff.amount,q.amount);assert.equal(a.payoff.ref,v.plate);
  assert.equal(JSON.stringify(v),before);assert.equal(JSON.stringify(b),other);
  assert.equal(S.ledger.length,n+1);assert.equal(S.ledger[0].cat,'leasing');close(S.ledger[0].amt,-q.amount);assert.ok(S.ledger[0].txt.includes(v.plate));
  const savedMoney=S.money;assert.notEqual(E.settleLease(a.id),'');assert.equal(S.money,savedMoney);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  assert.equal(S.leases.find(l=>l.id===a.id).payoff.amount,q.amount);assert.ok(E.leasePayoffQuote(a.id).error);
  assert.equal(E.leasePayoffQuote(b.id).left,30);
});
test('nedostatok hotovosti, zmenená splátka alebo neplatné ID nemenia účtovníctvo ani zmluvy',()=>{
  const {E,S}=fixture(),l=buy(E,S,'man-tgs-41','d-truck-po'),q=E.leasePayoffQuote(l.id);
  S.money=q.amount-.01;const before=JSON.stringify(S);
  assert.equal(E.leasePayoffQuote(l.id).affordable,false);assert.notEqual(E.settleLease(l.id,q.amount),'');assert.notEqual(E.settleLease(-1),'');assert.equal(JSON.stringify(S),before);
  S.money=q.amount;l.left--;const changed=JSON.stringify(S);assert.match(E.settleLease(l.id,q.amount),/zmenil/);assert.equal(JSON.stringify(S),changed);
  const current=E.leasePayoffQuote(l.id);S.money=current.amount;assert.equal(E.settleLease(l.id,current.amount),'');close(S.money,0);
});
test('mesačný cyklus preskočí splatený leasing, aktívny naďalej účtuje presne jednu splátku',()=>{
  let {E,S}=fixture();const a=buy(E,S,'man-tgs-41','d-truck-po'),b=buy(E,S,'krone-profiliner','d-trailer-tt');
  assert.equal(E.settleLease(a.id,E.leasePayoffQuote(a.id).amount),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  const n=S.ledger.filter(l=>l.cat==='leasing').length;
  S.t=(Date.UTC(2027,1,1)-E.date(0).getTime())/60000-1;
  E.step();
  const ledger=S.ledger.filter(l=>l.cat==='leasing');assert.equal(ledger.length,n+1);close(ledger[0].amt,-b.monthly);assert.match(ledger[0].txt,/Leasingová splátka/);
  assert.equal(S.leases.find(l=>l.id===a.id).left,0);assert.equal(S.leases.find(l=>l.id===b.id).left,47);
});
test('stroj a náves: identifikácia, uvoľnenie predaja bez zmeny stavu techniky',()=>{
  const {E,S}=fixture();const a=buy(E,S,'jcb-3cx','d-mach-he'),b=buy(E,S,'krone-profiliner','d-trailer-tt');
  for(const [l,asset,kind] of [[a,E.MA(a.aid),'machine'],[b,E.T(b.aid),'trailer']]){
    asset.status='idle';asset.city=S.company.hq;S.deliveries=S.deliveries.filter(d=>d.aid!==asset.id);
    assert.match(E.sell(kind,asset.id),/leasing/);const q=E.leasePayoffQuote(l.id);assert.equal(q.ref,asset.serial||asset.plate);
    assert.equal(E.settleLease(l.id,q.amount),'');assert.equal(E.sell(kind,asset.id),'');
  }
});
test('predčasný leasing na rámcovej zmluve zachová priradenie techniky aj vodiča',()=>{
  const {E,S}=fixture(),c=S.market.contracts.find(c=>c.hub==='vw'&&c.type==='plant'&&c.shift==='one'),q=E.logisticsLeaseOptions(c)[0];
  assert.equal(E.acceptContract(c.id,[{lease:q.key,drivers:['hire']}]),'');
  const v=E.V(c.slots[0].vid),l=S.leases.find(l=>l.aid===v.id);
  const contract=JSON.stringify(c),vehicle=JSON.stringify(v);
  assert.equal(E.settleLease(l.id,E.leasePayoffQuote(l.id).amount),'');
  assert.equal(JSON.stringify(c),contract);assert.equal(JSON.stringify(v),vehicle);assert.ok(E.logisticsVehicle(v));assert.equal(l.left,0);
});
