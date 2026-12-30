// SPDX-License-Identifier: MPL-2.0
// Project data only. Transport, device authorization and live monitors are never serialized.
export const count=16;
export const sequence=()=>Array.from({length:count},()=>({}));
export const programs=()=>Array.from({length:32},(_,i)=>({
 name:'Scene '+(i+1),color:i%4,pattern:i%count,bars:4,restart:true,mix:null,fx:null
}));
export function performanceMacros(){
 const move=(track,cc,from,to)=>({track,cc,from,to});
 const pad=(name,mode,fx,moves=[],action='Normal',bars=4)=>({name,mode,fx,bars,scene:0,moves,action});
 return [
  pad('Build-up','Ramp',3,[move(2,74,24,120),move(2,93,0,95)],'Build'),
  pad('Drop','Trigger',0,[move(1,9,0,0),move(2,9,0,0)],'Drop'),
  pad('Breakdown','Ramp',8,[move(1,9,127,127),move(2,91,0,90),move(2,93,0,105)],'Break'),
  pad('Transition','Ramp',7,[move(2,74,110,32)],'Normal',2),
  pad('Bass Cut','Toggle',0,[move(2,9,0,127)]),
  pad('Space','Hold',8,[move(2,93,0,110)]),
  pad('Tape Fade','Hold',2),
  pad('Reset','Trigger',0,[],'Reset')
 ]
}
export function extend(s){
 if(!s.performance){
  s.performance={scenes:[0,1,2,3],fx:[0,2,3,6,4,5,7,9,1,8],axes:[{track:2,cc:74},{track:2,cc:93}]};
  if(!s.macros?.length)s.macros=performanceMacros()
 }
 s.lengths??=Array(count).fill(s.length);
 s.scenes??=programs();
 s.scene??=0;s.song??=[];s.chain??=[];s.swing??=0;
 s.lanes??=[];s.chords??=[];s.presets??=[];s.macros??=[];s.mixer??={};
 s.title??='Untitled';s.memo??='';s.followScene??=false;
 for(const p of s.pads){
  while(p.steps.length<count)p.steps.push({});
  p.cycles??=Array(count).fill(0)
 }
 return s
}
export function validate(s){
 const int=(v,n,min=0)=>Number.isInteger(v)&&v>=min&&v<=n;
 const arr=(x,max,fn)=>Array.isArray(x)&&x.length<=max&&x.every(fn);
 if(s.library!=null){
  const {ratings,collections,kits,recent}=s.library;
  const str=v=>typeof v==='string',sixteen=(xs,fn)=>arr(xs,16,fn)&&xs.length===16;
  if(!ratings||typeof ratings!=='object'||Array.isArray(ratings)||!Object.values(ratings).every(n=>int(n,5))||
     !arr(recent,80,str)||!arr(collections,4096,c=>c&&str(c.name)&&arr(c.ids,8192,str))||
     !arr(kits,4096,k=>k&&str(k.name)&&sixteen(k.ids,str)&&sixteen(k.gain,v=>Number.isFinite(v)&&v>=0&&v<=1)&&
       sixteen(k.pitch,v=>int(v,12,-12))&&arr(k.locks,16,v=>int(v,15))))throw Error('Invalid sample library');
 }
 const cc=x=>int(x.track,11,1)&&int(x.cc,112);
 const deck=s.performance;
 if(deck&&(!arr(deck.scenes,4,i=>int(i,31))||deck.scenes.length!==4||
   !arr(deck.fx,10,i=>int(i,9))||new Set(deck.fx).size!==10||
   !arr(deck.axes,2,cc)||deck.axes.length!==2))throw Error('Invalid performance set');
 const effect=x=>x==null||typeof x.name==='string'&&[x.x,x.y].every(v=>Number.isFinite(v)&&v>=0&&v<=1);
 const chord=x=>int(x.bars,64,1)&&int(x.root,127,1)&&typeof x.label==='string'&&x.notes.length&&arr(x.notes,8,n=>int(n,127,1));
 if(!int(s.scene,31)||!int(s.swing,45)||typeof s.title!=='string'||typeof s.memo!=='string'||
    !arr(s.lengths,count,n=>int(n,256,16)&&!(n%16))||s.lengths.length!==count||s.length!==s.lengths[s.pattern]||
    !arr(s.scenes,32,c=>typeof c.name==='string'&&int(c.color,3)&&int(c.pattern,15)&&int(c.bars,64,1)&&effect(c.fx)&&
      (!c.mix||arr(c.mix,64,a=>Array.isArray(a)&&typeof a[0]==='boolean'&&Number.isFinite(a[1])&&typeof a[2]==='boolean')&&c.mix.length===64))||s.scenes.length!==32||
    !arr(s.song,256,x=>int(x.scene,31)&&int(x.bars,64,1))||!arr(s.chain,256,x=>int(x,15))||
    !arr(s.lanes,64,x=>cc(x)&&[1,2,4,8,16].includes(x.bars)&&arr(x.values,256,v=>int(v,127))&&x.values.length===16*x.bars)||
    !arr(s.chords,128,chord)||!arr(s.presets,64,x=>typeof x.name==='string'&&arr(x.chords,128,chord))||
    !arr(s.macros,32,x=>typeof x.name==='string'&&int(x.fx,10)&&int(x.bars,16)&&['Hold','Toggle','Ramp','Trigger'].includes(x.mode)&&(x.action==null||['Normal','Build','Break','Drop','Reset'].includes(x.action))&&x.bars>0&&int(x.scene,32)&&arr(x.moves,16,m=>cc(m)&&int(m.to,127)&&int(m.from,127)))||
    !s.mixer||typeof s.mixer!=='object'||Object.entries(s.mixer).some(([k,v])=>!/^([1-9]|10|11)\.\d{1,3}$/.test(k)||+k.split('.')[1]>112||!int(v,127))||
    s.pads.some(p=>!arr(p.cycles,count,n=>int(n,256))||p.cycles.length!==count))throw Error('Invalid arrangement');
 return s
}
export function curve(type,n,a,b,grid=1){
 return Array.from({length:n},(_,i)=>{
  const t=Math.floor(i/grid)/Math.max(1,Math.floor((n-1)/grid));
  const f=type==='Sine'?.5-.5*Math.cos(t*2*Math.PI):type==='Steps'?Math.floor(t*4)/4:
    type==='Random'?Math.random():type==='Exponential'?t*t:t;
  return Math.round(a+f*(b-a))
 })
}
export const emptyPad=p=>!p.take&&!p.steps.some(row=>Object.keys(row).length);
export const replaceable=p=>p.jamSlot&&!p.soundLock&&!p.steps.some(row=>Object.keys(row).length);
export function destinations(pads,bank,n){
 const order=Array.from({length:64},(_,i)=>(bank*16+i)%64);
 const empty=i=>!pads[i].soundLock&&emptyPad(pads[i]);
 for(let i=0;i<64;i+=16)if(order.slice(i,i+16).every(empty))return order.slice(i,i+n);
 const free=order.filter(empty);
 if(free.length>=n)return free.slice(0,n);
 // An untouched starter pad can also host a kit or a slice. Prefer a contiguous bank.
 const available=i=>empty(i)||replaceable(pads[i]);
 for(let i=0;i<64;i+=16)if(order.slice(i,i+n).every(available))return order.slice(i,i+n);
 const candidates=order.filter(available);
 return candidates.length>=n?candidates.slice(0,n):[]
}
// Keep the lowest voice within a tritone of the first chord, even across loops.
export function smoothNotes(notes,previous,anchor){
 if(!previous.length||!notes.length)return notes;
 const score=values=>values.reduce((sum,v,i)=>sum+Math.abs(v-(previous[i]??v)),0)*10
  +Math.abs(values[0]-anchor);
 let best=notes,cost=Math.abs(notes[0]-anchor)<=6&&notes.every(n=>n>0&&n<128)?score(notes):Infinity;
 for(const n of notes){
  const low=n+12*Math.round((anchor-n)/12);
  for(const bass of [low,low-12]){
   if(bass<1||Math.abs(bass-anchor)>6)continue;
   const candidate=[];
   for(const pitch of notes){
    let value=bass+((pitch-bass)%12+12)%12;
    while(candidate.includes(value))value+=12;
    candidate.push(value)
   }
   candidate.sort((a,b)=>a-b);
   if(candidate.at(-1)>127)continue;
   const distance=score(candidate);
   if(distance<cost){best=candidate;cost=distance}
  }
 }
 return best
}
export function lead(chords){
 let prev=[];
 const anchor=chords[0]?.notes[0];
 return chords.map(c=>{
  prev=smoothNotes(c.notes,prev,anchor);
  return {...c,notes:prev}
 })
}
export function midiChannel(tracks,id){
 const ch=tracks[id-1]?.ch??id;
 // The firmware routes track channels before FX / master, and fans out shared channels.
 if(tracks.some(t=>t.id!==id&&t.ch===ch))return null;
 return ch
}

