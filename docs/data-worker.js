const fold = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('cs');
const tokens = s => fold(s.trim()).split(/\s+/).filter(Boolean);
const matches = (text, words) => words.every(w => text.includes(w));
const collator = new Intl.Collator('cs', {numeric: true});
const dateFormat = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit'});
const dateKey = time => time == null ? '' : dateFormat.format(time);
const inDates = (key, f) => (!f.from && !f.to) || (!!key && (!f.from || key >= f.from) && (!f.to || key <= f.to));
const sorters = {
  newest: (a,b) => (b.lastVisit??-Infinity)-(a.lastVisit??-Infinity),
  oldest: (a,b) => (a.firstVisit??Infinity)-(b.firstVisit??Infinity),
  visits: (a,b) => b.visitCount-a.visitCount || sorters.newest(a,b),
  abc: (a,b) => collator.compare(a.title||a.url,b.title||b.url),
};
let data, status = {}, reviewed = {};
const phase = id => status[id] || 'new';
const visit = kind => kind==='history'||kind==='activity-visit';
const selected = (list,v) => !list?.length||list.includes(v);
const eventMatch = (e,f) => selected(f.sources,e.group)&&inDates(e.day,f);
const validId = (id, prefix) => typeof id === 'string' && new RegExp(`^${prefix}-[0-9a-f]{24}$`).test(id);

const MiB=1024*1024;
const strings=value=>Array.isArray(value)&&value.every(s=>typeof s==='string');
const timestamp=value=>value===null||(Number.isSafeInteger(value)&&Math.abs(value)<=8640000000000000);
const index=(n,list)=>Number.isInteger(n)&&n>=0&&n<list.length;

async function readBundle(blob){
  const magic=new Uint8Array(await blob.slice(0,2).arrayBuffer());
  const gzip=magic[0]===31&&magic[1]===139;
  if(blob.size>(gzip?32:128)*MiB)throw Error('Soubor překračuje limit 32 MiB pro gzip nebo 128 MiB pro JSON.');
  if(!gzip)return JSON.parse(await blob.text());
  let bytes=0;
  const limit=new TransformStream({transform(chunk,controller){
    bytes+=chunk.byteLength;
    if(bytes>128*MiB)throw Error('Soubor po rozbalení překračuje limit 128 MiB.');
    controller.enqueue(chunk);
  }});
  return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip')).pipeThrough(limit)).json();
}

function validatePage(p){
  if(!p.url.trim()||!strings(p.originalUrls)||!strings(p.titles)||!strings(p.sources)||
     (p.title!==null&&typeof p.title!=='string')||!timestamp(p.firstVisit)||!timestamp(p.lastVisit)||
     !Number.isSafeInteger(p.visitCount)||p.visitCount<0||!p.evidence.length){
    throw Error('Soubor obsahuje neplatná data stránky.');
  }
  if(/^https?:/i.test(p.url)){
    try{new URL(p.url);}catch{throw Error('Soubor obsahuje neplatnou webovou adresu.');}
  }
  for(const record of p.evidence){
    if(!Array.isArray(record)||record.length!==6||typeof record[0]!=='string'||typeof record[1]!=='string'||
       !timestamp(record[2])||!index(record[3],p.originalUrls)||(record[4]!==null&&!index(record[4],p.titles))){
      throw Error('Soubor obsahuje neplatný záznam návštěvy.');
    }
  }
}

