# Online účet (PC ↔ mobil)

Hra ukladá postup do projektu Supabase (bezplatný plán stačí). Každý hráč vidí len svoj postup (Row Level Security).

1. supabase.com → Start your project → prihlásenie cez GitHub.
2. New project: názov `dispecer-sk`, región Central EU (Frankfurt), heslo databázy nechať vygenerovať.
3. SQL Editor → New query → vložiť obsah `tools/supabase.sql` → Run.
4. Authentication → Sign In / Providers → Email: vypnúť „Confirm email“ (inak treba každý nový účet potvrdiť e-mailom).
5. Project Settings → API Keys: skopírovať Project URL a verejný kľúč `anon` / `publishable` do `game/js/cloud-config.js`.
   Kľúč `service_role` / `secret` sa do hry NIKDY nedáva.
6. Vydať aktualizáciu – hry na PC aj v mobile si ju stiahnu a online účet sa zapne.

Synchronizácia: postup sa nahráva každú minútu, pri zatvorení/minimalizovaní hry a pri odhlásení. Pri prihlásení sa použije novší postup.
Ak sa medzitým hralo na inom zariadení, hra sa pozastaví a opýta sa, či načítať novší postup, alebo pokračovať tu.
Lokálny účet sa prepojí s online účtom, keď sa hráč prihlási rovnakým e-mailom a heslom.
