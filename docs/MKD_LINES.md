# Pravidelné MKD linky – 0.52.0

> Táto stránka opisuje pôvodnú verziu. Aktuálne rozšírenie 0.60 je zdokumentované v [EXPANSION_060.md](EXPANSION_060.md).

## Herný postup
1. V Zákazky → Medzinárodná získať licenciu Spoločenstva. Kariéra musí odomknúť MKD aj rámcové zmluvy.
2. V Zákazky → MKD linky vybrať jednu zo 16 modelových obojsmerných relácií. Ponuka určuje dva rôzne kompatibilné náklady, cenu oboch smerov, kilometre a osem týždňov trvania.
3. Vybrať existujúci ťahač s vhodným návesom a konkrétneho vodiča CE. Obe jazdy používa tá istá kapacita. Podpis je bez vstupného poplatku; ak je v budúcom termíne kolízia s kalendárom, podpis nie je možný.
4. Od nasledujúceho pondelka 06:00 herného času sa sprístupní odchod tam. V piatok 06:00 sa sprístupní samostatná spätná zákazka. Vypravenie je povolené do 18:00; dodací termín je pevný, odvodený od dĺžky a modelového času trasy. Funguje aj bez zapnutého alebo najatého autodispečera.
5. Základne s parkovaním alebo dielňou možno otvoriť aj v zahraničných mestách po získaní licencie. Zostávajú súčasťou bežnej pobočkovej ekonomiky, bez možnosti regionálneho centra, výroby či zahraničného firemného areálu.

## Účtovanie a turnus
- Osem opakovaných dvojíc, 16 samostatných jázd. Podpísaná cena sa počas trvania nemení; zmluvnú jazdu nemožno znova vyjednať ako spotovú ponuku. Každé doručenie má samostatnú faktúru s 30-dňovou splatnosťou, bežné náklady a štatistiky MKD. Zmeškané vypravenie: 30 % ceny danej jazdy, neskoré doručenie: zrážka 25 % z ceny. Výpoveď: trojnásobok týždennej ceny, nevypísané a nevypravené jazdy sa odstránia; už rozbehnutá jazda sa dokončí.
- Súprava je vyradená zo všeobecnej automatickej burzy (najmä aby sa pred spiatočným nákladom nevrátila naprázdno). Ručná spotová práca medzi turnusmi je možná iba pri splnení kontroly času návratu, kalendára a ostatných pravidiel. Obe jazdy vyžadujú konkrétneho zmluvného vodiča; druhá posádka nie je súčasťou tejto verzie.
- Platný turnus sa uchováva v existujúcom poli contracts s označením mkdRecurring, dvomi nemennými leg šablónami, týždenným kotviacim časom, kurzorom vypísaných slotov, účtovanými tržbami a počítadlami. Uloženie a znovunačítanie nevytvára opakovanú jazdu ani faktúru. Staré zmluvy a prepravy ostávajú bez zmeny.
- Pevné sloty sú zobrazené v existujúcom kalendári. Nové plány nesmú blokovať sloty, medzi nimi zostáva priestor na servis. Pri neočakávanej poruche alebo absencii možno zmeniť zmluvnú kapacitu, ak práve nejazdí.

## Hranice modelu
Fiktívni zákazníci, modelové ceny, dve pevné jazdy za týždeň; zatiaľ bez individuálnej dohody sadzby, štvorručných turnusov či automatickej výmeny vodiča v depe. Kalkulácia pred podpisom predpokladá súpravu v mieste nakládky, skutočný presun a prevádzkové náklady sa účtujú podľa cesty. Nejde o reálne prepravné zmluvy, trasy ani právne sadzby. Výroba, regionálne logistické centrá a stavebné zákazky ostávajú na Slovensku.
