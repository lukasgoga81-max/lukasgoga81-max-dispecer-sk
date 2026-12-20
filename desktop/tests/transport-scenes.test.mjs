import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},{money:10000000,items:[['scania-s500'],['eis-jetfuel'],['daf-xb','plachta']],staff:[['driver',['B','C1','C','CE','ADR']],['driver',['B','C1','C','CE','ADR']]]},'normalna','free');
  S.market.orders=[];S.market.sites=[];S.events=[];
  return {E,S,v:S.vehicles[0],w:S.vehicles[1]};
}
const steps=(E,n)=>{for(let i=0;i<n;i++)E.step();};


function buy(E,city='BA',model='bulk'){
 assert.equal(E.shipBuy(model,city),'');
 const x=E.shipState().fleet.at(-1);
 assert.equal(E.shipManage(x.id,'hire'),'');return x;
}
function advance(E,t){E.S.t=t-1;E.step();}
const js=new URL('../app/game/js/',import.meta.url);
const canvas=()=>({getContext:()=>({createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)}},putImageData(){},fillRect(){},fillText(){},save(){},restore(){},translate(){},scale(){}})});
const context=vm.createContext({window:{},document:{createElement:canvas},console});
vm.runInContext(readFileSync(new URL('vendor/three.min.js',js),'utf8'),context);
// Len WebGL inicializácia je nahradená; geometria, matice a materiály sú skutočné Three.js.
const T=context.window.THREE;
T.WebGLRenderer=class{shadowMap={};setPixelRatio(){}};
vm.runInContext(readFileSync(new URL('models3d.js',js),'utf8'),context);
const M=context.window.M3D;
assert.equal(await M.load(),true);


test('Živá prevádzka a čas obsluhy na oboch koncoch trasy',()=>{
 const {E,S}=fixture();S.money=50000000;
 const x=buy(E);S.weather.BA='burka';
 const q=E.shipOffers(x.id)[0];
 assert.equal(q.weather.delay,75);
 assert.equal(E.shipDispatch(x.id,q.code,q.cost),'');
 assert.equal(E.terminalSnapshot('ship','BA').items[0].phase,'load');
 assert.equal(E.terminalSnapshot('ship',q.to).items[0].phase,'incoming');
 advance(E,x.job.unload.end);
 assert.equal(E.terminalSnapshot('ship',q.to).items[0].phase,'idle');
});
test('Búrka na letisku predĺži let',()=>{
 const {E,S}=fixture();S.money=50000000;
 assert.equal(E.airBuy('feeder','KE'),'');
 const x=S.air.planes[0];S.weather.KE='jasno';S.weather.BA='jasno';
 const route=()=>E.airOffers(x.id).find(o=>o.to==='BA'),base=route();
 S.weather.KE='burka';
 const q=route();assert.equal(q.duration,base.duration+45);
 assert.equal(E.airDispatch(x.id,q.code),'');
 assert.equal(E.terminalSnapshot('air','KE').items[0].phase,'load');
 assert.equal(E.terminalSnapshot('air','BA').items[0].phase,'incoming');
});
vm.runInContext(readFileSync(new URL('site3d.js',js),'utf8').replace('window.SITE3D = {','window.SITE3D = {testBuild(st){H=window.M3D.h();T=H.T;return buildTransport(st);},testUpdate:updateTransport,'),context);
for(const [mode,cat,id] of [['rail','loco','vectron'],['air','aircraft','feeder'],['ship','ship','bulk']]){
 test('3D '+mode,()=>{
 const api=context.window.SITE3D;
 const st={mode,wx:'jasno',hour:12,visible:[{id:1,spec:{brand:'EIS',cat,id,cls:id,color:'#176ae3'},phase:'load',distance:0}]};
 const r=api.testBuild(st);api.testUpdate(r,st,.1,3);
 assert.equal(r.actors.length,1);r.S.updateMatrixWorld(true);
 r.S.traverse(o=>assert.ok(o.matrixWorld.elements.every(Number.isFinite)));
 });
}
