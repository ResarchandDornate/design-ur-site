import { describe, expect, it } from 'vitest';
import { AUX_05C, auxYear, monthAux } from './auxConsumption';

describe('auxiliary consumption (Ultima DC block)', () => {
  it('0.5C totals match the table Total row', () => {
    const total = (t: number) => monthAux('0.5C', 0, t).kwCharge;
    expect(total(0)).toBeCloseTo(25.82, 2);
    expect(total(25)).toBeCloseTo(29.32, 2);
    expect(total(45)).toBeCloseTo(31.82, 2);
    expect(monthAux('0.5C', 0, 0).kwIdle).toBeCloseTo(0.36, 2);
    expect(Object.keys(AUX_05C.operating)).toContain('Liquid cooling (chiller)');
  });
  it('0.5C day = 4 h operating + 20 h idle', () => {
    const m = monthAux('0.5C', 0, 25); // January, 31 days
    expect(m.kwhDay).toBeCloseTo(29.32 * 4 + 0.36 * 20, 2);
    expect(m.kwhMonth).toBeCloseTo(m.kwhDay * 31, 2);
    expect(Object.values(m.components!).reduce((a, b) => a + b, 0)).toBeCloseTo(m.kwhMonth, 2);
  });
  it('0.25C day = 4 h charge + 4 h discharge + 16 h standby, by band', () => {
    const m = monthAux('0.25C', 1, 27); // 25–30 band, February
    expect(m.kwhDay).toBeCloseTo(12.34 * 4 + 9.54 * 4 + 3.24 * 16, 2);
    expect(m.kwhMonth).toBeCloseTo(m.kwhDay * 28, 2);
  });
  it('clamps and flags temperatures outside the data', () => {
    expect(monthAux('0.5C', 0, -4).outOfRange).toBe(true);
    expect(monthAux('0.5C', 0, -4).kwCharge).toBeCloseTo(25.82, 2);
    expect(monthAux('0.25C', 0, 57).kwIdle).toBeCloseTo(4.98, 2);
  });
  it('the year scales with the number of blocks', () => {
    const y = auxYear('0.5C', Array(12).fill(25), 10);
    expect(y.systemKwhYear).toBeCloseTo(y.blockKwhYear * 10, 4);
    expect(y.blockKwhYear).toBeCloseTo((29.32 * 4 + 0.36 * 20) * 365, 1);
  });
});
