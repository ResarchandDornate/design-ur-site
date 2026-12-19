import { describe, expect, it } from 'vitest';
import { batteriesOf, product } from '../data/catalog';
import { buildCell, patternsFor } from './layout/blocks';
import { checkLayout } from './layout/checks';
import { maxFit, pack, rowChoices } from './layout/packer';
import { DEFAULT_TRF, splitFeeders } from './layout/transformers';
import type { PatternId } from './layout/types';
import { corners, polyDistance, rotatePoint } from './rect';
import { UNITYESS_STANDARD } from '../data/rules';
import { areaM2, distanceM, fromLocal, parseLatLon, toLocal, type LngLat } from './geo';
import { photoCorners, pixelToLngLat, solveTwoPoint } from './georef';
import { sizeFleet } from './sizing';
import { featureAreaM2, insetBoundary } from './usable';
import { findFreeSpot } from './layout/freeSpot';
import { DEFAULT_CABLES, cableTotals, routeCables } from './cables';

const DELHI: LngLat = [77.29, 28.535];

function square(side: number, origin = DELHI): LngLat[] {
  return [
    [0, 0],
    [side, 0],
    [side, side],
    [0, side],
  ].map((p) => fromLocal(p as [number, number], origin));
}

describe('geo', () => {
  it('round-trips local metres', () => {
    const p = fromLocal([123.4, -56.7], DELHI);
    const q = toLocal(p, DELHI);
    expect(q[0]).toBeCloseTo(123.4, 6);
    expect(q[1]).toBeCloseTo(-56.7, 6);
  });
  it('measures a 100 m square as 10,000 m²', () => {
    expect(areaM2(square(100))).toBeCloseTo(10000, 0);
  });
  it('parses Google Maps "lat, lon"', () => {
    expect(parseLatLon('28.5355, 77.2910')).toEqual([77.291, 28.5355]);
    expect(parseLatLon('Okhla Phase II')).toBeNull();
  });
});

describe('georef', () => {
  it('two control points land exactly where they were placed', () => {
    const W = 2000;
    const H = 1500;
    const a = { px: [200, 300] as [number, number], geo: fromLocal([10, 40], DELHI) };
    const b = { px: [1800, 1200] as [number, number], geo: fromLocal([170, -60], DELHI) };
    const pl = solveTwoPoint(a, b, W, H);
    expect(distanceM(pixelToLngLat(a.px, pl, W, H), a.geo)).toBeLessThan(0.01);
    expect(distanceM(pixelToLngLat(b.px, pl, W, H), b.geo)).toBeLessThan(0.01);
    const c = photoCorners(pl, W, H);
    // corners form a rectangle: diagonals equal
    expect(distanceM(c[0], c[2])).toBeCloseTo(distanceM(c[1], c[3]), 3);
  });
  it('recovers scale and rotation of a north-up image', () => {
    const pl = solveTwoPoint(
      { px: [0, 0], geo: fromLocal([0, 0], DELHI) },
      { px: [100, 0], geo: fromLocal([50, 0], DELHI) },
      100,
      100,
    );
    expect(pl.metresPerPx).toBeCloseTo(0.5, 6);
    expect(pl.rotationDeg).toBeCloseTo(0, 6);
  });
});

describe('sizing (delivered basis, Sizer v1.1)', () => {
  it('1,000 kWh delivered on Aqua 4 261 needs 5 cabinets, not 4', () => {
    const r = sizeFleet(product('aqua_4_261'), { requiredMwh: 1, basis: 'delivered', powerMw: null });
    expect(r.unitsByEnergy).toBe(5);
    expect(r.deliveredMwh).toBeGreaterThanOrEqual(1);
  });
  it('power requirement can drive the count', () => {
    const r = sizeFleet(product('aqua_4_261'), { requiredMwh: 0.2, basis: 'delivered', powerMw: 0.5 });
    expect(r.unitsByPower).toBe(4);
    expect(r.units).toBe(4);
  });
  it('Ultima power follows the PCS coupling', () => {
    const p = product('ultima_350');
    const a = sizeFleet(p, { requiredMwh: 20, basis: 'delivered', powerMw: 10 }, '1:1');
    expect(a.unitsByPower).toBe(4); // 2,500 kW each
    const b = sizeFleet(p, { requiredMwh: 20, basis: 'delivered', powerMw: 10 }, '2:1');
    expect(b.unitsByPower).toBe(8); // 1,250 kW each
    expect(b.units).toBe(8);
  });
  it('every family offers at least one SKU', () => {
    expect(batteriesOf('Ultima').map((p) => p.key)).toEqual(['ultima_350']);
    expect(batteriesOf('Aqua').map((p) => p.key)).toEqual(['aqua_4_261', 'aqua_8_418']);
  });
});

