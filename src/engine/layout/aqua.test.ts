import { describe, expect, it } from 'vitest';
import { UNITYESS_STANDARD } from '../../data/rules';
import { product } from '../../data/catalog';
import { sizeFleet } from '../sizing';
import { routeCables, DEFAULT_CABLES } from '../cables';
import { checkLayout } from './checks';
import { DEFAULT_TOPO, aquaBlock, kvaFor, outBreakerA, outputCable, packAqua4, rowPlan, type AquaTopology } from './aqua';

const r = UNITYESS_STANDARD;
const plot = (half: number): [number, number][] => [[-half, -half], [half, -half], [half, half], [-half, half]];
const base = (topo: AquaTopology = DEFAULT_TOPO, conn: '11' | 'lt' | '33' = 'lt', half = 60) => ({ usable: plot(half), obstacles: [], poc: [0, 0] as [number, number], rules: r, topo, conn });

describe('Aqua 4 (261 kWh)', () => {
  it('sizes at 100 % DoD × 87 % RTE (≈ 227 kWh delivered per cabinet)', () => {
    const f = sizeFleet(product('aqua_4_261'), { requiredMwh: 1, basis: 'delivered', powerMw: null });
    expect(f.perUnitDeliveredMwh).toBeCloseTo(0.261248 * 0.87, 6);
    expect(f.units).toBe(5); // 1 MWh / 0.2273 → 5
  });
  it('the 269 kWh entry is gone', () => {
    expect(() => product('aqua_4_269')).toThrow();
  });
  it('transformer ratings: next standard size ≥ 1.25 × kW', () => {
    expect(kvaFor(125)).toBe(160);
    expect(kvaFor(250)).toBe(315);
    expect(kvaFor(750)).toBe(1000);
    expect(kvaFor(1500)).toBe(2000);
    expect(kvaFor(2100)).toBeNull();
  });
  it('output breaker is the sum of 250 A inputs, next standard frame', () => {
    expect(outBreakerA(1)).toBe(250);
    expect(outBreakerA(3)).toBe(800);
    expect(outBreakerA(4)).toBe(1000);
    expect(outBreakerA(6)).toBe(1600);
  });
  it('output cable is rated for at least the breaker', () => {
    for (const a of [250, 800, 1600, 2500]) expect(outputCable(a).ratedA).toBeGreaterThanOrEqual(a);
  });
  it('presets give the expected rows and facing', () => {
    expect(rowPlan(12, { ...DEFAULT_TOPO, preset: 'row1' }).counts).toEqual([12]);
    expect(rowPlan(7, { ...DEFAULT_TOPO, preset: 'rows2' }).counts).toEqual([4, 3]);
    expect(rowPlan(12, { ...DEFAULT_TOPO, preset: 'rows4' }).counts).toEqual([3, 3, 3, 3]);
    const f = rowPlan(6, { ...DEFAULT_TOPO, preset: 'rows2-facing' });
    expect(f.faceUp).toEqual([true, false]);
    expect(rowPlan(10, { ...DEFAULT_TOPO, preset: 'custom', rows: 2, cols: 6 }).counts).toEqual([6, 4]);
  });
  it('gaps below the manual are refused (clamped to the minimum)', () => {
    const b = aquaBlock(4, { ...DEFAULT_TOPO, preset: 'row1', colGap: 0.05 }, 'lt', r);
    const cabs = b.boxes.filter((x) => x.kind === 'battery').sort((a, c) => a.x - c.x);
    expect(cabs[1]!.x - cabs[0]!.x - cabs[0]!.l).toBeCloseTo(0.3, 6);
  });
  it('LT panels group cabinets by the chosen count; 1 cabinet steps up through 160 kVA', () => {
    const b = aquaBlock(9, { ...DEFAULT_TOPO, perPanel: 3 }, '11', r);
    expect(b.panels.map((p) => p.cabinets)).toEqual([3, 3, 3]);
    expect(b.panels[0]!.outA).toBe(800);
    expect(aquaBlock(1, DEFAULT_TOPO, '11', r).trfs.map((t) => t.kva)).toEqual([160]);
  });
  it('splits into transformers of whole panels, at most 2500 kVA (20 cabinets → 2 × 2000 kVA)', () => {
    const b = aquaBlock(20, DEFAULT_TOPO, '33', r);
    expect(b.trfs.every((t) => t.kva <= 2500)).toBe(true);
    expect(b.trfs.reduce((a, t) => a + t.kw, 0)).toBe(2500);
    expect(b.trfs.map((t) => t.kva)).toEqual([2000, 1250]);
  });
  it('lays out on a plot with no clearance errors, one EMS panel and every cable', () => {
    for (const preset of ['row1', 'rows2', 'rows2-facing', 'rows3', 'rows4'] as const) {
      const o = packAqua4({ ...base({ ...DEFAULT_TOPO, preset }, '11'), n: 12 });
      expect(o.fits).toBe(true);
      expect(o.items.filter((i) => i.kind === 'battery')).toHaveLength(12);
      expect(o.items.filter((i) => i.kind === 'ems_panel')).toHaveLength(1);
      const errs = checkLayout(o.items, plot(60), r).filter((f) => f.level === 'error');
      expect(errs.map((e) => e.msg)).toEqual([]);
      const { runs } = routeCables(o.items, DEFAULT_CABLES);
      expect(runs.filter((x) => x.kind === 'cabac')).toHaveLength(12);
      expect(runs.filter((x) => x.kind === 'earth')).toHaveLength(12);
      expect(runs.filter((x) => x.kind === 'comms')).toHaveLength(12);
      expect(runs.filter((x) => x.kind === 'ltout')).toHaveLength(2);
    }
  });
  it('does not fit on a plot that is too small', () => {
    expect(packAqua4({ ...base(DEFAULT_TOPO, 'lt', 4), n: 12 }).fits).toBe(false);
  });
});
