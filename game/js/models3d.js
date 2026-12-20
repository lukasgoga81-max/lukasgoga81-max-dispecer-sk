/* Dispečer SK – 3D modely techniky (procedurálne, optimalizované pre mobil, three.js).
   Modely sú všeobecné – nekopírujú konkrétne značky. Jednotky: metre, predok vozidla smeruje k +x. */
(function () {
'use strict';
let T = null, R = null, OK = null, LP = null;
const CACHE = new Map();
function cacheImage(k,v){if(CACHE.size>=240)CACHE.delete(CACHE.keys().next().value);CACHE.set(k,v);}

function load() {
  if (T) return Promise.resolve(true);
  if (LP) return LP;
  LP = new Promise(res => {
    if (window.THREE) { T = window.THREE; return res(init()); }
    const s = document.createElement('script'); s.src = 'js/vendor/three.min.js';
    s.onload = () => { T = window.THREE; res(init()); };
    s.onerror = () => { OK = false; res(false); };
    document.head.appendChild(s);
  });
  return LP;
}
function init() {
  if (OK !== null) return OK;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) { OK = false; return false; }
    R = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    R.setPixelRatio(1);
    R.outputColorSpace = T.SRGBColorSpace;
    R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
    R.shadowMap.enabled = true; R.shadowMap.type = T.PCFShadowMap;
    OK = true;
  } catch (e) { OK = false; }
  return OK;
}

// ---------- materiály ----------
const MATS = new Map();
function mat(color, o = {}) {
  const k = color + '|' + (o.r ?? .55) + '|' + (o.m ?? .1) + '|' + (o.e || '');
  let m = MATS.get(k);
  if (!m) { const p = { color: new T.Color(color), roughness: o.r ?? .55, metalness: Math.min(.45, o.m ?? .1) }; if (o.e) { p.emissive = new T.Color(o.e); p.emissiveIntensity = .6; } m = new T.MeshStandardMaterial(p); MATS.set(k, m); }
  return m;
}
const M = {
  tire: () => mat('#202124', { r: .96, m: 0 }),
  rim: () => mat('#aeb4b9', { r: .43, m: .45 }),
  dark: () => mat('#26292e', { r: .7, m: .15 }),
  frame: () => mat('#1f2226', { r: .6, m: .3 }),
  steel: () => mat('#8b9098', { r: .45, m: .5 }),
  glass: () => mat('#34454f', { r: .24, m: .15 }),
  head: () => mat('#f3f1e6', { r: .2, m: .1, e: '#504b3a' }),
  tail: () => mat('#c81e1e', { r: .3, m: .1, e: '#7a0000' }),
  amber: () => mat('#f59e0b', { r: .3, m: .1, e: '#7a4a00' }),
  white: () => mat('#eef0f2', { r: .5, m: .05 }),
  grey: () => mat('#9aa0a8', { r: .55, m: .2 }),
  chrome: () => mat('#d7dbe0', { r: .25, m: .8 })
};
function shade(hex, f) { const c = new T.Color(hex); c.multiplyScalar(f); return '#' + c.getHexString(); }

// ---------- primitívy ----------
const pos = (o, x, y, z) => (o.position.set(x, y, z), o);
const rot = (o, ax, v) => (o.rotation[ax] = v, o);
function mesh(g, m, x = 0, y = 0, z = 0) { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; return o; }
function box(w, h, d, m, x, y, z) { return mesh(new T.BoxGeometry(w, h, d), m, x, y, z); }
function cyl(r1, r2, h, m, x, y, z, seg = 18) { return mesh(new T.CylinderGeometry(r1, r2, h, seg), m, x, y, z); }
// extrúzia bočného profilu (x = dĺžka, y = výška) do šírky w, stred v z = 0
function prof(pts, w, m, bevel = .05) {
  const s = new T.Shape(); pts.forEach((p, i) => i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1]));
  const b = Math.min(bevel, w / 4);
  const g = new T.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, -(w - 2 * b) / 2);
  return mesh(g, m);
}
// tenký panel (okno) v rovine x-y, natočený o uhol a
function panel(len, h, m, x, y, z, a = 0, t = .03) { const o = box(len, h, t, m, x, y, z); o.rotation.z = a; return o; }
// Pneumatika s oblými ramenami, bočnicou, zapusteným diskom a nábojom.
function wheel(r, w, x, z, o = {}) {
  const g = new T.Group(), hw = w / 2, inner = r * .55;
  const section = [[inner,-hw*.82],[r*.71,-hw*.98],[r*.88,-hw],[r*.97,-hw*.73],[r,-hw*.40],[r,hw*.40],[r*.97,hw*.73],[r*.88,hw],[r*.71,hw*.98],[inner,hw*.82],[inner,-hw*.82]];
  const tire = mesh(new T.LatheGeometry(section.map(([a,b]) => new T.Vector2(a,b)), 24), M.tire());
  tire.rotation.x = Math.PI / 2; g.add(tire);
  g.add(rot(cyl(inner,inner,w*.82,M.rim(),0,0,0,20),'x',Math.PI/2));
  for (const sign of [-1,1]) {
    const face = sign * hw;
    g.add(rot(cyl(inner*.92,inner*.92,.025,M.dark(),0,0,face*.83,20),'x',Math.PI/2));
    g.add(rot(cyl(inner*.76,inner*.76,.042,o.rim || M.rim(),0,0,face*.92,18),'x',Math.PI/2));
    g.add(rot(cyl(r*.20,r*.20,.09,M.steel(),0,0,face*.99,14),'x',Math.PI/2));
    const spokes=r<.39?5:8;
    for (let i=0;i<spokes;i++) {
      const a=i*2*Math.PI/spokes;
      if(r<.39){
        const spoke=box(r*.19,r*.048,.028,M.steel(),Math.cos(a)*r*.35,Math.sin(a)*r*.35,face*.98);spoke.rotation.z=a;g.add(spoke);
      }else{
        g.add(rot(cyl(r*.064,r*.064,.029,M.dark(),Math.cos(a)*r*.405,Math.sin(a)*r*.405,face*.94,10),'x',Math.PI/2));
      }
      g.add(rot(cyl(r*.035,r*.035,.026,M.chrome(),Math.cos(a)*r*.28,Math.sin(a)*r*.28,face*1.04,6),'x',Math.PI/2));
    }
  }
  // Zapustené drážky na behúni: geometria zostáva v obálke pneumatiky.
  if(r >= .42) for(let j=0;j<20;j++){
    const a=2*Math.PI*j/20;
    for(const side of [-1,1]){
      const q=box(r*.095,r*.009,w*.39,mat('#111315',{r:1,m:0}),Math.cos(a)*(r*.997),Math.sin(a)*(r*.997),side*w*.17);
      q.rotation.z=a+Math.PI/2; q.rotation.y=side*.18; g.add(q);
    }
  }
  g.position.set(x,r,z); return g;
}
function axle(G, x, r, track, w = .32, dual = false, o) {
  const s = track / 2 - w / 2;
  G.add(wheel(r, w, x, s, o)); G.add(wheel(r, w, x, -s, o));
  if (dual) { G.add(wheel(r, w, x, s - w - .02, o)); G.add(wheel(r, w, x, -(s - w - .02), o)); }
  const b=cyl(r*.16,r*.16,track-w*.65,M.frame(),x,r,0,12); b.rotation.x=Math.PI/2; G.add(b);
  G.add(box(r*.65,r*.5,w*.8,M.frame(),x,r,0));
}
function stadium(len, h, w, m) { // pásový podvozok
  const r = h / 2, s = new T.Shape();
  s.moveTo(-len / 2 + r, -r); s.lineTo(len / 2 - r, -r); s.absarc(len / 2 - r, 0, r, -Math.PI / 2, Math.PI / 2, false); s.lineTo(-len / 2 + r, r); s.absarc(-len / 2 + r, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  const g = new T.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 12 }); g.translate(0, 0, -w / 2);
  return mesh(g, m);
}

// ---------- polep (textúra s farbou a iniciálami firmy) ----------
function livTex(o, len, h) {
  const key = 'tex|' + o.color + '|' + o.ini + '|' + (o.base || '') + '|' + Math.round(len * 10) + '|' + Math.round(h * 10) + '|' + (o.flip ? 1 : 0) + '|' + (o.ribs?1:0);
  if (MATS.has(key)) return MATS.get(key);
  const W = 512, H = Math.max(64, Math.round(512 * h / len));
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  x.fillStyle = o.base || '#f2f3f5'; x.fillRect(0, 0, W, H);
  if (o.ribs) { x.fillStyle = 'rgba(0,0,0,.05)'; for (let i = 0; i < W; i += 14) x.fillRect(i, 0, 4, H); }
  x.fillStyle = o.color; x.fillRect(0, H * .78, W, H * .1);
  x.fillStyle = shade(o.color, .7); x.fillRect(0, H * .9, W, H * .03);
  if (o.ini) {
    x.save(); if (o.flip) { x.translate(W, 0); x.scale(-1, 1); }
    x.fillStyle = o.color; x.font = `800 ${Math.round(H * .42)}px Inter, Arial, sans-serif`; x.textBaseline = 'middle';
    x.fillText(o.ini, W * .07, H * .42);
    x.fillStyle = 'rgba(0,0,0,.45)'; x.font = `600 ${Math.round(H * .09)}px Inter, Arial, sans-serif`;
    x.fillText('DOPRAVA · LOGISTIKA', W * .07, H * .66);
    x.restore();
  }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  const m = new T.MeshStandardMaterial({ map: t, roughness: .6, metalness: .05 });
  MATS.set(key, m); return m;
}
// skriňa s polepom na bokoch
function cargoBox(o, len, h, w, x, y, base, ribs) {
  const side = livTex({ color: o.color, ini: o.ini, base, ribs }, len, h), side2 = livTex({ color: o.color, ini: o.ini, base, ribs, flip: true }, len, h);
  const plain = mat(base || '#f2f3f5', { r: .6, m: .05 });
  const g = new T.BoxGeometry(len, h, w);
  return mesh(g, [plain, plain, plain, plain, side, side2], x, y, 0);
}

// ---------- kabíny ----------
// kabína nákladného auta (cab-over). x0 = zadná hrana kabíny, y0 = spodok kabíny
function truckCab(G, o, x0, y0, L, H, W, kind = 'road') {
  const c = mat(o.color, { r: .42, m: .2 }), cd = mat(shade(o.color, .8), { r: .55, m: .15 });
  const w=W/2;
  const cab=bodyLoft([[0,.08,H*.91,w*.94,w*.89],[.16,.06,H,w,w*.96],[L-.42,.06,H,w,w*.94],[L-.12,.07,H*.91,w*.98,w*.88],[L+.015,.12,H*.54,w*.91,w*.87]],c);
  cab.position.set(x0,y0,0);G.add(cab);
  glassSeg(G,[L+.04,H*.54],[L-.12,H*.91],W*.86,x0,y0);
  sideGlass(G,[[L*.39,H*.57],[L*.39,H*.86],[L-.26,H*.86],[L-.10,H*.58]],W,x0,y0);
  const seal=M.dark();
  for(const zsign of [-1,1]){
    const z=zsign*(W/2+.016);
    // široký stĺpik, škára dverí, tesnenie, kľučka, madlo a dve zrkadlá
    G.add(box(.026,H*.58,.017,seal,x0+L*.30,y0+H*.43,z));
    G.add(box(L*.56,.021,.022,cd,x0+L*.63,y0+H*.52,z));
    G.add(box(.22,.045,.045,seal,x0+L*.46,y0+H*.46,z));
    G.add(box(.07,.045,.032,M.steel(),x0+L*.43,y0+H*.46,z+zsign*.022));
    G.add(box(.16,.055,.32,seal,x0+L-.13,y0+H*.7,z+zsign*.16));
    G.add(box(.14,.43,.20,seal,x0+L-.04,y0+H*.65,z+zsign*.29));
    G.add(box(.018,.36,.15,M.steel(),x0+L-.116,y0+H*.65,z+zsign*.29));
    G.add(box(.16,.16,.17,seal,x0+L-.04,y0+H*.47,z+zsign*.29));
    // reálne plošiny pod dverami
    for(let i=0;i<2;i++){
      G.add(box(.58,.095,.34,seal,x0+L-.55,y0-.09-i*.19,z-zsign*.15));
      G.add(box(.52,.018,.29,M.steel(),x0+L-.55,y0-.038-i*.19,z-zsign*.15));
    }
    G.add(box(.30,.055,.03,M.amber(),x0+L*.77,y0+.11,z));
  }
  const front=x0+L+.065;
  // zapustená chladiaca maska, rám a horizontálne lamely
  G.add(box(.065,H*.37,W*.79,cd,front,y0+H*.30,0));
  G.add(box(.09,H*.33,W*.73,seal,front+.025,y0+H*.3,0));
  const id=o.id||'',vertical=/volvo|fh|renault|tatra/.test(id),fine=/daf|xf|xg|iveco|s-way/.test(id);
  const slats=fine?9:vertical?5:7;
  for(let i=0;i<slats;i++)G.add(box(.10,.021,W*.70,mat('#444c53',{r:.66,m:.15}),front+.04,y0+H*.165+i*H*.30/slats,0));
  if(vertical){const diagonal=box(.115,.045,W*.69,M.steel(),front+.05,y0+H*.335,0);diagonal.rotation.x=.22;G.add(diagonal);}
  if(/scania|r500|r450|s500/.test(id))for(let i=0;i<3;i++)G.add(box(.11,.05,W*.72,cd,front+.05,y0+H*(.2+i*.11),0));
  if(/man|tgx|tgs/.test(id))G.add(box(.12,.08,W*.70,M.steel(),front+.055,y0+H*.455,0));
  G.add(box(.11,.055,W*.73,cd,front+.05,y0+H*.49,0));
  G.add(box(.29,.30,W+.015,kind==='site'?seal:cd,front-.01,y0+.015,0));
  G.add(box(.08,.11,W*.42,seal,front+.163,y0-.015,0));
  for(const sign of [-1,1]){
    const z=sign*(W/2-.31);
    lens(G,front+.13,y0+.075,z,.43,.13,1);
    G.add(box(.075,.09,.07,M.amber(),front+.16,y0+.075,z+sign*.235));
  }
  plate(G,front+.17,y0-.032,1);
  // stierače a strešná výbava
  for(const sign of [-1,1]){
    const q=box(.037,.035,W*.34,seal,front-.014,y0+H*.58,sign*W*.22);q.rotation.x=sign*.11;G.add(q);
  }
  if(o.roof==='high') G.add(pos(prof([[0,0],[L-.5,0],[L-.78,.35],[.13,.42]],W-.12,c,.08),x0,y0+H-.035,0));
  if(kind==='site'){
    for(const sign of [-1,1])G.add(cyl(.09,.12,.13,M.amber(),x0+L*.6,y0+H+.09,sign*W*.32,12));
    G.add(box(.15,.10,W*.9,seal,x0+L-.16,y0+H*.94,0));
  }else G.add(box(.20,.075,W*.78,seal,x0+L-.20,y0+H+.006,0));
}
function plate(G,x,y,sign){
  G.add(box(.035,.12,.52,M.dark(),x,y,0));
  G.add(box(.036,.096,.48,M.white(),x+sign*.018,y,0));
  G.add(box(.037,.096,.055,mat('#254b8b',{r:.65,m:0}),x+sign*.021,y,-.20));
}
function chassis(G,x0,x1,y,w=.9){
  for(const sign of [-1,1])G.add(box(x1-x0,.27,.15,M.frame(),(x0+x1)/2,y,sign*(w/2-.075)));
  for(let i=0;i<5;i++)G.add(box(.15,.19,w,M.frame(),x0+(x1-x0)*i/4,y,0));
}
function guards(G,x,r,track,wide=.55){
  const rr=r+.10, outer=rr+.065;
  for(const sign of [-1,1]){
    const pts=[];
    if(wide>r*1.45){
      G.add(box(wide*2+.1,.085,.58,M.dark(),x,r+outer,sign*(track/2-.23)));
      for(const a of [-1,1])G.add(box(.085,r*.72,.57,M.dark(),x+a*wide,r*1.43,sign*(track/2-.23)));
    }else{
      for(let i=0;i<=12;i++){const a=.08+(Math.PI-.16)*i/12;pts.push([Math.cos(a)*outer,Math.sin(a)*outer]);}
      for(let i=12;i>=0;i--){const a=.08+(Math.PI-.16)*i/12;pts.push([Math.cos(a)*rr,Math.sin(a)*rr]);}
      G.add(pos(prof(pts,.57,M.dark(),.012),x,r,sign*(track/2-.22)));
    }
    G.add(box(.045,r*.65,.52,M.dark(),x-wide-.1,r*.87,sign*(track/2-.22)));
  }
}

