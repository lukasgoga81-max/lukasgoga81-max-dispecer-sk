# Dispečer SK na Steame – postup

Program je pripravený na Steam: má samostatné zostavenie bez vlastných aktualizácií (tie robí Steam), ukladá postup do súborov a má úspechy s napojením na Steamworks.

## Čo je hotové
- **Zostavenie pre Steam:** Actions → Vydanie → Run workflow → zaškrtnúť „Zostaviť aj verziu pre Steam“. Výsledok je `Dispecer-SK-<verzia>-Steam-win64.zip` (artefakt behu).
- **Kanál `steam`:** hra v tejto verzii nehľadá vlastné aktualizácie a v nastaveniach píše, že aktualizuje Steam.
- **Uloženie do súborov** v `%APPDATA%\Dispečer SK\saves` – vhodné pre Steam Cloud.
- **Úspechy:** 16 úspechov s identifikátormi nižšie. V Steam verzii sa odomykajú aj na Steame cez `steamworks.js`.

## Čo treba urobiť na strane Steamu
1. Registrácia v **Steamworks** (Steam Direct, poplatok 100 USD za hru) a získanie **App ID**.
2. V repozitári nastaviť premennú `STEAM_APP_ID` (Settings → Secrets and variables → Actions → Variables).
3. Pridať závislosť `steamworks.js` do `desktop/package.json` a overiť pripojenie na skutočnom App ID.
4. V Steamworks nastaviť **úspechy** s rovnakými API názvami ako v hre:
   `first, ten, hundred, ontime, long, kraje, reefer, heavy, machine, site, fleet5, fleet15, ev, staff, rep, million`
5. **Steam Cloud:** cesta `%APPDATA%\Dispečer SK\saves`, maska `*.json`.
6. **Depot:** nahrať obsah ZIP-u (spúšťa sa `Dispečer SK.exe`) cez SteamPipe (`steamcmd` + `app_build.vdf`). Neskôr sa to dá zautomatizovať v GitHub Actions s tajomstvami Steam účtu.
7. **Stránka hry:** kapsulové obrázky (header 460×215, capsule 231×87 a 616×353, library 600×900), snímky obrazovky, trailer, popis, vekové hodnotenie.

## Poznámky
- Na Steame sa nepoužíva vlastný systém aktualizácií ani podpisy `.dsk`.
- Pred verejným predajom preveriť použitie skutočných značiek vozidiel (ochranné známky).


## Stav pred vydaním (verzia 0.28)
- **Steamworks:** `steamworks.js` 0.4.0 je súčasťou verzie pre Steam (v bežnom inštalátore nie je). Pri štarte sa pripojí raz, zapne Steam overlay a odomyká úspechy. Stačí doplniť App ID do premennej `STEAM_APP_ID` (GitHub → Settings → Variables).
- **Satelitná mapa** je vo verzii pre Steam vypnutá – zostáva herná a reálna mapa.
- **Podklady na stránku hry:** `docs/STEAM_STRANKA.md` a balík obrázkov `Dispecer-SK-Steam-podklady.zip`.
- **Podpisový kľúč aktualizácií:** balíky vedia niesť druhý podpis novým kľúčom (`UPDATE_SIGNING_KEY_2`). Prepnutie programov na nový kľúč sa spraví, keď bude tajomstvo `UPDATE_SIGNING_KEY_2` uložené v GitHube (pozri nižšie).

## Výmena podpisového kľúča (rotácia)
Starý kľúč bol omylom viditeľný na snímke obrazovky. Postup:
1. Vytvoriť nový kľúč a uložiť ho ako tajomstvo `UPDATE_SIGNING_KEY_2` (GitHub → repozitár → Settings → Secrets and variables → Actions). Kľúč sa nikdy nefotí ani neposiela.
2. Od ďalšieho vydania má každý balík dva podpisy – starý pre už nainštalované programy, nový pre nové.
3. Nové inštalátory a APK budú overovať iba nový podpis.
4. Keď hráči nainštalujú nový inštalátor / APK, starý kľúč sa prestane používať (zmaže sa tajomstvo `UPDATE_SIGNING_KEY`).
