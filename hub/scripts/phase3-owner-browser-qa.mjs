import {serveFixtureMathFont} from './lib/fixture-fonts.mjs';
// Real Owner DOM/Markdown forms; isolated local fixture. No production writes.
import {createServer} from 'node:http';
import {spawn,spawnSync} from 'node:child_process';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import {normalizeFileMetadata} from '../src/lib/files.mjs';
import {serializeContentDocument} from '../src/lib/owner/model.mjs';

const hub=fileURLToPath(new URL('..',import.meta.url)),qa=path.join(hub,'.local','qa','phase3-owner');await mkdir(qa,{recursive:true});
const fileID='11111111-1111-4111-8111-111111111111',data={title:'Frozen study',description:'Existing Owner content.',date:'2026-10-01',updated:'2026-10-02',status:'In Progress',tags:[]};
const document=(path,metadata)=>({path,content:serializeContentDocument({metadata,body:'Original text stays exactly unchanged.'}),encoding:'utf8',sha:'1'.repeat(40)});
const noteID='22222222-2222-4222-8222-222222222222',noteSource='# Imported lecture\n\nOriginal UTF-8 course source. $x^2$\n',trustedPath='hub/src/content/notes/course/files/trusted.mdx',trustedBody='import Figure from \"../../../../../components/Figure.astro\";\n\n<Figure src=\"/x.png\" alt=\"Original\" />\n';
const files=[document('hub/src/content/research/study/index.md',data),document('hub/src/content/notes/course/index.md',{...data,title:'Fixture course',course:'Fixture course',semester:'Fall 2026',category:'Others'}),document('hub/src/content/notes/course/files/topic.md',{...data,title:'Fixture chapter'}),document('hub/src/content/projects/tool/index.md',{...data,title:'Fixture tool'}),{path:`hub/src/data/files/${fileID}.json`,sha:'2'.repeat(40),encoding:'utf8',content:JSON.stringify(normalizeFileMetadata({id:fileID,name:'Original observation.fits',size:2880,storageProvider:'external-url',storageKey:'https://example.com/observation.fits',downloadUrl:'https://example.com/observation.fits'}))}];
files.push({path:trustedPath,content:serializeContentDocument({metadata:{...data,title:'Trusted chapter',relations:[{target:'project:tool#methods',type:'uses'},{target:'file:'+fileID,type:'attachment'}],relatedFiles:[fileID]},body:trustedBody,preserveBody:true}),encoding:'utf8',sha:'3'.repeat(40)},{path:'hub/src/data/files/'+noteID+'.json',sha:'4'.repeat(40),encoding:'utf8',content:JSON.stringify(normalizeFileMetadata({id:noteID,name:'lecture.md',originalName:'lecture.md',relativePath:'Lectures/lecture.md',size:Buffer.byteLength(noteSource),storageProvider:'github-repository',storageKey:'hub/public/fixture-note.md',downloadUrl:'/fixture-note.md',previewUrl:'/fixture-note.md'}))});
const source=`
import {openDocument,openDocuments,openCourseLibraryImport} from './src/owner/documents.js';
import {openRelations} from './src/owner/relations.js';
import {knowledgeNodesFromFiles} from './src/lib/knowledge.mjs';
import {setKnowledgePreview,renderPreview} from './src/owner/markdown.js';
import {parseContentFile} from './src/lib/owner/model.mjs';
import {getCourseChapters} from './src/lib/notes.mjs';
import {readOwnerModel,applyDraftToSnapshot} from './src/lib/owner/model.mjs';
import {validateChangeSet} from './src/lib/owner/policy.mjs';
let current={head:'h',files:${JSON.stringify(files)}},published=structuredClone(current);window.stages=[];window.calls=[];
const ctx={base:'/Z-hang-Homepage/',snapshot:()=>current,publishedSnapshot:()=>published,model:()=>readOwnerModel(current),notice(text){window.lastNotice=text},transport:{mode:'github',session:{repository:{id:1}},async call(method,params={}){window.calls.push({method,params});if(method==='storage-config')return{providers:[{id:'github-release',available:false,reason:'Isolated fixture; no uploads'}],concurrency:3,limits:{releaseProxyBytes:100000000}};throw Error('No external fixture operation allowed')}},async stage(changes){validateChangeSet(changes,{snapshotFiles:current.files,allowTrustedMdx:true});window.stages.push(structuredClone(changes));current=applyDraftToSnapshot(current,changes)}};
setKnowledgePreview(()=>knowledgeNodesFromFiles(current.files));
export function open(path=null){return openDocument(ctx,{kind:'notes',slug:'course',path})}
export function list(){return openDocuments(ctx,{kind:'notes',slug:'course'})}
export function importNotes(){return openCourseLibraryImport(ctx,{slug:'course'})}
export function relations(id){return openRelations(ctx,id)}
export function docs(){return readOwnerModel(current).documents.map(item=>({path:item.path,title:item.metadata.title,body:item.body,metadata:item.metadata}))}
export function ordered(){return getCourseChapters('course',readOwnerModel(current).documents.map(item=>({...item,parentId:'course'}))).map(item=>item.title)}
export function parsed(path){return parseContentFile(current.files.find(item=>item.path===path))}
export function inspect(){return current}
export function publish(){published=structuredClone(current);return readOwnerModel(published).logs.map(entry=>({path:entry.path,title:entry.metadata.title,body:entry.body}))}
window.fixtureReady=true;
`;
const native=path.join(hub,'node_modules',process.platform==='win32'?'@esbuild/win32-x64/esbuild.exe':'esbuild/bin/esbuild'),output=path.join(qa,'fixture.js');
const bundled=spawnSync(native,['--bundle','--format=iife','--global-name=Phase3Owner','--platform=browser','--loader:.css=text','--sourcefile=phase3-owner-fixture.js','--outfile='+output],{input:source,cwd:hub,encoding:'utf8',windowsHide:true,timeout:60000});
assert.equal(bundled.status,0,bundled.stderr||bundled.error?.message);
const js=await readFile(output,'utf8'),css=(await readFile(path.join(hub,'src','owner','owner.css'),'utf8'))+'\n'+(await readFile(output.replace(/\.js$/,'.css'),'utf8').catch(()=>''));
let origin;const errors=[],results=[],sockets=[];
const server=createServer((request,response)=>{if(serveFixtureMathFont(hub,request,response))return;if(request.url==='/Z-hang-Homepage/fixture-note.md'){response.setHeader('Content-Type','text/markdown; charset=utf-8');response.end(noteSource);return;}if(request.url==='/fixture.js'){response.setHeader('Content-Type','text/javascript');response.end(js);return;}if(request.url==='/fixture.css'){response.setHeader('Content-Type','text/css');response.end(css);return;}if(request.url==='/favicon.ico'){response.statusCode=204;response.end();return;}response.setHeader('Content-Type','text/html');response.end('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Phase3 Owner QA</title><link rel="stylesheet" href="/fixture.css"><style>:root{--bg:#f8f8f3;--surface:#fff;--ink:#172b29;--muted:#62716e;--line:#d8ded7;--accent:#32695b;--accent-soft:#edf2eb;--font-sans:Arial,sans-serif;--font-mono:monospace}*{box-sizing:border-box}[hidden]{display:none!important}body{margin:24px;background:var(--bg);color:var(--ink);font:14px Arial}a{color:var(--accent)}</style></head><body class="owner-active"><main><h1>Frozen homepage fixture</h1></main><script src="/fixture.js"></script></body></html>');});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin=`http://127.0.0.1:${server.address().port}`;
const profile=path.join(qa,'profile-'+Date.now()),browser=process.env.BROWSER_PATH||['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium'].find(existsSync);if(!browser)throw Error('An isolated Chrome/Edge browser is required.');
const child=spawn(browser,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'}),pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function connect(target){const socket=new WebSocket(target.webSocketDebuggerUrl);sockets.push(socket);await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});let serial=0;const pending=new Map();socket.onmessage=event=>{const message=JSON.parse(event.data);if(!message.id){if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails.exception?.description||message.params.exceptionDetails.text);return;}const request=pending.get(message.id);pending.delete(message.id);message.error?request.reject(Error(message.error.message)):request.resolve(message.result);};const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});const evaluate=async expression=>{const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value;};const until=async expression=>{for(let i=0;i<200;i++){if(await evaluate(expression))return;await pause(50);}throw Error('UI timeout: '+expression+'\n'+await evaluate('document.querySelector("dialog:last-of-type")?.innerText.slice(-2000)'));};await call('Runtime.enable');await call('Page.enable');return{call,evaluate,until};}
const click=(page,label)=>page.evaluate(`(()=>{const action=[...document.querySelector('dialog:last-of-type').querySelectorAll('button')].find(item=>item.textContent===${JSON.stringify(label)});if(!action)throw Error('Missing button');action.click();return true})()`);
const fill=(page,name,value)=>page.evaluate(`(()=>{const input=document.querySelector('dialog:last-of-type [name=${JSON.stringify(name)}]');input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
const select=(page,id)=>page.evaluate(`(()=>{document.querySelector('dialog:last-of-type input[data-log-reference='+CSS.escape(${JSON.stringify(id)})+']').click();return true})()`);
try{
 let port;for(let i=0;i<100;i++){try{port=Number((await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);break;}catch{await pause(100);}}if(!port)throw Error('Isolated browser endpoint missing');
 const targets=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json(),page=await connect(targets.find(target=>target.type==='page'));await page.call('Page.navigate',{url:origin});await page.until('window.fixtureReady===true');

 const fillLabel=(label,value)=>page.evaluate('(()=>{const root=document.querySelector("dialog:last-of-type"),input=[...root.querySelectorAll("label")].find(node=>node.querySelector("span")?.textContent==='+JSON.stringify(label)+')?.querySelector("input,textarea,select");if(!input)throw Error("Missing field "+'+JSON.stringify(label)+');input.value='+JSON.stringify(value)+';input.dispatchEvent(new Event("input",{bubbles:true}));input.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
 const close=()=>click(page,'Close');
 await page.evaluate('Phase3Owner.open();true');
 for(const [label,value]of [['Short description','An isolated browser course chapter.'],['Title','Browser chapter A'],['Internal reading filename (for example Lectures/01.md)','Lectures/01.md'],['Chapter order (optional)','1']])await fillLabel(label,value);
 await page.evaluate('document.querySelector(".owner-markdown-source").value="## Method\\n\\n$E=mc^2$\\n\\n[[project:tool|Tool link]]";document.querySelector(".owner-markdown-source").dispatchEvent(new Event("input",{bubbles:true}));true');
 await page.until('document.querySelector(".owner-markdown-preview .katex")&&document.querySelector(".owner-markdown-preview a[href*=projects]")');
 await click(page,'Save reading note to draft');await page.until('document.querySelector("dialog")===null');
 let docs=await page.evaluate('Phase3Owner.docs()'),chapter=docs.find(item=>item.title==='Browser chapter A');assert(chapter);const firstPath=chapter.path;
 results.push({name:'Create a course chapter with live safe mathematics and current-draft wiki preview',passed:true});
 await page.evaluate('Phase3Owner.open();true');await fillLabel('Title','Browser chapter B');await fillLabel('Short description','A second isolated course chapter.');await fillLabel('Internal reading filename (for example Lectures/01.md)','Lectures/02.md');await fillLabel('Chapter order (optional)','2');await click(page,'Save reading note to draft');await page.until('document.querySelector("dialog")===null');
 await page.evaluate('Phase3Owner.list();true');await page.evaluate('const row=[...document.querySelectorAll("[data-owner-chapter]")].find(row=>row.querySelector("h3").textContent==="Browser chapter B");[...row.querySelectorAll("button")].find(button=>button.textContent==="Move up").click();true');await page.until('[...document.querySelectorAll("[data-owner-chapter] h3")].map(node=>node.textContent).indexOf("Browser chapter B")<[...document.querySelectorAll("[data-owner-chapter] h3")].map(node=>node.textContent).indexOf("Browser chapter A")');await close();
 await page.evaluate('Phase3Owner.open('+JSON.stringify(firstPath)+');true');await fillLabel('Title','Renamed browser chapter');await click(page,'Save reading note to draft');await page.until('document.querySelector("dialog")===null');assert.equal((await page.evaluate('Phase3Owner.docs()')).find(item=>item.title==='Renamed browser chapter').path,firstPath);
 results.push({name:'Create, reorder and rename chapters through the actual Owner forms without changing stable URLs',passed:true});
 await page.evaluate('Phase3Owner.open('+JSON.stringify(trustedPath)+');true');await fillLabel('Title','Renamed trusted chapter');await click(page,'Save reading note to draft');await page.until('document.querySelector("dialog")===null');assert.equal(await page.evaluate('Phase3Owner.parsed('+JSON.stringify(trustedPath)+').body'),trustedBody);
 results.push({name:'Metadata-only MDX editing preserves exact source bytes and the original reading route',passed:true});
 await page.evaluate('Phase3Owner.importNotes();true');await fillLabel('Use selected files as','import');await page.evaluate('document.querySelector("input[aria-label=\\"lecture.md\\"]").click();true');await click(page,'Add selected files to draft');await page.until('document.querySelector("dialog")===null');docs=await page.evaluate('Phase3Owner.docs()');const imported=docs.find(item=>item.metadata.sourceFileId===noteID);assert(imported);assert(imported.metadata.relatedFiles.includes(noteID));assert.match(imported.body,/Original UTF-8 course source/);assert.equal(await page.evaluate('window.calls.length'),0);assert.equal((await page.evaluate('Phase3Owner.inspect()')).files.some(item=>item.path==='hub/public/fixture-note.md'),false);
 results.push({name:'Explicit Library import fetches the original once and stages a chapter and associations without another upload',passed:true});
 await page.evaluate('Phase3Owner.relations("note:course/files/trusted");true');assert.equal(await page.evaluate('[...document.querySelectorAll("dialog label")].find(node=>node.querySelector("span")?.textContent==="Anchor (optional)").querySelector("input").value'),'methods');
 await page.call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await pause(150);assert.equal(await page.evaluate('document.documentElement.scrollWidth<=390&&document.querySelector("dialog").scrollWidth<=document.querySelector("dialog").clientWidth+1'),true);await writeFile(path.join(qa,'relations-mobile.png'),Buffer.from((await page.call('Page.captureScreenshot',{format:'png'})).data,'base64'));
 await click(page,'Save relations to draft');await page.until('document.querySelector("dialog")===null');let parsed=await page.evaluate('Phase3Owner.parsed('+JSON.stringify(trustedPath)+')');assert.equal(parsed.body,trustedBody);assert.equal(parsed.metadata.relatedFiles,undefined);assert(parsed.metadata.relations.some(item=>item.target==='project:tool#methods'));assert.equal(parsed.metadata.relations.filter(item=>item.target==='file:'+fileID).length,1);
 results.push({name:'Relation editor preserves target anchors and MDX bodies, deduplicates legacy file relations and fits mobile',passed:true});
 await page.evaluate('Phase3Owner.open('+JSON.stringify(imported.path)+');true');await click(page,'Delete reading note');await page.until('document.querySelectorAll("dialog").length===2');await page.evaluate('document.querySelector("dialog:last-of-type input").value='+JSON.stringify(imported.title)+';true');await click(page,'Delete reading note from draft');await page.until('document.querySelector("dialog")===null');assert.equal((await page.evaluate('Phase3Owner.docs()')).some(item=>item.path===imported.path),false);assert((await page.evaluate('Phase3Owner.inspect()')).files.some(item=>item.path.endsWith(noteID+'.json')));
 results.push({name:'Exact-title chapter deletion retains the original Library record and bytes',passed:true});

 await page.evaluate('Phase3Owner.open();true');
 await fillLabel('Title','Draft physics chapter');
 await fillLabel('Short description','A staged chapter fixture.');
 await fillLabel('Internal reading filename (for example Lectures/01.md)','draft-physics.md');
 await fillLabel('Page visibility','draft');
 await click(page,'Save reading note to draft');
 await page.until('document.querySelector("dialog")===null');
 const staged = (await page.evaluate('Phase3Owner.docs()')).find(item=>item.title==='Draft physics chapter');
 assert.equal(staged.metadata.publicationStatus,'draft');
 assert(!((await page.evaluate('Phase3Owner.inspect()')).files.some(item=>item.path==='hub/public/uploads/notes/course/draft-physics.md')));
 await page.evaluate('Phase3Owner.open('+JSON.stringify(staged.path)+');true');
 assert.equal(await page.evaluate('document.querySelector("select[name=page-visibility]").value'),'draft');
 await fillLabel('Page visibility','unlisted');
 await click(page,'Save reading note to draft');
 await page.until('document.querySelector("dialog")===null');
 const reviewed = await page.evaluate('Phase3Owner.parsed('+JSON.stringify(staged.path)+')');
 assert.equal(reviewed.metadata.publicationStatus,'published');
 assert.equal(reviewed.metadata.visibility,'unlisted');
 results.push({name:'A Draft chapter has no public upload copy and can be reviewed as Unlisted with the same URL',passed:true});

 assert.deepEqual(errors,[]);await writeFile(path.join(qa,'results.json'),JSON.stringify({passed:true,isolated:true,productionWrites:false,groups:results,consoleErrors:errors},null,2)+'\n');console.log(JSON.stringify({passed:true,groups:results.length,screenshot:path.join(qa,'relations-mobile.png')}));
}finally{for(const socket of sockets)socket.close();child.kill();await new Promise(resolve=>server.close(resolve));}
