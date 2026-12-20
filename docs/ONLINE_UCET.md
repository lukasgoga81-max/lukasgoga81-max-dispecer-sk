# Jedna kariéra na mobile, tablete a webe

## Prvé prihlásenie

1. Na zariadení s pôvodnou firmou si v nastaveniach vytvorte zálohu. Testovacia kópia ostáva len v zariadení.
2. Odhláste sa a použite pôvodný e-mail a heslo v online prihlásení. Ak dostanete potvrdzovací e-mail, potvrďte adresu a prihláste sa znova. Pôvodný miestny účet ostáva samostatnou kópiou.
3. V Nastaveniach v časti Online účet vyberte **Uložiť online teraz**. Počkajte na potvrdenie a odhláste sa.
4. Na ďalšom zariadení vyberte **Prihlásenie** a použite rovnaké údaje. Súkromný web vyžaduje aj oprávnenie na prístup k stránke.

Hra skúša uložiť zmeny každú minútu, pri skrytí okna a počas odhlásenia. Systém môže ukončiť aplikáciu skôr, než sa prenos dokončí. Pred zmenou zariadenia uložte manuálne. Pri výpadku siete pokračujte na rovnakom zariadení a počkajte na úspešné odoslanie. Ak obe kópie zmenili tú istú kariéru, vyberte, ktorú zachovať. Postupy sa nesčítavajú.

## Nasadenie

V spoločnom projekte Supabase povoľte e-mailové účty s overením adresy. Spustite tools/supabase.sql a overte oddelenie účtov aj súbežné zápisy. Do game/js/cloud-config.js patria iba URL projektu a verejný publishable kľúč. Prázdne hodnoty ponechávajú miestny režim. Súkromné kľúče nepatria do klienta. Na web aj do balíka aktualizácie patria rovnaké súbory game/. Multiplayer je samostatný modul.

Lokálne testy spustíte cez node --test desktop/tests/cloud-career.test.mjs. Pred vydaním overte na živom projekte prenos skúšobnej firmy medzi dvoma klientmi, zamietnutie zápisu cudzieho účtu a zachovanie offline zmien.