describe('usable area & fit', () => {
  it('3 m setback on a 100 m square leaves ~94 m × 94 m', () => {
    const a = featureAreaM2(insetBoundary(square(100), 3));
    expect(a).toBeGreaterThan(94 * 94 * 0.99);
    expect(a).toBeLessThan(94 * 94 * 1.01);
  });
});

describe('block library', () => {
  const r = UNITYESS_STANDARD;
  const items = (p: PatternId) => buildCell(p, r).items;
  const gap = (a: { x0: number; x1: number; y0: number; y1: number }, b: typeof a) =>
    Math.hypot(Math.max(b.x0 - a.x1, a.x0 - b.x1, 0), Math.max(b.y0 - a.y1, a.y0 - b.y1, 0));
  it('1:1: PCS 2 m off the fan end, no transformer inside the block', () => {
    const it = items('u11-row');
    const bat = it.find((i) => i.kind === 'battery')!;
    expect(gap(bat, it.find((i) => i.kind === 'pcs')!)).toBeCloseTo(2.0, 6);
    expect(it.some((i) => i.kind === 'transformer')).toBe(false);
    expect(bat.front).toEqual([0, -1]);
  });
  it('2:1 pattern 2 is the Suryalata line BESS–PCS–BESS (17.1 m)', () => {
    expect(buildCell('u21-p2', r).w).toBeCloseTo(6.058 * 2 + 2 * 2 + 1, 3);
  });
  it('user spacing widens the gap between units', () => {
    expect(buildCell('u11-row', r, undefined, undefined, { unit: 5, b2b: 4 }).gapX).toBe(5);
    expect(buildCell('u11-b2b', r, undefined, undefined, { unit: 5, b2b: 4 }).pairGap).toBe(4);
  });
  it('2:1 pattern 1 shares one PCS between two containers', () => {
    const it = items('u21-p1');
    expect(it.filter((i) => i.kind === 'battery')).toHaveLength(2);
    expect(it.filter((i) => i.kind === 'pcs')).toHaveLength(1);
  });

});

describe('packer + checks', () => {
  const r = UNITYESS_STANDARD;
  const site: [number, number][] = [[-120, -100], [130, -90], [110, 120], [-100, 110]];
  const cases: [PatternId, number, string | undefined][] = [
    ...patternsFor('Ultima', '1:1').map((p) => [p, 6, undefined] as [PatternId, number, undefined]),
    ...patternsFor('Ultima', '2:1').map((p) => [p, 7, undefined] as [PatternId, number, undefined]),
    ['aqua-rows', 20, 'aqua_4_261'],
    ['aqua-rows', 15, 'aqua_8_418'],
    // enough units to force several row groups (regression: 6 m road < 7.5 m transformer clearance)
    ...patternsFor('Ultima', '1:1').map((p) => [p, 40, undefined] as [PatternId, number, undefined]),
    ...patternsFor('Ultima', '2:1').map((p) => [p, 40, undefined] as [PatternId, number, undefined]),
    ['aqua-rows', 120, 'aqua_8_418'],
  ];
  for (const [pattern, n, cab] of cases) {
    it(`${pattern}${cab ? ' ' + cab : ''}: places ${n} batteries with zero clearance errors`, () => {
      const feederMw = cab ? (cab === 'aqua_8_418' ? 0.215 : 0) : 2.5;
      const opts = pack({ usable: site, obstacles: [], poc: [0, 0], pattern, rules: r, batteriesNeeded: n, cabinetKey: cab, groupSize: 6, withServices: !cab, feederMw });
      const o = opts.find((x) => x.fits)!;
      expect(o).toBeDefined();
      // every fitting row split must also be clean
      for (const x of opts.filter((y) => y.fits)) expect(checkLayout(x.items, site, r).filter((f) => f.level === 'error')).toEqual([]);
      expect(o.stats.batteries).toBe(n);
      expect(checkLayout(o.items, site, r).filter((f) => f.level === 'error')).toEqual([]);
    });
  }
  it('keeps clear of an exclusion zone', () => {
    const zone = [[-20, -20], [20, -20], [20, 20], [-20, 20]] as [number, number][];
    const o = pack({ usable: site, obstacles: [{ poly: zone, clear: 5 }], poc: [0, 0], pattern: 'u11-row', rules: r, batteriesNeeded: 4, withServices: true }).find((x) => x.fits)!;
    for (const i of o.items.filter((x) => x.kind !== 'road')) expect(polyDistance(corners(i), zone)).toBeGreaterThanOrEqual(5);
  });
  it('flags containers placed 1 m apart', () => {
    const a = { id: 'a', kind: 'battery' as const, product: 'ultima_350', label: 'A', cx: 0, cy: 0, l: 6.058, w: 2.436, h: 2.9, base: 0, rot: 0, generated: true };
    const b = { ...a, id: 'b', label: 'B', cy: 2.436 + 1 };
    expect(checkLayout([a, b], null, r).some((f) => f.msg.startsWith('Battery gap'))).toBe(true);
  });
});