// Tvarované prierezy karosérie. Oblé ramená, zúžené čelá a skutočný
// priestor pod blatníkmi; geometriu zlučuje batchStatic rovnako ako ostatné diely.
function bodyLoft(stations,material,arches=[]){
  const at=x=>{
    let i=0;while(i<stations.length-2&&x>stations[i+1][0])i++;
    const a=stations[i],b=stations[i+1],f=(x-a[0])/(b[0]-a[0]);
    return a.slice(1).map((v,j)=>v+(b[j+1]-v)*f);
  };
  const xs=new Set(stations.map(a=>a[0]));
  for(const [x,r] of arches)for(let i=0;i<=16;i++){
    const u=x+r*Math.cos(i*Math.PI/16);
    if(u>stations[0][0]&&u<stations.at(-1)[0])xs.add(u);
  }
  const rings=[...xs].sort((a,b)=>a-b).map(x=>{
    const [lo,hi,w,topW]=at(x);
    let cut=lo;
    for(const [cx,r,cy] of arches)if(Math.abs(x-cx)<r)cut=Math.max(cut,cy+Math.sqrt(Math.max(0,r*r-(x-cx)**2)));
    cut=Math.min(cut,hi-.025);
    const mid=Math.min(hi-.018,Math.max(cut+.012,lo+(hi-lo)*.62));
    // Clockwise viewed from front, smooth bevels instead of a rectangular extrusion.
    return [[x,cut,-w*.86],[x,cut+.014,-w],[x,mid,-w],[x,hi-.035,-topW],[x,hi,-topW*.83],[x,hi,topW*.83],[x,hi-.035,topW],[x,mid,w],[x,cut+.014,w],[x,cut,w*.86]];
  });
  const a=[],uv=[],ix=[],N=rings[0].length;
  rings.forEach((r,i)=>r.forEach((v,j)=>{a.push(...v);uv.push(i/(rings.length-1),j/N);}));
  for(let i=0;i<rings.length-1;i++)for(let j=0;j<N;j++){
    const k=(j+1)%N,u=i*N+j,v=i*N+k,w=(i+1)*N+j,z=(i+1)*N+k;
    ix.push(u,v,w,v,z,w);
  }
  for(const [i,flip] of [[0,true],[rings.length-1,false]]){
    const c=rings[i].reduce((a,v)=>a.map((n,j)=>n+v[j]/N),[0,0,0]);
    const q=a.length/3;a.push(...c);uv.push(i?1:0,.5);
    for(let j=0;j<N;j++){const u=i*N+j,v=i*N+(j+1)%N;ix.push(q,...(flip?[v,u]:[u,v]));}
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(a,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(ix);g.computeVertexNormals();return mesh(g,material);
}
function surface(points,material){
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(points.flat(),3));
  g.setAttribute('uv',new T.Float32BufferAttribute([0,0,1,0,1,1,0,1],2));g.setIndex([0,1,2,0,2,3,2,1,0,3,2,0]);g.computeVertexNormals();
  // Two independent faces are not required: a fixed normal from the first triangle
  // avoids opposite normals cancelling on glass panels.
  const A=new T.Vector3(...points[1]).sub(new T.Vector3(...points[0])),B=new T.Vector3(...points[2]).sub(new T.Vector3(...points[0]));
  A.cross(B).normalize();g.setAttribute('normal',new T.Float32BufferAttribute([...Array(4)].flatMap(()=>[A.x,A.y,A.z]),3));
  const o=mesh(g,material);o.castShadow=false;return o;
}
function archTrim(G,x,r,y,z,m){
  const p=[];for(let i=0;i<=16;i++){const a=i*Math.PI/16;p.push([Math.cos(a)*(r+.065),Math.sin(a)*(r+.065)]);}
  for(let i=16;i>=0;i--){const a=i*Math.PI/16;p.push([Math.cos(a)*r,Math.sin(a)*r]);}
  G.add(pos(prof(p,.026,m,.008),x,y,z));
}
function lens(G,x,y,z,w,h,sign,tail=false){
  const outer=tail?M.tail():M.head();
  G.add(box(.045,h+.045,w+.05,M.dark(),x,y,z));
  G.add(box(.052,h,w,outer,x+sign*.025,y,z));
  G.add(box(.058,.024,w*.88,tail?M.amber():M.white(),x+sign*.03,y-h*.31,z));
  if(!tail)for(const d of [-1,1])G.add(rot(cyl(h*.27,h*.27,.018,M.chrome(),x+sign*.060,y+.015,z+d*w*.25,16),'z',Math.PI/2));
}
// ---------- vozidlá ----------
// sklo pozdĺž úsečky profilu a–b (čelné / zadné okno)
function glassSeg(G, a, b, w, ox = 0, oy = 0) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  let nx = dy / L, ny = -dx / L; if (ny < 0 && Math.abs(dx) > .001) { nx = -nx; ny = -ny; }
  const angle=Math.atan2(dy,dx),x=ox+(a[0]+b[0])/2,y=oy+(a[1]+b[1])/2;
  const seal=box(L*.97,.035,w+.055,M.dark(),x+nx*.091,y+ny*.091,0);
  seal.rotation.z=angle;seal.castShadow=false;G.add(seal);
  const o=box(L*.90,.025,w,M.glass(),x+nx*.118,y+ny*.118,0);
  o.rotation.z=angle;o.castShadow=false;G.add(o);return o;
}
// bočné sklo ako mnohouholník v rovine x-y na boku z = ±w/2
function sideGlass(G, poly, w, ox = 0, oy = 0) {
  for (const s of [1, -1]) { const g = prof(poly, .02, M.glass(), 0); g.position.set(ox, oy, s * (w / 2 + .006)); g.castShadow = false; G.add(g); }
}
function car(o) {
  const G=new T.Group(),id=o.id||'',paint=mat(o.color,{r:.29,m:.25}),trim=M.dark();
  const pickup=id.includes('hilux'),suv=id.includes('duster'),mpv=id.includes('caddy-life'),
    estate=id.includes('octavia')||suv||mpv;
  const L=pickup?5.32:/superb|passat/.test(id)?4.85:mpv?4.5:4.63,W=pickup?1.90:suv?1.84:1.80;
  const wr=pickup?.40:suv?.355:mpv?.33:.31,back=pickup?1.07:.96,front=L-(pickup?.92:.91),sill=pickup?.52:suv?.40:.29;
  const belt=pickup?1.22:mpv?1.11:suv?1.13:.95,roof=pickup?1.80:mpv?1.82:suv?1.62:1.43;
  const w=W/2,arch=wr+.055,arches=[[back,arch,wr],[front,arch,wr]];
  G.add(bodyLoft([[0,sill+.13,belt-.19,w*.84,w*.78],[.16,sill+.05,belt-.07,w*.97,w*.90],[back,sill,belt,w,w*.91],[L*.5,sill,belt,w*.99,w*.89],[front,sill+.02,belt-.08,w,w*.89],[L-.17,sill+.07,belt-.19,w*.94,w*.84],[L,sill+.22,belt-.30,w*.82,w*.77]],paint,arches));
  const rear0=pickup?L-3.40:estate?.19:.75,rear1=pickup?L-3.19:estate?.61:1.45,front0=L-1.10,front1=L-(mpv?1.53:1.94);
  const a=w*.87,b=w*.72;
  // glazing panels are laid over an independently tapered roof/cabin, not pasted onto a box.
  G.add(bodyLoft([[rear0,belt-.04,belt+.04,a*.95,a*.92],[rear1,belt-.04,roof,a,b],[front1,belt-.05,roof-.012,a,b],[front0,belt-.045,belt+.035,a*.90,a*.88]],paint));
  for(const sign of [-1,1]){
    const z=sign*(a+.012),t=sign*(b+.012),p1=rear1+.10,p2=front1-.11,base=belt+.025,high=roof-.085;
    const divider=(p1+p2)*.53;
    G.add(surface([[rear0+.21,base,z*.96],[divider-.045,base,z],[divider-.045,high,t],[p1,high,t]],M.glass()));
    G.add(surface([[divider+.045,base,z],[front0-.11,base,z*.92],[p2,high,t],[divider+.045,high,t]],M.glass()));
    G.add(box(.11,.032,.025,trim,L*.49,belt-.035,sign*(w*.96)));
    G.add(box(.15,.035,.025,trim,L*.31,belt-.035,sign*(w*.96)));
    G.add(box(.022,belt-sill-.12,.015,trim,L*.50,(belt+sill)/2,sign*(w*.995)));
    G.add(box(.022,belt-sill-.12,.015,trim,L*.68,(belt+sill)/2,sign*(w*.995)));
    G.add(box((front-back)-2*arch,.075,.09,trim,(front+back)/2,sill+.03,sign*(w-.045)));
    G.add(box(.22,.105,.18,paint,front0-.20,belt+.16,sign*(w+.085)));
    G.add(box(.024,.07,.14,M.steel(),front0-.325,belt+.16,sign*(w+.085)));
    if(suv||pickup){archTrim(G,back,arch,wr,sign*(w-.015),trim);archTrim(G,front,arch,wr,sign*(w-.015),trim);}
    lens(G,L-.025,belt-.27,sign*w*.60,w*.49,.105,1);
    lens(G,.015,belt-.14,sign*w*.63,w*.41,.13,-1,true);
  }
  G.add(surface([[front0-.04,belt+.09,-a*.84],[front0-.04,belt+.09,a*.84],[front1+.045,roof-.033,b*.85],[front1+.045,roof-.033,-b*.85]],M.glass()));
  G.add(surface([[rear0+.04,belt+.09,a*.84],[rear0+.04,belt+.09,-a*.84],[rear1-.035,roof-.03,-b*.84],[rear1-.035,roof-.03,b*.84]],M.glass()));
  if(pickup){G.add(box(rear0-.22,.055,W*.72,(M.dark()),rear0/2,belt+.03,0));for(const sign of [-1,1])G.add(box(rear0-.20,.15,.13,paint,rear0/2,belt+.12,sign*(w-.06)));}
  if(estate||suv){for(const sign of [-1,1])G.add(box(front1-rear1-.15,.05,.055,trim,(front1+rear1)/2,roof+.04,sign*b*.68));}
  G.add(box(.13,.16,W*.84,trim,L-.045,sill+.11,0));G.add(box(.12,.12,W*.83,trim,.04,sill+.10,0));
  G.add(box(.06,.16,W*.45,trim,L+.019,belt-.22,0));for(let i=0;i<3;i++)G.add(box(.06,.014,W*.43,M.steel(),L+.049,belt-.27+i*.05,0));
  plate(G,L+.066,sill+.18,1);plate(G,-.065,sill+.22,-1);
  axle(G,back,wr,W+.055,.225);axle(G,front,wr,W+.055,.225);
  return G;
}
function compactTipperVan(o){
  const G=new T.Group(),L=5.8,W=2.06,r=.36;
  chassis(G,.25,L-.25,.76,.72);truckCab(G,o,3.55,.65,2.1,1.8,W);
  const bed=new T.Group();bed.position.set(.35,.91,0);G.add(bed);
  const tb=tipBox(bed,o,3.0,.48,W-.12,0,0,'#adb4b7',false);G.userData.rig={kind:'tipper',bed,setLoad:tb.set};
  axle(G,1.15,r,W,.22,true);axle(G,4.7,r,W,.22);guards(G,1.15,r,W,.43);
  G.add(box(.12,.22,W-.12,M.dark(),.15,.63,0));plate(G,.07,.63,-1);return G;
}
function van(o) {
  if(o.body==='sklapac'||o.id==='eis-daily-tip')return compactTipperVan(o);
  const G = new T.Group(), id = o.id || '', c = mat(o.color, { r: .35, m: .3 }), wh = mat('#f4f5f7', { r: .4, m: .15 });
  const small = id.includes('epartner') || id.includes('caddy');
  const L = small ? 4.5 : id.includes('crafter') || id.includes('sprinter') ? 6.6 : 5.9, W = small ? 1.85 : 2.05, Hh = small ? 1.86 : 2.62;
  const fb = small ? [L - .95, 1.12] : [L - .9, 1.22], ft = small ? [L - 1.7, Hh - .05] : [L - 1.55, 2.4];
  const pts = [[0, .38], [L - .05, .38], [L, .9], [L - .12, 1.05], fb, ft, ...(small ? [] : [[L - 1.75, Hh]]), [0, Hh]];
  const rv=small?.32:.37,bx=small?.85:1.1,fx=L-(small?.95:1.15),w=W/2;
  G.add(bodyLoft([[0,.49,Hh-.14,w*.88,w*.83],[.16,.38,Hh,w*.99,w*.94],[L-2.25,.38,Hh,w,w*.94],[ft[0],.38,ft[1],w,w*.93],[fb[0],.38,fb[1],w,w*.89],[L-.12,.43,1.05,w*.92,w*.88],[L,.52,.9,w*.80,w*.76]],wh,[[bx,rv+.075,rv],[fx,rv+.075,rv]]));
  const cabX = small ? L - 2.25 : L - 2.05;
  G.add(bodyLoft([[cabX,.40,fb[1]+.06,w*.99,w*.89],[fx,.39,fb[1],w,w*.89],[L-.13,.45,1.05,w*.93,w*.84],[L,.53,.9,w*.82,w*.77]],c,[[fx,rv+.075,rv]]));
  const body = livTex({ color: o.color, ini: o.ini, base: '#f4f5f7' }, cabX - .3, Hh - 1.05);
  for (const s of [1, -1]) G.add(box(cabX - .3, Hh - 1.05, .01, body, cabX / 2, .88 + (Hh - 1.05) / 2, s * (W / 2 + .03)));
  glassSeg(G, fb, ft, W * .86);
  sideGlass(G, [[cabX + .05, fb[1] + .14], [cabX + .05, ft[1] - .15], [ft[0] - .02, ft[1] - .15], [fb[0] - .15, fb[1] + .14]], W);
  for (const s of [1, -1]) { G.add(box(.06, .22, .22, M.dark(), fb[0] + .12, fb[1] + .25, s * (W / 2 + .14))); G.add(box(.05, .32, .1, M.tail(), 0, 1.15, s * (W / 2 - .06))); G.add(box(.06, .11, .32, M.head(), L - .06, .98, s * (W / 2 - .3))); }
  G.add(box(.14, .24, W, M.dark(), L - .02, .5, 0)); G.add(box(.05, .25, W * .55, M.dark(), L - .03, .8, 0));
  plate(G,L+.07,.56,1);plate(G,-.055,.66,-1);
  for(const sign of [-1,1]){G.add(box(.02,Hh*.65,.018,M.dark(),cabX,.46+Hh*.33,sign*(W/2+.039)));G.add(box(.2,.045,.025,M.dark(),cabX+.24,1.0,sign*(W/2+.045)));}
  axle(G, small ? .85 : 1.1, small ? .32 : .37, W, .23, !small && L > 6.2); axle(G, L - (small ? .95 : 1.15), small ? .32 : .37, W, .23);
  if(id.startsWith('service-')){
    const amber=mat('#f59e0b',{r:.3,m:.1});
    G.add(box(.43,.11,.95,amber,cabX+.4,Hh+.06,0));
    for(const sign of [-1,1])G.add(box(cabX-.5,.16,.03,amber,cabX/2,1.05,sign*(W/2+.055)));
  }
  return G;
}
function rigid(o, cat) {
  const G = new T.Group(), big = cat === 'c12';
  const L = big ? 9.2 : 7.6, W = big ? 2.5 : 2.3, r = big ? .5 : .43, track = W;
  chassis(G, .6, L - .3, r * 2 + .05);
  truckCab(G, o, L - 2.05, r * 2 + .1, 1.9, big ? 2.05 : 1.85, W);
  const bx = L - 2.25, blen = bx - .3, by = r * 2 + .3;
  const body = o.body || 'skrina';
  if ((o.id||'').startsWith('recovery-')) {
    const steel=M.steel(),amber=mat('#f59e0b',{r:.35,m:.1});
    G.add(box(blen,.18,W,steel,.3+blen/2,by,0));
    for(const sign of [-1,1])G.add(box(blen,.12,.12,amber,.3+blen/2,by+.14,sign*(W/2-.07)));
    G.add(box(.35,.48,W*.7,steel,bx-.25,by+.28,0));
    G.add(box(.4,.13,1.1,amber,L-2.95,by+(big?2.1:1.9),0));
    if(big){G.add(box(blen*.62,.38,.42,steel,bx-blen*.35,by+.65,0));G.add(box(.35,.42,1.75,steel,.48,by+.3,0));}
  } else if (body === 'sklapac') {
    tipBox(G, o, blen - .1, 1.0, W - .1, .35, by, '#7a8189', false);
  } else if (body === 'plachta') G.add(cargoBox(o, blen, big ? 2.6 : 2.35, W, .3 + blen / 2, by + (big ? 1.3 : 1.18), '#e9ebee', true));
  else if (body === 'chladiak') { G.add(cargoBox(o, blen, big ? 2.6 : 2.35, W, .3 + blen / 2, by + (big ? 1.3 : 1.18), '#fbfbfc')); G.add(box(.35, .8, 1.5, M.grey(), bx - .1, by + (big ? 2.2 : 2.0), 0)); }
  else G.add(cargoBox(o, blen, big ? 2.6 : 2.35, W, .3 + blen / 2, by + (big ? 1.3 : 1.18), '#f2f3f5'));
  axle(G, L - 1.25, r, track, .32); axle(G, 1.7, r, track, .32, true); if (big && body === 'sklapac') axle(G, 2.9, r, track, .32, true);
  guards(G, 1.7, r, track); guards(G,L-1.25,r,track,r+.06);
  for (const s of [1, -1]) { G.add(box(.05, .12, .3, M.tail(), .28, r * 2 + .1, s * (W / 2 - .25))); G.add(rot(cyl(.26, .26, .9, mat('#b8bec6', { r: .3, m: .7 }), L - 3, r * 2 - .05, s * (W / 2 - .45)), 'z', Math.PI / 2)); }
  return G;
}
function tractor(o) {
  const G = new T.Group(), id = o.id || '', r = .53, W = 2.5;
  const high = /fh|tgx|r4|r5|xg|actros|s-way|sway|t480|fh16/.test(id);
  const heavy=/fh16|tgx-640/.test(id),L=heavy?7.0:6.0;
  chassis(G, .1, L - .3, r * 2 + .02);
  truckCab(G, Object.assign({ roof: high ? 'high' : '' }, o), L - 2.35, r * 2 + .12, 2.25, 2.25, W);
  axle(G, L - 1.35, r, W, .35); axle(G, 1.55, r, W, .35, true); guards(G, 1.55, r, W, .6); guards(G,L-1.35,r,W,r+.06);if(heavy){axle(G,2.84,r,W,.35,true);guards(G,2.84,r,W,.60);}
  G.add(pos(prof([[-.48,-.38],[.43,-.38],[.53,-.18],[.43,0],[.12,.08],[0,-.17],[-.12,.08],[-.43,0]],.09,M.dark(),.025),1.45,r*2+.24,0).rotateX(Math.PI/2)); // točnica s otvorom pre čap
  G.add(box(.38,.09,.75,M.steel(),1.6,r*2+.15,0));
  for(const sign of [-1,1]){
    G.add(box(.19,.62,.48,M.dark(),.48,.76,sign*.91));
    G.add(box(.06,.14,.36,M.tail(),.36,.88,sign*.91));
    G.add(box(.16,.58,.52,M.dark(),3.76,.76,sign*.94));
    G.add(box(.09,.045,.53,M.steel(),3.68,1.08,sign*.94));
  }
  plate(G,.02,.78,-1);
  const ev = id.includes('electric') || id.includes('eactros'), lng = id.includes('lng');
  for (const s of [1, -1]) {
    if (ev) G.add(box(1.6, .65, .5, mat('#2563eb', { r: .4, m: .3 }), 2.8, r * 2 - .1, s * (W / 2 - .3)));
    else if (lng) { const t = cyl(.33, .33, 1.6, mat('#cfd4da', { r: .25, m: .7 }), 2.8, r * 2 - .05, s * (W / 2 - .38)); t.rotation.z = Math.PI / 2; G.add(t); }
    else { const t = cyl(.3, .3, 1.5, mat('#c3c8cf', { r: .25, m: .75 }), 2.85, r * 2 - .05, s * (W / 2 - .35)); t.rotation.z = Math.PI / 2; G.add(t); }
  }
  for(const sign of [-1,1]){
    if(!ev)for(const x of [2.35,3.35])G.add(rot(cyl(lng?.345:.315,lng?.345:.315,.09,M.dark(),x,r*2-.05,sign*(W/2-(lng?.38:.35)),24),'z',Math.PI/2));
    G.add(box(1.05,.08,.28,M.steel(),3.21,.71,sign*(W/2-.13)));
    G.add(box(.55,.21,.45,M.dark(),.81,.67,sign*.55));
  }
  if (!ev) G.add(cyl(.08, .08, 1.0, M.chrome(), L - 2.45, r * 2 + 2.6, -W / 2 + .2));
  return G;
}
// otvorená sklápacia korba (dno, bočnice, čelo s krytom, zadné čelo) s nákladom štrku
function tipBox(G, o, len, h, w, x, y, col, canopy) {
  const m=mat(col,{r:.69,m:.28}),t=.075, trim=mat(shade(col,.76),{r:.7,m:.25});
  G.add(box(len,t,w-.16,m,x+len/2,y,0));
  for(const sign of [-1,1]){
    // šikmé dolné bočnice a priečne výstuhy (nie plná kocka)
    const side=prof([[0,0],[len,0],[len+.11,h],[-.10,h]],t,m,.012);
    side.rotation.x=sign*.11;side.position.set(x,y,sign*(w/2-t/2-.105));G.add(side);
    G.add(box(len+.21,.10,.12,mat(o.color,{r:.55,m:.2}),x+len/2,y+h,sign*(w/2-.04)));
    G.add(box(len,.17,.13,trim,x+len/2,y+.10,sign*(w/2-.12)));
    for(let i=0;i<=Math.ceil(len/.95);i++){
      const rib=box(.11,h*.84,.095,trim,x+.07+i*(len-.14)/Math.ceil(len/.95),y+h*.50,sign*(w/2-.045));rib.rotation.x=sign*.1;G.add(rib);
    }
  }
  G.add(box(t,h+.10,w,m,x+len+.06,y+(h+.10)/2,0));
  G.add(box(t,h,w,m,x-.07,y+h/2,0));
  for(const sign of [-1,1]){
    G.add(box(.16,.16,.24,M.steel(),x-.105,y+h*.89,sign*w*.35));
    G.add(box(.12,.22,.13,M.dark(),x-.11,y+.16,sign*w*.40));
    G.add(box(.04,.07,.30,M.tail(),x-.13,y+.10,sign*w*.28));
  }
  for(const z of [-w*.30,0,w*.30])G.add(box(.11,h*.80,.12,trim,x-.12,y+h*.46,z));
  if(canopy)G.add(box(.72,.08,w,m,x+len+.36,y+h+.10,0));
  const load=new T.Group();load.userData.dynamic=true;load.position.set(x+len/2,y+.035,0);
  // nerovný sypký materiál; objem sa mení s nakládkou a vykládkou
  const geo=new T.BufferGeometry(),verts=[],colors=[],base=new T.Color('#8a7a62');
  const nx=12,nz=5;
  const at=(i,j)=>{const a=i/nx,b=j/nz;return [(a-.5)*(len-.16),h*(.58+.18*Math.sin(Math.PI*b)+.06*Math.sin(i*2.7+j*3.1)),(b-.5)*(w-.28)];};
  const tri=(a,b,c,k)=>{verts.push(...a,...b,...c);const col=base.clone().multiplyScalar(.86+.21*(.5+.5*Math.sin(k*2.3)));for(let i=0;i<3;i++)colors.push(col.r,col.g,col.b);};
  for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){const a=at(i,j),b=at(i+1,j),c=at(i,j+1),d=at(i+1,j+1);tri(a,c,b,i*7+j);tri(b,c,d,i*7+j+1);}
  for(let i=0;i<nx;i++)for(const j of [0,nz]){const a=at(i,j),b=at(i+1,j),c=[a[0],0,a[2]],d=[b[0],0,b[2]];tri(a,b,c,i+j);tri(b,d,c,i+j+2);}
  for(let j=0;j<nz;j++)for(const i of [0,nx]){const a=at(i,j),b=at(i,j+1),c=[a[0],0,a[2]],d=[b[0],0,b[2]];tri(a,c,b,i+j);tri(b,c,d,i+j+2);}
  geo.setAttribute('position',new T.Float32BufferAttribute(verts,3));geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));geo.computeVertexNormals();
  const key='aggregate-load';if(!MATS.has(key))MATS.set(key,new T.MeshStandardMaterial({vertexColors:true,roughness:1,metalness:0,side:T.DoubleSide}));
  load.add(mesh(geo,MATS.get(key)));G.add(load);
  return {load,set(f){f=Math.max(0,Math.min(1,f));load.visible=f>.02;load.scale.y=Math.max(.02,f);}};
}
function logisticsBody(G,o,eq,x,y,len,w){
  const silver=mat('#d4d9dd',{r:.38,m:.62}),paint=mat(o.color||'#e4e6e8',{r:.42,m:.15}),steel=M.steel();
  if(eq==='mixer'){
    const drum=new T.Group();drum.position.set(x+len*.49,y+1.18,0);G.add(drum);
    const shell=rot(cyl(.99,.74,len*.62,paint,0,0,0,28),'z',Math.PI/2);drum.add(shell);
    drum.add(rot(cyl(.58,.98,len*.22,silver,-len*.39,0,0,28),'z',Math.PI/2));
    drum.add(rot(cyl(.75,.40,len*.18,silver,len*.40,0,0,28),'z',Math.PI/2));
    for(let i=0;i<8;i++){const fin=box(len*.55,.08,.08,silver,0,0,0);const a=i*Math.PI/4;fin.position.y=Math.cos(a)*.90;fin.position.z=Math.sin(a)*.90;fin.rotation.x=a;drum.add(fin);}
    for(const xx of [x+.4,x+len-.6])G.add(box(.25,.55,w*.87,steel,xx,y+.28,0));
    const chute=new T.Group();chute.position.set(x+.15,y+1.08,0);G.add(chute);chute.add(rot(box(1.7,.16,.37,silver,-.75,-.38,0),'z',.38));chute.add(box(.35,.52,.62,silver,-.04,.2,0));
    G.userData.rig={kind:'mixer',drum,chute};
  }else{
    const tank=eq==='jetfuel'?M.white():eq==='cement'?paint:silver,r=w*.42,cx=x+len/2,cy=y+r+.14;
    G.add(rot(cyl(r,r,len-.7,tank,cx,cy,0,28),'z',Math.PI/2));
    for(const sign of [-1,1]){G.add(rot(cyl(r,.55,.42,tank,cx+sign*(len-.7)/2,cy,0,28),'z',sign*Math.PI/2));}
    for(let i=0;i<3;i++){const px=x+.85+i*(len-1.7)/2;G.add(rot(cyl(r+.035,r+.035,.12,steel,px,cy,0,28),'z',Math.PI/2));G.add(box(.24,.26,w*.85,steel,px,y+.1,0));G.add(cyl(.19,.19,.12,steel,px,cy+r+.04,0,16));if(eq==='cement')G.add(cyl(.19,.58,.64,tank,px,y+.15,0,20));}
    if(eq==='jetfuel')for(const s of [-1,1])G.add(box(len*.92,.28,.05,mat('#167495'),cx,cy,s*r));
    G.add(box(len*.87,.10,.10,steel,cx,cy-r*.4,w*.44));
    for(let i=0;i<5;i++)G.add(box(.07,.08,.43,steel,x+.2,y+.18+i*.27,w*.49));
    G.add(box(.26,.26,.45,paint,x+.38,y+.58,w*.38));
  }
}
function logisticsTipper(o){
  const G=new T.Group(),r=.55,W=2.5,L=9.6;
  chassis(G,.4,L-.3,r*2+.1);truckCab(G,o,L-2.2,r*2+.22,2.05,2,W,'site');
  for(const x of [L-1.3,L-2.95,1,2.4])axle(G,x,r,W,.38,x<3);
  logisticsBody(G,o,o.eq[0],.35,r*2+.25,6.6,W);return G;
}
function tipper(o) {
  if(o.eq?.some(x=>['mixer','water'].includes(x)))return logisticsTipper(o);
  const G = new T.Group(), r = .55, W = 2.5, L = 9.6;
  chassis(G, .4, L - .3, r * 2 + .1);
  truckCab(G, o, L - 2.2, r * 2 + .22, 2.05, 2.0, W, 'site');
  axle(G, L - 1.3, r, W, .38); axle(G, L - 2.95, r, W, .38); axle(G, 1.0, r, W, .38, true); axle(G, 2.4, r, W, .38, true);
  guards(G, 1.7, r, W, 1.2); guards(G,L-1.3,r,W,r+.06); guards(G,L-2.95,r,W,r+.06);
  const bed = new T.Group(); bed.position.set(.3, r * 2 + .4, 0); G.add(bed);
  const tb = tipBox(bed, o, 6.5, 1.45, W - .05, 0, 0, '#6f767e', true);
  G.userData.rig = { kind: 'tipper', bed, setLoad: tb.set };
  return G;
}
// Drawbar vehicle, separate from a fifth-wheel semi-trailer.
function lightTrailer(o){
  const G=new T.Group(),W=1.82,L=3.45,r=.30;
  chassis(G,.12,L-.1,.48,.68);G.add(box(L,.14,W,M.steel(),L/2,.57,0));
  G.add(box(L-.18,.042,W-.12,mat('#726658',{r:.95}),L/2,.66,0));
  for(const x of [1.32,2.05]){axle(G,x,r,W,.19);guards(G,x,r,W,.35);}
  for(const q of [-1,1]){const beam=box(1.54,.085,.09,M.steel(),L+.50,.45,q*.40);beam.rotation.y=q*.50;G.add(beam);G.add(box(.05,.13,.25,M.tail(),-.05,.53,q*.73));G.add(box(.05,.65,.075,M.steel(),.07,.95,q*.74));}
  G.add(box(.13,.5,1.5,M.steel(),.03,.86,0));G.add(box(.20,.13,.15,M.dark(),L+1.23,.45,0));G.userData.len=L+1.33;return G;
}
function drawbarTrailer(o){
  if(o.id==='eis-light-flat')return lightTrailer(o);
  const G=new T.Group(),eq=o.eq||['dry'],tip=eq.includes('tipper'),flat=/flat/.test(o.id||''),W=2.5,r=.44,L=tip?6.6:7.7,by=1.05;
  chassis(G,.25,L-.25,by-.12,.95);
  if(tip){const bed=new T.Group();bed.position.set(.35,by+.12,0);G.add(bed);const tb=tipBox(bed,o,L-.64,1.26,W-.05,0,0,'#a5a9ac',false);G.userData.rig={kind:'tipper',bed,setLoad:tb.set};}
  else if(flat){G.add(box(L-.32,.18,W,M.steel(),L/2,by,0));G.add(box(L-.42,.045,W-.12,mat('#655c50',{r:.95}),L/2,by+.12,0));}
  else{const H=2.55;G.add(cargoBox(o,L-.25,H,W,L/2,by+.1+H/2,eq.includes('reefer')?'#f7f8f8':'#e0e4e6',eq.includes('curtain')));if(eq.includes('reefer'))G.add(box(.3,1.25,1.65,M.grey(),L,by+1.9,0));}
  const xs=o.axles===3?[1.25,2.52,L-1.0]:[L*.42,L*.42+1.25];
  for(const x of xs){axle(G,x,r,W,.32,true);guards(G,x,r,W,.53);}
  for(const sign of [-1,1]){
    const a=new T.Vector3(L-.35,.72,sign*.91),b=new T.Vector3(L+1.65,.72,0),d=b.clone().sub(a);
    const beam=box(d.length(),.12,.14,M.steel(),(a.x+b.x)/2,.72,(a.z+b.z)/2);beam.rotation.y=-Math.atan2(d.z,d.x);G.add(beam);
    G.add(box(.06,.17,.42,M.tail(),.045,.91,sign*.93));G.add(box(.1,.09,.19,M.amber(),L-.65,.97,sign*1.25));
  }
  G.add(box(.14,.14,W-.15,M.steel(),.05,.57,0));plate(G,-.06,.87,-1);
  G.add(rot(cyl(.14,.14,.08,M.dark(),L+1.67,.72,0,24),'z',Math.PI/2));
  G.userData.len=L+1.78;return G;
}
function trailer(o) {
  if(o.drawbar||/drawbar/.test(o.id||''))return drawbarTrailer(o);
  const G = new T.Group(), eq = o.eq || ['dry'], r = .43, W = 2.55;
  const lowbed = eq.includes('lowbed'), tip = eq.includes('tipper'), reefer = eq.includes('reefer');
  if (lowbed) {
    const L = 15;
    G.add(prof([[0, .55], [11.2, .55], [11.8, 1.3], [L, 1.3], [L, 1.62], [11.5, 1.62], [10.9, .95], [0, .95]], W, mat(o.color, { r: .45, m: .3 }), .05));
    G.add(box(10.8, .06, W - .05, mat('#6b4a2b', { r: .9, m: 0 }), 5.5, .98, 0));
    for (let i = 0; i < 4; i++) axle(G, 1.0 + i * 1.45, .38, W, .3, true);
    for (const s of [1, -1]) G.add(box(.05, .12, .3, M.tail(), .0, .8, s * (W / 2 - .25)));
    G.userData.kingpin = 13.8; G.userData.len = L;
    return G;
  }
  const tank=eq.find(x=>['cement','bitumen','water','jetfuel'].includes(x));
  if(tank){const L=11.8;chassis(G,.5,L-.3,1.08,1);logisticsBody(G,o,tank,.3,1.23,L-.6,W);for(let i=0;i<3;i++)axle(G,1.4+i*1.32,r,W,.36);plate(G,.02,.78,-1);G.userData.kingpin=L-1.25;G.userData.len=L;return G;}
  const L = tip ? 10.3 : 13.6, by = 1.18;
  chassis(G, .5, L - .3, by - .1, 1.0);
  if (tip) {
    const bed=new T.Group();bed.position.set(.4,by+.08,0);G.add(bed);const tb=tipBox(bed,o,9.2,1.55,W-.05,0,0,'#a3aab3',false);G.userData.rig={kind:'tipper',bed,setLoad:tb.set};
  } else {
    const H = eq.includes('curtain') && (o.id || '').includes('mega') ? 3.0 : 2.75;
    G.add(cargoBox(o, L - .1, H, W, L / 2, by + .12 + H / 2, reefer ? '#fbfbfc' : eq.includes('curtain') ? '#e7e9ec' : '#f2f3f5', eq.includes('curtain')));
    G.add(box(L - .1, .12, W, M.dark(), L / 2, by + .06, 0));
    if (reefer) G.add(box(.4, 1.6, 1.8, M.grey(), L + .18, by + 1.9, 0));
  }
  for (let i = 0; i < 3; i++) axle(G, 1.4 + i * 1.32, r, W, .36);
  for (const s of [1, -1]) { G.add(box(.05, .14, .35, M.tail(), .03, by - .2, s * (W / 2 - .25))); G.add(box(.3, .9, .05, M.dark(), L - 3.8, .55, s * (W / 2 - .4))); }
  if(!tip){
    const H=eq.includes('curtain')&&(o.id||'').includes('mega')?3.0:2.75;
    for(const sign of [-1,1]){
      const z=sign*(W/2-.045);
      G.add(box(L-.17,.095,.085,M.steel(),L/2,by+.14,z));
      G.add(box(L-.17,.09,.085,M.steel(),L/2,by+.10+H,z));
      G.add(box(.085,H,.08,M.steel(),.06,by+.12+H/2,z));
      for(let i=0;i<3;i++)G.add(box(.12,.13,.20,M.steel(),-.03,by+.45+i*H*.34,z-sign*.10));
      for(const zz of [sign*.34,sign*.89])G.add(box(.06,H-.22,.045,M.steel(),-.045,by+.12+H/2,zz));
      if(eq.includes('curtain'))for(let i=0;i<12;i++)G.add(box(.07,.18,.035,M.dark(),.45+i*(L-.9)/11,by+.26,sign*(W/2+.012)));
    }
    G.add(box(.04,H-.1,.027,M.dark(),-.025,by+.12+H/2,0));
  }
  for(const sign of [-1,1]){
    G.add(box(4.5,.13,.10,M.steel(),L-4.1,.60,sign*(W/2-.1)));
    for(let i=0;i<3;i++)G.add(box(.065,.085,.19,M.amber(),L-1-i*3.8,by-.1,sign*(W/2+.014)));
  }
  G.add(box(.11,.14,W-.25,M.steel(),0,by-.47,0));
  plate(G,-.08,by-.24,-1); // zadný nárazník a evidenčné číslo
  G.userData.kingpin = L - 1.2; G.userData.len = L;
  return G;
}