function prepare(b) {
  if (b?.version !== 1 || !Array.isArray(b.pages) || !Array.isArray(b.queries)) throw Error('Tento soubor není datový balíček Stopaře verze 1.');
  const f=b.filters;
  if(!f?.pageSources||!f.querySources||!Array.isArray(f.defaultPages)||!Array.isArray(f.defaultQueries)) throw Error('Tento balíček je starší. Načti nově připravený soubor; uložený postup zůstane.');
  if(!strings(f.defaultPages)||!strings(f.defaultQueries))throw Error('Soubor obsahuje neplatný výběr zdrojů.');
  if(b.incident!==undefined&&(
    typeof b.incident!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(b.incident)||
    !Number.isFinite(Date.parse(b.incident))||new Date(b.incident).toISOString().slice(0,10)!==b.incident
  ))throw Error('Soubor obsahuje neplatné datum ztráty.');
  const pages = new Map(), queries = new Map(), categories = new Set(), queryCategories = new Set(), pageSources = new Set(), querySources = new Set();
  for (const p of b.pages) {
    if (!p || !validId(p.id,'p') || pages.has(p.id) || typeof p.url !== 'string' || typeof p.domain !== 'string' || typeof p.category !== 'string' || !Array.isArray(p.sources) || !Array.isArray(p.evidence) || !Array.isArray(p.originalUrls)) throw Error('Soubor obsahuje neplatný záznam stránky.');
    validatePage(p);
    p.groups=new Map();
    p.domainKey=fold(p.domain);
    for (const [source, kind, t] of p.evidence) {
      const group=f.pageSources[source]?.[kind];
      if(typeof group!=='string')throw Error('Soubor neobsahuje zdroj některé stránky.');
      pageSources.add(group);
      if(!p.groups.has(group))p.groups.set(group,new Set());
      if(t!=null&&visit(kind))p.groups.get(group).add(dateKey(t));
    }
    p.search = fold([p.title,p.url,p.domain,...(p.titles||[]),...p.originalUrls].join('\n'));
    pages.set(p.id,p); categories.add(p.category);
  }
  for (const q of b.queries) {
    if (!q || !validId(q.id,'q') || queries.has(q.id) || typeof q.text !== 'string' || typeof q.category!=='string' || !Array.isArray(q.events)) throw Error('Soubor obsahuje neplatný záznam dotazu.');
    if(!q.events.length||q.events.some(e=>!e||!timestamp(e.time)||typeof e.source!=='string'||
      !strings(e.near)||e.near.some(id=>!pages.has(id))||(e.searchPage!=null&&!pages.has(e.searchPage)))){
      throw Error('Soubor obsahuje neplatný výskyt dotazu nebo odkaz na chybějící stránku.');
    }
    q.search = fold(q.text);
    q.linked = [...new Set(q.events.flatMap(e=>e.near).filter(id=>pages.has(id)))];
    queryCategories.add(q.category);
    q.events.sort((a,b)=>(b.time??-Infinity)-(a.time??-Infinity));
    for (const e of q.events) {
      e.day = dateKey(e.time);
      e.group=f.querySources[e.source];
      if(typeof e.group!=='string')throw Error('Soubor neobsahuje zdroj některého dotazu.');
      querySources.add(e.group);
    }
    queries.set(q.id,q);
  }
  const order=(set,defaults=[])=>[...new Set([...defaults,...[...set].sort(collator.compare)])];
  return {pages,queries,meta:{categories:order(categories),queryCategories:order(queryCategories),pageSources:order(pageSources,f.defaultPages),querySources:order(querySources,f.defaultQueries),defaultPages:f.defaultPages,defaultQueries:f.defaultQueries},recent:[...pages.values()].sort(sorters.newest)};
}

function summary(p) {
  const {id,url,title,domain,category,lastVisit,visitCount,isImage} = p;
  return {id,url,title,domain,category,lastVisit,visitCount,isImage};
}

function stats() {
  const s = Object.fromEntries(['vsechny','dotazy','bez-vysledku'].map(key=>[key,{done:0,total:0}]));
  const add=(key,done)=>{s[key].total++;if(done)s[key].done++;};
  for(const p of data.pages.values())if(data.meta.defaultPages.some(s=>p.groups.has(s)))add('vsechny',phase(p.id)!=='new');
  for(const q of data.queries.values())if(q.events.some(e=>data.meta.defaultQueries.includes(e.group))) {
    if(q.linked.length)add('dotazy',q.linked.every(id=>phase(id)!=='new'));
    else add('bez-vysledku',reviewed[q.id]);
  }
  return s;
}

const size = 20;
function paginate(items, n, anchor, map = x=>x) {
  const index=anchor?items.findIndex(item=>item.id===anchor):-1;
  if(index>=0)n=Math.floor(index/size);
  const page = Math.min(Math.max(0,n),Math.max(0,Math.ceil(items.length/size)-1));
  return {page,total:items.length,items:items.slice(page*size,(page+1)*size).map(map)};
}