describe('row splits (Aditya: 20 → 1×20, 2×10, 4×5 …)', () => {
  it('offers every divisor for single rows', () => {
    expect(rowChoices(20, false)).toEqual([1, 2, 3, 4, 5, 10, 20]);
  });
  it('back-to-back needs an even number of rows', () => {
    expect(rowChoices(20, true)).toEqual([2, 4, 10, 20]);
  });
  it('5 units can still go in two rows (3 + 2)', () => {
    expect(rowChoices(5, false)).toContain(2);
    expect(rowChoices(5, true)).toEqual([2, 4].filter((r) => 5 - (r - 1) * Math.ceil(5 / r) >= 1));
  });
});

describe('shared transformers (≤ 7 PCS each, 1.25 × MW)', () => {
  const r = UNITYESS_STANDARD;
  const site: [number, number][] = [[-150, -120], [160, -110], [140, 150], [-130, 140]];
  const run = (n: number) =>
    pack({ usable: site, obstacles: [], poc: [0, 0], pattern: 'u11-b2b', rules: r, batteriesNeeded: n, withServices: true, feederMw: 2.5 }).find((o) => o.fits)!;
  it('splits feeders evenly', () => {
    expect(splitFeeders(7, 7)).toEqual([7]);
    expect(splitFeeders(8, 7)).toEqual([4, 4]);
    expect(splitFeeders(15, 7)).toEqual([5, 5, 5]);
  });
  it('4 × 2.5 MW → one 12.5 MVA transformer', () => {
    const t = run(4).items.filter((i) => i.kind === 'transformer');
    expect(t).toHaveLength(1);
    expect(t[0]!.mva).toBe(12.5);
    expect(t[0]!.serves).toHaveLength(4);
  });
  it('8 PCS → two transformers of 4', () => {
    const t = run(8).items.filter((i) => i.kind === 'transformer');
    expect(t.map((x) => x.serves!.length)).toEqual([4, 4]);
  });
  it('deleting the transformer raises a capacity error', () => {
    const o = run(4);
    const left = o.items.filter((i) => i.kind !== 'transformer');
    expect(checkLayout(left, site, r, DEFAULT_TRF).some((f) => f.msg.startsWith('Transformer capacity'))).toBe(true);
  });
});

