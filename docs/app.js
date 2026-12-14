const $ = s => document.querySelector(s);
const app = $('#app');
const tabs = {prehled:'Přehled',vsechny:'Všechny navštívené stránky',dotazy:'Co jsem googlila a kam jsem pak šla','bez-vysledku':'Co jsem googlila, ale bez výsledku',zachovane:'Zachovat',ignorovane:'Ignorovat',zaloha:'Export a záloha'};
const states = {new:'K projití',kept:'Zachováno',ignored:'Ignorováno'};
const isQuery=id=>id==='dotazy'||id==='bez-vysledku';
const migrate=s=>({pages:Object.fromEntries(Object.entries(s.pages).filter(([,state])=>state==='kept'||state==='ignored')),queries:s.queries});
const empty = () => ({pages:{},queries:{}});
let progress=empty(), meta, route, view, resultsBox, epoch=0, searchTimer, db, rpcId=0, loading=true, revision=0;
const worker=new Worker('data-worker.js');
const pending=new Map();
worker.onmessage=({data:{id,value,error}})=>{ const p=pending.get(id); if(!p)return; pending.delete(id); error?p.reject(Error(error)):p.resolve(value); };
worker.onerror=()=>{ for(const p of pending.values()) p.reject(Error('Zpracování dat se zastavilo. Obnov stránku.')); pending.clear(); };
const rpc=(op,...args)=>new Promise((resolve,reject)=>{const id=++rpcId; pending.set(id,{resolve,reject}); worker.postMessage({id,op,args});});

const getLocal=(k,fallback)=>{try{return JSON.parse(localStorage.getItem('stopar-'+k))??fallback;}catch{return fallback;}};
const local=(k,v)=>{try{localStorage.setItem('stopar-'+k,JSON.stringify(v));}catch{/* optional view restore */}};
const views=getLocal('review-views',{});
const store=()=>new Promise((resolve,reject)=>{const req=indexedDB.open('stopar',1); req.onupgradeneeded=()=>req.result.createObjectStore('local'); req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);});
const read=k=>new Promise((resolve,reject)=>{const r=db.transaction('local').objectStore('local').get(k); r.onsuccess=()=>resolve(r.result); r.onerror=()=>reject(r.error);});
const write=(k,v)=>new Promise((resolve,reject)=>{const tx=db.transaction('local','readwrite');tx.objectStore('local').put(v,k);tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error);});

function node(tag,attrs={},...children){
  const el=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)) {
    if(k.startsWith('on')) el.addEventListener(k.slice(2),v);
    else if(v!==false && v!=null) el.setAttribute(k,v===true?'':v);
  }
  for(const child of children.flat(Infinity)) if(child!=null&&typeof child!=='boolean') el.append(child);
  return el;
}
const p=(text,cls)=>node('p',{class:cls},text);
const btn=(text,fn,cls)=>node('button',{type:'button',onclick:fn,class:cls},text);
const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Prague',day:'2-digit',month:'2-digit',year:'numeric'});
const clock=new Intl.DateTimeFormat('cs',{timeZone:'Europe/Prague',hour:'2-digit',minute:'2-digit'});
const day=t=>t==null?'datum neznámé':fmt.format(t);
const stamp=t=>t==null?day(t):`${day(t)} v ${clock.format(t)}`;
const count=n=>n.toLocaleString('cs');
function safeURL(s){
  try{
    const u=new URL(s);
    if(u.username||u.password||!['http:','https:'].includes(u.protocol))return null;
    return u.href;
  }catch{return null;}
}
const external=(url,label)=>node('a',{href:url,target:'_blank',rel:'noopener noreferrer',class:'button'},label);
function notify(text){$('#message').textContent=text;$('#notice').hidden=false;}
function report(err){notify(err?.message||'Něco se nepovedlo. Zkus to znovu.');}
$('#dismiss').onclick=()=>{$('#notice').hidden=true;};
const theme=$('#theme'); theme.value=getLocal('theme','auto');
function setTheme(){
  if(theme.value==='auto')delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme=theme.value;
}
theme.onchange=()=>{setTheme();local('theme',theme.value);};
setTheme();

function saveView(){
  if(!view||loading)return;
  view.scroll=window.scrollY;
  if(route!=='prehled'&&route!=='zaloha'){
    const top=$('.mode-toggle')?.offsetHeight||0;
    const first=[...resultsBox.querySelectorAll('article.card')].find(el=>el.getBoundingClientRect().bottom>top);
    if(first){view.anchor=first.dataset.key;view.offset=first.getBoundingClientRect().top;}
    if(route==='vsechny'||isQuery(route))local('resume',{route,time:Date.now()});
  }
  local('review-views',views);
}
let debounceScroll;
window.addEventListener('scroll',()=>{clearTimeout(debounceScroll);debounceScroll=setTimeout(saveView,100);},{passive:true});
window.addEventListener('pagehide',saveView);
history.scrollRestoration='manual';
const defaults=id=>({sources:id==='vsechny'?[...meta.defaultPages]:isQuery(id)?[...meta.defaultQueries]:[]});
function go(id,patch){
  if(patch) views[id]={filters:{...defaults(id),...views[id]?.filters,...patch},quick:!!views[id]?.quick,page:0,scroll:0};
  if(location.hash==='#'+id){if(patch){view=views[id];render(true);}}else location.hash=id;
}
window.addEventListener('hashchange',()=>{saveView();render(true);});
const chooseFile=id=>()=>$(id).click();

