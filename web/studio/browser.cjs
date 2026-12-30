// SPDX-License-Identifier: MPL-2.0
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('fs'),assert=require('assert/strict'),http=require('http');
const live=process.argv.includes('live');
const server=http.createServer((req,res)=>{
 let file=req.url.split('?')[0];if(file.endsWith('/'))file+='index.html';
 if(!file.startsWith('/app/')||file.includes('..'))return res.writeHead(404).end();
 const data=fs.readFileSync('docs'+file);
 res.writeHead(200,{'Content-Type':({js:'application/javascript',css:'text/css',json:'application/json',html:'text/html',wav:'audio/wav',wasm:'application/wasm',png:'image/png',webmanifest:'application/manifest+json'})[file.split('.').pop()]});res.end(data)
});
(async()=>{
 if(!live)await new Promise(r=>server.listen(8921,'127.0.0.1',r));
 const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-proxy-server','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const p=await b.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 p.setDefaultTimeout(live?30000:8000);p.setDefaultNavigationTimeout(90000);
 let errors=[],sampleRequests=0;
 p.on('request',req=>{if(/\/samples\/[^/]+\.wav$/.test(req.url()))sampleRequests++});
 p.on('pageerror',e=>{errors.push(e.message);console.log('JS error',e.message)});
 p.on('console',m=>{if(m.type()==='error')console.log('error',m.text().slice(0,200))});
 p.on('dialog',d=>d.accept(d.message()==='Preset name'?'Test chords':undefined));
 const click=a=>p.locator('[data-do="'+a+'"]').first().click(),shot=n=>process.env.SCREENSHOTS&&p.screenshot({path:'DerivedData/web-'+n+'.png'});
 const wait=ms=>p.waitForTimeout(ms);
 const fn=fs.readFileSync('web/tests/fake-fm1.mjs','utf8').replace(/import .*;/,'').replaceAll('export ','');
 try{
 if(!live){
  const jam=await b.newPage({viewport:{width:375,height:667},isMobile:true,hasTouch:true});
  jam.on('pageerror',e=>errors.push(e.message));
  const hit=async a=>(await jam.locator('dialog[open]').count()?jam.locator('dialog[open]'):jam).locator('[data-do="'+a+'"]').first().click({timeout:5000});
  const read=async()=>jam.evaluate(async()=>{
   const db=await import('./lib/idb.js');
   return (await db.get('projects',+localStorage.getItem('loom-current')))?.state.pads
  });
  async function complete(){
   for(let retry=0;retry<120;retry++){
    const pads=await read();
    if(pads?.every(p=>p.take))return pads.map(p=>p.take);
    await jam.waitForTimeout(100)
   }
   throw Error('Banks did not load')
  }
  await jam.goto('http://127.0.0.1:8921/app/');
  const initial=await complete();
  const geometry=()=>jam.locator('.pads .pad').evaluateAll(pads=>pads.map(p=>{
   const {x,y,width,height}=p.getBoundingClientRect();
   const style=getComputedStyle(p);
   return [x,y,width,height,style.padding,style.fontSize,style.justifyContent,...[...p.children].map(c=>getComputedStyle(c).display)]
  }));
  for(const [width,height] of [[375,600],[375,667],[390,750],[430,932],[667,375],[844,390],[390,844]]){
   await jam.setViewportSize({width,height});
   await jam.waitForTimeout(100);
   const playPads=await geometry();
   assert.ok(playPads[0][3]>=44);
   if(process.env.SCREENSHOTS)await jam.screenshot({path:'DerivedData/web-play-'+width+'-'+height+'.png'});
   assert.equal(playPads.length,16);
   assert.ok(await jam.locator('main').evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1),'Play fits '+width);
   await hit('jam');
   assert.deepEqual(await geometry(),playPads);
   await hit('jam')
  }
  await jam.setViewportSize({width:375,height:667});
  assert.equal(new Set(initial).size,64);
  await hit('tab:1');
  assert.ok(await jam.locator('main').evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1));
  assert.equal((await jam.locator('.diceButton svg').boundingBox()).width,26);
  await hit('jam');
  for(const [width,height] of [[375,667],[844,390],[390,844]]){
   await jam.setViewportSize({width,height});
   assert.ok(await jam.locator('main').evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1),'Random fits '+width);
   if(process.env.SCREENSHOTS)await jam.screenshot({path:'DerivedData/web-random-'+width+'.png'})
  }
  const pad=i=>jam.locator('[data-pad="'+i+'"]');
  const box=await pad(0).boundingBox();
  const touch=await jam.context().newCDPSession(jam);
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+20,y:box.y+20}]});
  await jam.waitForTimeout(550);
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await pad(0).locator('.lockBadge').waitFor({timeout:3000});
  assert.deepEqual(await complete(),initial);
  await hit('soundLock');await pad(1).tap();await pad(2).tap();
  assert.equal(await jam.locator('.lockBadge').count(),3);
  await pad(1).tap();await pad(2).tap();
  await hit('randomPad');await hit('randomBank');
  await jam.locator('#notice').filter({hasText:'15 / 15'}).waitFor({timeout:6000});
  const rolled=await complete();
  assert.equal(rolled[0],initial[0]);assert.deepEqual(rolled.slice(16),initial.slice(16));
  assert.ok(rolled.slice(1,16).every((id,i)=>id!==initial[i+1]));
  await hit('more');await hit('undo');await jam.getByText('Undone',{exact:true}).waitFor();assert.deepEqual(await complete(),initial);
  await hit('more');await hit('redo');await jam.getByText('Redone',{exact:true}).waitFor();assert.deepEqual(await complete(),rolled);
  await jam.context().setOffline(true);await jam.reload();
  assert.deepEqual(await complete(),rolled);assert.ok((await read())[0].soundLock);
  await jam.context().setOffline(false);
  await hit('projects');await hit('duplicate');await jam.locator('[data-do^="openProject:"]').nth(1).waitFor();await hit('close');
  assert.deepEqual(await complete(),rolled);assert.ok((await read())[0].soundLock);
  await hit('bank:2');await hit('jam');await hit('play');await pad(32).tap();
  await jam.locator('[data-do=jamUndo]:enabled').waitFor({timeout:6000});
  assert.notEqual((await complete())[32],rolled[32]);
  await hit('jamUndo');assert.deepEqual(await complete(),rolled);
  assert.equal(await jam.locator('[data-do=play]').textContent(),'■');
  await hit('play');await hit('jam');assert.equal(await jam.locator('.jamDeck').count(),0);
  await hit('projects');await hit('newProject');
  await jam.locator('dialog[open]').waitFor({state:'hidden'});
  assert.notDeepEqual(await complete(),rolled);
  assert.ok(!(await read())[0].soundLock);
  await hit('projects');await hit('openProject:1');
  await jam.locator('dialog[open]').waitFor({state:'hidden'});
  assert.deepEqual(await complete(),rolled);
  jam.on('dialog',d=>d.accept());
  await hit('projects');
  const [backup]=await Promise.all([jam.waitForEvent('download'),hit('exportSession')]);
  const [picker]=await Promise.all([jam.waitForEvent('filechooser'),hit('restoreSession')]);
  await picker.setFiles(await backup.path());
  await jam.locator('dialog[open]').waitFor({state:'hidden',timeout:6000});
  assert.ok((await read())[0].soundLock);
  assert.equal(new Set(await complete()).size,64);
  await jam.context().setOffline(true);
  await hit('projects');await hit('newProject');
  await jam.locator('dialog[open]').waitFor({state:'hidden'});
  assert.equal(new Set(await complete()).size,64);
  await jam.close();
  console.log('Random banks, locks, history and offline reload OK');
  // Exercise migration of a pre-existing empty session in the remaining workflows.
  await p.addInitScript(()=>localStorage.setItem('loom-v1','{}'));
 }
 await p.goto((live?'https://similly.github.io/loom-companion/app/':'http://127.0.0.1:8921/app/'));
 if(!live){
  await p.waitForFunction(()=>navigator.serviceWorker.controller);
  await click('more');
  await p.locator('#cacheStatus').filter({hasText:'App ready to open offline'}).waitFor();
  assert.equal(sampleRequests,0);
  assert.equal(await p.evaluate(async()=>(await (await caches.open('loom-clips-v1')).keys()).length),0);
  await p.context().setOffline(true);
  await p.reload();
  await click('more');
  await p.locator('#cacheStatus').filter({hasText:'App ready to open offline'}).waitFor();
  assert.equal(await p.locator('.pad.loaded').count(),0);
  await p.context().setOffline(false);
  await p.locator('#body [data-do=takes]').click();
  await click('starter');
  await click('close');
 }
 await p.locator('[data-pad="0"].loaded').waitFor();
 const mockDevice=p=>p.evaluate(async code=>{
  window.PB=(await import('./lib/backup.js')).PB;
  const {L}=await import('./lib/fm1.js');window.testL=L;window.fake=Function('L',code+';return makeAccess()')(L);
  const a=fake.access;Object.defineProperty(navigator,'requestMIDIAccess',{value:async()=>a});
  window.input=a.inputs.get('i3');window.sent=[];const o=a.outputs.get('o3'),send=o.send.bind(o);o.send=d=>{window.sent.push(d);if(d[1]!==80&&d[0]===240)send(d)};
 },fn);
 if(!live){
  const stage=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  stage.on('dialog',d=>d.accept());stage.on('pageerror',e=>errors.push(e.message));
  stage.setDefaultTimeout(8000);
  await stage.goto(p.url());
  await stage.locator('[data-pad="0"].loaded').waitFor();
  await mockDevice(stage);
  await require('./perform.cjs')(stage);
  await stage.close();console.log('Perform scenes, MIDI XY, mutes and macros OK')
 }
 await mockDevice(p);
 await shot('play');
 if(!live){
  await click('progression');
  await click('addChord:0');
  await click('saveProgression');
  await p.getByRole('button',{name:'Test chords'}).waitFor();
  await click('progDel');
  await click('loadProg:0');
  assert.equal(await p.locator('.chords [data-index]').count(),1);
  await click('close');
 }
 // Simulate an iPhone web view that returns zero CSS safe-area insets.
 await p.evaluate(()=>Object.defineProperty(navigator,'userAgent',{configurable:true,value:'iPhone'}));
 for(const [width,height] of [[375,812],[390,844],[430,932]]){
  await p.setViewportSize({width,height});
  await p.evaluate(()=>window.dispatchEvent(new Event('resize')));
  const link=await p.locator('#link').boundingBox();
  const menu=await p.locator('[data-do=more]').boundingBox();
  assert.ok(link.y<20&&link.x>=width/2+104&&link.x+link.width<=width-16);
  assert.ok(menu.x+menu.width<=width/2-104);
  assert.equal(await p.locator('#link').innerText(),'Connect');
  assert.equal(await p.locator('#link').getAttribute('aria-label'),'Connect FM-1');
  assert.ok(await p.locator('#main').evaluate(el=>el.scrollHeight<=el.clientHeight+1));
  await shot('portrait-'+width)
 }
 await p.setViewportSize({width:844,height:390});
 await p.waitForFunction(()=>innerWidth===844&&innerHeight===390&&matchMedia('(orientation:landscape)').matches);
 await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 for(const [angle,side] of [[90,'left'],[-90,'right'],[90,'left']]){
  await p.evaluate(angle=>{
   Object.defineProperty(window,'orientation',{configurable:true,value:angle});
   window.dispatchEvent(new Event('orientationchange'))
  },angle);
  assert.equal(await p.locator('html').getAttribute('data-camera'),side);
  for(const mode of ['Pads','Keys','Chords']){
   await p.locator('[data-set=layout]').selectOption(mode);
   const area=await p.locator('.pads,.chordDeck,.keybed').evaluate(el=>el.getBoundingClientRect().toJSON());
   assert.ok(area.x>=(angle===90?64:24)&&area.x+area.width<=844-(angle===90?24:64));
   assert.ok(area.width>=750);
   await shot('camera-'+side+mode)
  }
 }
 await p.locator('[data-set=layout]').selectOption('Pads');
 await click('more');
 const camera=p.locator('[data-set=camera]');
 await camera.selectOption('right');
 assert.equal(await p.locator('html').getAttribute('data-camera'),'right');
 await camera.selectOption('auto');await click('close');
 await p.evaluate(()=>{delete navigator.userAgent;delete window.orientation;window.dispatchEvent(new Event('resize'))});
 await p.locator('[data-set=layout]').selectOption('Keys');
 await p.locator('body.full .key').first().waitFor();
 const keys=await p.locator('.key:not(.black)').evaluateAll(els=>els.map(e=>({n:+e.dataset.key,x:e.getBoundingClientRect().x})).sort((a,b)=>a.x-b.x));
 assert.equal(keys.length,14);
 assert.ok(keys.every((k,i)=>!i||k.n>keys[i-1].n));
 await p.locator('[data-set=layout]').selectOption('Pads');
 await p.setViewportSize({width:390,height:844});await wait(180);
 await p.locator('[data-pad="0"]').tap();await click('tab:2');
 await click('moreSteps');await p.locator('[data-set=length]').selectOption('256');
 await p.locator('[data-set=page]').selectOption('15');
 await p.locator('.step[data-step="255"]').last().tap();
 await click('undo');assert.equal(await p.locator('[data-set=page]').inputValue(),'15');assert.equal(await p.locator('.step.on').count(),0);
 await click('redo');assert.equal(await p.locator('[data-set=page]').inputValue(),'15');
 assert.equal(await p.locator('.step.on').count(),2);
 await p.locator('.step[data-step="255"]').last().tap();
 await click('moreSteps');await p.locator('[data-set=length]').selectOption('16');
 // A swipe is one edit. A fill variation opens a free pattern and leaves the source intact.
 const firstKey=await p.locator('.beatKeys [data-step="0"]').boundingBox();
 const fourthKey=await p.locator('.beatKeys [data-step="3"]').boundingBox();
 await p.mouse.move(firstKey.x+10,firstKey.y+10);
 await p.mouse.down();await p.mouse.move(fourthKey.x+10,fourthKey.y+10,{steps:8});await p.mouse.up();
 assert.equal(await p.locator('.beatKeys .on').count(),4);
 await click('undo');assert.equal(await p.locator('.beatKeys .on').count(),0);
 await click('variations');
 await p.locator('[data-set=variationKind]').selectOption('Fill');
 await click('previewVariation');await click('commitVariation');
 await p.waitForFunction(()=>document.querySelector('[data-set=patternPick]').value==='1');
 assert.equal(await p.locator('.beatKeys .on').count(),2);
 await p.locator('[data-set=patternPick]').selectOption('0');
 await p.waitForFunction(()=>!document.querySelector('.beatKeys .on'));
 await click('arr:Scenes');await click('launch:1');
 await p.locator('[data-do="launch:1"].current').waitFor();
 await click('snapshot');await click('launch:0');
 await p.locator('[data-do="launch:0"].current').waitFor();
 await click('arr:Song');await click('addPart');await click('arr:Automation');
 await click('addLane');await p.locator('[data-set=shape]').selectOption('Sine');await click('draw');
 await click('arr:Steps');
 for(const k of [0,4,8,12])await p.locator('.step[data-step="'+k+'"]').last().tap();
 await click('play');await wait(320);
 console.log('seq',await p.locator('.step.on').count(),await p.locator('.lit').count());
 await shot('seq');await click('tab:3');await click('resample');await wait(1250);await click('resample');await wait(350);await click('play');
 await click('tab:1');await shot('sampler');
 console.log('record',await p.locator('[data-pad="4"]').textContent());
 // An empty pad must not pass its touch through to the first take.
 for(const [width,height] of [[375,667],[844,390],[390,844]]){
  await p.setViewportSize({width,height});
  assert.ok(await p.locator('main').evaluate(el=>el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1),'Sample fits '+width)
 }
 for(const i of [12,13,14,15]){
  await p.locator('[data-pad="'+i+'"]').tap();
  await p.locator('dialog[open] #title').filter({hasText:'Assign A'+(i+1)}).waitFor();
  await click('close');
  assert.equal(await p.locator('[data-pad="'+i+'"].loaded').count(),0)
 }
 await p.locator('[data-pad="0"]').tap();
 await click('trimClip');await click('modeChop');await click('modeTrim');await click('close');
 await click('mine');await p.locator('#found .panel').first().waitFor();await click('close');
 await click('samples');
 const crate=k=>p.locator('[data-crate="'+k+'"]').click();
 await crate('quick:Drums');await crate('clear');
 await click('sample:817609-1');await p.locator('[data-do="use:chop"]').waitFor();
 assert.match(await p.locator('[data-do="use:pad"]').innerText(),/A06/);
 await shot('library');await click('use:chop');
 await click('even:8');await p.locator('[data-do="slice:3"]').tap();
 assert.equal(await p.locator('#slices .playing').innerText(),'04');
 assert.match(await p.locator('[data-do="distribute"]').innerText(),/B01.*B08/);
 await click('audition');await wait(150);await shot('edit');await click('distribute');await p.locator('[data-pad="23"].loaded').waitFor();
 assert.equal(await p.locator('.pad.loaded').count(),8);
 await click('projects');
 const [file]=await Promise.all([p.waitForEvent('download'),click('exportSession')]);
 const [chooser]=await Promise.all([p.waitForEvent('filechooser'),click('restoreSession')]);
 await chooser.setFiles(await file.path());await p.locator('dialog').waitFor({state:'hidden'});
 assert.equal(await p.locator('.pad.loaded').count(),8);console.log('session roundtrip OK');
 await click('tab:0');await click('connect');await p.locator('#link.connected').waitFor();
 // A real firmware fixture exercises the renderer when the firmware checkout is present.
 const previewFixture='fm1-loom/tests/fixtures/format38.loom8';
 const fixture=fs.existsSync(previewFixture)?[...fs.readFileSync(previewFixture)]:null;
 // Simulate the backup stream and the device's restore reads on the same MIDI pair.
 await p.evaluate(fixture=>{
  const output=fake.access.outputs.get('o3'),send=output.send.bind(output);
  const le=n=>[n&255,n>>>8&255,n>>>16&255,n>>>24];
  const image=[76,77,56,66,2,0,24,0,0,0,0,0];
  image.push(...le(PB.crc32(image)));
  const source=fixture?PB.parse(Uint8Array.from(fixture)).objs:null;
  for(let id=1;id<=24;id++){
   const data=source&&id<=8?[...source[id-1].data]:Array(70).fill(id);
   image.push(id,0,...le(data.length).slice(0,2),...le(PB.crc32(data)),...data)
  }
  image.push(...le(PB.crc32(image)));
  const reply=(cmd,body)=>input.deliver(PB.frame(cmd,body));
  const request=(addr,len)=>reply(48,[0,...le(addr),...le(len).slice(0,3)]);
  let size;
  output.send=d=>{
   const frame=PB.parseFrame(d);
   if(!frame)return send(d);
   if(frame.cmd===66){
    for(let i=0;i<image.length;i+=128)reply(66,[...le(i),...image.slice(i,i+128)]);
    reply(67,[...le(image.length),...le(PB.crc32(image)),0,0])
   }else if(frame.cmd===65){
    window.restored=[];
    size=frame.body[0]+256*frame.body[1];
    request(0,512)
   }else if(frame.cmd===48){
    if(frame.body[4]===193)return request(0xc0000000,8);
    if(frame.body[4]===192)return;
    restored.push(...frame.body.slice(8));
    if(restored.length===size)request(0xc1000000,8);
    else request(restored.length,Math.min(512,size-restored.length))
   }
  }
 },fixture);
 await click('projects');await click('fmSave:1');
 await p.fill('#fmName','Night drive');await p.click('#fmSubmit');
 const copy=p.locator('.fmCopy').filter({hasText:'Night drive'}).first();
 await copy.waitFor({timeout:30000});await shot('projects');
 if(fixture){
  const preview=copy.locator('[data-do^="fmPreview:"]');
  await preview.click();
  await preview.filter({hasText:'Stop'}).waitFor();
  await preview.click();
  await copy.locator('summary').click();
  await copy.getByText('Update from FM-1').click();
  await p.locator('[data-do^="fmRefresh:"][data-do$=":1"]').click();
  await preview.waitFor({timeout:30000});
  assert.equal(await copy.count(),1);
  await copy.locator('summary').click();
  const [wav]=await Promise.all([p.waitForEvent('download'),copy.getByText('Download WAV').click()]);
  assert.equal(fs.readFileSync(await wav.path()).toString('ascii',8,12),'WAVE');
  await copy.locator('summary').click()
 }
 await copy.locator('summary').click();
 await copy.getByText('Rename').click();await p.fill('#fmName','Daylight');await p.click('#fmSubmit');
 await p.locator('.fmCopy').filter({hasText:'Daylight'}).getByRole('button',{name:'Load',exact:true}).click();
 await p.locator('[data-do^="fmTarget:"][data-do$=":3"]').click();
 await p.getByText('Previous slot contents (1)').waitFor();
 await p.evaluate(fixture=>{
  const records=PB.parse(Uint8Array.from(restored)).objs;
  const source=fixture?PB.parse(Uint8Array.from(fixture)).objs.slice(1,8).map(o=>[...o.data]):
   Array.from({length:7},(_,i)=>Array(70).fill(i+2));
  if(records.some((o,i)=>i<15||i>21?!o.left:o.left||String(o.data)!==String(source[i-15]))){
   throw Error('Restore changed records outside the chosen slot or did not match the saved project.')
  }
 },fixture);
 const saved=p.locator('.fmCopy').filter({hasText:'Daylight'}).first();
 await saved.locator('summary').click();
 const [projectFile]=await Promise.all([p.waitForEvent('download'),saved.getByText('Export .loom8').click()]);
 const [projectChooser]=await Promise.all([p.waitForEvent('filechooser'),click('fmImport')]);
 await projectChooser.setFiles(await projectFile.path());
 await p.fill('#fmName','Imported');await p.click('#fmSubmit');
 const imported=p.locator('.fmCopy').filter({hasText:'Imported'});
 await imported.locator('summary').click();await imported.getByText('Delete').click();
 await imported.waitFor({state:'detached'});
 await click('deviceFiles');await p.locator('[data-do=captureDevice]').waitFor();
 await click('fmProjects');await saved.waitFor();
 await click('close');console.log('FM-1 slot roundtrip OK');
 await p.evaluate(()=>{input.deliver([240,125,80,68,4,3,1,8,36,11,2,64,0,0,3,1,0,0,4,2,0,0,5,0,0,0,6,3,0,0,7,4,0,0,8,5,0,0,247]);input.deliver([240,125,80,68,6,1,0,0,0,3,1,0,0,1,0,3,4,0,0,0,60,64,67,0,247])});
 await p.evaluate(async code=>{
  const L=window.testL;
  Function(code+';return simulateEditor')()(input,fake.access.outputs.get('o3'),L)
 },fs.readFileSync('web/studio/fake-editor.mjs','utf8').replace('export ',''));
 await click('more');await p.locator('#body [data-do=deviceEdit]').click();
 const edit=k=>p.locator('[data-edit="'+k+'"]'),hit=k=>edit(k).click();
 const commit=async()=>{await hit('save');await p.locator('.editBar').filter({hasText:'Verified'}).waitFor()};
 await edit('track').selectOption('0');await hit('note:0:0');await commit();
 await edit('track').selectOption('8');await hit('note:0:60');await hit('note:0:64');await commit();
 await hit('kind:1');await hit('add');await commit();
 await hit('kind:2');await hit('mute:1');await commit();
 await hit('kind:3');await hit('curve:Sine');await commit();
 await hit('kind:4');await edit('track').selectOption('11');await p.locator('.lanePlot').click();await commit();
 await p.locator('dialog [data-do=close]').click();
 await click('tab:4');await click('mixPage:Levels');
 await p.evaluate(()=>input.deliver([240,125,80,68,9,3,7,83,9,0,247]));
 await p.waitForFunction(()=>document.querySelector('[data-set="cc.3.7"]').value==='83');
 await p.locator('[data-set=arm]').check();
 await p.locator('[data-set="cc.3.7"]').press('ArrowUp');
 assert.deepEqual(await p.evaluate(()=>sent.filter(x=>x[0]===178).map(x=>Array.from(x))),[[178,7,84]]);
 await click('tab:2');await click('arr:Scenes');await click('arrMidi');await p.locator('[data-set=followScene]').check();await click('close');
 await p.evaluate(()=>{input.deliver([250]);input.deliver([248]);input.deliver([240,125,80,68,10,5,247]);for(let k=0;k<96;k++)input.deliver([248])});
 await p.locator('[data-do="launch:4"].current').waitFor();
 await p.evaluate(()=>{input.deliver([240,125,80,68,10,7,247]);input.deliver([240,125,80,68,10,0,247]);for(let k=0;k<96;k++)input.deliver([248]);input.deliver([252])});
 await wait(200);assert.match(await p.locator('.sceneCard.current b').innerText(),/^5 ·/);
 await click('tab:0');
 await p.locator('[data-chord="0"]').tap();await shot('cond');
 assert.deepEqual(await p.evaluate(()=>sent.filter(d=>d[4]===7).map(d=>Array.from(d))),[[240,125,80,68,7,48,52,55,0,247],[240,125,80,68,7,0,0,0,0,247]]);
 const cdp=await p.context().newCDPSession(p);
 const touch=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
 const point=(id,r,x=.5,y=.5)=>({id,x:r.x+r.width*x,y:r.y+r.height*y});
 for(const [width,height] of [[390,844],[844,390],[667,320]]){
  await p.setViewportSize({width,height});
  await p.waitForFunction(()=>document.body.classList.contains('full')===(innerWidth>innerHeight));
  const r=await p.locator('.wheel').boundingBox();
  assert.ok(r.width>150&&Math.abs(r.height-r.width)<1);
  const a=point(1,await p.locator('[data-chord="0"]').boundingBox());
  const center=point(2,r);
  await touch('touchStart',a);
  await touch('touchStart',a,center);
  await touch('touchMove',a,point(2,r,.5,.1));
  await p.locator('.wheel.modified').waitFor();
  assert.equal(await p.locator('.wheel .selected').innerText(),'7');
  assert.equal(await p.locator('#chordName').innerText(),'Cmaj7');
  const sentNotes=()=>p.evaluate(()=>Array.from(sent.filter(d=>d[4]===7).at(-1)).slice(5,9));
  assert.deepEqual(await sentNotes(),[48,52,55,59]);
  assert.ok(point(2,await p.locator('.stick').boundingBox()).y<center.y-r.height*.19);
  await shot('chord-'+width);
  await touch('touchMove',a,center);
  await p.locator('.wheel.modified').waitFor({state:'hidden'});
  assert.deepEqual(await sentNotes(),[48,52,55,0]);
  await touch('touchMove',a,point(2,r,.1,.5));
  await p.locator('.wheel.modified').waitFor();
  await touch('touchEnd');await wait(250);
  assert.deepEqual(await sentNotes(),[0,0,0,0]);
  assert.ok(Math.abs(point(2,await p.locator('.stick').boundingBox()).x-center.x)<1);
 }
 await click('full');await p.locator('nav').waitFor();
 await p.setViewportSize({width:390,height:844});await wait(180);
 await p.evaluate(()=>{input.deliver([250]);for(let i=0;i<36;i++)input.deliver([248])});await wait(150);console.log('clock',await p.locator('#transport').textContent());
 await p.evaluate(()=>input.deliver([252]));if(!await p.locator('dialog').isVisible())await click('connect');
 await click('readBank');await click('bankSelect');await p.locator('[data-do^="stage:"]').last().click();await click('write');await p.locator('[data-do="bankTake:0"]').waitFor();assert.equal(await p.evaluate(()=>fake.fm1.count()),1);
 await click('close');await click('more');
 if(!live){
  await click('midiwebOffline');
  const [offlineFile]=await Promise.all([p.waitForEvent('download'),click('exportMidiwebOffline')]);
  const html=fs.readFileSync(await offlineFile.path(),'utf8');
  assert.match(html,/window.travelCatalog=\[\];window.travelSounds=\{\}/);
  const local=await b.newPage();
  await local.route('**/*',route=>route.request().isNavigationRequest()
   ?route.fulfill({contentType:'text/html',body:html}):route.abort());
  await local.goto('https://localhost/offline.html');
  await local.locator('[data-do=more]').click();
  await local.locator('#cacheStatus').filter({hasText:'0 embedded sounds'}).waitFor();
  await local.close();
  await click('close');await click('more');
  await click('offlineSamples');
  await p.locator('#offlineSampleStatus').filter({hasText:'400 sounds available offline'}).waitFor({timeout:100000});
  const catalog=await p.evaluate(async()=>await (await fetch('./samples/index.json')).json());
  const cached=()=>p.evaluate(async()=>(await (await caches.open('loom-clips-v1')).keys()).map(key=>key.url.split('/').pop().slice(0,-4)).sort());
  assert.deepEqual(await cached(),catalog.filter(item=>item.travel).map(item=>item.id).sort());
  await click('close');await click('tab:1');await click('samples');
  await p.locator('[data-crate="tab:Discover"]').click();
  const pack=catalog.find(item=>!item.travel).pack;
  await p.locator('[data-crate="download:'+pack+'"]').click();
  await p.locator('[data-crate="remove:'+pack+'"]').waitFor({timeout:100000});
  assert.deepEqual(await cached(),catalog.filter(item=>item.travel||item.pack===pack).map(item=>item.id).sort());
 }else await click('close');
 await p.context().setOffline(true);
 await p.reload();
 await click('samples');await click('sample:817609-1');
 await p.locator('[data-do="use:chop"]').waitFor();console.log('offline OK');
 assert.equal(errors.length,0);
 }catch(e){console.error(e.stack.slice(-400),await p.locator('body').innerText().then(x=>x.slice(-330)));await shot('error');process.exitCode=1}
 finally{await b.close();server.close()}
})()
