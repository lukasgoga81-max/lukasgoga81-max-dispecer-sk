# Dispečer SK – plán vývoja SP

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
