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
