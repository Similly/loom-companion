// SPDX-License-Identifier: MPL-2.0
import * as library from './lib/library.js';
import {crates} from './lib/crates.js';
import * as wire from './lib/device.js';
import {projectEditor} from './lib/editor.js';
import * as model from './lib/model.js';
import {PB,projectSlots,projectImage} from './lib/backup.js';
import {Engine} from './engine.js';
import * as db from './lib/idb.js';
import * as dsp from './lib/dsp.js';
import {WaveView} from './lib/waveform.js';
import {Bank,L} from './lib/fm1.js';

const firmwareLink=()=>`<a href="${window.travelSounds?'https://similly.github.io/loom-companion/install/':'../install/'}" target="_blank" rel="noopener">Latest Companion firmware ↗</a>`;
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
const tabs=['Play','Sample','Arrange','Perform','Mix'];
const colors=['#ff8045','#59c9ab','#90bafa','#d79ae9'];
const icons=['M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z','M3 10v4m4-8v12m5-16v20m5-15v10m4-7v4','M3 5h4m4 0h3m4 0h3M3 12h2m4 0h5m5 0h2M3 19h5m5 0h2m4 0h2','M12 3a9 9 0 1 0 .1 0M12 12l5-5','M5 3v7m0 4v7m7-18v12m0 4v2m7-18v3m0 4v11M3 12h4m3 5h4m3-9h4'];
const fresh=()=>({take:null,slice:null,steps:model.sequence(),cycles:Array(16).fill(0),mode:'One Shot',pitch:0,fine:0,pan:0,level:.85,attack:0,decay:0,release:.015,reverse:false,filter:'Off',cutoff:.8,resonance:0,drive:0,crush:0,saturation:0,choke:0,sync:false,bpm:120,follow:false,auto:false,mute:false});
const defaults=()=>({pads:Array.from({length:64},fresh),bank:0,sel:0,pattern:0,length:16,tempo:120,master:.85,follow:true,channel:0,inputBase:36,target:0,layout:'Auto',base:36,velocity:110,layer:false,octave:3,scale:0,key:0,locked:false,repeat:0,bass:0,bassOct:2,strum:0,inversion:0,spread:false,smooth:true,favorites:[],theme:'Dark',bars:1});
let s=model.extend(defaults()),takes=[],tab=0,bar=0,solos=[],pos=-1,gate=1,running=false,undo=[],moving=false,from=null,modal='',full=false;
let ctx,node,startup,preview,stream,mic,source='App mix',channel=0,device='',recording=null,busy=false,catalog=[];
let access,hw=new Bank(),tracks=[],active=1,cond=null,bpm=0,waiting=false,clock=0,lastClock=0,lastPulse=0,beatAt=0,externalRun=false;
let hideTimer,held=new Map(),notes=new Map(),inputs=new Map(),condKeys=[],hold=false,chord=null,keys=new Map(),slicePage=0;
const slot=()=>s.bank*16+s.sel, pad=()=>s.pads[slot()],take=i=>takes.find(t=>t.id===s.pads[i]?.take);
const free=()=>Array.from({length:64},(_,i)=>(i+16*s.bank)%64).find(i=>!s.pads[i].soundLock&&model.emptyPad(s.pads[i]));
function tell(text){
 (sheet.open?sheet:document.body).append(notice);notice.textContent=text;
 clearTimeout(hideTimer);hideTimer=setTimeout(()=>notice.textContent='',3600)
}
const safe=fn=>async(...args)=>{try{return await fn(...args)}catch(e){console.error(e);tell(e.message||String(e))}};
function open(title,html,id=''){
 if(fmPreviewId!==null)stopPreview();
 modal=id;sheet.querySelector('[data-do="close"]').textContent=id==='edit'?'Close':'Done';$('#title').textContent=title;body.innerHTML=html;body.scrollTop=0;
 if(!sheet.open)sheet.showModal()
}
let deviceEditor;
const usbEdit=new wire.Link(bytes=>hw.link.output.send(bytes));
async function showEditor(initial){
 if(recording)throw Error('Stop recording first.');
 if(!hw.link){await connect();if(!hw.link)return}
 stopProgression();release();stopMacros();clearInterval(readTimer);
 open('FM-1 · Project editor','','deviceEdit');
 deviceEditor=projectEditor({root:body,link:usbEdit,s,kit,esc,nums,list,choose,change,initial,firmwareLink,selected:()=>cond?.selected?8:active-1,
  async transfer(fn){
   if(!hw.link||recording)throw Error('Connect and stop recording first.');
   busy=true;
   try{await fn()}finally{busy=false}
  }});
 await deviceEditor.start()
}
function close(){
 if(sheet.open&&modal==='edit'){
  const original=takes.find(t=>t.id===edit.id);
  if(original&&['start','end','root','loop','bars','name','cuts'].some(k=>String(edit[k])!==String(original[k]))&&!confirm('Discard unsaved sample edits?'))return
 }
 if(busy||deviceEditor&&!deviceEditor.discard())return;
 soundsUI.exit();deviceEditor?.dispose();deviceEditor=null;
 if(modal==='progression'&&!progressOn)quietProgression();if(tab===3&&modal==='macros'){perfBank='Macros';perfPage=Math.floor(macroIndex/8);render()}sheet.close();modal='';stopPreview();document.body.append(notice)}
sheet.oncancel=e=>{e.preventDefault();close()};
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
 post('state',{s:{pads,pattern:s.pattern,length:s.length,lengths:s.lengths,swing:s.swing,master:s.master,tempo:s.tempo,solos,shift}})
}
function change(draw=true){sync();save(draw);if(draw)render()}
function setSlot(i,p){post('kill',{i});s.pads[i]=p;solos=solos.filter(v=>v!==i)}
function assign(t,i,k=null,auto=false){
 if(i==null)throw Error('All pads are full. Clear a pad first.');
 const p=fresh();p.take=t.id;p.slice=k;
 if(k==null&&t.loop){p.mode='Loop';p.sync=!!t.bars;p.auto=auto;if(t.bars)p.bpm=240*t.bars*t.sr/(t.end-t.start)}
 setSlot(i,p);s.bank=i>>4;s.sel=i%16;
}
async function create(samples,sr,name,extra={}){
 if(!samples.length||samples.length>sr*120)throw Error('Use audio up to 120 seconds.');
 const t={samples,sr,name,start:0,end:samples.length,root:L.noteFromName(name),cuts:[0],loop:false,bars:0,...extra};
 t.id=await db.put('takes',t);takes.unshift(t);save();return t
}
async function starter(){
 try{await soundsUI.starter()}catch{tell('Starter drums unavailable. Open Samples to retry.')}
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
  node.connect(ctx.destination);sync();post('source',{source,channel});watchClip()
 })();
 await startup
}
let fmPreviewId=null;
function stopPreview(){
 const fmPlay=$('[data-do="fmPreview:'+fmPreviewId+'"]');
 if(fmPlay)fmPlay.textContent='▶ Preview';
 fmPreviewId=null;
 const play=$('[data-do="hearClip"]');if(play)play.textContent='▶';
 pendingPreview=null;if(preview){preview.onended=null;preview.stop();preview=null}}
