// SPDX-License-Identifier: MPL-2.0
// Render, tempo, effects and capture share one sample clock. No UI timers drive the sequencer.
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
export class Engine {
 constructor(rate,send){
  this.rate=rate; this.send=send; this.voices=[]; this.samples=new Map();
  this.pending=[];this.origin=0;this.cursor=0;this.pos=0; this.delay=0; this.bpm=120; this.gate=1; this.seq=false;
  this.frame=0; this.bars=[]; this.source='App mix'; this.channel=0;
  this.ring=new Float32Array(rate*121);
  this.hist=[new Float32Array(rate*4),new Float32Array(rate*4)];
  this.lp=[0,0];this.verb=[0,0];this.space=[new Float32Array(rate),new Float32Array(rate)];this.fx={};this.peak=0;this.nextMeter=0;
 }
 msg(m){
  switch(m.op){
   case 'state':
    this.s=m.s;
    if(!this.external)this.bpm=this.s.tempo;
    break;
   case 'sample':this.samples.set(m.id,m.x);break;
   case 'drop':this.samples.delete(m.id);break;
   case 'hit':this.hit(m);break;
   case 'watchPad':
    if(this.watchedPad!==m.i){
     this.watchedPad=m.i;this.playheadVoice=null;this.nextPlayhead=0
    }
    break;
   case 'up':for(const v of this.voices)if(v.id===m.id&&(v.gate||v.key!=null))v.release=0;break;
   case 'harmony':if(this.s)this.s.shift=m.shift;break;
   case 'cancelCue':if(m.all||this.cue?.anticipated||this.cue?.followed)this.cue=null;break;
   case 'cue':this.cue=m;if(!this.seq||m.now)this.launch(this.pos);break;
   case 'plan':
    this.plan=m.items;this.planStart=m.first||0;this.cursor=this.planStart;this.once=!!m.once;
    this.next=this.seq?Math.ceil(this.pos/16)*16:0;this.cue=null;break;
   case 'planLoop':this.once=m.once;break;
   case 'project':
    // Keep the sample clock monotonic but isolate look-back and effect tails.
    this.reset=this.frame;this.bars=[];this.rec=null;this.peak=0;
    for(const channel of this.hist)channel.fill(0);
    this.lp.fill(0);break;
   case 'panic':this.pending=[];this.voices=[];this.fx={};this.notifyLoops();break;
   case 'kill':this.pending=this.pending.filter(v=>v.i!==m.i);this.voices=this.voices.filter(v=>v.i!==m.i);this.notifyLoops();break;
   case 'play':this.stop();this.seq=true;this.external=false;this.bpm=this.s.tempo;break;
   case 'stop':this.stop(m.pause);break;
   case 'step':this.external=true;this.seq=true;this.bpm=m.bpm||this.bpm;this.pos=m.pos;this.step();break;
   case 'gate':this.gate=m.value;if(!this.gate)this.pending=[];if(!this.gate)this.voices=this.voices.filter(v=>!v.seq);break;
   case 'fx':this.fx=m;this.fxAt=this.frame;break;
   case 'source':this.source=m.source;this.channel=m.channel;this.reset=this.frame;this.bars=[];this.rec=null;break;
   case 'record':this.rec={...m,at:m.bars?null:this.frame};break;
   case 'finish':if(this.rec?.at!=null)this.capture(this.rec.at,this.rec);this.rec=null;break;
   case 'cancel':this.rec=null;break;
   case 'skip':{
    const at=m.seconds?this.frame-Math.round(m.seconds*this.rate):this.bars.at(-1-m.bars);
    this.capture(at,m,m.seconds?this.frame:this.bars.at(-1)); break;
   }
  }
 }
 stop(pause=false){
  this.voices=this.voices.filter(v=>!v.seq);this.pos=0;this.delay=0;this.seq=false;
  this.external=false;this.bars=[];this.pending=[];this.cue=null;
  // MIDI Continue resumes the same song part and pattern phase. Start resets both.
  if(!pause){this.origin=this.next=0;this.cursor=this.planStart||0}
  if(this.rec?.bars){this.rec=null;this.send({error:'Freeze canceled · Transport stopped'})}
  this.send({pos:-1});
 }
 capture(at,m,end=this.frame){
  if(at==null||at<Math.max(this.reset||0,this.frame-this.ring.length)||end<=at||end-at>this.rate*120){this.send({error:'Wait for enough complete audio before capturing.'});return}
  const x=new Float32Array(end-at), n=this.ring.length, k=at%n;
  x.set(this.ring.subarray(k,Math.min(n,k+x.length)));
  if(x.length>n-k)x.set(this.ring.subarray(0,x.length-n+k),n-k);
  this.send({x,slot:m.slot,bars:m.bars||0,name:m.name},[x.buffer]);
 }
 launch(tick){
  const c=this.cue;this.cue=null;
  const s=this.s;s.pattern=c.pattern;s.length=s.lengths?.[c.pattern]||s.length;
  if(c.restart!==false)this.origin=tick-(c.late?1:0);
  this.pending=[];this.voices=this.voices.filter(v=>!v.seq);
  if(c.mix){
   this.voices=this.voices.filter(v=>!v.looping||v.key!=null);this.notifyLoops()
  }
  if(c.mix)c.mix.forEach(([mute,level,auto],i)=>Object.assign(s.pads[i],{mute,level,auto}));
  if(c.fx)this.msg({op:'fx',...c.fx});
  this.send({launch:c,tick});
 }
 schedule(i,lock,offset,span){
  if(Math.random()*100>=(lock.chance??100))return;
  const count=clamp(lock.repeat||1,1,8);
  for(let r=0;r<count;r++){
   const at=this.frame+Math.round(span*(offset+r*(1-Math.max(0,offset))/count));
   const hit={at,i,seq:true,lock};
   if(at<=this.frame)this.hit(hit);else this.pending.push(hit);
  }
 }
 step(){
  const s=this.s,tick=this.pos++,bar=tick%16===0;
  if(bar&&this.plan?.length&&tick>=this.next){
   if(this.once&&this.cursor===this.plan.length){
    this.plan=[];this.send({planEnded:true,external:this.external});
    if(!this.external){this.stop();return}
    this.gate=0;this.pending=[];this.voices=this.voices.filter(v=>!v.seq);
    this.origin=tick
   }else{
    this.cue=this.plan[this.cursor%this.plan.length];
    this.cursor=this.cursor%this.plan.length+1;this.planStart=0;
    this.next=tick+16*this.cue.bars;
   }
  }
  if(bar&&this.cue)this.launch(tick);
  const local=tick-this.origin,pos=((local%s.length)+s.length)%s.length;
  if(bar){
   this.bars.push(this.frame);if(this.bars.length>9)this.bars.shift();
   if(this.gate===2)this.gate=1;
   if(this.rec?.bars){
    if(this.rec.at==null)this.rec.at=this.frame;
    else if(!--this.rec.left){this.capture(this.rec.at,this.rec);this.rec=null}
   }
  }
  if(this.gate===1)for(let i=0;i<64;i++){
   const p=s.pads[i];if(!p.take)continue;
   const n=p.cycles?.[s.pattern]||s.length,k=(local%n+n)%n,row=p.steps[s.pattern];
   const lock=row[k],next=row[(k+1)%n],span=this.rate*15/this.bpm;
   const shift=(l,j)=>((l.micro||0)+(j%2?s.swing||0:0))/100;
   if(lock){
    const d=shift(lock,k);
    if(d>=0||!local||!tick)this.schedule(i,lock,Math.max(d,0),span);
   }else if(bar&&p.auto&&!this.voices.some(v=>v.i===i&&v.seq))this.hit({i,seq:true});
   else if(p.mode==='Gate')for(const v of this.voices)if(v.i===i&&v.seq)v.release=0;
   // Negative offsets belong to the preceding audio block.
   if(next&&shift(next,(k+1)%n)<0&&!(tick%16===15&&(this.cue||this.plan?.length&&tick+1===this.next)))this.schedule(i,next,1+shift(next,(k+1)%n),span);
  }
  const canCue=this.plan?.length&&(!this.once||this.cursor<this.plan.length);
  const nextScene=canCue&&tick===this.next-8?this.plan[this.cursor%this.plan.length].scene:null;
  this.send({pos,tick,local,nextScene,gate:this.gate,left:this.rec?.left});
 }
 notifyLoops(){
  const loops=this.voices.filter(v=>v.looping&&!v.seq&&v.key==null).map(v=>v.i);
  const key=loops.join(',');
  if(key!==(this.loopKey||'')){this.loopKey=key;this.send({loops})}
 }
 hit({i,id,seq=false,velocity=1,key=null,lock={}}){
  const p=this.s.pads[i],x=this.samples.get(p.take);if(!x||!p.n)return;
  const looping=p.mode==='Loop',toggle=looping&&!seq&&key==null&&this.voices.some(v=>v.i===i&&!v.seq&&v.key==null);
  this.voices=this.voices.filter(v=>!(p.choke&&p.choke===v.choke)&&!(v.i===i&&v.key===key&&(key==null||v.id===id)));
  if(toggle){this.notifyLoops();return}
  if(this.voices.length>=40)this.voices.shift();
  this.voices.push({i,id,seq,x,key,choke:p.choke,looping,gate:p.mode==='Gate',a:p.a,n:p.n,
   velocity:velocity*(lock.velocity??127)/127,pitch:lock.pitch||0,cutoff:lock.cutoff,
   t:0,age:0,release:-1,z:0,z2:0,prev:0,grains:[0,0]});
  if(looping||this.loopKey)this.notifyLoops();
 }
 // Two overlapping Hann grains separate loop duration from pitch.
 read(v,p,t){
  const n=v.n;if(v.looping)t=((t%n)+n)%n;
  if(t<0||t>=n)return 0;
  if(p.reverse)t=n-1-t;
  const j=Math.floor(t),u=t-j,a=v.x[v.a+j]||0;
  return a+u*((v.x[v.a+Math.min(n-1,j+1)]||0)-a)
 }
 mix(out,start,len){
  const s=this.s,R=this.rate;
  for(let k=this.voices.length-1;k>=0;k--){
   const v=this.voices[k],p=s.pads[v.i],base=p.rate/R;
   const shift=v.key==null?(p.follow?s.shift[v.i]:0):v.key-p.root;
   const pitch=base*2**((shift+p.pitch+v.pitch+p.fine/100)/12),speed=p.sync?base*this.bpm/p.bpm:pitch;
   const gain=(p.mute||s.solos.length&&!s.solos.includes(v.i)?0:p.level)*v.velocity;
   const l=gain*Math.sqrt(1-p.pan),r=gain*Math.sqrt(1+p.pan);
   const cut=1-Math.exp(-6.28*Math.min(.44,30*620**(v.cutoff??p.cutoff)/R));
   const grain=Math.round(R*.025),stretch=Math.abs(speed-pitch)>.0001;
   for(let j=start;j<start+len;j++){
    if((!v.looping&&v.t>=v.n)||v.release>=Math.max(1,p.release*R)){this.voices.splice(k,1);break}
    let y;
    if(stretch){
     const phase=v.age%grain,blend=.5-.5*Math.cos(Math.PI*phase/grain);
     const a=phase*(pitch-speed),b=(phase+grain)*(pitch-speed);
     y=this.read(v,p,v.t+a)*blend+this.read(v,p,v.t+b)*(1-blend);
    }else y=this.read(v,p,v.t);
    v.t+=speed;if(v.looping&&v.t>=v.n)v.t%=v.n;
    if(p.filter!=='Off'){
     v.z+=cut*(y-p.resonance*.8*v.z2-v.z);
     v.z2+=cut*(v.z-v.z2);y=p.filter==='Lowpass'?v.z2:y-v.z2;
    }
    if(p.drive||p.saturation)y=Math.tanh(y*(1+7*p.drive+3*p.saturation));
    if(p.crush){const steps=2**(14-12*p.crush);y=Math.round(y*steps)/steps}
    let env=Math.min(1,(v.age+1)/Math.max(1,p.attack*R));
    if(p.decay)env*=Math.exp(-Math.max(0,v.age/R-p.attack)*4/p.decay);
    if(v.release>=0)env*=1-v.release++/Math.max(1,p.release*R);
    v.age++;out[0][j]+=y*l*env;out[1][j]+=y*r*env;
   }
  }
 }
 effect(v,c){
  const {name,x,y}=this.fx,H=this.hist[c],n=H.length,f=this.frame,d=f-this.fxAt,R=this.rate;
  H[f%n]=v;if(!name)return v;
  const read=delay=>H[(f-Math.round(clamp(delay,1,n-1))+n)%n];
  let z=v;
  switch(name){
   case 'Filter':this.lp[c]+=(.002+.95*x**3)*(v-this.lp[c]);z=this.lp[c];break;
   case 'Tape Stop':{const t=R*(.1+1.6*x);z=d<t?read(d*d/(2*t))*(1-d/t):0;break}
   case 'Stutter':case 'Beat Repeat':{
    const period=Math.round(R*60/this.bpm*(name==='Stutter'?.25:1)/2**Math.floor(x*4));
    z=read(period);H[f%n]=z;break;
   }
   case 'Vinyl':z=read(64+Math.sin(d/R*28)*x*60)+(Math.random()-.5)*x*.035;break;
   case 'Lo-Fi':{const q=2**(12-10*x);z=Math.round(v*q)/q;break}
   case 'Delay':z=read(R*60/this.bpm*(.25+Math.round(x*3)/4));H[f%n]=v+.48*z;break;
   case 'Reverb':z=(read(R*(.043+c*.002))+read(R*.073)+read(R*.107))/3;H[f%n]=v+z*(.6+.38*x);break;
   case 'Pitch Dive':z=read(d*(.1+.75*x)%R);break;
   case 'Reverse':z=read(2*(d%Math.round(R*(.04+.9*x))));break;
  }
  const gesture=this.fx.gesture;
  if(gesture==='Build'||gesture==='Break'){
   // Separate delay memory keeps the repeat buffer intact during transitions.
   const line=this.space[c],t=f%R;
   const echo=line[(t+R-Math.round(R*(gesture==='Break'?15/this.bpm:.047+c*.009))%R)%R];
   if(gesture==='Build'){
    this.verb[c]+=(.008+.95*x*x)*(z-this.verb[c]);z=this.verb[c]
   }
   line[t]=z+echo*.45;
   z=.8*z+.2*echo*x
  }
  return v*(1-y)+z*y;
 }
 reportPlayhead(){
  const i=this.watchedPad;
  if(i==null)return;
  const voice=this.voices.findLast(v=>v.i===i);
  if(!voice&&!this.playheadVoice)return;
  if(voice===this.playheadVoice&&this.frame<this.nextPlayhead)return;
  this.playheadVoice=voice;
  this.nextPlayhead=this.frame+this.rate/60;
  let at=-1;
  if(voice){
   const offset=Math.min(voice.n-1,voice.t);
   at=voice.a+(this.s.pads[i].reverse?voice.n-1-offset:offset)
  }
  this.send({playhead:{i,at}})
 }
 process(inputs,out){
  if(!this.s)return;
  const size=out[0].length;
  for(let j=0;j<size;){
   const internal=this.seq&&!this.external;
   if(internal&&this.delay<=0){this.step();this.delay+=this.rate*15/this.bpm}
   for(let k=this.pending.length-1;k>=0;k--)if(this.pending[k].at<=this.frame)this.hit(this.pending.splice(k,1)[0]);
   let len=internal?Math.min(size-j,Math.ceil(this.delay)):size-j;
   for(const hit of this.pending)len=Math.min(len,hit.at-this.frame);
   this.mix(out,j,len);
   for(let i=j;i<j+len;i++,this.frame++){
    const l=out[0][i]=clamp(this.effect(out[0][i]*this.s.master,0),-1,1);
    const r=out[1][i]=clamp(this.effect(out[1][i]*this.s.master,1),-1,1);
    const ext=this.channel?(inputs[this.channel-1]?.[i]||0):((inputs[0]?.[i]||0)+(inputs[1]?.[i]??inputs[0]?.[i]??0))/2;
    const value=(this.source==='Input'?0:(l+r)/2)+(this.source==='App mix'?0:ext);
    this.ring[this.frame%this.ring.length]=value;this.peak=Math.max(this.peak,Math.abs(value));
   }
   if(internal)this.delay-=len;j+=len;
  }
  if(this.rec?.at!=null&&this.frame-this.rec.at>=this.rate*120){
   if(this.rec.bars){this.rec=null;this.send({error:'Freeze exceeds 120 seconds. Choose fewer bars.'})}
   else{this.capture(this.rec.at,this.rec,this.rec.at+this.rate*120);this.rec=null}
  }
  this.reportPlayhead();
  if(this.frame>=this.nextMeter){
   this.send({peak:this.peak,time:this.rec?.at!=null?(this.frame-this.rec.at)/this.rate:null});
   this.peak=0;this.nextMeter=this.frame+this.rate/15;
  }
 }
}
if(typeof registerProcessor==='function'){
 registerProcessor('loom-deck',class extends AudioWorkletProcessor{
  constructor(){super();this.deck=new Engine(sampleRate,(m,t)=>this.port.postMessage(m,t||[]));this.port.onmessage=e=>this.deck.msg(e.data)}
  process(inputs,outputs){this.deck.process(inputs[0],outputs[0]);return true}
 })
}
