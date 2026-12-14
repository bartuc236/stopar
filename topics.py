"""Offline témata: konkrétní objekt před obecným obchodem; bez profilování uživatele."""
import re
import unicodedata
from urllib.parse import urlsplit, unquote


def words(text):
    text = ''.join(c for c in unicodedata.normalize('NFD', text.lower()) if not unicodedata.combining(c))
    return re.sub(r'[^a-z0-9]+', ' ', text).strip()


# Začátky českých slov pro skloňování. Krátká či víceznačná slova mají konec slova.
RULES = [(name, re.compile(r'\b(?:' + expr + ')')) for name, expr in [
    ('Fotky a fotodárky', r'fotoknih|fotod[aá]r|fotokalend|fotografov|vyvolani fot'),
    ('Kino, koncerty a vstupenky', r'vstupenk|koncert|multikino|program kin|divadeln'),
    ('Výlety a aktivity s dětmi', r'detsk[ey] (?:park|koutek|tabor)|primestske tabory|kam s detmi|vylet s detmi|lanov[eý] centr'),
    ('Práce a zaměstnání', r'nabidk[ay] prace|volna mista|zamestnan|karier|zivotopis'),
    ('Úřady a veřejné služby', r'obcansky prukaz|datov[aey] schrank|statni sprav|mestsky urad|portal obcana'),
    ('Doprava a zásilky', r'jizdni rad|sledovani zasil|zasilkov|vlakove spoj|doruceni zasil'),
    ('Finance a pojištění', r'hypotek|pojisteni|pojistovn|bankovnict|sporici ucet|smenne kurzy'),
    ('Jídlo a rozvoz', r'rozvoz jidl|rozvoz pizz|objednat jidlo|obedove menu'),
    ('Recepty a vaření', r'recept|kuchark|buchta|kolac|polevk|omack|babovk|peceni|vareni|testovin|na panvi|ingredien'),
    ('Knihy a e-knihy', r'knih|kniz|eknih|ebook|e knih|audioknih|roman\b|ucebnic|ctenarsk|isbn\b'),
    ('Boty a obuv', r'boty\b|botick|botask|obuv|barefoot|sand[aá]l|tenisk|holink|pantofl|papuc|backor|polobot|snehul|pohork'),
    ('Hračky a stolní hry', r'hrack|hracek|puzzle|stavebnic|lego\b|duplo|panenk|plysak|plysov|hlavolam|deskov|stolni hr|pexeso|playmobil|odrazedl'),
    ('Dětská výbava', r'kocar|autosedac|nositk|zavinovac|prebalov|kojeneck|kojici polstar|plen[aky]|plenk|dudlik|chuvick|postylk'),
    ('Léky a lékárny', r'lekarn|leciv|leky\b|leku\b|lekarensk|d[aá]vkov[aá]n|pribalov|ibuprofen|paracetamol|nurofen|paralen|antibiotik|antihistamin|sirup proti|tablety\b|tobolk'),
    ('Kosmetika a péče', r'kosmetik|parfem|rt[eě]nk|rasenk|licen|sampon|kondicioner|pletov|make up|manikur|sprchovy gel|avon\b|oriflame|notino'),
    ('Oblečení a doplňky', r'oblec|kalhot|legin|trick|saty\b|bunda\b|bundy\b|mikin|svetr|ponoz|plavk|podprsen|kabelk|overal|pyzam|sukne'),
    ('Bydlení a domácnost', r'bydleni|nabytek|postel|povlecen|luzkov|matrac|pohovk|skrin|uklid|praci prasek|zavesy|bytov|zahrad|nemovitost|reality\b'),
    ('Zdraví a lékaři', r'zdravi|zdravotni|nemoc|bolest|mudr\b|lekarsk|lekar\b|ordinac|klinika|vysetren|priznak|lecba|diagno|covid|horeck|fyzioterap|zubni|krevni'),
    ('Děti a rodičovství', r'tehoten|porod|batol|mimink|rodic|kojeni|novorozen|vychov|dite\b|deti\b'),
    ('Filmy a seriály', r'film|serial|obsazeni|kinematograf|netflix|csfd|epizod|herec\b|hereck'),
    ('Cestování a ubytování', r'cestovan|zajezd|dovolen|ubytov|letenk|letist|hotel|resort|penzion|kemp\b|vylet|aerolini'),
    ('Potraviny a letáky', r'letak|potravin|supermarket|hypermarket|tesco\b|globus\b|kupi\b|lidl\b|kaufland|jogurt|cokolad|susenky|syr\b'),
    ('Počasí', r'pocasi|predpoved pocasi|meteorolog|accuweather'),
    ('Videohry', r'videoh|warcraft|minecraft|playstation|nintendo|xbox|tycoon|the sims'),
    ('Elektronika a technologie', r'elektronik|notebook|telefon|iphone|samsung|windows|android|televizor|sluchatk|pocitac|software|nabijeck'),
    ('Mapy a místa', r'mapy\b|mapach|mapa\b|trasa\b|zemepisn|parkoviste|restaurac'),
    ('Sport a pohyb', r'sport|fitness|cyklist|lyze\b|lyzar|posilov|fotbal|hokej'),
    ('Diskuze a fóra', r'diskuz|diskus|forum\b|poradna'),
    ('Články a návody', r'clanek|clanky|article|navod|jak na\b'),
    ('Nakupování', r'produkt|product|eshop|e shop|kosik|shop\b|nakup'),
]]