// ---------- stroje ----------
const MCOL = { sub: '#cfd5db', cat: '#b99730', komatsu: '#cfad36', volvo: '#c4a03e', jcb: '#c99c36', kubota: '#d46b35', hamm: '#c7d0d6', bomag: '#f2b100', liebherr: '#f0c419', tadano: '#e8eaed' };
function mcolor(o) { return MCOL[(o.id || '').split('-')[0]] || '#f2b100'; }
function opCab(G,x,y,z,w,d,h,col,rops){
  const c=mat(col,{r:.55,m:.15}),seal=M.dark(),glass=M.glass();
  G.add(box(d+.06,.12,w+.08,seal,x,y+h,z));
  G.add(box(d-.06,.10,w-.02,c,x,y+.05,z));
  for(const sx of [-1,1])for(const sz of [-1,1])G.add(box(.075,h,.075,seal,x+sx*(d/2-.036),y+h/2,z+sz*(w/2-.036)));
  if(!rops){
    for(const side of [-1,1]){
      G.add(box(d-.13,h-.22,.025,glass,x,y+h*.51,z+side*(w/2-.029)));
      G.add(box(.045,h-.18,.05,seal,x-d*.19,y+h*.50,z+side*(w/2-.018)));
      G.add(box(.18,.038,.045,M.steel(),x+d*.16,y+.23,z+side*(w/2+.008)));
      G.add(box(.028,h-.22,w-.13,glass,x+side*(d/2-.029),y+h*.51,z));
      G.add(box(.055,.11,.21,M.head(),x+side*d*.46,y+h-.05,z+side*w*.36));
    }
    G.add(box(d-.1,.26,w-.07,c,x,y+.18,z));
    G.add(box(.19,.06,.10,seal,x+d*.32,y+h*.35,z+w*.47));
  }else{
    G.add(box(.46,.13,.42,M.dark(),x,y+.38,z));
    G.add(box(.12,.38,.42,M.dark(),x-.19,y+.61,z));
  }
}
function tracks(G,len,h,w,gauge,y=0){
  const radius=h*.46,half=(len-h)/2;
  for(const sign of [-1,1]){
    const z=sign*gauge/2,Y=y+h/2;
    G.add(pos(stadium(len,h*.93,w*.84,M.frame()),0,Y,z));
    G.add(box(len-h*.85,h*.38,w*.90,M.dark(),0,Y,z));
    for(const end of [-1,1]){
      const q=rot(cyl(h*.38,h*.38,w*.94,M.steel(),end*half,Y,z,18),'x',Math.PI/2);G.add(q);
      G.add(rot(cyl(h*.17,h*.17,w*.98,M.dark(),end*half,Y,z,14),'x',Math.PI/2));
    }
    for(let i=0;i<6;i++)G.add(rot(cyl(h*.20,h*.20,w*.94,M.steel(),-half+(2*half)*(i+.5)/6,Y-h*.22,z,12),'x',Math.PI/2));
    // Jednotlivé oceľové články kopírujú obrys pásu.
    const perimeter=4*half+2*Math.PI*radius,n=Math.max(26,Math.round(perimeter/(h*.27))),step=perimeter/n;
    for(let i=0;i<n;i++){
      let t=(i+.5)*step,px,py,a;
      if(t<2*half){px=-half+t;py=-radius;a=0;}
      else if((t-=2*half)<Math.PI*radius){const b=-Math.PI/2+t/radius;px=half+radius*Math.cos(b);py=radius*Math.sin(b);a=b+Math.PI/2;}
      else if((t-=Math.PI*radius)<2*half){px=half-t;py=radius;a=Math.PI;}
      else{t-=2*half;const b=Math.PI/2+t/radius;px=-half+radius*Math.cos(b);py=radius*Math.sin(b);a=b+Math.PI/2;}
      const shoe=box(step*.93,h*.10,w,M.steel(),px,Y+py,z);shoe.rotation.z=a;G.add(shoe);
    }
  }
}
function rod(G,a,b,r,m){
  const v=new T.Vector3(...a),d=new T.Vector3(...b).sub(v),c=cyl(r,r,d.length(),m,0,0,0,10);
  c.position.copy(v.addScaledVector(d,.5));c.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),d.normalize());G.add(c);return c;
}
function hydraulic(G,a,b,r){
  const mid=a.map((v,i)=>v+(b[i]-v)*.58);
  rod(G,a,mid,r,M.dark());rod(G,mid,b,r*.63,M.chrome());
}
function pin(G,x,y,w,r){
  G.add(rot(cyl(r,r,w+.055,M.steel(),x,y,0,14),'x',Math.PI/2));
  for(const sign of [-1,1])G.add(rot(cyl(r*.46,r*.46,.06,M.dark(),x,y,sign*(w/2+.033),10),'x',Math.PI/2));
}
// Dutá oceľová lopata z plášťa a bočníc; zuby a výstužné hrany.
function shellBucket(G,pts,width,m,teeth=true){
  const t=.065;
  for(const sign of [-1,1])G.add(pos(prof(pts,t,m,.012),0,0,sign*(width/2-t/2)));
  for(let i=1;i<pts.length;i++){
    const a=pts[i-1],b=pts[i],dx=b[0]-a[0],dy=b[1]-a[1];
    const q=box(Math.hypot(dx,dy)+.015,t,width,m,(a[0]+b[0])/2,(a[1]+b[1])/2,0);q.rotation.z=Math.atan2(dy,dx);G.add(q);
  }
  // posledný otvorený okraj je rezná hrana; zuby smerujú do záberu
  const edge=pts[pts.length-1],prev=pts[pts.length-2],dx=edge[0]-prev[0],dy=edge[1]-prev[1],a=Math.atan2(dy,dx);
  G.add(box(.13,.085,width,M.steel(),edge[0],edge[1],0));
  if(teeth)for(let i=0;i<Math.max(4,Math.round(width/.24));i++){
    const n=Math.max(4,Math.round(width/.24)),z=(i/(n-1)-.5)*(width-.14),q=box(.20,.085,.11,M.steel(),edge[0]+.095*Math.cos(a),edge[1]+.095*Math.sin(a),z);q.rotation.z=a;G.add(q);
  }
}
function arm(G, pts, w, m, x, y, z) { const a = prof(pts, w, m, .03); a.position.set(x, y, z); G.add(a); return a; }
function workAttachment(group,o,pts,width,material){
  const key=o.attachment||'bucket';
  if(key==='hammer'){group.add(box(.42,.82,.39,material,0,-.39,0));group.add(cyl(.07,.10,.55,M.steel(),0,-1.03,0,12));}
  else if(key==='compactor'){group.add(box(.32,.45,.32,material,0,-.23,0));group.add(box(.88,.16,width,M.steel(),0,-.54,0));}
  else if(key==='grapple'){for(const sign of [-1,1]){const a=box(.23,.66,width*.75,material,sign*.2,-.33,0);a.rotation.z=sign*.42;group.add(a);}group.add(box(.23,.18,width*.5,M.steel(),0,.01,0));}
  else shellBucket(group,pts,width*(key==='wide'?1.4:1),material);
}
function excavator(o, kind) {
  const G = new T.Group(), col = mcolor(o), cm = mat(col, { r: .42, m: .2 }), dk = mat('#3a3e44', { r: .55, m: .4 }), mini = kind === 'mini', sc = mini ? .55 : 1;
  if (kind === 'wheeled') {
    G.add(box(4.2, .55, 2.2, M.frame(), 0, .95, 0));
    axle(G, 1.3, .55, 2.5, .4, true); axle(G, -1.3, .55, 2.5, .4, true);
    G.add(box(.25, .7, 2.5, cm, 2.25, .65, 0));
  } else {
    tracks(G, 4.6 * sc, .9 * sc, .6 * sc, 2.6 * sc);
    G.add(box(3.2 * sc, .45 * sc, 2.0 * sc, M.frame(), 0, .75 * sc, 0));
    if (mini) G.add(box(.18, .45, 1.9, cm, 1.65, .35, 0));
  }
  const by = kind === 'wheeled' ? 1.25 : 1.0 * sc;
  const U = new T.Group(); U.position.set(0, by, 0); U.scale.setScalar(sc);
  U.add(prof([[-2.2,0],[1.6,0],[1.6,.53],[-.17,.53],[-.38,1.20],[-1.72,1.20],[-2.2,.9]],2.6,cm,.085));
  U.add(prof([[-2.6, 0], [-1.8, 0], [-1.8, 1.0], [-2.4, 1.0], [-2.65, .5]], 2.55, dk, .12));
  opCab(U,.77,.53,.74,1.06,1.56,1.80,col);
  // výložník -> násada -> lopata (kĺby pre animáciu)
  const boom = new T.Group(); boom.position.set(1.3, .7, -.3); U.add(boom);
  boom.add(prof([[-.1, -.25], [.45, -.25], [2.2, 1.8], [4.4, 1.95], [4.45, 2.4], [2.1, 2.3], [-.1, .35]], .55, cm, .03));
  // Valce aj čapy sú ukotvené v pôvodných animačných skupinách.
  for(const z of [-.32,.32])hydraulic(boom,[.15,-.13,z],[2.0,1.62,z],.112);
  pin(boom,0,0,.60,.21);pin(boom,4.30,2.15,.59,.19);
  U.add(cyl(.80,.80,.16,M.dark(),0,-.045,0,24));
  for(let i=0;i<8;i++)U.add(box(.035,.31,.38,M.dark(),-2.51,.64+i*.047,0));
  for(const sign of [-1,1]){
    for(let i=0;i<5;i++)U.add(box(.40,.042,.025,M.dark(),-1.42,.84+i*.065,sign*1.311));
    U.add(box(.52,.10,.26,M.steel(),.8,.14,sign*1.31));
  }
  U.add(cyl(.09,.10,.26,M.amber(),.76,2.44,.65,12));
  const stick = new T.Group(); stick.position.set(4.3, 2.15, 0); boom.add(stick);
  stick.add(prof([[-.22, .3], [.22, .3], [.4, -2.75], [.05, -2.85], [-.22, 0]], .42, cm, .03));
  const bucket = new T.Group(); bucket.position.set(.22, -2.75, 0); stick.add(bucket);
  workAttachment(bucket,o,[[.25,.16],[-.25,.16],[-.42,-.22],[-.30,-.60],[.05,-.80],[.61,-.77]],1.0,dk);
  pin(bucket,0,0,.42,.13);
  hydraulic(stick,[-.29,.10,.0],[-.32,-1.62,.0],.09);
  pin(stick,.22,-2.61,.44,.12);
  G.add(U);
  G.userData.rig = { kind: 'dig', upper: U, boom, stick, bucket };
  return G;
}
function backhoe(o) {
  const G = new T.Group(), col = mcolor(o), cm = mat(col, { r: .42, m: .2 }), dk = mat('#3a3e44', { r: .5, m: .4 });
  axle(G, 1.3, .55, 2.2, .45); axle(G, -1.05, .78, 2.2, .5);
  G.add(pos(prof([[-1.6, 0], [2.4, 0], [2.6, .45], [2.4, 1.05], [.6, 1.1], [-1.6, 1.1]], 1.6, cm, .08), 0, .7, 0));
  opCab(G, -.55, 1.75, 0, 1.6, 1.6, 1.4, col);
  arm(G, [[0, 0], [2.4, -.8], [2.6, -.5], [.2, .4]], .25, cm, 1.8, 1.8, .9); arm(G, [[0, 0], [2.4, -.8], [2.6, -.5], [.2, .4]], .25, cm, 1.8, 1.8, -.9);
  const frontBucket=new T.Group();frontBucket.position.set(4.35,.95,0);G.add(frontBucket);shellBucket(frontBucket,[[.0,.10],[-.33,.06],[-.33,-.40],[.0,-.65],[.63,-.65]],2.4,dk);
  const boom = new T.Group(); boom.position.set(-1.7, 1.1, 0); G.add(boom);
  boom.add(prof([[0, 0], [-.4, 0], [-2.1, 2.2], [-1.7, 2.4]], .3, cm, .03));
  const stick = new T.Group(); stick.position.set(-1.9, 2.2, 0); boom.add(stick);
  stick.add(prof([[0, 0], [-.3, .1], [-.7, -1.9], [-.35, -2.0]], .26, cm, .03));
  const bucket = new T.Group(); bucket.position.set(-.55, -1.95, 0); stick.add(bucket);
  workAttachment(bucket,o,[[.16,.22],[.30,-.04],[.15,-.38],[-.18,-.43],[-.49,-.35]],.7,dk);
  hydraulic(boom,[-.13,.08,.19],[-1.40,1.77,.19],.08);pin(boom,0,0,.32,.13);
  hydraulic(stick,[.02,.05,.16],[-.27,-1.26,.16],.065);pin(bucket,0,0,.32,.11);
  for (const s of [1, -1]) G.add(box(.25, 1.1, .25, M.dark(), -1.85, .6, s * 1.25));
  G.userData.rig = { kind: 'backhoe', boom, stick, bucket };
  return G;
}
function loader(o) {
  const G = new T.Group(), col = mcolor(o), cm = mat(col, { r: .42, m: .2 });
  axle(G, 1.6, .82, 2.6, .62); axle(G, -1.6, .82, 2.6, .62);
  G.add(pos(prof([[-3.2,0],[.45,0],[.45,1.0],[-.52,1.06],[-.85,1.52],[-2.56,1.43],[-3.3,1.03]],2.0,cm,.11),0,.85,0));
  G.add(box(1.5, .7, 1.5, cm, 1.4, 1.2, 0));
  opCab(G,-.18,1.94,0,1.55,1.64,1.73,col);
  for(const sign of [-1,1]){
    G.add(box(.34,.075,.29,M.steel(),-.45,1.00,sign*1.12));G.add(box(.34,.075,.29,M.steel(),-.45,1.30,sign*1.12));
    G.add(box(.34,.075,.29,M.steel(),-.45,1.60,sign*1.12));
  }
  G.add(box(.25, .5, 1.8, mat('#3a3e44'), -3.3, 2.1, 0)); G.add(cyl(.07, .07, .7, M.dark(), -2.3, 2.7, .5));
  const arms = new T.Group(); arms.position.set(1.2, 1.9, 0); G.add(arms);
  for (const s of [1, -1]) arms.add(pos(prof([[0, 0], [2.4, -.9], [2.6, -.6], [.2, .35]], .26, cm, .03), 0, 0, s * .75));
  const bucket = new T.Group(); bucket.position.set(2.45, -.8, 0); arms.add(bucket);
  shellBucket(bucket,[[-.34,.32],[-.38,-.24],[-.23,-.76],[.13,-.94],[.95,-.94]],3.0,mat('#3d4245',{r:.72,m:.33}));
  for(const sign of [-1,1])hydraulic(arms,[.06,-.22,sign*.85],[1.84,-.63,sign*.85],.115);
  pin(bucket,0,0,.56,.18);
  for(const side of [-1,1])for(let i=0;i<6;i++)G.add(box(.38,.055,.025,M.dark(),-2.69,1.75+i*.095,side*1.009));
  G.userData.rig = { kind: 'loader', arms, bucket };
  return G;
}
function dozer(o) {
  const G = new T.Group(), col = mcolor(o), cm = mat(col, { r: .42, m: .2 });
  tracks(G, 4.2, 1.0, .65, 2.3);
  G.add(pos(prof([[-1.6, 0], [2.0, 0], [2.0, 1.0], [.3, 1.15], [-1.6, 1.15]], 1.6, cm, .1), 0, 1.0, 0));
  G.add(cyl(.09, .09, .8, M.dark(), 1.4, 2.5, .4));
  opCab(G, -.8, 2.15, 0, 1.6, 1.5, 1.55, col);
  G.add(pos(prof([[0, 0], [.35, 0], [.55, .4], [.5, 1.5], [.1, 1.65], [-.05, 1.0]], 3.5, cm, .05), 2.75, .05, 0));
  G.add(box(.16,.13,3.52,M.steel(),3.02,.14,0));
  for(const sign of [-1,1]){
    arm(G,[[0,0],[1.6,-.4],[1.6,-.15],[0,.2]],.15,M.dark(),1.2,.8,sign*1.4);
    hydraulic(G,[1.34,1.58,sign*.67],[2.76,.72,sign*1.12],.095);
  }
  G.add(box(.25, 1.0, .25, M.dark(), -2.4, .75, 0)); G.add(box(.4, .25, .25, M.dark(), -2.25, .3, 0));
  return G;
}
function dumper(o){
  const G=new T.Group(),cm=mat(mcolor(o),{r:.55,m:.2}),r=.47,W=1.49;
  G.add(box(3.2,.35,1.12,M.dark(),0,.55,0));axle(G,-1.05,r,W,.30);axle(G,1.18,r,W,.30);
  G.add(box(1.45,.41,1.18,cm,-.97,.94,0));opCab(G,-1.05,1.14,0,1.10,1.10,1.45,mcolor(o),true);
  const bed=new T.Group();bed.position.set(1.68,.98,0);G.add(bed);
  const skip=tipBox(bed,o,1.62,.65,1.56,-1.62,0,'#e1a62a',false);
  G.userData.rig={kind:'dumper',bed,setLoad:skip.set};
  G.add(box(.52,.38,.8,M.dark(),-1.49,.77,0));G.add(box(.18,.18,.38,M.steel(),0,.54,0));
  return G;
}
function roller(o) {
  const G = new T.Group(), col = mcolor(o), cm = mat(col, { r: .42, m: .2 });
  const d = cyl(.78, .78, 2.13, mat('#6b7178', { r: .5, m: .5 }), 1.9, .78, 0, 28); d.rotation.x = Math.PI / 2; G.add(d);
  G.add(box(.35, .9, 2.35, cm, 1.9, 1.25, 0)); G.add(box(.3, .15, 2.4, cm, 1.9, 1.75, 0));
  for(const sign of [-1,1]){
    G.add(rot(cyl(.61,.61,.038,M.dark(),1.9,.78,sign*1.078,24),'x',Math.PI/2));
    G.add(rot(cyl(.27,.27,.10,M.steel(),1.9,.78,sign*1.10,16),'x',Math.PI/2));
  }
  axle(G,-1.6,.78,2.3,.65);
  G.add(pos(prof([[-2.6, 0], [.6, 0], [.9, .5], [.6, 1.2], [-2.6, 1.2]], 1.8, cm, .1), 0, .9, 0));
  opCab(G, -.9, 2.1, 0, 1.6, 1.5, 1.6, col, false);
  G.add(box(.3, .4, 1.4, mat('#3a3e44'), -2.6, 1.6, 0));
  G.userData.rig={kind:'roller',roll:d};
  if(o.id==='eis-miniroller')G.scale.set(.60,.68,.59);
  return G;
}
function crane(o) {
  const G = new T.Group(), col = mcolor(o), cm = mat(col, { r: .4, m: .25 }), id = o.id || '';
  const n = id.includes('1090') ? 4 : 3, L = n === 4 ? 12.5 : 10.8, W = 2.55;
  for (let i = 0; i < n; i++) axle(G, 1.2 + i * 1.65 + (i >= n / 2 ? .6 : 0), .6, W, .42);
  G.add(box(L - .2, .7, W - .1, cm, L / 2, 1.45, 0));
  G.add(box(L - .4, .12, W, M.dark(), L / 2, 1.85, 0));
  G.add(pos(prof([[0, 0], [1.4, 0], [1.6, .9], [1.4, 1.5], [0, 1.5]], 1.05, cm, .06), L - 1.5, 1.15, -W / 2 + .55));
  G.add(panel(.05, .55, M.glass(), L + .02, 2.25, -W / 2 + .55, -.2, .9));
  const U = new T.Group(); U.position.set(2.4, 2.05, 0); G.add(U);
  U.add(cyl(1.0, 1.0, .35, M.dark(), 0, 0, 0, 24));
  U.add(pos(prof([[-1.3, 0], [2.0, 0], [2.0, 1.1], [-1.3, 1.3]], 2.4, cm, .08), 0, .15, 0));
  U.add(box(1.0, 1.0, 1.6, mat('#3a3e44'), -1.5, .85, 0));
  U.add(pos(prof([[0, 0], [1.3, 0], [1.3, 1.25], [.2, 1.25]], .85, cm, .05), 1.2, .15, W / 2 - .45));
  U.add(box(1.0, .9, .03, M.glass(), 1.8, .9, W / 2 - .02));
  const boom = new T.Group(); boom.position.set(.2, .95, -.15); U.add(boom);
  const bl = L - 2.4;
  boom.add(prof([[0, 0], [bl, 0], [bl + .3, .25], [bl, .7], [0, .95]], .9, cm, .05));
  for(let i=0;i<3;i++)boom.add(box(bl*.26,.48-i*.08,.76-i*.1,mat(shade(col,.79+i*.06),{r:.55,m:.22}),bl*(.40+i*.21),.34,0));
  boom.add(box(.5,.3,.5,M.dark(),bl+.4,.3,0));
  hydraulic(U,[.15,.33,.41],[2.0,1.55,.41],.14);
  const hook = new T.Group(); hook.position.set(bl + .4, .15, 0); boom.add(hook);
  const cable = cyl(.025, .025, 1, M.dark(), 0, -.5, 0, 6); hook.add(cable);
  const hb = box(.3, .35, .25, mat('#f59e0b'), 0, -1.15, 0); hook.add(hb);
  for (const x of [1.0, L - 2.3]) for (const s of [1, -1]) G.add(box(.4, .35, .35, M.dark(), x, 1.25, s * (W / 2 + .1)));
  G.userData.rig = { kind: 'crane', upper: U, boom, hook, cable, hb, setCable(len) { cable.scale.y = len; cable.position.y = -len / 2; hb.position.y = -len - .15; } };
  return G;
}

