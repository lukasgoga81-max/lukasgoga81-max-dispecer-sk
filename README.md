# Dispečer SK

Hra na dispečera a majiteľa dopravnej firmy na Slovensku. Berieš zákazky z burzy, vypravuješ vozidlá medzi 31 slovenskými mestami, najímaš vodičov, kupuješ nové aj jazdené vozidlá a staráš sa o servis.

Verzia 0.1 je pre jedného hráča a funguje bez internetu. Postup sa ukladá v zariadení.

## Stiahnutie

Hotové inštalátory sú na stránke [Releases](../../releases):

- **Windows:** `Dispecer-SK-x.y.z-Setup.exe`
- **Android:** `Dispecer-SK-x.y.z.apk` (Android 8 a novší)

## Štruktúra repozitára

| Priečinok | Obsah |
|---|---|
| `game/` | Samotná hra (HTML, CSS, JavaScript a písma). Spoločná pre všetky platformy. |
| `desktop/` | Windows program (Electron) a inštalátor (electron-builder, NSIS) |
| `android/` | Android aplikácia (Kotlin, WebView, hra beží z assets) |
| `assets/` | Ikona aplikácie |
| `.github/workflows/` | `ci.yml` testy pri každej zmene, `release.yml` zostavenie a vydanie |

Hra sa upravuje **iba v `game/`**. Desktop aj Android si ju pri zostavení skopírujú a doplnia číslo verzie.

## Vývoj

```bash
# Windows / desktop – spustenie a testy
cd desktop
npm install
npm start
npm test

# Android – v Android Studio otvor priečinok android/ (JDK 17)
```

Hru vieš skúšať aj priamo v prehliadači: otvor `game/index.html`.

## Vydanie novej verzie

```bash
git tag v0.1.1
git push origin v0.1.1
```

GitHub Actions zostaví inštalátor pre Windows aj APK a vytvorí stránku vydania. Dá sa to spustiť aj ručne v Actions → Vydanie → Run workflow.

## Podpis Android aplikácie

Aby sa nová verzia APK dala nainštalovať cez starú (bez straty postupu), musí byť každé vydanie podpísané tým istým kľúčom. Kľúč patrí do **Settings → Secrets and variables → Actions**:

| Secret | Obsah |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | súbor `.jks` zakódovaný v base64 |
| `ANDROID_KEYSTORE_PASSWORD` | heslo k súboru |
| `ANDROID_KEY_ALIAS` | názov kľúča |
| `ANDROID_KEY_PASSWORD` | heslo kľúča |

Kľúč ani heslá nikdy nepatria do gitu. Bez nich sa APK podpíše dočasným kľúčom a aktualizácia cez staršiu verziu nepôjde.

## Plán

- [x] 0.1 – hra pre jedného hráča, Windows a Android
- [ ] Ďalšie krajiny (stredná Európa, celá EÚ)
- [ ] Multiplayer: účty, spoločná burza zákaziek, chat
