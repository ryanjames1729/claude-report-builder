import { useLayoutEffect, useRef, useState } from 'react';

/**
 * The width of an element, kept current as the layout changes. Charts draw at their real
 * size so text stays at its set size. Until measured (and wherever measuring is not
 * possible) the fallback is used, which is the width of the printed page.
 */
export function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry.contentRect.width);
      if (next > 0) setWidth(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return { ref, width };
}
