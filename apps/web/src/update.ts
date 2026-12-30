const KEY = 'recoverai_reloaded', SCRIPT = /src="(\/assets\/[^"]+\.js)"/;

/** After an update a tab that stays open still runs the old website, with old buttons. This loads the new one.
 *  It is only called after signing in and when another page opens, so nothing typed is lost. */
export async function loadNewVersion(reload = () => window.location.reload()) {
  const mine = document.querySelector('script[src^="/assets/"]')?.getAttribute('src');
  if (!mine) return; // while developing there is no built file
  try {
    const res = await fetch('/', { cache: 'no-store' }), now = res.ok ? SCRIPT.exec(await res.text())?.[1] : null;
    if (!now || now === mine || sessionStorage.getItem(KEY) === now) return; // tried once for each version, so it can never go round in circles
    sessionStorage.setItem(KEY, now);
    reload();
  } catch { /* The website does not answer right now. The page that is open goes on. */ }
}
