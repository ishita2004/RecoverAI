/** The accident every claim starts with, seen from above. Decoration only. */
const Car = ({ x, y, turn, paint, className }: { x: number; y: number; turn: number; paint: string; className: string }) =>
  <g transform={`translate(${x} ${y}) rotate(${turn})`}><g className={className}>
    <rect x="-46" y="-23" width="92" height="46" rx="15" fill="#13211d" opacity=".16" transform="translate(5 8)" />
    <rect x="-46" y="-23" width="92" height="46" rx="15" fill={paint} />
    <path d="M14 -17c7 4 9 9 9 17s-2 13-9 17l-9-3c3-9 3-19 0-28zM-26 -14l-6-2c-4 9-4 23 0 32l6-2c-2-9-2-19 0-28z" fill="#13211d" opacity=".78" />
    <path d="M41 -17v7M41 10v7" stroke="#fff3c4" strokeWidth="5" strokeLinecap="round" />
  </g></g>;

export const Scene = () =>
  <svg className="scene" viewBox="0 0 700 696" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
    <path d="M508 -300h122v1300H508zM-400 278h908v122H-400zM630 278h500v122H630z" fill="#13211d" opacity=".11" />
    <path d="M569 -290v546M569 424v576M-392 339h878M654 339h480" stroke="#fff" strokeWidth="5" strokeDasharray="22 18" opacity=".8" />
    <path d="M516 408h106M638 286v106M500 286v106M516 270h106" stroke="#fff" strokeWidth="9" strokeDasharray="10 9" opacity=".7" />
    <path className="skid" d="M587 566V428M613 566V428" stroke="#13211d" strokeWidth="6" strokeLinecap="round" opacity=".28" />
    <Car x={534} y={366} turn={0} paint="#fbfcfa" className="car-ours" />
    <Car x={600} y={402} turn={-90} paint="#e4672a" className="car-theirs" />
    <g className="hit" stroke="#13211d" strokeWidth="5" strokeLinecap="round"><path d="M628 340l16-15M634 358l22-4M612 332l5-20" /></g>
    <g transform="translate(652 172)"><rect width="32" height="80" rx="16" fill="#13211d" /><circle cx="16" cy="18" r="8.5" fill="#ff7a59" /><circle cx="16" cy="40" r="8.5" fill="#ffffff33" /><circle cx="16" cy="62" r="8.5" fill="#ffffff33" /></g>
  </svg>;
