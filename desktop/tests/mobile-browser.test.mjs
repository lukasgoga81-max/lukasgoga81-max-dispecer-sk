import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve, extname, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const candidates = [process.env.CHROME_BIN, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].filter(Boolean);
const chrome = candidates.find(bin => spawnSync(bin, ['--version'], {encoding:'utf8',timeout:3000}).status === 0);
const root = fileURLToPath(new URL('../app/game/', import.meta.url));
const seed = `
if(location.search==='?onboard=1'){
  const user={id:'new-sector-test',name:'Nový hráč',email:'new@example.invalid'};
  localStorage.setItem('dsk2.accounts',JSON.stringify([user]));
  localStorage.setItem('dsk2.session',user.id);
  sessionStorage.setItem('dsk2.session',user.id);
  localStorage.removeItem('dsk2.save.'+user.id);
}else{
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
}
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
  const probe=createServer();
  await new Promise((ok,no)=>{probe.once('error',no);probe.listen(0,'127.0.0.1',ok);});
  const port=probe.address().port;
  await new Promise((ok,no)=>probe.close(e=>e?no(e):ok()));
  const proc=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking','--enable-automation','--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port,'--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','about:blank'],{stdio:['ignore','ignore','pipe']});
  let chromeStderr='',launchError=null;
  proc.stderr.on('data',d=>{chromeStderr=(chromeStderr+d.toString()).slice(-8000);});
  proc.once('error',e=>{launchError=e;});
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
  let page;
  try {
    page=await until(async()=>{
      if(launchError||proc.exitCode!==null||proc.signalCode!==null)throw new Error('Chromium predčasne skončil.');
      try {
        const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(1000)})).json();
        return pages.find(p=>p.type==='page'&&p.webSocketDebuggerUrl);
      } catch { return false; }
    },30000);
  } catch(e) {
    throw new Error('Chromium nespustil DevTools: '+String(launchError||e)+'; exit='+proc.exitCode+'; stderr='+chromeStderr);
  }
  const ws=new WebSocket(page.webSocketDebuggerUrl);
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
      await ev("document.querySelector('[data-a=crew-stages]').click()");
      assert.ok(await ev("document.querySelector('#modal').innerText.includes('Technologický plán') && document.querySelector('#modal').innerText.includes('Vhodná technika') && document.querySelector('#dlg').getBoundingClientRect().width<=innerWidth+1"));
      await ev("document.querySelector('#modal [data-a=mclose]').click()");
      await ev("document.querySelector('[data-a=eco-detail]').click()");
      assert.ok(await ev("document.querySelector('#modal').innerText.includes('Rozdiel oproti pôvodnému rozpočtu') && document.documentElement.scrollWidth<=innerWidth+1"));
      await ev("document.querySelector('#modal [data-a=mclose]').click()");
      const offerId=await ev("(()=>{const E=ENGINE,p=E.buildProject('plocha','ZA');Object.assign(p,{price:350000,client:'Kalkulácia test',days:30,exp:E.S.t+1000});E.S.market.projects.push(p);return p.id;})()");
      await ev("document.querySelector('[data-a=tab][data-g=projekty][data-v=ponuky]').click()");
      await ev(`document.querySelector('[data-a=p-accept][data-id="${offerId}"]').click()`);
      assert.ok(await ev("!!document.querySelector('#proj-scenario') && !!document.querySelector('#proj-margin') && !!document.querySelector('#proj-reserve') && document.documentElement.scrollWidth<=innerWidth+1"));
      await ev("(()=>{let s=document.querySelector('#proj-scenario');s.value='mixed';s.dispatchEvent(new Event('change',{bubbles:true}));s=document.querySelector('#proj-margin');s.value='20';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      assert.ok(await ev("document.querySelector('#proj-scenario').value==='mixed' && document.querySelector('#proj-margin').value==='20' && document.querySelector('#modal').innerText.includes('Odporúčaná minimálna cena')"));
      await ev("document.querySelector('#modal [data-a=mclose]').click()");
      await ev("document.querySelector('[data-a=tab][data-g=projekty][data-v=aktivne]').click()");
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
      // Konflikt v dialógu odvozu musí označiť EČV a umožniť opravu bez hádania.
      const blocked=await ev(`(()=>{const E=ENGINE,v=E.V(${units.v}),p=E.P_(${units.p}),ph=p.phases.find(x=>x.k==='haul');const r=E.saveCalendar({kind:'block',resource:'v:'+v.id,start:E.S.t+1,end:E.S.t+240,note:'Test rezervácie sklápača'});return {r,plate:v.plate,id:E.calendarPlans().at(-1).id,phase:ph.i};})()`);
      assert.equal(blocked.r,'');
      await ev(`[...document.querySelectorAll('[data-a=p-own]')].find(x=>+x.dataset.p===${units.p}&&+x.dataset.i===${blocked.phase}).click()`);
      assert.ok(await ev(`(()=>{const input=document.querySelector('input[name=ptip][value="${units.v}"]');return input.disabled&&!input.checked&&input.closest('.opts > div').innerText.includes(${JSON.stringify(blocked.plate)})&&input.closest('.opts > div').innerText.includes('Test rezervácie sklápača')&&!!document.querySelector('[data-a=ph-cal-edit]');})()`));
      await ev(`document.querySelector('[data-a=ph-cal-cancel][data-id="${blocked.id}"]').click()`);
      assert.equal(await ev(`ENGINE.calendarPlans().find(x=>x.id===${blocked.id}).status`),'planned');
      await ev(`document.querySelector('[data-a=ph-cal-cancel-confirm][data-id="${blocked.id}"]').click()`);
      assert.equal(await ev(`ENGINE.calendarPlans().find(x=>x.id===${blocked.id}).status`),'cancelled');
      assert.ok(await ev(`!document.querySelector('input[name=ptip][value="${units.v}"]').disabled`));
      await ev("document.querySelector('#modal [data-a=mclose]').click()");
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
      assert.equal(await ev("document.querySelectorAll('.fac-card').length"),33);
      assert.ok(await ev("document.documentElement.scrollWidth <= innerWidth+1"));
      await ev("(()=>{const s=document.querySelector('#fac-type');s.value='quarry';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      assert.equal(await ev("document.querySelectorAll('.fac-card').length"),13);
      await ev("document.querySelector('.fac-card [data-a=fac-focus]').click()");
      await until(()=>ev("location.hash==='#mapa' && document.querySelector('#mapF')?.value==='facilities'"));
      assert.equal(await ev("document.querySelectorAll('.unitrow[data-k=facility]').length"),33);
      assert.equal(await ev("document.querySelectorAll('.m-site.facility').length"),33);
      assert.ok(await ev("document.querySelectorAll('.m-open-road').length>=1"));
      await ev("document.querySelector('#mapHost [data-z=eu]').click()");
      assert.ok(await ev("document.querySelector('#mapHost svg.eu-overview') && document.querySelector('#mapHost .rferry').getAttribute('d').length>0 && document.querySelector('#map-city option[value=MT-MLA]') && document.querySelector('#map-city option[value=CY-NIC]')"));
      await ev("(()=>{const s=document.querySelector('#map-city');s.value='FI-HEL';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      assert.ok(await ev("document.querySelector('#mapHost .m-labels').textContent.includes('Helsinki') && document.documentElement.scrollWidth<=innerWidth+1"));
      await ev("document.querySelector('#mapHost [data-z=reset]').click()");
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
      // Diagnostika priamo v servisnom okne: poradie závad, zdravé diely skryté.
      const diagVid=await ev(`(()=>{const E=ENGINE,v=E.S.vehicles.find(v=>E.componentRows(v).some(r=>r.key==='turbo'));
        window.__diagRestore={id:v.id,components:JSON.parse(JSON.stringify(v.components)),svcAt:v.svcAt};
        v.svcAt=v.odo;for(const [k,c] of Object.entries(v.components)){c.used=0;c.at=v.odo;c.life=1;}
        for(const [k,w] of [['brakes',1.12],['turbo',.97],['electrical',.35]])v.components[k].used=DATA.CATS[v.cat].svc*E.COMP_DEFS[k].life*w;
        return v.id;})()`);
      await ev(`document.querySelector('[data-a=d-svc][data-id="${diagVid}"]').click()`);
      assert.ok(await ev("document.querySelector('#modal').innerText.includes('Vymeniť brzdovú sadu') && document.querySelector('.service-choice.selected').dataset.v==='brakes' && document.querySelector('.service-choice-list').firstElementChild.dataset.v==='brakes'"));
      assert.ok(await ev("document.querySelector('#modal').innerText.includes('Vymeniť sadu turba a sania') && !document.querySelector('[data-a=work-pick][data-v=electrical]') && document.querySelector('#dlg').getBoundingClientRect().width<=innerWidth+1"));
      await ev("document.querySelector('[data-a=work-show-all]').click()");
      await ev("document.querySelector('[data-a=work-pick][data-v=electrical]').click()");
      assert.ok(await ev("document.querySelector('#modal').innerText.includes('Preventívna výmena')"));
      await ev("document.querySelector('[data-a=work-all-plan]').click()");
      assert.ok(await ev("document.querySelector('#bundle-task-1').checked && document.querySelector('#modal').innerText.includes('Vymeniť sadu turba a sania')"));
      await ev("document.querySelector('[data-a=mclose]').click()");
      await ev("(()=>{const r=window.__diagRestore,v=ENGINE.V(r.id);v.components=r.components;v.svcAt=r.svcAt;delete window.__diagRestore;})()");
      await ev("document.querySelector('[data-a=tab][data-g=dielna][data-v=diag]').click()");
      assert.ok(await ev("document.body.innerText.includes('Diagnostika techniky') && !!document.querySelector('[data-a=work-diag-plan]') && document.documentElement.scrollWidth <= innerWidth+1"));
      await ev("document.querySelector('[data-a=work-diag-plan]').click()");
      assert.ok(await ev("!!document.querySelector('#cal-service-city') && !!document.querySelector('#cal-maint-task')"));
      await ev("document.querySelector('[data-a=mclose]').click()");
      await ev("document.querySelector('[data-a=work-bundle]').click()");
      assert.ok(await ev("!!document.querySelector('#bundle-start') && !!document.querySelector('#bundle-task-1') && document.documentElement.scrollWidth<=innerWidth+1"));
      await ev("(()=>{const e=document.querySelector('#bundle-task-1');e.checked=true;e.dispatchEvent(new Event('change',{bubbles:true}));const src=document.querySelector('#bundle-source-1');src.value='stock';src.dispatchEvent(new Event('change',{bubbles:true}));})()");
      assert.ok(await ev("document.querySelector('#modal').innerText.includes('Chýba diel v termíne')"));
      await ev("document.querySelector('[data-a=bundle-save]').click()");
      assert.ok(await ev("document.querySelector('#modal').hidden"));
      const bundle=await ev("(()=>{const E=ENGINE,p=E.calendarPlans().find(p=>p.kind==='service'&&p.task==='bundle');return {id:p.id,task:p.tasks.some(t=>t.task==='brakes'&&t.source==='stock'),missing:E.workshopShortages().length};})()");
      assert.ok(bundle.task&&bundle.missing>0);
      await ev("document.querySelector('[data-a=work-tab][data-v=listy]').click()");
      assert.ok(await ev("document.querySelector('.work-shortage') && document.body.innerText.includes('Servisné zákazkové listy') && document.documentElement.scrollWidth<=innerWidth+1"));
      await ev(`document.querySelector('[data-a=cal-edit][data-id="${bundle.id}"]').click()`);
      assert.ok(await ev("document.querySelector('#bundle-source-1').value==='stock'"));
      await ev("(()=>{const src=document.querySelector('#bundle-source-1');src.value='local';src.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-a=bundle-suggest]').click();})()");
      assert.ok(await ev("document.querySelector('#modal').innerText.includes('Voľný termín:')"));
      await ev("document.querySelector('[data-a=bundle-save]').click()");
      assert.ok(await ev("document.querySelector('#modal').hidden"));
      await ev(`document.querySelector('[data-a=cal-cancel][data-id="${bundle.id}"]').click()`);
      await ev("document.querySelector('[data-a=m-ok]').click()");
      assert.ok(await ev(`ENGINE.calendarPlans().find(x=>x.id===${bundle.id}).status==='cancelled'`));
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
      assert.ok(await ev("!!document.querySelector('.service-choice.selected') && !!document.querySelector('#work-source')"));
      await ev("document.querySelector('[data-a=work-plan]').click()");
      assert.ok(await ev("!!document.querySelector('#cal-maint-task') && !!document.querySelector('#cal-maint-source')"));
      await ev("document.querySelector('[data-a=cal-save]').click()");
      assert.ok(await ev("document.querySelector('#modal').hidden"));
      await until(()=>ev("location.hash==='#kalendar' && !!document.querySelector('.cal-event.planned')"));
      assert.ok(await ev("(()=>{const E=ENGINE,x=E.calendarPlans().find(x=>x.kind==='service'&&x.status==='planned'),vid=+(x.keys.find(k=>k.startsWith('v:')).slice(2));const r=E.dispatchAdvice(vid).rejected;return (r.reserved?.n||0)+(r.home?.n||0)>0;})()"));

      await go('predajcovia');
      assert.equal(await ev("document.querySelectorAll('.dealer').length"),await ev("DATA.DEALERS.length"));
      assert.ok(await ev("!!document.querySelector('[data-a=dealer][data-id=d-service-po]')"));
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
  // Skutočný dialóg predčasnej úhrady, zrušenie a potvrdenie na mobile.
  const leased=await ev(`(()=>{const E=window.ENGINE;E.S.money=500000;
    const err=E.buy('man-tgs-41',null,'lease','d-truck-po');if(err)throw Error(err);
    const l=E.S.leases.at(-1);return {id:l.id,ref:E.V(l.aid).plate,amount:E.leasePayoffQuote(l.id).amount,money:E.S.money};})()`);
  await resize(390,844);await go('financie');
  const leaseSelector='[data-a=lease-payoff][data-id="'+leased.id+'"]';
  assert.ok(await ev('document.body.innerText.includes('+JSON.stringify(leased.ref)+') && document.documentElement.scrollWidth<=innerWidth+1'));
  await ev('document.querySelector('+JSON.stringify(leaseSelector)+').click()');
  assert.ok(await ev("document.querySelector('#modal').innerText.includes('Predčasne splatiť leasing?') && document.querySelector('#dlg').getBoundingClientRect().width<=innerWidth+1"));
  await ev("document.querySelector('#modal [data-a=mclose]').click()");
  assert.equal(await ev('window.ENGINE.S.money'),leased.money);
  await ev('document.querySelector('+JSON.stringify(leaseSelector)+').click()');
  await ev("document.querySelector('#modal [data-a=m-ok]').click()");
  assert.ok(await ev('!document.querySelector('+JSON.stringify(leaseSelector)+') && document.querySelector("#modal").hidden'));
  assert.ok(Math.abs(await ev('window.ENGINE.S.money')-(leased.money-leased.amount))<.01);
  assert.equal(await ev('window.ENGINE.S.leases.find(l=>l.id==='+leased.id+').left'),0);
  // Skladník: nábor, nastavenia a skutočná automatická objednávka na mobilnom rozhraní.
  await go('dielna');
  await ev("document.querySelector('[data-a=tab][data-g=dielna][data-v=sklad]').click()");
  assert.ok(await ev("document.querySelector('.work-clerk').innerText.includes('Nenajatý') && document.documentElement.scrollWidth<=innerWidth+1"));
  await ev("document.querySelector('[data-a=clerk-recruit]').click()");
  await until(()=>ev("location.hash==='#zamestnanci' && !!document.querySelector('[data-a=advert][data-id=skladnik]')"));
  await ev("document.querySelector('[data-a=advert][data-id=skladnik]').click()");
  const clerkId=await ev("ENGINE.S.market.cand.find(p=>p.job==='skladnik').id");
  await ev(`document.querySelector('[data-a=hire][data-id="${clerkId}"]').click()`);
  assert.equal(await ev("ENGINE.officeN('skladnik')"),1);
  await go('dielna');
  assert.ok(await ev("document.querySelector('.work-clerk').innerText.includes('Aktívny')"));
  await ev("document.querySelector('[data-a=clerk-settings]').click()");
  assert.ok(await ev("!!document.querySelector('#clerk-limit') && document.querySelector('#dlg').getBoundingClientRect().width<=innerWidth+1"));
  await ev("document.querySelector('#clerk-diagnostics').checked=false;document.querySelector('#clerk-limit').value='5000';document.querySelector('#clerk-reserve').value='20000';document.querySelector('[data-a=clerk-save]').click()");
  assert.equal(await ev("ENGINE.warehouseClerkInfo().limit"),5000);
  assert.equal(await ev("ENGINE.warehouseClerkInfo().diagnostics"),false);
  await ev(`(()=>{const E=ENGINE,l=E.S.leases.find(l=>l.id===${leased.id}),v=E.V(l.aid);const err=E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'brakes',source:'auto',serviceCity:E.S.company.hq,start:E.S.t+3000,end:E.S.t+3600});if(err)throw Error(err);})()`);
  await ev("document.querySelector('[data-a=clerk-now]').click()");
  assert.ok(await ev(`ENGINE.S.workshop.orders.some(o=>o.placedBy===${clerkId}&&o.sku==='part:tipper:brakes') && document.querySelector('.work-clerk').innerText.includes('Posledná kontrola') && document.documentElement.scrollWidth<=innerWidth+1`));
  const orderCount=await ev("ENGINE.S.workshop.orders.filter(o=>o.placedBy).length");
  await ev("document.querySelector('[data-a=clerk-now]').click()");
  assert.equal(await ev("ENGINE.S.workshop.orders.filter(o=>o.placedBy).length"),orderCount);
  // Garážmajster: kompletné schválenie cez používateľské rozhranie pri rozlíšení telefónu.
  await go('dielna');
  await ev("document.querySelector('[data-a=tab][data-g=dielna][data-v=schvalenie]').click()");
  assert.ok(await ev("document.querySelector('.garage-card').innerText.includes('Nenajatý')"));
  await ev("document.querySelector('.garage-card [data-a=clerk-recruit]').click()");
  await until(()=>ev("location.hash==='#zamestnanci' && !!document.querySelector('[data-a=advert][data-id=garazmajster]')"));
  const resource=await ev(`(()=>{const E=ENGINE,v=E.S.vehicles.find(a=>a.cat==='tipper'&&a.id!==E.S.leases.find(l=>l.id===${leased.id}).aid);v.components.brakes.used=DATA.CATS[v.cat].svc*E.COMP_DEFS.brakes.life*.98;v.tyres.type='celorocne';return 'v:'+v.id;})()`);
  await ev("document.querySelector('[data-a=advert][data-id=garazmajster]').click()");
  const masterId=await ev("ENGINE.S.market.cand.find(p=>p.job==='garazmajster').id");
  await ev(`document.querySelector('[data-a=hire][data-id="${masterId}"]').click()`);
  assert.equal(await ev("ENGINE.officeN('garazmajster')"),1);
  await go('dielna');
  const reqId=await ev("ENGINE.garageInfo().requests.find(r=>r.status==='pending'&&r.resource==="+JSON.stringify(resource)+").id");
  const prePlans=await ev("ENGINE.calendarPlans().length"),preOrders=await ev("ENGINE.S.workshop.orders.length");
  await ev(`document.querySelector('[data-a=garage-review][data-id="${reqId}"]').click()`);
  assert.ok(await ev("!!document.querySelector('#garage-start') && document.querySelector('#dlg').getBoundingClientRect().width<=innerWidth+1"));
  assert.equal(await ev("ENGINE.calendarPlans().length"),prePlans);
  assert.equal(await ev("ENGINE.S.workshop.orders.length"),preOrders);
  await ev("document.querySelector('[data-a=garage-approve]').click()");
  assert.equal(await ev(`ENGINE.garageInfo().requests.find(r=>r.id===${reqId}).status`),'approved');
  assert.equal(await ev("ENGINE.calendarPlans().length"),prePlans+1);
  assert.ok(await ev("document.documentElement.scrollWidth<=innerWidth+1"));
  // Nová karta delegovania – zmena osoby a finančné nastavenia cez reálne UI.
  await go('zamestnanci');
  await ev("document.querySelector('[data-a=tab][data-g=zamestnanci][data-v=delegovanie]').click()");
  assert.ok(await ev("document.querySelector('#view').innerText.includes('Vedenie a delegovanie') && document.documentElement.scrollWidth<=innerWidth+1"));
  await ev(`document.querySelector('[data-a=mg-shift][data-id="${masterId}"]').click()`);
  await ev("document.querySelector('#mg-shift').value='night';document.querySelector('#modal [data-a=m-ok]').click()");
  assert.equal(await ev(`ENGINE.P(${masterId}).officeShift`),'night');
  await ev("document.querySelector('[data-a=mg-settings]').click()");
  assert.ok(await ev("document.querySelector('#dlg').getBoundingClientRect().width<=innerWidth+1 && !!document.querySelector('#mg-month')"));
  await ev("document.querySelector('#mg-sub').value='approval';document.querySelector('#mg-max').value='12345';document.querySelector('#modal [data-a=m-ok]').click()");
  assert.equal(await ev("ENGINE.managementInfo().policy.subMode"),'approval');
  assert.equal(await ev("ENGINE.managementInfo().policy.maxOrder"),12345);
  assert.ok(await ev("document.querySelector('#modal').hidden && document.documentElement.scrollWidth<=innerWidth+1"));
  // Prenájom techniky v mobilnom rozhraní: voľba stroja, výbavy, strojníka, objednávka.
  await go('zakazky');
  await ev("document.querySelector('[data-a=tab][data-g=zakazky][data-v=prenajom]').click()");
  assert.ok(await ev("document.querySelector('#view').innerText.includes('Externé požičovne') && document.documentElement.scrollWidth<=innerWidth+1"));
  await ev("document.querySelector('[data-a=hire-machine]').click()");
  assert.ok(await ev("!!document.querySelector('#hr-model') && document.querySelector('#dlg').getBoundingClientRect().width<=innerWidth+1"));
  await ev("(()=>{const s=document.querySelector('#hr-model');s.value='cat-336';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await ev("(()=>{const s=document.querySelector('#hr-op');s.value='yes';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await ev("(()=>{const s=document.querySelector('#hr-attachment');s.value='hammer';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
  assert.ok(await ev("document.querySelector('#modal').innerText.includes('Investičné porovnanie') && document.querySelector('#hr-attachment').value==='hammer'"));
  await ev("document.querySelector('#modal [data-a=hr-order]').click()");
  assert.ok(await ev("ENGINE.S.machines.some(m=>m.model==='cat-336'&&m.hire?.withOperator&&m.attachment==='hammer') && document.querySelector('#modal').hidden"));
  assert.ok(await ev("document.documentElement.scrollWidth<=innerWidth+1"));
  // Výrobný areál: pobočka má oddelený stav; investícia a rámcový kontrakt cez mobilný dialóg.
  await ev("ENGINE.S.money+=2000000;ENGINE.openBranch('KE','pobocka')");
  await go('pobocky');
  await ev("document.querySelector('[data-a=ind-campus][data-v=KE]').click()");
  await until(()=>ev("location.hash==='#areal' && document.querySelector('#campus-city')?.value==='KE'"));
  assert.ok(await ev("document.querySelector('#view').innerText.includes('Výrobný areál') && document.documentElement.scrollWidth<=innerWidth+1"));
  await ev("document.querySelector('[data-a=ind-build]').click()");
  assert.equal(await ev("document.querySelector('#fac-buy-city').value"),'KE');
  await ev("document.querySelector('[data-a=fac-do-buy]').click()");
  assert.ok(await ev("ENGINE.industryInfo('KE').facilities.some(f=>f.type==='concrete') && document.querySelector('#modal').hidden"));
  await ev("document.querySelector('[data-a=ind-contract]').click()");
  assert.ok(await ev("!!document.querySelector('#ind-price') && document.querySelector('#dlg').getBoundingClientRect().width<=innerWidth+1"));
  await ev("document.querySelector('[data-a=ind-sign]').click()");
  assert.ok(await ev("ENGINE.industryContracts('KE').length===1 && document.querySelector('#modal').hidden"));
  await ev("(()=>{const f=ENGINE.materialSite(ENGINE.industryInfo('KE').facilities[0].id);f.readyAt=ENGINE.S.t;ENGINE.S.materials.sites[f.id].stock.readymix=25;})()");
  await go('pobocky');
  await ev("document.querySelector('[data-a=ind-campus][data-v=KE]').click()");
  await until(()=>ev("location.hash==='#areal' && document.querySelector('#campus-city')?.value==='KE'"));
  await ev("document.querySelector('[data-a=ind-order][data-v=stone32]').click()");
  await ev("(()=>{const e=document.querySelector('#ind-mode');e.value='own';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
  assert.ok(await ev("!!document.querySelector('#ind-pair') && document.querySelector('#dlg').getBoundingClientRect().width<=innerWidth+1"));
  await ev("document.querySelector('#modal [data-a=mclose]').click()");
  await ev("document.querySelector('[data-a=ind-rule][data-v=stone32]').click()");
  await ev("document.querySelector('#ir-threshold').value='35';document.querySelector('#ir-batch').value='19';document.querySelector('[data-a=ir-save]').click()");
  assert.ok(await ev("ENGINE.industryRules(ENGINE.industryInfo('KE').facilities[0].id).some(r=>r.threshold===35&&r.batch===19) && document.querySelector('#modal').hidden"));
  await ev("document.querySelector('[data-a=ind-sale][data-v=readymix]').click()");
  assert.ok(await ev("!!document.querySelector('#is-city') && !!document.querySelector('#ind-pair') && document.querySelector('#dlg').getBoundingClientRect().width<=innerWidth+1"));
  await ev("document.querySelector('#modal [data-a=mclose]').click()");
  await ev("(()=>{const e=document.querySelector('#campus-city');e.value='ZA';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
  assert.ok(await ev("document.querySelector('#campus-city').value==='ZA' && !document.querySelector('.industry-card')"));
  assert.ok(await ev("document.documentElement.scrollWidth<=innerWidth+1"));
  // Izolovaný testovací režim: pozastavená kópia, vklad, návrat, opätovné otvorenie.
  await go('nastavenia');
  const normalBalance=await ev("ENGINE.S.money");
  await ev("document.querySelector('[data-a=sb-enter]').click()");
  assert.equal(await ev("ENGINE.S.sandbox"),true);
  assert.equal(await ev("JSON.parse(localStorage.getItem('dsk2.save.sandbox-active.mobile-test'))"),true);
  await ev("document.querySelector('[data-a=sb-money][data-v=\"10000000\"]').click()");
  assert.equal(await ev("ENGINE.S.money"),normalBalance+10000000);
  assert.equal(await ev("JSON.parse(localStorage.getItem('dsk2.save.mobile-test')).money"),normalBalance);
  assert.ok(await ev("document.querySelector('#ttl').textContent.startsWith('TEST') && document.documentElement.scrollWidth<=innerWidth+1"));
  await go('uspechy');
  assert.ok(await ev("document.querySelector('#view').innerText.includes('úspechy nezískavajú')"));
  await go('nastavenia');
  await ev("document.querySelector('[data-a=sb-exit]').click()");
  assert.equal(await ev("!!ENGINE.S.sandbox"),false);
  assert.equal(await ev("ENGINE.S.money"),normalBalance);
  await ev("document.querySelector('[data-a=sb-enter]').click()");
  assert.equal(await ev("ENGINE.S.money"),normalBalance+10000000);
  // Reálny čas v sandboxe: 20×, 60×, 100×, bez automatického zastavenia.
  await go('prehlad');
  await resize(320,800);await sleep(150);
  assert.ok(await ev("document.querySelector('#spd [data-v=\"100\"]') && document.documentElement.scrollWidth<=innerWidth+1"));
  assert.ok(await ev("[...document.querySelectorAll('#spd button')].every(b=>b.getBoundingClientRect().width>=40)"));
  await ev("ENGINE.S.evRate=0;ENGINE.S.settings.evPopup=true");
  for(const speed of [20,60,100]){
    const before=await ev("ENGINE.S.t");
    await ev(`document.querySelector('#spd [data-v="${speed}"]').click()`);
    await until(()=>ev(`ENGINE.S.t>=${before+speed}`),10000);
    assert.equal(await ev("ENGINE.S.speed"),speed);
    assert.ok(await ev("document.querySelector('#modal').hidden"));
  }
  await ev("document.querySelector('#spd [data-v=\"0\"]').click()");
  const frozen=await ev("ENGINE.S.t");await sleep(300);
  assert.equal(await ev("ENGINE.S.t"),frozen);
  await resize(390,844);await go('nastavenia');
  await ev("document.querySelector('[data-a=sb-exit]').click()");
  assert.ok(await ev("!document.querySelector('#spd [data-v=\"100\"]')"));
  assert.equal(await ev("ENGINE.setSimulationSpeed(100)"),false);
  await go('prehlad');
  // New account: title, visible but unavailable future sectors, responsive founding form,
  // difficulty-dependent net capital, actual industry investment and save.
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/?onboard=1'});
  await until(()=>ev("!!document.querySelector('#ld-win')"));
  await ev("document.querySelector('#ld-win').click()");
  await until(()=>ev("!!document.querySelector('#onbf') && !document.querySelector('#loader')"));
  assert.equal(await ev("document.title"),"European Industry Simulator");
  for(const [w,h] of [[320,680],[390,844],[1280,800]]){
    await resize(w,h);await sleep(100);
    assert.ok(await ev("document.documentElement.scrollWidth<=innerWidth+1 && document.querySelectorAll('input[name=pack]').length===5"));
    assert.ok(await ev("document.querySelector('.upcoming-sectors').textContent.includes('Autobusová doprava') && !document.querySelector('.upcoming-sectors input')"));
  }
  await resize(390,844);
  await ev("document.querySelector('input[name=pack][value=materialy]').click();document.querySelector('input[name=diff][value=tazka]').click()");
  assert.ok(await ev("document.querySelector('[data-capital=materialy]').textContent.replace(/[^0-9]/g,'')==='80000'"));
  await ev("document.querySelector('#o-name').value='Industry test';document.querySelector('#o-hq').value='PO';document.querySelector('#onbf button[type=submit]').click()");
  await until(()=>ev("!!document.querySelector('#app') && ENGINE.S?.company?.sector==='industry'"));
  await ev("ENGINE.setSimulationSpeed(0)");
  assert.ok(await ev("ENGINE.S.materials.owned.length===1 && ENGINE.S.materials.owned[0].city==='PO' && ENGINE.S.materials.owned[0].type==='quarry' && ENGINE.S.vehicles.length===1"));
  assert.ok(await ev("document.querySelector('#view').innerText.includes('Výroba materiálov') && !!document.querySelector('#view a[href=\"#materialy\"]')"));
  assert.equal(await ev("JSON.parse(localStorage.getItem('dsk2.save.new-sector-test')).company.sector"),'industry');
  assert.deepEqual(errors,[]);
});
