# European Industry Simulator

Pôvodne Dispečer SK. Ekonomická simulácia riadenia dopravných, stavebných a priemyselných spoločností. Vzhľadom pripomína firemný softvér (TMS / fleet manager), so svetlou aj tmavou témou.

- **Účet a firma:** registrácia a prihlásenie (lokálne, heslo PBKDF2), založenie firmy so sídlom v jednom zo 47 miest a štartovacím balíkom
- **Mapa Európy:** 409 miest vrátane všetkých 27 hlavných miest EÚ, hranice Natural Earth, modelové cestné koridory a 19 trajektových spojení. Detailná pôvodná sieť SR, offline mapa, reálna a satelitná vrstva; [pravidlá mapy](docs/EUROPE_MAP.md)
- **Zákazky:** burza prepráv (expres, suchý, plachta, chladený, sypký tovar), prevoz techniky na podvalníku, hodinové stavebné zákazky s rýpadlami a sklápačmi 8x4
- **Vozový park:** osobné autá, dodávky (aj elektrické), nákladné 7,5 t a 12 t s nadstavbami, ťahače, návesy, osemkolky, rýpadlá; servisné intervaly, STK, poruchy
- **Predajcovia a bazár:** nákup v hotovosti alebo leasingom, dodanie do sídla
- **Zamestnanci:** vodiči s oprávneniami B, C1, C, CE a strojníci; 9 h jazdy denne, prestávky, mzdy
- **Železnica – nákladná aj osobná:** samostatná sieť, rušne, vagóny, rušňovodiči, terminály, zákazky a prázdne presuny, faktúry a živá mapa; [podrobnosti](docs/RAILWAY_071.md); vlastná výstavba, zoskupené vagóny a denné osobné linky [0.72](docs/RAILWAY_072.md); grafikon, nákladné kontrakty a rozšírená infraštruktúra [0.73](docs/RAILWAY_073.md)
- **Integrovaná logistika:** vlastné prekladiská, skutočné zásoby, kamiónové a železničné etapy, pravidelné odbery, prenájom a servis vozňov a železničná mechanizácia; [0.74](docs/INTEGRATED_074.md).
- **Zmluvná servisná sieť:** tri modelové siete v SR a Európe, preventívne objednávanie dispečerom, zvoz, oprava, návrat na stavbu a oprava kolízií pri chýbajúcich skladových dieloch.
- **Kontinuita kontraktov a železničné turnusy:** údržba zazmluvnených vozidiel aj počas zmeny, dočasná náhradná kapacita, turnusy rušňovodičov a presuny mechanizácie; [0.75](docs/OPERATIONS_075.md).
- **Financie:** pohyby na účte, palivo, mýto, mzdy, poistenie, leasing, vývoj zostatku, záloha a obnova postupu

Hra je pre jedného hráča a funguje bez internetu. Účty a postup sa ukladajú v zariadení.

Značky a názvy modelov vozidiel patria ich vlastníkom a sú použité len na označenie. Predajne a klienti sú vymyslení. Pred verejným alebo platenom vydaním treba použitie značiek preveriť.

## Stiahnutie

Hotové inštalátory sú na stránke [Releases](../../releases):

- **Windows:** `Dispecer-SK-x.y.z-Setup.exe`
- **Android:** `Dispecer-SK-x.y.z.apk` (Android 8 a novší)

## Štruktúra repozitára

| Priečinok | Obsah |
|---|---|
| `game/` | Samotná hra (HTML, CSS, JavaScript a písma). Spoločná pre všetky platformy. |
| `desktop/` | Windows program (Electron) a inštalátor (electron-builder, NSIS) |
| `android/` | Android aplikácia (Kotlin, WebView, hra beží z assets) |
| `assets/` | Ikona aplikácie |
| `.github/workflows/` | `ci.yml` testy pri každej zmene, `release.yml` zostavenie a vydanie |

Hra sa upravuje **iba v `game/`**. Desktop aj Android si ju pri zostavení skopírujú a doplnia číslo verzie.

## Vývoj

```bash
# Windows / desktop – spustenie a testy
cd desktop
npm install
npm start
npm test

# Android – v Android Studio otvor priečinok android/ (JDK 17)
```

Hru vieš skúšať aj priamo v prehliadači: otvor `game/index.html`.

## Aktualizácie

