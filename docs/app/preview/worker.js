// SPDX-License-Identifier: MPL-2.0
import {exportSetup,exportOpen,exportRender,useExtras} from './render.js';
import {sendBank,BANK_HDR} from '../lib/loom_samples.js';

useExtras(()=>[{tag:'LSMP',async restore(link,bank){
 const request={async req(command,args){
  link.send([240,125,70,76,command,...args,247]);
  for(let n=0;n<8;n++){
   const answer=await link.read(0);
   if(!answer)break;
   if(answer[1]===125&&answer[2]===70&&answer[3]===76&&answer[4]===command){
    return answer.slice(5,-1)
   }
  }
  throw Error('The preview engine could not read the sample bank.')
 }};
 await sendBank(request,bank.length===BANK_HDR?null:bank)
}}]);

self.onmessage=async({data:{wasm,image,slot}})=>{
 try{
  await exportSetup(wasm,image);
  const {song,scenes}=exportOpen(slot);
  const scene=song>0?-1:scenes?31-Math.clz32(scenes&-scenes):null;
  if(scene===null)throw Error('Save a song or scene on the FM-1 for a preview.');
  const bytes=await exportRender({slot,scene,seconds:60},value=>postMessage({value}));
  postMessage({bytes},[bytes.buffer])
 }catch(error){postMessage({error:error.message})}
};
