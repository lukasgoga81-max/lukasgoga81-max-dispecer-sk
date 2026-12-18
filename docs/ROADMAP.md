# European Industry Simulator – plán vývoja

Priorita: realistické riadenie stavebnej dopravy, funkčná mobilná verzia, kompatibilita uložených hier.

## v0.32 – Stavebné projekty 2.0
- Výkon rýpadiel podľa typu, objemy voľne loženej zeminy, zásoba, kapacita a nosnosť sklápačov.
- Nakládka, vývoz, vykládka, návrat, prestoje, odpočinok, kilometre a palivo.
- Pracovné režimy a víkendy; odhad kapacity a termínu. Subdodávky bez úhrady pred dokončením projektu.
- 3D zodpovedá bilancii a cyklom na stavbe; modelové vzdialenosti a sadzby.
- Rozpracované staré projekty zachovávajú pôvodný postup.

## v0.33 – Kameňolomy a materiálové hospodárstvo
- Kameňolomy, štrkovne, obaľovne, úložiská zeminy a recyklačné dvory na mape; betonárne po zavedení domiešavačov.
- Výber zdroja a cieľa, sortiment a herné ceny, vzdialenosti, kapacita nakládky, váženie a fronty.
- Vlastná prevádzka: skladové zásoby, príjem, spracovanie, výdaj, predaj a náklady.
- Prepojenie nákupu/dovozu materiálu a vývozu zeminy s projektmi; zachovanie starých zmlúv.

## v0.34 – Dispečerský kalendár
Implementácia: [používateľský návod a pravidlá](DISPATCH_CALENDAR.md).
- Denné a týždenné plánovanie vodičov, súprav, strojov, stavieb a presunov.
- Budúce rezervácie a konflikty, presun plánu pri poruche alebo omeškaní.
- Prehľad dostupnosti a termínov, jednoduché mobilné ovládanie.

## v0.35 – Servis a životný cyklus techniky
Implementácia: [dielňa a obchodní partneri](WORKSHOP.md).
- Plánovaná údržba podľa kilometrov/motohodín, komponenty a pneumatiky.
- Poruchovosť, odstávky, plánovanie servisných kapacít a výmena strojov.
- Náklady techniky a evidencia histórie.

## v0.36 – Ekonomika zákaziek a regionálni predajcovia
Implementácia: [kalkulácie a nákup techniky](JOB_ECONOMY.md).
- Kalkulácia pred prijatím zákazky; náklady a výnosy vlastnej techniky aj subdodávok.
- Ziskovosť zákazky, vozidla a firmy, cashflow, záväzky a pohľadávky.
- Porovnanie plánu so skutočnosťou a upozornenia na stratové projekty.

## v0.37 – Inteligentný dispečing a vyťaženie flotily
Implementácia: [odporúčania a merané vyťaženie](DISPATCH_UTILIZATION.md).
- Porovnanie dvojíc vozidlo – náklad, voľba stratégie zisku alebo vyťaženia.
- Odporúčania aj v ručnom režime, dôvody vyradenia, prechod na potvrdenie so zvoleným vozidlom a vodičom.
- Cestné kilometre s nákladom a bez nákladu podľa vozidla, 7/30 dní.
- Návrat na servis a riešenie neuskutočniteľných rezervácií.

## v0.38 – Cargo Pack
Implementácia: [rozšírenie burzy a katalógu](CARGO_PACK.md).
- 142 druhov tovaru v 14 kategóriách, 120 nových položiek.
- 108 vnútroštátnych a 72 medzinárodných ponúk pri štarte, pružná kapacita podľa flotily.
- Výber tovaru podľa sezóny, trasy a výbavy flotily; export, import a prepravy medzi zahraničnými štátmi.
- Filtre a stránkovanie, zachovanie uložených rozpracovaných objednávok.

## v0.39 – Contract & Logistics Expansion
Implementácia: [zmluvná flotila a logistika](CONTRACT_LOGISTICS.md).
- Dlhodobé kontrakty s vyhradenou kapacitou, pracovnými zmenami a garantovanou dostupnosťou.
- Automobilky, logistické sklady, distribučné okruhy, viaceré vykládky a vratné obaly.
- Hodinové, kilometrové a okruhové účtovanie, týždenné faktúry, výberové konania.
- Kalendár, náhradné vozidlo a vodiči, servis a kompatibilita pôvodných zmlúv.

