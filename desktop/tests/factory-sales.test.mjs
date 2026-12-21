import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=81245;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'network'},{name:'Industrial test',hq:'PO',ico:'12345678'},{money:3000000,items:[['scania-r450'],['schwarzmueller-kipper']],staff:[['driver',['B','C1','C','CE']],['driver',['B','C1','C','CE']]]},'normalna','career');
  S.market.orders=[];S.market.sites=[];S.events=[];S.settings.evPopup=false;
  assert.equal(E.buyMaterialFacility('warehouse','PO'),'');
  const wh=S.materials.owned.at(-1);wh.readyAt=0;
  const quarry=city=>{assert.equal(E.buyMaterialFacility('quarry',city,'stone32'),'');const f=S.materials.owned.at(-1);f.producing=false;S.materials.sites[f.id].stock.stone32=200;return f;};
  return {E,S,wh,quarry,stock:(f,k='stone32')=>E.S.materials.sites[f.id].stock[k]||0};
}
test('Factory sales: full quarry, domestic delivery and demand reservation',()=>{
  const {E,S,quarry}=fixture(),f=quarry('PO');
  S.staff.push({id:90001,role:'office',job:'dispecer'});
  E.setAuto({on:true,minProfit:0,factorySales:true,factoryMarkets:['SK']});
  const cycle=()=>{for(let i=0;i<30;i++)E.step()};
  S.materials.sites[f.id].stock.stone32=16000;
  cycle();
  assert.equal(S.jobs.length,1,S.auto.factoryStatus);
  const o=S.jobs[0].order;
  assert.equal(o.materialSiteId,f.id);
  assert.equal(o.w,26);
  assert.ok(o.industry.revenue>0);
  assert.equal(o.intl,undefined);
  assert.equal(E.plantDemandHistory()[0].sent,26);
});
for(const [cc,license,threshold,expected] of [
  ['SK',false,100,false],['CZ',false,90,false],['CZ',true,90,true],
  ['HU',true,90,true],['PL',true,90,true],['AT',true,90,true]
])test('Factory sales '+cc+' license='+license+' threshold='+threshold,()=>{
  const {E,S,quarry}=fixture(),f=quarry('PO');
  S.staff.push({id:90001,role:'office',job:'dispecer'});
  S.company.euLicense=license;
  S.materials.sites[f.id].stock.stone32=14400;
  E.setAuto({on:true,intl:true,minProfit:0,factorySales:true,factoryMarkets:[cc],factoryThreshold:threshold});
  for(let i=0;i<30;i++)E.step();
  const sale=S.jobs.find(j=>j.order?.industry?.demandId);
  assert.equal(!!sale,expected,S.auto.factoryStatus);
  if(expected)assert.equal(sale.order.cc.at(-1),cc);
});
