import { STORAGE_LIMITS } from './files.mjs';

export const MAX_FILE_BYTES = STORAGE_LIMITS.repositoryBytes;

const rawExtensions = new Set(['.fits', '.fit', '.fts', '.sav', '.zip', '.tar', '.gz', '.7z', '.rar', '.mp4', '.mov', '.avi', '.mkv', '.webm', '.h5', '.hdf5', '.hdf', '.nc', '.npy', '.npz', '.dat', '.bin', '.sqlite', '.db']);

export function safeRelativePath(value) {
  if (typeof value !== 'string' || !value || value.length > 512 || /[\u0000-\u001f]/.test(value) || value.includes('\\') || value.includes(':') || value.startsWith('/')) throw new Error('Unsafe relative path.');
  const segments = value.split('/');
  if (segments.some((part) => !part || part === '.' || part === '..' || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) throw new Error('Unsafe relative path.');
  return segments.join('/');
}

export function omissionReason(relativePath, bytes, isSymlink = false) {
  if (isSymlink) return 'Symbolic links are never copied';
  const segments = relativePath.split('/');
  if (segments.some((part) => part.startsWith('.') || /^(node_modules|dist|venv|__pycache__|private|secrets?)$/i.test(part))) return 'Hidden, generated, or private path';
  if (/(^|\/)(credentials?|tokens?|id_rsa|id_ed25519|authorized_keys|known_hosts|.*\.pem|.*\.key|.*\.p12|.*\.pfx|.*\.keystore|.*\.env)(\.|$)/i.test(relativePath)) return 'Potential credential or secret file';
  const basename = segments.at(-1);
  const dot = basename.lastIndexOf('.');
  if (dot > 0 && rawExtensions.has(basename.slice(dot).toLowerCase())) return 'Raw scientific data, archive, database, or video: publish an external data link instead';
  if (bytes > MAX_FILE_BYTES) return 'File exceeds GitHub repository capacity; use direct file storage';
  if (/\.(exe|dll|bat|cmd|ps1|com|msi|scr|html?|svg)$/i.test(relativePath)) return 'Executable or active web content is excluded';
  return null;
}
