/** The page's own program file. Its name changes with every version of the site. */
const own = (): string | undefined => document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src.split('/').pop();

/**
 * Whether the site has been updated or moved since this page was opened. The files of the old version are gone then,
 * so whatever the page has not loaded yet will not load any more. False when that cannot be known, such as offline.
 */
export async function isOutOfDate(): Promise<boolean> {
  const name = own();
  if (!name || !navigator.onLine) return false;
  try {
    const r = await fetch(new URL('./', document.baseURI), { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    return r.status === 404 || (r.ok && !(await r.text()).includes(name));
  } catch {
    return false;
  }
}
