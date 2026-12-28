import { useEffect, useLayoutEffect } from 'react';

/** useLayoutEffect in the browser. On a server, useEffect, where React 18 warns about the other. */
export const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
