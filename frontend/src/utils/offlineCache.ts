import { AVATAR_ANIMATIONS_URL, AVATAR_GLB_URL } from '../components/GLBAvatar';
import { isLowDataMode } from './lowData';

/** Must match the runtime cache name for .glb files in vite.config.ts. */
const AVATAR_CACHE = 'avatar';

/**
 * On the first visit the avatar downloads before the service worker takes over, so it never
 * reaches the offline cache. Once the worker is ready, store it directly (not in low-data mode,
 * whose whole point is to skip this download).
 */
export function cacheAvatarForOffline(): void {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return;
  void navigator.serviceWorker.ready.then(async () => {
    if (isLowDataMode()) return;
    const cache = await caches.open(AVATAR_CACHE);
    for (const url of [AVATAR_GLB_URL, AVATAR_ANIMATIONS_URL]) {
      if (!(await cache.match(url))) await cache.add(url).catch(() => { /* offline or quota: try next visit */ });
    }
  });
}
