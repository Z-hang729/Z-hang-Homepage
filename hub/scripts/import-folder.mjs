#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline/promises';
import { importFolder, previewFolderImport, KINDS, CATEGORIES, STATUSES } from './lib/importer.mjs';

const usage = `Import an academic folder without modifying its source:\n\n  npm run import:research -- "D:/Research/TiO" --title "TiO observations" --dry-run\n  npm run import:notes -- "D:/Notes/SpacePhysics" --semester "2026 Fall"\n  npm run import:project -- "D:/Code/MyProject" --yes\n\nOptions: --title --description --tags "tag one,tag two" --slug\n         --semester --category --status --date --yes --dry-run\n\n--dry-run shows the proposed import and writes nothing. Existing targets still\nreport a conflict. Remove --dry-run when ready to import.\n\nResearch statuses: ${STATUSES.join(', ')}\nNotes categories: ${CATEGORIES.join(', ')}\n\nOriginal filenames and hierarchy are preserved. Raw scientific data, secrets,\nsymlinks, active web files, videos, archives, and files above the GitHub repository capacity are omitted\nand listed in metadata.yaml. Existing website entries are never overwritten.\n`;

export async function runImportCli(args = process.argv.slice(2)) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(`${usage}\nPublic dated Markdown under a research folder's logs/ becomes timeline entries. Review their URLs in --dry-run before importing.`);
    return;
  }
  const [kind, source, ...flags] = args;
  if (!KINDS.includes(kind) || !source || source.startsWith('--')) throw new Error(usage);
  const options = {};
  const allowed = new Set(['title', 'description', 'tags', 'slug', 'semester', 'category', 'status', 'date', 'yes', 'dry-run']);
  for (let i = 0; i < flags.length; i++) {
    const flag = flags[i];
    if (!flag.startsWith('--') || !allowed.has(flag.slice(2))) throw new Error(`Unknown argument ${flag}. Use --help.`);
    const key = flag.slice(2);
    if (key === 'yes' || key === 'dry-run') { options[key] = true; continue; }
    if (!flags[i + 1] || flags[i + 1].startsWith('--')) throw new Error(`Missing value for ${flag}.`);
    options[key] = flags[++i];
  }
  const { yes, 'dry-run': dryRun, ...metadata } = options;
  if (!yes && !dryRun && process.stdin.isTTY && process.stdout.isTTY) {
    const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      for (const [key, label, fallback] of [
        ['title', 'Title', path.basename(path.resolve(source))],
        ['description', 'Description', 'derived from the overview'],
        ['tags', 'Tags (comma separated)', ''],
        ...(kind === 'research' ? [['status', 'Status', 'Planning']] : []),
        ...(kind === 'notes' ? [['semester', 'Semester', 'TODO'], ['category', 'Category', 'Others']] : []),
      ]) {
        if (metadata[key]) continue;
        const value = (await prompt.question(`${label} [source metadata${fallback ? ` or ${fallback}` : ''}]: `)).trim();
        if (value) metadata[key] = value;
      }
    } finally { prompt.close(); }
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const request = { source, root, kind, metadata };
  if (dryRun) {
    const plan = await previewFolderImport(request);
    console.log(`Preview for ${plan.kind}/${plan.slug}`);
    console.log(`Content: ${plan.contentPath}\nOriginals: ${plan.assetPath}`);
    console.log(`Metadata:\n${JSON.stringify(plan.metadata, null, 2)}`);
    if (plan.readme) console.log(`Overview source: ${plan.readme}`);
    if (plan.metadataSource) console.log(`Metadata source: ${plan.metadataSource}`);
    if (plan.cover) console.log(`Cover: ${plan.cover}`);
    if (plan.paper) console.log(`Paper: ${plan.paper}`);
    if (kind === 'research') {
      console.log(`\nResearch logs (${plan.logs.length}):`);
      for (const log of plan.logs) console.log(`  ${log.path} → ${log.url}`);
      if (plan.withheldLogs) console.log(`${plan.withheldLogs} non-public log file(s) will stay in the source folder.`);
    }
    console.log(`\nFiles to copy (${plan.files.length}):`);
    for (const file of plan.files) console.log(`  [${file.type}] ${file.path} (${file.bytes} bytes)`);
    console.log(`\nFiles to omit (${plan.omitted.length}):`);
    for (const file of plan.omitted) console.log(`  ${file.path}: ${file.reason}`);
    console.log('\nNo files written. Remove --dry-run to apply these options.');
    return;
  }
  const result = await importFolder(request);
  console.log(`Imported ${result.copied.length} files into ${kind}/${result.slug}.`);
  if (result.logs?.length) console.log(`Added ${result.logs.length} research log(s) to the project timeline.`);
  if (result.withheldLogs) console.log(`${result.withheldLogs} non-public log file(s) stayed in the source folder.`);
  if (result.omitted.length) console.log(`Omitted ${result.omitted.length} files; see ${path.join(result.contentPath, 'metadata.yaml')}.`);
  console.log('Source folder preserved. Run npm run build to validate the result before publishing.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runImportCli().catch((error) => { console.error(error.message); process.exitCode = 1; });
