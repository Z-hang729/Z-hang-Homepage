// From hub: node scripts/pdf-bfcache-qa.mjs [path/to/six-page-lecture.pdf]
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {buffer} from 'node:stream/consumers';
import {setTimeout as wait} from 'node:timers/promises';
import {build} from 'vite';

async function samplePDF(){
  const {default:PDFDocument}=await import('pdfkit');
  const doc=new PDFDocument({autoFirstPage:false});
  for(let page=1;page<=6;page++)doc.addPage().fontSize(48).text('Lecture page '+page);
  doc.end();
  return buffer(doc);
}
const pdf=process.argv[2]?readFileSync(process.argv[2]):await samplePDF();
const chrome=process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe';
assert.ok(existsSync(chrome),'Set CHROME_PATH to a Chrome executable');
mkdirSync('.local',{recursive:true});
const out=mkdtempSync('.local/pdf-bfcache-'),profile=join(process.cwd(),out,'chrome');
const report={fixture:process.argv[2]?'local':'generated',sha256:createHash('sha256').update(pdf).digest('hex'),bytes:pdf.length,samples:[],errors:[],misses:[]};
const base='/Z-hang-Homepage/',detail=base+'files/lecture/',course=base+'notes/electrodynamics/';
// A static build avoids dev-server WebSockets. Exercise the real lazy entry and PDF worker only.
const {output}=await build({configFile:false,publicDir:false,base,build:{write:false,rolldownOptions:{
  input:'src/file-preview/preview.js',external:/^\.\/(?!pdf-)\w+-viewer\.js$|^\.\/parsers\.mjs$|^\.\.\/owner\/markdown\.js$/
}}});
const assets=new Map(output.map(item=>[base+item.fileName,item.code??item.source]));
const vendor=new Map(),{version}=JSON.parse(readFileSync('node_modules/pdfjs-dist/package.json','utf8'));
for(const dir of ['cmaps','standard_fonts','wasm','iccs']){
  const folder=join('node_modules/pdfjs-dist',dir);
  if(existsSync(folder))for(const name of readdirSync(folder))vendor.set(`${base}vendor/pdfjs/${version}/${dir}/${name}`,join(folder,name));
}
const file={size:pdf.length,originalName:'lecture.pdf',mimeType:'application/pdf',downloadUrl:'/lecture.pdf'};
const html=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="${base+output.find(x=>x.fileName.endsWith('.css')).fileName}">
<div class="file-detail" data-file-detail data-file-preview='${JSON.stringify(file)}' style="max-width:1152px;margin:auto">
<a href="${course}">Read course notes</a> <button data-preview-load>Open preview</button>
<button data-preview-fullscreen hidden>Full screen</button><p data-file-status role="status"></p><div data-preview-host></div></div>
<script type="module" src="${base+output.find(x=>x.isEntry).fileName}"></script>`;
const requests=report.pdfResponses=[];
const server=createServer(({url,headers},res)=>{
  if(url===detail||url===course) return res.writeHead(200,{'Content-Type':'text/html'}).end(url===detail?html:'<h1>Electrodynamics</h1>');
  if(assets.has(url)) return res.writeHead(200,{'Content-Type':url.endsWith('.css')?'text/css':'text/javascript'}).end(assets.get(url));
  if(vendor.has(url))return res.writeHead(200,{'Content-Type':url.endsWith('.wasm')?'application/wasm':'application/octet-stream'}).end(readFileSync(vendor.get(url)));
  if(url!==base+'lecture.pdf') return res.writeHead(404).end();
  const range=/^bytes=(\d+)-(\d*)$/.exec(headers.range);
  const start=Number(range?.[1]||0),end=Math.min(Number(range?.[2]||pdf.length-1),pdf.length-1);
  requests.push({status:range?206:200,start,end});
  if(range)res.setHeader('Content-Range',`bytes ${start}-${end}/${pdf.length}`);
  res.writeHead(range?206:200,{'Accept-Ranges':'bytes','Content-Type':'application/pdf','Content-Length':end-start+1}).end(pdf.subarray(start,end+1));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const browser=spawn(chrome,['--headless=new','--no-first-run','--disable-background-networking','--disable-gpu',
  '--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});
let socket;
try {
  const portFile=join(profile,'DevToolsActivePort');
  for(let i=0;i<150&&!existsSync(portFile);i++)await wait(100);
  const port=parseInt(readFileSync(portFile,'utf8'),10);
  const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  socket=new WebSocket(tabs.find(tab=>tab.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let id=0;
  const pending=new Map();
  socket.onmessage=({data})=>{
    const m=JSON.parse(data);
    if(m.method==='Runtime.exceptionThrown')report.errors.push(m.params.exceptionDetails.text);
    if(m.method==='Page.backForwardCacheNotUsed')report.misses.push(m.params);
    pending.get(m.id)?.(m);
  };
  function call(method,params={}){
    return new Promise((resolve,reject)=>{
      const n=++id,t=setTimeout(()=>reject(Error(method+' timed out')),20000);
      pending.set(n,m=>{clearTimeout(t);pending.delete(n);m.error?reject(Error(m.error.message)):resolve(m.result);});
      socket.send(JSON.stringify({id:n,method,params}));
    });
  }
  async function evaluate(expression){
    const result=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
    return result.result.value;
  }
  async function until(expression){
    for(let i=0;i<300;i++){
      try{if(await evaluate(expression))return;}catch(error){if(!/context/i.test(error.message))throw error;}
      await wait(100);
    }
    throw Error('Timed out waiting for '+expression);
  }
  async function sample(name,number,zoom='fit'){
    const ready=zoom==='fit'?"document.querySelector('.file-pdf-surface canvas')?.clientWidth===document.querySelector('.file-pdf-surface')?.clientWidth-24":'true';
    await until(`document.querySelector('[data-file-status]')?.innerText.startsWith('Preview unavailable')||
      (document.querySelector('[data-file-status]')?.innerText.startsWith('Page ${number} of 6')&&${ready})`);
    const state=await evaluate(`(async()=>{
      const c=document.querySelector('.file-pdf-surface canvas'),ctx=c?.getContext('2d');
      const pixels=ctx?.getImageData(0,0,c.width,c.height).data;
      return {events:window.events,status:document.querySelector('[data-file-status]').innerText,
        page:document.querySelector('[aria-label="PDF page number"]')?.value,zoom:document.querySelector('[aria-label="PDF zoom"]')?.value,
        toolbars:document.querySelectorAll('.file-viewer-toolbar').length,label:c?.getAttribute('aria-label'),width:c?.width,height:c?.height,
        pixels:pixels&&Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels))).map(b=>b.toString(16).padStart(2,'0')).join('')};
    })()`);
    report.samples.push({name,...state});
    const shot=await call('Page.captureScreenshot',{format:'png'});
    writeFileSync(join(out,name+'.png'),Buffer.from(shot.data,'base64'));
    assert.equal(state.status,`Page ${number} of 6. PDF preview is read only.`);
    assert.equal(state.page,String(number));assert.equal(state.zoom,zoom);assert.equal(state.toolbars,1);
    assert.equal(state.label,`PDF page ${number} of 6`);assert.ok(state.width&&state.height&&state.pixels);
    return state;
  }
  const click=label=>evaluate(`[...document.querySelectorAll('button:enabled')].find(b=>b.checkVisibility()&&b.innerText==='${label}').click()`);
  const zoom=value=>evaluate(`(()=>{const z=document.querySelector('[aria-label="PDF zoom"]');z.value='${value}';z.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  async function roundTrip(n,before){
    await evaluate(`document.querySelector('a[href="${course}"]').click()`);
    await until(`location.pathname==='${course}'&&document.readyState==='complete'`);
    await evaluate('history.back()');
    await until(`location.pathname==='${detail}'&&document.readyState==='complete'`);
    const after=await sample('back-'+n,Number(before.page),before.zoom);
    assert.deepEqual(after.events,[...before.events,'pagehide:true','pageshow:true'],'Chrome must restore from BFCache');
    assert.equal(after.pixels,before.pixels);
  }
  report.browser=(await call('Browser.getVersion')).product;
  await call('Page.enable');await call('Runtime.enable');
  await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`window.events=[];for(const type of ['pagehide','pageshow'])addEventListener(type,e=>{if(e.isTrusted)events.push(type+':'+e.persisted)});`});
  await call('Page.navigate',{url:origin+detail});
  await until(`location.pathname==='${detail}'&&document.readyState==='complete'&&window.events.length===1`);
  assert.equal(requests.length,0);
  await click('Open preview');const first=await sample('page-1',1);
  assert.equal(await evaluate("document.querySelector('.file-viewer-download').href"),origin+base+'lecture.pdf');
  await click('Next page');const second=await sample('page-2',2);
  await roundTrip(1,second);
  await click('Next page');const third=await sample('page-3',3);
  await zoom('1.5');const large=await sample('page-3-150',3,'1.5');
  assert.notEqual(large.width,third.width);
  await roundTrip(2,large);
  await click('Next page');const fourth=await sample('page-4-150',4,'1.5');
  assert.notEqual(fourth.pixels,large.pixels);
  await zoom('fit');const fit=await sample('page-4-fit',4);
  assert.notEqual(fourth.width,fit.width);
  assert.equal(new Set([first,second,third,fit].map(s=>s.pixels)).size,4);
  await click('Previous page');assert.equal((await sample('previous',3)).pixels,third.pixels);
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  assert.ok((await sample('mobile-fit',3)).width<390);
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.misses,[]);
  report.passed=true;
} finally {
  socket?.close();browser.kill();server.close();
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2));
  console.log(out,report.browser,report.passed?'PASS':'FAIL');
}
