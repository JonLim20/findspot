import type { Database } from 'sql.js';
import wasm from 'sql.js/dist/sql-wasm-browser.wasm?url';

/** Opens a database that is already in memory. A GeoPackage is one. The reader is large, so it is fetched when first needed. */
export async function openDatabase(bytes: Uint8Array): Promise<Database> {
  const { default: start } = await import('sql.js');
  const { Database } = await start({ locateFile: () => wasm });
  return new Database(bytes);
}
