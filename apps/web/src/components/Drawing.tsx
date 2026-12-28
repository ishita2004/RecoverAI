import { loupe, vault } from '@lucasmarkes/hairline';
import { useEffect, useRef } from 'react';

const FIGURES = { loupe, vault };

/** A line drawing that follows the pointer. It is only decoration, so a browser that cannot draw it shows the page without it.
 *  It uses the plain functions, because the React version of the package brings all of its drawings along. */
export function Drawing({ of, label, className }: { of: keyof typeof FIGURES; label: string; className: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const figure = FIGURES[of](box.current!, { label });
    return () => figure.destroy();
  }, [of, label]);
  return <div ref={box} className={className} />;
}
