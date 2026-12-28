// SPDX-License-Identifier: MPL-2.0
export function simulateEditor(input,output,L){
 const data=new Map(),send=output.send.bind(output);
 output.send=d=>{
  if(d[0]!==240||d[1]!==125||d[2]!==80||![11,12].includes(d[4]))return send(d);
  const a=d.slice(6,11),[kind,t]=a,key=a.join(),reply=[240,125,80,68,13,d[5],0];
  const crc=b=>{
   const c=L.crc32(Uint8Array.from([...a,...b]));
   return Array.from({length:5},(_,i)=>(c>>>(i*7))&127)
  };
  if(!data.has(key)){
   const b=new Uint8Array([115,196,16,262,262,45,11][kind]);
   b[1]=t===0?8:t===8?255:0;
   if(kind===0)b[2]=16;
   if(kind===6)b.set([255,255,23,0,83,101,110,100,0],2);
   if(kind===3||kind===4){b.set([16,0,0,127],2);b.fill(255,6)}
   data.set(key,b)
  }
  const b=data.get(key);
  if(d[4]===12){
   const next=L.unpack7(d.slice(21,-1));
   if(!crc(b).every((v,i)=>d[11+i]===v)||!crc(next).every((v,i)=>d[16+i]===v))reply[6]=3;
   else data.set(key,next)
  }else reply.push(...crc(b),...L.pack7(b));
  setTimeout(()=>input.deliver([...reply,247]),5)
 }
}