function listen(t,k=null,loop=false,speed=1,level=1){
 stopPreview();const [a,b]=bounds(t,k),buf=ctx.createBuffer(1,b-a,t.sr);
 buf.copyToChannel(t.samples.subarray(a,b),0);
 const src=ctx.createBufferSource();src.buffer=buf;src.playbackRate.value=speed;src.level=ctx.createGain();src.level.gain.value=level;src.connect(src.level).connect(ctx.destination);src.loop=loop;src.started=ctx.currentTime;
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
 if(m.playhead){
  const {i,at}=m.playhead;
  if(tab===1&&i===slot()&&clipWave?.canvas.isConnected)clipWave.setHead(at);
  return
 }
 if(m.planEnded){
  stopPlan();
  if(!m.external)halt();
  else{gate=0;tell('Song finished · FM-1 clock running')}
  render();return
 }
 if(m.launch){land(m.launch,m.tick);return}
 if(m.loops){activeLoops=new Set(m.loops);return}
 if(m.error){recording=null;tell(m.error);render();return}
 if(m.x){
  // Keep the capture locked through the IndexedDB commit, including Skip Back.
  recording={slot:m.slot,name:m.name,bars:m.bars,saving:true};
  try{
   if(!m.x.some(v=>Math.abs(v)>.00001)){tell('No signal. Check your source.');render();return}
   const t=await create(m.x,ctx.sampleRate,m.name+' '+label(m.slot),{bars:m.bars,loop:!!m.bars});
   if(model.emptyPad(s.pads[m.slot])){assign(t,m.slot,null,!!m.bars);tell(label(m.slot)+(m.bars?' · Loop starts next bar':' · Saved'))}
   else tell('Pad already used · Saved to Takes');
   change();return
  }finally{recording=null;recordStatus()}
 }
 if(m.peak!=null){
  for(const el of $$('meter'))el.value=m.peak;
  if($('#recTime')&&m.time!=null)$('#recTime').textContent=m.time.toFixed(1)+' s';
  return
 }
 if(m.pos!=null){
  pos=m.pos;localStep=m.local??0;tick=m.tick??-1;lastStep=performance.now();if(pos<0||tick%16===0)statusLine();if(pos>=0)performStep(m);
  if(m.gate!=null&&m.gate!==gate){gate=m.gate;transport()}
  if(m.left&&$('#recTime'))$('#recTime').textContent=m.left+' bars left';
  for(const el of $$('.now,.lit'))el.classList.remove('now','lit');
  beatProgress();
  if(pos<0)return;
  if(tab!==2)for(const el of $$(`[data-step="${pos}"]`))el.classList.add('now');
  $('.dots')?.children[pos%16]?.classList.add('lit');
  if(gate===1)s.pads.forEach((p,i)=>{if(p.steps[s.pattern][m.local%(p.cycles[s.pattern]||s.length)]&&!p.mute)flash(i)});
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
function capture(kind,bars=0,target=destination()){
 if(recording){tell('Finish your recording first');return}
 if(source!=='App mix'&&!stream){sources();return}
 if(target==null){tell('No free pad');return}
 if(bars&&!running){tell('Start playback and wait for the downbeat.');return}
 const m={slot:target,bars,left:bars,name:kind};
 if(kind==='Skip Back'){recording={...m,saving:true};recordStatus();post('skip',{...m,seconds:bars?0:seconds});return}
 recording=m;post('record',m);recordStatus()
}
function finish(){
 if(!recording||recording.saving)return;
 if(recording.bars){recording=null;post('cancel')}
 else{recording.saving=true;post('finish')}
 recordStatus()
}
function recordStatus(){
 for(const el of $$('[data-do="record"],[data-do="resample"]')){
  el.classList.toggle('on',!!recording);el.textContent=recording?(recording.saving?'Saving…':recording.bars?'Cancel':'■ Stop'):el.dataset.do==='record'?'● REC':'Resample'
 }
 if($('#recTime'))$('#recTime').textContent=recording?(recording.bars?'Bars':recording.name):'';
 if($('#recTarget')){
  $('#recTarget').textContent='→ '+(recording?label(recording.slot):targetName());
  for(const el of $$('.capture button:not([data-do="record"]),.capture select'))el.disabled=!!recording
 }
}
function ext(){return !!hw.link&&s.follow}
function halt(pause=false){
 stopProgression();stopMacros();pendingDrop=null;anticipated=-1;post('cancelCue',{all:true});queued=queuedScene=null;
 if(live){live=false;save();for(const el of $$('[data-do="live"]')){el.textContent='● Pad REC';el.classList.remove('on')}}
 if(pendingPreview)stopPreview();
 if(recording?.bars&&!recording.saving){recording=null;recordStatus()}
 post('stop',{pause});running=false;externalRun=false;waiting=false;lastPulse=0;if(!pause)clock=0;beatAt=0;transport();updatePerformance()
}
const midiIcon = `<svg class="controlIcon" viewBox="0 0 24 24" aria-hidden="true">
 <circle cx="12" cy="12" r="10"/>
 <path d="M12 19v3M6 12h.2M8 8h.2M12 6h.2M16 8h.2M18 12h.2" stroke-width="2.6"/>
</svg>`;
const optionsIcon = `<svg class="controlIcon" viewBox="0 0 24 24" aria-hidden="true">
 <path d="M2 7h3m6 0h11M2 17h11m6 0h3"/>
 <circle cx="8" cy="7" r="3"/><circle cx="16" cy="17" r="3"/>
</svg>`;
const expandIcon = `<svg class="controlIcon" viewBox="0 0 24 24" aria-hidden="true">
 <path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>
</svg>`;
const pinIcon = `<svg class="controlIcon" viewBox="0 0 24 24" aria-hidden="true">
 <path d="M7 3h10l-2 8 4 4H5l4-4zM12 15v6"/>
</svg>`;
const moveIcon = `<svg class="controlIcon" viewBox="0 0 24 24" aria-hidden="true">
 <path d="M3 7h18l-4-4M21 17H3l4 4"/>
</svg>`;
const copyIcon = `<svg class="controlIcon" viewBox="0 0 24 24" aria-hidden="true">
 <rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1h1"/>
</svg>`;
function transport(){
 const fm=ext();
 $('#transport').innerHTML=`${btn('play',fm?(waiting?'One':'FM-1'):running?'■':'▶',fm?'round mint externalClock':'round primary',
  fm?(waiting?'aria-label="Tap One on the downbeat"':'aria-label="FM-1 controls playback"'):(running?'aria-label="Stop"':'aria-label="Play"'))}
 ${btn('timing',`<span id="tempo">${fm?bpm||'––':s.tempo}</span> <small style="display:inline">BPM</small><small>${fm?waiting?'Tap One':running?'FM-1 · synced':'PLAY on FM-1':running?'Internal · running':'Internal'}</small>`,'tempo grow')}
 ${btn('gate',['Loop off','Loop on','Next bar'][gate],gate===1?'mint':'')}
 ${btn('timing',midiIcon+'MIDI','midi-settings','aria-label="MIDI and timing" aria-haspopup="dialog"')}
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
function send(bytes){if(hw.link&&(!busy||modal==='deviceEdit'))try{hw.link.output.send(bytes)}catch{tell('MIDI connection lost')}}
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
function release(keepProgression=false){
 lastVoicing=[];voiceAnchor=undefined;
 stopMacros();if(keepProgression!==true)stopProgression();
 endChord();for(const h of held.values())h.end?.(true);held.clear();
 keys.clear();if(keepProgression!==true){for(const id of notes.keys())send([127+Math.floor(id/128),id%128,0]);notes.clear()}
 for(const id of inputs.values())up(id);inputs.clear();if(condKeys.length&&!(keepProgression===true&&progressOn))sendCond([]);
 for(const el of $$('.held'))el.classList.remove('held');
 post('fx',fxLatch||{})
}
function disconnect(){
 usbEdit.cancel();clearInterval(readTimer);post('cancelCue');anticipated=-1;
 resetSet();hardwareXY=false;armed=false;mixValues={};linkedScene=-1;
 release();s.target=0;s.layer=false;s.layout="Auto";if(ext())halt();hw.link?.close();hw.link=null;hw.readOk=false;
 if(access)access.onstatechange=null;
 if(!busy&&modal==='hardware')close();
 tracks=[];cond=null;active=1;bpm=0;lastClock=0;sync();render()
}
async function connect(){
 if(connecting)return;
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
 if(d[4]===13)return usbEdit.receive(d);
 if(d[4]===10&&d.length===7&&d[5]<=32){
  if(!s.followScene||!ext()||!running||planMode==='Song')return;
  if(d[5]){
   anticipated=d[5]-1;queueCue({...sceneCue(anticipated),anticipated:true})
  }else if(anticipated>=0){
   if(linkedScene!==anticipated){post('cancelCue');queued=queuedScene=null;pendingDrop=null;updatePerformance()}
   anticipated=-1
  }
  return
 }
 if(d[4]===9&&d.length>=9&&d.length%2===1&&d[5]>=1&&d[5]<=11){
  for(let i=6;i<d.length-1;i+=2)feedbackCC(d[5],d[i],d[i+1]);
  return
 }
 if(d[4]===4&&d.length===39&&d[5]>=1&&d[5]<=8){
  const next=nums(1,8).map(([id])=>{const [ch,e,root,count]=d.slice(id*4+2,id*4+6);return {id,ch,engine:e&63,mono:!!(e&64),root,count}});
  if(next.some(t=>t.ch<1||t.ch>16||t.engine>14||t.engine===8&&(t.count!==11||t.root>117)))return;
  if(active===d[5]&&JSON.stringify(next)===JSON.stringify(tracks))return;
  release();active=d[5];tracks=next;slicePage=0;readMix();
 }else if(d[4]===6&&d.length===25&&d[5]<2&&d[6]<12&&d[7]<10&&d[8]<=8&&d[9]<=8&&d[10]&&d[11]<3&&d.slice(12,20).every(x=>x<=4)){
  const route=d.slice(5,10).concat(d.slice(12,20)).join();
  const same=cond?.route===route;
  if(!same)release();
  cond={route,selected:d[5],key:d[6],scale:d[7],leader:d[8],hear:d[9],scene:d[10],record:d[11],modes:d.slice(12,20),notes:d.slice(20,24).filter(Boolean)};
  receiveScene(d[10]-1);
  post('harmony',{shift:s.pads.map((p,i)=>cond.notes.length&&take(i)?(cond.notes[0]-take(i).root+126)%12-6:0)});if(modal==='cond')conductor();
  if(same){if($('#harmony'))$('#harmony').textContent=condText();return}
 }else return;
 statusLine();if(tab===0||tab===4)render()
}
function receive(d,time){
 const [status,n,v]=d;
 if(status===240){feedback(d);return}
 if(status>=248||status===242){
  if(!ext()||(busy&&modal!=='deviceEdit'))return;
  if(status===250||status===251){
   if(status===250){quietProgression();progStart=0;clock=0;anticipated=-1;queued=null;post('stop')}
   running=externalRun=true;waiting=false;beatAt=0;lastPulse=performance.now();transport()
  }else if(status===252){
   halt(true)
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
 if(kind===176){
  const mapped=tracks.filter(t=>t.ch===ch);
  if(mapped.length>1)return;
  const id=mapped[0]?.id??(!tracks.length||ch>=9?ch:null);
  if(id&&id<=11)feedbackCC(id,n,v);
  return
 }
 if(kind===192&&ch===11&&n<32){receiveScene(n);return}
 if(busy||kind!==128&&kind!==144)return;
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
  const id='m'+key;inputs.set(key,id);hit(s.bank*16+index,id,v/127);recordHit(s.bank*16+index,v)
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
let lastVoicing=[],voiceAnchor,color='Basic',modifier='Basic',wheelPointer=null;
const wheel=['Basic','7','9','Major','Minor','sus2','sus4','dim','aug'];
const smoothEnabled=()=>s.smooth&&!direct()&&!s.inversion&&!s.spread;
function voice(k,mode,live=false){
 const r=degree(k),third=degree(k+2)-r,fifth=degree(k+4)-r;
 const add={'Major':[4,7],'Minor':[3,7],sus2:[2,7],sus4:[5,7],dim:[3,6],aug:[4,8],'7':[third,fifth,degree(k+6)-r],'9':[third,fifth,degree(k+6)-r,degree(k+8)-r]};
 const a=[0,...(add[mode]||[third,fifth])];
 const suffix=({'4,7':'','3,7':'m','3,6':'dim','4,8':'aug','2,7':'sus2','5,7':'sus4'})[a.slice(1,3).join()]||'';
 const label=names[r%12]+suffix+(mode==='7'||mode==='9'?(a[3]===11?'maj':'')+mode:'');
 let ns=a.map(n=>n+r);if(direct()&&modal!=='progression'&&ns.length>4)ns.splice(2,1);
 if(!direct()){
  for(let i=0;i<s.inversion;i++)ns.push(ns.shift()+12);
  if(s.spread)ns[1]+=12;
  if(live&&smoothEnabled())ns=model.smoothNotes(ns,lastVoicing,voiceAnchor)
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
 endChord();color=mode;const {r,ns,label}=voice(k,mode,true);
 lastVoicing=smoothEnabled()?ns:[];
 voiceAnchor=lastVoicing.length?(voiceAnchor??ns[0]):undefined;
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
 if(layered()){hit(slot(),id,v/175,n);recordHit(slot(),v,n)}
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

const bankNames=['Drums','Groove','Melodic','Inspiration'];
// Reserve negative numeric IDs for immutable catalog audio. Recordings use auto-increment.
const jamId=t=>-1-parseInt(t.sha256.slice(0,12),16);
async function jamPool(){
 if(!catalog.length)catalog=await loadCatalog();
 if(navigator.onLine&&!window.travelSounds)return catalog;
 await soundsUI.refreshCache(false);
 const saved=new Set(await db.takeKeys());
 return catalog.filter(t=>soundsUI.local(t)||saved.has(jamId(t)))
}
async function prepareJam(state){
 const pool=await jamPool().catch(()=>[]);
 if(!pool.length)return;
 state.jamStyle=['House','Hip-Hop','R&B','Jazz','Ambient','Funk','Organic House'][Math.floor(Math.random()*7)];
 const plan=library.jamPlan(pool,state.jamStyle,new Set(),state.pads.keys());
 for(const [i,t] of plan)state.pads[i].pendingSound=t.id
}
async function jamTake(t){
 const id=jamId(t),cached=await db.get('takes',id);
 if(cached){
  if(cached.sourceId!==t.id)throw Error('Sample ID conflict');
  return cached
 }
 const clip=await soundsUI.audio(t);
 const item={...clip,id,name:t.title,folder:t.pack,tags:t.genres.join(', '),sourceId:t.id,jam:true,
  root:t.root||60,pitched:!!t.root,analyzed:!!t.root,loop:!!t.bars,bars:t.bars,bpm:t.bpm,
  cuts:t.bars?dsp.evenSlices(0,clip.end,t.bars===1?16:t.bars*4):[0]};
 await db.put('takes',item);
 return item
}
async function loadJam(plan){
 const ready=new Map(),queue=[...plan];
 async function worker(){
  while(queue.length){
   const [i,t]=queue.shift();
   try{ready.set(i,await jamTake(t))}catch{/* Keep the original pad on failure. */}
  }
 }
 await Promise.all(Array.from({length:4},worker));
 return ready
}
function putJam(p,t,items){
 if(!items.some(x=>x.id===t.id))items.push(t);
 delete p.pendingSound;
 Object.assign(p,{jamSlot:true,take:t.id,slice:null,mode:t.loop?'Loop':'One Shot',sync:t.loop,auto:false,bpm:t.bpm||120})
}
// Loading is part of creation, even when the player starts editing during download.
let filling;
function startJam(){filling=safe(fillJam)()}
async function fillJam(){
 const state=s;
 for(let bank=0;bank<4;bank++){
  const plan=new Map();
  for(let i=bank*16;i<(bank+1)*16;i++){
   const id=state.pads[i].pendingSound;
   if(id){
    const t=catalog.find(x=>x.id===id);
    if(t)plan.set(i,t)
   }
  }
  if(!plan.size)continue;
  const ready=await loadJam(plan);
  if(s!==state)return;
  for(const [i,t] of ready){
   const pending=p=>p.pendingSound===t.sourceId&&!p.take;
   if(pending(s.pads[i]))putJam(s.pads[i],t,takes);
   for(const frame of [baseline,...undo,...redo]){
    const p=frame.state.pads[i];
    if(pending(p))putJam(p,metadata([t])[0],frame.clips)
   }
  }
  sync();save(false,true);
  if(s.bank===bank&&!held.size)render();
  if(ready.size<plan.size)tell('Some sounds unavailable. Reopen online to retry.')
 }
}
const diceIcon='<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><g fill="currentColor"><circle cx="7" cy="7" r="1.7"/><circle cx="17" cy="7" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="7" cy="17" r="1.7"/><circle cx="17" cy="17" r="1.7"/></g></svg>';
const lockIcon='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 14v4"/></svg>';
let jam=null;
function leaveJam(){
 if(!jam)return;
 jam=null;stopPreview()
}
function jamView(){
 const lock=jam.lock;
 return `<section class="padDeck jamDeck">
 <div class="row bank">${list(4,k=>btn('bank:'+k,letters[k],k===s.bank?'mint':''))}<strong>${diceIcon}Random</strong>${btn('jam','Done','mint')}</div>
 <div class="row jamModes">${btn('randomPad',diceIcon+'Random Pad',lock?'':'primary','aria-pressed="'+!lock+'"')}${btn('soundLock',lockIcon+'Lock',lock?'mint':'','aria-pressed="'+lock+'"')}</div>
 ${pads(false)}
 <small>${lock?'Tap pads to lock or unlock': 'Tap to swap and listen · Hold to lock or unlock'}</small>
 <div class="row jamActions">${btn('randomBank',diceIcon+'Randomize Bank','grow primary')}${btn('jamUndo','↶ Undo','','aria-label="Undo last sound change"'+(jam.history.length?'':' disabled'))}</div>
 </section>`
}
function toggleSoundLock(i){
 const p=s.pads[i];
 p.soundLock=!p.soundLock;change()
}
function jamGesture(h,e,i,ready){
 const session=jam;
 let done=false;
 const timer=setTimeout(()=>{
  if(session!==jam)return;
  done=true;toggleSoundLock(i)
 },450);
 h.move=ev=>{
  if(Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)>14){done=true;clearTimeout(timer)}
 };
 h.end=cancel=>{
  clearTimeout(timer);
  if(done||cancel||jam!==session)return;
  if(jam.lock)toggleSoundLock(i);
  else safe(async()=>{await ready;if(jam===session)await rollSounds(i)})()
 }
}
// Store only sound assignments so a live undo leaves transport, steps and locks alone.
const soundFields=['jamSlot','take','slice','mode','sync','auto','bpm','pendingSound'];
function rememberSound(i){
 const p=s.pads[i];
 return {i,t:take(i),values:Object.fromEntries(soundFields.map(k=>[k,p[k]]))}
}
function commitSounds(){
 takes=takes.filter(t=>!t.jam||s.preview===t.id||s.pads.some(p=>p.take===t.id));
 change()
}
function undoSounds(){
 if(!jam||jam.busy)return;
 const batch=jam.history.pop();
 if(!batch)return;
 stopPreview();
 for(const {i,t,values} of batch){
  post('kill',{i});
  if(t&&!takes.some(x=>x.id===t.id))takes.push(t);
  Object.assign(s.pads[i],values)
 }
 commitSounds();startJam()
}
async function rollSounds(selected=null){
 const session=jam,single=selected!=null;
 if(!jam)return;
 if(session.busy||recording)return tell('Finish the current operation first.');
 const state=s,bank=s.bank;
 const targets=state.pads.map((p,i)=>({p,i})).filter(({p,i})=>(single?i===selected:i>>4===bank)&&!p.soundLock);
 if(!targets.length)return tell(single?'Locked · Hold to unlock':'Unlock a pad first.');
 session.busy=true;stopPreview();
 const indicator=single?$('.pad[data-pad="'+selected+'"]'):$('[data-do=randomBank]');
 indicator?.classList.add('rolling');
 try{
  const pool=await jamPool();
  if(session!==jam||state!==s)return;
  const used=new Set(s.pads.map((p,i)=>p.pendingSound||take(i)?.sourceId));
  const plan=library.jamPlan(pool,s.jamStyle,used,targets.map(x=>x.i));
  const ready=await loadJam(plan);
  if(session!==jam||state!==s||recording)return;
  const batch=[];
  for(const {p,i} of targets){
   const t=ready.get(i);
   if(!t||s.pads[i]!==p||p.soundLock)continue;
   batch.push(rememberSound(i));post('kill',{i});putJam(p,t,takes)
  }
  if(!batch.length)return tell('No alternative sounds available.');
  session.history.push(batch);
  if(session.history.length>48)session.history.shift();
  commitSounds();
  if(single){
   listen(take(selected),null,false,1,s.master*s.pads[selected].level);
   flash(selected)
  }else tell(batch.length+' / '+targets.length+' sounds replaced · '+bankNames[bank])
 }finally{session.busy=false;indicator?.classList.remove('rolling')}
}
function banks(library=true){return `<div class="row bank">${library?btn('samples','Samples','orange'):''}${list(4,k=>btn('bank:'+k,letters[k],k===s.bank?'mint':''))}${tab===4?'':btn('jam',diceIcon,'diceButton orange','aria-label="Random sounds and pad lock"')}${tab===4?'':btn('move',moving?'Done':moveIcon+'Move',moving?'on':'','aria-label="'+(moving?'Finish arranging pads':'Move or copy pads')+'"')}</div>`}
function padName(i){
 const p=s.pads[i],t=take(i);return t?esc(t.name)+(p.slice!=null?' · '+(p.slice+1):''):p.pendingSound?'Loading…':'Empty'
}
function pads(remote){
 const t=remote?track():null,count=t?.engine===8?11:t?.engine===7?Math.max(0,Math.min(16,t.count-slicePage*16)):16;
 return `<div class="grid pads">${list(count,j=>{
  const k=count===16?(3-(j>>2))*4+j%4:j,i=s.bank*16+k,p=s.pads[i];
  const title=!remote?(tab===1&&p.slice!=null?'Slice '+(p.slice+1):padName(i)):t?.engine===8?kit[k]:t?.engine===7?'Slice '+(slicePage*16+k+1):L.noteName(padNote(k));
  return `<button data-pad="${i}" style="--t:${colors[k%4]}" class="pad ${!remote&&p.soundLock?'soundLocked':''} ${remote||p.take?'loaded':''} ${slot()===i||from===i?'selected':''}"><small>${remote?'N '+padNote(k):label(i)}</small>${!remote&&p.soundLock?'<span class="lockBadge" aria-label="Locked">'+lockIcon+'</span>':''}<b>${remote||p.take||p.pendingSound?title:'＋'}</b><small>${remote?s.layer?padName(i):'FM-1':p.take?p.mute?'Muted':p.mode:''}</small></button>`
 })}</div>`
}
const destination=()=>model.emptyPad(pad())&&!pad().soundLock?slot():free()??(model.replaceable(pad())?slot():null);
const targetName=()=>destination()==null?'Full':label(destination());
function sampleFocus(){
 const t=take(slot());
 if(moving)return '<div class="emptyWave">'+(from==null?'Tap a source pad':label(from)+' → Choose a destination')+'</div>';
 if(!t)return '<div class="emptyWave"><b>'+label(slot())+' · Empty</b>Hold an empty pad to record or tap to choose a sound</div>';
 const [a,b]=bounds(t,pad().slice);
 return `<div class="row">${btn('assign',label(slot())+' · '+padName(slot())+' ⌄','grow ell clipName')}
 <small>${((b-a)/t.sr).toFixed(2)} s${t.bpm?' · '+Math.round(t.bpm)+' BPM':''}</small>
 ${btn('expandWave',expandIcon+'Expand','','aria-label="Expand waveform"')}</div>
 <canvas aria-label="Drag to trim or double tap to expand"></canvas>
 <div class="row clipTools">${btn('hearClip','▶','mint','aria-label="Preview sample"')}${btn('trimClip','Trim')}${btn('edit','Chop')}${btn('smart:'+t.id,'Fit')}${btn('sound','FX')}${btn('clipMore','More','','aria-label="Sample options"')}</div>`
}
let clipWave;
function watchClip(){
 post('watchPad',{i:tab===1&&!moving&&take(slot())?slot():null})
}
function mountClip(){
 clipWave?.dispose();clipWave=null;watchClip();
 const canvas=$('#clip canvas'),t=take(slot());
 if(!canvas||!t)return;
 const [start,end]=bounds(t,pad().slice);
 let draft,last=0,origin;
 const view=new WaveView(canvas,(a,b)=>{draft={start:a,end:b}});
 clipWave=view;
 view.set(t.samples,start,end);
 canvas.onpointerdown=e=>{origin=e.clientX;draft=null};
 canvas.onpointercancel=()=>view.set(t.samples,start,end);
 canvas.onpointerup=e=>{
  view.set(t.samples,start,end);
  if(draft&&Math.abs(e.clientX-origin)>4){
   editor(t,false,pad().slice==null?draft:null);last=0
  }
 };
 canvas.onclick=()=>{
  if(last&&performance.now()-last<330){editor(t,false,null,true);last=0}
  else last=performance.now()
 }
}
function sampler(){
 return `<section class="sampleDeck">
 <div class="row sampleTop">${btn('samples','Library','grow orange')}${btn('mine','Mine','grow')}${btn('import','Import','grow')}</div>
 <section class="panel" id="clip">${sampleFocus()}</section>
 ${banks(false)}${pads(false)}
 <section class="panel capture">
 <div class="row">${btn('sources',source+' ⌄','ell','aria-label="Source · '+source+'"')}<meter class="grow" max="1"></meter><small id="recTime"></small><b id="recTarget">→ ${targetName()}</b></div>
 <div class="row">${choose('bars',[1,2,4,8].map(n=>[n,n===1?'1 bar':n+' bars']),s.bars,'Capture length')}
 ${btn('skip','↶ Save last','orange','aria-label="Save previous bars"')}${btn('record','● REC','primary')}${btn('freeze','Rec next →','orange','aria-label="Record next bars"')}</div>
 </section></section>`
}
function clipOptions(){
 const t=take(slot());
 open(label(slot())+' · Options','<div class="grid" style="--cols:2">'+btn('sound','Sound settings')+btn('labTake:'+t.id,'Vocal Lab')+btn('wav:'+t.id,'Save WAV')+btn('assign','Replace sound')+btn('takes','Manage takes')+btn('clearPad','Clear pad','orange')+'</div>','clipOptions')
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
 if(tab===0||tab===2){matrixFull=false;release();main.scrollTop=0;render()}
});
function play(){
 const t=track(),layoutName=layout(),title=!s.target?'Samples':direct()?'FM-1 · COND':t?'T'+t.id+' · '+engines[t.engine]:'FM-1 · '+(s.target===16?'Active':'T'+s.target);
 let html=`<div class="row playBar">${btn('instruments',title+' ⌄','orange grow')}${choose('layout',[['Auto','Auto'],'Pads','Chords','Keys'],s.layout)}
 ${btn('options',optionsIcon+'Options','orange','aria-label="Play options" aria-haspopup="dialog"')}${btn('full',focused()?'Exit':expandIcon+'Full','',focused()?'aria-label="Show studio"':'aria-label="Full screen"')}</div>`;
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
 ${btn('oct:-1','−')}<small>Oct ${s.octave}</small>${btn('oct:1','+')}${btn('panic','Stop notes','orange')}</div>`;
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
 if(layered()&&(layoutName==='Pads'||!landscape.matches))html+=`<div class="row">${btn('assign',label(slot())+' · '+padName(slot())+' ⌄','grow ell','id="choice"')}${btn('edit','Chop','orange')}${s.target?btn('samples','Samples','orange'):''}${btn('openSteps','Steps','orange')}</div>`;
 if(!focused()&&!widePlay())html+='<div class="row">'+btn('progression','Progression','grow')+(layered()?btn('live',live?'● Armed':'● Pad REC',live?'on':'orange'):btn(cond?'cond':'instruments','Routing','orange'))+'</div>';
 return !s.target&&layoutName==='Pads'?`<section class="padDeck">${html}</section>`:html
}
let matrixFull=false, followBar=false;
function seq(){
 const start=bar*16, chosen=take(slot());
 const lines=s.pads.slice(s.bank*16,s.bank*16+16).map((p,j)=>{
  if(!p.take)return '';
  const i=s.bank*16+j;
  const name=p.slice==null?padName(i):'Slice '+(p.slice+1);
  const title='<span>'+label(i)+'</span> '+name;
  return `<div class="line beatRow ${slot()===i?'selected':''}" style="--tone:${colors[j%4]}">
    ${btn('track:'+i,title,'ell','data-track="'+i+'"')}
    ${list(16,k=>stepCell(i,k+start,false))}
    ${btn('mute:'+i,'M',p.mute?'on':'','aria-label="Mute '+label(i)+'"')}
    ${btn('solo:'+i,'S',solos.includes(i)?'mint':'','aria-label="Solo '+label(i)+'"')}
   </div>`
 }).join('');
 const pages=nums(0,s.length/16-1,n=>'Bar '+(n+1)+' / '+s.length/16);
 return `<section class="beatDesk">
 ${arrangeNav()}
 <div class="row beatBar">
  ${choose('patternPick',patterns(),queued??s.pattern,'Pattern')}
  ${choose('page',pages,bar,'Bar')}
  ${choose('beatBank',Array.from(letters,(v,j)=>[j,'Bank '+v]),s.bank,'Bank')}
  ${btn('moreSteps','Options','','aria-label="Pattern options"')}
  ${btn('matrixFull',matrixFull?'Exit':'Full','matrixToggle','aria-label="Toggle full screen"')}
 </div>
 <div class="beatRows">${lines||btn('samples','+ Add samples','primary')}</div>
 <div class="row beatTools" style="--tone:${colors[s.sel%4]}">
  ${btn('trackMenu',label(slot())+' · '+padName(slot())+' ⌄','grow ell')}
  ${chosen?btn('roll','Roll')+btn('fill','Fill'):btn('assign','Assign')}
  ${s.length>16?btn('followBar','Follow',followBar?'mint':''):''}
 </div>
 <div class="grid beatKeys" style="--tone:${colors[s.sel%4]}">${chosen?list(16,k=>stepCell(slot(),start+k,true)):btn('samples','Choose a sound','orange')}</div>
 <div class="row beatBottom">${btn('undo','↶ Undo')}${btn('redo','↷ Redo')}${btn('newScene','+ Scene')}${btn('variation',copyIcon+'Copy','orange','aria-label="Copy pattern to a free slot"')}${btn('variations','Vary…','orange','aria-label="Vary pattern"')}</div>
 </section>`
}
function trackMenu(){
 const i=slot();
 open(label(i)+' · '+padName(i),'<div class="grid" style="--cols:2">'+
 btn('mute:'+i,'Mute',pad().mute?'on':'')+btn('solo:'+i,'Solo',solos.includes(i)?'mint':'')+
 btn('sound','Sound')+btn('edit','Chop')+btn('assign','Assign')+btn('samples','Library')+'</div>','trackMenu')
}
function stepGesture(e,h,el){
 const i=+el.dataset.slot,first=+el.dataset.step,pattern=s.pattern;
 const row=s.pads[i].steps[pattern],erase=!!row[first];
 let last=first,drawing=false;
 const timer=setTimeout(()=>{
  if(!drawing&&s.pattern===pattern&&el.isConnected&&!sheet.open){
   h.long=true;s.sel=i%16;editLock(first)
  }
 },440);
 function paint(k){
  if(erase)delete row[k];
  else row[k]??={};
  for(const key of main.querySelectorAll('[data-slot="'+i+'"][data-step="'+k+'"]')){
   key.classList.toggle('on',!erase);
   if(erase)key.classList.remove('lock');
   key.setAttribute('aria-pressed',!erase)
  }
 }
 h.move=ev=>{
  if(h.long||pattern!==s.pattern)return;
  if(Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)>7)clearTimeout(timer);
  const cell=document.elementFromPoint(ev.clientX,ev.clientY)?.closest('[data-step]');
  if(!cell||+cell.dataset.slot!==i||cell.parentNode!==el.parentNode)return;
  const k=+cell.dataset.step;
  if(k===last)return;
  if(!drawing){drawing=true;paint(first)}
  if(el.parentNode.classList.contains('beatKeys')&&Math.floor(last/4)!==Math.floor(k/4)){
   last=k;paint(k);sync();return
  }
  const stride=Math.sign(k-last);
  while(last!==k){last+=stride;paint(last)}
  sync()
 };
 h.end=cancel=>{
  clearTimeout(timer);
  if(h.long||pattern!==s.pattern||(!drawing&&(cancel||!el.isConnected)))return;
  s.sel=i%16;
  if(!drawing){paint(first);if(!erase)hit(i,'step')}
  sync();save();
  if(![...held.values()].some(other=>other.painting))render()
 };
 h.painting=true
}
function beatProgress(){
 if(tab!==2)return;
 const playSong=main.querySelector('[data-do="plan:Song"]');
 if(playSong){
  const title=planMode==='Song'&&running?(ext()?'End chain':'Stop song'):'▶ Play song';
  if(playSong.textContent!==title)playSong.textContent=title
 }
 if(arrPage==='Steps'&&pos>=0){
  if(followBar&&pos<s.length&&bar!==Math.floor(pos/16)&&!held.size&&!sheet.open){
   bar=Math.floor(pos/16);render();return
  }
  for(const row of main.querySelectorAll('.beatRow,.beatKeys')){
   const first=row.querySelector('[data-slot]');
   if(!first)continue;
   const cycle=s.pads[first.dataset.slot].cycles[s.pattern]||s.length;
   row.querySelector('[data-step="'+(localStep%cycle)+'"]')?.classList.add('now')
  }
 }
 const line=$('#laneHead');
 if(line&&lane()){
  line.style.display=pos<0?'none':'';
  line.setAttribute('x',512*(tick%lane().values.length)/lane().values.length)
 }
 const scene=main.querySelector('.sceneCard.current');
 const elapsed=Math.max(0,tick-(tick<launchTick?0:launchTick));
 if(scene){
  const duration=(s.song[partIndex]?.bars||s.scenes[s.scene].bars)*16;
  scene.style.setProperty('--progress',pos<0?'0%':100*((elapsed%duration)+1)/duration+'%')
 }
 if(arrPage==='Song'){
  const cursor=$('#songHead');
  if(!cursor)return;
  cursor.hidden=pos<0||planMode!=='Song'||partIndex<0;
  if(!cursor.hidden){
   const before=s.song.slice(0,partIndex).reduce((a,p)=>a+p.bars,0);
   cursor.style.left=(before+elapsed/16)*100/songBars()+'%'
  }
 }
}
function variationMenu(){
 open('Variation',`<div class="stack">
 ${field('Style',choose('variationKind',['Duplicate','Humanize','Swing','Fill','Simplify','Rotate'],'Humanize'))}
 ${range('intensity','Intensity %',50,0,100)}
 <div id="draftGrid"></div><p id="variationHint"></p>
 <div class="row">${btn('previewVariation','▶ Preview','grow')}${btn('stopPreview','Stop')}${btn('commitVariation','Create','primary grow')}</div>
 </div>`,'variation');
 prepareVariation()
}
let variation;
function freePattern(){
 for(let n=1;n<16;n++){
  const i=(s.pattern+n)%16;
  if(!s.pads.some(p=>p.cycles[i]||Object.keys(p.steps[i]).length)&&
     !s.chain.includes(i)&&!s.scenes.some((c,j)=>c.pattern===i&&sceneUsed(j))&&i!==queued)return i
 }
}
function prepareVariation(){
 stopPreview();
 const kind=body.querySelector('[data-set=variationKind]').value;
 const strength=+body.querySelector('[data-set=intensity]').value/100;
 variation=model.vary(s,kind,strength,slot());
 const dest=freePattern();
 const start=kind==='Fill'?s.length-16:bar*16;
 const rows=variation.rows.flatMap((row,i)=>{
  if(!s.pads[i].take)return [];
  const n=variation.cycles[i]||s.length;
  return ['<div class="draftLine" style="--tone:'+colors[i%4]+'"><small>'+label(i)+'</small>'+
   list(16,k=>'<i class="'+(row[(start+k)%n]?'hit':'')+'"></i>')+'</div>']
 });
 $('#draftGrid').innerHTML=rows.join('');
 $('#variationHint').textContent=(kind==='Fill'?'Last beat · '+label(slot()):'All pads')+' · '+(dest==null?'No free pattern':'P'+(s.pattern+1)+' → P'+(dest+1));
 body.querySelector('[data-do=commitVariation]').disabled=dest==null
}
function createVariation(draft){
 const dest=freePattern();
 if(dest==null)return tell('No free pattern');
 if(draft.source!==s.pattern||draft.length!==s.length)return tell('Pattern changed · reopen variations');
 if(sheet.open)close();
 s.lengths[dest]=draft.length;
 s.pads.forEach((p,i)=>{p.steps[dest]=draft.rows[i];p.cycles[dest]=draft.cycles[i]});
 sync();save();cuePattern(dest)
}
function previewVariation(){
 if(variation.source!==s.pattern)return tell('Pattern changed · reopen variations');
 const rate=24000,tempo=bpm||s.tempo;
 const engine=new Engine(rate,()=>{});
 const start=variation.kind==='Fill'?variation.length-16:bar*16;
 const pads=s.pads.map((p,i)=>{
  const t=take(i);
  if(!t)return p;
  const [a,end]=bounds(t,p.slice);
  engine.msg({op:'sample',id:t.id,x:t.samples});
  return {...p,a,n:end-a,rate:t.sr,steps:[variation.rows[i]],cycles:[variation.cycles[i]]}
 });
 engine.msg({op:'state',s:{pads,pattern:0,length:variation.length,swing:s.swing,tempo,master:s.master,solos,shift:Array(64).fill(0)}});
 engine.msg({op:'play'});engine.pos=start;
 const samples=new Float32Array(Math.round(rate*240/tempo));
 const right=new Float32Array(samples.length);
 engine.process([], [samples,right]);
 for(let i=0;i<samples.length;i++)samples[i]=(samples[i]+right[i])/2;
 listen({samples,sr:rate,start:0,end:samples.length},null,true)
}
function stepCell(i,k,large){
 const lock=s.pads[i].steps[s.pattern][k];
 return `<button class="step ${lock?'on':''} ${lock&&Object.keys(lock).length?'lock':''}" data-slot="${i}" data-step="${k}" aria-label="${label(i)} step ${k+1}" aria-pressed="${!!lock}">${large?k+1:''}</button>`
}
let lockStep,lockRow,lockSlot;
function editLock(k){
 lockStep=k;lockSlot=slot();lockRow=pad().steps[s.pattern];const lock=lockRow[k]??={};
 open(label(slot())+' · Step '+(k+1),`${range('lock.pitch','Pitch',lock.pitch??0,-24,24)}${range('lock.velocity','Velocity',lock.velocity??127,1,127)}${range('lock.cutoff','Cutoff',lock.cutoff??pad().cutoff,0,1,.01)}
 ${range('lock.chance','Probability %',lock.chance??100,0,100)}${range('lock.micro','Timing %',lock.micro??0,-45,45)}${range('lock.repeat','Ratchets',lock.repeat??1,1,8)}
 ${btn('testStep','Preview')} ${btn('clearLock','Reset')}`,'lock');change()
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
 if(mixPage!=='App')return mixer();
 return `${mixNav()}<div class="panel">${range('master','App mix',s.master,0,1.5,.01)}${btn('unmute','Unmute all')}</div>${banks()}
 ${list(16,k=>{const i=s.bank*16+k,p=s.pads[i];return !p.take?'':`<div class="row panel">
 ${btn('mixPad:'+i,padName(i),'ell grow','data-track="'+i+'"')}
 <input aria-label="${label(i)} level" style="width:35%" type="range" min="0" max="1.5" step=".01" data-set="level.${i}" value="${p.level}">
 ${btn('mute:'+i,'Mute',p.mute?'on':'')}${btn('solo:'+i,'Solo',solos.includes(i)?'mint':'')}</div>`})}
 ${btn('samples','Add samples')}`
}
const effects=['Filter','Tape Stop','Beat Repeat','Stutter','Vinyl','Lo-Fi','Delay','Reverb','Pitch Dive','Reverse'];
let fx=0,perfBank='FX',perfPage=0,hardwareXY=false,point={x:.5,y:.8},pinned=false;
const axisName=r=>(r.track===11?'Master':r.track>8?'FX '+(r.track-8):'T'+r.track)+' '+(params(r.track).find(([cc])=>cc===r.cc)?.[1]||'CC '+r.cc);
const perfPages=()=>perfBank==='FX'?2:perfBank==='Macros'?Math.max(1,Math.ceil(s.macros.length/8)):1;
function performancePads(){
 const start=perfPage*8;
 if(perfBank==='Macros')return s.macros.slice(start,start+8).map((m,j)=>
  `<button class="macro ${activeMacros.has(start+j)?'on':''}" data-macro="${start+j}"><b class="ell">${esc(m.name)}</b><small>${m.mode}</small></button>`).join('')||btn('macros','+ Macro');
 if(perfBank==='Mutes')return list(8,j=>btn('perfMute:'+(j+1),'T'+(j+1)+'<small>—</small>','','data-mute="'+(j+1)+'"'));
 return s.performance.fx.slice(start,start+8).map(i=>
  `<button class="fx" data-fx="${i}" style="--t:${colors[i%4]}">${effects[i]}</button>`).join('')
}
function perform(){
 perfPage=Math.min(perfPage,perfPages()-1);
 const pages=perfPages();
 return `<div class="performDeck">
 <div class="stageScenes">
 <div class="row"><b>Scenes${armed?' · MIDI':''}</b>${btn('launcher','All scenes ›','orange')}${btn('perfFull',full?'Exit':'Full')}</div>
 <div class="livePads">${s.performance.scenes.map(i=>btn('launch:'+i,esc(s.scenes[i].name),'ell','data-cue="'+i+'"')).join('')}</div></div>
 <div class="stageXY">
 <div class="row">${btn('xyTarget',hardwareXY?'FM-1':'App mix','orange')}<b id="fxName" class="grow ell"></b>${btn('latch','Latch')}${btn('dry','Dry')}</div>
 <div class="xy"><span></span><span></span></div></div>
 <div class="stageBank">
 <div class="row">${['FX','Macros','Mutes'].map(n=>btn('perfBank:'+n,n,perfBank===n?'selected':'')).join('')}
 ${pages>1?btn('perfPage',(perfPage+1)+' / '+pages+' ›','orange'):btn('readMix','Read','orange')}</div>
 <div class="livePads">${performancePads()}</div></div>
 <div class="row stageTools">${btn('resample','Resample','orange')}<small id="recTime" class="ell"></small>${btn('perfEdit','Edit set ↗')}</div>
 </div>`
}
function updateMutes(){
 for(const el of $$('[data-mute]')){
  const v=mixValues[el.dataset.mute+'.9'];
  el.classList.toggle('muted',v>=64);
  el.querySelector('small').textContent=!armed?'Arm MIDI':v==null?'Read':v>=64?'Muted':'Live'
 }
}
function updatePerformance(){
 if(!$('.performDeck'))return;
 for(const el of $$('[data-cue]')){
  el.classList.toggle('playing',+el.dataset.cue===s.scene);
  el.classList.toggle('pending',+el.dataset.cue===queuedScene)
 }
 updateMutes();
 updateXY()
}
function updateXY(){
 const box=$('.performDeck .xy');if(!box)return;
 const {x,y}=point,[a,b]=s.performance.axes;
 box.style.setProperty('--x',100*x+'%');box.style.setProperty('--y',100*(1-y)+'%');
 box.firstChild.textContent=hardwareXY?axisName(b)+' · '+Math.round(y*127):'Mix '+Math.round(y*100)+'%';
 box.lastChild.textContent=(hardwareXY?axisName(a)+' · '+Math.round(x*127):'Intensity '+Math.round(x*100)+'%')+' →';
 $('#fxName').textContent=hardwareXY?'MIDI':effects[fx];
 const latch=$('[data-do="latch"]');
 latch.classList.toggle('on',pinned);latch.textContent=pinned?'Release':'Latch';
 for(const el of $$('.performDeck [data-fx]'))el.classList.toggle('chosen',!hardwareXY&&+el.dataset.fx===fx)
}
function editSet(){
 const d=s.performance,scroll=modal==='perfEdit'?body.scrollTop:0;
 open('Edit live set',check('arm','Send MIDI to FM-1',armed)+check('followScene','Follow FM-1 scenes',s.followScene)+
 '<p>T1 drums · T2 bass by default. Set FM-1 scene changes to next bar. Check your track assignments before arming MIDI. App FX and Resample affect the Studio mix only.</p>'+
 btn('macros','Edit macros','mint')+' '+btn('readMix','Read FM-1')+
 '<h3>FM-1 XY</h3>'+d.axes.map((r,j)=>'<b>'+('XY'[j])+'</b>'+routing(r,'axis'+j)).join('')+
 '<h3>Scene shortcuts</h3>'+d.scenes.map((v,j)=>field('Pad '+(j+1),choose('shortcut.'+j,sceneNames(),v))).join('')+
 '<h3>FX order</h3>'+d.fx.map((v,j)=>field('Pad '+(j+1),choose('fxOrder.'+j,effects.map((n,i)=>[i,n]),v))).join(''),'perfEdit');body.scrollTop=scroll
}
function midiReady(){
 if(armed&&hw.link)return true;
 tell(hw.link?'Enable Send MIDI in Edit set':'Connect FM-1 first');return false
}
const xyBefore=new Map();
function restoreCC(values){
 for(const [key,value] of values){
  const [id,cc]=key.split('.').map(Number);setCC(id,cc,value)
 }
 values.clear()
}
function xyReady(){
 if(!midiReady())return false;
 const [a,b]=s.performance.axes;
 if(a.track===b.track&&a.cc===b.cc){tell('Assign different XY controls in Edit set');return false}
 for(const r of [a,b]){
  const key=r.track+'.'+r.cc;
  if(!model.midiChannel(tracks,r.track)||!params(r.track).some(([cc])=>cc===r.cc)){
   tell('Check track routing in Edit set');return false
  }
  if(mixValues[key]==null){readMix();tell('Reading FM-1 · try again after feedback');return false}
 }
 return true
}
function applyPoint(){
 if(!hardwareXY){
  const state={name:effects[fx],...point};
  if(pinned)fxLatch=state;
  post('fx',state)
 }else if(armed&&hw.link){
  s.performance.axes.forEach(({track,cc},i)=>{
   const key=track+'.'+cc,v=Math.round(127*(i?point.y:point.x));
   if(!xyBefore.has(key))xyBefore.set(key,mixValues[key]);
   if(v!==mixValues[key])setCC(track,cc,v)
  })
 }
 updateXY()
}
function releasePoint(){
 if(pinned)return;
 restoreCC(xyBefore);post('fx',fxLatch||{})
}
function dry(){
 pinned=false;fxLatch=null;restoreCC(xyBefore);post('fx');updateXY()
}
function render(){
 const scroll=$('.beatRows')?.scrollTop||0;
 document.body.classList.toggle('matrixFull',matrixFull&&tab===2&&arrPage==='Steps'&&landscape.matches);
 document.documentElement.classList.toggle('light',s.theme==='Light'||s.theme==='System'&&matchMedia('(prefers-color-scheme:light)').matches);
 document.body.classList.toggle('full',focused()&&tab===0||tab===3&&full);
 $('nav').innerHTML=[0,1,2,4,3].map(i=>btn('tab:'+i,`<svg viewBox="0 0 24 24"><path d="${icons[i]}"/></svg>${tabs[i]}`,tab===i?'active':'')).join('');
 main.classList.toggle('melodic',tab===0&&layout()!=='Pads');
 transport();statusLine();main.innerHTML=jam?jamView():[play,sampler,arrange,perform,mix][tab]();
 if(tab===3)updatePerformance();
 mountClip();
 if(tab===2){
  if($('.beatRows'))$('.beatRows').scrollTop=scroll;
  beatProgress()
 }
 if(widePlay()&&$('.readout'))main.append($('.readout'));
 recordStatus()
}
function go(k){leaveJam();release(true);matrixFull=false;tab=k;full=false;showStudio=false;moving=false;from=null;bar=Math.min(bar,s.length/16-1);main.scrollTop=0;render()}
function select(i){
 const changed=slot()!==i;
 s.sel=i%16;
 $$('.pad').forEach(el=>el.classList.toggle('selected',+el.dataset.pad===i));
 if(tab===1&&$('#clip')){
  stopPreview();
  if(changed){
   $('#clip').innerHTML=sampleFocus();recordStatus();mountClip()
  }
 }
 if($('#choice'))$('#choice').innerHTML=label(i)+' · '+padName(i)+' ⌄';
 save(false)
}

// Library and non-destructive editor
let wave,edit,sensitivity=.45,zoom=1,gridBpm=120,editPage=0,tapStart=-1;
async function loadCatalog(){
 if(window.travelSounds)return window.travelCatalog;
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),6000);
 try{
  const r=await fetch('./samples/index.json',{signal:controller.signal});
  if(!r.ok)throw Error('Sample catalog unavailable');
  const items=await r.json();
  if(!Array.isArray(items)||!items.length)throw Error('Invalid sample catalog');
  return items
 }finally{clearTimeout(timeout)}
}
async function samples(){
 if(!catalog.length)catalog=await loadCatalog();
 soundsUI.open()
}
function assignMenu(){
 open('Assign '+label(slot()),`<div class="row">${btn('samples','Library','primary')}${btn('import','Import')}${take(slot())?btn('clearPad','Clear pad'):btn('startTake','● Record','orange')}</div>
 <div class="row"><b>Mine</b>${btn('mine','All takes ⌄')}</div>
 ${takes.map(t=>`<div class="row item">${btn('listen:'+t.id,'▶','orange')}${btn('load:'+t.id,esc(t.name),'ell grow')}${t.cuts.length>1?btn('sliceMenu:'+t.id,t.cuts.length+' slices'):''}</div>`).join('')}`,'assign')
}
function takeList(){
 open('Takes · '+takes.length,`<div class="row">${btn('samples','Samples')}${btn('import','Import audio','primary')}${btn('starter','Drum pads')}</div>
 ${takes.map(t=>`<div class="row item">${btn('listen:'+t.id,'▶','orange')}${btn('edit:'+t.id,esc(t.name)+`<small>${((t.end-t.start)/t.sr).toFixed(2)} s · ${t.cuts.length} SL · ${t.sr} Hz</small>`,'grow ell')}${btn('take:'+t.id,'More')}</div>`).join('')}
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
 const same=takes.find(t=>t.samples.length===samples.length&&t.sr===buf.sampleRate&&library.fingerprint(t.samples,t.sr)===library.fingerprint(samples,buf.sampleRate));
 if(same){smart(same);return tell('Already in this project')}
 const t=await create(samples,buf.sampleRate,f.name.replace(/\.[^.]+$/,''));analyze(t);smart(t)
}
function editor(t,chop=true,draft=null,large=false){
 if(!t)return assignMenu();
 stopPreview();edit={...t,...draft,cuts:[...t.cuts]};zoom=1;editPage=0;tapStart=-1;
 gridBpm=t.bars?240*t.bars*t.sr/(t.end-t.start):bpm||s.tempo;
 const shared=s.pads.filter(p=>p.take===t.id).length;
 open(shared>1?'Edit take · '+shared+' pads':'Sample editor',`<div class="row"><input id="takeName" class="grow" value="${esc(t.name)}" aria-label="Take name">${btn('saveEdit','Save','primary')}</div>
 <div class="row editModes">${btn('modeTrim','Trim','grow')}${btn('modeChop','Chop','grow')}${btn('audition','▶ Preview','grow')}${btn('stopPreview','Stop','','aria-label="Stop preview"')}</div>
 <div class="wavebox ${large?'bigWave':''}"><canvas></canvas></div><div id="duration" class="hint"></div>
 <div id="trimTools" class="stack">
 <div class="hint">Drag the edges to trim the take</div>
 <div class="row">${btn('trim','Trim silence','grow')}${btn('whole','Full','grow')}</div>
 <div class="row"><label>Start <input style="width:100%" type="number" id="start" min="0"></label><label>End <input style="width:100%" type="number" id="end" min="1"></label></div></div>
 <div id="chopTools" class="stack">
 <div class="row">${btn('auto','Auto','grow')}${[4,8,16].map(n=>btn('even:'+n,n,'grow')).join('')}${btn('even:1','Reset')}</div>
 <div class="hint">Tap the wave to add or remove a cut</div>
 <div id="slices" class="grid"></div><div id="sliceGroup"></div>
 ${btn('distribute','Load slices','mint')}
 </div>
 <details class="fineEdit"><summary>Precision &amp; playback</summary>
 ${range('zoom','Zoom',1,1,16)}<div id="fine"></div>
 <div class="row">${btn('even:32','32 slices')}${btn('tap','Tap slices')}${btn('split','Split into takes')}</div>
 ${range('sensitivity','Sensitivity',sensitivity,0,1,.01)}
 ${range('gridBpm','Grid BPM',Math.round(gridBpm),30,320)}
 <div class="row">${[4,1,.5,.25].map(n=>btn('grid:'+n,n===4?'1 bar':'1/'+(4/n))).join('')}</div>
 ${range('edit.root','Root note',t.root,0,127)}${btn('pitch','Detect root')}${check('edit.loop','Loop sample',t.loop)}${range('edit.bars','Bars',t.bars,0,16)}</details>
 <div class="row">${btn('smart:'+t.id,'Fit')}${btn('assignEdit','Assign '+label(slot()))}${btn('bankAdd','Add to FM-1 bank')}</div>`,'edit');
 wave=new WaveView($('#body canvas'),(a,b)=>{edit.start=a;edit.end=b;setCuts(edit.cuts.slice(1))},setCuts);
 editMode(chop);setCuts(t.cuts.slice(1));
 $('#takeName').oninput=e=>edit.name=e.target.value;
 for(const id of ['start','end'])$('#'+id).onchange=e=>{
  edit[id]=clamp(Math.round(+e.target.value),id==='start'?0:edit.start+1,id==='start'?edit.end-1:t.samples.length);setCuts(edit.cuts.slice(1))
 }
}
function editMode(chop){
 wave.sliceMode=chop;
 $('#trimTools').hidden=chop;$('#chopTools').hidden=!chop;
 for(const mode of ['modeTrim','modeChop']){
  const active=chop===(mode==='modeChop'),el=body.querySelector('[data-do="'+mode+'"]');
  el.classList.toggle('mint',active);el.setAttribute('aria-pressed',active)
 }
 wave.setCuts(chop?edit.cuts:null)
}
function slicePads(){
 const first=editPage*16,count=Math.min(16,edit.cuts.length-first);
 const dest=model.destinations(s.pads,s.bank,count);
 $('#slices').innerHTML=list(count,k=>btn('slice:'+(first+k),String(first+k+1).padStart(2,'0'),'sliceKey','style="--t:'+colors[k%4]+'"'));
 const load=body.querySelector('[data-do="distribute"]');
 load.textContent=dest.length?'Load '+count+(count===1?' slice':' slices')+' → '+label(dest[0])+(count>1?' … '+label(dest.at(-1)):''):'Free '+count+' pads to load slices';
 load.disabled=!dest.length
}
function setCuts(points){
 const t=edit;t.cuts=[...new Set([t.start,...(points||[])])].filter(v=>v>=t.start&&v<t.end).sort((a,b)=>a-b).slice(0,32);
 wave.set(t.samples,t.start,t.end,wave.sliceMode?t.cuts:null);$('#start').value=t.start;$('#end').value=t.end;
 $('#duration').textContent=((t.end-t.start)/t.sr).toFixed(3)+' s · '+t.sr+' Hz · '+t.cuts.length+' slices';

 if(t.cuts.length<=16)editPage=0;
 slicePads();
 $('#sliceGroup').innerHTML=t.cuts.length>16?choose('editPage',[[0,'Slices 1–16'],[1,'Slices 17–'+t.cuts.length]],editPage):'';
 $('#fine').innerHTML=''
}
async function saveEdit(){
 if(!edit.name.trim())throw Error('Enter a take name.');
 const removed=s.pads.flatMap((p,i)=>p.take===edit.id&&p.slice!=null&&p.slice>=edit.cuts.length?[label(i)]:[]);
 if(removed.length&&!confirm('These slices no longer exist. Clear '+removed.join(', ')+' and their steps?'))throw Error('Edit canceled. Keep the slices or save a separate copy.');
 takes[takes.findIndex(t=>t.id===edit.id)]={...edit,jam:false,cuts:[...edit.cuts]};
 s.pads.forEach((p,i)=>{if(p.take===edit.id){delete p.jamSlot;post('kill',{i});if(p.slice!=null&&p.slice>=edit.cuts.length)setSlot(i,fresh())}});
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
  case 'modeTrim':case 'modeChop':editMode(a==='modeChop');break;
  case 'whole':edit.start=0;edit.end=edit.samples.length;setCuts(edit.cuts.slice(1));break;
  case 'trim':[edit.start,edit.end]=dsp.soundBounds(edit.samples,edit.sr);setCuts(edit.cuts.slice(1));break;
  case 'even':setCuts(dsp.evenSlices(edit.start,edit.end,+b));break;
  case 'grid':setCuts(Array.from({length:32},(_,j)=>edit.start+Math.round(j*edit.sr*60/gridBpm*(+b))));break;
  case 'auto':setCuts(dsp.detectOnsets(edit.samples,edit.sr,{from:edit.start,to:edit.end,sensitivity}));break;
  case 'tap':if(!preview||tapStart<0){playWave();tapStart=preview.started}else setCuts([...edit.cuts,Math.round(edit.start+(ctx.currentTime-tapStart)*edit.sr)]);break;
  case 'slice':{
   const i=+b;tapStart=-1;playWave(i);
   for(const el of $$('.sliceKey'))el.classList.toggle('playing',el.dataset.do==='slice:'+i);
   $('#fine').innerHTML=i?range('marker.'+i,'Cut '+(i+1),edit.cuts[i],edit.cuts[i-1]+1,(edit.cuts[i+1]??edit.end)-1):'';break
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
   const cuts=edit.cuts.slice(16*editPage,16*(editPage+1)),dest=model.destinations(s.pads,s.bank,cuts.length);
   if(!dest.length)return tell('Free '+cuts.length+' pads first. Existing steps are protected.');
   if(!confirm('Assign to '+dest.map(label).join(', ')+'?'))return;
   await saveEdit();cuts.forEach((_,i)=>assign(edit,dest[i],i+16*editPage));close();change();go(1);break;
  case 'assignEdit':if(!take(slot())||confirm('Replace '+label(slot())+' and its steps?')){await saveEdit();assign(edit,slot());close();change();go(1)}break;
  case 'bankAdd':await saveEdit();await addToBank(edit);break
 }
}

// Changes to the FM-1 are staged locally until an explicit, verified replacement.
let quality=0,backups=[],optimized=null;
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
 ${btn('fmProjects','FM-1 projects','orange')}
 <p>Install the current Companion firmware for all FM-1 features. ${firmwareLink()}</p>
 <p>Standard FM-1 only. Save your project and stop the transport before working with flash.</p>
 <div class="row">${btn('readBank',hw.readOk?'Read again':'Read sample bank','primary')}${btn('bankBackup','Back up','',!hw.readOk||!hw.devImg?'disabled':'')}</div>
 ${hw.readOk?`<div class="panel stack">${field('New sample quality',choose('quality',[[0,'Auto'],...L.RATES.map(n=>[n,n+' Hz'])],quality))}
 <p>${hw.count}/32 slots · ${hw.fset.length} factory sounds · ${plan.err?esc(plan.err):(plan.used/1024).toFixed(1)+' KiB used · '+((L.BANK_MAX_DATA-plan.used)/1024).toFixed(1)+' KiB free · '+(plan.chose||quality||'Auto')+' Hz'}</p>
 ${hw.items.map((it,i)=>`<div class="row"><button class="grow ell" data-do="bankTake:${i}">${i+1} · ${esc(it.name)}${it.isNew&&it.x?'<small>'+((it.x.length*4)/1024).toFixed(0)+' KiB PCM → ≈ '+(L.sampleBytes(L.lengthAt(it.x.length,it.sr,plan.chose||quality||11025),it.cuts?.length||0)/1024).toFixed(1)+' KiB · '+(it.cuts?.length||0)+' cuts</small>':''}</button>${btn('raise:'+i,'↑ Up')}${btn('lower:'+i,'↓ Down')}${btn('remove:'+i,'Remove')}</div>`).join('')}
 <p>Tap a slot to copy it to Takes. Moving slots may change existing beats.</p>
 <div class="row wrap">${btn('bankSelect','Add take')}${btn('wavetable','Wavetable')}${btn('factory','Factory from backup')}</div>
 <div class="row">${btn('erase','Erase bank')}${btn('write','Send bank','primary',plan.err||!plan.img?'disabled':'')}</div></div>`:''}
 <h3>Sample bank backups</h3>${btn('restoreFile','Restore .lsmp or .loom8')}
 ${backups.map(b=>`<div class="row"><small>${new Date(b.at).toLocaleString('en')}</small>${btn('bankExport:'+b.id,'Save')}${btn('restore:'+b.id,'Restore')}</div>`).join('')}`,'hardware')
}
async function transfer(fn,after=hardware){
 if(busy)throw Error('Transfer already in progress.');
 if(!hw.link)throw Error('Connect FM-1 first.');
 if(/\bSD\b/i.test(hw.firmware))throw Error('This transfer requires a standard FM-1.');
 if(running||recording)throw Error('Stop playback and recording first.');
 release();busy=true;open('FM-1 transfer','<progress id="progress" max="1"></progress><p>Keep this page open and leave USB connected.</p>','busy');
 try{await fn()}finally{busy=false;await after()}
}
function sameBytes(a,b){return a===b||!!(a&&b&&a.length===b.length&&a.every((v,i)=>v===b[i]))}
function validBank(bytes){
 const img=String.fromCharCode(...bytes.slice(0,4))==='LM8B'?L.backupBank(bytes):bytes;
 if(!img||img.length<L.BANK_HDR||img.length>2e6)throw Error('No valid sample bank');
 const h=L.parseHeader(img);
 if(!h?.count||h.dataLen>img.length-L.BANK_HDR||L.crc32(img.subarray(L.BANK_HDR,L.BANK_HDR+h.dataLen))!==h.crc)throw Error('Invalid sample bank checksum');
 L.keptOf(img);
 return img
}
async function writeBank(img){
 if(!hw.readOk)throw Error('Read the bank first.');
 if(!confirm((img?'Replace':'Erase')+' the entire FM-1 bank? A backup will be saved here first. Leave USB connected until verification finishes.'))return;
 await transfer(async()=>{
  const link=hw.link,latest=await L.readBank(link,bankProgress);
  if(!sameBytes(latest,hw.devImg))throw Error('The bank has changed. Read it again.');
  await backup(latest);hw.readOk=false;
  if(hw.link!==link)throw Error('FM-1 disconnected');
  await L.sendBank(link,img,bankProgress);
  if(hw.link!==link)throw Error('FM-1 disconnected');
  await hw.read(bankProgress);
  // Device returns a shortened header padded with zeroes. Rebuild both canonical images.
  const canonical=x=>x?L.build(L.keptOf(x)).img:null;
  hw.readOk=false;
  if(!sameBytes(canonical(hw.devImg),canonical(img)))throw Error('Readback mismatch. Check backups before continuing.');
  hw.readOk=true;tell('FM-1 bank verified')
 })
}
async function addToBank(t){

 if(!hw.readOk){
  if(!hw.link||hw.dirty){await hardware();tell('Connect and read the bank first.');return}
  await transfer(()=>hw.read(bankProgress))
 }
 if(hw.items.some(it=>it.isNew&&it.takeId===t.id)&&!confirm('A take with this ID is already staged. Add another copy?'))return;
 if((t.end-t.start)/t.sr<=36){
  hw.add(t);const plan=hw.plan(quality||null);
  if(!plan.err)return hardware();
  hw.items.pop()
 }
 return optimizeTake(t)
}
function optimizeTake(t){
 if(!hw.readOk)throw Error('Read the FM-1 bank first.');
 if(hw.count>=32)throw Error('No free slots. Remove a staged item first.');
 const x=t.samples.subarray(t.start,t.end),[a,b]=dsp.soundBounds(x,t.sr);
 const rate=quality||11025,base=hw.plan(rate);
 if(base.err)throw Error(base.err);
 let end=Math.min(b,a+t.sr*36);
 // Binary search the encoded size before trying the actual region-aware bank builder.
 let lo=0,hi=end-a;
 while(lo<hi){
  const mid=Math.ceil((lo+hi)/2);
  if(L.sampleBytes(L.lengthAt(mid,t.sr,rate))<=L.BANK_MAX_DATA-base.used)lo=mid;else hi=mid-1
 }
 end=a+lo;
 let plan;
 for(let retry=0;retry<16&&end-a>t.sr*.04;retry++){
  const crop=end<b;
  const samples=library.prepare(x.slice(a,end),t.sr,.003);
  optimized={...t,samples,start:0,end:samples.length,loop:!crop&&t.loop,bars:crop?0:t.bars,
   cuts:[0,...t.cuts.filter(c=>c>t.start+a&&c<t.start+end).map(c=>c-t.start-a)]};
  hw.add(optimized);plan=hw.plan(quality||null);
  const it=hw.items.pop();hw.cache.delete(it);
  if(!plan.err)break;
  end-=Math.max(1,Math.ceil((end-a)*.04))
 }
 if(!plan||plan.err)throw Error('Not enough space. Remove a sample or choose lower quality.');
 open('Fit to remaining space',`<h3>${esc(t.name)}</h3><p>${(x.length/t.sr).toFixed(2)} s → ${(optimized.end/t.sr).toFixed(2)} s · ${plan.chose} Hz · ${optimized.cuts.length} slice starts</p>
  <p>Trim silence, normalize and fade edges. ${end<b?'Tail cropped to fit. Loop disabled.':''} Original take unchanged.</p>
  <p>${(plan.used/1024).toFixed(1)} KiB total · ${((L.BANK_MAX_DATA-plan.used)/1024).toFixed(1)} KiB free</p>
  <div class="row">${btn('hearFit','Preview')}${btn('acceptFit','Stage crop','primary')}${btn('hardware','Cancel')}</div>`,'crop')
}
function restoreBank(img){return writeBank(L.build(L.keptOf(validBank(img))).img)}
async function bankAction(a,i){
 switch(a){
  case 'hardware':stopPreview();return hardware();
  case 'hearFit':listen(optimized);return;
  case 'acceptFit':if(modal==='crop'&&optimized&&hw.readOk){hw.add(optimized);optimized=null;stopPreview()}return hardware();
  case 'optimize':return optimizeTake(takes.find(t=>t.id===i));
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
  case 'bankSelect':open('Add take',takes.map(t=>`<div>${btn('stage:'+t.id,esc(t.name))} ${btn('optimize:'+t.id,'Optimize')}</div>`).join(''));return;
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
async function exportSession(){
 const owner=s;
 await filling;
 if(owner!==s)return;
 const image=s.image?(await db.get('images',s.image)).bytes:new Uint8Array();
 const meta=JSON.stringify({version:2,imageLength:image.byteLength,s,takes:takes.map(({samples,...t})=>({...t,count:samples.length}))});
 const header=new TextEncoder().encode(meta);
 download('LOOM-'+new Date().toISOString().slice(0,10)+'.loomweb',new Blob([new Uint32Array([header.length]),header,...takes.map(t=>t.samples),image]))
}
async function restoreSession(f){
 const raw=await f.arrayBuffer(),n=new DataView(raw).getUint32(0,true);
 const data=JSON.parse(new TextDecoder().decode(raw.slice(4,4+n)));
 const state=data.s, int=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
 const shape=(obj,model)=>Object.entries(model).every(([key,v])=>v===null||Array.isArray(v)||
  (typeof obj[key]===typeof v&&(typeof v!=='number'||Number.isFinite(obj[key]))));
 if(![1,2].includes(data.version)||!state||!Array.isArray(state.pads)||state.pads.length!==64||!Array.isArray(data.takes)||
    !shape(state,defaults())||!Array.isArray(state.favorites)||!int(state.sel,15)||!int(state.bank,3)||
    !int(state.pattern,15)||!int(state.scale,scales.length-1)||!int(state.length,256)||state.length<16||state.length%16||
    !['Auto','Pads','Chords','Keys'].includes(state.layout)||!['Dark','Light','System'].includes(state.theme)||
    state.tempo<1||state.tempo>999||!int(state.target,16)||!int(state.bass,16))throw Error('Invalid session');
 let start=n+4;
 for(const t of data.takes){
  if(!int(t.sr,384000)||t.sr<200||t.bpm!=null&&(!Number.isFinite(t.bpm)||t.bpm<0||t.bpm>999)||!int(t.start,t.count)||!int(t.end,t.count)||typeof t.name!=='string'||
     !int(t.root,127)||!int(t.bars??0,128)||!Number.isSafeInteger(t.count)||t.count<=0||t.count>t.sr*120||t.end>t.count||t.start<0||t.start>=t.end||!Number.isInteger(t.id)||!Array.isArray(t.cuts)||t.cuts.length>32||
     t.cuts.some((v,i)=>!int(v,t.end-1)||v<t.start||i>0&&v<=t.cuts[i-1])||start+4*t.count>raw.byteLength)throw Error('Invalid take');
  t.samples=new Float32Array(raw.slice(start,start+4*t.count));start+=4*t.count;
  if(!t.samples.every(Number.isFinite))throw Error('Invalid recording')
 }
 const imageLength=data.version===2?data.imageLength:0;
 if(!int(imageLength,4e6)||start+imageLength!==raw.byteLength||state.pads.some(p=>!shape(p,fresh())||!Array.isArray(p.steps)||![4,16].includes(p.steps.length)||
   !['One Shot','Gate','Loop'].includes(p.mode)||!['Off','Lowpass','Highpass'].includes(p.filter)||
   (p.take!==null&&!Number.isSafeInteger(p.take))||(p.slice!==null&&!int(p.slice,31))||
   p.steps.some(row=>!row||Object.entries(row).some(([k,v])=>!int(+k,255)||!v||typeof v!=='object'||!Object.values(v).every(Number.isFinite)))))throw Error('Damaged project');
 model.validate(model.extend(state));
 const attached=imageLength?new Uint8Array(raw.slice(start)):null;
 if(attached)checkDevice(attached);
 if(new Set(data.takes.map(t=>t.id)).size!==data.takes.length||state.pads.some(p=>p.take!=null&&!data.takes.some(t=>t.id===p.take&&(p.slice==null||p.slice<t.cuts.length))))throw Error('Missing or duplicated recording');
 if(recording||running)throw Error('Stop before importing.');
 if(!confirm('Import as a separate project? Your current project stays saved.'))return;
 await flush();const imported=[];
 const map=new Map();
 for(const t of data.takes){const old=t.id;delete t.id;t.id=await db.put('takes',t);imported.push(t);map.set(old,t.id)}
 for(const p of data.s.pads)if(p.take!=null)p.take=map.get(p.take)||null;
 delete state.image;if(attached)state.image=await db.put('images',{bytes:attached,at:Date.now()});state.preview=map.get(state.preview)||null;
 await switchProject({state,clips:metadata(imported)},imported);go(1)
}
let offlineSampleStatus='About 37 MiB. Save individual packs in Samples → Packs.';
let cacheStatus='Checking offline files…';
function more(){
 open('LOOM-8 Studio',`<div class="row">${btn('projects','Projects','mint grow')}${btn('undo','Undo')}${btn('redo','Redo')}</div><div class="row">${btn('hardware','FM-1 & sample bank','primary')}${btn('timing','Timing & MIDI')}</div>
 ${btn('deviceEdit','FM-1 project editor','mint')}
 ${field('Appearance',choose('theme',['Dark','Light','System'],s.theme))}
 ${field('Landscape camera',choose('camera',cameraModes,cameraMode,'Landscape camera'))}
 <div class="panel stack"><h3>On this device</h3><p id="cacheStatus">${esc(cacheStatus)}</p>${window.travelSounds?'':btn('offlineSamples','Save 400 sounds offline','mint')+`<p id="offlineSampleStatus" role="status">${esc(offlineSampleStatus)}</p>`}
 <p>Open in MIDIWeb Browser on iPhone for USB MIDI. Choose Open Site as App for full screen. Check offline access in airplane mode.</p>
 ${window.travelSounds?'':btn('midiwebOffline','Export offline HTML for MIDIWeb')}
 </div>
 <div class="panel stack">${btn('takes','Takes')} ${btn('sources','Recording')} ${btn('panic','Stop all')}
 <p>${node?.fallback?'Stereo compatibility engine':'Web Audio'} · ${ctx?.sampleRate||'—'} Hz · ${stream?'Input active':'Input off'}</p></div>
 <p><a href="./guide.html" target="_blank" rel="noopener">User guide ↗</a> · ${firmwareLink()} · <a href="https://github.com/Similly/loom-companion/tree/ios/docs/app" target="_blank" rel="noopener">Source · MPL 2.0</a></p>`,'more')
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
  const v=voice(0,modifier,true);
  $('#chordName').textContent=v.label;
  $('#chordNotes').textContent=v.ns.map(L.noteName).join(' ')
 }
}
function xy(el,e,index){
 const r=el.getBoundingClientRect(),x=clamp((e.clientX-r.left)/r.width,0,1),y=1-clamp((e.clientY-r.top)/r.height,0,1);
 if(el.classList.contains('wheel')){
  joystick(el,x-.5,.5-y,true);return
 }
 point={x,y};applyPoint()
}
function movePad(i){
 if(from==null){if(take(i)){from=i;render()}return}
 if(i===from){from=null;render();return}
 open('To '+label(i),`<p>Replace this pad and its steps with ${label(from)}?</p>${btn('moveTo:'+i,'Move','primary')} ${btn('copyTo:'+i,'Copy')}`)
}
function pointer(e){
 const el=e.target.closest('[data-pad],[data-step],[data-key],[data-chord],[data-fx],.wheel,.xy');
 if(sheet.open&&modal==='edit'&&e.target.closest('.sliceKey')&&e.button===0){
  const key=e.target.closest('.sliceKey');
  key.played=true;safe(async()=>{await audio();if(key.isConnected&&modal==='edit')await editAction('slice',key.dataset.do.split(':')[1])})();return
 }
 if(!el||busy||sheet.open||e.button>0)return;
 e.preventDefault();
 if(notice.textContent.startsWith('Connected ·'))notice.textContent='';
 const id=e.pointerId,d=el.dataset,h={};
 if(el.classList.contains('wheel')&&wheelPointer!==null)return;
 held.set(id,h);
 el.setPointerCapture?.(id);
 const ready=audio();
 const when=fn=>{if(node&&ctx.state==='running')fn();else ready.then(safe(()=>{if(held.get(id)===h)fn()})).catch(e=>tell(e.message))};
 if(d.step!=null)return stepGesture(e,h,el);
 if(d.pad!=null){
  const i=+d.pad,remote=tab===0&&!!s.target;
  if(jam){jamGesture(h,e,i,ready);return}
  if(moving&&!remote){h.end=cancel=>{if(!cancel)movePad(i)};return}
  if(!remote)select(i);
  if(!remote&&!take(i)){
   el.chooseSound=false;
   const timer=setTimeout(()=>when(()=>{if(!recording){capture('Take',0,i);h.capturing=recording?.slot===i}}),310);
   h.end=cancel=>{clearTimeout(timer);if(h.capturing)finish();else if(!cancel&&!recording)el.chooseSound=true};return
  }
  el.classList.add('held');
  const ch=track()?.ch||s.target,n=padNote(i%16),local=!remote||s.layer;
  h.repeat=()=>{h.off?.();if(remote)h.off=note(ch,n,s.velocity);if(local){hit(i,id);recordHit(i,127)}};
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
  if(hardwareXY){dry();hardwareXY=false}
  fx=+d.fx;el.classList.add('held');updateXY();
  when(()=>{point={x:.5,y:.8};applyPoint()});
  h.end=()=>{el.classList.remove('held');releasePoint()};return
 }
 if(el.classList.contains('xy')&&hardwareXY&&!xyReady()){held.delete(id);return}
 h.move=ev=>xy(el,ev,fx);
 if(el.classList.contains('wheel')){
  wheelPointer=id;h.move(e);
  h.end=()=>{wheelPointer=null;joystick(el)};
 }else{
  when(()=>h.move(e));h.end=releasePoint
 }
}
main.addEventListener('pointerdown',e=>{
 if(tab!==2||arrPage!=='Steps'||e.button!==0)return;
 const el=e.target.closest('[data-track],[data-do="variation"],.beatBar,.beatTools');
 if(el)el.played=false;
 if(!el)return;
 const track=el.dataset.track;
 const timer=setTimeout(()=>{
  if(!el.isConnected||track==null&&el.dataset.do!=='variation')return;
  el.played=true;
  if(track!=null){select(+track);render();trackMenu()}
  else variationMenu()
 },460);
 const move=ev=>{
  if(Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)>7)clearTimeout(timer)
 };
 const end=ev=>{
  if(ev.pointerId!==e.pointerId)return;
  clearTimeout(timer);
  document.removeEventListener('pointermove',move);
  document.removeEventListener('pointerup',end);
  document.removeEventListener('pointercancel',end);
  const dx=ev.clientX-e.clientX;
  if(ev.type==='pointerup'&&el.isConnected&&Math.abs(dx)>45&&Math.abs(dx)>Math.abs(ev.clientY-e.clientY)){
   followBar=false;bar=clamp(bar-Math.sign(dx),0,s.length/16-1);render()
  }
 };
 document.addEventListener('pointermove',move);
 document.addEventListener('pointerup',end);
 document.addEventListener('pointercancel',end)
});

