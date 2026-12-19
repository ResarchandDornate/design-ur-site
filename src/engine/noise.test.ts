import { describe, expect, it } from 'vitest';
import { boundaryMax, clusterSources, fadeDbPerM, levelAt, noiseGrid, reachM, type Source } from './noise';

const one: Source[] = [{ x: 0, y: 0, db: 75 }];

describe('noise', () => {
  it('a single source is its own level at 1 m and loses 6 dB per doubling of distance', () => {
    expect(levelAt(one, 1, 0)).toBeCloseTo(75, 1);
    expect(levelAt(one, 2, 0) - levelAt(one, 4, 0)).toBeCloseTo(6.02, 1);
  });
  it('two equal sources at the same point add 3 dB', () => {
    expect(levelAt([...one, ...one], 10, 0) - levelAt(one, 10, 0)).toBeCloseTo(3.01, 2);
  });
  it('air absorption takes about 1.9 dB per km', () => {
    const far = levelAt(one, 1000, 0);
    expect(75 - 60 - far).toBeCloseTo(1.9, 1); // 60 dB of spreading at 1 km
  });
  it('reach: one 75 dB source falls to 35 dB at 100 m (no air)', () => {
    expect(reachM(1, 75, 35)).toBeCloseTo(100, 6);
    expect(reachM(4, 75, 35)).toBeCloseTo(200, 6);
  });
  it('grid covers the reach and peaks next to the source', () => {
    const g = noiseGrid(one, 220, 150)!;
    expect(g.nx * g.cell).toBeGreaterThan(200);
    expect(Math.max(...g.db)).toBeGreaterThan(65);
  });
  it('boundary maximum is on the edge closest to the source', () => {
    const ring: [number, number][] = [[-10, -50], [10, -50], [10, 50], [-10, 50]];
    const r = boundaryMax(one, ring);
    expect(Math.abs(r.at![0])).toBeCloseTo(10, 6);
    expect(r.db).toBeCloseTo(75 - 20, 0);
  });
  it('clustering keeps the far-field level', () => {
    const many: Source[] = Array.from({ length: 40 }, (_, i) => ({ x: (i % 8) * 6, y: Math.floor(i / 8) * 6, db: 75 }));
    const c = clusterSources(many, 100);
    expect(c.length).toBe(1);
    expect(levelAt(c, 1500, 0)).toBeCloseTo(levelAt(many, 1500, 0), 1);
  });
  it('display calibration: silent at the fade distance, untouched inside the yard', () => {
    const yard: Source[] = Array.from({ length: 80 }, (_, i) => ({ x: (i % 10) * 8, y: Math.floor(i / 10) * 8, db: 75 }));
    const a = fadeDbPerM(yard, 125);
    expect(a).toBeGreaterThan(0);
    expect(levelAt(yard, 72 + 125, 28, a)).toBeLessThanOrEqual(0.01); // 125 m east of the yard
    expect(levelAt(yard, 72 + 200, 28, a)).toBeLessThan(0);
    expect(levelAt(yard, 0, 0, a)).toBeGreaterThan(70); // at a unit
    expect(fadeDbPerM([{ x: 0, y: 0, db: 10 }], 125)).toBe(0); // idle is already silent
  });
});
