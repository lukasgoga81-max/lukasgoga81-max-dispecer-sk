import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const js=new URL('../app/game/js/',import.meta.url);
const canvas=()=>({getContext:()=>({fillRect(){},fillText(){},save(){},restore(){},translate(){},scale(){}})});
const context=vm.createContext({window:{},document:{createElement:canvas},console});
vm.runInContext(readFileSync(new URL('vendor/three.min.js',js),'utf8'),context);
// Len WebGL inicializácia je nahradená; geometria, matice a materiály sú skutočné Three.js.
const T=context.window.THREE;
T.WebGLRenderer=class{shadowMap={};setPixelRatio(){}};
vm.runInContext(readFileSync(new URL('models3d.js',js),'utf8'),context);
const M=context.window.M3D;
assert.equal(await M.load(),true);

const specs=[
  ...['bulk','box','tow','oil'].map(id=>({cat:'ship',id})),{cat:'ship',id:'tow',cls:'steel'},
  ...['jet','commuter','feeder','regional'].map(id=>({cat:'aircraft',id})),
  {cat:'train',id:'diesel',cls:'diesel'},{cat:'train',id:'electric',cls:'electric',wagons:['bulk','container']},
  ...['bulk','covered','container'].map(cls=>({cat:'railwagon',id:cls,cls})),
  ...['mini','city12','artic18','regional','intercity','coach'].map(id=>({cat:'bus',id})),
  ...[['sor-nb12','city12','compact'],['sor-lh12','regional','compact'],['man-lions-city','city12','wide'],['man-lions-city18','artic18','wide'],['man-lions-coach','coach','wide'],['iveco-crossway','regional','split'],['iveco-urbanway','city12','split'],['mb-citaro','city12','rounded'],['mb-tourismo','intercity','rounded'],['volvo-9700','coach','split'],['scania-interlink','intercity','wide'],['setra-s515','intercity','rounded']].map(([id,cls,face])=>({cat:'bus',id,cls,face})),
  {cat:'van',id:'service-sprinter'},{cat:'van',id:'service-crafter-tyre'},{cat:'c75',id:'recovery-daily'},{cat:'c12',id:'recovery-tgs'},
  {cat:'car',id:'skoda-octavia'},{cat:'car',id:'toyota-hilux'},{cat:'van',id:'mercedes-sprinter'},
  {cat:'van',id:'vw-caddy'},{cat:'c75',body:'skrina'},{cat:'c12',body:'sklapac'},
  {cat:'c12',body:'chladiak'},{cat:'tractor',id:'scania-r500'},{cat:'tractor',id:'volvo-fh',trl:{id:'krone',eq:['curtain']}},
  {cat:'tipper',id:'man-tgs-mixer',eq:['mixer']},{cat:'tipper',id:'tatra-water-tank',eq:['water']},
  ...['cement','bitumen','water'].map(k=>({cat:'trailer',eq:[k]})),{cat:'tractor',trl:{eq:['cement']}},
  {cat:'tipper'},{cat:'c12',id:'iveco-eurocargo-120',body:'plachta',trl:{id:'krone-drawbar-curtain',drawbar:true,eq:['dry','curtain']}},{cat:'tipper',trl:{id:'wielton-drawbar-tipper',drawbar:true,eq:['tipper']}},{cat:'trailer',id:'bodex-drawbar-tipper',drawbar:true,axles:3,eq:['tipper']},{cat:'trailer',eq:['tipper']},{cat:'trailer',eq:['lowbed']},{cat:'trailer',eq:['reefer']},
  ...['hammer','grapple','compactor','wide'].map(attachment=>({cat:'machine',id:'cat-example',cls:'excavator',attachment})),
  ...['excavator','wheeled','mini','backhoe','loader','dozer','roller','crane','telehandler','grader','paver','milling','crusher','screen','mixer','pump','sweeper','water'].map(cls=>({cat:'machine',id:'cat-example',cls}))
];
test('všetky typy techniky, geometria, uzemnenie a rozumný rozpočet draw calls',()=>{
  for(const spec of specs){
    const o=M.build({...spec,color:'#31658b',ini:'DSK'});
    assert.ok(o,JSON.stringify(spec));
    const bounds=new T.Box3().setFromObject(o);
    assert.ok(Math.abs(bounds.min.y)<.0001,JSON.stringify(spec));
    assert.ok(bounds.max.y>1 && bounds.max.y<8,JSON.stringify(spec));
    let calls=0,triangles=0;
    o.traverse(n=>{
      if(!n.isMesh)return;
      calls+=Array.isArray(n.material)?n.geometry.groups.length:1;
      const p=n.geometry.attributes.position;
      assert.ok(p.count>0 && p.array.every(Number.isFinite),JSON.stringify(spec));
      assert.ok(n.geometry.attributes.normal.array.every(Number.isFinite));
      const ix=n.geometry.index;
      if(ix) assert.ok(ix.array.every(i=>i<p.count));
      triangles+=(ix?ix.count:p.count)/3;
    });
    assert.ok(calls<85,JSON.stringify({spec,calls}));
    assert.ok(triangles<85000,JSON.stringify({spec,triangles}));
    console.log(spec.cat,spec.cls||spec.id||spec.eq||spec.body,calls,triangles);
    M.h().dispose(o);
  }
});
test('animované skupiny rýpadla, nakladača, žeriava a sklápača sú zachované',()=>{
  for(const cls of ['excavator','mini','wheeled','backhoe','loader','crane']){
    const o=M.build({cat:'machine',cls});
    const r=o.userData.rig;assert.ok(r);
    const moving=r.bucket||r.hook;assert.ok(moving);
    const before=moving.getWorldPosition(new T.Vector3()).clone();
    (r.boom||r.arms).rotation.z=.65;
    const after=moving.getWorldPosition(new T.Vector3());
    assert.ok(before.distanceTo(after)>.2,cls);
    if(r.setCable){r.setCable(4);assert.equal(r.cable.scale.y,4);}
    M.h().dispose(o);
  }
  const o=M.build({cat:'tipper'}),r=o.userData.rig;
  let load;r.bed.traverse(n=>{if(n.userData.dynamic)load=n;});
  assert.ok(load);r.setLoad(0);assert.equal(load.visible,false);
  r.setLoad(.4);assert.equal(load.scale.y,.4);
  r.setLoad(1);assert.equal(load.visible,true);assert.equal(load.scale.y,1);
  M.h().dispose(o);
  const mix=M.build({cat:'tipper',eq:['mixer']}),rig=mix.userData.rig;assert.ok(rig.drum);const initial=rig.drum.quaternion.clone();rig.drum.rotateX(1);assert.ok(initial.angleTo(rig.drum.quaternion)>.5);M.h().dispose(mix);
});

