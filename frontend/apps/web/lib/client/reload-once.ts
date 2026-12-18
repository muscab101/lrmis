const KEY = "dhulka:auto-reload";
const GAP_MS = 30_000;

/** The open page is from before an update: a piece of it is no longer on the server, so only a fresh page helps. */
export const isOldPageError = (e: Error) =>
  e.name === "ChunkLoadError" || /loading (css )?chunk|dynamically imported module|reading 'call'/i.test(e.message);

/** A download was cut off, mostly because the browser is already leaving for another page. */
export const isCutOffError = (e: Error) => /load failed|failed to fetch|network|connection closed|abort/i.test(`${e.name} ${e.message}`);

/** Loads the page again by itself, at most once every 30 seconds so a real fault can't loop. False when it didn't. */
export function reloadOnce() {
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < GAP_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}
