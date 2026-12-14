"""Stopař: offline převod českého Takeoutu. Python 3.10+."""
import argparse
import bisect
import collections
import gzip
import hashlib
from html.parser import HTMLParser
import json
from datetime import datetime, timedelta, timezone, date
from pathlib import Path
import re
import unicodedata
from urllib.parse import urlsplit, urlunsplit, parse_qs, unquote_plus
from zipfile import ZipFile
from topics import topic, page_topic


def ident(prefix, value):
    return prefix + hashlib.sha256(value.encode()).hexdigest()[:24]


def fold(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s.lower()) if not unicodedata.combining(c))


def normalize(raw):
    """Keep meaningful query bytes, scheme, fragment and path. Never fetch URLs."""
    url = raw.strip()
    try:
        p = urlsplit(url)
        if re.fullmatch(r'(?:www\.)?google\.(?:com|cz|sk|de|co\.uk)', p.hostname or '') and p.path == '/url':
            q = parse_qs(p.query)
            target = (q.get('url') or q.get('q') or [''])[0]
            if urlsplit(target).scheme in ('https', 'http') and urlsplit(target).hostname:
                p = urlsplit(target)
        if p.scheme not in ('http', 'https') or not p.hostname:
            return url, p.hostname or ''
        host = p.hostname.lower()
        net = ('[' + host + ']') if ':' in host else host
        if p.port and (p.scheme, p.port) not in [('http', 80), ('https', 443)]:
            net += ':' + str(p.port)
        if '@' in p.netloc:
            net = p.netloc.rsplit('@', 1)[0] + '@' + net
        qs = '&'.join(part for part in p.query.split('&') if not re.fullmatch(
            r'utm_.*|gclid|fbclid', unquote_plus(part.partition('=')[0]), re.I))
        return urlunsplit((p.scheme, net, p.path or '/', qs, p.fragment)), host
    except ValueError:
        return url, ''


class Cell(HTMLParser):
    """Only a primary activity cell or a Netscape bookmarks file is passed here."""
    def __init__(self, markup):
        super().__init__(convert_charrefs=True)
        self.text, self.links, self.active = [], [], None
        self.feed(markup)
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag == 'br':
            self.text.append('\n')
        if tag == 'a':
            a = dict(attrs)
            self.active = [a.get('href', ''), '', a.get('add_date')]
            self.links.append(self.active)

    def handle_endtag(self, tag):
        if tag == 'a':
            self.active = None

    def handle_data(self, s):
        self.text.append(s)
        if self.active is not None:
            self.active[1] += s


STAMP = re.compile(r'(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})\s+(\d{1,2}):(\d\d):(\d\d)\s+(SEČ|SELČ|UTC)')
PRIMARY = re.compile(r'<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1">(.*?)</div>', re.S)


def activity_time(text):
    m = next((STAMP.fullmatch(line.strip()) for line in reversed(text.splitlines()) if STAMP.fullmatch(line.strip())), None)
    if not m:
        return None
    d, mo, y, h, mi, s = map(int, m.groups()[:6])
    zone = timezone(timedelta(hours={'SEČ': 1, 'SELČ': 2, 'UTC': 0}[m[7]]))
    return int(datetime(y, mo, d, h, mi, s, tzinfo=zone).timestamp()) * 1000


CHROME_VISIT='Návštěvy v Chromu'
SEARCH_VISIT='Návštěvy zaznamenané Googlem při vyhledávání'
GOOGLED='Webové hledání Google'


def page_source(src, kind):
    if kind=='history' or (src,kind)==('Chrome','activity-visit'): return CHROME_VISIT
    if (src,kind)==('Vyhledávání','activity-visit'): return SEARCH_VISIT
    if src=='Vyhledávání': return 'Další odkazy z Vyhledávání Google'
    if kind.startswith('session-'): return 'Uložené karty'
    return src