test('priemyselná zóna: geometria všetkých šiestich prevádzok, dynamické zásoby a zastavenie animácie',()=>{
  // Použije sa skutočný Three.js; zachytí sa iba WebGL výstup a čas snímky.
  let frame,scene;
  context.document.createElement=()=>({getContext:()=>({fillRect(){},fillText(){},save(){},restore(){},translate(){},scale(){},createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)};},putImageData(){}})});
  context.navigator={hardwareConcurrency:4,userAgent:'Android'};
  context.ResizeObserver=class{observe(){}disconnect(){}};
  context.requestAnimationFrame=fn=>{frame=fn;};
  T.WebGLRenderer=class{shadowMap={};setPixelRatio(){}setSize(){}dispose(){}render(s){scene=s;}domElement={style:{},addEventListener(){},remove(){}};};
  vm.runInContext(readFileSync(new URL('site3d.js',js),'utf8'),context);
  const el={clientWidth:390,clientHeight:410,isConnected:true,appendChild(){}};
  const types=['quarry','recycle','soil','concrete','asphalt','precast'];
  const state={city:'PO',lv:{admin:1,park:1,dielna:1,cerpacia:1},plants:types.map((type,i)=>({id:i+1,type,working:true,progress:1,stock:{stone32:150,stone63:100,sand:100,soil:100,rubble:50,recycled:50,readymix:80}})),parked:[],build:[],color:'#1d4ed8',ini:'DSK',whHere:true,hour:12,wx:'jasno',paused:false};
  const api=context.window.SITE3D.campus(el,()=>state);assert.ok(api);
  frame(1000);assert.ok(scene);
  const plants=scene.children.filter(g=>g.isGroup&&g.position.z===-67);
  assert.equal(plants.length,6);let calls=0;
  for(const p of plants){
    const bounds=new T.Box3().setFromObject(p);assert.ok(bounds.max.y>2&&bounds.max.y<22);
    p.traverse(o=>{if(o.isMesh){calls++;assert.ok(o.geometry.attributes.position.array.every(Number.isFinite));}});
  }
  assert.ok(calls<250,'priemyselné objekty majú zoskupenú geometriu: '+calls);
  const before=[];plants.forEach(g=>g.traverse(n=>before.push([n,n.quaternion.clone(),n.position.clone()])));
  frame(1100);assert.ok(before.some(([n,q,p])=>q.angleTo(n.quaternion)>1e-5||p.distanceTo(n.position)>1e-5));
  state.paused=true;frame(1600);frame(1700);
  const stop=before.map(([n])=>[n,n.quaternion.clone(),n.position.clone()]);
  frame(1800);assert.ok(stop.every(([n,q,p])=>q.angleTo(n.quaternion)<1e-5&&p.distanceTo(n.position)<1e-5));
  state.city='KE';state.plants=[];frame(2500);frame(3000);assert.equal(scene.children.filter(g=>g.isGroup&&g.position.z===-67).length,0);
  api.destroy();
});

