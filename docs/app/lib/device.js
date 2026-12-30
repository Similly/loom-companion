// SPDX-License-Identifier: MPL-2.0
import * as L from './loom_samples.js';

const prefix=[240,125,80,68];
const sizes=[115,196,16,262,262];
const errors=['','Invalid edit or unsupported target','Stop playback, disarm recording, close prompts and save to a slot first',
 'FM-1 data changed. Reload before editing','No free FM-1 pages or lanes','Save failed. Check the FM-1 before continuing','Change length with Live off and save while stopped'];
export function address(kind,t=0,x=0,pt=0){
 if(![kind,t,x,pt].every(Number.isInteger)||kind<0||kind>7||t<0||t>13||x<0||x>=16384||pt<0||pt>7)throw Error(errors[1]);
 return [kind,t,x&127,x>>7,pt]
}
function checksum(addr,raw){
 const c=L.crc32(Uint8Array.from([...addr,...raw]));
 return Array.from({length:5},(_,i)=>(c>>>(i*7))&127)
}
export function frame(id,addr,old,raw,live=false){
 if(live&&(!raw||![0,3,4].includes(addr[0])))throw Error(errors[1]);
 if(raw&&(raw.length!==sizes[addr[0]]||old.length!==raw.length))throw Error(errors[1]);
 return [...prefix,live?14:raw?12:11,id,...addr,...(raw?[...checksum(addr,old),...checksum(addr,raw),...L.pack7(raw)]:[]),247]
}
export function decode(d,addr,write=false){
 const bad=Error('Damaged FM-1 response. Reload to check the device.');
 if(d.length<8||!prefix.every((v,i)=>d[i]===v)||d[4]!==13||d.at(-1)!==247||d.slice(4,-1).some(v=>v>127))throw bad;
 if(d[6])throw Error(errors[d[6]]||'FM-1 rejected request');
 if(write){if(d.length!==8)throw bad;return}
 const raw=L.unpack7(d.slice(12,-1)),kind=addr[0];
 if((kind===7&&raw.length!==9)||(kind<5?raw.length!==sizes[kind]:raw.length<(kind===5?45:4))||
    raw.length>305||d.length!==13+raw.length+Math.ceil(raw.length/7)||
    !checksum(addr,raw).every((v,i)=>d[7+i]===v))throw bad;
 return raw
}
export class Link{
 constructor(send){this.send=send;this.id=0}
 receive(d){if(this.pending&&d[5]===this.id)this.pending(d)}
 cancel(){this.pending?.(null)}
 request(addr,old,raw,live=false){
  if(this.pending)throw Error('Transfer in progress');
  this.id=this.id%127+1;
  return new Promise((resolve,reject)=>{
   const end=()=>{clearTimeout(timer);this.pending=null};
   const timer=setTimeout(()=>{end();reject(Error(raw?'No save confirmation. Reload before retrying.':'No reply. Check USB and the Companion firmware.'))},raw?8000:2500);
   this.pending=d=>{
    end();
    try{if(!d)throw Error('FM-1 disconnected');resolve(decode(d,addr,!!raw))}catch(e){reject(e)}
   };
   try{this.send(frame(this.id,addr,old,raw,live))}catch(e){end();reject(e)}
  })
 }
 async save(addr,old,raw,live=false){
  await this.request(addr,old,raw,live);
  const check=await this.request(addr);
  if(!check.every((v,i)=>v===raw[i]))throw Error('Verification failed. Reload the FM-1 data.');
  return check
 }
 async targets(t,directory){
  const out=[],decoder=new TextDecoder();
  for(let x=0;x!==65535;){
   const raw=await this.request(address(6,t,x));
   if(raw[0]!==directory[0]||raw[1]!==directory[1])throw Error('Project changed. Reload.');
   const b=raw.subarray(2),next=b[0]+256*b[1];
   if(next<=x)throw Error(errors[1]);
   for(let i=2;i<b.length;){
    const end=b.indexOf(0,i+2);
    if(end<0)throw Error(errors[1]);
    out.push([b[i]+256*b[i+1],decoder.decode(b.slice(i+2,end))]);i=end+1
   }
   x=next
  }
  return out
 }
}
