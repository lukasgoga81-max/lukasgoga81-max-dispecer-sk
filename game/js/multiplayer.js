/* Server-authoritative market client. Never reads or writes career saves. */
(function(root) {
'use strict';
const errors = Object.freeze({
  AUTH_REQUIRED:'Prihláste sa online účtom.',
  NAME_TAKEN:'Tento názov online firmy je už obsadený.',
  COMPANY_EXISTS:'Online firma už existuje.',
  COMPANY_REQUIRED:'Najprv založte online firmu.',
  INVALID_NAME:'Názov firmy musí mať 3 – 48 znakov.',
  INVALID_MATERIAL:'Vyberte platný materiál.',
  INVALID_AMOUNT:'Množstvo 1 – 10 000 t, cena 1 – 10 000 € za tonu.',
  INVALID_REQUEST:'Neplatná požiadavka.',
  INVALID_LISTING:'Neplatná ponuka.',
  LISTING_UNAVAILABLE:'Ponuka už nie je dostupná.',
  LISTING_LIMIT:'Maximálne 20 aktívnych ponúk.',
  INSUFFICIENT_STOCK:'Nedostatok materiálu na online sklade.',
  INSUFFICIENT_FUNDS:'Nedostatok peňazí na online účte.',
  NOT_OWNER:'Toto nie je vaša ponuka.',
  SELF_PURCHASE:'Vlastnú ponuku nemožno kúpiť.',
  PRICE_CHANGED:'Cena nesúhlasí. Obnovte trh.',
  REQUEST_CONFLICT:'Identifikátor požiadavky už bol použitý.',
  RATE_LIMIT:'Priveľa transakcií. Skúste o minútu.',
  INVALID_OFFSET:'Neplatná strana trhu.'
});
const operations = ['register','list','buy','cancel'];
const messages = Object.freeze({
  register:'Online firma založená.',list:'Ponuka zverejnená.',
  buy:'Obchod dokončený.',cancel:'Ponuka zrušená, materiál vrátený.'
});
function errorText(e) {
  if(e?.offline) return 'Server je nedostupný. Skontrolujte pripojenie.';
  if(e?.code==='PGRST202'||e?.code==='42883') return 'Online trh ešte nie je aktivovaný na serveri.';
  if(e?.status===401||e?.status===403) return 'Online prihlásenie vypršalo alebo nemáte prístup.';
  return errors[e?.message] || 'Server transakciu nepotvrdil.';
}
function cents(value) {
  const match=String(value).trim().replace(',','.').match(/^(\d{1,5})(?:\.(\d{1,2}))?$/);
  if(!match) return null;
  const n=Number(match[1])*100+Number((match[2]||'').padEnd(2,'0'));
  return n>=100&&n<=1000000?n:null;
}
function createClient({rpc,store,identity,uuid}) {
  let busy=false;
  const key=u=>'dsk2.market.pending.'+u;
  const mustUser=()=>{const u=identity();if(!u)throw new Error('AUTH_REQUIRED');return u;};
  const get=u=>store.get(key(u),null);
  async function send(u,pending) {
    if(busy)throw new Error('BUSY');
    busy=true;
    try {
      if(identity()!==u)throw new Error('AUTH_REQUIRED');
      const result=await rpc('eis_market_command',pending,u);
      if(result?.ok!==true)throw new Error('UNCONFIRMED');
      store.del(key(u));
      return result;
    } catch(e) {
      // Only a known SQL business rejection proves the transaction was rolled back.
      // All ambiguous failures retain the exact ID/payload, including HTTP timeouts.
      if(e?.code==='P0001'&&errors[e.message])store.del(key(u));
      throw e;
    } finally {busy=false;}
  }
  return {
    get busy(){return busy;},
    pending(){const u=identity();return u?get(u):null;},
    async read(offset=0){const u=mustUser();const r=await rpc('eis_market_dashboard',{p_offset:offset},u);if(identity()!==u)throw new Error('AUTH_REQUIRED');if(r?.version!==1||!('company' in r))throw new Error('UNCONFIRMED');return r;},
    async command(operation,payload) {
      const u=mustUser();
      if(busy||get(u))throw new Error('PENDING');
      if(!operations.includes(operation))throw new Error('INVALID_REQUEST');
      const p={p_request_id:uuid(),p_operation:operation,p_payload:payload};
      if(!store.set(key(u),p))throw new Error('STORAGE');
      return send(u,p);
    },
    async retry(){const u=mustUser(),p=get(u);if(!p)throw new Error('INVALID_REQUEST');return send(u,p);}
  };
}
root.EISMarket=Object.freeze({createClient,cents,errorText,messages});
})(typeof window==='undefined'?globalThis:window);
