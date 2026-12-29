import {fileGroup,fileRelations,fileSearchText,fileExtension,previewTypeFor} from '../lib/files.mjs';
import {isPublishedActivitySource} from '../lib/activity.mjs';

/** @type {Record<string,string>} */
export const FILE_GROUP_LABELS={documents:'Documents',pdf:'PDF',notes:'Notes',code:'Code',images:'Images',data:'Scientific data',notebooks:'Notebooks',archives:'Archives',media:'Media',other:'Other'};
/** @type {Record<string,string>} */
export const FILE_CATEGORY_LABELS={research:'Research',notes:'Notes',projects:'Projects',general:'General'};
export const FOLDER_ZIP_BUDGET={bytes:256*1024**2,files:100};
const normalized=value=>String(value||'').normalize('NFKC').toLocaleLowerCase();
export function fileFolder(file){const path=String(file.relativePath||file.originalName||'').replace(/\\/g,'/');return path.includes('/')?path.slice(0,path.lastIndexOf('/')):'';}
export function fileCategories(file){return [...new Set([file.category||'general',...['research','notes','projects'].filter(kind=>fileRelations(file,kind).length)])];}
// Prefer one PDF for the reader shortcut. The full attachment list stays intact.
export function noteOriginal(files){
 const documents=files.filter(file=>file.visibility==='public'&&!file.isFolderBundle&&!file.isDerivative&&!file.derivativeOf&&['pdf','documents','notes'].includes(fileGroup(file)));
 return documents.find(file=>fileGroup(file)==='pdf')??documents[0];
}
// Check the source records too: normalized file metadata omits draft and demo flags.
export function libraryCourseShortcut(files,sources){
 const published=new Map(sources
  .filter(node=>!node.parent&&['note','file'].includes(node.type)&&isPublishedActivitySource(node))
  .map(node=>[node.id,node]));
 const covers=new Set(files.map(file=>file.coverFileId).filter(Boolean));
 const courses=new Map();
 for(const file of files){
  const source=published.get(`file:${file.id}`)?.metadata;
  if(!source||source.derivativeOf||source.parentFileId||covers.has(file.id))continue;
  const course=fileRelations(file,'notes').map(slug=>published.get(`note:${slug}`)).find(note=>note?.metadata.course);
  if(!course||course.metadata.cover&&[file.downloadUrl,file.previewUrl].includes(course.metadata.cover))continue;
  courses.set(file,course.title);
 }
 const file=noteOriginal([...courses.keys()]);
 if(file)return {file,course:courses.get(file)};
}
export function fileMatches(file,{query='',group='',category='',tag='',folder='',days='',now=Date.now(),extra=''}={}){
 const terms=normalized(query).trim().split(/\s+/).filter(Boolean),search=fileSearchText(file,extra).normalize('NFKC');
 if(terms.some(term=>!search.includes(term)))return false;
 if(group&&fileGroup(file)!==group&&!(group==='documents'&&fileGroup(file)==='pdf'))return false;
 if(category&&!fileCategories(file).includes(category))return false;
 if(tag&&!(file.tags||[]).some(item=>normalized(item)===normalized(tag)))return false;
 if(folder&&fileFolder(file)!==folder&&!fileFolder(file).startsWith(folder+'/'))return false;
 if(days&&Date.parse(file.updatedAt)<now-Number(days)*86400000)return false;
 return true;
}
let names;
export function compareFiles(a,b,sort='updated'){
 const name=()=>{
  names??=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
  return names.compare(String(a.displayName||a.originalName),String(b.displayName||b.originalName));
 };
 if(sort==='name')return name();
 if(sort==='size')return b.size-a.size||name();
 const key=sort==='added'?'uploadedAt':'updatedAt';return String(b[key]).localeCompare(String(a[key]))||name();
}
/**
 * Inputs have already passed the publication boundary. Preserve encounter
 * order, the last display label and the first explicitly associated bundle.
 * @template {{folderId?:string,folderName?:string,isFolderBundle?:boolean,relativePath?:string}} T
 * @param {T[]} files
 * @param {T[]} visibleFiles
 * @returns {{ id: string, name: string, bundle?: T, files: T[] }[]}
 */
