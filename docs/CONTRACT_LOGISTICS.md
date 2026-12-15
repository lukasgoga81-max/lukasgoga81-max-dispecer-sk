# Contract & Logistics Expansion – 0.39.0

## Rámcové kontrakty
Zákazky → Rámcové zmluvy → Detail a podpis. Vyber požadovaný počet vozidiel presnej triedy a nosnosti, pre každú osemhodinovú zmenu samostatnú posádku. Zmluvná kapacita ostáva vyhradená klientovi aj mimo zmeny; bežná burza, iný kontrakt, predaj a iné stavebné nasadenie ju nesmú prideliť. Zákazník plánuje okruhy sám, nezávisle od interného autodispečingu (každých 10 minút kontroluje voľnú kapacitu, zmenu, kvalifikáciu, servis a kalendár). Pred podpisom a výmenou sa overuje dostupnosť.

Dĺžky 1, 3, 6, 12 a 24 modelových mesiacov (30 dní). Pracovné dni podľa typu; retail/expres aj v sobotu, nepretržitá prevádzka aj v nedeľu. Nie každá ponuka má všetky režimy, odberateľ stanovuje podmienky. Prevoz na pracovisko môže byť dlhší než zmena, zmysluplný okruh sa spustí iba ak sa odhad s rezervou zmestí do zmeny; priame pristavenie sa samostatne neúčtuje.

Kapacita sa vymieňa v detaile kontraktu. Rozbehnutý okruh musí dojazdiť. Odstúpenie stojí trojnásobok dennej minimálnej odmeny za všetky vozidlá; ukončenie uvoľní kapacity až po dokončení rozpracovaného okruhu a zúčtovaní. Servis v centrále má prednosť; vyhľadáva sa vhodný jednorazový platený návrat, ak taký nie je, v krajnom termíne prázdny presun. Bežný automat kapacitu nesmie prideliť. V kalendári sa zobrazí plán zmluvných zmien (upravujú sa v module zmlúv) aj reálna jazda.

## Okruhy
20 modelových klientov (päť automobilových výrobcov, obchodné reťazce a regionálne sklady, stavebná doprava, poľnohospodárstvo, recyklácia, kuriérska distribúcia). Štart: 32 kontraktov a 5 kapacitných tendrov. Nové sú priebežne generované; dostupnosť konkrétnej ponuky sa mení. Vnútropodnikové miesto a predajne sú virtuálne uzly s modelovou trasou a príchodom cez mesto, nie faktické adresy či prevádzky reálnych firiem. 
- Hodinové vnútropodnikové okruhy: fakturujú sa produktívne minúty jazdy a manipulácie; príchod na miesto, poruchy a prestávky sa neúčtujú ako produktívna práca.
- Externý okruh: odjazdené kilometre okruhu + skutočne vykonané nakládky/vykládky.
- Distribúcia: viac predajní na jednom okruhu, postupná vykládka a zvoz vratných obalov. Nosnosť je rešpektovaná v každom úseku. Pri sypkom tovare spätnú jazdu neoznačujeme ako naloženú.
- Centrálny sklad / expres: pevná cena za dokončený okruh. Typ vozidla, vybavenie a hmotnosť využívajú existujúce triedy (dodávka, 7,5 t, 12 t, ťahač, sklápač). Nevznikla nová trieda 18 t. Zmluvné sklady nemajú vlastný skladový inventár ani reálne teplotné meranie. Sypké zmluvné cykly sú oddelené od ekonomiky existujúcich kameňolomov.

## Ekonomika a tender
Zmluvné okruhy sa evidujú v ekonomike zákaziek vrátane nákladov a kilometrov. Odmena za deň je najmenej pomerná garancia podľa skutočnej dostupnosti počas plánovaných zmien; nejde o bezpodmienečnú rentu. Ak prepravy presiahnu garanciu, nedopláca sa nič. Prípadný doplatok ocení aj čas dostupného vozidla/vodiča bez jazdy v manažérskej kalkulácii. Týždenne jedna faktúra na kontrakt, splatnosť 30 dní; po ukončení záverečné vyúčtovanie. Úhrada, faktoring a vymáhanie fungujú cez existujúci systém; rozpis je priradený ku každému okruhu bez dvojitého účtovania. Výsledok na karte je prevádzkový odhad pred poplatkami financovania a nezaplatenými pohľadávkami.

Nové výberové konania porovnávajú ponúknutú dennú garantovanú sadzbu a spoľahlivosť. Ponuka vyžaduje určenie kapacít, ale nezamyká ich do uzávierky. Pri výhre je kapacita znova overená; neplatná ponuka neaktivuje zmluvu. Sadzby za km/hody/úkon/okruh sa škálujú v rovnakom pomere.

## Migrácia
Podpísané staré zmluvy ostanú v starom režime. Staré výberové konanie s odoslanou ponukou sa dokončí podľa pôvodných pravidiel. Nepodpísané staré ponuky sú nahradené novou burzou. Zostatky, faktúry, priradené vozidlá, kalendár a rozpracované jazdy sa nemenia. Nové zmluvné údaje sú súčasťou ukladania hry.

## v0.39.1 – Obstaranie kapacity
V detaile podpisu, tendra a výmeny kapacity možno kombinovať vlastné vozidlá, nové vozidlo na leasing (s potrebnou nadstavbou alebo kompatibilným novým návesom) a vlastných či agentúrnych vodičov. Výber používa kompatibilné nové dieselové modely a cenovo najvýhodnejšieho predajcu pre model; pri súprave sa zahŕňa kompatibilný náves. Tlačidlo Doplniť chýbajúce zdroje vyplní chýbajúce pozície, no nič nekúpi pred potvrdením. Agentúra účtuje jednorazovo 600 €, resp. 300 € s personalistom, za vodiča; mesačná mzda podľa skupiny VP je 1 250 / 1 400 / 1 550 / 1 750 €. Hráč zostáva zamestnávateľom.

Celý plán sa kontroluje pred záväzkom: hotovosť, nosnosť, výbava, oprávnenia a unikátne pridelenia. Leasing používa rovnakú akontáciu 20 % a 48 splátok ako predajcovia (financovaná istina × 1,065). Zmluva začína po poslednom dodaní objednanej techniky do centrály; objednané zdroje sú už vyhradené. Prvé pristavenie k zákazníkovi sa naďalej simuluje. Pri výmene za aktívneho kontraktu jeho termín zostáva bez zmeny. Pri tendri je plán zatiaľ nezáväzný, všetko sa nakupuje a prijíma až pri výhre po opätovnej kontrole. Na konci alebo pri výpovedi sa kapacity uvoľnia, ale financovanie a pracovné pomery pokračujú; nejde o krátkodobý prenájom.