document.addEventListener('pointerdown',pointer);
document.addEventListener('pointermove',e=>held.get(e.pointerId)?.move?.(e));
for(const type of ['pointerup','pointercancel'])document.addEventListener(type,e=>{
 const h=held.get(e.pointerId);held.delete(e.pointerId);h?.end?.(type==='pointercancel')
});
document.addEventListener('contextmenu',e=>{if(e.target.closest('button,canvas'))e.preventDefault()});
window.addEventListener('blur',()=>{stopMacros();release()});
window.addEventListener('pagehide',()=>{release();save()});
window.addEventListener('beforeunload',e=>{if(busy||recording||hw.dirty||deviceEditor?.dirty()){e.preventDefault();e.returnValue=''}});
function setValue(el,draw){
 const [k,part]=el.dataset.set.split('.'), val=el.type==='checkbox'?el.checked:el.value;
 const num=+val;
 if(el.nextElementSibling?.tagName==='OUTPUT')el.nextElementSibling.textContent=val;
 if(customValue(k,part,val,num,draw,el))return;
 if(k==='camera'){
  cameraMode=val;cameraEdges();
  try{localStorage.setItem('loom-camera',val)}catch{tell('Camera preference applies until you close the page.')}
  return
 }
 if(k==='zoom'){$('#body canvas').style.width=num*100+'%';return}
 if(k==='edit'){edit[part]=typeof val==='boolean'?val:num;return}
 if(k==='marker'){edit.cuts[+part]=num;wave.setCuts(wave.sliceMode?edit.cuts:null);return}
 if(k==='sensitivity'){sensitivity=num;return}
 if(k==='gridBpm'){gridBpm=num;return}
 if(k==='editPage'){editPage=num;slicePads();return}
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
 else if(k==='lock')lockRow[lockStep][part]=num;
 else{
  if(['smooth','inversion','spread','sel','key','layout','scale','locked','layer','channel','inputBase','follow','length'].includes(k))release();
  if(k==='follow'){halt();bpm=0;s.follow=!!num}
  else s[k]=typeof s[k]==='number'?num:val;
  if(k==='length'){s.lengths[s.pattern]=num;bar=0;stopPlan();if(modal==='optionsSteps')close()}
  if(k==='bass')options()
 }
 change(draw)
}
document.addEventListener('input',e=>{if(e.target.matches('input[type=range][data-set]'))setValue(e.target,false)});
document.addEventListener('change',e=>{if(e.target.matches('[data-set]'))setValue(e.target,true)});
document.addEventListener('click',safe(async e=>{
 // Wait for click so a touch cannot activate a row in the newly opened sheet.
 const empty=e.target.closest('[data-pad]');
 if(empty&&jam){
  if(!e.detail){const i=+empty.dataset.pad;await audio();if(jam?.lock)toggleSoundLock(i);else await rollSounds(i)}
  return
 }
 if(empty&&!busy&&!sheet.open&&!moving&&!recording&&!take(+empty.dataset.pad)&&(empty.chooseSound||(!e.detail&&!(tab===0&&s.target)))){
  empty.chooseSound=false;if(slot()!==+empty.dataset.pad)select(+empty.dataset.pad);assignMenu();return
 }
 const el=e.target.closest('[data-do]');if(!el||busy)return;
 if(el.played&&e.detail){el.played=false;return}
 const [a,b,c]=el.dataset.do.split(':'),i=+b,t=takes.find(t=>t.id===i);
 if(a==='close'){close();return}
 if(!projectId&&a!=='more'&&a!=='exportSession')return tell('Waiting for project storage');
 if(a==='connect'){close();await Promise.all([audio(),connect()]);return}
 await audio();
 if(await studioAction(a,b,c,i,el))return;
 switch(a){
  case 'tab':go(i);break;
  case 'more':more();break;
  case 'timing':timing();break;
  case 'play':
   if(ext()){
    if(waiting){post('stop');waiting=false;clock=0;beatAt=0;running=externalRun=true;transport()}
    else tell('Press PLAY or STOP on the FM-1')
   }else if(running)halt();else{running=true;post('play');transport()}
   break;
  case 'gate':gate=gate?0:running?2:1;post('gate',{value:gate});transport();break;
  case 'panic':resetSet();armed=false;fxLatch=null;release();post('panic');stopPreview();tell('Notes released');break;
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
  case 'jam':
   if(recording)return tell('Finish recording first.');
   release(true);moving=false;from=null;
   if(jam)leaveJam();else{stopPreview();jam={lock:false,busy:false,history:[]}}
   main.scrollTop=0;render();break;
  case 'soundLock':case 'randomPad':jam.lock=a==='soundLock';render();break;
  case 'randomBank':await rollSounds();break;
  case 'jamUndo':undoSounds();break;
  case 'bank':
   if(jam){if(jam.busy)return;stopPreview()}
   release(!!jam);s.bank=i;s.sel=Math.max(0,s.pads.slice(i*16,i*16+16).findIndex(p=>p.take));change();break;
  case 'move':
   moving=!moving;from=null;render();
   if(moving&&tab===0)tell('Tap a loaded pad, then a destination to move or copy.');
   break;
  case 'moveTo':case 'copyTo':
   setSlot(i,structuredClone(s.pads[from]));if(a==='moveTo')setSlot(from,fresh());
   moving=false;from=null;s.sel=i%16;close();change();break;
  case 'track':select(i);hit(i,'test');render();break;
  case 'bar':bar=i;render();break;
  case 'pattern':cuePattern(i);break;
  case 'copy':open('Copy pattern '+(s.pattern+1),'<div class="grid">'+list(16,j=>btn('copyPattern:'+j,'P'+(j+1),'',j===s.pattern?'disabled':''))+'</div>');break;
  case 'copyPattern':if(confirm('Replace pattern '+(i+1)+' on all banks?')){s.lengths[i]=s.length;for(const p of s.pads){p.steps[i]=structuredClone(p.steps[s.pattern]);p.cycles[i]=p.cycles[s.pattern]}close();change()}break;
  case 'fill':open('Edit bar '+(bar+1),[1,2,4,8,0].map(n=>btn('stride:'+n,n?'Every '+n:'Clear')).join(' '));break;
  case 'stride':
   if(!take(slot()))return tell('Select a loaded pad');
   for(let j=bar*16;j<bar*16+16;j++){if(i&&j%i===0)pad().steps[s.pattern][j]={};else if(!i)delete pad().steps[s.pattern][j]}
   close();change();break;
  case 'undo':case 'redo':await travelHistory(a);break;
  case 'testStep':post('hit',{i:lockSlot,lock:lockRow[lockStep]});break;
  case 'clearLock':lockRow[lockStep]={};close();change();break;
  case 'mixPad':select(i);sound();break;
  case 'mute':s.pads[i].mute=!s.pads[i].mute;change();if(modal==='trackMenu')trackMenu();break;
  case 'solo':solos=solos.includes(i)?solos.filter(v=>v!==i):[...solos,i];change();if(modal==='trackMenu')trackMenu();break;
  case 'unmute':solos=[];s.pads.forEach(p=>p.mute=false);change();break;
  case 'sources':if(!recording)sources();else tell('Stop recording first');break;
  case 'enable':if(stream){disableInput();channel=0;post('source',{source,channel});sources()}else await enableInput();break;
  case 'hearClip':{
   if(preview){stopPreview();el.textContent='▶';break}
   listen(take(slot()),pad().slice);el.textContent='■';
   preview.onended=()=>{preview=null;el.textContent='▶'};break
  }
  case 'clipMore':clipOptions();break;
  case 'trimClip':case 'expandWave':editor(take(slot()),false,null,a==='expandWave');break;
  case 'startTake':close();capture('Take');break;
  case 'record':recording?finish():capture('Take');break;
  case 'resample':
   if(recording)finish();else{source='App mix';post('source',{source,channel});capture('Resample')}break;
  case 'freeze':recording?.bars?finish():capture('Freeze',s.bars);break;
  case 'skip':capture('Skip Back',s.bars);break;
  case 'seconds':close();capture('Skip Back');break;
  case 'samples':await samples();break;
  case 'zip':pick('.zip',false,soundsUI.importZip);break;
  case 'packMark':markedTakes.has(i)?markedTakes.delete(i):markedTakes.add(i);showMine();break;
  case 'packAll':for(const item of mineResults())markedTakes.add(item.id);showMine();break;
  case 'packNone':markedTakes.clear();showMine();break;
  case 'packMove':case 'packTag':{
   const move=a==='packMove',value=prompt(move?'Move to pack (blank for Unfiled)':'Add tags');
   if(value===null)break;
   for(const item of takes.filter(x=>markedTakes.has(x.id))){
    if(move)item.folder=value.trim().slice(0,100);
    else item.tags=[item.tags,value.trim()].filter(Boolean).join(' ').slice(0,100)
   }
   markedTakes.clear();save();showMine();break
  }
  case 'packExport':soundsUI.exportPack(markedTakes.size?takes.filter(x=>markedTakes.has(x.id)):mineResults());break;
  case 'labTake':soundsUI.labView(t);break;
  case 'sample':await soundsUI.audition(b);break;
  case 'use':await soundsUI.use(b);break;
  case 'star':s.favorites=s.favorites.includes(b)?s.favorites.filter(v=>v!==b):[...s.favorites,b];save();if(modal==='sampleInfo')soundsUI.menu();else soundsUI.show();break;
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
  case 'delete':if(confirm('Remove this take from this project and clear its pads?')){if(s.preview===i)s.preview=0;takes=takes.filter(x=>x!==t);s.pads.forEach((p,k)=>{if(p.take===i)setSlot(k,fresh())});change();takeList()}break;
  case 'sliceMenu':open(t.name,list(t.cuts.length,k=>btn('load:'+i+':'+k,'SL '+(k+1))));break;
  case 'place':placeTake(t);break;
  case 'load':if(!take(slot())||confirm('Replace sound on '+label(slot())+'?')){const {steps,cycles}=pad();assign(t,slot(),c==null?null:+c);Object.assign(pad(),{steps,cycles});close();change()}break;
  case 'stopPreview':stopWave();break;
  case 'import':pick('audio/*,.wav,.aif,.aiff,.m4a,.mp3',true,importAudio);break;
  case 'starter':await starter();takeList();break;
  case 'exportSession':await exportSession();break;
  case 'restoreSession':pick('.loomweb',false,restoreSession);break;
  case 'offlineSamples':await saveOfflineSamples(el);break;
  case 'midiwebOffline':midiwebOffline();break;
  case 'exportMidiwebOffline':await exportMidiwebOffline(el);break;
  default:if(modal==='edit'&&a!=='bankAdd')await editAction(a,b);else if(a==='bankAdd')await editAction(a,b);else await bankAction(a,i)
 }
}));
function cacheMessage(msg){cacheStatus=msg;if($('#cacheStatus'))$('#cacheStatus').textContent=msg}
async function offline(){
 if(window.travelSounds){cacheMessage('Offline HTML · '+Object.keys(window.travelSounds).length+' embedded sounds.');return}
 if(!navigator.serviceWorker){cacheMessage('This browser does not support offline app startup.');return}
 const registration=await navigator.serviceWorker.register('./sw.js');
 registration.update().catch(()=>{});
 await navigator.serviceWorker.ready;
 cacheMessage('App ready to open offline. Sample downloads are optional.')
}
async function saveOfflineSamples(button){
 function report(message){
  offlineSampleStatus=message;
  const status=$('#offlineSampleStatus');
  if(status)status.textContent=message
 }
 button.disabled=true;
 try{
  report('Preparing sample download…');
  const result=await soundsUI.cachePack('400-sound collection',false,(done,total)=>report('Checking '+done+' / '+total+' sounds…'));
  if(result)report(result.failed
   ? (result.total-result.failed)+' / '+result.total+' sounds saved. Retry online.'
   : result.total+' sounds available offline.');
  else report('A sample download is already running.')
 }catch(error){report(error.message)}
 finally{button.disabled=false}
}
function midiwebOffline(){
 const packs=[...new Set(catalog.map(sample=>sample.pack))].sort();
 open('Offline HTML for MIDIWeb',`<p>Keep the HTML in Files and open it in MIDIWeb from there, including offline. Export your Studio session or FM-1 projects separately.</p>
 <div class="panel stack">
 <label><input type="radio" name="offlineLibrary" value="empty" checked> App only</label><br>
 <label><input type="radio" name="offlineLibrary" value="collection"> 400-sound collection</label><br>
 <label><input type="radio" name="offlineLibrary" value="packs"> Selected packs</label>
 <details><summary>Choose packs</summary>${packs.map(pack=>`<label class="field"><span>${esc(pack)}</span><input type="checkbox" name="offlinePack" value="${esc(pack)}"></label>`).join('')}</details>
 </div>
 ${btn('exportMidiwebOffline','Download HTML','mint')}<p id="offlineExportStatus" role="status"></p>`,'midiwebOffline')
}

