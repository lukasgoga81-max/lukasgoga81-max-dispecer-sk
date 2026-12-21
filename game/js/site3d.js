/* Dispečer SK – 3D stavenisko: živá scéna stavby podľa skutočného postupu prác.
   Bager kope, sklápače odvážajú zeminu, nakladač nakladá, buldozér rozhŕňa, valec hutní, žeriav osádza
   a stavba rastie podľa fáz. Používa three.js a modely z models3d.js. */
(function () {
'use strict';
let T, H;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);
const seg = (p, a, b) => clamp((p - a) / (b - a));

// ---------- rozloženie podľa typu stavby ----------
const ARCH = {
  house:   { pit: [14, 11, 2.4], fp: [10, 8], heap: [14, -10] },
  block:   { pit: [26, 15, 3.4], fp: [22, 11], heap: [-19, -9] },
  hall:    { pit: [32, 20, .7], fp: [30, 18], heap: [-19, -12] },
  earth:   { pit: [24, 15, 3.2], fp: null, heap: [14, -10] },
  garden:  { pond: 4.2, heap: [9, -9] },
  road:    { strip: [-28, 28, 7.5] },
  parking: { area: [30, 20] },
  trench:  { trench: [-24, 24, 1.3, 2] },
  wall:    { wall: [-20, 20] },
  bridge:  { bridge: [-16, 16] },
  quarry:  {},
  grading: {},motorway:{},tunnel:{heap:[15,12]},rail:{},bus:{},sidewalk:{strip:[-24,24,2.8]},
  demolition:{},cargo:{},driveway:{},garage:{},slab:{},fence:{},flood:{}
};

// ---------- pomocné tvary ----------
const TERRAIN=new Map();
function terrainRand(i){const x=Math.sin(i*127.1+311.7)*43758.5453;return x-Math.floor(x);}
function terrainMat(color){
  if(TERRAIN.has(color))return TERRAIN.get(color);
  const t=canvasTex(128,128,(c,w,h)=>{
    const data=c.createImageData(w,h);
    for(let i=0;i<w*h;i++){
      const x=i%w,y=Math.floor(i/w),grain=.82+.17*terrainRand(i+5),field=.08*Math.sin(x*.17)*Math.sin(y*.19);
      const v=Math.max(0,Math.min(255,Math.round((grain+field)*255)));
      data.data.set([v,v,v,255],i*4);
    }
    c.putImageData(data,0,0);
  });
  const mat=new T.MeshStandardMaterial({color,map:t,roughness:1,metalness:0});TERRAIN.set(color,mat);return mat;
}
function groundBox(w,h,d,m,x,y,z){
  const o=H.box(w,h,d,m,x,y,z);
  if(m.map){
    const uv=o.geometry.getAttribute('uv'),p=o.geometry.getAttribute('position');
    // Rovnaká mierka textúry bez ohľadu na rozmery plochy.
    for(let i=0;i<uv.count;i++)uv.setXY(i,p.getX(i)/6,p.getZ(i)/6);
    uv.needsUpdate=true;
  }
  return o;
}
function rectRing(G, outer, inner, y, m) { // obdĺžnik s otvorom: [x0,z0,x1,z1]
  const [X0, Z0, X1, Z1] = outer, [x0, z0, x1, z1] = inner;
  const add = (a, b, c, d) => { if (c - a <= 0 || d - b <= 0) return; const o = groundBox(c - a, .02, d - b, m, (a + c) / 2, y - .01, (b + d) / 2); o.castShadow = false; G.add(o); };
  add(X0, Z0, X1, z0); add(X0, z1, X1, Z1); add(X0, z0, x0, z1); add(x1, z0, X1, z1);
}
function tree(G, x, z, s = 1) {
  const h=(4.6+terrainRand(Math.round(x*11+z*13))*2.2)*s;
  G.add(H.cyl(.10*s,.20*s,h*.50,H.mat('#655445',{r:1}),x,h*.25,z,8));
  const greens=['#566e42','#4c653a','#637749','#50683e'],col=greens[Math.abs(Math.round(x*7+z))%greens.length];
  const crownMat=H.mat(col,{r:1,m:0});
  // Organické koruny, nie pravidelné kužele. Len tri nízkopolygónové vrstvy.
  for(let i=0;i<3;i++){
    const a=2.4*i+ x*.3+z*.13;
    const c=new T.Mesh(new T.SphereGeometry(1,9,6),crownMat);
    c.scale.set((1.10+i*.18)*s,h*.30,(1.02+i*.18)*s);
    c.position.set(x+Math.cos(a)*s*.57,h*(.63+i*.075),z+Math.sin(a)*s*.57);c.rotation.y=a;c.castShadow=true;G.add(c);
  }
}
function heapMesh(col) {
  const verts=[],colors=[],n=25,levels=[0,.17,.37,.59,.79],base=new T.Color(col);
  const point=(k,i)=>{
    const a=i*2*Math.PI/n,t=levels[k],r=(1-t)*(1+.12*Math.sin(a*3+1.6)+.06*Math.sin(a*7+k));
    return [r*Math.cos(a)+t*.13,-.5+t*1.14+.025*Math.sin(a*5+k)*t,r*Math.sin(a)-t*.10];
  };
  const tri=(a,b,c,seed)=>{verts.push(...a,...b,...c);const v=base.clone().multiplyScalar(.88+.21*terrainRand(seed));for(let i=0;i<3;i++)colors.push(v.r,v.g,v.b);};
  for(let k=0;k<levels.length-1;k++)for(let i=0;i<n;i++){
    const a=point(k,i),b=point(k,i+1),c=point(k+1,i),d=point(k+1,i+1);tri(a,c,b,k*n+i);tri(b,c,d,100+k*n+i);
  }
  for(let i=0;i<n;i++)tri(point(levels.length-1,i),[.14,.50,-.10],point(levels.length-1,i+1),300+i);
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(verts,3));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.computeVertexNormals();
  // Materiál zdieľaný medzi hromadami, farba je súčasťou geometrie.
  const key='heap-vertex';let material=TERRAIN.get(key);
  if(!material){material=new T.MeshStandardMaterial({vertexColors:true,roughness:1,metalness:0});TERRAIN.set(key,material);}
  const m=new T.Mesh(g,material);m.castShadow=true;m.receiveShadow=true;return m;
}
function setHeap(m, vol, x, z, maxR) { // objem 0..1
  m.visible = !!(vol > .01); if (!m.visible) return;
  const r = maxR * Math.cbrt(vol), h = r * .55; m.scale.set(r, h, r); m.position.set(x, h / 2 - .02, z);
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; return t;
}
const NIGHT_MATS = new Set();
function winMat(base, cols, rows) {
  const draw = (lit) => (x, w, h) => {
    x.fillStyle = lit ? '#000' : base; x.fillRect(0, 0, w, h);
    const cw = w / cols, rh = h / rows;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const on = ((i * 7 + j * 13) % 5) < 3;
      x.fillStyle = lit ? (on ? '#ffcf7a' : '#000') : '#2b3a4a'; x.fillRect(i * cw + cw * .25, j * rh + rh * .22, cw * .5, rh * .5);
      if (!lit) { x.fillStyle = '#e8e4da'; x.fillRect(i * cw + cw * .22, j * rh + rh * .72, cw * .56, rh * .05); }
    }
  };
  const m = new T.MeshStandardMaterial({ map: canvasTex(256, 128, draw(false)), emissiveMap: canvasTex(256, 128, draw(true)), emissive: new T.Color(0xffffff), emissiveIntensity: 0, roughness: .8, metalness: 0 });
  m.userData.sceneLocal=true;NIGHT_MATS.add(m); return m;
}
let LAMP = null;
function lampMat() { if (!LAMP) { LAMP = new T.MeshStandardMaterial({ color: 0xfff7d6, emissive: new T.Color(0xffd27a), emissiveIntensity: .2, roughness: .3 }); NIGHT_MATS.add(LAMP); } return LAMP; }
function setNight(n) { for (const m of NIGHT_MATS) m.emissiveIntensity = m === LAMP ? .15 + n * 1.6 : n * 1.1; }
// počasie v 3D: dážď, sneh, hmla
const WXF = { burka:.36, jasno: 1, oblacno: .72, dazd: .5, hmla: .6, sneh: .62, polado: .68 };
function weather3d(R, kind, dt, time) {
  if (R.wxKind !== kind) {
    if (R.wxObj) { R.S.remove(R.wxObj); R.wxObj.geometry.dispose(); R.wxObj = null; }
    R.wxKind = kind;
    if (kind === 'dazd' || kind === 'sneh') {
      const n = kind === 'dazd' ? 2600 : 2200, pos = new Float32Array(n * (kind === 'dazd' ? 6 : 3)), g = new T.BufferGeometry();
      for (let i = 0; i < n; i++) { const x = (Math.random() - .5) * 180, y = Math.random() * 60, z = (Math.random() - .5) * 140; if (kind === 'dazd') pos.set([x, y, z, x - .15, y - 1.1, z], i * 6); else pos.set([x, y, z], i * 3); }
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      R.wxObj = kind === 'dazd' ? new T.LineSegments(g, new T.LineBasicMaterial({ color: 0x9fb4c8, transparent: true, opacity: .55 })) : new T.Points(g, new T.PointsMaterial({ color: 0xffffff, size: .32, transparent: true, opacity: .9 }));
      R.wxObj.frustumCulled = false; R.S.add(R.wxObj);
    }
  }
  if (R.wxObj) {
    const a = R.wxObj.geometry.attributes.position, arr = a.array, rain = R.wxKind === 'dazd', st = rain ? 6 : 3, sp = rain ? 34 : 2.4;
    for (let i = 0; i < arr.length; i += st) {
      const dy = sp * dt; arr[i + 1] -= dy; if (rain) arr[i + 4] -= dy; else arr[i] += Math.sin(time * .8 + i) * .01;
      if (arr[i + 1] < 0) { arr[i + 1] += 60; if (rain) arr[i + 4] += 60; }
    }
    a.needsUpdate = true;
  }
}
function atmosphere(R, st, dt, time) {
  const h = st.hour == null ? 12 : st.hour, day = clamp(Math.min((h - 5) / 2.5, (21 - h) / 2.5)), wf = WXF[st.wx] || 1;
  const grey = 1 - wf;
  const sky = new T.Color().setRGB(lerp(.05, lerp(.8, .68, grey), day), lerp(.07, lerp(.86, .7, grey), day), lerp(.14, lerp(.92, .72, grey), day));
  R.S.background = sky; R.S.fog.color.copy(sky);
  const fb = R.fogBase || [90, 230];
  const fogF = st.wx === 'hmla' ? [12, fb[1] * .45] : st.wx === 'dazd' || st.wx === 'sneh' ? [fb[0] * .5, fb[1] * .9] : fb;
  R.S.fog.near = fogF[0]; R.S.fog.far = fogF[1];
  R.sun.intensity = (.2 + 2 * day) * (.35 + .65 * wf); R.hemi.intensity = .3 + .75 * day;
  setNight(1 - day);
  weather3d(R, st.wx==='burka'?'dazd':st.wx || 'jasno', dt, time);
}
function worker(col) {
  const g = new T.Group();
  const legs=[];
  for(const side of [-1,1]){
    const hip=new T.Group();hip.position.set(side*.108,.82,0);
    hip.add(H.box(.16,.76,.19,H.mat('#263747'),0,-.38,0),H.box(.17,.11,.29,H.M.dark(),0,-.755,.04));g.add(hip);
    const arm=new T.Group();arm.position.set(side*.265,1.34,0);arm.add(H.box(.12,.56,.14,H.mat('#374557'),0,-.27,0));g.add(arm);
    legs.push({hip,arm,side});
  }
  g.add(H.box(.44,.07,.28,H.mat('#fcf6bb'),0,1.06,0));
  g.add(H.box(.42, .62, .26, H.mat(col || '#f97316', { r: .7 }), 0, 1.11, 0));
  const head = new T.Mesh(new T.SphereGeometry(.14, 10, 8), H.mat('#e0b48f', { r: .8 })); head.position.y = 1.58; head.castShadow = true; g.add(head);
  const hat = new T.Mesh(new T.SphereGeometry(.16, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), H.mat('#facc15', { r: .5 })); hat.position.y = 1.62; g.add(hat);
  g.userData.legs = legs; return g;
}