// Modelové siluety špeciálnej techniky; schematické herné modely, nie CAD výrobcu.
function specialMachine(o,k){
  const g=new T.Group(),col=mcolor(o),cm=mat(col,{r:.48,m:.2}),steel=M.steel(),dark=M.dark();
  const drum=(r,len,x,y,z=0)=>{const a=cyl(r,r,len,steel,x,y,z,24);a.rotation.z=Math.PI/2;g.add(a);};
  if(['mixer','pump','sweeper','water'].includes(k)){
    for(const x of [-2.4,-.9,2.4])axle(g,x,.55,2.5,.45);
    g.add(box(7.5,.5,2.4,M.frame(),0,.9,0));opCab(g,2.65,1.9,0,1.7,1.65,2.3,col);
    if(k==='mixer'){
      const barrel=new T.Group();barrel.position.set(-.65,2,0);g.add(barrel);
      const shell=cyl(1.05,1.05,4,steel,0,0,0,24);shell.rotation.z=Math.PI/2;barrel.add(shell);
      for(const y of [-1,1])barrel.add(box(3,.09,.38,cm,0,y,0));
      g.userData.rig={kind:k,drum:barrel};g.add(box(.8,.3,1.1,steel,-3.0,1.4,0));}
    if(k==='water'){drum(.95,4.6,-.6,1.95);g.add(box(.3,.3,2.4,steel,-3.3,.7,0));}
    if(k==='pump'){
      g.add(box(4.5,.8,2.1,cm,-.7,1.5,0),box(1.2,.25,2.6,steel,-2.5,1.0,0));
      const lift=new T.Group(),elbow=new T.Group(),hose=new T.Group();
      lift.position.set(-2.6,2.25,0);g.add(lift);lift.add(box(4.6,.24,.44,cm,2.3,0,0));
      elbow.position.set(4.6,.32,0);lift.add(elbow);elbow.add(box(4.4,.23,.36,cm,-2.2,0,0));
      hose.position.x=-4.4;elbow.add(hose);hose.add(cyl(.09,.1,2.2,dark,0,-1.1,0,8));
      g.userData.rig={kind:k,lift,elbow,hose};
    }
    if(k==='sweeper'){g.add(box(4,1.6,2.1,cm,-.7,1.95,0));for(const sign of [-1,1])g.add(cyl(.55,.55,.13,dark,.8,.2,sign*1.1,16));}
  }else if(k==='telehandler'){
    axle(g,1.55,.65,2.35,.53);axle(g,-1.55,.65,2.35,.53);g.add(box(4.2,.8,1.95,cm,0,1.05,0));opCab(g,-.45,2,-.55,1.3,1.5,1.0,col);
    const lift=new T.Group(),fork=new T.Group();lift.position.set(-1.6,1.6,.4);g.add(lift);
    lift.add(box(4,.38,.55,cm,2,0,0));fork.position.x=4;lift.add(fork);
    fork.add(box(.18,1,.85,steel,0,0,0));for(const z of [-.28,.28])fork.add(box(1.2,.08,.15,steel,.55,-.45,z));
    lift.rotation.z=.25;fork.rotation.z=-.25;g.userData.rig={kind:k,lift,fork};
  }else if(k==='grader'){
    for(const x of [-2.4,-1.0,3.15])axle(g,x,.65,2.6,.53);
    g.add(box(7.2,.55,.95,cm,0,1.05,0));g.add(box(2.4,1.2,1.7,cm,-1.8,1.65,0));opCab(g,-.45,2.35,0,1.4,1.4,1.6,col);
    const b=box(.22,.65,3.4,steel,.95,.55,0);b.rotation.y=.35;g.add(b);g.userData.rig={kind:k,blade:b};
  }else{
    tracks(g,4.4,.95,.65,2.5);g.add(box(5.2,.7,2.4,cm,0,1.15,0));
    if(k==='paver'){g.add(box(2.0,.7,3.2,steel,2.3,1.7,0));const screed=box(1.6,.3,3.6,steel,-2.7,.26,0);g.add(screed);g.userData.rig={kind:k,screed};opCab(g,-.65,2.2,0,1.2,1.4,1.7,col,false);}
    else if(k==='milling'){g.add(box(4.4,1.4,2.4,cm,-.1,2.05,0));const a=box(4,.25,.8,steel,3.2,2.8,0);a.rotation.z=.3;g.add(a);opCab(g,-1.25,3,0,1.15,1.1,1.3,col,false);}
    else{g.add(box(3.0,1.55,2.3,cm,-.3,2.05,0));g.add(box(2.0,.35,2.6,steel,-2.4,2.8,0));const a=box(5,.25,.85,dark,2.8,2.4,0);a.rotation.z=.35;g.add(a);if(k==='screen'){const b=box(4,.22,1.0,steel,-3.0,2.4,1.35);b.rotation.z=-.25;g.add(b);}}
  }
  return g;
}

