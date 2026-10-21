import { describe, expect, it } from 'vitest';
import { EF_G_PER_KWH, energyFlow, netImpactT } from './energyFlow';

describe('energy flow at the point of connection (1 cycle, 0.5C)', () => {
  const f = energyFlow(1, 5161, 36, 6); // one Ultima 350
  it('balances: everything drawn = delivered + every loss + auxiliary', () => {
    const out = f.delivered + f.aux + f.chargeStepUp + f.chargeSwitchgear + f.chargeCables + f.chargeBattery + f.dischargeBattery + f.dischargeCables + f.dischargeSwitchgear + f.dischargeStepUp;
    expect(out).toBeCloseTo(f.fromGrid, 6);
  });
  it('matches the hand calculation for one container', () => {
    expect(f.stored).toBe(5161);
    expect(f.aux).toBe(36 * 4 + 6 * 20); // 264 kWh
    expect(f.delivered).toBeCloseTo(5161 * 0.96 * 0.995 * 0.995 * 0.99, 6);
    expect(f.fromGrid - f.aux).toBeCloseTo(5161 / 0.96 / 0.995 / 0.995 / 0.99, 6);
  });
  it('grid charging from coal adds the losses; solar charging avoids most of the coal', () => {
    expect(netImpactT(f, EF_G_PER_KWH.coal)).toBeCloseTo(((f.fromGrid - f.delivered) * 850) / 1e6, 9);
    expect(netImpactT(f, EF_G_PER_KWH.solar)).toBeLessThan(0);
  });
});
