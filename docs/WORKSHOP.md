# Dielňa 2.0 – v0.35.0 (SP)

## Plán údržby a komponenty
V Dielni a pneuservise sú vozidlá, návesy aj stavebné stroje. Interval
pravidelného servisu sa meria kilometrami alebo motohodinami, samostatne od
opotrebovania komponentov. Brzdy, podvozok/riadenie, pohon (pri návesoch
nápravy) a pri strojoch hydraulika, pojazd a motor/chladenie majú vlastné
modelové životnosti. Pri 95 % odporúčame výmenu; pri 110 % nový pracovný
výjazd nie je možný. Po prekročení životnosti počas práce nasleduje núdzová
oprava s prestojom, nákladom a obnovením len dotknutého komponentu.
Hodinová stavba pri poruche člena skupiny čaká na celú skupinu, objemové
projekty s ďalšími jednotkami môžu pokračovať.

Kapacita je zjednodušená: dve servisné miesta na mesto, v sídle ďalšie
podľa úrovne dielne a dostupných mechanikov. Jedna jednotka (vrátane návesu)
obsadí jedno miesto. Priama dodávka nových dielov zahŕňa aj čakanie na
dodanie počas odstávky. STK sa eviduje samostatne.

## Obchodní partneri
V záložke Obchodní partneri sú tri predajne pneumatík a traja predajcovia
náhradných dielov (fiktívne názvy a modelové ceny, nie reálny cenník).
Ekonomická kvalita má nižšiu cenu a životnosť, prémiová vyššiu.
Množstevná zľava za rovnakú položku: 4 % pri 3–7 sadách, 8 % pri 8–50.
Dodávky 12/24/36 herných hodín. Partnera možno nastaviť ako preferovaný
pre príslušný sortiment.

- Objednať do skladu: výber kategórie techniky, položky a množstva, úhrada
  pri objednaní. Sady sa pripíšu po dodaní do sídla firmy.
- Servis: Automaticky použije kompatibilný diel zo skladu (iba v sídle),
  inak preferovaného partnera alebo miestny servis. Priamy dodávateľ
  objedná diel na miesto servisu; jeho cena a doprava sú zahrnuté v odhade.
  Možno vybrať iba sklad, miestny servis alebo konkrétneho dodávateľa.
- Skladová montáž: nákup sa zaplatil skôr, teraz sa platí len práca,
  obstarávacia hodnota sady sa však priradí k nákladom techniky.
  Vo financiách je nákup skladu evidovaný ako hotovostný servisný výdavok
  pri objednávke, nie ako plnohodnotné skladové účtovníctvo.
- Limit 1 000 sád vrátane objednaných a 60 otvorených objednávok.
  Nejde o individuálne katalógové čísla OEM, ale kompatibilné sady podľa
  hernej kategórie, komponentu alebo sezóny pneumatiky.

## Pneumatiky
Jedna celá sada na vozidlo a jedna na náves. Možno prezúvať súpravu naraz
alebo samostatne. Sezónne prezutie zachová kilometre, opotrebenie a kvalitu
uskladnenej sady. Ak požadovaná sezónna sada chýba, musí sa kúpiť nová.
Zimné pneumatiky mimo zimy a stavebná doprava zvyšujú opotrebenie.
Zobrazená životnosť je herný odhad, nie reálny bezpečnostný predpis.

## Kalendár, história a migrácia
Z formulára servisu sa dá naplánovať pravidelný servis či konkrétny
komponent, vrátane zdroja dielov; kalendár čaká, ak diel nie je k
dispozícii alebo servis nemá voľné miesto. Skladové diely sa rezervujú
a spotrebujú pri nástupe, nie pri vytvorení plánu; odhad sa môže zmeniť.
V histórii vidno dodávateľa, termíny, cenu a stav úkonu.
Pri migrácii existujúcej hry sa doplní prázdny sklad a konzervatívny
odhad opotrebenia komponentov (najviac 70 %); pôvodný nájazd, pravidelný
interval, pneumatiky a prebiehajúca údržba zostanú zachované.

## Diagnostika a plán návratu (v0.35.1)
V Dielni > Diagnostika vidieť všetky jednotky, jednotlivé komponenty, zostávajúce
kilometre/motohodiny, STK, pneumatiky, orientačnú cenu a čas práce. Ide o simulovaný
stav podľa opotrebenia, nie OBD kódy skutočných vozidiel. Tlačidlá otvoria objednávku
správnej sady a plán konkrétneho úkonu. STK a výmena pneumatík sú tiež plánovateľné.
Zdroj **Iba vlastný sklad** rezervuje jednu kompatibilnú sadu na centrále.
Fyzické sady sa rozdeľujú podľa najbližšieho termínu; budúca rezervácia chráni
zásobu pred neplánovanou spotrebou. Zrušenie plánu uvoľní rezerváciu. Nákup a
doručenie zostávajú samostatnou operáciou; bez sady plán čaká.

Plán servisu má miesto: centrála alebo mesto dostupnosti techniky. Staré plány
ostávajú bez pevného cieľa. Pre vozidlá zaradené do autodispečingu (potrebný
dispečer, aktívne automatické prideľovanie) je centrála kotvou. Nasledujúcich
48 herných hodín preferuje platené jazdy znižujúce vzdialenosť k sídlu bez
neprimeraného prázdneho nájazdu, aj s nižšou nezápornou maržou. Pri výpočte
počítame s jazdou, nakládkou/vykládkou, odpočinkom a rezervou na presun.
Ak vhodný náklad nie je, vozidlo čaká do odhadnutého času odchodu a potom sa
vráti naprázdno. Ručné zadanie tiež kontroluje návrat pri preprave. Prípadné
omeškanie, porucha, neprítomný vodič, iné rezervácie a zmena súpravy môžu termín
posunúť; servis sa nikdy nespustí mimo plánovanej centrály. Samostatný presun
stroja či odpojeného návesu je potrebné naplánovať ručne.
