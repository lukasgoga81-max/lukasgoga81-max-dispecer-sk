import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function fixture(){
  const ctx=vm.createContext({window:{},console});
  for(const name of ['geo','data','engine'])
    vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8'),ctx);
  const E=ctx.window.ENGINE;
  const s=E.newState({id:'bus'},{name:'Test',hq:'BA',ico:'12345678'},{money:500000,items:[],staff:[]},'normalna','free');
  assert.equal(E.busLicense(),'');
  assert.equal(E.busBuy('artic18','BA'),'');
  assert.equal(E.busHire('BA'),'');
  const {fleet:[b],drivers:[d],lines}=E.busState();
  assert.equal(E.busSign('BA-1',b.id,d.id),'');
  const l=lines[0],state=()=>E.busLineState(l);
  const until=t=>{assert.ok(t>s.t&&t-s.t<=2000);while(s.t<t)E.step();};
  return {E,s,b,d,l,state,until};
}

test('BA – blokovaný autobus po 24 h a návrat po servise bez rušenia linky',()=>{
  const {E,s,b,l,state,until}=fixture();
  b.serviceKm=17988;
  assert.equal(state().label,'Čaká na odchod');
  until(state().next);
  assert.equal(state().label,'Na linke');
  until(l.trip.arrive);
  assert.equal(b.serviceKm,18000);
  assert.equal(E.busMapState(b).cls,'issue');
  assert.equal(state().reason,'Nutný servis');
  until(s.t+1440);
  assert.equal(l.runs,1);
  assert.equal(l.missed,8);
  assert.equal(l.lastMiss.reason,'Nutný servis');
  assert.equal(E.busService(b.id),'');
  assert.match(state().label,/Servis do/);
  assert.match(state().reason,/Servis do/);
  until(b.serviceUntil);
  assert.equal(b.serviceKm,0);
  assert.equal(state().reason,'');
  assert.equal(E.busMapState(b).cls,'idle');
  until(state().next);
  assert.ok(l.trip);
  assert.equal(E.busMapState(b).cls,'job');
});

test('Večerný servis neblokuje ranný spoj, odpočinok vodiča je viditeľný',()=>{
  const {E,s,b,l,d,state,until}=fixture();
  until(s.t+690);
  b.serviceKm=18001;
  assert.equal(state().label,'Nutný servis');
  assert.equal(E.busService(b.id),'');
  assert.equal(state().reason,'');
  until(b.serviceUntil);
  d.restUntil=state().next+30;
  assert.match(state().reason,/Odpočinok/);
  const {next,reason}=state();
  until(next);
  assert.equal(l.lastMiss.reason,reason);
  assert.equal(l.lastMiss.time,next);
  assert.equal(state().reason,'');
  until(state().next);
  assert.ok(l.trip);
});

test('Tender má stabilnú uzávierku a ponuku z minulého kola nemožno odoslať',()=>{
  const {E,s,l}=fixture();
  const r=E.busRoutes().find(r=>r.city==='BA'&&E.busTender(r));
  assert.equal(E.busTenderWindow(E.busLineRoute(l)),null);
  const window=E.busTenderWindow(r);
  assert.equal(window.end-window.start,14*1440);
  s.t=window.end-1;
  assert.equal(E.busTenderWindow(r).end,window.end);
  s.t++;
  assert.equal(E.busTenderWindow(r).start,window.end);
  assert.match(E.busSign(r.id,l.bus,l.am,null,.88,window.end),/Kolo tendra skončilo/);
  assert.equal(E.busState().lines.length,1);
});
