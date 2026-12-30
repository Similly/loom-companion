// SPDX-License-Identifier: MPL-2.0
import * as device from './device.js';
import * as model from './model.js';
import * as L from './loom_samples.js';

export function projectEditor({root,link,s,kit,esc,nums,list,choose,change,transfer,initial,firmwareLink,selected}){
 let kind=0,t=initial??selected(),pt=0,page=0,param=-1,scene=0,step=0,oct=5,point=0,zoom=false;
 let directory,targets=[],addr,old,b,error='',verified=false;
 let follow=initial==null,scroll=false,live=false,liveSupported=false,playing=false,ram=false,autosave=false;
 let loading=false,writing=false,painting=false,disposed=false,polling,timer,history;
 const histories=new Map();
 const supportsLive=()=>kind===0||kind>=3;
 const same=(a,c)=>a.length===c.length&&a.every((v,i)=>v===c[i]);
 function remember(){
  const key=[b[0],...addr].join();
  history=histories.get(key);
  if(!history||!same(history.last,b)){
   history={base:b.slice(),last:b.slice(),undo:[],redo:[]};
   histories.set(key,history)
  }
 }
 function controls(){
  if(!b)return '';
  return row(supportsLive()?button('follow','Follow FM-1',follow?'on':''):'',
   liveSupported&&supportsLive()?button('live','Live',live?'on':''):'',
   liveSupported&&!kind?button('scroll','Auto-scroll',scroll?'on':''):'',
   history.undo.length?button('undo','Undo'):'',
   history.redo.length?button('redo','Redo'):'',
   !same(history.base,b)?button('revert',kind===0?'Revert page':'Revert'):'')+
   '<small data-state></small>'
 }
 function status(pos=-1){
  const label=root.querySelector('[data-state]');
  if(label)label.textContent=error?'Sync paused':writing?'Sending…':(playing?'Playing':'Stopped')+(live&&supportsLive()?' · Live edits go to RAM':'')+
   (autosave?' · Auto-save after stop':'')+(ram?' · Unsaved on FM-1':'')+(pos>=0?' · Step '+(pos+1):'');
  if(kind===0)for(const el of root.querySelectorAll?.('.roll button')||[]){
   const i=+el.dataset.edit.split(':')[1];
   el.classList.toggle('playhead',page*16+i===pos)
  }
 }
 async function tick(){
  if(disposed||loading||writing||painting||!b||error)return;
  let next=selected(),pattern=pt,pos=-1;
  if(liveSupported){
   const state=await link.request(device.address(7,t));
   if(disposed||loading||writing||painting||error)return;
   if(state[0]!==old[0]||state[1]!==old[1])throw Error('Project or engine changed. Reload.');
   if(playing!==!!state[2]){playing=!!state[2];draw()}
   autosave=!!(state[8]&2);next=state[3];
   pattern=kind===4?state[7]:state[5];
   if(!kind&&playing&&pattern===pt)pos=state[6];
   if(!(state[8]&1)&&ram&&!dirty()){ram=false;histories.clear();remember();draw()}
  }
  status(pos);
  if(!supportsLive()||dirty())return;
  if(follow&&next!==t&&(next<8||(!kind&&next===8))){
   t=next;page=0;param=-1;targets=[];return sync(false,true)
  }
  if(follow&&pattern<8&&pattern!==pt){pt=pattern;page=0;return sync()}
  if(scroll&&pos>=0){
   if(page!==(pos>>4)){page=pos>>4;return sync()}
   if(zoom&&(step>>3)!==((pos&15)>>3)){step=pos&15;draw();status(pos)}
  }
 }
 function poll(){
  polling=tick().catch(e=>{if(!disposed&&!loading&&!writing){error=e.message;draw()}})
   .finally(()=>{if(!disposed)timer=setTimeout(poll,liveSupported?40:140)})
 }
 async function flush(){
  if(writing||!live||!supportsLive()||!dirty()||error)return;
  writing=true;status();
  try{
   await polling;
   while(dirty()){
    const snapshot=b.slice();
    old=await link.save(addr,old,snapshot,true);
    ram=true;verified=false
   }
  }catch(e){error=e.message+' Reload before continuing.';live=false}
  finally{writing=false;if(!painting)draw()}
 }
 function changed(before){
  if(kind===4&&b.slice(6).every(v=>v===255))b[3]=0;
  if(!same(before,b)){
   history.undo.push(before);if(history.undo.length>48)history.undo.shift();
   history.redo=[];history.last=b.slice();verified=false;flush()
  }
 }
 async function start(){
  if(selected){
   try{liveSupported=(await link.request(device.address(7,t))).length===9}catch{/* USB5 rejects status */}
   if(disposed)return;
   live=liveSupported
  }
  await sync(false,true);
  if(selected&&!disposed)poll()
 }
 const dirty=()=>!!b&&b.some((v,i)=>v!==old[i]);
 const discard=()=>!writing&&!loading&&(!dirty()||confirm('Discard unsaved FM-1 edits?'));
 const pick=(key,items,val)=>choose(key,items,val).replace('data-set','data-edit');
 const button=(key,label,cls='')=>`<button data-edit="${key}" class="${cls}">${label}</button>`;
 const row=(...parts)=>'<div class="row">'+parts.join('')+'</div>';
 const names=['Notes','Song','Scenes','Locks','MOD'];
 const tracks=nums(0,7,i=>'T'+(i+1)),patterns=nums(0,7,i=>'P'+(i+1));
 const scenes=()=>nums(0,31,i=>'S'+(i+1)+(directory[13+i]?'':' · empty'));
 const length=()=>b[2]||256;
 const lengthPick=()=>live?length()+' steps':pick('length',nums(1,256,i=>i+' steps'),length());
 const existing=()=>{
  const keys=new Set();
  for(let i=45;i+2<directory.length;i+=3)if(directory[i]===t)keys.add(directory[i+1]+256*directory[i+2]);
  return keys
 };
 async function load(follow=false){
  old=b=null;verified=false;step=point=0;
  directory=await link.request(device.address(5,t,kind===4?1:0,pt));
  if(follow){
   if(kind===2)scene=directory[2];
   if(kind===0||kind===3){
    const current=directory[3+t],previous=pt;
    pt=current<8?current:0;
    if(kind===3&&pt!==previous)directory=await link.request(device.address(5,t,0,pt))
   }
  }
  if(kind>=3){
   targets=await link.targets(t,directory);
   const used=existing();
   for(const v of used)if(!targets.some(([id])=>id===v))targets.push([v,"Stored parameter"]);
   targets.sort(([a],[c])=>Number(used.has(c))-Number(used.has(a)));
   if(!targets.length)throw Error('No editable parameters for this target.');
   if(!targets.some(([v])=>v===param))param=targets[0][0]
  }
  addr=device.address(kind,t,kind===0?page:kind===2?scene:kind>=3?param:0,pt);
  old=await link.request(addr);
  if(old[0]!==directory[0]||old[1]!==directory[1])throw Error('Project changed. Reload.');
  b=old.slice();remember();
  if(!kind&&b[1]!==8&&page===0){
   const first=listNotes().find(n=>n>0);
   if(first)oct=Math.floor(first/12)
  }
 }
 const listNotes=()=>Array.from({length:16},(_,i)=>Array.from(b.slice(3+i*7,7+i*7))).flat();
 function navigation(){
  const tabs=row(...names.map((n,i)=>button('kind:'+i,n,i===kind?'on':'')));
  if(!directory)return tabs;
  const options=kind===4?tracks.concat([[10,'FX I'],[11,'FX II'],[13,'Master']]):kind===0?tracks.concat([[8,'COND']]):tracks;
  const location=kind===1?'':kind===2?row('Scene',pick('scene',scenes(),scene)):
   row(pick('track',options,t),pick('pattern',patterns,pt),kind===0?pick('page',nums(0,15,i=>(16*i+1)+'–'+(16*i+16)),page):kind===4?'MOD pattern':'Track pattern');
  const used=existing();
  return tabs+location+(kind>=3&&targets.length?row('Parameter',pick('param',targets.map(([v,n])=>[v,(used.has(v)?'● ':'')+n+' · '+v]),param)):'')
 }
 function notes(){
  const drum=b[1]===8,base=3+step*7;
  const pitches=Array.from({length:drum?11:12},(_,i)=>drum?i:oct*12+11-i).filter(n=>drum||n>0&&n<=127);
  const label=n=>drum?kit[n]:L.noteName(n);
  const on=(i,n)=>drum?((b[i]+256*b[i+1])&(1<<n)):b.slice(i,i+4).includes(n);
  const selected=(drum?pitches.filter(n=>on(base,n)):Array.from(b.slice(base,base+4)).filter(Boolean)).map(label);
  const start=zoom&&step>=8?8:0,columns=zoom?8:16;
  const cells=fn=>list(columns,i=>fn(start+i));
  const grid='<div class="roll" style="--steps:'+columns+'"><span>Step</span>'+cells(i=>button('step:'+i,i+1,i===step?'on':''))+
   pitches.map(n=>'<span>'+esc(label(n))+'</span>'+cells(i=>{
    const active=!!on(3+i*7,n);
    return '<button data-edit="note:'+i+':'+n+'" aria-label="'+esc(label(n))+' step '+(page*16+i+1)+'" aria-pressed="'+active+'" class="'+(active?'hit':i===step?'focus':i%4===0?'beat':'')+'"></button>'
   })).join('')+'</div>';
  return row(button('zoom',zoom?'Show 16':'Zoom in'),zoom?button('half',start?'← 1–8':'9–16 →'):'',lengthPick(),drum?'Drum kit':pick('octave',nums(0,10,i=>L.noteName(Math.max(1,i*12))+' – '+L.noteName(Math.min(127,i*12+11))),oct))+
   (page*16+step>=length()?'<small>Selected step outside playback length. Extend the pattern to hear it.</small>':'')+grid+
   row('<b>'+(page*16+step+1)+' · '+(selected.join(' ')||'Rest')+'</b>',button('clear','Clear step'))+
   row('Velocity',pick('vel',nums(0,127,i=>i||'Default'),b[base+4]),'Nudge',pick('nudge',nums(-12,12),b[base+6]<<24>>24))+
   row('Gate',pick('gate',nums(0,160,i=>i?(i<=64?i/4:i<=112?i-48:64+4*(i-112))+' steps':'Default'),b[base+5]))+
   (drum?'':row('Insert',pick('chord',[[-1,'App chord…'],...s.chords.map((c,i)=>[i,c.label])],-1)))+
   '<small>Tap a cell to toggle. Step numbers select without changing notes. Revert restores this page as loaded or last saved. Stop playback to save the project.</small>'
 }
 function song(){
  return row(b[2]+' / 64 parts',button('loop',b[3]?'Loop':'Once',b[3]?'on':''),button('importSong','From app'),button('copySong','To app'))+
   list(b[2],i=>{
    const j=4+3*i,r=b[j+2]&3;
    return '<div class="panel stack">'+row('<b>'+(i+1)+'</b>',pick('part:'+j,scenes(),b[j]),pick('bars:'+(j+1),nums(1,64,v=>v+' bars'),b[j+1]),button('up:'+j,'↑ Up'),button('del:'+j,'Delete'))+
     row(pick('rise:'+(j+2),['No rise','Rise 1 bar','Rise 2 bars','Rise 4 bars'].map((v,k)=>[k,v]),r),
      pick('tail:'+(j+2),(r?['Cut','Tail 1 beat','Tail 1 bar','Tail 2 bars']:['No cut','Cut 1 beat','Cut 2 beats','Cut 1 bar']).map((v,k)=>[k,v]),b[j+2]>>2))+'</div>'
   })+(b[2]<64?button('add','+ Add scene'):'')+'<small>App transfer copies scene numbers and bars only. Check scene assignments separately.</small>'
 }
 function assignments(){
  return (b[15]?'':'<p>Unused scene. Saving creates it using the current scene’s other settings.</p>'+button('create','Create scene'))+
   list(11,i=>row('<b>'+(i<8?'Track '+(i+1):['COND','THROW','MOD'][i-8])+'</b>',
    pick('assign:'+i,i===10?nums(0,8,k=>k?'P'+k:'Off'):i<8?[[255,'Off'],...patterns]:patterns,b[2+i]),
    i<10?button('mute:'+i,'Mute',(b[13+(i>>3)]&(1<<(i%8)))?'on':''):''))
 }
 function plot(){
  const n=length(),y=v=>99-98*(v-b[4])/Math.max(1,b[5]-b[4]);
  let dots='',line='';
  for(let i=0;i<n;i++)if(b[6+i]!==255){
   const x=(i+.5)*512/n,h=y(b[6+i]);
   dots+='<circle cx="'+x+'" cy="'+h+'" r="1.6"/>';line+=x+','+h+' '
  }
  return '<rect x="'+point*512/n+'" width="'+512/n+'" height="100" fill="var(--sel)"/><polyline points="'+line+'" fill="none" stroke="var(--o)"/>'+dots
 }
 function automation(){
  const n=length();
  return (kind===4?row(lengthPick(),pick('shape',['Step','Ramp','Ease in','Ease out','Smooth'].map((v,i)=>[i,v]),b[3])):
    row(n+' steps',pick('shape',nums(0,100,v=>'Smooth '+v+'%'),b[3])))+
   '<small>'+(kind===4?'Length affects all lanes of this MOD pattern. Enable the pattern in Scenes.':'Smoothing affects the entire track pattern.')+' ● marks existing lanes.</small>'+
   '<svg class="lanePlot" viewBox="0 0 512 100" preserveAspectRatio="none">'+plot()+'</svg>'+
   row(pick('point',nums(0,n-1,i=>'Step '+(i+1)),point),pick('value',[[255,'Unset'],...nums(b[4],b[5])],b[6+point]),button('erase','Clear lane'))+
   row(...['Rise','Fall','Sine','Steps'].map(v=>button('curve:'+v,v)))+
   row('Scale from',pick('lane',[[-1,'App automation…'],...s.lanes.map((v,i)=>[i,'Track '+v.track+' · CC '+v.cc])],-1))+
   '<small>Draw directly or select a step and value. App curves are stretched to the playback length and scaled to this parameter. Clear lane removes all 256 steps.</small>'
 }
 function draw(){
  const y=root.scrollTop;
  root.innerHTML='<div class="deviceEdit stack">'+navigation()+controls()+
   '<div class="row editBar">'+(b?'<b>Slot '+(b[0]+1)+(dirty()?' · Edited':verified?' · Verified':' · Loaded')+'</b>':'')+button('reload','Reload')+
   (!writing&&!playing&&(dirty()||ram&&supportsLive())?button('save','Save to FM-1','primary'):'')+'</div>'+
   (error?'<p role="alert">'+esc(error)+'</p>':'')+
   (selected&&firmwareLink&&!loading&&!liveSupported?`<p>For live editing, check the USB connection and install the current Companion firmware. ${firmwareLink()}</p>`:'')+(b?[notes,song,assignments,automation,automation][kind]():'')+'</div>';
  root.scrollTop=y;status();
  const svg=root.querySelector('.lanePlot');
  if(svg){
   let prev,before;
   const paint=e=>{
    const rect=svg.getBoundingClientRect(),r=Math.max(0,Math.min(1,(rect.bottom-e.clientY)/rect.height));
    const i=Math.max(0,Math.min(length()-1,Math.floor((e.clientX-rect.left)*length()/rect.width)));
    const v=Math.round(b[4]+r*(b[5]-b[4]));
    if(prev&&prev.i!==i)for(let j=Math.min(i,prev.i)+1;j<Math.max(i,prev.i);j++)
     b[6+j]=Math.round(prev.v+(v-prev.v)*(j-prev.i)/(i-prev.i));
    b[6+i]=v;point=i;prev={i,v};svg.innerHTML=plot()
   };
   svg.onpointerdown=e=>{if(e.isPrimary&&!painting&&!error){painting=true;before=b.slice();svg.setPointerCapture(e.pointerId);paint(e)}};
   svg.onpointermove=e=>{if(svg.hasPointerCapture(e.pointerId))paint(e)};
   svg.onlostpointercapture=()=>{if(painting){painting=false;changed(before);draw()}}
  }
 }
 async function sync(save=false,follow=false){
  loading=true;error='';
  try{
   await transfer(async()=>{
    root.innerHTML='<p>'+(save?'Saving and verifying… Keep USB connected.':'Reading FM-1…')+'</p>';
    if(!save)return load(follow);
    if(kind===4&&b.slice(6).every(v=>v===255))b[3]=0;
    old=await link.save(addr,old,b);verified=true;ram=false;histories.clear();remember();
    if(kind===2)directory[13+scene]=1;
    if(kind>=3)directory=await link.request(device.address(5,t,kind===4?1:0,pt))
   })
  }catch(e){error=e.message;if(!save)b=null}
  loading=false;draw();if(error)root.scrollTop=0
 }
 async function edit(key,val){
  const [action,a,c]=key.split(':'),i=+a,v=+val,j=3+step*7;
  if(loading||painting)return;
  if(writing&&['save','reload','kind','track','pattern','page','param','live'].includes(action))return draw();
  if(error&&action!=='reload'&&error.includes('Reload'))return;
  error='';
  if(action==='follow'){follow=!follow;return draw()}
  if(action==='scroll'){scroll=!scroll;return draw()}
  if(action==='live'){if(!dirty())live=!live;else error='Save or reload before enabling Live.';return draw()}
  if(action==='save'){
   loading=true;await polling;loading=false;
   if(confirm('Save '+names[kind]+' to FM-1 slot '+(b[0]+1)+'? This also saves all other pending changes in the current hardware project.'))return sync(true);
   return
  }
  if(['reload','kind','track','pattern','scene','page','param'].includes(action)){
   if(!discard())return draw();
   if(['track','pattern'].includes(action))follow=false;
   if(action==='page')scroll=false;
   loading=true;await polling;loading=false;
   if(action==='kind'){kind=i;t=kind===1||kind===2||t>7?0:t;page=pt=0;param=-1;targets=[]}
   if(action==='track'){t=v;param=-1;targets=[]}
   if(action==='pattern')pt=v;
   if(action==='scene')scene=v;
   if(action==='page')page=v;
   if(action==='param')param=v;
   root.scrollTop=0;return sync(false,action==='kind'||action==='track')
  }
  if(!b)return;
  if(action==='undo'||action==='redo'){
   const stack=history[action];if(!stack.length)return;
   history[action==='undo'?'redo':'undo'].push(b.slice());b=stack.pop();
   history.last=b.slice();verified=false;flush();return draw()
  }
  const before=b.slice();
  switch(action){
   case 'revert':b=history.base.slice();break;
   case 'length':b[2]=v;point=Math.min(point,v-1);break;
   case 'zoom':zoom=!zoom;break;
   case 'half':step=step<8?8:0;break;
   case 'step':step=i;break;
   case 'octave':oct=v;break;
   case 'note':{
    step=i;
    const k=3+7*i,n=+c,ns=Array.from(b.slice(k,k+4)).filter(Boolean);
    if(b[1]===8)b[k+(n>>3)]^=1<<(n%8);
    else{
     if(ns.includes(n))ns.splice(ns.indexOf(n),1);
     else if(ns.length===4){error='Four notes per step. Remove one first.';break}
     else ns.push(n);
     b.fill(0,k,k+4);b.set(ns,k)
    }
    if(!b[k+4]&&(b[k]||b[k+1]))b[k+4]=100;
    break
   }
   case 'chord':if(v>=0){
    const ns=s.chords[v].notes;
    if(ns.length>4&&!confirm('Insert the first four notes only?'))break;
    b.fill(0,j,j+4);b.set(ns.slice(0,4),j);if(!b[j+4])b[j+4]=100
   }break;
   case 'clear':b.fill(0,j,j+7);break;
   case 'vel':b[j+4]=v;break;
   case 'gate':b[j+5]=v;break;
   case 'nudge':b[j+6]=v;break;
   case 'create':b[15]=1;break;
   case 'assign':b[2+i]=v;b[15]=1;break;
   case 'mute':b[13+(i>>3)]^=1<<(i%8);b[15]=1;break;
   case 'loop':b[3]^=1;break;
   case 'part':case 'bars':b[i]=v;break;
   case 'rise':b[i]=(b[i]&12)|v;break;
   case 'tail':b[i]=b[i]%4+4*v;break;
   case 'add':b.set([directory[2],4,0],4+3*b[2]++);break;
   case 'up':if(i>4){const part=b.slice(i,i+3);b.copyWithin(i,i-3,i);b.set(part,i-3)}break;
   case 'del':b.copyWithin(i,i+3);b.fill(0,4+3*--b[2]);break;
   case 'importSong':
    if(s.song.length>64||s.song.some(x=>x.scene>=32||x.bars>64)){error='FM-1 supports 64 parts, 32 scenes and 64 bars per part.';break}
    if(confirm('Replace this list with app scene numbers and bars?')){
     b.fill(0,4);b[2]=s.song.length;s.song.forEach((x,k)=>b.set([x.scene,x.bars,0],4+3*k))
    }break;
   case 'copySong':{
    const song=Array.from({length:b[2]},(_,k)=>({scene:b[4+k*3],bars:b[5+k*3]}));
    if(song.some(x=>!s.scenes[x.scene]))error='Some scenes do not exist in this app project.';
    else if(confirm('Replace your app song with these scene numbers and bars?')){s.song=song;change()}
    break
   }
   case 'shape':b[3]=v;break;
   case 'point':point=v;break;
   case 'value':b[6+point]=v;break;
   case 'erase':if(confirm('Clear all 256 values?'))b.fill(255,6);break;
   case 'curve':b.set(model.curve(a,length(),a==='Fall'?b[5]:b[4],a==='Fall'?b[4]:b[5]),6);break;
   case 'lane':if(v>=0){
    const values=s.lanes[v].values;
    for(let k=0;k<length();k++)b[6+k]=Math.round(b[4]+(b[5]-b[4])*values[Math.floor(k*values.length/length())]/127)
   }break
  }
  changed(before);draw();if(error)root.scrollTop=0
 }
 root.onclick=e=>{const el=e.target.closest('button[data-edit]');if(el)edit(el.dataset.edit)};
 root.onchange=e=>{if(e.target.matches('select[data-edit]'))edit(e.target.dataset.edit,e.target.value)};
 return {start,dirty:()=>writing||dirty(),discard,dispose(){disposed=true;clearTimeout(timer);root.onclick=root.onchange=null}}
}
