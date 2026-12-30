import { useEffect, useRef } from 'react';
import '../rover.css';

export type Mood = 'happy' | 'thinking' | 'sorry';

/** The eyes follow the mouse a little. Nothing moves for a person who asked for less motion. */
function useLook() {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion:reduce)').matches) return;
    let frame = 0;
    const look = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = ref.current?.getBoundingClientRect();
        if (!r) return;
        const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2, far = Math.max(120, Math.hypot(x, y));
        ref.current!.style.setProperty('--look-x', `${((x / far) * 5).toFixed(1)}px`);
        ref.current!.style.setProperty('--look-y', `${((y / far) * 3.5).toFixed(1)}px`);
      });
    };
    window.addEventListener('pointermove', look, { passive: true });
    return () => { cancelAnimationFrame(frame); window.removeEventListener('pointermove', look); };
  }, []);
  return ref;
}

/** Rover, the mascot: a small robot that brings the money back, so it carries a coin. Only decoration, so screen readers skip it. */
export function Rover({ mood = 'happy', size = 56 }: { mood?: Mood; size?: number }) {
  return <svg ref={useLook()} className={`rover ${mood}`} viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
    <g className="rover-sparks"><path d="M12 14l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" /><path d="M88 8l1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6 4-1.6z" /><path d="M94 60l1.3 3.3 3.3 1.3-3.3 1.3-1.3 3.3-1.3-3.3-3.3-1.3 3.3-1.3z" /></g>
    <g className="rover-all">
      <path className="rover-arm left" d="M30 80q-9 2-10 13" />
      <rect className="rover-shell" x="31" y="71" width="38" height="34" rx="13" />
      <g className="rover-coin"><circle cx="50" cy="86" r="8" /><path d="M46.5 82.5h7M46.5 85.5h7M48 82.5c5 0 5 5.5 0 5.5l4.5 4" /></g>
      <g className="rover-head">
        <path className="rover-stalk" d="M50 24V12" /><circle className="rover-wave" cx="50" cy="10" r="5.5" /><circle className="rover-light" cx="50" cy="10" r="5.5" />
        <rect className="rover-ear" x="8" y="40" width="12" height="19" rx="6" /><rect className="rover-ear" x="80" y="40" width="12" height="19" rx="6" />
        <rect className="rover-shell" x="14" y="22" width="72" height="53" rx="24" />
        <rect className="rover-screen" x="22" y="31" width="56" height="35" rx="16.5" />
        <g className="rover-face">
          <g className="rover-eyes"><rect x="34" y="40" width="8" height="12" rx="4" /><rect x="58" y="40" width="8" height="12" rx="4" /></g>
          <path className="rover-joy" d="M32 49q6-9 12 0M56 49q6-9 12 0" />
          <path className="rover-mouth" d={mood === 'sorry' ? 'M44 59.5q6-5 12 0' : mood === 'thinking' ? 'M46 57.5h8' : 'M43 55.5q7 6.5 14 0'} />
        </g>
      </g>
      <path className="rover-arm right" d="M70 80q9 2 10 13" />
    </g>
  </svg>;
}
