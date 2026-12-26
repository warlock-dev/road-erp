/**
 * Client-generated idempotent IDs so offline retries & repeat Excel imports never duplicate.
 */

export function newClientId(prefix?: string): string {
  const ts = Date.now().toString(36);
  let rand = '';
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    rand = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  } else {
    rand = Math.random().toString(36).slice(2, 14).padEnd(12, '0');
  }
  return prefix ? `${prefix}_${ts}_${rand}` : `${ts}_${rand}`;
}

/**
 * Deterministic 64-bit-ish FNV-1a dual hash (safe in browser + Node without WebCrypto async).
 */
export function deterministicHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

/**
 * Item 9: Import doc IDs intentionally EXCLUDE `workbookName` so renaming a file
 * never duplicates already-imported rows. `workbookName` parameter is kept only
 * for backwards signature compatibility.
 */
export function makeImportDocId(
  kind: string,
  _workbookName: string,
  sheetName: string,
  rowNumber: number,
  fingerprint = ''
): string {
  const norm = `${kind}|${sheetName.trim().toLowerCase()}|${rowNumber}|${fingerprint.trim().toLowerCase()}`;
  return `imp_${deterministicHash(norm)}`;
}

/**
 * Legacy filename-inclusive ID matcher so rows imported before the Item 9 fix
 * are still recognized as duplicates when re-importing.
 */
export function makeLegacyImportDocId(
  kind: string,
  workbookName: string,
  sheetName: string,
  rowNumber: number,
  fingerprint = ''
): string {
  const norm = `${kind}|${workbookName.trim().toLowerCase()}|${sheetName.trim().toLowerCase()}|${rowNumber}|${fingerprint.trim().toLowerCase()}`;
  return `imp_${deterministicHash(norm)}`;
}

export function makeSlugId(prefix: string, name: string): string {
  const clean = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return `${prefix}_${clean || 'item'}_${deterministicHash(name.toLowerCase()).slice(0, 6)}`;
}