Hra sa inštaluje raz. Ďalšie verzie prichádzajú ako **podpísané balíky aktualizácie** (`.dsk`) z verejného repozitára [dispecer-sk-aktualizacie](https://github.com/lukasgoga81-max/dispecer-sk-aktualizacie):

- pri spustení hra overí novú verziu a po potvrdení ju stiahne, overí podpis (ECDSA P-256) a nainštaluje,
- bez internetu: Nastavenia → Aktualizácie → Otvoriť súbor aktualizácie (.dsk), na Windows stačí na súbor dvakrát kliknúť,
- súbor `SHELL_VERSION` určuje verziu samotného programu; keď sa zmení, hra hráča vyzve na nový inštalátor.

Tajomstvá v repozitári: `UPDATE_SIGNING_KEY` (súkromný kľúč na podpis), `UPDATES_TOKEN` (zápis do verejného repozitára), `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`. Verejný kľúč je v `desktop/src/update-key.pem` a v `android/.../GameFiles.kt`.

## Steam

Pozri [docs/STEAM_SK.md](docs/STEAM_SK.md).

## Vydanie novej verzie

1. Do `game/js/changelog.js` dopíš novú verziu a čo je nové.
2. Actions → Vydanie → Run workflow → číslo verzie.
3. Workflow zostaví inštalátor, APK a podpísaný balík aktualizácie a zverejní ich. Hráčom sa nová verzia ponúkne sama.

## Podpis Android aplikácie

Aby sa nová verzia APK dala nainštalovať cez starú (bez straty postupu), musí byť každé vydanie podpísané tým istým kľúčom. Kľúč patrí do **Settings → Secrets and variables → Actions**:

| Secret | Obsah |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | súbor `.jks` zakódovaný v base64 |
| `ANDROID_KEYSTORE_PASSWORD` | heslo k súboru aj ku kľúču (názov kľúča je `dispecer-sk`) |

Kľúč ani heslá nikdy nepatria do gitu. Bez nich sa APK podpíše dočasným kľúčom a aktualizácia cez staršiu verziu nepôjde.

## Plán

- [x] 0.50.0 – nová herná identita, výber podnikateľského profilu, štart s vlastnou materiálovou prevádzkou
- [x] 0.51.0 – mapa všetkých 27 štátov EÚ, nové logistické mestá a trajekty
- [x] 0.52 – pravidelné medzinárodné kontrakty, spiatočné náklady a zahraničné základne ([model](docs/MKD_LINES.md))
- [ ] 0.53 – multiplayerový trh: implementácia odložená bez nasadenia; len dobrovoľný bezplatný pilot v budúcnosti ([online trh](docs/ONLINE_MARKET.md))
- [x] 0.60 – spoločná offline expanzia: regionálne, školské, diaľkové a zájazdové autobusy, stanice a depá, hustejšia mapa EÚ, pravidelné MKD a 3D areály ([pravidlá 0.60](docs/EXPANSION_060.md))
- [x] 0.54 – offline mestská autobusová doprava, samostatný podnikateľský štart, linky a vodiči D ([MHD](docs/PASSENGER.md))
- [ ] 0.55–0.56 – prímestská, medzimestská, diaľková a zájazdová autobusová doprava
- [ ] Neskôr – plnohodnotná železničná a letecká doprava

Interné ID, úložisko, aktualizačný repozitár a formát zálohy ostávajú kompatibilné s Dispečer SK. Samotné UI sa premenuje aj cez hernú aktualizáciu .dsk; natívny názov v Androide sa zmení až po inštalácii APK a názov existujúceho Windows inštalátora/skratiek ostáva kvôli kompatibilite.

- [x] 0.49.0 – vlastné zásobovanie, presuny medzi pobočkami, automatické pravidlá, predaj s dopravou, výrobné vozidlá
- [x] 0.48.0 – prepínateľné areály pobočiek, výrobné linky, zásobovanie a rámcové ceny, animovaná priemyselná 3D zóna

- [x] 0.47.0 – technologické etapy stavieb, špecializované čaty, nasadenie skutočnej techniky a voliteľná úsporná automatika
- [x] 0.46.1 – presné konflikty rezervácií pri nasadení sklápačov

- [x] 0.46.0 – špeciálna mechanizácia, externé požičovne, modelový výkon, pracovné príslušenstvo a investičné porovnanie
- [x] 0.45.0 – pracovné zmeny, zastupovanie, ekonóm, delegovanie subdodávok a vlastných čiat s finančnými limitmi
- [x] 0.44.0 – ekonomika stavieb, plán realizácie, marža, rezerva, kontrola subdodávok
- [x] 0.43.2 – náhradné zmluvné vozidlo pri servise, aj v nepretržitej prevádzke
- [x] 0.43.1 – servis zmluvnej flotily medzi zmenami, dielenské výjazdy a vozidlá oddelene
- [x] 0.43.0 – stavebná divízia, vlastné čaty a porovnanie realizácie
- [x] 0.42.5 – návrat na servis bez cyklickej blokácie, mobilné dielne, pneuservis a odťahové vozidlá

- [x] 0.1 – hra pre jedného hráča, Windows a Android
- [x] 0.2 – profesionálny vzhľad, účty, skutočná mapa SK, reálne vozidlá, stavby a prevoz techniky
- [x] 0.29.5 – stavby: vozidlá podľa typu, zadanie počas jazdy
- [x] 0.29.4 – oprava prepínača Auto / Ručne
- [x] 0.29.3 – autodispečer v zahraničí, výber áut Auto / Ručne
- [x] 0.29.2 – inzeráty v nábore na všetky pozície
- [x] 0.29.1 – rámcová zmluva jazdí so stálym vodičom auta
- [x] 0.29 – oprava úveru, záväzné rámcové zmluvy, stály vodič, kancelária a dielňa
- [x] 0.28 – príprava na Steam (Steamworks, bez satelitu, podklady na stránku, rotácia kľúča)
- [x] 0.27 – trh s naftou a firemná nádrž, výstavba vlastnými strojmi, kúpa konkurentov
- [x] 0.26 – interaktívny návod, kampaň s 5 kapitolami a odmenami
- [x] 0.25 – povahy vodičov, obľúbené vozidlo, dôchodok, vodič mesiaca
- [x] 0.24 – zvuk, generatívna hudba, noc a počasie na mape aj v 3D
- [x] 0.23 – firemný areál v 3D s budovami a úrovňami, regionálne centrá
- [x] 0.22 – 3D stavenisko s animáciami podľa postupu prác
- [x] 0.21 – 3D modely techniky (menu, detail, mapa)
- [x] 0.20 – reálna (OpenStreetMap) a satelitná (Sentinel-2) mapa
- [x] 0.19 – systémové upozornenia (PC aj Android), polep vozidiel, príručka
- [x] 0.18 – body vodičov, pracovné úrazy, odmeny, 13. plat, firemná akcia, školiace stredisko
- [x] 0.17 – dvojposádka, sezónne špičky, sklad a zberná služba, železnica, elektrické a LNG ťahače
- [x] 0.16 – splatnosť faktúr, faktoring, vymáhanie, vyjednávanie ceny, palivové karty, fixácia nafty
- [x] 0.15 – kariéra: 5 úrovní firmy, ciele, postupné odomykanie, voľná hra
- [x] 0.14 – udalosti s rozhodnutím (11 druhov), pozastavenie hry, frekvencia v nastaveniach
- [x] 0.13 – štatistiky (vozidlá, ľudia, druhy zákaziek, trasy), vyváženie ekonomiky, autoúdržba
- [x] 0.12 – autodispečer, výber najlepšieho vozidla, ročná závierka, obtiažnosť
- [x] 0.11 – mobilné rozhranie, online účet (Supabase) so synchronizáciou postupu PC ↔ mobil
- [x] 0.10 – mapa strednej Európy, 76 slovenských miest, vlastná cestná sieť SK, medzinárodná kamiónová doprava, licencia Spoločenstva, diéty, mýto podľa štátov
- [x] 0.9 – nakladače, buldozéry, valce, mobilné žeriavy, prenájom techniky, sezónnosť, zimná údržba ciest
- [x] 0.8 – pobočky a parkovné, výberové konania veľkých odberateľov, konkurencia a rebríček, poistenie
- [x] 0.7 – počasie, dopravné udalosti a nehody, daň z príjmov, výkaz ziskov a strát, sprievodca
- [x] 0.6 – rámcové zmluvy, ADR, školenia, spokojnosť zamestnancov, dovolenky a PN
- [x] 0.5 – banka, stavebné projekty (klienti, verejné obstarávanie, vlastné stavby), subdodávky
- [x] 0.4.1 – oprava klikania, tankovanie, mýto po úsekoch, dielňa a pneuservis, náklady
- [x] 0.4 – aktualizácie bez reinštalácie, uloženie do súborov, úspechy, príprava na Steam
- [x] 0.3 – spustenie ako hra: úvodná obrazovka s načítavaním, celá obrazovka (Windows F11 / Alt+Enter, Android bez líšt)
- [x] Mapa všetkých členských štátov EÚ (európske kontinentálne a hlavné ostrovné oblasti)
- [ ] Multiplayer: účty, spoločná burza zákaziek, chat

### Záloha na Androide (od 0.49.3)

V nastaveniach hry vyber **Stiahnuť zálohu**. Systémový výber dokumentu umožní zvoliť priečinok (napr. Stiahnuté súbory) a uložiť súbor JSON. Hra potvrdí uloženie až po úspešnom zápise. Ak sa simulácia pozastavila pre chybu, nový export obsahuje aj diagnostiku poslednej zachytenej chyby pre danú hru. Na prechod zo staršej Android aplikácie treba nainštalovať nové APK cez pôvodnú aplikáciu, nie ju odinštalovať.
