# EIS 0.54 – mestská autobusová doprava (offline)

> Táto stránka opisuje pôvodnú verziu. Aktuálne rozšírenie 0.60 je zdokumentované v [EXPANSION_060.md](EXPANSION_060.md).

Hra nevyžaduje internet, server ani platenú službu. Multiplayer je odložený a
bez konfigurácie servera skrytý v navigácii.

## Hrateľný rozsah
- Zakladanie autobusovej spoločnosti: 360 000 € na normálnej obtiažnosti,
  jednorazová herná licencia 8 000 €, 12-metrový autobus za 125 000 € a dvaja
  vodiči po 1 000 € za nábor. Čistý štartovací kapitál 225 000 €.
- Existujúca firma môže otvoriť MHD po zakúpení hernej licencie, bez zmeny
  majetku alebo darovania autobusu. Potrebuje základňu v krajskom meste SR.
- 3 modelové vozidlá: 8 m, 12 m, 18 m. Kapacita 34, 85 a 135 cestujúcich.
- 16 fiktívnych modelových okruhov: dva v každom z ôsmich krajských miest.
  Odchody každú hodinu, 6:00–13:00; voliteľne druhý vodič 14:00–21:00.
  Okruh vracia autobus do východiskovej zastávky, trvá 40–50 minút.
- Nákup a predaj autobusu, prijatie a prepustenie vodiča D. Jedna aktívna linka
  na autobus; vodič má najviac jednu zmenu za deň. Rezervácie sú trvalé až do
  ukončenia linky, aktuálny spoj sa musí najprv dokončiť.
- Obsadenosť podľa kapacity, pracovných dní, špičky a malej náhodnej odchýlky.
  Tržby z lístkov a modelovej objednávky na kilometer, palivo podľa spotreby,
  priebežné mzdy a poistné. Údržba po kilometroch trvá štyri herné hodiny.
  Nedostupné vozidlo znamená pokutu za nevypravený spoj.
- Tržby a náklady patria do spoločnej firemnej účtovnej knihy.
  Mesačný súhrn a posledných 30 herných kalendárnych dní nezávisia od
  600-položkového detailného denníka. Zo starých uložených hier sa dá spätne
  obnoviť iba známy detailný denník. Autobusy prispievajú do majetku,
  odpisov a kariérnych cieľov; úroveň medzinárodnej spoločnosti bude
  pri čisto autobusovej firme vyžadovať neskoršie diaľkové linky.

## Hranice modelu
Nejde o skutočné cestovné poriadky, licenčné predpisy, názvy zastávok, reálne
tarify ani GPS trasy. Zatiaľ neexistuje 3D model autobusu alebo jeho pohyb po
jednotlivých mestských uliciach; jednotlivé okruhy sú simulačné jazdy.
Autobusový park a špecializovaní vodiči majú vlastný podmodul MHD. Prímestské,
medzimestské, diaľkové, zájazdové a medzinárodné autobusové linky sú ďalšie
etapy. V budúcnosti spoločná dielňa, reálne modelované zastávky, mapa a
rozšírené plánovanie zmien, nie cloudová závislosť.
