// SPDX-License-Identifier: MPL-2.0
import {Engine} from './engine.js';
import * as db from './lib/idb.js';
import * as dsp from './lib/dsp.js';
import {WaveView} from './lib/waveform.js';
import {Bank,L} from './lib/fm1.js';

const $=q=>document.querySelector(q), $$=q=>[...document.querySelectorAll(q)];
const main=$('#main'),sheet=$('#sheet'),body=$('#body'),notice=$('#notice');
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const list=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join(''), clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const btn=(action,text,cls='',attrs='')=>`<button data-do="${action}" class="${cls}" ${attrs}>${text}</button>`;
const choose=(id,options,value,aria=id)=>`<select aria-label="${aria}" data-set="${id}">${options.map((entry,i)=>{
 const [key,name]=Array.isArray(entry)?entry:[entry,entry];
 return `<option value="${esc(key)}" ${String(key)===String(value)?'selected':''}>${esc(name)}</option>`
}).join('')}</select>`;
const field=(name,content)=>`<label class="field"><span>${name}</span>${content}</label>`;
const range=(key,name,val,min,max,step=1)=>field(name,`<input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-set="${key}"><output>${val}</output>`);
const check=(key,name,v)=>field(name,`<input type="checkbox" data-set="${key}" ${v?'checked':''}>`);
const nums=(a,b,f=n=>n)=>Array.from({length:b-a+1},(_,i)=>[i+a,f(i+a)]);
const letters='ABCD',label=i=>letters[i>>4]+String(i%16+1).padStart(2,'0');
const tabs=['Play','Sampler','Sequencer','Perform','Mix'];
const colors=['#ff8045','#59c9ab','#90bafa','#d79ae9'];
const icons=['M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z','M3 10v4m4-8v12m5-16v20m5-15v10m4-7v4','M3 5h4m4 0h3m4 0h3M3 12h2m4 0h5m5 0h2M3 19h5m5 0h2m4 0h2','M12 3a9 9 0 1 0 .1 0M12 12l5-5','M5 3v7m0 4v7m7-18v12m0 4v2m7-18v3m0 4v11M3 12h4m3 5h4m3-9h4'];
const fresh=()=>({take:null,slice:null,steps:[{},{},{},{}],mode:'One Shot',pitch:0,fine:0,pan:0,level:.85,attack:0,decay:0,release:.015,reverse:false,filter:'Off',cutoff:.8,resonance:0,drive:0,crush:0,saturation:0,choke:0,sync:false,bpm:120,follow:false,auto:false,mute:false});
const defaults=()=>({pads:Array.from({length:64},fresh),bank:0,sel:0,pattern:0,length:16,tempo:120,master:.85,follow:true,channel:0,inputBase:36,target:0,layout:'Auto',base:36,velocity:110,layer:false,octave:3,scale:0,key:0,locked:false,repeat:0,bass:0,bassOct:2,strum:0,inversion:0,spread:false,smooth:true,favorites:[],theme:'Dark',bars:1});
let s=defaults(),takes=[],tab=0,bar=0,solos=[],pos=-1,gate=1,running=false,undo=[],moving=false,from=null,modal='',full=false;
let ctx,node,startup,preview,stream,mic,source='App mix',channel=0,device='',recording=null,busy=false,catalog=[];
let access,hw=new Bank(),tracks=[],active=1,cond=null,bpm=0,waiting=false,clock=0,lastClock=0,lastPulse=0,beatAt=0,externalRun=false;
let hideTimer,held=new Map(),notes=new Map(),inputs=new Map(),condKeys=[],hold=false,chord=null,keys=new Map(),slicePage=0;
const slot=()=>s.bank*16+s.sel, pad=()=>s.pads[slot()],take=i=>takes.find(t=>t.id===s.pads[i]?.take);
const free=()=>Array.from({length:64},(_,i)=>(i+16*s.bank)%64).find(i=>!s.pads[i].take);
function tell(text){
 (sheet.open?sheet:document.body).append(notice);notice.textContent=text;
 clearTimeout(hideTimer);hideTimer=setTimeout(()=>notice.textContent='',3600)
}
const safe=fn=>async(...args)=>{try{return await fn(...args)}catch(e){console.error(e);tell(e.message||String(e))}};
function open(title,html,id=''){
 modal=id;$('#title').textContent=title;body.innerHTML=html;body.scrollTop=0;
 if(!sheet.open)sheet.showModal()
}
function close(){if(busy)return;sheet.close();modal='';stopPreview();document.body.append(notice)}
sheet.oncancel=e=>{e.preventDefault();close()};
function save(){
 try{localStorage.setItem('loom-v1',JSON.stringify(s))}catch{tell('Storage unavailable. Export your session before closing.')}
}
function bounds(t,k){
 return k!=null&&t.cuts?.[k]!=null?[t.cuts[k],t.cuts[k+1]??t.end]:[t.start,t.end]
}
function post(op,data={}){node?.port.postMessage({op,...data})}
const installed=new Set();
function sync(){
 if(!node)return;
 const used=new Set();
 const pads=s.pads.map(p=>{
  const t=takes.find(t=>t.id===p.take);if(!t)return p;
  used.add(t.id);
  if(!installed.has(t.id)){post('sample',{id:t.id,x:t.samples});installed.add(t.id)}
  const [a,end]=bounds(t,p.slice);
  return {...p,a,n:end-a,root:t.root,rate:t.sr}
 });
 for(const id of installed)if(!used.has(id)){installed.delete(id);post('drop',{id})}
 const shift=pads.map(p=>cond?.notes.length&&p.root!=null?(cond.notes[0]-p.root+126)%12-6:0);
 post('state',{s:{pads,pattern:s.pattern,length:s.length,master:s.master,tempo:s.tempo,solos,shift}})
}
function change(draw=true){sync();save();if(draw)render()}
function setSlot(i,p){undo=undo.filter(([idx])=>idx!==i);post('kill',{i});s.pads[i]=p;solos=solos.filter(v=>v!==i)}
function assign(t,i,k=null,auto=false){
 if(i==null)throw Error('All pads are full. Clear a pad first.');
 const p=fresh();p.take=t.id;p.slice=k;
 if(k==null&&t.loop){p.mode='Loop';p.sync=!!t.bars;p.auto=auto;if(t.bars)p.bpm=240*t.bars*t.sr/(t.end-t.start)}
 setSlot(i,p);s.bank=i>>4;s.sel=i%16;
}
async function create(samples,sr,name,extra={}){
 if(!samples.length||samples.length>sr*120)throw Error('Use audio up to 120 seconds.');
 const t={samples,sr,name,start:0,end:samples.length,root:L.noteFromName(name),cuts:[0],loop:false,bars:0,...extra};
 t.id=await db.put('takes',t);takes.unshift(t);return t
}
async function starter(){
 for(const [i,name] of ['Kick','Snare','Hat','Rim'].entries()){
  const x=new Float32Array(24000);let last=0;
  for(let j=0;j<x.length;j++){
   const t=j/48000,n=Math.random()*2-1;
   x[j]=.85*(i===0?Math.sin(2*Math.PI*(50*t+3*(1-Math.exp(-58*t))))*Math.exp(-10*t):
    i===1?(.55*Math.sin(1130*t)*Math.exp(-18*t)+.45*n)*Math.exp(-15*t):
    i===2?(n-last)*.34*Math.exp(-43*t):(.6*Math.sin(3150*t)+.4*Math.sin(5210*t))*Math.exp(-39*t));
   last=n
  }
  if(free()!=null)assign(await create(x,48000,name),free())
 }
 s.sel=0;change()
}
async function audio(){
 if(!ctx)ctx=new AudioContext({latencyHint:'interactive'});
 if(ctx.state!=='running')await ctx.resume();
 if(!startup)startup=(async()=>{
  try{
   await ctx.audioWorklet.addModule(window.travelEngine||'./engine.js');
   node=new AudioWorkletNode(ctx,'loom-deck',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCountMode:'max',channelInterpretation:'discrete'});
   node.port.onmessage=e=>report(e.data);
   node.onprocessorerror=()=>tell('Audio engine stopped. Reopen the app.');
  }catch{
   const engine=new Engine(ctx.sampleRate,m=>report(m));
   node=ctx.createScriptProcessor(1024,2,2);
   node.port={postMessage:m=>engine.msg(m)};
   node.onaudioprocess=e=>{
    const planes=b=>Array.from({length:b.numberOfChannels},(_,i)=>b.getChannelData(i));
    engine.process(planes(e.inputBuffer),planes(e.outputBuffer))
   };
   node.fallback=true;tell('Compatibility audio · Stereo input only')
  }
  node.connect(ctx.destination);sync();post('source',{source,channel})
 })();
 await startup
}
function stopPreview(){if(preview){preview.onended=null;preview.stop();preview=null}}
function listen(t,k=null,loop=false){
 stopPreview();const [a,b]=bounds(t,k),buf=ctx.createBuffer(1,b-a,t.sr);
 buf.copyToChannel(t.samples.subarray(a,b),0);
 const src=ctx.createBufferSource();src.buffer=buf;src.connect(ctx.destination);src.loop=loop;src.started=ctx.currentTime;
 src.onended=()=>{if(preview===src)preview=null};src.start();preview=src
}
function flash(i){
 for(const el of $$(`[data-pad="${i}"],[data-track="${i}"]`)){
  el.classList.add('flash');clearTimeout(el.timer);el.timer=setTimeout(()=>el.classList.remove('flash'),110)
 }
}
function hit(i,id,velocity=1,key=null){if(take(i)){
 if(key!=null){const r=take(i).root;while(key>r+24)key-=12;while(key<r-24)key+=12}
 post('hit',{i,id,velocity,key});flash(i)}}
