// SPDX-License-Identifier: MPL-2.0
const assert=require('node:assert/strict');
module.exports=async function testPerformance(p){
 const hit=a=>p.locator('[data-do="'+a+'"]').first().click();
 const pad=i=>p.locator('[data-macro="'+i+'"]');
 const xy=p.locator('.performDeck .xy');
 await hit('tab:3');
 for(const [width,height] of [[390,844],[375,667],[844,390]]){
  await p.setViewportSize({width,height});
  if(width>height)await hit('perfFull');
  await p.waitForTimeout(180);
  assert.ok(await p.locator('main').evaluate(el=>el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1),width+' overflow');
  if(width>height)await hit('perfFull')
 }
 await p.setViewportSize({width:390,height:844});
 await hit('perfPage');assert.equal(await p.locator('[data-fx]').count(),2);await hit('perfPage');
 await xy.tap({position:{x:80,y:60}});
 const point=await xy.innerText();await hit('latch');
 assert.equal(await xy.innerText(),point);await hit('dry');
 await hit('perfBank:Macros');assert.equal(await p.locator('[data-macro]').count(),8);
 await hit('perfEdit');await hit('macros');
 await p.locator('[data-set="macro.bars"]').selectOption('1');await hit('close');
 await hit('play');await pad(0).tap();await p.locator('[data-macro="0"].on').waitFor();
 await p.locator('[data-macro="0"].on').waitFor({state:'hidden'});
 assert.equal(await p.locator('#fxName').innerText(),'Beat Repeat');
 assert.equal(await p.locator('[data-do="latch"]').innerText(),'Release');
 await pad(1).tap();await p.locator('[data-cue="1"].playing').waitFor();
 assert.equal(await p.locator('.macro.on').count(),0);
 assert.equal(await p.locator('[data-do="latch"]').innerText(),'Latch');
 await hit('play');
 await hit('connect');await p.locator('#link.connected').waitFor();
 await p.evaluate(()=>{
  input.deliver([240,125,80,68,4,1,...Array.from({length:8},(_,i)=>[i+1,0,60,0]).flat(),247]);
  for(let i=1;i<=8;i++)input.deliver([240,125,80,68,9,i,9,0,74,55,93,42,247]);
  sent.length=0
 });
 await hit('perfBank:Mutes');await hit('perfMute:1');
 const messages=()=>p.evaluate(()=>sent.filter(d=>d[0]>=176&&d[0]<192));
 assert.deepEqual(await messages(),[]);
 await hit('perfEdit');await p.locator('[data-set=arm]').check();await hit('close');
 await hit('perfMute:1');await hit('perfMute:1');
 assert.deepEqual(await messages(),[[176,9,127],[176,9,0]]);
 await hit('xyTarget');await xy.tap({position:{x:80,y:60}});
 const cc=await messages();assert.equal(cc.length,6);
 assert.deepEqual(cc.slice(2,4).map(d=>d.slice(0,2)),[[177,74],[177,93]]);
 assert.deepEqual(cc.slice(-2),[[177,74,55],[177,93,42]]);
 await hit('latch');await xy.tap({position:{x:150,y:50}});
 assert.notDeepEqual((await messages()).slice(-2),cc.slice(-2));
 await hit('dry');assert.deepEqual((await messages()).slice(-2),cc.slice(-2));
 await hit('perfBank:Macros');await pad(4).tap();await pad(4).tap();
 assert.deepEqual((await messages()).slice(-2),[[177,9,127],[177,9,0]]);
 await hit('launch:2');
 await p.locator('[data-cue="2"].playing').waitFor();
 assert.ok(await p.evaluate(()=>sent.some(d=>d[0]===202&&d[1]===2)));
 await hit('perfEdit');await p.locator('[data-set=arm]').uncheck();
 await p.locator('[data-set="shortcut.0"]').selectOption('6');await hit('close');
 await p.reload();await hit('tab:3');await p.locator('[data-cue="6"]').waitFor()
};