// ---------- scéna ----------
// Scéna sa vytvorí iba raz. V snímke meníme transformácie a viditeľnosť podľa simulácie.
function buildWorks(R,st){
  const {S,arch,m}=R,kind=st.type;
  const steel=H.mat('#788797',{m:.42}),black=H.mat('#23313b'),white=H.mat('#f4f3df'),amber=H.mat('#f7ac21'),blue=H.mat('#136785'),green=H.mat('#156046'),red=H.mat('#cf4530');
  const box=(g,w,h,d,mat,x,y,z)=>{const o=H.box(w,h,d,mat,x,y,z);g.add(o);return o;};
  const group=(name,x=0,y=0,z=0,parent=S)=>{const g=new T.Group();g.name=name;g.position.set(x,y,z);parent.add(g);return g;};
  const updates=[];
  const gate=(g,key,start)=>updates.push(s=>{g.visible=(s[key]||0)>=start;});
  const span=(o,L,left,f)=>{const a=clamp(f);o.visible=a>.001;o.scale.x=Math.max(.001,L*a);o.position.x=left+L*a/2;};
  const panel=(g,label,w,h,x,y,z,color='#125576')=>box(g,w,h,.12,roofSign(label,color,w,h),x,y,z);
  const road=['road','motorway','sidewalk'].includes(arch);
  if(arch==='tunnel'){
    // Pieskovcový masív s otvorom. Čelba postupuje smerom od portálu do hory.
    const rock=terrainMat('#71695f'),cut=terrainMat('#49413c'),lining=H.mat('#a6adb0',{r:.9});
    const arc=(r,reverse=false)=>Array.from({length:21},(_,i)=>{
      const a=(reverse?20-i:i)*Math.PI/20;return [r*Math.cos(a),3.1+r*Math.sin(a)];
    });
    const ring=(r,t,d,mat,z)=>{
      const o=H.prof([[r+t,0],...arc(r+t),[-r-t,0],[-r,0],...arc(r,true),[r,0]],d,mat,0);
      o.position.z=z;S.add(o);return o;
    };
    const mountain=H.prof([[5.7,0],[32,0],[28,6],[24,9],[19,10],[14,15],[9,16],[4,19],[-6,17],[-12,14],[-16,14],[-23,9],[-30,4],[-33,0],[-5.7,0],...arc(5.7,true)],11,rock,0);
    mountain.position.z=-6.5;S.add(mountain);
    for(let i=0;i<20;i++){
      const side=i%2?1:-1,x=side*(8.7+Math.floor(i/2)*2.1),h=(32-Math.abs(x))*(.36+terrainRand(i)*.27);
      const b=new T.Mesh(new T.SphereGeometry(1,6,5),i%3?rock:terrainMat('#82786c'));
      b.scale.set(3.1,h*.83,2+terrainRand(i)*2);b.position.set(x,0,-1);b.rotation.z=-side*(.04+terrainRand(i+11)*.19);b.castShadow=true;S.add(b);
      if(i%2===0){const grove=group('ridge',x,Math.max(2,17-Math.abs(x)*.53),-6);tree(grove,0,0,.64);}
    }
    const face=H.prof([[5.68,0],...arc(5.68),[-5.68,0]],.28,cut,0);face.name='tunnel-face';S.add(face);
    // Za prerazenou čelbou pokračuje osvetlená rúra v zadnej časti svahu.
    const extension=ring(5.08,.7,36,H.mat('#343b40'),-30);
    gate(extension,'dig',1);
    const rear=H.prof([[5.15,0],...arc(5.15),[-5.15,0]],.12,H.mat('#090e14'),0);
    rear.position.z=-48;S.add(rear);
    const hill=H.prof([[5.7,0],[45,0],[34,6],[24,12],[10,18],[2,21],[-9,19],[-21,12],[-32,8],[-46,0],[-5.7,0],...arc(5.7,true)],36,terrainMat('#657054'),0);
    hill.position.z=-30;S.add(hill);
    const portal=ring(5.05,.95,1.3,m.conc,-.4);portal.name='tunnel-portal';gate(portal,'build',.025);
    for(let i=0;i<9;i++){
      const rib=ring(5.38,.29,.26,steel,-1.2-i*1.2);
      const shell=ring(5.08,.38,1.2,lining,-1.6-i*1.2);
      gate(rib,'dig',(i+1)/10);gate(shell,'build',.045*(i+1));
      if(i%2===0)gate(box(S,1.5,.1,.4,lampMat(),0,8.05,-1.6-i*1.2),'build',.66+i*.015);
    }
    const rig=group('tunnel-jumbo');
    for(const x of [-1,1])box(rig,.6,.75,3.8,black,x,.42,0);
    box(rig,2.4,1.1,3.5,amber,0,1.15,0);box(rig,1.95,1.42,1.4,black,0,2.35,.72);
    box(rig,2.32,.16,1.75,amber,0,3.1,.72);
    const feeds=[];
    for(const side of [-1,1]){
      const arm=group('drill-boom',side*.92,1.55,-1.3,rig);
      box(arm,.29,.38,3.45,amber,0,0,-1.6);
      const feed=group('drill-feed',0,0,-3.18,arm);
      box(feed,.2,.26,2,steel,0,0,0);box(feed,.14,.12,1.1,black,0,0,-1.39);
      feeds.push({arm,feed,side});
    }
    const deck=box(S,9.95,.16,1,m.asph,0,.1,0);
    const signs=group('portal-signals');gate(signs,'build',.92);
    panel(signs,'TUNEL',5,1,0,9.6,.4);
    for(const x of [-3.1,3.1]){
      box(signs,1,.85,.25,black,x,6.42,.5);
      box(signs,.48,.42,.3,H.mat('#48ef96',{e:'#32e885'}),x,6.42,.54);
      box(signs,.15,.02,73,white,Math.sign(x)*4.54,.20,-11.5);
    }
    for(let i=0;i<15;i++){
      box(signs,.15,.02,2,white,0,.2,23-i*5);
      if(i>7)box(signs,1.1,.08,.56,lampMat(),0,8,23-i*5);
    }
    box(signs,9.95,.16,36,m.asph,0,.1,-30);
    box(signs,9.95,.16,9,m.asph,0,.1,22.5);
    updates.push((s,t)=>{
      face.position.z=-.8-11.35*s.dig;face.visible=s.dig<1;
      rig.visible=s.dig<1&&!!s.actors?.digs?.some(x=>x.on);
      rig.position.z=face.position.z+6.22;
      for(const {arm,feed,side} of feeds){
        arm.rotation.y=side*.19;arm.rotation.x=.45+.11*Math.sin(t*.58+side);
        feed.rotation.x=-arm.rotation.x;feed.position.z=-3.18+.09*Math.sin(t*18);
      }
      const len=30*s.asphalt;deck.visible=len>0;deck.scale.z=Math.max(.01,len);deck.position.z=18-len/2;
    });
  }
  if(arch==='motorway'){
    const L=54,left=-L/2,divider=group('motorway-median');
    box(divider,L,.18,2.9,m.grass,0,.08,2);
    for(const side of [-1,1]){
      const z=2+side*5.9,lane=group('motorway-carriageway',0,0,z);
      box(lane,L,.09,9.3,m.dirtD,0,.048,0);
      const gravel=box(lane,1,.07,8.9,m.grav,0,.125,0),surface=box(lane,1,.09,8.6,m.asph,0,.173,0);
      for(const end of [-1,1]){
        const approach=group('motorway-approach',end*57,0,0,lane);
        box(approach,60,.13,8.6,m.asph,0,.153,0);
        for(const dz of [-3.78,3.78])box(approach,60,.015,.15,white,0,.23,dz);
        for(let x=-26;x<=28;x+=7)box(approach,3.1,.018,.14,white,x,.23,0);
        box(approach,60,.31,.16,steel,0,.86,side*4.44);
        box(approach,60,.76,.36,m.conc,0,.48,-side*8.92);
        gate(approach,'build',.98);
      }
      const markings=group('lane-markings',0,0,0,lane);
      for(const dz of [-3.78,3.78])box(markings,L,.015,.15,white,0,.23,dz);
      for(let x=-24;x<27;x+=7)box(markings,3.1,.018,.14,white,x,.23,0);
      const rail=group('guardrail',0,0,side*4.44,lane);
      box(rail,L,.31,.16,steel,0,.86,0);
      for(let x=-24;x<=24;x+=6)box(rail,.11,.84,.12,steel,x,.45,0);
      box(rail,L,.76,.36,m.conc,0,.48,-side*8.92);
      updates.push(s=>{
        span(gravel,L,left,Math.max(s.gravel,s.asphalt));
        span(surface,L,left,s.asphalt);
        rail.visible=s.build>=.95;markings.visible=s.build>=.98;
      });
    }
    const gantry=group('motorway-gantry',-16,0,2);gate(gantry,'build',.95);
    for(const z of [-10.8,10.8])box(gantry,.42,7,.42,steel,0,3.5,z);
    box(gantry,.48,.5,22,steel,0,7,0);
    const sign=group('direction',0,0,0,gantry);sign.rotation.y=Math.PI/2;
    const north=/^R4/.test(st.name);
    panel(sign,north?'R4   PL   ↑':/^D1/.test(st.name)?'D1   UA   ↑':'DIAĽNICA   ↑',7,1.9,5.6,7.5,.32,'#156046');
    updates.push(s=>{R.front=left+L*(s.stage==='surfacing'?s.asphalt:s.stage==='grading'?s.gravel:s.asphalt||s.gravel||s.dig);});
  }
  if(road){
    const safety=group('road-safety'),edge=arch==='motorway'?13:7;
    for(let x=-28;x<=28;x+=4){
      box(safety,.48,.09,.48,black,x,.08,edge);
      safety.add(H.cyl(.06,.22,.69,red,x,.46,edge,8),H.cyl(.115,.145,.12,white,x,.5,edge,8));
    }
    updates.push(s=>{safety.visible=!s.done;});
    if(kind==='krizovatka'||kind==='obecneCesty'){
      const cross=group('junction');gate(cross,'build',.46);
      box(cross,7,.1,38,m.asph,0,.05,2);
      for(const side of [-1,1]){
        const mast=group('signal',side*4.4,0,2+side*5.1);gate(mast,'build',.94);
        box(mast,.15,3,.15,steel,0,1.5,0);box(mast,.52,1.24,.39,black,0,2.9,0);
        box(mast,.29,.29,.43,red,0,3.25,0);
        for(let i=0;i<7;i++)box(mast,.46,.02,2,white,-side*(1.4+i),.13,side*1.4);
      }
    }
    if(arch==='sidewalk'){
      box(S,76,.1,6,m.asph,0,.05,-2.8);
      const curb=box(S,1,.25,.24,m.conc,0,.13,.4);
      updates.push(s=>span(curb,48,-24,s.build));
      for(let i=-16;i<=16;i+=8){const pole=group('streetlight',i,0,4);gate(pole,'build',.88);box(pole,.12,5,.12,steel,0,2.5,0);box(pole,.6,.14,.4,lampMat(),0,5,0);}
    }
  }

  if(arch==='bridge'){
    const finish=group('bridge-finish');gate(finish,'build',.94);
    for(const side of [-1,1]){
      box(S,25,.2,7,m.asph,28.5*side,-.04,4);
      box(S,1.3,2.4,9,m.conc,side*15.65,-1.2,4);
      for(let x=-15;x<=15;x+=3)box(finish,.1,1.15,.1,steel,x,.64,4+4.22*side);
      box(finish,32,.12,.17,steel,0,1.23,4+4.22*side);
      box(finish,32,.015,.15,white,0,.13,4+side*3.2);
      const girder=box(S,1,.6,.35,steel,0,-.96,4+side*2.7);
      updates.push(s=>span(girder,32,-16,seg(s.build,.26,.61)));
    }
    for(let i=0;i<6;i++)box(finish,2.4,.02,.13,white,-13+i*5.2,.13,4);
  }
  if(arch==='rail'||arch==='bus'){
    const rail=arch==='rail',station=['railStation','stanica'].includes(kind),bed=kind==='railBed';
    if(rail){
      const base=box(S,1,.34,5,m.grav,0,.15,1);
      updates.push(s=>span(base,76,-38,bed?seg(s.build,.12,.7):1));
      for(let i=0;i<76;i++){
        const sleeper=box(S,.24,.14,2.7,m.conc,i-37.5,.37,1);
        if(bed)gate(sleeper,'build',.5+i*.0057);
      }
      for(const z of [.28,1.72]){
        const track=box(S,1,.17,.12,steel,0,.52,z);
        updates.push(s=>span(track,76,-38,bed?seg(s.build,.54,.97):1));
      }
      for(const x of [-30,-10,10,30]){
        const mast=group('catenary',x,0,-1.8);
        if(bed)gate(mast,'build',.94);
        box(mast,.2,7,.2,steel,0,3.5,0);box(mast,.1,.13,3.55,steel,0,6.6,1.7);
        box(mast,20,.04,.04,black,0,6.5,2.8);
      }
    }else{
      const bay=box(S,1,.15,8,m.asph,0,.08,-1);
      updates.push(s=>span(bay,46,-23,station?seg(s.build,.04,.52):1));
    }
    if(!bed){
      const h=rail?1:.28;
      const curb=box(S,1,h,5,m.conc,0,h/2,6),edge=box(S,1,.03,.24,amber,0,h+.02,4);
      updates.push(s=>{for(const a of [curb,edge])span(a,36,-18,seg(s.build,.04,.54));});
      for(let i=0;i<(station?3:1);i++){
        const g=group('shelter',station?i*11-11:0,h,6.7);gate(g,'build',.56+i*.095);
        for(const x of [-3,3])box(g,.14,3.1,.14,blue,x,1.54,.6);
        box(g,7.8,.24,3.8,blue,0,3.12,0);box(g,6,1.6,.12,steel,0,1.62,.65);
        box(g,4,.46,.58,amber,0,.24,-.1);panel(g,rail?'NÁSTUPIŠTE '+(i+1):'BUS  '+(i+1),3.7,.76,0,2.8,1.9);
      }
      if(station){
        const depot=group('terminal',0,0,-7.4);gate(depot,'build',.24);
        box(depot,24,5.6,6,m.conc,0,2.8,0);box(depot,25,.38,7,blue,0,5.7,0);
        for(let x=-10;x<=10;x+=4)box(depot,3.3,2.9,.12,black,x,1.7,3);
        panel(depot,rail?'ŽELEZNIČNÁ STANICA':'AUTOBUSOVÁ STANICA',13,1.05,0,4.52,3.1);
        updates.push(s=>{depot.scale.y=Math.max(.01,seg(s.build,.23,.74));});
      }
    }
  }
  if(arch==='hall'){
    const factory=['eastAuto','eastParts','refinery','priemyselHala'].includes(kind);
    const count=factory?2:kind==='dielna'?3:5;
    for(let i=0;i<count;i++){
      const bay=group('loading-dock',(i-(count-1)/2)*(factory?10:5.45),0,11.22);
      gate(bay,'build',.81+i*.031);
      box(bay,4.4,4.9,.36,black,0,2.5,0);box(bay,3.7,4.25,.25,steel,0,2.3,.19);
      for(let j=1;j<=4;j++)box(bay,3.65,.05,.06,black,0,j,.33);
      for(const x of [-2,2])box(bay,.18,.96,.18,amber,x,.5,.75);
      panel(bay,String(i+1).padStart(2,'0'),1,.68,0,5.48,.06);
      box(bay,4.5,.13,1.4,blue,0,5.05,.42);
    }
    const label=group('plant-name');gate(label,'build',.95);
    panel(label,({eastAuto:'AUTOMOBILKA',refinery:'RAFINÉRIA',eastParts:'AUTODIELY',dielna:'SERVIS',depo:'DEPO',hala:'SKLAD',priemyselHala:'VÝROBA'})[kind]||'LOGISTIKA',11,1.22,0,6.51,11.23);
    if(factory){
      for(const x of [-11,-4,4,11]){
        const unit=group('ventilation',x,8.35,0);gate(unit,'build',.97);
        box(unit,4,1.6,2.4,steel,0,0,0);
        for(const dx of [-1,1])unit.add(H.cyl(.78,.78,.28,black,dx,.9,0,12));
      }
      for(const x of [16.4,18.3]){
        const stack=group('extraction',x,0,-3);gate(stack,'build',.64);
        stack.add(H.cyl(.64,.82,14,steel,0,7,0,14),H.cyl(.68,.68,1,red,0,13,0,14));
      }
    }
    if(kind==='refinery'){
      for(const [i,z] of [-7,0,7].entries()){
        const tank=group('refinery-tank',-18.5,0,z);gate(tank,'build',.55+i*.1);
        tank.add(H.cyl(2.6,2.6,6,steel,0,3,0,24),H.cyl(.55,2.65,1,white,0,6.5,0,24));
        for(const y of [1,4.9])tank.add(H.cyl(2.63,2.63,.24,amber,0,y,0,24));
        box(tank,4,.3,.3,amber,3.8,1,0);
      }
    }
    if(kind==='depo'){
      const pump=group('fuel-island',-12,0,16);gate(pump,'build',.92);
      box(pump,7,.3,4,blue,0,5,0);for(const x of [-2,2]){box(pump,.3,5,.3,steel,x,2.5,0);box(pump,1.1,2,.8,white,x,1,0);}
    }
  }
  if(arch==='slab'||arch==='driveway'||arch==='garage'){
    const garage=arch==='garage',drive=arch==='driveway';
    const width=garage?10:drive?7:16,depth=drive?22:12;
    const sub=box(S,1,.12,depth+.6,m.grav,0,.07,2),pad=box(S,1,.19,depth,m.conc,0,.155,2);
    updates.push(s=>{span(sub,width+.6,-width/2-.3,Math.max(s.dig,s.build));span(pad,width,-width/2,seg(s.build,drive?.42:0,garage?.4:.96));});
    if(drive)for(let i=0;i<22;i++)gate(box(S,width,.012,.035,steel,0,.26,i-8.5),'build',.97);
    if(garage){
      const walls=group('garage');gate(walls,'build',.4);
      box(walls,10,4,12,white,0,2,2);box(walls,10.5,.25,12.6,blue,0,4,2);
      for(const x of [-2.4,2.4])box(walls,4,3.25,.14,steel,x,1.7,8);
      updates.push(s=>{walls.scale.y=Math.max(.01,seg(s.build,.4,.96));});
    }
  }
  if(arch==='fence'||arch==='flood'){
    const flood=arch==='flood';
    if(flood)box(S,56,.15,8,H.mat('#3a8796'),0,.06,-3);
    for(let i=0;i<14;i++){
      const unit=group(flood?'levee':'fence-panel',-16.25+2.5*i,0,3);
      gate(unit,'build',(i+1)/15);
      box(unit,2.5,.42,flood?3:.55,m.conc,0,.22,0);
      if(flood){box(unit,2.49,2.65,.8,m.conc,0,1.45,0);box(unit,2.5,.22,1.2,steel,0,2.8,0);}
      else{box(unit,.16,2.2,.16,black,-1.24,1.1,0);for(let j=0;j<5;j++)box(unit,2.38,.26,.11,i===6||i===7?blue:steel,0,.65+.31*j,0);}
    }
  }
  if(arch==='demolition'||arch==='cargo'){
    for(let i=0;i<18;i++){
      const unit=group('stock',i%6*2.4-6.1,0,2);
      box(unit,2.3,1.15,2.2,arch==='cargo'?amber:m.conc,0,Math.floor(i/6)*1.2+.63,0);
      box(unit,2.34,.1,2.28,steel,0,Math.floor(i/6)*1.2+.06,0);
      updates.push(s=>{unit.visible=(s.progress??Math.max(s.dig,s.haul,s.build))<(18-i)/18;});
    }
  }
  R.advanceWorks=(s,dt)=>{
    const moving=R.workOn||R.digs?.some(a=>a.on)||R.construction?.some(a=>a.on);
    R.workClock=(R.workClock||0)+(moving?dt:0);
    for(const update of updates)update(s,R.workClock);
  };
}

function moveEquipment(R,st,dt){
  const arch=R.arch;
  for(const a of R.construction||[]){
    const k=a.cls, i=a.index,rig=a.rig;
    if(a.on)a.elapsed=(a.elapsed||0)+dt;
    const phase=a.elapsed||0,pass=.5-.5*Math.cos(phase*.38);
    let x=-18+i*11,z=15,y=0,yaw=0;
    const linear=['motorway','road','sidewalk','parking','bridge','rail'].includes(arch);
    if(a.on&&k==='pump'){x=-8;z=10;yaw=Math.PI/2;}
    else if(a.on&&linear&&['grader','milling','paver','roller','dozer','sweeper','water','loader'].includes(k)){
      const radius=arch==='parking'?12:arch==='bridge'?11:arch==='sidewalk'?20:24;
      const front=arch==='bridge'?32*st.asphalt-16:R.front??0;
      const wave=k==='paver'?0:(pass-.5)*8;
      x=clamp(front+wave+(k==='paver'?2.65:k==='roller'?-5:0),-radius,radius);
      z=arch==='motorway'?2+(i%2?1:-1)*5.9:arch==='bridge'?4:arch==='rail'?1:2;
      if(arch==='motorway'&&i>=2)z+=i===2?2:-2;
      y=arch==='motorway'?.2:arch==='rail'?.36:.105;
    }else if(a.on&&arch==='tunnel'&&['paver','roller','sweeper'].includes(k)){
      x=i%2?-2:2;z=clamp(16-30*st.asphalt+(k==='roller'?pass*4:0),-8,16);yaw=Math.PI/2;y=.2;
    }else if(a.on&&['telehandler','dumper','water','loader','dozer'].includes(k)){
      x=-13+26*pass;z=arch==='cargo'?6:12;
    }else if(a.on&&['crusher','screen'].includes(k)){
      x=0;z=5;y=.012*Math.sin(phase*34);
    }else if(a.on&&k==='mixer'){x=-10;z=11;}
    place(a.obj,x,z,yaw);a.obj.position.y=y;
    if(a.on&&rig.drum)rig.drum.rotateX(dt*.6);
    if(a.on&&rig.bed){
      const tilt=ease(seg(pass,.84,1));rig.bed.rotation.z=-.93*tilt;
      rig.setLoad?.(Math.sin(phase*.38)>=0?1-tilt:1-seg(pass,0,.1));
    }
    if(a.on&&rig.fork){rig.lift.rotation.z=-.23+.82*pass;rig.fork.rotation.z=-rig.lift.rotation.z;}
    if(a.on&&rig.elbow){
      rig.lift.rotation.z=1.05+.14*Math.sin(phase*.43);
      rig.elbow.rotation.z=1.38+.14*Math.sin(phase*.43);
      rig.hose.rotation.z=-rig.lift.rotation.z-rig.elbow.rotation.z;
    }
    if(a.on&&rig.blade)rig.blade.rotation.y=.27+.16*Math.cos(phase*.52);
    if(a.on&&rig.screed)rig.screed.position.y=.17+.012*Math.sin(phase*36);
    if(a.on&&rig.roll)rig.roll.rotation.y=-x/.78;
  }
  for(const a of R.concrete||[]){
    place(a.obj,-16+a.index*10,19,Math.PI/2);
    if(a.on&&a.rig.drum)a.rig.drum.rotateX(dt*1.5);
  }
}

