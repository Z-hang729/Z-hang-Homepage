import {spawn} from 'node:child_process';
import {cpSync,existsSync,mkdirSync,readFileSync,writeFileSync,createWriteStream} from 'node:fs';
import {createServer} from 'node:net';
import path from 'node:path';
import assert from 'node:assert/strict';
import {normalizeFileMetadata} from '../src/lib/files.mjs';
const root=process.cwd(),isolated=path.join(root,'.local',`library-browser-qa-${Date.now()}`),out=path.join(root,'.local','qa','library');
mkdirSync(isolated,{recursive:true});mkdirSync(out,{recursive:true});
for(const folder of ['src','public','scripts'])cpSync(path.join(root,folder),path.join(isolated,folder),{recursive:true});
for(const file of ['astro.config.mjs','package.json','tsconfig.json'])cpSync(path.join(root,file),path.join(isolated,file));
const config=path.join(isolated,'astro.config.mjs');writeFileSync(config,readFileSync(config,'utf8').replace('vite: { plugins:',`vite: { server: { fs: { allow: [${JSON.stringify(isolated)},${JSON.stringify(path.join(root,'node_modules'))}] } }, plugins:`));
const records=path.join(isolated,'src','data','files');mkdirSync(records,{recursive:true});
const data=[
 {id:'qa-library-report',name:'Solar-report.pdf',size:12,relativePath:'QA Library/Reports/Solar-report.pdf',description:'**Calibrated** solar report\n\n<script>globalThis.libraryExecuted=true</script>',relatedResearch:['tio-image-alignment'],relatedNote:['electrodynamics'],tags:['QA Library','TiO'],updatedAt:'2026-10-06T00:00:00Z'},
 {id:'qa-library-code',name:'Align.pro',size:8,relativePath:'QA Library/Code/Align.pro',relatedResearch:['tio-image-alignment'],tags:['QA Library','IDL'],updatedAt:'2026-10-05T00:00:00Z'},
 {id:'qa-library-data',name:'Observation.fts',size:20*1024**3,relativePath:'QA Library/Data/Observation.fts',folderId:'qa-library-large',folderName:'QA Large Dataset',tags:['QA Library','TiO'],updatedAt:'2026-10-04T00:00:00Z'},
 {id:'qa-library-other',name:'Original.unknown',size:5,relativePath:'QA Library/Original.unknown',tags:['QA Library'],updatedAt:'2026-10-03T00:00:00Z'},
 {id:'qa-library-unlisted',name:'Unlisted.txt',size:5,relativePath:'QA Hidden/Unlisted.txt',relatedNote:['electrodynamics'],tags:['QA Library'],visibility:'unlisted',updatedAt:'2026-10-02T00:00:00Z'},
];
for(const item of data){const record=normalizeFileMetadata({...item,storageProvider:'github-repository',downloadUrl:'/documents/demo-handout.pdf',category:'general',uploadedAt:'2026-09-01T00:00:00Z'});writeFileSync(path.join(records,`${item.id}.json`),JSON.stringify(record));}
const availablePort=async()=>{const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;};
const port=await availablePort(),debugPort=await availablePort(),origin=`http://127.0.0.1:${port}`,base='/Z-hang-Homepage',pause=ms=>new Promise(resolve=>setTimeout(resolve,ms)),results={checks:[],errors:[],screenshots:[]};
const serverLog=path.join(out,'dev-server.log'),logStream=createWriteStream(serverLog,{flags:'w'});let serverLogTail='';
const server=spawn(process.execPath,[path.join(root,'node_modules','astro','bin','astro.mjs'),'dev','--host','127.0.0.1','--port',String(port)],{cwd:isolated,env:{...process.env,SITE_URL:origin,SITE_BASE_PATH:base,PUBLIC_OWNER_BACKEND_URL:''},windowsHide:true,stdio:['ignore','pipe','pipe']});
for(const stream of [server.stdout,server.stderr]){stream.setEncoding('utf8');stream.on('data',chunk=>{logStream.write(chunk);serverLogTail=(serverLogTail+chunk).slice(-12000);});}server.once('close',()=>logStream.end());
const browserPath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);let browser,socket;
try{
 let ready=false;const readyDeadline=Date.now()+120000;while(Date.now()<readyDeadline){try{if((await fetch(origin+base+'/files/',{signal:AbortSignal.timeout(2000)})).ok){ready=true;break;}}catch{}await pause(200);}assert.ok(ready,`Isolated Astro server did not become ready within 120 seconds. Log: ${serverLog}\n${serverLogTail||'(no server output)'}`);
 browser=spawn(browserPath,['--headless=new','--disable-gpu','--no-first-run',`--remote-debugging-port=${debugPort}`,`--user-data-dir=${path.join(isolated,'browser')}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
 let targets;for(let index=0;index<100;index++){try{targets=await(await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();if(targets.some(target=>target.type==='page'))break;}catch{}await pause(100);}
 socket=new WebSocket(targets.find(target=>target.type==='page').webSocketDebuggerUrl);await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});let serial=0;const pending=new Map();
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});socket.onmessage=event=>{const message=JSON.parse(event.data);if(message.id){const item=pending.get(message.id);if(!item)return;pending.delete(message.id);message.error?item.reject(new Error(message.error.message)):item.resolve(message.result);}else if(message.method==='Runtime.exceptionThrown')results.errors.push(message.params.exceptionDetails.text);};
 const evaluate=async expression=>{const response=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(response.exceptionDetails)throw new Error(response.exceptionDetails.exception?.description||response.exceptionDetails.text);return response.result.value;};
 const until=async(expression,label)=>{for(let index=0;index<200;index++){try{if(await evaluate(expression))return;}catch{}await pause(100);}throw new Error(`Timed out: ${label}`);};
 const visible=()=>evaluate("[...document.querySelectorAll('[data-file-card]:not([hidden])')].map(card=>card.dataset.fileId)");
 const change=async(selector,value)=>{await evaluate(`(()=>{const field=document.querySelector(${JSON.stringify(selector)});field.value=${JSON.stringify(value)};field.dispatchEvent(new Event(field.type==='search'?'input':'change',{bubbles:true}));})()`);await pause(100);};
 await call('Page.enable');await call('Runtime.enable');await call('Emulation.setDeviceMetricsOverride',{width:1280,height:1000,deviceScaleFactor:1,mobile:false});
 await call('Page.navigate',{url:origin+base+'/files/?tag=QA%20Library&focus=search'});await until("document.querySelector('[data-library-count]')?.textContent.startsWith('4 of')&&document.activeElement?.hasAttribute('data-file-search')",'Library initialized and command search focused');
 assert.deepEqual((await visible()).sort(),data.filter(item=>item.visibility!=='unlisted').map(item=>item.id).sort());results.checks.push('Public metadata only; URL tag filter; command search focus; unknown format visible');
 await change('[data-file-search]','Electrodynamics');assert.deepEqual(await visible(),['qa-library-report']);results.checks.push('Search actual associated course title');
 await change('[data-file-search]','');await change('[data-library-filter="category"]','notes');assert.deepEqual(await visible(),['qa-library-report']);await change('[data-library-filter="category"]','');await change('[data-library-filter="group"]','documents');assert.deepEqual(await visible(),['qa-library-report']);results.checks.push('Multi-relation collection and PDF document filters');
 await change('[data-library-filter="group"]','');await change('[data-library-filter="folder"]','QA Library/Code');assert.deepEqual(await visible(),['qa-library-code']);await change('[data-library-filter="folder"]','');await change('[data-library-sort]','size');assert.equal((await visible())[0],'qa-library-data');results.checks.push('Nested folder filter and size sort');
 await evaluate("document.querySelector('[data-library-view-button=\"list\"]').click()");assert.equal(await evaluate("document.querySelector('[data-file-library]').dataset.libraryView"),'list');await evaluate("document.querySelector('[data-library-view-button=\"folders\"]').click()");assert.equal(await evaluate("getComputedStyle(document.querySelector('[data-library-tree]')).display!== 'none'"),true);await change('[data-file-search]','Align.pro');assert.equal(await evaluate("[...document.querySelectorAll('[data-file-tree-item]:not([hidden])')].map(node=>node.dataset.fileTreeItem).join(',')"),'qa-library-code');results.checks.push('Grid/list/folder views and filtered tree');
 await evaluate("document.querySelector('[data-library-reset]').click();document.querySelector('[data-library-view-button=\"grid\"]').click()");await change('[data-library-filter="tag"]','QA Library');
 await evaluate("Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>globalThis.qaCopied=text}});document.querySelector('[data-file-id=\"qa-library-code\"] [data-file-copy]').click()");await until("globalThis.qaCopied?.endsWith('/Z-hang-Homepage/files/qa-library-code/')",'Stable page copied');results.checks.push('Copy stable page link preserves project base');
 await evaluate("globalThis.qaBlob=null;URL.createObjectURL=blob=>{globalThis.qaBlob=blob;return 'blob:qa-library'};document.querySelector('[data-folder-name=\"QA Large Dataset\"]').click()");const manifest=await evaluate("(async()=>JSON.parse(await globalThis.qaBlob.text()))()");assert.equal(manifest.totalBytes,20*1024**3);assert.equal(manifest.files[0].page,origin+base+'/files/qa-library-data/');results.checks.push('20 GB folder produces manifest without reading its original');
 for(const theme of ['light','dark']){await evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true,`${theme} mobile overflow`);const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});const target=path.join(out,`library-mobile-${theme}.png`);writeFileSync(target,Buffer.from(shot.data,'base64'));results.screenshots.push(target);}results.checks.push('Light/dark mobile layouts');
 await call('Page.navigate',{url:origin+base+'/files/qa-library-report/'});await until("Boolean(document.querySelector('.file-description strong'))",'Markdown description');assert.equal(await evaluate('globalThis.libraryExecuted===true'),false);assert.equal(await evaluate("document.querySelectorAll('.file-related-grid a').length"),2);assert.equal(await evaluate("Boolean(document.querySelector('[data-preview-host] canvas,[data-preview-host] iframe,[data-preview-host] img'))"),false);assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true);results.checks.push('Safe Markdown detail, multiple relations and lazy preview');
 const unlisted=await(await fetch(origin+base+'/files/qa-library-unlisted/')).text();assert.match(unlisted,/name="robots" content="noindex/);assert.match(unlisted,/data-pagefind-ignore/);results.checks.push('Unlisted stable detail remains noindex');
 const handout='cd72635e-49c0-4206-aad6-1f5937bfeb0c',course=base+'/notes/electrodynamics/';
 const openLibrary=async query=>{
  await evaluate('window.previousLibrary=true');
  await call('Page.navigate',{url:origin+base+'/files/'+(query?'?'+query:'')});
  await until("document.readyState==='complete'&&document.querySelector('[data-library-count]')?.textContent.includes(' of ') && !window.previousLibrary",'New library document');
 };
 const state=()=>evaluate(`({
  url:location.href,state:history.state,q:document.querySelector('[data-file-search]').value,
  controls:[...document.querySelectorAll('.library-controls select')].map(field=>field.value),
  view:document.querySelector('[data-library-view-button][aria-pressed=true]').dataset.libraryViewButton,
  count:document.querySelector('[data-library-active-count]').textContent,
  cards:[...document.querySelectorAll('[data-file-card]:not([hidden])')].map(el=>el.dataset.fileId),
  tree:[...document.querySelectorAll('[data-file-tree-item]:not([hidden])')].map(el=>el.dataset.fileTreeItem)
 })`);
 const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
 await openLibrary('');
 assert.equal((await state()).url,origin+base+'/files/');
 await click('[data-library-view-button="folders"]');
 await openLibrary('focus=search');
 assert.equal((await state()).view,'folders');
 await openLibrary('view=grid&siteQ=Maxwell&via=a&via=b#file-resources');
 const start=await evaluate("history.replaceState({kept:42},'',location.href);history.length"),steps=[await state()];
 assert.equal(steps[0].view,'grid');
 for(const term of ['h','han','handout'])await change('[data-file-search]',term);
 steps.push(await state());assert.deepEqual(steps.at(-1).cards,[handout]);
 await change('[data-library-filter="group"]','documents');steps.push(await state());
 await change('[data-library-sort]','size');steps.push(await state());
 await click('[data-library-view-button="folders"]');steps.push(await state());
 assert.deepEqual(steps.at(-1).tree,[handout]);
 await click('[data-library-reset]');steps.push(await state());
 assert.equal(steps.at(-1).cards[0],'qa-library-data');
 assert.equal(await evaluate('history.length'),start+steps.length-1);
 for(const step of steps){
  const url=new URL(step.url);assert.deepEqual(url.searchParams.getAll('via'),['a','b']);assert.equal(url.searchParams.get('siteQ'),'Maxwell');
  assert.equal(url.hash,'#file-resources');assert.deepEqual(step.state,{kept:42});
 }
 for(const [direction,targets] of [['back',steps.slice(0,-1).reverse()],['forward',steps.slice(1)]]){
  for(const target of targets){
   await evaluate(`history.${direction}()`);await until(`location.href===${JSON.stringify(target.url)}`,direction);
   assert.deepEqual(await state(),target);
  }
 }
 await evaluate('window.previousLibrary=true');await call('Page.reload');await until("!window.previousLibrary&&document.querySelector('[data-library-count]')?.textContent.includes(' of ')",'Reloaded library');
 assert.deepEqual(await state(),steps.at(-1));
 results.checks.push('Single edit, discrete filter/sort/view/reset, state, siteQ, repeated params, fragment, Back/Forward and reload');
 await call('Emulation.setDeviceMetricsOverride',{width:320,height:740,deviceScaleFactor:1,mobile:true});
 await call('Emulation.setTouchEmulationEnabled',{enabled:true});
 const tap=async selector=>{
  const point=await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});el.scrollIntoView({block:'center',behavior:'instant'});const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
  await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 };
 await openLibrary('q=电磁学&group=pdf&category=notes&sort=name');
 // The isolated report and the real handout both explicitly reference this course.
 assert.deepEqual((await state()).cards,['qa-library-report',handout]);assert.equal((await state()).view,'grid');
 assert.equal((await state()).count,'2');assert.equal(await evaluate("document.querySelector('[data-library-advanced]').open"),false);
 await tap('[data-library-advanced-toggle]');
 await until("document.querySelector('[data-library-advanced]').open",'Touch expands filters');
 assert.equal(await evaluate("document.querySelectorAll('[data-library-advanced] [data-library-filter]').length"),5);
 assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true);
 await evaluate("document.querySelector('[data-library-advanced-toggle]').focus()");
 for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:type==='keyDown'?'\r':''});
 await until("!document.querySelector('[data-library-advanced]').open",'Keyboard collapses filters');
 await tap('[data-library-reset]');await until("document.querySelector('[data-library-active-count]').textContent==='0'",'Touch clears filters');
 assert.deepEqual((await visible()).sort(),[...steps[0].cards].sort());assert.equal((await state()).q,'');
 await openLibrary('q=handout');
 assert.deepEqual(await visible(),[handout]);await tap('[data-file-card]:not([hidden]) h3 a');
 await until("!!document.querySelector('[data-file-detail] .file-detail-summary a')",'Public handout detail');
 assert.equal(await evaluate("document.querySelector('.file-detail-summary a').pathname"),course);
 await tap('.file-detail-summary a');
 await until("document.readyState==='complete'&&document.querySelector('[data-language-toggle][aria-pressed]')&&document.querySelector('[data-note-reader-actions]')!==null",'Course reader and language control');
 assert.deepEqual(await evaluate("[...document.querySelectorAll('[data-note-reader-actions] a')].map(a=>a.getAttribute('href'))"),['#note-body',base+'/files/'+handout+'/']);
 assert.equal(await evaluate("document.querySelector('[data-pagefind-body]').innerHTML.includes('qa-library-unlisted')"),false);
 assert.equal(await evaluate("document.querySelector('.course-progress progress').value"),100);
 await click('[data-language-toggle]');await until("document.querySelector('.course-progress').textContent.includes('用户记录的课程进度')",'Chinese progress label');
 await tap('[data-note-reader-actions] a');await until("location.hash==='#note-body'&&document.activeElement.matches('[data-owner-body]')",'Direct notes focus');
 await click('[data-language-toggle]');await until("document.documentElement.lang==='en'",'English restored');
 results.checks.push('320px touch and keyboard disclosure, English/Chinese deep links and real course ↔ PDF shortcuts');
 await call('Page.navigate',{url:origin+base+'/admin/'});
 await until("document.querySelector('#admin-files button')",'Local content editor initialized');
 assert.equal(await evaluate("Boolean(document.querySelector('#admin-folder-form #admin-folder[webkitdirectory]'))"),true);
 assert.equal(await evaluate("[...document.querySelectorAll('a')].some(anchor=>anchor.href.endsWith('/Z-hang-Homepage/owner/'))"),true);
 await evaluate(`(() => {
   const form = document.querySelector('#admin-entry-form');
   form.elements.kind.value = 'notes';
   form.elements.kind.dispatchEvent(new Event('change', { bubbles: true }));
   form.elements.title.value = 'QA Local Course';
   form.elements.semester.value = '2026 Fall';
   form.elements.slug.value = 'qa-local-course';
   form.requestSubmit();
 })()`);
 await until("document.querySelector('#admin-path')?.value==='src/content/notes/qa-local-course/index.md'",'Structured content template prepared');
 assert.equal(await evaluate("document.querySelector('#admin-content').value.includes('QA Local Course')"),true);
 await evaluate("document.querySelector('#admin-save').click()");
 await until("/saved/i.test(document.querySelector('#admin-editor-state')?.textContent||'')&&!document.querySelector('#admin-save').disabled",'Local content saved');
 const savedFile=path.join(isolated,'src','content','notes','qa-local-course','index.md'),savedContent=readFileSync(savedFile,'utf8');
 assert.match(savedContent,/"course": "QA Local Course"/);
 results.checks.push('Local admin offers folder selection and the independent text entry workflow');
 await evaluate("document.querySelector('#admin-entry-form').requestSubmit();document.querySelector('#admin-save').click()");
 await until("document.querySelector('#admin-status')?.dataset.error==='true'",'Existing content overwrite rejected');
 assert.equal(readFileSync(savedFile,'utf8'),savedContent);
 results.checks.push('Local editor creation refuses existing path overwrite');
 assert.deepEqual(results.errors,[]);writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify({passed:results.checks.length,isolated:true,mainContentModified:false,report:path.join(out,'results.json')}));
}finally{socket?.close();browser?.kill();server.kill();}