describe('face-to-face sections (reference sketch)', () => {
  const r = UNITYESS_STANDARD;
  const site: [number, number][] = [[-160, -130], [170, -120], [150, 160], [-140, 150]];
  const go = (pattern: PatternId, n: number) =>
    pack({ usable: site, obstacles: [], poc: [120, 0], pattern, rules: r, batteriesNeeded: n, withServices: true, feederMw: 2.5 });
  // 11.11.26: one PCS per LV winding, at most 4 windings (17.6 MVA cap) per transformer
  it('4 containers → one section, 2 + 2 facing rows, transformer between them', () => {
    const o = go('u11-f2f', 4).find((x) => x.fits)!;
    const t = o.items.filter((i) => i.kind === 'transformer');
    expect(t).toHaveLength(1);
    expect(t[0]!.serves).toHaveLength(4);
    expect(new Set(o.items.filter((i) => i.kind === 'battery').map((i) => i.section))).toEqual(new Set([1]));
    // the transformer sits between the two rows: containers on both sides of it
    const local = (i: { cx: number; cy: number }) => rotatePoint([i.cx - t[0]!.cx, i.cy - t[0]!.cy], [0, 0], -o.angle)[1];
    const ys = o.items.filter((i) => i.kind === 'battery').map(local);
    expect(ys.filter((y) => y > 0)).toHaveLength(2);
    expect(ys.filter((y) => y < 0)).toHaveLength(2);
  });
  it('20 containers → 5 sections of 4, each with its own transformer under 17.6 MVA', () => {
    const o = go('u11-f2f', 20).find((x) => x.fits)!;
    const t = o.items.filter((i) => i.kind === 'transformer');
    expect(t.map((x) => x.serves!.length)).toEqual([4, 4, 4, 4, 4]);
    for (const x of t) expect(x.mva!).toBeLessThanOrEqual(17.6);
  });
  for (const [p, n] of [['u11-f2f', 6], ['u11-f2f', 20], ['u11-f2f', 40], ['u21-f2f', 13], ['u21-f2f', 40]] as [PatternId, number][]) {
    it(`${p} × ${n}: every fitting arrangement passes all checks`, () => {
      const opts = go(p, n).filter((x) => x.fits);
      expect(opts.length).toBeGreaterThan(0);
      for (const o of opts) expect(checkLayout(o.items, site, r).filter((f) => f.level === 'error')).toEqual([]);
    });
  }
  it('other patterns are split into sections of ≤ 4 PCS too', () => {
    const o = pack({ usable: site, obstacles: [], poc: [0, 0], pattern: 'u11-row', rules: r, batteriesNeeded: 16, withServices: true, feederMw: 2.5 }).find((x) => x.fits)!;
    const secs = new Set(o.items.filter((i) => i.kind === 'battery').map((i) => i.section));
    expect(secs.size).toBe(4);
  });
});

describe('roads only around the whole system (15.10.26)', () => {
  const r = UNITYESS_STANDARD;
  const site: [number, number][] = [[-160, -130], [170, -120], [150, 160], [-140, 150]];
  const pats: PatternId[] = [...patternsFor('Ultima', '1:1'), ...patternsFor('Ultima', '2:1')];
  for (const pattern of pats) {
    it(`${pattern} × 20: four perimeter strips, none crossing the equipment`, () => {
      const o = pack({ usable: site, obstacles: [], poc: [0, 0], pattern, rules: r, batteriesNeeded: 20, withServices: true, feederMw: 2.5 }).find((x) => x.fits)!;
      const roads = o.items.filter((i) => i.kind === 'road');
      expect(roads).toHaveLength(4);
      const solid = o.items.filter((i) => i.kind !== 'road');
      for (const rd of roads) for (const it of solid) expect(polyDistance(corners(rd), corners(it))).toBeGreaterThan(0);
      // every battery is inside the ring: between the W and E strips and the S and N strips
      const loc = (i: { cx: number; cy: number }) => rotatePoint([i.cx, i.cy], [0, 0], -o.angle);
      const [S, N, W, E] = ['ROAD-S', 'ROAD-N', 'ROAD-W', 'ROAD-E'].map((id) => loc(roads.find((x) => x.id === id)!));
      for (const b of o.items.filter((i) => i.kind === 'battery')) {
        const p = loc(b);
        expect(p[0]).toBeGreaterThan(W![0]);
        expect(p[0]).toBeLessThan(E![0]);
        expect(p[1]).toBeGreaterThan(S![1]);
        expect(p[1]).toBeLessThan(N![1]);
      }
    });
  }
});

describe('new components land clear of the batteries', () => {
  it('moves off a block to the nearest clear spot', () => {
    const block = corners({ cx: 0, cy: 0, l: 40, w: 30, rot: 0 });
    const c = findFreeSpot({ l: 10, w: 6, rot: 0 }, [0, 0], [{ poly: block, clear: 3 }], null);
    expect(polyDistance(corners({ cx: c[0], cy: c[1], l: 10, w: 6, rot: 0 }), block)).toBeGreaterThanOrEqual(3);
    expect(Math.hypot(c[0], c[1])).toBeLessThan(30);
  });
  it('keeps a clear start where it is', () => {
    expect(findFreeSpot({ l: 10, w: 6, rot: 0 }, [100, 100], [{ poly: corners({ cx: 0, cy: 0, l: 40, w: 30, rot: 0 }), clear: 3 }], null)).toEqual([100, 100]);
  });
});

