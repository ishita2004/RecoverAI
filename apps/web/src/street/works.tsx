/** One picture for each agent. It shows the work in general, never a real claim, so there are no names and no amounts. The style sheet moves the parts when the car arrives. */
import type { ReactNode } from 'react';
import { cast, Coin, Rupee, Sheet, Tick } from './art';

const RAD = Math.PI / 180;
/** The four corners of a page, turned. */
const corners = (w: number, h: number, turn: number): [number, number][] => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => [x * Math.cos(turn * RAD) - y * Math.sin(turn * RAD), x * Math.sin(turn * RAD) + y * Math.cos(turn * RAD)]);
const Shade = ({ d, o = 0.13 }: { d: string; o?: number }) => <path d={d} fill="#0f2a22" opacity={o} />;
/** A page that lies on the table, with its shadow. */
const Page = ({ at: [x, y], turn, w, h, far = 12, className, ...rest }: { at: [number, number]; turn: number; w: number; h: number; far?: number; className?: string; lines?: number; clue?: number; tint?: string; children?: ReactNode }) =>
  <g transform={`translate(${x} ${y})`}><g className={className}><Shade d={cast(corners(w, h, turn), far)} /><g transform={`rotate(${turn})`}><Sheet w={w} h={h} {...rest} /></g></g></g>;

/** Reads every page until one line tells that somebody else was there. */
const Find = () => <>
  <Page at={[-50, -4]} turn={-15} w={112} h={148} tint="#eaf6f1" lines={7} className="w-left" /><Page at={[54, -14]} turn={12} w={112} h={148} tint="#eaf6f1" lines={7} className="w-right" />
  <Page at={[2, 4]} turn={-3} w={128} h={170} lines={8} clue={5} far={16} />
  <g transform="translate(6 32)"><g className="w-lens"><path d="M34 34L68 68" stroke="#0f2a22" strokeOpacity=".16" strokeWidth="17" strokeLinecap="round" transform="translate(9 9)" /><path d="M36 36L66 66" stroke="#ff9a5c" strokeWidth="16" strokeLinecap="round" /><path d="M31 31L40 40" stroke="#13211d" strokeWidth="13" strokeLinecap="round" />
    <circle r="43" fill="#fff" /><rect className="w-big" x="-30" y="-10" width="60" height="17" rx="8.5" fill="#ff9a5c" /><path d="M-24 -25h42M-27 22h46" stroke="#d5ddd8" strokeWidth="8" strokeLinecap="round" /><circle r="43" fill="none" stroke="#13211d" strokeWidth="9" /><path d="M-29 -17A34 34 0 0 1 -10 -32" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" fill="none" opacity=".8" /></g></g></>;

/** Looks for the clause in the policy that gives the right to ask. */
const Check = () => <>
  <Page at={[-20, -8]} turn={-7} w={148} h={196} lines={9} far={16}><rect x="-74" y="-98" width="148" height="34" rx="10" fill="#1f7a69" /><rect x="-74" y="-78" width="148" height="14" fill="#1f7a69" /><circle cx="-52" cy="-81" r="7" fill="#c4efdf" /><path d="M-36 -81h52" stroke="#c4efdf" strokeWidth="6" strokeLinecap="round" /><rect className="w-mark" x="-58" y="-2" width="112" height="36" rx="6" fill="#ffd95e" opacity=".55" /></Page>
  <g transform="translate(46 42)"><g className="w-shield"><g transform="scale(1.18)"><Shade d={cast([[0, -58], [50, -42], [50, -4], [28, 44], [0, 62], [-28, 44], [-50, -4], [-50, -42]], 13)} o={0.16} />
    <path d="M0 -60C18 -47 36 -43 51 -43V-4C51 31 27 52 0 64C-27 52 -51 31 -51 -4V-43C-36 -43 -18 -47 0 -60Z" fill="#17604f" /><path d="M0 -60C-18 -47 -36 -43 -51 -43V-4C-51 31 -27 52 0 64Z" fill="#1f7a69" /><path className="draw" pathLength="1" d="M-22 2L-5 19L25 -16" fill="none" stroke="#fff" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" /></g></g></g></>;