def classify(p, incident):
    url = fold(p['url'])
    category,image = page_topic(p['title'] or '',p['domain'],p['url'],p['titles'])
    if image: p['isImage']=True
    reasons = []
    def add(n, why): reasons.append([n, why])
    if re.search(r'^https?://[^/]+/[^?#/]+', url): add(12, 'Konkrétní cesta na webu')
    if category in ('Recepty a vaření','Nakupování','Články a návody'): add(15, 'Recept, produkt nebo informační obsah')
    if 1 <= p['visitCount'] <= 3: add(6, 'Málo návštěv v historii Chrome')
    times = p['visitTimes']; day = 86400000
    if any(b-a >= 30*day for a,b in zip(times,times[1:])): add(15, 'Návrat po nejméně 30 dnech')
    if any(incident-14*day <= t < incident+day for t in times): add(12, 'Návštěva blízko data ztráty')
    if p.get('nearSearch'): add(4, 'Návštěva krátce po hledání')
    if any(e[1]=='session-current' for e in p['evidence']): add(20, 'Aktuální navigace v exportované relaci')
    if re.search(r'/(?:login|signin|checkout|kosik|cart|redirect|url)(?:[/#?]|$)',url): add(-30,'Přihlášení, košík nebo přesměrování')
    if category=='Vyhledávání': add(-25,'Výsledky vyhledávání')
    if not url.startswith(('http://','https://')): add(-50,'Interní nebo neotevíratelná adresa')
    if len(times)>5 and re.fullmatch(r'https?://[^/]+/',url): add(-15,'Často navštěvovaná hlavní stránka')
    if any(re.search(r'[?&](utm_\w+|gclid|fbclid)=',u,re.I) for u in p['originalUrls']): add(-2,'Původní adresa se sledovacím parametrem')
    if all(e[1]=='activity-link' for e in p['evidence']): add(-12,'Pouze odkaz v doplňkové aktivitě')
    p.update(category=category,score=50+sum(n for n,_ in reasons),reasons=reasons)


class Dataset:
    def __init__(self):
        self.pages, self.queries, self.files, self.after = {}, {}, [], []

    def page(self, raw, title, source, kind, t, row):
        url, host = normalize(raw)
        p = self.pages.setdefault(url, dict(id=ident('p-',url), url=url, domain=host,
            originalUrls=[], titles=[], evidence=[], title=None, visitTimes=[]))
        def index(arr, v):
            if v not in arr: arr.append(v)
            return arr.index(v)
        ti = index(p['titles'], title) if title else None
        p['evidence'].append([source,kind,t,index(p['originalUrls'],raw),ti,row])
        if kind=='history' and t is not None: p['visitTimes'].append(t)
        return p

    def query(self, text, t, src, row, url):
        q = self.queries.setdefault(text,dict(id=ident('q-',text),text=text,events=[]))
        ev = dict(time=t,source=src,row=row,url=url,near=[])
        q['events'].append(ev)
        return ev

    def finish(self, incident):
        search = sorted([(e['time'], e['row'], e) for q in self.queries.values() for e in q['events']
                         if e['source']=='Vyhledávání' and e['time'] is not None],key=lambda it:it[:2])
        ticks = [a for a,_,_ in search]
        for t,p in self.after:
            i = bisect.bisect_left(ticks,t)-1
            if (i>=0 and t-ticks[i]<=300000 and not (i>0 and ticks[i-1]==ticks[i])
                    and not (i+1<len(ticks) and ticks[i+1]==t)):
                dest = search[i][2]['near']
                if p['id'] not in dest: dest.append(p['id'])
                p['nearSearch'] = True
        for p in self.pages.values():
            ev = p['evidence']; p['visitTimes'].sort(); p['visitCount']=len(p['visitTimes'])
            visits = [e[2] for e in ev if e[2] is not None and e[1] in ('history','activity-visit')]
            p.update(firstVisit=min(visits,default=None),lastVisit=max(visits,default=None),sources=sorted({e[0] for e in ev}))
            titled = [e for e in ev if e[4] is not None]
            if titled:
                e=max(titled,key=lambda e:(e[1]=='history',e[2] or 0)); p['title']=p['titles'][e[4]]
            classify(p,incident)
        mapping={}
        for p in self.pages.values():
            for src,kind,*_ in p['evidence']:
                mapping.setdefault(src,{})[kind]=page_source(src,kind)
        qmap={}
        for q in self.queries.values():
            q['category']=topic(q['text'])
            for e in q['events']:
                src=e['source']; qmap[src]={ 'Vyhledávání':GOOGLED, 'Historie Chrome':'Výrazy z adres výsledků v Chromu' }.get(src,src)
        return dict(version=1, filters=dict(pageSources=mapping,querySources=qmap,defaultPages=[CHROME_VISIT,SEARCH_VISIT],defaultQueries=[GOOGLED]),pages=list(self.pages.values()), queries=list(self.queries.values()))


