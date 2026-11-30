import { contentPublicationState } from '../lib/content-publication.mjs';
import { el, selectField } from './dom.js';

const choices = [
  { value: 'public', label: 'Public · listed and searchable' },
  { value: 'unlisted', label: 'Unlisted · accessible by direct link' },
  { value: 'draft', label: 'Draft · kept on this device' },
];

function selectedVisibility(metadata) {
  const state = contentPublicationState(metadata);
  if (state !== 'hidden') return state;
  const compatibleVisibility = [undefined, 'public', 'unlisted'].includes(metadata.visibility);
  const compatibleStatus = [undefined, 'public', 'published', 'draft'].includes(metadata.publicationStatus);
  if (compatibleVisibility && compatibleStatus && (metadata.draft === true || metadata.publicationStatus === 'draft')) return 'draft';
  return 'keep';
}

/** Preserve implicit defaults and legacy flags until the Owner makes an explicit choice. */
export function visibilityMetadataPatch(metadata, value) {
  if (value === selectedVisibility(metadata) || value === 'keep') return {};
  if (value === 'draft') {
    const visibility = [undefined, 'public', 'unlisted'].includes(metadata.visibility) ? {} : { visibility: 'unlisted' };
    return { ...visibility, publicationStatus: 'draft' };
  }
  if (value !== 'public' && value !== 'unlisted') throw new Error('Choose a page visibility.');
  return {
    visibility: value,
    publicationStatus: 'published',
    ...(metadata.draft !== undefined && metadata.draft !== false ? { draft: false } : {}),
  };
}

export function visibilityField(metadata, { child = false } = {}) {
  const selected = selectedVisibility(metadata);
  const options = selected === 'keep'
    ? [{ value: 'keep', label: 'Keep current hidden state' }, ...choices]
    : choices;
  const field = selectField('Page visibility', selected, options);
  field.input.name = 'page-visibility';
  const node = el('div', {},
    field.node,
    el('p', { class: 'owner-muted' }, 'Save to draft queues your edits for review. To publish a Draft entry, first choose Public or Unlisted.'),
    child && el('p', { class: 'owner-muted' }, 'Chapters and logs inherit any stricter visibility from their parent.'),
  );
  return { node, value: () => field.input.value, patch: () => visibilityMetadataPatch(metadata, field.input.value) };
}
