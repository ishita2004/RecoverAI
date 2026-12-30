/** A canvas for the tests: it only counts what is painted, and it writes down every number that is not a number. */
import { vi } from 'vitest';

export const seen = { wrong: [] as string[], calls: {} as Record<string, number> };
export const pen = () => new Proxy({ globalAlpha: 1 } as Record<string | symbol, unknown>, {
  get: (o, name) => name in o ? o[name] : (...args: unknown[]) => {
    seen.calls[String(name)] = (seen.calls[String(name)] ?? 0) + 1;
    if (args.some((a) => typeof a === 'number' && !Number.isFinite(a))) seen.wrong.push(`${String(name)}(${args.join()})`);
    return String(name).startsWith('create') ? { addColorStop: () => {} } : undefined;
  },
  set: (o, name, value) => { o[name] = value; if (typeof value === 'number' && !Number.isFinite(value) || typeof value === 'string' && /NaN|undefined/.test(value)) seen.wrong.push(`${String(name)} = ${value}`); return true; },
}) as unknown as CanvasRenderingContext2D;
export function fakeCanvas() {
  seen.wrong = []; seen.calls = {};
  vi.stubGlobal('Path2D', class { constructor() { return pen(); } });
  vi.stubGlobal('OffscreenCanvas', class { constructor(public width: number, public height: number) {} getContext() { return pen(); } });
}
