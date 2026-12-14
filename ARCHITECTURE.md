# Architektura Stopaře

## Tok dat

1. `convert.py` čte český Takeout ze ZIPu po položkách. Odliší historii, aktivitu, záložky a relace. `topics.py` přiřadí orientační kategorii. Vznikne místní inventář a gzip s daty pro web. `audit.py` porovná záznamy se zdrojem.
2. `docs/app.js` předá uživatelem vybraný soubor přes `postMessage` do `docs/data-worker.js`. Worker podle hlavičky rozpozná gzip, při dekompresi počítá bajty, zkontroluje data a připraví indexy. Aktivní index nahradí až po úspěšném zpracování. Při chybě zápisu do IndexedDB zůstane nový soubor pouze v paměti a uživatel dostane upozornění.
3. Worker udržuje mapy podle ID, text bez diakritiky, skupiny zdrojů a dny návštěv v časové zóně `Europe/Prague`. Vrací přehled, výřezy po 20 položkách a podrobnosti na vyžádání. Web nepotřebuje serverové API ani sestavení.

## Datový formát v1

UTF-8 JSON obsahuje `version: 1`, `pages`, `queries`, `filters` a volitelně `incident` ve formátu `YYYY-MM-DD`. Viz [syntetický vzorek](examples/demo.json). Časy jsou milisekundy od unixové epochy nebo `null`. Rychlá období končí dnem před `incident`. Pro kompatibilitu se starými balíčky bez tohoto údaje používá web výchozí datum převodníku. Při novém převodu předej `--incident` výslovně.

- **Stránky:** `id` tvoří `p-` a prvních 96 bitů SHA-256 normalizované adresy. Normalizace sjednocuje hostitele a základní port, odstraňuje vybrané měřicí parametry a rozbaluje podporovaná přesměrování Googlu. Zachovává fragment a ostatní parametry. `originalUrls` a `titles` uchovávají varianty. `evidence` obsahuje šestice `[zdroj, druh, čas, index URL, index názvu nebo null, zdrojový řádek]`. `visitCount` počítá pouze historii Chrome. Pro zobrazení se návštěvy historie a aktivity Chrome párují po jedné s tolerancí jedné sekundy. `score` a `reasons` jsou heuristiky převodníku.
- **Dotazy:** `id` tvoří `q-` a zkrácený hash přesného textu. Každý výskyt v `events` nese zdroj a čas. `near` obsahuje ID možných cílů. Převodník přiřadí návštěvu ve Vyhledávání k poslednímu jednoznačnému předchozímu dotazu nejvýše pět minut zpět. `searchPage` označuje samotnou stránku výsledků a není důkazem kliknutí.
- **Filtry:** `pageSources[zdroj][druh]` a `querySources[zdroj]` pojmenovávají skupiny zdrojů. `defaultPages` a `defaultQueries` určí počáteční výběr a základ přehledu. Více hodnot uvnitř skupiny znamená NEBO, mezi skupinami A. Prázdný výběr skupinu neomezuje. Čas a zdroj musí splnit stejný doklad. Hromadné ignorování používá stejný výběr bez stránkování.

## Stav a navigace

IndexedDB `stopar`, úložiště `local`, odděluje `dataset` od `progress`. JSON záloha má tvar `{"format":"stopar-progress","version":1,"pages":{},"queries":{}}`. Klíče jsou stabilní ID. Stav stránky je `kept`, `ignored` nebo chybí; starý `later` se zahodí. U dotazů bez vazeb se ukládá `true` po ručním označení. Dotaz s vazbami zmizí, když jsou rozhodnuté všechny různé cíle napříč výskyty, nezávisle na filtrech.

LocalStorage uchovává motiv, rozpracovanou sekci, statistiky a pohledy pěti výpisů. Při přepnutí mezi seznamem a kartami worker dohledá stránku podle ID aktuální položky. Po změně filtrů se výpis vrací na začátek. Úplné odstranění dat vyprázdní úložiště Stopaře, odstraní jeho místní nastavení a upozorní další otevřené instance přes `BroadcastChannel`.

## Distribuce a kontrola

`docs/sw.js` ukládá explicitní seznam veřejných prostředků do cache podle rozsahu registrace a verze. Při změně webu zvyš `cacheName`. Aktualizace se aktivuje po zavření starých klientů nebo na pokyn uživatele. Rozsah registrace není bezpečnostní hranice pro úložiště, viz [soukromí](PRIVACY.md).

`check_public.py` porovnává seznam souborů s povoleným seznamem a ukázku s generátorem. Při přidání souboru zkontroluj jeho obsah a aktualizuj seznam. CI používá `--tracked` na čistém checkoutu. `test_browser.cjs` obsluhuje lokální server a kontroluje průchod prohlížečem včetně offline obnovení. Emulace rozměrů neměří výkon telefonu.