async function exportMidiwebOffline(button){
 const status=$('#offlineExportStatus');
 const mode=body.querySelector('[name="offlineLibrary"]:checked').value;
 const packs=new Set([...body.querySelectorAll('[name="offlinePack"]:checked')].map(input=>input.value));
 const clips=mode==='empty'?[]:catalog.filter(clip=>mode==='collection'?clip.travel:packs.has(clip.pack));
 if(mode!=='empty'&&!clips.length){status.textContent='Choose at least one available pack.';return}
 button.disabled=true;
 try{
  status.textContent='Preparing offline app…';
  const response=await fetch('./offline-template.html');
  if(!response.ok)throw Error('Open Web Studio online to download the app.');
  const template=await response.text();
  const marker='/* LOOM_'+'OFFLINE_LIBRARY */';
  const offset=template.indexOf(marker);
  if(offset<0)throw Error('Offline app unavailable. Reload Web Studio and try again.');
  const sounds={};
  let next=0,finished=0;
  async function includeSamples(){
   while(next<clips.length){
    const clip=clips[next++];
    const wav=await soundsUI.data(clip);
    sounds[clip.id]=await new Promise((resolve,reject)=>{
     const reader=new FileReader();
     reader.onload=()=>resolve(reader.result.split(',')[1]);
     reader.onerror=()=>reject(reader.error);
     reader.readAsDataURL(new Blob([wav],{type:'audio/wav'}))
    });
    status.textContent='Preparing sounds · '+(++finished)+' / '+clips.length
   }
  }
  await Promise.all(Array.from({length:3},includeSamples));
  const library=('window.travelCatalog='+JSON.stringify(clips)+';window.travelSounds='+JSON.stringify(sounds)+';').replaceAll('<','\\u003c');
  download('LOOM-8-Offline.html',new Blob([template.slice(0,offset),library,template.slice(offset+marker.length)],{type:'text/html'}),'text/html');
  status.textContent='Open LOOM-8-Offline.html from Downloads in Files with MIDIWeb.'
 }catch(error){status.textContent=error.message}
 finally{button.disabled=false}
}
async function init(){
 offline().catch(()=>cacheMessage('Offline app unavailable. Try again online.'));

 const pref=localStorage.getItem('loom-camera');
 if(cameraModes.some(([key])=>key===pref))cameraMode=pref;
 cameraEdges();
 const catalogReady=loadCatalog().catch(()=>[]);
 const stored=localStorage.getItem('loom-v1');
 const current=await db.get('projects',Number(localStorage.getItem('loom-current'))||0);
 if(current){s=model.extend(current.state);takes=await hydrate(current.clips);projectId=current.id}
 else{takes=(await db.all('takes')).filter(t=>t.id>0).reverse();if(stored)s=model.extend({...defaults(),...JSON.parse(stored)});projectId=await db.put('projects',snapshot());localStorage.setItem('loom-current',projectId)}
 s.target=0;s.layer=false;s.layout='Auto';
 catalog=await catalogReady;
 if(!catalog.length&&!window.travelSounds)tell('Sample catalog unavailable. Local projects still work. Open Samples to retry.');
 for(let i=0;i<64;i++)if(s.pads[i].take!=null&&!take(i))s.pads[i]=fresh();
 if(!current&&!stored&&takes.length&&!s.pads.some(p=>p.take))takes.slice(0,16).forEach((t,i)=>assign(t,i));
 if(!current&&!stored&&!takes.length)await prepareJam(s);
 baseline=snapshot();save();render();startJam();

}

