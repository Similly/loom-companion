// SPDX-License-Identifier: MPL-2.0
import * as dsp from './dsp.js';
import * as L from './loom_samples.js';

export function match(item,bpm,key){
 const delta=item.root?(key-item.root+126)%12-6:0;
 const ratio=item.bpm?bpm/item.bpm:1;
 const distance=Math.abs(Math.log2(ratio));
 const cost=distance*85+Math.abs(delta)*5;
 return {ratio,delta,known:!!(item.bpm||item.root),score:Math.max(0,Math.round(100-cost)),
  exact:(!delta&&distance<.015)&&!!(item.bpm||item.root),compatible:distance<=.32&&Math.abs(delta)<=4}
}
export function nearest(items,note,velocity){
 let best,score=Infinity;
 for(const t of items){
  if(!t.root)continue;
  const distance=Math.abs(note-t.root)*128+Math.abs((t.velocity||90)-velocity);
  if(distance<score){score=distance;best=t}
 }
 return best
}
export function difference(a,b){
 return (a.instrument!==b.instrument)*.3+(a.group!==b.group)*.25+
  Math.min(.25,Math.abs(Math.log(a.frames/b.frames))*.09)+
  Math.abs((a.brightness||0)-(b.brightness||0))*.5+Math.abs((a.energyValue||0)-(b.energyValue||0))*.25+
  (a.root&&b.root?Math.min(1,Math.abs(a.root-b.root)/12)*.15:0)
}
export function prepare(x,sr,fade=.004){
 const y=Float32Array.from(x),n=Math.min(Math.floor(y.length/2),Math.round(sr*fade));
 const gain=.91/Math.max(.001,dsp.peak(y));
 for(let i=0;i<y.length;i++)y[i]*=gain*Math.min(1,i/(n||1),(y.length-1-i)/(n||1));
 return y
}
// Windowed overlap-add. Pitch changes within each window, duration follows tempo.
export function stretch(x,sr,ratio=1,shift=0){
 if(ratio===1&&!shift)return x;
 const step=2**(shift/12),hop=Math.round(sr*.018),size=hop*2;
 const y=new Float32Array(Math.max(1,Math.min(sr*120,Math.round(x.length/ratio))));
 for(let a=-hop;a<y.length;a+=hop){
  const origin=(a+hop)*ratio-hop*step;
  for(let j=Math.max(0,-a);j<size&&a+j<y.length;j++){
   const pos=origin+j*step,i=Math.floor(pos),f=pos-i;
   if(i>=0&&i+1<x.length)y[a+j]+=(x[i]*(1-f)+x[i+1]*f)*(.5-.5*Math.cos(Math.PI*j/hop))
  }
 }
 return y
}
export const effects=['Original','Chops','Deep','Airy','Reverse','Ghost','Stutter','Pad','Half-time','Telephone','Texture','Clean'];
export function flip(input,sr,mode,bpm){
 const x=input.slice();
 if(mode==='Original'||mode==='Chops')return x;
 if(mode==='Clean'){
  const [start,end]=dsp.soundBounds(x,sr);return prepare(x.slice(start,end),sr)
 }
 if(mode==='Reverse')return prepare(x.reverse(),sr);
 if(mode==='Deep')return prepare(stretch(x,sr,1,-5),sr);
 if(mode==='Half-time')return prepare(Float32Array.from({length:Math.min(x.length*2,sr*120)},(_,i)=>x[i>>1]),sr);
 if(mode==='Stutter'){
  const n=Math.max(1,Math.round(sr*15/bpm));
  return prepare(Float32Array.from(x,(_,i)=>x[Math.floor(i/(4*n))*4*n+i%n]*Math.min(1,(i%n)/24,(n-i%n)/24)),sr)
 }
 if(mode==='Pad'||mode==='Texture'){
  const n=Math.min(x.length,Math.floor(sr*.42)),step=Math.max(1,n>>1),y=new Float32Array(Math.round(sr*240/bpm));
  let a=0;
  for(let i=1;i<x.length;i++)if(Math.abs(x[i])>Math.abs(x[a]))a=i;
  for(let i=-step;i<y.length;i+=step){
   const center=mode==='Pad'?a:Math.floor((i+step)/y.length*x.length);
   const from=Math.min(x.length-n,Math.max(0,center-step));
   for(let j=Math.max(0,-i);j<n&&i+j<y.length;j++)y[i+j]+=x[from+j]*(.5-.5*Math.cos(j*2*Math.PI/n))
  }
  return prepare(y,sr,.18)
 }
 // Four feedback delays on the recorded voice. No synthesizer or remote service.
 const phone=mode==='Telephone',ghost=mode==='Ghost',y=new Float32Array(Math.min(sr*120,x.length+(phone?0:Math.round(sr*(ghost?3:1)))));
 let low=0,mid=0;
 for(let i=0;i<x.length;i++){
  low+=Math.min(.95,1800/sr)*(x[i]-low);mid+=Math.min(.96,14000/sr)*(x[i]-mid);
  y[i]=phone?Math.tanh(4*(mid-low)):ghost?x[i]*.14:x[i]+.65*(x[i]-mid)
 }
 if(!phone)for(const seconds of [.041,.057,.071,.089]){
  const n=Math.max(1,Math.round(seconds*sr)),delay=new Float32Array(n);
  for(let i=0;i<y.length;i++){
   const d=delay[i%n];delay[i%n]=(x[i]||0)+d*(ghost?.85:.56);y[i]+=d*(ghost?.32:.11)
  }
 }
 return prepare(y,sr)
}
export function layer(a,sr,b,rate,mix){
 const y=new Float32Array(Math.max(a.length,Math.floor(b.length*sr/rate)));
 for(let i=0;i<y.length;i++)y[i]=(a[i]||0)*(1-mix)+(b[Math.floor(i*rate/sr)]||0)*mix;
 return prepare(y,sr)
}
export function fingerprint(x,sr){
 return sr+'-'+x.length+'-'+L.crc32(new Uint8Array(x.buffer,x.byteOffset,x.byteLength))
}
// Stored ZIP with a portable WAV per take and a sidecar. Nothing is written to a filesystem.
export function zip(entries){
 const files=[],central=[];let offset=0,total=0;
 for(const [path,data] of entries){
  const name=new TextEncoder().encode(path),crc=L.crc32(data);
  for(const directory of [false,true]){
   const h=new Uint8Array(directory?46:30),v=new DataView(h.buffer),p=directory?6:4;
   v.setUint32(0,directory?0x02014b50:0x04034b50,true);
   v.setUint16(4,20,true);v.setUint16(p,20,true);v.setUint16(p+2,2048,true);
   v.setUint16(p+8,33,true);v.setUint32(p+10,crc,true);
   for(const i of [14,18])v.setUint32(p+i,data.length,true);
   v.setUint16(p+22,name.length,true);
   if(directory){v.setUint32(42,offset,true);central.push(h,name);total+=46+name.length}
   else files.push(h,name,data)
  }
  offset+=30+name.length+data.length
 }
 const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);
 v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,total,true);v.setUint32(16,offset,true);
 return new Blob([...files,...central,end],{type:'application/zip'})
}
export async function unzip(buf){
 const v=new DataView(buf),u16=n=>v.getUint16(n,true),u32=n=>v.getUint32(n,true);
 let end=buf.byteLength-22;
 while(end>=Math.max(0,buf.byteLength-65557)&&u32(end)!==0x06054b50)end--;
 if(end<0||u32(end)!==0x06054b50||u16(end+10)>512)throw Error('Use a standard ZIP with up to 512 entries');
 const files=new Map();let total=0,p=u32(end+16);
 for(let i=0;i<u16(end+10);i++){
  if(u32(p)!==0x02014b50)throw Error('Invalid ZIP directory');
  const name=new TextDecoder().decode(new Uint8Array(buf,p+46,u16(p+28)));
  const method=u16(p+10),len=u32(p+24),size=u32(p+20),crc=u32(p+16),a=u32(p+42),flags=u16(p+8);
  p+=46+u16(p+28)+u16(p+30)+u16(p+32);
  if(!/\.(wav|mp3|m4a|aif|aiff|ogg|flac)$/i.test(name)&&name!=='loom.json'||name.includes('__MACOSX'))continue;
  if((total+=len)>150e6||flags&1||![0,8].includes(method)||u32(a)!==0x04034b50||files.has(name))throw Error('Use an unencrypted ZIP up to 150 MB unpacked');
  const raw=new Uint8Array(buf,a+30+u16(a+26)+u16(a+28),size);
  let bytes=raw;
  if(method===8){
   bytes=new Uint8Array(len);let n=0;
   const reader=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
   while(true){const {done,value}=await reader.read();if(done)break;
    if(n+value.length>len){await reader.cancel();throw Error('Invalid ZIP size')}
    bytes.set(value,n);n+=value.length
   }
   if(n!==len)throw Error('Incomplete file')
  }
  if(bytes.length!==len||L.crc32(bytes)!==crc)throw Error('Damaged ZIP entry');
  files.set(name,bytes)
 }
 return files
}

