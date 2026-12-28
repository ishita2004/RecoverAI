import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import type { Evidence, Replay, ReplayKind, Shape } from '../api/types';
import { words } from '../format';
import { useLoad } from '../hooks';
import { at, HIT, plan, SIZE, type Ground, type Plan } from '../replayScenes';
import '../wow.css';
import { Icon } from './icons';
import { Status } from './ui';

const TITLES: Record<ReplayKind, string> = {
  rear_end: 'Hit from behind', side_road: 'Out of the side road', reversing: 'Driving backwards', roll_back: 'Rolled down the hill', scrape: 'Too close to a parked car', narrow: 'Two cars in a narrow lane',
  front: 'Into a parked car', lane_change: 'Changing lane', roundabout: 'On the roundabout', u_turn: 'A U-turn in front of the car', falling_load: 'The load came off',
};
const LAMPS = { red: '#ff5a4a', amber: '#ffc14a', green: '#5fd08a' };
const calm = () => !!window.matchMedia?.('(prefers-reduced-motion:reduce)').matches;

export function Vehicle({ shape, tone, pose: [x, y, angle], paint = tone === 'ours' ? '#a8e6d3' : '#ff9a5c' }: { shape: Shape; tone: 'ours' | 'theirs'; pose: [number, number, number]; paint?: string }) {
  const [l, w] = SIZE[shape], box = { x: -l / 2, y: -w / 2, height: w };
  const long = shape === 'truck' || shape === 'bus' || shape === 'minibus' || shape === 'van';
  return <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${angle.toFixed(1)})`} data-vehicle={tone}>
    <rect {...box} width={l} rx={long ? 8 : 15} fill="#0b1411" opacity=".35" transform="translate(4 7)" />
    {shape === 'forklift' ? <><path d={`M${l / 2 - 24} -13h34M${l / 2 - 24} 13h34`} stroke="#dfe5e0" strokeWidth="5" strokeLinecap="round" /><rect {...box} width={l - 22} rx="8" fill={paint} /><rect x={-l / 2 + 12} y={-w / 2 + 8} width="24" height={w - 16} rx="4" fill="#13211d" opacity=".7" /></>
      : shape === 'truck' ? <><rect {...box} width={l - 46} rx="5" fill={paint} /><path d={`M${-l / 2 + 12} ${-w / 2 + 10}h${l - 72}M${-l / 2 + 12} 0h${l - 72}M${-l / 2 + 12} ${w / 2 - 10}h${l - 72}`} stroke="#13211d" opacity=".25" strokeWidth="3" /><rect x={l / 2 - 42} y={-w / 2 + 2} width="42" height={w - 4} rx="9" fill={paint} /><rect x={l / 2 - 20} y={-w / 2 + 8} width="10" height={w - 16} rx="4" fill="#13211d" opacity=".78" /></>
        : long ? <><rect {...box} width={l} rx="9" fill={paint} /><rect x={l / 2 - 20} y={-w / 2 + 6} width="11" height={w - 12} rx="4" fill="#13211d" opacity=".78" /><path d={`M${-l / 2 + 12} ${-w / 2 + 5}h${l - 46}M${-l / 2 + 12} ${w / 2 - 5}h${l - 46}`} stroke="#13211d" opacity=".55" strokeWidth="5" strokeDasharray="16 6" /></>
          : <><rect {...box} width={l} rx="15" fill={paint} /><path d="M14 -17c7 4 9 9 9 17s-2 13-9 17l-9-3c3-9 3-19 0-28zM-26 -14l-6-2c-4 9-4 23 0 32l6-2c-2-9-2-19 0-28z" fill="#13211d" opacity=".78" />{shape === 'cab' && <rect x="-14" y="-7" width="13" height="14" rx="3" fill="#ffe58a" />}</>}
    {shape !== 'forklift' && <path d={`M${l / 2 - 4} ${-w / 2 + 7}v7M${l / 2 - 4} ${w / 2 - 14}v7`} stroke="#fff3c4" strokeWidth="5" strokeLinecap="round" />}
  </g>;
}

const ROAD = '#34433e', DASH = { stroke: '#f3f5f2', strokeWidth: 4, strokeDasharray: '26 20', opacity: 0.75 };
function Ground({ ground, middle }: { ground: Ground; middle: number }) {
  if (ground === 'yard') return <><rect width="800" height="420" fill="#3b4a45" /><path d="M364 122v176M506 122v176M222 122v176M648 122v176" stroke="#f3f5f2" strokeWidth="4" opacity=".45" /></>;
  if (ground === 'round') return <><path d={`M0 140h800v140H0zM${middle - 70} 0h140v420h-140z`} fill={ROAD} /><circle cx={middle} cy="210" r="140" fill={ROAD} /><circle cx={middle} cy="210" r="46" fill="#cfe0d4" /><circle cx={middle} cy="210" r="46" fill="none" stroke="#f3f5f2" strokeWidth="4" />
    <path d={`M0 210h${middle - 145}M${middle + 145} 210h400M${middle} 0v66M${middle} 354v66`} {...DASH} /></>;
  const road = ground === 'narrow' ? [146, 118] : [140, 140];
  return <>
    {(ground === 'side_top' || ground === 'side_bottom') && <><path d={`M${middle - 80} ${ground === 'side_top' ? 0 : 280}h160v140h-160z`} fill={ROAD} /><path d={ground === 'side_top' ? `M${middle} 0v128` : `M${middle} 292v128`} {...DASH} />
      <path d={ground === 'side_top' ? `M${middle + 6} 134h68` : `M${middle - 74} 286h68`} stroke="#f3f5f2" strokeWidth="7" /></>}
    <rect y={road[0]} width="800" height={road[1]} fill={ROAD} />
    {ground !== 'narrow' && <path d="M0 210h800" {...DASH} />}
    {ground === 'lanes' && <path d="M0 135h800" stroke="#7d8c86" strokeWidth="5" />}
    {ground === 'hill' && <g fill="none" stroke="#f3f5f2" strokeWidth="5" opacity=".5" strokeLinecap="round"><path d="M90 62h220M292 48l20 14-20 14" /></g>}
  </>;
}

/** The scene at one moment. It is a drawing of the words in the papers, so nothing here is measured. */
export function Stage({ replay, version, t }: { replay: Replay; version: number; t: number }) {
  const { scene } = replay.versions[version];
  const shapes = useMemo(() => ({ ours: replay.vehicles.ours.shape, theirs: replay.vehicles.theirs.shape }), [replay]);
  const p: Plan = useMemo(() => plan(replay.kind, scene, shapes), [replay.kind, scene, shapes]);
  const ours = at(p.ours, t), theirs = at(p.theirs, t), since = t - HIT, burst = since >= 0 && since < 16;
  // Each label stands on the side away from the other vehicle, so it never covers one.
  const apart = ours[1] - theirs[1], oursUp = Math.abs(apart) < 12 || apart < 0;
  const tag = ([x, y, angle]: [number, number, number], shape: Shape, text: string, up: boolean) => {
    const turn = (angle * Math.PI) / 180, [l, w] = SIZE[shape], reach = (Math.abs(Math.sin(turn)) * l + Math.abs(Math.cos(turn)) * w) / 2 + 22;
    return <g transform={`translate(${Math.max(64, Math.min(736, x)).toFixed(1)} ${Math.max(18, Math.min(402, y + (up ? -reach : reach))).toFixed(1)})`}><rect x="-60" y="-14" width="120" height="28" rx="14" fill="#fff" /><text textAnchor="middle" y="5" fontSize="14" fontWeight="600" fill="#13211d">{text}</text></g>;
  };
  return <svg className="stage" viewBox="0 0 800 420" role="img" aria-label={`Drawing of the accident: ${TITLES[replay.kind]}`}>
    <rect width="800" height="420" fill="#cfe0d4" /><Ground ground={p.ground} middle={p.middle} />
    {replay.kind === 'rear_end' && scene.lamp && <path d="M640 144v64" stroke="#f3f5f2" strokeWidth="7" />}
    {scene.lamp && <g transform={replay.kind === 'rear_end' ? 'translate(662 96)' : `translate(${p.middle + (p.ground === 'side_bottom' ? -112 : 104)} ${p.ground === 'side_bottom' ? 330 : 88})`}><rect x="-15" y="-38" width="30" height="76" rx="9" fill="#13211d" />{(['red', 'amber', 'green'] as const).map((c, i) => <circle key={c} cy={-23 + i * 23} r="8.5" fill={c === scene.lamp ? LAMPS[c] : '#3b4a45'} />)}</g>}
    {replay.kind === 'rear_end' && since > -14 && <path d={`M${p.hit[0] - 250} ${p.hit[1] - 17}H${Math.min(p.hit[0] - 150, at(p.theirs, t)[0] - 80)}M${p.hit[0] - 250} ${p.hit[1] + 17}H${Math.min(p.hit[0] - 150, at(p.theirs, t)[0] - 80)}`} stroke="#13211d" strokeWidth="7" opacity=".6" />}
    <Vehicle shape={shapes.ours} tone="ours" pose={ours} /><Vehicle shape={shapes.theirs} tone="theirs" pose={theirs} />
    {replay.kind === 'falling_load' && t > 44 && [[-22, -8, 9], [-8, 10, 30], [6, -14, 62], [-30, 12, 80], [14, 5, 15], [30, -10, 48], [-44, 2, 70]].map(([dx, dy, turn], i) => {
      const part = Math.min(1, Math.max(0, (t - 44 - i * 1.5) / 18)), from = theirs[0] - SIZE[shapes.theirs][0] / 2 + 8;
      const land = p.hit[0] + dx * 1.6 + 26; // They stay where they fell.
      return <rect key={turn} x="-9" y="-5.5" width="18" height="11" rx="2" fill="#d2553a" stroke="#7d2415" transform={`translate(${(from + (land - from) * part).toFixed(1)} ${(p.hit[1] + dy * (0.6 + part)).toFixed(1)}) rotate(${turn * (1 + part)}) scale(${1 + Math.sin(part * Math.PI) * 0.5})`} />;
    })}
    {burst && <g transform={`translate(${p.hit[0]} ${p.hit[1]}) scale(${(0.7 + since / 12).toFixed(2)})`} opacity={(1 - since / 16).toFixed(2)}><path d="M0 -40 9 -14 34 -24 18 0 40 14 13 14 8 40 -6 16 -32 28 -17 5 -42 -8 -15 -12z" fill="#ffe58a" stroke="#fff" strokeWidth="4" strokeLinejoin="round" /></g>}
    {tag(ours, shapes.ours, 'Our customer', oursUp)}{tag(theirs, shapes.theirs, 'Other side', !oursUp)}
  </svg>;
}

export function ReplayView({ replay, onSource }: { replay: Replay; onSource: (e: Evidence) => void }) {
  const [version, setVersion] = useState(0);
  const [t, setT] = useState(() => (calm() ? HIT : 0));
  const [playing, setPlaying] = useState(() => !calm());
  useEffect(() => {
    if (!playing) return;
    let last = performance.now(), frame = 0;
    const step = (now: number) => {
      const passed = Math.min(60, now - last); last = now;
      setT((old) => { const next = old + (passed / 1000) * (old > 58 && old < 80 ? 6 : 14); if (next >= 100) setPlaying(false); return Math.min(100, next); }); // Slow motion around the hit.
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  const { moments } = replay.versions[version], { ours, theirs } = replay.vehicles;
  const now = moments.findLast((m) => m.at <= t + 0.5) ?? moments[0];
  const start = () => { if (t >= 100) setT(0); setPlaying(!playing); };

  return <section className="replay" aria-label="Accident replay">
    <div className="replay-head"><div><h2>{TITLES[replay.kind]}</h2><p className="muted">{replay.place ?? 'Drawn from the words in the papers'}</p></div>
      {replay.versions.length > 1 && <div className="filters" role="group" aria-label="Versions">{replay.versions.map((v, i) => <button key={v.label} aria-pressed={i === version} onClick={() => { setVersion(i); setT(0); setPlaying(!calm()); }}>{v.label}</button>)}</div>}</div>
    {replay.versions.length > 1 && <p className="notice">The papers tell two different stories. Look at both before you decide.</p>}
    <div className="replay-body">
      <div><Stage replay={replay} version={version} t={t} />
        <div className="player"><button className="btn main" onClick={start}><Icon name={playing ? 'pause' : t >= 100 ? 'again' : 'play'} size={18} />{playing ? 'Pause' : t >= 100 ? 'Play again' : 'Play'}</button>
          <div className="track"><input type="range" min="0" max="100" step="0.5" value={t} aria-label="Moment of the accident" onChange={(e) => { setPlaying(false); setT(Number(e.target.value)); }} />
            <span aria-hidden="true">{moments.map((m) => <i key={m.at} className={m.moment} style={{ left: `${m.at}%` }} />)}</span></div></div></div>
      <ol className="moments">{moments.map((m) => <li key={m.at} className={m === now ? 'now' : undefined}>
        <button className="moment" aria-current={m === now} onClick={() => { setPlaying(false); setT(m.at); }}>{m.text}</button>
        <button className="link small" onClick={() => onSource(m.source)}>{words(m.type)} <span className="id">{m.source.document_id}</span></button></li>)}</ol></div>
    <p className="muted small">{[ours.name && `Our customer: ${ours.name}.`, theirs.name && `Other side: ${theirs.name} (${theirs.word}).`].filter(Boolean).join(' ')} This is a drawing of the words in the papers. It is not to scale and not evidence. The papers do not say {replay.not_known.join(', ').replace(/, ([^,]*)$/, ' or $1')}.</p></section>;
}

/** Loads again whenever `papers` changes, because a new document can change the drawing. */
export function ReplayPanel({ caseId, papers, onSource }: { caseId: string; papers: string | null; onSource: (e: Evidence) => void }) {
  const { data, error, reload } = useLoad(useCallback(async () => ({ replay: await api.replay(caseId) }), [caseId, papers]));
  if (!data) return <Status error={error} retry={reload} />;
  return data.replay ? <ReplayView key={JSON.stringify(data.replay)} replay={data.replay} onSource={onSource} />
    : <section className="panel"><h2>No drawing yet</h2><p className="muted">The app only draws an accident when the papers clearly say how it happened and who caused it. A police report or a witness statement helps the most.</p></section>;
}
