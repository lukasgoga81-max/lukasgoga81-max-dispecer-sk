import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ui = readFileSync(new URL('../app/game/js/ui.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../app/game/css/app.css', import.meta.url), 'utf8');
function slice(start, end) {
  return ui.slice(ui.indexOf(start), ui.indexOf(end, ui.indexOf(start)));
}
function setup() {
  const elements = new Map(), mobile = { matches: true, addEventListener() {} };
  const make = () => {
    const classes = new Set(), attrs = {};
    return { inert: false, hidden: true, attrs, focused: false, scrolled: false,
      classList: { contains: k => classes.has(k), toggle(k, b) { b ? classes.add(k) : classes.delete(k); } },
      setAttribute(k, v) { attrs[k] = v; }, focus() { this.focused = true; }, scrollIntoView() { this.scrolled = true; } };
  };
  for (const id of ['app','side','more-nav','nav-scrim','nav-close','udd','user-menu','map-card','map-units']) elements.set('#' + id, make());
  const ctx = vm.createContext({ window: { matchMedia: () => mobile }, $: id => elements.get(id), NAVI: {}, userMenu: false, CLOUD_ON:false, S:()=>({settings:{}}) });
  vm.runInContext(slice('const ROUTES =', 'const TITLES ='), ctx);
  return { ctx, mobile, el: id => elements.get('#' + id) };
}
test('mobilná navigácia má šesť dostupných vstupov vrátane areálu, stavieb, servisu, výroby a celého menu', () => {
  const { ctx } = setup();
  const html = vm.runInContext('mobileNavHtml()', ctx);
  assert.deepEqual([...html.matchAll(/data-bn="([^"]+)"/g)].map(m => m[1]), ['prehlad','areal','projekty','dielna','vyroba']);
  assert.match(html, /id="more-nav"[^>]+aria-controls="side"[^>]+aria-expanded="false"/);
  assert.equal(vm.runInContext('navCount(1000)', ctx), '99+');
});
test('menu je na mobile naozaj zatvorené, otvorenie a zatvorenie obnovia fokus, desktop ostáva dostupný', () => {
  const { ctx, mobile, el } = setup();
  ctx.setNavOpen(false);
  assert.equal(el('side').inert, true);
  ctx.setNavOpen(true);
  assert.equal(el('nav-scrim').hidden, false);
  assert.equal(el('side').inert, false);
  assert.equal(el('more-nav').attrs['aria-expanded'], 'true');
  assert.equal(el('nav-close').focused, true);
  ctx.setNavOpen(false, true);
  assert.equal(el('more-nav').focused, true);
  assert.equal(el('nav-scrim').hidden, true);
  mobile.matches = false;
  ctx.setNavOpen(true);
  assert.equal(el('side').inert, false);
  assert.equal(el('app').classList.contains('nav-open'), false);
});
test('mobilné skratky mapy rolujú na správnu sekciu, desktop neposúvajú', () => {
  const { ctx, mobile, el } = setup();
  ctx.mapJump('units');
  assert.equal(el('map-units').scrolled, true);
  mobile.matches = false;
  ctx.mapJump('map');
  assert.equal(el('map-card').scrolled, false);
});
test('mobilné menu účtu sa zatvára a správne oznamuje stav', () => {
  const { ctx, el } = setup();
  ctx.setUserMenu(true);
  assert.equal(el('udd').hidden, false);
  assert.equal(el('user-menu').attrs['aria-expanded'], 'true');
  ctx.setUserMenu(false);
  assert.equal(el('udd').hidden, true);
  assert.equal(el('user-menu').attrs['aria-expanded'], 'false');
});
test('karty majú dostupné akcie, široké fázy a zachovávajú pôvodné údaje', () => {
  const ctx = vm.createContext({ esc: String });
  vm.runInContext(slice('function table(', 'function toast('), ctx);
  const html = ctx.table([{ h:'Projekt', k:'n' }, { h:'Postup', k:'p', mobileWide:true }, { h:'', k:'a', act:true }], [{ n:'Výkop', p:'50 %', a:'<button>Pridať</button>', _click:'projdet', _id:1 }]);
  assert.match(html, /tabindex="0" data-a="projdet" data-id="1"/);
  assert.match(html, /class=" mobile-wide"/);
  assert.match(html, /class=" act"/);
  assert.match(html, /Výkop/);
  assert.match(html, /Pridať/);
  assert.match(css, /grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
  assert.match(css, /table\.stack td\.mobile-wide/);
  assert.match(css, /max-width:359px/);
  assert.match(css, /orientation:landscape/);
});


test('dlhé kategórie majú mobilný výber všetkých sekcií, krátke ponechávajú tlačidlá',()=>{
  const ctx=vm.createContext({esc:String});
  vm.runInContext(slice('function sectionTabs(', 'function switchSection('),ctx);
  const items=Array.from({length:8},(_,i)=>['s'+i,'Sekcia '+i,i]);
  const html=ctx.sectionTabs('projekty',items,'s5');
  assert.match(html,/data-tab-picker="projekty"/);
  assert.match(html,/value="s5" selected/);
  assert.equal((html.match(/<option /g)||[]).length,8);
  assert.equal((html.match(/data-a="tab"/g)||[]).length,8);
  assert.doesNotMatch(ctx.sectionTabs('flotila',items.slice(0,3),'s1'),/data-tab-picker/);
});
test('mobilný redizajn ponechá skutočné dáta a pôvodné akcie',()=>{
  assert.match(ui,/function mobileCommand\(/);
  assert.match(ui,/function vUpozornenia\(/);
  assert.match(ui,/upozornenia:vUpozornenia/);
  assert.match(ui,/id="nav-search"/);
  assert.match(ui,/id="campus-production"/);
  assert.match(ui,/data-a="campus-jump"/);
  assert.match(css,/section-nav-long \.section-picker/);
  assert.match(css,/\.dispatch-layout \.dispatch-main\{order:-1\}/);
});

test('Uložené skratky rešpektujú viditeľnosť, duplicity a prístup k nastaveniam',()=>{
  const {ctx}=setup();
  ctx.S=()=>({settings:{menuPins:['letectvo','letectvo','areal','mapa'],hiddenMenu:['areal','nastavenia','prehlad']}});
  const html=vm.runInContext('mobileNavHtml()',ctx);
  assert.deepEqual([...html.matchAll(/data-bn="([^"]+)"/g)].map(m=>m[1]),['prehlad','letectvo','mapa','projekty','dielna']);
  assert.ok(vm.runInContext("menuGroups().some(g=>g[1].some(([k])=>k==='nastavenia'))",ctx));
});
