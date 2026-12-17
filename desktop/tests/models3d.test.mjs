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
  {cat:'van',id:'service-sprinter'},{cat:'van',id:'service-crafter-tyre'},{cat:'c75',id:'recovery-daily'},{cat:'c12',id:'recovery-tgs'},
  {cat:'car',id:'skoda-octavia'},{cat:'car',id:'toyota-hilux'},{cat:'van',id:'mercedes-sprinter'},
  {cat:'van',id:'vw-caddy'},{cat:'c75',body:'skrina'},{cat:'c12',body:'sklapac'},
  {cat:'c12',body:'chladiak'},{cat:'tractor',id:'scania-r500'},{cat:'tractor',id:'volvo-fh',trl:{id:'krone',eq:['curtain']}},
  {cat:'tipper'},{cat:'trailer',eq:['tipper']},{cat:'trailer',eq:['lowbed']},{cat:'trailer',eq:['reefer']},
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
});