function up(id){post('up',{id})}
const report=safe(async m=>{
 if(m.error){recording=null;tell(m.error);render();return}
 if(m.x){
  recording=null;
  if(!m.x.some(v=>Math.abs(v)>.00001)){tell('No signal. Check your source.');render();return}
  const t=await create(m.x,ctx.sampleRate,m.name+' '+label(m.slot),{bars:m.bars,loop:!!m.bars});
  if(!s.pads[m.slot].take){assign(t,m.slot,null,!!m.bars);tell(label(m.slot)+(m.bars?' · Loop starts next bar':' · Saved'))}
  else tell('Pad already used · Saved to Takes');
  change();return
 }
 if(m.peak!=null){
  for(const el of $$('meter'))el.value=m.peak;
  if($('#recTime')&&m.time!=null)$('#recTime').textContent=m.time.toFixed(1)+' s';
  return
 }
 if(m.pos!=null){
  pos=m.pos;
  if(m.gate!=null&&m.gate!==gate){gate=m.gate;transport()}
  if(m.left&&$('#recTime'))$('#recTime').textContent=m.left+' bars left';
  for(const el of $$('.now,.lit'))el.classList.remove('now','lit');
  if(pos<0)return;
  for(const el of $$(`[data-step="${pos}"]`))el.classList.add('now');
  $('.dots')?.children[pos%16]?.classList.add('lit');
  if(gate===1)s.pads.forEach((p,i)=>{if(p.steps[s.pattern][pos]&&!p.mute)flash(i)});
  if(s.repeat&&pos%s.repeat===0&&track()?.engine===8)for(const h of held.values())h.repeat?.()
 }
});
async function enableInput(){
 if(!navigator.mediaDevices?.getUserMedia)throw Error('Audio input unavailable. Allow microphone access in a secure browser.');
 disableInput();
 const opts={echoCancellation:false,autoGainControl:false,noiseSuppression:false,channelCount:{ideal:10}};
 if(device)opts.deviceId={exact:device};
 stream=await navigator.mediaDevices.getUserMedia({audio:opts});
 const tr=stream.getAudioTracks()[0];mic=ctx.createMediaStreamSource(stream);mic.connect(node);
 tr.onended=()=>{if(recording)finish();disableInput();tell('Audio input disconnected')};
 devices=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput');
 channel=0;post('source',{source,channel});sources()
}
let devices=[];
function disableInput(){mic?.disconnect();stream?.getTracks().forEach(t=>t.stop());stream=mic=null}
function sources(){
 const count=node?.fallback?2:stream?.getAudioTracks()[0]?.getSettings().channelCount||2;
 open('Source',`<div class="panel">${field('Signal',choose('source',['Input','App mix','Both'],source))}
 <p>App mix captures the pads and performance effects. Both adds the external input. Input is never monitored twice.</p></div>
 <div class="panel stack">${field('Device',choose('device',[['','System input'],...devices.map(d=>[d.deviceId,d.label])],device))}
 ${stream?field('Channel',choose('channelInput',[[0,'Mix 1 + 2'],...nums(1,count,n=>n>=3?'Channel '+n+' · T'+(n-2):'Channel '+n)],channel)):''}
 <meter max="1"></meter>${btn('enable',stream?'Disable input':'Enable input','primary')}
 <p>${stream?esc(stream.getAudioTracks()[0].label)+' · '+count+' channels':'Enable input to see available channels.'}</p></div>
 ${field('Look back',choose('seconds',nums(2,30,i=>i+' s'),seconds))}${btn('seconds','Save last seconds')} ${btn('import','Import audio')}</div>`,'sources')
}
let seconds=8;
function capture(kind,bars=0,target=free()){
 if(recording){tell('Finish your recording first');return}
 if(source!=='App mix'&&!stream){sources();return}
 if(target==null){tell('No free pad');return}
 if(bars&&!running){tell('Start playback and wait for the downbeat.');return}
 const m={slot:target,bars,left:bars,name:kind};
 if(kind==='Skip Back'){post('skip',{...m,seconds:bars?0:seconds});return}
 recording=m;post('record',m);recordStatus()
}
function finish(){
 if(!recording)return;
 post(recording.bars?'cancel':'finish');recording=null;recordStatus()
}
function recordStatus(){
 for(const el of $$('[data-do="record"],[data-do="resample"]')){
  el.classList.toggle('on',!!recording);el.textContent=recording?(recording.bars?'Cancel':'■ Stop'):el.dataset.do==='record'?'● REC':'Resample'
 }
 if($('#recTime'))$('#recTime').textContent=recording?recording.name+' · '+label(recording.slot):''
}
function ext(){return !!hw.link&&s.follow}
function halt(){
 if(recording?.bars){recording=null;recordStatus()}
 post('stop');running=false;externalRun=false;waiting=false;lastPulse=0;clock=0;beatAt=0;transport()
}
function transport(){
 const fm=ext();
 $('#transport').innerHTML=`${btn('play',fm?(waiting?'One':running?'≈':'⛓'):running?'■':'▶','round '+(fm?'mint':'primary'),'aria-label="Transport"')}
 ${btn('timing',`<span id="tempo">${fm?bpm||'––':s.tempo}</span> <small style="display:inline">BPM</small><small>${fm?waiting?'Tap One':running?'FM-1 · synced':'PLAY on FM-1':running?'Internal · running':'Internal'}</small>`,'tempo grow')}
 ${btn('gate',['Loop off','Loop on','Next bar'][gate],gate===1?'mint':'')}
 ${btn('timing','☷','orange','aria-label="Timing and MIDI"')}
 <div class="dots">${list(16,()=>'<span></span>')}</div>`;
 updateLink()
}
let connecting=false;
function updateLink(){
 const link=$('#link'),compact=document.documentElement.hasAttribute('data-camera-top');
 const label=hw.link?'● FM-1':connecting?'Connecting…':'Connect FM-1';
 link.textContent=compact&&!hw.link?(connecting?'…':'Connect'):label;
 link.setAttribute('aria-label',label);
 link.classList.toggle('connected',!!hw.link)
}
function timing(){
 open('Timing & MIDI',`<div class="panel">${field('Clock source',choose('follow',[[1,'FM-1 Auto'],[0,'Internal']],+s.follow))}
 ${range('tempo','Internal BPM',s.tempo,40,260)}
 <p>Set CLOCK to send on the FM-1. Press PLAY there. If you connect mid-song, tap One on the downbeat.</p></div>
 <div class="panel"><h3>FM-1 plays app samples</h3>${field('MIDI input',choose('channel',[[0,'Off'],[17,'All channels'],...nums(1,16,n=>'Channel '+n)],s.channel))}
 ${range('inputBase','Pad 01 · '+L.noteName(s.inputBase),s.inputBase,0,112)}<p>Leave input off for clock only. Use a dedicated midi track to play the active bank.</p></div>
 <div class="panel"><h3>Pads play FM-1</h3>${range('base','Base note',s.base,0,112)}${range('velocity','Velocity',s.velocity,1,127)}
 <p>For active track routing set OTHER CHANNELS to play selected. Set USB RETURN above zero and turn off BT AUDIO.</p></div>
 ${btn('panic','Stop held notes')}`,'timing')
}

