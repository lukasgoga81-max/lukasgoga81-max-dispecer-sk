# Ekonomika zákaziek a predajcovia (v0.36.0)
V menu Firma > Ekonomika zákaziek sú samostatné manažérske kalkulácie. Cestná
preprava po prijatí uloží pôvodnú cenu a rozpočet podľa zvoleného vozidla,
posádky a trasy. Skutočný nájazd a čas sa pripisujú pri simulácii. Spotrebované
palivo oceňujeme aktuálnou hernou cenou (nie fyzickou metódou oceňovania skladu).
Mýto, pokuty, opravy, materiál a diéty sú podľa priebehu jazdy. Základná mzda sa
priraďuje za pracovný čas, údržba za km/mth podľa štandardných intervalov,
odpisy a základné poistenie za čas obsadenia. Tieto alokácie nie sú nové platby.
Faktúra sa naďalej uhrádza existujúcim mechanizmom; faktoring, vymáhanie a odpis
pohľadávky sa premietnu do výsledku konkrétnej jazdy aj po jej ukončení.
Pohľadávky splatné v 7/30 dňoch a záväzky projektu sú orientačný prehľad,
nie garantovaný cashflow. Existujúci pohyb na účte a výkaz sa nemenia.

Hodinová stavba eviduje náklady na prácu a súvisiaci presun. Stavebný projekt
využíva existujúce priame náklady projektu, doplnené o presuny, alokácie práce
a techniky a prípadnú pokutu; subdodávky sa počítajú len raz a platia pri
odovzdaní, pri zrušení podľa vykonanej časti. Odhad nedokončených prác používa
rozpočtové subdodávateľské sadzby, existujúce záväzky a aktuálne priradené
náklady; nejde o presný budúci výdavok. Rozpis projektu uvádza dodatočné
priradenia, existujúce priame náklady sú v súhrne. Vlastné nepredané stavby
sú investície, nie stratové zákazky. Ziskovosť vozidiel zahŕňa cestné jazdy a
samostatné presuny; hodinové a projektové práce sa agregujú za zákazku.
Železnica, zimná údržba, prenájom a ďalšie moduly majú doterajšiu evidenciu
vo Financiách, nie nový detail kalkulácie. Staršie záznamy bez merania nie
sú spätne vymyslené; rozbehnuté staršie zákazky majú príznak čiastočných dát.
Posledných 1 000 ukončených jázd a hodinových stavieb sa uchováva v uložení,
projekty sa čítajú z existujúcich projektov.

## Nákup a predajcovia
Dvadsať modelových prevádzok v ôsmich krajoch: pôvodných šesť doplnených v
Senci, Trenčíne, Prešove, Banskej Bystrici, Michalovciach, Poprade, Trnave,
Košiciach, Nitre, Žiline, Lučenci a Humennom. Každý predajca má vlastný
sortiment, násobiteľ ceny a dodaciu lehotu. Cena nadstavby sa upravuje
rovnakým násobiteľom, výsledná cena a doba dodania sú v ponuke aj v nákupe.
Financovanie je 20 % akontácia/48 splátok alebo platba celej ceny.
Predajne, dostupnosť, lehoty a ceny sú fiktívne herné údaje – nejde o
skutočných predajcov ani ponuky. Značky techniky a modely patria vlastníkom.
