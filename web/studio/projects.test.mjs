// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {PB,projectImage,projectSlots} from '../../docs/app/lib/backup.js';

function backup(version=2) {
 const u32=n=>[n&255,n>>>8&255,n>>>16&255,n>>>24];
 const count=version===2?24:22;
 const bytes=[76,77,56,66,version,0,count,0,0,0,0,0];
 bytes.push(...u32(PB.crc32(bytes)));
 for(let id=1;id<=count;id++){
  const payload=new Uint8Array(id%7===0?0:100).fill(id);
  bytes.push(id,0,payload.length,0,...u32(PB.crc32(payload)),...payload)
 }
 return Uint8Array.from([...bytes,...u32(PB.crc32(bytes))])
}

for(const version of [1,2])for(const from of [1,2,3])for(const to of [1,2,3]){
 test('v'+version+' slot '+from+' to '+to+' preserves all other objects',()=>{
  const original=backup(version);
  const copy=projectImage(original,from);
  assert.deepEqual(projectSlots(copy).map(p=>p.k+1),[from]);
  const result=PB.parse(projectImage(copy,from,to));
  const source=PB.parse(original).objs;
  assert.equal(result.left,17);
  for(const [index,record] of result.objs.entries()){
   const offset=index-1-7*(to-1);
   assert.equal(record.obj,index+1);
   if(offset<0||offset>=7)assert.equal(record.left,true);
   else {
    assert.ok(!record.left);
    assert.deepEqual(record.data,source[1+7*(from-1)+offset].data)
   }
  }
 })
}
test('rejects invalid slots, missing sources and damaged images',()=>{
 const bytes=projectImage(backup(),1);
 assert.throws(()=>projectImage(bytes,1,4));
 assert.throws(()=>projectImage(bytes,2,1));
 bytes[46]^=1;
 assert.throws(()=>projectImage(bytes,1,2))
})
