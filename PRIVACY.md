# Soukromí ve Stopaři

Stopař je veřejná webová aplikace bez přihlášení. **Otevření stejného odkazu na jiném zařízení nedává přístup k tvé historii.** Kdokoli s přístupem k odemčenému profilu na tvém zařízení ji ale může zobrazit.

## Co zůstává u tebe

| Data | Umístění |
| --- | --- |
| Původní ZIP, inventář a převedený balíček | Soubory na počítači, případně v telefonu |
| Načtený balíček, uložené a ignorované stránky, prošlé dotazy | IndexedDB v aktuálním profilu prohlížeče |
| Text hledání, filtry, pozice, motiv a počty rozhodnutí | LocalStorage |
| Veřejné soubory pro offline spuštění | Cache Storage |
| Zálohy a exporty | Soubory ve zvoleném umístění pro stahování |

Stopař data sám nešifruje. Gzip pouze zmenšuje objem. Adresy mohou obsahovat neveřejné parametry a i záloha s identifikátory je citlivá. Ukládej ji na bezpečné místo. Při změně balíčku se zachovávají dřívější rozhodnutí podle ID.

## Kdy dochází k síťové komunikaci

Při načtení webu a kontrole aktualizací dostává hosting běžné údaje požadavku, například IP adresu a adresu stránky. Pro GitHub Pages platí [zásady GitHubu](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement). Stopař nepoužívá analytiku ani reklamní služby a automaticky nestahuje náhledy navštívených webů.

Při otevření odkazu prohlížeč kontaktuje cílový web včetně parametrů jeho adresy. Opakování hledání předá dotaz Googlu. Import záložek do Chromu může spustit jejich synchronizaci podle nastavení účtu.

## Kdo může číst místní data

Úložiště patří webovému originu (protokol, hostitel a port). Dvě aplikace na `uzivatel.github.io/stopar/` a `uzivatel.github.io/jiny-projekt/` ho sdílejí. Používej důvěryhodnou verzi aplikace, včetně budoucích aktualizací, a samostatný origin, pokud ostatním projektům nedůvěřuješ. Pro místní spuštění lze použít vyhrazený port a samostatný profil prohlížeče.

## Záloha a odstranění

Prohlížeč může data webu odstranit. Před změnou zařízení, profilu nebo adresy webu stáhni zálohu postupu a uschovej původní balíček. **Resetovat postup** nechá historii načtenou. **Více → Export a záloha → Odstranit všechna místní data** po potvrzení vymaže historii, rozhodnutí a nastavení Stopaře v tomto prohlížeči. Veřejné soubory pro offline spuštění zůstanou. Soubory ve stažených položkách, na dalších zařízeních a již importované záložky odstraň samostatně.
