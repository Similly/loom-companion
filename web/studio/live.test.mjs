// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {projectEditor} from '../../docs/app/lib/editor.js';
async function until(check){
 for(let i=0;i<100;i++){if(check())return;await wait(10)}
 assert.fail('Editor did not synchronize')
}
test('USB6 follows playback, serializes taps, reverts a page and protects manual selections',async ctx=>{
 const state=Uint8Array.of(0,0,1,1,0,0,2,0,1);
 const root={querySelector:()=>null},pages=new Map(),reads=[];
 const link={
  async request(a){
   if(a[0]===7)return state.slice();
   if(a[0]===5)return new Uint8Array(45);
   reads.push(a.join());return pages.get(a.join())?.slice()||new Uint8Array(115)
  },
  async save(a,old,b,live){
   assert.equal(live,true);await wait(12);
   assert.deepEqual(old,pages.get(a.join())||new Uint8Array(115));
   pages.set(a.join(),b.slice());return b.slice()
  }
 };
 const editor=projectEditor({root,link,s:{chords:[]},selected:()=>1,nums:()=>[],list:()=>'',choose:()=>'',esc:String,transfer:f=>f()});
 ctx.after(()=>editor.dispose());
 const edit=(key,value)=>root.onchange({target:{matches:()=>true,dataset:{edit:key},value}});
 await editor.start();
 const data=()=>pages.get('0,1,0,0,0');
 edit('note:0:60');edit('note:1:64');
 await until(()=>data()?.[10]===64);assert.equal(data()[3],60);
 edit('undo');await until(()=>data()[10]===0);
 edit('redo');await until(()=>data()[10]===64);
 edit('revert');await until(()=>data()[3]===0);
 edit('scroll');state[6]=17;await until(()=>reads.at(-1)==='0,1,1,0,0');
 state[6]=1;state[3]=3;state[5]=2;
 await until(()=>reads.at(-1)==='0,3,0,0,2');
 edit('track',5);await until(()=>reads.at(-1)==='0,5,0,0,0');
 await wait(120);assert.equal(reads.at(-1),'0,5,0,0,0')
});
