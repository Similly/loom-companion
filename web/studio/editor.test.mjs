// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {projectEditor} from '../../docs/app/lib/editor.js';

async function openEditor(){
 const root={querySelector:()=>null},requests=[];
 let song=new Uint8Array(196);
 song.set([1,0,0,4,9],2);
 const link={
  async request(a){
   requests.push(a);
   if(a[0]===1)return song.slice();
   const b=new Uint8Array(262);b[2]=16;return b
  },
  async targets(){return [[1,'Send']]},
  async save(addr,old,b){song=b.slice();return song.slice()}
 };
 const editor=projectEditor({root,link,s:{chords:[],lanes:[]},initial:0,
  nums:()=>[],list:()=>'',choose:()=>'',esc:String,transfer:fn=>fn()});
 await editor.start();
 return {song:()=>song,requests,async edit(key,value){
  root.onchange({target:{matches:()=>true,dataset:{edit:key},value}});
  await new Promise(resolve=>setImmediate(resolve))
 }}
}
test('changing rise length preserves the selected song tail',async t=>{
 const {edit,song}=await openEditor();
 t.after(()=>delete globalThis.confirm);
 globalThis.confirm=()=>true;
 await edit('kind:1');await edit('rise:6',3);await edit('save');
 assert.equal(song()[6],11)
});
test('switching from P4 to a track on P1 reads the correct lock directory',async()=>{
 const {edit,requests}=await openEditor();
 await edit('kind:3');await edit('pattern',3);await edit('track',1);
 assert.deepEqual(requests.filter(a=>a[0]===5).at(-1),[5,1,0,0,0])
});
