# 0.85 – Mobile UI 2.0

## Navigácia
Pri šírke do 1023 px má hra spodnú navigáciu Prehľad / Zákazky / Dispečing /
Flotila / Areál / Viac. Mapa, stavebné projekty, kalendár, financie a dielňa
sú dostupné z rýchlych akcií na prehľade a cez úplné menu. Vyhľadávanie
modulov podporuje aj slovenčinu bez diakritiky a nezávisí od úrovne kariéry.
Desktop zachováva klasické bočné menu.

## Rozhranie
- Riadiace centrum: stav účtu, mesačné tržby, spoľahlivosť, využitie flotily,
  rozbehnuté stavby, urgentné upozornenia a akcie.
- Upozornenia: počet v hornej lište; skutočné prevádzkové upozornenia
  a existujúce herné rozhodnutia bez zmeny ich spracovania.
- Dispečing: živé súčty jazd, voľných vozidiel a dodávok; na mobile je plán
  pred nastaveniami autodispečera.
- Areál: existujúce 3D zobrazenie aj výber pobočky, miestne počty voľných
  vozidiel/strojov, skratky na výrobu, sklad a rozvoj.
- Sekcie dlhších modulov (zákazky, dielňa, projekty, železnica) majú výber
  zo všetkých kategórií bez vodorovného hľadania. Kratšie sekcie sú viditeľné
  v mriežke. Tlačidlá a formuláre sú prispôsobené dotyku.

## Kompatibilita
Zmeny sa týkajú iba UI, CSS a testov, nie engine.js, data.js alebo ukladania.
Naďalej funguje živá simulácia a všetky pôvodné akcie. Rýchlosť 100× je len
v testovacom režime; rýchlosti 20×, 60×, pauza a ostatné fungujú cez pôvodný engine.
Nie je potrebná zmena natívnej verzie aplikácie ani formátu kariéry.

## Testovanie
Jednotkové testy overujú navigáciu, kategórie a nemennosť existujúcich
mechaník. Chromium regresný test overuje 320/390/800/915 px aj desktop,
vyhľadávanie, upozornenia, prepínače sekcií, projekty a existujúce dialógy.
