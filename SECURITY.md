# Bezpečnost

Opravy jsou určeny pro aktuální stav větve `main`. Před nahlášením problému ověř, zda používáš nejnovější dostupnou verzi webu.

## Soukromé hlášení

V repozitáři použij **Security → Report a vulnerability**, pokud je soukromé hlášení zapnuté. Pokud volba chybí, požádej správce o soukromý kontakt bez zveřejnění podrobností. Připoj verzi prohlížeče, popis dopadu a kroky k reprodukci nad smyšlenými daty.

**Do Issues, hlášení ani pull requestů nepřikládej Takeout, skutečnou historii, zálohy, exporty nebo snímky osobních údajů.** K reprodukci použij `examples/demo.json`.

## Hranice ochrany

- Převodník je určen pro vlastní důvěryhodný Takeout. Web ověřuje strukturu a omezuje velikost balíčku. Limity nezaručují dostatek paměti na každém zařízení.
- Importované texty se vkládají do DOM jako text. Odkazy a exporty stránek připouštějí pouze HTTP(S) adresy bez vloženého uživatelského jména či hesla. Před otevřením zkontroluj cíl.
- CSP omezuje zdroje stránky a zakazuje vkládané skripty. Ochrana místních dat závisí na důvěryhodnosti všech aplikací na stejném originu a zabezpečení zařízení. Podrobnosti viz [PRIVACY.md](PRIVACY.md).
- Před publikací zkontroluj `python3 check_public.py` i obsah změn. Automatický test spuštěný po odeslání na GitHub už nemůže zabránit prvnímu zveřejnění.
