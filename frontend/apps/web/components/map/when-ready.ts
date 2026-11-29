import type { Map as MlMap } from "maplibre-gl";

/**
 * Run `fn` once the map is ready for layers and drawing. Now if it already is; otherwise on its first "load" — or
 * its next "idle", which always comes once loading settles. (Waiting on "load" alone could wait forever: the map
 * can report "not loaded" while tiles are still arriving after "load" has already fired, and then nothing ran until
 * a page refresh.) Returns a function that cancels the wait.
 */
export function whenMapReady(map: MlMap, fn: () => void): () => void {
  if (map.isStyleLoaded()) {
    fn();
    return () => {};
  }
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    cancel();
    fn();
  };
  const cancel = () => {
    map.off("load", run);
    map.off("idle", run);
  };
  map.on("load", run);
  map.on("idle", run);
  return () => {
    done = true;
    cancel();
  };
}