// ---------- zostava ----------
// Zlučovanie podľa materiálu v rámci statickej vetvy. Každý pohyblivý
// kĺb a náklad zostáva samostatný; počet draw calls je tým výrazne nižší.
function batchStatic(root,protectedNodes){
  root.updateMatrixWorld(true);
  const groups=new Map(),inverse=root.matrixWorld.clone().invert();
  function visit(o){
    if(o!==root && (protectedNodes.has(o)||o.userData.dynamic)){
      if(!o.isMesh)batchStatic(o,protectedNodes);
      return;
    }
    if(o.isMesh && !Array.isArray(o.material) && o.geometry.getAttribute('normal') && o.geometry.getAttribute('uv') && !o.geometry.getAttribute('color')){
      const key=o.material.uuid+'|'+o.castShadow+'|'+o.receiveShadow;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(o);
    }else for(const c of [...o.children])visit(c);
  }
  visit(root);
  for(const list of groups.values()){
    if(list.length<2)continue;
    let n=0,ni=0;
    for(const o of list){n+=o.geometry.attributes.position.count;ni+=o.geometry.index?.count||o.geometry.attributes.position.count;}
    const pos=new Float32Array(n*3),norm=new Float32Array(n*3),uv=new Float32Array(n*2);
    const index=n>65535?new Uint32Array(ni):new Uint16Array(ni);
    let at=0,ii=0;
    for(const o of list){
      const g=o.geometry,copy=g.clone();copy.applyMatrix4(inverse.clone().multiply(o.matrixWorld));
      pos.set(copy.attributes.position.array,at*3);norm.set(copy.attributes.normal.array,at*3);uv.set(copy.attributes.uv.array,at*2);
      const ix=copy.index;
      if(ix)for(let i=0;i<ix.count;i++)index[ii++]=at+ix.getX(i);
      else for(let i=0;i<copy.attributes.position.count;i++)index[ii++]=at+i;
      at+=copy.attributes.position.count;copy.dispose();g.dispose();o.removeFromParent();
    }
    const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));geo.setAttribute('normal',new T.Float32BufferAttribute(norm,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(Array.from(index));geo.computeBoundingSphere();
    const m=mesh(geo,list[0].material);m.castShadow=list[0].castShadow;m.receiveShadow=list[0].receiveShadow;root.add(m);
  }
}
/* Original low-poly passenger coach bodies: distinct city / regional / touring proportions. */
function passengerBus(o){
  const G=new T.Group(),kind=o.cls||o.id||'city12',L={mini:8,city12:12,artic18:18,regional:12,intercity:13,coach:14}[kind]||12,face=o.face||'standard';
  const urban=['mini','city12','artic18'].includes(kind),W=2.52,H=urban?3.15:3.72,base=urban?.58:.83;
  const col=mat(o.color,{r:.48}),light=mat('#ebeff1',{r:.45}),black=M.dark(),glass=M.glass(),rubber=M.tire();
  const busAxles=kind==='artic18'?[[6.2,.46],[.8,.46],[-6.8,.46]]:[[L/2-1.9,.45],[-L/2+2.35,.46],...(L>=13?[[-L/2+1.05,.44]]:[])];
  const part=(len,center,front,rear)=>{
    const inset=face==='rounded'?.17:face==='compact'?.055:.10,w=W/2;
    const shell=bodyLoft([[-len/2+.065,base,H-.38,w*.89,w*.82],[-len/2+.34,base,H-.09,w,w*.94],[0,base,H-.065,w,w*.96],[len/2-.34,base,H-.09,w,w*.94],[len/2-.065,base,H-.42,w*.89,w*.82]],col,
      busAxles.filter(([x])=>Math.abs(x-center)<len/2).map(([x,r])=>[x-center,r+.073,r]));
    shell.position.x=center;G.add(shell);
    G.add(box(len-.60,.13,W-.16,light,center,H-.08,0));
    // Distinct original front styles and coach luggage hatches; no trademark textures.
    const skirt=urban?base+.10:base+.20;
    for(const z of [-1,1])for(let x=-len/2+.25;x<len/2-.18;x+=.52){
      if(busAxles.some(([a,r])=>Math.abs(a-(x+center))<r+.36))continue;
      G.add(box(Math.min(.50,len/2-x),.13,.052,black,center+x,skirt,z*(W/2-.02)));
    }
    const winY=H-.98,winH=urban?1.11:face==='rounded'?1.04:.93;
    for(const z of [-1,1]){
      G.add(box(len-.6,winH+.13,.045,black,center,winY,z*W/2));
      const count=Math.ceil(len/1.53),step=(len-.65)/count;
      for(let j=0;j<count;j++){
        const x=center-len/2+.33+(j+.5)*step;
        G.add(box(step-.10,winH,.055,glass,x,winY,z*(W/2+.03)));
        if(!urban){
          G.add(box(step-.14,.54,.028,mat(shade(o.color,.83),{r:.43}),x,base+.53,z*(W/2+.019)));
          G.add(box(.14,.035,.038,light,x+.18,base+.63,z*(W/2+.032)));
        }
      }
      G.add(box(len-.42,.045,.045,light,center,Math.max(base+.28,1.06),z*(W/2+.012)));
    }
    // full windscreen, destination display/registration, double headlamps and rear lights
    if(front){
      const x=center+len/2;
      G.add(box(.08,urban?1.58:1.43,W-.18,black,x-.025,H-1.11,0));
      G.add(box(.09,urban?1.20:1.14,W-.33,glass,x+.015,H-1.15,0));
      if(urban){
        G.add(box(.10,.24,1.55,black,x+.055,H-.30,0));
        G.add(box(.11,.08,1.14,mat('#e6bb55',{e:'#d6a53f'}),x+.11,H-.29,0));
      }else{
        G.add(box(.10,.19,W-.46,col,x+.058,H-.37,0));
      }
      if(face==='split')G.add(box(.12,urban?1.20:1.14,.055,black,x+.072,H-1.15,0));
      G.add(box(.13,face==='wide'?.40:.22,W-.45,black,x+.06,base+.31,0));
      for(const z of [-.89,.89]){
        const lamp=face==='rounded'?.31:face==='wide'?.57:.42;
        lens(G,x+.055,base+.44,z,lamp,.11,1);
        G.add(box(.15,.06,.12,M.amber(),x+.09,base+.31,z));
        if(face==='compact')G.add(box(.17,.11,.14,M.head(),x+.09,base+.57,z));
        G.add(box(.34,.12,.27,black,x-.32,H-1.58,z>0?W/2+.19:-W/2-.19));
        G.add(box(.19,.62,.22,black,x-.25,H-1.50,z>0?W/2+.37:-W/2-.37));
      }
      G.add(box(.12,.20,W+.01,black,x-.035,base-.17,0));
    }
    if(rear){
      const x=center-len/2;
      G.add(box(.075,.86,W-.27,glass,x,H-.83,0));
      for(const z of [-.99,.99])G.add(box(.10,.37,.22,mat('#b91c1c'),x-.03,base+.50,z));
      G.add(box(.095,.28,W,black,x,base-.1,0));
      G.add(box(.10,.42,1.15,black,x-.055,base+.46,0));
      for(let j=0;j<4;j++)G.add(box(.11,.035,1.02,light,x-.07,base+.31+j*.09,0));
    }
    const doors=urban?(len>=11?3:2):1;
    for(let i=0;i<doors;i++){
      const x=center+len/2-1.18-i*Math.min(4,len/2);
      G.add(box(urban?.98:.78,H-base-.53,.11,black,x,(H+base)/2-.18,W/2+.03));
      G.add(box(urban?.84:.68,urban?1.25:1.00,.12,glass,x,H-1.07,W/2+.082));
      if(urban)G.add(box(.045,1.87,.13,col,x,base+1.02,W/2+.09));
    }
    G.add(box(Math.min(3.2,len*.5),.18,1.65,light,center-.45,H+.06,0));
    for(let i=0;i<7;i++)G.add(box(.045,.07,1.42,black,center-1.45+i*.27,H+.16,0));
  };
  if(kind==='artic18'){
    part(10,4, true,false);part(7,-5.5,false,true);
    for(let x=-1.85;x<-.95;x+=.13)G.add(box(.10,H-base-.13,W-.17,rubber,x,(H+base)/2,0));
    axle(G,6.2,.46,W,.30,false);axle(G,.8,.46,W,.30,true);axle(G,-6.8,.46,W,.30,true);
  }else{
    part(L,0,true,true);axle(G,L/2-1.9,.45,W,.30,false);axle(G,-L/2+2.35,.46,W,.30,true);
    if(L>=13)axle(G,-L/2+1.05,.44,W,.30,false);
  }
  return G;
}
/* Vlastné modely železničných vozidiel – oceľové dvojkolia, podvozky, detaily skrine a spriahadlá. */
function railRunning(g,len,W){
  const dark=M.frame(),steel=M.steel(),rim=M.rim();
  g.add(box(len-.55,.28,W-.35,dark,0,.65,0));
  for(const a of [-len*.32,len*.32]){
    g.add(box(2.48,.44,W-.48,dark,a,.62,0));
    for(const x of [a-.88,a+.88]){
      g.add(rot(cyl(.10,.10,W-.2,steel,x,.46,0), 'x',Math.PI/2));
      for(const z of [-W*.36,W*.36]){
        g.add(rot(cyl(.46,.46,.20,steel,x,.47,z,28),'x',Math.PI/2));
        g.add(rot(cyl(.49,.49,.055,dark,x,.47,z*.94,28),'x',Math.PI/2));
        g.add(rot(cyl(.17,.17,.24,rim,x,.47,z,16),'x',Math.PI/2));
      }
    }
    for(const z of [-W*.43,W*.43]){
      g.add(box(2.1,.15,.13,steel,a,.78,z));
      for(const x of [a-.6,a+.6])g.add(cyl(.14,.14,.26,dark,x,.94,z,12));
    }
  }
  for(const sign of [-1,1]){
    g.add(box(.56,.12,.17,dark,sign*(len/2+.24),.83,0));
    for(const z of [-W*.29,W*.29]){
      g.add(rot(cyl(.15,.15,.31,steel,sign*(len/2+.08),.86,z),'z',Math.PI/2));
      g.add(rot(cyl(.19,.19,.08,dark,sign*(len/2+.25),.86,z),'z',Math.PI/2));
    }
  }
}
function railWagon(kind){
  const G=new T.Group(),W=2.85,L=13.3,frame=M.frame(),metal=M.steel();
  railRunning(G,L,W);
  G.add(box(L,.26,W,frame,0,1.05,0));
  if(kind==='bulk'){
    const paint=mat('#696e61',{m:.32}),inside=mat('#42463e',{m:.25});
    G.add(box(L-.5,.14,W-.2,inside,0,1.23,0));
    for(const z of [-1,1]){
      G.add(box(L-.5,1.5,.13,paint,0,2,z*(W/2-.09)));
      G.add(box(L-.42,.13,.19,metal,0,2.77,z*(W/2-.09)));
      for(let x=-5.7;x<=5.7;x+=1.14)G.add(box(.14,1.55,.14,metal,x,2,z*(W/2)));
    }
    for(const sign of [-1,1])G.add(box(.15,1.55,W-.2,paint,sign*(L/2-.29),2,0));
  } else if(kind==='covered'){
    const paint=mat('#8b4934',{m:.22}),door=mat('#735044',{m:.22});
    G.add(prof([[-6.3,1.17],[6.3,1.17],[6.3,3.54],[5.95,3.78],[-5.95,3.78],[-6.3,3.52]],W-.12,paint,.07));
    G.add(box(L-.52,.11,W-.03,metal,0,3.77,0));
    for(const z of [-1,1]){
      G.add(box(3.1,2.42,.09,door,0,2.39,z*W/2));
      for(const x of [-5.8,-4.1,-2.36,-1.62,1.62,2.36,4.1,5.8])G.add(box(.07,2.4,.09,metal,x,2.4,z*W/2));
      G.add(box(3.2,.09,.13,metal,0,3.61,z*W/2));
      G.add(box(.16,.42,.13,M.dark(),.9,2.38,z*(W/2+.06)));
    }
  }else if(['coach','dining','sleeper'].includes(kind)){
    const paint=mat(kind==='sleeper'?'#d1d6e0':kind==='dining'?'#eee0cc':'#d9e3eb',{m:.22}),blue=mat(kind==='sleeper'?'#49385b':kind==='dining'?'#9c4339':'#235b94',{m:.27}),glass=mat('#17354e',{m:.25});
    G.add(prof([[-6.3,1.18],[6.3,1.18],[6.3,3.55],[5.98,3.78],[-5.98,3.78],[-6.3,3.55]],W-.09,paint,.09));
    G.add(box(L-.5,.14,W-.08,metal,0,3.74,0));
    for(const z of [-1,1]){
      G.add(box(L-.6,.48,.06,blue,0,1.76,z*W/2));
      for(let x=-4.5;x<=4.51;x+=1.29)G.add(box(.94,.82,.055,glass,x,2.78,z*(W/2+.011)));
      for(const x of [-5.62,5.62]){G.add(box(.7,1.9,.07,blue,x,2.2,z*W/2));G.add(box(.46,.64,.08,glass,x,2.82,z*(W/2+.025)));}
    }
    for(const x of [-6.4,6.4])G.add(box(.2,1.8,1.05,M.dark(),x,2.15,0));
  }else if(kind==='tank'){
    const tank=cyl(1.16,1.16,L-1.6,mat('#c5c6c1',{m:.55}),0,2.46,0,36);tank.rotation.z=Math.PI/2;G.add(tank);
    for(const x of [-4.6,4.6]){G.add(box(.8,.58,W-.4,frame,x,1.45,0));const band=cyl(1.19,1.19,.13,metal,x,2.46,0,36);band.rotation.z=Math.PI/2;G.add(band);}
    G.add(box(2.4,.08,.56,frame,0,3.68,0));G.add(cyl(.34,.34,.16,metal,0,3.81,0,16));
  }else if(kind==='hopper'){
    const paint=mat('#8b957b',{m:.32});
    for(const z of [-1,1]){G.add(box(L-.5,1.55,.13,paint,0,2.62,z*(W/2-.13)));for(const x of [-5.7,-3.8,-1.9,0,1.9,3.8,5.7])G.add(box(.12,1.65,.16,metal,x,2.62,z*(W/2-.1)));}
    for(const x of [-4,0,4]){const bay=prof([[-1.85,2.1],[-.65,1.25],[.65,1.25],[1.85,2.1]],W-.45,paint,.07);bay.position.x=x;G.add(bay);}
    G.add(box(L-.5,.12,W-.3,paint,0,3.43,0));
  }else{
    for(const [x,color] of [[-3.05,'#55747b'],[3.05,'#ad693e']]){
      const p=mat(color,{m:.28}),rib=mat(shade(color,.75),{m:.3});
      G.add(box(5.96,2.59,2.55,p,x,2.55,0));
      for(const z of [-1,1])for(let t=-2.82;t<2.9;t+=.27)G.add(box(.055,2.43,.055,rib,x+t,2.55,z*1.29));
      for(const y of [1.32,3.79])for(const z of [-1,1])G.add(box(5.96,.08,.08,M.steel(),x,y,z*1.29));
      for(const side of [-1,1])for(const z of [-.65,.65])G.add(box(.05,2.47,.05,M.steel(),x+side*2.99,2.55,z));
    }
  }
  return G;
}
function railWorkMachine(o){
  const g=new T.Group(),W=2.85,L=16,base=M.frame(),yellow=mat('#d7a327',{m:.32}),metal=M.steel(),glass=M.glass();
  railRunning(g,L,W);g.add(box(L,.35,W,base,0,1.12,0));g.add(box(3,2.2,W-.15,yellow,5.7,2.45,0));
  for(const z of [-1,1])g.add(box(2.45,.84,.06,glass,5.7,2.97,z*W/2));g.add(box(.08,.84,W-1,glass,7.23,2.97,0));
  if(o.cls==='crane'){
    g.add(box(4.1,1.05,2.65,yellow,-1,1.83,0));g.add(cyl(1.05,1.05,.35,metal,-1,2.47,0,24));
    const arm=box(9,.52,.52,yellow,0,5.1,0);arm.rotation.z=.55;g.add(arm);g.add(box(.12,2.4,.12,base,3.7,6.17,0));g.add(box(.8,.22,.85,metal,3.7,4.95,0));
  }else if(o.cls==='layer'){
    for(const z of [-1,1]){g.add(box(12,.25,.23,yellow,-1,3.55,z*1.25));for(const x of [-6,-2,2,4])g.add(box(.19,2.45,.19,metal,x,2.4,z*1.25));}
    g.add(box(9,.22,1.7,metal,-1,1.47,0));for(let x=-5;x<4;x+=.8)g.add(box(.16,.18,2.2,base,x,1.61,0));
  }else{
    g.add(box(6,1.95,2.7,yellow,-2,2.25,0));for(const z of [-1,1])for(const x of [-3,-1,1]){g.add(box(.25,1.45,.22,metal,x,.82,z*.75));g.add(box(.22,.55,.18,base,x,.25,z*.75));}
    g.add(box(3.1,.12,2.36,metal,.3,2.85,0));
  }
  return g;
}
function railLocomotive(o){
  const G=new T.Group(),unit=['dmu','emu'].includes(o.cls),electric=['electric','express','emu'].includes(o.cls),L=unit?23.6:o.cls==='heavy'?20.5:o.cls==='express'?19.5:electric?18.4:17.2,W=3.0,H=4.05,
    paint=mat(o.color,{m:.32}),dark=M.frame(),roof=mat('#535a60',{m:.3}),trim=M.steel(),glass=M.glass();
  railRunning(G,L,W);
  const x=L/2;
  G.add(prof([[-x+.22,1.12],[x-.22,1.12],[x-.08,2.85],[x-.43,3.68],[x-1.6,H],[-x+1.6,H],[-x+.43,3.68],[-x+.08,2.85]],W-.16,paint,.11));
  G.add(box(L-3.15,.12,W-.3,roof,0,H,0));
  G.add(box(L-1.3,.16,W-.04,trim,0,1.35,0));
  for(const z of [-1,1]){
    for(const end of [-1,1]){
      G.add(box(1.42,.8,.075,glass,end*(x-1.25),3.14,z*W/2));
      G.add(box(.68,1.95,.055,mat(shade(o.color,.77),{m:.2}),end*(x-2.52),2.4,z*W/2));
      G.add(box(.13,.25,.07,trim,end*(x-2.4),2.12,z*(W/2+.03)));
      G.add(box(.8,.09,.24,trim,end*(x-2.52),1.2,z*(W/2+.1)));
    }
    if(unit){for(let i=-7;i<=7;i+=1.38)G.add(box(1.02,.86,.075,glass,i,2.95,z*W/2));}else for(let i=-4.5;i<4.6;i+=.17)G.add(box(.07,.77,.06,dark,i,2.95,z*W/2));
    G.add(box(8.7,.12,.06,trim,0,2.05,z*W/2));
    for(const at of [-3.6,0,3.6])G.add(box(.06,1.4,.07,dark,at,2.42,z*W/2));
  }
  for(const sign of [-1,1]){
    const face=sign*(x-.13);
    for(const z of [-.67,.67]){
      const pane=box(.08,.72,1.03,glass,sign*(x-.33),3.29,z);pane.rotation.z=sign*.25;G.add(pane);
      G.add(box(.08,.23,.3,M.head(),face,1.92,z));
      G.add(box(.085,.12,.18,M.tail(),face,1.61,z));
    }
    G.add(box(.09,.18,.19,M.head(),sign*(x-.55),3.74,0));
    G.add(box(.08,.36,W-.25,trim,face,1.3,0));
  }
  if(electric){
    for(const at of [-4.3,4.3]){
      G.add(box(1.9,.13,1.7,dark,at,H+.08,0));
      for(const z of [-.6,.6]){
        G.add(cyl(.13,.13,.17,mat('#a35c36'),at-.65,H+.22,z,12));
        const arm=box(1.28,.07,.07,trim,at-.33,H+.53,z);arm.rotation.z=.55;G.add(arm);
        const arm2=box(1.05,.07,.07,trim,at+.55,H+.48,z);arm2.rotation.z=-.66;G.add(arm2);
      }
      G.add(box(.2,.07,1.7,trim,at+.02,H+.88,0));
    }
  }else{
    for(const at of [-2.4,0,2.4]){
      G.add(box(1.77,.16,2.2,roof,at,H+.14,0));
      for(let dx=-.7;dx<.8;dx+=.2)G.add(box(.08,.025,1.94,dark,at+dx,H+.23,0));
    }
    G.add(box(.65,.23,.85,dark,3.85,H+.18,0));
  }
  for(const [i,kind] of (o.wagons||[]).slice(0,2).entries()){
    const wagon=railWagon(kind);wagon.position.x=-(L/2+6.65+.65+i*13.9);G.add(wagon);
  }
  return G;
}


