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
test('record the selected USB input without monitoring it',()=>{
 const {engine,events,render}=setup();
 engine.msg({op:'source',source:'Input',channel:3});engine.msg({op:'record'});
 const input=new Float32Array(128).fill(.25);
 assert.ok(render(128,[null,null,input]).every(x=>x===0));
 engine.msg({op:'finish'});assert.deepEqual(events.find(m=>m.x).x,input)
});