## Podmienky vydania
Každú verziu samostatne otestovať: simulačné invarianty, migrácia uložených hier,
mobilné/desktopové UI, regresné testy, Android/Windows build a kontrola podpísaného
aktualizačného balíka. Zverejniť po úspešnej kontrole; nevydávať neoverené zmeny.

## v0.39.1 – Obstaranie zmluvnej kapacity
- Integrovaný leasing vhodných vozidiel a návesov, agentúrny nábor na každú chýbajúcu zmenu, kalkulácia hotovosti a mesačných záväzkov. Tender obstaráva až po výhre. Existujúca flotila, účtovníctvo, dodanie a mzdy sa používajú bez duplicitných platieb. Pozri [pravidlá](CONTRACT_LOGISTICS.md).

## v0.40.0 – Subdodávatelia 2.0
- 12 fiktívnych regionálnych partnerov, porovnateľné ponuky ceny a harmonogramu, 3 kolá protinávrhov, ochrana minimálnej obchodnej ceny; zmluvná cena je fixná po potvrdení, úhrada pri odovzdaní projektu.
- Vopred možno rezervovať dokončovaciu partiu, ktorá začne až po pripravení stavby a po lehote nástupu. Platnosť dohodnutej ponuky 3 herné dni; zmena rozsahu ju zneplatní. Kapacita partie je rezervovaná až do vykonania fázy (nie do úhrady).
- Dôvera a história od úhrady, zľava za spoluprácu, odporúčanie súkromných zákaziek po 3 úspešných uhradených subdodávkach a dôvere 70 %. Partner má modelový 5 % rozdiel z pôvodnej hodnoty; zákazka sa nesmie poslať späť rovnakému partnerovi ako subdodávka. Najviac 3 otvorené odporúčania, 14-dňová frekvencia na partnera. Staré záväzky sa nepreceňujú ani nepripisujú fiktívnym firmám.

## 0.41.0 – Verejné zákazky a trvalá herná infraštruktúra
- Dostupné vozidlá bez kapacít zmluvnej flotily a rezervácií na stavbe.
- Čiastková fakturácia podľa postupu, 30-dňové pohľadávky, záverečné vyúčtovanie. Dodatky na nové práce a termín; herný limit 20 % a 30 dní, nie zákonné pravidlo.
- Dokončené úseky cestnej infraštruktúry sa ukladajú v konkrétnej hre, zobrazujú na mape a menia výber a čas trasy. Herné úseky a geometria modelové.


## v0.50 – Identita a podnikateľský profil
- Vybrať kuriérsku službu, nákladnú dopravu, stavebnú spoločnosť, materiálovú prevádzku alebo univerzálnu firmu. Profil určuje zdroje, kapitál a úvodné odporúčania, nebráni diverzifikácii. Materiálový štart založí vlastný kameňolom v sídle firmy prostredníctvom existujúcej investičnej transakcie.
- Zachovať formát uloženia, lokálne účty, cloudové ID, podpisy a aktualizačné kanály; nerozdelíme existujúcu aplikáciu na novú inštaláciu.
- Pôvodný hráč sa migruje na univerzálny profil bez zmeny kapitálu, flotily, prevádzok alebo záväzkov.
- Nezverejňovať novú verziu pred prechodom regresií a úspešným zostavením.

## v0.51 – European Map Expansion
- 324 miest, všetkých 27 hlavných miest EÚ, 982 uzlov a 1 331 hrán (vrátane 15 modelových trajektov).
- Mapa celej EÚ s rýchlym výberom mesta; herná, reálna a satelitná vrstva. Nové trasy, krajiny, odhadované mýto a regionálna burza.
- Trajektové poplatky, čas, oddelenie kilometrov od tachometra a bezpečné uloženie počas plavby. Zachované pôvodné mestá, uzly, hrany aj aktívne trasy.
- Podrobnosti a hranice simulácie: [EUROPE_MAP.md](EUROPE_MAP.md).

## v0.52 – Pravidelné MKD linky
- 16 obojsmerných modelových relácií; 8 týždňov, pondelok/piatok, pevné termíny, zmluvná súprava a vodič, faktúry a pokuty.
- Dopravné základne a servisné pobočky v zahraničí, po získaní licencie. [Podrobnosti](MKD_LINES.md).

