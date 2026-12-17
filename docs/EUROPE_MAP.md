# European Map Expansion – 0.51.0

> Táto stránka opisuje pôvodnú verziu. Aktuálne rozšírenie 0.60 je zdokumentované v [EXPANSION_060.md](EXPANSION_060.md).

## Pokrytie

Herná offline mapa má 324 obchodovateľných miest (151 pôvodných + 173 nových), všetkých 27 hlavných miest členských štátov EU, 982 uzlov a 1 331 obojsmerných hrán. Pribudlo 15 modelových trajektových spojení vrátane Írska, Malty a Cypru; Taliansko, Škandinávia a Pobaltie majú ďalšie spojenia. Použiteľná cestná sieť je model hlavných koridorov, nie kompletné navigačné dáta ani všetky obce. Mapové pokrytie je európsky kontinent a hlavné ostrovné oblasti; zámorské územia, Azory, Madeira a Kanárske ostrovy nie sú súčasťou tejto hernej mapy.

- Nové 1:50m hranice krajín pochádzajú z [Natural Earth – Admin 0 Countries](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_50m_admin_0_countries.geojson), verejná doména. Geometria je orezaná na herný výrez, pobrežie je generalizované; slovenské hranice, kraje, rieky a jazerá pôvodnej mapy zostávajú.
- Nové cesty, priechody, plavebné trasy, približné vzdialenosti, ceny mýta a trvania sú ručne zostavené herné modely. Čísla nie sú navigácia, cestovný poriadok, právny predpis ani aktuálne sadzby. Modelované trajekty neznamenajú potvrdenú aktuálnu dostupnosť konkrétnej služby na trhu.
- Reálna a satelitná vrstva naďalej využívajú externé podklady pri pripojení. Herná sieť funguje offline. Tlačidlá SK a EU prepínajú rozsah; výber mesta presúva mapu na konkrétny bod.
- Všetkých 27 štátov je zapojených do trhu; existujúce nastavené limity vzdialenosti a kompatibility nákladu ostali. Generátor prednostne dopĺňa menej zastúpené štáty; ponuka v konkrétnom štáte nie je garantovaná v každom okamihu.

## Trajektový model

Hrana je rozšírená voliteľným poľom na indexe 7: `{mode:'ferry',minutes,fee,name}`. Cestné hrany pôvodnej mapy majú rovnaký formát ako predtým. Modelová doba zahŕňa odbavenie a plavbu, nepočíta špecifické odchody. Trasa vracia `ferries` s intervalom vzdialenosti a modelovou cenou. V kalkulácii sa odlišuje cestná a vodná vzdialenosť. Počas preplavby sa nespotrebúva nafta, nepridáva opotrebenie, cestný tachometer, mýto ani jazdné minúty vodiča. Plavba sama automaticky nevynuluje limit jazdného času; špecifické zákonné výnimky trajektu nie sú modelované. Poplatok sa účtuje jednorazovo pri nástupe a uložený krok udržiava záznam o úhrade. Neponúkajú sa trajektové ADR zákazky. Prevoz stroja vlastným pojazdom cez more nie je dostupný; použije sa podvalník alebo externé doručenie.

## Kompatibilita

Pôvodných 765 uzlov, 1 029 cestných hrán a 151 miest s ich uzlovými identifikátormi sú pôvodné nezmenené dáta. Nové prvky sa pripájajú na koniec. Prebiehajúce kroky používajú uloženú trasu (vrátane starých krokov bez trajektových polí). Nové jazdy využívajú doplnenú sieť. Sídla firmy a stavebné/materialové zákazky ostávajú v SR; zahraničné pobočky a pravidelné medzinárodné zmluvy sú súčasťou 0.52, multiplayer 0.53.

## Kontroly

Regresné testy: zachovanie historických dát pomocou SHA-256, všetky mestá dosiahnuteľné obojsmerne zo Slovenska, súčet cestných a vodných kilometrov, test obnovy aktívnej plavby po uložení, jednorazové účtovanie, bez opotrebenia a jazdných minút, krajiny na burze, mobilné ovládanie mapy.
