import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {setImmediate as settle} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {buildSync} from 'esbuild';

// Run the actual viewer and DOM helpers with controllable PDF.js promises and browser events.
const viewer=buildSync({
  entryPoints:[fileURLToPath(new URL('../src/file-preview/pdf-viewer.js',import.meta.url))],
  bundle:true,write:false,format:'cjs',external:['pdfjs-dist/*'],supported:{'dynamic-import':false},
  define:{'import.meta.env.BASE_URL':'"/"'}
}).outputFiles[0].text;
class Element extends EventTarget {
  children=[];style={};clientWidth=624;
  constructor(tag){super();this.tag=tag;}
  setAttribute(key,value){this[key]=value;}
  removeAttribute(key){delete this[key];}
  append(...nodes){
    for(const node of nodes){node.parentNode=this;this.children.push(node);}
    if(this.tag==='select')this.value??=nodes[0].value;
  }
  remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(n=>n!==this);this.parentNode=null;}
  getContext(){return {};}
}
function fixture(){
  const window=new EventTarget(),host=new Element(),status={},timers=new Set(),tasks=[],renders=[],pages=[];
  const state={host,status,timers,tasks,renders,pages,window,cancels:0,observers:0};
  const pdfjs={GlobalWorkerOptions:{},AnnotationMode:{DISABLE:0},getDocument(){
    const pdf={numPages:6,getPage(number){
      pages.push(number);
      return state.getPage?.(number)??{
        cleanup(){},getViewport:({scale})=>({width:400*scale,height:500*scale}),
        render(){renders.push(number);return {promise:state.render?.(number)??Promise.resolve(),cancel(){state.cancels++;}};}
      };
    }};
    const task={promise:state.load?.(pdf)??Promise.resolve(pdf),async destroy(){this.destroyed++;},destroyed:0};
    tasks.push(task);return task;
  }};
  const {renderPDFViewer}=runInNewContext(viewer+'\nmodule.exports',{
    module:{},require:id=>id.endsWith('?url')?'worker.js':pdfjs,devicePixelRatio:1,window,AbortController,
    document:{createElement:tag=>new Element(tag)},fetch:(url,options)=>state.fetch(url,options),
    setTimeout:fn=>{timers.add(fn);return fn;},clearTimeout:fn=>timers.delete(fn),
    ResizeObserver:class {
      constructor(fn){state.observers++;state.resize=fn;}
      observe(surface){state.observed=surface;state.resize();}
      disconnect(){state.observed=null;}
    }
  });
  state.open=(size=0)=>renderPDFViewer({file:{size,originalName:'lecture.pdf',downloadUrl:'/lecture.pdf'},src:'/lecture.pdf',host,status,base:'/'});
  state.nav=(type,persisted=true)=>window.dispatchEvent(Object.assign(new Event(type),{persisted}));
  state.find=label=>host.children[0].children.find(el=>el.textContent===label||el['aria-label']===label);
  state.click=label=>state.find(label).dispatchEvent(new Event('click'));
  state.zoom=value=>{const select=state.find('PDF zoom');select.value=value;select.dispatchEvent(new Event('change'));};
  state.canvas=()=>host.children[1].children[0];
  return state;
}

test('two restorations reuse one viewer; final ordinary pagehide releases even a pending render and resize',async()=>{
  const f=fixture();await f.open();
  for(let i=0;i<2;i++){
    f.nav('pagehide');assert.equal(f.observed,null);assert.equal(f.tasks[0].destroyed,0);
    f.nav('pageshow');f.nav('pageshow');
    assert.equal(f.observed,f.host.children[1]);assert.equal(f.timers.size,0);
    f.click('Next page');await settle();
  }
  assert.deepEqual(f.renders,[1,2,3]);assert.equal(f.observers,1);assert.equal(f.tasks.length,1);
  assert.equal(f.host.children.length,2);assert.equal(getEventListeners(f.window,'pagehide').length,1);
  const late=Promise.withResolvers();f.render=()=>late.promise;
  f.click('Next page');await settle();
  f.observed.clientWidth+=50;f.resize();assert.equal(f.timers.size,1);
  f.nav('pagehide',false);f.nav('pageshow');f.nav('pagehide',false);
  late.reject(Error('late error'));await settle();
  assert.equal(f.observed,null);assert.equal(f.timers.size,0);assert.equal(f.cancels,1);assert.equal(f.tasks[0].destroyed,1);
  for(const type of ['pagehide','pageshow'])assert.equal(getEventListeners(f.window,type).length,0);
  assert.doesNotMatch(f.status.textContent,/late error|Page 4 of/);
});