test('bus depot and terminal: geometry, model parking, actual trip phase visibility and gate',()=>{
  let frame,scene;
  context.document.createElement=()=>({getContext:()=>({fillRect(){},fillText(){},save(){},restore(){},translate(){},scale(){},createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)};},putImageData(){}})});
  context.navigator={hardwareConcurrency:4,userAgent:'Android'};
  context.ResizeObserver=class{observe(){}disconnect(){}};
  context.requestAnimationFrame=fn=>{frame=fn;};
  T.WebGLRenderer=class{shadowMap={};setPixelRatio(){}setSize(){}dispose(){}render(s){scene=s;}domElement={style:{},addEventListener(){},remove(){}};};
  vm.runInContext(readFileSync(new URL('site3d.js',js),'utf8'),context);
  const el={clientWidth:390,clientHeight:410,isConnected:true,appendChild(){}};
  const state={city:'BA',lv:{admin:1,park:1},plants:[],parked:[],build:[],busFacilities:[{id:1,type:'depot',progress:1},{id:2,type:'terminal',progress:.5}],buses:[{id:3,spec:{cat:'bus',id:'coach',color:'#2050ab'},mode:'parked',progress:0}],color:'#1d4ed8',ini:'EIS',whHere:true,hour:12,wx:'jasno',paused:false};
  const api=context.window.SITE3D.campus(el,()=>state);assert.ok(api);frame(1000);
  const bus=scene.children.find(g=>g.userData.size&&Math.abs(g.userData.size.x-14)<.5&&g.position.z===86);
  assert.ok(bus,'coach is parked in passenger annex');
  const terminal=scene.children.find(g=>g.isGroup&&g.position.x===30&&g.position.z===66);assert.ok(terminal);assert.equal(terminal.scale.y,.5);
  state.busFacilities[1].progress=1;state.buses[0].mode='departing';state.buses[0].progress=.8;
  for(let i=1;i<=7;i++)frame(1000+100*i);
  assert.equal(terminal.scale.y,1);assert.ok(bus.position.z<72);
  state.buses[0].mode='away';for(let i=8;i<=14;i++)frame(1000+100*i);assert.equal(bus.visible,false);
  state.buses[0].mode='arriving';state.buses[0].progress=.5;for(let i=15;i<=21;i++)frame(1000+100*i);assert.equal(bus.visible,true);
  api.destroy();
});

test('0.70: every dealership road model, body variant and bus has valid grounded geometry',()=>{
  const dataContext=vm.createContext({window:{},console});
  vm.runInContext(readFileSync(new URL('data.js',js),'utf8'),dataContext);
  const D=dataContext.window.DATA;
  const models=[...D.MODELS.filter(m=>m.cat!=='machine'),...Object.entries(D.BUS_MODELS).map(([id,m])=>({...m,id,cat:'bus',cls:m.shape||id}))];
  for(const m of models)for(const body of Object.keys(m.bodies||{default:0})){
    const o=M.build({...m,body:body==='default'?undefined:body,color:'#667785',ini:''});
    assert.ok(o?.userData.size.x>1&&o.userData.size.z>1&&o.userData.size.y>1,m.id);
    let tris=0;const b=new T.Box3().setFromObject(o);assert.ok(Math.abs(b.min.y)<.0001,m.id);
    o.traverse(n=>{if(n.isMesh){const a=n.geometry.attributes.position.array;assert.ok(a.every(Number.isFinite),m.id);tris+=(n.geometry.index?.count||n.geometry.attributes.position.count)/3;}});
    assert.ok(tris<85000,m.id);M.h().dispose(o);
  }
});