const SmallCar = () => <><path d="M-31 5C-31 -4 -27 -7 -20 -8L-11 -21H9L20 -8C28 -7 31 -3 31 5V9H-31Z" fill="#8fd8c4" /><path d="M-13 -8L-7 -17H-2V-8ZM2 -8V-17H7L14 -8Z" fill="#13211d" opacity=".85" /><circle cx="-17" cy="9" r="6.5" fill="#13211d" /><circle cx="17" cy="9" r="6.5" fill="#13211d" /></>;
const SmallTruck = () => <><rect x="-42" y="-30" width="54" height="36" rx="3" fill="#ff9a5c" /><path d="M14 -19H28L40 -5V7H14Z" fill="#e07b3b" /><path d="M20 -14H26L33 -5H20Z" fill="#13211d" opacity=".85" /><circle cx="-26" cy="9" r="7" fill="#13211d" /><circle cx="-4" cy="9" r="7" fill="#13211d" /><circle cx="27" cy="9" r="7" fill="#13211d" /></>;
/** One side of the scales. It stays level when the beam turns. */
const Pan = ({ x, children }: { x: number; children: ReactNode }) => <g transform={`translate(${x} 0)`}><g className="w-pan"><path d="M0 0L-38 62M0 0L38 62" stroke="#13211d" strokeWidth="3" strokeLinecap="round" /><path d="M-48 62H48C44 78 24 86 0 86S-44 78 -48 62Z" fill="#fff" /><path d="M-48 62H48L46 68H-46Z" fill="#dfe8e3" /><g transform="translate(0 46)">{children}</g></g></g>;
/** Puts both sides on the scales. The bar below is the split of the fault. */
const Prove = () => <>
  <Shade d={cast([[-34, 96], [34, 96], [34, 106], [-34, 106]], 12)} /><Shade d={cast([[-5, -84], [5, -84], [5, 98], [-5, 98]], 14)} o={0.1} />
  <rect x="-5" y="-84" width="10" height="184" rx="5" fill="#13211d" /><rect x="-36" y="94" width="72" height="13" rx="6.5" fill="#13211d" />
  <g transform="translate(0 -72)"><g className="w-beam"><rect x="-88" y="-5" width="176" height="10" rx="5" fill="#13211d" /><Pan x={-84}><SmallCar /></Pan><Pan x={84}><SmallTruck /></Pan></g><circle r="13" fill="#ff9a5c" /><circle r="5" fill="#fff" /></g>
  <g transform="translate(-74 120)"><rect width="148" height="16" rx="8" fill="#8fd8c4" /><g className="w-split"><rect x="38" width="110" height="16" rx="8" fill="#ff9a5c" /></g></g></>;

const Stack = ({ x, n, className }: { x: number; n: number; className: string }) => <g transform={`translate(${x} 92)`}><g className="w-dark"><Shade d={cast([[-31, -n * 14.5], [31, -n * 14.5], [31, 0], [-31, 0]], 15)} o={0.1} /></g>{Array.from({ length: n }, (_, i) => <g key={i} transform={`translate(${((i * 7) % 5) - 2} ${-14.5 * (i + 1)})`}><g className={className} style={{ transitionDelay: `${0.25 + i * 0.09}s` }}><rect x="-31" width="62" height="13.5" rx="6.75" fill="#e2a92f" /><rect x="-31" width="62" height="9.5" rx="4.75" fill="#fbdc7d" /><path d="M-18 4.75h36" stroke="#e2a92f" strokeWidth="2" strokeDasharray="5 4" /></g></g>)}</g>;
/** What the case is worth, and what it can cost. */
const Value = () => <><Stack x={-72} n={5} className="w-coin" /><Stack x={2} n={9} className="w-coin" />
  <g transform="translate(76 92)"><rect x="-31" y="-43" width="62" height="43" rx="8" fill="#fff" opacity=".45" /><rect x="-31" y="-43" width="62" height="43" rx="8" fill="none" stroke="#13211d" strokeWidth="3" strokeDasharray="8 7" opacity=".7" /><g transform="translate(0 -68)"><g className="w-minus"><circle r="17" fill="#13211d" /><path d="M-7.5 0h15" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" /></g></g></g>
  <g transform="translate(2 -80)"><g className="w-top"><circle r="35" fill="#0f2a22" opacity=".12" transform="translate(11 11)" /><Coin r={35} /></g></g></>;