function results({route,filters:f,page,anchor,allIds=false}) {
  const words = tokens(f.text);
  if (route==='dotazy'||route==='bez-vysledku') {
    const queries=[];
    for (const q of data.queries.values()) {
      if(route==='dotazy'?(!q.linked.length||q.linked.every(id=>phase(id)!=='new')):(q.linked.length||Boolean(reviewed[q.id])!==Boolean(f.pastQueries)))continue;
      if (!selected(f.categories,q.category)||!matches(q.search,words)) continue;
      const events=q.events.filter(e=>eventMatch(e,f));
      if (events.length) queries.push({id:q.id,text:q.text,category:q.category,count:events.length,last:events[0].time});
    }
    queries.sort((a,b)=>(b.last??-Infinity)-(a.last??-Infinity));
    return {queries:paginate(queries,page,anchor)};
  }
  const required={zachovane:'kept',ignorovane:'ignored'}[route]||'new';
  const counts=new Map(), rows=[], domainFilter=new Set(f.domains), needle=fold(f.web||'');
  for(const p of data.recent){
    if((required&&phase(p.id)!==required)||!selected(f.categories,p.category)||!matches(p.search,words))continue;
    let hit=false;
    for(const [group,dates] of p.groups){
      if(selected(f.sources,group)&&(!f.from&&!f.to||[...dates].some(d=>inDates(d,f)))){hit=true;break;}
    }
    if(!hit)continue;
    if(p.domainKey.includes(needle)||domainFilter.has(p.domain))counts.set(p.domain,(counts.get(p.domain)||0)+1);
    if(!domainFilter.size||domainFilter.has(p.domain))rows.push(p);
  }
  if(allIds)return rows.map(p=>p.id);
  if(Object.hasOwn(sorters,f.sort)&&f.sort!=='newest')rows.sort(sorters[f.sort]);
  const offers=[...counts].filter(([d])=>!domainFilter.has(d)).sort((a,b)=>b[1]-a[1]||collator.compare(a[0],b[0]));
  const shown=offers.slice(0,f.webLimit||8);
  return {pages:paginate(rows,page,anchor,summary),webs:[...domainFilter].map(d=>[d,counts.get(d)||0]).concat(shown),moreWebs:offers.length>shown.length};
}

const actions = {
  async load(blob) {
    const b=await readBundle(blob);
    data=prepare(b);
    return {...data.meta,incident:b.incident,pageCount:data.pages.size};
  },
  state(s) { status=s.pages; reviewed=s.queries; },
  results, stats,
  detail(id) {
    const p=data.pages.get(id);
    const records=p.evidence.filter(e=>visit(e[1])&&e[2]!=null).sort((a,b)=>a[2]-b[2]);
    const history=records.filter(([,kind])=>kind==='history');
    let i=0;
    const visits=records.filter(([source,kind,time])=>{
      if(source!=='Chrome'||kind!=='activity-visit')return true;
      // Each history entry can account for at most one Chrome activity entry.
      while(i<history.length&&history[i][2]<time-1000)i++;
      if(i<history.length&&history[i][2]<=time+1000){i++;return false;}
      return true;
    });
    return {visitCount:p.visitCount,visits:visits.reverse().map(([s,k,t])=>[s,k,t])};
  },
  query(id,start,f) {
    const events=data.queries.get(id).events.filter(e=>eventMatch(e,f));
    return {total:events.length,events:events.slice(start,start+12).map(e=>({time:e.time,source:e.group,related:e.near.length,near:e.near.map(id=>data.pages.get(id)).filter(p=>p&&phase(p.id)==='new').map(summary),searchPage:e.searchPage&&phase(e.searchPage)==='new'&&data.pages.has(e.searchPage)?summary(data.pages.get(e.searchPage)):null}))};
  },
  selected() { return [...data.pages.values()].filter(p=>phase(p.id)==='kept').sort(sorters.abc).map(summary); },
  filteredIds(route,f) {
    return results({route,filters:f,page:0,allIds:true});
  },
};

self.onmessage=async ({data:{id,op,args}})=>{
  try { self.postMessage({id,value:await actions[op](...args)}); }
  catch(e) { self.postMessage({id,error:op==='load' && !e.message.startsWith('Tento') && !e.message.startsWith('Soubor')?'Soubor se nepodařilo načíst. Vyber balíček Stopaře ve formátu JSON nebo JSON.GZ.':e.message}); }
};
