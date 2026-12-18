import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const ui=readFileSync(new URL('../app/game/js/ui.js',import.meta.url),'utf8');
function setup(native, sandbox=true){
  const messages=[],exports=[],downloads=[];
  const state={v:2,t:42,sandbox};
  const ctx=vm.createContext({
    S:()=>state, isSandbox:()=>sandbox,E:{fmtDate:()=>'17. 12.'},
    ND:native && {kind:'android',exportSave: native.exportSave && (async(name,data)=>{
      exports.push({name,data:JSON.parse(data)});return native.exportSave();
    })},
    toast:(message,level)=>messages.push({message,level}),
    Blob, URL:{createObjectURL:()=> 'blob:test',revokeObjectURL:()=>{}},
    document:{createElement:()=>({click(){downloads.push(this.download)},remove(){}}),body:{append(){}}},
    setTimeout:()=>{},console
  });
  vm.runInContext(ui.slice(ui.indexOf('const simulationErrors ='),ui.indexOf('function importSave(file)'))+'\nthis.errors=simulationErrors;',ctx);
  return {ctx,state,messages,exports,downloads};
}
test('Android export používa natívny dialóg, TEST názov a diagnostiku',async()=>{
  const {ctx,state,exports,messages,downloads}=setup({exportSave:()=>({saved:true})});
  ctx.errors.set(state,{message:'test'});
  await ctx.exportSave();
  assert.equal(exports[0].name,'Dispecer-SK-TEST-zaloha-17-12.json');
  assert.deepEqual(exports[0].data.state,state);
  assert.equal(exports[0].data.diagnostics.simulation.message,'test');
  assert.equal(messages[0].level,'ok');
  assert.equal(downloads.length,0);
});
test('Android: zrušenie, chyba a staré APK nepotvrdzujú uloženie',async()=>{
  for(const [native,level] of [[{exportSave:()=>({cancelled:true})},'warn'],[{exportSave:()=>({error:'disk'})},'bad'],[{},'warn']]){
    const {ctx,messages,downloads}=setup(native);
    await ctx.exportSave();
    assert.equal(messages[0].level,level);
    assert.equal(downloads.length,0);
  }
});
test('desktop/browser: štandardné stiahnutie bez TEST značky',async()=>{
  const {ctx,downloads,messages}=setup(null,false);
  await ctx.exportSave();
  assert.deepEqual(downloads,['Dispecer-SK-zaloha-17-12.json']);
  assert.match(messages[0].message,/spustené/);
});
test('Android export zachová chybu aj po reštarte hry',async()=>{
  const {ctx,state,exports}=setup({exportSave:()=>({saved:true})});
  state.simulationError={message:'test po reštarte',stage:'Kalendár'};
  await ctx.exportSave();
  assert.equal(exports[0].data.diagnostics.simulation.stage,'Kalendár');
  assert.equal(exports[0].data.diagnostics.simulation.message,'test po reštarte');
});
test('chyba prezentácie Android rozhrania nezastaví simuláciu ani iné oznámenia',()=>{
  const errors=[],calls=[];
  const ctx=vm.createContext({quiet:false,toast:()=>{throw Error('WebView UI error')},sysNotify:()=>calls.push('notification'),soundFor:()=>calls.push('sound'),console:{warn:(...x)=>errors.push(x)}});
  vm.runInContext(ui.slice(ui.indexOf('function simulationFeedback('),ui.indexOf('E.on(simulationFeedback)')),ctx);
  ctx.simulationFeedback('ok','test');
  assert.deepEqual(calls,['notification','sound']);assert.equal(errors.length,1);
});
