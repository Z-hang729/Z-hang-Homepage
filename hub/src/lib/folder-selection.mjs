export function selectionsFromInput(input) {
  return Array.from(input.files || [], file => ({ file, path: file.webkitRelativePath || file.name }));
}

// Keep the selected container separate from the paths inside it.
export function normalizeSelectedPaths(selections) {
  const roots = new Set(selections.filter(item => item.path.includes('/')).map(item => item.path.split('/')[0]));
  const root = roots.size === 1 && selections.every(item => item.path.includes('/')) ? [...roots][0] : null;
  return { root, selections: selections.map(item => ({ ...item, originalPath: item.path, path: root ? item.path.slice(root.length + 1) : item.path })) };
}

export function collectDroppedSelections(dataTransfer) {
  // A drag event only exposes its data while the handler is running.
  const items = Array.from(dataTransfer?.items || []).filter(item => item.kind === 'file').map(item => {
    const entry = item.webkitGetAsEntry?.();
    return entry ? { entry } : item.getAsFileSystemHandle ? { handle: item.getAsFileSystemHandle() } : { file: item.getAsFile() };
  });
  return selectionsFromDrop(items, Array.from(dataTransfer?.files || []));
}

export async function selectionsFromDrop(items, fallbackFiles = []) {
  const selected = [], pending = [];
  for (const item of items) {
    if (item.entry) pending.push({ entry: item.entry, prefix: '' });
    else if (item.handle) pending.push({ handle: await item.handle, prefix: '' });
    else if (item.file) selected.push({ file: item.file, path: item.file.name });
  }
  // Directory readers return repeated batches. Traverse iteratively so a deep
  // folder tree can be read without a recursive call stack.
  while (pending.length) {
    const current = pending.pop(), source = current.entry || current.handle;
    if (!source) continue;
    const path = current.prefix ? `${current.prefix}/${source.name}` : source.name;
    if (source.isFile) selected.push({ file: await new Promise((resolve, reject) => source.file(resolve, reject)), path });
    else if (source.kind === 'file') selected.push({ file: await source.getFile(), path });
    else if (source.isDirectory) {
      const reader = source.createReader();
      while (true) {
        const children = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
        if (!children.length) break;
        for (const entry of children) pending.push({ entry, prefix: path });
      }
    } else if (source.kind === 'directory') for await (const handle of source.values()) pending.push({ handle, prefix: path });
  }
  return selected.length ? selected : selectionsFromInput({ files: fallbackFiles });
}