let activity=getLocal('activity',{});
function today(){
  const date=day(Date.now());
  if(activity.date!==date)Object.assign(activity,{date,kept:0,ignored:0,queries:0});
  return activity;
}
function backupStatus(){
  const box=$('#backup-status');if(!box)return;
  box.replaceChildren();
  if(route==='zaloha')box.append(p(activity.exported?`Poslední export zálohy: ${stamp(activity.exported)}`:'Zatím bez exportu zálohy.'));
  if(activity.changes>=500){
    box.append(p(`Od poslední zálohy: ${count(activity.changes)} změn.`));
    if(route!=='zaloha')box.append(btn('Zálohovat postup',exportProgress,'primary'));
  }
}
async function apply(bucket,entries){
  const stats=today();
  for(const [,value] of entries)if(value)stats[bucket==='pages'?value:'queries']++;
  stats.changes=(stats.changes||0)+entries.length;
  local('activity',stats);backupStatus();
  for(const [id,value] of entries) if(value) progress[bucket][id]=value;else delete progress[bucket][id];
  const rev=++revision;
  const changed=new Set(entries.map(([id])=>id));
  for(const el of resultsBox.querySelectorAll('[data-entry], [data-key]')){
    if(changed.has(el.dataset.entry||el.dataset.key))el.remove();
  }
  const stored=write('progress',progress).catch(()=>notify('Postup se nepodařilo uložit. Zálohuj ho v sekci Export a záloha.'));
  try{
    await rpc('state',progress);
    if(rev===revision) await refresh({keepScroll:true});
    await stored;
  }catch(e){report(e);}
}

