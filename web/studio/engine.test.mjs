// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../../docs/app/engine.js';
function setup(){
 const events=[],engine=new Engine(8000,m=>events.push(m));
 const pads=Array.from({length:64},()=>({steps:[{}]}));
 Object.assign(pads[0],{take:1,rate:8000,n:400,a:0,pitch:0,fine:0,attack:0,release:.01,filter:'Off',pan:0,level:.5,steps:[{0:{},4:{},8:{},12:{}}]});
 engine.msg({op:'state',s:{pads,pattern:0,tempo:120,length:16,solos:[],master:1}});
 engine.msg({op:'sample',id:1,x:new Float32Array(400).fill(.5)});
 const render=(n,inputs=[])=>{
  const out=[new Float32Array(n),new Float32Array(n)];
  engine.process(inputs,out);return out[0]
 };
 return {engine,events,render}
}
test('one bar freeze and skip back agree across audio blocks',()=>{
 const {engine,events,render}=setup();
 engine.msg({op:'play'});engine.msg({op:'record',bars:1,left:1});
 for(let i=0;i<126;i++)render(128);
 engine.msg({op:'skip',bars:1});
 const takes=events.filter(m=>m.x);
 assert.equal(takes.length,2);
 assert.deepEqual(takes[0].x,takes[1].x);
 assert.equal(takes[0].x.length,16000);
 takes[0].x.forEach((v,i)=>assert.equal(v,i%4000<400?.25:0))
});
test('external steps do not free-run and gate leaves manual hits audible',()=>{
 const {engine,render}=setup();
 engine.msg({op:'step',pos:0,bpm:120});assert.equal(render(5000)[4000],0);
 engine.msg({op:'gate',value:0});engine.msg({op:'step',pos:4});assert.equal(render(32)[0],0);
 engine.msg({op:'hit',i:0});assert.equal(render(32)[0],.25)
});
test('watched pad reports the rendered slice position and clears when playback ends',()=>{
 const {engine,events,render}=setup();
 Object.assign(engine.s.pads[0],{a:100,n:200,pitch:12,reverse:true});
 engine.msg({op:'watchPad',i:0});
 engine.msg({op:'hit',i:0});
 render(32);
 assert.deepEqual(events.find(m=>m.playhead)?.playhead,{i:0,at:235});
 render(128);
 assert.deepEqual(events.filter(m=>m.playhead).at(-1).playhead,{i:0,at:-1});
 engine.msg({op:'watchPad',i:null});
 engine.msg({op:'hit',i:0});render(128);
 assert.equal(events.filter(m=>m.playhead).length,2)
});
test('record the selected USB input without monitoring it',()=>{
 const {engine,events,render}=setup();
 engine.msg({op:'source',source:'Input',channel:3});engine.msg({op:'record'});
 const input=new Float32Array(128).fill(.25);
 assert.ok(render(128,[null,null,input]).every(x=>x===0));
 engine.msg({op:'finish'});assert.deepEqual(events.find(m=>m.x).x,input)
});
test('bar cues land before the downbeat, restart or preserve phase, and cancel',()=>{
 const {engine:e,events}=setup();
 e.s.lengths=[16,64];e.s.pads[0].steps[1]={0:{}};
 const step=pos=>e.msg({op:'step',pos,bpm:120});
 step(2);
 e.msg({op:'cue',anticipated:true,pattern:1});e.msg({op:'cancelCue'});step(16);
 assert.equal(e.s.pattern,0);
 e.msg({op:'cue',pattern:1,restart:false});step(31);assert.equal(e.s.pattern,0);
 step(32);assert.equal(events.at(-1).pos,32);assert.equal(e.s.length,64);
 e.msg({op:'cue',pattern:1,scene:7,restart:true,mix:[[true,.3,false]],fx:{name:'Delay',x:.3,y:.1}});
 step(48);assert.equal(events.at(-1).pos,0);assert.equal(events.at(-2).launch.scene,7);
 assert.equal(e.voices.length,1);assert.equal(e.s.pads[0].level,.3);assert.equal(e.fx.name,'Delay')
});
test('song loops, announces the next scene and returns to slot one on stop',()=>{
 const {engine:e,events}=setup();
 e.msg({op:'plan',items:[{scene:1,pattern:0,bars:1},{scene:2,pattern:0,bars:2}]});
 for(let pos=0;pos<=48;pos++)e.msg({op:'step',pos});
 assert.deepEqual(events.filter(x=>x.launch).map(x=>[x.tick,x.launch.scene]),[[0,1],[16,2],[48,1]]);
 assert.equal(events.find(x=>x.tick===8).nextScene,2);
 e.msg({op:'stop'});e.msg({op:'step',pos:0});assert.equal(events.at(-2).launch.scene,1)
});
test('microtiming and ratchets use sample time, probability zero is silent',()=>{
 const {engine:e,render}=setup();
 e.s.pads[0].steps[0]={0:{chance:0},1:{micro:-20},2:{micro:20,repeat:2}};
 e.msg({op:'play'});const x=render(3000);
 assert.equal(x[799],0);assert.equal(x[800],.25);assert.equal(x[2199],0);
 assert.equal(x[2200],.25);assert.equal(x[2600],.25)
});
test('independent three-step pad cycle survives pattern wrap, swing delays odd steps',()=>{
 const {engine:e,render}=setup();
 e.s.pads[0].cycles=[3];e.s.swing=30;e.s.pads[0].steps[0]={1:{}};
 e.msg({op:'play'});const x=render(17000);
 assert.equal(x[1000],0);assert.equal(x[1300],.25);assert.equal(x[16300],.25)
});
test('MIDI Continue preserves local phase and remaining bars, Start rewinds the plan',()=>{
 const {engine:e,events}=setup();
 e.s.lengths=[16,64];e.s.pads[0].steps[1]={};
 const step=pos=>e.msg({op:'step',pos});
 e.msg({op:'plan',items:[{scene:0,pattern:0,bars:1},{scene:1,pattern:1,bars:3}]});
 for(let i=0;i<21;i++)step(i);
 e.msg({op:'stop',pause:true});step(21);
 assert.equal(events.at(-1).pos,5);
 step(32);assert.equal(e.s.pattern,1);
 step(64);assert.equal(e.s.pattern,0);
 e.msg({op:'stop'});step(0);
 assert.equal(events.at(-2).launch.scene,0)
});
test('cancel followed scenes independently of locally queued cues, stop never launches one',()=>{
 const {engine:e,events}=setup();
 e.msg({op:'step',pos:3});
 e.msg({op:'cue',followed:true,pattern:1});e.msg({op:'cancelCue'});
 assert.equal(e.cue,null);
 e.msg({op:'cue',pattern:1});e.msg({op:'cancelCue'});
 assert.equal(e.cue.pattern,1);
 e.msg({op:'stop'});
 assert.equal(events.filter(x=>x.launch).length,0);
 assert.equal(e.s.pattern,0)
});
test('new project isolates Skip Back, delay and filter memory',()=>{
 const {engine:e,render,events}=setup();
 e.msg({op:'play'});render(8000);e.msg({op:'stop'});e.msg({op:'panic'});
 e.msg({op:'project'});e.msg({op:'skip',seconds:1});
 assert.match(events.at(-1).error,/enough/);
 e.msg({op:'fx',name:'Delay',x:1,y:1});
 assert.ok(render(8000).every(v=>v===0));
 e.msg({op:'skip',seconds:1});
 assert.ok(events.at(-1).x.every(v=>v===0))
});
test('stalled external clock cannot return overwritten ring audio',()=>{
 const {engine:e,events}=setup();
 e.frame=e.ring.length+1;e.bars=[0,16000];
 e.msg({op:'skip',bars:1});
 assert.match(events.at(-1).error,/enough/)
});
test('recording ends at 120 seconds even across a block boundary, Freeze never returns a partial loop',()=>{
 const {engine:e,events,render}=setup();
 e.msg({op:'record'});e.frame=119*e.rate;render(128);
 assert.ok(e.rec);
 e.frame=120*e.rate-30;render(128);
 assert.equal(events.find(m=>m.x).x.length,120*e.rate);
 e.msg({op:'record',bars:8,left:8});e.msg({op:'step',pos:0});
 e.frame+=120*e.rate;render(128);
 assert.equal(events.filter(m=>m.x).length,1);
 assert.ok(events.some(m=>m.error?.includes('Freeze')))
});
test('jump starts on the selected song part and Once ends without cueing the first part',()=>{
 const {engine:e,events,render}=setup();
 e.msg({op:'plan',items:[{scene:2,pattern:0,bars:1},{scene:3,pattern:0,bars:1}],first:1,once:true});
 e.msg({op:'play'});render(16128);
 assert.deepEqual(events.filter(x=>x.launch).map(x=>x.launch.scene),[3]);
 assert.ok(events.some(x=>x.planEnded));
 assert.equal(e.seq,false);
 assert.equal(events.some(x=>x.nextScene!=null),false)
});
test('performance transitions stay finite, change audio and return to dry',()=>{
 for(const [gesture,name] of [['Build','Beat Repeat'],['Break','Reverb']]){
  const engine=new Engine(8000,()=>{});
  let changed=false;
  for(let step=0;step<=64;step++){
   engine.msg({op:'fx',gesture,name,x:step/64,y:.8*step/64});
   for(let i=0;i<500;i++,engine.frame++){
    const v=.2*Math.sin(engine.frame*.1),out=engine.effect(v,0);
    assert.ok(Number.isFinite(out)&&Math.abs(out)<2);
    if(Math.abs(out-v)>.05)changed=true
   }
  }
  assert.ok(changed);
  engine.msg({op:'fx'});assert.equal(engine.effect(.4,0),.4)
 }
});
