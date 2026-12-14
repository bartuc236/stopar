"""Kontrola výsledného souboru proti původnímu ZIPu, bez výpisu osobních údajů."""
import argparse
from collections import Counter
from datetime import datetime
import gzip
from html import unescape
import json
from pathlib import Path
import re
from zipfile import ZipFile


def audit(archive,bundle):
    with gzip.open(bundle,'rt',encoding='utf8') as fp: b=json.load(fp)
    pp=b['pages']; qq=b['queries']; ids={p['id'] for p in pp}
    assert len(ids)==len(pp) and len({q['id'] for q in qq})==len(qq)
    evidence={}; visits=[]; queries={}; counts=Counter()
    for p in pp:
        ts=[]
        for src,kind,t,ui,ti,row in p['evidence']:
            raw=p['originalUrls'][ui]; title=None if ti is None else p['titles'][ti]; counts[kind]+=1
            if kind=='history': visits.append((row,raw,title,t)); ts.append(t)
            if src in ('Vyhledávání','Chrome'):
                evidence.setdefault((src,row),[]).append((raw,title,t,kind,p['id']))
        assert sorted(ts)==p['visitTimes'] and len(ts)==p['visitCount']
        assert 50+sum(x[0] for x in p['reasons'])==p['score']
    for q in qq:
        for e in q['events']:
            assert set(e['near'])<=ids
            if e['source']=='Vyhledávání': queries[e['row']]=(q['text'],e)
            if 'searchPage' in e: assert e['searchPage'] in ids
    with ZipFile(archive) as z:
        h=json.loads(z.read('Takeout/Chrome/Historie.json'))
        assert sorted(visits)==[(i,r['url'],r.get('title') or None,r['time_usec']//1000) for i,r in enumerate(h['Browser History'])]
        assert counts['session-current']==sum('tab' in x for x in h['Session'])
        checked=0
        for src in ('Vyhledávání','Chrome'):
            raw=z.read(f'Takeout/Moje aktivita/{src}/MojeAktivita.html').decode()
            chunks=raw.split('<div class="outer-cell ')[1:]; queryrows=0
            for row,chunk in enumerate(chunks):
                primary=chunk.split('mdl-typography--body-1">',1)[1].split('</div>',1)[0]
                isquery=primary.startswith('Vyhledali jste:'); queryrows+=isquery
                if isquery: assert row in queries if src=='Vyhledávání' else True
                # Systematický vzorek napříč celým časovým rozsahem;
                # srovnání nezávislé na Cell a activity_time převodníku.
                if row%47 or not (isquery or primary.startswith('Navštívili jste stránku')): continue
                anchors=re.findall(r'<a href="([^"]*)"[^>]*>(.*?)</a>',primary,re.S)
                u,label=anchors[0]; u=unescape(u); label=unescape(re.sub('<[^>]+>','',label)).strip()
                d=re.search(r'(\d+\.\s*\d+\.\s*\d{4} \d+:\d+:\d+) (SEČ|SELČ)',primary)
                t=int(datetime.strptime(re.sub(r'\.\s*','.',d[1])+(' +0100' if d[2]=='SEČ' else ' +0200'),'%d.%m.%Y %H:%M:%S %z').timestamp())*1000
                if isquery:
                    text,e=queries[row]; assert (text,e['url'],e['time'])==(label,u,t)
                else:
                    assert (u,label,t,'activity-visit') in [x[:4] for x in evidence[src,row]]
                checked+=1
            if src=='Vyhledávání': assert queryrows==len(queries)
    print(f'Ověřeno: {len(visits)} řádků historie a {checked} vzorků aktivity; platná ID, časy, počty i skóre.')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__); parser.add_argument('zip',type=Path); args=parser.parse_args()
    audit(args.zip,Path(__file__).parent/'private/stopar.json.gz')