describe('PCS-on-plinth sections (site photo, 15.10.26)', () => {
  const r = UNITYESS_STANDARD;
  const site: [number, number][] = [[-160, -130], [170, -120], [150, 160], [-140, 150]];
  const go = (n: number) => pack({ usable: site, obstacles: [], poc: [120, 0], pattern: 'u11-plinth', rules: r, batteriesNeeded: n, withServices: true, feederMw: 2.5 });
  it('12 containers → 3 sections of 4, one plinth and one transformer each', () => {
    const o = go(12).find((x) => x.fits)!;
    expect(o.items.filter((i) => i.kind === 'transformer').map((t) => t.serves!.length)).toEqual([4, 4, 4]);
    expect(o.items.filter((i) => i.kind === 'plinth')).toHaveLength(3);
    expect(o.items.filter((i) => i.kind === 'transformer').every((t) => t.mva === 12.5)).toBe(true);
  });
  for (const n of [4, 7, 12, 19, 40])
    it(`${n} containers: every fitting arrangement passes all checks`, () => {
      const opts = go(n).filter((x) => x.fits);
      expect(opts.length).toBeGreaterThan(0);
      for (const o of opts) {
        expect(o.items.filter((i) => i.kind === 'battery')).toHaveLength(n);
        expect(checkLayout(o.items, site, r).filter((f) => f.level === 'error')).toEqual([]);
      }
    });
});

describe('cables (version 2)', () => {
  const r = UNITYESS_STANDARD;
  const site: [number, number][] = [[-160, -130], [170, -120], [150, 160], [-140, 150]];
  const opt = (pattern: PatternId, n: number) =>
    pack({ usable: site, obstacles: [], poc: [120, 0], pattern, rules: r, batteriesNeeded: n, withServices: true, feederMw: 2.5 }).find((x) => x.fits)!;
  it('7 containers, face to face (two sections): 7 DC + 7 LV AC + 2 aux feeds + 7 aux, × 1.1', () => {
    const o = opt('u11-f2f', 7);
    const { runs, open } = routeCables(o.items, DEFAULT_CABLES);
    const n = (k: string) => runs.filter((x) => x.kind === k).length;
    expect([n('dc'), n('lvac'), n('auxfeed'), n('aux')]).toEqual([7, 7, 2, 7]);
    for (const x of runs) expect(x.lengthM).toBeCloseTo(x.routeM * 1.1, 6);
    // DC link is the 2 m fan-end gap, straight
    for (const x of runs.filter((q) => q.kind === 'dc')) expect(x.routeM).toBeCloseTo(r.battery_to_pcs_m, 1);
    expect(open).toHaveLength(2); // each transformer's HV side is left open
  });
  it('LV AC routes are short: never longer than the Manhattan distance PCS ↔ transformer centres', () => {
    for (const p of ['u11-f2f', 'u11-plinth'] as PatternId[]) {
      const o = opt(p, 12);
      const { runs } = routeCables(o.items, DEFAULT_CABLES);
      const at = new Map(o.items.map((i) => [i.id, i]));
      for (const x of runs.filter((q) => q.kind === 'lvac')) {
        const a = at.get(x.from)!;
        const b = at.get(x.to)!;
        const q = rotatePoint([b.cx - a.cx, b.cy - a.cy], [0, 0], -o.angle);
        expect(x.routeM).toBeLessThanOrEqual(Math.abs(q[0]) + Math.abs(q[1]) + 1e-6);
      }
    }
  });
  it('plinth sections: one 200 kW aux transformer per section of 4, cores scale with runs', () => {
    const o = opt('u11-plinth', 12);
    expect(o.items.filter((i) => i.kind === 'aux_transformer').map((a) => a.serves!.length)).toEqual([4, 4, 4]);
    expect(o.items.filter((i) => i.kind === 'aux_transformer').every((a) => a.label.startsWith(`${a.id} · 200 kW`))).toBe(true);
    const t = cableTotals(routeCables(o.items, DEFAULT_CABLES).runs);
    expect(t.find((x) => x.kind === 'lvac')!.cores).toBe(18); // 6 runs per phase
    expect(t.find((x) => x.kind === 'lvac')!.spec).toBe('240 mm² Cu single-core');
    expect(t.find((x) => x.kind === 'dc')!.spec).toBe('240 mm² Cu single-core · 1.9/3.3 kV');
    expect(t.find((x) => x.kind === 'dc')!.cores).toBe(4); // 2 runs per pole × 2 poles
    const t2 = cableTotals(routeCables(o.items, { ...DEFAULT_CABLES, dc: { ...DEFAULT_CABLES.dc, runs: 1 } }).runs);
    expect(t2.find((x) => x.kind === 'dc')!.cores).toBe(2);
  });
});