function buildScene(st) {
  const S = new T.Scene();
  const A = ARCH[st.arch] || ARCH.earth;
  const R = { S, A, arch: st.arch, actors: {}, trucks: [], workers: [], parts: {}, fx: [] };
  S.fog = new T.Fog(0xcfdbe6, 90, 230);
  const hemi = new T.HemisphereLight(0xdfe9ff, 0x5d5440, 1.05); S.add(hemi);
  const sun = new T.DirectionalLight(0xffffff, 2.2); sun.position.set(40, 70, 30); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 220 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006;
  S.add(sun); R.sun = sun; R.hemi = hemi;
  const grass=terrainMat('#84946a'),dirt=terrainMat('#aa8e6b'),dirtD=terrainMat('#897253');
  const conc = H.mat('#b9bbbd', { r: .85, m: 0 }), asph = terrainMat('#424447'), grav = H.mat('#a9a49b', { r: .95, m: 0 });
  R.m = { grass, dirt, dirtD, conc, asph, grav };
  const site = [-30, -20, 30, 22];
  // tráva okolo staveniska, verejná cesta
  const linear=['motorway','road','sidewalk','bridge','rail','tunnel','flood'].includes(st.arch);
  const isB = st.arch === 'bridge';
  if (isB) { for (const s2 of [-1, 1]) { const g = groundBox(253, .02, 520, grass, s2 * 133.5, -.01, 0); g.castShadow = false; S.add(g); } }
  else rectRing(S, [-260, -260, 260, 260], site, 0, grass);
  S.add(groundBox(520, .04, 9, asph, 0, .0, 31)); for (let x = -250; x < 250; x += 9) S.add(H.box(4, .045, .18, H.mat('#f4f4f4'), x, .005, 31));
  // plocha staveniska (s otvorom pre jamu)
  let hole = null;
  if (A.pit) { const [w, d] = A.pit; hole = [-w / 2, -d / 2 + 2, w / 2, d / 2 + 2]; }
  if (hole) rectRing(S, site, hole, .01, dirt); else if (isB) { for (const s2 of [-1, 1]) { const g = groundBox(23, .02, 42, dirt, s2 * 18.5, .005, 1); g.castShadow = false; S.add(g); } } else { const g = groundBox(60, .02, 42, dirt, 0, 0, 1); g.castShadow = false; S.add(g); }
  // vnútorná cesta pre sklápače (U-slučka)
  for (const [x0, z0, x1, z1] of st.arch==='tunnel'?[[-24,11,-20,26],[-23,9,23,13],[20,11,24,26]]:[[-24, -16, -20, 26], [-24, -16, 24, -12], [20, -16, 24, 26]]) { const o = groundBox(x1 - x0, .03, z1 - z0, dirtD, (x0 + x1) / 2, .015, (z0 + z1) / 2); o.castShadow = false; S.add(o); }
  // oplotenie s bránami
  const fm = H.mat('#c7ccd2', { r: .4, m: .4 }), fp = H.mat('#8b9098', { r: .5, m: .5 });
  const fence = (x0, z0, x1, z1) => { const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 3.5)); for (let i = 0; i <= n; i++) { const x = lerp(x0, x1, i / n), z = lerp(z0, z1, i / n); S.add(H.box(.08, 2, .08, fp, x, 1, z)); } const p = H.box(L, 1.8, .03, fm, (x0 + x1) / 2, 1, (z0 + z1) / 2); p.rotation.y = -Math.atan2(z1 - z0, x1 - x0); p.material = H.mat('#d6dade', { r: .6 }); p.material.transparent = true; p.material.opacity = .55; p.castShadow = false; S.add(p); };
  if(st.arch!=='tunnel')fence(-30, -20, 30, -20); if(!linear){fence(-30, -20, -30, 22); fence(30, -20, 30, 22);} fence(-30, 22, -25, 22); if(st.arch==='tunnel'){fence(-19,22,-6,22);fence(6,22,19,22);}else fence(-19, 22, 19, 22); fence(25, 22, 30, 22);
  // bunka, WC, tabuľa so stavbou
  const cab = new T.Group(); cab.position.set(-26, 0, 14);
  cab.add(H.box(6, 2.6, 2.5, H.mat('#f2f3f5', { r: .6 }), 0, 1.45, 0)); cab.add(H.box(6.02, .35, 2.52, H.mat(st.color, { r: .5 }), 0, 2.1, 0)); cab.add(H.box(1.2, .8, .05, H.M.glass(), 1.2, 1.6, 1.26)); cab.add(H.box(.9, 1.9, .05, H.mat('#5b6470'), -1.6, 1.1, 1.26));
  for (const x of [-2.6, 2.6]) cab.add(H.box(.3, .2, 2.3, H.M.dark(), x, .1, 0));
  cab.rotation.y = Math.PI / 2; S.add(cab);
  if(!linear)S.add(H.box(1.2, 2.3, 1.2, H.mat('#2563eb', { r: .5 }), -27, 1.15, 7));
  const sign = H.box(4.2, 2.2, .1, new T.MeshStandardMaterial({ map: canvasTex(256, 134, (x, w, h) => { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.fillStyle = st.color; x.fillRect(0, 0, w, 30); x.fillStyle = '#fff'; x.font = '800 20px Inter,Arial'; x.fillText('STAVENISKO', 10, 22); x.fillStyle = '#111'; x.font = '800 40px Inter,Arial'; x.fillText(st.ini || '', 10, 76); x.font = '600 13px Inter,Arial'; x.fillStyle = '#333'; const n = (st.name || '').slice(0, 34); x.fillText(n, 10, 104); x.fillText('Vstup na stavenisko zakázaný', 10, 124); }), roughness: .6 }), -10, 2.4, 22.3);
  sign.material.userData.sceneLocal=true; S.add(sign); S.add(H.box(.12, 1.4, .12, fp, -11.8, .7, 22.3)); S.add(H.box(.12, 1.4, .12, fp, -8.2, .7, 22.3));
  // osvetľovacie stožiare
  for (const [x, z] of [[-28, -18], [28, -18], [28, 20]]) { S.add(H.cyl(.12, .16, 10, H.mat('#6b7280', { m: .5 }), x, 5, z, 6)); const l = H.box(1.6, .5, .8, lampMat(), x - Math.sign(x) * .6, 10, z - Math.sign(z) * .4); l.castShadow = false; S.add(l); }
  // stromy a domy v okolí
  const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  for (let i = 0; i < 46; i++) { const a = rnd(i) * Math.PI * 2, r = 42 + rnd(i + 99) * 70; const x = Math.cos(a) * r, z = Math.sin(a) * r * .8; if ((linear&&Math.abs(z)<14)||Math.abs(z - 31) < 7) continue; tree(S, x, z, .8 + rnd(i + 7) * .6); }
  for (let i = 0; i < 7; i++) { const x = -90 + i * 30, z = 48 + rnd(i + 3) * 12, w = 9 + rnd(i) * 5; S.add(H.box(w, 6, 8, H.mat(['#e9e1d3', '#dfe4e8', '#efe7d6'][i % 3], { r: .8 }), x, 3, z)); const rf = H.prof([[-w / 2 - .4, 0], [w / 2 + .4, 0], [0, 3]], 8.6, H.mat('#9b4d3a', { r: .8 }), .02); rf.position.set(x, 6, z); S.add(rf); }

  // ---------- stavba podľa typu ----------
  const P = R.parts;
  if (A.pit) {
    const [w, d] = A.pit, cz = 2;
    P.pitWalls = []; const wm = dirtD;
    for (const [px, pz, sx, sz] of [[0, -d / 2, w, .05], [0, d / 2, w, .05], [-w / 2, 0, .05, d], [w / 2, 0, .05, d]]) { const o = H.box(sx, 1, sz, wm, px, -.5, pz + cz); o.castShadow = false; S.add(o); P.pitWalls.push(o); }
    P.pitFloor = H.box(w, .05, d, dirtD, 0, 0, cz); P.pitFloor.castShadow = false; S.add(P.pitFloor);
    P.pitCover = H.box(w, .04, d, dirt, 0, .012, cz); P.pitCover.castShadow = false; S.add(P.pitCover); // pôvodný terén
    P.cz = cz;
  }
  P.heap = heapMesh('#80613f'); S.add(P.heap);
  // materiál na skládke staveniska
  P.mat = {};
  P.mat.gravel = heapMesh('#a7a198'); S.add(P.mat.gravel);
  P.mat.asphalt = heapMesh('#2d2f33'); S.add(P.mat.asphalt);
  const stack = (x, z, n, mk) => { const g = new T.Group(); g.position.set(x, 0, z); for (let i = 0; i < n; i++) { const o = mk(i); g.add(o); } S.add(g); return g; };
  P.mat.pallets = stack(10, -17, 9, i => H.box(1.2, .9, 1.0, H.mat('#b5523b', { r: .85 }), (i % 3) * 1.35, .45 + Math.floor(i / 3) * .95, 0));
  P.mat.steel = stack(-4, -17.2, 8, i => H.box(9, .35, .3, H.mat('#5d6b7a', { r: .5, m: .3 }), 0, .2 + Math.floor(i / 4) * .38, (i % 4) * .4));
  P.mat.concrete = stack(-16, -17, 6, i => H.box(3, .6, 1.2, H.mat('#c4c5c3', { r: .9 }), (i % 2) * 3.2, .3 + Math.floor(i / 2) * .62, 0));
  P.mat.pipes = stack(4, -17.5, 9, i => { const c = H.cyl(.35, .35, 6, H.mat(i % 2 ? '#d97706' : '#1d4ed8', { r: .6 }), 0, .35 + Math.floor(i / 3) * .62, (i % 3) * .72, 14); c.rotation.z = Math.PI / 2; return c; });
  const arch = st.arch;
  if (arch === 'house' || arch === 'block' || arch === 'hall') {
    const [fw, fd] = A.fp, cz = P.cz;
    P.slab = H.box(fw + .6, .4, fd + .6, conc, 0, 0, cz); S.add(P.slab);
    if (arch === 'hall') {
      P.cols = []; P.truss = []; P.clad = [];
      const cm = H.mat('#4b5563', { r: .5, m: .3 }), nx = 6;
      for (let i = 0; i < nx; i++) for (const s of [-1, 1]) { const x = -fw / 2 + i * fw / (nx - 1); const c = H.box(.4, 7, .4, cm, x, 3.5, cz + s * fd / 2); S.add(c); P.cols.push(c); }
      for (let i = 0; i < nx; i++) { const x = -fw / 2 + i * fw / (nx - 1); const tr = H.prof([[-fd / 2, 0], [fd / 2, 0], [0, 1.8]], .25, cm, 0); tr.rotation.y = Math.PI / 2; tr.position.set(x, 7, cz); S.add(tr); P.truss.push(tr); }
      const cl = H.mat('#e5e7eb', { r: .6 }), stripe = H.mat(st.color, { r: .5 });
      for (let i = 0; i < nx - 1; i++) for (const s of [-1, 1]) { const x = -fw / 2 + (i + .5) * fw / (nx - 1); const g = new T.Group(); g.add(H.box(fw / (nx - 1), 7, .12, cl, 0, 3.5, 0)); g.add(H.box(fw / (nx - 1), .6, .14, stripe, 0, 5.6, 0)); g.position.set(x, 0, cz + s * fd / 2); S.add(g); P.clad.push(g); }
      for (const s of [-1, 1]) { const g = new T.Group(); g.add(H.box(.12, 7, fd, cl, 0, 3.5, 0)); const gab = H.prof([[-fd / 2, 0], [fd / 2, 0], [0, 1.8]], .12, cl, 0); gab.rotation.y = Math.PI / 2; gab.position.y = 7; g.add(gab); g.position.set(s * fw / 2, 0, cz); S.add(g); P.clad.push(g); }
      P.roof = new T.Group(); for (const s of [-1, 1]) { const r = H.box(fw + .6, .12, fd / 2 * 1.1, H.mat('#94a3b8', { r: .5, m: .3 }), 0, 7.9, cz + s * fd / 4); r.rotation.x = s * .2; P.roof.add(r); } S.add(P.roof);
    } else {
      const floors = arch === 'block' ? 5 : 2, fh = arch === 'block' ? 3 : 2.8;
      P.basement = H.box(fw, 1, fd, conc, 0, 0, cz); S.add(P.basement);
      P.floors = [];
      const raw = H.mat('#b8aa96', { r: .9 }), fin = winMat(arch === 'block' ? '#e9e4da' : '#f1ece2', arch === 'block' ? 8 : 4, 1);
      for (let i = 0; i < floors; i++) { const f = H.box(fw, fh, fd, raw, 0, 0, cz); f.userData.fin = fin; f.userData.raw = raw; S.add(f); P.floors.push(f); }
      P.fh = fh;
      if (arch === 'block') P.roof = H.box(fw + .4, .4, fd + .4, H.mat('#6b7280', { r: .8 }), 0, 0, cz);
      else { P.roof = H.prof([[-fd / 2 - .6, 0], [fd / 2 + .6, 0], [0, 3]], fw + .8, H.mat('#9b3d2c', { r: .7 }), .04); P.roof.rotation.y = Math.PI / 2; P.roof.position.z = cz; }
      S.add(P.roof);
      // lešenie
      P.scaf = new T.Group(); const sm = H.mat('#c0c6cc', { r: .4, m: .6 });
      const sh = floors * fh + 1;
      for (let i = 0; i <= 6; i++) { const x = -fw / 2 - .8 + i * (fw + 1.6) / 6; for (const s of [-1, 1]) P.scaf.add(H.box(.06, sh, .06, sm, x, sh / 2, cz + s * (fd / 2 + .8))); }
      for (let y = 2; y < sh; y += 2) for (const s of [-1, 1]) P.scaf.add(H.box(fw + 1.6, .08, .9, H.mat('#a0743e', { r: .9 }), 0, y, cz + s * (fd / 2 + .6)));
      S.add(P.scaf);
      if (arch === 'block') { // vežový žeriav
        const tc = new T.Group(); tc.position.set(-17, 0, -6); const ym = H.mat('#eab308', { r: .5, m: .3 });
        tc.add(H.box(1.6, 24, 1.6, ym, 0, 12, 0)); const jib = new T.Group(); jib.position.y = 24.4; jib.add(H.box(32, .9, .9, ym, 8, 0, 0)); jib.add(H.box(3, 2.2, 2.2, H.mat('#6b7280'), -7, -.6, 0)); jib.add(H.box(2, 1.8, 1.8, H.mat('#9ca3af'), 0, -1.4, 0));
        const tr = new T.Group(); tr.position.set(18, -.5, 0); tr.add(H.cyl(.03, .03, 1, H.M.dark(), 0, -.5, 0, 5)); tr.add(H.box(1.4, .4, 1.4, H.mat('#9ca3af'), 0, -1.2, 0)); jib.add(tr); P.tcHook = tr;
        tc.add(jib); P.tcJib = jib; S.add(tc);
      }
    }
  }
  if (arch === 'garden') {
    P.pond = new T.Group(); const r = A.pond;
    const wall = new T.Mesh(new T.CylinderGeometry(r, r * .8, 1, 24, 1, true), new T.MeshStandardMaterial({ color: 0x7a5c3e, roughness: .95, side: T.DoubleSide })); P.pond.add(wall); P.pondWall = wall;
    const fl = new T.Mesh(new T.CircleGeometry(r * .8, 24), dirtD); fl.rotation.x = -Math.PI / 2; P.pond.add(fl); P.pondFloor = fl;
    const wt = new T.Mesh(new T.CircleGeometry(r * .95, 24), H.mat('#3b82a6', { r: .15, m: .2 })); wt.rotation.x = -Math.PI / 2; P.pond.add(wt); P.water = wt;
    P.pond.position.set(0, 0, 2); S.add(P.pond);
    const cover = new T.Mesh(new T.CircleGeometry(r, 24), H.mat('#7d9a5c', { r: .95 })); cover.rotation.x = -Math.PI / 2; cover.position.set(0, .03, 2); S.add(cover); P.pondCover = cover;
    P.bushes = []; for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; const b = new T.Mesh(new T.SphereGeometry(.8, 8, 6), H.mat('#4d7c3a', { r: .9 })); b.position.set(Math.cos(a) * 7.5, .5, 2 + Math.sin(a) * 6); b.castShadow = true; S.add(b); P.bushes.push(b); }
    P.lawn = new T.Group(); rectRing(P.lawn, [-12, -7, 12, 11], [-r - .3, 2 - r - .3, r + .3, 2 + r + .3], .035, H.mat('#86a865', { r: .95 })); S.add(P.lawn);
  }
  if (A.strip || arch === 'parking') {
    const isR = !!A.strip;
    const [x0, x1, w] = isR ? A.strip : [-A.area[0] / 2, A.area[0] / 2, A.area[1]];
    const z = 2, L = x1 - x0;
    P.strip = { x0, x1, w, z, L };
    const mk = (m, y, h) => { const o = H.box(1, h, w, m, 0, y, z); o.castShadow = false; S.add(o); return o; };
    P.old = mk(asph, .02, .08); P.cut = mk(H.mat('#5e4430', { r: 1 }), .02, .04); P.gr = mk(grav, .0, .1); P.as = mk(asph, .06, .1);
    if (isR) { P.lines = new T.Group(); for (let x = x0 + 2; x < x1; x += 6) P.lines.add(H.box(3, .02, .15, H.mat('#f5f5f5'), x, .12, z)); for (const s of [-1, 1]) P.lines.add(H.box(L, .02, .12, H.mat('#f5f5f5'), (x0 + x1) / 2, .12, z + s * (w / 2 - .3))); S.add(P.lines); for (const s of [-1, 1]) S.add(H.box(L, .2, .2, conc, (x0 + x1) / 2, .1, z + s * (w / 2 + .1))); }
    else { P.lines = new T.Group(); for (let i = 0; i <= 10; i++) for (const s of [-1, 1]) P.lines.add(H.box(.12, .02, 5, H.mat('#f5f5f5'), x0 + 1 + i * (L - 2) / 10, .12, z + s * (w / 2 - 3))); S.add(P.lines);
      P.cars = new T.Group(); const cols = ['#b91c1c', '#e5e7eb', '#1f2937', '#2563eb', '#9ca3af', '#065f46'];
      for (let i = 0; i < 7; i++) { const c = window.M3D.build({ cat: 'car', id: ['skoda-octavia', 'vw-passat', 'dacia-duster'][i % 3], color: cols[i % cols.length] }); c.rotation.y = Math.PI / 2 * (i % 2 ? 1 : -1); c.position.set(x0 + 2.5 + i * 3.6, 0, z + (i % 2 ? 6.5 : -6.5)); P.cars.add(c); } S.add(P.cars); }
  }
  if (arch === 'trench') {
    const [x0, x1, w, d] = A.trench; P.tr = { x0, x1, w, d, z: 2 };
    P.trOpen = H.box(1, .03, w, H.mat('#3d2b1c', { r: 1 }), 0, .03, 2); P.trOpen.castShadow = false; S.add(P.trOpen);
    P.trSide = H.box(1, .4, 1.3, H.mat('#80613f', { r: .95 }), 0, .2, 2 + w / 2 + .9); S.add(P.trSide);
    P.trPipe = H.cyl(.25, .25, 1, H.mat('#d97706', { r: .6 }), 0, .1, 2, 12); P.trPipe.rotation.z = Math.PI / 2; S.add(P.trPipe);
    P.trFill = H.box(1, .05, w + .3, H.mat('#8b6c49', { r: .95 }), 0, .03, 2); S.add(P.trFill);
    const ln = H.box(x1 - x0, .03, .25, H.mat('#f59e0b'), (x0 + x1) / 2, .02, 2 - w / 2 - 1.2); S.add(ln);
  }
  if (arch === 'wall') {
    const [x0, x1] = A.wall; P.wl = { x0, x1 };
    const bank = H.prof([[-6, 0], [6, 0], [6, 5], [-1, 5]], x1 - x0 + 20, H.mat('#7d9a5c', { r: .95 }), 0); bank.rotation.y = Math.PI / 2; bank.position.set((x0 + x1) / 2, 0, -11); S.add(bank);
    P.wallSegs = []; for (let x = x0; x < x1; x += 2.5) { const s = H.box(2.4, 3.6, .5, conc, x + 1.25, 1.8, -5.2); S.add(s); P.wallSegs.push(s); }
    P.toe = H.box(x1 - x0, .8, 2.5, dirtD, (x0 + x1) / 2, .4, -6.2); S.add(P.toe);
  }
  if (arch === 'bridge') {
    const [x0, x1] = A.bridge;
    const river = H.box(10, .1, 520, H.mat('#3b82a6', { r: .15, m: .2 }), 0, -2.3, 0); river.castShadow = false; S.add(river);
    for (const s2 of [-1, 1]) { const b = H.prof([[0, 0], [-2 * s2, -2.4], [0, -2.4]], 520, dirtD, 0); b.position.set(s2 * 7, 0, 0); S.add(b); }
    P.oldDeck = H.box(x1 - x0, .7, 8, H.mat('#8d8f8c', { r: .9 }), 0, -.35, 4); S.add(P.oldDeck);
    P.piers = [-3, 3].map(x => { const p = H.box(1.2, 2.6, 6, conc, x, -1.3, 4); S.add(p); return p; });
    P.deck = []; for (let i = 0; i < 8; i++) { const d = H.box((x1 - x0) / 8, .8, 9, conc, x0 + (i + .5) * (x1 - x0) / 8, -.4, 4); S.add(d); P.deck.push(d); }
    P.bAs = H.box(x1 - x0, .1, 7, asph, 0, .06, 4); S.add(P.bAs);
    P.rail = new T.Group(); for (const s of [-1, 1]) P.rail.add(H.box(x1 - x0, .9, .1, H.mat('#9ca3af', { r: .4, m: .6 }), 0, .5, 4 + s * 4.3)); S.add(P.rail);
  }
  if (arch === 'grading') { P.mounds = []; for (let i = 0; i < 7; i++) { const m = heapMesh('#8b6b46'); S.add(m); P.mounds.push([m, -16 + i * 5.3, -4 + (i % 3) * 5, 4 + (i % 2) * 1.5]); } }
  if (arch === 'quarry') { P.qh = [['#a8a29e', -14, -11, 5.5], ['#d6c7a1', -2, -13, 4.5], ['#8b8f94', 12, -11, 5]].map(([c, x, z, r]) => { const m = heapMesh(c); setHeap(m, 1, x, z, r); S.add(m); return m; }); }
  buildWorks(R,st);
  if(st.control){
    R.zones=[];
    for(const [id,label,x,z] of [['dig','VÝKOP',-18,15],['haul','ODVOZ',18,15],['load','NAKLÁDKA 2',12,-10]]){
      const texture=canvasTex(512,128,(c,w,h)=>{
        c.fillStyle='#122235';c.fillRect(0,0,w,h);c.lineWidth=7;c.strokeStyle='#7dd3fc';c.strokeRect(4,4,w-8,h-8);
        c.fillStyle='#fff';c.font='bold 54px Arial';c.textAlign='center';c.textBaseline='middle';c.fillText(label,w/2,h/2);
      });
      const mat=new T.MeshBasicMaterial({map:texture,depthTest:false,transparent:true,side:T.DoubleSide});
      mat.userData.sceneLocal=true;
      const sprite=new T.Mesh(new T.PlaneGeometry(12,3),mat);sprite.position.set(x,5,arch==='tunnel'&&id==='load'?11:z);sprite.renderOrder=10;sprite.userData.siteZone=id;S.add(sprite);
      R.zones.push({id,obj:sprite});
    }
    const rings=new T.Group();S.add(rings);R.controlRings=rings;
    for(let i=0;i<8;i++){
      const mat=new T.MeshBasicMaterial({color:'#38bdf8',side:T.DoubleSide,depthTest:false,transparent:true,opacity:.85});mat.userData.sceneLocal=true;
      const ring=new T.Mesh(new T.TorusGeometry(3.15,.15,8,36),mat);ring.rotation.x=-Math.PI/2;ring.renderOrder=9;ring.visible=false;rings.add(ring);
    }
  }
  return R;
}

