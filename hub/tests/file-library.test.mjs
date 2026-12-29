import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeFileMetadata} from '../src/lib/files.mjs';
import {fileMatches,fileCategories,fileFolder,compareFiles,folderDownloadMode,folderManifest,plainDescription,FOLDER_ZIP_BUDGET,suggestFileContext,summarizeFileSuggestions,noteOriginal,libraryCourseShortcut} from '../src/file-preview/library-model.mjs';
import {knowledgeNode} from '../src/lib/knowledge.mjs';
import {renderFileDescription} from '../src/file-preview/description.mjs';
const fixture=(extra={})=>normalizeFileMetadata({id:'library-test',name:'Observation.pdf',relativePath:'Solar Physics/Reports/Observation.pdf',size:1024,mimeType:'application/pdf',storageProvider:'github-repository',downloadUrl:'/uploads/Observation.pdf',category:'research',relatedResearch:['solar-imaging','calibration'],relatedNote:['electrodynamics'],tags:['TiO','Lecture'],description:'Solar observation report',uploadedAt:'2026-09-01T00:00:00Z',updatedAt:'2026-10-06T00:00:00Z',...extra});
test('library search combines terms across metadata and actual associated course titles',()=>{const file=fixture();assert.equal(fileMatches(file,{query:'SOLAR lecture PDF'}),true);assert.equal(fileMatches(file,{query:'电动力学 729',extra:'电动力学 Course 729'}),true);assert.equal(fileMatches(file,{query:'ＬＥＣＴＵＲＥ'}),true);assert.equal(fileMatches(file,{query:'solar nonexistent'}),false);assert.equal(fileMatches(file,{query:'calibration'}),true);});
test('reader shortcut prefers a public original PDF and never substitutes a cover or hidden file',()=>{
 const pdf=fixture(),notes=fixture({name:'Notes.md'}),cover=fixture({name:'Cover.png'});
 const excluded=[cover,fixture({visibility:'unlisted'}),{...pdf,visibility:'private'},fixture({isFolderBundle:true}),fixture({isDerivative:true}),{...pdf,derivativeOf:'parent'}];
 assert.equal(noteOriginal(excluded),undefined);
 assert.equal(noteOriginal([...excluded,notes]),notes);
 assert.equal(noteOriginal([...excluded,notes,pdf]),pdf);
});
const courseSource=(extra={})=>knowledgeNode('src/content/notes/waves/index.md',{title:'Waves',course:'Wave physics',...extra});
const fileSource=(file,extra={})=>knowledgeNode(`src/data/files/${file.id}.json`,{...file,...extra});
test('library shortcut uses the public course relationship, preserves order and prefers a PDF',()=>{
 const cover=fixture({id:'image',name:'Waves.png',relatedNote:['waves']});
 const text=fixture({id:'text',name:'Exercises.txt',relatedNote:['waves']});
 const pdf=fixture({id:'handout',name:'Wave packet.pdf',relatedNote:['missing','waves']});
 const files=Object.freeze([cover,text,pdf]);
 assert.deepEqual(libraryCourseShortcut(files,[courseSource(),...files.map(file=>fileSource(file))]),{file:pdf,course:'Waves'});
 const legacy={...pdf,relatedNote:undefined,noteId:'waves'};
 assert.equal(libraryCourseShortcut([legacy],[courseSource(),fileSource(legacy)]).file,legacy);
});
test('shortcut requires both sources to be real and public, with an explicit link to the course',()=>{
 const pdf=fixture({relatedNote:['waves']});
 for(const flags of [{demo:true},{draft:true},{publicationStatus:'archived'},{visibility:'unlisted'},{visibility:'private'}]){
  assert.equal(libraryCourseShortcut([pdf],[courseSource(flags),fileSource(pdf)]),undefined);
  assert.equal(libraryCourseShortcut([pdf],[courseSource(),fileSource(pdf,flags)]),undefined);
 }
 for(const file of [fixture({category:'notes',tags:['Waves'],relatedNote:[]}),{...pdf,parentFileId:'parent'},{...pdf,isDerivative:true},{...pdf,isFolderBundle:true},fixture({name:'Waves.png',relatedNote:['waves']})]){
  assert.equal(libraryCourseShortcut([file],[courseSource(),fileSource(file)]),undefined);
 }
 assert.equal(libraryCourseShortcut([pdf],[courseSource({cover:pdf.downloadUrl}),fileSource(pdf)]),undefined);
 const folder=fixture({id:'collection',name:'Files.zip',isFolderBundle:true,coverFileId:pdf.id});
 assert.equal(libraryCourseShortcut([folder,pdf],[courseSource(),fileSource(folder),fileSource(pdf)]),undefined);
 assert.equal(libraryCourseShortcut([pdf],[courseSource()]),undefined);
 assert.equal(libraryCourseShortcut([pdf],[fileSource(pdf)]),undefined);
});
test('filters include PDF under documents and multiple relations without duplicating file records',()=>{const file=fixture();assert.deepEqual(fileCategories(file),['research','notes']);assert.equal(fileMatches(file,{category:'notes',group:'documents',tag:'tio',folder:'Solar Physics'}),true);assert.equal(fileMatches(file,{group:'pdf'}),true);assert.equal(fileMatches(file,{category:'projects'}),false);assert.equal(fileMatches(file,{folder:'Solar'}),false);assert.equal(fileFolder(file),'Solar Physics/Reports');assert.equal(fileFolder({relativePath:'readme.md'}),'');});
test('updated date filtering and added/updated sorting remain distinct',()=>{const older=fixture(),newer=fixture({id:'second',name:'Later.pdf',uploadedAt:'2026-10-01T00:00:00Z',updatedAt:'2026-10-02T00:00:00Z'});assert.equal(fileMatches(older,{days:'7',now:Date.parse('2026-10-07T00:00:00Z')}),true);assert.equal(fileMatches(older,{days:'7',now:Date.parse('2026-10-15T00:00:00Z')}),false);assert.ok(compareFiles(older,newer,'updated')<0);assert.ok(compareFiles(older,newer,'added')>0);});
test('large or numerous folders produce manifests without fetching or assembling original blobs',()=>{assert.equal(folderDownloadMode([{size:FOLDER_ZIP_BUDGET.bytes}]),'zip');assert.equal(folderDownloadMode([{size:FOLDER_ZIP_BUDGET.bytes+1}]),'manifest');assert.equal(folderDownloadMode(Array.from({length:101},()=>({size:1}))),'manifest');assert.equal(folderDownloadMode([{size:20*1024**3}]),'manifest');const result=folderManifest([{id:'one',name:'data/a.fts',size:20*1024**3,sha256:'a'.repeat(64),page:'/Z-hang-Homepage/files/one/',url:'https://data.example.org/a.fts'}],{name:'Solar',origin:'https://z-hang729.github.io',createdAt:'2026-10-07T00:00:00Z'});assert.equal(result.fileCount,1);assert.equal(result.totalBytes,20*1024**3);assert.equal(result.files[0].page,'https://z-hang729.github.io/Z-hang-Homepage/files/one/');assert.equal(result.files[0].sha256,'a'.repeat(64));assert.equal(result.files[0].download,'https://data.example.org/a.fts');});
test('Markdown descriptions preserve math, tables and base-aware links while rejecting active HTML',async()=>{const html=await renderFileDescription('**Dataset** [Note](/notes/electrodynamics/)\n\n$E=mc^2$\n\n| Name | Value |\n| --- | --- |\n| Safe | 1 |\n\n<script>globalThis.executed=true</script>\n\n[Bad](javascript:alert(1))','/Z-hang-Homepage/');assert.match(html,/<strong>Dataset<\/strong>/);assert.match(html,/href="\/Z-hang-Homepage\/notes\/electrodynamics\/"/);assert.match(html,/class="katex"/);assert.match(html,/<table>/);assert.doesNotMatch(html,/<script|javascript:|globalThis.executed/);assert.equal(plainDescription('**Dataset** [Note](/notes/)\n\n`x = 2`'),'Dataset Note x = 2');});
test('classification, README and cover suggestions never mutate file metadata or destination',()=>{const selections=[{file:{name:'README.md',type:'text/markdown',category:'general'},path:'Research/TiO/README.md'},{file:{name:'cover.png',type:'image/png'},path:'Research/TiO/cover.png'},{file:{name:'align.pro',type:'text/plain'},path:'Research/TiO/code/align.pro'},{file:{name:'data.csv',type:'text/csv'},path:'Course/Electrodynamics/data.csv'},{file:{name:'image.fts',type:'application/fits'},path:'image.fts'}],before=structuredClone(selections),summary=summarizeFileSuggestions(selections);assert.deepEqual(summary.readmePaths,['Research/TiO/README.md']);assert.deepEqual(summary.coverPaths,['Research/TiO/cover.png']);assert.equal(suggestFileContext(selections[2].file,selections[2].path).category,'research');assert.equal(suggestFileContext(selections[3].file,selections[3].path).category,'notes');assert.ok(summary.groups.includes('data'));assert.deepEqual(selections,before);});
