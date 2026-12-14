# Stopař

Stopař pomáhá najít stránky po ztrátě otevřených karet v Chromu. V mobilním prohlížeči můžeš procházet historii a hledání z Google Takeoutu, vybrat zajímavé stránky a vyexportovat je jako záložky.

**Historie se zpracovává v prohlížeči.** Stopař nemá vlastní backend a funguje i offline. Nedokáže ale zpětně určit, které karty byly v okamžiku ztráty otevřené. Časová souvislost mezi dotazem a návštěvou je jen vodítko.

[Ukázková data](examples/demo.json) · [Soukromí](PRIVACY.md) · [Bezpečnost](SECURITY.md) · [Architektura](ARCHITECTURE.md) · [Licence MIT](LICENSE)

<img src="examples/seznam.png" width="310" alt="Seznam stránek po vyhledání receptu"> <img src="examples/karty.png" width="310" alt="Detail jedné karty v tmavém režimu">

## Vyzkoušení bez vlastní historie

Ulož si [smyšlený balíček demo.json](examples/demo.json) přes **Download raw file**. Ve Stopaři zvol **Načíst historii ze souboru** a vyber stažený JSON. Adresy s koncovkou `.example` jsou záměrně nefunkční. Pro zkoušení použij samostatný profil, pokud už v prohlížeči máš vlastní historii.

## Lokální spuštění