function aircraft(o){
  const g=new T.Group(),paint=mat(o.color),white=M.white(),glass=M.glass(),steel=M.chrome(),dark=M.dark();
  const jet=o.id==='jet',pax=jet||o.id==='commuter',span=jet?6.1:o.id==='feeder'?4.8:5.6;
  const profile=[[-5.7,0],[-5.55,.14],[-4,.36],[-2.8,.61],[3.25,.61],[3.92,.55],[4.42,.39],[4.83,.16],[4.89,0]];
  g.add(rot(mesh(new T.LatheGeometry(profile.map(([x,r])=>new T.Vector2(r,x)),28),white),'z',-Math.PI/2));
  g.add(prof([[-5.25,.05],[-5.5,2.1],[-4.96,2.08],[-3.4,.32]],.14,paint));
  for(const s of [-1,1]){
    const tip=jet?-2.25:-.92;
    g.add(rot(prof([[1.25,0],[tip+.56,s*span],[tip,s*span],[-1.28,0]],.12,steel,.025),'x',Math.PI/2));
    g.add(rot(prof([[-3.58,0],[-4.85,s*2.15],[-5.38,s*2.15],[-4.94,0]],.095,paint,.02),'x',Math.PI/2));
    g.add(box(.56,.14,.12,s>0?mat('#119966'):M.tail(),tip+.28,0,s*span));
    g.add(box(6,.12,.04,paint,.2,-.12,s*.59));
    g.add(rot(box(.58,.21,.08,glass,3.98,.17,s*.46),'y',s*.34));
    if(pax)for(let i=0;i<(jet?19:13);i++)g.add(box(.14,.16,.055,glass,2.91-i*(jet?.295:.43),.16,s*.586));
    else g.add(box(1.34,.58,.055,M.grey(),-1.85,.04,s*.59));
    const z=s*2.02,x=jet?.38:1.04;
    g.add(box(.78,.45,.12,steel,x-.25,-.22,z));
    g.add(rot(cyl(.39,.29,1.43,paint,x,-.56,z,24),'z',-Math.PI/2));
    g.add(rot(cyl(.34,.34,.06,dark,x+.71,-.56,z,24),'z',-Math.PI/2));
    g.add(rot(cyl(.045,.15,.25,steel,x+.85,-.56,z),'z',-Math.PI/2));
    if(!jet)for(const a of [.3,1.87])g.add(rot(box(.045,1.85,.085,dark,x+.82,-.56,z),'x',a));
  }
  g.scale.x=jet?1.26:o.id==='feeder'?.78:1;
  return g;
}