## v0.54 – Mestská autobusová doprava (offline)
- Tri modelové autobusy (8/12/18 m), herná licencia, vodiči skupiny D, 16 mestských okruhov, ranná a popoludňajšia zmena, obsadenosť, tržby z lístkov a verejnej objednávky, palivo, servis, účtovníctvo a história.
- Samostatný autobusový štart, možnosť pridať MHD do existujúcej firmy, žiadny povinný cloud. [Model a limity](PASSENGER.md).

## v0.60 – spoločná integrácia 0.55 až 0.60 (offline)
- 0.55/0.56: 95 autobusových okruhov, 6 modelov, tender, individuálny cestovný poriadok, 30-dňový prenájom, medzinárodné turnusy a jednorazové zájazdy.
- 0.57: vlastné autobusové depá a stanice s výstavbou, údržbou a ekonomickými účinkami.
- 0.58: 53 nových miest a 103 modelových cestných spojení, 377 miest a všetky 27 členské štáty.
- 0.59: 43 pravidelných MKD relácií; 2/4 jazdy týždenne, 8/12 týždňov, príplatok podľa reputácie, zahraničné logistické centrá.
- 0.60: pôvodná geometria šiestich autobusov, znázornenie autobusov a nové 3D objekty v areáloch, orientačné polohy v mape.
- Podrobnosti a hranice simulácie: [EXPANSION_060.md](EXPANSION_060.md).

## v0.71 – nákladná železnica (offline)
- Samostatný štartovací profil, dva rušne, tri typy vagónov, rušňovodiči, burza a prázdne presuny, faktúry, samostatný modelový graf a pohyb súprav na mape.
- Podrobnosti a hranice simulácie: [RAILWAY_071.md](RAILWAY_071.md).

- Zmluvná servisná sieť a oprava kalendárových kolízií: [SERVICE_NETWORK.md](SERVICE_NETWORK.md).

## Navrhovaná ďalšia expanzia
- **0.53 – Multiplayer (odložené, nulový rozpočet; bez aktívneho servera):** serverové vlastníctvo peňazí, objednávok, zásob a kontraktov; transakcie s rezerváciou, idempotenciou a auditom. Oddelené offline, testovacie a online uloženia. Prístupová kontrola a serverový čas, nie dôvera v klientsky stav. Spoločná burza, protinávrhy cien, subdodávky, prevod tovaru a platba po splnení.
- **Neskôr – pravidelné nákladné železničné kontrakty a letectvo:** samostatná infraštruktúra, flotila, rezervácie a ekonomika, prepojené obchodné reťazce.

Herný engine ostáva spoločný pre Windows a Android. Žiadne vyššie odvetvie sa neoznačí ako dostupné, kým sa nedá reálne hrať.

## v0.72 – výstavba železníc a osobné vlaky
- [x] Sekcie železničného dispečingu, zoskupené vagóny, filtre a stránkovanie.
- [x] Vlastné stanice a nové modelové trate s časovanou výstavbou a napojením do grafu.
- [x] Osobné vozne, jednorazové spoje a denná linka striedavo z oboch konečných staníc.

## v0.73 – Pokročilá železničná prevádzka
- Grafikon, rezervácie traťových úsekov a zdvojkoľajnenie.
- Viaczastávkové osobné linky, motorové/elektrické jednotky, lôžkové a jedálenské vozne.
- Dlhodobé nákladné kontrakty a intermodálne cestné subdodávky.
- Vlastné stavebné čaty, depá, modernizácia staníc.
- [Pravidlá a zjednodušenia simulácie](RAILWAY_073.md).

## v0.74 – Integrovaná logistika
- Vlastné terminály, skladové kapacity a manipulačná technika.
- Kombinovaná doprava zo skutočných zásob cez vlastný cestný dispečing a železnicu, pravidelné materiálové kontrakty.
- Prenájmy, údržba vozňov, šablóny súprav a posun, presuny rušňovodičov.
- Železničné stavebné zákazky a špecializované 3D stroje.
- [Prevádzkové pravidlá a hranice simulácie](INTEGRATED_074.md).

