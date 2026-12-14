"""Vytvoří veřejný vzorek pouze z ručně napsaných smyšlených údajů."""
from pathlib import Path
import json
from convert import Dataset


def demo():
    d=Dataset(); t=1796803200000
    u='https://kuchyne.example/recept/kolac?porce=4'; title='Švestkový koláč pro čtyři'
    p=d.page(u+'&utm_source=ukazka',title,'Historie Chrome','history',t-40*86400000,0)
    d.page(u,title,'Historie Chrome','history',t+90000,1)
    d.page('https://kuchyne.example/obchod/kosik',None,'Historie Chrome','history',t+110000,2)
    d.page('https://vylet.example/trasy/les','Trasa lesem','Záložky','bookmark',None,0)
    d.page('chrome://newtab/',None,'Relace TYPE_PHONE','session-current',t, '1:0')
    d.query('švestkový koláč',t,'Vyhledávání',0,None)
    d.query('švestkový koláč',t-450*86400000,'Vyhledávání',2,None)
    d.query('jak vybrat lucernu',t-3600*1000,'Vyhledávání',3,None)
    d.after.append((t+60000,d.page(p['url'],title,'Vyhledávání','activity-visit',t+60000,1)))
    old=t-450*86400000
    d.after.append((old+40000,d.page(u,title,'Vyhledávání','activity-visit',old+40000,4)))
    d.after.append((old+55000,d.page('https://peceni.example/svestky','Švestkové recepty','Vyhledávání','activity-visit',old+55000,5)))
    d.page('https://obchod.example/produkt/42','Barefoot boty','Obrázky','activity-link',old,0)
    d.query('dětské zimní boty',old-86400000,'Vyhledávání',6,None)
    d.query('dětské zimní boty',t,'Obrázky',0,None)
    return d.finish(t)


if __name__=='__main__':
    path=Path(__file__).parent/'examples'/'demo.json'; path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(demo(),ensure_ascii=False,indent=2)+'\n',encoding='utf8')
