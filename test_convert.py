import json
from pathlib import Path
import unittest
from convert import normalize, activity_time, Dataset
from demo import demo


class Contract(unittest.TestCase):
    def test_filter_contract(self):
        b=demo(); f=b['filters']; p=b['pages'][0]; q=b['queries'][0]
        self.assertEqual({f['pageSources'][s][k] for s,k,*_ in p['evidence']},set(f['defaultPages']))
        self.assertTrue(all(f['querySources'][e['source']] in f['defaultQueries'] for e in q['events']))
        self.assertEqual([len(e['near']) for e in q['events']],[1,2]); self.assertTrue(all(p['id'] in e['near'] for e in q['events']))
        boots=next(q for q in b['queries'] if q['text']=='dětské zimní boty');self.assertEqual(boots['category'],'Boty a obuv')
        self.assertEqual(sum(f['querySources'][e['source']] in f['defaultQueries'] for e in boots['events']),1)
        self.assertFalse(any(e['near'] for e in boots['events']))

    def test_identity(self):
        self.assertEqual(normalize('https://www.google.cz/url?q=https%3A%2F%2FWEB.example%3A443%2Fa%3Fid%3D2%26utm_source%3Dx%23b')[0],'https://web.example/a?id=2#b')
        for changes in [('id=2','id=3'),('#b','#c'),('?a=2&a=1','?a=1&a=2')]:
            self.assertNotEqual(*(normalize('https://web.example/'+s)[0] for s in changes))

    def test_date(self):
        self.assertEqual(activity_time('výraz\n10. 12. 2026 20:54:53 SEČ\n'),1796932493000)
        self.assertIsNone(activity_time('Bez data'))

    def test_hypothesis(self):
        d=Dataset(); p=d.page('https://example.test',None,'Vyhledávání','activity-visit',5000,2)
        events=[d.query(t,1000,'Vyhledávání',i,None) for i,t in enumerate(('a','b'))]
        d.after.append((5000,p)); d.finish(0)
        self.assertFalse(any(e['near'] for e in events)); self.assertEqual(p['visitCount'],0)

    def test_sample(self):
        b=demo(); self.assertEqual(b,json.loads((Path(__file__).parent/'examples/demo.json').read_text()))
        q=b['queries'][0]; p=b['pages'][0]; self.assertEqual(q['events'][0]['near'],[p['id']]); self.assertEqual(p['visitCount'],2)
        self.assertIsNone(next(p for p in b['pages'] if p['sources']==['Záložky'])['lastVisit'])
