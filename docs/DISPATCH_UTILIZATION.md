# Dispečing – vyťaženie (v0.37)

V **Dispečing → Vyťaženie** vyberte voľné vozidlo. Prehľad odporúča najviac päť aktuálnych bežných prepráv, ktoré spĺňajú nastavené limity a časovú rezervu, aj keď je automatické prideľovanie vypnuté. Dôvody vyradenia sú zoskupené podľa prvého zisteného obmedzenia. Kliknutím na ponuku otvoríte bežný dialóg zákazky s predvybraným vozidlom a vodičom; prijatie opätovne overí dostupnosť. Návrh nie je rezervácia ani garancia termínu.

## Stratégie
- **Zisk za hodinu**: odhad ekonomickej marže / odhad trvania (najmenej 1 hodina).
- **Menej prázdnych km**: predchádzajúce skóre × (0,25 + 0,75 × podiel naložených kilometrov). Stále platí minimálny zisk a horný limit prázdnej jazdy.
- Od 48 hodín pred servisom v centrále, ak je vozidlo mimo centrály, majú vhodné platené návraty prednosť. Naďalej možno použiť nezápornú nižšiu maržu a limit do 150 km na nakládku, ak bežný limit je nižší. Úspora návratu je odhad vzdialenosti a paliva, nie účtovný príjem. Bez vhodného nákladu sa použije posledný odhadovaný bezpečný odchod.
- Zahraničný núdzový režim zostáva: širší okruh, nižší nezáporný zisk a po 4 hodinách bez práce prázdny návrat. Rešpektuje vypnuté medzinárodné zákazky.
- Automatika prepočítava kandidátov každých 30 herných minút, porovnáva všetky vhodné dvojice, zoradí ich a postupne prideľuje. Nejde o globálne viacdňové plánovanie; ďalšie ponuky ani presné časy nie sú zaručené. Pred pridelením sa znova kontrolujú vodič, rezervácie, stav vozidla, ponuka a návrat. Špeciálne prepravy a materiálové jazdy projektov zostávajú v príslušných moduloch.
- Rezervovaná jazda, ktorá pri nástupe ohrozí záväzný návrat do centrály, zlyhá s vysvetlením namiesto nekonečného čakania. Ešte platná ponuka sa vráti na burzu.

## Merané ukazovatele
Súčet skutočných naložených/prázdnych kilometrov pre dokončené cestné zákazky a samostatné presuny aktuálnej flotily za 7/30 herných dní (podľa dátumu ukončenia). Podiel = naložené / (naložené + prázdne). Výsledok je ekonomický zisk vrátane nákladov a prípadného faktoringu/odpisu, nie nový pohyb peňazí. Nedokončené jazdy, predané vozidlá, stavby, presuny strojov, železnica a čiastočné záznamy sa nemiešajú do ukazovateľa. Bez nameraných dát sa podiel nezobrazuje; zdrojová história má strop 1 000 záznamov.

Staršie uloženia bez voľby stratégie používajú zisk za hodinu. Nové hry predvolia menší podiel prázdnych km. Nastavenie sa ukladá; prehľad nevyžaduje migráciu ekonomiky.