/** Writes the letter. The dashed circle waits for the person who approves it. */
const Ask = () => <>
  <Shade d={cast([[-100, 4], [100, 4], [100, 118], [-100, 118]], 17)} /><path d="M-100 10L-12 -62Q0 -71 12 -62L100 10Z" fill="#17604f" /><rect x="-100" y="4" width="200" height="60" fill="#17604f" />
  <clipPath id="lp-pocket"><path d="M-100 -200H100V112H-100Z" /></clipPath><g clipPath="url(#lp-pocket)"><g className="w-letter"><rect x="-80" y="-122" width="160" height="190" rx="9" fill="#fff" /><path className="w-line" pathLength="1" d="M-58 -96h58" stroke="#13211d" strokeWidth="9" strokeLinecap="round" fill="none" />{[0, 1, 2].map((i) => <path key={i} className="w-line" pathLength="1" style={{ transitionDelay: `${1.05 + i * 0.28}s` }} d={`M-58 ${-70 + i * 19}h${[114, 104, 62][i]}`} stroke="#d5ddd8" strokeWidth="9" strokeLinecap="round" fill="none" />)}
    <g transform="translate(43 -17)"><circle className="w-wait" r="21" fill="#fff" stroke="#e8743a" strokeWidth="4" strokeDasharray="7.5 5.7" /></g><path className="w-line w-name" pathLength="1" d="M-56 -8c7 -15 16 -22 18 -17c2 6 -12 22 -4 21c7 -1 12 -14 18 -12c4 2 -2 10 4 10c6 0 8 -7 15 -9" stroke="#1f7a69" strokeWidth="4" strokeLinecap="round" fill="none" /></g></g>
  <path d="M-100 14Q-100 4 -91 9L-8 60Q0 65 8 60L91 9Q100 4 100 14V108Q100 118 90 118H-90Q-100 118 -100 108Z" fill="#1f7a69" /><path d="M-95 114L-22 58M95 114L22 58" stroke="#17604f" strokeWidth="4" strokeLinecap="round" /></>;

/** The payment on one side, the letter on the other. The coin must fit exactly into the place that waits for it. */
const Collect = () => <>
  <Page at={[-64, -34]} turn={-13} w={104} h={136} lines={6} className="w-left" /><Page at={[66, -34]} turn={12} w={104} h={136} lines={6} tint="#e3f6ef" className="w-right" />
  <g transform="translate(0 24)"><circle r="75" fill="#fff" /><circle r="66" fill="#fff" stroke="#13211d" strokeWidth="3.5" strokeDasharray="10 8.85" opacity=".55" /><g opacity=".22"><Rupee r={58} tone="#13211d" /></g>
    <g className="w-land"><circle r="66" fill="#0f2a22" opacity=".12" transform="translate(6 6)" /><Coin r={66} /></g><circle className="draw w-round" pathLength="1" r="75" fill="none" stroke="#1f7a69" strokeWidth="7" strokeLinecap="round" transform="rotate(-90)" /><g transform="translate(56 54)"><g className="w-ok"><circle r="30" fill="#fff" /><Tick r={25} /></g></g></g></>;

export const WORKS = [Find, Check, Prove, Value, Ask, Collect];
/** The gradient of the website, spread over the six agents: from mint to orange. Light, middle, corner. */
export const TONES: [string, string, string][] = [['#d3f5e9', '#86d2bd', '#c9e6a8'], ['#d9f5dc', '#9ad9b4', '#e6e79a'], ['#eef4bb', '#c0dc9c', '#f8dd86'], ['#fff3bf', '#f5da7e', '#ffbe82'], ['#ffe7b8', '#ffc283', '#ff9f66'], ['#ffdca0', '#ffa268', '#f8d777']];
