// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {Link,address,decode,frame} from '../../docs/app/lib/device.js';
import {simulateEditor} from './fake-editor.mjs';
import * as L from '../../docs/app/lib/loom_samples.js';

function setup(mutate=d=>d){
 const output={send(){}},link=new Link(d=>output.send(d));
 simulateEditor({deliver:d=>link.receive(mutate(d))},output,L);
 return link
}
test('USB5 binds checksums to address and payload',()=>{
 const a=address(4,1,300,7),b=new Uint8Array(262).fill(255);
 assert.deepEqual(a,[4,1,44,2,7]);
 const w=frame(1,a,b,b),d=[240,125,80,68,13,1,0,...w.slice(16)];
 assert.ok(w.slice(1,-1).every(v=>v>=0&&v<128));
 assert.deepEqual(decode(d,a),b);
 assert.throws(()=>decode(d,address(4,1,301,7)),/Damaged/);
 d[17]^=1;
 assert.throws(()=>decode(d,a),/Damaged/);
 assert.throws(()=>frame(1,a,b,b.slice(1)),/Invalid/);
 assert.throws(()=>address(3,14),/Invalid/)
});
test('read, write, verify and reject concurrent or stale edits',async()=>{
 const link=setup(),a=address(0,8),p=link.request(a);
 assert.throws(()=>link.request(a),/progress/);
 const b=await p,next=b.slice();next.set([60,64,67,71,100,16,254],3);
 assert.deepEqual(await link.save(a,b,next),next);
 await assert.rejects(link.save(a,b,b),/changed/);
 const interrupted=link.request(a);link.cancel();
 await assert.rejects(interrupted,/disconnected/)
});
test('target enumeration uses the project header and verifies the returned data',async()=>{
 const link=setup(),dir=await link.request(address(5,1,1));
 assert.deepEqual(await link.targets(1,dir),[[23,'Send']]);
 dir[0]++;
 await assert.rejects(link.targets(1,dir),/changed/);
 const bad=setup(d=>{d[15]^=1;return d});
 await assert.rejects(bad.request(address(1)),/Damaged/)
});