test('rapid Next, late getPage rejection and a suspended zoom only commit the latest render',async()=>{
  const f=fixture();await f.open();
  const slow=Promise.withResolvers(),interrupted=Promise.withResolvers();
  f.getPage=n=>n===2?slow.promise:undefined;
  f.click('Next page');await settle();f.click('Next page');await settle();
  slow.reject(Error('superseded'));await settle();
  assert.deepEqual(f.pages,[1,2,3]);assert.deepEqual(f.renders,[1,3]);assert.match(f.status.textContent,/^Page 3 of 6/);
  f.render=()=>interrupted.promise;
  f.zoom('1.5');await settle();f.nav('pagehide');
  assert.equal(f.cancels,1);assert.equal(f.tasks[0].destroyed,0);
  f.render=null;f.nav('pageshow');await settle();
  interrupted.reject(Error('cancelled before Back'));await settle();
  assert.equal(f.canvas().width,600);assert.equal(f.canvas()['aria-label'],'PDF page 3 of 6');
  assert.deepEqual(f.renders,[1,3,3,3]);assert.match(f.status.textContent,/^Page 3 of 6/);
  assert.equal(f.tasks.length,1);f.nav('pagehide',false);
});

test('failed page and render expose retry on a fresh document without losing page or zoom',async()=>{
  const f=fixture();await f.open();f.zoom('1.5');await settle();
  f.getPage=()=>f.tasks.length===1?Promise.reject(Error('page failed')):undefined;
  f.click('Next page');await settle();
  assert.match(f.status.textContent,/Preview unavailable: page failed/);assert.equal(f.canvas(),undefined);
  assert.equal(f.find('Retry preview').hidden,false);assert.equal(f.tasks[0].destroyed,1);
  f.render=()=>Promise.reject(Error('render failed'));
  f.click('Retry preview');await settle();
  assert.match(f.status.textContent,/render failed/);assert.equal(f.tasks[1].destroyed,1);
  f.render=null;f.click('Retry preview');await settle();
  assert.equal(f.find('Retry preview').hidden,true);assert.equal(f.canvas().width,600);
  assert.equal(f.canvas()['aria-label'],'PDF page 2 of 6');assert.match(f.status.textContent,/^Page 2 of 6/);
  assert.equal(f.observers,1);f.nav('pagehide',false);
  assert.deepEqual(f.tasks.map(t=>t.destroyed),[1,1,1]);
});

test('ordinary departure during load and password failure both release the task and listeners',async()=>{
  const f=fixture(),loading=Promise.withResolvers();
  f.load=()=>loading.promise;
  const opened=f.open();await settle();f.nav('pagehide',false);
  loading.reject(Error('aborted'));await opened;
  assert.equal(f.tasks[0].destroyed,1);assert.equal(f.host.children.length,0);
  f.load=()=>Promise.reject(Object.assign(Error('locked'),{name:'PasswordException'}));
  await assert.rejects(f.open(),/needs a password/);
  assert.equal(f.tasks[1].destroyed,1);
  for(const type of ['pagehide','pageshow'])assert.equal(getEventListeners(f.window,type).length,0);
  f.load=null;await f.open();assert.deepEqual(f.renders,[1]);f.nav('pagehide',false);
});

test('a load finishing while cached waits for Back; an interrupted getPage cannot overwrite its replacement',async()=>{
  const f=fixture(),loading=Promise.withResolvers(),oldPage=Promise.withResolvers();
  f.load=async pdf=>{await loading.promise;return pdf;};
  const opened=f.open();await settle();f.nav('pagehide');
  loading.resolve();await opened;
  assert.deepEqual(f.pages,[]);assert.equal(f.observed,undefined);
  f.nav('pageshow');await settle();
  f.getPage=()=>oldPage.promise;f.click('Next page');await settle();
  f.nav('pagehide');f.getPage=null;f.nav('pageshow');await settle();
  oldPage.resolve({});await settle();
  assert.deepEqual(f.pages,[1,2,2]);assert.deepEqual(f.renders,[1,2]);
  assert.equal(f.tasks.length,1);assert.equal(f.canvas()['aria-label'],'PDF page 2 of 6');
  f.nav('pagehide',false);
});

test('a failed large-file probe releases listeners before retry and never buffers the full file',async()=>{
  const f=fixture(),size=32*1024*1024+1;
  let cancelled=0;
  f.fetch=(_url,{headers,credentials})=>{
    assert.equal(headers.Range,'bytes=0-0');assert.equal(credentials,'omit');
    return {status:200,body:{cancel(){cancelled++;}}};
  };
  await assert.rejects(f.open(size),/cannot stream PDF byte ranges/);
  assert.equal(cancelled,1);assert.equal(f.tasks.length,0);
  assert.equal(getEventListeners(f.window,'pagehide').length,0);
  f.fetch=()=>new Response(new Uint8Array(1),{status:206,headers:{'content-range':'bytes 0-0/'+size}});
  await f.open(size);assert.deepEqual(f.renders,[1]);f.nav('pagehide',false);
});
