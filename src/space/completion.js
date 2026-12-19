import { gameStorage, rememberCompletion } from '../gameStorage.js';
import { STORE_KEYS } from './contracts.js';
import { CHAPTER } from './chapter.js';
import { LEVEL } from './level.js';

// Preserve the mission checkpoint and record the win at the page's difficulty.
export function markSaveComplete(game) {
  try {
    const key = STORE_KEYS[LEVEL];
    const save = JSON.parse(gameStorage().getItem(key) || '{}') || {};
    save.complete = true;
    save.stats = {
      ...(save.stats || {}),
      ...(game.stats || {}),
      timeMinutes: Math.round((game.ship?.t || 0) / 60),
      fuelSaved: Math.round((game.stats?.fuelSaved || 0) * 10) / 10,
      samples: (game.samples || []).length,
    };
    gameStorage().setItem(key, JSON.stringify(save));
    rememberCompletion(gameStorage(), CHAPTER, LEVEL);
  } catch { /* private mode */ }
}
