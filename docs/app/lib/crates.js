// SPDX-License-Identifier: MPL-2.0
import * as library from './library.js';
import * as dsp from './dsp.js';
import * as L from './loom_samples.js';
import * as model from './model.js';

const headphonesIcon = `<svg class="controlIcon" viewBox="0 0 24 24" aria-hidden="true">
 <path d="M3 16v-4a9 9 0 0 1 18 0v4M3 14h5v7H6a3 3 0 0 1-3-3zM21 14h-5v7h2a3 3 0 0 0 3-3z"/>
</svg>`;

export function crates(api){
 const {root,esc,btn,choose,open,stop,listen,tell,safe,create,save,change,assign,free,label,download,pick}=api;
 const $=q=>root.querySelector(q);
 const select=(key,items,val)=>choose(key,items,val).replace('data-set','data-crate');
 const button=(key,text,cl='')=>'<button data-crate="'+esc(key)+'" class="'+cl+'">'+text+'</button>';
 const options=(xs,all)=>[['',all],...[...new Set(xs.filter(Boolean))].sort().map(v=>[v,v])];
 const row=(...parts)=>'<div class="row wrap">'+parts.join('')+'</div>';
 let settings=false;
 const initial=()=>({q:'',pack:'',group:'',type:'',key:'',bpm:'',mood:'',genre:'',energy:'',duration:'',storage:'',stars:'',collection:'',mode:'Compatible'});
 let filters=initial(),tab='Browse',limit=32,expanded=false,selected=null,clip=null,request=0,related=null,results=[],reference=null;
 let level=.78,loop=false,autoKey=false,autoTempo=true,original=false;
 let instrument='',octave=4,velocity=90,voices=new Set(),zones=new Map(),session=0;
 let kit=[],locks=new Set(),kitIndex=0,style='All',kitMood='',kitEnergy='',kitGain=[],kitPitch=[],kitPick=false;
 let lab,rendered,effect='Original',mix=.5,layerSource=null;
 let offline=new Set(),saving='',progress='',checked=new Set();
 const read=()=>api.state(),all=()=>read().catalog,project=()=>read().s;
 const local=t=>!!window.travelSounds?.[t.id]||offline.has(t.id);
 const find=id=>all().find(t=>t.id===id);
 const match=t=>library.match(t,read().tempo,read().key);
 const favorites=()=>project().favorites;
 function prefs(){
  const s=project();return s.library??={ratings:{},collections:[],kits:[],recent:[]}
 }
 const star=t=>btn('star:'+t.id,favorites().includes(t.id)?'★':'☆','orange','aria-label="Favorite '+esc(t.title)+'"');
 const note=t=>t.root?(t.estimated?'≈ ':'')+L.noteName(t.root):'';
 const summary=t=>[t.group,note(t),t.bpm?t.bpm+' BPM':'',(t.frames/32000).toFixed(2)+' s'].filter(Boolean).join(' · ');
 function nav(){
  const kits=['Kits','Instruments'].includes(tab);
  return '<div class="row crateTabs">'+button('tab:Browse','Explore',!kits&&tab!=='Favorites'?'mint':'')+
   button('tab:Kits','Kits',kits?'mint':'')+button('tab:Favorites','★ Saved',tab==='Favorites'?'mint':'')+btn('mine','Mine')+'</div>'+
   (kits?row(button('tab:Kits','Drum kits',tab==='Kits'?'orange grow':'grow'),button('tab:Instruments','Instruments',tab==='Instruments'?'orange grow':'grow')):'')
 }
 function view(title,html,modal='samples'){
  const pos=$('.crateTabs')?.scrollLeft||0;
  open(title,html,modal);
  const el=$('.crateTabs');if(el){el.scrollLeft=pos;const active=el.querySelector('.mint');if(active&&(active.offsetLeft+active.offsetWidth>el.scrollLeft+el.offsetWidth||active.offsetLeft<el.scrollLeft))el.scrollLeft=active.offsetLeft-30}
 }
 function exit(){
  request++;session++;zones.clear();for(const voice of voices)voice.stop();voices.clear();stop()
 }
 function reset(){
  multi=false;exit();selected=clip=reference=lab=layerSource=rendered=null;related=null;kit=[];locks.clear();checked.clear();kitPick=false;filters=initial();tab='Browse'
 }
 async function refreshCache(draw=true){
  if(window.travelSounds||!window.caches)return;
  try{
   const keys=await (await caches.open('loom-clips-v1')).keys();
   offline=new Set(keys.map(k=>new URL(k.url).pathname.split('/').pop().replace(/\.wav$/,'')));
   if(draw&&read().modal==='samples'){if(tab==='Discover')discover();else show()}
  }catch{}
 }
 const url=t=>new URL('./samples/'+t.id+'.wav',location.href).href;
 async function data(t){
  if(window.travelSounds?.[t.id])return Uint8Array.from(atob(window.travelSounds[t.id]),c=>c.charCodeAt(0)).buffer;
  let r;
  if(window.caches)try{
   const cache=await caches.open('loom-clips-v1'),key=url(t);
   r=await cache.match(key);
   // Offline packs saved before the GitHub Pages rename use the old path.
   if(!r&&key.startsWith(location.origin+'/loom-studio/app/samples/')){
    r=await cache.match(key.replace('/loom-studio/app/','/loom-companion/app/'))
   }
  }catch{}
  r??=await fetch(url(t));
  if(!r.ok)throw Error('Sample unavailable. Download this pack while online.');
  return r.arrayBuffer()
 }
 async function audio(t){
  const {x,rate}=L.readWav(await data(t));
  if(x.length!==t.frames||rate!==32000)throw Error('Unexpected audio format');
  return {samples:Float32Array.from(x),sr:rate,start:0,end:x.length}
 }
 async function cachePack(pack,remove,onProgress=()=>{}){
  if(saving||window.travelSounds)return;
  if(!window.caches)throw Error('Offline storage unavailable in this browser.');
  const items=all().filter(t=>pack==='Full Library'||pack==='Essentials'&&t.essential||pack==='400-sound collection'&&t.travel||t.pack===pack);
  if(!items.length)throw Error('Open the sample library online first.');
  if(remove&&!confirm('Remove these cached sounds? Imported takes and project audio stay on this device.'))return;
  saving=pack;
  let cache;
  const total=items.length;
  let n=0,failed=0;
  async function worker(){
   while(items.length){
    const t=items.shift();
    try{
     if(remove){await cache.delete(url(t));offline.delete(t.id)}
     else if(!offline.has(t.id)){
      const bytes=await data(t);
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
      if(digest!==t.sha256)throw Error('Checksum mismatch');
      await cache.put(url(t),new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));offline.add(t.id)
     }
    }catch{failed++}
    n++;progress=pack+' · '+n+' checked · '+items.length+' left';
    if($('#packProgress'))$('#packProgress').textContent=progress;
    onProgress(n,total,failed)
   }
  }
  try{
   cache=await caches.open('loom-clips-v1');
   await refreshCache(false);
   await Promise.all([worker(),worker(),worker()]);
   return {total,failed}
  }finally{
   saving='';progress=pack+' · '+n+' checked'+(failed?' · '+failed+' failed. Retry online.':' · Done');
   if(tab==='Discover'&&read().modal==='samples')discover();tell(progress)
  }
 }
 function discover(){
  const packs=[...new Set(all().map(t=>t.pack))];
  const cards=(list,presets=false)=>list.map(name=>{
   const items=all().filter(t=>presets?(name==='Full Library'||(name==='400-sound collection'?t.travel:t.essential)):t.pack===name);
   const count=items.filter(local).length,mb=items.reduce((sum,t)=>sum+44+t.frames*2,0)/1048576;
   return '<div class="crateCard panel">'+button('pack:'+name,esc(name)+'<small>'+items.length+' sounds · '+mb.toFixed(1)+' MiB</small>','grow')+
    (window.travelSounds?'':button((count===items.length?'remove:':'download:')+name,count===items.length?'Remove':count?'↓ '+count+'/'+items.length:'↓ Save','mint'))+'</div>'
  }).join('');
  view('Discover · '+all().length,nav()+'<div class="row">'+btn('import','Import')+button('zip','Import ZIP')+button('lucky','Lucky dip','orange')+'</div>'+
   '<p id="packProgress">'+esc(progress||'Select a pack to browse. Offline packs share files. Removing one can affect another.')+'</p>'+
   (window.travelSounds?'':cards(['Essentials','400-sound collection','Full Library'],true))+'<h3>Sound packs</h3>'+cards(packs))
 }
 function browser(){
  const f=filters,items=tab==='Vocals'?all().filter(t=>t.voices):all(),p=prefs();
  const extra=expanded?'<div class="crateFilters">'+[
   select('group',options(items.map(t=>t.group),'All sounds'),f.group),
   select('pack',options(items.map(t=>t.pack),'All packs'),f.pack),
   select('type',options(items.map(t=>t.type),'All types'),f.type),
   select('genre',options(items.flatMap(t=>t.genres),'All genres'),f.genre),
   select('mood',options(items.map(t=>t.mood),'All tones'),f.mood),
   select('energy',options(['Low','Mid','High'],'Energy'),f.energy),
   select('key',[['','Any root'],...read().names.map((n,i)=>[i,n])],f.key),
   select('bpm',[['','Tempo'],['5','Project ±5'],['15','Project ±15'],['none','No tempo']],f.bpm),
   select('duration',[['','Duration'],['short','Under 1 s'],['mid','1–4 s'],['long','Over 4 s']],f.duration),
   select('storage',[['','Location'],['saved','Offline'],['Essentials','Essentials'],['400-sound collection','400-sound collection'],['web','Online only'],['used','In project'],['device','In FM-1 plan']],f.storage),
   select('stars',[['','Rating'],[3,'3+ stars'],[4,'4+ stars'],[5,'5 stars']],f.stars),
   select('collection',[['','Collection'],...p.collections.map((x,i)=>[i,x.name])],f.collection)
  ].join('')+'</div>':'';
  const context=tab==='For You'?row('<b>'+read().names[read().key]+' · '+read().tempo+' BPM</b>',select('mode',['Exact','Compatible','Creative'],f.mode))+'<small>Heuristic from tempo and root. ≈ marks pitch estimates. Check by ear.</small>':'';
  view('Samples · '+items.length,nav()+
   (kitPick?row('<b>Choose pad '+(kitIndex+1)+'</b>',button('tab:Kits','Cancel')):'')+
   row('<input class="grow" type="search" placeholder="Search sounds" aria-label="Sound, voice, tag or BPM" value="'+esc(f.q)+'" id="search">',button('filters',expanded?'Less':'Filters',expanded?'mint':''),`<button data-crate="settings" aria-expanded="${settings}" class="${settings?'mint':''}">${headphonesIcon}Preview ${settings?'▴':'▾'}</button>`)+
   '<div class="strip categories">'+['Drums','Vocals','Bass','Loops'].map(v=>button('quick:'+v,v,(v==='Vocals'?(tab==='Vocals'||f.voices):v==='Loops'?f.type==='Loop':f.group===v)?'mint':'')).join('')+
   button('tab:For You','For You',tab==='For You'?'mint':'')+button('tab:Discover','Packs')+button('recent','Recent')+button('lucky','Lucky dip')+'</div>'+
   extra+context+(settings?'<div class="panel stack">'+row(btn('syncAudition',read().sync?'On beat ✓':'On beat',read().sync?'mint':''),button('loop','Loop',loop?'on':''),button('tempo','Auto tempo',autoTempo?'on':''),button('keyAuto','Auto key',autoKey?'on':''))+
   '<div class="row"><small>Vol</small><input type="range" min="0" max="1" step=".01" class="grow" data-crate="volume" aria-label="Preview volume" value="'+level+'">'+(clip?button('original',original?'Original':'Processed','orange')+button('ref',reference?'A ↔ B':'Pin A'):'')+'</div></div>':'')+
   '<div id="results"></div><div id="sounds"></div><div id="selection" class="audition"></div>');
  $('#search').oninput=e=>{filters.q=e.target.value;limit=32;show()};
  show()
 }
 function show(){
  if(!$('#sounds'))return;
  const f=filters,p=prefs(),{tempo,takes,hw}=read(),used=new Set(takes.map(t=>t.sourceId)),staged=new Set(hw.items.map(it=>takes.find(t=>t.id===it.takeId)?.sourceId));
  const query=f.q.trim().toLowerCase().replaceAll('♯','#').split(/\s+/);
  const list=all().filter(t=>{
   if((tab==='Vocals'||f.voices)&&!t.voices)return false;
   if(tab==='Favorites'&&!favorites().includes(t.id))return false;
   if(tab==='For You'&&f.mode!=='Creative'&&!match(t)[f.mode==='Exact'?'exact':'compatible'])return false;
   if(['pack','group','mood','type','energy'].some(k=>f[k]&&t[k]!==f[k]))return false;
   if(f.genre&&!t.genres.includes(f.genre)||f.key!==''&&(!t.root||t.root%12!==+f.key))return false;
   if(f.collection!==''&&!p.collections[f.collection]?.ids.includes(t.id)||f.stars&&(p.ratings[t.id]||0)<+f.stars)return false;
   if(f.bpm&&(f.bpm==='none'?t.bpm:!t.bpm||Math.abs(t.bpm-tempo)>+f.bpm))return false;
   if(f.duration&&f.duration!==(t.frames<32000?'short':t.frames<=128000?'mid':'long'))return false;
   if(f.storage&&!({Essentials:t.essential,'400-sound collection':t.travel,saved:local(t),web:!local(t),used:used.has(t.id),device:staged.has(t.id)})[f.storage])return false;
   if(related==='recent'&&!p.recent.includes(t.id)||related?.seed?.id===t.id)return false;
   const title=[t.title,t.original,t.pack,t.artist,t.instrument,t.bpm,t.group,t.genres,t.mood,t.type,note(t)].join(' ').toLowerCase().replaceAll('♯','#');
   return query.every(word=>title.includes(word))
  });
  if(related==='recent')list.sort((a,b)=>p.recent.indexOf(a.id)-p.recent.indexOf(b.id));
  else if(related)list.sort((a,b)=>related.sign*(library.difference(related.seed,a)-library.difference(related.seed,b)));
  else if(tab==='For You')list.sort((a,b)=>match(b).score-match(a).score);
  else if(!f.pack&&!f.q){
   const counts=new Map(),rank=new Map();
   for(const t of list){const n=counts.get(t.pack)||0;rank.set(t,n);counts.set(t.pack,n+1)}
   list.sort((a,b)=>rank.get(a)-rank.get(b))
  }
  results=list;
  $('#results').innerHTML=row('<small>'+list.length+' matches '+(related?.seed?'· '+(related.sign===1?'Similar to ':'Contrast to ')+esc(related.seed.title):related?'· Recent':'')+'</small>',button('clear','Reset'),button('multi',checked.size?'Collect '+checked.size:'Select',multi?'on':''),multi?button('cancelMulti','Cancel'):'');
  $('#sounds').innerHTML=!list.length?'<p class="panel">'+(tab==='Favorites'&&!favorites().length?'Tap a star in Explore to save a sound.':'No matches. Reset filters or try another search.')+'</p>':list.slice(0,limit).map(t=>'<div class="row item">'+
   (multi?button('check:'+t.id,checked.has(t.id)?'✓':'+',checked.has(t.id)?'mint':''):'')+
   btn('sample:'+t.id,'<span class="row"><i>'+(selected===t&&read().playing?'■':'▶')+'</i><span class="grow ell">'+esc(t.title)+'<small>'+esc(summary(t))+'</small></span>'+
   (tab==='For You'&&match(t).known?'<b>'+match(t).score+'%</b>':'<svg viewBox="0 0 96 100" preserveAspectRatio="none" fill="currentColor">'+t.peaks.map((v,i)=>'<rect x="'+(i*2)+'" y="'+(50-v/2)+'" width="1.5" height="'+v+'"/>').join('')+'</svg>')+'</span>','grow '+(selected===t?'active':''))+star(t)+'</div>').join('')+
   (list.length>limit?button('more','Show more · '+(list.length-limit)):'');
  const box=$('#selection');
  box.innerHTML=selected&&clip?row('<b class="ell">'+esc(selected.title)+'</b>',button('prev','←'),button(read().playing?'stop':'replay',read().playing?'■':'▶'),button('next','→'),button('menu','More'))+
   row(kitPick?button('pickKit','Use in kit','mint'):btn('use:fit','Fit'),btn('use:chop','Chop'),button('lab','Vocal Lab'),read().target==='Full'?'<small>Pads full</small>':btn('use:pad','Add to '+read().target,'primary grow')):'';
  let from;
  box.onpointerdown=e=>{if(!e.target.closest('button'))from=e.clientX};
  box.onpointerup=safe(async e=>{if(from!=null&&Math.abs(e.clientX-from)>48)await next(from>e.clientX?1:-1);from=null})
 }
 let multi=false;
 function play(){
  const m=match(selected);
  const samples=original?clip.samples:library.stretch(clip.samples,clip.sr,autoTempo&&selected.bpm?m.ratio:1,autoKey?m.delta:0);
  api.preview({...clip,samples,end:samples.length},loop,level,show)
 }
 async function audition(id,force=false){
  if(!force&&selected?.id===id&&read().playing){stop();show();return}
  const current=++request,t=find(id);if(!t)return;
  const loaded=await audio(t);
  if(request!==current||read().modal!=='samples')return;
  selected=t;clip=loaded;
  const p=prefs();p.recent=[id,...p.recent.filter(x=>x!==id)].slice(0,80);save(false);
  play();show()
 }
 async function next(direction){
  if(results.length)await audition(results[(results.indexOf(selected)+direction+results.length)%results.length].id,true)
 }
 async function asTake(t,c,kind){
  const exists=read().takes.find(v=>v.sourceId===t.id&&v.start===0&&v.end===c.end&&v.samples.length===c.end&&v.cuts.length===1);
  if(exists&&kind!=='chop')return exists;
  return create(c.samples,c.sr,t.title,{folder:t.pack,tags:t.genres.join(', '),recent:Date.now(),sourceId:t.id,bpm:t.bpm,root:t.root||60,pitched:!!t.root,analyzed:!!t.root,loop:!!t.bars,bars:t.bars,
   cuts:t.bars?dsp.evenSlices(0,c.end,t.bars===1?16:t.bars*4):kind==='chop'?dsp.detectOnsets(c.samples,c.sr,{max:16}):[0]})
 }
 async function use(kind){
  if(!clip||read().recording)return tell('Finish recording first');
  stop();const t=await asTake(selected,clip,kind);
  if(kind==='chop')return api.editor(t);
  if(kind==='fit')return api.smart(t);
  if(kind==='device')return api.addToBank(t);
  api.toPad(t)
 }
 function menu(){
  const t=selected,p=prefs(),m=match(t);
  view(t.title,row(button('back','← Library'),star(t))+'<p>'+esc(summary(t))+' · '+esc(t.pack)+'<br>'+esc(t.genres.join(' · '))+' · '+esc(t.mood)+'</p>'+
   '<p>'+esc(t.original)+'<br><a target="_blank" rel="noopener" href="'+esc(t.url)+'">'+esc(t.artist)+' · CC0 ↗</a></p>'+
   '<p>Auto key '+(t.root?m.delta+' st':'unknown')+' · Tempo '+(t.bpm?m.ratio.toFixed(2)+'×':'unknown')+'</p>'+
   row(...[1,2,3,4,5].map(i=>button('rate:'+i,i<=(p.ratings[t.id]||0)?'★':'☆','orange')))+
   row(button('collect','+ Collection'),filters.collection!==''&&prefs().collections[+filters.collection]?.ids.includes(t.id)?button('uncollect','Remove from collection'):'',button('similar','Similar'),button('contrast','Contrast'))+
   row(button('setA','Pin as A'),button('lab','Sample Flip'),btn('use:device','Add to FM-1')),'sampleInfo')
 }
 function labView(t){
  if(t){
   stop();lab=t;effect='Original';rendered=null;mix=.5;layerSource=null
  }
  const n=lab.end-lab.start;
  view('Vocal Lab · Sample Flip',row(button('back','← Library'),'<b class="ell">'+esc(lab.name)+'</b>')+
   '<div class="flipGrid">'+library.effects.map(e=>button('effect:'+e,e,e===effect?'on':'')).join('')+'</div>'+
   '<div class="panel stack"><h3>Layer designer</h3>'+select('layer',[['','No layer'],...(reference?[['A','A · '+reference.t.title]]:[]),...read().takes.filter(t=>t!==lab).map(t=>[t.id,t.name])],layerSource?.id??'')+
   (layerSource?row('Mix','<input class="grow" type="range" min="0" max="1" step=".01" aria-label="Layer amount" data-crate="mix" value="'+mix+'">'):'')+'</div>'+
   row(button('hear','▶ Preview','mint'),button('stop','Stop'),button('freezeLab','Save take','primary'))+
   '<p>'+read().tempo+' BPM · '+(n/lab.sr).toFixed(2)+' s source · '+(effect==='Chops'?'Onset markers open in Chop when saved.':'Save creates a new take. Your source stays unchanged.')+'</p>'+
   row(button('padLab','To pad'),button('bankLab','Stage for FM-1'),button('saveWav','WAV')),'flip')
 }
 function process(){
  if(rendered)return rendered;
  let y=library.flip(lab.samples.subarray(lab.start,lab.end),lab.sr,effect,read().tempo);
  if(layerSource)y=library.layer(y,lab.sr,layerSource.samples.subarray(layerSource.start,layerSource.end),layerSource.sr,mix);
  return rendered={samples:y,sr:lab.sr,start:0,end:y.length,name:lab.name+' · '+effect+(layerSource?' + layer':'')}
 }
 function hear(){listen(process(),null,loop,1,level)}
 async function saveLab(action){
  const t=process();
  if(action==='saveWav')return download(t.name+'.wav',new Blob([dsp.wavFile(t.samples,t.sr)],{type:'audio/wav'}));
  const take=await create(t.samples,t.sr,t.name,{folder:'Sample Flip',cuts:effect==='Chops'?dsp.detectOnsets(t.samples,t.sr,{max:32}):[0],
   loop:['Pad','Texture'].includes(effect),bars:['Pad','Texture'].includes(effect)?1:0});
  stop();api.analyze(take);
  if(action==='bankLab')return api.addToBank(take);
  if(action==='padLab')return api.toPad(take);
  api.editor(take)
 }
 const voicesFor=()=>all().filter(t=>t.instrument===instrument&&t.root&&t.id.startsWith('cr-'));
 function notes(){
  return Array.from({length:12},(_,i)=>{const n=(octave+1)*12+i,t=library.nearest(voicesFor(),n,velocity);return {t,n,shift:n-t.root}})
 }
 function instruments(){
  const list=all().filter(t=>t.root&&t.id.startsWith('cr-'));
  const opts=options(list.map(t=>t.instrument),'').slice(1);
  if(!opts.some(([v])=>v===instrument))instrument=opts.some(([v])=>v==='Piano')?'Piano':opts[0][0];
  const choices=voicesFor(),ns=notes(),lo=Math.min(...choices.map(t=>t.root)),hi=Math.max(...choices.map(t=>t.root));
  view('Instruments',nav()+row(select('instrument',opts,instrument),select('octave',Array.from({length:8},(_,i)=>[i,'C'+i+' – B'+i]),octave))+
   '<div class="panel stack">'+row(esc(choices[0].pack),'<b>'+choices.length+' samples</b>')+
   '<small>Recorded range '+L.noteName(lo)+' – '+L.noteName(hi)+' · nearest note and velocity layer</small>'+
   row('Velocity','<input class="grow" type="range" aria-label="Velocity" min="1" max="127" data-crate="velocity" value="'+velocity+'">',velocity)+'</div>'+
   '<div class="keyGrid">'+ns.map(({t,n,shift},i)=>'<button data-zone="'+i+'" class="'+([1,3,6,8,10].includes(i)?'black':'')+'">'+L.noteName(n)+'<small>'+(shift?esc(L.noteName(t.root)):'Native')+'</small></button>').join('')+'</div>'+
   row(button('keyboard','Load octave to pads','primary'),button('focusPack','All notes'))+
   '<p id="zoneProgress">Loading this octave…</p><small>Hold multiple notes to play. Load an octave to record with Pad REC or Freeze the app mix. Hardware receives rendered takes separately.</small>');
  const gen=++session;zones.clear();
  const unique=[...new Set(ns.map(z=>z.t))];let remaining=unique.length,failed=0;
  for(const t of unique)audio(t).then(c=>{if(session===gen)zones.set(t,c)}).catch(()=>failed++).finally(()=>{
   if(gen===session&&!--remaining&&$('#zoneProgress'))$('#zoneProgress').textContent=failed?'Some notes unavailable offline. Save this pack in Discover.':'Ready · '+unique.length+' recorded zones'
  });
  for(const el of root.querySelectorAll('[data-zone]')){
   const {n,t}=ns[+el.dataset.zone];let active;
   el.onpointerdown=safe(async e=>{
    e.preventDefault();el.setPointerCapture(e.pointerId);active=e.pointerId;el.classList.add('on');
    const data=zones.get(t)||await audio(t);
    if(active!==e.pointerId||gen!==session)return;
    const ctx=read().ctx,src=ctx.createBufferSource(),g=ctx.createGain(),buf=ctx.createBuffer(1,data.end,data.sr);
    buf.copyToChannel(data.samples,0);src.buffer=buf;src.playbackRate.value=2**((n-t.root)/12);
    g.gain.value=.42*velocity/127;src.connect(g).connect(ctx.destination);voices.add(src);src.onended=()=>voices.delete(src);src.start();
    el.release=()=>{g.gain.setTargetAtTime(0,ctx.currentTime,.025);src.stop(ctx.currentTime+.15)}
   });
   el.onlostpointercapture=()=>{active=null;el.classList.remove('on');el.release?.();el.release=null}
  }
 }
 const roles=['Kick','Snare','Clap','Rim','Closed hat','Open hat','Shaker','Percussion','Conga','Bongos','Low tom','High tom','Crash','Ride','Vocal','FX'];
 const rules=[/kick|bassdrum/i,/snare/i,/clap/i,/rim|crossstick/i,/hat closed|closed hat|hi hat1/i,/hat open|open hat|hi hat2/i,/shaker|maraca|cabasa/i,/percussion/i,/conga/i,/bongo/i,/low tom|tom lo/i,/high tom|tom hi/i,/crash|cymbal/i,/ride/i,/adlibs|vocals/i,/zap|reverse|fx/i];
 function randomize(only){
  const used=new Set(kit.filter((t,i)=>locks.has(i)||only!=null&&only!==i));
  kit=rules.map((r,i)=>{
   if(kit[i]&&(locks.has(i)||only!=null&&i!==only))return kit[i];
   const options=all().filter(t=>r.test(t.instrument+' '+t.group)&&!used.has(t));
   const score=t=>Math.random()+Number(t.genres.includes(style))*1.6+Number(t.mood===kitMood)*.65+Number(t.energy===kitEnergy)*.65;
   const t=options.map(t=>[score(t),t]).sort((a,b)=>b[0]-a[0])[0]?.[1]||all().find(t=>t.group==='Drums');
   used.add(t);kitGain[i]=.85;kitPitch[i]=0;return t
  })
 }
 function kits(){
  kitPick=false;if(!kit.length)randomize();
  const t=kit[kitIndex],items=prefs().kits;
  view('Kit builder',nav()+row(select('style',options(all().flatMap(t=>t.genres),'Any genre'),style),select('kitMood',options(all().map(t=>t.mood),'Tone'),kitMood),select('kitEnergy',options(['Low','Mid','High'],'Energy'),kitEnergy))+
   '<div class="kitGrid">'+kit.map((t,i)=>button('hit:'+i,(locks.has(i)?'◆ ':'')+roles[i]+'<small class="ell">'+esc(t.title)+'</small>',i===kitIndex?'on':'')).join('')+'</div>'+
   row(button('lock',locks.has(kitIndex)?'Unlock':'Lock'),button('replace','Pick'),button('reroll','New hit'),button('rollKit','Random kit','mint'))+
   '<div class="panel stack"><b>'+esc(t.title)+'</b>'+row('Level','<input class="grow" aria-label="Kit level" type="range" data-crate="gain" min="0" max="1" step=".01" value="'+kitGain[kitIndex]+'">',select('kitPitch',Array.from({length:25},(_,i)=>[i-12,(i-12)+' st']),kitPitch[kitIndex]))+'</div>'+
   row(button('saveKit','Save kit'),button('loadKit','To pads','primary'))+
   row(button('kitBank','Stage for FM-1'),button('kitZip','Export ZIP'))+
   items.map((k,i)=>row(button('recall:'+i,esc(k.name),'grow'),button('deleteKit:'+i,'Delete kit'))).join('')+
   '<p>Filters favor matching hits. ◆ protects a pad during randomization. Staging never writes flash. Check the bank plan before sending.</p>')
 }
 async function hit(i){
  kitIndex=i;kits();const gen=++request,c=await audio(kit[i]);
  if(gen===request)listen(c,null,false,2**(kitPitch[i]/12),kitGain[i])
 }
 async function loadSet(mode){
  const instrumentMode=mode==='keyboard',rows=instrumentMode?notes():kit.map((t,i)=>({t,shift:kitPitch[i]}));
  const {s,hw}=read(),ids=model.destinations(s.pads,s.bank,rows.length);
  const local=mode==='loadKit'||instrumentMode;
  if(local&&ids.length!==rows.length)throw Error('Not enough free pads. Clear a bank first.');
  if(mode==='kitBank'&&(!hw.readOk||hw.items.length+16>32))throw Error('Read the FM-1 bank first and leave 16 slots free.');
  const token=session;
  const samples=await Promise.all(rows.map(({t})=>audio(t)));
  if(session!==token||project()!==s)return;
  if(mode==='kitZip'||mode==='kitBank'){
   const rendered=rows.map(({t,shift},i)=>{
    const x=samples[i],speed=2**(shift/12),samplesOut=Float32Array.from({length:Math.floor(x.end/speed)},(_,j)=>x.samples[Math.floor(j*speed)]*kitGain[i]);
    return {...x,samples:samplesOut,end:samplesOut.length,root:60,name:roles[i]+' '+t.title,sourceId:t.id,folder:'Kit',cuts:[0],loop:false,bars:0}
   });
   if(mode==='kitZip')return exportPack(rendered);
   const from=hw.items.length;
   try{
    for(const t of rendered){if(t.end>36*t.sr)throw Error('Trim long sounds first');hw.add(t)}
    const plan=hw.plan();if(plan.err)throw Error(plan.err)
   }catch(e){hw.items.splice(from);throw e}
   return api.hardware()
  }
  for(const [i,{t,shift}] of rows.entries()){
   const take=await asTake(t,samples[i]);assign(take,ids[i]);
   s.pads[ids[i]].pitch=shift;s.pads[ids[i]].level=instrumentMode?.85*velocity/127:kitGain[i]
  }
  s.bank=ids[0]>>4;s.sel=ids[0]%16;s.target=0;s.layout='Pads';api.done();tell('Loaded '+ids.length+' pads · '+label(ids[0]))
 }
 function exportPack(takes){
  if(!takes.length)throw Error('Choose a pack with audio.');
  if(takes.length>511||takes.reduce((n,t)=>n+(t.end-t.start)*2,0)>148e6)throw Error('Choose a smaller pack (under 148 MB and 512 takes).');
  const entries=[],manifest=[];
  for(const [i,t] of takes.entries()){
   const path=String(i+1).padStart(3,'0')+'-'+t.name.replace(/[^a-zA-Z0-9._ -]/g,'').slice(0,64)+'.wav';
   entries.push([path,dsp.wavFile(t.samples.subarray(t.start,t.end),t.sr)]);
   manifest.push({path,name:t.name,tags:t.tags,folder:t.folder,bpm:t.bpm,root:t.root,pitched:t.pitched,bars:t.bars,loop:t.loop,cuts:t.cuts.filter(c=>c>=t.start&&c<t.end).map(c=>c-t.start),credit:find(t.sourceId)?.url})
  }
  entries.push(['loom.json',new TextEncoder().encode(JSON.stringify(manifest))]);
  download('Loom-pack.zip',library.zip(entries))
 }
 async function importZip(f){
  if(f.size>150e6)throw Error('Choose a ZIP under 150 MB.');
  const entries=await library.unzip(await f.arrayBuffer());
  let meta=[];
  if(entries.has('loom.json')){meta=JSON.parse(new TextDecoder().decode(entries.get('loom.json')));entries.delete('loom.json')}
  if(!Array.isArray(meta)||!entries.size)throw Error('No supported audio found');
  const seen=new Set(read().takes.map(t=>library.fingerprint(t.samples,t.sr)));
  let added=0,skip=0,total=0;
  for(const [path,bytes] of entries){
   let samples,sr;
   try{
    if(/\.wav$/i.test(path)){
     const wav=L.readWav(bytes.slice().buffer);samples=Float32Array.from(wav.x);sr=wav.rate
    }
   }catch{}
   if(!samples)try{
    const audio=await read().ctx.decodeAudioData(bytes.slice().buffer);
    samples=dsp.monoOf(Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i)));sr=audio.sampleRate
   }catch{skip++;continue}
   if(!Number.isFinite(sr)||sr<8000||sr>192000||!samples.every(Number.isFinite)){skip++;continue}
   const id=library.fingerprint(samples,sr);
   if(seen.has(id)||!samples.length||samples.length>sr*120||total+samples.byteLength>180e6){skip++;continue}
   total+=samples.byteLength;seen.add(id);
   const desc=meta.find(x=>x?.path===path)||{},str=x=>typeof x==='string'?x.slice(0,100):'';
   const t=await create(samples,sr,str(desc.name)||path.split('/').pop().split('.')[0],{folder:str(desc.folder)||f.name.slice(0,-4),tags:str(desc.tags)});
   api.analyze(t);
   if(Number.isInteger(desc.root)&&desc.root>=0&&desc.root<=127){t.root=desc.root;t.pitched=!!desc.pitched}
   if(Number.isFinite(desc.bpm)&&desc.bpm>=0&&desc.bpm<=320)t.bpm=desc.bpm;
   if(Number.isInteger(desc.bars)&&desc.bars>=0&&desc.bars<=16){t.bars=desc.bars;t.loop=!!desc.loop}
   if(Array.isArray(desc.cuts)&&desc.cuts.length&&desc.cuts.length<=32&&desc.cuts.every((c,i,a)=>Number.isInteger(c)&&c>=0&&c<t.end&&(!i||a[i-1]<c)))t.cuts=desc.cuts;
   added++
  }
  save();api.mine();tell(added+' imported · '+skip+' duplicates, unsupported or over limit')
 }
 function collect(ids){
  const name=prompt('Collection name · enter an existing name to add to it',prefs().collections[filters.collection]?.name||'')?.trim();
  if(!name)return;
  const col=prefs().collections;let entry=col.find(x=>x.name===name);
  if(!entry){entry={name,ids:[]};col.push(entry)}
  entry.ids=[...new Set([...entry.ids,...ids])];save();multi=false;checked.clear();
  filters={...initial(),collection:String(col.indexOf(entry))};expanded=true;tab='Browse';browser()
 }
 function switchTab(v){
  exit();settings=false;selected=clip=null;tab=v;kitPick=false;multi=false;checked.clear();limit=32;filters=initial();related=null;expanded=false;
  if(v==='Discover'){discover();refreshCache()}
  else if(v==='Instruments')instruments();
  else if(v==='Kits')kits();
  else browser()
 }
 function focus(pack){
  filters={...initial(),pack};related=null;tab='Browse';limit=32;browser()
 }
 async function action(key){
  const [a,b]=key.split(':'),i=+b;
  switch(a){
   case 'tab':switchTab(b);break;
   case 'pack':if(['Essentials','400-sound collection','Full Library'].includes(b)){focus('');filters.storage=b==='Full Library'?'':b;expanded=true;browser()}else focus(b);break;
   case 'remove':case 'download':await cachePack(b,a==='remove');break;
   case 'replay':play();show();break;
   case 'settings':settings=!settings;browser();break;
   case 'quick':{
    const active=b==='Vocals'?tab==='Vocals':b==='Loops'?filters.type==='Loop':filters.group===b;
    if(tab!=='Favorites')tab=b==='Vocals'&&!active?'Vocals':'Browse';
    filters.group=!active&&!['Loops','Vocals'].includes(b)?b:'';
    filters.type=b==='Loops'&&!active?'Loop':'';
    filters.voices=tab==='Favorites'&&b==='Vocals'&&!filters.voices;
    related=null;limit=32;browser();break
   }
   case 'filters':expanded=!expanded;browser();break;
   case 'clear':if(tab!=='Favorites')tab='Browse';filters=initial();related=null;limit=32;expanded=false;browser();break;
   case 'stop':request++;stop();show();break;
   case 'more':limit+=40;show();break;
   case 'original':original=!original;play();show();break;
   case 'loop':loop=!loop;if(read().playing&&clip)play();browser();break;
   case 'keyAuto':case 'tempo':if(a==='keyAuto')autoKey=!autoKey;else autoTempo=!autoTempo;original=false;if(read().playing&&clip)play();browser();break;
   case 'lucky':{
    if(tab==='Discover')focus('');
    const pool=results.filter(t=>match(t).compatible&&t!==selected);
    const t=pool[Math.floor(Math.random()*pool.length)]||results[0];if(t)await audition(t.id,true);break
   }
   case 'prev':case 'next':await next(a==='next'?1:-1);break;
   case 'recent':related='recent';browser();break;
   case 'similar':case 'contrast':filters=initial();tab='Browse';related={seed:selected,sign:a==='similar'?1:-1};browser();break;
   case 'menu':menu();break;
   case 'rate':prefs().ratings[selected.id]=i;save();menu();break;
   case 'multi':if(!checked.size)multi=!multi;else collect([...checked]);show();break;
   case 'cancelMulti':multi=false;checked.clear();show();break;
   case 'check':checked.has(b)?checked.delete(b):checked.add(b);show();break;
   case 'collect':collect([selected.id]);break;
   case 'uncollect':{
    const col=prefs().collections[+filters.collection];col.ids=col.ids.filter(i=>i!==selected.id);save();browser();break
   }
   case 'back':stop();browser();break;
   case 'ref':case 'setA':{
    const previous=reference;reference={t:selected,c:clip};
    if(previous&&a==='ref'){selected=previous.t;clip=previous.c;play()}
    browser();break
   }
   case 'lab':labView({...clip,name:selected.title});break;
   case 'effect':effect=b;rendered=null;labView();hear();break;
   case 'hear':hear();break;
   case 'freezeLab':case 'padLab':case 'bankLab':case 'saveWav':await saveLab(a);break;
   case 'focusPack':focus(voicesFor()[0].pack);break;
   case 'keyboard':case 'loadKit':case 'kitBank':case 'kitZip':await loadSet(a);break;
   case 'hit':await hit(i);break;
   case 'lock':locks.has(kitIndex)?locks.delete(kitIndex):locks.add(kitIndex);kits();break;
   case 'replace':kitPick=true;focus('');break;
   case 'pickKit':kit[kitIndex]=selected;stop();tab='Kits';kits();break;
   case 'rollKit':case 'reroll':randomize(a==='reroll'?kitIndex:null);kits();break;
   case 'saveKit':{
    const name=prompt('Kit name')?.trim();if(name){prefs().kits.push({name,ids:kit.map(x=>x.id),gain:[...kitGain],pitch:[...kitPitch],locks:[...locks]});save();kits()}break
   }
   case 'recall':{
    const k=prefs().kits[i],items=k.ids.map(find);if(items.some(x=>!x))throw Error('Open the full Studio to load every sound in this kit.');
    kit=items;kitGain=[...k.gain];kitPitch=[...k.pitch];locks=new Set(k.locks);kits();break
   }
   case 'deleteKit':if(confirm('Remove saved kit?')){prefs().kits.splice(i,1);save();kits()}break;
   case 'zip':pick('.zip',false,importZip);break
  }
 }
 let working=false;
 root.addEventListener('click',safe(async e=>{
  const key=e.target.closest('button[data-crate]')?.dataset.crate;
  if(!key||working)return;
  working=true;
  try{await action(key)}finally{working=false}
 }));
 root.addEventListener('input',e=>{
  const k=e.target.dataset.crate,v=+e.target.value;
  if(k==='volume'){level=v;api.volume(v)}
  if(k==='gain')kitGain[kitIndex]=v;
  if(k==='mix'){mix=v;rendered=null}
 });
 root.addEventListener('change',safe(async e=>{
  const k=e.target.dataset.crate,v=e.target.value;if(!k)return;
  if(Object.hasOwn(filters,k)){filters[k]=v;limit=32;show();return}
  switch(k){
   case 'layer':layerSource=v==='A'?{...reference.c,id:'A'}:read().takes.find(t=>t.id===+v);rendered=null;labView();hear();break;
   case 'mix':hear();break;
   case 'instrument':instrument=v;octave=Math.max(0,Math.min(7,Math.floor(voicesFor()[Math.floor(voicesFor().length/2)].root/12)-1));instruments();break;
   case 'octave':octave=+v;instruments();break;
   case 'velocity':velocity=+v;instruments();break;
   case 'style':style=v;break;
   case 'kitMood':kitMood=v;break;
   case 'kitEnergy':kitEnergy=v;break;
   case 'gain':case 'kitPitch':if(k==='kitPitch')kitPitch[kitIndex]=+v;await hit(kitIndex);break
  }
 }));
 return {audio,local,browser,show,audition,use,reset,exit,refreshCache,cachePack,data,exportPack,importZip,labView,menu,
  open:()=>{switchTab('Browse');refreshCache()},
  async starter(){
   const first=['388431','388446','388428','388447'].map(id=>find('hit-'+id));
   const items=await Promise.all(first.map(audio));
   for(const [i,c] of items.entries())if(free()!=null)assign(await asTake(first[i],c),free())
  }}
}