## v0.75 – Kontinuita kontraktov a turnusy
- Servis a pneuservis zazmluvnených vozidiel, dočasné náhradné kapacity vo všetkých zmenových režimoch aj MKD.
- Reálny návrat na plánovaný servis a dostupnosť zmluvnej servisnej siete aj pre MKD.
- Železničné turnusy s viacerými rušňovodičmi, nastaviteľný interval, automatické presuny a údržba.
- Presun železničnej mechanizácie medzi terminálmi a prevádzkové náklady liniek.
- [Prevádzkové pravidlá a hranice simulácie](OPERATIONS_075.md).

## v0.76 – Súbežné stavebné práce
- Výstavba po desiatich modelových pracovných úsekoch, bez čakania na dokončenie celej predchádzajúcej fázy.
- Pripravenosť závisí od skutočne vykonanej práce predchádzajúcich fáz (výkop, odvoz, dodávka materiálu). Materiál na ceste sa nepočíta ako dodaný.
- Vlastná čata a subdodávatelia nesmú prekročiť uvoľnený podiel stavebných prác. Pri dosiahnutí limitu čakajú a automaticky pokračujú po uvoľnení ďalšieho úseku.
- Ide o modelový podiel celkovej stavebnej práce, nie o geodetické členenie stavby; technologické poradie existujúcich etáp zostáva nezmenené. Staré uloženia sa nepreceňujú ani neresetujú.

## v0.77 – Stavebníctvo a výrobná logistika 2.0
- Na vlastnej čate v etape betonáže je voliteľný režim dodávok v m³. Staré kariéry a zjednodušený režim zostávajú použiteľné.
- Regionálne modelové betonárne a vlastné linky, zásobovanie podľa pripravených úsekov, objednávka dávky, čas výroby podľa priepustnosti linky, rezervácia surovín a školeného vodiča, zmluvná cena tam, kde existuje dostupný kontrakt. Automatika používa iba existujúcu vhodnú flotilu a aktívneho dispečera.
- Modelová hustota 2,35 t/m³, limit čerstvosti 150 herných minút; nejde o technickú normu. Prebytočný alebo oneskorený betón je odpad. Termíny sú odhady, nie garantované sloty.
- Viac strojov: až štyri na etapu; individuálna rezervácia, náklady, uvoľnenie, servis a zobrazenie v 3D. V 3D ide o schematické rozmiestnenie reálnych herných aktív, nie fyzikálnu simuláciu čerpania.

## v0.81 – Automatické zásobovanie výroby a skladov
- Vlastné materiálové sklady v centrále aj na pobočkách používajú pravidlá zásobovania rovnako ako výrobné prevádzky. Každých 15 herných minút zásobovač preverí voľnú zásobu, prichádzajúce dodávky, otvorenie prevádzky, dostupnosť dodávateľa a kapacitu skladu vrátane rozšírenia.
- Voliteľný limit celkového nákladu jednej objednávky (materiál + doprava). Pri vlastnej doprave ide o odhad, skutočné náklady sa môžu líšiť. Nula zachová pôvodný režim bez limitu.
- Režim iba platná dodávateľská zmluva alebo vlastná prevádzka; bez automatického nákupu za nezmluvnú cenu. Výber dopravcu sa automaticky nemení. Pravidlá bez nových parametrov zachovávajú pôvodné chovanie.
- Stav poslednej kontroly a posledný odber sú viditeľné pri materiáli aj v dialógu, bez duplicitnej rezervácie dodávky. Bez servera a platených služieb.

## v0.82 – Start & Grow
- Lokálny trh od úrovne 1: šesť modelových stabilných zákazníkov v regióne sídla na Slovensku, dopyty do 120 km, vyjednávanie existujúcim mechanizmom, reálne nasadenie vozidla, vodiča, faktúra a termín. Po oslovení vznikajú ďalšie dopyty každých 6 herných hodín podľa kapacity. Klient má vlastnú dôveru, históriu a obmedzenie frekvencie ponúk; dva včasné odbery a dôvera aspoň 65 % umožnia týždňovú zmluvu so súčasnými rezerváciami a pokutami. Bežné väčšie kontrakty zostávajú viazané na kariérne pravidlá.
- Prenájom cestných vozidiel a prípojných vozidiel z modelového bazáru na 7/14/30 dní. Nájom sa platí dopredu, trvá od dodania; po termíne sa účtuje každý začatý deň. Nepatrí do hodnoty majetku, nemožno ho predať, prenechať do pravidelnej zmluvy ani vypraviť na novú zákazku po expirácii; prípustný je návrat do sídla. Odkúpenie len pri odpojenej voľnej technike v sídle; zľava 25 % nájomného do 10 % pôvodnej ceny. Leasing jazdených cestných vozidiel zachováva 48 splátok.
- Výhľad hotovosti 7/14/30 dní: známe mzdy, splátky, poistenie, areál a pobočky, otvorené faktúry podľa splatnosti. Odhad bez inkasa aj pri inkase; nepredpovedá budúce zákazky, pohonné hmoty, opravy, investície ani dane. Žiadne nové automatické nákupy ani zmena starej kariéry.