# Doména je záložní vodítko. Nikdy nedělat z celého tržiště konkrétní produkt.
DOMAINS = {d: cat for cat, group in {
    'Knihy a e-knihy':'megaknihy.cz knihydobrovsky.cz databazeknih.cz martinus.cz palmknihy.cz',
    'Hračky a stolní hry':'bambule.cz dracik.cz lego.com', 'Boty a obuv':'naboso.cz bata.cz',
    'Dětská výbava':'malvik.cz', 'Léky a lékárny':'drmax.cz benu.cz pilulka.cz',
    'Kosmetika a péče':'avoncosmetics.cz oriflame.com notino.cz dm.cz',
    'Oblečení a doplňky':'alpinepro.cz gate.shop lelosi.cz bonprix.cz',
    'Bydlení a domácnost':'ikea.com xxxlutz.cz benlemi.cz matejovsky-povleceni.cz mkluzkoviny.cz sreality.cz',
    'Zdraví a lékaři':'fnplzen.cz', 'Děti a rodičovství':'emimino.cz rodina.cz modrykonik.cz',
    'Filmy a seriály':'csfd.cz imdb.com', 'Cestování a ubytování':'eximtours.cz booking.com',
    'Potraviny a letáky':'itesco.cz globus.cz kupi.cz lidl.cz bigboy.cz', 'Sport a pohyb':'sportisimo.cz',
    'Elektronika a technologie':'datart.cz philips.cz github.com', 'Počasí':'accuweather.com',
    'Zprávy a časopisy':'idnes.cz denik.cz extra.cz novinky.cz', 'Encyklopedie':'wikipedia.org',
    'Sociální sítě':'facebook.com instagram.com pinterest.com pinimg.com tiktok.com',
    'Videa':'youtube.com youtu.be', 'Diskuze a fóra':'reddit.com',
    'Nakupování':'alza.cz temu.com mall.cz allegro.cz heureka.cz zbozi.cz slevomat.cz',
    'Mapy a místa':'mapy.com mapy.cz local.google.com maps.google.com firmy.cz',
    'Články a návody':'support.google.com',
}.items() for d in group.split()}

DOMAINS.update({d:cat for cat,domains in {
    'Fotky a fotodárky':'cewe.cz', 'Kino, koncerty a vstupenky':'cinemacity.cz cinestar.cz ticketportal.cz',
    'Výlety a aktivity s dětmi':'toboga.cz radovanek.iddm.cz', 'Práce a zaměstnání':'jobs.cz prace.cz',
    'Doprava a zásilky':'ceskaposta.cz zdopravy.cz flightradar24.com zasilkovna.cz',
    'Finance a pojištění':'kurzy.cz penize.cz vzp.cz', 'Úřady a veřejné služby':'gov.cz statnisprava.cz plzen.eu',
    'Jídlo a rozvoz':'damejidlo.cz foodora.cz', 'Recepty a vaření':'vareni.cz toprecepty.cz',
    'Cestování a ubytování':'invia.cz kudyznudy.cz', 'Elektronika a technologie':'samsung.com t-mobile.cz centrumrobotiky.eu',
    'Sport a pohyb':'decathlon.cz insportline.cz', 'Potraviny a letáky':'rohlik.cz candy-store.cz',
    'Zdraví a lékaři':'znamylekar.cz vitalion.cz doktorka.cz wikiskripta.eu autismport.cz ergoterapieplzen.cz',
    'Kosmetika a péče':'sephora.cz avonbeauty.com omlazeni.cz', 'Léky a lékárny':'lekarna.cz',
    'Boty a obuv':'deichmann.com', 'Děti a rodičovství':'babyweb.cz', 'Oblečení a doplňky':'cropp.com',
    'Hračky a stolní hry':'sparkys.cz', 'Bydlení a domácnost':'moebelix.cz dormeo.cz tescoma.cz',
    'Filmy a seriály':'tv.nova.cz tv.seznam.cz', 'Hudba a rádio':'evropa2.cz', 'Videohry':'wowhead.com konzoliste.cz',
    'Diskuze a fóra':'poradte.cz odpovedi.cz', 'Nakupování':'srovnanicen.cz action.com mimibazar.cz',
    'Tabákové výrobky':'iqos.com', 'Brýle a optika':'optikdodomu.cz',
}.items() for d in domains.split()})

GATES={'gate.gopay.com','3dsecure.gpwebpay.com','3ds.nexigroup.com','pay1.comgate.cz','checkout.stripe.com'}
IMAGE=re.compile(r'\.(?:jpe?g|png|gif|webp|svg|avif)$',re.I)


def page_topic(text,host,url,titles):
    cat=topic(text,host,url)
    if cat=='Ostatní':
        for title in titles:
            if title!=text and (candidate:=topic(title,host,url))!='Ostatní':
                cat=candidate; break
    try: image=bool(IMAGE.search(unquote(urlsplit(url).path)))
    except ValueError: image=False
    return ('Obrázky' if image and cat=='Ostatní' else cat),image


def topic(text, host='', url=''):
    try: path = unquote(urlsplit(url).path) if url else ''
    except ValueError: path=''
    if host in GATES: return 'Platební brány'
    if host in ('clickserve.dartsearch.net','monitor.ppcprotect.com'): return 'Reklamní přesměrování'
    if host.startswith(('www.google.','google.')) and path=='/search': return 'Vyhledávání'
    if host=='play.google.com' and path.startswith('/store/apps'): return 'Aplikace a mobilní hry'
    if host.startswith(('www.google.','google.')) and path.startswith('/maps'): return 'Mapy a místa'
    # Text kotvy může být celá URL se sledovacími parametry. Nepoužívat ji jako název.
    features=words(('' if text.startswith(('http://','https://')) else text)+' '+path)
    for cat, pattern in RULES:
        if pattern.search(features): return cat
    labels=host.split('.')
    for i in range(len(labels)-1):
        if cat:=DOMAINS.get('.'.join(labels[i:])): return cat
    return 'Ostatní' if url else 'Neurčeno'
