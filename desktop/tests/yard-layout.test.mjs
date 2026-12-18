import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  const c=vm.createContext({window:{},console,Intl,Math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8').replace('window.ENGINE = {','window.ENGINE = {siteData,facilityGate,'),c);
  const {ENGINE:E,DATA:D}=c.window;
  const S=E.newState({id:'yard'},{name:'Yard Test',hq:'PO',ico:'12345678'},D.START_PACKS[0],'normalna','career');S.money=2000000;
  return {E,S,c,D};
}
test('Rozšírenie od prvej úrovne: presné platby, prístup, kolízie, presun a uloženie',()=>{
  let {E,S}=fixture();assert.equal(S.career.level,1);const cash=S.money,base=E.parkCap();
  assert.ok(E.yardEdit('PO','place',8,'park'));assert.equal(S.money,cash);
  assert.equal(E.yardEdit('PO','place',0,'road'),'');
  assert.equal(E.yardEdit('PO','place',4,'road'),'');
  assert.equal(E.yardEdit('PO','place',8,'park'),'');
  assert.equal(E.parkCap(),base+3);
  assert.ok(E.yardEdit('PO','remove',0));assert.ok(E.yardEdit('PO','place',8,'loading'));
  assert.ok(E.yardEdit('PO','move',7,null,8));
  assert.equal(E.yardEdit('PO','move',5,null,8),'');
  assert.equal(E.parkCap(),base+3);assert.equal(S.money,cash-2400-3600-360);
  assert.ok(E.yardEdit('PO','place',null,'park'));assert.ok(E.yardEdit('PO','place',2,['park']));
  assert.ok(E.yardEdit('KE','place',1,'park'));
  const info=E.yardInfo('PO');assert.equal(info.upkeep,110);assert.equal(info.value,6000);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;assert.deepEqual([...E.yardInfo('PO').cells],[...info.cells]);
  assert.equal(E.parkCap(),base+3);S.money=-1;assert.ok(E.yardEdit('PO','place',2,'park'));
  assert.equal(E.yardEdit('PO','remove',5),'');assert.equal(S.money,-1);assert.equal(E.parkCap(),base);
});
test('Vlastné skladové plochy: reálna kapacita, ochrana zásob a vyťaženie brány',()=>{
  const {E,S,c}=fixture();
  assert.equal(E.buyMaterialFacility('warehouse','PO'),'');
  const f=S.materials.owned.find(f=>f.type==='warehouse');f.readyAt=S.t;const cap=E.siteInfo(f).capacity;
  assert.equal(E.yardEdit('PO','place',0,'stock'),'');
  assert.equal(E.siteInfo(f).capacity,cap+180);assert.equal(E.yardInfo('PO').warehouseReady,true);
  E.siteData(f).stock.stone32=cap+1;
  assert.ok(E.yardEdit('PO','remove',0));
  E.siteData(f).stock.stone32=0;
  assert.equal(E.yardEdit('PO','remove',0),'');
  assert.equal(E.yardEdit('PO','place',1,'loading'),'');assert.equal(E.yardEdit('PO','place',2,'loading'),'');
  assert.equal(E.yardInfo('PO').loading,1.25);
  // Pracovný deň v otváracom čase a jediná obsluha v jednom simulačnom kroku.
  S.t=480;f.readyAt=0;f.weekend=true;
  for(let i=0;i<8;i++){assert.equal(E.facilityGate(f,'a',10),i===7);assert.equal(E.facilityGate(f,'b',10),false);S.t++;}
  assert.equal(E.siteInfo(f).queue,1);
});
test('Pobočky sú nezávislé a neplatné údaje staršej kariéry nerozbijú editor',()=>{
  const {E,S}=fixture();S.career.free=true;assert.equal(E.openBranch('KE','pobocka'),'');
  const hq=E.parkCap(),base=E.branchCampusInfo('KE').capacity;
  assert.equal(E.yardEdit('KE','place',0,'park'),'');assert.equal(E.branchCampusInfo('KE').capacity,base+3);assert.equal(E.parkCap(),hq);
  assert.ok(E.closeBranch(S.company.branches.find(b=>b.city==='KE').id));
  S.company.yardLayouts.PO=[{},'invalid',null,null,'park'];assert.equal(E.yardInfo('PO').cells.filter(Boolean).length,0);
  assert.equal(E.yardEdit('KE','remove',0),'');assert.equal(E.closeBranch(S.company.branches.find(b=>b.city==='KE').id),'');
});
test('Parcela v 3D: presný výber dotykom a rotácia kamery bez výberu',async()=>{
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
  const st={yard:{city:'PO',cells:['road','park',null,null,null,'stock',null,null,null,null,null,null],access:Array(12).fill(true)},selected:0,source:null};
  const app=ctx.window.SITE3D.yard(el,()=>st,x=>hits.push(x));assert.ok(app);
  frames.shift()(1000);
  for(const i of [1,5,10,0]){
    let zone;scene.traverse(o=>{if(o.userData.yardTile===i)zone=o;});assert.ok(zone);
    const point=zone.getWorldPosition(new T.Vector3()).project(cam),x=(point.x+1)*375,y=(1-point.y)*195;
    const event=(type,clientX=x,clientY=y)=>({type,pointerId:1,clientX,clientY});
    canvas.handlers.pointerdown(event('pointerdown'));canvas.handlers.pointerup(event('pointerup'));assert.equal(hits.at(-1).zone,'yard:'+i);
    const len=hits.length;canvas.handlers.pointerdown(event('pointerdown'));canvas.handlers.pointermove(event('pointermove',x+35,y));canvas.handlers.pointerup(event('pointerup',x+35,y));assert.equal(hits.length,len);
  }
  app.destroy();
});
