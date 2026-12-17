import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  const math=Object.create(Math);let seed=96321;
  math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8'),c);
  const {DATA:D,ENGINE:E}=c.window;
  const S=E.newState({id:'dealership'},{name:'Test',hq:'PO',ico:'12345678'},D.START_PACKS.find(p=>p.id==='naklad'),'normalna','free');
  S.money=1000000;return {E,S,D};
}
test('brand dealerships sell only supported new catalogue models; all buses have one showroom',()=>{
  const {E,D,S}=fixture();
  for(const [id,brand] of Object.entries({'brand-scania':'Scania','brand-volvo':'Volvo','brand-man':'MAN','brand-iveco':'Iveco','brand-daf':'DAF','brand-tatra':'Tatra'})){
    const models=E.dealerModels(id);assert.ok(models.length>=3,brand);assert.ok(models.every(m=>m.brand===brand&&!m.used));
  }
  assert.equal(new Set(D.MODELS.map(x=>x.id)).size,D.MODELS.length);
  for(const model of Object.keys(D.BUS_MODELS)){
    const dealers=D.BUS_DEALERS.filter(d=>E.busDealerModels(d.id).includes(model));
    assert.equal(dealers.length,1,model);
    assert.ok(E.busDealerQuote(dealers[0].id,model).price>0);
  }
  assert.ok(E.busDealerQuote('bus-sor','volvo-9700').error);
  assert.equal(E.busLicense(),'');const before=S.money;
  assert.notEqual(E.busBuy('sor-lh12','PO',false,'bus-man'),'');
  assert.equal(S.money,before);
  assert.equal(E.busBuy('sor-lh12','PO',false,'bus-sor'),'');
  assert.equal(S.money,before-D.BUS_MODELS['sor-lh12'].price);
  assert.equal(S.passenger.fleet.at(-1).dealer,'bus-sor');
});
test('used marketplace quotas, migration preserves listings and does not refill sold offers on load',()=>{
  const {E,S}=fixture();const quotas={car:12,van:10,c75:6,c12:6,tractor:12,tipper:8,trailer:12,drawbar:6,machine:10,bus:14};
  assert.equal(S.market.used.length,96);
  assert.equal(new Set(S.market.used.map(u=>u.id)).size,96);
  for(const [cat,n] of Object.entries(quotas))assert.equal(S.market.used.filter(u=>E.usedCategory(u)===cat).length,n);
  const old=JSON.parse(JSON.stringify(S));old.market.used=old.market.used.filter(u=>u.kind!=='bus').slice(0,9);delete old.market.usedVersion;
  const snapshot=JSON.stringify(old.market.used),balance=old.money;
  E.S=E.migrate(old);assert.equal(E.S.money,balance);
  assert.equal(JSON.stringify(E.S.market.used.slice(0,9)),snapshot);assert.equal(E.S.market.used.length,96);
  const offer=E.S.market.used.find(u=>E.usedCategory(u)==='car');
  assert.equal(E.buyUsed(offer.id),'');assert.equal(E.buyUsed(offer.id),'Ponuka už nie je dostupná.');
  E.S=E.migrate(JSON.parse(JSON.stringify(E.S)));assert.equal(E.S.market.used.length,95);
});
test('used bus purchase validates license, location, balance and consumes one listing with actual service and odometer',()=>{
  const {E,S,D}=fixture(),u=S.market.used.find(u=>u.kind==='bus');
  assert.notEqual(E.buyUsedBus(u.id,'PO'),'');assert.notEqual(E.buyUsed(u.id),'');
  assert.equal(E.busLicense(),'');const before=S.money;
  assert.notEqual(E.buyUsedBus(u.id,'KE'),'');assert.equal(S.money,before);
  S.money=0;assert.notEqual(E.buyUsedBus(u.id,'PO'),'');S.money=before;
  assert.equal(E.buyUsedBus(u.id,'PO'),'');assert.equal(S.money,before-u.price);
  const b=S.passenger.fleet.at(-1);
  assert.equal(b.km,u.odo);assert.equal(b.kmStart,u.odo);assert.equal(b.city,'PO');assert.equal(b.year,u.year);
  assert.equal(b.serviceKm,Math.round(D.BUS_MODELS[u.model].serviceKm*u.wear/100));assert.equal(E.busValue(b),u.price);
  assert.notEqual(E.buyUsedBus(u.id,'PO'),'');assert.equal(S.money,before-u.price);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.S.passenger.fleet.at(-1).km,u.odo);
  assert.equal(E.S.market.used.some(x=>x.id===u.id),false);
});