function cargoShip(o){
  const g=new T.Group(),hull=mat('#193444'),red=mat('#9f3c30'),paint=mat(o.color||'#157890'),deck=M.steel(),cab=M.white(),glass=M.glass(),dark=M.dark();
  const tug=o.id==='tow',oil=o.id==='oil',boxes=o.id==='box'||o.cls==='boxes';
  function body(a,b,w,h){
    const outline=[[a+.32,-w*.5],[b-1.42,-w*.5],[b-.54,-w*.36],[b,-w*.12],[b,w*.12],[b-.54,w*.36],[b-1.42,w*.5],[a+.32,w*.5],[a,w*.4],[a,-w*.4]];
    for(const [y,d,m] of [[.14,.28,red],[.28+h/2,h,hull],[h+.32,.08,deck]]){
      const shape=rot(prof(outline,d,m,.025),'x',Math.PI/2);shape.position.y=y;g.add(shape);
    }
    for(const side of [-1,1]){
      g.add(box(b-a-1.75,.12,.08,paint,(a+b-1.1)/2,h+.39,side*w*.49));
      for(let x=a+.55;x<b-1.4;x+=1.36)g.add(box(.14,.28,.13,dark,x,h+.46,side*w*.43));
    }
  }
  if(tug){body(-8,-3.45,2.1,.64);body(-3.42,8,2.65,.64);}
  else body(-7,7,2.5,.64);
  const x=tug?-6.34:-5.32,a=tug?-3.12:-3.71,b=tug?6.6:5.48,L=b-a,c=(a+b)/2;
  g.add(box(2.35,.86,1.9,cab,x,1.4,0));
  g.add(box(1.75,.42,1.8,paint,x+.23,2,0));
  g.add(box(1.68,.46,1.88,glass,x+.27,2.42,0));
  g.add(box(1.98,.12,2.04,cab,x+.27,2.7,0));
  for(const z of [-.9,.9]){
    for(let i=0;i<5;i++)g.add(box(.31,.28,.16,glass,x-.87+i*.43,1.51,z));
    for(let i=0;i<4;i++)g.add(box(.065,.48,.12,cab,x-.54+i*.54,2.43,z));
    g.add(cyl(.14,.18,1.4,dark,x-1,2.06,z*.75));
  }
  g.add(cyl(.045,.065,.97,cab,x,3.2,0),box(.11,.08,.91,dark,x,3.65,0));
  g.add(box(L,.16,2.1,dark,c,1.08,0));
  if(oil){
    for(let i=0;i<4;i++){
      const px=a+1.12+i*L/4;
      g.add(cyl(.78,.78,.62,M.chrome(),px,1.43,0,24),cyl(.24,.24,.14,red,px,1.78,0));
    }
    for(const z of [-.84,.84])g.add(box(L,.13,.13,paint,c,1.67,z));
    g.add(box(L,.08,.28,deck,c,1.97,0));
  }else if(boxes&&o.cls!=='empty'){
    const colors=[paint,red,mat('#dca13f'),mat('#498879'),mat('#446088')];
    for(let i=0;i<5;i++)for(let j=0;j<3;j++)for(let k=0;k<(i===4?1:2);k++){
      const px=a+(i+.5)*L/5,pz=(j-1)*.68,y=1.48+k*.69;
      g.add(box(L/5-.06,.65,.64,colors[(i+2*j+3*k)%5],px,y,pz));
      if(j!==1)for(let t=-3;t<=3;t++)g.add(box(.036,.58,.03,deck,px+t*.22,y,pz*1.48));
    }
  }else{
    for(const z of [-1,1])g.add(box(L,.58,.14,paint,c,1.38,z));
    for(const px of [a,b])g.add(box(.13,.58,2,paint,px,1.38,0));
    if(o.cls==='steel')for(let i=-2;i<=2;i++)g.add(box(L-.4,.44,.32,deck,c,1.39,i*.37));
    else if(o.cls!=='empty')for(let i=0;i<5;i++){
      const pile=mesh(new T.CylinderGeometry(.3,1,1.3,9),mat('#998e7c'),a+(i+.5)*L/5,1.31,0);
      pile.scale.set(1.14,.62,.94);g.add(pile);
    }
  }
  return g;
}
function build(spec) {
  const o = Object.assign({ color: '#1f6feb', ini: '' }, spec);
  let G;
  switch (o.cat) {
    case 'car': G = car(o); break;
    case 'ship': G = cargoShip(o); break;
    case 'aircraft': G = aircraft(o); break;
    case 'bus': G = passengerBus(o); break;
    case 'train': G = railLocomotive(o); break;
    case 'railwork': G=railWorkMachine(o);break;
    case 'railwagon': G = railWagon(o.cls); break;
    case 'van': G = van(o); break;
    case 'c75': case 'c12': G = rigid(o, o.cat); break;
    case 'tractor': G = tractor(o);
      if (o.trl&&!o.trl.drawbar&&!/drawbar/.test(o.trl.id||'')) { const t = trailer(Object.assign({}, o, o.trl)); t.position.x = 1.45 - t.userData.kingpin; G.add(t); if(t.userData.rig)G.userData.rig=t.userData.rig; }
      break;
    case 'tipper': G = tipper(o); break;
    case 'trailer': G = trailer(o); break;
    case 'machine': {
      const k = o.cls || 'excavator';
      G = ['telehandler','grader','paver','milling','crusher','screen','mixer','pump','sweeper','water'].includes(k)?specialMachine(o,k):k === 'loader' ? loader(o) : k === 'dozer' ? dozer(o) : k === 'roller' ? roller(o) : k === 'dumper' ? dumper(o) : k === 'crane' ? crane(o) : k === 'backhoe' ? backhoe(o) : excavator(o, k);
      break;
    }
    default: G = van(o);
  }
  if((o.cat==='c12'||o.cat==='tipper'||o.cat==='van')&&o.trl&&(o.trl.drawbar||/drawbar/.test(o.trl.id||''))){const t=trailer({...o,...o.trl});t.position.x=-t.userData.len-.18;G.add(t);}
  const rig=G.userData.rig||{};batchStatic(G,new Set(Object.values(rig).filter(v=>v && v.isObject3D)));
  // vycentrovať na zem
  const b = new T.Box3().setFromObject(G), c = new T.Vector3(); b.getCenter(c);
  const P = new T.Group(); G.position.x -= c.x; G.position.z -= c.z; G.position.y -= b.min.y; P.add(G);
  P.userData.size = b.getSize(new T.Vector3()); P.userData.rig = G.userData.rig;
  return P;
}
function dispose(o) {
  o.traverse(n => { if (n.geometry) n.geometry.dispose(); });
}
function stage(obj, shadow = true) {
  const S = new T.Scene();
  S.add(new T.HemisphereLight(0xe5edf5, 0x5b5751, .83));
  const d = new T.DirectionalLight(0xfff7ee, 2.1); d.position.set(8, 12, 10); d.castShadow = shadow;
  const sz = obj.userData.size, m = Math.max(sz.x, sz.z) * .75 + 2;
  Object.assign(d.shadow.camera, { left: -m, right: m, top: m, bottom: -m, near: .5, far: 60 }); d.shadow.mapSize.set(1024, 1024); d.shadow.bias = -.0005; d.shadow.radius = 4;
  S.add(d);
  const f = new T.DirectionalLight(0xdce9ff, .65); f.position.set(-6, 5, -8); S.add(f);
  if (shadow) { const g = new T.Mesh(new T.PlaneGeometry(80, 80), new T.ShadowMaterial({ opacity: .22 })); g.rotation.x = -Math.PI / 2; g.receiveShadow = true; S.add(g); }
  S.add(obj);
  return S;
}
// kamera tak, aby sa model zmestil
function frame(cam, obj, yaw, pitch, aspect, pad = 1.08) {
  const s = obj.userData.size, cy = s.y * .45, v = new T.Vector3();
  const pts = []; for (const x of [-s.x / 2, s.x / 2]) for (const y of [0, s.y]) for (const z of [-s.z / 2, s.z / 2]) pts.push([x, y, z]);
  cam.aspect = aspect; cam.updateProjectionMatrix();
  let dist = Math.hypot(s.x, s.y, s.z) * 1.6;
  for (let it = 0; it < 4; it++) {
    cam.position.set(Math.cos(yaw) * Math.cos(pitch) * dist, cy + Math.sin(pitch) * dist, Math.sin(yaw) * Math.cos(pitch) * dist);
    cam.lookAt(0, cy, 0); cam.updateMatrixWorld();
    let e = 0; for (const p of pts) { v.set(p[0], p[1], p[2]).project(cam); e = Math.max(e, Math.abs(v.x), Math.abs(v.y)); }
    dist *= e * pad / .92;
  }
  cam.position.set(Math.cos(yaw) * Math.cos(pitch) * dist, cy + Math.sin(pitch) * dist, Math.sin(yaw) * Math.cos(pitch) * dist);
  cam.lookAt(0, cy, 0); cam.updateProjectionMatrix();
}
function key(spec) { return [spec.cat, spec.id, spec.body, spec.cls, spec.face, spec.attachment, spec.axles, spec.color, spec.ini, spec.trl && spec.trl.id, (spec.eq || []).join(','),(spec.wagons||[]).join(',')].join('|'); }
function render(spec, w, h, yaw, pitch, shadow = true, fov = 30) {
  const obj = build(spec), S = stage(obj, shadow), cam = new T.PerspectiveCamera(fov, w / h, .1, 400);
  frame(cam, obj, yaw, pitch, w / h, 1.0);
  R.setSize(w, h, false); R.setClearColor(0x000000, 0); R.render(S, cam);
  const url = R.domElement.toDataURL('image/png');
  dispose(S);
  return url;
}
function thumb(spec, w = 360, h = 220) {
  if (!OK) return null;
  const k = 't|' + key(spec) + '|' + w + 'x' + h;
  if (!CACHE.has(k)) { try { cacheImage(k, render(spec, w, h, .62, .25)); } catch (e) { return null; } }
  return CACHE.get(k);
}
// ikonka pre mapu pod uhlom (8 smerov), smer 0 = na východ (vpravo), proti smeru hodín (ako na mape: kladný = hore)
function sprite(spec, dir) {
  if (!OK) return null;
  const d = ((Math.round(dir) % 8) + 8) % 8, k = 's|' + key(spec) + '|' + d;
  if (!CACHE.has(k)) {
    try {
      // kamera zo severovýchodu zhora; otáčame model
      const yaw = Math.PI / 2 - d * Math.PI / 4;
      const obj = build(spec); obj.rotation.y = d * Math.PI / 4;
      const S = stage(obj, true), cam = new T.PerspectiveCamera(26, 1.25, .1, 400);
      const s = obj.userData.size, r = Math.max(s.x, s.z, s.y) * .62;
      const dist = r / Math.sin(13 * Math.PI / 180) * 1.0, p = .95;
      cam.position.set(0, Math.sin(p) * dist + s.y * .3, Math.cos(p) * dist); cam.lookAt(0, s.y * .3, 0); cam.updateProjectionMatrix();
      R.setSize(120, 96, false); R.setClearColor(0, 0); R.render(S, cam);
      cacheImage(k, R.domElement.toDataURL('image/png')); dispose(S); void yaw;
    } catch (e) { return null; }
  }
  return CACHE.get(k);
}
// interaktívny prehliadač: ťahaním otáčate, kolieskom približujete
function viewer(el, spec) {
  if (!OK) return null;
  const rr = new T.WebGLRenderer({ antialias: true, alpha: true });
  rr.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); rr.outputColorSpace = T.SRGBColorSpace; rr.toneMapping = T.ACESFilmicToneMapping; rr.toneMappingExposure = 1.05; rr.shadowMap.enabled = true; rr.shadowMap.type = T.PCFShadowMap;
  const cv = rr.domElement; cv.className = 'm3d-cv'; el.appendChild(cv);
  let obj = build(spec), S = stage(obj, true);
  const cam = new T.PerspectiveCamera(30, 1.6, .1, 500);
  let yaw = .62, pitch = .28, zoom = 1.1, drag = null, auto = true, alive = true, last = 0, idle = 0;
  const size = () => { const w = el.clientWidth || 400, h = el.clientHeight || 240; rr.setSize(w, h, false); cv.style.width = '100%'; cv.style.height = '100%'; return w / h; };
  let asp = size();
  const ro = new ResizeObserver(() => { asp = size(); }); ro.observe(el);
  const down = e => { drag = [e.clientX, e.clientY, yaw, pitch]; auto = false; cv.setPointerCapture(e.pointerId); };
  const move = e => { if (!drag) return; yaw = drag[2] + (e.clientX - drag[0]) * .01; pitch = Math.max(.05, Math.min(1.2, drag[3] + (e.clientY - drag[1]) * .006)); };
  const up = () => { drag = null; idle = performance.now(); };
  const wheel = e => { e.preventDefault(); zoom = Math.max(.6, Math.min(1.8, zoom * (e.deltaY > 0 ? 1.08 : .93))); };
  cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('wheel', wheel, { passive: false });
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function loop(t) {
    if (!alive) return;
    if (!el.isConnected) { api.destroy(); return; }
    if (!auto && !drag && idle && t - idle > 4000) auto = true;
    if (auto && !reduce && last) yaw += (t - last) * .00025;
    last = t;
    frame(cam, obj, yaw, pitch, asp, zoom); rr.render(S, cam);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
  const api = {
    set(sp) { dispose(S); obj = build(sp); S = stage(obj, true); },
    destroy() { if (!alive) return; alive = false; ro.disconnect(); dispose(S); rr.dispose(); if (rr.forceContextLoss) rr.forceContextLoss(); cv.remove(); }
  };
  return api;
}
window.M3D = { h: () => ({ T, mat, M, box, cyl, prof, pos, wheel, livTex, shade, stage, dispose, batchStatic }), load, ok: () => !!OK, thumb, peek: (spec, w = 360, h = 220) => CACHE.get('t|' + key(spec) + '|' + w + 'x' + h) || null, sprite, viewer, build: s => (OK ? build(s) : null) };
})();
