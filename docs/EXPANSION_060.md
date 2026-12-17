# European Industry Simulator 0.60 – spoločná offline expanzia

Žiadny online server ani nové predplatné. Multiplayer zostáva deaktivovaný.
Verzia zlučuje plánované etapy 0.55–0.60, bez samostatných medziverzií.

## Autobusová doprava
- 95 modelových ponúk: 16 pôvodných mestských, 19 prímestských, 8 školských,
  20 medzimestských, 24 medzinárodných, 8 zájazdových. Tri nové fiktívne modely
  Regional 12, InterCity 13 a Touring 14 dopĺňajú pôvodné tri. Pri neurbánnych
  spojoch iba miesta na sedenie, nie stojaci cestujúci.
- Herné regionálne a školské tendre na 90 dní. Ponuka 80–100 % základnej
  sadzby, konkurencia vyhodnotená podľa reputácie, fixná dohodnutá cena,
  sankcie za nevypravenie a predčasnú výpoveď. Vlastné vnútroštátne komerčné
  linky: odchod, interval, tarifa a pracovné dni, validácia obratu v zmene.
- Samostatná herná medzinárodná licencia; základne v zahraničí, aj bez nákladnej
  kariéry, pri dodržaní existujúcich podmienok odomknutia pobočky.
- Trasy používajú hernú cestnú sieť. Obrat zahŕňa cestu tam a späť, prestávky,
  čas na otočenie, pri dlhých trasách aj modelovaný nočný odpočinok.
  Dlhý turnus odchádza raz týždenne, po návrate má vodič minimálne 24 h
  oddychu. Pri krátkych linkách je možné nasadenie druhej zmeny.
- Odhad rezervácií pre diaľkové trasy, zájazd je jednorazový objednaný obrat
  s fixnou cenou. Nejde o reálne rezervačné lístky ani zákaznícke účty.
- Každá jazda zúčtuje lístky/objednávku, palivo a modelové poplatky až po
  návrate. Náklad cestnej časti, trajektu, nočného turnusu a stanice je
  zahrnutý. Mapová poloha interpoluje po modelovej trase; neukazuje presné
  zastávky, státie, prejazdy po uliciach ani tachograf v reálnom čase.
- Nájom autobusu je predplatený na 30 herných dní; posledných 7 dní možno
  predĺžiť. Po vypršaní sa ukončí linka a autobus sa vráti. Prenajatý autobus
  nemá predajnú ani odpisovú hodnotu. Existujúci majetok ostáva bez zmeny.
- Depo za 65 000 € (2 dni výstavby, 900 €/mes.) znižuje servis o 20 % a
  skracuje ho zo 4 na 2 h. Stanica za 145 000 € (5 dní, 2 400 €/mes.)
  odstraňuje poplatok vlastných spojov a modeluje príjmy od fiktívnych
  externých dopravcov, najviac 48 odchodov/pracovný deň. Stojiská sú vizuálny
  model, nie samostatný plne dispečovaný rozpis dokov. Všetko v spoločnom
  účtovníctve. Staré uloženia nedostanú žiadnu bezplatnú infraštruktúru.

## Mapa EÚ a MKD
- 377 miest, 1035 uzlov, 1434 hrán (z toho 15 existujúcich trajektov).
  53 nových miest a 103 obojsmerných modelových koridorov. Pôvodných 324
  miest aj všetky existujúce uzly, hrany, id a aktívne jazdy zachované.
  Pokrytie všetkých 27 štátov EÚ; zámorské a najvzdialenejšie ostrovné
  územia nie sú súčasťou siete. Nie je to úplná ani navigačná sieť ciest.
- 43 platných modelových MKD relácií zahŕňa všetkých 27 štátov; 14 krátkych
  relácií má 4 jazdy za týždeň (Po 06, St 06, Pi 06, So 18; 12h okná).
  Všetky ostatné majú pôvodný dvojjazdový režim, dĺžka 8 alebo 12 týždňov.
  Každé okno má validovaný dodací termín pred ďalším odchodom. Voliteľný
  príplatok 0–8 % prijíma zákazník podľa reputácie len pri podpise; už
  podpísané zmluvy a faktúry sa nepreceňujú. Jedna zmluvná súprava a vodič,
  bežná kontrola termínov a kolízií.
- Zahraničné regionálne logistické centrá po licencii MKD: sklad, servis,
  čerpanie a modelové zásielky v rovnakom štáte do 120 km. Zahraničné
  výrobné prevádzky a stavebné zákazky sa zatiaľ nepridávajú.

## 3D
Šesť pôvodných procedurálnych modelov autobusov so zasklením, svetlami,
dverami, odlišnými proporciami a nápravami. Pri autobusovej základni
je samostatný spevnený dvor s vyznačenými stojiskami. Po výstavbe sa
pridá depo alebo stanica s nástupišťami, prístreškami, osvetlením a závorou.
Do 10 autobusov v scéne, poloha závisí od skutočnej fázy simulovaného obratu.
Vo WebGL nedostupnom režime ostáva funkčné textové riadenie. Nejde o
fotorealistické interiéry ani reálne značkové modely. Pôvodné priemyselné
areály a ich výroba ostávajú zachované.

## Kompatibilita a kontrola
Rozpracované mestské linky z 0.54 zachovajú hodinové odchody, príjmy a
servis. Nové okruhy sa pri podpise uložia s plánom; prebiehajúca jazda
sa po obnove neduplikuje ani nepreceňuje. Existujúce 2-jazdové MKD zmluvy
použijú vlastné uložené šablóny a rovnaké offsety. Nové údaje sa ukladajú
bez toho, aby staré kariéry dostali peniaze alebo vozidlá zadarmo.

Ceny, kilometre, licencie a prestávky sú modelové herné pravidlá, nie
reálne predpisy, sadzby ani cestovné poriadky.