// Immutable PCM lives once in takes. Projects, checkpoints and undo frames own their
// trim/cut metadata, so a duplicate can safely reuse the same recording.
let projectId,baseline,redo=[],writes=Promise.resolve(),pendingPreview=null,syncPreview=true;
function metadata(items){return items.map(({samples,...t})=>structuredClone(t))}
function snapshot(){return {state:structuredClone(s),clips:metadata(takes)}}
async function hydrate(clips){
 const loaded=new Map(takes.map(t=>[t.id,t.samples]));
 return Promise.all(clips.map(async t=>{
  const samples=loaded.get(t.id)??(await db.get('takes',t.id))?.samples;
  if(!samples)throw Error('Missing audio for '+t.name);
  return {...t,samples}
 }))
}
let writeTimer;
function save(commit=true,immediate=false){
 clearTimeout(writeTimer);
 if(!commit&&!immediate){writeTimer=setTimeout(()=>save(false,true),240);return}
 if(!projectId)return;
 const data=snapshot();
 if(commit){
  if(baseline&&JSON.stringify(data)!==JSON.stringify(baseline)){
   undo.push(baseline);if(undo.length>48)undo.shift();redo=[]
  }
  baseline=data
 }
 const id=projectId;
 writes=writes.catch(()=>{}).then(()=>db.put('projects',{...data,id,at:Date.now()}));
 writes.catch(()=>tell('Save failed · Export your session now'))
}
async function flush(){save();await writes}
function resetPlayback(){
 leaveJam();halt();bpm=0;release();post('panic');post('plan',{items:[]});post('gate',{value:1});
 resetSet();perfBank='FX';perfPage=0;hardwareXY=false;fx=0;point={x:.5,y:.8};
 gate=1;bar=0;solos=[];queued=queuedScene=null;partIndex=-1;launchTick=0;followBar=matrixFull=allScenes=false;loopSong=true;armed=live=progressOn=false;planMode='';linkedScene=-1;
 fxLatch=null;activeLoops.clear();soundsUI.reset();markedTakes.clear();laneIndex=0;progIndex=macroIndex=0;mixPage='App';arrPage='Steps'
}
async function switchProject(data,audioData){
 if(recording||running)throw Error('Stop before switching projects.');
 await flush();
 const next=audioData??await hydrate(data.clips);
 const id=data.id??await db.put('projects',{state:data.state,clips:data.clips,at:Date.now()});
 localStorage.setItem('loom-current',id);
 resetPlayback();post('project');projectId=id;takes=next;s=model.extend(structuredClone(data.state));
 s.target=0;s.layer=false;s.layout='Auto';undo=[];redo=[];baseline=snapshot();close();go(0);change();startJam()
}
async function travelHistory(dir){
 if(recording||running)return tell('Stop playback and recording to change history.');
 const stack=dir==='undo'?undo:redo,frame=stack.at(-1);
 if(!frame)return tell('Nothing to '+dir);
 const clips=await hydrate(frame.clips),page=bar,view=arrPage;
 (dir==='undo'?redo:undo).push(snapshot());stack.pop();resetPlayback();s=structuredClone(frame.state);takes=clips;
 bar=Math.min(page,Math.ceil(s.length/16)-1);arrPage=view;
 if(!hw.link)s.target=0;
 baseline=snapshot();close();change();startJam();tell(dir==='undo'?'Undone':'Redone')
}
const textField=(key,label,value)=>field(label,`<input data-set="${key}" maxlength="100" value="${esc(value||'')}">`);
const projectRow=(x,version=false)=>{
 const v=x.state,secs=Math.round(v.song.reduce((a,b)=>a+b.bars,0)*240/v.tempo);
 return `<div class="row panel">${btn((version?'version:':'openProject:')+x.id,esc(v.title)+'<small>'+v.tempo+' BPM · '+names[v.key]+' '+scales[v.scale]+(secs?' · '+Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0'):'')+' · '+new Date(x.at||Date.now()).toLocaleString()+'</small>',!version&&x.id===projectId?'mint grow':'grow')}${v.preview?btn('previewProject:'+x.id+':'+(version?'versions':'projects'),'▶'):''}</div>`
};
function projectTabs(fm) {
 return `<div class="row" aria-label="Project library">
  ${btn('studioProjects','Studio',fm?'grow':'grow mint')}
  ${btn('fmProjects','FM-1',fm?'grow mint':'grow')}
 </div>`
}

const slotButtons = action => list(3,k=>btn(action+':'+(k+1),'Slot '+(k+1),'grow'));
function fmRow(copy) {
 const {id,name,slot,at,tempo}=copy;
 return `<div class="panel stack fmCopy">
  <div class="row">
   <div class="grow"><b>${esc(name)}</b><small>${esc(tempo)} · Slot ${slot} · ${new Date(at).toLocaleString(undefined,{dateStyle:'short',timeStyle:'short'})}</small></div>
   ${copy.audio?btn('fmPreview:'+id,'▶ Preview','orange'):''}
   ${btn('fmLoad:'+id,'Load','mint')}
  </div>
  <details><summary>Manage</summary>
   <div class="row wrap">${!copy.automatic?btn('fmUpdate:'+id,'Update from FM-1'):''}${copy.audio?btn('fmAudio:'+id,'Download WAV'):''}${btn('fmRename:'+id,'Rename')}${btn('fmExport:'+id,'Export .loom8')}${btn('fmDelete:'+id,'Delete','orange')}</div>
  </details>
 </div>`
}

async function fmProjects() {
 stopPreview();
 const copies=(await db.all('images')).filter(x=>x.kind==='fmProject').reverse();
 const previous=copies.filter(x=>x.automatic);
 const saved=copies.filter(x=>!x.automatic);
 open('Projects',`${projectTabs(true)}
  <div class="panel stack">
   <div class="row"><h3>Save from FM-1</h3>${hw.link?btn('deviceEdit','Edit active project','orange'):btn('fmConnect','Connect','primary')}</div>
   ${hw.link?`<p>Stop and save on the FM-1, then choose a slot to copy.</p>
    <div class="row">${slotButtons('fmSave')}</div>`:'<p>Connect via USB to save or load a slot.</p>'}
  </div>
  <div class="row"><h3>In this browser</h3>${btn('fmImport','Import .loom8')}</div>
  ${saved.map(fmRow).join('')||'<p>Your saved FM-1 projects will appear here.</p>'}
  ${previous.length?`<details class="stack fmHistory"><summary>Previous slot contents (${previous.length})</summary>${previous.map(fmRow).join('')}</details>`:''}
  <p>All slots share one sample bank. Project copies exclude samples.</p>
  <div class="row">${btn('hardware','Sample bank','grow')}${btn('deviceFiles','Full backup','grow')}</div>`,'fmProjects')
}

function nameProject(title,value,saveCopy) {
 open(title,`<div class="panel stack">
  <input id="fmName" aria-label="Project name" maxlength="100" placeholder="Project name" value="${esc(value)}">
  <div class="row">${btn('fmProjects','Cancel')}<button id="fmSubmit" class="mint grow">Save</button></div>
 </div>`,'fmName');
 const input=$('#fmName'),submit=$('#fmSubmit');
 input.oninput=()=>{submit.disabled=!input.value.trim()};
 input.oninput();
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)submit.click()};
 submit.onclick=safe(async()=>{
  if(submit.disabled||busy)return;
  submit.disabled=true;
  try {await saveCopy(input.value.trim())} finally {submit.disabled=false}
 });
 input.focus();
 input.select()
}

