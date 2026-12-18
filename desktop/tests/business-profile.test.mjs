import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const root=new URL('../app/game/js/',import.meta.url);
function fixture(){
  const math=Object.create(Math);let seed=123456;
  math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js']) vm.runInContext(readFileSync(new URL(f,root),'utf8'),c);
  const E=c.window.ENGINE,D=c.window.DATA;
  const start=(pack,diff='normalna',career='career')=>E.newState({id:'profile-test'},{name:'Test',hq:'PO',ico:'12345678'},pack,diff,career);
  return {E,D,start};
}
test('podnikateľské štarty – stabilné pôvodné ID, zdroje, kapitál a režim',()=>{
  const {E,D,start}=fixture();
  assert.deepEqual(Array.from(D.START_PACKS,p=>p.id),['kurier','naklad','stavby','prazdna','materialy','autobusy','zeleznica','lokalstav']);
  for(const pack of D.START_PACKS)for(const d of Object.keys(E.DIFF)){
    const S=start(pack,d);
    assert.equal(S.company.sector,pack.sector);
    assert.equal(S.company.startProfile,pack.id);
    assert.equal(S.v,2);
    assert.equal(S.money,E.starterCapital(pack,d).available);
    assert.equal(S.vehicles.length+S.trailers.length+S.machines.length,pack.items.length);
    assert.equal(S.staff.length,pack.staff.length);
    assert.equal(S.career.free,false);
    assert.equal(S.hist.at(-1).bal,S.money);
    assert.equal(!!S.sandbox,false);
  }
  const free=start(D.START_PACKS[2],'normalna','free');
  assert.equal(free.career.free,true);
  assert.equal(E.unlocked('mkd'),true);
});
test('výrobný štart investuje raz, produkuje a umožňuje tržbu',()=>{
  const {E,D,start}=fixture();
  const S=start(D.START_PACKS.find(p=>p.id==='materialy'),'tazka');
  assert.equal(S.money,80000);
  assert.equal(S.materials.owned.length,1);
  const f=S.materials.owned[0];
  assert.equal(f.type,'quarry');assert.equal(f.city,'PO');assert.equal(f.product,'stone32');
  assert.equal(f.investment,D.FACILITY_TYPES.quarry.price);
  assert.equal(S.ledger.filter(l=>l.cat==='investicie-materialy').length,1);
  assert.ok(S.vehicles[0].drv);
  for(let i=0;i<60;i++)E.step();
  assert.ok(E.siteInfo(f).total>0);
  const money=S.money;
  assert.equal(E.sellMaterial(f.id,'stone32',10),'');
  assert.ok(S.money>money);
  const saved=JSON.parse(JSON.stringify(S));
  E.S=E.migrate(saved);
  assert.equal(E.S.company.sector,'industry');assert.equal(E.S.money,saved.money);
  assert.equal(E.S.materials.owned.length,1);
  assert.equal(E.S.ledger.filter(l=>l.cat==='investicie-materialy').length,1);
});
test('staré uloženie – univerzálny profil, bez nových darov a s pôvodným majetkom',()=>{
  const {E,D,start}=fixture();
  const S=start(D.START_PACKS[1]);
  delete S.company.sector;delete S.company.startProfile;
  const old=JSON.parse(JSON.stringify(S));
  const balance=old.money,assets=old.vehicles.map(x=>x.id),staff=old.staff.map(x=>x.id),ledger=JSON.stringify(old.ledger);
  E.S=E.migrate(old);
  assert.equal(E.S.company.sector,'general');
  assert.equal(E.S.company.startProfile,undefined);
  assert.equal(E.S.money,balance);
  assert.deepEqual(E.S.vehicles.map(x=>x.id),assets);
  assert.deepEqual(E.S.staff.map(x=>x.id),staff);
  assert.equal(JSON.stringify(E.S.ledger),ledger);
  assert.equal(D.businessSector('passenger'),'passenger');
  assert.equal(D.businessSector('constructor'),'general');
});
test('neplatný priemyselný kapitál alebo sídlo neprepíše aktívnu hru',()=>{
  const {E,D,start}=fixture();
  const S=start(D.START_PACKS[1]);
  const pack=D.START_PACKS.find(p=>p.id==='materialy');
  assert.throws(()=>E.newState({id:'bad'},{name:'Bad',hq:'PO'},{...pack,money:1},'tazka'),/kapitál/);
  assert.equal(E.S,S);
  assert.throws(()=>E.newState({id:'bad'},{name:'Bad',hq:'invalid'},pack,'normalna'),/slovenské mesto/);
  assert.equal(E.S,S);
});
test('formulár založenia – osem funkčných volieb, prepočet a založenie materiálovej firmy',()=>{
  const {E,D}=fixture();
  const ui=readFileSync(new URL('ui.js',root),'utf8');
  const handlers={},rootEl={innerHTML:''},error={textContent:''},capital={};
  const fields={'#root':rootEl,'#onbf':{addEventListener:(event,handler)=>handlers[event]=handler},'#o-err':error,
    '#o-name':{value:'Industry test'},'#o-form':{value:'s.r.o.'},'#o-hq':{value:'PO'},'#o-ico':{value:'12345678'}};
  const selected={'input[name=pack]:checked':{value:'materialy'},'input[name=diff]:checked':{value:'tazka'},'input[name=mode]:checked':{value:'career'}};
  let saved=false,started=false;
  const c=vm.createContext({E,D,USER:{id:'ui-test',name:'Test'},document:{querySelector:q=>selected[q]},
    $:q=>fields[q]||(capital[q]??={}), BRAND:'European Industry Simulator',
    esc:String,eur:n=>n+' €',cityOptions:()=>'<option value="PO">Prešov</option>',navigator:{webdriver:true},
    location:{hash:''},saveGame:()=>{saved=true;},startApp:()=>{started=true;},toast:()=>{},
    focusOf:s=>D.BUSINESS_SECTORS[s.company.sector]});
  vm.runInContext(ui.slice(ui.indexOf('function renderOnboard('),ui.indexOf('/* ---------- aplikácia ---------- */')),c);
  c.renderOnboard();
  assert.equal((rootEl.innerHTML.match(/name="pack"/g)||[]).length,8);
  assert.match(rootEl.innerHTML,/Mestská autobusová doprava/);
  assert.match(rootEl.innerHTML,/320000 € na účte/);
  handlers.change({target:{name:'diff',value:'tazka'}});
  assert.equal(capital['#onbf [data-capital="materialy"]'].textContent,'80000 € na účte');
  handlers.submit({preventDefault(){}});
  assert.equal(error.textContent,'');
  assert.equal(E.S.company.sector,'industry');assert.equal(E.S.money,80000);
  assert.equal(E.S.materials.owned.length,1);
  assert.ok(saved&&started);
});