export function libraryFolders(files,visibleFiles){
 const snapshots=new Map(),groups=new Map();
 for(const file of files){
  if(file.isFolderBundle&&file.folderId&&!snapshots.has(file.folderId))snapshots.set(file.folderId,file);
 }
 for(const file of visibleFiles){
  const path=fileFolder(file),id=file.folderId||path;
  if(!id)continue;
  const group=groups.get(id)||{id,files:[]};
  group.name=file.folderName||path||'Folder';
  group.bundle=file.folderId?snapshots.get(file.folderId):undefined;
  group.files.push(file);
  groups.set(id,group);
 }
 return [...groups.values()];
}
export function folderDownloadMode(files){return files.length<=FOLDER_ZIP_BUDGET.files&&files.reduce((total,file)=>total+Number(file.size||0),0)<=FOLDER_ZIP_BUDGET.bytes?'zip':'manifest';}
export function folderManifest(files,{name='Folder',origin='https://example.com',createdAt=new Date().toISOString()}={}){
 return {schema:'z-hang-file-manifest/v1',folder:name,createdAt,fileCount:files.length,totalBytes:files.reduce((total,file)=>total+Number(file.size||0),0),files:files.map(file=>({id:file.id||null,name:file.name||file.relativePath,size:file.size,sha256:file.sha256||null,page:file.page?new URL(file.page,origin).href:null,download:new URL(file.url,origin).href}))};
}
export function plainDescription(markdown){return String(markdown||'').replace(/```[\s\S]*?```/g,' ').replace(/!\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/<[^>]+>/g,' ').replace(/[*_`#>~]+/g,'').replace(/\s+/g,' ').trim();}

/** Suggestions are presentation-only: never change the selected destination or content. */
export function suggestFileContext(file,relativePath=file.relativePath||file.name||''){
 const name=file.name||file.originalName||String(relativePath).split('/').at(-1)||'',extension=fileExtension(name),group=fileGroup({...file,originalName:name,extension,previewType:previewTypeFor(name,file.type||file.mimeType||'')}),path=normalized(relativePath),base=path.split('/').at(-1);
 let category='general',reason='File type';
 if(/(?:^|[\s/_-])(?:notes?|courses?|lectures?|homework|课程|讲义|作业)(?=$|[\s/_.-])/u.test(path)){category='notes';reason='Folder or filename';}
 else if(/(?:^|[\s/_-])(?:research|solar|bbso|gst|tio|observations?|科研|研究)(?=$|[\s/_.-])/u.test(path)){category='research';reason='Folder or filename';}
 else if(/(?:^|[\s/_-])(?:projects?|software|项目)(?=$|[\s/_.-])/u.test(path)){category='projects';reason='Folder or filename';}
 else if(group==='data'){category='research';reason='Scientific data format';}
 else if(group==='code'){category='projects';reason='Source code format';}
 return {group,groupLabel:FILE_GROUP_LABELS[group],category,categoryLabel:FILE_CATEGORY_LABELS[category],reason,readme:/^readme\.(?:md|markdown|mdx)$/u.test(base),cover:/^(?:cover|thumbnail)\.(?:png|jpe?g|webp|avif)$/u.test(base),path:String(relativePath)};
}
export function summarizeFileSuggestions(selections){
 const suggestions=selections.map(selection=>suggestFileContext(selection.file||selection,selection.path||selection.relativePath||(selection.file||selection).webkitRelativePath||(selection.file||selection).name));
 const groups=[...new Set(suggestions.map(item=>item.group))],categories=[...new Set(suggestions.map(item=>item.category))];
 return {groups,categories,groupLabels:groups.map(group=>FILE_GROUP_LABELS[group]),categoryLabels:categories.map(category=>FILE_CATEGORY_LABELS[category]),readmePaths:suggestions.filter(item=>item.readme).map(item=>item.path),coverPaths:suggestions.filter(item=>item.cover).map(item=>item.path)};
}
