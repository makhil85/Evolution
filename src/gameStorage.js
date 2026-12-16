// Decide once per page. Jump and retry may replace the URL mid-session.
// Never redirect writes to the normal save if browser storage is blocked.
export const checking = new URLSearchParams(globalThis.location?.search).get('unlock') === 'all';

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
