/* Dispečer SK – katalóg vozidiel, predajcovia, druhy nákladu a stavieb.
   Ceny sú orientačné (EUR bez DPH). Značky a modely patria ich vlastníkom. */
(function () {
'use strict';

/* Kategórie vozidiel: vodičské oprávnenie, priemerná rýchlosť (km/h), servisný interval (km),
   cena servisu, poistenie mesačne, mýto €/km (orientačne), hodnota STK v mesiacoch */
const CATS = {
  car:     { n: 'Osobné vozidlá',          s: 'Osobné',        lic: 'B',  spd: 85, svc: 30000, svcCost: 290,  svcH: 4, ins: 48,  toll: 0,    stk: 48 },
  van:     { n: 'Dodávky do 3,5 t',        s: 'Dodávka',       lic: 'B',  spd: 76, svc: 30000, svcCost: 430,  svcH: 5, ins: 72,  toll: 0,    stk: 24 },
  c75:     { n: 'Nákladné 7,5 t',          s: 'Nákl. 7,5 t',   lic: 'C1', spd: 70, svc: 50000, svcCost: 680,  svcH: 6, ins: 112, toll: 0.08, stk: 12 },
  c12:     { n: 'Nákladné 12 t',           s: 'Nákl. 12 t',    lic: 'C',  spd: 68, svc: 60000, svcCost: 880,  svcH: 6, ins: 145, toll: 0.13, stk: 12 },
  tractor: { n: 'Ťahače návesov',          s: 'Ťahač',         lic: 'CE', spd: 66, svc: 80000, svcCost: 1150, svcH: 8, ins: 195, toll: 0.21, stk: 12 },
  tipper:  { n: 'Sklápače 8x4 (osemkolky)',s: 'Sklápač 8x4',   lic: 'C',  spd: 56, svc: 50000, svcCost: 1450, svcH: 8, ins: 225, toll: 0.22, stk: 12 },
  trailer: { n: 'Návesy',                  s: 'Náves',         lic: '',   spd: 0,  svc: 90000, svcCost: 380,  svcH: 4, ins: 38,  toll: 0,    stk: 12 },
  machine: { n: 'Stavebné stroje',         s: 'Stroj',         lic: 'STROJ', spd: 0, svc: 500, svcCost: 950, svcH: 8, ins: 125, toll: 0,   stk: 0 }
};

/* Nádrž (l), pneumatiky: životnosť sady (km), cena novej sady (€), prezutie (€), mýto €/km (diaľnice a rýchlostné cesty / cesty I. triedy).
   Sadzby mýta sú orientačné, podľa počtu náprav a emisnej triedy EURO 6. */
const OPS = {
  car:     { tank: 55,  tyreLife: 45000,  tyreNew: 480,  tyreSwap: 45,  toll: [0, 0] },
  van:     { tank: 75,  tyreLife: 55000,  tyreNew: 720,  tyreSwap: 70,  toll: [0, 0] },
  c75:     { tank: 150, tyreLife: 90000,  tyreNew: 1450, tyreSwap: 120, toll: [0.094, 0.082] },
  c12:     { tank: 200, tyreLife: 110000, tyreNew: 1950, tyreSwap: 150, toll: [0.134, 0.115] },
  tractor: { tank: 600, tyreLife: 140000, tyreNew: 3300, tyreSwap: 220, toll: [0.134, 0.115], tollTrailer: [0.239, 0.205] },
  tipper:  { tank: 400, tyreLife: 90000,  tyreNew: 4300, tyreSwap: 260, toll: [0.239, 0.205] },
  trailer: { tank: 0,   tyreLife: 150000, tyreNew: 2500, tyreSwap: 180, toll: [0, 0] }
};
const TYRES = { letne: 'Letné', zimne: 'Zimné', celorocne: 'Celoročné' };

/* Nadstavby nákladných vozidiel a dodávok → čo vedú (výbava) a príplatok k cene */
const BODIES = {
  skrina:   { n: 'Skriňa',          eq: ['dry'] },
  plachta:  { n: 'Plachta',         eq: ['dry', 'curtain'] },
  chladiak: { n: 'Chladiarenská',   eq: ['reefer', 'dry'] },
  sklapac:  { n: 'Sklápač',         eq: ['tipper'] },
  furgon:   { n: 'Furgón (uzavretá)', eq: ['express', 'dry'] }
};

const EQUIP = {
  express: 'Expres (osobné / dodávka)',
  dry: 'Suchý tovar (skriňa, plachta)',
  curtain: 'Plachta (bočná nakládka)',
  reefer: 'Chladený tovar',
  tipper: 'Sypké materiály (sklápač)',
  lowbed: 'Stroje (podvalník)',
  mixer:'Autodomiešavač', cement:'Cement (silo)', jetfuel:'Letecké palivo Jet A-1', bitumen:'Bitúmen (izolovaná cisterna)', water:'Technologická voda (cisterna)'
};

/* Katalóg. pay = užitočná hmotnosť (t), f = spotreba l/100 km (pri elektrine kWh/100 km),
   ev = elektrický (dojazd km), bodies = možné nadstavby {kľúč: príplatok €}, heavy = ťahač pre nadrozmer */
const MODELS = [
  // Osobné
  { id: 'skoda-octavia', cat: 'car', brand: 'Škoda', model: 'Octavia Combi 2.0 TDI', spec: '110 kW, DSG', pay: 0.5, f: 5.2, price: 31900 },
  { id: 'skoda-superb', cat: 'car', brand: 'Škoda', model: 'Superb Combi 2.0 TDI 4x4', spec: '142 kW, DSG', pay: 0.55, f: 6.0, price: 44500 },
  { id: 'vw-passat', cat: 'car', brand: 'Volkswagen', model: 'Passat Variant 2.0 TDI', spec: '110 kW, DSG', pay: 0.5, f: 5.4, price: 41900 },
  { id: 'vw-caddy-life', cat: 'car', brand: 'Volkswagen', model: 'Caddy Life 2.0 TDI', spec: '90 kW, 5 miest', pay: 0.6, f: 5.6, price: 32900 },
  { id: 'toyota-hilux', cat: 'car', brand: 'Toyota', model: 'Hilux 2.8 D-4D 4x4', spec: '150 kW, pick-up', pay: 1.0, f: 8.9, price: 46900 },
  { id: 'dacia-duster', cat: 'car', brand: 'Dacia', model: 'Duster 1.5 Blue dCi 4x4', spec: '85 kW', pay: 0.45, f: 5.3, price: 22900 },
  // Dodávky
  { id: 'peugeot-epartner', cat: 'van', brand: 'Peugeot', model: 'e-Partner L1', spec: 'elektrická, 100 kW, 50 kWh', pay: 0.7, f: 21, ev: 300, price: 36900, bodies: { furgon: 0 } },
  { id: 'vw-caddy-cargo', cat: 'van', brand: 'Volkswagen', model: 'Caddy Cargo 2.0 TDI', spec: '90 kW, 3,3 m³', pay: 0.65, f: 5.9, price: 27900, bodies: { furgon: 0 } },
  { id: 'renault-trafic', cat: 'van', brand: 'Renault', model: 'Trafic Furgon L2H1 2.0 Blue dCi', spec: '110 kW, 6 m³', pay: 1.1, f: 7.8, price: 36900, bodies: { furgon: 0 } },
  { id: 'vw-crafter', cat: 'van', brand: 'Volkswagen', model: 'Crafter 35 L3H3 2.0 TDI', spec: '130 kW, 14,4 m³', pay: 1.15, f: 9.8, price: 49900, bodies: { furgon: 0, chladiak: 9500 } },
  { id: 'vw-crafter-2e', cat: 'van', brand: 'Volkswagen', model: 'Crafter 35 L3H2 2.0 TDI (2E)', spec: '100 kW, 11,3 m³, staršia generácia', pay: 1.2, f: 10.4, price: 38900, used: true, bodies: { furgon: 0 } },
  { id: 'mb-sprinter', cat: 'van', brand: 'Mercedes-Benz', model: 'Sprinter 317 CDI L3H2', spec: '125 kW, 14 m³', pay: 1.2, f: 9.6, price: 54500, bodies: { furgon: 0, chladiak: 9500 } },
  { id: 'mb-esprinter', cat: 'van', brand: 'Mercedes-Benz', model: 'eSprinter L3H2', spec: 'elektrická, 150 kW, 113 kWh', pay: 1.0, f: 30, ev: 400, price: 72900, bodies: { furgon: 0 } },
  { id: 'iveco-daily', cat: 'van', brand: 'Iveco', model: 'Daily 35S18 Furgon', spec: '132 kW, 16 m³', pay: 1.3, f: 10.5, price: 52900, bodies: { furgon: 0, chladiak: 9500 } },
  { id: 'ford-transit', cat: 'van', brand: 'Ford', model: 'Transit 350 L3H2 2.0 EcoBlue', spec: '125 kW, 11,6 m³', pay: 1.3, f: 9.4, price: 43500, bodies: { furgon: 0 } },
  // Kompaktná stavebná technika (modelové konfigurácie).
  {id:'eis-daily-tip',cat:'van',brand:'Iveco',model:'Daily – malý sklápač',spec:'3,5 t, modelová nosnosť 1,1 t',pay:1.1,f:11,price:42000,bodies:{sklapac:0}},
  {id:'eis-transit-tow',cat:'van',brand:'Ford',model:'Transit – stavebná dodávka',spec:'3,5 t, ťažné zariadenie pre ľahký prepravník',pay:1.2,f:10,price:44000,towLight:2.7,bodies:{furgon:0}},
  // Účelové servisné vozidlá (modelové herné prestavby)
  { id: 'service-sprinter', cat: 'van', brand: 'Mercedes-Benz', model: 'Sprinter – mobilná dielňa', spec: 'Servisná dodávka, náradie a diagnostika', special:'service', pay: 0, f: 11, price: 69000 },
  { id: 'service-transit', cat: 'van', brand: 'Ford', model: 'Transit – výjazdový servis', spec: 'Výjazdová dielňa pre stroje a vozidlá', special:'service', pay: 0, f: 10, price: 57000 },
  { id: 'service-crafter-tyre', cat: 'van', brand: 'Volkswagen', model: 'Crafter – pojazdný pneuservis', spec: 'Kompresor, montážne a servisné vybavenie', special:'tyre', pay: 0, f: 12, price: 74000 },
  { id: 'recovery-daily', cat: 'c75', brand: 'Iveco', model: 'Daily 70C – odťahová plošina', spec: 'Odťah osobných áut a dodávok do 3,5 t', special:'tow', towLimit:3.5, pay:0, f:18, price: 86000 },
  { id: 'recovery-tgs', cat: 'c12', brand: 'MAN', model: 'TGS – ťažké vyslobodzovacie vozidlo', spec: 'Odťah nákladných vozidiel bez návesu', special:'tow', towLimit:40, pay:0, f:32, price: 265000 },
  {id:'eis-eurocargo-mini-tip',cat:'c75',brand:'Iveco',model:'Eurocargo – kompaktný sklápač',spec:'7,5 t, modelová nosnosť 3,2 t',pay:3.2,f:16,price:66000,bodies:{sklapac:0}},
  // Nákladné 7,5 t
  { id: 'iveco-eurocargo-75', cat: 'c75', brand: 'Iveco', model: 'Eurocargo 75E21', spec: '154 kW, Euro 6', pay: 3.2, f: 16, price: 74000, bodies: { plachta: 0, skrina: 2500, chladiak: 14000 } },
  { id: 'man-tgl-8', cat: 'c75', brand: 'MAN', model: 'TGL 8.190 4x2 BL', spec: '140 kW, Euro 6', pay: 3.6, f: 16.5, price: 82000, bodies: { plachta: 0, skrina: 2500, chladiak: 14000 } },
  { id: 'mb-atego-818', cat: 'c75', brand: 'Mercedes-Benz', model: 'Atego 818 L', spec: '130 kW, Euro 6', pay: 3.4, f: 16, price: 79000, bodies: { plachta: 0, skrina: 2500, chladiak: 14000 } },
  // Nákladné 12 t
  { id: 'man-tgl-12', cat: 'c12', brand: 'MAN', model: 'TGL 12.250 4x2 BL', spec: '184 kW, Euro 6', pay: 6.0, f: 21, price: 95000, bodies: { plachta: 0, skrina: 3000, chladiak: 18000, sklapac: 15000 } },
  { id: 'iveco-eurocargo-120', cat: 'c12', brand: 'Iveco', model: 'Eurocargo 120E25', spec: '185 kW, Euro 6', pay: 6.2, f: 20.5, price: 89000, bodies: { plachta: 0, skrina: 3000, chladiak: 18000, sklapac: 15000 } },
  { id: 'mb-atego-1224', cat: 'c12', brand: 'Mercedes-Benz', model: 'Atego 1224 L', spec: '175 kW, Euro 6', pay: 6.0, f: 21, price: 97000, bodies: { plachta: 0, skrina: 3000, chladiak: 18000 } },
  { id: 'volvo-fl', cat: 'c12', brand: 'Volvo', model: 'FL 250 4x2', spec: '184 kW, Euro 6', pay: 6.1, f: 21.5, price: 99000, bodies: { plachta: 0, skrina: 3000, chladiak: 18000 } },
  // Ťahače
  { id: 'scania-r450', cat: 'tractor', brand: 'Scania', model: 'R 450 A4x2NA', spec: '331 kW, Euro 6', f: 27, price: 128000 },
  { id: 'volvo-fh500', cat: 'tractor', brand: 'Volvo', model: 'FH 500 4x2', spec: '368 kW, I-Save', f: 26, price: 132000 },
  { id: 'man-tgx-510', cat: 'tractor', brand: 'MAN', model: 'TGX 18.510 4x2 BLS', spec: '375 kW, Euro 6', f: 27.5, price: 125000 },
  { id: 'daf-xg480', cat: 'tractor', brand: 'DAF', model: 'XG 480 FT', spec: '355 kW, Euro 6', f: 26.5, price: 127000 },
  { id: 'mb-actros-1848', cat: 'tractor', brand: 'Mercedes-Benz', model: 'Actros 1848 LS', spec: '350 kW, Euro 6', f: 26.5, price: 129000 },
  { id: 'volvo-fh-electric', cat: 'tractor', brand: 'Volvo', model: 'FH Electric', spec: 'elektrický ťahač, 490 kW, 540 kWh, dojazd ~ 420 km', f: 115, ev: 420, tollF: 0.25, price: 365000 },
  { id: 'mb-eactros600', cat: 'tractor', brand: 'Mercedes-Benz', model: 'eActros 600', spec: 'elektrický ťahač, 600 kWh, dojazd ~ 480 km', f: 110, ev: 480, tollF: 0.25, price: 395000 },
  { id: 'iveco-sway-lng', cat: 'tractor', brand: 'Iveco', model: 'S-Way 460 LNG', spec: 'ťahač na skvapalnený zemný plyn, 338 kW', f: 26, lng: true, tollF: 0.6, price: 138000 },
  { id: 'scania-r410-lng', cat: 'tractor', brand: 'Scania', model: 'R 410 LNG', spec: 'ťahač na LNG / bio-LNG, 302 kW', f: 25, lng: true, tollF: 0.6, price: 142000 },
  { id: 'iveco-sway-490', cat: 'tractor', brand: 'Iveco', model: 'S-Way 490 AS440S49T/P', spec: '360 kW, Euro 6', f: 27.5, price: 112000 },
  { id: 'renault-t480', cat: 'tractor', brand: 'Renault Trucks', model: 'T 480 4x2', spec: '353 kW, Euro 6', f: 27.5, price: 118000 },
  { id: 'man-tgx-640', cat: 'tractor', brand: 'MAN', model: 'TGX 33.640 6x4 BLS', spec: '471 kW, ťažká doprava', f: 36, price: 185000, heavy: true },
  { id: 'volvo-fh16', cat: 'tractor', brand: 'Volvo', model: 'FH16 750 6x4', spec: '552 kW, ťažká doprava', f: 38, price: 212000, heavy: true },
  // Sklápače 8x4
  { id: 'tatra-phoenix', cat: 'tipper', brand: 'Tatra', model: 'Phoenix 8x8 S3', spec: '390 kW, trojstranný sklápač', pay: 21, f: 40, price: 205000 },
  { id: 'man-tgs-41', cat: 'tipper', brand: 'MAN', model: 'TGS 41.480 8x4 BB', spec: '353 kW, sklápač', pay: 19.5, f: 37, price: 168000 },
  { id: 'volvo-fmx-460', cat: 'tipper', brand: 'Volvo', model: 'FMX 460 8x4', spec: '338 kW, sklápač', pay: 19.5, f: 37, price: 175000 },
  { id: 'scania-g410', cat: 'tipper', brand: 'Scania', model: 'G 410 B8x4HZ', spec: '302 kW, sklápač', pay: 20, f: 36, price: 172000 },
  { id: 'mb-arocs-4145', cat: 'tipper', brand: 'Mercedes-Benz', model: 'Arocs 4145 K 8x4', spec: '330 kW, sklápač', pay: 19.5, f: 37, price: 170000 },
  // Špecializované vozidlá výrobnej logistiky – herné modelové prestavby.
  { id:'man-tgs-mixer',cat:'tipper',brand:'MAN',model:'TGS 8×4 – autodomiešavač 9 m³',spec:'Betónová zmes, 9 m³',pay:20,eq:['mixer'],f:38,price:205000 },
  { id:'mb-arocs-mixer',cat:'tipper',brand:'Mercedes-Benz',model:'Arocs 8×4 – autodomiešavač 8 m³',spec:'Betónová zmes, 8 m³',pay:18,eq:['mixer'],f:37,price:198000 },
  { id:'tatra-water-tank',cat:'tipper',brand:'Tatra',model:'Phoenix 8×8 – cisterna na vodu',spec:'Technologická voda 16 m³',pay:16,eq:['water'],f:38,price:179000 },
  // Návesy
  { id:'feldbinder-cement',cat:'trailer',brand:'Feldbinder',model:'Silo náves – cement',spec:'Pneumatická vykládka, 27 t',pay:27,eq:['cement'],price:82000 },
  { id:'eis-jetfuel',cat:'trailer',brand:'Schwarzmüller',model:'Jet A-1 ADR',spec:'Cisterna na letecké palivo · 30 000 l',pay:24,eq:['jetfuel'],price:89000 },
  { id:'kassbohrer-bitumen',cat:'trailer',brand:'Kässbohrer',model:'Izolovaná cisterna na bitúmen',spec:'Izolácia a vyhrievanie, 25 t',pay:25,eq:['bitumen'],price:96000 },
  { id:'schwarzmuller-water',cat:'trailer',brand:'Schwarzmüller',model:'Cisterna na technologickú vodu',spec:'28 m³',pay:26,eq:['water'],price:69000 },
  { id: 'krone-profiliner', cat: 'trailer', brand: 'Krone', model: 'Profi Liner SD', spec: 'plachtový, 13,6 m, 33 paliet', pay: 24, eq: ['dry', 'curtain'], price: 34000 },
  { id: 'koegel-mega', cat: 'trailer', brand: 'Kögel', model: 'Mega Rail', spec: 'plachtový mega, 100 m³', pay: 24, eq: ['dry', 'curtain'], price: 36500 },
  { id: 'schmitz-sko', cat: 'trailer', brand: 'Schmitz Cargobull', model: 'S.KO COOL Smart', spec: 'chladiarenský, −25 °C', pay: 22, eq: ['reefer', 'dry'], price: 68000 },
  { id: 'schwarzmueller-kipper', cat: 'trailer', brand: 'Schwarzmüller', model: 'K-Serie 3-nápravový', spec: 'sklápací, 27 m³', pay: 26, eq: ['tipper'], price: 52000 },
  { id: 'faymonville-multimax', cat: 'trailer', brand: 'Faymonville', model: 'MultiMAX 3-nápravový', spec: 'podvalník, nízka plošina', pay: 38, eq: ['lowbed'], price: 85000 },
  { id: 'goldhofer-stz', cat: 'trailer', brand: 'Goldhofer', model: 'STZ-L4 4-nápravový', spec: 'podvalník pre ťažké stroje', pay: 55, eq: ['lowbed'], price: 122000, needHeavy: true },
  { id:'nooteboom-euro48',cat:'trailer',brand:'Nooteboom',model:'EURO-48',spec:'nízkoložný náves 3 nápravy',pay:38,eq:['lowbed'],price:102000 },
  { id:'faymonville-vario',cat:'trailer',brand:'Faymonville',model:'VarioMAX',spec:'ťažkotonážny podvalník',pay:65,eq:['lowbed'],price:174000,needHeavy:true },
  // Rozšírený katalóg – herné technické parametre, bez zmeny starých modelov.
  {id:'scania-s500',cat:'tractor',brand:'Scania',model:'S 500 4×2',spec:'Diaľkový ťahač',f:27.2,price:148000},
  {id:'scania-r660',cat:'tractor',brand:'Scania',model:'R 660 V8 6×4',spec:'Ťažká doprava',f:36,price:196000,heavy:true},
  {id:'volvo-fh540',cat:'tractor',brand:'Volvo',model:'FH 540 4×2',spec:'Diaľkový ťahač',f:28,price:147000},
  {id:'man-tgx-480',cat:'tractor',brand:'MAN',model:'TGX 18.480 4×2',spec:'Diaľkový ťahač',f:27,price:119000},
  {id:'iveco-xway-tipper',cat:'tipper',brand:'Iveco',model:'X-Way 8×4',spec:'Stavebný sklápač',pay:19.2,f:36,price:169000},
  {id:'daf-xf480',cat:'tractor',brand:'DAF',model:'XF 480 FT',spec:'Diaľkový ťahač',f:27,price:115000},
  {id:'daf-xdc-tipper',cat:'tipper',brand:'DAF',model:'XDC 8×4',spec:'Stavebný sklápač',pay:19.5,f:36,price:172000},
  {id:'daf-xb',cat:'c12',brand:'DAF',model:'XB 230',spec:'Distribučné vozidlo',pay:6,f:20.8,price:94000,bodies:{plachta:0,skrina:3000,chladiak:18000}},
  {id:'tatra-terra',cat:'tipper',brand:'Tatra',model:'Terra 8×8',spec:'Terénny sklápač',pay:20,f:42,price:185000},
  {id:'tatra-force',cat:'tipper',brand:'Tatra',model:'Force 8×8',spec:'Ťažký terénny sklápač',pay:22,f:44,price:232000},
  {id:'bodex-kipper',cat:'trailer',brand:'Bodex',model:'Sklápací náves 3 nápravy',spec:'Oceľová korba',pay:26,eq:['tipper'],price:44500},
  {id:'wielton-nw',cat:'trailer',brand:'Wielton',model:'NW – sklápací náves',spec:'Sypké materiály',pay:26,eq:['tipper'],price:46800},
  {id:'schmitz-scs',cat:'trailer',brand:'Schmitz Cargobull',model:'S.CS',spec:'Plachtový náves',pay:24,eq:['dry','curtain'],price:35000},
  {id:'krone-coolliner',cat:'trailer',brand:'Krone',model:'Cool Liner',spec:'Chladiarenský náves',pay:22,eq:['reefer','dry'],price:64500},
  {id:'kassbohrer-lowbed',cat:'trailer',brand:'Kässbohrer',model:'Nízkoložný náves',spec:'Preprava strojov',pay:39,eq:['lowbed'],price:88500},
  {id:'eis-light-flat',cat:'trailer',brand:'EIS',model:'Compact 35 – prepravník strojov',spec:'Ojový príves, modelová nosnosť 2,7 t',pay:2.7,eq:['lowbed'],drawbar:true,light:true,price:7600},
  {id:'wielton-drawbar-tipper',cat:'trailer',brand:'Wielton',model:'Príves – sklápací tandem',spec:'Ojový tandemový príves, 12 t',pay:12,eq:['tipper'],drawbar:true,price:32500},
  {id:'bodex-drawbar-tipper',cat:'trailer',brand:'Bodex',model:'Sklápací príves 3 nápravy',spec:'Ojový príves s otočným predným podvozkom, 15 t',pay:15,eq:['tipper'],drawbar:true,axles:3,price:41000},
  {id:'krone-drawbar-curtain',cat:'trailer',brand:'Krone',model:'Príves – plachtový tandem',spec:'Ojový príves, 8 t',pay:8,eq:['dry','curtain'],drawbar:true,price:26000},
  {id:'schmitz-drawbar-reefer',cat:'trailer',brand:'Schmitz Cargobull',model:'Príves – chladiarenský',spec:'Ojový príves, 7 t',pay:7,eq:['dry','reefer'],drawbar:true,price:47500},
  {id:'goldhofer-drawbar-flat',cat:'trailer',brand:'Goldhofer',model:'Príves – plošinový',spec:'Ojový príves pre materiál na paletách, 9 t',pay:9,eq:['dry','curtain'],drawbar:true,price:29500},
  {id:'faymonville-maxtrailer',cat:'trailer',brand:'Faymonville',model:'MAX Trailer – rozťahovací podvalník',spec:'Model ťažkej dopravy, 48 t',pay:48,eq:['lowbed'],needHeavy:true,price:135000},
  // Stroje: w = hmotnosť (t), fh = spotreba l/mth, rate = obvyklá hodinová sadzba so strojníkom, drive = vlastný pojazd km/h
  { id: 'cat-320', cat: 'machine', brand: 'CAT', model: '320 GC', spec: 'pásové rýpadlo 22 t', w: 22, fh: 14, rate: 62, cls: 'excavator', price: 215000 },
  { id: 'komatsu-pc210', cat: 'machine', brand: 'Komatsu', model: 'PC210LC-11', spec: 'pásové rýpadlo 23 t', w: 23, fh: 13, rate: 62, cls: 'excavator', price: 205000 },
  { id: 'volvo-ec220', cat: 'machine', brand: 'Volvo', model: 'EC220E', spec: 'pásové rýpadlo 23 t', w: 23, fh: 15, rate: 62, cls: 'excavator', price: 210000 },
  { id: 'cat-330', cat: 'machine', brand: 'CAT', model: '330 Next Gen', spec: 'pásové rýpadlo 30 t', w: 30, fh: 20, rate: 78, cls: 'excavator', price: 312000 },
  { id: 'volvo-ew160', cat: 'machine', brand: 'Volvo', model: 'EW160E', spec: 'kolesové rýpadlo 17 t', w: 17, fh: 10, rate: 58, cls: 'wheeled', drive: 30, price: 185000 },
  { id: 'jcb-3cx', cat: 'machine', brand: 'JCB', model: '3CX Sitemaster', spec: 'rýpadlo-nakladač 8 t', w: 8.3, fh: 6, rate: 45, cls: 'backhoe', drive: 35, price: 98000 },
  {id:'eis-mini18',cat:'machine',brand:'EIS',model:'Compact EX18',spec:'Minirýpadlo 1,8 t',w:1.8,fh:2,rate:28,cls:'mini',price:25500,output:12},
  {id:'eis-miniroller',cat:'machine',brand:'EIS',model:'Compact R25',spec:'Tandemový valec 2,4 t',w:2.4,fh:2.6,rate:30,cls:'roller',price:26500},
  {id:'eis-dumper',cat:'machine',brand:'EIS',model:'Compact D20',spec:'Kĺbový staveniskový dumper 2,1 t',w:2.1,fh:2.8,rate:32,cls:'dumper',price:27500},
  { id: 'kubota-kx057', cat: 'machine', brand: 'Kubota', model: 'KX057-6', spec: 'minirýpadlo 5,5 t', w: 5.5, fh: 4, rate: 40, cls: 'mini', price: 62000 },
  { id: 'volvo-l120h', cat: 'machine', brand: 'Volvo', model: 'L120H', spec: 'kolesový nakladač 20 t', w: 20, fh: 12, rate: 68, cls: 'loader', drive: 35, price: 228000 },
  { id: 'cat-950gc', cat: 'machine', brand: 'CAT', model: '950 GC', spec: 'kolesový nakladač 18 t', w: 18.5, fh: 11, rate: 66, cls: 'loader', drive: 38, price: 214000 },
  { id: 'komatsu-d61', cat: 'machine', brand: 'Komatsu', model: 'D61PXi-24', spec: 'buldozér 19 t', w: 19, fh: 16, rate: 84, cls: 'dozer', price: 296000 },
  { id: 'cat-d6', cat: 'machine', brand: 'CAT', model: 'D6 XE', spec: 'buldozér 23 t', w: 23, fh: 18, rate: 92, cls: 'dozer', price: 365000 },
  { id: 'hamm-h13i', cat: 'machine', brand: 'Hamm', model: 'H 13i', spec: 'zhutňovací valec 13 t', w: 13, fh: 7, rate: 52, cls: 'roller', price: 142000 },
  { id: 'bomag-bw213', cat: 'machine', brand: 'Bomag', model: 'BW 213 D-5', spec: 'zhutňovací valec 13 t', w: 13.2, fh: 7, rate: 52, cls: 'roller', price: 138000 },
  { id: 'liebherr-ltm1050', cat: 'machine', brand: 'Liebherr', model: 'LTM 1050-3.1', spec: 'mobilný žeriav 50 t, 3 nápravy', w: 36, fh: 14, rate: 125, cls: 'crane', drive: 70, price: 690000 },
  { id: 'tadano-ac3055', cat: 'machine', brand: 'Tadano', model: 'AC 3.055-1', spec: 'mobilný žeriav 55 t, 3 nápravy', w: 36, fh: 15, rate: 130, cls: 'crane', drive: 70, price: 745000 },
  { id: 'kubota-u27', cat:'machine', brand:'Kubota', model:'U27-4', spec:'Minirýpadlo 2,7 t', w:2.7, fh:3, rate:35, cls:'mini', price:39000 },
  { id: 'jcb-220x', cat:'machine', brand:'JCB', model:'220X', spec:'Pásové rýpadlo 22 t', w:22, fh:14, rate:62, cls:'excavator', price:208000 },
  { id: 'liebherr-a914', cat:'machine', brand:'Liebherr', model:'A 914 Compact', spec:'Kolesové rýpadlo 15 t', w:15, fh:9, rate:55, cls:'wheeled', drive:30, price:175000 },
  { id: 'cat-938', cat:'machine', brand:'CAT', model:'938', spec:'Kolesový nakladač 16 t', w:16, fh:10, rate:60, cls:'loader', drive:35, price:185000 },
  { id: 'hamm-hd90', cat:'machine', brand:'Hamm', model:'HD 90', spec:'Tandemový valec 9 t', w:9, fh:6, rate:48, cls:'roller', price:106000 },
  { id: 'liebherr-ltm1090', cat: 'machine', brand: 'Liebherr', model: 'LTM 1090-4.2', spec: 'mobilný žeriav 90 t, 4 nápravy', w: 48, fh: 18, rate: 175, cls: 'crane', drive: 70, price: 1150000 },
  {"id":"kubota-kx080","cat":"machine","brand":"Kubota","model":"KX080-4","spec":"Minirýpadlo 8 t","w":8.2,"fh":6,"rate":49,"cls":"mini","price":89000,"output":23},
  {"id":"cat-336","cat":"machine","brand":"CAT","model":"336","spec":"Pásové rýpadlo 36 t","w":36,"fh":24,"rate":94,"cls":"excavator","price":385000,"output":76},
  {"id":"liebherr-r924","cat":"machine","brand":"Liebherr","model":"R 924","spec":"Pásové rýpadlo 24 t","w":24,"fh":15,"rate":68,"cls":"excavator","price":242000,"output":52},
  {"id":"komatsu-pw160","cat":"machine","brand":"Komatsu","model":"PW160-11","spec":"Kolesové rýpadlo 17 t","w":17,"fh":11,"rate":60,"cls":"wheeled","price":192000,"drive":30,"output":39},
  {"id":"case-695","cat":"machine","brand":"Case","model":"695 SV","spec":"Rýpadlo-nakladač 9 t","w":9,"fh":7,"rate":48,"cls":"backhoe","price":115000,"drive":35,"output":29},
  {"id":"jcb-540","cat":"machine","brand":"JCB","model":"540-140","spec":"Teleskopický manipulátor 14 m","w":11,"fh":7,"rate":58,"cls":"telehandler","price":119000,"drive":30},
  {"id":"manitou-mt1840","cat":"machine","brand":"Manitou","model":"MT 1840","spec":"Teleskopický manipulátor 18 m","w":12,"fh":8,"rate":66,"cls":"telehandler","price":147000,"drive":30},
  {"id":"cat-140","cat":"machine","brand":"CAT","model":"140","spec":"Grejder 19 t","w":19,"fh":15,"rate":91,"cls":"grader","price":299000,"drive":30},
  {"id":"komatsu-gd655","cat":"machine","brand":"Komatsu","model":"GD655-7","spec":"Grejder 18 t","w":18,"fh":14,"rate":85,"cls":"grader","price":272000,"drive":30},
  {"id":"vogele-1800","cat":"machine","brand":"Vögele","model":"SUPER 1800-3i","spec":"Pásový finišer 20 t","w":20,"fh":18,"rate":151,"cls":"paver","price":399000},
  {"id":"bomag-bf600","cat":"machine","brand":"Bomag","model":"BF 600 C","spec":"Pásový finišer 19 t","w":19,"fh":16,"rate":142,"cls":"paver","price":365000},
  {"id":"wirtgen-w120","cat":"machine","brand":"Wirtgen","model":"W 120 Fi","spec":"Cestná fréza 20 t","w":20,"fh":22,"rate":157,"cls":"milling","price":448000},
  {"id":"wirtgen-w200","cat":"machine","brand":"Wirtgen","model":"W 200 Fi","spec":"Cestná fréza 30 t","w":30,"fh":34,"rate":205,"cls":"milling","price":645000},
  {"id":"kleemann-mc110","cat":"machine","brand":"Kleemann","model":"MC 110 EVO2","spec":"Mobilný čeľusťový drvič 42 t","w":42,"fh":30,"rate":190,"cls":"crusher","price":640000},
  {"id":"sandvik-qa451","cat":"machine","brand":"Sandvik","model":"QA451","spec":"Mobilný triedič 34 t","w":34,"fh":19,"rate":135,"cls":"screen","price":365000},
  {"id":"liebherr-htm","cat":"machine","brand":"Liebherr","model":"HTM 905","spec":"Autodomiešavač 9 m³","w":32,"fh":15,"rate":91,"cls":"mixer","price":170000,"drive":45},
  {"id":"putzmeister-m36","cat":"machine","brand":"Putzmeister","model":"M36-4","spec":"Autočerpadlo betónu 36 m","w":32,"fh":20,"rate":155,"cls":"pump","price":340000,"drive":45},
  {"id":"bucher-citycat","cat":"machine","brand":"Bucher","model":"CityCat 5006","spec":"Komunálny zametač","w":12,"fh":9,"rate":65,"cls":"sweeper","price":185000,"drive":40},
  {"id":"tatra-water","cat":"machine","brand":"Tatra","model":"Phoenix cisterna 8×8","spec":"Vodná cisterna 14 m³","w":32,"fh":13,"rate":72,"cls":"water","price":205000,"drive":45}
];
const MI = {}; MODELS.forEach(m => { MI[m.id] = m; });

/* Predajcovia (fiktívne predajne, reálne značky) */
const DEALERS = [
  // Samostatné modelové značkové showroomy, zachované pôvodné ID predajcov.
  {id:'brand-scania',n:'Scania Trucks',city:'PO',cats:['tractor','tipper'],brands:['Scania'],leadHours:12,priceFactor:1.00,showroom:true,txt:'R, S a G · diaľková a stavebná doprava'},
  {id:'brand-volvo',n:'Volvo Trucks',city:'ZA',cats:['tractor','tipper','c12'],brands:['Volvo'],leadHours:16,priceFactor:1.00,showroom:true,txt:'FH, FH16, FMX a FL · vrátane elektrických'},
  {id:'brand-man',n:'MAN Truck & Bus',city:'BB',cats:['tractor','tipper','c75','c12'],brands:['MAN'],leadHours:15,priceFactor:1.00,showroom:true,txt:'TGX, TGS a TGL'},
  {id:'brand-iveco',n:'IVECO',city:'TT',cats:['van','tractor','tipper','c75','c12'],brands:['Iveco'],leadHours:18,priceFactor:1.00,showroom:true,txt:'Daily, Eurocargo, S-Way a X-Way'},
  {id:'brand-daf',n:'DAF Trucks',city:'SC',cats:['tractor','tipper','c12'],brands:['DAF'],leadHours:12,priceFactor:1.00,showroom:true,txt:'XF, XG, XDC a XB'},
  {id:'brand-tatra',n:'TATRA Trucks',city:'KE',cats:['tipper'],brands:['Tatra'],leadHours:24,priceFactor:1.00,showroom:true,txt:'Phoenix, Terra a Force · terénne vozidlá'},
  {id:'brand-mercedes',n:'Mercedes-Benz Trucks & Vans',city:'BA',cats:['van','tractor','tipper','c75','c12'],brands:['Mercedes-Benz'],leadHours:12,showroom:true,txt:'Actros, Arocs, Atego a Sprinter'},
  {id:'brand-renault',n:'Renault Trucks',city:'TN',cats:['tractor'],brands:['Renault Trucks'],leadHours:20,showroom:true,txt:'Diaľková nákladná doprava'},
  {id:'brand-bodex',n:'BODEX a Wielton',city:'KE',cats:['trailer'],brands:['Bodex','Wielton'],leadHours:20,showroom:true,txt:'Sklápacie návesy pre stavebnú dopravu'},

  { id:'d-service-po', n:'Šariš Servisná technika', city:'PO', cats:['van','c75','c12'], special:true, leadHours:12, txt:'Mobilné dielne, pojazdný pneuservis a odťahové vozidlá' },
  { id: 'd-osobne', n: 'AutoPark Bratislava', city: 'BA', cats: ['car'], txt: 'Služobné a osobné vozidlá, pick-upy' },
  { id: 'd-dodavky', n: 'Dodávky centrum Trnava', city: 'TT', cats: ['van'], txt: 'Úžitkové dodávky vrátane elektrických' },
  { id: 'd-truck-za', n: 'Truck Centrum Žilina', city: 'ZA', cats: ['c75', 'c12', 'tractor'], txt: 'Nákladné vozidlá a ťahače, servis a financovanie' },
  { id: 'd-truck-ke', n: 'Nákladné vozidlá Východ', city: 'KE', cats: ['tractor', 'tipper'], txt: 'Ťahače, sklápače 8x4, ťažká doprava' },
  { id: 'd-navesy', n: 'Návesy a prívesy Nitra', city: 'NR', cats: ['trailer'], txt: 'Plachtové, chladiarenské, sklápacie a podvalníky' },
  { id: 'd-stroje', n: 'Stavebné stroje Zvolen', city: 'ZV', cats: ['machine'], txt: 'Rýpadlá, nakladače, buldozéry, valce a mobilné žeriavy' },
  { id:'d-truck-sc', n:'Diaľničné úžitkové centrum Senec',city:'SC',cats:['tractor','c12','c75'],brands:['Volvo','DAF','Mercedes-Benz'],priceFactor:1.025,leadHours:8,txt:'Diaľkové súpravy, elektrické ťahače a distribučné vozidlá' },
  { id:'d-truck-tn', n:'Považský TruckPoint',city:'TN',cats:['tractor','c75','c12','tipper'],brands:['MAN','Iveco','Renault Trucks'],priceFactor:.98,leadHours:24,txt:'Ťahače, komunálne a stavebné nákladné vozidlá' },
  { id:'d-truck-po', n:'Šariš Truck & Construction',city:'PO',cats:['tractor','tipper'],brands:['Scania','Tatra','MAN','Mercedes-Benz'],priceFactor:1.01,leadHours:12,txt:'Ťažká stavebná doprava, sklápače a ťahače' },
  { id:'d-truck-bb', n:'Hron Fleet Centrum',city:'BB',cats:['tractor','tipper','c12'],brands:['Volvo','Iveco','MAN'],priceFactor:.99,leadHours:20,txt:'Regionálna doprava, lesné a stavebné prevádzky' },
  { id:'d-van-mi', n:'Zemplín VanPark',city:'MI',cats:['van','car'],brands:['Volkswagen','Renault','Ford','Dacia','Škoda'],priceFactor:.985,leadHours:24,txt:'Úžitkové dodávky a služobné vozidlá' },
  { id:'d-van-pp', n:'Tatry Auto & Van',city:'PP',cats:['van','car'],brands:['Mercedes-Benz','Volkswagen','Toyota','Peugeot'],priceFactor:1.015,leadHours:10,txt:'Dodávky, elektrické vozidlá a pick-upy' },
  { id:'d-trailer-tt',n:'Trailer Hub Trnava',city:'TT',cats:['trailer'],brands:['Krone','Kögel','Schmitz Cargobull'],priceFactor:.975,leadHours:24,txt:'Plachtové a chladiarenské návesy' },
  { id:'d-trailer-ke',n:'SteelRoad Návesy Košice',city:'KE',cats:['trailer'],brands:['Schwarzmüller','Faymonville','Goldhofer'],priceFactor:1.02,leadHours:12,txt:'Sklápacie návesy a podvalníky pre nadrozmernú techniku' },
  { id:'d-mach-nr',n:'AgroStav Technik Nitra',city:'NR',cats:['machine'],classes:['mini','backhoe','wheeled','loader','telehandler'],priceFactor:.985,leadHours:22,txt:'Mini- a kolesové rýpadlá, rýpadlo-nakladače a nakladače' },
  { id:'d-mach-ke',n:'Východ Mechanizácia Košice',city:'KE',cats:['machine'],classes:['excavator','dozer','loader','crusher','screen'],priceFactor:1.01,leadHours:12,txt:'Pásové rýpadlá, buldozéry a veľké nakladače' },
  { id:'d-mach-pp',n:'Tatry Kompakt Technik',city:'PP',cats:['machine'],classes:['mini','backhoe','roller','wheeled','dumper'],priceFactor:1.015,leadHours:10,txt:'Kompaktné stavebné stroje a zhutňovacia technika' },
  { id:'d-mach-za',n:'Sever Heavy Lift Žilina',city:'ZA',cats:['machine'],classes:['crane','excavator','loader'],priceFactor:1.025,leadHours:36,txt:'Mobilné žeriavy, ťažké rýpadlá a nakladače' },
  { id:'d-mach-lc',n:'Novohrad Zemné Stroje',city:'LC',cats:['machine'],classes:['excavator','roller','dozer','grader','paver','milling'],priceFactor:.97,leadHours:36,txt:'Zemné práce a zhutňovanie, úsporná obstarávacia cena' },
  { id:'d-mach-he',n:'Horný Zemplín StavTech',city:'HE',cats:['machine'],classes:['mini','backhoe','loader','excavator','mixer','pump','sweeper','water'],priceFactor:.99,leadHours:18,txt:'Rýpadlá a nakladače pre regionálne stavby' }
];

/* Druhy nákladu: eq = potrebná výbava, w = rozsah hmotnosti (t), maxKm = max. vzdialenosť, rate = €/km na triedu */
const CARGO = [
  { id: 'docs', n: 'Dokumenty a vzorky', eq: 'express', w: [0.02, 0.2], maxKm: 500 },
  { id: 'parts-exp', n: 'Náhradné diely – expres', eq: 'express', w: [0.1, 0.9], maxKm: 450 },
  { id: 'parcels', n: 'Balíky e-shopu', eq: 'dry', w: [0.3, 1.2], maxKm: 300 },
  { id: 'pallets', n: 'Paletový tovar', eq: 'dry', w: [0.8, 24] },
  { id: 'auto', n: 'Autodiely (JIT)', eq: 'dry', w: [2, 22], hubs: ['ZA', 'TT', 'NR', 'BA'] },
  { id: 'drinks', n: 'Nápoje', eq: 'dry', w: [4, 24] },
  { id: 'build-mat', n: 'Stavebný materiál na paletách', eq: 'curtain', w: [3, 24] },
  { id: 'steel', n: 'Oceľové zvitky', eq: 'curtain', w: [18, 24], hubs: ['KE'] },
  { id: 'dairy', n: 'Mliečne výrobky', eq: 'reefer', w: [1, 20] },
  { id: 'meat', n: 'Mäso a údeniny', eq: 'reefer', w: [0.8, 18] },
  { id: 'veg', n: 'Ovocie a zelenina', eq: 'reefer', w: [2, 22] },
  { id: 'gravel', n: 'Štrk 0/32', eq: 'tipper', w: [10, 26], maxKm: 90 },
  { id: 'sand', n: 'Piesok', eq: 'tipper', w: [10, 26], maxKm: 90 },
  { id: 'soil', n: 'Výkopová zemina', eq: 'tipper', w: [12, 26], maxKm: 60 },
  { id: 'chips', n: 'Drevná štiepka', eq: 'tipper', w: [8, 22], maxKm: 150 },
  { id: 'salt', n: 'Posypová soľ', eq: 'tipper', w: [10, 24], maxKm: 160, winter: true, hubs: ['ZA', 'BB', 'PO', 'KE'] },
  { id: 'grit', n: 'Posypová drvina 4/8', eq: 'tipper', w: [12, 26], maxKm: 90, winter: true },
  { id: 'machine', n: 'Prevoz stavebného stroja', eq: 'lowbed', w: [6, 48] },
  { id: 'adr-fuel', n: 'Pohonné látky v IBC kontajneroch (ADR)', eq: 'dry', w: [3, 20], adr: true, hubs: ['BA', 'KE', 'NR'] },
  { id: 'adr-chem', n: 'Priemyselné chemikálie (ADR)', eq: 'curtain', w: [5, 22], adr: true, hubs: ['BA', 'NZ', 'ZV', 'HE'] },
  { id: 'adr-paint', n: 'Farby, laky a riedidlá (ADR)', eq: 'dry', w: [1, 12], adr: true },
  { id: 'adr-gas', n: 'Technické plyny v tlakových fľašiach (ADR)', eq: 'dry', w: [1, 8], adr: true }
];
/* Cargo Pack: odvetvie je nezávislé od výbavy vozidla. Zachované pôvodné ID. */
const CARGO_GROUPS = {express:'Expres a kuriér',retail:'Obchod a distribúcia',auto:'Automotive',industry:'Priemysel a výroba',building:'Stavebniny',bulk:'Kamenivo a zemné práce',agro:'Poľnohospodárstvo',food:'Potraviny a nápoje',chilled:'Chladené potraviny',frozen:'Mrazený tovar',wood:'Drevo a papier',adr:'ADR',recycle:'Odpady a recyklácia',machines:'Prevoz techniky'};
const ORIGINAL_GROUPS={docs:'express','parts-exp':'express',parcels:'retail',pallets:'retail',auto:'auto',drinks:'food','build-mat':'building',steel:'industry',dairy:'chilled',meat:'chilled',veg:'chilled',gravel:'bulk',sand:'bulk',soil:'bulk',chips:'wood',salt:'bulk',grit:'bulk',machine:'machines','adr-fuel':'adr','adr-chem':'adr','adr-paint':'adr','adr-gas':'adr'};
for(const c of CARGO){c.group=ORIGINAL_GROUPS[c.id];if(c.id==='machine')c.intlMax=1000;}
/* id, tovar, druh nadstavby, tonáž, voliteľné obmedzenia. Iba výbava, ktorá existuje v hre. */
const PACK_CARGO = {
  express:[
    ['urgent-doc','Urgentná kuriérska zásielka','express',.01,.18,{maxKm:600,rate:1.13}],
    ['medical-samples','Laboratórne vzorky – balené','express',.01,.15,{maxKm:350}],
    ['service-tools','Servisné náradie a súčiastky','express',.04,.45,{maxKm:600}],
    ['electronics-exp','Elektronické komponenty – expres','express',.05,.65,{maxKm:650}],
    ['jig-exp','Výrobné prípravky – urgentne','express',.1,.9,{maxKm:500}],
    ['spare-pump','Náhradné čerpadlá a motory','express',.08,.85,{maxKm:550}],
    ['print-exp','Tlačoviny a reklamné vzorky','express',.02,.35,{maxKm:500}]
  ],
  retail:[
    ['clothing','Textil a oblečenie','dry',.4,12],
    ['shoes','Obuv v kartónoch','dry',.3,10],
    ['appliances','Domáce spotrebiče','dry',1,12],
    ['consumer-electronics','Spotrebná elektronika','dry',.3,10],
    ['furniture','Nábytok a matrace','curtain',2,14],
    ['cosmetics','Kozmetika a drogéria','dry',.6,18],
    ['hygiene','Hygienické potreby','dry',.8,14],
    ['sports-goods','Športový tovar','dry',.3,8],
    ['garden-goods','Záhradný sortiment','curtain',2,18],
    ['parcel-hub','Zásielky medzi distribučnými centrami','dry',2,18,{hubs:['BA','TT','ZA','KE','PO']}],
    ['shop-refill','Zásobovanie predajní – zmiešané palety','dry',.5,10,{maxKm:250}]
  ],
  auto:[
    ['tyres','Pneumatiky pre osobné a nákladné vozidlá','curtain',2,16,{hubs:['PU','ZA','TT','NR']}],
    ['rims','Disky kolies na paletách','dry',1,22],
    ['engine-blocks','Motory a bloky motorov','curtain',4,24],
    ['transmissions','Prevodovky a pohonné ústrojenstvá','curtain',3,24],
    ['brakes-auto','Brzdové komponenty','dry',1,22],
    ['seats','Sedadlá a interiérové diely','curtain',1,12,{hubs:['ZA','TT','NR','BA']}],
    ['bodyparts','Karosárske výlisky','curtain',2,18],
    ['wiring','Káblové zväzky','dry',.5,10]
  ],
  industry:[
    ['alu-profiles','Hliníkové profily','curtain',3,24],
    ['steel-profiles','Oceľové profily a plechy','curtain',8,24,{hubs:['KE','ZV']}],
    ['metal-castings','Odliatky a kovové súčiastky','curtain',4,24],
    ['industrial-pumps','Priemyselné čerpadlá','curtain',2,22],
    ['bearings','Ložiská a strojné diely','dry',.5,18],
    ['cables','Káblové bubny','curtain',4,24],
    ['plastic-granulate','Plastový granulát v big-bagoch','curtain',4,24],
    ['plastic-parts','Plastové výlisky','dry',.5,16],
    ['machine-parts','Diely výrobných liniek','curtain',2,24],
    ['industrial-pack','Obalový materiál pre priemysel','dry',.5,12],
    ['rubber-parts','Gumárenské produkty','dry',1,20]
  ],
  building:[
    ['bricks','Tehly a tvárnice','curtain',6,24],
    ['cement-bags','Vrecovaný cement','curtain',5,24],
    ['lime-bags','Vápno a omietkové zmesi vo vreciach','curtain',3,24],
    ['insulation','Izolačné dosky','curtain',1,12],
    ['roof-tiles','Strešné krytiny','curtain',6,24],
    ['tiles','Dlažby a obklady na paletách','curtain',4,24],
    ['concrete-blocks','Betónové výrobky na paletách','curtain',6,24],
    ['pipes-pal','Potrubia a tvarovky','curtain',2,18],
    ['windows-packed','Okná a dvere v prepravných stojanoch','curtain',2,16],
    ['scaffolding','Lešenie a debniace systémy','curtain',4,24]
  ],
  bulk:[
    ['stone63','Drvené kamenivo 0/63','tipper',10,26,{maxKm:100,grade:'stone63',facility:'quarry'}],
    ['stone32-pack','Drvené kamenivo 0/32','tipper',10,26,{maxKm:100,grade:'stone32',facility:'quarry'}],
    ['crushed-stone','Triedené prírodné kamenivo','tipper',10,26,{maxKm:110,grade:'gravel',facility:'gravel'}],
    ['recycled-aggregate','Stavebný recyklát','tipper',10,26,{maxKm:100,grade:'recycled',facility:'recycle'}],
    ['topsoil','Ornica a záhradná zemina','tipper',6,24,{maxKm:70}],
    ['clay','Ílovitá zemina','tipper',8,25,{maxKm:80}],
    ['road-base','Materiál pod cestné teleso','tipper',12,26,{maxKm:100,grade:'stone63',facility:'quarry'}],
    ['limestone','Vápencová drvina','tipper',10,26,{maxKm:140}],
    ['sand-fine','Triedený piesok 0/4','tipper',10,26,{maxKm:100,grade:'sand',facility:'gravel'}],
    ['gravel-border','Kamenivo – cezhraničný odber','tipper',12,26,{maxKm:140,intlMax:230}],
    ['road-salt-annual','Technická posypová soľ','tipper',10,24,{maxKm:160,intlMax:420,winter:true}]
  ],
  agro:[
    ['wheat','Pšenica – voľne ložená','tipper',10,26,{maxKm:240,intlMax:700}],
    ['barley','Jačmeň – voľne ložený','tipper',10,26,{maxKm:240,intlMax:700}],
    ['maize','Kukurica','tipper',10,26,{maxKm:240,intlMax:720}],
    ['rapeseed','Repka olejná','tipper',8,24,{maxKm:220,intlMax:650}],
    ['sunflower','Slnečnica','tipper',8,24,{maxKm:220,intlMax:650}],
    ['animal-feed','Krmivá vo vreciach','curtain',3,24],
    ['seeds','Osivá na paletách','dry',1,20],
    ['potatoes','Zemiaky v big-bagoch','curtain',4,24],
    ['fertilizer-nonadr','Hnojivá bez režimu ADR – balené','curtain',4,24],
    ['straw','Lisovaná slama','curtain',3,16,{maxKm:300}]
  ],
  food:[
    ['flour','Múka a obilné výrobky – balené','dry',2,24],
    ['sugar','Cukor a cukrovinky','dry',2,24],
    ['canned-food','Konzervy a trvanlivé potraviny','dry',2,24],
    ['pasta','Cestoviny a ryža','dry',1,20],
    ['coffee','Káva a čaj','dry',.4,16],
    ['beer','Pivo – paletová distribúcia','dry',4,24],
    ['mineral-water','Minerálne a pramenité vody','dry',6,24],
    ['juice','Džúsy a nealkoholické nápoje','dry',4,24]
  ],
  chilled:[
    ['cheese','Syry','reefer',.8,20],
    ['yogurt','Jogurty a dezerty','reefer',.5,18],
    ['fresh-fish','Čerstvé ryby','reefer',.5,14,{rate:1.08}],
    ['fresh-poultry','Čerstvá hydina','reefer',.8,20],
    ['fresh-fruit','Čerstvé ovocie','reefer',1,22],
    ['leafy-veg','Listová zelenina a šaláty','reefer',.5,15],
    ['fresh-ready','Chladené hotové jedlá','reefer',.5,16],
    ['flowers','Rezané kvety – temperovaný transport','reefer',.4,8]
  ],
  frozen:[
    ['frozen-meat','Mrazené mäso','reefer',2,24,{rate:1.08}],
    ['frozen-fish','Mrazené ryby','reefer',1,22,{rate:1.08}],
    ['frozen-veg','Mrazená zelenina','reefer',2,24],
    ['icecream','Zmrzlina','reefer',1,18,{rate:1.08}],
    ['frozen-bakery','Mrazené pekárenské výrobky','reefer',1,20],
    ['frozen-meals','Mrazené hotové jedlá','reefer',1,20]
  ],
  wood:[
    ['sawn-wood','Rezivo v balíkoch','curtain',4,24],
    ['wood-panels','Drevotrieskové a OSB dosky','curtain',4,24],
    ['pellets','Drevené pelety vo vreciach','curtain',3,24],
    ['briquettes','Balené drevené brikety','dry',3,24],
    ['paper-rolls','Papierové rolky','curtain',5,24,{hubs:['RK','ZV']}],
    ['cardboard','Kartónové obaly','dry',1,14],
    ['pulp','Buničina v balíkoch','curtain',4,24],
    ['pallet-empty','Prázdne euro palety','curtain',1,12]
  ],
  adr:[
    ['adr-cleaners','Priemyselné čistiace prípravky (ADR)','dry',1,18,{adr:true}],
    ['adr-coatings','Povrchové úpravy v obaloch (ADR)','curtain',2,22,{adr:true}],
    ['adr-batteries','Balené akumulátory (ADR)','dry',1,18,{adr:true}],
    ['adr-solvents','Balené rozpúšťadlá (ADR)','dry',2,20,{adr:true}]
  ],
  recycle:[
    ['rubble','Triedená minerálna stavebná suť','tipper',8,26,{maxKm:90}],
    ['clean-demolition','Čistý betón z demolácie','tipper',10,26,{maxKm:80}],
    ['scrap-steel','Kovový šrot v prepravných boxoch','curtain',6,24],
    ['wastepaper','Zlisovaný zberový papier','curtain',3,22],
    ['recycling-plastic','Lisované plasty na recykláciu','curtain',2,18],
    ['recycled-glass','Triedené sklo – voľne ložené','tipper',8,24,{maxKm:150,intlMax:400}]
  ],
  machines:[
    ['mini-exc','Prevoz minirýpadla','lowbed',3,8,{intlMax:900}],
    ['backhoe','Prevoz rýpadlo-nakladača','lowbed',7,12,{intlMax:900}],
    ['exc20','Prevoz pásového rýpadla 20–25 t','lowbed',20,25,{intlMax:1100}],
    ['exc30','Prevoz pásového rýpadla 30–38 t','lowbed',30,38,{intlMax:1200}],
    ['wheel-loader','Prevoz kolesového nakladača','lowbed',12,25,{intlMax:1000}],
    ['road-roller','Prevoz cestného valca','lowbed',8,16,{intlMax:900}],
    ['grader','Prevoz grejdra','lowbed',12,19,{intlMax:1000}],
    ['dozer-heavy','Prevoz ťažkého dozéra','lowbed',20,42,{intlMax:1000}],
    ['tractor-agro','Prevoz poľnohospodárskeho traktora','lowbed',5,14,{intlMax:950}],
    ['forklift','Prevoz vysokozdvižného vozíka','lowbed',3,9,{intlMax:800}],
    ['platform-lift','Prevoz pracovnej plošiny','lowbed',5,15,{intlMax:950}],
    ['crusher-mobile','Prevoz mobilného drviča','lowbed',32,48,{intlMax:1100}]
  ]
};
for(const [group,rows] of Object.entries(PACK_CARGO))for(const [id,n,eq,lo,hi,opt] of rows)CARGO.push({id,n,eq,w:[lo,hi],group,...opt});
const CI = {}; CARGO.forEach(c => { CI[c.id] = c; });

/* Sadzby prepráv: základ + €/km podľa najmenšieho vhodného vozidla */
const RATES = { car: [24, 0.64], van: [39, 1.02], c75: [62, 1.38], c12: [62, 1.4], tractor: [72, 1.2], tipper: [55, 1.6], lowbed: [300, 3.55] };
/* Medzinárodná doprava: sadzby za km (celá trasa), mýto podľa štátu ako násobok slovenskej diaľničnej sadzby [diaľnice, cesty I. triedy] */
const INTL_RATES = { tipper: [80, 1.65], car: [45, 0.78], van: [58, 0.95], c75: [78, 1.25], c12: [92, 1.45], tractor: [100, 1.22], lowbed: [380, 3.4] };
const COUNTRIES = { SK: { n: 'Slovensko', f: 'Slovenska', suf: ['s.r.o.', 'a.s.'], toll: [1, 1] }, CZ: { n: 'Česko', f: 'Česka', suf: ['s.r.o.', 'a.s.'], toll: [1.2, 1.2] }, AT: { n: 'Rakúsko', f: 'Rakúska', suf: ['GmbH', 'AG'], toll: [2.0, 0.1] }, HU: { n: 'Maďarsko', f: 'Maďarska', suf: ['Kft.', 'Zrt.'], toll: [1.4, 1.0] }, PL: { n: 'Poľsko', f: 'Poľska', suf: ['Sp. z o.o.', 'S.A.'], toll: [0.85, 0.45] }, DE: { n: 'Nemecko', f: 'Nemecka', suf: ['GmbH', 'AG', 'GmbH & Co. KG'], toll: [1.65, 1.65] }, SI: { n: 'Slovinsko', f: 'Slovinska', suf: ['d.o.o.'], toll: [1.9, 0.1] }, HR: { n: 'Chorvátsko', f: 'Chorvátska', suf: ['d.o.o.'], toll: [1.3, 0] }, RO: { n: 'Rumunsko', f: 'Rumunska', suf: ['S.R.L.', 'S.A.'], toll: [0.6, 0.6] } };
// Orientačné násobky pre hernú ekonomiku, nie aktuálny sadzobník mýta.
Object.assign(COUNTRIES,{
  BE:{n:'Belgicko',f:'Belgicka',suf:['BV','SA'],toll:[1.15,.85]},
  BG:{n:'Bulharsko',f:'Bulharska',suf:['OOD','AD'],toll:[.6,.4]},
  CY:{n:'Cyprus',f:'Cypru',suf:['Ltd'],toll:[0,0]},
  DK:{n:'Dánsko',f:'Dánska',suf:['ApS','A/S'],toll:[1.1,.55]},
  EE:{n:'Estónsko',f:'Estónska',suf:['OÜ','AS'],toll:[.4,.25]},
  ES:{n:'Španielsko',f:'Španielska',suf:['S.L.','S.A.'],toll:[.65,.05]},
  FI:{n:'Fínsko',f:'Fínska',suf:['Oy','Oyj'],toll:[0,0]},
  FR:{n:'Francúzsko',f:'Francúzska',suf:['SAS','SARL'],toll:[1.55,.05]},
  GR:{n:'Grécko',f:'Grécka',suf:['AE','IKE'],toll:[1.2,.1]},
  IE:{n:'Írsko',f:'Írska',suf:['Ltd','PLC'],toll:[.55,.05]},
  IT:{n:'Taliansko',f:'Talianska',suf:['S.r.l.','S.p.A.'],toll:[1.2,.05]},
  LT:{n:'Litva',f:'Litvy',suf:['UAB','AB'],toll:[.35,.2]},
  LU:{n:'Luxembursko',f:'Luxemburska',suf:['Sàrl','SA'],toll:[.35,.15]},
  LV:{n:'Lotyšsko',f:'Lotyšska',suf:['SIA','AS'],toll:[.35,.25]},
  MT:{n:'Malta',f:'Malty',suf:['Ltd','PLC'],toll:[0,0]},
  NL:{n:'Holandsko',f:'Holandska',suf:['BV','NV'],toll:[.95,.45]},
  PT:{n:'Portugalsko',f:'Portugalska',suf:['Lda','SA'],toll:[1.2,.05]},
  SE:{n:'Švédsko',f:'Švédska',suf:['AB'],toll:[.35,.1]}
});
const TRANSIT_TOLLS={CH:[2.1,2.1],RS:[.85,.1],UA:[0,0]};
const EU_LICENSE = { price: 1200, days: 5 };
const DIET_ABROAD = 52;
/* sezónne špičky: náklad → [mesiace (0 = január), váha výberu, cenový koeficient] */
const PEAKS = { parcels: [[10, 11], 3, 1.12], 'parts-exp': [[11], 1.6, 1.08], docs: [[11], 1.6, 1.05], 'build-mat': [[2, 3, 4, 5], 1.8, 1.06], gravel: [[3, 4, 5, 6], 1.6, 1.05], sand: [[3, 4, 5, 6], 1.6, 1.05], veg: [[5, 6, 7, 8], 2.6, 1.1], drinks: [[5, 6, 7], 2, 1.06], chips: [[9, 10, 11, 0, 1], 1.7, 1.05] };
for(const id of ['wheat','barley','rapeseed'])PEAKS[id]=[[5,6,7],2.2,1.08];
for(const id of ['maize','sunflower','potatoes'])PEAKS[id]=[[7,8,9],2.2,1.08];
for(const id of ['icecream','mineral-water','juice','beer'])PEAKS[id]=[[5,6,7],1.6,1.05];
for(const id of ['pellets','briquettes'])PEAKS[id]=[[9,10,11,0,1],1.8,1.06];
for(const id of ['bricks','cement-bags','roof-tiles','stone63','stone32-pack','recycled-aggregate'])PEAKS[id]=[[2,3,4,5,6,7,8],1.5,1.04];
const WAREHOUSE = { price: 65000, monthly: 950, income: 1400 };
const RAIL = { perKm: 0.62, terminal: 220, lastMile: 150, kmh: 40, wait: 30 };

const SITE_KINDS = [
  { n: 'Výkopové práce – rodinné domy', need: 'excavator', hours: [8, 8], days: [2, 5] },
  { n: 'Základy bytového domu', need: 'excavator', hours: [8, 10], days: [4, 10] },
  { n: 'Priemyselná hala – terénne úpravy', need: 'excavator', hours: [8, 10], days: [5, 12] },
  { n: 'Kanalizácia a vodovod', need: 'backhoe', hours: [8, 8], days: [3, 8] },
  { n: 'Prípojky inžinierskych sietí', need: 'mini', hours: [8, 8], days: [1, 4] },
  { n: 'Záhradné úpravy a jazierko', need: 'mini', hours: [6, 8], days: [1, 3] },
  { n: 'Rekonštrukcia cesty', need: 'wheeled', hours: [8, 10], days: [3, 7] },
  { n: 'Odvoz zeminy z výkopu', need: 'tipper', hours: [8, 10], days: [2, 6] },
  { n: 'Návoz štrku na podložie', need: 'tipper', hours: [8, 10], days: [2, 5] },
  { n: 'Manipulácia na skládke kameniva', need: 'loader', hours: [8, 10], days: [3, 8] },
  { n: 'Nakládka zeminy na stavbe', need: 'loader', hours: [8, 10], days: [2, 6] },
  { n: 'Terénne úpravy – rozhrnutie a planírovanie', need: 'dozer', hours: [8, 10], days: [3, 8] },
  { n: 'Hutnenie podložia parkoviska', need: 'roller', hours: [8, 8], days: [2, 5] },
  { n: 'Hutnenie podložia cesty', need: 'roller', hours: [8, 10], days: [3, 7] },
  { n: 'Montáž oceľovej konštrukcie haly', need: 'crane', hours: [8, 10], days: [2, 6] },
  { n: 'Osadenie prefabrikátov a panelov', need: 'crane', hours: [6, 10], days: [1, 3] },
  { n: 'Montáž strešných vazníkov', need: 'crane', hours: [6, 8], days: [1, 2] },
  { n:'Hydraulické búranie betónu',need:'excavator',attachment:'hammer',hours:[6,8],days:[1,3] },
  { n:'Triedenie stavebnej sute',need:'wheeled',attachment:'grapple',hours:[6,8],days:[2,4] },
  { n:'Hutnenie ryhy',need:'backhoe',attachment:'compactor',hours:[6,8],days:[1,3] },
  { n:'Manipulácia s paletami na stavbe',need:'telehandler',hours:[6,8],days:[2,5] },
  { n:'Nivelácia cestného podložia',need:'grader',hours:[8,10],days:[2,6] },
  { n:'Pokládka asfaltovej vrstvy',need:'paver',hours:[8,10],days:[2,5] },
  { n:'Frézovanie vozovky',need:'milling',hours:[8,10],days:[2,5] },
  { n:'Drvenie stavebného odpadu',need:'crusher',hours:[8,10],days:[3,7] },
  { n:'Triedenie kameniva',need:'screen',hours:[8,10],days:[3,7] },
  { n:'Dovoz a miešanie betónu na stavbe',need:'mixer',hours:[6,8],days:[1,4] },
  { n:'Čerpanie betónu',need:'pump',hours:[6,8],days:[1,3] },
  { n:'Čistenie komunikácií',need:'sweeper',hours:[6,8],days:[1,4] },
  { n:'Kropenie staveniska a potláčanie prachu',need:'water',hours:[6,8],days:[1,4] },
  { n:'Vnútrostaveniskový presun zeminy',need:'dumper',hours:[6,8],days:[1,3] }
];
/* Ktoré stroje vyhovujú požiadavke */
const MACHINE_FIT = {
  excavator: ['excavator'],
  wheeled: ['wheeled', 'excavator'],
  backhoe: ['backhoe', 'wheeled', 'excavator'],
  mini: ['mini', 'backhoe'],
  loader: ['loader'],
  dozer: ['dozer'],
  roller: ['roller'],
  crane: ['crane'], dumper:['dumper'],
  ...Object.fromEntries(['telehandler','grader','paver','milling','crusher','screen','mixer','pump','sweeper','water'].map(k=>[k,[k]]))
};
const NEED_N = { excavator: 'Pásové rýpadlo 20 t+', wheeled: 'Kolesové alebo pásové rýpadlo', backhoe: 'Rýpadlo-nakladač', mini: 'Minirýpadlo', loader: 'Kolesový nakladač', dozer: 'Buldozér', roller: 'Zhutňovací valec', crane: 'Mobilný žeriav' };
const MCLS_N = { excavator: 'Pásové rýpadlá', wheeled: 'Kolesové rýpadlá', backhoe: 'Rýpadlo-nakladače', mini: 'Minirýpadlá', loader: 'Kolesové nakladače', dozer: 'Buldozéry', roller: 'Valce', crane: 'Mobilné žeriavy' };
const EXTRA_MACHINE_CLASSES={dumper:'Staveniskové dumpery',telehandler:'Teleskopické manipulátory',grader:'Grejdre',paver:'Asfaltové finišery',milling:'Cestné frézy',crusher:'Mobilné drviče',screen:'Mobilné triediče',mixer:'Domiešavače betónu',pump:'Čerpadlá betónu',sweeper:'Zametacie stroje',water:'Vodné cisterny'};
Object.assign(MCLS_N,EXTRA_MACHINE_CLASSES);Object.assign(NEED_N,EXTRA_MACHINE_CLASSES);
const MACHINE_ATTACHMENTS={
  bucket:{n:'Štandardná výkopová lyžica',price:0,classes:['mini','backhoe','wheeled','excavator'],fuel:1},
  hammer:{n:'Hydraulické kladivo',price:8500,classes:['mini','backhoe','wheeled','excavator'],fuel:1.18},
  grapple:{n:'Triediaci drapák',price:6200,classes:['backhoe','wheeled','excavator'],fuel:1.08},
  compactor:{n:'Hydraulická hutniaca doska',price:4300,classes:['mini','backhoe','wheeled','excavator'],fuel:1.10},
  wide:{n:'Veľkoobjemová lyžica',price:3900,classes:['backhoe','wheeled','excavator'],fuel:1.08,output:1.16}
};
const WINTER_KIT = { c12: 16500, tipper: 21000 };

const CLIENT_PREFIX = ['Agro', 'Betón', 'Drevo', 'Elektro', 'Kovo', 'Logis', 'Mlyn', 'Nápoje', 'Plasty', 'Potraviny', 'Sklad', 'Stavby', 'Štrkopiesky', 'Textil', 'Autodiely', 'Papier'];
const CLIENT_SUFFIX = ['s.r.o.', 's.r.o.', 's.r.o.', 'a.s.', 'spol. s r.o.'];
const BUILDERS = ['Stavebná spoločnosť', 'Inžinierske stavby', 'Pozemné stavby', 'Cestné stavby', 'Stavby a rekonštrukcie', 'Development'];

const FIRST_M = ['Peter', 'Martin', 'Jozef', 'Ján', 'Michal', 'Tomáš', 'Lukáš', 'Marek', 'Juraj', 'Milan', 'Róbert', 'Pavol', 'Ivan', 'Dušan', 'Stanislav', 'Rastislav', 'Miroslav', 'Vladimír', 'Matej', 'Roman', 'Patrik', 'Igor', 'Ladislav', 'Branislav'];
const LAST_M = ['Novák', 'Horváth', 'Kováč', 'Varga', 'Tóth', 'Baláž', 'Molnár', 'Lukáč', 'Kollár', 'Oravec', 'Mikuš', 'Polák', 'Hudák', 'Šimko', 'Blaho', 'Kráľ', 'Gajdoš', 'Ševčík', 'Ondruš', 'Belan', 'Kubica', 'Hlavatý', 'Jurčo', 'Pavlík'];
const FIRST_F = ['Zuzana', 'Katarína', 'Andrea', 'Lucia', 'Monika', 'Jana', 'Martina', 'Ivana', 'Silvia'];
const LAST_F = ['Nováková', 'Horváthová', 'Kováčová', 'Vargová', 'Tóthová', 'Balážová', 'Oravcová', 'Mikušová', 'Poláková', 'Hudáková', 'Kráľová', 'Gajdošová'];

/* EČV podľa okresu mesta */
const PLATE = { ST: 'NZ' };

/* Municipal passenger transport: fictional game parameters, not real operator tariffs. */
const BUS_MODELS = Object.freeze({
  mini:{n:'City Mini 8',length:8,capacity:34,seats:18,price:58000,litres:22,serviceKm:12000,servicePrice:950,insurance:160},
  city12:{n:'CityLine 12',length:12,capacity:85,seats:32,price:125000,litres:33,serviceKm:18000,servicePrice:1600,insurance:260},
  artic18:{n:'CityLine 18',length:18,capacity:135,seats:48,price:225000,litres:45,serviceKm:18000,servicePrice:2400,insurance:390},
  regional:{n:'Regional 12',length:12,capacity:57,seats:49,price:148000,litres:26,serviceKm:30000,servicePrice:1700,insurance:280,kind:'regional'},
  intercity:{n:'InterCity 13',length:13,capacity:53,seats:53,price:192000,litres:25,serviceKm:40000,servicePrice:1850,insurance:320,kind:'coach'},
  coach:{n:'Touring 14',length:14,capacity:59,seats:59,price:265000,litres:28,serviceKm:50000,servicePrice:2300,insurance:420,kind:'coach'},
  'sor-nb12':{n:'SOR NB 12',brand:'SOR',shape:'city12',face:'compact',length:12,capacity:90,seats:32,price:139000,litres:32,serviceKm:18000,servicePrice:1650,insurance:270},
  'sor-lh12':{n:'SOR LH 12',brand:'SOR',shape:'regional',face:'compact',length:12,capacity:55,seats:49,price:156000,litres:24,serviceKm:30000,servicePrice:1720,insurance:280,kind:'regional'},
  'man-lions-city':{n:'MAN Lion’s City 12',brand:'MAN',shape:'city12',face:'wide',length:12,capacity:91,seats:34,price:178000,litres:31,serviceKm:22000,servicePrice:1780,insurance:300},
  'man-lions-city18':{n:'MAN Lion’s City 18',brand:'MAN',shape:'artic18',face:'wide',length:18,capacity:140,seats:48,price:269000,litres:43,serviceKm:22000,servicePrice:2500,insurance:420},
  'man-lions-coach':{n:'MAN Lion’s Coach',brand:'MAN',shape:'coach',face:'wide',length:14,capacity:57,seats:57,price:295000,litres:27,serviceKm:50000,servicePrice:2450,insurance:440,kind:'coach'},
  'iveco-crossway':{n:'IVECO Crossway 12',brand:'Iveco',shape:'regional',face:'split',length:12,capacity:57,seats:51,price:171000,litres:25,serviceKm:35000,servicePrice:1800,insurance:310,kind:'regional'},
  'iveco-urbanway':{n:'IVECO Urbanway 12',brand:'Iveco',shape:'city12',face:'split',length:12,capacity:89,seats:32,price:161000,litres:32,serviceKm:20000,servicePrice:1710,insurance:280},
  'mb-citaro':{n:'Mercedes-Benz Citaro',brand:'Mercedes-Benz',shape:'city12',face:'rounded',length:12,capacity:90,seats:33,price:190000,litres:32,serviceKm:22000,servicePrice:1850,insurance:325},
  'mb-tourismo':{n:'Mercedes-Benz Tourismo',brand:'Mercedes-Benz',shape:'intercity',face:'rounded',length:13,capacity:55,seats:55,price:278000,litres:27,serviceKm:50000,servicePrice:2350,insurance:430,kind:'coach'},
  'volvo-9700':{n:'Volvo 9700',brand:'Volvo',shape:'coach',face:'split',length:14,capacity:59,seats:59,price:298000,litres:28,serviceKm:50000,servicePrice:2520,insurance:460,kind:'coach'},
  'scania-interlink':{n:'Scania Interlink',brand:'Scania',shape:'intercity',face:'wide',length:13,capacity:55,seats:55,price:245000,litres:26,serviceKm:45000,servicePrice:2180,insurance:385,kind:'coach'},
  'setra-s515':{n:'Setra S 515 HD',brand:'Setra',shape:'intercity',face:'rounded',length:13,capacity:51,seats:51,price:310000,litres:26,serviceKm:50000,servicePrice:2540,insurance:470,kind:'coach'}
});
const BUS_DEALERS = [
  {id:'bus-eis',n:'EIS Bus Centrum',city:'NR',brands:['EIS'],txt:'Dostupné mestské, regionálne a diaľkové autobusy'},
  {id:'bus-sor',n:'SOR Bus Centrum',city:'PO',brands:['SOR'],txt:'Mestské a prímestské autobusy'},
  {id:'bus-man',n:'MAN Bus Centrum',city:'BB',brands:['MAN'],txt:'Mestské, kĺbové a diaľkové autobusy'},
  {id:'bus-iveco',n:'IVECO BUS',city:'TT',brands:['Iveco'],txt:'Mestské autobusy a Crossway'},
  {id:'bus-mercedes',n:'Mercedes-Benz & Setra Bus',city:'BA',brands:['Mercedes-Benz','Setra'],txt:'MHD a zájazdové autobusy'},
  {id:'bus-volvo',n:'Volvo Bus Centrum',city:'ZA',brands:['Volvo'],txt:'Diaľková doprava'},
  {id:'bus-scania',n:'Scania Bus Centrum',city:'KE',brands:['Scania'],txt:'Medzimestská a diaľková doprava'}
];
const BUS_LICENSE=8000, BUS_HIRE=1000, BUS_WAGE=1900;
const BUS_CITIES=['BA','TT','NR','TN','ZA','BB','PO','KE'];
const BUS_ROUTES=Object.freeze(BUS_CITIES.flatMap((city,i)=>[
  {id:city+'-1',city,n:'Centrum – sídlisko',stops:['Stanica','Centrum','Nemocnica','Sídlisko','Stanica'],km:12+i%3*2,duration:40,headway:60,fare:1.0,subsidy:1.30,demand:68+i%3*9},
  {id:city+'-2',city,n:'Stanica – priemyselný park',stops:['Stanica','Námestie','Obchodná zóna','Priemyselný park','Stanica'],km:18+i%3*2,duration:50,headway:60,fare:1.20,subsidy:1.45,demand:82+i%3*9}
]));

/* Scheduled interurban services: the engine calculates road lengths and travel time from the offline network. */
const BUS_CORRIDORS = [
  ['regional','BA','MA'],['regional','BA','PK'],['regional','TT','HC'],['regional','TT','PN'],
  ['regional','NR','SA'],['regional','NR','ZM'],['regional','TN','NM'],['regional','TN','DB'],
  ['regional','ZA','KM'],['regional','ZA','CA'],['regional','BB','ZV'],['regional','BB','BR'],
  ['regional','PO','SB'],['regional','PO','BJ'],['regional','KE','MB'],['regional','KE','TV'],
  ['school','BA','SC'],['school','TT','GA'],['school','NR','TO'],['school','TN','BN'],
  ['school','ZA','BY'],['school','BB','DT'],['school','PO','VT'],['school','KE','GL'],
  ['intercity','BA','NR'],['intercity','BA','TN'],['intercity','TT','ZA'],['intercity','NR','BB'],
  ['intercity','ZA','PP'],['intercity','BB','LC'],['intercity','PO','KE'],['intercity','KE','MI'],
  ['intercity','PO','ZA'],['intercity','BA','KE'],
  ['international','BA','VIE'],['international','BA','PRG'],['international','BA','BUD'],['international','BA','MUC'],
  ['international','TT','BRN'],['international','ZA','OVA'],['international','ZA','KRK'],['international','PO','KRK'],
  ['international','KE','BUD'],['international','KE','RO-CLU'],['international','BA','IT-VEN'],
  ['international','PRG','BER'],['international','VIE','MUC'],['international','BER','NL-AMS'],
  ['international','FR-PAR','BE-BRU'],['international','ES-BCN','FR-TLS'],['international','DK-CPH','SE-MAL'],
  ['international','EE-TAL','LV-RIX'],['international','LV-RIX','LT-VIL'],['intercity','IT-MIL','IT-ROM'],
  ['intercity','IE-DUB','IE-GAL'],['intercity','PT-LIS','PT-POR'],['intercity','ES-MAD','ES-VAL'],
  ['intercity','FR-PAR','FR-ORL'],['intercity','FI-HEL','FI-TAM'],['intercity','SE-STO','SE-ORE'],
  ['intercity','RO-BUC','RO-BRA'],['intercity','BG-SOF','BG-PLO'],['intercity','GR-ATH','GR-LAR'],
  ['regional','CY-NIC','CY-LAR'],['regional','MT-MLA','MT-MST'],['regional','LU-LUX','LU-ES'],
  ['international','PT-POR','ES-VIG'],['international','ZAG','SI-CEL'],['international','GR-ATH','BG-SOF'],
  ['international','IT-CAT','MT-MLA'],['international','FI-TAM','EE-TAL'],
  ['regional','PO','SP'],['regional','KE','MI'],['regional','TT','SC'],['regional','ZA','RA'],
  ['intercity','PP','KE'],['intercity','PO','HE'],['intercity','KE','PP'],['intercity','TN','BB'],
  ['intercity','BA','BB'],['intercity','NR','ZA'],['intercity','BB','KE'],['intercity','TT','TN'],
  ['international','BA','BRN'],['international','BA','ZAG'],['international','PO','WAW'],['international','PO','BUD'],
  ['international','KE','KRK'],['international','ZA','PRG'],['international','PRG','VIE'],['international','MUC','SZG'],
  ['international','FR-LIL','BE-ANT'],['international','NL-RTM','BE-ANT'],['international','DE-LUB','DK-CPH'],
  ['international','SE-MAL','DK-CPH'],['international','PL-GDN','SE-KAR'],['intercity','IT-FLO','IT-OLB'],
  ['international','FR-MPL','ES-BCN'],['intercity','DE-HAM','DE-LUB'],['intercity','IT-MIL','IT-LIV'],
  ['intercity','PL-GDN','PL-GDY'],['intercity','GR-THE','GR-KAV'],['intercity','PT-LIS','PT-SIN'],
  ['charter','BA','VIE'],['charter','TT','BB'],['charter','NR','BA'],['charter','TN','PRG'],
  ['charter','ZA','PP'],['charter','BB','PP'],['charter','PO','ZAK'],['charter','KE','BUD']
];
const BUS_TYPES={urban:'MHD',regional:'Prímestská',school:'Školská',intercity:'Medzimestská',international:'Medzinárodná',charter:'Zájazdová'};
const BUS_INFRA={
 depot:{n:'Autobusové depo',price:65000,days:2,upkeep:900,bays:8},
 terminal:{n:'Autobusová stanica',price:145000,days:5,upkeep:2400,bays:6}
};

/* Modelová sieť nákladnej železnice; dĺžky a trakcia sú herné aproximácie, nie plán skutočnej jazdy. */
const RAIL_LINKS = [
 ['BA','TT',47,1],['TT','TN',83,1],['TN','ZA',84,1],['ZA','MT',22,1],['MT','RK',45,1],
 ['RK','LM',29,1],['LM','PP',60,1],['PP','SN',27,1],['SN','KE',82,1],['KE','PO',34,1],
 ['KE','MI',67,1],['BA','NZ',105,1],['NZ','KN',29,0],['NZ','LV',56,1],['LV','ZV',74,1],
 ['ZV','BB',21,1],['ZV','LC',58,0],['LC','RV',95,0],['RV','KE',76,0],['NR','NZ',39,0],['NR','TT',47,0],
 ['BA','VIE',70,1],['BA','BRE',85,1],['BRE','BRN',60,1],['BRN','PCE',151,1],['PCE','PRG',107,1],
 ['BRN','OLO',92,1],['OLO','OVA',101,1],['ZA','OVA',106,1],['NZ','ST',48,1],['ST','BUD',72,1],
 ['BA','GYR',88,1],['GYR','BUD',131,1],['KE','MIS',92,1],['MIS','BUD',182,1],['BUD','HU-SZO',101,1],
 ['HU-SZO','DEB',123,1],['DEB','ORA',85,0],['HU-SZO','RO-ARA',182,1],['RO-ARA','RO-TIM',58,1],
 ['ORA','RO-CLU',153,0],['RO-CLU','RO-BRA',271,1],['RO-BRA','RO-BUC',168,1],['RO-BUC','RO-CON',225,1],
 ['OVA','KAT',96,1],['KAT','KRK',82,1],['KAT','WAW',301,1],['WAW','PL-GDN',329,1],['PL-GDN','PL-GDY',23,1],
 ['KAT','WRO',185,1],['WRO','DRS',272,1],['PRG','DRS',193,1],['DRS','BER',192,1],['BER','DE-HAM',289,1],
 ['DRS','LEJ',121,1],['LEJ','NUE',309,1],['NUE','MUC',176,1],['VIE','LNZ',190,1],['LNZ','SZG',128,1],
 ['SZG','MUC',155,1],['VIE','GRZ',214,1],['GRZ','MBX',68,1],['MBX','LJU',155,1],['MBX','ZAG',136,1],
 ['LJU','SI-KOP',151,1],['LJU','IT-TRI',95,1],['IT-TRI','IT-VEN',150,1],['IT-VEN','IT-VER',115,1],['IT-VER','IT-MIL',151,1],
 ['MUC','INN',166,1],['INN','IT-BOL',125,1],['IT-BOL','IT-VER',155,1],['ZAG','HR-RIJ',229,1],['ZAG','BUD',345,1]
];
const RAIL_CITIES = [...new Set(RAIL_LINKS.flatMap(([a,b])=>[a,b]))];
const RAIL_START_CITIES = RAIL_CITIES.filter(c=>['BA','TT','TN','ZA','MT','RK','LM','PP','SN','KE','PO','MI','NZ','KN','LV','ZV','BB','LC','RV','NR','ST'].includes(c));
const RAIL_LICENSE=18000, RAIL_HIRE=2500, RAIL_WAGE=3200;
const RAIL_LOCOS = {
 diesel:{n:'EIS D120',traction:'diesel',price:250000,speed:85,mass:750,empty:92,kmCost:3.1,serviceKm:18000,serviceCost:9500},
 electric:{n:'EIS E160',traction:'electric',price:390000,speed:105,mass:1550,empty:88,kmCost:2.1,serviceKm:26000,serviceCost:12000},
 heavy:{n:'EIS D180 Heavy',traction:'diesel',price:480000,speed:90,mass:1700,empty:120,kmCost:4.3,serviceKm:22000,serviceCost:14500},
 express:{n:'EIS E200 Express',traction:'electric',price:650000,speed:155,mass:1250,empty:90,kmCost:2.8,serviceKm:32000,serviceCost:16000},
 dmu:{n:'EIS D100 Regio',traction:'diesel',price:285000,speed:100,mass:110,empty:72,kmCost:2.2,serviceKm:20000,serviceCost:8200,unit:true,seats:100},
 emu:{n:'EIS E180 City',traction:'electric',price:490000,speed:145,mass:160,empty:132,kmCost:1.9,serviceKm:30000,serviceCost:10500,unit:true,seats:180}
};
const RAIL_WAGONS = {
 bulk:{n:'Otvorený nákladný vagón',price:32000,capacity:56,tare:22,cargo:'Kamenivo a ruda'},
 covered:{n:'Krytý nákladný vagón',price:38000,capacity:55,tare:25,cargo:'Paletovaný tovar'},
 container:{n:'Kontajnerový plošinový vagón',price:43000,capacity:60,tare:23,cargo:'Kontajnery'},
 coach:{n:'Osobný vozeň EIS P80',price:85000,capacity:0,seats:80,tare:38,cargo:'Osobná doprava'},
 dining:{n:'Jedálenský vozeň EIS R40',price:125000,capacity:0,seats:0,tare:42,cargo:'Stravovanie',passenger:true},
 sleeper:{n:'Lôžkový vozeň EIS N36',price:145000,capacity:0,seats:36,tare:44,cargo:'Lôžková doprava',passenger:true},
 tank:{n:'Cisternový vozeň EIS T60',price:58000,capacity:60,tare:28,cargo:'Kvapaliny'},
 hopper:{n:'Sypný zásobníkový vozeň EIS H66',price:51000,capacity:66,tare:27,cargo:'Obilie a sypké materiály'}
};

/* The founding sector controls the starting resources and guidance, never access to other sectors. */
const BUSINESS_SECTORS = Object.freeze({
  transport: { n: 'Nákladná doprava', route: 'zakazky', action: 'Otvoriť burzu prepráv', intro: 'Vyberte prvú prepravu podľa typu vozidla.' },
  passenger: { n: 'Autobusová doprava', route: 'autobusy', action: 'Otvoriť mestské linky', intro: 'Vyberte mestskú linku, autobus a vodičov na rannú a popoludňajšiu zmenu.' },
  construction: { n: 'Stavebníctvo', route: 'stavby', action: 'Otvoriť stavebné zákazky', intro: 'Vyberte hodinovú zákazku pre sklápač alebo rýpadlo. Neskôr môžete realizovať aj celé projekty.' },
  industry: { n: 'Výroba materiálov', route: 'materialy', action: 'Otvoriť materiálové prevádzky', intro: 'Vlastný kameňolom vyrába kamenivo počas prevádzky. Sledujte zásoby a náklady, predávajte materiál alebo ho použite na vlastných stavbách.' },
  railway: { n: 'Železničná nákladná doprava', route: 'zeleznica', action: 'Otvoriť železnicu', intro: 'Zostavte vlak, vyberte náklad a naplánujte prepravu po modelovej železničnej sieti.' },
  general: { n: 'Univerzálna firma', route: 'predajcovia', action: 'Otvoriť predajcov', intro: 'Vyberte si techniku a rozbehnite ľubovoľné podporované odvetvie.' }
});
const businessSector = key => Object.hasOwn(BUSINESS_SECTORS, key) ? key : 'general';
const START_PACKS = [
  { id: 'kurier', sector: 'transport', n: 'Kuriér a dodávky', txt: '2 dodávky, 1 osobné auto, 3 vodiči', money: 140000,
    items: [['renault-trafic', 'furgon'], ['vw-crafter', 'furgon'], ['skoda-octavia']], staff: [['driver', ['B']], ['driver', ['B']], ['driver', ['B', 'C1']]] },
  { id: 'naklad', sector: 'transport', n: 'Nákladná doprava', txt: 'Ťahač s plachtovým návesom, 12 t nákladné, 3 vodiči', money: 160000,
    items: [['daf-xg480'], ['krone-profiliner'], ['iveco-eurocargo-120', 'plachta']], staff: [['driver', ['B', 'C1', 'C', 'CE']], ['driver', ['B', 'C1', 'C']], ['driver', ['B', 'C1', 'C', 'CE']]] },
  { id: 'stavby', sector: 'construction', n: 'Stavebná spoločnosť', txt: 'Rýpadlo-nakladač JCB, sklápač 8x4, strojník a vodič', money: 140000,
    items: [['jcb-3cx'], ['man-tgs-41']], staff: [['operator', ['B', 'STROJ']], ['driver', ['B', 'C1', 'C']]] },
  { id: 'prazdna', sector: 'general', n: 'Univerzálna firma', txt: 'Len kapitál, všetko si nakúpiš sám', money: 420000, items: [], staff: [] },
  { id: 'materialy', sector: 'industry', n: 'Výroba materiálov', txt: 'Vlastný kameňolom, sklápač 8×4 a vodič; frakcia 0/32', money: 800000, facility: 'quarry',
    items: [['man-tgs-41']], staff: [['driver', ['B', 'C1', 'C']]] },
  { id: 'autobusy', sector: 'passenger', n: 'Mestská autobusová doprava', txt: 'Mestský autobus 12 m, licencia MHD a dvaja vodiči D', money: 360000, bus: 'city12', busCrew: 2, items: [], staff: [] },
  { id: 'zeleznica', sector: 'railway', n: 'Železničná nákladná doprava', txt: 'Dieselový rušeň, 4 otvorené vagóny, licencia a rušňovodič', money: 650000, railway: true, items: [], staff: [] },
  {id:'lokalstav',sector:'construction',n:'Malá stavebná firma',txt:'Minirýpadlo, malý sklápač, strojník a vodič; kompaktné zákazky a čaty',money:85000,items:[['eis-mini18'],['eis-daily-tip','sklapac']],staff:[['operator',['B','STROJ']],['driver',['B']]]}
];


/* Školenia zamestnancov: cena (€), dĺžka (dni) */
const TRAINING = {
  C1: { n: 'Vodičské oprávnenie C1 (do 7,5 t)', price: 1300, days: 10 },
  C: { n: 'Vodičské oprávnenie C (nad 7,5 t)', price: 1700, days: 14 },
  CE: { n: 'Vodičské oprávnenie CE (súpravy)', price: 1500, days: 10 },
  ADR: { n: 'Osvedčenie ADR (nebezpečný tovar)', price: 700, days: 4 },
  STROJ: { n: 'Preukaz strojníka (rýpadlá)', price: 950, days: 7 },
  ZER: { n: 'Preukaz žeriavnika (mobilné žeriavy)', price: 1400, days: 10 },
  SAFE: { n: 'Kurz bezpečnej a úspornej jazdy', price: 450, days: 2 }
};
const ADR_KIT = { van: 450, c75: 1100, c12: 1200, tractor: 1400 };

/* ---------- stavebné projekty ----------
   Fázy: dig = výkopové a zemné práce (hodiny rýpadla), haul = odvoz a návoz sypkého materiálu (hodiny sklápača 8x4),
   material = dovoz materiálu na stavbu (jazdy), build = stavebné práce (dni, vždy subdodávkou).
   q = rozsah [min, max], need = trieda stroja pre dig, w = hmotnosť jednej jazdy materiálu, eq = výbava, build = cena dňa subdodávky. */
const PHASE = {
  dig: { n: 'Výkopové a zemné práce', unit: 'h', sub: 78 },
  haul: { n: 'Odvoz a návoz materiálu sklápačmi', unit: 'h', sub: 66 },
  material: { n: 'Dovoz materiálu', unit: 'jázd', sub: 0 },
  build: { n: 'Stavebné práce', unit: 'dní', sub: 0 }
};
const MATERIALS = { pallets: ['Stavebný materiál na paletách', 'curtain', [8, 22]], gravel: ['Štrk a kamenivo', 'tipper', [14, 24]], asphalt: ['Asfaltová zmes', 'tipper', [18, 24]], steel: ['Výstuž a oceľové nosníky', 'curtain', [12, 24]], concrete: ['Betónové prefabrikáty', 'curtain', [16, 24]], pipes: ['Rúry a šachty', 'curtain', [6, 18]] };
const MAT_SOURCES = { pallets: ['BA', 'NR', 'ZA', 'KE', 'BB', 'PO', 'TT'], gravel: ['NZ', 'ZV', 'PD', 'LV', 'PP', 'MI', 'TN'], asphalt: ['BA', 'NR', 'ZA', 'BB', 'KE'], steel: ['KE', 'PB', 'ZV'], concrete: ['TT', 'ZA', 'BB', 'PO', 'NR'], pipes: ['BA', 'ZA', 'KE', 'NR'] };
const PROJECTS = {
  // Micro-projects are generated only on the regional small-business market.
  microFoundation:{src:'client',micro:true,n:'Základy rodinného domu – výkop',phases:[['dig',[3,5],'mini'],['haul',[2,4]]],days:[5,7]},
  microLandscape:{src:'client',micro:true,n:'Úprava pozemku a príjazdu',phases:[['dig',[2,4],'mini'],['haul',[2,3]]],days:[4,7]},
  microUtility:{src:'client',micro:true,n:'Výkop pre inžiniersku sieť',phases:[['dig',[2,4],'backhoe'],['haul',[2,3]]],days:[4,7]},
  microDebris:{src:'client',micro:true,n:'Odvoz stavebného odpadu a úprava plochy',phases:[['dig',[2,3],'mini'],['haul',[2,3]]],days:[4,5]},

  // Kompletné lokálne práce: modelové dávky materiálu a dokončovacie etapy.
  localDrive:{src:'client',localBuild:true,micro:true,n:'Príjazd a zámková dlažba',phases:[['dig',[2,3],'mini'],['haul',[2,3]],['material',[2,3],'gravel'],['material',[2,3],'pallets'],['build',[2,3],850]],days:[10,13]},
  localFence:{src:'client',localBuild:true,micro:true,n:'Plot a osadenie brány',phases:[['dig',[1,2],'mini'],['haul',[1,2]],['material',[2,3],'pallets'],['build',[2,3],780]],days:[9,12]},
  localDrain:{src:'client',localBuild:true,micro:true,n:'Odvodnenie pozemku',phases:[['dig',[2,3],'mini'],['haul',[2,3]],['material',[2,3],'pipes'],['material',[1,2],'gravel'],['build',[2,3],850]],days:[10,13]},
  localSlab:{src:'client',localBuild:true,micro:true,n:'Základová doska – malá stavba',phases:[['dig',[2,3],'mini'],['haul',[2,3]],['material',[2,3],'gravel'],['material',[2,3],'steel'],['build',[2,3],1100]],days:[12,15]},
  localGarden:{src:'client',localBuild:true,micro:true,n:'Terénne a záhradné úpravy',phases:[['dig',[1,2],'mini'],['haul',[1,2]],['material',[2,3],'gravel'],['build',[1,2],700]],days:[8,11]},
  localDemo:{src:'client',localBuild:true,micro:true,n:'Malá demolácia a obnova plochy',phases:[['dig',[2,3],'mini'],['haul',[2,3]],['material',[1,2],'gravel'],['build',[1,2],900]],days:[9,12]},
  // malé súkromné projekty (ponuky klientov)
  plocha: { src: 'client', n: 'Spevnená plocha a príjazd k domu', phases: [['dig', [8, 16], 'mini'], ['haul', [6, 12]], ['material', [1, 2], 'gravel'], ['build', [2, 3], 1400]], days: [8, 14] },
  pripojka: { src: 'client', n: 'Prípojka vody a kanalizácie', phases: [['dig', [10, 20], 'backhoe'], ['material', [1, 1], 'pipes'], ['build', [2, 3], 1200], ['haul', [4, 8]]], days: [7, 12] },
  mur: { src: 'client', n: 'Oporný múr a terénne úpravy', phases: [['dig', [12, 24], 'excavator'], ['material', [2, 3], 'concrete'], ['build', [3, 5], 1700]], days: [10, 18] },
  parkovisko: { src: 'client', n: 'Parkovisko pre 20 áut', phases: [['dig', [16, 30], 'excavator'], ['haul', [12, 24]], ['material', [2, 4], 'gravel'], ['material', [2, 3], 'asphalt'], ['build', [3, 5], 2200]], days: [14, 24] },
  garaz: { src: 'client', n: 'Základy garáže a dielne', phases: [['dig', [8, 14], 'backhoe'], ['material', [2, 3], 'pallets'], ['build', [4, 6], 1600]], days: [10, 16] },
  logistickyPark: {src:'client',n:'Výstavba logistického dvora',phases:[['dig',[65,110],'excavator'],['haul',[50,95]],['material',[7,12],'gravel'],['material',[5,8],'concrete'],['build',[15,22],5200]],days:[35,55]},
  priemyselHala: {src:'client',n:'Rozšírenie výrobnej haly',phases:[['dig',[38,75],'excavator'],['haul',[25,45]],['material',[5,9],'steel'],['material',[6,10],'concrete'],['build',[20,32],5800]],days:[40,65]},
  // štátne a samosprávne zákazky (verejné obstarávanie)
  busStop: {src:'state',n:'Bezbariérové autobusové zastávky s prístreškami',phases:[['dig',[12,20],'backhoe'],['haul',[8,15]],['material',[2,3],'gravel'],['material',[2,3],'concrete'],['material',[1,2],'steel'],['build',[5,8],2200]],days:[24,36],minRep:45},
  railBed: {src:'state',n:'Obnova železničného spodku a odvodnenia',phases:[['dig',[70,110],'excavator'],['haul',[55,90]],['material',[10,15],'gravel'],['material',[3,5],'pipes'],['build',[15,22],6100]],days:[55,80],minRep:65,minMachines:1},
  railPlatform: {src:'state',n:'Výstavba železničného nástupišťa',phases:[['dig',[25,45],'backhoe'],['haul',[22,36]],['material',[4,7],'gravel'],['material',[4,7],'concrete'],['material',[2,4],'steel'],['build',[10,15],4600]],days:[38,55],minRep:55},
  railStation: {src:'state',n:'Rekonštrukcia železničnej stanice',phases:[['dig',[50,85],'excavator'],['haul',[35,60]],['material',[6,10],'gravel'],['material',[5,9],'concrete'],['material',[4,7],'steel'],['build',[20,32],7800]],days:[66,95],minRep:70,minMachines:1},
  chodnik: { src: 'state', n: 'Chodník a cyklotrasa', phases: [['dig', [30, 60], 'backhoe'], ['haul', [24, 40]], ['material', [3, 6], 'gravel'], ['material', [2, 4], 'asphalt'], ['build', [6, 10], 2600]], days: [25, 40], minRep: 50 },
  cesta3: { src: 'state', n: 'Oprava cesty III. triedy', phases: [['dig', [40, 80], 'wheeled'], ['haul', [40, 70]], ['material', [5, 9], 'gravel'], ['material', [6, 10], 'asphalt'], ['build', [8, 14], 4200]], days: [30, 50], minRep: 60 },
  most: { src: 'state', n: 'Rekonštrukcia mosta', phases: [['dig', [50, 90], 'excavator'], ['material', [4, 8], 'steel'], ['material', [4, 8], 'concrete'], ['build', [20, 30], 6800], ['haul', [30, 50]], ['material', [3, 5], 'asphalt']], days: [50, 80], minRep: 70, minMachines: 1 },
  obchvat: { src: 'state', n: 'Obchvat obce – zemné práce', phases: [['dig', [120, 220], 'excavator'], ['haul', [120, 200]], ['material', [10, 16], 'gravel'], ['build', [15, 25], 7500]], days: [60, 90], minRep: 75, minMachines: 1 },
  dialnica: { src: 'state', n: 'Úsek diaľnice – zemné práce a podložie', phases: [['dig', [250, 400], 'excavator'], ['haul', [250, 400]], ['material', [20, 30], 'gravel'], ['build', [30, 45], 12000]], days: [90, 140], minRep: 85, minMachines: 2 },
  novyMost: { src: 'state', n: 'Výstavba nového cestného mosta', phases: [['dig',[80,130],'excavator'],['haul',[50,90]],['material',[7,12],'steel'],['material',[8,14],'concrete'],['material',[4,7],'asphalt'],['build',[25,38],9500]], days:[65,100], minRep:75,minMachines:1 },
  tunel: { src: 'state', n: 'Výstavba cestného tunela', phases: [['dig',[240,380],'excavator'],['haul',[250,380]],['material',[15,25],'steel'],['material',[20,35],'concrete'],['material',[8,12],'asphalt'],['build',[45,65],16000]], days:[120,180], minRep:85,minMachines:2 },
  stanica: {src:'state',n:'Rekonštrukcia autobusovej stanice',phases:[['dig',[32,68],'backhoe'],['haul',[26,55]],['material',[5,9],'gravel'],['material',[4,7],'concrete'],['material',[3,6],'asphalt'],['build',[12,20],4500]],days:[35,58],minRep:65,minMachines:1},
  protipovoden: {src:'state',n:'Protipovodňové opatrenia a odvodnenie',phases:[['dig',[60,120],'excavator'],['haul',[45,95]],['material',[8,15],'gravel'],['material',[4,8],'pipes'],['build',[16,27],5400]],days:[45,75],minRep:70,minMachines:1},
  krizovatka:{src:'state',n:'Rekonštrukcia križovatky',phases:[['dig',[35,60],'excavator'],['haul',[30,55]],['material',[4,8],'gravel'],['material',[4,8],'asphalt'],['build',[8,15],4600]],days:[28,45],minRep:60},
  obecneCesty: {src:'state',n:'Obnova miestnych komunikácií a verejných plôch',phases:[['dig',[45,85],'wheeled'],['haul',[35,65]],['material',[5,10],'gravel'],['material',[5,9],'asphalt'],['build',[9,18],4200]],days:[30,52],minRep:60},
  // vlastné stavby (developer a firemné budovy)
  rd: { src: 'own', n: 'Rodinný dom na predaj', land: 45000, phases: [['dig', [10, 16], 'backhoe'], ['haul', [6, 10]], ['material', [3, 4], 'pallets'], ['material', [2, 3], 'concrete'], ['build', [25, 30], 3200]], sale: [1.28, 1.48] },
  bytovy: { src: 'own', n: 'Bytový dom (12 bytov) na predaj', land: 180000, phases: [['dig', [40, 60], 'excavator'], ['haul', [30, 50]], ['material', [8, 12], 'pallets'], ['material', [6, 9], 'concrete'], ['material', [3, 5], 'steel'], ['build', [70, 90], 9500]], sale: [1.32, 1.55] },
  hala: { src: 'own', n: 'Skladová hala na prenájom', land: 120000, phases: [['dig', [30, 50], 'excavator'], ['haul', [20, 30]], ['material', [5, 7], 'steel'], ['material', [4, 6], 'concrete'], ['build', [35, 45], 7000]], rent: 0.009 },
  dielna: { src: 'own', n: 'Vlastná dielňa a pneuservis', land: 60000, phases: [['dig', [12, 18], 'backhoe'], ['material', [3, 4], 'steel'], ['material', [2, 3], 'concrete'], ['build', [20, 25], 4200]], perk: 'dielna', once: true },
  depo: { src: 'own', n: 'Pobočka s parkoviskom a čerpacou stanicou', land: 70000, phases: [['dig', [14, 20], 'excavator'], ['haul', [10, 16]], ['material', [2, 3], 'gravel'], ['material', [1, 2], 'asphalt'], ['build', [12, 16], 3800]], perk: 'depo' }
};

// Referenčné lokality; napojenie na cestnú sieť a všetky ceny/kapacity sú herné odhady.
const MATERIAL_PRODUCTS = {
  stone04:{n:'Drvené kamenivo 0/4',price:17}, stone48:{n:'Drvené kamenivo 4/8',price:19}, stone816:{n:'Drvené kamenivo 8/16',price:20}, stone1632:{n:'Drvené kamenivo 16/32',price:18}, stone3263:{n:'Drvené kamenivo 32/63',price:14},
  stone32:{n:'Drvené kamenivo 0/32',price:14},
  stone63:{n:'Drvené kamenivo 0/63',price:12},
  gravel:{n:'Prírodné kamenivo',price:15},
  sand:{n:'Piesok 0/4',price:16},
  recycled:{n:'Stavebný recyklát',price:8},
  asphalt:{n:'Asfaltová zmes',price:78},
  soil:{n:'Čistá výkopová zemina',price:3},
  rubble:{n:'Triedená minerálna suť',price:4},
  cement:{n:'Cement',price:120}, bitumen:{n:'Bitúmen',price:510}, water:{n:'Technologická voda',price:2}, rebar:{n:'Výstuž',price:760},
  readymix:{n:'Betónová zmes',price:64}, precast:{n:'Betónové prefabrikáty',price:148}
};
const SITE_TYPES={distribution:'Distribučný sklad',warehouse:'Materiálový sklad',terminal:'Intermodálny terminál',quarry:'Kameňolom',gravel:'Štrkovňa',recycle:'Recyklačný dvor',soil:'Úložisko zeminy',asphalt:'Obaľovňa',concrete:'Betonáreň',precast:'Prefabrikáty',industrial:'Priemyselné suroviny'};
const MATERIAL_SITES = [
  // id, názov, druh, cestný uzol, modelový miestny príjazd v km, herná odchýlka ceny
  [-101,'Dubná Skala (Vrútky)','quarry','MT',8,1.04],
  [-102,'Malužiná (Liptovský Hrádok)','quarry','LM',22,1.03],
  [-103,'Hradová (Košice)','quarry','KE',6,1.08],
  [-104,'Dubina (Poprad)','quarry','PP',8,1.03],
  [-105,'Sedlice (Prešov)','quarry','PO',20,.98],
  [-106,'Hanišberg (Krupina)','quarry','KA',5,.96],
  [-107,'Vígľaš (Detva)','quarry','DT',10,.97],
  [-108,'Juskova Voľa','quarry','VT',12,.95],
  [-109,'Brehov','quarry','TV',22,.93],
  [-110,'Lom Čachtice','quarry','NM',8,1.08],
  [-111,'Lom Hubina','quarry','PN',10,1.05],
  [-112,'Lom Jablonica','quarry','SE',10,1.00],
  [-113,'Lom Mníchova Lehota','quarry','TN',12,1.02],
  [-114,'Štrkovňa Geča','gravel','KE',14,.96],
  [-115,'Štrkovňa Veľké Úľany','gravel','GA',14,1.01],
  [-116,'Štrkovňa Vinodol','gravel','NR',18,.99],
  [-117,'Štrkovňa Kočovce','gravel','NM',8,1.05],
  [-118,'Štrkovňa Čakany','gravel','DS',20,1.02],
  [-119,'Štrkovňa Čierny Brod','gravel','GA',8,.97],
  [-120,'Štrkovňa Šoporňa','gravel','GA',15,1.01],
  [-121,'Štrkovňa Udiča','gravel','PB',10,.95],
  [-122,'Štrkovňa Bytča','gravel','ZA',18,1.00],
  [-123,'Úložisko Podunajské Biskupice','soil','BA',10,1.15],
  [-124,'Úložisko Čachtice','soil','NM',8,1.00],
  [-125,'Úložisko Geča','soil','KE',14,.95],
  [-126,'Úložisko Jablonica','soil','SE',10,.96],
  [-127,'Recyklácia Kamenná (Žilina)','recycle','ZA',5,1.0],
  [-128,'Recyklácia Stará tehelňa (Beluša)','recycle','PU',8,.95],
  [-129,'Obaľovňa Bratislava','asphalt','BA',10,1.06],
  [-130,'Obaľovňa Šemša','asphalt','KE',18,1.0],
  [-131,'Priemyselné suroviny – východ','industrial','KE',5,1.02],
  [-132,'Priemyselné suroviny – stred','industrial','BB',5,1.00],
  [-133,'Priemyselné suroviny – západ','industrial','TT',5,.98],
  [-134,'Betonáreň – Bratislava','concrete','BA',5,1.08],
  [-135,'Betonáreň – Trnava','concrete','TT',4,1.02],
  [-136,'Betonáreň – Nitra','concrete','NR',4,.99],
  [-137,'Betonáreň – Trenčín','concrete','TN',5,1.01],
  [-138,'Betonáreň – Žilina','concrete','ZA',5,1.02],
  [-139,'Betonáreň – Banská Bystrica','concrete','BB',5,.98],
  [-140,'Betonáreň – Poprad','concrete','PP',4,1.03],
  [-141,'Betonáreň – Prešov','concrete','PO',4,.97],
  [-142,'Betonáreň – Košice','concrete','KE',5,1.03],
  [-143,'Betonáreň – Humenné','concrete','HE',3,.97],
  [-144,'Betonáreň – Komárno','concrete','KN',4,1.01],
  [-145,'Betonáreň – Lučenec','concrete','LC',4,.97]
].map(([id,name,type,city,local,m])=>({id,name,type,city,local,m,node:'mat'+id,own:false}));
const FACILITY_TYPES={
  distribution:{n:'Distribučný sklad',price:220000,capacity:6000,rate:0,cost:0,days:12,upkeep:1250},
  warehouse:{n:'Materiálový sklad',price:95000,capacity:1800,rate:0,cost:0,days:9,upkeep:450},
  terminal:{n:'Intermodálny terminál',price:280000,capacity:800,rate:0,cost:0,days:7,upkeep:1600},
  quarry:{n:'Vlastný kameňolom',price:480000,capacity:16000,rate:120,cost:5.5},
  recycle:{n:'Vlastný recyklačný dvor',price:220000,capacity:4000,rate:35,cost:4},
  soil:{n:'Vlastné úložisko zeminy',price:95000,capacity:6500,rate:0,cost:1.2},
  concrete:{n:'Betonáreň',price:185000,capacity:1200,rate:32,cost:6,days:10,output:'readymix',recipe:{stone32:.55,sand:.25,cement:.14,water:.06},upkeep:1400},
  asphalt:{n:'Obaľovňa asfaltu',price:365000,capacity:1800,rate:45,cost:9,days:16,output:'asphalt',recipe:{stone32:.70,sand:.24,bitumen:.06},upkeep:2600},
  precast:{n:'Výrobňa prefabrikátov',price:260000,capacity:1500,rate:12,cost:13,days:14,output:'precast',recipe:{readymix:.96,rebar:.04},upkeep:1900}
};

/* Herné logistické prevádzky – modelová sieť značiek a miest, nie reálne zmluvy. */
const LOGISTICS_HUBS = [
  {id:'vw',name:'Volkswagen',city:'BA',kind:'auto',near:['MA','PK','SC','TT']},
  {id:'kia',name:'Kia',city:'ZA',kind:'auto',near:['BY','CA','MT','PB']},
  {id:'stellantis',name:'Stellantis',city:'TT',kind:'auto',near:['HC','PN','SC','GA','NR']},
  {id:'jlr',name:'Jaguar Land Rover',city:'NR',kind:'auto',near:['TO','SA','HC','LV']},
  {id:'volvo',name:'Volvo Cars',city:'KE',kind:'auto',near:['PO','VT','MI','RV']},
  {id:'lidl',name:'Lidl',city:'SC',kind:'retail',near:['BA','PK','TT','GA']},
  {id:'tesco',name:'Tesco',city:'GA',kind:'retail',near:['TT','SA','DS','NR']},
  {id:'kaufland',name:'Kaufland',city:'NR',kind:'retail',near:['TO','SA','LV','NZ']},
  {id:'billa',name:'Billa',city:'BA',kind:'retail',near:['MA','PK','SC','DS']},
  {id:'coop',name:'COOP Jednota',city:'PO',kind:'retail',near:['VT','KE','SP','HE']},
  {id:'retail-east',name:'Regionálny veľkoobchod Východ',city:'KE',kind:'retail',near:['PO','MI','VT','RV']},
  {id:'retail-center',name:'Regionálna distribúcia Stred',city:'ZV',kind:'retail',near:['BB','RK','LV','NR']},
  {id:'aggregate',name:'Kamenivo – zmluvná doprava',city:'TN',kind:'bulk',near:['PU','PB','PN','TO']},
  {id:'asphalt',name:'Obaľovňa – stavebná doprava',city:'PO',kind:'bulk',near:['KE','VT','SP','PP']},
  {id:'agro',name:'Agro – sezónna logistika',city:'NR',kind:'bulk',near:['TO','SA','NZ','LV']},
  {id:'recycle',name:'Regionálne recyklačné centrum',city:'BB',kind:'bulk',near:['ZV','RK','MT','LV']},
  {id:'parcel',name:'Balíková logistika',city:'ZA',kind:'parcel',near:['BY','CA','PB','MT']},
  {id:'parcel-east',name:'Expresná distribúcia Východ',city:'PO',kind:'parcel',near:['KE','VT','SP','HE']},
  {id:'forward',name:'Regionálny logistický partner',city:'TT',kind:'industrial',near:['NR','SC','HC','PN']},
  {id:'industry-east',name:'Priemyselný dodávateľ Východ',city:'MI',kind:'industrial',near:['HE','VT','KE','PO']}
];
const LOGISTICS_TYPES = {
  plant:{n:'Vnútropodnikový shuttle',billing:'hourly',handling:20,returnLoad:true},
  shuttle:{n:'Externá okruhová preprava',billing:'km',handling:30,returnLoad:true},
  retail:{n:'Viacbodový rozvoz predajní',billing:'km',handling:25,returnLoad:true},
  depot:{n:'Zásobovanie centrálnych skladov',billing:'cycle',handling:35,returnLoad:true},
  bulk:{n:'Zmluvná stavebná a sypká doprava',billing:'km',handling:12,returnLoad:false},
  parcel:{n:'Rozvoz menších prevádzok a dep',billing:'cycle',handling:15,returnLoad:true}
};

window.DATA = { RAIL_LINKS, RAIL_CITIES, RAIL_START_CITIES, RAIL_LICENSE, RAIL_HIRE, RAIL_WAGE, RAIL_LOCOS, RAIL_WAGONS, BUS_MODELS, BUS_DEALERS, BUS_LICENSE, BUS_HIRE, BUS_WAGE, BUS_CITIES, BUS_ROUTES, BUS_CORRIDORS, BUS_TYPES, BUS_INFRA, MACHINE_ATTACHMENTS, LOGISTICS_HUBS, LOGISTICS_TYPES,  MATERIAL_PRODUCTS, SITE_TYPES, MATERIAL_SITES, FACILITY_TYPES, PEAKS, WAREHOUSE, RAIL, INTL_RATES, COUNTRIES, TRANSIT_TOLLS, EU_LICENSE, DIET_ABROAD, NEED_N, MCLS_N, WINTER_KIT, TRAINING, ADR_KIT, PHASE, MATERIALS, MAT_SOURCES, PROJECTS, OPS, TYRES, CATS, BODIES, EQUIP, MODELS, MI, DEALERS, CARGO, CARGO_GROUPS, CI, RATES, SITE_KINDS, MACHINE_FIT, CLIENT_PREFIX, CLIENT_SUFFIX, BUILDERS, FIRST_M, LAST_M, FIRST_F, LAST_F, PLATE, START_PACKS, BUSINESS_SECTORS, businessSector };
})();