function makeSearch(label,placeholder){
  const input=node('input',{id:'search',type:'search',placeholder,autocomplete:'off',value:view.filters.text||'',oninput:e=>{
    view.filters.text=e.target.value; view.page=0; saveView(); clearTimeout(searchTimer);
    searchTimer=setTimeout(()=>refresh(),130);
  }});
  return node('div',{class:'search'},node('label',{},label,node('span',{},icon('search'),input)));
}
function control(label,key,values){
  const input=node('select',{'aria-label':label,onchange:e=>setFilter(key,e.target.value)},values.map(([value,text])=>node('option',{value},text)));
  input.value=view.filters[key]??values[0][0];
  return node('label',{},label,input);
}
const displayDate=iso=>iso?iso.split('-').reverse().join('.'):'';
function parseDate(text){
  const value=text.trim();
  if(!value)return '';
  const m=/^(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{4})$/.exec(value)||/^(\d{2})(\d{2})(\d{4})$/.exec(value);
  if(!m||m[3]==='0000')return null;
  const iso=`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
  const date=new Date(iso+'T00:00:00Z');
  return !Number.isNaN(+date)&&date.toISOString().slice(0,10)===iso?iso:null;
}
function periods(inputs,applyDates){
  const incident=Date.parse(meta.incident??'2026-12-10');
  const select=node('select',{'aria-label':'Rychlé období'},['Vybrat období','Den před ztrátou','7 dní před ztrátou','30 dní před ztrátou','3 měsíce před ztrátou','Rok před ztrátou','Celé období'].map(text=>node('option',{},text)));
  select.onchange=()=>{
    const n=select.selectedIndex;select.selectedIndex=0;
    if(!n)return;
    if(n===6)inputs.from.value=inputs.to.value='';
    else {
      const start=new Date(incident),end=new Date(incident);
      end.setUTCDate(end.getUTCDate()-1);
      if(n<=3)start.setUTCDate(start.getUTCDate()-[0,1,7,30][n]);
      else {
        const day=start.getUTCDate();
        start.setUTCMonth(start.getUTCMonth()-(n===4?3:12),1);
        const last=new Date(start);last.setUTCMonth(last.getUTCMonth()+1,0);
        start.setUTCDate(Math.min(day,last.getUTCDate()));
      }
      inputs.from.value=displayDate(start.toISOString().slice(0,10));
      inputs.to.value=displayDate(end.toISOString().slice(0,10));
    }
    applyDates();
  };
  return node('div',{class:'filters'},node('label',{},'Rychlé období',select));
}
function dateFields(){
  const f=view.filters;
  const error=node('p',{id:'date-error',class:'date-error',role:'alert',hidden:true});
  function clearError(){error.hidden=true;Object.values(inputs).forEach(i=>i.removeAttribute('aria-invalid'));}
  const inputs=Object.fromEntries(['from','to'].map(key=>[key,node('input',{type:'text',autocomplete:'off',placeholder:'dd.mm.rrrr',value:displayDate(f[key]),'aria-describedby':'date-hint date-error',oninput:clearError})]));
  function fail(text,keys){error.textContent=text;error.hidden=false;keys.forEach(k=>inputs[k].setAttribute('aria-invalid','true'));inputs[keys[0]].focus();}
  function applyDates(e){
    e?.preventDefault();clearError();
    const from=parseDate(inputs.from.value),to=parseDate(inputs.to.value);
    if(from===null)return fail('Zadej platné datum Od, například 1.3.2025.',['from']);
    if(to===null)return fail('Zadej platné datum Do, například 31.12.2025.',['to']);
    if(from&&to&&from>to)return fail('Datum Od musí být stejné nebo dřívější než datum Do.',['from','to']);
    inputs.from.value=displayDate(from);inputs.to.value=displayDate(to);
    f.from=from;setFilter('to',to);
  }
  const field=(key,label)=>node('div',{class:'date-bound'},node('label',{},label,inputs[key]),btn(`Smazat datum ${label}`,()=>{inputs[key].value='';clearError();setFilter(key,'');inputs[key].focus();}));
  return node('section',{},periods(inputs,applyDates),node('form',{class:'date-form',onsubmit:applyDates},node('div',{class:'filters'},field('from','Od'),field('to','Do')),node('p',{id:'date-hint',class:'muted filter-help'},'Zadej třeba 1.3.2025 nebo 01032025.'),error,node('button',{type:'submit'},'Použít období')));
}
const sorts=[['newest','Nejnovější návštěva'],['oldest','Nejstarší návštěva'],['visits','Počet návštěv v Chromu'],['abc','Abecedně']];
function setFilter(key,value){
  view.filters[key]=value;
  if(key==='webLimit')return refresh({anchor:view.anchor});
  view.page=0;view.cursor=0;
  $('.filter-panel').dataset.changed='true';
  refresh();
}
function toggleFilter(key,value,enabled){const next=new Set(view.filters[key]||[]);if(enabled)next.add(value);else next.delete(value);setFilter(key,[...next]);}
function checkGroup(label,key,values){
  const checks=values.map(value=>node('input',{type:'checkbox',checked:view.filters[key]?.includes(value),onchange:e=>toggleFilter(key,value,e.target.checked)}));
  const all=key==='sources'?btn('Vybrat všechny zdroje',()=>{checks.forEach(c=>c.checked=true);setFilter(key,[...values]);}):null;
  return node('fieldset',{class:'check-group'},node('legend',{},label),node('div',{class:'check-grid'},values.map((value,i)=>node('label',{},checks[i],value))),all);
}
let webOptions, pageCaption;
function restartResults(){
  view.page=0;view.cursor=0;view.scroll=0;
  delete view.anchor;delete view.offset;
  local('review-views',views);
  window.scrollTo(0,0);
  render(false);
}
function filterBox(){
  const f=view.filters,q=isQuery(route);
  const past=route==='bez-vysledku'?node('label',{class:'past-queries'},node('input',{type:'checkbox',checked:f.pastQueries,onchange:e=>setFilter('pastQueries',e.target.checked)}),'Prošlá hledání'):null;
  webOptions=q?null:node('div',{class:'web-options check-grid'});
  const web=q?null:node('fieldset',{class:'check-group'},node('legend',{},'Web'),node('label',{class:'web-search'},'Najít web',node('input',{type:'search',placeholder:'Např. kuchyne.example',value:f.web||'',oninput:e=>{
    const active=view;active.filters.web=e.target.value;active.filters.webLimit=8;saveView();clearTimeout(searchTimer);searchTimer=setTimeout(()=>{if(view===active)refresh({anchor:active.anchor});},130);
  }})),webOptions);
  const dialog=node('dialog',{class:'sheet filter-panel','aria-label':'Filtry'});
  const close=()=>{
    dialog.close();
    if(dialog.dataset.changed)restartResults();
    else window.scrollTo(0,Number(dialog.dataset.scroll));
  };
  dialog.oncancel=e=>{e.preventDefault();close();};
  const resetFilters=()=>{
    view.filters={...defaults(route),text:f.text};
    dialog.close();restartResults();
  };
  dialog.append(node('div',{class:'row'},node('h2',{},'Filtry'),btn('Zavřít',close)),
    node('div',{class:'filter-body'},past,dateFields(),!q&&control('Řazení','sort',sorts),web,
      checkGroup('Kategorie','categories',q?meta.queryCategories:meta.categories),
      checkGroup('Původní zdroj','sources',q?meta.querySources:meta.pageSources),
      p('Bez zaškrtnutí se použijí všechny možnosti v dané skupině.','muted')),
    node('div',{class:'row'},btn('Obnovit výchozí filtry',resetFilters),btn('Zobrazit výsledky',close,'primary show-results')));
  return node('div',{},dialog,node('div',{class:'row',id:'chips'}));
}

function updateFilters(total){
  $('.show-results').textContent=`Zobrazit výsledky (${count(total)})`;
  const f=view.filters,chips=[];
  const sources=f.sources||[],base=defaults(route).sources;
  const customSources=sources.length!==base.length||base.some(s=>!sources.includes(s));
  const groups=[customSources,f.domains?.length,f.categories?.length,f.from||f.to,f.pastQueries,f.sort&&f.sort!=='newest'].filter(Boolean).length;
  const badge=$('.filter-count');badge.hidden=!groups;badge.textContent=groups||'';
  function chip(label,key,value){
    chips.push(btn(`${label} ×`,()=>{view.filters[key]=value;restartResults();},'chip'));
  }
  for(const key of ['domains','categories','sources']){
    const values=f[key]||[];
    if(key==='sources'&&!customSources)continue;
    for(const value of values)chip(value||'Bez domény',key,values.filter(v=>v!==value));
  }
  if(customSources&&!sources.length)chip('Všechny zdroje','sources',base);
  if(f.sort&&f.sort!=='newest')chip(sorts.find(([key])=>key===f.sort)?.[1]||'Řazení','sort','newest');
  if(f.from)chip('Od '+displayDate(f.from),'from','');
  if(f.to)chip('Do '+displayDate(f.to),'to','');
  if(f.pastQueries)chip('Prošlá hledání','pastQueries',false);
  $('#chips').replaceChildren(...chips);
}

function overview(s){
  const last=getLocal('resume',{}),a=today();
  const rows=Object.entries(s).map(([id,{done,total}])=>{
    const percent=total?Math.round(done/total*100):0;
    return node('div',{},node('dt',{},node('a',{href:'#'+id},tabs[id])),
      node('dd',{},`${count(done)} / ${count(total)}`),
      node('dd',{class:'meter'},node('progress',{value:done,max:total||1,'aria-label':tabs[id]}),`${percent} %`));
  });
  return node('section',{class:'panel'},
    Object.hasOwn(s,last.route)&&node('div',{class:'resume'},btn('Pokračovat v procházení →',()=>go(last.route),'primary'),p(`${tabs[last.route]} · ${stamp(last.time)}`,'muted')),
    node('h2',{},'Hotovo / celkem'),node('dl',{class:'overview'},rows),
    p('Počítáno z výchozích zdrojů. Nastavení filtrů tato čísla nemění.','muted'),
    node('h2',{},'Dnešní rozhodnutí'),p(`Zachovat: ${count(a.kept)} · Ignorovat: ${count(a.ignored)} · Projité dotazy: ${count(a.queries)}`));
}

function navigation(){
  const nav=node('nav',{class:'nav','aria-label':'Hlavní nabídka'});
  const links=[['prehled','Přehled','⌂'],['vsechny','Stránky','▤'],['dotazy','Hledání','⌕'],['zachovane','Zachovat','♡'],['zaloha','Více','⋯']];
  for(const [id,label,icon] of links){
    const options=id==='dotazy'?['dotazy','bez-vysledku']:id==='zaloha'?['ignorovane','zaloha']:null;
    let item;
    if(options){
      const menu=node('dialog',{class:'sheet menu','aria-label':label});
      menu.append(...options.map(key=>node('a',{class:'button',href:'#'+key,onclick:()=>menu.close()},tabs[key])),btn('Zavřít',()=>menu.close()));
      app.append(menu);item=btn(label,()=>menu.showModal());
    }else item=node('a',{href:'#'+id},label);
    if(options?options.includes(route):id===route)item.setAttribute('aria-current','page');
    item.prepend(node('span',{'aria-hidden':'true'},icon));nav.append(item);
  }
  app.append(nav);
}
function storageInfo(){
  const status=p('Ověřuji úložiště…','muted');
  const request=btn('Požádat o trvalé úložiště',()=>check(true));
  async function check(ask){
    try{
      const persistent=ask?await navigator.storage.persist():await navigator.storage.persisted();
      status.textContent=`Místní úložiště: ${persistent?'trvalé':'běžné'}.`;
      request.hidden=persistent||!navigator.storage.persist;
    }catch{status.textContent='Stav úložiště se nepodařilo zjistit.';request.hidden=true;}
  }
  check(false);
  return node('section',{class:'panel'},node('h2',{},`Načteno stránek: ${count(meta.pageCount)}`),status,request);
}
function icon(name){
  const paths={list:'M4 5h1m4 0h11M4 12h1m4 0h11M4 19h1m4 0h11',cards:'M4 8h13v13H4zM8 4h13v13',filters:'M3 7h6m4 0h8M3 17h10m4 0h4M9 5h4v4H9zM13 15h4v4h-4z',search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6'};
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',paths[name]);svg.append(path);
  return svg;
}
function modeToggle(){
  const mode=btn(view.quick?'Přepnout na seznam':'Přepnout na karty',()=>{
    saveView();view.quick=!view.quick;
    local('review-views',views);render(true,true);
  });
  mode.prepend(icon(view.quick?'list':'cards'));
  const filters=btn('Filtry',()=>{
    const dialog=$('.filter-panel');
    dialog.dataset.scroll=window.scrollY;
    dialog.showModal();
  },'primary filter-toggle');
  filters.setAttribute('aria-haspopup','dialog');
  filters.prepend(icon('filters'));filters.append(node('span',{class:'filter-count',hidden:true}));
  return node('div',{class:'mode-toggle',role:'group','aria-label':'Zobrazení a filtry'},mode,filters);
}
function render(restore,switching=false){
  clearTimeout(searchTimer);clearTimeout(debounceScroll);epoch++;
  route=Object.hasOwn(tabs,location.hash.slice(1))?location.hash.slice(1):'prehled';
  view=meta?(views[route]??={filters:defaults(route),page:0,scroll:0}):null;
  const y=restore?view?.scroll:window.scrollY;
  app.replaceChildren();app.setAttribute('aria-busy',String(loading));
  if(loading){app.append(p('Načítám Stopaře…'));return;}
  if(!meta){
    app.append(node('section',{class:'panel intro'},p('OBNOVA KARET','eyebrow'),node('h1',{},'Najdi stránky, které ti zmizely'),p('Načti připravenou historii. Stopař ti pomůže projít staré návštěvy a hledání a vybrat, co chceš zachovat.','lead'),btn('Načíst historii ze souboru',chooseFile('#dataset-file'),'primary'),p('Soubor s historií zůstane v tomto prohlížeči.','privacy muted')));
    if(db&&$('#notice').hidden===false)app.append(erasePanel());
    return;
  }
  navigation();
  app.append(node('h1',{},tabs[route]));
  if(route!=='prehled'&&route!=='zaloha')app.append(modeToggle());
  app.append(node('aside',{id:'backup-status'}));backupStatus();
  if(route==='zaloha'){
    app.append(storageInfo());
    app.append(node('section',{class:'panel'},node('h2',{},'Zachované stránky'),p('HTML soubor importuj do záložek v Chromu na počítači. Složky se pak mohou synchronizovat do telefonu.','muted'),node('div',{class:'row'},btn('Stáhnout záložky HTML',()=>exportPages('html'),'primary'),btn('Stáhnout seznam adres',()=>exportPages('txt')),btn('Stáhnout CSV',()=>exportPages('csv')))),
      node('section',{class:'panel'},node('h2',{},'Postup procházení'),p('Záloha postupu obsahuje tvoje rozhodnutí. Na novém zařízení načti nejdřív stejný soubor s historií a potom zálohu.','muted'),node('div',{class:'row'},btn('Zálohovat postup',exportProgress),btn('Obnovit postup ze zálohy',chooseFile('#progress-file')),btn('Resetovat postup',reset,'danger'))),
      node('section',{class:'panel'},node('h2',{},'Historie v zařízení'),p('Pokud prohlížeč vymaže data webu, načti znovu historii a zálohu postupu. Nahrání jiného balíčku ponechá rozhodnutí pro stránky se stejnou adresou.','muted'),btn('Načíst jiný datový soubor',chooseFile('#dataset-file'))));
    app.append(erasePanel());
  }else if(route!=='prehled'){
    pageCaption=p(route==='dotazy'?'Hledané výrazy a stránky navštívené krátce poté. Časová blízkost je jen možná souvislost.':route==='bez-vysledku'?'K těmhle dotazům jsme v historii nenašli žádnou přiřazenou navštívenou stránku.':'','lead');
    app.append(pageCaption,makeSearch(isQuery(route)?'Hledat ve starých dotazech':'Hledat stránky',isQuery(route)?'Např. švestkový koláč':'Zkus část názvu nebo adresy'),filterBox());
  }
  resultsBox=node('section',{class:'jump','aria-label':'Výsledky',tabindex:'-1'});app.append(resultsBox);
  const dest=resultsBox;
  const anchor=restore&&view.anchor,offset=view.offset;
  refresh({anchor}).then(()=>{
    if(dest!==resultsBox||!dest.isConnected)return;
    const card=anchor&&[...dest.querySelectorAll('.card')].find(el=>el.dataset.key===anchor);
    if(restore&&view.quick&&$('.quick'))$('.quick').scrollIntoView();
    else if(switching&&card)card.scrollIntoView();
    else window.scrollTo(0,card?window.scrollY+card.getBoundingClientRect().top-offset:y||0);
  });
}

const pageSize=20;
function pager(group,key){
  const max=Math.ceil(group.total/pageSize);if(max<2)return null;
  function change(n){view[key]=n;saveView();refresh().then(()=>{const target=resultsBox.querySelector(key==='queryPage'?'#query-results':'#page-results')||resultsBox;target.focus({preventScroll:true});target.scrollIntoView({block:'start'});});}
  const prev=btn('← Předchozí',()=>change(group.page-1)),next=btn('Další →',()=>change(group.page+1));
  prev.disabled=group.page===0;next.disabled=group.page>=max-1;
  return node('nav',{class:'row pager','aria-label':'Stránkování výsledků'},prev,node('small',{},`${count(group.page+1)} / ${count(max)}`),next);
}

function pageCard(entry,compact=false){
  const {id,url,title,domain,category,lastVisit,visitCount}=entry; const state=progress.pages[id]||'new';
  const href=safeURL(url);
  const open=href?external(href,'Otevřít stránku'):node('small',{},'Tuto adresu nelze otevřít jako web.');
  const decide=value=>apply('pages',[[id,value]]);
  const bar=node('div',{class:'decisions'},
    state!=='kept'&&btn('Zachovat',()=>decide('kept'),'primary'),
    state!=='ignored'&&btn('Ignorovat',()=>decide('ignored'),'ignore'),
    state!=='new'&&btn('Vrátit k projití',()=>decide(null)));
  const heading=href?node('a',{href,target:'_blank',rel:'noopener noreferrer'},title||url):title||url;
  if(compact)return node('li',{class:'related-page','data-entry':id},node('strong',{},heading),node('small',{},domain||'Bez domény'),open,bar);
  const detail=node('details',{},node('summary',{},'Kdy a kde se objevila'));
  detail.addEventListener('toggle',async()=>{
    if(!detail.open||detail.children.length>1)return;
    detail.append(p(url,'url'),p('Načítám podrobnosti…','muted'));
    try{
      const d=await rpc('detail',id);detail.lastChild.remove();
      const records=node('ul');
      function more(container,values,make){const start=container.children.length;container.append(...values.slice(start,start+25).map(make));return container.children.length<values.length;}
      const addRecords=()=>more(records,d.visits,([s,k,t])=>node('li',{},`${stamp(t)} · ${k==='history'?'Historie Chrome':s==='Chrome'?'Aktivita Chrome':`Aktivita Google: ${s}`}`));
      const show=(label,fn)=>btn(label,e=>{if(!fn())e.currentTarget.remove();});
      detail.append(p(`Návštěvy v historii Chrome: ${count(d.visitCount)}.`));
      if(!d.visits.length)detail.append(p('Datum návštěvy v exportu není.','muted'));
      detail.append(records);
      if(addRecords())detail.append(show('Další záznamy',addRecords));
    }catch{detail.lastChild.textContent='Podrobnosti se nepodařilo načíst.';}
  });
  return node('article',{class:'card','data-entry':id,'data-key':id},
    node('div',{class:'meta'},node('small',{},domain||'Bez domény'),node('span',{class:'chip'},states[state])),
    node('h3',{},heading),p(`${category}${entry.isImage&&category!=='Obrázky'?' · obrázek':''} · ${lastVisit==null?'Bez doložené návštěvy':`Poslední návštěva: ${day(lastVisit)}`} · Návštěvy v historii Chrome: ${count(visitCount)}`,'muted'),open,detail,bar);
}

const openQueries=new Map();
function queryCard(q){
  const manual=route==='bez-vysledku';
  const detail=node('details',{open:openQueries.has(q.id)||(view.quick&&!manual)},node('summary',{},manual?'Kdy jsem hledala':'Kdy jsem hledala a kam jsem pak šla'));
  let loaded=false;
  async function load(){
    if(loaded||!detail.open)return;loaded=true;let offset=0;
    const body=node('div',{class:'sublist stack'});detail.append(body);
    async function append(){
      try{
        const data=await rpc('query',q.id,offset,view.filters);
        if(!detail.isConnected)return;
        body.querySelector('button.more-events')?.remove();
        for(const e of data.events){
          const searchLink=safeURL(e.searchPage?.url);
          const article=node('section',{class:'query-event'},node('h3',{},`${day(e.time)}${e.time==null?'':` · ${clock.format(e.time)}`} · ${e.source}`),searchLink?external(searchLink,'Otevřít uloženou adresu výsledků'):null);
          if(e.near.length){
            const related=node('ul',{class:'related-list'},e.near.slice(0,5).map(p=>pageCard(p,true)));
            article.append(p('Navštíveno krátce poté — možná souvislost','muted'),related);
            if(e.near.length>5) article.append(btn('Zobrazit další související stránky',evt=>{const start=related.children.length;related.append(...e.near.slice(start,start+10).map(p=>pageCard(p,true)));if(related.children.length>=e.near.length)evt.currentTarget.remove();}));
          }
           else if(!manual)article.append(p(e.related?'Přiřazené stránky už máš označené.':'K tomuto hledání není přiřazená žádná stránka.','muted'));
          body.append(article);
        }
        offset+=data.events.length;if(offset<data.total)body.append(btn('Zobrazit další výskyty',e=>{e.currentTarget.disabled=true;append();},'more-events'));
      }catch{body.append(p('Detail dotazu se nepodařilo načíst.','muted'));}
    }
    await append();
  }
  detail.addEventListener('toggle',()=>{if(detail.open){openQueries.set(q.id,true);load();}else openQueries.delete(q.id);});
  if(detail.open)queueMicrotask(load);
  const done=manual&&!!progress.queries[q.id];
  return node('article',{class:'card','data-key':q.id},node('div',{class:'meta'},node('small',{},q.category),node('span',{class:'chip'},done?'Prošlý':'K projití')),node('h3',{},q.text),p(`${count(q.count)} záznamů hledání · poslední ${day(q.last)}`,'muted'),node('div',{class:'row'},external('https://www.google.com/search?'+new URLSearchParams({q:q.text}),'Vyhledat znovu na Googlu'),manual&&btn(done?'Vrátit dotaz k projití':'Mám projito',()=>apply('queries',[[q.id,done?null:true]]))),detail);
}

function groupSection(g,id,title,unit,key,build){
  if(view.quick&&g.total){
    const position=g.page*pageSize+view.cursor;
    const move=target=>refresh({position:target});
    const prev=btn('← Předchozí',()=>move(position-1));
    const next=btn('Další →',()=>move(position+1));
    prev.disabled=position===0;next.disabled=position===g.total-1;
    const nav=node('nav',{class:'card-nav','aria-label':'Procházení karet'},prev,
      node('small',{'aria-live':'polite'},`${count(position+1)} / ${count(g.total)}`),next);
    return node('section',{id,class:'quick'},nav,build([g.items[view.cursor]]));
  }
  return node('section',{id,class:'jump',tabindex:'-1'},node('h2',{class:'result-head'},`${title} · ${count(g.total)} ${unit}`),g.total?node('div',{class:'stack'},build(g.items)):node('div',{class:'panel'},p('Tady nic není.'),p('Zkus upravit hledání nebo filtry, případně přejít do jiné části.','muted')),pager(g,key));
}

async function refresh({keepScroll=false,anchor,position}={}){
  if(!meta||!resultsBox||route==='zaloha')return;
  const ck=++epoch, y=window.scrollY, dest=resultsBox;
  const filters={...view.filters,text:view.filters.text||''};
  try{
    if(route==='prehled'){
      const s=await rpc('stats');if(ck!==epoch||dest!==resultsBox)return;
      dest.replaceChildren(overview(s));
    }else{
      const page=position==null?view.page:Math.floor(position/pageSize);
      const r=await rpc('results',{route,filters,page,anchor});if(ck!==epoch||dest!==resultsBox)return;
      const group=r.pages||r.queries;
      updateFilters(group.total);
      if(view.quick&&group.total){
        const index=group.items.findIndex(item=>item.id===anchor);
        const target=position??(keepScroll?page*pageSize+(view.cursor||0):group.page*pageSize);
        view.cursor=index>=0?index:Math.min(target,group.total-1)-group.page*pageSize;
      }
      view.page=group.page;
      if(r.pages){
        const onlyVisits=filters.sources?.length&&filters.sources.every(s=>meta.defaultPages.includes(s));
        pageCaption.textContent=onlyVisits?'Každá adresa je tu jednou. Datum hledá mezi všemi jejími návštěvami z vybraných zdrojů.':'Stránky z vybraných zdrojů. Mohou zahrnovat i uložené odkazy bez doložené návštěvy.';
        const focused=webOptions.contains(document.activeElement)?document.activeElement.value:null;
        const checks=r.webs.map(([domain,n])=>node('label',{},node('input',{type:'checkbox',value:domain,checked:filters.domains?.includes(domain),onchange:e=>toggleFilter('domains',domain,e.target.checked)}),`${domain||'Bez domény'} (${count(n)})`));
        webOptions.replaceChildren(...checks);
        if(focused!=null)checks.find(x=>x.firstChild.value===focused)?.firstChild.focus({preventScroll:true});
        if(r.moreWebs)webOptions.append(btn('Zobrazit další weby',()=>setFilter('webLimit',(view.filters.webLimit||8)+8)));
        if(!checks.length)webOptions.append(p('Žádný web neodpovídá výběru.','muted'));
        const bulk=route==='vsechny'&&filters.domains?.length&&r.pages.total?btn(`Ignorovat zbývající stránky podle filtrů (${count(r.pages.total)})`,()=>ignoreFiltered(filters,r.pages.total),'ignore'):null;
        const shortcut=route==='vsechny'&&filters.text.trim()?btn('Hledat stejná slova v Googlení',()=>go('dotazy',{text:filters.text})):null;
        dest.replaceChildren(node('div',{class:'row'},shortcut,bulk),groupSection(r.pages,'page-results',onlyVisits?'Navštívené stránky':'Stránky z vybraných zdrojů','adres','page',rows=>rows.map(p=>pageCard(p))));
      }
      if(r.queries)dest.replaceChildren(node('div',{class:'row'},filters.text.trim()?btn('Hledat stejná slova ve stránkách',()=>go('vsechny',{text:filters.text})):null),groupSection(r.queries,'query-results','Hledané výrazy','dotazů','page',rows=>rows.map(queryCard)));
    }
    if(view.quick&&(keepScroll||position!=null))($('.quick')||dest).scrollIntoView();
    else if(keepScroll)window.scrollTo(0,y);
    if(route!=='prehled'&&!anchor)saveView();
  }catch(e){if(ck===epoch)dest.replaceChildren(p('Výsledky se nepodařilo zobrazit.'));report(e);}
}

async function ignoreFiltered(filters,total){
  try{
    const ids=await rpc('filteredIds','vsechny',filters);
    if(ids.length!==total||!confirm(`Ignorovat ${count(ids.length)} stránek odpovídajících aktuálním filtrům?`))return;
    await apply('pages',ids.map(id=>[id,'ignored']));
  }catch(e){report(e);}
}

function download(filename,text,type){
  const address=URL.createObjectURL(new Blob([text],{type}));
  const a=node('a',{href:address,download:filename});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(address),30000);
}
const esc=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const csv=s=>'"'+(/^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';
async function exportPages(type){
  try{
    const pages=(await rpc('selected')).flatMap(p=>{const href=safeURL(p.url);return href?[{...p,href}]:[];});
    if(!pages.length){notify('Nejdřív zachovej alespoň jednu stránku s webovou adresou.');return;}
    if(type==='txt')download('stopar-adresy.txt',pages.map(p=>p.href).join('\n')+'\n','text/plain;charset=utf-8');
    if(type==='csv')download('stopar-stranky.csv','\ufeff'+[['Název','Adresa','Doména','Kategorie'],...pages.map(p=>[p.title||'',p.href,p.domain,p.category])].map(r=>r.map(csv).join(',')).join('\r\n'),'text/csv;charset=utf-8');
    if(type==='html'){
      const groups=new Map();
      for(const page of pages){if(!groups.has(page.category))groups.set(page.category,[]);groups.get(page.category).push(page);}
      const html=[...groups].sort(([a],[b])=>a.localeCompare(b,'cs')).map(([category,rows])=>`    <DT><H3>${esc(category)}</H3>\n    <DL><p>\n${rows.map(p=>`        <DT><A HREF="${esc(p.href)}">${esc(p.title||p.href)}</A>`).join('\n')}\n    </DL><p>`).join('\n');
      download('stopar-zalozky.html','<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Stopař</TITLE>\n<H1>Stopař</H1>\n<DL><p>\n'+html+'\n</DL><p>\n','text/html;charset=utf-8');
    }
    notify(`Vyvezeno: ${count(pages.length)} webových adres.`);
  }catch(e){report(e);}
}
function exportProgress(){
  download('stopar-postup.json',JSON.stringify({format:'stopar-progress',version:1,...progress},null,2),'application/json');
  activity.exported=Date.now();activity.changes=0;local('activity',activity);backupStatus();
}

async function replaceProgress(next,text){
  await write('progress',next);progress=next;await rpc('state',progress);
  activity={};local('activity',activity);backupStatus();notify(text);await refresh();
}
async function reset(){if(confirm('Opravdu smazat celý postup, včetně zachovaných stránek a prošlých dotazů? Historie zůstane.'))try{await replaceProgress(empty(),'Postup byl smazán.');}catch(e){report(e);}}
function erasePanel(){
  return node('section',{class:'panel'},node('h2',{},'Odstranění dat'),
    p('Smaže historii, rozhodnutí, hledání, filtry a nastavení Stopaře v tomto prohlížeči. Stažené soubory zůstanou v zařízení.','muted'),
    btn('Odstranit všechna místní data',eraseLocal,'danger'));
}

function leaveAfterErase(){
  loading=true;view=null;worker.terminate();db?.close();
  clearTimeout(debounceScroll);clearTimeout(searchTimer);
  history.replaceState(null,'',location.pathname);
  location.reload();
}
const erasures=new BroadcastChannel('stopar-erase');
erasures.onmessage=leaveAfterErase;

async function eraseLocal(){
  if(loading||!confirm('Nenávratně smazat historii, celý postup a nastavení Stopaře v tomto prohlížeči?'))return;
  loading=true;
  try{
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('local','readwrite');
      tx.objectStore('local').clear();
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error);
    });
    for(const key of ['theme','review-views','resume','activity','incident'])localStorage.removeItem('stopar-'+key);
    erasures.postMessage('cleared');
    leaveAfterErase();
  }catch{
    loading=false;notify('Mazání se nepodařilo dokončit. Zkontroluj data webu v nastavení prohlížeče.');
  }
}

$('#progress-file').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  try{
    if(file.size>16*1024*1024)throw Error('Neplatná záloha');
    const b=JSON.parse(await file.text());
    if(b?.format!=='stopar-progress'||b.version!==1||!b.pages||!b.queries||typeof b.pages!=='object'||typeof b.queries!=='object'||Array.isArray(b.pages)||Array.isArray(b.queries)||Object.entries(b.pages).some(([id,s])=>!/^p-[a-f0-9]{24}$/.test(id)||!['kept','ignored','later'].includes(s))||Object.entries(b.queries).some(([id,s])=>!/^q-[a-f0-9]{24}$/.test(id)||s!==true))throw Error('Neplatná záloha');
    if(confirm('Nahradit aktuální postup obsahem zálohy?'))await replaceProgress(migrate(b),'Postup obnoven ze zálohy.');
  }catch{notify('Zálohu postupu se nepodařilo načíst. Vyber soubor vytvořený Stopařem.');}
};

$('#dataset-file').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file||loading)return;
  loading=true;render(false);
  try{
    const next=await rpc('load',file);
    meta=next;await rpc('state',progress);
    try{await write('dataset',file);$('#notice').hidden=true;}catch{notify('Historie je otevřená, ale prohlížeč ji nedokázal uložit. Příště vyber soubor znovu.');}
    go('prehled');
  }catch(e){report(e);}
  finally{loading=false;render(false);}
};

try{
  db=await store();const [blob,s]=await Promise.all([read('dataset'),read('progress')]);
  if(s)progress=migrate(s);
  if(blob){meta=await rpc('load',blob);await rpc('state',progress);}
}catch(e){report(e);}
finally{loading=false;render(true);}

if('serviceWorker' in navigator){
  navigator.serviceWorker.register('sw.js').then(reg=>{
    const offer=()=>{
      if(!reg.waiting||!navigator.serviceWorker.controller)return;
      const update=$('#update');update.hidden=false;
      update.onclick=()=>{
        saveView();
        navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true});
        if(reg.waiting)reg.waiting.postMessage('activate');else location.reload();
      };
    };
    offer();
    const watch=()=>reg.installing?.addEventListener('statechange',offer);
    watch();reg.addEventListener('updatefound',watch);
  }).catch(()=>notify('Offline spuštění se nepodařilo připravit.'));
}
