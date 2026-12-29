import { normalizeFileMetadata,fileRelations } from './files.mjs';
import { fileDiscoveryState } from './content-publication.mjs';
const modules=import.meta.glob<Record<string, unknown>>('../data/files/*.json',{eager:true,import:'default'});
export function getFiles({kind,slug,includeUnlisted=false}:{kind?:string;slug?:string;includeUnlisted?:boolean}={}) {
  return Object.values(modules).flatMap(value => {
    const visibility = fileDiscoveryState(value);
    if (visibility !== 'public' && !(includeUnlisted && visibility === 'unlisted')) return [];
    return [{ ...normalizeFileMetadata(value), visibility, demo: value.demo === true }];
  })
    .filter(file=>!kind||Boolean(slug)||file.category===kind).filter(file=>!slug||(kind?fileRelations(file,kind).includes(slug):file.id===slug))
    .sort((a,b)=>b.uploadedAt.localeCompare(a.uploadedAt));
}

/** Only metadata consumed by the client-side preview, without full file relations. */
export function filePreviewMetadata(file: ReturnType<typeof getFiles>[number]) {
  const {displayName, originalName, extension, mimeType, size, storageProvider, previewUrl, downloadUrl} = file;
  return {displayName, originalName, extension, mimeType, size, storageProvider, previewUrl, downloadUrl};
}
