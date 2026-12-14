"""Srovnání verzí a orientační test na vyhrazené čtvrtině ID. Tiskne pouze počty."""
import collections
import gzip
import json
import sys
from topics import words


def load(path):
    with gzip.open(path,'rt',encoding='utf8') as f: return json.load(f)


def check(old,new):
    for key in ('pages','queries'):
        assert {x['id'] for x in old[key]}=={x['id'] for x in new[key]}
    sources=new['filters']; default_pages=default_queries=0
    for p in new['pages']:
        default_pages+=any(sources['pageSources'][s][k] in sources['defaultPages'] for s,k,*_ in p['evidence'])
    for q in new['queries']:
        default_queries+=any(sources['querySources'][e['source']] in sources['defaultQueries'] for e in q['events'])
    print('Výchozí stránky a dotazy:',default_pages,default_queries)
    # Nezávislé orientační značky: specializované domény a názvy výrobků/sérií,
    # které nejsou ve slovníku klasifikátoru. Nejde o ruční audit ani náhodný
    # průřez: výsledek se týká pouze rozpoznatelných položek tohoto výběru.
    domains={'luxor.cz':'Knihy a e-knihy','kosmas.cz':'Knihy a e-knihy','booktook.cz':'Knihy a e-knihy','detskeboty.cz':'Boty a obuv','deichmann.com':'Boty a obuv','sparkys.cz':'Hračky a stolní hry','pompo.cz':'Hračky a stolní hry','lekarna.cz':'Léky a lékárny','mojelekarna.cz':'Léky a lékárny'}
    terms={'duphaston':'Léky a lékárny','fenistil':'Léky a lékárny','mucosolvan':'Léky a lékárny','ibalgin':'Léky a lékárny','panadol':'Léky a lékárny','superfit':'Boty a obuv','vans':'Boty a obuv','ravensburger':'Hračky a stolní hry','hasbro':'Hračky a stolní hry','bridgerton':'Filmy a seriály'}
    for key in ('pages','queries'):
        result=collections.Counter(); by_topic=collections.Counter()
        for x in new[key]:
            if int(x['id'][-1],16)%4: continue
            if key=='pages':
                host=x['domain']; expected=next((v for d,v in domains.items() if host==d or host.endswith('.'+d)),None)
            else:
                labels={terms[w] for w in words(x['text']).split() if w in terms}; expected=labels.pop() if len(labels)==1 else None
            if expected:
                label=x['category']; outcome='shoda' if expected==label else 'neurčeno' if label in ('Ostatní','Neurčeno') else 'jiná kategorie'
                result[outcome]+=1; by_topic[expected]+=1
        print(key,dict(result),dict(by_topic))


if __name__=='__main__': check(load(sys.argv[1]),load(sys.argv[2]))
