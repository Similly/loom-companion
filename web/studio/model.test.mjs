// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../docs/app/lib/model.js';
import {PB} from '../../docs/app/lib/backup.js';
const project=()=>m.extend({length:64,pattern:3,pads:Array.from({length:64},()=>({steps:[{},{},{},{12:{pitch:5}}]}))});
test('original four-pattern sessions retain notes without shared new rows',()=>{
 const p=m.validate(project());
 assert.equal(p.pads[0].steps[3][12].pitch,5);
 p.pads[0].steps[15][255]={};assert.equal(p.pads[1].steps[15][255],undefined);
 assert.equal(p.lengths[15],64);assert.equal(p.scenes.length,32)
});
test('invalid arrangement or MIDI destinations are rejected',()=>{
 for(const bad of [{scene:32},{song:[{scene:50,bars:2}]},{chain:[16]},{mixer:{'12.7':64}},{lanes:[{track:2,cc:93,bars:2,values:[0]}]}]){
  assert.throws(()=>m.validate({...project(),...bad}))
 }
});
test('free banks are preferred, no overwrite even with detached steps',()=>{
 const pads=Array.from({length:64},()=>({steps:m.sequence()}));
 pads[3].take=1;pads[16].steps[15][0]={};
 assert.deepEqual(m.destinations(pads,0,3),[32,33,34]);
 for(const p of pads)p.take=1;
 assert.deepEqual(m.destinations(pads,0,3),[])
});
test('MIDI remapping refuses shared track and master channels',()=>{
 const tracks=[{id:1,ch:11},{id:2,ch:4},{id:3,ch:4}];
 assert.equal(m.midiChannel(tracks,1),11);assert.equal(m.midiChannel(tracks,11),null);
 assert.equal(m.midiChannel(tracks,3),null)
});
test('grid interpolation, voice leading and device backup checksum',()=>{
 const values=m.curve('Linear',16,127,0,4);assert.deepEqual(values.slice(-4),[0,0,0,0]);
 assert.deepEqual(m.lead([{notes:[48,53]},{notes:[62,65]}])[1].notes,[50,53]);
 const data=Uint8Array.of(1,2,3),img=new Uint8Array(20);
 img.set([76,77,56,66,2]);new DataView(img.buffer).setUint32(16,PB.crc32(img,0,16),true);
 const joined=PB.join(img,[{tag:'LSMP',data}]);assert.deepEqual(PB.split(joined).sections[0].data,data);
 joined[28]++;assert.throws(()=>PB.split(joined));
});
test('smooth chords stay in register through ascending and descending loops',()=>{
 const tonic=[48,52,55],fourth=[53,57,60],fifth=[55,59,62];
 for(const loop of [[tonic,fourth,fifth],[tonic,fifth,fourth]]){
  const chords=Array(100).fill(loop).flat().map(notes=>({notes}));
  const result=m.lead(chords);
  result.forEach(({notes},i)=>{
   assert.deepEqual(notes,result[i%3].notes);
   if(i%3===0)assert.deepEqual(notes,tonic);
   assert.deepEqual(notes.map(n=>n%12).sort(),chords[i].notes.map(n=>n%12).sort())
  })
 }
});
test('repeating a ninth preserves its extension and a fresh octave starts independently',()=>{
 const ninth=[48,52,55,59,62];
 assert.deepEqual(m.smoothNotes(ninth,ninth,48),ninth);
 const higher=ninth.map(n=>n+12);
 assert.deepEqual(m.smoothNotes(higher,[],undefined),higher);
 assert.deepEqual(m.smoothNotes([53,57,60],[48,52,55],48),[48,53,57])
});
test('variation respects independent cycles, inactive steps and source locks',()=>{
 const s=project(),p=s.pads[0];
 p.take=1;p.cycles[3]=5;p.steps[3][4]={velocity:82};
 const draft=m.vary(s,'Rotate',.125,0);
 assert.equal(draft.rows[0][0].velocity,82);
 assert.equal(draft.rows[0][12].pitch,5);
 draft.rows[0][0].velocity=52;
 assert.equal(p.steps[3][4].velocity,82);
 assert.deepEqual(Object.keys(p.steps[3]),['4','12']);
 assert.ok(Object.keys(m.vary(s,'Fill',1,0).rows[0]).length>2)
});

test('bulk loads skip locked and sequenced starter pads',()=>{
 const pads=Array.from({length:64},()=>({take:1,jamSlot:true,steps:m.sequence()}));
 pads[0].soundLock=true;pads[16].steps[0][1]={};
 assert.equal(m.destinations(pads,0,16)[0],32);
 assert.ok(!m.replaceable(pads[0])&&!m.replaceable(pads[16]))
});
test('live set migration preserves custom macros and never recreates deleted pads',()=>{
 const a=project(),b=project();
 assert.equal(a.macros.length,8);
 a.macros[0].moves[0].track=5;
 assert.equal(b.macros[0].moves[0].track,2);
 delete a.performance;a.macros=a.macros.slice(0,1);
 assert.equal(m.validate(m.extend(a)).macros.length,1);
 a.macros=[];assert.equal(m.extend(a).macros.length,0);
 for(const bad of [{scenes:[1,2,3,32]},{axes:[{track:0,cc:9},{track:1,cc:9}]},{fx:Array(10).fill(0)}]){
  assert.throws(()=>m.validate({...a,performance:{...a.performance,...bad}}))
 }
});
