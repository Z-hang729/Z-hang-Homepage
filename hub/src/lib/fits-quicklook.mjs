const digest = /^[a-f0-9]{64}$/i;
export const FITS_QUICKLOOK_MAX_BYTES = 2 * 1024 * 1024;
export const FITS_QUICKLOOK_MAX_SIDE = 1024;

/** @typedef {{sha256:string,sourceSha256:string,width:number,height:number,bytes:number}} FitsQuicklook */

/**
 * A quicklook belongs to a verified version of a single File Library record.
 * @param {unknown} value
 * @returns {FitsQuicklook}
 */
export function validateFitsQuicklook(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid FITS quicklook record.');
  const {sha256, sourceSha256, width, height, bytes} = /** @type {FitsQuicklook} */ (value);
  if (typeof sha256 !== 'string' || !digest.test(sha256) || typeof sourceSha256 !== 'string' || !digest.test(sourceSha256)) {
    throw new Error('FITS quicklooks require SHA-256 for the PNG and source.');
  }
  if (![width, height].every(side => Number.isInteger(side) && side >= 1 && side <= FITS_QUICKLOOK_MAX_SIDE)
    || !Number.isInteger(bytes) || bytes < 33 || bytes > FITS_QUICKLOOK_MAX_BYTES) {
    throw new Error('FITS quicklook dimensions or size are out of range.');
  }
  return {sha256: sha256.toLowerCase(), sourceSha256: sourceSha256.toLowerCase(), width, height, bytes};
}

export function fitsQuicklookPath(id, sha256) {
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(id)
    || typeof sha256 !== 'string' || !digest.test(sha256)) throw new Error('Invalid FITS quicklook path.');
  return `/uploads/fits-quicklooks/${id}/${sha256.toLowerCase()}.png`;
}

/** Resolve a quicklook only if it matches the current original. */
export function fitsQuicklookFor(file) {
  if (!file?.fitsQuicklook || file.previewType !== 'fits' || !file.sha256) return undefined;
  const quicklook = validateFitsQuicklook(file.fitsQuicklook);
  if (quicklook.sourceSha256 !== file.sha256.toLowerCase()) return undefined;
  return {...quicklook, url: fitsQuicklookPath(file.id, quicklook.sha256)};
}
