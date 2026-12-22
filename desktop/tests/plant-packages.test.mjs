import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},{money:5000000,items:[['cat-320'],['volvo-l120h'],['cat-938'],['man-tgs-41'],['daf-xg480'],['krone-profiliner']],staff:[['operator',['B','STROJ']],['operator',['B','STROJ']],['operator',['B','STROJ']],['driver',['B','C1','C']],['driver',['B','C1','C','CE']]]},'normalna','free');
  S.t=59;return {E,S};
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
function build(E,S,type){assert.equal(E.buyMaterialFacility(type,'PO'),'');const f=S.materials.owned.at(-1);f.readyAt=0;f.weekend=true;f.producing=true;return f;}
for(const type of ['quarry','recycle','asphalt','concrete','precast','soil','warehouse','distribution']){
  test('One-click purchase and save · '+type,()=>{
    const {E,S}=fixture(),f=build(E,S,type),cash=S.money,q=E.plantPackageQuote(f.id,'all');
    assert.ok(q.items.length>0);
    assert.equal(E.buyPlantPackage(f.id,'all',q.token),'');
    close(cash-S.money,q.total);
    const info=E.plantInfo(f.id);
    assert.equal(info.rate,info.base);
    assert.equal(new Set(info.units.map(u=>u.pid)).size,q.items.length);
    for(const u of info.units){
      const a=u.kind==='machine'?E.MA(u.id):E.V(u.id);
      assert.equal(a.plantId,f.id);assert.equal(E.P(u.pid).plantAsset,u.id);
      if(a.trl)assert.equal(E.T(a.trl).on,a.id);
      if(u.kind==='vehicle')assert.ok(E.equipOf(a).eq.includes(u.role));
    }
    assert.ok(E.buyPlantPackage(f.id,'all',q.token));
    close(cash-S.money,q.total);
    E.S=E.migrate(JSON.parse(JSON.stringify(S)));
    assert.equal(E.plantPackageQuote(f.id,'all').items.length,0);
  });
}
test('Insufficient funds, changed quote and existing equipment',()=>{
  const {E,S}=fixture(),f=build(E,S,'quarry'),q=E.plantPackageQuote(f.id);
  const old=S.money,n=S.staff.length,m=S.machines.length;
  S.money=q.total-1;
  assert.ok(E.buyPlantPackage(f.id,'machines',q.token));
  assert.equal(S.staff.length,n);assert.equal(S.machines.length,m);
  S.money=old;
  const a=S.machines[1],u=E.plantOptions(f.id,'load').find(x=>x.id===a.id);
  assert.equal(E.plantAssign(f.id,'load',a.id,u.pid),'');
  assert.ok(E.buyPlantPackage(f.id,'machines',q.token));assert.equal(S.money,old);
  const updated=E.plantPackageQuote(f.id);
  assert.equal(updated.items.length,q.items.length-1);
  assert.equal(E.buyPlantPackage(f.id,'machines',updated.token),'');
  assert.equal(E.plantPackageQuote(f.id).items.length,0);
  assert.equal(E.quarryUpgrade(f.id),'');
  assert.ok(E.plantPackageQuote(f.id).items.length>0);
});
test('Separate mixer, tipper and water tank fleet groups',()=>{
  const {E,S}=fixture(),f=build(E,S,'concrete'),q=E.plantPackageQuote(f.id,'transport');
  assert.equal(E.buyPlantPackage(f.id,'transport',q.token),'');
  for(const [model,group] of [['man-tgs-41','Sklápače'],['man-tgs-mixer','Domiešavače'],['mb-arocs-mixer','Domiešavače'],['tatra-water-tank','Cisterny na vodu']])
    assert.equal(E.fleetVehicleType({model,cat:'tipper'}),group);
  assert.ok(E.plantPackageQuote(f.id,'machines').items.length);
});
