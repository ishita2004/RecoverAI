import { useCallback, useEffect, useState } from 'react';

/** The page is kept in the address after '#', for example #/cases/C-1042. */
export function useRoute(): string[] {
  const read = () => window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => { setRoute(read()); window.scrollTo?.(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
export const go = (path: string) => { window.location.hash = `/${path}`; };

/** Loads data from the API. `load` must be stable, so wrap it in useCallback when it uses props. */
/** With `pollWhile`, it loads again every 2 seconds for as long as that returns true, for example while an agent is working. */
export function useLoad<T>(load: () => Promise<T>, pollWhile?: (data: T) => boolean) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    load().then((d) => { if (live) { setData(d); setError(null); } }, (e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [load, turn]);
  const polling = data !== null && !!pollWhile?.(data);
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => { if (!document.hidden) setTurn((n) => n + 1); }, 2000);
    return () => clearInterval(t);
  }, [polling]);
  return { data, error, reload: useCallback(() => setTurn((t) => t + 1), []) };
}
