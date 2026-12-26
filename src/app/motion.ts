import { useSyncExternalStore } from 'react';

export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * False on the server and until the page responds to clicks. Submit buttons
 * wait for it: a form sent earlier would reload the page and lose its text.
 */
export function useReady(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
}