## v0.83 – Small Business Expansion
- Nová sekcia Zákazky → Malé zákazky aj prístup z Prehľadu. 15 typov dopytov, nezávislé od úrovne kariéry. Najskôr oslovenie, obchodná ponuka (65–135 % orientačnej ceny, materiálová cena aspoň v nákupnej hodnote), potom potvrdenie nasadenia pred expiráciou. Jeden dopyt druhu a základne za 24 herných hodín. Fiktívna offline konkurencia hodnotí cenu, reputáciu, dostupnosť a odhad nástupu. Neúspešná ponuka sa uzavrie bez platby; výhra sama nerezervuje majetok ani neúčtuje peniaze.
- Práce pre stavebné firmy: jedna jednotka, 1–2 dni, výkop/terén/odvoz/demolácia. Vývoz zeminy za tonu a stavebnej sute za jazdu využívajú skutočnú cestnú prepravu zákazníkovho nákladu, bez nákupu materiálu. Hodinové účtovanie podľa skutočnej práce, pri prenájme s obsluhou denná ponuka vyjadrená ekvivalentnou hodinovou sadzbou; čiastočná zmena sa účtuje pomerne. Mikroprojekty: zemné práce a odvoz v m³ cez existujúce stavebné fázy, záloha 30 %, zvyšok po odovzdaní; nejde o celé rodinné domy ani fyzikálnu demoláciu.
- Súkromný predaj kameniva, piesku a betónu: dodávateľ musí existovať v krajine do 120 km (betón do 45 km), zásoby a výroba sa rezervujú existujúcim dispečingom, materiál sa platí pri nakládke; predajná cena za tonu alebo dávku/jazdu, faktúra pri odovzdaní, betón po hernom limite čerstvosti nemá tržbu. Potrebný sklápač alebo autodomiešavač a vodič; nepredstiera nové materiálové areály v zahraničí.
- Vlastný stroj bez strojníka: prenájom 2 dni, možnosť predĺžiť o 1–3 dni, pôvodná denná sadzba, opotrebenie a platba po dokončení dňa, konflikt s kalendárom odmietnutý. So strojníkom ide o skutočnú existujúcu stavbu s možnosťou predĺžiť o 1–3 pracovné dni za rovnakú sadzbu a pri voľnom kalendári. Starý prenájom ostáva nezmenený.
- Rozšírenie kontaktov na všetky 27 krajín cez existujúce sídlo a základne. História a dôvera samostatná podľa základne; existujúce HQ kľúče sa zachovajú. Vnútroštátne regionálne trasy do 120 km; pri nedostatku blízkych modelovaných miest môže byť cieľ virtuálne okolie mesta (16 km, nie reálna adresa). Licenčné požiadavky existujúcich zahraničných základní sa nemenia. Všetky ceny a konkurencia sú herné, nie reálne údaje.


## 0.84.0 – Kompletné regionálne stavebné zákazky

- Šesť typov malých stavieb, od úrovne 1, s fázami výkopu, odvozu, dovozu a stavebných prác. Položková kalkulácia (vlastná, zmiešaná, subdodávky), marža a rezerva; jeden modelový dodatok pred nasadením dotknutých fáz.
- Nový štart malej stavebnej firmy, malé sklápače, ľahký prepravník, minirýpadlo, valec a dumper; kontrola nosnosti a rezervácií.
- Kompaktná čata, agentúrni pracovníci platení vopred na 7/14/30 dní, výkaz práce a bezpečné uvoľnenie pri vypršaní zmluvy. Sklad náradia pri vlastnej základni, 3D a 15 % úspora samotnej prevádzky čaty.
- Nákup modelového materiálu pri miestnom predajcovi, ak vhodná herná prevádzka neexistuje. Modelové dávky, sadzby, nosnosti a technológie; nepredstavujú skutočný cenník alebo legislatívu.