describe('cable route styles', () => {
  const r = UNITYESS_STANDARD;
  const site: [number, number][] = [[-160, -130], [170, -120], [150, 160], [-140, 150]];
  const segHits = (a: [number, number], b: [number, number], poly: [number, number][]) => {
    // sample the segment; a point strictly inside the footprint (0.2 m in) counts as a crossing
    for (let t = 0.02; t < 0.98; t += 0.02) {
      const p: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (polyDistance([p, p, p], poly) === 0) return true;
    }
    return false;
  };
  for (const pattern of ['u11-f2f', 'u11-plinth', 'u11-row', 'u21-p2'] as PatternId[]) {
    it(`${pattern}: "around" routes never cross equipment; "roads" ≥ "around" ≥ shortest`, () => {
      const o = pack({ usable: site, obstacles: [], poc: [120, 0], pattern, rules: r, batteriesNeeded: 14, withServices: true, feederMw: 2.5 }).find((x) => x.fits)!;
      const t0 = performance.now();
      const around = routeCables(o.items, { ...DEFAULT_CABLES, route: 'around' }).runs;
      const roads = routeCables(o.items, { ...DEFAULT_CABLES, route: 'roads' }).runs;
      const ms = performance.now() - t0;
      const short = routeCables(o.items, DEFAULT_CABLES).runs;
      expect(ms).toBeLessThan(3000);
      const solid = o.items.filter((i) => !['road', 'plinth', 'parking', 'zone'].includes(i.kind));
      for (const c of around) {
        const others = solid.filter((i) => i.id !== c.from && i.id !== c.to).map((i) => {
          const k = corners({ ...i, l: Math.max(0, i.l - 0.4), w: Math.max(0, i.w - 0.4) });
          return k;
        });
        for (let k = 1; k < c.path.length; k++) for (const poly of others) expect(segHits(c.path[k - 1]!, c.path[k]!, poly)).toBe(false);
      }
      const sum = (x: typeof short) => x.reduce((a, q) => a + q.routeM, 0);
      expect(sum(around)).toBeGreaterThanOrEqual(sum(short) - 0.5 * around.length); // 0.5 m grid snapping
      expect(sum(roads)).toBeGreaterThanOrEqual(sum(around) - 0.5 * around.length);
    });
  }
});

describe('plot maximum (draw boundary → most Ultima that fit)', () => {
  const r = UNITYESS_STANDARD;
  it('finds the largest count that fits, and one more does not', () => {
    const site: [number, number][] = [[-60, -40], [60, -40], [60, 40], [-60, 40]]; // 120 × 80 m
    const base = { usable: site, obstacles: [], poc: [0, 0] as [number, number], rules: r, withServices: true, feederMw: 2.5 };
    const pats = patternsFor('Ultima', '1:1');
    const t0 = performance.now();
    const m = maxFit(base, pats);
    const ms = performance.now() - t0;
    expect(m.n).toBeGreaterThan(10);
    expect(pats.some((p) => pack({ ...base, pattern: p, batteriesNeeded: m.n }).some((o) => o.fits))).toBe(true);
    expect(pats.some((p) => pack({ ...base, pattern: p, batteriesNeeded: m.n + 1 }).some((o) => o.fits))).toBe(false);
    console.log(`max ${m.n} via ${m.pattern} in ${ms.toFixed(0)} ms`);
  });
});

describe('fits means transformers too', () => {
  it('a tight plot never offers an arrangement without its step-up transformers', () => {
    const r = UNITYESS_STANDARD;
    const site: [number, number][] = [[-72, -42], [67, -47], [77, 27], [17, 52], [-67, 42]];
    const base = { usable: site, obstacles: [], poc: [0, 0] as [number, number], rules: r, withServices: true, feederMw: 2.5 };
    const m = maxFit(base, patternsFor('Ultima', '1:1'));
    for (const p of patternsFor('Ultima', '1:1'))
      for (const o of pack({ ...base, pattern: p, batteriesNeeded: m.n }).filter((x) => x.fits)) {
        expect(o.items.some((i) => i.kind === 'transformer')).toBe(true);
        expect(checkLayout(o.items, site, r).filter((f) => f.level === 'error')).toEqual([]);
      }
  });
});
