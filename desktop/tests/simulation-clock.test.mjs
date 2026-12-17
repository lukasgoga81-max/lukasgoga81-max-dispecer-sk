import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const ui=readFileSync(new URL('../app/game/js/ui.js',import.meta.url),'utf8');
const engine=readFileSync(new URL('../app/game/js/engine.js',import.meta.url),'utf8');
const ctx=vm.createContext({});
vm.runInContext(ui.slice(ui.indexOf('function createSimulationClock('),ui.indexOf('let timer=null,simClock=')),ctx);
const make=ctx.createSimulationClock;
test('simulačný čas: 1×, 5×, 20×, 60×, 100× bez straty minút pri bežnom výkone',()=>{
  for(const speed of [1,5,20,60,100]){
    let now=0,t=0;
    const c=make(()=>now,()=>t++);
    for(let i=0;i<250;i++){now+=40;c.advance(speed);}
    assert.equal(t,speed*10);
  }
});
test('simulačný čas: pomalé zariadenie rozkladá prácu a dobehne krátke oneskorenie',()=>{
  let now=0,t=0,slow=true;
  const c=make(()=>now,()=>{t++;if(slow)now+=6;});
  now=1000;assert.equal(c.advance(100),3);
  assert.equal(t,3);
  slow=false;
  for(let i=0;i<10;i++){now+=40;c.advance(100);}
  assert.equal(t,Math.floor(now/10));
  assert.ok(c.advance(100)<=24);
});
test('simulačný čas: pauza, prechod rýchlosti a uspatie netvoria neobmedzený dlh',()=>{
  let now=0,t=0;const c=make(()=>now,()=>t++);
  now=1000;assert.equal(c.advance(60),24);
  now=3000;assert.equal(c.advance(60,true),0);
  c.reset();now+=1000;assert.equal(c.advance(1),1);
  c.reset();now+=86400000;assert.equal(c.advance(100),24);
  c.reset();assert.equal(c.advance(0),0);
  assert.equal(c.advance(100),0);
  assert.equal(t,49);
});
test('rýchlosť 100× je povolená iba v izolovanej testovacej kópii',()=>{
  const c=vm.createContext({S:{speed:1}});
  vm.runInContext(engine.slice(engine.indexOf('const simulationSpeeds'),engine.indexOf('function newState')),c);
  assert.equal(c.setSimulationSpeed(60),true);
  assert.equal(c.setSimulationSpeed(100),false);
  assert.equal(c.S.speed,60);
  assert.equal(c.normalizeSpeed({speed:100}),60);
  assert.equal(c.normalizeSpeed({speed:100,sandbox:true}),100);
  assert.equal(c.normalizeSpeed({speed:100,sandbox:'true'}),60);
  c.S.sandbox=true;assert.equal(c.setSimulationSpeed(100),true);
  assert.equal(c.S.speed,100);
  assert.equal(c.setSimulationSpeed(999),false);
});
test('automatická udalosť nezastavuje vysoké rýchlosti, nízke zachovávajú nastavenie',()=>{
  const s={speed:20,settings:{evPopup:true},events:[{id:1}]};
  const calls=[];const c=vm.createContext({S:()=>s,MOD:null,eventModal:id=>calls.push(id)});
  vm.runInContext(ui.slice(ui.indexOf('let evSeen ='),ui.indexOf('function eventsCard()')),c);
  c.checkEvents();assert.deepEqual(calls,[]);
  s.speed=60;s.events=[{id:2}];c.checkEvents();assert.deepEqual(calls,[]);
  s.speed=100;s.events=[{id:3}];c.checkEvents();assert.deepEqual(calls,[]);
  s.speed=5;s.events=[{id:4}];c.checkEvents();assert.deepEqual(calls,[4]);
});