// MIDI messages use the same packet layout as LoomKit. Never echo incoming notes.
const engines=['Knit','Rayon','Jacquard','Bellows','Cane','Voile','Sample','Slice','Kit','MIDI','Acid','Tulle','Lace','Tartan','Multi'];
const modes=['Off','Diatonic','Transpose','Harmony','Degree'];
const kit=['Kick','Snare','Hat','Open','Clap','Low Tom','High Tom','Conga','Shaker','String','FM'];
const scales=['Major','Minor','Dorian','Mixolydian','Lydian','Phrygian','Harmonic minor','Major pent.','Minor pent.','Chromatic'];
const tones=[[0,2,4,5,7,9,11],[0,2,3,5,7,8,10],[0,2,3,5,7,9,10],[0,2,4,5,7,9,10],[0,2,4,6,7,9,11],[0,1,3,5,7,8,10],[0,2,3,5,7,8,11],[0,2,4,7,9],[0,3,5,7,10],[0,1,2,3,4,5,6,7,8,9,10,11]];
const names=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
const header=[240,125,80,68];
const direct=()=>s.target===16&&cond?.selected&&!cond.leader;
const target=()=>s.target===16?(cond?.selected&&cond.leader||active):s.target;
const track=()=>direct()?null:tracks[target()-1];
const layout=()=>direct()?'Chords':s.layout!=='Auto'?s.layout:!track()||[7,8].includes(track().engine)?'Pads':track().mono||track().engine===9?'Keys':'Chords';
const layered=()=>!s.target||s.layer;
function send(bytes){if(hw.link&&!busy)try{hw.link.output.send(bytes)}catch{tell('MIDI connection lost')}}
function subscribe(){for(const cmd of [1,3,5])send([...header,cmd,247])}
function sendCond(ns){
 condKeys=[...new Set(ns)].filter(n=>n>0&&n<128).sort((a,b)=>a-b).slice(0,4);
 send([...header,...[7],...condKeys,...Array(4-condKeys.length).fill(0),247])
}
function note(ch,n,v){
 if(!ch||n<0||n>127)return ()=>{};
 const id=ch*128+n;notes.set(id,(notes.get(id)||0)+1);
 send([143+ch,n,v]);let released=false;
 return ()=>{if(released)return;released=true;
  const count=notes.get(id)-1;if(count>0)notes.set(id,count);else{notes.delete(id);send([127+ch,n,0])}}
}
function release(){
 endChord();for(const h of held.values())h.end?.(true);held.clear();
 keys.clear();for(const id of notes.keys())send([127+Math.floor(id/128),id%128,0]);notes.clear();
 for(const id of inputs.values())up(id);inputs.clear();if(condKeys.length)sendCond([]);
 for(const el of $$('.held'))el.classList.remove('held');
 post('fx',{})
}
function disconnect(){
 release();s.target=0;s.layer=false;s.layout="Auto";if(ext())halt();hw.link?.close();hw.link=null;hw.readOk=false;
 if(access)access.onstatechange=null;
 tracks=[];cond=null;active=1;bpm=0;lastClock=0;sync();render()
}
async function connect(){
 if(!navigator.requestMIDIAccess)throw Error('Web MIDI unavailable. On iPhone open this URL in MIDIWeb Browser. Local sampling still works.');
 if(hw.link){hardware();return}
 connecting=true;updateLink();
 try{
  access=await navigator.requestMIDIAccess({sysex:true});
  hw.midi=async()=>access;
  await hw.connect();
  const link=hw.link,bankReply=link.input.onmidimessage;
  link.input.onmidimessage=e=>{bankReply(e);receive([...e.data],e.timeStamp||performance.now())};
  access.onstatechange=()=>{if(link.input.state==='disconnected'||link.output.state==='disconnected'){disconnect();tell('FM-1 disconnected')}};
  halt();release();s.target=16;s.layout='Auto';subscribe();change();tell('Connected · Press PLAY on the FM-1')
 }finally{connecting=false;transport()}
}
function feedback(d){
 if(!header.every((n,i)=>d[i]===n)||d.at(-1)!==247||d.slice(4,-1).some(n=>n>127))return;
 if(d[4]===4&&d.length===39&&d[5]>=1&&d[5]<=8){
  const next=nums(1,8).map(([id])=>{const [ch,e,root,count]=d.slice(id*4+2,id*4+6);return {id,ch,engine:e&63,mono:!!(e&64),root,count}});
  if(next.some(t=>t.ch<1||t.ch>16||t.engine>14||t.engine===8&&(t.count!==11||t.root>117)))return;
  if(active===d[5]&&JSON.stringify(next)===JSON.stringify(tracks))return;
  release();active=d[5];tracks=next;slicePage=0;
 }else if(d[4]===6&&d.length===25&&d[5]<2&&d[6]<12&&d[7]<10&&d[8]<=8&&d[9]<=8&&d[10]&&d[11]<3&&d.slice(12,20).every(x=>x<=4)){
  const route=d.slice(5,11).concat(d.slice(12,20)).join();
  const same=cond?.route===route;
  if(!same)release();
  cond={route,selected:d[5],key:d[6],scale:d[7],leader:d[8],hear:d[9],scene:d[10],record:d[11],modes:d.slice(12,20),notes:d.slice(20,24).filter(Boolean)};
  sync();if(modal==='cond')conductor();
  if(same){if($('#harmony'))$('#harmony').textContent=condText();return}
 }else return;
 if(tab===0)render()
}
function receive(d,time){
 const [status,n,v]=d;
 if(status===240){feedback(d);return}
 if(status>=248||status===242){
  if(!ext()||busy)return;
  if(status===250||status===251){
   if(status===250){clock=0;post('stop')}
   running=externalRun=true;waiting=false;beatAt=0;lastPulse=performance.now();transport()
  }else if(status===252){
   const remembered=clock;halt();clock=remembered
  }else if(status===242)clock=((v<<7)+n)*6;
  else if(status===248){
   lastPulse=performance.now();
   if(!externalRun){if(!waiting){waiting=true;transport()}return}
   if(clock%24===0){
    const elapsed=time-beatAt;
    if(beatAt&&elapsed>140&&elapsed<3000){bpm=Math.round(60000/elapsed);if($('#tempo'))$('#tempo').textContent=bpm}
    beatAt=time
   }
   if(clock%6===0)post('step',{pos:clock/6,bpm:bpm||s.tempo});
   clock++;lastClock=time
  }
  return
 }
 const kind=status&240,ch=1+(status&15),on=kind===144&&v>0;
 if(kind!==128&&kind!==144)return;
 const key=ch*128+n;
 if(!on){if(inputs.has(key)){up(inputs.get(key));inputs.delete(key)}return}
 if(s.target&&!s.layer&&!(s.channel===17||s.channel===ch)){
  if(ch===(track()?.ch||s.target)){
   const t=track(),i=n-([7,8].includes(t?.engine)?padNote(0):s.base);
   if(i>=0&&i<16)flash(s.bank*16+i)
  }
  return
 }
 const index=n-s.inputBase;
 if((s.channel===17||s.channel===ch)&&index>=0&&index<16){
  const id='m'+key;inputs.set(key,id);hit(s.bank*16+index,id,v/127)
 }
}
setInterval(()=>{
 if(!hw.link||busy)return;
 if(condKeys.length)sendCond(condKeys);
 else if(!tracks.length||!cond)subscribe();
 if(externalRun&&performance.now()-lastPulse>1200){halt();tell('Clock stopped')}
},500);
function condText(){
 if(!cond)return '';
 return `COND · ${names[cond.key]} ${scales[cond.scale]} · ${cond.notes.map(n=>names[n%12]).join(' ')||'—'} ${cond.record?['','STEP REC','● REC'][cond.record]:''}`
}
function conductor(){
 if(!cond)return;
 open('Conductor',`<div class="panel stack"><h3>${condText()}</h3>Scene ${cond.scene} · Hear ${cond.hear?'T'+cond.hear:'off'}<p>${cond.leader?'T'+cond.leader+' leads. Turn off Follow on COND to play directly.':'Choose COND on the FM-1. Set EDIT → Hear to a preview track. Use REC + PLAY to record, or REC for step entry.'}</p></div>
 ${cond.modes.map((m,i)=>`<div class="row panel">T${i+1} · ${engines[tracks[i]?.engine]||'—'} <b>${cond.leader===i+1?'Leader':modes[m]}</b></div>`).join('')}
 <p>Set EDIT → SEL → Follows Conductor per track on the FM-1. Use Diatonic for bass lines.</p>`,'cond')
}
function padNote(i){
 const t=track();
 if(t&&[7,8].includes(t.engine)){
  const k=i+(t.engine===7?slicePage*16:0);if(k>=t.count)return -1;
  let start=t.root;while(start+t.count>128)start-=t.count;return start+k
 }
 return s.base+i
}
function bassTrack(){
 const t=track(),b=tracks[s.bass-1];
 const valid=a=>a&&![7,8,9].includes(a.engine)&&(a.engine!==6||a.count)&&tracks.filter(t=>t.ch===a.ch).length===1;
 return valid(t)&&valid(b)&&b.ch!==t.ch&&(!cond||cond.leader!==b.id&&!cond.modes[b.id-1])?b:null
}
const harmony=()=>s.target&&cond?cond:s;
const root=()=>12*(s.octave+1)+harmony().key;
const degree=k=>{const a=tones[harmony().scale];return root()+a[k%a.length]+12*Math.floor(k/a.length)};
let lastVoicing=[],color='Basic',modifier='Basic',wheelPointer=null;
const wheel=['Basic','7','9','Major','Minor','sus2','sus4','dim','aug'];
function voice(k,mode){
 const r=degree(k),third=degree(k+2)-r,fifth=degree(k+4)-r;
 const add={'Major':[4,7],'Minor':[3,7],sus2:[2,7],sus4:[5,7],dim:[3,6],aug:[4,8],'7':[third,fifth,degree(k+6)-r],'9':[third,fifth,degree(k+6)-r,degree(k+8)-r]};
 const a=[0,...(add[mode]||[third,fifth])];
 const suffix=({'4,7':'','3,7':'m','3,6':'dim','4,8':'aug','2,7':'sus2','5,7':'sus4'})[a.slice(1,3).join()]||'';
 const label=names[r%12]+suffix+(mode==='7'||mode==='9'?(a[3]===11?'maj':'')+mode:'');
 let ns=a.map(n=>n+r);if(direct()&&ns.length>4)ns.splice(2,1);
 if(!direct()){
  for(let i=0;i<s.inversion;i++)ns.push(ns.shift()+12);
  if(s.spread)ns[1]+=12;
  if(s.smooth&&lastVoicing.length&&!s.inversion&&!s.spread)ns=ns.map((n,i)=>n+12*Math.round(((lastVoicing[i]??n)-n)/12))
 }
 ns=[...new Set(ns)].sort((a,b)=>a-b).filter(n=>n>0&&n<=127);
 return {r,ns,label}
}
function endChord(){
 if(!chord)return;
 for(const t of chord.timers)clearTimeout(t);
 for(const off of chord.off)off();if(condKeys.length)sendCond([]);
 chord=null;$$('[data-chord]').forEach(el=>el.classList.remove('held'))
}
function playChord(k,mode=modifier){
 endChord();color=mode;const {r,ns,label}=voice(k,mode);lastVoicing=ns;
 const c=chord={k,off:[],timers:[]};
 if($('#chordName'))$('#chordName').textContent=label;
 if($('#chordNotes'))$('#chordNotes').textContent=ns.map(L.noteName).join(' ');
 $(`[data-chord="${k}"]`)?.classList.add('held');
 const t=track(),b=bassTrack(),v=s.velocity;
 if(direct())sendCond(ns);
 else if(s.target&&t?.mono)c.off.push(note(t.ch,r,v));
 if(b)c.off.push(note(b.ch,12*(s.bassOct+1)+r%12,v));
 ns.forEach((n,j)=>{
  const fire=()=>{
   if(chord!==c)return;
   if(s.target&&!direct()&&!t?.mono)c.off.push(note(t?.ch||s.target,n,v));
   if(layered()){const id='c'+j;hit(slot(),id,v/240,n);c.off.push(()=>up(id))}
  };
  if(s.strum&&j&&!direct())c.timers.push(setTimeout(fire,s.strum*j));else fire()
 })
}
function keyDown(n,id,v){
 keys.set(id,n);
 if(direct())sendCond([...keys.values()]);
 const off=s.target&&!direct()?note(track()?.ch||s.target,n,v):()=>{};
 if(layered())hit(slot(),id,v/175,n);
 return ()=>{keys.delete(id);off();up(id);if(direct())sendCond([...keys.values()])}
}
function instruments(){
 open('Instrument',`${btn('target:0','iPhone · Sample bank',!s.target?'mint':'')}
 ${btn('target:16','FM-1 · Follow active track',s.target===16?'mint':'')}
 ${check('layer','Layer app samples',s.layer)}
 <p>Sample patterns keep running while you play the FM-1. Select a fixed track to stay on it.</p>
 ${list(8,i=>`<div>${btn('target:'+(i+1),'T'+(i+1)+' · '+(tracks[i]?engines[tracks[i].engine]+' · Ch '+tracks[i].ch:'Channel '+(i+1)),s.target===i+1?'mint':'')}</div>`)}
 ${hw.link?'':btn('connect','Connect FM-1','primary')}`,'instrument')
}
function options(){
 open('Play options',`<div class="panel">${range('velocity','Velocity',s.velocity,1,127)}${range('base','Base note',s.base,0,112)}
 ${field('Note repeat',choose('repeat',[[0,'Off'],[1,'1/16'],[2,'1/8']],s.repeat))}
 ${check('locked','Scale notes only',s.locked)}</div>
 <div class="panel">${field('Bass track',choose('bass',[[0,'Off'],...nums(1,8,n=>'T'+n+' · '+(engines[tracks[n-1]?.engine]||'—'))],s.bass))}
 ${range('bassOct','Bass octave',s.bassOct,0,5)}
 <p>${bassTrack()?'Bass active':'Bass needs two independent pitched tracks on separate MIDI channels and Follows Conductor off.'}</p></div>
 <div class="panel">${check('smooth','Smooth voice leading',s.smooth)}${check('spread','Open voicing',s.spread)}
 ${range('inversion','Inversion',s.inversion,0,2)}${range('strum','Strum (ms)',s.strum,0,120)}</div>
 <p>Direct COND uses root position and up to four notes. Set key and scale on the FM-1 when connected.</p>${btn('panic','Stop held notes')}`,'options')
}

