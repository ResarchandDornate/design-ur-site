import { describe, expect, it } from 'vitest';
import { droopPower, frtResponse, gridScreen, icwRating, peakFactor, rideThroughSeconds, typicalZ } from './gridBehaviour';

describe('ride-through response', () => {
  // three-phase field tests (U before → during, Iq and Id during), from the PCS benchmarking report
  const cases: [number, number, number, number, number][] = [
    // p0, u0, u, iq, id
    [-1, 0.98, 0.86, 0.26, -0.7],
    [-1, 0.98, 0.56, 0.84, -0.7],
    [-1, 0.98, 0.22, 1.01, -0.67],
    [-1, 0.99, 1.15, -0.31, -0.86],
    [-1, 0.98, 1.24, -0.48, -0.8],
    [1, 1.0, 0.59, 0.83, 0.68],
    [1, 1.01, 0.25, 1.02, 0.66],
    [1, 1.01, 1.26, -0.51, 0.79],
    [0.5, 1.0, 0.59, 0.83, 0.34],
    [0.25, 1.0, 1.17, -0.33, 0.21],
  ];
  it.each(cases)('P %s, %s → %s pu', (p0, u0, u, iq, id) => {
    const r = frtResponse(p0 * u0, u, u0);
    expect(Math.abs(r.iq - iq)).toBeLessThan(0.05);
    expect(Math.abs(r.ip - id)).toBeLessThan(0.05);
  });
  it('stays within the current limit', () => {
    for (let u = 0.05; u < 1.4; u += 0.05) {
      const r = frtResponse(1, u);
      expect(Math.hypot(r.ip, r.iq)).toBeLessThanOrEqual(1.2 + 1e-9);
    }
  });
  it('ride-through times', () => {
    expect(rideThroughSeconds(1)).toBe(Infinity);
    expect(rideThroughSeconds(0.8)).toBe(10);
    expect(rideThroughSeconds(0.4)).toBe(3);
    expect(rideThroughSeconds(0.1)).toBe(1.65);
    expect(rideThroughSeconds(1.22)).toBe(10);
    expect(rideThroughSeconds(1.28)).toBe(1);
    expect(rideThroughSeconds(1.35)).toBe(0.5);
  });
});

describe('frequency droop', () => {
  it('3 % above 50.05 Hz, 5 % below 49.9 Hz', () => {
    expect(droopPower(50, 0.5)).toBe(0.5);
    expect(droopPower(50.8, 0.5)).toBeCloseTo(0.5 - 0.75 / 1.5, 6);
    expect(droopPower(49.4, 0)).toBeCloseTo(0.5 / 2.5, 6);
    expect(droopPower(47, 0.9)).toBe(1);
    expect(droopPower(53, 0)).toBe(-1);
  });
});

describe('grid screening', () => {
  it('matches the fault level calculator method at the LV bus', () => {
    // 2,000 kVA, 5 %, 500 MVA source, at 415 V: 2,782 A / 0.054 pu = 51.5 kA
    const kA = 2 / (Math.sqrt(3) * 0.415) / (0.05 + 2 / 500);
    expect(kA).toBeCloseTo(51.5, 1);
    expect(peakFactor(47.1)).toBe(2.1);
    expect(icwRating(47.1)).toBe(50);
    expect(icwRating(120)).toBeNull();
  });
  it('screens a 20-PCS plant', () => {
    const s = gridScreen({ faultMva: 500, xr: 10, poiKv: 33, zPct: null }, 20, Array.from({ length: 5 }, () => ({ mva: 10, pcs: 4 })));
    expect(s.plantMw).toBe(50);
    expect(s.scr).toBe(10);
    expect(s.strength).toBe('strong');
    expect(typicalZ(10)).toBe(8.35);
    expect(s.trf).toHaveLength(1);
    expect(s.trf[0]!.count).toBe(5);
    // four LV windings of 2.5 MVA, 8 % each: one PCS per winding
    expect(s.trf[0]!.windings).toBe(4);
    expect(s.trf[0]!.zPct).toBe(8);
    expect(s.trf[0]!.pcsKa).toBeCloseTo(1.2 * 2.5 / (Math.sqrt(3) * 0.69), 6);
    expect(s.trf[0]!.totalKa).toBeLessThan(50);
    expect(s.qImport).toBeGreaterThan(s.qExport);
  });
});

describe('transformer limits', async () => {
  const { unitCap } = await import('./layout/transformers');
  it('one PCS per LV winding, four windings, 17.6 MVA at most', () => {
    expect(unitCap({ factor: 1.25, maxUnits: 7 })).toBe(4);
    expect(unitCap({ factor: 1.25, maxUnits: 3 })).toBe(3);
    expect(unitCap({ factor: 2, maxUnits: 7 })).toBe(3); // 3 x 5 MVA = 15 MVA under 17.6
  });
});
