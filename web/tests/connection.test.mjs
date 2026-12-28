// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {Bank,L} from '../../docs/app/lib/fm1.js';
import {makeAccess} from '../tests/fake-fm1.mjs';

test('disconnect aborts pending flash request and prevents retries on a stale port',async()=>{
 const sent=[],link=new L.Link({}, {send:d=>sent.push(d)});
 const reply=link.retry(12,[0],500);
 link.close();
 await assert.rejects(reply,/disconnected/);
 assert.equal(sent.length,1);
 assert.equal(link.wait,null)
});
test('a failed MIDI send leaves no timer and concurrent requests cannot steal replies',async()=>{
 const input={},output={send(){throw Error('USB')}},link=new L.Link(input,output);
 await assert.rejects(link.req(15,[]),/USB/);
 assert.equal(link.wait,null);
 output.send=()=>{};
 const first=link.req(15,[]);
 await assert.rejects(link.req(14,[]),/progress/);
 input.onmidimessage({data:[240,...L.HDR,15,2,247]});
 assert.deepEqual(await first,[2])
});
test('a reply from an old device cannot mark the current bank as read',async()=>{
 const bank=new Bank();
 bank.link={async req(){bank.link=null;return [2,0,0,0,0,0]}};
 await assert.rejects(bank.read(),/disconnected/);
 assert.equal(bank.readOk,false)
});
test('Studio protocol stages, writes and reads back slices and tracks output-only unplug',async()=>{
 const {access}=makeAccess(),out=access.outputs.get('o3');
 access.inputs.get('i3').name='LOOM-8 FM-1';
 out.name='MIDIOUT2 (LOOM-8 FM-1)';
 const bank=new Bank({midi:async()=>access});
 await bank.connect();await bank.read();
 bank.add({id:1,name:'Test',sr:32000,start:0,end:3200,samples:new Float32Array(3200),cuts:[0,1600]});
 const {img}=bank.plan();
 await L.sendBank(bank.link,img);await bank.read();
 assert.deepEqual(bank.items[0].cuts,[0,32768]);
 out.state='disconnected';
 assert.equal(bank.link.output.state,'disconnected');
 bank.link.close()
});
test('bank header offsets and lengths are checked even when the audio checksum matches',()=>{
 const img=L.userBank([{s:new Int16Array(1024),name:'A',root:60,rate:32000,bars:0}]);
 assert.equal(L.keptOf(img).length,1);
 for(const offset of [12,16,20]){
  const broken=img.slice();
  new DataView(broken.buffer).setUint32(L.ENT0+offset,broken.length+8192,true);
  assert.throws(()=>L.keptOf(broken),/Invalid sample bank entry/)
 }
});
