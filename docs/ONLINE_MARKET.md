# EIS 0.53 – základ multiplayerového trhu

## Stav a rozsah
Toto je pilot samostatnej online ekonomiky. Nie je nasadený na produkčnom serveri.
**Rozpočtové rozhodnutie: vývoj pokračuje bez multiplayera.** Nezriaďovať platený hosting, neaktivovať predplatné ani spoplatnený upgrade. Bezplatný limitovaný pilot je možný v budúcnosti, ale len po samostatnom schválení a overení kvót; pri nedostupnosti online trhu hra ostáva offline.
Hráč s overeným Supabase účtom môže založiť jednu online firmu (100 000 € a
100 t z každého zo 4 materiálov), vystaviť ponuku a rezervovať tovar, predať
celý balík inému hráčovi alebo nepredaný balík stiahnuť. Online názvy firiem
sú verejné pre ostatných prihlásených, e-maily a identifikátory účtov nie.
História ukazuje posledných 50 uzavretých ponúk a obchodov. Trh je stránkovaný.
Ceny sú v centoch a množstvá v celých tonách.

Offline kariéra, testovacia kópia a online zásoby nemajú spoločné účtovníctvo.
Neexistuje import peňazí, zásob alebo vozidiel do online trhoviska.
V online trhu zatiaľ nie je simulácia fyzického doručenia, spoločná mapa,
časový svet, doprava, stavebné subdodávky ani autobusová doprava.

## Aktivácia (správca)
1. Použiť projekt Supabase s Auth, potvrdením e-mailu a vhodným obmedzením
   registrácií. Existujúca synchronizácia potrebuje aj vlastnú tabuľku saves
   so správnymi RLS pravidlami; táto migrácia ju zámerne nemení.
2. V oddelenom testovacom projekte spustiť
   `supabase/migrations/202612170001_online_market.sql` presne raz ako správca.
3. V `game/js/cloud-config.js` vyplniť Project URL a verejný anon/publishable
   kľúč. Nikdy service_role alebo databázové heslo. Nestačí zmeniť klienta:
   bez migrácie trh zobrazí nedostupnosť. URL musí spĺňať CSP aplikácie.
4. Vytvoriť dva potvrdené účty, vykonať predaj, nákup, stiahnutie a retry
   po výpadku. Overiť PC a Android, logout, testovaciu kópiu a obnovu stavu.
5. Až po úspešnom pilote zapnúť produkčnú konfiguráciu a vydať aktualizáciu.

## Integrita
Privátne tabuľky sú mimo schémy public, s RLS a bez prístupu klientskych rolí.
Dva RPC vstupy povoľujú len autentifikované účty, vlastníka určí auth.uid().
Príkazy majú serverové validácie, limity, idempotentné UUID a transakčnú
rezerváciu. Trh má nemennú cenu, kontrolu zostatkov a vlastníka; odpis a
pripísanie sa vykonajú v jednej transakcii. Históriu uzavretých ponúk ani
požiadaviek klient nemôže upraviť. Neistý výsledok klient uloží a opakuje
s rovnakým UUID. Trh nedôveruje offline času ani klientskym zostatkom.

## Pilotné limity
Jeden globálny transakčný zámok zjednodušuje správnosť pri súbežnom nákupe.
Pred väčším nasadením ho nahradiť deterministickými riadkovými zámkami
a merať priepustnosť. Limity: 20 ponúk/firma a 30 úspešných príkazov/minúta.
Pre ostrú verejnú službu navyše treba ochranu pred zakladaním množstva účtov,
rate limiting na API, audit správy používateľov, monitoring, zálohovanie,
pravidlá názvov/obsahu, plán uchovávania dát a záťažové testy.
SQL testy `supabase/tests/market.sql` a `concurrency.sh` sa spúšťajú výhradne
na jednorazovej testovacej databáze; nikdy v produkcii.