// ---------- herci (stroje, sklápače, robotníci) ----------
function place(o, x, z, yaw) { o.position.set(x, 0, z); o.rotation.y = yaw; return o; }
// cesta sklápača: z verejnej cesty bránou dnu, pozdĺž zadnej strany a von druhou bránou
const TPATH = [[-200, 29], [-26, 29], [-22, 24], [-22, -10], [-18, -14], [18, -14], [22, -10], [22, 24], [26, 29], [200, 29]];
function pathInfo(P) { const c = [0]; for (let i = 1; i < P.length; i++) c.push(c[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); return c; }
const TCUM = pathInfo(TPATH), TLEN = TCUM[TCUM.length - 1];
const PORTAL_PATH=[[-200,29],[-26,29],[-22,24],[-22,16],[-18,11],[18,11],[22,16],[22,24],[26,29],[200,29]];
function loadingPoint(bay,portal){
  const [x,z,yaw]=atPath(S_LOAD,portal),i=bay-1;
  return [x+[0,12,-12][i%3],z+Math.floor(i/3)*15,yaw];
}
function atPath(s,portal=false) {
  const route=portal?PORTAL_PATH:TPATH;
  s = clamp(s, 0, TLEN); let i = 1; while (i < TCUM.length - 1 && TCUM[i] < s) i++;
  const a = route[i - 1], b = route[i], f = (s - TCUM[i - 1]) / ((TCUM[i] - TCUM[i - 1]) || 1);
  return [lerp(a[0], b[0], f), lerp(a[1], b[1], f), Math.atan2(-(b[1] - a[1]), b[0] - a[0])];
}
const S_LOAD = TCUM[4] + 18; // miesto nakládky (x ≈ 0, z = -14)

function syncActors(R, st) {
  const S = R.S, A = R.actors;
  const want = st.actors || {};
  const key = o => o ? JSON.stringify([o.spec,o.entity]) : '';
  for (const k of ['loader', 'dozer', 'roller', 'crane']) {
    const w = want[k];
    if (key(w) !== (A[k] && A[k].key)) {
      if (A[k]) { S.remove(A[k].obj); window.M3D.h?.().dispose(A[k].obj); A[k] = null; }
      if (w) { const obj = window.M3D.build(w.spec); if (obj) { S.add(obj); A[k] = { key: key(w), obj, rig: obj.userData.rig || {}, t: Math.random() * 10 }; } }
    }
    if (A[k]) A[k].on = !!(w && w.on);
  }
  // Na projekte môže pracovať viac rýpadiel. Kvôli výkonu mobilu
  // vizualizujeme súčasne najviac štyri, rovnako ako sklápače.
  const dw = (want.digs || (want.dig ? [want.dig] : [])).slice(0, 4);
  const dk = dw.map(key).join('|');
  if (dk !== R.dkey) {
    for (const a of R.digs || []) { S.remove(a.obj); window.M3D.h?.().dispose(a.obj); }
    R.digs = [];
    dw.forEach((w, index) => {
      const obj = window.M3D.build(w.spec);
      if (obj) { S.add(obj); R.digs.push({ obj, rig: obj.userData.rig || {}, t: Math.random() * 7, index }); }
    });
    R.dkey = dk;
  }
  for (const a of R.digs || []) {a.on=!!dw[a.index]?.on;a.entity=dw[a.index]?.entity;a.loading=!!dw[a.index]?.loading;a.bay=dw[a.index]?.bay??2;}
  A.dig = (R.digs || [])[0] || null;
  for(const name of ['construction','concrete']){
    const ws=(want[name]||[]).slice(0,4),sig=ws.map(key).join('|');
    if(R[name+'Key']!==sig){
      for(const a of R[name]||[]){S.remove(a.obj);window.M3D.h?.().dispose(a.obj);}
      R[name]=ws.map((w,index)=>{const obj=window.M3D.build(w.spec);if(!obj)return null;S.add(obj);return {obj,rig:obj.userData.rig||{},index};}).filter(Boolean);
      R[name+'Key']=sig;
    }
    for(const a of R[name]||[]){a.on=!!ws[a.index]?.on;a.cls=ws[a.index]?.spec?.cls||st.type;}
  }
  // sklápače
  const tw = want.tippers || [];
  const maxTrucks=R.truckLimit||4,tk = tw.slice(0,maxTrucks).map(key).join('|');
  if (tk !== R.tkey) {
    R.trucks.forEach(t => { S.remove(t.obj); window.M3D.h?.().dispose(t.obj); }); R.trucks = [];
    tw.slice(0,maxTrucks).forEach((t, i) => { const obj = window.M3D.build(t.spec); if (!obj) return; S.add(obj); R.trucks.push({ obj, rig: obj.userData.rig || {}, s: -i * 22, st: 'in', load: t.mode === 'deliver' ? 1 : 0, wait: i * 6, mode: t.mode || 'haul' }); });
    R.tkey = tk;
  }
  R.trucks.forEach((t,i)=>{t.sim=tw[i]?.cycle || null;t.entity=tw[i]?.entity;if(t.sim)t.st=t.sim.stage;});
  R.truckOn = !!want.tipOn;
  // robotníci
  const nW = want.workers || 0;
  while (R.workers.length < nW) { const w = worker(R.workers.length % 3 ? '#f97316' : '#facc15'); S.add(w); R.workers.push({ obj: w, p: null, q: null, t: 0, sp: .9 + Math.random() * .6 }); }
  while (R.workers.length > nW) S.remove(R.workers.pop().obj);
  R.workOn = !!want.workOn;
}

// pózy bagra: [natočenie nadstavby, výložník, násada, lopata]
const DIG_KEYS = [[0, 0, 0, 0], [0, -.38, .55, .7], [0, -.3, .75, 1.25], [0, .22, .35, 1.3], [1, .25, .2, 1.3], [1, .25, .1, -.3], [1, .2, .1, -.3], [0, 0, 0, 0]];
const DIG_T = [0, .16, .3, .42, .58, .68, .76, 1];
function digPose(f) { let i = 1; while (i < DIG_T.length - 1 && DIG_T[i] < f) i++; const t = ease(seg(f, DIG_T[i - 1], DIG_T[i])); return DIG_KEYS[i].map((v, j) => lerp(DIG_KEYS[i - 1][j], v, t)); }

function update(R, st, dt, time) {
  const P = R.parts, A = R.A, arch = R.arch;
  // obloha podľa hodiny
  atmosphere(R, st, dt, time);
  if(st.runway!=null){
    if(!R.strip){
      const strip=R.strip=new T.Group(),hall=R.airHall=new T.Group();
      R.S.add(strip,hall);strip.position.x=-20;
      strip.add(H.box(40,.18,7,H.mat('#424852'),20,.14,0));
      for(let x=1;x<40;x+=3)strip.add(H.box(1.6,.03,.13,H.mat('#ffffff'),x,.25,0));
      hall.add(H.box(18,4,6,H.mat('#b8c5cc'),0,2,-10),H.box(17,1.5,.1,H.mat('#285276'),0,2.7,-6.94),
        H.box(2,8,2,H.mat('#dddddd'),13,4,-10),H.box(4,2,4,H.mat('#245476'),13,9,-10));
    }
    R.strip.visible=st.runway>0;R.strip.scale.x=st.runway;
    R.airHall.visible=st.terminalProgress>0;R.airHall.scale.y=st.terminalProgress;
  }
  const dig = clamp(st.dig), haul = clamp(st.haul), build = clamp(st.build), gravel = clamp(st.gravel), asphalt = clamp(st.asphalt);
  // jama
  if (P.pitWalls) {
    const D = A.pit[2] * dig * (1 - seg(build, .08, .3) * (arch === 'hall' ? 1 : .85));
    P.pitCover.visible = !!(D < .05); P.pitFloor.position.y = -D;
    P.pitWalls.forEach(w => { w.visible = !!(D >= .05); w.scale.y = Math.max(.01, D); w.position.y = -D / 2; });
  }
  // kopa zeminy
  const hp = A.heap || [12, -10];
  let heapV = arch === 'earth' && st.haulOnly ? 1 - haul : Math.max(0, dig - haul) * (arch === 'house' ? .6 : 1);
  if (arch === 'garden') heapV = dig * .5;
  if (arch === 'trench' || arch === 'road' || arch === 'parking' || arch === 'bridge' || arch === 'quarry' || arch === 'grading') heapV = arch === 'trench' ? 0 : Math.max(0, dig - haul) * .5;
  if (st.soilStock != null) heapV=clamp(st.soilStock);
  setHeap(P.heap, heapV, hp[0], hp[1], arch === 'block' || arch === 'hall' || arch === 'earth' ? 7 : 5);
  // materiál
  const mt = st.mats || {};
  setHeap(P.mat.gravel, clamp(mt.gravel || 0), -14, -9, 4.5); P.mat.gravel.position.x = 16; P.mat.gravel.position.z = 8;
  setHeap(P.mat.asphalt, clamp(mt.asphalt || 0), 16, 15, 3.2);
  for (const k of ['pallets', 'steel', 'concrete', 'pipes']) { const g = P.mat[k], n = Math.ceil(clamp(mt[k] || 0) * g.children.length); g.children.forEach((c, i) => { c.visible = !!(i < n); }); }
  // stavba
  if (P.slab) {
    const D = A.pit[2], cz = P.cz;
    P.slab.visible = !!(build > 0 || (arch === 'hall' && dig >= 1 && st.slabEarly));
    const base = arch === 'hall' ? 0 : -D * (1 - seg(build, .08, .3) * .85);
    P.slab.position.y = base + .2;
    if (arch === 'hall') {
      const nc = Math.ceil(seg(build, 0, .35) * P.cols.length); P.cols.forEach((c, i) => { c.visible = !!(i < nc); });
      const nt = Math.ceil(seg(build, .35, .6) * P.truss.length); P.truss.forEach((c, i) => { c.visible = !!(i < nt); });
      const nk = Math.ceil(seg(build, .6, .92) * P.clad.length); P.clad.forEach((c, i) => { c.visible = !!(i < nk); });
      P.roof.visible = !!(build > .8); P.roof.scale.x = Math.max(.01, seg(build, .8, 1)); P.roof.position.x = -(1 - seg(build, .8, 1)) * A.fp[0] / 2;
    } else {
      const fl = P.floors.length, fh = P.fh;
      P.basement.visible = !!(build > 0); const bh = Math.max(.01, (D - .2) * seg(build, .02, .15)); P.basement.scale.y = bh; P.basement.position.y = base + .4 + bh / 2;
      const top0 = base + .4 + (D - .2);
      P.floors.forEach((f, i) => { const a = .15 + i * (.62 / fl), b = a + .62 / fl, g = seg(build, a, b); f.visible = !!(g > 0); f.scale.y = Math.max(.01, g); f.position.y = top0 + i * fh + fh * g / 2; f.material = build > .9 ? f.userData.fin : f.userData.raw; });
      const top = top0 + fl * fh;
      P.roof.visible = !!(build > .78); const rg = seg(build, .78, .9);
      if (arch === 'block') { P.roof.position.y = top + .2; } else { P.roof.position.y = top; P.roof.scale.y = Math.max(.01, rg); }
      P.scaf.visible = !!(build > .15 && build < .97); P.scaf.position.y = top0 - .5 * 0;
      if (P.tcJib) { if (R.workOn && build > 0 && build < 1) P.tcJib.rotation.y = Math.sin(time * .12) * 1.4; if(R.workOn)P.tcHook.position.x = 10 + Math.sin((R.workClock||0) * .3) * 6; }
    }
  }
  if (P.pond) {
    const D = 1.6 * dig; P.pondCover.visible = !!(D < .05); P.pondWall.visible = !!(D >= .05); P.pondWall.scale.y = Math.max(.01, D); P.pondWall.position.y = -D / 2; P.pondFloor.position.y = -D + .01;
    P.water.visible = !!(dig >= 1 && (st.done || build > .5)); P.water.position.y = -.25;
    P.lawn.visible = !!(st.done || build > .7); P.bushes.forEach((b, i) => { b.visible = !!((st.done || build >= 1) || i < Math.floor(build * 9)); });
  }
  if (P.strip) {
    const { x0, L, z } = P.strip;
    const band = (o, f, y, from = 0) => { o.visible = !!(f - from > .002); if (!o.visible) return; const a = x0 + L * from, b = x0 + L * f; o.scale.x = b - a; o.position.set((a + b) / 2, y, z); };
    const old = st.oldSurface ? 1 : 0;
    // starý povrch zostáva tam, kde sa ešte nekopalo
    if (old) band(P.old, 1, .04, dig); else P.old.visible = !!(false);
    band(P.cut, Math.min(dig, 1), .03, gravel); band(P.gr, gravel, .05, asphalt); band(P.as, asphalt, .08);
    if (st.rollerOnly) { P.old.visible = !!(false); band(P.gr, 1, .05, 0); P.gr.material = R.m.grav; band(P.cut, 0, 0); }
    P.lines.visible = arch!=='sidewalk'&&!!(asphalt >= 1 || (old && dig === 0));
    if (P.cars) P.cars.visible = !!(!!st.done);
    R.front = x0 + L * (asphalt > 0 ? asphalt : gravel > 0 ? gravel : dig);
    if (st.rollerOnly) R.front = x0 + L * build;
    if(st.stage==='surfacing'||st.stage==='paving')R.front=x0+L*asphalt;
  }
  if (P.tr) {
    const { x0, x1, w, d, z } = P.tr, L = x1 - x0, open1 = x0 + L * dig, pipe1 = x0 + L * Math.max(0, dig - .12), fill1 = x0 + L * Math.max(0, dig - .25) + (st.done ? L : 0);
    const span = (o, a, b, y) => { o.visible = !!(b - a > .05); if (!o.visible) return; o.scale.x = b - a; o.position.x = (a + b) / 2; if (y != null) o.position.y = y; };
    span(P.trOpen, Math.max(x0, fill1 < x1 ? fill1 : x1), open1, .03); span(P.trSide, Math.max(x0, open1 - 18), open1, .2); span(P.trPipe, Math.max(x0, fill1), pipe1); span(P.trFill, x0, Math.min(x1, fill1), .03);
    R.front = open1;
  }
  if (P.wallSegs) { const n = Math.ceil(build * P.wallSegs.length); P.wallSegs.forEach((s, i) => { s.visible = !!(i < n); }); P.toe.scale.y = Math.max(.01, 1 - dig); P.toe.position.y = .4 * (1 - dig); P.toe.visible = !!(dig < 1); R.front = A.wall[0] + (A.wall[1] - A.wall[0]) * (build > 0 ? build : dig); }
  if (P.oldDeck) {
    P.oldDeck.visible = st.type!=='novyMost'&&dig < 1; P.oldDeck.scale.x = Math.max(.01, 1 - dig);
    P.piers.forEach(p => { const g = seg(build, 0, .3); p.visible = !!(g > 0); p.scale.y = Math.max(.01, g); p.position.y = -2.5 + 2.6 * g / 2; });
    const nd = Math.ceil(seg(build, .3, .8) * P.deck.length); P.deck.forEach((d, i) => { d.visible = !!(i < nd); });
    P.bAs.visible = !!(asphalt > 0 || build >= 1);P.bAs.position.x=-16*(1-(asphalt||1)); P.bAs.scale.x = Math.max(.01, asphalt || 1); P.rail.visible = !!(build > .85);
  }
  if (P.mounds) P.mounds.forEach(([m, x, z, r]) => setHeap(m, Math.max(.04, 1 - (st.done ? 1 : Math.max(dig, build))) * .5, x, z, r));
  R.advanceWorks(st,dt);
  if(arch==='motorway'||arch==='tunnel'){
    P.mat.gravel.position.z=16;P.mat.gravel.position.x=9;
    P.heap.position.z=16;P.heap.position.x=-16;
  }
  animateActors(R, st, dt, time);
}

function animateActors(R, st, dt, time) {
  const A = R.actors, P = R.parts, arch = R.arch;
  const lay = R.A;
  moveEquipment(R,st,dt);
  // bager / rýpadlo-nakladač
  for (const a of R.digs || []) {
    const o = a.obj, rig = a.rig;
    let bx = 0, bz = -7, yaw = -Math.PI / 2; // pri jame, otočený do jamy (+z)
    if (arch === 'trench' || arch === 'road' || arch === 'parking' || arch === 'wall') { const f = R.front != null ? R.front : 0; bx = clamp(f + 3, -26, 26); bz = arch === 'trench' ? -3.5 : arch === 'wall' ? -1.5 : (P.strip ? P.strip.z - 7 : -3); if (arch === 'wall') yaw = Math.PI / 2; }
    if (arch === 'garden') { bx = 0; bz = -6; }
    if (arch === 'bridge') { bx = -18; bz = 4; yaw = 0; }
    if (arch === 'quarry') { bx = 6; bz = -7; }
    if (arch === 'block') { bz = -10; } if (arch === 'hall') { bz = -13; }
    if (a.index > 0) {
      // Ďalšie stroje rozostaviť vedľa pracovného frontu, nie cez seba.
      const offset = (a.index % 2 ? -1 : 1) * Math.ceil(a.index / 2) * 9;
      bx = clamp(bx + offset, -26, 26);
      bz += a.index >= 3 ? 8 : 3;
    }
    if(arch==='motorway'){bx=clamp(-22+st.dig*44-a.index*9,-30,26);bz=a.index%2?7:-4;yaw=0;}
    if(arch==='tunnel'){bx=(a.index%2?-1:1)*6.6;bz=6+Math.floor(a.index/2)*8;yaw=bx>0?Math.PI:0;}
    if(a.loading&&a.bay){const [x,z]=loadingPoint(a.bay,arch==='tunnel');bx=x;bz=z+6;yaw=-Math.PI/2;}
    place(o, bx, bz, yaw);
    const truckHere = R.trucks.some(t => t.st === 'loading'&&(a.loading?t.sim?.bay===a.bay:t.sim?.bay===1||!t.sim));
    if (a.on) a.t += dt;
    const f = (a.t / 7) % 1;
    const [sw, b, s, k] = a.on ? digPose(f) : [0, -.05, .2, .4];
    if (rig.kind === 'dig') {
      const target = truckHere ? Math.PI : Math.PI / 2;
      rig.upper.rotation.y = sw * target; rig.boom.rotation.z = b; rig.stick.rotation.z = s; rig.bucket.rotation.z = -k;
    } else if (rig.kind === 'backhoe') {
      o.rotation.y = yaw + Math.PI; rig.boom.rotation.z = -b * 1.2; rig.stick.rotation.z = -s * .8; rig.bucket.rotation.z = k * .6;
    }
    // vysypanie lopaty do sklápača
    const prev = a.f || 0; a.f = f;
    if (a.on && prev < .7 && f >= .7) { const t = R.trucks.find(x => x.st === 'loading'&&(a.loading?x.sim?.bay===a.bay:x.sim?.bay===1||!x.sim)); if(t&&!t.sim) t.load = Math.min(1, t.load + .25); dirtFx(R, o, rig, truckHere); if (window.AUDIO) AUDIO.play('dig', 400); }
  }
  // nakladač
  if (A.loader) {
    const a = A.loader, o = a.obj, rig = a.rig; if (a.on) a.t += dt;
    const f = (a.t / 10) % 1, hx = arch === 'quarry' ? -8 : (lay.heap ? lay.heap[0] : 12), hz = arch === 'quarry' ? -8 : (lay.heap ? lay.heap[1] : -10);
    const tx = 0, tz = arch==='tunnel'?7:-10.5;
    let x, z, yaw, arm = -.35, bk = 0;
    if (!a.on) { x = hx + 6; z = hz + 4; yaw = Math.PI; }
    else if (f < .3) { const g = ease(f / .3); x = lerp(tx, hx + 4, g); z = lerp(tz, hz, g); yaw = Math.atan2(-(hz - tz), (hx + 4) - tx) + Math.PI; arm = -.4; bk = g > .8 ? -.5 : 0; }
    else if (f < .6) { const g = ease((f - .3) / .3); x = lerp(hx + 4, tx, g); z = lerp(hz, tz, g); yaw = Math.atan2(-(hz - tz), (hx + 4) - tx) + Math.PI; arm = lerp(-.3, .55, g); bk = -.5; }
    else if (f < .75) { x = tx; z = tz; yaw = Math.atan2(-(hz - tz), (hx + 4) - tx) + Math.PI; arm = .6; bk = lerp(-.5, .8, ease((f - .6) / .15)); }
    else { x = tx; z = tz; yaw = Math.atan2(-(hz - tz), (hx + 4) - tx) + Math.PI; arm = lerp(.6, -.35, ease((f - .75) / .25)); bk = lerp(.8, 0, (f - .75) / .25); }
    place(o, x, z, yaw); if (rig.arms) { rig.arms.rotation.z = arm; rig.bucket.rotation.z = -bk - arm; }
    const prev = a.f || 0; a.f = f; if (a.on && prev < .7 && f >= .7) { const t = R.trucks.find(q => q.st === 'loading'); if (t) t.load = Math.min(1, t.load + .34); }
  }
  // buldozér
  if (A.dozer) { const a = A.dozer; if (a.on) a.t += dt; const f = (a.t / 16) % 1, dir = f < .5 ? 1 : -1, g = ease(f < .5 ? f * 2 : (f - .5) * 2); const x = dir > 0 ? lerp(-18, 16, g) : lerp(16, -18, g); place(a.obj, a.on ? x : -22, a.on ? 1 + Math.sin(a.t * .07) * 4 : 12, dir > 0 ? 0 : 0); }
  // valec
  if (A.roller) { const a = A.roller; if (a.on) a.t += dt; const f = (a.t / 12) % 1, g = ease(f < .5 ? f * 2 : 2 - f * 2); const c = R.front != null ? R.front : 0; const z = P.strip ? P.strip.z + (Math.floor(a.t / 12) % 2 ? 1.6 : -1.6) : 2; place(a.obj, a.on ? clamp(c - 10 + g * 9, -22, 22) : -14, a.on ? z : 12, 0); }
  // autožeriav
  if (A.crane) {
    const a = A.crane, o = a.obj, rig = a.rig; if (a.on) a.t += dt;
    place(o, arch === 'hall' ? -10 : arch === 'bridge' ? -20 : -8, arch === 'hall' ? -16 : arch === 'bridge' ? -6 : -12, arch === 'bridge' ? 0 : Math.PI);
    if (rig.upper) {
      const f = (a.t / 16) % 1; let yw = 0, el = .5, cl = 2;
      if (a.on) { if (f < .2) { yw = 0; cl = lerp(2, 6, ease(f / .2)); } else if (f < .3) cl = lerp(6, 2, ease((f - .2) / .1)); else if (f < .5) { yw = ease((f - .3) / .2) * 1.6; cl = 2; } else if (f < .65) { yw = 1.6; cl = lerp(2, 5, ease((f - .5) / .15)); } else if (f < .75) { yw = 1.6; cl = lerp(5, 2, ease((f - .65) / .1)); } else { yw = lerp(1.6, 0, ease((f - .75) / .25)); } el = .55; }
      rig.upper.rotation.y = yw; rig.boom.rotation.z = el; rig.hook.rotation.z = -el; rig.setCable(cl);
    }
  }
  // sklápače
  for (const t of R.trucks) {
    const rig = t.rig;
    if(t.sim){
      const c=t.sim, i=R.trucks.indexOf(t);
      t.obj.visible=c.attached && ['waiting','loading'].includes(c.stage);
      if(c.stage==='out' && c.routeKm-c.remaining < 1.0)t.obj.visible=true;
      if(c.stage==='return' && c.remaining < 1.0)t.obj.visible=true;
      const s=c.stage==='loading'?S_LOAD+(c.bay===2?12:0):c.stage==='out'?S_LOAD+(TLEN-S_LOAD)*clamp((c.routeKm-c.remaining)):c.stage==='return'?TCUM[3]*clamp(1-c.remaining):Math.max(0,S_LOAD-13*(i+1));
      const [x,z,yw]=c.stage==='loading'&&c.bay?loadingPoint(c.bay,arch==='tunnel'):atPath(s,arch==='tunnel');place(t.obj,x,z,yw);
      if(rig.setLoad)rig.setLoad(c.stage==='loading'?clamp(1-c.remaining/(c.loadMinutes||8))*c.load/c.capacity:c.load/c.capacity);
      if(rig.bed)rig.bed.rotation.z=0;
      continue;
    }
    if (!R.truckOn) { const [x, z, yw] = atPath(TCUM[3] + 6 + R.trucks.indexOf(t) * 11,arch==='tunnel'); place(t.obj, x, z, yw); if (rig.setLoad) rig.setLoad(t.load); if (rig.bed) rig.bed.rotation.z = 0; continue; }
    if (t.st === 'away') { t.wait -= dt; t.obj.visible = !!(false); if (t.wait <= 0) { t.st = 'in'; t.s = 0; t.obj.visible = !!(true); t.load = t.mode === 'deliver' ? 1 : 0; } continue; }
    t.obj.visible = !!(true);
    const v = 9; // m/s
    if (t.st === 'in') {
      const ahead = R.trucks.filter(q => q !== t && (q.st === 'in' || q.st === 'loading' || q.st === 'dump') && q.s > t.s).reduce((m, q) => Math.min(m, q.s), Infinity);
      const stopAt = Math.min(S_LOAD, ahead - 12);
      t.s = Math.min(stopAt, t.s + v * dt * (t.s > S_LOAD - 30 ? .45 : 1));
      if (t.s >= S_LOAD - .01) { t.st = t.mode === 'deliver' ? 'dump' : 'loading'; t.tt = 0; if (t.mode === 'deliver' && window.AUDIO) AUDIO.play('hydraulic', 1500); }
    } else if (t.st === 'loading') {
      if (!(R.digs || []).some(a => a.on) && !(A.loader && A.loader.on)) t.load = Math.min(1, t.load + dt * .08);
      if (t.load >= 1) { t.st = 'out'; if (window.AUDIO) AUDIO.play('horn', 3000); }
    } else if (t.st === 'dump') {
      t.tt += dt; const g = t.tt < 3 ? ease(t.tt / 3) : t.tt < 5 ? 1 : 1 - ease((t.tt - 5) / 2.5);
      if (rig.bed) rig.bed.rotation.z = g * .75; if (t.tt > 3.5) t.load = Math.max(0, t.load - dt * .6);
      if (t.tt > 7.5) { if (rig.bed) rig.bed.rotation.z = 0; t.st = 'out'; }
    } else if (t.st === 'out') {
      t.s += v * dt * (t.s < S_LOAD + 25 ? .5 : 1); if (t.s >= TLEN) { t.st = 'away'; t.wait = 4 + Math.random() * 6; }
    }
    const [x, z, yw] = atPath(t.s,arch==='tunnel'); place(t.obj, x, z, yw);
    if (rig.setLoad) rig.setLoad(t.load);
  }
  // robotníci
  const fp = R.A.fp, cz = (R.parts.cz || 2);
  for (const w of R.workers) {
    const box = arch==='rail'||arch==='bus'?[-15,15,10,12]:arch==='tunnel'?[-8,8,9,16]:arch==='motorway'?[-18,18,13.8,15.2]:arch==='bridge'?[-14,14,7,8]:fp ? [-(fp[0] / 2 + 1.5), fp[0] / 2 + 1.5, cz - fp[1] / 2 - 1.5, cz + fp[1] / 2 + 1.5] : [-14, 14, -6, 10];
    if (!w.p) { w.p = [lerp(box[0], box[1], Math.random()), lerp(box[2], box[3], Math.random())]; w.q = w.p.slice(); }
    let walking=false;
    if (R.workOn) {
      const dx = w.q[0] - w.p[0], dz = w.q[1] - w.p[1], d = Math.hypot(dx, dz);
      if (d < .2) { w.t -= dt; if (w.t <= 0) { const side = Math.floor(Math.random() * 4); w.q = side < 2 ? [lerp(box[0], box[1], Math.random()), side ? box[2] : box[3]] : [side === 2 ? box[0] : box[1], lerp(box[2], box[3], Math.random())]; w.t = 2 + Math.random() * 4; } }
      else { walking=true;const st2 = Math.min(d, w.sp * dt); w.p[0] += dx / d * st2; w.p[1] += dz / d * st2; w.obj.rotation.y = Math.atan2(-dz, dx) + Math.PI / 2; w.obj.position.y = Math.abs(Math.sin(time * 9 * w.sp)) * .05; }
    }
    for(const {hip,arm,side} of w.obj.userData.legs){
      const swing=walking?Math.sin(time*5.2*w.sp)*.43*side:0;
      hip.rotation.x=swing;arm.rotation.x=-swing*.8;
    }
    w.obj.position.x = w.p[0]; w.obj.position.z = w.p[1];
  }
  // prach / zemina
  for (let i = R.fx.length - 1; i >= 0; i--) { const p = R.fx[i]; p.life -= dt; p.v.y -= 9.8 * dt; p.o.position.addScaledVector(p.v, dt); if (p.life <= 0 || p.o.position.y < 0) { R.S.remove(p.o); R.fx.splice(i, 1); } }
}
function dirtFx(R, o, rig) {
  if (!rig.bucket) return;
  const w = new T.Vector3(); rig.bucket.getWorldPosition(w);
  const m = H.mat('#7a5c3e', { r: 1 });
  for (let i = 0; i < 8; i++) { const c = H.box(.25, .25, .25, m, w.x + (Math.random() - .5), w.y - .5, w.z + (Math.random() - .5)); c.castShadow = false; R.S.add(c); R.fx.push({ o: c, v: new T.Vector3((Math.random() - .5) * 1.5, -1 - Math.random(), (Math.random() - .5) * 1.5), life: 1.2 }); }
}

// ---------- prehliadač (spoločný pre stavenisko aj areál) ----------
function scenePickables(R){
  return [...(R.zones||[]).filter(z=>z.obj.visible).map(z=>({obj:z.obj,zone:z.id,quad:z.quad})),
    ...[...(R.digs||[]),...(R.trucks||[])].filter(a=>a.entity&&a.obj.visible).map(a=>({obj:a.obj,entity:a.entity}))];
}
// The compact bundled Three build exposes Box3 and projection. Use the actual
// visible objects' projected bounds for accessible touch targets.
function pickScene(R,cam,cv,e){
  const rect=cv.getBoundingClientRect();if(!rect.width||!rect.height)return null;
  const px=(e.clientX-rect.left)/rect.width*2-1,py=1-(e.clientY-rect.top)/rect.height*2;
  const hits=[];
  for(const entry of scenePickables(R)){
    let points;
    if(entry.quad){
      const r=entry.quad/2;
      points=[[-r,-r],[r,-r],[r,r],[-r,r]].map(([x,y])=>new T.Vector3(x,y,0).applyMatrix4(entry.obj.matrixWorld).project(cam));
      if(points.some(p=>p.z<-1||p.z>1||!Number.isFinite(p.x)||!Number.isFinite(p.y)))continue;
      const sign=points.map((a,i)=>{const b=points[(i+1)%4];return (b.x-a.x)*(py-a.y)-(b.y-a.y)*(px-a.x);});
      if(sign.every(x=>x>=-1e-8)||sign.every(x=>x<=1e-8))hits.push({...entry,depth:points.reduce((n,p)=>n+p.z,0)/4});
      continue;
    }
    if(entry.zone){
      points=[[-6,-1.5],[-6,1.5],[6,-1.5],[6,1.5]].map(([x,y])=>new T.Vector3(x,y,0).applyMatrix4(entry.obj.matrixWorld).project(cam));
    }else{
      const b=new T.Box3().setFromObject(entry.obj);points=[];
      for(const x of [b.min.x,b.max.x])for(const y of [b.min.y,b.max.y])for(const z of [b.min.z,b.max.z])points.push(new T.Vector3(x,y,z).project(cam));
    }
    const vis=points.filter(p=>p.z>=-1&&p.z<=1&&Number.isFinite(p.x)&&Number.isFinite(p.y));if(!vis.length)continue;
    const padX=entry.zone?0:8/rect.width*2,padY=entry.zone?0:8/rect.height*2;
    if(px>=Math.min(...vis.map(p=>p.x))-padX&&px<=Math.max(...vis.map(p=>p.x))+padX&&py>=Math.min(...vis.map(p=>p.y))-padY&&py<=Math.max(...vis.map(p=>p.y))+padY)hits.push({...entry,depth:Math.min(...vis.map(p=>p.z))});
  }
  hits.sort((a,b)=>Number(!!b.zone)-Number(!!a.zone)||a.depth-b.depth);
  return hits[0]||null;
}
function markSceneSelection(R,st,cam){
  if(!R.controlRings)return;
  const list=scenePickables(R).filter(a=>a.entity&&st.control?.selected?.includes(a.entity));
  R.controlRings.children.forEach((o,i)=>{o.visible=!!list[i];if(list[i]){o.position.copy(list[i].obj.position);o.position.y=.35;}});
  for(const z of R.zones||[]){z.obj.visible=!!st.control?.zones?.includes(z.id);z.obj.quaternion.copy(cam.quaternion);}
}
function viewer(el, getState, imp) {
  if (!window.M3D || !window.M3D.ok()) return null;
  H = window.M3D.h(); T = H.T;
  const rr = new T.WebGLRenderer({ antialias: true });
  const lowEnd = (navigator.hardwareConcurrency || 4) <= 4 && /Android/i.test(navigator.userAgent);
  rr.setPixelRatio(Math.min(lowEnd ? 1.15 : /Android/i.test(navigator.userAgent) ? 1.5 : 2, window.devicePixelRatio || 1)); rr.outputColorSpace = T.SRGBColorSpace; rr.toneMapping = T.ACESFilmicToneMapping; rr.toneMappingExposure = 1.0;
  rr.shadowMap.enabled = true; rr.shadowMap.type = T.PCFShadowMap;
  const cv = rr.domElement; cv.className = 's3d-cv'; el.appendChild(cv);
  let st = getState(); let R = imp.build(st);if(imp.choose)R.truckLimit=/Android|iPhone|iPad/i.test(navigator.userAgent)||el.clientWidth<600?4:8; imp.sync(R, st); let key = imp.key ? imp.key(st) : st.arch;
  if (lowEnd) R.sun.shadow.mapSize.set(1024, 1024);
  const cam = new T.PerspectiveCamera(42, 1.6, .5, 700);
  let yaw = imp.yaw ?? .75, pitch = imp.pitch ?? .5, dist = (imp.dist ?? 44)*(imp.ambName==='yard'&&el.clientWidth<600?1.32:1), auto = !imp.choose&&st.arch!=='tunnel', idle = 0, alive = true, last = 0, poll = 0, time = 0;
  if(st.arch==='tunnel'){yaw=1.36;pitch=.31;dist=imp.choose?70:49;}
  if(st.arch==='motorway'){yaw=.58;pitch=.61;dist=imp.choose?78:60;}
  const tgt = new T.Vector3(...(imp.target || [0, 0, 2]));
  if(st.arch==='tunnel')tgt.set(0,4,0);
  const size = () => { const w = el.clientWidth || 600, h = el.clientHeight || 360; rr.setSize(w, h, false); cv.style.width = '100%'; cv.style.height = '100%'; cam.aspect = w / h; cam.updateProjectionMatrix(); };
  size(); const ro = new ResizeObserver(size); ro.observe(el);
  const ptr = new Map(); let pinch = 0, drag = null,tap=null;
  const dmin = imp.dmin || 22, dmax = imp.dmax || 140;
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); if(!ptr.size)tap=[e.clientX,e.clientY];else tap=null; ptr.set(e.pointerId, [e.clientX, e.clientY]); auto = false; if (ptr.size === 1) drag = [e.clientX, e.clientY, yaw, pitch]; if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } });
  cv.addEventListener('pointermove', e => { if (!ptr.has(e.pointerId)) return; if(tap&&Math.hypot(e.clientX-tap[0],e.clientY-tap[1])>9)tap=null; ptr.set(e.pointerId, [e.clientX, e.clientY]); if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) dist = clamp(dist * pinch / d, dmin, dmax); pinch = d; } else if (drag) { yaw = drag[2] - (e.clientX - drag[0]) * .008; pitch = clamp(drag[3] + (e.clientY - drag[1]) * .005, .18, 1.35); } });
  const up = e => {
    if(e.type==='pointerup'&&tap&&ptr.size===1&&imp.choose&&Math.hypot(e.clientX-tap[0],e.clientY-tap[1])<=9){
      const target=pickScene(R,cam,cv,e);if(target)imp.choose(target.zone?{zone:target.zone}:{entity:target.entity});
    }
    tap=null;ptr.delete(e.pointerId); if (ptr.size < 2) pinch = 0; if (!ptr.size) { drag = null; idle = performance.now(); } };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); dist = clamp(dist * (e.deltaY > 0 ? 1.1 : .9), dmin, dmax); auto = false; idle = performance.now(); }, { passive: false });
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function dispose() {
    const local=new Set();
    R.S.traverse(n=>{if(n.geometry)n.geometry.dispose();for(const m of Array.isArray(n.material)?n.material:[n.material])if(m?.userData?.sceneLocal)local.add(m);});
    for(const m of local){NIGHT_MATS.delete(m);m.map?.dispose();m.emissiveMap?.dispose();m.dispose();}
  }
  function loop(t) {
    if (!alive) return;
    if (!el.isConnected) { api.destroy(); return; }
    const dt = last ? Math.min(.1, (t - last) / 1000) : 0; last = t;
    poll -= dt; if (poll <= 0) { poll = .5; const ns = getState(); if (ns) { const nk = imp.key ? imp.key(ns) : ns.arch; if (nk !== key) { dispose(); R = imp.build(ns);if(imp.choose)R.truckLimit=/Android|iPhone|iPad/i.test(navigator.userAgent)||el.clientWidth<600?4:8; if(lowEnd)R.sun.shadow.mapSize.set(1024,1024); key = nk; } st = ns; imp.sync(R, st); } if (imp.amb && window.AUDIO) { const lv = st.paused ? 0 : imp.amb(R, st); AUDIO.ambient(imp.ambName, lv * clamp(70 / dist, .25, 1)); } }
    const sdt = st.paused ? 0 : dt; time += sdt;
    if (st.arch!=='tunnel'&&!imp.choose && !auto && !ptr.size && idle && t - idle > 6000) auto = true;
    if (auto && !reduce) yaw += dt * .05;
    imp.update(R, st, sdt, time);
    cam.position.set(tgt.x + Math.cos(yaw) * Math.cos(pitch) * dist, tgt.y + Math.sin(pitch) * dist, tgt.z + Math.sin(yaw) * Math.cos(pitch) * dist); cam.lookAt(tgt);
    if(imp.choose)markSceneSelection(R,st,cam);
    rr.render(R.S, cam);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
  const api = { destroy() { if (!alive) return; alive = false; if (imp.ambName && window.AUDIO) AUDIO.ambientStop(imp.ambName); ro.disconnect(); dispose(); rr.dispose(); if (rr.forceContextLoss) rr.forceContextLoss(); cv.remove(); } };
  return api;
}
const siteAmb = (R, st) => { const a = st.actors || {}; return (((a.digs || []).some(x => x.on)) || (a.dig && a.dig.on) || (a.loader && a.loader.on) || (a.dozer && a.dozer.on) || (a.roller && a.roller.on) || (a.crane && a.crane.on) ? 1 : 0) + (a.tipOn ? .4 : 0) + (a.workOn ? .2 : 0); };
const mount = (el, g, choose=null) => viewer(el, g, { build: buildScene, sync: syncActors, update, amb: siteAmb, ambName: 'site',choose,dist:choose?72:44,pitch:choose?.67:.5 });
// ================= 3D areál firmy =================
const CPOS = { admin: [-68, -20], skola: [-66, 16], cerpacia: [-32, 27], dielna: [-16, -22], sklad: [58, -20] };
function roofSign(text, color, w, h) {
  const m=new T.MeshStandardMaterial({ map: canvasTex(256, Math.round(256 * h / w), (x, W, H2) => { x.fillStyle = color; x.fillRect(0, 0, W, H2); x.fillStyle = '#fff'; x.font = `800 ${Math.round(H2 * .62)}px Inter,Arial`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, W / 2, H2 / 2 + 2); }), roughness: .5 });m.userData.sceneLocal=true;return m;
}
function rollDoors(g, n, w, d, doorW, doorH) { for (let i = 0; i < n; i++) { const x = -w / 2 + (i + .5) * w / n; g.add(H.box(doorW, doorH, .12, H.mat('#6b7280', { r: .5, m: .4 }), x, doorH / 2, d / 2 + .02)); for (let k = 1; k < 6; k++) g.add(H.box(doorW, .04, .14, H.mat('#4b5563'), x, k * doorH / 6, d / 2 + .03)); } }
function campusBuilding(k, lv, st) {
  const g = new T.Group(), col = st.color, wall = H.mat('#e7e9ec', { r: .7 }), dark = H.mat('#4b5563', { r: .6 }), stripe = H.mat(col, { r: .5 });
  if (k === 'admin') {
    if (lv === 0) { for (let i = 0; i < 2; i++) { g.add(H.box(6.2, 2.6, 2.5, H.mat('#f2f3f5', { r: .6 }), 0, 1.3 + i * 2.65, 0)); g.add(H.box(6.22, .3, 2.52, stripe, 0, 2.3 + i * 2.65, 0)); g.add(H.box(1.2, .8, .05, H.M.glass(), 1.5, 1.6 + i * 2.65, 1.26)); } g.add(H.box(.9, .1, 3, dark, -3.6, 2.7, 0)); }
    else if (lv === 1) { g.add(H.box(20, 7.4, 10, winMat('#f1efe9', 6, 2), 0, 3.7, 0)); g.add(H.box(20.3, .5, 10.3, dark, 0, 7.6, 0)); g.add(H.box(20.05, .5, 10.05, stripe, 0, 3.6, 0)); g.add(H.box(4, .3, 2, dark, 0, 3, 5.8)); g.add(H.box(2.2, 2.6, .1, H.M.glass(), 0, 1.3, 5.02)); g.add(H.box(7, 1.6, .25, roofSign(st.ini || 'FIRMA', col, 7, 1.6), 0, 8.8, 3)); }
    else { g.add(H.box(28, 16, 14, winMat('#9fb7cc', 9, 4), 0, 8, 0)); g.add(H.box(28.2, 1.2, 14.2, stripe, 0, 16.4, 0)); g.add(H.box(10, 4, 4, H.M.glass(), 0, 2, 8.5)); g.add(H.box(10.4, .4, 4.4, dark, 0, 4.1, 8.5)); g.add(H.box(10, 2.6, .3, roofSign(st.ini || 'FIRMA', col, 10, 2.6), 0, 18.6, 0)); for (const x of [-12, 12]) g.add(H.cyl(.08, .08, 9, H.mat('#9ca3af', { m: .6 }), x, 4.5, 10, 6)); }
  } else if (k === 'dielna') {
    const [w, d, h, n] = lv === 1 ? [14, 9, 5, 2] : lv === 2 ? [30, 16, 8, 4] : [40, 18, 9.5, 6];
    g.add(H.box(w, h, d, wall, 0, h / 2, 0)); g.add(H.box(w + .05, .7, d + .05, stripe, 0, h - 1.2, 0));
    const rf = H.prof([[-d / 2 - .4, 0], [d / 2 + .4, 0], [0, d * .14]], w + .6, H.mat('#8b939c', { r: .5, m: .3 }), .02); rf.rotation.y = Math.PI / 2; rf.position.y = h; g.add(rf);
    rollDoors(g, n, w, d, w / n * .7, h * .7);
    if (lv === 3) { const wb = new T.Group(); wb.position.set(w / 2 + 7, 0, 0); wb.add(H.box(10, .4, 7, H.mat('#2563eb', { r: .5 }), 0, 5.2, 0)); for (const x of [-4.6, 4.6]) for (const z of [-3.2, 3.2]) wb.add(H.box(.3, 5, .3, H.mat('#9ca3af', { m: .5 }), x, 2.5, z)); g.userData.brushes = []; for (const x of [-2, 2]) { const b = H.cyl(.6, .6, 4, H.mat('#3b82f6', { r: .9 }), x, 2.5, 0, 10); wb.add(b); g.userData.brushes.push(b); } wb.add(H.box(6, 1, .2, roofSign('UMYVÁREŇ', '#1e3a8a', 6, 1), 0, 6, 3.5)); g.add(wb); }
  } else if (k === 'sklad') {
    const [w, d, h, n] = lv === 1 ? [24, 16, 9, 3] : lv === 2 ? [44, 22, 11, 6] : [60, 26, 13, 8];
    g.add(H.box(w, h, d, H.mat('#f2f3f5', { r: .6 }), 0, h / 2, 0)); g.add(H.box(w + .05, 1, d + .05, stripe, 0, h - 1.4, 0)); g.add(H.box(w + .3, .4, d + .3, dark, 0, h + .2, 0));
    for (let i = 0; i < n; i++) { const x = -w / 2 + (i + .5) * w / n; g.add(H.box(3, 3.4, .12, H.mat('#6b7280', { m: .4 }), x, 2.9, d / 2 + .02)); g.add(H.box(3.6, .3, 2.4, H.mat('#1f2937'), x, 1.2, d / 2 + 1.2)); g.add(H.box(3.8, 3.8, .2, H.mat('#111827', { r: .9 }), x, 2.9, d / 2 + .15)); }
    g.add(H.box(Math.min(12, w * .4), 2, .25, roofSign(lv >= 2 ? 'LOGISTIKA ' + (st.ini || '') : 'SKLAD ' + (st.ini || ''), col, Math.min(12, w * .4), 2), 0, h + 1.6, 0));
    if (lv >= 2) { const nt = lv === 2 ? 2 : 4; for (let i = 0; i < nt; i++) { const t = window.M3D.build({ cat: 'trailer', id: 'krone-profiliner', eq: ['dry', 'curtain'], color: col, ini: st.ini }); if (!t) continue; t.rotation.y = -Math.PI / 2; const x = -w / 2 + (i * 2 + .5) * w / n; t.position.set(x, 0, d / 2 + 9.5); g.add(t); } }
  } else if (k === 'skola') {
    const [w, d, h] = lv === 1 ? [14, 10, 7] : [22, 12, 10.5];
    g.add(H.box(w, h, d, winMat('#efe7d6', lv === 1 ? 4 : 6, lv === 1 ? 2 : 3), 0, h / 2, 0)); g.add(H.box(w + .3, .4, d + .3, dark, 0, h + .2, 0)); g.add(H.box(6, 1.2, .2, roofSign('ŠKOLA', col, 6, 1.2), 0, h + 1.2, 0));
    const yard = H.box(lv === 1 ? 14 : 24, .03, 10, H.mat('#6b7280', { r: .9 }), w / 2 + (lv === 1 ? 8 : 13), .02, 0); yard.castShadow = false; g.add(yard);
    for (let i = 0; i < (lv === 1 ? 6 : 12); i++) { const c = new T.Mesh(new T.ConeGeometry(.25, .7, 8), H.mat('#f97316', { r: .6 })); c.position.set(w / 2 + 3 + (i % 6) * 2.2 + (i >= 6 ? 1 : 0), .35, i >= 6 ? 2.5 : -2.5); g.add(c); }
    if (lv >= 2) { const t = window.M3D.build({ cat: 'c12', id: 'man-tgl-12', body: 'plachta', color: col, ini: 'AUTOŠKOLA'.slice(0, 3) }); if (t) { t.position.set(w / 2 + 16, 0, 0); g.add(t); } }
  } else if (k === 'cerpacia') {
    if (lv === 0) { const t = H.cyl(1.2, 1.2, 5, H.mat('#16a34a', { r: .5 }), 0, 1.5, 0, 16); t.rotation.z = Math.PI / 2; g.add(t); g.add(H.box(.6, 1.4, .6, dark, 3.2, .7, 0)); }
    else {
      const [w, d] = lv === 1 ? [12, 7] : [18, 9];
      g.add(H.box(w, .6, d, H.mat('#f8fafc', { r: .5 }), 0, 5.3, 0)); g.add(H.box(w + .05, .35, d + .05, stripe, 0, 5.1, 0));
      for (const x of [-w / 2 + 1, w / 2 - 1]) for (const z of [-d / 2 + 1, d / 2 - 1]) g.add(H.box(.4, 5, .4, H.mat('#d1d5db', { m: .4 }), x, 2.5, z));
      const np = lv === 1 ? 2 : 4; for (let i = 0; i < np; i++) { const x = -w / 2 + (i + .5) * w / np; g.add(H.box(2.5, .3, 1.2, H.mat('#9ca3af'), x, .15, 0)); g.add(H.box(.8, 1.8, .6, stripe, x, 1.2, 0)); }
      const tot = new T.Group(); tot.position.set(w / 2 + 3, 0, d / 2 + 2); tot.add(H.box(1.6, 6, .5, stripe, 0, 3, 0)); tot.add(H.box(1.4, 1.4, .55, roofSign(st.ini || 'F', col, 1.4, 1.4), 0, 5, 0)); g.add(tot);
      if (lv === 2) { g.add(H.cyl(1.4, 1.4, 8, H.mat('#f8fafc', { r: .4 }), -w / 2 - 4, 4, -2, 16)); for (let i = 0; i < 3; i++) g.add(H.box(.7, 1.8, .5, H.mat('#16a34a'), -w / 2 - 6 + i * 1.5, .9, d / 2 + 2)); }
    }
  }
  return g;
}
function scaffold(w, h, d) {
  const g = new T.Group(), m = H.mat('#c0c6cc', { r: .4, m: .6 }), pl = H.mat('#a0743e', { r: .9 });
  for (let i = 0; i <= Math.ceil(w / 3); i++) for (const s of [-1, 1]) g.add(H.box(.07, h, .07, m, -w / 2 + i * w / Math.ceil(w / 3), h / 2, s * (d / 2 + .9)));
  for (let y = 2; y < h; y += 2.2) for (const s of [-1, 1]) g.add(H.box(w, .08, .8, pl, 0, y, s * (d / 2 + .6)));
  return g;
}
// Priemyselná zóna: modely z geometrie so skutočným stavom zásob a pohyblivými mechanizmami.
const PLANT_POS={terminal:[0,-112],quarry:[-77,-67],recycle:[-46,-67],soil:[-15,-67],concrete:[16,-67],asphalt:[47,-67],precast:[78,-67]};
const PLANT_LABEL={terminal:'PREKLADISKO',quarry:'KAMEŇOLOM',recycle:'RECYKLÁCIA',soil:'ZEMINA',concrete:'BETONÁREŇ',asphalt:'ASFALT',precast:'PREFABRIKÁTY'};
function plantModel(f,st){
  const g=new T.Group(),moving=[],heaps=[],steel=H.mat('#aab7bf',{r:.46,m:.55}),gray=H.mat('#49545b',{r:.65,m:.25}),accent=H.mat('#d68e30',{r:.5,m:.2}),white=H.mat('#e2e8eb',{r:.6}),black=H.mat('#2d3337',{r:.88});
  const box=(w,h,d,x,y,z,m=steel)=>{const a=H.box(w,h,d,m,x,y,z);g.add(a);return a;};
  const cyl=(r1,r2,h,x,y,z,m=steel)=>{const a=H.cyl(r1,r2,h,m,x,y,z,24);g.add(a);return a;};
  const beam=(a,b,w=.22,m=steel)=>{const v=new T.Vector3(...a),d=new T.Vector3(...b).sub(v),o=H.box(w,d.length(),w,m,0,0,0);o.position.copy(v.addScaledVector(d,.5));o.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),d.normalize());g.add(o);return o;};
  const deck=(w,d,h,x,z)=>{box(w,.23,d,x,h,z,gray);for(const dx of [-w/2+.25,w/2-.25])for(const dz of [-d/2+.25,d/2-.25]){beam([x+dx,0,z+dz],[x+dx,h,z+dz],.26);beam([x+dx,h,z+dz],[x+dx,h+1,z+dz],.08,accent);}for(const dz of [-d/2+.25,d/2-.25])beam([x-w/2,h+1,z+dz],[x+w/2,h+1,z+dz],.08,accent);};
  const drumModel=(r,len,x,y,z,rotation,mat)=>{
    const a=new T.Group();a.position.set(x,y,z);a.rotation[rotation]=Math.PI/2;g.add(a);
    a.add(H.cyl(r,r,len,mat,0,0,0,24));
    for(let i=0;i<8;i++){const t=i*Math.PI/4,b=H.box(.15,len*.88,.22,gray,Math.cos(t)*(r+.04),0,Math.sin(t)*(r+.04));b.rotation.y=-t;a.add(b);}
    moving.push({o:a,axis:'y',speed:rotation==='x'?1.5:.8});return a;
  };
  const silo=(x,z,h,tag)=>{for(const dx of [-1.4,1.4])for(const dz of [-1.4,1.4])beam([x+dx,0,z+dz],[x+dx,4,z+dz],.25,gray);cyl(2,0.5,2,x,4.7,z);cyl(2,2,h-6,x,(h+6)/2,z,white);cyl(.2,2,1.2,x,h+.5,z,steel);for(let y=7;y<h;y+=2)cyl(2.04,2.04,.10,x,y,z,gray);box(2.8,.85,.10,x,h-3,z+2.01,roofSign(tag,'#374151',2.8,.85));for(let y=1;y<h;y+=.5)box(.65,.07,.07,x+2.55,y,z,accent);beam([x+2.84,0,z],[x+2.84,h,z],.08,accent);beam([x+2.23,0,z],[x+2.23,h,z],.08,accent);};
  const bin=(x,z,key,color)=>{box(5.5,.16,6,x,.12,z,gray);for(const dx of [-2.7,2.7])box(.25,2.3,6,x+dx,1.15,z,white);box(5.5,2.3,.25,x,1.15,z-2.85,white);const o=heapMesh(color);g.add(o);heaps.push({mesh:o,key,x,z,max:2.6});};
  const conveyor=(x,z,l,angle)=>{const a=new T.Group();a.position.set(x,1.4,z);a.rotation.z=angle;g.add(a);a.add(H.box(l,.28,2.0,gray,l/2,0,0));for(const dz of [-1,1])a.add(H.box(l,.13,.12,accent,l/2,.27,dz));for(let i=0;i<Math.floor(l/1.5);i++){const r=H.cyl(.16,.16,1.72,black,i*1.5+.65,.28,0,10);r.rotation.x=Math.PI/2;a.add(r);moving.push({o:r,axis:'y',speed:2.8});}beam([x+l*Math.cos(angle)*.76,0,z],[x+l*Math.cos(angle)*.76,1.4+l*Math.sin(angle)*.76,z],.26,gray);};
  box(28,.12,27,0,.06,0,terrainMat('#9b9d98'));
  if(f.type==='warehouse'){
    box(22,5.6,17,0,2.8,-2,white);box(23,.32,18,0,5.8,-2,gray);
    for(const x of [-7,0,7]){box(4,4,.2,x,2,6.6,gray);for(let y=.4;y<4;y+=.4)box(3.9,.05,.22,x,y,6.75,steel);box(5,.25,3,x,.25,8,gray);}
    box(8,.8,.15,0,4.9,6.7,roofSign('SKLAD','#374151',8,.8));
    for(let i=0;i<Math.floor(10*Math.min(1,f.fill||0));i++){const x=-10+i%5*4,z=9+Math.floor(i/5)*2;box(2.4,.15,1.5,x,.2,z,gray);box(2,1.4,1.3,x,.95,z,accent);}
  }else if(f.type==='terminal'){
    // Two rail tracks, bulk stock bays, loading gantry and handling vehicle.
    box(66,.14,30,0,.07,0,terrainMat('#9a9c97'));
    for(const z of [-8,-1]){
      box(65,.16,3.8,0,.14,z,gray);
      for(let x=-31;x<=31;x+=1.2)box(.19,.13,3.25,x,.27,z,black);
      for(const dz of [-.77,.77])box(64,.13,.12,0,.4,z+dz,steel);
    }
    for(const x of [-23,-15,-7,1,9]){const color=['#b85c43','#416d87','#806653'][Math.abs(x)%3];box(6,2.4,2.55,x,1.3,7,H.mat(color,{m:.3}));for(let d=-2.7;d<3;d+=.3)box(.045,2.28,.055,x+d,1.3,8.29,steel);}
    bin(18,9,'stone32','#a6a6a0');bin(25,9,'sand','#c2a371');bin(30,9,'stone63','#808787');
    const cranes=Math.min(3,f.equipment?.crane||0);
    for(let i=0;i<Math.max(1,cranes);i++){const x=-18+i*19;for(const z of [-11,10]){box(.55,10,.55,x,5,z,accent);box(2,.5,2,x,.3,z,gray);}beam([x,10,-11],[x,10,10],.55,accent);beam([x+3,10,-11],[x+3,10,10],.38,accent);
      const trolley=new T.Group();trolley.position.set(x,9.3,-1);trolley.add(H.box(2,.5,1.7,gray,0,0,0));trolley.add(H.cyl(.05,.05,4,black,0,-2,0));trolley.add(H.box(5.8,.26,2.3,accent,0,-4,0));g.add(trolley);moving.push({o:trolley,slideZ:true,base:-1,speed:.7+i*.1});}
    for(let i=0;i<Math.min(3,f.equipment?.stacker||0);i++){const x=-21+i*6;box(4.4,1.45,2.2,x,.95,13,accent);box(1.7,1.6,1.8,x+1.1,2.1,13,H.M.glass());for(const z of [11.8,14.2])for(const dx of [-1.4,1.4]){const w=cyl(.62,.62,.34,x+dx,.65,z,black);w.rotation.x=Math.PI/2;}beam([x-1,1.7,13],[x+2.7,4.4,13],.45,gray);}
    for(const [i,spec] of (f.trains||[]).slice(0,2).entries()){const train=window.M3D.build(spec);if(train){train.position.set(6,0,i===0?-8:-1);g.add(train);}}
  }else if(f.type==='concrete'){
    silo(-9,-7,14,'CEM I');silo(-4,-7,12,'CEM II');deck(8,7,5.2,3,-4);box(7,3.8,6,3,7.2,-4,white);box(7.4,.4,6.4,3,9.3,-4,gray);
    beam([-9,3,-7],[2,9,-4],.5,steel);beam([-4,3,-7],[2,9,-4],.4,steel);
    drumModel(1.75,3.7,3,4.2,-4,'x',accent);box(2.5,1.3,2.4,3,2.7,-4,gray);conveyor(1,1,10,.5);
    bin(-10,6,'stone32','#a6a6a0');bin(-3,6,'sand','#c2a371');bin(5,6,'readymix','#8a8b89');
    box(3.2,2.7,3.5,10,1.35,-8,white);box(2.4,1.1,.2,10,1.7,-6.14,H.M.glass());
  }else if(f.type==='asphalt'){
    silo(-10,-7,16,'FILLER');deck(8,7,5,3,-6);box(7,7,6,3,8.5,-6,gray);box(7.6,.5,6.6,3,12.25,-6,accent);
    drumModel(2,7,-4,3,-1,'z',steel);for(const x of [-7,-2]){box(.5,2,4.5,x,1,-1,gray);const ring=cyl(2.1,2.1,.18,x,3,-1,accent);ring.rotation.z=Math.PI/2;}
    for(const z of [-8,-3]){const tank=cyl(1.6,1.6,6,10,1.9,z,gray);tank.rotation.z=Math.PI/2;box(5.5,.4,3.5,10,.2,z,steel);}
    cyl(.65,.85,15,8,7.5,-10,steel);cyl(.68,.68,1.5,8,13.8,-10,accent);bin(-10,7,'stone32','#989b9b');bin(-3,7,'sand','#c7aa72');conveyor(2,8,10,.35);
  }else if(f.type==='precast'){
    box(23,5.5,14,0,2.75,-5,white);box(23.6,.4,14.6,0,5.7,-5,gray);const doors=new T.Group();doors.position.z=-5;g.add(doors);rollDoors(doors,4,23,14,4,4);
    // Remaining elements use local coordinates in front of the production hall.
    for(const x of [-11,11])for(const z of [4,11])box(.4,6,.4,x,3,z,accent);
    for(const z of [4,11])beam([-11,6,z],[11,6,z],.37,accent);
    const gantry=new T.Group();gantry.position.z=7.5;gantry.add(H.box(.4,.30,7,gray,0,6.1,0));gantry.add(H.box(1.2,.7,1.1,accent,0,5.7,0));gantry.add(H.cyl(.06,.06,2,black,0,4.5,0,8));gantry.add(H.box(4,.3,1.8,steel,0,3.5,0));g.add(gantry);moving.push({o:gantry,slide:true,speed:.7});
    for(let i=0;i<3;i++)for(let j=0;j<4;j++)box(3.3,.26,1.5,-8+i*7,.28+j*.35,10,white);
    for(let i=0;i<4;i++){const o=H.cyl(.12,.12,5,gray,-9+i*.35,.35,4,8);o.rotation.x=Math.PI/2;g.add(o);}
  }else if(f.type==='soil'){
    bin(-7,1,'soil','#8b7255');bin(0,1,'soil','#8b7255');bin(7,1,'soil','#8b7255');box(6,.3,3,0,.15,9,gray);
  }else{
    bin(-10,5,f.type==='recycle'?'rubble':'stone32','#b4aba0');bin(-3,5,f.type==='recycle'?'recycled':'stone63','#93938b');
    deck(6,6,3.2,-8,-6);box(5,3.2,5,-8,4.8,-6,gray);box(4,1,4,-8,6.8,-6,accent);conveyor(-4,-5,14,.32);
    deck(8,6,4.4,9,-5);box(7,1.8,5,9,5.4,-5,accent);for(let i=0;i<4;i++)beam([5+i*2,4,-8],[5+i*2,5,-2],.14,gray);
    const screen=box(7,.5,4.8,9,6.6,-5,gray);moving.push({o:screen,vibrate:true,speed:14,base:6.6});bin(7,6,f.type==='recycle'?'recycled':'stone32','#a4a29b');
  }
  box(13,1.3,.20,0,2.2,12.4,roofSign(PLANT_LABEL[f.type],st.color,13,1.3));
  for(const x of [-13,13]){box(.14,6,.14,x,3,12,gray);box(.78,.24,.46,x,6.1,12,lampMat());}
  H.batchStatic(g,new Set([...moving.map(m=>m.o),...heaps.map(h=>h.mesh)]));
  const person=worker('#f3a322');person.position.set(11,0,9);person.visible=false;g.add(person);
  return {g,moving,heaps,person,id:f.id};
}
/* Dedicated passenger annex. It is rendered only when this base owns buses or passenger infrastructure. */
function busAnnex(R,st){
  if(!(st.buses||[]).length&&!(st.busFacilities||[]).length)return;
  const S=R.S,asph=terrainMat('#404955'),concrete=terrainMat('#aeb5bd'),paint=H.mat('#eef2f5'),blue=H.mat(st.color||'#1f6feb'),dark=H.mat('#25313f'),metal=H.mat('#aab7c4',{m:.42});
  const base=groundBox(115,.06,52,asph,0,.03,79);base.castShadow=false;S.add(base);
  S.add(groundBox(12,.05,12,asph,4,.02,57));
  S.add(groundBox(112,.12,2,concrete,0,.08,103));
  for(let i=0;i<10;i++){
    const x=-45+i*9.5;
    S.add(H.box(.15,.024,19,paint,x,.078,84));
    S.add(H.box(6.7,.024,.15,paint,x+3.5,.078,95));
  }
  for(const x of [-51,-17,17,51]){
    S.add(H.cyl(.10,.14,7,metal,x,3.5,102,8));S.add(H.box(1.3,.24,.8,lampMat(),x,7,101.4));
  }
  const fList=R.busFacilities=[];
  for(const f of st.busFacilities||[]){
    const g=new T.Group(),depot=f.type==='depot'; const x=depot?-34:30;
    g.position.set(x,0,66);S.add(g);
    if(depot){
      g.add(H.box(34,5.6,12,H.mat('#dee3e7'),0,2.8,0));g.add(H.box(34.4,.4,12.4,dark,0,5.8,0));g.add(H.box(34.1,.55,12.1,blue,0,4.7,0));
      rollDoors(g,4,34,12,5.8,4.5);g.add(H.box(15,1.3,.16,roofSign('AUTOBUSOVÉ DEPO',st.color||'#1f6feb',15,1.3),0,6.65,6.1));
    }else{
      g.add(H.box(28,4.8,9,H.mat('#e8edf0'),0,2.4,-1));g.add(H.box(28.3,.38,9.3,dark,0,5,-1));
      for(let n=0;n<6;n++)g.add(H.box(3.5,2.5,.10,H.M.glass(),-11.2+n*4.5,2.2,3.55));
      g.add(H.box(18,1.35,.20,roofSign('AUTOBUSOVÁ STANICA',st.color||'#1f6feb',18,1.35),0,5.8,3.6));
      for(let n=0;n<3;n++){
        const bx=-10+n*10;
        g.add(H.box(8.7,.22,3.7,concrete,bx,.11,7));
        g.add(H.box(8.5,.24,3.2,blue,bx,3.1,7));
        for(const z of [5.65,8.35])for(const dx of [-3.9,3.9])g.add(H.box(.15,3,.15,metal,bx+dx,1.5,z));
        g.add(H.box(5.2,.20,.45,dark,bx,.55,8));g.add(H.box(1.3,.75,.12,roofSign('BUS '+(n+1),st.color||'#1f6feb',1.3,.75),bx,2.25,8.6));
      }
    }
    g.scale.y=Math.max(.04,clamp(f.progress));fList.push({id:f.id,g});
  }
  R.busActors=[];
  for(const [i,b] of (st.buses||[]).entries()){
    const obj=window.M3D.build(b.spec);if(!obj)continue;
    const x=-41.5+i*9.5,z=86;obj.position.set(x,0,z);obj.rotation.y=Math.PI/2;S.add(obj);R.busActors.push({id:b.id,obj,x,z});
  }
  const gate=new T.Group();gate.position.set(9,0,57);gate.add(H.box(.4,1.35,.4,dark,0,.675,0));const arm=new T.Group();arm.position.set(0,1.18,0);arm.add(H.box(6,.12,.16,H.mat('#e5e7eb'),-3,0,0));for(let i=0;i<3;i++)arm.add(H.box(.7,.13,.17,H.mat('#d22130'),-1-2*i,0,0));gate.add(arm);S.add(gate);R.busGate=arm;
}
function updateBusAnnex(R,st,dt){
  for(const f of R.busFacilities||[]){const current=(st.busFacilities||[]).find(x=>x.id===f.id);if(current)f.g.scale.y=Math.max(.04,clamp(current.progress));}
  let traffic=false;
  for(const a of R.busActors||[]){
    const b=(st.buses||[]).find(x=>x.id===a.id);if(!b){a.obj.visible=false;continue;}
    a.obj.visible=b.mode!=='away';if(!a.obj.visible)continue;
    if(b.mode==='parked'){a.obj.position.set(a.x,0,a.z);a.obj.rotation.y=Math.PI/2;continue;}
    traffic=true;const path=[[a.x,a.z],[a.x,72],[4,72],[4,57],[4,48]],u=clamp(b.mode==='arriving'?1-b.progress:b.progress)*(path.length-1),i=Math.min(path.length-2,Math.floor(u)),from=path[i],to=path[i+1],f=u-i;
    a.obj.position.set(lerp(from[0],to[0],f),0,lerp(from[1],to[1],f));a.obj.rotation.y=-Math.atan2(to[1]-from[1],to[0]-from[0])+(b.mode==='arriving'?Math.PI:0);
  }
  if(R.busGate&&dt>0)R.busGate.rotation.z=lerp(R.busGate.rotation.z,traffic?-Math.PI/2:0,Math.min(1,dt*4));
}
// Nezávislé parcely na východnom rozšírení areálu. V editore majú vlastný interaktívny povrch.
const yardCoord=i=>[(i%4-1.5)*18,(1-Math.floor(i/4))*18];
function yardLot(R,st,ox=0,oz=0,editing=false){
  const cells=st.yard?.cells||[];
  if(!editing&&!cells.some(Boolean))return;
  const g=new T.Group();g.position.set(ox,0,oz);R.S.add(g);
  const asphalt=terrainMat('#45494c'),gravel=terrainMat('#b0aa99'),concrete=terrainMat('#aeb6b7'),yellow=H.mat('#facc15'),white=H.mat('#e8edf0'),steel=H.mat('#71808c',{m:.45,r:.55}),blue=H.mat('#376b83',{m:.2,r:.65}),earth=terrainMat('#a48f72');
  g.add(groundBox(73,.12,55,gravel,0,.06,0));
  g.add(groundBox(73,.14,8,asphalt,0,.07,31));
  for(let x=-32;x<36;x+=8)g.add(H.box(3.2,.03,.13,white,x,.17,31));
  const neighbors=i=>[i-4,i+4,...(i%4?[i-1]:[]),...(i%4<3?[i+1]:[])].filter(n=>n>=0&&n<12);
  for(let i=0;i<12;i++){
    const [x,z]=yardCoord(i),k=cells[i],p=new T.Group();p.position.set(x,0,z);g.add(p);
    const color=k==='road'?asphalt:k==='park'||k==='loading'?concrete:k==='stock'?earth:gravel;
    p.add(groundBox(17.5,.15,17.5,color,0,.12,0));
    if(k==='road'){
      for(const n of neighbors(i)){
        if(!cells[n])continue;
        const [nx,nz]=yardCoord(n),dx=(nx-x)/18,dz=(nz-z)/18;
        for(const d of [3.2,7.2])p.add(H.box(dx?2.2:.13,.035,dz?2.2:.13,yellow,dx*d,.225,dz*d));
      }
      if(i<4)for(const d of [3.2,7.2])p.add(H.box(.13,.035,2.2,yellow,0,.225,d));
    }else if(k==='park'){
      for(const a of [-6,-2,2,6])p.add(H.box(.13,.035,13,white,a,.23,0));
      for(const a of [-4,0,4])p.add(H.box(3.6,.24,.25,yellow,a,.28,-6.8));
      p.add(H.cyl(.07,.1,5,steel,7,2.5,-7,8));p.add(H.box(1.2,.17,.45,white,6.6,5,-7));
    }else if(k==='stock'){
      for(const a of [-7.3,7.3])p.add(H.box(.5,2.2,13,concrete,a,1.3,0));
      p.add(H.box(15,2.2,.5,concrete,0,1.3,-6.4));
      for(const a of [-3.5,3.5]){
        p.add(H.box(6.6,.1,12.5,gravel,a,.25,-.2));
        for(const b of [-5.8,5.8])p.add(H.box(5.8,.12,.17,yellow,a,.32,b));
      }
      p.add(H.box(.3,2.2,11,concrete,0,1.3,-1));
    }else if(k==='loading'){
      for(const a of [-6.4,6.4])for(const b of [-6.5,5.5]){p.add(H.box(.35,4.7,.35,steel,a,2.55,b));p.add(H.box(.7,.35,.7,yellow,a,.4,b));}
      p.add(H.box(14.5,.4,13.8,blue,0,4.9,-.5));
      for(const a of [-2.4,2.4])p.add(H.box(.16,.035,14,white,a,.24,0));
      p.add(H.box(6.8,.45,.6,yellow,0,.48,-6.5));
    }
    if(editing){
      const selected=i===st.selected,source=i===st.source,ok=st.yard.access[i];
      const m=new T.MeshBasicMaterial({color:selected?0xffd24b:source?0x7dd3fc:ok?0xd9e6ef:0x68717d});
      m.userData.sceneLocal=true;
      for(const a of [-8.65,8.65]){p.add(H.box(17.6,.05,.22,m,0,.27,a));p.add(H.box(.22,.05,17.6,m,a,.27,0));}
      const tile=new T.Mesh(new T.PlaneGeometry(17.6,17.6),new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0,depthWrite:false}));
      tile.material.userData.sceneLocal=true;tile.rotation.x=-Math.PI/2;tile.position.y=.32;tile.userData.yardTile=i;p.add(tile);R.zones.push({id:'yard:'+i,obj:tile,quad:17.6});
      const sign=new T.Mesh(new T.PlaneGeometry(3.7,2.5),roofSign(String(i+1),selected?'#956d03':'#334155',3.7,2.5));
      sign.rotation.x=-Math.PI/2;sign.position.set(-5.4,.35,6.7);p.add(sign);
    }
  }
  // Zaparkované vozidlá patria skutočnému vozovému parku, nie fiktívnej výplni.
  if(!editing){
    const parked=(st.parked||[]).slice(st.basePark||0),slots=[];
    for(let i=0;i<cells.length;i++)if(cells[i]==='park'){const [x,z]=yardCoord(i);for(const d of [-4,0,4])slots.push([x+d,z]);}
    parked.slice(0,slots.length).forEach((sp,i)=>{const o=window.M3D.build(sp);if(o){o.rotation.y=Math.PI/2;o.position.set(slots[i][0]+ox,0,slots[i][1]+oz);R.S.add(o);}});
  }
}
function buildYard(st){
  const S=new T.Scene(),R={S,zones:[]};S.background=new T.Color(0xc3d1db);S.fog=new T.Fog(0xc3d1db,150,300);
  const hemi=new T.HemisphereLight(0xe1eaff,0x776a51,1.1);S.add(hemi);R.hemi=hemi;
  const sun=new T.DirectionalLight(0xffffff,2.3);sun.position.set(45,75,35);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);Object.assign(sun.shadow.camera,{left:-52,right:52,top:52,bottom:-52,near:1,far:180});S.add(sun);R.sun=sun;
  S.add(groundBox(220,.02,180,terrainMat('#84946a'),0,0,0));
  S.add(groundBox(220,.06,10,terrainMat('#424447'),0,.035,39));
  yardLot(R,st,0,0,true);return R;
}

