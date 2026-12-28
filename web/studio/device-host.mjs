// SPDX-License-Identifier: MPL-2.0
// Run from the repository root after fm1-loom/build.sh --host.
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {address,frame,decode,Link} from '../../docs/app/lib/device.js';
const boot='usb plug\nwait 300\nsysex F0 7D 50 44 05 F7\nwait 150\nsysex_out\n';
const send=d=>'sysex '+d.map(x=>x.toString(16).padStart(2,'0')).join(' ')+'\nwait 200\nsysex_out\n';
function run(script){
 const tmp=mkdtempSync(tmpdir()+'/loom-test-');
 try{
  writeFileSync(tmp+'/scenario.xy',boot+script);
  const p=spawnSync('app/build/host/loom_host',[tmp+'/scenario.xy',tmp],{cwd:'fm1-loom',encoding:'utf8'});
  assert.equal(p.status,0,p.stderr?.slice(-500));
  return (p.stdout+p.stderr).split('\n').filter(l=>l.includes('sysex< F0 7D 50 44 0D')).map(l=>l.split('sysex< ')[1].trim().split(/ +/).map(x=>parseInt(x,16)))
 }finally{rmSync(tmp,{recursive:true,force:true})}
}
const objects=[address(0,1),address(0,8,1,1),address(0),address(1),address(2,0,2),address(3,1,17),address(4,1,23)];
const reads=objects.map((a,i)=>send(frame(i+1,a))).join('');
const orig=run(reads),old=objects.map((a,i)=>decode(orig[i],a)),edits=old.map(b=>b.slice());
edits[0].set([60,64,67,0,100,4,255],3);
edits[1].set([32,48,52,55,59,90,16,2],2);
edits[2].set([1,4,0,0,110,0,0],3);
edits[3].set([1,1,2,4,1],2);
edits[4][3]=1;edits[4][15]=1;
for(const b of edits.slice(5)){b[3]=2;b[6]=b[5];b[21]=b[4]}
const writes=objects.map((a,i)=>send(frame(i+20,a,old[i],edits[i])));
const replies=run(writes.join('')+writes[0]+reads+'reboot\n'+boot+reads+'tap PLAY\nwait 100\n'+writes[0]);
const n=objects.length;
assert.deepEqual(replies.map(d=>d[6]),[...Array(n).fill(0),3,...Array(n*2).fill(0),2]);
for(let i=0;i<n;i++)for(const offset of [1+n,1+2*n])assert.deepEqual(decode(replies[offset+i],objects[i]),edits[i],'Object '+i+' at '+offset);
console.log('USB5 edits, stale write, playback guard and reboot verified');
const link=new Link(d=>link.receive(run(send(d))[0]));
for(const t of [0,1,10,11,13]){
 const dir=await link.request(address(5,t,1));
 const known=new Map(await link.targets(t,dir));
 assert.ok(known.size);
 if(t===1)assert.match(known.get(23),/fx II/);
 console.log('Target',t,known.size,'parameters')
}
const invalid=frame(50,objects[0],old[0],edits[0]);
invalid[22]^=1;
assert.equal(run(send(invalid))[0][6],1);
const lane=edits[6].slice();lane[2]=0;lane[261]=lane[5];
const empty=lane.slice();empty.fill(255,6);empty[3]=0;
const a=objects[6],check=send(frame(61,a));
const roundtrip=run(send(frame(60,a,old[6],lane))+'reboot\n'+boot+check+
 send(frame(62,a,lane,empty))+'reboot\n'+boot+check);
assert.deepEqual(decode(roundtrip[1],a),lane);
assert.deepEqual(decode(roundtrip[3],a),empty);
console.log('Corrupt write rejected, MOD step 256 and lane removal verified');

const notes=objects[0],status=address(7,1);
const liveWrite=i=>send(frame(80+i,objects[i],old[i],edits[i],true));
const live=run('tap PLAY\nwait 100\n'+send(frame(70,status))+liveWrite(0)+liveWrite(0)+
 send(frame(71,notes))+liveWrite(5)+liveWrite(6)+liveWrite(1)+writes[3]+
 'tap PLAY\nwait 100\nreboot\n'+boot+send(frame(72,notes)));
assert.deepEqual(live.map(d=>d[6]),[0,0,3,0,0,0,6,2,0]);
assert.equal(decode(live[0],status)[2],1);
assert.deepEqual(decode(live[3],notes),edits[0]);
assert.deepEqual(decode(live[8],notes),old[0]);
console.log('USB6 playback, RAM edits, conflicts, length guard and reboot verified');
