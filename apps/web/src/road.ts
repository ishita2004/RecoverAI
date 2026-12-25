/** The road on the landing page. Plain geometry, so it works for every screen size and can be tested. */
export interface RoadPoint { x: number; y: number; angle: number; length: number }

/** A smooth road through the stops, straight before the first and after the last one. y never goes back up. */
export function makeRoad(stops: { x: number; y: number }[], top: number, bottom: number): RoadPoint[] {
  const ends = [{ x: stops[0].x, y: top }, ...stops, { x: stops[stops.length - 1].x, y: bottom }], points: RoadPoint[] = [];
  for (let i = 0; i < ends.length - 1; i++) {
    const a = ends[i], b = ends[i + 1], h = b.y - a.y;
    for (let n = i ? 1 : 0; n <= 48; n++) {
      const t = n / 48, u = 1 - t, last = points[points.length - 1];
      const x = a.x + (b.x - a.x) * (3 * t * t * u + t ** 3), y = a.y + h * (1.5 * t * u + t ** 3);
      const dx = 6 * t * u * (b.x - a.x), dy = h * (1.5 * (1 - 2 * t) + 3 * t * t);
      points.push({ x, y, angle: (Math.atan2(dy, dx) * 180) / Math.PI, length: last ? last.length + Math.hypot(x - last.x, y - last.y) : 0 });
    }
  }
  return points;
}

/** The place on the road at this height. */
export function roadAt(road: RoadPoint[], y: number): RoadPoint {
  if (y <= road[0].y) return road[0];
  const n = road.findIndex((p) => p.y >= y);
  if (n < 1) return road[road.length - 1];
  const a = road[n - 1], b = road[n], k = (y - a.y) / (b.y - a.y || 1), mix = (p: number, q: number) => p + (q - p) * k;
  return { x: mix(a.x, b.x), y, angle: mix(a.angle, b.angle), length: mix(a.length, b.length) };
}

export const roadLine = (road: RoadPoint[]) => `M${road.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}`;