function buildCampus(st) {
  const S = new T.Scene(); const R = { S, b: {}, workers: [], cranes: [], brushes: [], cons: [], plants: [], inbound: [] };
  S.fog = new T.Fog(0xcfdbe6, 170, 420);
  const hemi = new T.HemisphereLight(0xdfe9ff, 0x5d5440, 1.05); S.add(hemi);
  const sun = new T.DirectionalLight(0xffffff, 2.2); sun.position.set(60, 90, 40); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 1, far: 300 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006;
  S.add(sun); R.sun = sun; R.hemi = hemi;
  const grass=terrainMat('#84946a'),lot=terrainMat('#b9b6ae'),asph=terrainMat('#424447');
  const site = [-92, -85, 92, 40];
  rectRing(S, [-320, -320, 320, 320], site, 0, grass);
  const g0 = groundBox(184, .02, 125, lot, 0, 0, -22.5); g0.castShadow = false; S.add(g0);
  S.add(groundBox(640, .04, 10, asph, 0, .01, 47)); for (let x = -310; x < 310; x += 9) S.add(H.box(4, .045, .18, H.mat('#f4f4f4'), x, .02, 47));
  S.add(groundBox(12, .03, 8, asph, 4, .015, 41));
  // oplotenie s bránou
  const fm = H.mat('#9ca3af', { r: .5, m: .4 });
  const fence = (x0, z0, x1, z1) => { const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 4)); for (let i = 0; i <= n; i++) S.add(H.box(.08, 2.2, .08, fm, lerp(x0, x1, i / n), 1.1, lerp(z0, z1, i / n))); for (const y of [.4, 2.1]) { const r = H.box(L, .05, .05, fm, (x0 + x1) / 2, y, (z0 + z1) / 2); r.rotation.y = -Math.atan2(z1 - z0, x1 - x0); S.add(r); } const p = H.box(L, 1.8, .02, H.mat('#cbd5e1', { r: .6 }), (x0 + x1) / 2, 1.2, (z0 + z1) / 2); p.rotation.y = -Math.atan2(z1 - z0, x1 - x0); p.material.transparent = true; p.material.opacity = .35; p.castShadow = false; S.add(p); };
  fence(-92, -85, 92, -85); fence(-92, -85, -92, 40); fence(92, -85, 92, 40); fence(-92, 40, -2, 40); fence(10, 40, 92, 40);
  const rnd = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  for (let i = 0; i < 60; i++) { const a = rnd(i) * Math.PI * 2, r = 112 + rnd(i + 99) * 90; const x = Math.cos(a) * r, z = Math.sin(a) * r * .75; if (Math.abs(z - 47) < 8 || Math.abs(x)<100&&z>-90&&z<45 || (st.yard?.cells?.some(Boolean)&&x>96&&x<180&&z>-23&&z<48)) continue; tree(S, x, z, .9 + rnd(i + 7) * .6); }
  for (let x = -88; x <= 88; x += 11) { tree(S, x, -91, .8); }
  // parkovisko
  const pl = st.lv.park || 0, pb = (st.build || []).find(b => b.k === 'park');
  const surf = H.box(74, .03, 32, pl >= 1 ? asph : H.mat('#a8a29e', { r: .95 }), 27, .02, 19); surf.castShadow = false; S.add(surf);
  if (pl >= 1) for (let i = 0; i <= 16; i++) if(Math.abs(-8+i*4.4-21)>4.4)for (const z of [12, 30]) S.add(H.box(.12, .02, 5.5, H.mat('#f5f5f5'), -8 + i * 4.4, .045, z - 2.8 + (z === 30 ? 5.6 : 0)));
  if (pl >= 2) { for (let x = -6; x <= 62; x += 17) { if(Math.abs(x-21)<5)continue; S.add(H.cyl(.1, .12, 8, H.mat('#6b7280', { m: .5 }), x, 4, 21, 6)); S.add(H.box(1.2, .2, .5, lampMat(), x + .5, 8, 21)); } for (let i = 0; i < 4; i++) S.add(H.box(.6, 1.6, .5, H.mat('#16a34a'), 60 + (i % 2) * 1.2, .8, 8 + Math.floor(i / 2) * 2)); const gh = new T.Group(); gh.position.set(14, 0, 36); gh.add(H.box(3, 2.8, 3, H.mat('#f2f3f5'), 0, 1.4, 0)); gh.add(H.box(3.05, .4, 3.05, H.mat(st.color), 0, 2.4, 0)); gh.add(H.box(1.6, .9, .05, H.M.glass(), 0, 1.6, 1.52)); gh.add(H.box(6, .15, .15, H.mat('#dc2626'), -4.5, 1.1, 2.5)); S.add(gh); }
  // Samostatný sklad náradia; nevytvára virtuálne stroje.
  if(st.toolDepot?.exists){
    const g=new T.Group();g.position.set(-78,0,-40);S.add(g);
    const metal=H.mat('#a2abb2',{r:.55,m:.35}),concrete=H.mat('#9c9b95',{r:.9});
    g.add(H.box(12,.16,8,concrete,0,.08,0));
    if(st.toolDepot.ready){
      g.add(H.box(12,3.8,.22,metal,0,1.9,-3.9));
      for(const x of [-5.9,5.9])g.add(H.box(.22,3.8,8,metal,x,1.9,0));
      g.add(H.box(12.5,.32,8.5,H.mat(st.color,{r:.5}),0,3.92,0));
      g.add(H.box(12,.65,.2,metal,0,3.43,3.91));
      g.add(H.box(5.2,.80,.08,roofSign('SKLAD NÁRADIA',st.color,5.2,.80),0,3.48,4.04));
      for(const x of [-4,0,4]){g.add(H.box(3,.13,.85,metal,x,.7,-3.0));g.add(H.box(3,.13,.85,metal,x,1.7,-3.0));for(const q of [-1,1])g.add(H.box(.12,2.65,.12,H.M.steel(),x+q*1.4,1.33,-2.7));}
    }else{for(const x of [-5.6,5.6])for(const z of [-3.6,3.6])g.add(H.box(.2,3.5,.2,metal,x,1.75,z));}
  }
  // Distribučné prekladisko – samostatný objekt regionálnej základne.
  if(st.regionalDepot){
    const g=new T.Group();g.position.set(-78,0,-57);S.add(g);
    const concrete=H.mat('#a6a6a0',{r:.92}),metal=H.mat('#9ca9b4',{r:.56,m:.25}),dark=H.mat('#334155',{r:.7});
    g.add(H.box(16,.18,12,concrete,0,.09,0));
    if(st.regionalDepot.ready){
      g.add(H.box(16,4.6,.24,metal,0,2.3,-5.9));
      for(const x of [-7.9,7.9])g.add(H.box(.25,4.6,12,metal,x,2.3,0));
      g.add(H.box(16.6,.4,12.6,H.mat(st.color,{r:.5}),0,4.8,0));
      g.add(H.box(16,1.3,.25,metal,0,3.98,5.9));
      g.add(H.box(8.7,.8,.08,roofSign('REGIONÁLNE DEPO',st.color,8.7,.8),0,4,6.06));
      for(const x of [-4,4]){
        g.add(H.box(5.8,3.3,.16,dark,x,1.7,-5.65));
        g.add(H.box(5.8,.22,2.0,concrete,x,.14,6.8));
        for(const z of [1,3]){g.add(H.box(1.2,.15,1,H.mat('#a87945'),x,.25,z));g.add(H.box(.95,.8,.8,H.mat('#b49667'),x,.72,z));}
      }
    }else{for(const x of [-7.5,7.5])for(const z of [-5.5,5.5])g.add(H.box(.25,4.6,.25,metal,x,2.3,z));}
  }
  // budovy
  for (const k of Object.keys(CPOS)) {
    const cur = st.lv[k] || 0, bb = (st.build || []).find(b => b.k === k);
    if (k === 'sklad' && !st.whHere && cur && !bb) continue;
    if(k==='cerpacia'&&st.fuelHere===false&&!bb)continue;
    const lv = bb ? bb.to : cur;
    if (lv === 0 && k !== 'admin' && k !== 'cerpacia') continue;
    const g = campusBuilding(k, k === 'admin' || k === 'cerpacia' ? lv : lv, st); const [x, z] = CPOS[k]; g.position.set(x, 0, z); S.add(g); R.b[k] = g;
    if (g.userData.brushes) R.brushes.push(...g.userData.brushes);
    if (bb) {
      const box = new T.Box3().setFromObject(g), sz = box.getSize(new T.Vector3());
      const sc = scaffold(sz.x + .5, sz.y + 1, sz.z + .5); sc.position.set(x, 0, z); S.add(sc);
      R.cons.push({ g, sc, b: bb, h: sz.y });
      const cr = window.M3D.build({ cat: 'machine', id: 'sub-crane', cls: 'crane', color: '#cfd5db' });
      if (cr) { cr.position.set(x + sz.x / 2 + 6, 0, z + sz.z / 2 + 6); cr.rotation.y = Math.PI * .75; S.add(cr); R.cranes.push({ obj: cr, rig: cr.userData.rig, t: Math.random() * 10 }); }
      (bb.own || []).forEach((sp, i) => { const o = window.M3D.build(sp); if (!o) return; o.position.set(x - sz.x / 2 - 7 - i * 4, 0, z + sz.z / 2 + 3 + i * 5); o.rotation.y = i ? Math.PI / 2 : -Math.PI / 4; S.add(o); if (o.userData.rig && o.userData.rig.kind === 'dig') R.diggers = (R.diggers || []).concat([{ rig: o.userData.rig, t: Math.random() * 7 }]); });
      for (let i = 0; i < 4; i++) { const w = worker(i % 2 ? '#f97316' : '#facc15'); S.add(w); R.workers.push({ obj: w, box: [x - sz.x / 2 - 2, x + sz.x / 2 + 2, z - sz.z / 2 - 2, z + sz.z / 2 + 2], p: null, q: null, t: 0, sp: .9 + Math.random() * .6 }); }
    }
  }
  { const pb2 = (st.build || []).find(b => b.k === 'park'); if (pb2) {
    const sc = H.box(74, .05, 32, H.mat('#8b7355', { r: 1 }), 27, .03, 19); sc.castShadow = false; sc.scale.x = Math.max(.05, 1 - clamp(pb2.prog)); sc.position.x = 27 + 37 * clamp(pb2.prog); S.add(sc);
    (pb2.own || []).forEach((sp, i) => { const o = window.M3D.build(sp); if (!o) return; o.position.set(40 + i * 9, 0, 24 - i * 6); o.rotation.y = i ? 0 : Math.PI; S.add(o); if (o.userData.rig && o.userData.rig.kind === 'dig') R.diggers = (R.diggers || []).concat([{ rig: o.userData.rig, t: Math.random() * 7 }]); });
    if (!(pb2.own || []).length) { const r2 = window.M3D.build({ cat: 'machine', id: 'sub-roller', cls: 'roller', color: '#cfd5db' }); if (r2) { r2.position.set(30, 0, 19); S.add(r2); } }
  } }
  S.add(groundBox(8,.037,83,asph,21,.02,-5.5));S.add(groundBox(18,.037,8,asph,12.5,.02,36));S.add(groundBox(8,.037,12,asph,4,.02,40));
  for(let z=-42;z<33;z+=7)S.add(H.box(.12,.027,3.8,H.mat('#ececec'),21,.045,z));
  // Priemyselná ulica s vyznačenými plochami a obslužnou komunikáciou.
  S.add(groundBox(178,.035,9,asph,0,.018,-47));
  for(let x=-85;x<87;x+=8)S.add(H.box(3.5,.026,.13,H.mat('#ececec'),x,.04,-47));
  for(const f of st.plants||[]){
    const loc=PLANT_POS[f.type];if(!loc)continue;
    if(f.type==='terminal'){S.add(groundBox(8,.04,24,asph,21,.03,-96));S.add(groundBox(76,.035,8,asph,0,.025,-96));}
    const r=plantModel(f,st);r.g.position.set(loc[0],0,loc[1]);S.add(r.g);
    if(f.progress<1){const sc=scaffold(27,15,25);sc.position.copy(r.g.position);S.add(sc);r.sc=sc;}
    R.plants.push(r);
  }
  (st.inbound||[]).forEach(o=>{
    const truck=window.M3D.build(o.spec||{cat:'tipper',id:'supplier-tipper',color:'#e4e6e8'});
    if(truck){R.inbound.push({id:o.id,truck,type:o.type});S.add(truck);}
  });
  // zaparkované vozidlá a stroje firmy
  const slots = []; for (const z of [12, 30]) for (let i = 0; i < 16; i++) if(Math.abs(-6+i*4.4-21)>5)slots.push([-6 + i * 4.4, z]);
  (st.parked || []).slice(0,st.yard?.park?Math.min(st.basePark||slots.length,slots.length):slots.length).forEach((sp, i) => { const o = window.M3D.build(sp); if (!o) return; const [x, z] = slots[i]; o.rotation.y = z === 12 ? -Math.PI / 2 : Math.PI / 2; o.position.set(x, 0, z); S.add(o); });
  busAnnex(R,st);
  yardLot(R,st,138,12);
  return R;
}
function updateCampus(R, st, dt, time) {
  R.fogBase = [170, 420]; atmosphere(R, st, dt, time);updateBusAnnex(R,st,dt);
  for(const p of R.plants||[]){const f=(st.plants||[]).find(x=>x.id===p.id);if(!f)continue;p.g.scale.y=Math.max(.04,clamp(f.progress));p.person.visible=!!(f.working&&f.progress>=1);if(p.person.visible){p.person.position.x=10.6+Math.sin(time*.6)*1.6;p.person.position.y=Math.abs(Math.sin(time*8))*.045;p.person.rotation.y=Math.cos(time*.6)>0?Math.PI/2:-Math.PI/2;}if(p.sc)p.sc.visible=f.progress<1;for(const h of p.heaps){const v=f.stock?.[h.key]||0;setHeap(h.mesh,clamp(v/180),h.x,h.z,h.max);}for(const m of p.moving){if(!f.working||f.progress<1)continue;if(m.slideZ)m.o.position.z=m.base+Math.sin(time*m.speed)*7;else if(m.slide)m.o.position.x=Math.sin(time*m.speed)*7;else if(m.vibrate)m.o.position.y=m.base+Math.sin(time*m.speed)*.06;else m.o.rotateY(dt*m.speed);}}
  for(const item of R.inbound||[]){
    const o=(st.inbound||[]).find(x=>x.id===item.id),loc=PLANT_POS[item.type];
    if(!o||!loc){item.truck.visible=false;continue;}
    const points=[[-90,47],[4,47],[4,36],[21,36],[21,-47],[loc[0],-47],[loc[0],-54]],t=clamp(o.progress),p=t*(points.length-1),i=Math.min(points.length-2,Math.floor(p)),a=points[i],b=points[i+1],f=p-i;
    item.truck.position.set(lerp(a[0],b[0],f),0,lerp(a[1],b[1],f));item.truck.rotation.y=-Math.atan2(b[1]-a[1],b[0]-a[0]);
    const rig=item.truck.userData.rig||{};
    if(rig.drum)rig.drum.rotateX(dt*(o.unloading?1.5:.6));
    if(rig.bed){const p=clamp(o.unloadProgress||0);rig.bed.rotation.z=o.unloading?Math.sin(Math.PI*p)*.58:0;if(rig.setLoad)rig.setLoad(o.loading?clamp(o.loadProgress):o.unloading?1-p:1);}

  }
  for (const c of R.cons) { const b = (st.build || []).find(x => x.k === c.b.k); const pr = b ? clamp(b.prog) : 1; c.g.scale.y = Math.max(.04, pr); c.sc.visible = pr < 1; }
  for (const c of R.cranes) { c.t += dt; const r = c.rig; if (!r || !r.upper) continue; r.upper.rotation.y = Math.sin(c.t * .25) * 1.2; r.boom.rotation.z = .7; r.hook.rotation.z = -.7; r.setCable(3 + Math.sin(c.t * .5) * 2); }
  for (const b of R.brushes) b.rotation.y += dt * 6;
  for (const d of R.diggers || []) { d.t += dt; const [sw, b, st2, k] = digPose((d.t / 7) % 1); d.rig.upper.rotation.y = sw * Math.PI / 2; d.rig.boom.rotation.z = b; d.rig.stick.rotation.z = st2; d.rig.bucket.rotation.z = -k; }
  for (const w of R.workers) {
    const box = w.box;
    if (!w.p) { w.p = [lerp(box[0], box[1], Math.random()), box[3]]; w.q = w.p.slice(); }
    const dx = w.q[0] - w.p[0], dz = w.q[1] - w.p[1], d = Math.hypot(dx, dz);
    if (d < .2) { w.t -= dt; if (w.t <= 0) { const side = Math.floor(Math.random() * 4); w.q = side < 2 ? [lerp(box[0], box[1], Math.random()), side ? box[2] : box[3]] : [side === 2 ? box[0] : box[1], lerp(box[2], box[3], Math.random())]; w.t = 2 + Math.random() * 4; } }
    else { const s2 = Math.min(d, w.sp * dt); w.p[0] += dx / d * s2; w.p[1] += dz / d * s2; w.obj.rotation.y = Math.atan2(-dz, dx) + Math.PI / 2; w.obj.position.y = Math.abs(Math.sin(time * 9 * w.sp)) * .05; }
    w.obj.position.x = w.p[0]; w.obj.position.z = w.p[1];
  }
}
const campusKey = st => JSON.stringify([st.city,st.yard?.cells,st.toolDepot?.exists,st.toolDepot?.ready,!!st.regionalDepot,st.regionalDepot?.ready,st.fuelHere,(st.inbound||[]).map(x=>x.id),(st.plants||[]).map(x=>[x.id,x.type,x.progress>=1,x.equipment,x.trains?.map(t=>t.id)]),st.lv, (st.build || []).map(b => b.k + b.to + (b.own ? 'o' : '')), (st.parked || []).map(x=>[x.id,x.cat,x.color,x.trl?.id]), st.color, st.ini, st.whHere,(st.busFacilities||[]).map(f=>[f.id,f.type]),(st.buses||[]).map(b=>[b.id,b.spec.id,b.spec.color])]);
const mountCampus = (el, g) => viewer(el, g, { build: buildCampus, sync() {}, update: updateCampus, key: campusKey, amb: (R,st) => (R.cons.length ? .8 : (st.plants||[]).some(x=>x.working)?.60:.25), ambName: 'yard', dist: 205, pitch: .72, yaw: .95, target: [0, 0, -22], dmin: 30, dmax: 360 });
const mountYard=(el,g,choose)=>viewer(el,g,{build:buildYard,sync(){},update(){},key:st=>JSON.stringify([st.yard.city,st.yard.cells,st.selected,st.source]),choose,dist:114,pitch:1.04,yaw:1.46,target:[0,0,3],dmin:42,dmax:210});

