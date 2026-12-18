import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const root=new URL('../app/game/js/',import.meta.url);
function fixture(items=[['jcb-3cx'],['man-tgs-41'],['man-tgs-mixer']],hq='PO'){
  let seed=81234;const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL(f,root),'utf8'),c);
  const E=c.window.ENGINE,D=c.window.DATA;
  const S=E.newState({id:'sme-test'},{name:'Test',hq,ico:'12345678'},{money:600000,items,staff:[['operator',['B','STROJ']],['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','career');
  return {E,D,S};
}
const run=(E,fn,limit=8000)=>{for(let i=0;i<limit&&!fn();i++)E.step();assert.ok(fn(),'simulation did not finish');};
const offer=(E,key)=>{const a=E.smallOffers().find(o=>o.small.key===key);if(!a)return;const o=E.S.market[{site:'sites',project:'projects',supply:'orders',rent:'rentals'}[a.marketKind]].find(o=>o.id===a.id);Object.defineProperty(o,'marketKind',{value:a.marketKind,configurable:true});return o;};
function win(E,o){const q=E.smallQuote(o.marketKind,o.id);assert.equal(q.error,undefined);assert.equal(E.smallBid(o.marketKind,o.id,q.minimum),'');assert.equal(o.small.won,true);}
test('0.83 – 27 krajín a samostatná história pobočky, trasy neprekračujú 120 km',()=>{
  let {E,D,S}=fixture([['renault-trafic','furgon']]);
  const cities=Object.values(E.CITY).filter(c=>!c.base),countries=Object.keys(D.COUNTRIES);
  S.company.branches=countries.filter(c=>c!=='SK').map(cc=>({city:cities.find(c=>E.countryOf(c.id)===cc).id,type:'centrum',rent:0}));
  assert.equal(new Set(E.localBases().map(E.countryOf)).size,27);
  for(const city of E.localBases()){
    const client=E.localContacts(city).find(c=>c.equip==='express');
    assert.equal(E.localRequest(client.key),'',city);
    const o=E.localContacts(city).find(c=>c.equip==='express').offer;
    assert.ok(o.km<=120);assert.equal(E.countryOf(o.from),E.countryOf(city));assert.equal(E.countryOf(o.to),E.countryOf(city));
  }
  assert.equal(E.localContacts().length,6);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  assert.equal(E.localContacts().find(c=>c.equip==='express').offer.localKey,'express');
  assert.equal(E.localBases().length,27);
});
test('0.83 – hodinová subdodávka od úrovne 1, súťaž, rezervácia a skutočný výnos',()=>{
  const {E,S}=fixture();assert.equal(S.career.level,1);
  assert.equal(E.smallRequest('dig'),'');assert.notEqual(E.smallRequest('dig'),'');const o=offer(E,'dig'),m=S.machines[0],op=S.staff.find(p=>p.role==='operator');
  const plan={mid:m.id,opId:op.id,transport:{method:'none'}};
  assert.match(E.acceptSite(o.id,plan),/vyhrajte/);
  const balance=S.money;
  win(E,o);assert.equal(S.money,balance);assert.notEqual(E.smallBid('site',o.id,300),'');
  assert.equal(E.acceptSite(o.id,plan),'');
  assert.equal(m.siteId,o.id);assert.equal(op.busy,'site:'+o.id);
  run(E,()=>S.sites.find(s=>s.id===o.id)?.status==='done',5000);
  assert.ok(o.earned>0);assert.equal(m.siteId,null);assert.equal(m.status,'idle');
  assert.ok(S.ledger.some(x=>x.cat==='trzby-stavby'));
});
test('0.83 – súkromný mikroprojekt používa reálne fázy a jednu zálohu',()=>{
  const {E,S}=fixture();assert.equal(E.smallRequest('foundation'),'');
  const p=offer(E,'foundation');assert.ok(p.earthwork&&p.phases.every(ph=>ph.unit==='m3'));
  assert.notEqual(E.acceptProject(p.id),'');win(E,p);const before=S.money;
  assert.equal(E.acceptProject(p.id),'');assert.ok(S.projects.some(x=>x.id===p.id));assert.equal(p.phases[0].done,0);
  assert.ok(Math.abs(S.money-before-Math.round(p.price*.3))<1e-6);
  assert.notEqual(E.acceptProject(p.id),'');
  assert.equal(E.ownDig(p.id,0,{mid:S.machines[0].id,opId:S.machines[0].op,transport:{method:'none'}}),'');
});
test('0.83 – nákup a predaj kameniva s jednou rezerváciou a jednou faktúrou',()=>{
  let {E,S}=fixture();assert.equal(E.smallRequest('gravel'),'');const o=offer(E,'gravel');
  const v=S.vehicles.find(v=>E.isTipper(v)),d=S.staff.find(p=>p.id===v.drv),q=E.smallQuote('supply',o.id);
  assert.ok(q.material>0);assert.equal(q.available,true);assert.notEqual(E.acceptOrder(o.id,v.id,d.id),'');
  win(E,o);assert.equal(E.acceptOrder(o.id,v.id,d.id),'');
  assert.notEqual(E.acceptOrder(o.id,v.id,d.id),'');
  const initial=S.ledger.filter(x=>x.cat==='materialy').length;
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  run(E,()=>!S.jobs.some(j=>j.order?.id===o.id),4000);
  assert.equal(S.ledger.filter(x=>x.cat==='materialy').length,initial+1);
  assert.equal(S.recv.filter(x=>x.client===o.client).length,1);
  assert.equal(S.recv.find(x=>x.client===o.client).amt,o.pay);
});
test('0.83 – čerstvý betón: skutočná dávka, sklad, práca domiešavača a faktúra',()=>{
  let {E,S}=fixture();assert.equal(E.smallRequest('concrete'),'');const o=offer(E,'concrete');
  const v=S.vehicles.find(v=>E.equipOf(v).eq.includes('mixer')),d=S.staff.find(p=>p.id===v.drv);
  assert.ok(o.concreteBatch.volume>0);win(E,o);assert.equal(E.acceptOrder(o.id,v.id,d.id),'');
  run(E,()=>!S.jobs.some(j=>j.order?.id===o.id),5000);
  assert.ok(o.materialLoaded);assert.ok(S.recv.some(x=>x.client===o.client));
});
test('0.83 – prenájom bez strojníka, predĺženie, kalendár, denné tržby a návrat',()=>{
  let {E,S}=fixture();assert.equal(E.smallRequest('rent','PO','backhoe'),'');const o=offer(E,'rent'),m=S.machines[0];
  assert.notEqual(E.rentOut(o.id,m.id),'');win(E,o);assert.equal(E.rentOut(o.id,m.id),'');
  assert.equal(m.status,'rented');assert.notEqual(E.rentOut(o.id,m.id),'');assert.equal(E.smallRentExtend(m.id,1),'');assert.equal(m.rent.days,3);
  const prev=S.ledger.filter(x=>x.cat==='trzby-prenajom').length;
  // Advance clock to each full rent day without creating artificial duplicate payouts.
  for(let i=1;i<=3;i++){S.t=m.rent.from+i*1440-1;E.step();}
  assert.equal(m.status,'idle');assert.equal(m.rent,null);assert.equal(S.ledger.filter(x=>x.cat==='trzby-prenajom').length,prev+3);
  E.step();assert.equal(S.ledger.filter(x=>x.cat==='trzby-prenajom').length,prev+3);
});
test('0.83 – vysoká cena prehrá, bez účtovania alebo rezervácie, opakovaný dopyt blokovaný',()=>{
  const {E,S}=fixture();assert.equal(E.smallRequest('haul'),'');const o=offer(E,'haul'),q=E.smallQuote('site',o.id);
  o.small.competitors=[{name:'Regional competitor',rep:98,available:true,days:0,price:q.minimum}];
  const before=S.money;assert.equal(E.smallBid('site',o.id,q.maximum),'');assert.equal(E.smallState().results[0].won,false);
  assert.equal(S.money,before);assert.equal(offer(E,'haul'),undefined);assert.notEqual(E.smallRequest('haul'),'');
  assert.equal(S.sites.length,0);
});
test('0.83 – UI dostupné z prehľadu, pobočky, mikrodopyty, kalkulácia a prenájom',()=>{
  const ui=readFileSync(new URL('ui.js',root),'utf8');
  for(const match of [/data-v="male">Malé zákazky/,/function smallBusinessPanel/,/regional-city/,/small-bid-price/,/small-rent-mid/,/small-extend/])assert.match(ui,match);
});
test('0.83 – prenájom so strojníkom fakturuje skutočne odpracovanú zmenu a uvoľní oboch',()=>{
  const {E,S}=fixture();assert.equal(E.smallRequest('operator','PO','backhoe'),'');
  const o=offer(E,'operator'),m=S.machines[0],op=S.staff.find(p=>p.role==='operator'),q=E.smallQuote('site',o.id);
  assert.equal(q.billing,'deň');assert.equal(q.units,2);
  win(E,o);assert.equal(E.acceptSite(o.id,{mid:m.id,opId:op.id,transport:{method:'none'}}),'');
  assert.equal(E.smallSiteExtend(o.id,1),'');assert.equal(o.days,3);
  run(E,()=>S.sites.find(s=>s.id===o.id)?.status==='done',9000);
  assert.ok(o.earned>0);assert.equal(op.busy,null);assert.equal(m.status,'idle');
});
test('0.83 – vykládka betónu po limite čerstvosti nevytvorí tržbu',()=>{
  const {E,S}=fixture();assert.equal(E.smallRequest('concrete'),'');const o=offer(E,'concrete');
  const v=S.vehicles.find(v=>E.equipOf(v).eq.includes('mixer')),d=S.staff.find(p=>p.id===v.drv);
  win(E,o);assert.equal(E.acceptOrder(o.id,v.id,d.id),'');
  run(E,()=>!!o.materialLoaded,3000);o.concreteBatch.loadedAt=S.t-200;
  run(E,()=>!S.jobs.some(j=>j.order?.id===o.id),3000);
  assert.equal(S.recv.filter(x=>x.client===o.client).length,0);
  assert.ok(S.ledger.some(x=>x.cat==='materialy'));
});

test('0.83 – samostatný vývoz za tonu alebo jazdu, náklad je zákazníka, riadne faktúry',()=>{
  const {E,S}=fixture();const v=S.vehicles.find(v=>E.isTipper(v)),d=S.staff.find(p=>p.id===v.drv);
  for(const [key,billing] of [['haulTon','tona'],['haulTrip','jazda']]){
    assert.equal(E.smallRequest(key),'');const o=offer(E,key),q=E.smallQuote('supply',o.id);
    assert.equal(q.billing,billing);assert.equal(q.material,0);assert.equal(o.smallHaul,true);
    win(E,o);assert.equal(E.acceptOrder(o.id,v.id,d.id),'');
    run(E,()=>!S.jobs.some(j=>j.order?.id===o.id),2000);
    assert.ok(S.recv.some(x=>x.client===o.client&&x.amt===o.pay));
  }
  assert.equal(S.recv.filter(x=>x.client.startsWith('Stavebný partner')).length,2);
  assert.equal(S.ledger.filter(x=>x.cat==='materialy').length,0);
});