def convert(filename, incident):
    data=Dataset()
    with ZipFile(filename) as z:
        for f in z.infolist():
            name=f.filename; base=name.rsplit('/',1)[-1]; stat=dict(file=name,bytes=f.file_size,kind='mimo výběr'); data.files.append(stat)
            if name=='Takeout/Chrome/Historie.json':
                h=json.loads(z.read(f)); stat.update(kind='historie a relace',tables={k:len(v) for k,v in h.items()})
                rows=h['Browser History']; stat['originalUrls']=len({r['url'] for r in rows})
                for i,r in enumerate(rows):
                    t=r['time_usec']//1000
                    page=data.page(r['url'],r.get('title'),'Historie Chrome','history',t,i)
                    if re.fullmatch(r'(?:www\.)?google\.(?:com|cz|sk|de|co\.uk)',page['domain']):
                        p=urlsplit(page['url']); terms=parse_qs(p.query).get('q',[])
                        if p.path=='/search' and len(terms)==1 and terms[0].strip():
                            data.query(terms[0],t,'Historie Chrome',i,r['url'])['searchPage']=page['id']
                devices={x['session_tag']:x['header'].get('device_type','?') for x in h['Session'] if 'header' in x}
                for i,r in enumerate(h['Session']):
                    if 'tab' not in r: continue
                    tab=r['tab']; src='Relace '+devices.get(r['session_tag'],'?')
                    for j,n in enumerate(tab['navigation']):
                        if n.get('virtual_url'): data.page(n['virtual_url'],n.get('title'),src,'session-current' if j==tab['current_navigation_index'] else 'session-backstack',n.get('timestamp_msec'),f'{i}:{j}')
            elif name.startswith('Takeout/Chrome/') and base in ('Záložky.html','Seznam četby.html'):
                links=Cell(z.read(f).decode()).links; stat.update(kind='uložené odkazy',anchors=len(links))
                for i,(u,title,ts) in enumerate(links):
                    if u: data.page(u,title,base[:-5],'bookmark',int(ts)*1000 if ts and ts.isdigit() else None,i)
            elif base=='MojeAktivita.html':
                src=name.split('/')[-2]; markup=z.read(f).decode(); tally=collections.Counter(); rowcount=0
                for i,m in enumerate(PRIMARY.finditer(markup)):
                    rowcount+=1; c=Cell(m[1]); text=''.join(c.text); t=activity_time(text); line=text.split('\n')[0].strip(); links=c.links
                    if t is None: tally['bez času']+=1
                    if line.startswith('Vyhledali jste:'):
                        term=line.partition(':')[2].strip()
                        if links and links[0][1].strip(): term=links[0][1].strip()
                        if term: data.query(term,t,src,i,links[0][0] if links else None); tally['dotaz']+=1; continue
                    n=0
                    for u,title,_ in links:
                        if not re.match(r'^[a-z][a-z0-9+.-]*:',u,re.I): continue
                        kind='activity-visit' if line.startswith(('Navštívili jste stránku','Navštívili jste článek')) else 'activity-link'
                        p=data.page(u,title.strip(),src,kind,t,i); tally[kind]+=1; n+=1
                        if src=='Vyhledávání' and kind=='activity-visit' and t is not None: data.after.append((t,p))
                    if not n: tally['bez použitelného odkazu']+=1
                expected=markup.count('class="outer-cell ')
                if expected!=rowcount: raise ValueError(f'{name}: {expected} událostí, {rowcount} hlavních buněk')
                stat.update(kind='aktivita',rows=rowcount,counts=dict(tally))
            elif name.startswith('Takeout/Chrome/') and base.endswith('.json'):
                obj=json.loads(z.read(f)); stat.update(kind='konfigurace / profil',keys=list(obj) if isinstance(obj,dict) else [])
    if not any(f['kind']=='historie a relace' for f in data.files): raise ValueError('Chybí očekávaný český export historie Chrome')
    output=data.finish(int(datetime.combine(incident,datetime.min.time(),timezone(timedelta(hours=1))).timestamp()*1000))
    output['incident']=incident.isoformat()
    return output,data.files


def main():
    parser=argparse.ArgumentParser(description=__doc__); parser.add_argument('zip',type=Path); parser.add_argument('--incident',type=date.fromisoformat,default=date(2026,12,10)); args=parser.parse_args()
    out=Path(__file__).resolve().parent/'private'; out.mkdir(mode=0o700,exist_ok=True)
    bundle,files=convert(args.zip,args.incident)
    blob=json.dumps(bundle,ensure_ascii=False,separators=(',',':')).encode(); path=out/'stopar.json.gz'
    path.write_bytes(gzip.compress(blob,compresslevel=6,mtime=0))
    (out/'inventar.json').write_text(json.dumps(files,ensure_ascii=False,indent=2),encoding='utf8')
    print(f'{len(bundle["pages"])} stránek, {len(bundle["queries"])} různých dotazů, {path.stat().st_size:,} B: {path}')


if __name__=='__main__': main()
