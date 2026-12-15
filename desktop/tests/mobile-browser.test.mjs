import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, extname, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const candidates = [process.env.CHROME_BIN, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].filter(Boolean);
const chrome = candidates.find(bin => spawnSync(bin, ['--version'], {encoding:'utf8',timeout:3000}).status === 0);
const root = fileURLToPath(new URL('../app/game/', import.meta.url));
const seed = `
const user = {id:'mobile-test', name:'Test Dispečer', email:'test@example.invalid'};
const E = window.ENGINE, D = window.DATA;
const s = E.newState(user, {name:'Stavebná doprava – test', hq:'ZA', ico:'12345678'}, {...D.START_PACKS[1],items:[...D.START_PACKS[1].items,['jcb-3cx'],['man-tgs-41']],staff:[...D.START_PACKS[1].staff,['operator',['B','STROJ']],['driver',['B','C1','C']]]}, 'normalna', 'free');
s.speed = 0; s.tut = {done:true}; s.settings.evPopup = false; s.events = [];
s.settings.seenVer = null;
const truck=s.vehicles[0], payload=E.equipOf(truck).eq[0];
s.market.orders.push({id:s.nid++,title:'Testovacia spiatočná jazda',cargo:'test',eq:payload,w:1,from:'ZA',to:'TN',km:Math.round(E.km('ZA','TN')),pay:5000,cls:'tractor',dh:48,exp:s.t+500,client:'Test',payer:'A',terms:14});

const k = 'plocha';
const p = E.buildProject(k, 'ZA');
p.price = p.est * 1.3; p.client = 'Testovací zákazník'; p.days = 20;
s.market.projects.push(p); E.acceptProject(p.id);
const pub=E.buildProject('obchvat','PO');
Object.assign(pub,{status:'active',price:Math.ceil(pub.est*1.35),client:'Test verejná zákazka',no:'VO-test',accepted:s.t,deadline:s.t+90*1440,billed:0});
pub.phases[0].done=pub.phases[0].qty/2;s.projects.push(pub);
const opened=E.buildProject('cesta3','PO');
Object.assign(opened,{status:'done',price:opened.est*1.2,billed:opened.est*1.2,client:'Test',done:s.t});
opened.phases.forEach(ph=>ph.done=ph.qty);s.projects.push(opened);

localStorage.setItem('dsk2.accounts', JSON.stringify([user]));
localStorage.setItem('dsk2.session', user.id);
localStorage.setItem('dsk2.save.' + user.id, JSON.stringify(s));
`;
const types = {'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
async function until(fn, timeout=25000) {
  const end = Date.now()+timeout;
  while (Date.now()<end) { const result=await fn(); if(result) return result; await sleep(100); }
  throw new Error('Časový limit mobilného testu');
}

test('skutočný Chromium: telefón, tablet, krajina aj desktop – navigácia, projekty, mapa, dialógy', {skip:!chrome && 'Chrome/Chromium nie je nainštalovaný', timeout:150000}, async t => {
  const profile = mkdtempSync(join(tmpdir(),'dsk-mobile-'));
  const server = createServer((req,res) => {
    try {
      const path = new URL(req.url,'http://127.0.0.1').pathname;
      if (path === '/__seed.js') { res.setHeader('content-type',types['.js']); res.end(seed); return; }
      const filename = resolve(root, '.' + (path === '/' ? '/index.html' : path));
      if (!filename.startsWith(resolve(root)+sep)) { res.writeHead(403).end(); return; }
      let body = readFileSync(filename);
      if (path === '/' || path === '/index.html') body = body.toString().replace('<script src="js/ui.js">','<script src="/__seed.js"></script><script src="js/ui.js">');
      res.setHeader('content-type',types[extname(filename)] || 'application/octet-stream'); res.end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>server.closeAllConnections());
  t.after(()=>server.close());
  const proc=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking','--enable-automation','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
  t.after(async()=>{
    // Chromium can still flush its profile from child processes after SIGTERM.
    // Wait for the process to exit before removing its temporary directory.
    if(proc.exitCode===null && proc.signalCode===null) {
      proc.kill();
      await until(()=>proc.exitCode!==null || proc.signalCode!==null,5000).catch(()=>proc.kill('SIGKILL'));
    }
    await sleep(500);
    rmSync(profile,{recursive:true,force:true,maxRetries:15,retryDelay:200});
  });
  const portfile=join(profile,'DevToolsActivePort');
  await until(()=>existsSync(portfile),10000);
  const port=readFileSync(portfile,'utf8').split('\n')[0];
  const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  const ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
  const pending=new Map(), errors=[]; let seq=0;
  ws.addEventListener('message', e=>{
    const m=JSON.parse(e.data);
    if(m.id && pending.has(m.id)) { const [ok,no]=pending.get(m.id);pending.delete(m.id);m.error?no(Error(m.error.message)):ok(m.result); }
    if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  });
  await new Promise((ok,no)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',no,{once:true});});
  t.after(()=>ws.close());
  const cdp=(method,params={})=>new Promise((ok,no)=>{const id=++seq;pending.set(id,[ok,no]);ws.send(JSON.stringify({id,method,params}));});
  const ev=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);return r.result.value;};
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  const resize=(w,h)=>cdp('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});
  await resize(390,844);
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/'});
  await until(()=>ev("!!document.querySelector('#ld-win')"));
  await ev("document.querySelector('#ld-win').click()");
  await until(()=>ev("!!document.querySelector('#more-nav') && !document.querySelector('#loader')"));
  const go=async route=>{await ev('location.hash='+JSON.stringify(route)); await until(()=>ev('document.querySelector("#bnav [data-bn='+route+']")?.classList.contains("on") || document.querySelector("#nav a.on")?.getAttribute("href")==="#'+route+'"')); await sleep(100);};
  const bounds=()=>ev("({width:innerWidth,scroll:document.documentElement.scrollWidth,nav:document.querySelector('#bnav').getBoundingClientRect().height,buttons:[...document.querySelectorAll('#spd button')].map(e=>e.getBoundingClientRect().width)})");
  for(const [w,h] of [[320,680],[390,844],[800,1100],[915,420]]) {
    await resize(w,h); await sleep(160);
    const b=await bounds();assert.ok(b.nav>=50,JSON.stringify(b));assert.ok(b.scroll<=w+1,JSON.stringify(b));assert.ok(b.buttons.every(x=>x>=40),JSON.stringify(b));
    await go('projekty');
    assert.equal(await ev("!!document.querySelector('.project-card')"),true);
    assert.ok(await ev("document.querySelector('.project-card').getBoundingClientRect().right <= innerWidth+1"));
    assert.ok(await ev("document.querySelector('.earthwork').innerText.includes('Bilancia zeminy')"));
    if(w===390) {
      await ev("document.querySelector('[data-a=p-settings]').click()");
      assert.ok(await ev("document.querySelector('#proj-shift') && !document.querySelector('#modal').hidden"));
      await ev("(()=>{const s=document.querySelector('#proj-shift');s.value='extended';s.dispatchEvent(new Event('change',{bubbles:true}));const d=document.querySelector('#proj-distance');d.value='22';d.dispatchEvent(new Event('change',{bubbles:true}));})()");
      await ev("document.querySelector('[data-a=ps-save]').click()");
      assert.ok(await ev("document.querySelector('#modal').hidden"));
      assert.ok(await ev("document.querySelector('.earthwork').innerText.includes('06:00 – 18:00') && document.querySelector('.earthwork').innerText.includes('22')"));
      await ev("document.querySelector('[data-a=p-source]').click()");
      assert.ok(await ev("!!document.querySelector('#source-choice')"));
      await ev("(()=>{const s=document.querySelector('#source-choice');s.value='-105:stone32';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      await ev("document.querySelector('[data-a=src-save]').click()");
      assert.ok(await ev("document.querySelector('.project-card').innerText.includes('Sedlice') && document.querySelector('#modal').hidden"));
      await ev("document.querySelector('[data-a=p-settings]').click()");
      await ev("(()=>{const s=document.querySelector('#proj-dest');s.value='-127';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      await ev("document.querySelector('[data-a=ps-save]').click()");
      assert.ok(await ev("document.querySelector('.earthwork').innerText.includes('Kamenná') && document.querySelector('#modal').hidden"));
      const units=await ev("(()=>{const E=ENGINE,p=E.S.projects.find(x=>x.status==='active'),m=E.S.machines[0],v=E.S.vehicles.find(v=>v.cat==='tipper');const a=E.ownDig(p.id,0,{mid:m.id,opId:m.op,transport:{method:'external'}}),b=E.ownHaul(p.id,1,[{vid:v.id,did:v.drv}]);for(let i=0;i<20&&v.status!=='site';i++)E.step();return {a,b,m:m.id,v:v.id,p:p.id};})()");
      assert.equal(units.a,'');assert.equal(units.b,'');
      await go('materialy');await go('projekty');
      assert.ok(await ev("document.querySelectorAll('[data-a=p-remove-resource]').length===2 && document.documentElement.scrollWidth<=innerWidth+1"));
      for(const id of [units.m,units.v]){
        await ev(`document.querySelector('[data-a=p-remove-resource][data-id="${id}"]').click()`);
        assert.ok(await ev("!document.querySelector('#modal').hidden && document.querySelector('#modal').innerText.includes('Odobrať zo stavby') && document.documentElement.scrollWidth<=innerWidth+1"));
        await ev("document.querySelector('[data-a=m-ok]').click()");
        assert.ok(await ev(`!(ENGINE.MA(${id})||ENGINE.V(${id})).proj && !document.querySelector('[data-a=p-remove-resource][data-id="${id}"]')`));
      }
      await ev("(()=>{const p=ENGINE.S.projects.find(x=>x.status==='active'),i=p.phases.find(x=>x.k==='build').i;[...document.querySelectorAll('[data-a=p-sub]')].find(x=>+x.dataset.i===i).click();})()");
      assert.ok(await ev("!!document.querySelector('.sub-negotiation') && document.querySelectorAll('.sub-offer').length>=5 && document.querySelector('#modal').innerText.includes('vopred') && document.documentElement.scrollWidth<=innerWidth+1"));
      const sb=await ev("(()=>{const p=ENGINE.S.projects.find(x=>x.status==='active'),i=p.phases.find(x=>x.k==='build').i,id=document.querySelector('input[name=sub-partner]:checked').value,q=ENGINE.subOffers(p.id,i).find(x=>x.id===id);return {p:p.id,i,id,price:q.price,cash:ENGINE.S.money,due:ENGINE.projectSubDue(p)};})()");
      await ev(`(()=>{const el=document.querySelector('#sub-counter');el.value=${sb.price-1};el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
      await ev("document.querySelector('[data-a=sub-negotiate]').click()");
      assert.ok(await ev("!!document.querySelector('.sub-feedback') && document.querySelector('#modal').innerText.includes('1/3')"));
      assert.equal(await ev("ENGINE.S.money"),sb.cash);
      await ev("document.querySelector('[data-a=sub-order]').click()");
      assert.ok(await ev(`document.querySelector('#modal').hidden && ENGINE.P_(${sb.p}).phases[${sb.i}].subContract?.partner===${JSON.stringify(sb.id)} && ENGINE.P_(${sb.p}).phases[${sb.i}].subContract.started===null`));
      assert.equal(await ev("ENGINE.S.money"),sb.cash);
      await ev("document.querySelector('[data-a=tab][data-g=projekty][data-v=partneri]').click()");
      assert.ok(await ev("document.querySelectorAll('.sub-partner-card').length===12 && document.documentElement.scrollWidth<=innerWidth+1"));
      await ev("document.querySelector('[data-a=tab][data-g=projekty][data-v=aktivne]').click()");
      await ev("document.querySelector('[data-a=p-bill]').click()");
      assert.ok(await ev("!!document.querySelector('#public-bill') && !!document.querySelector('#amend-days') && document.documentElement.scrollWidth<=innerWidth+1"));
      const pf=await ev("(()=>{const p=ENGINE.S.projects.find(x=>x.no==='VO-test');return {id:p.id,cash:ENGINE.S.money,amt:ENGINE.publicProjectFinance(p).available}})()");
      assert.ok(pf.amt>0);
      await ev("document.querySelector('[data-a=public-issue]').click()");
      assert.ok(await ev(`ENGINE.S.recv.some(i=>i.projectId===${pf.id}) && ENGINE.S.money===${pf.cash}`));
      await ev("(()=>{const i=document.querySelector('#amend-reason');i.value='Naviac práce na podloží';i.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-a=amend-send]').click()})()");
      assert.ok(await ev(`ENGINE.P_(${pf.id}).publicContract.amendments[0].status==='pending'`));
      await ev("document.querySelector('#modal [data-a=mclose]').click()");
      await ev("document.querySelector('[data-a=tab][data-g=projekty][data-v=infrastruktura]').click()");
      assert.ok(await ev("!!document.querySelector('[data-a=road-focus]')"));
      await ev("document.querySelector('[data-a=tab][data-g=projekty][data-v=aktivne]').click()");
      await go('materialy');
      assert.equal(await ev("document.querySelectorAll('.fac-card').length"),30);
      assert.ok(await ev("document.documentElement.scrollWidth <= innerWidth+1"));
      await ev("(()=>{const s=document.querySelector('#fac-type');s.value='quarry';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      assert.equal(await ev("document.querySelectorAll('.fac-card').length"),13);
      await ev("document.querySelector('.fac-card [data-a=fac-focus]').click()");
      await until(()=>ev("location.hash==='#mapa' && document.querySelector('#mapF')?.value==='facilities'"));
      assert.equal(await ev("document.querySelectorAll('.unitrow[data-k=facility]').length"),30);
      assert.equal(await ev("document.querySelectorAll('.m-site.facility').length"),30);
      assert.ok(await ev("document.querySelectorAll('.m-open-road').length>=1"));
      await ev("document.querySelector('[data-a=mapclear]').click()");
      await ev("(()=>{const s=document.querySelector('#mapF');s.value='all';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      await go('dispecing');
      await ev("document.querySelector('[data-g=dispecing][data-v=vytazenie]').click()");
      assert.ok(await ev("!!document.querySelector('.dispatch-board') && document.documentElement.scrollWidth <= innerWidth+1"));
      await ev("(()=>{const s=document.querySelector('#au-strategy');s.value='profit';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      assert.equal(await ev("ENGINE.S.auto.strategy"),'profit');
      assert.ok(await ev("!!document.querySelector('.dispatch-reject')"));
      await ev("document.querySelector('.dispatch-reject summary').click()");
      assert.equal(await ev("document.querySelector('.dispatch-reject').open"),true);
      await ev("(()=>{const s=document.querySelector('#au-strategy');s.value='utilization';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      assert.equal(await ev("document.querySelector('.dispatch-reject').open"),true);
      assert.ok(await ev("!!document.querySelector('[data-a=dispatch-order]')"));
      const target=await ev("(()=>{const e=document.querySelector('[data-a=dispatch-order]');return {vid:e.dataset.vid,did:e.dataset.did};})()");
      await ev("document.querySelector('[data-a=dispatch-order]').click()");
      assert.equal(await ev("document.querySelector('[name=veh]:checked').value"),target.vid);
      assert.equal(await ev("document.querySelector('#m-drv').value"),target.did);
      await ev("document.querySelector('[data-a=mclose]').click()");
      await ev("(()=>{const s=document.querySelector('#dispatch-days');s.value='7';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      assert.equal(await ev("document.querySelector('#dispatch-days').value"),'7');
      await go('zakazky');
      assert.ok(await ev("!!document.querySelector('#fgroup') && document.querySelectorAll('button[data-a=order]').length<=36 && document.documentElement.scrollWidth<=innerWidth+1"));
      await ev("document.querySelector('.cargo-pages [data-a=cargo-page][data-v=\"1\"]').click()");
      assert.ok(await ev("document.querySelector('.cargo-pages').innerText.includes('37–')"));
      await ev("(()=>{const s=document.querySelector('#fgroup');s.value='building';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      assert.ok(await ev("document.querySelectorAll('button[data-a=order]').length>0 && [...document.querySelectorAll('button[data-a=order]')].every(b=>ENGINE.freightGroup(ENGINE.S.market.orders.find(o=>o.id===+b.dataset.id))==='building')"));
      await ev("document.querySelector('[data-a=tab][data-g=zakazky][data-v=mkd]').click()");
      await ev("(()=>{const s=document.querySelector('#fcargodir');s.value='import';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      assert.ok(await ev("document.querySelectorAll('button[data-a=order]').length>0 && [...document.querySelectorAll('button[data-a=order]')].every(b=>ENGINE.S.market.orders.find(o=>o.id===+b.dataset.id).cc[1]==='SK')"));
      await ev("document.querySelector('[data-a=tab][data-g=zakazky][data-v=prepravy]').click()");
      assert.ok(await ev("document.querySelector('#fgroup').value==='' && document.documentElement.scrollWidth<=innerWidth+1"));
      await ev("document.querySelector('[data-a=tab][data-g=zakazky][data-v=zmluvy]').click()");
      assert.ok(await ev("!!document.querySelector('.log-board') && document.querySelectorAll('button[data-a=c-accept]').length>=20 && document.documentElement.scrollWidth<=innerWidth+1"));
      await ev("(()=>{const s=document.querySelector('#log-type');s.value='plant';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      assert.ok(await ev("[...document.querySelectorAll('button[data-a=c-accept]')].every(b=>ENGINE.S.market.contracts.find(c=>c.id===+b.dataset.id).type==='plant')"));
      await ev("(()=>{const c=ENGINE.S.market.contracts.find(c=>c.type==='plant'&&c.shift==='one');[...document.querySelectorAll('button[data-a=c-accept]')].find(x=>+x.dataset.id===c.id).click();})()");
      assert.ok(await ev("!!document.querySelector('.log-route') && !!document.querySelector('#log-v-0')?.value && !!document.querySelector('#log-d-0-0')?.value && document.documentElement.scrollWidth<=innerWidth+1"));
      assert.ok(await ev("!!document.querySelector('[data-a=log-fill]') && !!document.querySelector('.log-procure-note')"));
      const prev=await ev("({vid:document.querySelector('#log-v-0').value,driver:document.querySelector('#log-d-0-0').value,cash:ENGINE.S.money,assets:ENGINE.S.vehicles.length,staff:ENGINE.S.staff.length})");
      await ev(`(()=>{const el=document.querySelector('#log-v-0');el.value=[...el.options].find(x=>x.value.startsWith('lease:')).value;el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
      await ev("(()=>{const el=document.querySelector('#log-d-0-0');el.value='hire';el.dispatchEvent(new Event('change',{bubbles:true}));})()");
      assert.ok(await ev("!!document.querySelector('.log-procure-item') && document.querySelector('#log-d-0-0').value==='hire' && document.querySelector('#modal').innerText.includes('Nové fixné výdavky mesačne') && document.documentElement.scrollWidth<=innerWidth+1"));
      assert.deepEqual(await ev("({cash:ENGINE.S.money,assets:ENGINE.S.vehicles.length,staff:ENGINE.S.staff.length})"),{cash:prev.cash,assets:prev.assets,staff:prev.staff});
      await ev(`(()=>{const el=document.querySelector('#log-v-0');el.value=${JSON.stringify(prev.vid)};el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
      await ev(`(()=>{const el=document.querySelector('#log-d-0-0');el.value=${JSON.stringify(prev.driver)};el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
      await ev("document.querySelector('[data-a=log-confirm]').click()");
      assert.ok(await ev("document.querySelector('#modal').hidden && !!document.querySelector('.log-card') && ENGINE.S.contracts.some(c=>c.dedicated&&c.status==='active')"));
      await go('kalendar');
      assert.ok(await ev("[...document.querySelectorAll('.cal-event')].some(x=>x.innerText.includes('Zmluvná zmena')) && document.documentElement.scrollWidth<=innerWidth+1"));
      await go('zakazky');
      await ev("document.querySelector('.log-card [data-a=c-cancel]').click()");
      await ev("document.querySelector('[data-a=m-ok]').click()");
      assert.ok(await ev("document.querySelector('#modal').hidden && !ENGINE.S.contracts.some(c=>c.dedicated&&c.status==='active')"));
      await ev("document.querySelector('[data-a=tab][data-g=zakazky][data-v=vk]').click()");
      assert.ok(await ev("!!document.querySelector('.log-board') && document.querySelectorAll('button[data-a=rfq]').length===5"));
      await ev("document.querySelector('button[data-a=rfq]').click()");
      assert.ok(await ev("!!document.querySelector('#log-bid') && !!document.querySelector('.log-route') && document.documentElement.scrollWidth<=innerWidth+1"));
      await ev("document.querySelector('[data-a=mclose]').click()");
      await ev("document.querySelector('[data-a=tab][data-g=zakazky][data-v=prepravy]').click()");
      await go('kalendar');
      assert.equal(await ev("document.querySelectorAll('.cal-day').length"),1);
      assert.ok(await ev("document.documentElement.scrollWidth <= innerWidth+1"));
      await ev("document.querySelector('[data-a=cal-new]').click()");
      await ev("(()=>{const s=document.querySelector('#cal-kind');s.value='block';s.dispatchEvent(new Event('change',{bubbles:true}));const n=document.querySelector('#cal-note');n.value='Rezerva pre servis';n.dispatchEvent(new Event('change',{bubbles:true}));})()");
      assert.ok(await ev("!!document.querySelector('#cal-resource') && !!document.querySelector('#cal-start')"));
      await ev("document.querySelector('[data-a=cal-save]').click()");
      assert.ok(await ev("document.querySelector('#modal').hidden && !!document.querySelector('.cal-event')"));
      await ev("document.querySelector('[data-a=cal-mode][data-v=week]').click()");
      assert.equal(await ev("document.querySelectorAll('.cal-day').length"),7);
      assert.ok(await ev("document.documentElement.scrollWidth <= innerWidth+1"));
      await ev("document.querySelector('[data-a=cal-new]').click()");
      await ev("(()=>{const s=document.querySelector('#cal-kind');s.value='block';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      await ev("document.querySelector('[data-a=cal-save]').click()");
      assert.ok(await ev("!document.querySelector('#modal').hidden && document.querySelector('#merr').innerText.includes('Konflikt')"));
      await ev("document.querySelector('[data-a=mclose]').click()");
      await ev("document.querySelector('.cal-event [data-a=cal-edit]').click()");
      await ev("(()=>{const s=document.querySelector('#cal-hours');s.value='2';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      await ev("document.querySelector('[data-a=cal-save]').click()");
      assert.ok(await ev("document.querySelector('#modal').hidden"));
      await ev("document.querySelector('.cal-event [data-a=cal-cancel]').click()");
      await ev("document.querySelector('[data-a=m-ok]').click()");
      assert.ok(await ev("!!document.querySelector('.cal-event.cancelled')"));
      await go('dielna');
      assert.ok(await ev("document.querySelector('[data-a=d-svc]') && document.documentElement.scrollWidth <= innerWidth+1"));
      await ev("document.querySelector('[data-a=tab][data-g=dielna][data-v=diag]').click()");
      assert.ok(await ev("document.body.innerText.includes('Diagnostika techniky') && !!document.querySelector('[data-a=work-diag-plan]') && document.documentElement.scrollWidth <= innerWidth+1"));
      await ev("document.querySelector('[data-a=work-diag-plan]').click()");
      assert.ok(await ev("!!document.querySelector('#cal-service-city') && !!document.querySelector('#cal-maint-task')"));
      await ev("document.querySelector('[data-a=mclose]').click()");
      await ev("document.querySelector('[data-a=work-tab][data-v=partneri]').click()");
      assert.equal(await ev("document.querySelectorAll('.work-partner').length"),6);
      assert.ok(await ev("document.documentElement.scrollWidth <= innerWidth+1"));
      await ev("document.querySelector('[data-a=work-prefer][data-id=pneu-fleet]').click()");
      assert.ok(await ev("document.querySelector('[data-a=work-prefer][data-id=local]')"));
      await ev("document.querySelector('[data-a=work-partner][data-id=part-fleet]').click()");
      assert.ok(await ev("document.querySelector('#work-product') && document.querySelector('#work-qty')"));
      await ev("(()=>{const n=document.querySelector('#work-qty');n.value='3';n.dispatchEvent(new Event('change',{bubbles:true}));})()");
      await ev("document.querySelector('[data-a=work-order]').click()");
      assert.ok(await ev("document.querySelector('#modal').hidden"));
      await ev("document.querySelector('[data-a=work-tab][data-v=sklad]').click()");
      assert.ok(await ev("document.body.innerText.includes('Na ceste')"));
      await ev("document.querySelector('[data-a=tab][data-g=dielna][data-v=komponenty]').click()");
      assert.ok(await ev("document.querySelector('.work-component') && document.documentElement.scrollWidth <= innerWidth+1"));
      await ev("document.querySelector('.work-component [data-a=d-svc]').click()");
      assert.ok(await ev("!!document.querySelector('#work-task') && !!document.querySelector('#work-source')"));
      await ev("document.querySelector('[data-a=work-plan]').click()");
      assert.ok(await ev("!!document.querySelector('#cal-maint-task') && !!document.querySelector('#cal-maint-source')"));
      await ev("document.querySelector('[data-a=cal-save]').click()");
      assert.ok(await ev("document.querySelector('#modal').hidden"));
      await until(()=>ev("location.hash==='#kalendar' && !!document.querySelector('.cal-event.planned')"));
      assert.ok(await ev("(()=>{const E=ENGINE,x=E.calendarPlans().find(x=>x.kind==='service'&&x.status==='planned'),vid=+(x.keys.find(k=>k.startsWith('v:')).slice(2));const r=E.dispatchAdvice(vid).rejected;return (r.reserved?.n||0)+(r.home?.n||0)>0;})()"));

      await go('predajcovia');
      assert.equal(await ev("document.querySelectorAll('.dealer').length"),20);
      assert.ok(await ev("document.documentElement.scrollWidth <= innerWidth+1"));
      await ev("(()=>{const s=document.querySelector('#dealer-cat');s.value='machine';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      assert.ok(await ev("document.querySelectorAll('.dealer').length>=6 && document.querySelectorAll('.dealer').length<20"));
      await ev("document.querySelector('[data-a=dealer][data-id=d-mach-he]').click()");
      assert.ok(await ev("document.body.innerText.includes('Horný Zemplín StavTech') && !!document.querySelector('[data-a=buy]')"));
      await ev("document.querySelector('[data-a=buy]').click()");
      assert.ok(await ev("!document.querySelector('#modal').hidden && document.body.innerText.includes('Dodanie do sídla')"));
      await ev("document.querySelector('[data-a=mclose]').click()");
      await go('ekonomika');
      assert.ok(await ev("document.body.innerText.includes('Ekonomika zákaziek') && !!document.querySelector('#eco-kind') && document.documentElement.scrollWidth <= innerWidth+1"));
      await ev("document.querySelector('[data-a=eco-detail]').click()");
      assert.ok(await ev("!document.querySelector('#modal').hidden && document.querySelector('#modal').innerText.includes('Kalkulácia zákazky')"));
      await ev("document.querySelector('[data-a=mclose]').click()");
      await go('projekty');

    }
    const old=await ev("document.querySelector('[data-a=p-weekend]').getAttribute('aria-pressed')");
    await ev("document.querySelector('[data-a=p-weekend]').click()");
    assert.notEqual(await ev("document.querySelector('[data-a=p-weekend]').getAttribute('aria-pressed')"),old);
    await ev("document.querySelector('#more-nav').click()");
    assert.equal(await ev("document.querySelector('#side').inert"),false);
    assert.equal(await ev("document.querySelector('#nav-scrim').hidden"),false);
    await ev("document.querySelector('#nav-scrim').click()");
    assert.equal(await ev("document.querySelector('#side').inert"),true);
    await go('mapa');
    assert.ok(await ev("document.querySelector('#mapHost').getBoundingClientRect().height>=230"));
    await ev("document.querySelector('[data-a=map-jump][data-v=units]').click()");
    assert.ok(await ev("document.querySelector('#map-units').getBoundingClientRect().top<innerHeight"));
    await go('zakazky');
    assert.ok(await ev("!!document.querySelector('[data-a=order]')"));
    await ev("document.querySelector('[data-a=order]').click()");
    assert.equal(await ev("document.querySelector('#modal').hidden"),false);
    assert.ok(await ev("document.querySelector('#dlg').getBoundingClientRect().width<=innerWidth+1"));
    await ev("document.querySelector('#dlg [data-a=mclose]').click()");
    assert.equal(await ev("document.querySelector('#modal').hidden"),true);
  }
  await resize(1366,800); await until(()=>ev("innerWidth===1366 && !document.querySelector('#side').inert"));
  assert.equal(await ev("document.querySelector('#side').inert"),false);
  assert.equal(await ev("getComputedStyle(document.querySelector('#bnav')).display"),'none');
  await go('projekty');
  assert.ok(await ev("!!document.querySelector('.project-card')"));
  // Skutočný WebGL render, nie iba kontrola syntaxe/geometrie.
  const rendered=await ev(`(async()=>{
    await M3D.load(); if(!M3D.ok())throw Error('WebGL sa neinicializoval');
    const specs=[{cat:'tractor',id:'scania-r500',color:'#245d83',ini:'DSK',trl:{eq:['curtain']}},
      {cat:'tipper',color:'#536c7d'},{cat:'machine',cls:'excavator',id:'cat-example'}];
    const results=[];
    for(const spec of specs){
      const src=M3D.thumb(spec,320,200);if(!src)throw Error('Prázdny 3D náhľad');
      const img=new Image();img.src=src;await img.decode();
      const c=document.createElement('canvas');c.width=320;c.height=200;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
      const data=ctx.getImageData(0,0,320,200).data;let opaque=0;const colors=new Set();
      for(let i=0;i<data.length;i+=4)if(data[i+3]>180){opaque++;colors.add((data[i]>>3)*1024+(data[i+1]>>3)*32+(data[i+2]>>3));}
      results.push({opaque,colors:colors.size});
    }return results;
  })()`);
  assert.ok(rendered.every(x=>x.opaque>1500 && x.colors>20),JSON.stringify(rendered));
  await ev(`(()=>{
    const T=M3D.h().T,Orig=T.WebGLRenderer;
    window.__siteFrames=0;
    T.WebGLRenderer=class extends Orig{constructor(...a){super(...a);const render=this.render.bind(this);this.render=(...args)=>{render(...args);window.__siteFrames++;};}};
    const el=document.createElement('div');el.style.cssText='width:640px;height:370px;position:fixed;left:0;top:0;z-index:99999;background:#ddd';document.body.appendChild(el);
    const st={arch:'earth',color:'#345a7a',ini:'DSK',hour:12,wx:'jasno',dig:.55,haul:.20,build:0,paused:false,mats:{gravel:.45},actors:{digs:[{spec:{cat:'machine',cls:'excavator',id:'cat-example'},on:true},{spec:{cat:'machine',cls:'mini',id:'kubota-example'},on:true}],tippers:[{spec:{cat:'tipper',color:'#345a7a'},mode:'haul'}],tipOn:true}};
    const app=SITE3D.mount(el,()=>st); T.WebGLRenderer=Orig;
    if(!app)throw Error('3D stavenisko sa nenačítalo');window.__siteClean=()=>{app.destroy();el.remove();};
  })()`);
  await until(()=>ev('window.__siteFrames>=2'),30000);
  await ev('window.__siteClean()');
  assert.deepEqual(errors,[]);
});
