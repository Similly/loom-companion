// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as lib from '../../docs/app/lib/library.js';
import {readWav} from '../../docs/app/lib/loom_samples.js';
const get=name=>readFileSync(new URL('../../docs/app/samples/'+name,import.meta.url));
const items=JSON.parse(get('index.json'));

test('The web catalog has unique mono WAVs, attribution and complete offline selections',()=>{
 assert.equal(items.length,1500);
 for(const key of ['id','sha256'])assert.equal(new Set(items.map(t=>t[key])).size,items.length);
 for(const [key,n] of [['essential',150],['travel',400],['voices',400]])assert.equal(items.filter(t=>t[key]).length,n);
 assert.equal(new Set(items.filter(t=>t.travel).map(t=>t.pack)).size,27);
 for(const id of ['817609-1','hit-388431','hit-388446','hit-388428','hit-388447'])assert.ok(items.some(t=>t.id===id&&t.essential&&t.travel),id);
 for(const t of items){
  assert.match(t.id,/^[a-z0-9-]+$/i);
  assert.ok(t.artist&&t.original&&t.url.startsWith('https://'),t.id);
  assert.equal(t.license,'https://creativecommons.org/publicdomain/zero/1.0/');
  assert.ok(Number.isInteger(t.root)&&t.root>=0&&t.root<=127,t.id);
  const bytes=get(t.id+'.wav');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),t.sha256,t.id);
  assert.equal(bytes.readUInt16LE(22),1);
  assert.equal(bytes.readUInt16LE(34),16);
  const {x,rate}=readWav(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length));
  assert.equal(rate,32000);assert.equal(x.length,t.frames,t.id);
 }
});
test('Note selection respects velocity layers and matches across the octave boundary',()=>{
 const rows=[{root:59,velocity:20},{root:59,velocity:110},{root:61}];
 assert.equal(lib.nearest(rows,59,96),rows[1]);
 assert.equal(lib.match(rows[1],120,0).delta,1);
 assert.equal(lib.match({root:60,bpm:120},120,0).exact,true);
 assert.equal(lib.match({root:60,bpm:60},120,0).compatible,false)
});
test('All flips preserve the input and produce finite nonempty audio',()=>{
 const bytes=get('817609-1.wav'),x=Float32Array.from(readWav(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length)).x),copy=x.slice();
 for(const mode of lib.effects){
  const y=lib.flip(x,32000,mode,120);
  assert.ok(y.some(v=>v!==0)&&y.every(Number.isFinite),mode);
  assert.deepEqual(x,copy)
 }
 assert.equal(lib.stretch(x,32000,2,-3).length,Math.round(x.length/2))
});
test('ZIP exchange preserves metadata and detects damaged audio',async()=>{
 const b=await lib.zip([['ö.wav',new Uint8Array([5,6])],['loom.json',new TextEncoder().encode('[]')]]).arrayBuffer();
 const files=await lib.unzip(b);
 assert.deepEqual([...files.get('ö.wav')],[5,6]);
 assert.equal(files.size,2);
 new Uint8Array(b)[36]^=1;
 await assert.rejects(lib.unzip(b),/Damaged/)
});

test('jam banks keep pad roles and avoid duplicates across the project',()=>{
 const plan=lib.jamPlan(items,'House',new Set(),Array.from({length:64}).keys());
 assert.equal(new Set([...plan.values()].map(t=>t.id)).size,64);
 assert.match(plan.get(0).instrument,/kick/i);
 assert.match(plan.get(2).instrument,/snare/i);
 assert.equal(plan.get(16).group,'Breaks');
 assert.equal(plan.get(32).group,'Bass');
 assert.equal(plan.get(48).group,'Vocals');
 const used=new Set([...plan.values()].map(t=>t.id));
 const next=lib.jamPlan(items,'House',new Set(used),[32]).get(32);
 assert.equal(next.group,'Bass');assert.ok(!used.has(next.id));
 assert.equal(lib.jamPlan([next],'Jazz',new Set(),[1,2,3]).size,1)
});
