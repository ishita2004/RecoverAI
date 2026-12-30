import { useLayoutEffect, useRef } from 'react';
import { inr } from '../format';
import { calm } from '../move';

const MS = 1100;

/** An amount that counts up when it appears or changes. It always ends on the amount from the API: the numbers on the way are only decoration. */
export function CountUp({ minor }: { minor: number | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  const at = useRef(0);
  useLayoutEffect(() => {
    const el = ref.current, from = at.current;
    if (minor === null || !el || from === minor || document.hidden || calm()) { at.current = minor ?? 0; return; }
    const start = performance.now();
    let frame = 0;
    const end = () => { cancelAnimationFrame(frame); clearTimeout(late); at.current = minor; el.textContent = inr(minor); };
    const late = setTimeout(end, MS + 300); // A tab in the background draws nothing, but must not keep a wrong amount.
    const step = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / MS));
      if (t === 1) return end();
      at.current = Math.round((from + (minor - from) * (1 - (1 - t) ** 4)) / 100) * 100;
      el.textContent = inr(at.current);
      frame = requestAnimationFrame(step);
    };
    step(start);
    return () => { cancelAnimationFrame(frame); clearTimeout(late); };
  }, [minor]);
  return <span ref={ref} className="count">{inr(minor)}</span>;
}
