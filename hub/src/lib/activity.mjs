import {contentPublicationState, createContentPublicationIndex} from './content-publication.mjs';

/** Public activity is a view of dated authoritative records, never an independent blog. */
export const ACTIVITY_TYPES = {research:'New research project',log:'Research update',note:'Published note',chapter:'New course chapter',project:'Project update',figure:'New figure',package:'Published research package',milestone:'Academic milestone'};
export function activityDate(value) {if(value instanceof Date){if(!Number.isFinite(+value))return null;value=value.toISOString().slice(0,10);}if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;const date=new Date(`${value}T00:00:00Z`);return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value?value:null;}
export function isPublishedActivitySource(node, {includeDemo = false} = {}) {
  const data = node?.metadata || node;
  if (!data || (!includeDemo && data.demo === true)) return false;
  const publicationStatus = data.publicationStatus !== undefined ? data.publicationStatus : node.publicationStatus;
  return publicationStatus !== undefined && contentPublicationState({
    publicationStatus,
    draft: data.draft,
    visibility: data.visibility !== undefined ? data.visibility : node.visibility,
  }) === 'public';
}
function typeOf(node){if(node.type==='note'&&node.parent)return 'chapter';return node.type;}
export function deriveActivity(nodes=[],{milestones=[]}={}) {
  const events=new Map(),sources=[...nodes,...milestones];
  const states=createContentPublicationIndex(sources.map(node=>isPublishedActivitySource(node)?node:{...node,metadata:{...node.metadata,draft:true}}));
  for(const node of sources){
    const data=node.metadata||node,type=typeOf(node);if(!ACTIVITY_TYPES[type]||!isPublishedActivitySource(node))continue;
    // Children inherit their ancestors' discovery rules, including examples.
    if(states.get(node.id)!=='public')continue;
    const published=activityDate(data.publishedAt||data.date||data.createdAt);if(!published)continue;
    const updated=activityDate(data.updated||data.updatedAt),isUpdate=Boolean(updated&&updated>published&&['note','research','project','log','chapter'].includes(type));
    const eventType=isUpdate?`${type}-updated`:`${type}-published`,date=isUpdate?updated:published,id=`${node.id}:${eventType}`;
    const path=node.path||node.url;if(typeof path!=='string'||!path.startsWith('/')||path.startsWith('//')||/[\u0000-\u001f\\]/.test(path))continue;
    const event={id,type:eventType,label:isUpdate?({note:'Updated note',research:'Research update',project:'Project update',log:'Research update',chapter:'Updated course chapter'}[type]):ACTIVITY_TYPES[type],title:node.title||data.title||node.id,summary:node.description||data.summary||data.description||'',date,sourceType:type,sourceId:node.id,path,tags:[...new Set(node.tags||data.tags||[])],visibility:'public',featured:data.featured===true};
    const existing=events.get(id);if(!existing||event.date>existing.date)events.set(id,event);
  }
  return [...events.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
}
export function filterActivity(events,{type='',tag='',query='',from='',to=''}={}) {const terms=query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);return events.filter(event=>(!type||event.sourceType===type)&&(!tag||event.tags.includes(tag))&&(!from||event.date>=from)&&(!to||event.date<=to)&&terms.every(term=>[event.title,event.summary,...event.tags].join(' ').toLocaleLowerCase().includes(term)));}
