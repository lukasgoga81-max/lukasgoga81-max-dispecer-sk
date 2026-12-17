import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const EU='AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' ').sort();
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function fixture(seed=2819711){
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8'),c);
  const {GEO:G,DATA:D,ENGINE:E}=c.window;
  const S=E.newState({id:'eu-map'},{name:'EU Map',hq:'PO',ico:'12345678'},D.START_PACKS[1],'normalna','free');
  return {E,G,D,S};
}
test('EÚ 27: všetky hlavné mestá, hranice, mestské uzly a pôvodné ID ciest ostávajú kompatibilné',()=>{
  const {E,G,D}=fixture();
  assert.deepEqual(Object.keys(D.COUNTRIES).sort(),EU);
  assert.equal(G.euCapitals.length,27);
  assert.deepEqual([...new Set(G.euCapitals.map(id=>E.countryOf(id)))].sort(),EU);
  assert.equal(new Set(G.cities.map(c=>c[0])).size,G.cities.length);
  assert.equal(G.cities.length,377);
  assert.equal(G.graph.e.filter(e=>e[7]?.mode==='ferry').length,15);
  assert.equal(G.graph.n.length,1035);assert.equal(G.graph.e.length,1434);
  assert.equal(hash(G.graph.n.slice(0,765)),'b1dc86335fdc124453ee78ff7ecba615f4a55e29ff7d20ee55ef1be2c7a77011');
  assert.equal(hash(G.graph.e.slice(0,1029)),'b20bae52f41c4bd769bb2a8dfcf27f8d891c6ca451352a0487c7899a125fd93d');
  assert.equal(hash(G.cities.slice(0,151)),'e6d6b720ea2b9d86180210755cea33b625155823120b365463d930a1686f0642');
  const legacy=Object.fromEntries(Object.entries(G.cityNode).slice(0,151));
  assert.equal(hash(legacy),'ef0c1870ad78d30a2f887bff45dd597d0823d00b90b3b0e528161c679d86db4e');
  for(const c of G.cities){
    assert.ok(G.graph.n[G.cityNode[c[0]]],c[0]);
    assert.ok(c[2]>=G.bbox[0]&&c[2]<=G.bbox[2]&&c[3]>=G.bbox[1]&&c[3]<=G.bbox[3],c[0]);
  }
});
test('každé mesto je obojsmerne dosiahnuteľné po sieti, bez núdzovej priamej trasy',()=>{
  const {E,G}=fixture();
  for(const c of G.cities){
    if(c[0]==='BA')continue;
    const r=E.route('BA',c[0]),b=E.route(c[0],'BA');
    assert.ok(r.len>0&&Number.isFinite(r.len),c[0]);
    assert.ok(Math.abs(r.len-b.len)<.001,c[0]);
    const countryKm=Object.values(r.byC).flat().reduce((a,b)=>a+b,0);
    assert.ok(Math.abs(countryKm+E.ferryPart(r).km-r.len)<.001,'nezapočítaná vzdialenosť: '+c[0]);
    assert.ok(r.pts.length>=2,c[0]);assert.equal(r.pts.length,r.cum.length);
    assert.ok(r.cum.every((n,i)=>i===0||n>=r.cum[i-1]),c[0]);
    assert.ok(Math.abs(r.cum.at(-1)-r.len)<.001,c[0]);
  }
  assert.ok(E.km('BA','PT-LIS')>2400);
  assert.ok(E.km('BA','FI-HEL')>1500);
  assert.ok(E.route('BA','MT-MLA').ferries.length);
  assert.ok(E.route('BA','IE-DUB').ferries.length);
  assert.ok(E.route('BA','CY-NIC').ferries.length);
});
test('trajekt je účtovaný len jedenkrát, neopotrebúva vozidlo a rozpracovaná plavba prežije migráciu',()=>{
  const {E,S}=fixture();const v=S.vehicles[0],driver=E.P(v.drv);v.city='IT-POZ';if(v.trl)E.T(v.trl).city=v.city;
  const r=E.route('IT-POZ','MT-MLA');assert.equal(r.ferries.length,1);assert.ok(E.roadKm(r)<.001);assert.equal(E.tollFor(v,r),0);
  const duration=E.ferryPart(r).minutes,fee=E.ferryCost(v,r),odo=v.odo,fuel=v.fuel,day=driver.day,vid=v.id,did=driver.id;
  assert.equal(E.relocate(vid,did,'MT-MLA'),'');
  assert.equal(E.jobEta(E.S.jobs.at(-1))-S.t,duration);
  for(let i=0;i<30;i++)E.step();
  assert.equal(v.odo,odo);assert.equal(v.fuel,fuel);assert.equal(driver.day,day);
  assert.ok(E.jobLabel(E.S.jobs.at(-1)).startsWith('Trajekt'));
  const paid=E.S.ledger.filter(l=>l.txt.startsWith('Trajekt – '));
  assert.equal(paid.length,1);assert.equal(paid[0].amt,-fee);
  E.S=E.migrate(JSON.parse(JSON.stringify(E.S)));
  for(let i=0;i<duration+20&&E.V(vid).status==='job';i++)E.step();
  assert.equal(E.V(vid).city,'MT-MLA');assert.equal(E.V(vid).status,'idle');assert.equal(E.V(vid).odo,odo);
  assert.equal(E.S.ledger.filter(l=>l.txt.startsWith('Trajekt – ')).length,1);
});
test('kalkulácia odlišuje plavbu od jazdy, zobrazuje trajekt a ADR sa neponúka pre trajektovú trasu',()=>{
  const {E,S}=fixture();const v=S.vehicles[0],p=E.P(v.drv);v.city='IT-POZ';if(v.trl)E.T(v.trl).city=v.city;
  const r=E.route('IT-POZ','MT-MLA'),o={from:'IT-POZ',to:'MT-MLA',km:Math.round(r.len),pay:3000,dh:30,intl:true,eq:E.equipOf(v).eq[0],w:1,adr:false};
  const e=E.estimate(v,p,o);assert.ok(e.ferry>0);assert.equal(e.seaMinutes,E.ferryPart(r).minutes);assert.equal(e.fuel,0);assert.equal(e.toll,0);assert.equal(e.wear,0);assert.ok(e.time>=e.seaMinutes);
  assert.match(E.orderFit(v,{...o,adr:true}),/ADR.*trajekt/);
});
test('doplnený trh obsahuje zahraničné regióny a platné trasy, staré ponuky sa nemenia',()=>{
  const {E,S,D}=fixture();const intl=S.market.orders.filter(o=>o.intl);
  assert.equal(intl.length,72);
  assert.ok(new Set(intl.flatMap(o=>o.cc)).size>=19);
  for(const o of intl){
    assert.ok(o.cc.every(cc=>D.COUNTRIES[cc]));
    assert.equal(o.km,Math.round(E.route(o.from,o.to).len));
    if(o.ferry){assert.ok(E.route(o.from,o.to).ferries.length);assert.ok(!o.adr&&!o.flex);}
  }
  const offer=JSON.stringify(intl[0]),money=S.money;
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));
  assert.equal(E.S.money,money);assert.equal(JSON.stringify(E.S.market.orders.find(o=>o.id===intl[0].id)),offer);
});
