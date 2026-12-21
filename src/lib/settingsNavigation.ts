import type { Router } from 'expo-router';

/** Return to the previous tab if Settings was pushed normally. A direct link,
 * browser reload or fresh native launch may have no in-app back history. */
export function leaveSettings(router: Pick<Router, 'canGoBack' | 'back' | 'replace'>) {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace('/(tabs)');
  }
}