// Make a detached draft. Timing changes stay local to the new pattern.
export function vary(s,kind,strength,selected){
 const source=s.pattern,length=s.length;
 const cycles=s.pads.map(p=>p.cycles[source]);
 const rows=s.pads.map((p,i)=>{
  const row=structuredClone(p.steps[source]),n=cycles[i]||length;
  if(!strength||kind==='Duplicate')return row;
  if(kind==='Fill'&&i===selected&&p.take){
   const count=Math.ceil(4*strength);
   for(let j=1;j<=count;j++)row[(length-j)%n]??={velocity:Math.round(85+j*6)};
  }
  const rotate=Math.round(strength*8)%n;
  const keys=Object.keys(row).map(Number).filter(k=>k<n);
  const original=kind==='Rotate'?{...row}:null;
  if(original)for(const k of keys)delete row[k];
  for(const k of keys){
   const lock=row[k];
   if(original)row[(k+rotate)%n]=original[k];
   if(kind==='Simplify'&&k%4&&Math.random()<strength)delete row[k];
   if(kind==='Humanize'||kind==='Swing'&&k%2){
    const shift=kind==='Swing'?35:(Math.random()-.5)*36;
    lock.micro=Math.max(-45,Math.min(45,(lock.micro||0)+Math.round(shift*strength)))
   }
  }
  return row
 });
 return {kind,source,length,cycles,rows}
}
