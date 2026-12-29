import {node,toolbar,button,downloadLink,fullscreenButton} from './dom.js';
import workerURL from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
export async function renderPDFViewer({file,src,host,status,base}) {
 const lifetime=new AbortController(),{signal}=lifetime;
 let pdfjs,loading,numPages,currentPage,rendering,observer,resizeTimer,fitWidth;
 let pageNumber=1,serial=0,suspended=false,pending=true;

 function cancelRender(){
  clearTimeout(resizeTimer);
  rendering?.cancel();
  rendering=null;
 }
 function releaseDocument(){
  currentPage=null;
  loading?.destroy().catch(error=>console.warn('PDF cleanup failed',error));
  loading=null;
 }
 // A cached page keeps its controls, canvas and live PDF worker. Only discard unfinished work.
 window.addEventListener('pagehide',event=>{
  suspended=true;
  ++serial;
  observer?.disconnect();
  cancelRender();
  if(!event.persisted){lifetime.abort();releaseDocument();}
 },{signal});
 window.addEventListener('pageshow',event=>{
  if(!event.persisted||!suspended)return;
  suspended=false;
  if(!observer)return; // The initial document is still loading.
  observer.observe(surface);
  if(pending)request(pageNumber);
 },{signal});

 async function getDocument(){
  const assets=`${base.replace(/\/$/,'')}/vendor/pdfjs/${pdfjs.version}/`;
  loading??=pdfjs.getDocument({
   url:src,withCredentials:false,disableAutoFetch:true,disableStream:true,rangeChunkSize:256*1024,
   isEvalSupported:false,enableXfa:false,stopAtErrors:true,maxImageSize:16*1024*1024,canvasMaxAreaInBytes:64*1024*1024,
   cMapUrl:assets+'cmaps/',cMapPacked:true,standardFontDataUrl:assets+'standard_fonts/',wasmUrl:assets+'wasm/',iccUrl:assets+'iccs/'
  });
  try{return await loading.promise;}
  catch(error){
   if(error?.name==='PasswordException')throw new Error('This PDF needs a password. Download it and open it in your PDF application.');
   throw error;
  }
 }
 try{
  // Rendering a large PDF requires real range support; never silently buffer it all.
  if(file.size>32*1024*1024){
   const probe=await fetch(src,{headers:{Range:'bytes=0-0'},credentials:'omit',signal});
   await probe.body?.cancel();
   if(probe.status!==206||!/^bytes 0-0\//.test(probe.headers.get('content-range')||''))
    throw new Error('This server cannot stream PDF byte ranges. Preview is limited to 32 MB here; download the original PDF.');
  }
  pdfjs=await import('pdfjs-dist/build/pdf.mjs');
  if(signal.aborted)return;
  pdfjs.GlobalWorkerOptions.workerSrc=workerURL;
  numPages=(await getDocument()).numPages;
 }catch(error){
  if(signal.aborted)return;
  lifetime.abort();
  releaseDocument();
  throw error; // The file detail page supplies Retry preview for initial load failures.
 }
 if(signal.aborted)return;
 const controls=toolbar(),previous=button('Previous page',()=>request(pageNumber-1)),next=button('Next page',()=>request(pageNumber+1));
 const page=node('input',undefined,{type:'number',min:'1',max:numPages,value:'1','aria-label':'PDF page number'});
 const counter=node('span',`/ ${numPages}`),zoom=node('select',undefined,{'aria-label':'PDF zoom'});
 const surface=node('div',undefined,{class:'file-pdf-surface file-visual-surface'}),canvas=node('canvas');
 const retry=button('Retry preview',()=>request(pageNumber));
 retry.hidden=true;
 for(const [value,label]of [['fit','Fit width'],['0.5','50%'],['0.75','75%'],['1','100%'],['1.5','150%'],['2','200%'],['3','300%']])zoom.append(node('option',label,{value}));
 controls.append(previous,node('span','Page'),page,counter,next,zoom,retry,fullscreenButton(host),downloadLink(file));
 host.append(controls,surface);

 async function request(number){
  if(suspended)return;
  number=Math.floor(Number(number));
  if(!Number.isFinite(number)||number<1||number>numPages){page.value=String(pageNumber);return;}
  const version=++serial;
  cancelRender();
  pending=true;
  pageNumber=number;
  page.value=String(number);
  previous.disabled=number===1;
  next.disabled=number===numPages;
  retry.hidden=true;
  status.textContent=`Rendering page ${number}…`;
  fitWidth=surface.clientWidth;
  try{
   const pdf=await getDocument();
   if(version!==serial)return;
   const selected=await pdf.getPage(number);
   if(version!==serial)return;
   if(currentPage&&currentPage!==selected)currentPage.cleanup();
   currentPage=selected;
   const natural=selected.getViewport({scale:1});
   const scale=zoom.value==='fit'?Math.max(0.1,(fitWidth-24)/natural.width):Number(zoom.value);
   const viewport=selected.getViewport({scale});
   const ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(16*1024*1024/(viewport.width*viewport.height)));
   canvas.width=Math.ceil(viewport.width*ratio);canvas.height=Math.ceil(viewport.height*ratio);
   canvas.style.width=`${viewport.width}px`;canvas.style.height=`${viewport.height}px`;
   canvas.removeAttribute('aria-label');
   rendering=selected.render({
    canvasContext:canvas.getContext('2d'),canvas,viewport,
    transform:ratio===1?null:[ratio,0,0,ratio,0,0],annotationMode:pdfjs.AnnotationMode.DISABLE
   });
   await rendering.promise;
   if(version!==serial)return;
   canvas.setAttribute('aria-label',`PDF page ${number} of ${numPages}`);
   if(!canvas.parentNode)surface.append(canvas);
   status.textContent=`Page ${number} of ${numPages}. PDF preview is read only.`;
  }catch(error){
   if(version!==serial)return;
   // PDF.js caches rejected page requests. Retry the same page on a fresh document.
   clearTimeout(resizeTimer);
   releaseDocument();
   canvas.remove();
   canvas.width=0;
   retry.hidden=false;
   const message=error?.message||'Could not render the PDF page';
   status.textContent=`Preview unavailable: ${message.replace(/\.$/,'')}. Retry or download the original PDF.`;
  }finally{
   if(version===serial){pending=false;rendering=null;}
  }
 }
 page.addEventListener('change',()=>request(page.value),{signal});
 zoom.addEventListener('change',()=>request(pageNumber),{signal});
 observer=new ResizeObserver(()=>{
  clearTimeout(resizeTimer);
  if(!suspended&&retry.hidden&&zoom.value==='fit'&&surface.clientWidth!==fitWidth)
   resizeTimer=setTimeout(()=>request(pageNumber),180);
 });
 if(!suspended){observer.observe(surface);await request(1);}
}
