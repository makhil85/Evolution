// Decide once per page. Jump and retry may replace the URL mid-session.
// Never redirect writes to the normal save if browser storage is blocked.
export const checking = new URLSearchParams(globalThis.location?.search).get('unlock') === 'all';

export const DONE_PREFIX = 'rocket_village_done_';
export const LEGACY_ROCKET_KEY = 'level3_rocket_village_v1';

// A player can continue straight to the next chapter without visiting the
// launcher. Record the unlock before a replay can replace the chapter save.
export function rememberCompletion(store, chapter, level) {
  try {
    const key = DONE_PREFIX + 'ch' + chapter + '_L' + level;
    if (store.getItem(key) !== '1') store.setItem(key, '1');
  } catch { /* The launcher can recover this from the chapter save. */ }
}

export function gameStorage() {
  // Access to the storage property itself can throw before getItem runs.
  try { return resolveStorage(); } catch { return null; }
}

function resolveStorage() {
  if (!checking) return globalThis.localStorage;
  const review = globalThis.sessionStorage;
  if (!review.getItem('evolution_review_initialized')) {
    // Copy only identity and appearance. A review starts with fresh progress.
    // Keep the marker after Reset so a deliberately cleared profile stays clear.
    for (const key of ['rocket_village_profile', 'rocket_village_girl_v1', 'rocket_village_sprite']) {
      const value = globalThis.localStorage?.getItem(key);
      if (value != null) review.setItem(key, value);
    }
    review.setItem('evolution_review_initialized', '1');
  }
  return review;
}