async function renderProjectPreview(image,slot) {
 const base=new URL('./preview/',location.href);
 const portable=window.travelPreview;
 let wasm;
 if(portable)wasm=Uint8Array.from(atob(portable.wasm),c=>c.charCodeAt(0)).buffer;
 else{
  const response=await fetch(new URL('app.wasm',base),{signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('The preview engine could not be downloaded.');
  wasm=await response.arrayBuffer()
 }
 const url=portable?URL.createObjectURL(new Blob([portable.worker],{type:'text/javascript'})):new URL('worker.js',base);
 let worker,timer;
 try {
  worker=new Worker(url,portable?{}:{type:'module'});
  return await new Promise((resolve,reject)=>{
   timer=setTimeout(()=>reject(Error('Preview rendering timed out.')),90000);
   worker.onerror=()=>reject(Error('The preview engine could not start.'));
   worker.onmessage=({data})=>{
    if(data.error)reject(Error(data.error));
    else if(data.bytes)resolve(new Blob([data.bytes],{type:'audio/wav'}));
    else bankProgress(data.value)
   };
   worker.postMessage({wasm,image,slot:slot-1},[wasm])
  })
 }finally{
  clearTimeout(timer);
  worker?.terminate();
  if(portable)URL.revokeObjectURL(url)
 }
}

async function saveSlotWithPreview(slot,name,replace) {
 let previewError;
 await transfer(async()=>{
  const status=$('#body p');
  status.textContent='Reading saved FM-1 project…';
  const image=await deviceProtocol(readSlots);
  projectImage(image,slot);
  let audio;
  try {
   status.textContent='Reading the sample bank for the preview…';
   const bank=await L.readBank(hw.link,bankProgress);
   status.textContent='Rendering preview…';
   bankProgress(0);
   audio=await renderProjectPreview(PB.join(image,[{tag:'LSMP',data:bank||emptyImage()}]),slot)
  }catch(error){previewError=error.message}
  await storeSlot(image,slot,name,{audio,replace})
 },fmProjects);
 tell(previewError?'Project saved. Preview unavailable. '+previewError:'Saved '+name+' with preview')
}

async function playSlotPreview(copy,button) {
 const stop=fmPreviewId===copy.id;
 stopPreview();
 if(stop)return;
 const buffer=await ctx.decodeAudioData(await copy.audio.arrayBuffer());
 if(!button.isConnected||modal!=='fmProjects')return;
 stopPreview();
 const source=ctx.createBufferSource();
 source.buffer=buffer;
 source.connect(ctx.destination);
 source.onended=()=>{if(preview===source){preview=null;stopPreview()}};
 fmPreviewId=copy.id;
 button.textContent='■ Stop';
 preview=source;
 source.start()
}

async function storeSlot(image,slot,name,{automatic=false,metadata,audio,replace}={}) {
 const bytes=projectImage(image,slot);
 const tempo=projectSlots(bytes)[0].said;
 const record={kind:'fmProject',name,slot,tempo,bytes,automatic,at:Date.now(),metadata,audio};
 if(replace)record.id=replace;
 const id=await db.put('images',record);
 if(!sameBytes((await db.get('images',id))?.bytes,bytes))throw Error('Could not verify the saved project.');
}

async function readSlots(link) {
 const {image,flags}=await PB.backup(link);
 const parsed=PB.parse(image);
 if((flags|parsed.flags)&1)throw Error('Stop playback and save on the FM-1 first.');
 if(parsed.left)throw Error('The FM-1 could not read all slots.');
 return image
}

async function loadSlot(copy,slot) {
 const image=projectImage(copy.bytes,copy.slot,slot);
 if(!confirm(`Replace only FM-1 slot ${slot} with “${copy.name}”? Save any open edits on the FM-1 first. If slot ${slot} is occupied, a copy will be saved here first.`))return;
 await transfer(()=>deviceProtocol(async link=>{
  const before=await readSlots(link);
  if(projectSlots(before).some(p=>p.k+1===slot)){
   await storeSlot(before,slot,'Slot '+slot+' before '+copy.name,{automatic:true})
  }
  const status=$('#body p');
  status.setAttribute('role','status');
  status.textContent='Sending to slot '+slot+'…';
  const rc=await PB.restore(link,image,(action,p)=>{
   if(action==='ask')status.textContent='Slot '+slot+' · Press SEL on the FM-1 to confirm or HOME to cancel.';
   else bankProgress(p/100)
  });
  if(rc===4)throw Error('Check firmware support for single-project restore.');
  if(rc)throw Error(PB.ERRORS[rc]||'Restore failed '+rc);
 }),fmProjects);
 subscribe();
 tell('Loaded · Select slot '+slot+' on the FM-1 to play')
}

async function importSlots(file) {
 if(file.size>2e6)throw Error('Choose a standard FM-1 .loom8 file.');
 const {image,sections}=PB.split(new Uint8Array(await file.arrayBuffer()));
 if(sections.some(x=>x.tag==='LTAB'))throw Error('Choose a standard FM-1 project.');
 const slots=projectSlots(image);
 if(!slots.length)throw Error('No projects in this file.');
 const select=slot=>nameProject('Import slot '+slot,file.name.replace(/\.loom8$/i,''),async name=>{
  const metadata=sections.find(x=>x.tag==='LPRJ')?.data;
  await storeSlot(image,slot,name,{metadata:metadata?.slice()});
  await fmProjects()
 });
 if(slots.length===1)return select(slots[0].k+1);
 open('Import one project',`<div class="stack">${slots.map(p=>`<button data-slot="${p.k+1}">Slot ${p.k+1} · ${esc(p.said)}</button>`).join('')}</div>
 ${btn('fmProjects','Cancel')}`,'fmImport');
 for(const el of body.querySelectorAll('[data-slot]'))el.onclick=()=>select(+el.dataset.slot)
}

async function manageSlot(action,id,target,button) {
 const copy=await db.get('images',id);
 if(copy?.kind!=='fmProject')throw Error('Reopen Projects to refresh your library.');
 switch(action){
  case 'fmPreview':return playSlotPreview(copy,button);
  case 'fmAudio':return download(copy.name+' preview.wav',copy.audio,'audio/wav');
  case 'fmUpdate':
   stopPreview();
   if(!hw.link)await connect();
   if(!hw.link)return;
   open('Update '+copy.name,`<div class="panel stack">
    <p>Stop and save on the FM-1. Choose the source slot to refresh this copy and its preview.</p>
    <div class="row">${slotButtons('fmRefresh:'+id)}</div></div>${btn('fmProjects','Cancel')}`,'fmRefresh');
   break;
  case 'fmRefresh':return saveSlotWithPreview(target,copy.name,id);
  case 'fmLoad':
   stopPreview();
   if(!hw.link)await connect();
   if(!hw.link)return;
   open('Load to FM-1',`<div class="panel stack fmCopy"><h3>${esc(copy.name)}</h3>
    <p>Choose the slot to replace. The other two slots, presets and samples stay as they are.</p>
    <div class="row">${slotButtons('fmTarget:'+id)}</div></div>${btn('fmProjects','Cancel')}`,'fmTarget');
   break;
  case 'fmTarget':return loadSlot(copy,target);
  case 'fmRename':return nameProject('Rename project',copy.name,async name=>{
   await db.put('images',{...copy,name,automatic:false});
   await fmProjects()
  });
  case 'fmDelete':
   if(confirm('Delete “'+copy.name+'” from this browser?')){
    await db.del('images',id);
    await fmProjects()
   }
   break;
  case 'fmExport':{
   const data=copy.metadata??new TextEncoder().encode(JSON.stringify({from:copy.slot,samples:[]}));
   download(copy.name+'.loom8',PB.join(projectImage(copy.bytes,copy.slot),[{tag:'LPRJ',data}]));
   break
  }
 }
}

async function projects(){
 await flush();
 const all=await db.all('projects'),versions=(await db.all('versions')).reverse().filter(v=>v.owner===projectId);
 open('Projects',`${projectTabs(false)}<div class="panel">${textField('title','Project',s.title)}${textField('memo','Notes',s.memo)}
 ${field('Preview',choose('preview',[[0,'Choose take'],...takes.map(t=>[t.id,t.name])],s.preview||0))}
 <div class="row">${btn('newProject','New','primary')}${btn('duplicate','Duplicate')}${btn('checkpoint','Save version')}</div></div>
 <div class="row">${btn('exportSession','Export session','grow')}${btn('restoreSession','Import session','grow')}</div>
 <h3>On this device</h3>${all.reverse().map(x=>projectRow(x)).join('')}
 <h3>Versions · Open as copy</h3>${versions.map(x=>projectRow(x,true)).join('')||'<p>Save a version before trying a new arrangement.</p>'}
 <p>Changes save in this browser. Export before clearing website data. Undo affects the app only.</p>`,'projects')
}
function statusLine(){
 const el=$('#project');if(!el)return;
 el.classList.toggle('armed',armed);
 const h=harmony(),scene=hw.link&&linkedScene>=0&&s.followScene&&planMode!=='Song'?linkedScene:s.scene;
 el.innerHTML='<span class="ell">'+esc(s.title)+'</span><span>'+names[h.key]+' '+scales[h.scale]+' · S'+(scene+1)+' · Bar '+(tick<0?1:Math.floor(tick/16)+1)+' · '+(hw.link?'T'+active:'App')+(armed?' • MIDI':'')+(live?' • REC':'')+'</span>'
}
// Use the upstream project protocol on the same pair as the bank transport.
// The device requires its own confirmation for a settings restore.
async function deviceFiles(){
 const copies=(await db.all('images')).filter(x=>x.safety).reverse();
 open('Full backup',`${btn('fmProjects','‹ FM-1 projects')}<p>Save and stop the FM-1 first. Backups contain all project slots, presets and the sample bank of a standard FM-1.</p>
 ${btn('captureDevice','Back up and attach','primary')} ${btn('attachDevice','Attach .loom8')}
 ${s.image?`<h3>Attached to ${esc(s.title)}</h3>${btn('saveDevice','Download .loom8')} ${btn('restoreDevice','Restore projects & presets')} ${btn('restoreSamples','Restore bank')}`:''}
 ${copies.length?'<h3>Pre-restore copies</h3>'+copies.map(x=>btn('safety:'+x.id,new Date(x.at).toLocaleString())).join(' '):''}
 <p>Loading an app project never writes flash. Restore projects first, reconnect after reboot, then restore samples separately.</p>`,'device')
}
async function deviceProtocol(fn){
 const link=hw.link,previous=link.input.onmidimessage,queue=[];
 let wake;
 link.input.onmidimessage=e=>{if(e.data[0]===240){queue.push(Array.from(e.data));wake?.()}};
 try{return await fn({get lost(){return link.input.state==='disconnected'||link.output.state==='disconnected'},
  drain(){queue.length=0},send(data){link.output.send(data);return true},
  async read(ms){if(!queue.length)await new Promise(r=>{const timer=setTimeout(r,ms);wake=()=>{clearTimeout(timer);r()}});wake=null;return queue.shift()}
 })}finally{if(hw.link===link)link.input.onmidimessage=previous}
}
function emptyImage(){
 const data=new Uint8Array(L.BANK_HDR),d=new DataView(data.buffer);
 d.setUint32(0,0x504d534c,true);d.setUint16(4,3,true);d.setUint32(16,204800,true);return data
}
async function captureDevice(){
 const {image}=await deviceProtocol(link=>PB.backup(link));
 const bank=await L.readBank(hw.link,bankProgress);
 return PB.join(image,[{tag:'LSMP',data:bank||emptyImage()}])
}
function checkDevice(bytes){
 const {image,sections}=PB.split(bytes);
 const {objs,left}=PB.parse(image);
 if(left||objs.length!==(image[4]===2?24:22)||objs.some((o,i)=>o.obj!==i+1)||sections.length>1)throw Error('Use a complete three-project FM-1 backup.');
 if(sections.some(x=>x.tag!=='LSMP'))throw Error('Use a full standard FM-1 backup.');
 for(const x of sections)if(!sameBytes(x.data,emptyImage()))validBank(x.data)
}
async function attachDevice(bytes){
 checkDevice(bytes);s.image=await db.put('images',{bytes,at:Date.now()});await flush()
}
async function restoreDevice(bytes){
 checkDevice(bytes);const {image}=PB.split(bytes);
 if(!confirm('Replace ALL FM-1 projects and presets? A safety copy will download first. Confirm on the FM-1 when prompted.'))return;
 await transfer(async()=>{
  const before=await captureDevice();checkDevice(before);
  await db.put('images',{bytes:before,at:Date.now(),safety:true});download('Before-'+Date.now()+'.loom8',before);
  const rc=await deviceProtocol(link=>PB.restore(link,image,(action,p)=>action==='ask'?tell('Confirm on FM-1'):bankProgress(p/100)));
  if(rc)throw Error(PB.ERRORS[rc]||'Restore failed '+rc);
  hw.readOk=false;tell('Check RESTORED on FM-1 and restart it.')
 },deviceFiles)
}
let activeLoops=new Set(),sceneEditIndex=0,arrPage='Steps',localStep=0,tick=-1,lastStep=0,live=false,queued=null,planMode='',linkedScene=-1,anticipated=-1,fxLatch=null;
const patterns=()=>nums(0,15,n=>'Pattern '+(n+1));
const sceneNames=()=>s.scenes.map((x,i)=>[i,(i+1)+' · '+x.name]);
const strip=(key,items,val)=>'<div class="strip">'+items.map(n=>btn(key+':'+n,n,n===val?'mint':'')).join('')+'</div>';
const arrangeNav=()=>'<div class="row arrangeNav">'+['Steps','Scenes','Song','Automation'].map(page=>btn('arr:'+page,page,page===arrPage?'mint':'')).join('')+btn('deviceEdit','FM-1 ↗','orange','aria-label="FM-1 project editor"')+'</div>';
function arrange(){return arrPage==='Steps'?seq():arrangeNav()+(arrPage==='Scenes'?scenes():arrPage==='Song'?song():automation())}
function launcher(){
 return '<div class="grid launcher">'+s.scenes.map((c,i)=>btn('launch:'+i,'<b>'+(i+1)+'</b><small>'+esc(c.name)+'</small>',i===s.scene?'current':'','style="--tone:'+colors[c.color]+'"')).join('')+'</div>'
}
let allScenes=false,queuedScene=null,launchTick=0,partIndex=-1,loopSong=true;
function sceneUsed(i){
 const c=s.scenes[i];
 return c.saved||c.mix||c.fx||c.name!=='Scene '+(i+1)||c.pattern!==i%16||c.color!==i%4||
  c.bars!==4||!c.restart||s.song.some(p=>p.scene===i)||s.macros.some(m=>m.scene===i+1)
}
function scenePreview(c){
 const rows=s.pads.filter(p=>p.take&&Object.keys(p.steps[c.pattern]).length).slice(0,4);
 return '<div class="scenePreview">'+list(4,j=>{
  const p=rows[j],buckets=new Set();
  if(p){
   const length=p.cycles[c.pattern]||s.lengths[c.pattern];
   for(const step of Object.keys(p.steps[c.pattern]))buckets.add(Math.floor(step*16/length))
  }
  return '<div>'+list(16,k=>'<i class="'+(buckets.has(k)?'hit':'')+'"></i>')+'</div>'
 })+'</div>'
}
function createScene(copy){
 const available=(_,j)=>j!==s.scene&&j!==queuedScene&&!sceneUsed(j);
 const empty=s.scenes.findIndex((c,j)=>available(c,j)&&!s.pads.some(p=>Object.keys(p.steps[c.pattern]).length));
 const dest=empty<0?s.scenes.findIndex(available):empty;
 if(dest<0)return tell('All 32 scenes are in use');
 const c=copy?structuredClone(s.scenes[s.scene]):model.programs()[dest];
 c.saved=true;
 if(copy)c.name+=' copy';
 else{c.pattern=s.pattern;c.bars=s.length/16}
 stopPlan();s.scenes[dest]=c;arrPage='Scenes';change();
 sceneEdit(dest)
}
function scenes(){
 const c=s.scenes[s.scene];
 const cards=s.scenes.map((item,i)=>{
  if(!allScenes&&i>3&&i!==s.scene&&i!==queuedScene&&!sceneUsed(i)&&!(i<16&&s.pads.some(p=>Object.keys(p.steps[item.pattern]).length)))return '';
  const state=i===queuedScene?'queued':i===s.scene?'current':'';
  return btn('launch:'+i,'<b class="ell">'+(i+1)+' · '+esc(item.name)+'</b>'+scenePreview(item)+
   '<small>P'+(item.pattern+1)+' · '+item.bars+' bars'+(item.mix?' · Mix':'')+(state==='queued'?' · Next':'')+'</small>',
   'sceneCard '+state,'style="--tone:'+colors[item.color]+'"')
 }).join('');
 return `<div class="row"><b class="ell grow">S${s.scene+1} · ${esc(c.name)}</b>${btn('sceneEdit','Edit')}${btn('duplicateScene','Duplicate')}${btn('snapshot','Capture mix','orange')}</div>
 <div class="row">${btn('newScene','+ From P'+(s.pattern+1),'grow')}${btn('allScenes',allScenes?'Compact':'All 32')}${btn('arrMidi','MIDI out',armed?'on':'','aria-label="MIDI output and scene follow"')}</div>
 <div class="grid sceneGrid">${cards}</div>`
}
function sceneEdit(index=s.scene){
 const c=s.scenes[index];sceneEditIndex=index;
 open('Scene '+(index+1),textField('scene.name','Name',c.name)+field('Pattern',choose('scene.pattern',patterns(),c.pattern))+field('Bars',choose('scene.bars',nums(1,64),c.bars))+field('Color',choose('scene.color',nums(0,3,n=>['Amber','Mint','Blue','Lilac'][n]),c.color))+check('scene.restart','Restart pattern',c.restart)+
 '<div class="row wrap">'+btn('activateScene','Launch','mint')+btn('addEdited','+ To song')+btn('clearMix','Forget mix snapshot')+btn('resetScene','Reset scene','orange')+'</div>','scene')
}
function cuePattern(pattern){queueCue({pattern,restart:true})}
function queueCue(c){
 partIndex=-1;planMode='';post('plan',{items:[]});queued=c.pattern;queuedScene=c.scene??null;post('cue',c);if(running){if(tab===3)updatePerformance();else render();tell('Next bar · P'+(c.pattern+1))}
}
function sceneCue(i){return {...s.scenes[i],scene:i}}
function requestScene(i){
 if(!armed||!hw.link)return;
 if(!model.midiChannel(tracks,11))return tell('Channel 11 is assigned to a track');
 send([202,i])
}
function launchScene(i){
 if(pendingDrop?.scene!==i)pendingDrop=null;
 queuedScene=i;updatePerformance();
 if(armed&&hw.link&&s.followScene&&linkedScene!==i&&model.midiChannel(tracks,11)){requestScene(i);return tell('Waiting for FM-1 · S'+(i+1))}
 requestScene(i);queueCue(sceneCue(i))
}
function receiveScene(i){
 if(i<0||i>31||linkedScene===i)return;
 linkedScene=i;statusLine();if(anticipated===i)return;
 if(s.followScene&&planMode!=='Song'){
  queuedScene=i;updatePerformance();
  const justLanded=running&&tick>=0&&tick%16===0&&performance.now()-lastStep<125;
  if(justLanded)tell('Scene received after beat · aligned from next step');
  planMode='';post('plan',{items:[]});post('cue',{...sceneCue(i),followed:true,now:justLanded,late:justLanded})
 }
}
function land(c,at=tick){
 queuedScene=null;launchTick=at;partIndex=c.index??-1;
 queued=null;s.pattern=c.pattern;s.length=s.lengths[s.pattern];bar=0;
 if(c.scene!=null){
  s.scene=c.scene;
  if(c.mix)c.mix.forEach(([mute,level,auto],i)=>Object.assign(s.pads[i],{mute,level,auto}));
  if(c.fx){
   restoreCC(xyBefore);hardwareXY=false;
   fxLatch=c.fx.name?c.fx:null;pinned=!!fxLatch;
   if(fxLatch){fx=Math.max(0,effects.indexOf(c.fx.name));point={x:c.fx.x,y:c.fx.y}}
  }
  if(pendingDrop?.scene===s.scene)triggerMacro(pendingDrop.x);
  pendingDrop=null;
  updatePerformance()
 }
 if(!planMode)save(false);
 statusLine();
 if(tab===2&&arrPage==='Song'&&planMode==='Song'){
  main.querySelector('.activePart')?.classList.remove('activePart');
  main.querySelector('[data-part="'+partIndex+'"]')?.classList.add('activePart')
 }else if(tab===2&&arrPage!=='Automation'||tab===4&&mixPage==='App')render();
 if(modal==='launcher')showLauncher()
}
const songBars=()=>s.song.reduce((a,x)=>a+x.bars,0);
function song(){
 const total=songBars(),secs=Math.round(total*240/(bpm||s.tempo));
 const timeline=s.song.map((x,i)=>{
  const c=s.scenes[x.scene];
  return btn('jump:'+i,esc(c.name),'ell','style="flex:'+x.bars+';background:'+colors[c.color]+'" aria-label="Jump to part '+(i+1)+'"')
 }).join('');
 const rows=s.song.map((x,i)=>{
  const c=s.scenes[x.scene];
  return `<div class="songPart row ${planMode==='Song'&&i===partIndex?'activePart':''}" style="--tone:${colors[c.color]}" data-part="${i}">
   <button class="grab" data-grab="${i}" aria-label="Move part ${i+1}">≡</button>
   ${btn('jump:'+i,'▶ '+(i+1)+' · '+esc(c.name),'grow ell')}
   <button class="sizePart" data-size="${i}" data-do="partMenu:${i}" aria-label="Length of part ${i+1}">${x.bars} bars ↔</button>
   ${btn('partMenu:'+i,'Edit','','aria-label="Edit part '+(i+1)+'"')}
  </div>`
 }).join('');
 return `<div class="row"><h3>Song · ${total} bars</h3><b>${Math.floor(secs/60)}:${String(secs%60).padStart(2,'0')}</b>${btn('arrMidi','MIDI out',armed?'on':'','aria-label="MIDI output and scene follow"')}</div>
 ${total?'<div class="timeline">'+timeline+'<i id="songHead" hidden></i></div>':''}
 <div class="row">${btn('plan:Song',planMode==='Song'&&running?'Stop song':'▶ Play song','primary grow',total?'':'disabled')}${btn('songLoop',loopSong?'Loop on':'Once',loopSong?'mint':'')}</div>
 ${rows}
 <div class="row">${choose('addScene',[[-1,'+ Add scene'],...sceneNames()],-1)}${btn('addPart','+ Current')}</div>
 <details class="fineEdit stack" ${s.chain.length||planMode==='Chain'?'open':''}><summary>Pattern chain</summary>
 <div class="row wrap">${s.chain.map((p,i)=>btn('delChain:'+i,'P'+(p+1)+' ×')).join('')}</div>
 <div class="row">${choose('append',[[-1,'+ Add pattern'],...patterns()],-1)}${btn('plan:Chain',planMode==='Chain'?'Stop chain':'Loop chain','mint')}</div></details>`
}
function partMenu(i){
 const x=s.song[i];
 open('Part '+(i+1),field('Scene',choose('part.'+i,sceneNames(),x.scene))+field('Bars',choose('duration.'+i,nums(1,64),x.bars))+
 '<div class="row wrap">'+btn('upPart:'+i,'↑ Up')+btn('downPart:'+i,'↓ Down')+btn('copyPart:'+i,'Duplicate')+btn('delPart:'+i,'Delete','orange')+'</div>','part')
}
function movePart(i,to){
 if(to<0||to>=s.song.length||i===to)return;
 stopPlan();s.song.splice(to,0,...s.song.splice(i,1));change()
}
main.addEventListener('pointerdown',e=>{
 const handle=e.target.closest('[data-grab],[data-size]');
 if(!handle)return;
 const resize=handle.dataset.size!=null;
 const i=+(handle.dataset.size??handle.dataset.grab),row=handle.closest('.songPart');
 const initial=s.song[i].bars;
 let target=i,bars=initial;
 handle.setPointerCapture(e.pointerId);
 handle.onpointermove=ev=>{
  if(resize){
   bars=clamp(initial+Math.round((ev.clientX-e.clientX)/12),1,64);
   handle.textContent=bars+' bars ↔'
  }else{
   const next=document.elementFromPoint(ev.clientX,ev.clientY)?.closest('.songPart');
   if(next){
    target=+next.dataset.part;
    main.querySelector('.dropPart')?.classList.remove('dropPart');
    next.classList.add('dropPart')
   }
   const rect=main.getBoundingClientRect();
   if(ev.clientY>rect.bottom-40)main.scrollTop+=14;
   if(ev.clientY<rect.top+40)main.scrollTop-=14
  }
 };
 handle.onpointerup=handle.onpointercancel=ev=>{
  handle.onpointermove=handle.onpointerup=handle.onpointercancel=null;
  main.querySelector('.dropPart')?.classList.remove('dropPart');
  if(ev.type==='pointercancel'||!row.isConnected){if(resize)handle.textContent=initial+' bars ↔';return}
  if(!resize)movePart(i,target);
  else if(bars!==initial){stopPlan();s.song[i].bars=bars;change()}
 }
});
function stopPlan(){
 if(planMode){planMode='';partIndex=-1;post('plan',{items:[]})}
}
function setPlan(mode,first=0){
 const songMode=mode==='Song';
 const items=songMode?s.song.map((x,index)=>({...sceneCue(x.scene),bars:x.bars,index})):s.chain.map(pattern=>({pattern,bars:s.lengths[pattern]/16}));
 if(!items.length)return;
 queuedScene=queued=null;
 planMode=mode;partIndex=-1;
 post('plan',{items,first,once:songMode&&!loopSong});
 if(songMode)requestScene(items[first].scene);
 if(!gate){gate=1;post('gate',{value:1})}
 if(!running){
  if(ext())tell('Queued · Press PLAY on FM-1');
  else{running=true;post('play')}
 }
 render()
}
function recordHit(i,velocity,key){
 if(!live||!running||pos<0||!take(i))return;
 const frac=clamp((performance.now()-lastStep)*(bpm||s.tempo)/15000,0,1);
 const p=s.pads[i],k=(localStep+Math.round(frac))%(p.cycles[s.pattern]||s.length);
 p.steps[s.pattern][k]={velocity,micro:Math.round((frac-Math.round(frac))*90),pitch:key==null?0:clamp(key-take(i).root,-36,36)};
 change(false)
}
function stepOptions(){
 open('Pattern '+(s.pattern+1),field('Length',choose('length',nums(1,16).map(([v])=>[16*v,16*v+' steps']),s.length))+
 btn('copy','Copy to…')+' '+btn('variations','Variation tools')+' '+btn('samples','Library')+range('swing','Swing %',s.swing,0,45)+field(label(slot())+' steps',choose('cycle',[[0,'Pattern length'],...nums(1,s.length)],pad().cycles[s.pattern]))+
 btn('quantize','Quantize recorded timing')+' '+btn('live',live?'Stop pad REC':'Arm pad REC')+'<p>Record app pads or keys during playback. Quantize removes timing offsets for the selected pad.</p>','optionsSteps')
}
let rollBase=0;
function roll(){
 if(!take(slot()))return tell('Select a loaded pad');
 const row=pad().steps[s.pattern],start=16*bar;
 open('Piano roll · '+label(slot()),`<div class="row">${btn('octRoll:-12','− Oct')}${choose('page',nums(0,s.length/16-1,n=>'Bar '+(n+1)),bar)}${btn('octRoll:12','+ Oct')}</div>
 <div class="piano">${list(13,j=>{const pitch=rollBase+12-j;return '<div class="line"><small>'+L.noteName(take(slot()).root+pitch)+'</small>'+list(16,k=>btn('pitchStep:'+(k+start)+':'+pitch,'',row[start+k]&&(row[start+k].pitch||0)===pitch?'mint':''))+'</div>'})}</div><p>One note per step. Tap again to remove.</p>`,'roll')
}
function showLauncher(){open('Scene launcher',check('arm','Send to FM-1',armed)+launcher(),'launcher')}

// Logical strip IDs use the firmware's routing table, not a hard-coded channel.
let mixPage='App',mixValues={},armed=false,stripId=1,readTimer,laneIndex=0,grid=1,shape='Linear',low=0,high=127;
const trackCC=[[7,'Level'],[10,'Pan'],[9,'Mute'],[91,'FX I'],[93,'FX II'],[74,'Cutoff'],[71,'Resonance'],[73,'Attack'],[75,'Decay'],[72,'Release'],[5,'Portamento'],[1,'LFO amount'],[76,'LFO rate'],[94,'Insert I'],[95,'Insert II']];
const masterCC=[[7,'Master'],[16,'Low'],[17,'Mid'],[18,'High'],[19,'Drive'],[20,'Effect'],[21,'Knob 1'],[22,'Knob 2'],[29,'Knob 3'],[23,'FX mix'],[24,'Drums'],[25,'Melodic'],[26,'Compressor'],[27,'Pump'],[28,'Release'],[30,'Drum filter'],[31,'Melodic filter'],[74,'Filter'],[71,'Resonance']];
const fxCC=[[7,'Return'],[16,'Knob 1'],[17,'Knob 2'],[18,'Knob 3'],[74,'Lowpass'],[75,'Highpass']];
const strips=()=>nums(1,11,n=>n===11?'Master':n>=9?'FX '+(n===9?'I':'II'):'T'+n+' '+(engines[tracks[n-1]?.engine]||''));
function params(id){
 const engine=tracks[id-1]?.engine;
 if(id===11)return masterCC;
 if(id>8)return id===9?[...fxCC,[93,'FX II']]:fxCC;
 if(engine===9)return [[9,'Mute']];
 if(engine===8)return [...trackCC.slice(0,5),[74,'High cut'],[71,'Low cut'],...trackCC.slice(-2),...kit.flatMap((n,i)=>[[102+i,n+' level'],[80+i,n+' pan'],[16+i,n+' mute']])];
 return trackCC
}
function readMix(){
 clearInterval(readTimer);let id=1;
 readTimer=setInterval(()=>{
  if(!hw.link||busy||id>11){clearInterval(readTimer);return}
  send([...header,8,id++,247])
 },45)
}
function feedbackCC(id,cc,v){
 const key=id+'.'+cc;mixValues[key]=v;if(tab===3&&cc===9)updateMutes();
 for(const el of $$('[data-set="cc.'+key+'"]')){
  if(el.matches(':active'))continue;
  if(el.type==='checkbox')el.checked=v>=64;
  else{el.value=v;el.nextElementSibling.textContent=v}
 }
}
function setCC(id,cc,v,manual=false){
 const key=id+'.'+cc,ch=model.midiChannel(tracks,id);
 if(!params(id).some(([n])=>n===cc))return;
 v=clamp(Math.round(v),0,127);
 if(manual)s.mixer[key]=v;
 if(!armed||!hw.link)return;
 if(!ch){if(manual)tell('Shared MIDI channel · Assign distinct channels first');return}
 send([175+ch,cc,v]);feedbackCC(id,cc,v)
}
const mixNav=()=>strip('mixPage',['App','Levels','Sends','Track','Drums','FX','Master'],mixPage);
function fader(id,cc,title,vertical=false){
 const key=id+'.'+cc,value=(armed?mixValues[key]:s.mixer[key])??mixValues[key]??s.mixer[key];
 const k='cc.'+key;
 if(cc===9||id<=8&&cc>=16&&cc<27)return check(k,title+(value==null?' ?':''),value>=64);
 const input=range(k,title,value??64,0,127).replace('<output>64</output>',value==null?'<output>—</output>':'<output>64</output>');
 return vertical?'<div class="channel">'+input+check('cc.'+id+'.9','M',((armed?mixValues:s.mixer)[id+'.9']??mixValues[id+'.9'])>=64)+'</div>':input
}
function mixer(){
 const head=mixNav()+check('arm','Send MIDI to FM-1',armed)+
 '<div class="row">'+btn('readMix','Read FM-1')+btn('storeMix','Capture')+btn('recallMix','Recall')+'</div><small>CC IN absolute · — unknown · M = scene mute</small>';
 if(mixPage==='Levels')return head+'<div class="strips">'+list(8,i=>tracks[i]?.engine===9?check('cc.'+(i+1)+'.9','T'+(i+1)+' M',mixValues[(i+1)+'.9']>=64):fader(i+1,7,'T'+(i+1),true))+'</div>';
 if(mixPage==='Sends')return head+list(8,i=>tracks[i]?.engine===9?'':'<div class="panel">'+fader(i+1,91,'T'+(i+1)+' · I')+fader(i+1,93,'T'+(i+1)+' · II')+'</div>');
 if(mixPage==='Master'||mixPage==='FX')return head+(mixPage==='FX'?[9,10]:[11]).map(id=>'<div class="panel"><h3>'+strips()[id-1][1]+'</h3>'+params(id).map(([cc,title])=>fader(id,cc,title)).join('')+'</div>').join('');
 const drum=mixPage==='Drums';
 return head+field('Track',choose('stripId',strips().slice(0,8),stripId))+
 (drum&&tracks.length&&tracks[stripId-1].engine!==8?'<p>Choose a Kit track.</p>':'<div class="panel">'+(drum?kit.map((name,i)=>fader(stripId,102+i,name)+fader(stripId,80+i,'Pan')+fader(stripId,16+i,'Mute')).join(''):params(stripId).slice(0,15).map(([cc,title])=>fader(stripId,cc,title)).join(''))+'</div>')
}
const lane=()=>s.lanes[laneIndex];
function routing(x,prefix){
 return '<div class="row">'+choose(prefix+'Track',strips(),x.track)+choose(prefix+'CC',params(x.track),x.cc)+'</div>'
}
function automation(){
 const l=lane();
 const names=s.lanes.map((x,i)=>[i,(i+1)+' · '+strips()[x.track-1][1]+' / '+(params(x.track).find(([cc])=>cc===x.cc)?.[1]||'CC '+x.cc)]);
 return '<div class="row">'+(l?choose('laneIndex',names,laneIndex):'')+btn('addLane','+ Lane','mint')+btn('arrMidi','MIDI out',armed?'on':'','aria-label="MIDI output and scene follow"')+'</div>'+
 (s.lanes.length>1?'<div class="strip">'+s.lanes.map((x,i)=>btn('laneToggle:'+i,(i+1)+(x.on?' On':' Off'),x.on?'mint':'')).join('')+'</div>':'')+
 (l?`${routing(l,'lane')}<div class="row">${choose('laneBars',[1,2,4,8,16].map(n=>[n,n+' bars']),l.bars)}${choose('gridSize',[[1,'1/16'],[2,'1/8'],[4,'1/4'],[16,'Bar']],grid)}${check('laneOn','On',l.on)}</div>
 <svg id="curve" viewBox="0 0 512 150" preserveAspectRatio="none"><path stroke="var(--in)" d="${list(15,i=>'M'+32*(i+1)+' 0v150')}"/><polyline fill="none" stroke="var(--o)" stroke-width="3" points="${points(l)}"/><rect id="laneHead" width="2" height="150" fill="var(--ink)"/></svg>
 <div class="strip">${['Linear','Exponential','Sine','Steps','Random'].map((v,i)=>btn('preset:'+v,['╱','◞','∿','⌝','⤨'][i]+' '+v,shape===v?'orange':'')).join('')}</div>
 <div class="row">${choose('shape',['Linear','Exponential','Sine','Steps','Random'],shape)}${btn('draw','Apply curve','orange')}${btn('removeLane','Delete')}</div>
 ${range('low','From',low,0,127)}${range('high','To',high,0,127)}`:'<p>Add a lane to control a track, FX or the master on each sixteenth.</p>')
}
const points=l=>l.values.map((v,i)=>512*i/(l.values.length-1)+','+(147-v*144/127)).join(' ');
document.addEventListener('pointerdown',e=>{
 const el=e.target.closest('#curve');if(!el)return;
 const l=lane(),r=el.getBoundingClientRect();let old,prior;
 el.setPointerCapture(e.pointerId);
 const draw=ev=>{
  const ix=Math.floor(clamp((ev.clientX-r.left)/r.width,0,.9999)*l.values.length/grid);
  const y=Math.round(127*clamp(1-(ev.clientY-r.top)/r.height,0,1));
  old??=ix;prior??=y;
  for(let i=Math.min(ix,old);i<=Math.max(ix,old);i++)l.values.fill(ix===old?y:Math.round(prior+(y-prior)*(i-old)/(ix-old)),i*grid,(i+1)*grid);
  old=ix;prior=y;el.querySelector('polyline').setAttribute('points',points(l))
 };
 draw(e);el.onpointermove=draw;el.onlostpointercapture=()=>{el.onpointermove=null;save()}
});
let macroIndex=0;
const activeMacros=new Map(),macro=()=>s.macros[macroIndex];
function macros(){
 const x=macro();
 open('Performance macros',`<div class="row">${x?choose('macroIndex',s.macros.map((m,i)=>[i,m.name]),macroIndex):''}${btn('newMacro','+ Macro','mint')}</div>
 ${btn('addPresets','Add missing presets')} ${x?btn('moveMacro:-1','← Earlier')+' '+btn('moveMacro:1','Later →'):''}
 <p>Drop cues the next scene unless a scene is chosen. Reset restores pre-ramp values. MIDI presets assume drums on T1 and bass on T2.</p>
 ${check('arm','Send MIDI to FM-1',armed)}${!x?'<p>Create an FX gesture or combine multiple MIDI controls.</p>':textField('macro.name','Name',x.name)+field('Mode',choose('macro.mode',['Hold','Toggle','Ramp','Trigger'],x.mode))+
 field('Gesture',choose('macro.action',x.mode==='Trigger'?['Normal','Drop','Reset']:['Normal','Build','Break'],x.action||'Normal'))+
 (x.mode==='Ramp'?field('Duration',choose('macro.bars',nums(1,16,n=>n+' bars'),x.bars)):'')+
 field('App mix',choose('macro.fx',[[0,'Dry'],...effects.map((n,i)=>[i+1,n])],x.fx))+field('Launch',choose('macro.scene',[[0,'No scene'],...sceneNames().map(([i,n])=>[i+1,n])],x.scene))+
 x.moves.map((m,i)=>'<div class="panel">'+routing(m,'move'+i)+range('from.'+i,'From',m.from,0,127)+range('to.'+i,'To',m.to,0,127)+btn('delMove:'+i,'Remove')+'</div>').join('')+btn('newMove','+ MIDI control')+' '+btn('delMacro','Delete macro')}`,'macros')
}
// Mixer history is local to this connection, never exported.
const rampBefore=new Map();
let pendingDrop=null;
function resetSet(){
 stopMacros();dry();restoreCC(rampBefore);pendingDrop=null
}
function triggerMacro(x){
 if(x.action==='Reset'||x.action==='Drop')resetSet();
 for(const v of x.moves)setCC(v.track,v.cc,v.to);
 if(x.fx){dry();fx=x.fx-1;point={x:1,y:.8};hardwareXY=false;pinned=true;applyPoint()}
}
function endMacro(i,restore=true){
 const m=activeMacros.get(i);if(!m)return;
 if(restore)m.x.moves.forEach((v,j)=>setCC(v.track,v.cc,m.before[j]));
 if(m.x.fx&&restore)post('fx',fxLatch||{});
 activeMacros.delete(i);$('[data-macro="'+i+'"]')?.classList.remove('on')
}
function stopMacros(){for(const i of activeMacros.keys())endMacro(i)}
function macroFrame(m,f){
 for(const v of m.x.moves){
  const key=v.track+'.'+v.cc;
  if(armed&&m.x.mode==='Ramp'&&!rampBefore.has(key))rampBefore.set(key,mixValues[key]??v.from);
  setCC(v.track,v.cc,v.from+(v.to-v.from)*f)
 }
 if(m.x.fx){
  const state={name:effects[m.x.fx-1],x:f,y:.8*f,gesture:m.x.action};
  post('fx',state);
  if(f===1&&m.x.mode==='Ramp'){restoreCC(xyBefore);hardwareXY=false;fxLatch=state;pinned=true;fx=m.x.fx-1;point={x:f,y:.8};updateXY()}
 }
}
document.addEventListener('pointerdown',e=>{
 const el=e.target.closest('[data-macro]');if(!el||busy||sheet.open||e.button!==0)return;
 const i=+el.dataset.macro,x=s.macros[i];if(activeMacros.has(i))return endMacro(i);
 if(x.mode==='Ramp'&&!running)return tell('Start playback before a ramp');
 if(armed&&x.moves.some(v=>!model.midiChannel(tracks,v.track)||!params(v.track).some(([cc])=>v.cc===cc)))return tell('Check macro MIDI destinations in Edit set');
 if(x.moves.length&&!armed){
  if(!x.fx&&!x.scene&&x.action!=='Reset'&&x.action!=='Drop')return tell('Enable MIDI in Edit set');
  tell('App only · MIDI off')
 }
 if(x.mode==='Trigger'){
  if(x.action==='Drop'){
   const scene=x.scene?x.scene-1:(s.scene+1)%32;
   pendingDrop={scene,x};launchScene(scene);return
  }
  triggerMacro(x);if(x.scene)launchScene(x.scene-1);return
 }
 // Only one gesture owns the app effect or a particular MIDI target.
 for(const [j,other] of activeMacros){
  if(x.fx&&other.x.fx||x.moves.some(a=>other.x.moves.some(b=>a.track===b.track&&a.cc===b.cc)))endMacro(j)
 }
 const m={x,start:Math.max(0,tick),before:x.moves.map(v=>mixValues[v.track+'.'+v.cc]??v.from)};
 activeMacros.set(i,m);el.classList.add('on');
 el.setPointerCapture(e.pointerId);
 const end=ev=>{
  if(ev.pointerId!==e.pointerId)return;
  document.removeEventListener('pointerup',end);document.removeEventListener('pointercancel',end);
  if(x.mode==='Hold'&&activeMacros.get(i)===m)endMacro(i)
 };
 document.addEventListener('pointerup',end);document.addEventListener('pointercancel',end);
 if(x.scene)launchScene(x.scene-1);
 macroFrame(m,x.mode==='Ramp'?0:1)
});
function performStep(m){
 if(pendingPreview&&tick%16===0){const fn=pendingPreview;pendingPreview=null;fn()}
 if(armed)for(const l of s.lanes)if(l.on)setCC(l.track,l.cc,l.values[tick%l.values.length]);
 for(const [i,x] of activeMacros)if(x.x.mode==='Ramp'){
  const f=clamp((tick-x.start)/(16*x.x.bars),0,1);macroFrame(x,f);if(f===1)endMacro(i,false)
 }
 if(m.nextScene!=null&&planMode==='Song'&&m.nextScene!==s.scene)requestScene(m.nextScene);
 if(progressOn)progressStep()
}

// Progressions are stored as explicit notes, so edits survive key/track changes.
let progIndex=0,progressOn=false,progressOff=[],qualityName='Basic',progStart=0;
function progression(){
 const c=s.chords[progIndex],deg=tones[harmony().scale].length;
 // Prioritize diatonic roots a fourth, third or second from the last chord.
 const last=s.chords.at(-1),pcs=tones[harmony().scale];
 const prev=last?pcs.indexOf((last.root-harmony().key+120)%12):-1;
 const suggested=prev<0?[0,3,4,5]:[3,-2,1].map(n=>(prev+n+deg)%deg);
 open('Progression',`${btn('deviceEdit:8','Edit FM-1 Conductor','mint')}<div class="row">${btn('progPlay',progressOn?'Stop sequence':'Play with transport',progressOn?'on':'mint')}${btn('lead','Voice lead')}${btn('saveProgression','Save preset')}</div>
 <small>${direct()?'Direct COND · four notes max, fifth omitted first':s.target?'FM-1 · T'+target():'App · '+label(slot())} · Drag a chord to move it</small>
 <div class="strip chords">${s.chords.map((x,i)=>`<button data-index="${i}" class="${i===progIndex?'on':''}" style="min-width:${72+Math.min(x.bars,8)*10}px">${esc(x.label)}<small>${x.bars} bar${x.bars===1?'':'s'}</small></button>`).join('')}</div>
 ${c?`<div class="panel"><div class="row">${btn('progPrev','← Move left','grow',progIndex===0?'disabled':'')}${btn('progNext','Move right →','grow',progIndex===s.chords.length-1?'disabled':'')}</div>
 <div class="row">${btn('progOct:-12','− Oct')}${btn('progOct:12','+ Oct')}${btn('progDel','Delete chord')}</div>
 ${range('chordBars','Bars · drag',c.bars,1,16)}
 ${field('Bass',choose('bassNote',nums(12,96,L.noteName),c.root))}
 <div class="row wrap">${c.notes.map((n,j)=>choose('tone.'+j,nums(1,127,L.noteName),n)).join('')}</div>
 <div class="row">${btn('addTone','+ Note')}${btn('delTone','− Note')}${btn('hearChord','Audition','orange')}</div></div>`:''}
 <div class="row"><b>Add chord</b>${choose('qualityName',wheel,qualityName)}</div>
 <div class="grid">${list(deg,i=>btn('addChord:'+i,voice(i,qualityName).label,suggested.includes(i)?'orange':''))}</div>
 <small>Orange · suggested scale degrees. Use a pitched pad or choose a synth or COND on the FM-1.</small>
 ${s.presets.map((x,i)=>btn('loadProg:'+i,esc(x.name))).join(' ')}`,'progression')
}
function moveChord(a,b){
 if(b<0||b>=s.chords.length)return;
 stopProgression();s.chords.splice(b,0,...s.chords.splice(a,1));progIndex=b;save();progression()
}
body.addEventListener('pointerdown',e=>{
 const el=e.target.closest('[data-index]');if(!el)return;
 const i=+el.dataset.index;el.setPointerCapture(e.pointerId);
 el.onpointermove=ev=>{
  const r=el.parentElement.getBoundingClientRect();
  el.parentElement.scrollLeft+=ev.clientX>r.right-22?15:ev.clientX<r.left+22?-15:0
 };
 el.onpointerup=ev=>{
  const end=document.elementFromPoint(ev.clientX,ev.clientY)?.closest('[data-index]');
  if(end)moveChord(i,+end.dataset.index)
 }
});
function quietProgression(){for(const off of progressOff)off();progressOff=[]}
function stopProgression(){quietProgression();progressOn=false}
function playVoicing(c){
 quietProgression();const t=track(),bass=bassTrack();
 if(direct()){
  const ns=[...new Set(c.notes)].sort((a,b)=>a-b);
  if(ns.length>4){const fifth=ns.findIndex(n=>(n-c.root+120)%12===7);ns.splice(fifth<0?4:fifth,1)}
  sendCond(ns);progressOff.push(()=>sendCond([]))
 }else if(s.target)for(const n of t?.mono?[c.root]:c.notes)progressOff.push(note(t?.ch||s.target,n,s.velocity));
 if(bass)progressOff.push(note(bass.ch,c.root,s.velocity));
 if(layered())c.notes.forEach((n,j)=>{const id='prog'+j;hit(slot(),id,.5,n);progressOff.push(()=>up(id))})
}
function progressStep(){
 const total=s.chords.reduce((n,x)=>n+x.bars*16,0);if(!total||tick<progStart)return;
 let offset=(tick-progStart)%total;
 for(const x of s.chords){if(!offset){playVoicing(x);return}offset-=x.bars*16;if(offset<0)return}
}

const markedTakes=new Set();
let smartTake,packQuery='',packKey=-1,packBpm=0;
function analyze(t){
 const hz=dsp.detectPitch(t.samples.subarray(t.start,t.end),t.sr);
 if(!t.analyzed&&hz)t.root=clamp(Math.round(dsp.midiFromHz(hz)),0,127);
 t.pitched??=!!hz;t.bpm??=t.bars?Math.round(t.bars*240*t.sr/(t.end-t.start)):estimate(t);
 t.analyzed=true;save()
}
function offsetFor(t){return t.pitched?(harmony().key-t.root+126)%12-6:0}
function smart(t){
 smartTake=t;if(!t.analyzed)analyze(t);
 const seconds=(t.end-t.start)/t.sr,amount=offsetFor(t);
 open('Fit to song',`<h3>${esc(t.name)}</h3><div class="panel">
 <p>${seconds.toFixed(2)} s · ${t.bpm?(seconds*t.bpm/240).toFixed(2)+' bars':'No steady pulse'} · ≈ ${(seconds*22050/2048).toFixed(1)} KiB at 22 kHz</p>
 ${range('original','Original BPM',t.bpm||0,0,320,.1)}
 ${field('Root',choose('originalKey',[[-1,'Unknown'],...nums(0,127,L.noteName)],t.pitched?t.root:-1))}
 <b>${bpm||s.tempo} BPM · ${names[harmony().key]} ${scales[harmony().scale]} · ${amount>0?'+':''}${amount} st</b>
 <p>Estimates only. Check tempo and root by ear. Use 0 BPM for hits and Unknown for drums. Fit changes app playback. FM-1 gets the original trim.</p></div>
 ${textField('folder','Pack',t.folder)}${textField('tags','Tags',t.tags)}
 <div class="row wrap">${btn('load:'+t.id,'Assign '+label(slot()))}${btn('auditionMine:'+t.id,'Preview')}${btn('fit','Fit → '+(take(slot())===t?label(slot()):targetName()),'mint')}${btn('edit:'+t.id,'Chop')}${btn('labTake:'+t.id,'Vocal Lab')}${btn('toDevice','Add to FM-1')}${btn('mine','My packs')}</div>`,'smart')
}
async function browsePacks(){
 const other=(await db.all('projects')).filter(p=>p.id!==projectId);
 open('Packs from projects',other.map(p=>'<h3>'+esc(p.state.title)+'</h3><div class="row wrap">'+
  [...new Set(p.clips.map(t=>t.folder||''))].map((name,i)=>btn('bringPack:'+p.id+':'+i,esc(name||'Unfiled'))).join('')+'</div>').join('')||'<p>No other projects yet.</p>')
}
async function bringPack(id,index){
 const p=await db.get('projects',id);
 const folder=[...new Set(p.clips.map(t=>t.folder||''))][index];
 const items=p.clips.filter(t=>(t.folder||'')===folder&&!takes.some(x=>x.id===t.id));
 takes.unshift(...await hydrate(items));save();mine();tell(items.length+' takes added')
}
function mine(){
 stopPreview();open('Mine · My packs',`<div class="row"><input type="search" class="grow" id="findPack" placeholder="Pack, tag or name" value="${esc(packQuery)}">${btn('import','Import')}${btn('syncAudition',syncPreview?'On beat ✓':'On beat',syncPreview?'mint':'')}</div>
 <details class="fineEdit stack"><summary>Filters &amp; pack tools</summary><div class="row">${choose('packKey',[[-1,'Any key'],...names.map((n,i)=>[i,n])],packKey)}${choose('packBpm',[[0,'All tempos'],[1,'Project ±5'],[2,'Project ±15']],packBpm)}</div>
 <div class="row wrap">${btn('takes','Manage takes')}${btn('browsePacks','From another project')}${btn('zip','Import ZIP')}</div><div id="packTools" class="row wrap"></div></details><div class="row">${btn('samples','← Library','orange')}<small id="mineCount"></small></div><div id="found" class="stack"></div>`,'mine');
 $('#findPack').oninput=e=>{packQuery=e.target.value;showMine()};showMine()
}
function mineResults(){
 return takes.filter(t=>(packKey<0||t.pitched&&t.root%12===packKey)&&(!packBpm||Math.abs(t.bpm-(bpm||s.tempo))<=(packBpm===1?5:15))&&[t.folder,t.name,t.tags,t.bpm].join(' ').toLowerCase().includes(packQuery.toLowerCase()));
}
function showMine(){
 for(const id of markedTakes)if(!takes.some(t=>t.id===id))markedTakes.delete(id);
 const n=markedTakes.size;
 $('#packTools').innerHTML=btn('packAll','Select results')+btn('packExport',n?'Export '+n+' · ZIP':'Export results · ZIP')+
  (n?btn('packMove','Move')+btn('packTag','Tag')+btn('packNone','Clear selection'):'');
 const items=mineResults();
 $('#mineCount').textContent=items.length+' takes'+(n?' · '+n+' selected':'');
 if(n||packKey>=0||packBpm)$('#packTools').parentElement.open=true;
 const target=targetName();
 $('#found').innerHTML=items.sort((a,b)=>(b.recent||0)-(a.recent||0)).map(t=>{
  const pads=s.pads.flatMap((p,i)=>p.take===t.id?[label(i)]:[]).join(' ');
  const info=[pads,t.folder,t.bpm&&Math.round(t.bpm)+' BPM',t.pitched&&names[t.root%12]].filter(Boolean).join(' · ');
  return `<div class="row panel">
   ${btn('packMark:'+t.id,markedTakes.has(t.id)?'✓ Selected':'Select',markedTakes.has(t.id)?'mint':'')}
   ${btn('auditionMine:'+t.id,'▶','orange')}
   ${btn('smart:'+t.id,esc(t.name)+'<small>'+esc(info)+'</small>','grow ell')}
   ${btn('place:'+t.id,target==='Full'?'Full':'Add to '+target,'orange',target==='Full'?'disabled':'')}</div>`
 }).join('')||'<p>No matching takes in this project.</p>'
}
function auditionClip(t,tempo){
 stopPreview();
 const play=()=>{listen(t,null,false,syncPreview&&tempo?clamp((bpm||s.tempo)/tempo,.25,4):1);
 preview.onended=()=>{preview=null;if(modal==='samples')soundsUI.show()}};
 if(syncPreview&&running){pendingPreview=play;tell('Preview · next bar')}else play()
}

// Control dispatch. Never infer permission to transmit from an imported file.
function customValue(k,part,val,num,draw,el){
 const l=lane(),x=macro(),c=s.chords[progIndex];
 const editRoute=(m,track)=>{if(track){m.track=num;m.cc=params(num)[0][0]}else m.cc=num};
 if(/^axis[01](Track|CC)$/.test(k)){
  dry();editRoute(s.performance.axes[+k[4]],k.endsWith('Track'));save();editSet();updateXY();return true
 }
 if(k==='shortcut'||k==='fxOrder'){
  const items=k==='shortcut'?s.performance.scenes:s.performance.fx;
  if(k==='fxOrder')items[items.indexOf(num)]=items[part];
  items[part]=num;save();render();editSet();return true
 }
 if(/^move\d+(Track|CC)$/.test(k)){
  editRoute(x.moves[parseInt(k.slice(4))],k.endsWith('Track'));save();macros();return true
 }
 switch(k){
  case 'variationKind':case 'intensity':prepareVariation();return true;
  case 'beatBank':
   release();s.bank=num;s.sel=Math.max(0,s.pads.slice(num*16,num*16+16).findIndex(p=>p.take));
   change();$('.beatRows').scrollTop=0;return true;
  case 'patternPick':cuePattern(num);return true;
  case 'page':followBar=false;bar=num;if(modal==='roll')roll();else render();return true;
  case 'cycle':pad().cycles[s.pattern]=num;break;
  case 'title':case 'memo':s[k]=val.trim()||(k==='title'?'Untitled':'');break;
  case 'preview':s.preview=num;break;
  case 'scene':stopPlan();s.scenes[sceneEditIndex].saved=true;s.scenes[sceneEditIndex][part]=part==='name'||part==='restart'?val:num;break;
  case 'followScene':s.followScene=val;if(val&&cond){linkedScene=-1;receiveScene(cond.scene-1)}else if(!val){post('cancelCue');anticipated=-1;queued=null}break;
  case 'arm':
   if(val&&!hw.link){el.checked=false;tell('Connect FM-1 first');return true}
   if(val&&!confirm('Send scene and CC changes to FM-1? Use absolute CC input. Recording may write automation, and unused scenes can be created.')){el.checked=false;return true}
   resetSet();hardwareXY=false;armed=val;if(val)readMix();render();return true;
  case 'part':s.song[part].scene=num;break;
  case 'duration':s.song[part].bars=num;break;
  case 'addScene':if(num>=0&&s.song.length<256)s.song.push({scene:num,bars:s.scenes[num].bars});break;
  case 'append':if(num>=0&&s.chain.length<256)s.chain.push(num);break;
  case 'stripId':stripId=num;render();return true;
  case 'cc':
   if(!draw||el.type==='checkbox')setCC(+part,+el.dataset.set.split('.')[2],el.type==='checkbox'?+val*127:num,true);
   if(draw)save();return true;
  case 'laneIndex':laneIndex=num;break;
  case 'laneTrack':case 'laneCC':editRoute(l,k==='laneTrack');break;
  case 'laneOn':l.on=val;break;
  case 'laneBars':l.bars=num;l.values=Array.from({length:16*num},(_,i)=>l.values[i%l.values.length]);break;
  case 'shape':shape=val;return true;
  case 'gridSize':grid=num;return true;
  case 'low':low=num;return true;
  case 'high':high=num;return true;
  case 'macroIndex':macroIndex=num;macros();return true;
  case 'macro':x[part]=['name','mode','action'].includes(part)?val:num;if(part==='mode'){x.action='Normal';macros()}break;
  case 'from':case 'to':x.moves[part][k]=num;break;
  case 'bassNote':c.root=num;break;
  case 'tone':c.notes[part]=num;c.label=c.notes.map(L.noteName).join(' ');progression();break;
  case 'chordBars':c.bars=num;if(draw)progression();break;
  case 'qualityName':qualityName=val;progression();return true;
  case 'packBpm':packBpm=num;showMine();return true;
  case 'packKey':packKey=num;showMine();return true;
  case 'originalKey':smartTake.pitched=num>=0;if(num>=0)smartTake.root=num;smart(smartTake);break;
  case 'original':smartTake.bpm=num;if(draw)smart(smartTake);break;
  case 'folder':case 'tags':smartTake[k]=val;break;
  default:return false
 }
 if(draw){
  if(['part','duration','addScene','append'].includes(k))stopPlan();
  change()
 }
 return true
}
async function studioAction(a,b,c,i,el){
 const t=takes.find(t=>t.id===i),ch=s.chords[progIndex],sc=s.scenes[s.scene];
 if(['addPart','delPart','upPart','delChain','snapshot','clearMix'].includes(a))stopPlan();
 switch(a){
  case 'deviceEdit':await showEditor(i===8?8:null);break;
  case 'projects':if(hw.link)await fmProjects();else await projects();break;
  case 'studioProjects':await projects();break;
  case 'fmProjects':await fmProjects();break;
  case 'fmConnect':if(!hw.link)await connect();await fmProjects();break;
  case 'fmSave':
   stopPreview();
   nameProject('Save slot '+i,'',name=>saveSlotWithPreview(i,name));
   break;
  case 'fmImport':pick('.loom8',false,importSlots);break;
  case 'fmLoad':case 'fmTarget':case 'fmRename':case 'fmDelete':case 'fmExport':
  case 'fmPreview':case 'fmAudio':case 'fmUpdate':case 'fmRefresh':
   await manageSlot(a,i,+c,el);break;
  case 'previewProject':{
   const data=await db.get(c,i),clip=data.clips.find(t=>t.id===data.state.preview);
   if(clip)listen((await hydrate([clip]))[0]);break
  }
  case 'newProject':case 'duplicate':{
   const next=a==='newProject'?{state:model.extend(defaults()),clips:[]}:snapshot();
   if(a==='duplicate')next.state.title+=' copy';else await prepareJam(next.state);
   await switchProject(next);if(a==='duplicate')await projects();break
  }
  case 'checkpoint':await db.put('versions',{...snapshot(),owner:projectId,at:Date.now()});await projects();break;
  case 'version':case 'openProject':{
   const v=await db.get(a==='version'?'versions':'projects',i);
   if(a==='version'){delete v.id;v.state.title+=' · restored'}
   await switchProject(v);break
  }
  case 'deviceFiles':await deviceFiles();break;
  case 'captureDevice':await transfer(async()=>attachDevice(await captureDevice()),deviceFiles);break;
  case 'attachDevice':pick('.loom8',false,async f=>{await attachDevice(new Uint8Array(await f.arrayBuffer()));await deviceFiles()});break;
  case 'safety':download('Before-'+i+'.loom8',(await db.get('images',i)).bytes);break;
  case 'saveDevice':case 'restoreDevice':case 'restoreSamples':{
   const {bytes}=await db.get('images',s.image);
   if(a==='saveDevice')download(s.title+'.loom8',bytes);
   else if(a==='restoreDevice')await restoreDevice(bytes);
   else{
    const img=PB.split(bytes).sections.find(x=>x.tag==='LSMP')?.data;
    if(!img)throw Error('This backup has no sample bank.');
    if(hw.dirty&&!confirm('Discard staged sample edits and prepare to restore the backup?'))return;
    if(!hw.readOk)await transfer(()=>hw.read(bankProgress));
    if(sameBytes(img,emptyImage()))await writeBank(null);
    else await restoreBank(img)
   }
   break
  }
  case 'openSteps':arrPage='Steps';go(2);break;
  case 'arr':arrPage=b;matrixFull=false;main.scrollTop=0;render();break;
  case 'matrixFull':matrixFull=!matrixFull;render();break;
  case 'followBar':followBar=!followBar;render();break;
  case 'trackMenu':trackMenu();break;
  case 'variation':createVariation(model.vary(s,'Duplicate',0,slot()));break;
  case 'variations':variationMenu();break;
  case 'previewVariation':previewVariation();break;
  case 'commitVariation':createVariation(variation);break;
  case 'newScene':case 'duplicateScene':createScene(a==='duplicateScene');break;
  case 'allScenes':allScenes=!allScenes;render();break;
  case 'activateScene':close();launchScene(sceneEditIndex);break;
  case 'addEdited':
   if(s.song.length>=256)return tell('Song full');
   stopPlan();s.song.push({scene:sceneEditIndex,bars:s.scenes[sceneEditIndex].bars});
   close();arrPage='Song';change();break;
  case 'arrMidi':
   open('Arrange · MIDI',check('followScene','Follow FM-1 scenes',s.followScene)+check('arm','Send MIDI to FM-1',armed)+'<p>Set SWITCH SCENES AT to next bar. Select the first scene before starting the FM-1. Sending a scene can create it on the device.</p>','arrMidi');break;
  case 'songLoop':loopSong=!loopSong;post('planLoop',{once:!loopSong&&planMode==='Song'});render();break;
  case 'partMenu':partMenu(i);break;
  case 'jump':setPlan('Song',i);break;
  case 'copyPart':
   if(s.song.length>=256)return tell('Song full');
   stopPlan();s.song.splice(i+1,0,{...s.song[i]});close();change();break;
  case 'downPart':case 'upPart':close();movePart(i,i+(a==='downPart'?1:-1));break;
  case 'laneToggle':s.lanes[i].on=!s.lanes[i].on;change();break;
  case 'preset':shape=b;lane().values=model.curve(shape,lane().bars*16,low,high,grid);change();break;
  case 'launcher':showLauncher();break;
  case 'launch':launchScene(i);break;
  case 'sceneEdit':sceneEdit();break;
  case 'clearMix':s.scenes[sceneEditIndex].mix=s.scenes[sceneEditIndex].fx=null;close();change();break;
  case 'resetScene':
   if(s.song.some(part=>part.scene===sceneEditIndex))return tell('Remove this scene from the song first');
   if(confirm('Reset this scene and its mix? Patterns stay available.')){
    stopPlan();s.scenes[sceneEditIndex]=model.programs()[sceneEditIndex];close();change()
   }
   break;
  case 'snapshot':sc.saved=true;sc.mix=s.pads.map((p,i)=>[p.mute,p.level,p.auto||activeLoops.has(i)]);sc.fx=fxLatch||{name:'',x:0,y:0};sc.pattern=s.pattern;change();tell('Mix saved · '+sc.name);break;
  case 'plan':
   if(planMode===b&&(running||b==='Chain')){stopPlan();if(b==='Song'&&!ext())halt();render()}
   else setPlan(b);
   break;
  case 'addPart':
   if(s.song.length>=256)return tell('Song full');
   s.song.push({scene:s.scene,bars:sc.bars});change();break;
  case 'delPart':close();s.song.splice(i,1);change();break;

  case 'delChain':s.chain.splice(i,1);change();break;
  case 'live':live=!live;if(modal==='optionsSteps')close();render();tell(live?'App pad REC · Play to record':'Recording off');if(!live)save();break;
  case 'moreSteps':stepOptions();break;
  case 'quantize':for(const lock of Object.values(pad().steps[s.pattern]))delete lock.micro;close();change();break;
  case 'roll':rollBase=0;roll();break;
  case 'octRoll':rollBase=clamp(rollBase+i,-24,12);roll();break;
  case 'pitchStep':{
   const row=pad().steps[s.pattern];if(row[i]&&(row[i].pitch||0)===+c)delete row[i];
   else{row[i]={...row[i],pitch:+c};post('hit',{i:slot(),lock:row[i]})}
   change();roll();break
  }
  case 'mixPage':mixPage=b;if(b!=='App')readMix();render();break;
  case 'readMix':if(hw.link)readMix();else tell('Connect FM-1 first');break;
  case 'storeMix':if(!Object.keys(mixValues).length)tell('Read the FM-1 or move a knob first');else{s.mixer=Object.fromEntries(Object.entries(mixValues).filter(([k])=>{const [id,cc]=k.split('.').map(Number);return params(id).some(([x])=>x===cc)}));save();tell('Mixer captured')}break;
  case 'recallMix':
   if(!armed)tell('Enable MIDI output first');
   else if(confirm('Send saved mixer values to the FM-1?'))for(const [k,v] of Object.entries(s.mixer))setCC(...k.split('.').map(Number),v);
   break;
  case 'addLane':if(s.lanes.length<64){laneIndex=s.lanes.length;s.lanes.push({track:1,cc:93,bars:4,on:false,values:model.curve('Linear',64,0,127)});change()}break;
  case 'draw':lane().values=model.curve(shape,lane().bars*16,low,high,grid);change();break;
  case 'removeLane':if(!confirm('Delete this automation lane?'))break;s.lanes.splice(laneIndex,1);laneIndex=0;change();break;
  case 'perfEdit':stopMacros();editSet();break;
  case 'perfFull':full=!full;main.scrollTop=0;render();break;
  case 'perfBank':perfBank=b;perfPage=0;render();break;
  case 'perfPage':perfPage=(perfPage+1)%perfPages();render();break;
  case 'perfMute':{
   if(!midiReady())break;
   const v=mixValues[i+'.9'];
   if(!model.midiChannel(tracks,i)){tell('Assign distinct MIDI channels');break}
   if(v==null){readMix();tell('Reading mute states');break}
   setCC(i,9,v>=64?0:127);break
  }
  case 'xyTarget':
   if(!hardwareXY&&!xyReady())break;
   dry();hardwareXY=!hardwareXY;updateXY();break;
  case 'latch':
   if(pinned)dry();
   else if(!hardwareXY||xyReady()){pinned=true;applyPoint()}
   break;
  case 'dry':stopMacros();dry();break;
  case 'addPresets':{
   const missing=model.performanceMacros().filter(m=>!s.macros.some(x=>x.name===m.name));
   s.macros.push(...missing.slice(0,32-s.macros.length));change();macros();break
  }
  case 'moveMacro':{
   const to=macroIndex+i;
   if(to>=0&&to<s.macros.length){
    s.macros.splice(to,0,...s.macros.splice(macroIndex,1));macroIndex=to;perfPage=Math.floor(to/8);change();macros()
   }
   break
  }
  case 'macros':stopMacros();macros();break;
  case 'newMacro':if(s.macros.length<32){macroIndex=s.macros.length;perfPage=Math.floor(macroIndex/8);s.macros.push({name:'Macro '+(macroIndex+1),mode:'Hold',fx:1,bars:4,scene:0,moves:[]});change();macros()}break;
  case 'delMacro':s.macros.splice(macroIndex,1);macroIndex=0;change();macros();break;
  case 'newMove':if(macro().moves.length<16)macro().moves.push({track:1,cc:74,from:0,to:127});save();macros();break;
  case 'delMove':macro().moves.splice(i,1);save();macros();break;
  case 'progression':progression();break;
  case 'progPlay':
   if(progressOn)stopProgression();
   else if(!s.chords.length)tell('Add a chord first');
   else{progressOn=true;progStart=running?Math.ceil((tick+1)/16)*16:0}
   progression();break;
  case 'addChord':{
   if(s.chords.length>=128)break;
   const v=voice(i,qualityName);if(!v.ns.length)break;
   progIndex=s.chords.length;s.chords.push({label:v.label,root:v.r,notes:v.ns,bars:1});save();progression();break
  }
  case 'progPrev':case 'progNext':moveChord(progIndex,progIndex+(a==='progPrev'?-1:1));break;
  case 'progDel':stopProgression();s.chords.splice(progIndex,1);progIndex=0;save();progression();break;
  case 'progOct':if([ch.root,...ch.notes].every(n=>n+i>0&&n+i<=127)){ch.root+=i;ch.notes=ch.notes.map(n=>n+i);save();progression()}break;
  case 'addTone':case 'delTone':if(a==='delTone'){if(ch.notes.length>1)ch.notes.pop()}else if(ch.notes.length<8)ch.notes.push(Math.min(127,ch.notes.at(-1)+3));ch.label=ch.notes.map(L.noteName).join(' ');save();progression();break;
  case 'hearChord':{stopProgression();playVoicing(ch);const off=progressOff;setTimeout(()=>{if(off===progressOff)quietProgression()},850);break}
  case 'lead':s.chords=model.lead(s.chords);save();progression();break;
  case 'saveProgression':{const name=prompt('Preset name');if(name&&s.presets.length<64)s.presets.push({name,chords:structuredClone(s.chords)});save();progression();break}
  case 'loadProg':stopProgression();s.chords=structuredClone(s.presets[i].chords);progIndex=0;save();progression();break;
  case 'mine':mine();break;
  case 'browsePacks':await browsePacks();break;
  case 'bringPack':await bringPack(i,+c);break;
  case 'syncAudition':syncPreview=!syncPreview;stopPreview();if(modal==='mine')mine();else soundsUI.browser();break;
  case 'smart':if(modal==='edit'){await saveEdit();smart(takes.find(v=>v.id===i))}else smart(t);break;
  case 'auditionMine':t.recent=Date.now();save();auditionClip(t,t.bpm);break;
  case 'fit':{
   const dest=take(slot())===smartTake?slot():destination();if(dest==null)return tell('Free a pad first');
   if(take(dest)!==smartTake)assign(smartTake,dest);
   pad().sync=smartTake.bpm>=30;pad().bpm=pad().sync?smartTake.bpm:s.tempo;pad().pitch=offsetFor(smartTake);close();change();go(1);tell('Fitted · '+label(dest));break
  }
  case 'toDevice':await addToBank(smartTake);break;
  default:return false
 }
 return true
}
function placeTake(t){
 if(recording)return tell('Finish recording first');
 assign(t,destination());close();sync();save();go(1);tell('Loaded '+label(slot()))
}
const soundsUI=crates({
 root:body,esc,btn,choose,open,stop:stopPreview,listen,tell,safe,create,save,change,assign,free,label,download,pick,
 editor,smart,addToBank,hardware,analyze,mine,
 state:()=>({catalog,target:targetName(),s,tempo:bpm||s.tempo,key:harmony().key,names,takes,hw,sync:syncPreview,modal,ctx,recording,playing:!!(preview||pendingPreview)}),
 done(){close();change();go(1)},
 toPad:placeTake,
 volume(v){if(preview?.level)preview.level.gain.value=v},
 preview(t,loop,level,refresh){
  const play=()=>{listen(t,null,loop,1,level);preview.onended=()=>{preview=null;refresh()}};
  if(syncPreview&&running){pendingPreview=play;tell('Preview · next bar')}else play()
 }
});
init().catch(e=>{render();tell(e.message)});
