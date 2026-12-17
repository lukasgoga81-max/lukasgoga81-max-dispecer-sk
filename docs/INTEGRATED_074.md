# 0.74 – Integrovaná logistika (offline)
V železničnej sekcii Intermodál postavte terminál na vlastnej základni v meste železničnej siete. Výstavba stojí 280 000 €, trvá 7 dní, základná kapacita je 800 t. Kapacitu možno rozšíriť a zrýchliť prekládku portálovými žeriavmi a reachstackermi. V areáli sa zobrazí 3D terminál s animovanou manipuláciou.

Pre kombinovanú prepravu vyberte vlastný zdroj materiálu, dva terminály a cieľový sklad alebo výrobu. Materiál sa odoberie zo zásob pri objednávke; kapacita sa rezervuje pred prepravou a finálna zásoba sa pripíše až po dodaní. Vlastný cestný zvoz a rozvoz využíva existujúce zákazky, dostupné vozidlá, vodičov a kalendár; pri nedostupnej kapacite čaká alebo možno prejsť na subdodávku. Vlak využíva skutočnú súpravu a traťový grafikon. Pravidelné odbery čerpajú vlastný sklad a fakturujú len skutočne dodané množstvo.

V predajniach železnice je nájom rušňov a vozňov na 7, 30 alebo 90 dní s predĺžením a vrátením. Po uplynutí nájmu nemožno začať novú jazdu. Vozne majú samostatný servis. Šablóny ukladajú konkrétne vozne, pre nákladnú jazdu sa dajú zvoliť homogénne šablóny; samotná šablóna nerezervuje majetok. Posun dočasne obsadí súpravu. Rušňovodiča možno presunúť s nákladom na cestovné a následným odpočinkom.

Železničné stavebné zákazky používajú voľnú vlastnú čatu, vhodný lokálny stroj (podbíjačka, pokladač koľají alebo koľajový žeriav) a vlastné kamenivo. Faktúra vznikne po dokončení. 

## Hranice modelu
- Terminály majú zjednodušenú jednu manipulačnú linku, kapacity a náklady sú herný model.
- Presun materiálu v rovnakom meste je interný skladový transfer; ceny vlastnej cestnej dopravy sú odhad a konečné náklady vypočítava dispečing.
- Budúce cestné vozidlo nie je trvalo blokované: dispečing pridelí spôsobilý voľný zdroj pri začiatku etapy. Rušeň a vozne sú rezervované do skončenia železničnej etapy.
- Tendre rekonštrukcie nepridávajú nové spojenie do mapy; na to slúži pôvodná výstavba tratí. Stroj musí byť v meste zákazky.
- Pokročilé viacsmenné turnusy rušňovodičov ani letectvo zatiaľ nie sú súčasťou tejto verzie.
- Bez multiplayera a bez novej platenej služby, existujúce uloženia sa rozširujú pri načítaní.
