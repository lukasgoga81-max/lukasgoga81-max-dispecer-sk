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

function centre(E,S,city){
 assert.equal(E.logBuild(city),'');assert.ok(E.logBuild(city));assert.ok(E.logSign(city,'KE','FRA'));
 S.t=14399;E.step();assert.equal(E.logState().centres[0].open,true);
}
test('Cisterna potrebuje ADR, vodiča a voľný termín. Uloženie neduplikuje palivo.',()=>{
 const {E,S,v}=fixture(),b=E.airBase('KE');b.fuel=1000;
 assert.ok(E.logSupply('air-KE'));v.adr=true;
 const id=v.drv;v.drv=null;assert.ok(E.logSupply('air-KE'));v.drv=id;
 assert.equal(E.logSupply('air-KE'),'');assert.ok(E.logSupply('air-KE'));assert.ok(E.airSupply('KE'));
 assert.equal(b.fuel,1000);E.S=E.migrate(JSON.parse(JSON.stringify(S)));steps(E,1500);
 assert.equal(E.airBase('KE').fuel,16000);assert.equal(E.logState().delivered,1);
});
test('Centrum a zmluva, zvoz, vlak a let, jedna faktúra',()=>{
 const {E,S}=fixture();centre(E,S,'PO');const a=E.logState();
 assert.equal(E.logSign('PO','KE','FRA'),'');const c=a.contracts[0];assert.ok(E.logSign('PO','PO','PRG'));
 const p=E.railwayState();p.licensed=true;
 p.locos.push({id:90001,model:'diesel',city:'PO',km:0,serviceKm:0});
 p.wagons.push({id:90002,model:'container',city:'PO',km:0,serviceKm:0});
 p.crew.push({id:90003,city:'PO',ready:0});
 assert.equal(E.airBuy('feeder','KE'),'');assert.equal(E.logAction(c.id,'send'),'');
 assert.ok(E.logAction(c.id,'send'));a.auto=true;E.logAction(c.id,'close');
 steps(E,2000);assert.equal(c.stage,'done',JSON.stringify(c));assert.equal(c.count,1);
 assert.equal(p.done,1);assert.equal(E.airState().history[0].tonnes,3);
 assert.equal(S.recv.filter(i=>i.no===c.invoice).length,1);assert.equal(c.revenue,c.pay);
});
test('Depo spotrebuje servisnú súpravu až pri začatí údržby',()=>{
 const {E,S}=fixture(),p=E.railwayState();p.licensed=true;p.builds.push({kind:'depot',from:'KE',done:true});
 const l={id:90001,model:'diesel',city:'KE',km:500,serviceKm:500};p.locos.push(l);
 const price=E.railCareQuote(l).price;assert.equal(E.logSupply('rail-KE'),'');steps(E,1500);
 assert.equal(E.logState().parts['rail-KE'],10);assert.ok(E.railCareQuote(l).price<price);
 assert.equal(E.railService(l.id),'');assert.equal(E.logState().parts['rail-KE'],9);
});

test('Dispečer doplní autobusové depo a ďalší deň neobjedná zbytočnú jazdu',()=>{
 const {E,S}=fixture();assert.equal(E.busLicense(),'');assert.equal(E.busBuy('artic18','PO'),'');
 const p=E.busState(),b=p.fleet[0];p.facilities.push({type:'depot',city:'PO',readyAt:0});
 E.logState().auto=true;steps(E,2100);assert.equal(E.logState().parts['bus-PO'],10);
 b.serviceKm=1000;assert.equal(E.busService(b.id),'');assert.equal(E.logState().parts['bus-PO'],9);
 assert.equal(E.logState().delivered,1);
});
test('Zmluvná preprava čaká bez techniky, po povolení využije subdodávku a skončí',()=>{
 const {E,S}=fixture();centre(E,S,'KE');assert.equal(E.logSign('KE','KE','FRA'),'');
 const a=E.logState(),c=a.contracts[0];a.auto=true;steps(E,1050);
 assert.equal(c.stage,'airReady');assert.match(c.reason,/lietadlo/);
 E.logAction(c.id,'external');steps(E,15);assert.equal(c.stage,'external');
 E.S=E.migrate(JSON.parse(JSON.stringify(S)));steps(E,300);
 const x=E.logState().contracts[0];assert.equal(x.count,1);assert.equal(x.stage,'waiting');
 E.S.t=x.until-1;E.step();assert.equal(x.stage,'done');assert.ok(E.logAction(x.id,'send'));
});
