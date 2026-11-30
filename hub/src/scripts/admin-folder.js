import { collectDroppedSelections, normalizeSelectedPaths, selectionsFromInput } from '../lib/folder-selection.mjs';
import { omissionReason, safeRelativePath } from '../lib/folder-import-policy.mjs';
import { el } from '../owner/dom.js';

const utf8 = new TextEncoder();
const literal = (value, tag = 'code') => el(tag, { 'data-i18n-skip': true }, value);
const fileTypes = { markdown: 'Markdown', pdf: 'PDF', image: 'Image', code: 'Code', attachment: 'Attachment' };

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      const url = String(reader.result);
      resolve(url.slice(url.indexOf(',') + 1));
    });
    reader.addEventListener('error', () => reject(reader.error), { once: true });
    reader.readAsDataURL(file);
  });
}

function directorySelection(items) {
  const { root, selections } = normalizeSelectedPaths(items);
  if (!root) throw new Error('Select one nonempty folder.');
  safeRelativePath(root);
  const paths = new Set();
  const files = selections.map(({ path, file }) => {
    safeRelativePath(path);
    const canonical = path.normalize('NFKC').toLowerCase();
    if (paths.has(canonical)) throw new Error('Duplicate or case-colliding file paths.');
    paths.add(canonical);
    return { path, file, omitted: Boolean(omissionReason(path, file.size)) };
  });
  return { root, files };
}

function importOptions(form) {
  const fields = [...new FormData(form)].filter(([, value]) => typeof value === 'string' && value.trim());
  const { kind, ...metadata } = Object.fromEntries(fields.map(([key, value]) => [key, value.trim()]));
  return { kind, metadata };
}

async function uploadBody(selection, options, maxRequestBytes, stillCurrent) {
  const entries = selection.files.map(({ path, file, omitted }) => omitted ? { path, bytes: file.size, omit: true } : { path, data: '' });
  const body = { ...options, files: entries, sourceLabel: selection.root };
  const byteSize = selection.files.reduce((total, { file, omitted }) => total + (omitted ? 0 : 4 * Math.ceil(file.size / 3)),
    utf8.encode(JSON.stringify(body)).byteLength);
  if (byteSize > maxRequestBytes) throw new Error('This folder exceeds the browser import capacity. Use the command-line importer.');
  for (const [index, entry] of entries.entries()) {
    if (!stillCurrent()) return null;
    if (!entry.omit) entry.data = await readBase64(selection.files[index].file);
  }
  return stillCurrent() ? body : null;
}

function entriesList(label, records, display) {
  return el('details', { open: records.length > 0 },
    el('summary', {}, el('span', {}, label), ' (', records.length, ')'),
    records.length ? el('ul', { class: 'admin-folder-preview-list' }, records.map(display)) : null);
}

function renderPlan(plan, target, route) {
  const { metadata, files, logs, omitted, withheldLogs } = plan;
  const fields = [
    ['Destination', route], ['Title', metadata.title], ['Description', metadata.description],
    ['Tags', metadata.tags?.join(', ')], ['Status', metadata.status], ['Semester', metadata.semester], ['Category', metadata.category],
    ['Overview source', plan.readme], ['Metadata source', plan.metadataSource], ['Cover image', plan.cover], ['Paper PDF', plan.paper],
  ];
  target.replaceChildren(
    el('h3', {}, 'Import plan'),
    el('dl', { class: 'admin-folder-metadata' }, fields.filter(([, value]) => value).map(([label, value]) => {
      const editableText = ['Title', 'Description', 'Tags'].includes(label);
      const translatedValue = ['Status', 'Semester', 'Category'].includes(label);
      return el('div', {}, el('dt', {}, label), el('dd', {}, translatedValue ? value : literal(value, editableText ? 'span' : 'code')));
    })),
    entriesList('Files to import', files, file => el('li', {}, literal(file.path), ' · ', el('span', {}, fileTypes[file.type] || file.type))),
    entriesList('Research timeline entries', logs, log => el('li', {}, literal(log.path), ' → ', literal(log.url))),
    entriesList('Files kept in the source folder', omitted, file => el('li', {}, literal(file.path), ' · ', el('span', {}, file.reason))),
    withheldLogs ? el('p', {}, el('span', {}, 'Non-public research logs kept in the source folder'), ' (', withheldLogs, ')') : null,
  );
  target.hidden = false;
}