// Pad numbers run from the bottom left. Keep the same playing positions across projects.
const jamRoles=[
 [/kick/i,/kick/i,/snare/i,/clap/i,/closed hat|hat closed|hi hat 1/i,/open hat|hat open|hi hat 2/i,/shaker|maraca|cabasa/i,/rim/i,
 /low tom|tom lo/i,/high tom|tom hi/i,'Percussion','Percussion',/crash|cymbal/i,/ride/i,'Adlibs',/zap|reverse|fx/i],
 ['Breaks','Breaks','Breaks','Breaks','Percussion','Percussion','Percussion','Percussion','Beatbox','Beatbox','Beatbox','Beatbox',/shaker|maraca|cabasa/i,'Percussion','Beatbox','Breaks'],
 ['Bass','Bass','Bass','Bass','Keys','Keys','Keys','Keys','Guitar','Guitar','Guitar','Guitar','Mallets','Mallets','Orchestra','Orchestra'],
 ['Vocals','Vocals','Soul','Soul','Scat','Scat','Choir','Choir','Adlibs','Adlibs','Preach','Preach','Vocals','Beatbox','Adlibs','Scat']
];
export function jamPlan(pool,style,used,indices){
 const plan=new Map();
 for(const i of indices){
  const bank=i>>4,role=jamRoles[bank][i%16];
  let best,high=-Infinity;
  for(const t of pool){
   if(used.has(t.id))continue;
   const exact=typeof role==='string'?t.group===role:role.test(t.instrument);
   const related=jamRoles[bank].includes(t.group)||(bank===0&&t.group==='Drums');
   const score=(exact?4:related?2:0)+Math.random()+(t.genres?.includes(style)?.55:0);
   if(score>high){best=t;high=score}
  }
  if(best){used.add(best.id);plan.set(i,best)}
 }
 return plan
}