test('3D stavby: pokrytie celého katalógu, postup čelby, pruhy a pauza',()=>{
  let frame,scene;
  context.document.createElement=()=>({getContext:()=>({fillRect(){},fillText(){},save(){},restore(){},translate(){},scale(){},createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)};},putImageData(){}})});
  context.navigator={hardwareConcurrency:4,userAgent:'Android'};
  context.ResizeObserver=class{observe(){}disconnect(){}};
  context.requestAnimationFrame=fn=>{frame=fn;};
  T.WebGLRenderer=class{shadowMap={};setPixelRatio(){}setSize(){}dispose(){}render(s){scene=s;}domElement={style:{},addEventListener(){},remove(){}};};
  vm.runInContext(readFileSync(new URL('site3d.js',js),'utf8'),context);
  const el={clientWidth:390,clientHeight:410,isConnected:true,appendChild(){}};
  const data=vm.createContext({window:{},console});
  vm.runInContext(readFileSync(new URL('data.js',js),'utf8'),data);
  const D=data.window.DATA;
  const ui=readFileSync(new URL('ui.js',js),'utf8');
  const {projects,sites}=vm.runInNewContext(ui.slice(ui.indexOf('const SITE_ARCH'),ui.indexOf('const subSpec'))+';({projects:PROJ_ARCH,sites:SITE_ARCH})');
  assert.equal(sites.length,D.SITE_KINDS.length);
  assert.equal(projects.tunel,'tunnel');assert.equal(projects.dialnica,'motorway');
  const cases=[...Object.keys(D.PROJECTS),'eastHub','eastParts','eastAuto'].map(type=>[type,projects[type]]);
  for(const [type,arch] of cases.concat(sites.map((a,i)=>[D.SITE_KINDS[i].need,a]))){
    assert.ok(arch,type);
    const st={type,arch,name:type,color:'#ee9933',ini:'PO',dig:.25,haul:.1,build:0,gravel:0,asphalt:0,mats:{},actors:{workers:2,workOn:true},hour:12,wx:'jasno'};
    if(['telehandler','dumper','roller','mixer','pump','paver','grader','sweeper','screen','crusher','water','milling'].includes(type))
      st.actors.construction=[{spec:{cat:'machine',cls:type,id:'eis-'+type,color:'#d79413'},on:true}];
    if(arch==='tunnel')st.actors.digs=[{spec:{cat:'machine',cls:'excavator',id:'sub-excavator',color:'#e4ae30'},on:true}];
    const api=context.window.SITE3D.mount(el,()=>st);frame(1000);frame(1100);
    const face=scene.getObjectByName('tunnel-face'),arm=scene.getObjectByName('drill-boom');
    const before=face?.position.z;
    if(arch==='tunnel'){
      assert.ok(face);assert.ok(scene.getObjectByName('tunnel-jumbo').visible);
      const angle=arm.rotation.x;frame(1200);assert.notEqual(arm.rotation.x,angle);
      st.paused=true;const stopped=arm.rotation.x;frame(1300);assert.equal(arm.rotation.x,stopped);st.paused=false;
    }
    if(arch==='motorway'){
      assert.equal(scene.children.filter(o=>o.name==='motorway-carriageway').length,2);
      assert.equal(scene.getObjectByName('motorway-gantry').visible,false);
    }
    Object.assign(st,{dig:1,haul:1,build:1,gravel:1,asphalt:1,done:true});frame(1500);
    if(arch==='tunnel'){assert.ok(face.position.z<before);assert.equal(face.visible,false);assert.ok(!scene.getObjectByName('tunnel-jumbo').visible);}
    if(arch==='motorway')assert.ok(scene.getObjectByName('motorway-gantry').visible);
    scene.updateMatrixWorld(true);
    scene.traverse(o=>{assert.ok(o.matrixWorld.elements.every(Number.isFinite),type);});
    api.destroy();
  }
});
