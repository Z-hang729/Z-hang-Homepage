import {compareFiles,folderDownloadMode,folderManifest} from './library-model.mjs';
const report=(el,text)=>{const status=el.closest('[data-file-detail],.file-resources,[data-file-library]')?.querySelector('[data-file-status]');if(status)status.textContent=text;};
document.querySelectorAll('[data-file-copy],[data-file-copy-text]').forEach(button=>button.addEventListener('click',async()=>{const text=button.dataset.fileCopyText??new URL(button.dataset.fileCopy,location.origin).href;try{await navigator.clipboard.writeText(text);report(button,button.dataset.fileCopyText?'Citation copied.':'File page link copied.');}catch{report(button,`Copy ${button.dataset.fileCopyText?'this text':'this link'}: ${text}`);}}));
const library=document.querySelector('[data-file-library]');
if(library){
 const search=library.querySelector('[data-file-search]'),filters=[...library.querySelectorAll('[data-library-filter]')],sort=library.querySelector('[data-library-sort]'),cards=[...library.querySelectorAll('[data-file-card]')],container=library.querySelector('[data-library-cards]'),count=library.querySelector('[data-library-count]'),empty=library.querySelector('[data-library-empty]'),views=[...library.querySelectorAll('[data-library-view-button]')];
 const normalize=value=>String(value||'').normalize('NFKC').toLocaleLowerCase();
 const advanced=library.querySelector('[data-library-advanced]'),activeCount=library.querySelector('[data-library-active-count]');
 const narrow=matchMedia('(max-width: 600px)'),tree=library.querySelector('[data-library-tree]');
 const treeItems=new Map([...tree.querySelectorAll('[data-file-tree-item]')].map(item=>[item.dataset.fileTreeItem,item]));
 const selects=[...filters,sort],key=field=>field.dataset.libraryFilter||'sort';
 const keys=['q',...selects.map(key),'view'];
 const validView=value=>views.some(button=>button.dataset.libraryViewButton===value)?value:'grid';
 let editing=false;
 function setView(value){
  const view=validView(value);
  library.dataset.libraryView=view;
  views.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.libraryViewButton===view)));
  tree.hidden=view!=='folders';
  if(!tree.hidden)tree.open=true;
  try{sessionStorage.setItem('zh-library-view',view);}catch{}
 }
 function updateURL(typing=false){
  const next=new URL(location.href),params=next.searchParams;
  const values={q:search.value.trim(),view:library.dataset.libraryView};
  for(const field of selects)values[key(field)]=field.selectedIndex>0?field.value:'';
  const replace=typing&&editing;
  if(!typing)editing=false;
  if(keys.every(name=>name==='view'?validView(params.get(name))===values.view:(params.get(name)||'')===values[name]))return;
  for(const name of keys){
   if(values[name])params.set(name,values[name]);
   else params.delete(name);
  }
  history[replace?'replaceState':'pushState'](history.state,'',next);
  editing=typing;
 }
 function apply(){
  const values=Object.fromEntries(filters.map(field=>[field.dataset.libraryFilter,field.value])),terms=normalize(search.value).trim().split(/\s+/).filter(Boolean),visible=new Set();
  for(const card of cards){const data=card.dataset,group=data.fileGroup,folder=data.fileFolder,tags=JSON.parse(data.fileTags||'[]');const matches=terms.every(term=>normalize(data.fileName).includes(term))&&(!values.group||values.group===group||(values.group==='documents'&&group==='pdf'))&&(!values.category||(data.fileCategories||data.fileCategory).split(' ').includes(values.category))&&(!values.folder||folder===values.folder||folder.startsWith(values.folder+'/'))&&(!values.tag||tags.some(tag=>normalize(tag)===normalize(values.tag)))&&(!values.days||Date.parse(data.fileUpdated)>=Date.now()-Number(values.days)*86400000);card.hidden=!matches;if(matches)visible.add(data.fileId);}
  for(const [id,item] of treeItems)item.hidden=!visible.has(id);
  [...library.querySelectorAll('[data-file-tree-branch]')].reverse().forEach(branch=>branch.hidden=![...branch.querySelectorAll('[data-file-tree-item]')].some(item=>!item.hidden));
  activeCount.textContent=String(filters.filter(field=>field.value).length);
  count.textContent=`${visible.size} of ${cards.length} ${cards.length===1?'file':'files'}`;empty.hidden=visible.size>0||cards.length===0;container.hidden=visible.size===0||!tree.hidden;
 }
 function order(){
  const record=card=>({displayName:card.dataset.fileDisplayName,size:Number(card.dataset.fileSize),updatedAt:card.dataset.fileUpdated,uploadedAt:card.dataset.fileAdded});
  cards.sort((a,b)=>compareFiles(record(a),record(b),sort.value)).forEach(card=>{
   container.append(card);
   const item=treeItems.get(card.dataset.fileId);
   item?.parentElement.append(item);
  });
 }
 function restore(){
  editing=false;
  const params=new URLSearchParams(location.search);
  search.value=params.get('q')||'';
  for(const field of selects){
   const value=params.get(key(field));
   field.value=[...field.options].some(option=>option.value===value)?value:field.options[0].value;
  }
  setView(params.get('view'));
  order();
  apply();
 }
 // Old links without a view mean Grid. Only a bare visit can inherit another
 // view; pin that preference for Back and reload, leaving plain /files/ intact.
 const initial=new URL(location.href);
 if(!keys.some(name=>initial.searchParams.has(name))){
  let preference;
  try{preference=sessionStorage.getItem('zh-library-view');}catch{}
  if(validView(preference)!=='grid'){
   initial.searchParams.set('view',preference);
   history.replaceState(history.state,'',initial);
  }
 }
 advanced.open=!narrow.matches;
 narrow.addEventListener('change',()=>{advanced.open=!narrow.matches;});
 window.addEventListener('popstate',restore);
 window.addEventListener('pageshow',event=>{if(event.persisted)restore();});
 search.addEventListener('input',()=>{apply();updateURL(true);});
 search.addEventListener('blur',()=>{editing=false;});
 search.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing)editing=false;});
 selects.forEach(field=>field.addEventListener('change',()=>{
  if(field===sort)order();
  apply();
  updateURL();
 }));
 views.forEach(button=>button.addEventListener('click',()=>{
  setView(button.dataset.libraryViewButton);
  apply();
  updateURL();
 }));
 library.querySelectorAll('[data-library-reset]').forEach(button=>button.addEventListener('click',()=>{
  search.value='';
  filters.forEach(field=>field.value='');
  apply();
  updateURL();
  search.focus();
 }));
 restore();
 if(initial.searchParams.get('focus')==='search')requestAnimationFrame(()=>search.focus());
}
const saveBlob=(blob,name)=>{const href=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=href;anchor.download=name;anchor.click();setTimeout(()=>URL.revokeObjectURL(href),60000);};
const saveManifest=(files,name)=>saveBlob(new Blob([JSON.stringify(folderManifest(files,{name,origin:location.origin}),null,2)],{type:'application/json'}),`${name.replace(/[\\/:*?"<>|]/g,'-')||'folder'}-manifest.json`);
document.querySelectorAll('[data-folder-download]').forEach(button=>button.addEventListener('click',async()=>{
 const files=JSON.parse(button.dataset.folderDownload),name=button.dataset.folderName||'folder';let stream;
 if(folderDownloadMode(files)==='manifest'){saveManifest(files,name);report(button,'File manifest downloaded with stable page links, original download URLs and checksums. Use the uploaded ZIP snapshot when available, or download originals individually.');return;}
 try{if('showSaveFilePicker'in window){const handle=await window.showSaveFilePicker({suggestedName:`${name.replace(/[\\/:*?"<>|]/g,'-')}.zip`,types:[{description:'ZIP archive',accept:{'application/zip':['.zip']}}]});stream=await handle.createWritable();}
 button.disabled=true;const {ZipWriter,BlobWriter,HttpReader}=await import('@zip.js/zip.js');const writer=new ZipWriter(stream||new BlobWriter('application/zip'),{useWebWorkers:false});let done=0;
 for(const file of files){report(button,`Downloading folder: ${++done}/${files.length}`);await writer.add(file.name,new HttpReader(file.url,{useRangeHeader:true,forceRangeRequests:false}),{level:0});}
 const blob=await writer.close();if(!stream)saveBlob(blob,`${name.replace(/[\\/:*?"<>|]/g,'-')}.zip`);report(button,'Folder download complete.');
 }catch(error){await stream?.abort?.().catch(()=>{});if(error.name!=='AbortError'){saveManifest(files,name);report(button,`Folder ZIP unavailable: ${error.message}. A file manifest has been downloaded; original downloads remain available.`);}}finally{button.disabled=false;}
}));
