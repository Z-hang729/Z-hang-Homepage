import {createHash, randomUUID} from 'node:crypto';
import {link, mkdir, open, rename, unlink, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {fitsQuicklookPath, validateFitsQuicklook, FITS_QUICKLOOK_MAX_BYTES} from '../src/lib/fits-quicklook.mjs';
import {normalizeFileMetadata, stableFilePath} from '../src/lib/files.mjs';
import {rejectSymlinkOutput} from './lib/path-safety.mjs';

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function readBounded(file, limit) {
  const handle = await open(file, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit) throw new Error('Input is not a regular file or exceeds the quicklook size limit.');
    const buffer = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const {bytesRead} = await handle.read(buffer, length, buffer.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length !== info.size) throw new Error('Input changed while reading. Retry with a stable file.');
    return buffer.subarray(0, length);
  } finally {
    await handle.close();
  }
}

export function verifyQuicklookPNG(bytes, preview) {
  if (bytes.length !== preview.bytes || sha256(bytes) !== preview.sha256
    || !bytes.subarray(0, 8).equals(pngSignature) || bytes.readUInt32BE(8) !== 13
    || bytes.toString('ascii', 12, 16) !== 'IHDR'
    || bytes.readUInt32BE(16) !== preview.width || bytes.readUInt32BE(20) !== preview.height) {
    throw new Error('PNG bytes, dimensions or SHA-256 do not match the quicklook metadata.');
  }
}

async function removeTemporary(file) {
  await unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
}

/**
 * Attach a reviewed PNG to an existing FITS record. The original is identified
 * by its recorded digest and is never opened or changed by this command.
 */
export async function attachFitsQuicklook({root, id, png, metadata, dryRun = false}) {
  stableFilePath(id);
  root = path.resolve(root);
  const recordPath = path.join(root, 'src', 'data', 'files', id + '.json');
  await rejectSymlinkOutput(root, recordPath);
  const previous = await readBounded(recordPath, 1024 * 1024);
  const raw = JSON.parse(previous.toString('utf8'));
  const original = normalizeFileMetadata(raw);
  if (original.id !== id || original.previewType !== 'fits' || !original.sha256) {
    throw new Error('Select an existing FITS file record with a recorded SHA-256.');
  }

  const sidecar = JSON.parse((await readBounded(metadata, 64 * 1024)).toString('utf8'));
  if (sidecar.schemaVersion !== 1) throw new Error('Use metadata from fits:quicklook schema version 1.');
  const preview = validateFitsQuicklook({...sidecar.preview, sourceSha256: sidecar.source?.sha256});
  if (preview.sourceSha256 !== original.sha256.toLowerCase() || sidecar.source.bytes !== original.size) {
    throw new Error('The quicklook source does not match the recorded FITS original and byte size.');
  }
  const image = await readBounded(png, FITS_QUICKLOOK_MAX_BYTES);
  verifyQuicklookPNG(image, preview);
  const url = fitsQuicklookPath(id, preview.sha256);
  const imagePath = path.join(root, 'public', ...url.slice(1).split('/'));
  await rejectSymlinkOutput(root, imagePath);
  const result = {id, url, preview, dryRun};
  if (dryRun) return result;

  const lockPath = recordPath + '.quicklook-lock';
  const lock = await open(lockPath, 'wx');
  const nonce = randomUUID();
  const pendingImage = imagePath + '.' + nonce + '.tmp';
  const pendingRecord = recordPath + '.' + nonce + '.tmp';
  try {
    await mkdir(path.dirname(imagePath), {recursive: true});
    await rejectSymlinkOutput(root, imagePath);
    await writeFile(pendingImage, image, {flag: 'wx'});
    try {
      await link(pendingImage, imagePath);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      verifyQuicklookPNG(await readBounded(imagePath, FITS_QUICKLOOK_MAX_BYTES), preview);
    }
    const content = JSON.stringify({...raw, fitsQuicklook: preview}, null, 2) + '\n';
    await writeFile(pendingRecord, content, {flag: 'wx'});
    if (!(await readBounded(recordPath, 1024 * 1024)).equals(previous)) {
      throw new Error('The original record changed while attaching the quicklook. The record was preserved. Retry.');
    }
    await rename(pendingRecord, recordPath);
  } finally {
    await lock.close();
    await Promise.all([removeTemporary(pendingImage), removeTemporary(pendingRecord), removeTemporary(lockPath)]);
  }
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [id, png, metadata, ...flags] = process.argv.slice(2);
  if (!id || !png || !metadata || flags.some(flag => flag !== '--dry-run')) {
    console.error('Usage: npm run fits:attach -- FILE_ID QUICKLOOK.png QUICKLOOK.json [--dry-run]');
    process.exitCode = 1;
  } else {
    attachFitsQuicklook({root: path.resolve(import.meta.dirname, '..'), id, png, metadata, dryRun: flags.includes('--dry-run')})
      .then(result => console.log(`${result.dryRun ? 'Would attach' : 'Attached'} ${result.preview.width} × ${result.preview.height} PNG to ${result.id}: ${result.url}`))
      .catch(error => { console.error(error.message); process.exitCode = 1; });
  }
}
