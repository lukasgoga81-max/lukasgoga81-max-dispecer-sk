import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
function fixture(volume=30.5, distance=1) {
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const ctx=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const file of ['geo.js','data.js','engine.js']) vm.runInContext(readFileSync(new URL('../app/game/js/'+file,import.meta.url),'utf8'),ctx);
  const E=ctx.window.ENGINE;
  const S=E.newState({id:'test'},{name:'Stavby Test',hq:'PO',ico:'12345678'},{money:300000,items:[['jcb-3cx'],['jcb-3cx'],['man-tgs-41'],['tatra-phoenix']],staff:[['operator',['B','STROJ']],['operator',['B','STROJ']],['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','free');
  const p=E.buildProject('plocha','PO');
  p.status='active';p.price=100000;p.client='Test';S.projects.push(p);
  const [dig,haul,...rest]=p.phases;
  assert.equal(dig.unit,'m3'); assert.equal(haul.unit,'m3');assert.equal(dig.qty,haul.qty);
  dig.qty=haul.qty=volume;for(const ph of rest)ph.done=ph.qty;
  assert.equal(E.setProjectDistance(p.id,distance),'');
  S.t=59;
  return {E,S,p,dig,haul};
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
const conservation=(E,p)=>{const x=E.projectLogistics(p);close(x.dug,x.stock+x.onTruck+x.hauled);assert.ok(x.trucks.filter(t=>t.stage==='loading').length<=2);return x;};
test('priame príkazy z pracovných plôch nasadia len dostupné zdroje, bez duplicitného strojníka alebo vodiča',()=>{
  const {E,S,p,dig,haul}=fixture(200);
  const a=S.machines[0],b=S.vehicles[0],c=S.vehicles[1];
  assert.ok(E.siteDeploy(p.id,'dig',[a.id,a.id]));
  assert.equal(E.siteDeploy(p.id,'dig',[a.id]),'');assert.equal(a.proj,p.id);assert.equal(E.P(a.op).busy,'proj:'+p.id);
  assert.ok(E.siteDeploy(p.id,'dig',[a.id]));
  assert.equal(E.siteDeploy(p.id,'haul',[b.id,c.id]),'');
  assert.equal(haul.res.tippers.length,2);assert.notEqual(haul.res.drivers[0],haul.res.drivers[1]);
  assert.ok(E.siteDeploy(p.id,'haul',[b.id]));assert.equal(haul.res.tippers.length,2);
});
test('druhá nakládka spotrebuje výkopovú kapacitu a skutočný čas stroja, dva náklady a bilancia prežijú uloženie',()=>{
  let {E,S,p,dig,haul}=fixture(300,1);
  const [a,b]=S.machines,ids=S.vehicles.map(v=>v.id);
  assert.equal(E.siteDeploy(p.id,'dig',[a.id]),'');assert.ok(E.siteSetLoading(p.id,a.id));
  assert.equal(E.siteDeploy(p.id,'dig',[b.id]),'');assert.equal(E.siteDeploy(p.id,'haul',ids),'');
  dig.done=120;
  assert.equal(E.siteSetLoading(p.id,b.id),'');const first=E.projectLogistics(p);
  assert.equal(first.loadingMid,b.id);assert.equal(first.loadingBays,2);
  assert.equal(first.digRate,E.machineOutput(a));
  for(let i=0;i<60;i++){E.step();if(conservation(E,p).trucks.filter(t=>t.stage==='loading').length===2)break;}
  let x=conservation(E,p);assert.equal(x.trucks.filter(t=>t.stage==='loading').length,2);
  assert.deepEqual([...x.trucks.map(t=>t.bay)].sort(),[1,2]);
  assert.ok(b.mth>0);const mid=b.id,pid=p.id,mth=b.mth;
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;p=E.P_(pid);
  x=conservation(E,p);assert.equal(x.loadingMid,mid);assert.equal(x.trucks.filter(t=>t.stage==='loading').length,2);
  assert.equal(E.siteSetLoading(p.id,null),'');assert.equal(E.projectLogistics(p).loadingBays,1);
  for(let i=0;i<9000&&p.status==='active';i++){E.step();conservation(E,p);}
  assert.equal(p.status,'done');assert.ok(E.MA(mid).mth>mth);
  close(p.phases[1].done,p.phases[0].done);
});
test('prednosť pri nakládke a pozastavenie po cykle sú skutočné príkazy, uvoľnenie zachová náklad',()=>{
  const {E,S,p,dig,haul}=fixture(300,2);
  const [a,b]=S.vehicles;
  S.t=0;assert.equal(E.siteDeploy(p.id,'haul',[a.id,b.id]),'');dig.done=100;
  // Obidve vozidlá dorazia pred začiatkom zmeny.
  for(let i=0;i<40;i++)E.step();
  assert.equal(E.siteSetTruck(p.id,b.id,'priority'),'');S.t=59;
  p.weekend=true;
  for(let i=0;i<10;i++){E.step();const x=conservation(E,p);if(x.trucks.some(t=>t.stage==='loading'))break;}
  let x=conservation(E,p);
  assert.equal(x.trucks.find(t=>t.stage==='loading')?.id,b.id);
  assert.equal(E.siteSetTruck(p.id,b.id,'hold'),'');assert.ok(x.trucks.find(t=>t.id===b.id).load>0);
  for(let i=0;i<180;i++){E.step();x=conservation(E,p);if(x.trucks.find(t=>t.id===b.id).stage==='waiting')break;}
  const t=x.trucks.find(t=>t.id===b.id);assert.ok(t.held);assert.equal(t.stage,'waiting');assert.equal(t.trips,1);
  for(let i=0;i<90;i++)E.step();assert.equal(E.projectLogistics(p).trucks.find(t=>t.id===b.id).trips,1);
  assert.equal(E.siteSetTruck(p.id,b.id,'resume'),'');assert.equal(E.projectLogistics(p).trucks.find(t=>t.id===b.id).held,false);
});
test('dodaná odľahčená Three knižnica: 3D značka zodpovedá dotyku a ťahanie kamery príkaz nevyvolá',async()=>{
  // Používame kompletnú geometriu z hernej knižnice. Nahradíme iba GL renderer
  // a plátno, pretože unit test môže bežať bez grafického zariadenia.
  const noop=()=>{},frames=[],hits=[];let scene,cam,canvas;
  const makeCanvas=()=>({style:{},handlers:{},addEventListener(k,f){this.handlers[k]=f;},setPointerCapture:noop,remove:noop,
    getBoundingClientRect:()=>({left:0,top:0,width:750,height:390}),
    getContext(type){if(type.startsWith('webgl'))return {};
      return new Proxy({createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),getImageData:(x,y,w,h)=>({data:new Uint8ClampedArray(w*h*4)}),createLinearGradient:()=>({addColorStop:noop}),createRadialGradient:()=>({addColorStop:noop}),measureText:()=>({width:100})},{get:(t,k)=>t[k]??noop});}
  });
  const ctx=vm.createContext({window:{},console,Intl,Math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity,
    navigator:{hardwareConcurrency:8,userAgent:'Chrome'},document:{createElement:()=>makeCanvas()},
    requestAnimationFrame:f=>frames.push(f),ResizeObserver:class{observe(){}disconnect(){}},performance:{now:()=>1}});
  for(const file of ['vendor/three.min.js','models3d.js','site3d.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+file,import.meta.url),'utf8'),ctx);
  const T=ctx.window.THREE;
  T.WebGLRenderer=class{constructor(){this.domElement=makeCanvas();this.shadowMap={};}setPixelRatio(){}setSize(){}render(s,c){scene=s;cam=c;scene.updateMatrixWorld();cam.updateMatrixWorld();}dispose(){}};
  await ctx.window.M3D.load();
  const el={isConnected:true,appendChild:o=>canvas=o,clientWidth:750,clientHeight:390};
  const st={arch:'parking',name:'test',dig:0,haul:0,gravel:0,asphalt:0,build:0,paused:true,wx:'jasno',hour:12,color:'#123456',ini:'X',mats:{},actors:{digs:[],tippers:[],construction:[],concrete:[]},control:{selected:[],zones:['dig','haul','load']}};
  const app=ctx.window.SITE3D.mount(el,()=>st,x=>hits.push(x));assert.ok(app);
  frames.shift()(1000);let zone;scene.traverse(o=>{if(o.userData.siteZone==='dig')zone=o;});assert.ok(zone);
  const point=zone.getWorldPosition(new T.Vector3()).project(cam),x=(point.x+1)*375,y=(1-point.y)*195;
  const event=(type,clientX=x,clientY=y)=>({type,pointerId:1,clientX,clientY});
  canvas.handlers.pointerdown(event('pointerdown'));canvas.handlers.pointerup(event('pointerup'));assert.equal(hits[0].zone,'dig');
  canvas.handlers.pointerdown(event('pointerdown'));canvas.handlers.pointermove(event('pointermove',x+35,y));canvas.handlers.pointerup(event('pointerup',x+35,y));assert.equal(hits.length,1);
  app.destroy();
});