V kořeni repozitáře spusť:

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs
```

V Chromu otevři <http://localhost:8000>. Klepni na **Načíst historii ze souboru** a vyber `private/stopar.json.gz`, pro nezávaznou ukázku lze načíst `examples/demo.json`. Prohlížeč uloží historii i rozhodnutí do svého místního úložiště. Příště použij stejnou adresu webu a stejný profil Chromu. Přenosem souboru samotné rozhodnutí nepřeneseš; k tomu slouží záloha postupu.

## Použití na telefonu

1. Přenes připravený `stopar.json.gz` do telefonu, například kabelem, a otevři odkaz na aplikaci v Chromu. Načti soubor tlačítkem na úvodní stránce.
2. Na **Přehledu** uvidíš počty hotovo / celkem pro tři fronty. **Všechny navštívené stránky** nabízejí neoznačené stránky. V **Co jsem googlila a kam jsem pak šla** dotaz zmizí po rozhodnutí o poslední přiřazené stránce. V **Co jsem googlila, ale bez výsledku** žádná přiřazená stránka není; dotaz schováš tlačítkem **Mám projito** a najdeš ho přes **Prošlá hledání** ve filtrech. Označené stránky najdeš v sekcích **Zachovat** a **Ignorovat**, odkud je můžeš vrátit. Datum ve filtrech zadávej s tečkami, např. `1.3.2025`.
3. **Zachovat** ukládá stránku do Stopaře. Pro záložky Chrome stáhni HTML v **Export a záloha**. V Chromu na počítači otevři **Správce záložek** → **⋮** → **Importovat záložky**. Na telefonu se objeví po synchronizaci záložek stejného účtu, pokud je zapnutá.
4. V **Export a záloha** stáhni také JSON zálohu postupu. Po změně telefonu nebo adresy webu načti opět historii a pak zálohu postupu.

### Ovládání na mobilu

- Spodní nabídka: **Přehled**, **Stránky**, **Hledání** (obě fronty dotazů), **Zachovat** a **Více** (Ignorovat, Export a záloha). Z Přehledu můžeš pokračovat v poslední rozpracované frontě. Dnešní počty zaznamenávají akce, takže po změně rozhodnutí se mohou lišit od počtu jedinečných stránek.
- Ve **Stránkách**, obou frontách **Hledání**, **Zachovat** a **Ignorovat** zůstává při posouvání nahoře lišta s tlačítky **Přepnout na karty** (nebo **Přepnout na seznam**) a **Filtry**. Výchozí je seznam, každá sekce si pamatuje vlastní volbu. V kartách použij **Předchozí / Další** pro listování bez rozhodnutí. Přepnutí zachová aktuální položku, filtry i hledání.
- Číslo u **Filtrů** udává počet skupin změněných oproti výchozímu nastavení. Po změně filtrů a zavření panelu se zobrazí první stránka nebo první karta a obrazovka se posune úplně nahoru. Totéž platí pro odebrání štítku a obnovení výchozích filtrů. Zavření panelu bez změny zachová pozici.
- Po rozhodnutí stránka ihned zmizí. Karta dotazu zůstává až do vyřešení poslední související stránky. Pro opravu otevři **Zachovat** nebo **Více → Ignorovat** a vyber opačné rozhodnutí nebo **Vrátit k projití**. Hromadné ignorování vyžaduje potvrzení; opravy se dělají jednotlivě.
- **Filtry** se vysunou zdola. Výběr se průběžně použije, ručně psané datum potvrď přes **Použít období**. Rychlá období automaticky končí dnem před ztrátou. Výběrem webu zpřístupníš hromadné ignorování všech zbývajících adres odpovídajících i ostatním filtrům, nejen zobrazené dvacítky.
- Po 500 změnách se zobrazí připomínka zálohy. **Více → Export a záloha** uvádí čas posledního zahájeného exportu, ne potvrzení, že soubor zůstal uložený. Tady můžeš také požádat prohlížeč o trvalé úložiště.
- V Chromu na HTTPS otevři nabídku **⋮ → Přidat na plochu → Instalovat**. Po prvním úspěšném uložení aplikace a historie ji lze spustit i offline. Otevírání externích stránek a nové hledání na Googlu vyžadují připojení. Když je připravená nová verze, můžeš ji načíst tlačítkem **Aktualizovat**.

## Jak získat a převést vlastní historii

Na [Google Takeout](https://takeout.google.com/) zruš výběr všech produktů. Vyber **Chrome** včetně historie a případně **Moje aktivita** pro související vyhledávání a návštěvy. Pro aktivitu použij HTML. Stáhni ZIP na počítač a ponech ho mimo repozitář. Převodník očekává jeden archiv s českými názvy souborů.

Python 3.10+, standardní knihovna, bez internetu. Z kořene repozitáře:

```sh
python3 convert.py /cesta/k/takeoutu.zip --incident 2025-03-15
python3 audit.py /cesta/k/takeoutu.zip
python3 -m unittest -v
```

Nahraď datum za `--incident` skutečným dnem ztráty ve formátu `YYYY-MM-DD`. Podle něj se počítají rychlá období. ZIP se čte přímo po položkách. Pro telefon je určený **`private/stopar.json.gz`**, nikoli celý Takeout. `private/inventar.json` obsahuje soupis souborů a počty událostí. Nový převod přepíše oba výstupy. Podporovaná je konkrétní česká varianta Takeoutu. Po změně formátu zkontroluj inventář i audit.

Web přijímá gzip do 32 MiB, JSON do 128 MiB včetně rozbaleného obsahu a zálohu postupu do 16 MiB. Na telefonu závisí dostupná kapacita také na paměti a úložišti. Použij aktuální Chrome s podporou IndexedDB a `DecompressionStream`.

## GitHub Pages

1. Před zveřejněním spusť `python3 check_public.py` a ručně zkontroluj obsah připravený ke commitu. Skript kontroluje seznam souborů a shodu ukázky s generátorem, nikoli obsah každého souboru. Do `docs/` ani do Gitu nepatří žádná skutečná historie, exporty ani zálohy. Zvaž [izolaci webu](PRIVACY.md), zejména pokud na stejné doméně hostuješ další projekty.
2. V GitHubu otevři **Settings → Pages**, nastav **Deploy from a branch**, větev `main` a složku `/docs`. Ulož.
3. Po dokončení nasazení otevři `https://<uživatel>.github.io/stopar/` na telefonu. Stránka používá relativní cesty a nepotřebuje žádné další nastavení. Soubor s historií se načítá v prohlížeči; na GitHub se neposílá.
4. Při každém dalším vydání změň číslo `cacheName` v `docs/sw.js`, aby uložené verze aplikace dostaly aktualizaci.

## Vývoj a ověření

Web v `docs/` nepotřebuje sestavení. `python3 demo.py` znovu vytvoří smyšlený balíček. Pro vývojové testy s Node.js 24:

```sh
npm install --no-save --package-lock=false --ignore-scripts playwright@1.66.0
npx --no-install playwright install chromium
node test_browser.cjs
node test_browser.cjs --screenshots
```

Test spouští lokální server pouze nad soubory webu. `--screenshots` obnoví obrázky v `examples/` výhradně z dema. Pro soukromou lokální kontrolu importu a stránkování lze místo tohoto přepínače zadat cestu k balíčku. Vlastní Chromium lze vybrat přes `CHROME_BIN`. GitHub Actions používá pouze smyšlená data.