function buildTransport(st){
  const S=new T.Scene(),sun=new T.DirectionalLight(0xfff3dd,2),hemi=new T.HemisphereLight(0xe4f0ff,0x63583f,1);
  S.fog=new T.Fog(0xafcce2,80,240);S.add(sun,hemi);sun.position.set(-35,58,24);sun.castShadow=true;
  Object.assign(sun.shadow.camera,{left:-50,right:50,top:50,bottom:-50,near:1,far:180});sun.shadow.mapSize.set(1024,1024);sun.shadow.bias=-.0006;
  const R={S,sun,hemi,actors:[],fogBase:[90,225]},air=st.mode==='air',rail=st.mode==='rail';
  const blue=H.mat('#17648b'),roof=H.mat('#ccd6db'),dark=H.mat('#343e48'),gold=H.mat('#ec9e24'),glass=H.mat('#254962'),white=H.mat('#f3eee1'),lamp=lampMat();
  const box=(x,y,z,w,h,d,m,g=S)=>{const a=H.box(w,h,d,m,x,y,z);g.add(a);return a;};
  box(0,-.55,0,180,1,145,terrainMat(air?'#698a59':rail?'#687c58':'#286184'));
  box(0,-.25,-16,112,.54,36,terrainMat('#a5a9a7'));
  const hall=air?29:rail?23:20;
  box(0,2.1,-13,hall,4.2,9,roof);box(0,2.6,-8.44,hall,.98,.18,glass);
  box(0,4.4,-13,hall+1,.45,10,blue);
  for(let i=-1;i<=1;i++)box(i*hall*.32,1,-8.34,2,2,.22,dark);
  for(let i=-3;i<=3;i++){
    box(i*10,3,-7,.14,6,.14,dark);box(i*10,6,-6.5,.75,.22,1.3,lamp);
    box(i*10, .09,-2,6,.06,.12,white);
  }
  if(air){
    box(0,.01,11,132,.15,12,dark);
    for(let i=-11;i<=11;i++){
      box(5*i,.11,11,2,.035,.23,white);
      for(const z of [5.4,16.6])box(5*i,.16,z,.25,.12,.19,lamp);
    }
    for(const z of [6,16])box(0,.1,z,130,.025,.13,white);
    for(const x of [-26,26])for(let i=-4;i<=4;i++)box(x,.11,11+i*.84,3.8,.04,.45,white);
    S.add(H.cyl(1.13,1.7,10,roof,-21,5,-11,12),H.cyl(2.6,1.9,2,glass,-21,10,-11,10),H.cyl(2.75,2.75,.4,blue,-21,11,-11,10));
    box(-21,12.4,-11,.14,3,.14,white);box(-21,14,-11,.3,.28,.3,lamp);
    for(let i=0;i<3;i++)S.add(H.cyl(2,2,4,white,20+i*4.8,2,-14,16));
  }else if(rail){
    for(const z of [4,10]){
      box(0,.04,z,140,.18,4,terrainMat('#737573'));
      for(let i=-27;i<=27;i++)box(i*1.6,.18,z,.29,.12,2.5,dark);
      for(const dz of [-.8,.8])box(0,.31,z+dz,140,.18,.13,roof);
    }
    box(0,.48,7,60,.96,2,roof);
    for(const z of [6.15,7.85])box(0,.98,z,60,.04,.13,gold);
    for(let i=-3;i<=3;i++){box(i*6,2.8,7,.17,4,.17,dark);box(i*6,4.6,7,2,.16,.25,lamp);}
    box(0,4.9,7,40,.28,2.9,blue);
    for(let i=-3;i<=3;i++){box(i*12,4,13,.2,8,.2,dark);box(i*12,8,8,.16,.18,10,dark);}
  }else{
    box(0,-.39,2,110,1.14,1,dark);
    for(let i=-8;i<=8;i++)box(i*4,.31,2,.85,.58,.77,gold);
    for(let i=0;i<(st.terminal?6:2);i++)for(let j=0;j<3;j++)box(15+i*3,1.16+j*2.35,-12,2.8,2.29,7,[gold,blue,H.mat('#b64c3c')][(i+j)%3]);
    const g=new T.Group();S.add(g);g.position.x=-6;R.crane=g;
    for(const x of [-3,3])for(const z of [-5,1])box(x,6,z,.43,12,.43,gold,g);
    for(const x of [-3,3])box(x,12,-.5,.48,.68,20,gold,g);
    box(0,12,-6,6,.6,1,gold,g);box(0,12,8,6,.6,1,gold,g);
    R.hook=new T.Group();g.add(R.hook);
    box(0,0,0,5,.36,1.7,blue,R.hook);box(0,-1.05,0,4.7,1.72,1.6,H.mat('#b64c3c'),R.hook);
    R.cables=[-2,2].map(x=>box(x,8,0,.07,1,.07,dark,g));
  }
  for(const item of st.visible){
    const obj=window.M3D.build(item.spec);if(!obj)continue;
    const size=obj.userData.size,scale=Math.min(air?1.32:rail?1:1.75,(rail?34:air?14:28)/size.x);
    obj.scale.setScalar(scale);S.add(obj);R.actors.push({obj,id:item.id});
  }
  return R;
}
function updateTransport(R,st,dt,time){
  atmosphere(R,st,dt,time);
  const air=st.mode==='air',rail=st.mode==='rail';
  R.actors.forEach(({obj,id},i)=>{
    const x=st.visible.find(y=>y.id===id);if(!x)return;
    const move=x.phase==='incoming'||x.phase==='outgoing',sign=x.phase==='incoming'?-1:1;
    const d=x.distance;
    if(air){
      const lift=Math.max(0,d-.45);
      obj.position.set(move?sign*d*64:i?17:-14,.14+lift*lift*36,move?11:1);
      obj.rotation.z=move?sign*Math.min(.18,lift*.8):0;
    }else if(rail)obj.position.set(sign*d*65,.41,i?10:4);
    else obj.position.set(sign*d*58,-.38+Math.sin(time*1.4)*.06,i?14:6);
  });
  if(R.crane){
    const busy=st.visible.some(x=>['load','unload'].includes(x.phase)&&x.goods!=='fuel');
    const t=busy?time*(st.crane?.72:.42):0,z=busy?1+5*Math.sin(t):-4,y=busy?10-4*Math.pow(Math.sin(t),8):10;
    R.hook.position.set(0,y,z);R.hook.visible=busy;
    R.cables.forEach(c=>{c.visible=busy;c.position.z=z;c.position.y=(12+y)/2;c.scale.y=12-y;});
  }
}
function mountTransport(el,get){
  return viewer(el,get,{build:buildTransport,update:updateTransport,sync(){},dist:58,dmin:20,dmax:105,yaw:1.2,pitch:.52,target:[0,1,0],
    key:s=>JSON.stringify([s.mode,s.city,s.terminal,s.visible.map(x=>[x.id,x.spec])])});
}

window.SITE3D = { transport:mountTransport, mount, campus: mountCampus, yard:mountYard };
})();
