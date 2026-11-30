import { createAcademicEntryTemplate } from '../lib/admin-entry.mjs';
import { setupAdminFolder } from './admin-folder.js';

const root = document.querySelector('[data-admin-root]');
const $ = id => document.getElementById(id);
const apiPrefix = `${(root?.dataset.base || '/').replace(/\/$/, '')}/api/local-admin`;

let csrfToken = '';
let revision = null;
let selectedPath = '';
let originalContent = '';
let savedSource = '';

function setMessage(element, label, path = '') {
  element.textContent = label;
  if (!path) return;
  const detail = document.createElement('code');
  detail.setAttribute('data-i18n-skip', '');
  detail.textContent = path;
  element.append(' ', detail);
}

function showStatus(message, error = false, path = '') {
  const status = $('admin-status');
  setMessage(status, message, path);
  status.dataset.error = String(error);
}

const showError = error => showStatus(error.message || String(error), true);

async function api(route, body) {
  const [endpoint, query] = route.split('?');
  const response = await fetch(`${apiPrefix}/${endpoint.replace(/\/$/, '')}/${query ? '?' + query : ''}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...(body && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Local-Admin-Token': csrfToken },
      body: JSON.stringify(body),
    }),
  });
  let result;
  try { result = await response.json(); }
  catch { throw new Error('The local editor is unavailable. Start the site locally.'); }
  if (!response.ok) throw new Error(result.error || 'The local request failed.');
  return result;
}

function canChangeFile() {
  return $('admin-content').value === originalContent || window.confirm(document.documentElement.lang === 'zh-CN'
    ? '有未保存的修改。是否丢弃并离开当前文件？'
    : 'Discard your unsaved changes and leave this file?');
}

async function refreshFiles() {
  const { files } = await api('files');
  const list = $('admin-files');
  const rows = files.map(file => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = file;
    button.dataset.path = file;
    button.setAttribute('data-i18n-skip', '');
    button.setAttribute('aria-current', String(file === selectedPath));
    button.addEventListener('click', () => { if (canChangeFile()) loadFile(file).catch(showError); });
    li.append(button);
    return li;
  });
  list.replaceChildren(...rows);
}

async function loadFile(file) {
  const saved = await api(`file?path=${encodeURIComponent(file)}`);
  selectedPath = saved.path;
  revision = saved.revision;
  savedSource = saved.content;
  $('admin-path').value = selectedPath;
  const editor = $('admin-content');
  editor.value = savedSource;
  originalContent = editor.value;
  setMessage($('admin-editor-state'), 'Loaded', selectedPath);
  for (const button of $('admin-files').querySelectorAll('button')) {
    button.setAttribute('aria-current', String(button.dataset.path === selectedPath));
  }
  showStatus('Loaded', false, selectedPath);
}

function editTemplate(file, content) {
  selectedPath = file;
  revision = null;
  originalContent = '';
  savedSource = '';
  $('admin-path').value = file;
  $('admin-content').value = content;
  setMessage($('admin-editor-state'), 'Template ready. Review the content before saving.');
  showStatus('New file template prepared.');
  $('admin-content').focus();
}

function newTemplate() {
  if (!canChangeFile()) return;
  const file = $('admin-path').value.trim();
  const today = new Date().toISOString().slice(0, 10);
  let content;
  if (/^src\/content\/logs\//.test(file)) {
    const project = file.split('/')[3];
    content = `---\ntitle: TODO — Research update\nproject: ${project || 'project-slug'}\ndate: ${today}\ntags: []\ndemo: false\n---\n\n## Progress\n\nWrite today's observations and next steps.\n`;
  } else if (/^src\/content\/(research|notes|projects)\//.test(file)) {
    const kind = file.split('/')[2];
    const fields = kind === 'research' ? 'status: Planning\n' : kind === 'notes'
      ? 'course: TODO\nsemester: TODO\ncategory: Others\nprogress: 0\n' : 'techStack: []\n';
    content = `---\ntitle: TODO\ndescription: Describe this ${kind === 'notes' ? 'course' : 'project'}.\ndate: ${today}\nupdated: ${today}\ntags: []\nfeatured: false\ndemo: false\n${fields}---\n\n## Overview\n\nAdd your content here.\n`;
  } else if (/\.ya?ml$/.test(file)) content = '# Edit structured YAML here.\ntitle: TODO\n';
  else { showStatus('Enter an allowed YAML or Markdown file path.', true); return; }
  editTemplate(file, content);
}

async function saveFile() {
  const file = $('admin-path').value.trim();
  if (file !== selectedPath) throw new Error('The path has changed. Create a template or reload the file before saving.');
  const button = $('admin-save');
  const editorText = $('admin-content').value;
  const content = editorText === originalContent ? savedSource : editorText;
  button.disabled = true;
  try {
    const result = await api('save', { path: file, content, revision });
    if (selectedPath === file) {
      revision = result.revision;
      savedSource = content;
      originalContent = editorText;
      setMessage($('admin-editor-state'), 'Saved', file);
    }
    showStatus('Saved', false, file);
    await refreshFiles();
  } finally { button.disabled = false; }
}

function prepareAcademicEntry(event) {
  event.preventDefault();
  if (!canChangeFile()) return;
  const entry = createAcademicEntryTemplate(Object.fromEntries(new FormData(event.currentTarget)));
  editTemplate(entry.path, entry.content);
}

async function initializeAdmin() {
  const session = await api('session');
  csrfToken = session.csrfToken;
  await refreshFiles();
  showStatus('Local editor connected.');
  $('admin-refresh').addEventListener('click', () => refreshFiles().catch(showError));
  $('admin-save').addEventListener('click', () => saveFile().catch(showError));
  $('admin-create').addEventListener('click', newTemplate);
  $('admin-reload').addEventListener('click', () => {
    if (canChangeFile()) loadFile($('admin-path').value.trim()).catch(showError);
  });
  $('admin-content').addEventListener('input', () => {
    setMessage($('admin-editor-state'), $('admin-content').value === originalContent ? 'No unsaved changes.' : 'Unsaved changes.');
  });
  window.addEventListener('beforeunload', event => {
    if ($('admin-content').value !== originalContent) event.preventDefault();
  });
  $('admin-entry-form').addEventListener('submit', event => {
    try { prepareAcademicEntry(event); } catch (error) { showError(error); }
  });
  setupAdminFolder({ api, maxRequestBytes: session.importRequestBytes, onImported: refreshFiles });
}

if (root?.dataset.local === 'true') initializeAdmin().catch(showError);