function banks(){return `<div class="row bank">${btn('samples','Samples','orange')}${list(4,k=>btn('bank:'+k,letters[k],k===s.bank?'mint':''))}${btn('move',moving?'✓':'⇄',moving?'on':'','aria-label="Arrange pads"')}</div>`}
function padName(i){
 const p=s.pads[i],t=take(i);return t?esc(t.name)+(p.slice!=null?' · '+(p.slice+1):''):'Empty'
}
function pads(remote){
 const t=remote?track():null,count=t?.engine===8?11:t?.engine===7?Math.max(0,Math.min(16,t.count-slicePage*16)):16;
 return `<div class="grid pads">${list(count,j=>{
  const k=count===16?(3-(j>>2))*4+j%4:j,i=s.bank*16+k,p=s.pads[i];
  const title=!remote?padName(i):t?.engine===8?kit[k]:t?.engine===7?'Slice '+(slicePage*16+k+1):L.noteName(padNote(k));
  return `<button data-pad="${i}" style="--t:${colors[k%4]}" class="pad ${remote||p.take?'loaded':''} ${slot()===i||from===i?'selected':''}"><small>${remote?'N '+padNote(k):label(i)}</small><b>${remote||p.take?title:'＋'}</b><small>${remote?s.layer?padName(i):'FM-1':p.take?p.mute?'Muted':p.mode:''}</small></button>`
 })}</div>`
}
const actions=()=>`<div class="row tools">${btn('assign','Assign')}${btn('sound','Sound')}${btn('edit','Chop')}${btn('takes','Takes')}</div>`;
function sampler(){
 return `<div class="row panel">${btn('sources','<small>SOURCE ⌄</small>'+source)}<div class="grow"><meter max="1"></meter><small id="recTime"></small></div>${btn('record','● REC','orange')}</div>
 <div class="row">${choose('bars',[1,2,4,8].map(n=>[n,n===1?'1 bar':n+' bars']),s.bars)}
 ${btn('skip','↶ Skip Back','orange')}${btn('freeze','❄ Freeze','orange')}</div>
 ${banks()}${pads(false)}
 <div class="hint">${moving?from==null?'Tap a source pad':label(from)+' → Choose a destination':'Hold an empty pad to record · Tap to assign'}</div>${actions()}`
}
const landscape=matchMedia('(orientation:landscape) and (max-height:540px)');
// Saved per browser, independently of music sessions and their exports.
const cameraModes=[['auto','Automatic'],['left','Left'],['right','Right'],['both','Both sides'],['system','System only']];
let cameraMode='auto';
function cameraEdges(){
 const root=document.documentElement;
 const long=Math.max(screen.width,screen.height),short=Math.min(screen.width,screen.height);
 const phone=(/iPhone/.test(navigator.userAgent)||navigator.maxTouchPoints>1&&CSS.supports('-webkit-touch-callout','none'))
  &&short<=540&&long/short>1.95;
 let side=cameraMode;
 if(side==='auto'){
  // Web views can report zero insets even when covering the whole phone.
  // Don't add another margin if the host already narrowed the viewport.
  const angle=window.orientation||screen.orientation?.angle;
  side=!phone||innerWidth<long-28?'system':angle===90?'left':angle===-90||angle===270?'right':'both'
 }
 // Keep the connection label short beside the camera in fullscreen portrait.
 root.toggleAttribute('data-camera-top',phone&&innerHeight>innerWidth&&innerHeight>=long-48);
 root.dataset.camera=landscape.matches?side:'system';
 updateLink()
}
window.addEventListener('resize',cameraEdges);
window.addEventListener('orientationchange',cameraEdges);
screen.orientation?.addEventListener?.('change',cameraEdges);
window.addEventListener('pageshow',cameraEdges);
let showStudio=false;
const widePlay=()=>landscape.matches&&tab===0&&layout()!=='Pads';
const focused=()=>widePlay()?!showStudio:full;
landscape.addEventListener('change',()=>{
 cameraEdges();showStudio=false;
 if(tab===0){release();main.scrollTop=0;render()}
});
function play(){
 const t=track(),layoutName=layout(),title=!s.target?'iPhone · Samples':direct()?'FM-1 · COND':t?'T'+t.id+' · '+engines[t.engine]:'FM-1 · '+(s.target===16?'Active':'T'+s.target);
 let html=`<div class="row playBar">${btn('instruments',title+' ⌄','orange grow')}${choose('layout',[['Auto','Auto · '+layoutName],'Pads','Chords','Keys'],s.layout)}
 ${btn('options','☷','orange','aria-label="Play options"')}${btn('full',focused()?(widePlay()?'Studio':'↙'):'⛶','',focused()?'aria-label="Show studio"':'aria-label="Full screen"')}</div>`;
 if(s.target&&!hw.link)html+=btn('connect','Connect FM-1','primary');
 if(s.target&&cond)html+=btn('cond',esc(condText()),'mint','id="harmony"');
 if(t?.engine===9)html+='<p>MIDI track · Choose a synth to hear the FM-1.</p>';
 if(t?.engine===6&&!t.count)html+='<p>This track needs a sample.</p>';
 if(layoutName==='Pads'){
  if(!s.target)html+=banks();
  html+=pads(!!s.target);
  if(t?.engine===7&&t.count>16)html+=`<div class="row">${list(Math.ceil(t.count/16),j=>btn('slicePage:'+j,(j*16+1)+'–'+Math.min(j*16+16,t.count),j===slicePage?'on':''))}</div>`;
  if(s.target)html+=`<div class="row">${btn('oct:-1','− Oct')}<small>${t?.engine===8?'Hold for repeat':L.noteName(s.base)+' – '+L.noteName(s.base+15)}</small>${btn('oct:1','+ Oct')}</div>`
 }else{
  html+='<div class="row pitchBar">';
  if(layered())html+=choose('sel',s.pads.slice(s.bank*16,s.bank*16+16).map((p,i)=>[i,label(s.bank*16+i)+' '+(take(s.bank*16+i)?.name||'Empty')]),s.sel,'Play sample');
  html+=`${s.target&&cond?'<b>'+names[cond.key]+' '+scales[cond.scale]+'</b>':choose('key',nums(0,11,n=>names[n]),s.key)+choose('scale',nums(0,9,n=>scales[n]),s.scale)}
 ${btn('oct:-1','−')}<small>Oct ${s.octave}</small>${btn('oct:1','+')}${btn('panic','■','orange','aria-label="Stop notes"')}</div>`;
  if(layoutName==='Keys'){
   html+='<div class="keybed">';
   for(let row=1;row>=0;row--){
    let notes=nums(0,11).map(([k])=>12*(s.octave+1+row)+k+harmony().key).filter(n=>n<128&&(!s.locked||tones[harmony().scale].includes((n-harmony().key)%12)));
    const white=n=>s.locked||![1,3,6,8,10].includes(n%12),w=100/notes.filter(white).length;
    let j=0;
    html+=`<div class="piano">${notes.map(n=>{
     const black=!white(n),width=black?.68*w:w;
     const left=black?clamp(j*w-width/2,0,100-width):j++*w;
     return `<button class="key ${black?'black':''}" data-key="${n}" style="left:${left}%;width:calc(${width}% - 2px)">${L.noteName(n)}</button>`
    }).join('')}</div>`
   }
   html+='</div>'+check('locked','Scale notes only',s.locked);
  }else{
   const v=voice(0,'Basic'),cnt=tones[harmony().scale].length;
   html+=`<div class="chordDeck"><div class="row voicing"><div class="wheel" aria-label="Chord joystick">${list(8,j=>`<span style="left:${50+41*Math.sin(j*Math.PI/4)}%;top:${50-41*Math.cos(j*Math.PI/4)}%">${wheel[j+1]}</span>`)}<i class="stick"></i></div>
   <div class="grow readout"><b class="big" id="chordName">${v.label}</b><small id="chordNotes">${v.ns.map(L.noteName).join(' ')}</small><small>${bassTrack()?'Bass T'+s.bass:s.bass?'Bass paused':''}</small></div></div>
   <div class="grid degrees" style="--wide-cols:${Math.ceil((cnt+1)/(cnt>8?3:2))}">${list(cnt,i=>`<button class="chord" data-chord="${i}"><small>${['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][i]}</small>${voice(i,'Basic').label}</button>`)}${btn('hold','Hold',hold?'on':'')}</div></div><div class="hint">Hold a chord and drag the wheel with a second finger.</div>`
  }
 }
 if(layered()&&(layoutName==='Pads'||!landscape.matches))html+=`<div class="row">${btn('assign',label(slot())+' · '+padName(slot())+' ⌄','grow ell','id="choice"')}${btn('edit','Chop','orange')}${s.target?btn('samples','Samples','orange'):''}${btn('tab:2','Steps','orange')}</div>`;
 return html
}
function remember(){undo.push([slot(),s.pattern,structuredClone(pad().steps[s.pattern])]);if(undo.length>32)undo.shift()}
function seq(){
 const start=bar*16;
 const lines=s.pads.slice(s.bank*16,s.bank*16+16).map((p,i)=>{
  const idx=s.bank*16+i;
  if(!p.take)return '';
  return `<div class="line"><button class="${slot()===idx?'mint':''}" data-track="${idx}" data-do="track:${idx}">${padName(idx)}</button>${list(16,j=>stepCell(idx,j+start,false))}</div>`
 }).join('');
 const chosen=take(slot());
 return `<div class="row">${list(4,i=>btn('pattern:'+i,letters[i],i===s.pattern?'on':''))}${choose('length',[16,32,64].map(n=>[n,n+' steps']),s.length)}${btn('copy','Copy')}</div>${banks()}
 <div class="row">${list(s.length/16,i=>btn('bar:'+i,'Bar '+(i+1),bar===i?'mint':''))}${btn('undo','Undo')}${btn('fill','Fill / clear')}</div>
 <div class="stack">${lines||btn('samples','Add samples','primary')}</div>
 ${chosen?`<div class="row">${btn('assign',label(slot())+' · '+padName(slot()),'ell orange')}${btn('sound','Sound')}${btn('edit','Chop')}</div>
 <div class="grid">${list(16,i=>stepCell(slot(),start+i,true))}</div><div class="hint">Tap to toggle · Hold for step sound</div>`:''}`
}
function stepCell(i,k,large){
 const lock=s.pads[i].steps[s.pattern][k];
 return `<button class="step ${lock?'on':''} ${lock&&Object.keys(lock).length?'lock':''}" data-slot="${i}" data-step="${k}" aria-label="${label(i)} step ${k+1}" aria-pressed="${!!lock}">${large?k+1:''}</button>`
}
let lockStep;
function editLock(k){
 lockStep=k;remember();const lock=pad().steps[s.pattern][k]??={};
 open('Step '+(k+1),`${range('lock.pitch','Pitch',lock.pitch??0,-24,24)}${range('lock.velocity','Velocity',lock.velocity??127,1,127)}${range('lock.cutoff','Cutoff',lock.cutoff??pad().cutoff,0,1,.01)}
 ${btn('testStep','Preview')} ${btn('clearLock','Clear step settings')}`,'lock');change()
}
function sound(){
 if(!take(slot()))return assignMenu();
 const p=pad(),r=(k,title,min=0,max=1,step=.01)=>range('pad.'+k,title,p[k],min,max,step);
 open(label(slot())+' · Sound',`<div class="panel">${field('Mode',choose('pad.mode',['One Shot','Gate','Loop'],p.mode))}${check('pad.reverse','Reverse',p.reverse)}
 ${field('Choke group',choose('pad.choke',[[0,'Off'],...nums(1,8)],p.choke))}${check('pad.auto','Start with transport',p.auto)}</div>
 <div class="panel">${r('pitch','Pitch',-36,36,1)}${r('fine','Fine (cents)',-100,100,1)}${check('pad.follow','COND · Follow root',p.follow)}
 ${check('pad.sync','Time stretch',p.sync)}${r('bpm','Original BPM',30,320,.1)}${btn('detectBpm','Detect BPM')}</div>
 <div class="panel">${r('level','Level',0,1.5)}${r('pan','Pan',-1,1)}${r('attack','Attack',0,2)}${r('decay','Decay',0,4)}${r('release','Release',0,3)}</div>
 <div class="panel">${field('Filter',choose('pad.filter',['Off','Lowpass','Highpass'],p.filter))}${r('cutoff','Cutoff')}${r('resonance','Resonance')}${r('drive','Drive')}${r('crush','Bitcrush')}${r('saturation','Saturation')}</div>
 <div class="row">${btn('previewPad','Preview','primary')}${btn('resetPad','Reset sound')}</div>`,'sound')
}
function estimate(t){
 const hop=Math.floor(t.sr/200),r=dsp.rmsFrames(t.samples,hop,t.start,t.end);
 const env=r.map((v,i)=>Math.max(0,v-(r[i-1]||0)));
 let best=0,b=0;
 for(let lag=65;lag<201;lag++){
  let score=0;for(let j=lag;j<env.length;j++)score+=env[j]*env[j-lag];
  if(score>best){best=score;b=lag}
 }
 return b?Math.round(600*t.sr/hop/b)/10:0
}
function mix(){
 return `<div class="panel">${range('master','App mix',s.master,0,1.5,.01)}${btn('unmute','Unmute all')}</div>${banks()}
 ${list(16,k=>{const i=s.bank*16+k,p=s.pads[i];return !p.take?'':`<div class="row panel">
 ${btn('mixPad:'+i,padName(i),'ell grow','data-track="'+i+'"')}
 <input aria-label="${label(i)} level" style="width:35%" type="range" min="0" max="1.5" step=".01" data-set="level.${i}" value="${p.level}">
 ${btn('mute:'+i,'M',p.mute?'on':'')}${btn('solo:'+i,'S',solos.includes(i)?'mint':'')}</div>`})}
 ${btn('samples','Add samples')}`
}
const effects=['Filter','Tape Stop','Beat Repeat','Stutter','Vinyl','Lo-Fi','Delay','Reverb','Pitch Dive','Reverse'];
let fx=0;
function perform(){
 return `<div class="row"><h3>App mix</h3><span id="recTime"></span>${btn('resample','Resample','orange')}</div>
 <div class="xy"><b id="fxName">${effects[fx]}</b></div><div class="hint">X · Intensity &nbsp;&nbsp; Y · Mix</div>
 <div class="grid" style="--cols:2">${list(10,i=>`<button class="fx" data-fx="${i}" style="--t:${colors[i%4]}">${effects[i]}</button>`)}</div>
 <p>Hold an effect or drag the XY pad. Resample records the processed app mix to a free pad.</p>`
}
function render(){
 document.documentElement.classList.toggle('light',s.theme==='Light'||s.theme==='System'&&matchMedia('(prefers-color-scheme:light)').matches);
 document.body.classList.toggle('full',focused()&&tab===0);
 $('nav').innerHTML=tabs.map((name,i)=>btn('tab:'+i,`<svg viewBox="0 0 24 24"><path d="${icons[i]}"/></svg>${name}`,tab===i?'active':'')).join('');
 main.classList.toggle('melodic',tab===0&&layout()!=='Pads');
 transport();main.innerHTML=[play,sampler,seq,perform,mix][tab]();
 if(widePlay()&&$('.readout'))main.append($('.readout'));
 recordStatus()
}
function go(k){release();tab=k;full=false;showStudio=false;moving=false;from=null;bar=Math.min(bar,s.length/16-1);main.scrollTop=0;render()}
function select(i){
 s.sel=i%16;
 $$('.pad').forEach(el=>el.classList.toggle('selected',+el.dataset.pad===i));
 if($('#choice'))$('#choice').innerHTML=label(i)+' · '+padName(i)+' ⌄';
 save()
}

// Library and non-destructive editor
let group='All',chosen,clip,query='',wave,edit,sensitivity=.45,zoom=1,gridBpm=120,editPage=0,tapStart=-1;
function samples(){
 open('Samples · '+catalog.length,`<div class="library"><input type="search" placeholder="Sound, voice or BPM" value="${esc(query)}" id="search">
 <div class="categories">${['All','Soul','Scat','Preach','Breaks','★'].map(n=>btn('group:'+n,n,group===n?'mint':'')).join('')}</div>
 <div id="selection"></div></div><div id="sounds"></div>`,'samples');
 showSounds();$('#search').oninput=e=>{query=e.target.value;showSounds()}
}
function showSounds(){
 const filtered=catalog.filter(t=>(group==='All'||group===t.group||(group==='★'&&s.favorites.includes(t.id)))&&[t.title,t.original,t.artist,t.bpm].join(' ').toLowerCase().includes(query.toLowerCase()));
 $('#sounds').innerHTML=filtered.map(t=>`<div class="row item">${btn('sample:'+t.id,`<span class="row"><i>${chosen===t&&preview?'■':'▶'}</i><span class="grow">${esc(t.title)}<small>${t.bpm?t.bpm+' BPM · '+t.bars+' bar':t.group} · ${(t.frames/32000).toFixed(1)} s</small></span><svg viewBox="0 0 96 100" preserveAspectRatio="none" fill="currentColor">${list(48,i=>`<rect x="${2*i}" y="${50-t.peaks[i]/2}" width="1.5" height="${t.peaks[i]}"/>`)}</svg></span>`,'grow '+(chosen===t?'active':''))}
 ${btn('star:'+t.id,s.favorites.includes(t.id)?'★':'☆','orange','aria-label="Favorite '+esc(t.title)+'"')}</div>`).join('')||'<p>No matches</p>';
 const i=take(slot())?free():slot();
 $('#selection').innerHTML=chosen&&clip?`<div class="row"><b>${esc(chosen.title)}</b><small><a href="${chosen.url}" target="_blank" rel="noopener">${esc(chosen.artist)} · CC0 ↗</a></small></div>
 <div class="row">${btn('use:chop','Chop','mint grow')}${btn('use:pad',i==null?'Pads full':'To pad '+label(i),'primary grow',i==null?'disabled':'')}</div>`:'<p>Tap to preview · ★ to save favorites</p>'
}
async function audition(id){
 if(chosen?.id===id&&preview){stopPreview();showSounds();return}
 stopPreview();chosen=catalog.find(t=>t.id===id);clip=null;showSounds();
 const r=window.travelSounds?new Response(Uint8Array.from(atob(window.travelSounds[id]),ch=>ch.charCodeAt(0))):await fetch('./samples/'+id+'.wav');if(!r.ok)throw Error('Sample unavailable. Download offline sounds in the studio menu.');
 const buf=await r.arrayBuffer();if(chosen.id!==id||modal!=='samples')return;
 const {x,rate}=L.readWav(buf);
 clip={samples:Float32Array.from(x),sr:rate,start:0,end:x.length};listen(clip);
 preview.onended=()=>{preview=null;if(modal==='samples')showSounds()};showSounds()
}
async function use(kind){
 if(!clip||recording)return tell('Finish recording before loading samples');
 const t=await create(clip.samples,clip.sr,chosen.title,{loop:!!chosen.bars,bars:chosen.bars,
  cuts:chosen.bars?dsp.evenSlices(0,clip.end,chosen.bars===1?16:chosen.bars*4):kind==='chop'?dsp.detectOnsets(clip.samples,clip.sr,{max:16}):[0]});
 stopPreview();
 if(kind==='chop'){editor(t);return}
 assign(t,take(slot())?free():slot());close();change();go(1);tell('Loaded '+label(slot()))
}
function assignMenu(){
 open('Assign '+label(slot()),`<div class="row">${btn('samples','Samples','primary')}${btn('import','Import')}${btn('clearPad','Clear pad')}</div>
 ${takes.map(t=>`<div class="row item">${btn('listen:'+t.id,'▶','orange')}${btn('load:'+t.id,esc(t.name),'ell grow')}${t.cuts.length>1?btn('sliceMenu:'+t.id,t.cuts.length+' slices'):''}</div>`).join('')}`,'assign')
}
function takeList(){
 open('Takes · '+takes.length,`<div class="row">${btn('samples','Samples')}${btn('import','Import audio','primary')}${btn('starter','Drum pads')}</div>
 ${takes.map(t=>`<div class="row item">${btn('listen:'+t.id,'▶','orange')}${btn('edit:'+t.id,esc(t.name)+`<small>${((t.end-t.start)/t.sr).toFixed(2)} s · ${t.cuts.length} SL · ${t.sr} Hz</small>`,'grow ell')}${btn('take:'+t.id,'•••')}</div>`).join('')}
 ${btn('stopPreview','Stop preview')}`,'takes')
}
function download(name,data,type='application/octet-stream'){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
function pick(accept,multiple,cb){
 const el=$('#file');el.value='';el.accept=accept;el.multiple=multiple;
 el.onchange=safe(async()=>{for(const f of [...el.files])await cb(f)});el.click()
}
async function importAudio(f){
 if(f.size>150e6)throw Error('File too large');
 const buf=await ctx.decodeAudioData(await f.arrayBuffer());
 const samples=dsp.monoOf(Array.from({length:buf.numberOfChannels},(_,i)=>buf.getChannelData(i)));
 await create(samples,buf.sampleRate,f.name.replace(/\.[^.]+$/,''));takeList()
}
function editor(t){
 if(!t)return assignMenu();stopPreview();edit={...t,cuts:[...t.cuts]};zoom=1;editPage=0;tapStart=-1;gridBpm=t.bars?240*t.bars*t.sr/(t.end-t.start):bpm||s.tempo;
 open('Sample editor',`<div class="row"><input id="takeName" class="grow" value="${esc(t.name)}" aria-label="Take name">${btn('saveEdit','Save','primary')}</div>
 <div class="wavebox"><canvas></canvas></div><div id="duration" class="hint"></div>
 <div class="row">${btn('audition','▶ Preview')}${btn('stopPreview','■')}${btn('trim','Trim silence')}${btn('whole','Full')}</div>
 ${range('zoom','Zoom',1,1,16)}<div class="row"><label>Start <input style="width:100%" type="number" id="start" min="0"></label><label>End <input style="width:100%" type="number" id="end" min="1"></label></div>
 <div class="panel stack"><div class="row"><h3>Chop</h3>${btn('cutMode','Tap to cut','mint')}${btn('even:1','Reset')}</div>
 <div class="row">${[4,8,16,32].map(n=>btn('even:'+n,n)).join('')}${btn('auto','Auto')}${btn('tap','Tap ▶')}</div>
 ${range('sensitivity','Sensitivity',sensitivity,0,1,.01)}
 ${range('gridBpm','Grid BPM',Math.round(gridBpm),30,320)}
 <div class="row">${[4,1,.5,.25].map(n=>btn('grid:'+n,n===4?'1 bar':'1/'+(4/n))).join('')}</div>
 <div id="slices" class="grid"></div><div id="fine"></div>
 <div class="row">${btn('split','Split into takes')}${btn('distribute','Assign slices to pads','mint')}</div><div id="sliceGroup"></div></div>
 <div class="panel">${range('edit.root','Root note',t.root,0,127)}${btn('pitch','Detect root')}${check('edit.loop','Loop sample',t.loop)}${range('edit.bars','Bars',t.bars,0,16)}</div>
 <div class="row">${btn('assignEdit','Assign '+label(slot()))}${btn('bankAdd','Add to FM-1 bank')}</div>`,'edit');
 wave=new WaveView($('canvas'),(a,b)=>{edit.start=a;edit.end=b;setCuts(edit.cuts)},setCuts);
 wave.sliceMode=true;setCuts(t.cuts);
 $('#takeName').oninput=e=>edit.name=e.target.value;
 for(const id of ['start','end'])$('#'+id).onchange=e=>{
  edit[id]=clamp(Math.round(+e.target.value),id==='start'?0:edit.start+1,id==='start'?edit.end-1:t.samples.length);setCuts(edit.cuts)
 }
}
function setCuts(points){
 const t=edit;t.cuts=[...new Set([t.start,...(points||[])])].filter(v=>v>=t.start&&v<t.end).sort((a,b)=>a-b).slice(0,32);
 wave.set(t.samples,t.start,t.end,t.cuts);$('#start').value=t.start;$('#end').value=t.end;
 $('#duration').textContent=((t.end-t.start)/t.sr).toFixed(3)+' s · '+t.sr+' Hz · '+t.cuts.length+' slices';
 $('#slices').innerHTML=t.cuts.map((n,k)=>btn('slice:'+k,'SL '+(k+1))).join('');
 if(t.cuts.length<=16)editPage=0;
 $('#sliceGroup').innerHTML=t.cuts.length>16?choose('editPage',[[0,'Slices 1–16'],[1,'Slices 17–'+t.cuts.length]],editPage):'';
 $('#fine').innerHTML=''
}
async function saveEdit(){
 if(!edit.name.trim())throw Error('Enter a take name.');
 await db.put('takes',edit);takes[takes.findIndex(t=>t.id===edit.id)]=edit;
 s.pads.forEach((p,i)=>{if(p.take===edit.id){post('kill',{i});if(p.slice!=null&&p.slice>=edit.cuts.length)setSlot(i,fresh())}});
 change()
}
function stopWave(){
 stopPreview();tapStart=-1;if(wave&&modal==='edit')wave.setHead(-1)
}
function playWave(k){
 listen(edit,k);const src=preview,[start]=bounds(edit,k);
 function tick(){
  if(modal!=='edit'||src!==preview){if(!preview)stopWave();return}
  wave.setHead(Math.round(start+(ctx.currentTime-src.started)*edit.sr));requestAnimationFrame(tick)
 }
 tick()
}
async function editAction(a,b){
 switch(a){
  case 'saveEdit':await saveEdit();close();break;
  case 'audition':tapStart=-1;playWave();break;
  case 'cutMode':wave.sliceMode=!wave.sliceMode;$('[data-do="cutMode"]').textContent=wave.sliceMode?'Tap to cut':'Drag trim';break;
  case 'whole':edit.start=0;edit.end=edit.samples.length;setCuts(edit.cuts);break;
  case 'trim':[edit.start,edit.end]=dsp.soundBounds(edit.samples,edit.sr);setCuts(edit.cuts);break;
  case 'even':setCuts(dsp.evenSlices(edit.start,edit.end,+b));break;
  case 'grid':setCuts(Array.from({length:32},(_,j)=>edit.start+Math.round(j*edit.sr*60/gridBpm*(+b))));break;
  case 'auto':setCuts(dsp.detectOnsets(edit.samples,edit.sr,{from:edit.start,to:edit.end,sensitivity}));break;
  case 'tap':if(!preview||tapStart<0){playWave();tapStart=preview.started}else setCuts([...edit.cuts,Math.round(edit.start+(ctx.currentTime-tapStart)*edit.sr)]);break;
  case 'slice':{
   const i=+b;tapStart=-1;playWave(i);$('#fine').innerHTML=i?range('marker.'+i,'Cut '+(i+1),edit.cuts[i],edit.cuts[i-1]+1,(edit.cuts[i+1]??edit.end)-1):'';break
  }
  case 'pitch':{
   const hz=dsp.detectPitch(edit.samples.subarray(edit.start,edit.end),edit.sr);if(!hz){tell('No clear pitch');break}
   edit.root=clamp(Math.round(dsp.midiFromHz(hz)),0,127);
   const el=$('[data-set="edit.root"]');el.value=edit.root;el.nextElementSibling.textContent=L.noteName(edit.root);break
  }
  case 'split':
   if(!confirm('Create '+edit.cuts.length+' separate takes?'))return;
   for(let i=0;i<edit.cuts.length;i++){const [a,b]=bounds(edit,i);await create(edit.samples.slice(a,b),edit.sr,edit.name+' '+(i+1),{root:edit.root})}
   takeList();break;
  case 'distribute':
   if(!confirm('Replace pads from '+label(s.bank*16)+' in this bank, including their steps?'))return;
   await saveEdit();edit.cuts.slice(16*editPage,16*(editPage+1)).forEach((_,i)=>assign(edit,s.bank*16+i,i+16*editPage));close();change();go(1);break;
  case 'assignEdit':if(!take(slot())||confirm('Replace '+label(slot())+' and its steps?')){await saveEdit();assign(edit,slot());close();change();go(1)}break;
  case 'bankAdd':await saveEdit();await addToBank(edit);break
 }
}

// Changes to the FM-1 are staged locally until an explicit, verified replacement.
let quality=0,backups=[];
const bankProgress=f=>{if($('#progress'))$('#progress').value=f};
async function backup(img){
 if(!img)return;
 await db.put('backups',{img,at:Date.now()});backups=(await db.all('backups')).reverse();
 for(const b of backups.splice(10))await db.del('backups',b.id)
}
async function hardware(){
 backups=(await db.all('backups')).reverse();
 const plan=hw.plan(quality||null);
 open('FM-1 & sample bank',`<div class="row"><b>${esc(hw.link?hw.firmware||'LOOM-8':'USB MIDI')}</b>${btn(hw.link?'disconnect':'connect',hw.link?'Disconnect':'Connect FM-1')}</div>
 <p>Standard FM-1 only. Save your project and stop the transport before working with flash.</p>
 <div class="row">${btn('readBank',hw.readOk?'Read again':'Read sample bank','primary')}${btn('bankBackup','Back up','',!hw.devImg?'disabled':'')}</div>
 ${hw.readOk?`<div class="panel stack">${field('New sample quality',choose('quality',[[0,'Auto'],...L.RATES.map(n=>[n,n+' Hz'])],quality))}
 <p>${hw.count}/32 slots · ${hw.fset.length} factory sounds · ${plan.err?esc(plan.err):(plan.used/1024).toFixed(1)+' / 198 KiB'}</p>
 ${hw.items.map((it,i)=>`<div class="row"><button class="grow ell" data-do="bankTake:${i}">${i+1} · ${esc(it.name)}</button>${btn('raise:'+i,'↑')}${btn('lower:'+i,'↓')}${btn('remove:'+i,'×')}</div>`).join('')}
 <p>Tap a slot to copy it to Takes. Moving slots may change existing beats.</p>
 <div class="row wrap">${btn('bankSelect','Add take')}${btn('wavetable','Wavetable')}${btn('factory','Factory from backup')}</div>
 <div class="row">${btn('erase','Erase bank')}${btn('write','Send bank','primary',plan.err||!plan.img?'disabled':'')}</div></div>`:''}
 <h3>Backups</h3>${btn('restoreFile','Restore .lsmp or .loom8')}
 ${backups.map(b=>`<div class="row"><small>${new Date(b.at).toLocaleString('en')}</small>${btn('bankExport:'+b.id,'Save')}${btn('restore:'+b.id,'Restore')}</div>`).join('')}`,'hardware')
}
async function transfer(fn){
 if(!hw.link)throw Error('Connect FM-1 first.');
 if(/\bSD\b/i.test(hw.firmware))throw Error('Flash bank unavailable on LOOM-8 SD.');
 if(running||recording)throw Error('Stop playback and recording first.');
 release();busy=true;open('FM-1 transfer','<progress id="progress" max="1"></progress><p>Keep this page open and leave USB connected.</p>','busy');
 try{await fn()}finally{busy=false;await hardware()}
}
function sameBytes(a,b){return a===b||!!(a&&b&&a.length===b.length&&a.every((v,i)=>v===b[i]))}
function validBank(bytes){
 const img=String.fromCharCode(...bytes.slice(0,4))==='LM8B'?L.backupBank(bytes):bytes;
 if(!img||img.length<L.BANK_HDR||img.length>2e6)throw Error('No valid sample bank');
 const h=L.parseHeader(img);
 if(!h?.count||h.dataLen>img.length-L.BANK_HDR||L.crc32(img.subarray(L.BANK_HDR,L.BANK_HDR+h.dataLen))!==h.crc)throw Error('Invalid sample bank checksum');
 return img
}
async function writeBank(img){
 if(!hw.readOk)throw Error('Read the bank first.');
 if(!confirm((img?'Replace':'Erase')+' the entire FM-1 bank? A backup will be saved here first. Leave USB connected until verification finishes.'))return;
 await transfer(async()=>{
  const latest=await L.readBank(hw.link,bankProgress);
  if(!sameBytes(latest,hw.devImg))throw Error('The bank has changed. Read it again.');
  await backup(latest);hw.readOk=false;
  await L.sendBank(hw.link,img,bankProgress);
  await hw.read(bankProgress);
  // Device returns a shortened header padded with zeroes. Rebuild both canonical images.
  const canonical=x=>x?L.build(L.keptOf(x)).img:null;
  if(!sameBytes(canonical(hw.devImg),canonical(img)))throw Error('Readback mismatch. Check backups before continuing.');
  tell('FM-1 bank verified')
 })
}
async function addToBank(t){
 if((t.end-t.start)/t.sr>36)throw Error('Trim to 36 seconds for the FM-1.');
 if(!hw.readOk){await hardware();tell('Read the bank first, then choose Add take.');return}
 hw.add(t);await hardware()
}
function restoreBank(img){return writeBank(L.build(L.keptOf(validBank(img))).img)}
async function bankAction(a,i){
 switch(a){
  case 'hardware':return hardware();
  case 'disconnect':disconnect();close();return;
  case 'readBank':
   if(hw.dirty&&!confirm('Discard staged edits and read the device?'))return;
   return transfer(()=>hw.read(bankProgress));
  case 'write':{const p=hw.plan(quality||null);if(!p.img||p.err)throw Error(p.err||'Empty bank');return writeBank(p.img)}
  case 'erase':return writeBank(null);
  case 'restore':return restoreBank(backups.find(b=>b.id===i).img);
  case 'bankExport':return download('FM1-'+i+'.lsmp',backups.find(b=>b.id===i).img);
  case 'bankBackup':await backup(hw.devImg);break;
  case 'bankTake':{
   const t=hw.items[i];if(L.isWt(t)||t.isNew)throw Error('Choose a recorded sample from the device.');
   const x=Float32Array.from(L.imaDecode(t.adpcm,t.n),n=>n/32768);
   await create(x,t.rate,t.name,{root:t.root,loop:!!t.loop,bars:t.bars,cuts:t.cuts?.map(c=>Math.round(x.length*c/65536))||[0]});tell('Copied to Takes');break
  }
  case 'bankSelect':open('Add take',takes.map(t=>`<div>${btn('stage:'+t.id,esc(t.name))}</div>`).join(''));return;
  case 'stage':return addToBank(takes.find(t=>t.id===i));
  case 'wavetable':return pick('.wav',false,async f=>{
   if(hw.count>=32)throw Error('Bank full');
   const adpcm=L.wavetableOf(await f.arrayBuffer());
   hw.items.push({adpcm,name:L.cleanName(f.name),n:adpcm.length,flags:L.E_WT,rate:L.WT_RATE,root:60,isNew:true});await hardware()
  });
  case 'factory':case 'restoreFile':return pick('.loom8,.lsmp,.bin',false,async f=>{
   const img=validBank(new Uint8Array(await f.arrayBuffer()));
   if(a==='restoreFile')return restoreBank(img);
   const factory=L.factoryOf(img);if(!factory.length)throw Error('No factory sounds in backup');
   hw.fset=factory;hw.removed=true;await hardware()
  });
  case 'remove':hw.remove(i);break;
  case 'raise':case 'lower':{
   const j=i+(a==='raise'?-1:1);if(hw.items[j]){[hw.items[i],hw.items[j]]=[hw.items[j],hw.items[i]];hw.removed=true}break
  }
  default:return
 }
 await hardware()
}
function exportSession(){
 const meta=JSON.stringify({version:1,s,takes:takes.map(({samples,...t})=>({...t,count:samples.length}))});
 const header=new TextEncoder().encode(meta);
 download('LOOM-'+new Date().toISOString().slice(0,10)+'.loomweb',new Blob([new Uint32Array([header.length]),header,...takes.map(t=>t.samples)]))
}
async function restoreSession(f){
 const raw=await f.arrayBuffer(),n=new DataView(raw).getUint32(0,true);
 const data=JSON.parse(new TextDecoder().decode(raw.slice(4,4+n)));
 const state=data.s, int=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
 const shape=(obj,model)=>Object.entries(model).every(([key,v])=>v===null||Array.isArray(v)||
  (typeof obj[key]===typeof v&&(typeof v!=='number'||Number.isFinite(obj[key]))));
 if(data.version!==1||!state||!Array.isArray(state.pads)||state.pads.length!==64||!Array.isArray(data.takes)||
    !shape(state,defaults())||!Array.isArray(state.favorites)||!int(state.sel,15)||!int(state.bank,3)||
    !int(state.pattern,3)||!int(state.scale,scales.length-1)||![16,32,64].includes(state.length)||
    !['Auto','Pads','Chords','Keys'].includes(state.layout)||!['Dark','Light','System'].includes(state.theme)||
    state.tempo<1||state.tempo>999||!int(state.target,16)||!int(state.bass,16))throw Error('Invalid session');
 let start=n+4;
 for(const t of data.takes){
  if(!int(t.sr,384000)||!t.sr||!int(t.start,t.count)||!int(t.end,t.count)||typeof t.name!=='string'||
     !int(t.root,127)||!int(t.bars??0,128)||!Number.isSafeInteger(t.count)||t.count<=0||t.count>t.sr*120||t.end>t.count||t.start<0||t.start>=t.end||!Number.isInteger(t.id)||!Array.isArray(t.cuts)||t.cuts.length>32||
     t.cuts.some(v=>!int(v,t.count))||start+4*t.count>raw.byteLength)throw Error('Invalid take');
  t.samples=new Float32Array(raw.slice(start,start+4*t.count));start+=4*t.count
 }
 if(start!==raw.byteLength||state.pads.some(p=>!shape(p,fresh())||!Array.isArray(p.steps)||p.steps.length!==4||
   !['One Shot','Gate','Loop'].includes(p.mode)||!['Off','Lowpass','Highpass'].includes(p.filter)||
   (p.take!==null&&!Number.isSafeInteger(p.take))||(p.slice!==null&&!int(p.slice,31))||
   p.steps.some(row=>!row||Object.entries(row).some(([k,v])=>!int(+k,63)||!v||typeof v!=='object'||!Object.values(v).every(Number.isFinite)))))throw Error('Damaged project');
 if(!confirm('Load this session and replace your current pad setup? Existing takes stay in Takes.'))return;
 const map=new Map();
 for(const t of data.takes){const old=t.id;delete t.id;t.id=await db.put('takes',t);takes.unshift(t);map.set(old,t.id)}
 for(const p of data.s.pads)if(p.take)p.take=map.get(p.take)||null;
 halt();release();post('panic');s=data.s;solos=[];undo=[];close();go(1);change()
}
let cacheStatus='Checking offline files…';
function more(){
 open('LOOM-8 Studio',`<div class="row">${btn('hardware','FM-1 & sample bank','primary')}${btn('timing','Timing & MIDI')}</div>
 ${field('Appearance',choose('theme',['Dark','Light','System'],s.theme))}
 ${field('Landscape camera',choose('camera',cameraModes,cameraMode,'Landscape camera'))}
 <div class="panel stack"><h3>On this device</h3><p id="cacheStatus">${esc(cacheStatus)}</p>${btn('offline','Save for offline use','mint')}
 <p>Open in MIDIWeb Browser on iPhone for USB MIDI. Choose Open Site as App for full screen. Test in airplane mode before traveling.</p>
 ${window.travelSounds?'':'<a href="./travel.html">Open Travel edition · 76 sounds included ↗</a>'}
 <p>Sessions live in this browser. Export before clearing website data or changing browsers.</p>
 ${btn('exportSession','Export session')} ${btn('restoreSession','Import session')}</div>
 <div class="panel stack">${btn('takes','Takes')} ${btn('sources','Recording')} ${btn('panic','Stop all')}
 <p>${node?.fallback?'Stereo compatibility engine':'Web Audio'} · ${ctx?.sampleRate||'—'} Hz · ${stream?'Input active':'Input off'}</p></div>
 <p><a href="../#guide" target="_blank" rel="noopener">Guide ↗</a> · <a href="../install/" target="_blank" rel="noopener">Firmware installer ↗</a> · <a href="https://github.com/Similly/loom-companion/tree/ios/docs/app" target="_blank" rel="noopener">Source · MPL 2.0</a></p>`,'more')
}

// Momentary controls retain their original notes through layout and channel changes.
function joystick(el,dx=0,dy=0,dragging=false){
 const distance=Math.hypot(dx,dy),scale=Math.min(1,.24/(distance||1));
 const sector=distance<.15?0:1+((Math.round(Math.atan2(dx,-dy)*4/Math.PI)+8)%8);
 el.classList.toggle('dragging',dragging);
 el.classList.toggle('modified',!!sector);
 el.style.setProperty('--angle',((sector-1)*45-22.5)+'deg');
 el.style.setProperty('--left',(50+100*dx*scale)+'%');
 el.style.setProperty('--top',(50+100*dy*scale)+'%');
 el.querySelectorAll('span').forEach((label,i)=>label.classList.toggle('selected',sector===i+1));
 modifier=wheel[sector];
 if(chord&&color!==modifier)playChord(chord.k,modifier);
 else if(!chord&&$('#chordName')){
  const v=voice(0,modifier);
  $('#chordName').textContent=v.label;
  $('#chordNotes').textContent=v.ns.map(L.noteName).join(' ')
 }
}
function xy(el,e,index){
 const r=el.getBoundingClientRect(),x=clamp((e.clientX-r.left)/r.width,0,1),y=1-clamp((e.clientY-r.top)/r.height,0,1);
 if(el.classList.contains('wheel')){
  joystick(el,x-.5,.5-y,true);return
 }
 const box=$('.xy');if(!box)return;
 box.style.setProperty('--x',100*x+'%');box.style.setProperty('--y',100*(1-y)+'%');
 $('#fxName').textContent=effects[index];post('fx',{name:effects[index],x,y})
}
function movePad(i){
 if(from==null){if(take(i)){from=i;render()}return}
 if(i===from){from=null;render();return}
 open('To '+label(i),`<p>Replace this pad and its steps with ${label(from)}?</p>${btn('moveTo:'+i,'Move','primary')} ${btn('copyTo:'+i,'Copy')}`)
}
function pointer(e){
 const el=e.target.closest('[data-pad],[data-step],[data-key],[data-chord],[data-fx],.wheel,.xy');
 if(!el||busy||sheet.open||e.button>0)return;
 e.preventDefault();
 if(notice.textContent.startsWith('Connected ·'))notice.textContent='';
 const id=e.pointerId,d=el.dataset,h={};
 if(el.classList.contains('wheel')&&wheelPointer!==null)return;
 held.set(id,h);
 el.setPointerCapture?.(id);
 const ready=audio();
 const when=fn=>{if(node&&ctx.state==='running')fn();else ready.then(safe(()=>{if(held.get(id)===h)fn()})).catch(e=>tell(e.message))};
 if(d.step!=null){
  const k=+d.step,i=+d.slot;
  const timer=setTimeout(()=>{if(held.get(id)===h){h.long=true;s.sel=i%16;editLock(k)}},440);
  h.end=cancel=>{clearTimeout(timer);if(h.long||cancel)return;s.sel=i%16;remember();const steps=pad().steps[s.pattern];if(steps[k])delete steps[k];else{steps[k]={};hit(i,'step')};change()};return
 }
 if(d.pad!=null){
  const i=+d.pad,remote=tab===0&&!!s.target;
  if(moving&&!remote){h.end=cancel=>{if(!cancel)movePad(i)};return}
  if(!remote)select(i);
  if(!remote&&!take(i)){
   const timer=setTimeout(()=>when(()=>{if(!recording){capture('Take',0,i);h.capturing=recording?.slot===i}}),310);
   h.end=cancel=>{clearTimeout(timer);if(h.capturing)finish();else if(!cancel&&!recording)assignMenu()};return
  }
  el.classList.add('held');
  const ch=track()?.ch||s.target,n=padNote(i%16),local=!remote||s.layer;
  h.repeat=()=>{h.off?.();if(remote)h.off=note(ch,n,s.velocity);if(local)hit(i,id)};
  const tap=local&&s.pads[i].mode==='One Shot'&&!node;
  when(h.repeat);h.end=cancel=>{
   el.classList.remove('held');h.off?.();up(id);
   if(tap&&!cancel&&!node)ready.then(()=>hit(i,id)).catch(e=>tell(e.message))
  };return
 }
 if(d.chord!=null){
  const k=+d.chord;
  when(()=>{if(hold&&chord?.k===k)endChord();else playChord(k)});
  h.end=()=>{if(!hold&&chord?.k===k)endChord()};return
 }
 if(d.key!=null){
  const press=(key,ev)=>{
   if(!key||h.el===key)return;
   h.el?.classList.remove('held');h.off?.();h.el=key;key.classList.add('held');
   const r=key.getBoundingClientRect();
   h.off=keyDown(+key.dataset.key,id,clamp(Math.round(42+85*(ev.clientY-r.top)/r.height),1,127))
  };
  when(()=>press(el,e));h.move=ev=>press(document.elementFromPoint(ev.clientX,ev.clientY)?.closest('[data-key]'),ev);
  h.end=()=>{h.el?.classList.remove('held');h.off?.()};return
 }
 if(d.fx!=null){
  fx=+d.fx;el.classList.add('held');
  when(()=>{post('fx',{name:effects[fx],x:.5,y:.8});$('#fxName').textContent=effects[fx]});
  h.end=()=>{el.classList.remove('held');post('fx',{})};return
 }
 h.move=ev=>xy(el,ev,fx);
 if(el.classList.contains('wheel')){
  wheelPointer=id;h.move(e);
  h.end=()=>{wheelPointer=null;joystick(el)};
 }else{
  when(()=>h.move(e));h.end=()=>post('fx',{})
 }
}
document.addEventListener('pointerdown',pointer);
document.addEventListener('pointermove',e=>held.get(e.pointerId)?.move?.(e));
for(const type of ['pointerup','pointercancel'])document.addEventListener(type,e=>{
 const h=held.get(e.pointerId);held.delete(e.pointerId);h?.end?.(type==='pointercancel')
});
document.addEventListener('contextmenu',e=>{if(e.target.closest('button,canvas'))e.preventDefault()});
window.addEventListener('blur',release);
window.addEventListener('pagehide',()=>{release();save()});
window.addEventListener('beforeunload',e=>{if(busy||recording){e.preventDefault();e.returnValue=''}});
function setValue(el,draw){
 const [k,part]=el.dataset.set.split('.'), val=el.type==='checkbox'?el.checked:el.value;
 const num=+val;
 if(el.nextElementSibling?.tagName==='OUTPUT')el.nextElementSibling.textContent=val;
 if(k==='camera'){
  cameraMode=val;cameraEdges();
  try{localStorage.setItem('loom-camera',val)}catch{tell('Camera preference applies until you close the page.')}
  return
 }
 if(k==='zoom'){$('canvas').style.width=num*100+'%';return}
 if(k==='edit'){edit[part]=typeof val==='boolean'?val:num;return}
 if(k==='marker'){edit.cuts[+part]=num;wave.setCuts(edit.cuts);return}
 if(k==='sensitivity'){sensitivity=num;return}
 if(k==='gridBpm'){gridBpm=num;return}
 if(k==='editPage'){editPage=num;return}
 if(k==='quality'){quality=num;hardware();return}
 if(k==='seconds'){seconds=num;return}
 if(['source','device','channelInput'].includes(k)){
  if(recording)return;
  if(k==='source')source=val;
  if(k==='device'){device=val;disableInput();channel=0}
  if(k==='channelInput')channel=num;
  post('source',{source,channel});sources();render();return
 }
 if(k==='pad'){
  const p=pad();p[part]=typeof p[part]==='number'?num:val;
  if(part==='auto'&&val)p.mode='Loop';
  if(part==='mode'&&val!=='Loop')p.auto=false;
  if(['mode','auto'].includes(part))sound()
 }else if(k==='level')s.pads[+part].level=num;
 else if(k==='lock')pad().steps[s.pattern][lockStep][part]=num;
 else{
  if(['sel','key','layout','scale','locked','layer','channel','inputBase','follow','length'].includes(k))release();
  if(k==='follow'){halt();s.follow=!!num}
  else s[k]=typeof s[k]==='number'?num:val;
  if(k==='length')bar=0;
  if(k==='bass')options()
 }
 change(draw)
}
document.addEventListener('input',e=>{if(e.target.matches('input[type=range][data-set]'))setValue(e.target,false)});
document.addEventListener('change',e=>{if(e.target.matches('[data-set]'))setValue(e.target,true)});
document.addEventListener('click',safe(async e=>{
 const el=e.target.closest('[data-do]');if(!el||busy)return;
 const [a,b,c]=el.dataset.do.split(':'),i=+b,t=takes.find(t=>t.id===i);
 if(a==='close'){close();return}
 if(a==='connect'){close();await Promise.all([audio(),connect()]);return}
 await audio();
 switch(a){
  case 'tab':go(i);break;
  case 'more':more();break;
  case 'timing':timing();break;
  case 'play':
   if(ext()){
    if(waiting){waiting=false;clock=0;beatAt=0;running=externalRun=true;transport()}
    else tell('Press PLAY or STOP on the FM-1')
   }else if(running)halt();else{running=true;post('play');transport()}
   break;
  case 'gate':gate=gate?0:running?2:1;post('gate',{value:gate});transport();break;
  case 'panic':release();post('panic');stopPreview();tell('Notes released');break;
  case 'full':
   release();if(widePlay())showStudio=!showStudio;else full=!full;
   main.scrollTop=0;render();break;
  case 'instruments':release();instruments();break;
  case 'options':options();break;
  case 'target':release();s.target=i;s.layout='Auto';slicePage=0;moving=false;close();change();break;
  case 'cond':conductor();break;
  case 'oct':release();if(layout()==='Pads')s.base=clamp(s.base+12*i,0,112);else s.octave=clamp(s.octave+i,0,6);change();break;
  case 'hold':hold=!hold;if(!hold)endChord();el.classList.toggle('on',hold);break;
  case 'slicePage':release();slicePage=i;render();break;
  case 'bank':
   release();s.bank=i;s.sel=Math.max(0,s.pads.slice(i*16,i*16+16).findIndex(p=>p.take));change();break;
  case 'move':moving=!moving;from=null;render();break;
  case 'moveTo':case 'copyTo':
   setSlot(i,structuredClone(s.pads[from]));if(a==='moveTo')setSlot(from,fresh());
   moving=false;from=null;s.sel=i%16;close();change();break;
  case 'track':select(i);hit(i,'test');render();break;
  case 'bar':bar=i;render();break;
  case 'pattern':s.pattern=i;change();break;
  case 'copy':open('Copy pattern '+letters[s.pattern],list(4,j=>j===s.pattern?'':btn('copyPattern:'+j,'To '+letters[j])));break;
  case 'copyPattern':if(confirm('Replace pattern '+letters[i]+' on all banks?')){for(const p of s.pads)p.steps[i]=structuredClone(p.steps[s.pattern]);close();change()}break;
  case 'fill':open('Edit bar '+(bar+1),[1,2,4,8,0].map(n=>btn('stride:'+n,n?'Every '+n:'Clear')).join(' '));break;
  case 'stride':
   if(!take(slot()))return tell('Select a loaded pad');
   remember();for(let j=bar*16;j<bar*16+16;j++){if(i&&j%i===0)pad().steps[s.pattern][j]={};else if(!i)delete pad().steps[s.pattern][j]}
   close();change();break;
  case 'undo':if(undo.length){const [idx,n,x]=undo.pop();s.pads[idx].steps[n]=x;change()}else tell('Nothing to undo');break;
  case 'testStep':post('hit',{i:slot(),lock:pad().steps[s.pattern][lockStep]});break;
  case 'clearLock':pad().steps[s.pattern][lockStep]={};close();change();break;
  case 'mixPad':select(i);sound();break;
  case 'mute':s.pads[i].mute=!s.pads[i].mute;change();break;
  case 'solo':solos=solos.includes(i)?solos.filter(v=>v!==i):[...solos,i];change();break;
  case 'unmute':solos=[];s.pads.forEach(p=>p.mute=false);change();break;
  case 'sources':if(!recording)sources();else tell('Stop recording first');break;
  case 'enable':if(stream){disableInput();channel=0;post('source',{source,channel});sources()}else await enableInput();break;
  case 'record':recording?finish():capture('Take');break;
  case 'resample':
   if(recording)finish();else{source='App mix';post('source',{source,channel});capture('Resample')}break;
  case 'freeze':recording?.bars?finish():capture('Freeze',s.bars);break;
  case 'skip':capture('Skip Back',s.bars);break;
  case 'seconds':close();capture('Skip Back');break;
  case 'samples':samples();break;
  case 'group':group=b;query='';stopPreview();clip=chosen=null;samples();break;
  case 'sample':await audition(b);break;
  case 'use':await use(b);break;
  case 'star':s.favorites=s.favorites.includes(b)?s.favorites.filter(v=>v!==b):[...s.favorites,b];save();showSounds();break;
  case 'sound':sound();break;
  case 'previewPad':hit(slot(),'sound');break;
  case 'resetPad':{const {steps,take,slice}=pad();setSlot(slot(),{...fresh(),steps,take,slice});sound();change();break}
  case 'detectBpm':{const v=estimate(take(slot()));if(v){pad().bpm=v;change();sound()}else tell('No steady pulse');break}
  case 'takes':takeList();break;
  case 'listen':listen(t);break;
  case 'edit':editor(t||take(slot()));break;
  case 'assign':assignMenu();break;
  case 'clearPad':if(confirm('Clear pad and all its steps?')){setSlot(slot(),fresh());close();change()}break;
  case 'take':open(t.name,`<div class="row">${btn('load:'+i,'To '+label(slot()))}${btn('wav:'+i,'Save WAV')}${btn('delete:'+i,'Delete')}</div>`);break;
  case 'wav':download(t.name+'.wav',dsp.wavFile(t.samples.subarray(t.start,t.end),t.sr),'audio/wav');break;
  case 'delete':if(confirm('Delete this take and clear its pads?')){await db.del('takes',i);takes=takes.filter(x=>x!==t);s.pads.forEach((p,k)=>{if(p.take===i)setSlot(k,fresh())});change();takeList()}break;
  case 'sliceMenu':open(t.name,list(t.cuts.length,k=>btn('load:'+i+':'+k,'SL '+(k+1))));break;
  case 'load':if(!take(slot())||confirm('Replace sound on '+label(slot())+'?')){const old=pad().steps;assign(t,slot(),c==null?null:+c);pad().steps=old;close();change()}break;
  case 'stopPreview':stopWave();break;
  case 'import':pick('audio/*,.wav,.aif,.aiff,.m4a,.mp3',true,importAudio);break;
  case 'starter':await starter();takeList();break;
  case 'exportSession':exportSession();break;
  case 'restoreSession':pick('.loomweb',false,restoreSession);break;
  case 'offline':await offline();break;
  default:if(modal==='edit'&&a!=='bankAdd')await editAction(a,b);else if(a==='bankAdd')await editAction(a,b);else await bankAction(a,i)
 }
}));
function cacheMessage(msg){cacheStatus=msg;if($('#cacheStatus'))$('#cacheStatus').textContent=msg}
async function offline(){
 if(window.travelSounds){cacheMessage('Travel edition · All 76 samples embedded. Use Make Available Offline in MIDIWeb Browser.');return}
 if(!navigator.serviceWorker){cacheMessage('This browser does not support offline caching.');return}
 cacheMessage('Preparing offline files…');
 const reg=await navigator.serviceWorker.register('./sw.js');reg.update().catch(()=>{});
 const ready=await navigator.serviceWorker.ready;
 ready.active.postMessage('status')
}
async function init(){
 if(navigator.serviceWorker)navigator.serviceWorker.onmessage=e=>cacheMessage(e.data);
 offline().catch(()=>cacheMessage('Offline cache unavailable. Try again online.'));
 takes=(await db.all('takes')).reverse();
 const pref=localStorage.getItem('loom-camera');
 if(cameraModes.some(([key])=>key===pref))cameraMode=pref;
 cameraEdges();
 const stored=localStorage.getItem('loom-v1');
 if(stored)s={...s,...JSON.parse(stored)};
 s.target=0;s.layer=false;s.layout='Auto';
 if(!stored&&!takes.length)await starter();
 for(let i=0;i<64;i++)if(!take(i))s.pads[i]=fresh();
 if(!stored&&takes.length&&!s.pads.some(p=>p.take))takes.slice(0,16).forEach((t,i)=>assign(t,i));
 render();
 if(window.travelSounds){catalog=window.travelCatalog;return}
 const r=await fetch('./samples/index.json');if(!r.ok)throw Error('Sample catalog unavailable');
 catalog=await r.json()
}
init().catch(e=>{render();tell(e.message)});
