import { readFile } from 'node:fs/promises';
import { isResearchLogSource, parseResearchLog } from '../../src/lib/research-log-import.mjs';

export async function readResearchLog(file, options) {
  if (!isResearchLogSource(file.path)) return null;
  const bytes = file.content ?? await readFile(file.source);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (error) {
    throw new Error(`${file.path}: Use UTF-8 for research log source Markdown.`, { cause: error });
  }
  const result = parseResearchLog(file.path, text, options);
  return result?.kind === 'log' ? { ...result, bytes } : result;
}
