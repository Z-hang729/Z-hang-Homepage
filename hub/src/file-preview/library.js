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
 // Each card is a static public record. Parse its facets once, and move the
 // original nodes when sorting so focus controls and Owner bindings survive.
 const records=new Map(cards.map(card=>{
  const data=card.dataset;
  return [card,{
   id:data.fileId,displayName:data.fileDisplayName,size:Number(data.fileSize),
   updatedAt:data.fileUpdated,uploadedAt:data.fileAdded,updated:Date.parse(data.fileUpdated),
   text:normalize(data.fileName),group:data.fileGroup,folder:data.fileFolder,
   categories:(data.fileCategories||data.fileCategory).split(' '),
   tags:JSON.parse(data.fileTags||'[]').map(normalize),
  }];
 }));
 const branches=[...tree.querySelectorAll('[data-file-tree-branch]')].map(branch=>({
  branch,ids:[...branch.querySelectorAll('[data-file-tree-item]')].map(item=>item.dataset.fileTreeItem),
 }));
 const selects=[...filters,sort],key=field=>field.dataset.libraryFilter||'sort';
 const keys=['q',...selects.map(key),'view'];
 const validView=value=>views.some(button=>button.dataset.libraryViewButton===value)?value:'grid';
 let editing=false;
 let ready=false;
 let lastVisible=-1;
 function pulse(el,name){if(!el)return;el.classList.remove(name);void el.offsetWidth;el.classList.add(name);}
 function setView(value){
  const view=validView(value);
  const changed=library.dataset.libraryView!==view;
  library.dataset.libraryView=view;
  views.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.libraryViewButton===view)));
  tree.hidden=view!=='folders';
  if(!tree.hidden)tree.open=true;
  if(ready&&changed)pulse(view==='folders'?tree:container,'is-filtering-enter');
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
 function show(element,visible){
  const hidden=!visible;
  if(element.hidden!==hidden)element.hidden=hidden;
 }
 function apply(){
  const values=Object.fromEntries(filters.map(field=>[field.dataset.libraryFilter,field.value])),terms=normalize(search.value).trim().split(/\s+/).filter(Boolean),visible=new Set();
  const tag=normalize(values.tag),since=Date.now()-Number(values.days)*86400000;
  for(const [card,record] of records){
   const matches=terms.every(term=>record.text.includes(term))
    &&(!values.group||values.group===record.group||(values.group==='documents'&&record.group==='pdf'))
    &&(!values.category||record.categories.includes(values.category))
    &&(!values.folder||record.folder===values.folder||record.folder.startsWith(values.folder+'/'))
    &&(!values.tag||record.tags.includes(tag))
    &&(!values.days||record.updated>=since);
   show(card,matches);
   if(matches)visible.add(record.id);
  }
  for(const [id,item] of treeItems)show(item,visible.has(id));
  for(const {branch,ids} of branches)show(branch,ids.some(id=>visible.has(id)));
  activeCount.textContent=String(filters.filter(field=>field.value).length);
  count.textContent=`${visible.size} of ${cards.length} ${cards.length===1?'file':'files'}`;
  if(ready&&visible.size!==lastVisible){pulse(count,'is-count-updated');if(visible.size>0)pulse(tree.hidden?container:tree,'is-filtering-enter');}
  lastVisible=visible.size;
  empty.hidden=visible.size>0||cards.length===0;container.hidden=visible.size===0||!tree.hidden;
  ready=true;
 }
 function order(){
  const previous=cards.slice(),by=sort.value;
  cards.sort((a,b)=>compareFiles(records.get(a),records.get(b),by));
  if(cards.every((card,index)=>card===previous[index]))return;
  const batch=document.createDocumentFragment(),folders=new Map();
  for(const card of cards){
   batch.append(card);
   const item=treeItems.get(records.get(card).id);
   if(!item)continue;
   const parent=item.parentElement;
   if(!folders.has(parent))folders.set(parent,document.createDocumentFragment());
   folders.get(parent).append(item);
  }
  container.append(batch);
  for(const [parent,children] of folders)parent.append(children);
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
document.querySelectorAll('[data-tree-expand],[data-tree-collapse]').forEach(button=>button.addEventListener('click',()=>{
 const open=button.hasAttribute('data-tree-expand');
 button.closest('.file-folders')?.querySelectorAll('.file-tree details').forEach(node=>{node.open=open;});
}));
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