export function setupAdminFolder({ api, maxRequestBytes, onImported }) {
  const form = document.getElementById('admin-folder-form');
  if (!form) return;
  const picker = document.getElementById('admin-folder');
  const dropzone = document.getElementById('admin-dropzone');
  const summary = document.getElementById('admin-folder-selection');
  const previewButton = document.getElementById('admin-folder-preview');
  const importButton = document.getElementById('admin-folder-import');
  const status = document.getElementById('admin-folder-status');
  const plan = document.getElementById('admin-folder-plan');
  const base = (form.closest('[data-admin-root]')?.dataset.base || '/').replace(/\/$/, '');
  const routeFor = ({ kind, slug }) => `${base}/${kind}/${encodeURIComponent(slug)}/`;

  let selection = null;
  let preview = null;
  let selectionNumber = 0;
  let revision = 0;
  let choosing = false;
  let work = '';

  window.addEventListener('beforeunload', event => {
    if (preview || work) event.preventDefault();
  });

  function statusMessage(message, ...details) {
    status.replaceChildren(el('span', {}, message), ...details);
    status.dataset.error = 'false';
  }

  function errorMessage(error) {
    if (error?.message?.startsWith('Import target already exists:')) {
      statusMessage('This destination already exists. Choose another URL slug.');
    } else statusMessage(error?.message || 'Folder operation failed.');
    status.dataset.error = 'true';
  }

  function syncControls() {
    updateFields();
    previewButton.disabled = !selection || choosing || Boolean(work);
    importButton.disabled = !preview || choosing || Boolean(work);
    picker.disabled = work === 'import';
  }

  function resetPreview() {
    revision++;
    preview = null;
    plan.hidden = true;
    plan.replaceChildren();
    syncControls();
  }

  function updateFields() {
    const kind = form.elements.namedItem('kind').value;
    for (const group of form.querySelectorAll('[data-admin-folder-kind]')) {
      group.hidden = group.dataset.adminFolderKind !== kind;
    }
    for (const field of form.querySelectorAll('input:not([type=file]),textarea,select')) {
      field.disabled = work === 'import' || Boolean(field.closest('[data-admin-folder-kind]')?.hidden);
    }
  }

  async function choose(getSelections) {
    if (work === 'import') return;
    const current = ++selectionNumber;
    choosing = true;
    selection = null;
    resetPreview();
    summary.textContent = '';
    statusMessage('Reading the selected folder…');
    try {
      const items = await getSelections();
      if (current !== selectionNumber) return;
      selection = directorySelection(items);
      summary.replaceChildren(el('span', {}, 'Selected folder'), ' ', literal(selection.root), ' (', selection.files.length, ')');
      statusMessage('Folder selected. Preview the import before saving.');
    } catch (error) {
      if (current === selectionNumber) errorMessage(error);
    } finally {
      if (current === selectionNumber) { choosing = false; syncControls(); }
    }
  }

  picker.addEventListener('change', () => { void choose(() => selectionsFromInput(picker)); });
  dropzone.addEventListener('dragover', event => {
    event.preventDefault();
    if (work !== 'import') dropzone.classList.add('drag-active');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-active'));
  dropzone.addEventListener('drop', event => {
    event.preventDefault();
    dropzone.classList.remove('drag-active');
    if (work === 'import') return;
    picker.value = '';
    void choose(() => collectDroppedSelections(event.dataTransfer));
  });

  function updatePreview(event) {
    if (event.target === picker) return;
    resetPreview();
    if (selection && work !== 'import') statusMessage('Import options changed. Preview the updated plan.');
  }
  form.addEventListener('input', updatePreview);
  form.addEventListener('change', updatePreview);

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!selection || choosing || work) return;
    work = 'preview';
    resetPreview();
    const current = revision;
    const stillCurrent = () => current === revision;
    const options = importOptions(form);
    statusMessage('Building the import plan…');
    try {
      const body = await uploadBody(selection, options, maxRequestBytes, stillCurrent);
      if (!body) return;
      const result = await api('import/preview', body);
      if (!stillCurrent()) return;
      renderPlan(result, plan, routeFor(result));
      preview = { options, body };
      statusMessage('Review this plan, then import the folder.');
    } catch (error) {
      if (stillCurrent()) errorMessage(error);
    } finally { work = ''; syncControls(); }
  });

  importButton.addEventListener('click', async () => {
    if (!preview || work) return;
    if (JSON.stringify(preview.options) !== JSON.stringify(importOptions(form))) {
      resetPreview();
      statusMessage('Import options changed. Preview the updated plan.');
      return;
    }
    work = 'import';
    const { body } = preview;
    syncControls();
    statusMessage('Importing the folder…');
    try {
      const result = await api('import', body);
      selection = null;
      picker.value = '';
      summary.textContent = '';
      resetPreview();
      statusMessage('Folder imported into the local website.', ' ', el('a', { href: routeFor(result) }, 'Open imported entry'));
      try { await onImported?.(result); }
      catch { statusMessage('Folder imported. Refresh the content list to see the new entry.', ' ', el('a', { href: routeFor(result) }, 'Open imported entry')); }
    } catch (error) {
      resetPreview();
      errorMessage(error);
    } finally { work = ''; syncControls(); }
  });

  syncControls();
}
