/**
 * Capacity → unit count — PURE.
 *
 * Basis follows the Interactive UnityESS Sizer (owner-confirmed v1.1,
 * 07.07.26): size on DELIVERED energy, usable = nameplate × DoD × RtE.
 * Nameplate basis is offered as a toggle for comparison only.
 */
import type { Product } from '../data/catalog';

export const DOD = 0.95; // Interactive UnityESS Sizer skus.json constants
export const RTE = 0.87;

export type Basis = 'delivered' | 'nameplate';

export interface SizingInput {
  requiredMwh: number;
  basis: Basis;
  powerMw: number | null; // optional power requirement
}

export interface SizingResult {
  units: number;
  unitsByEnergy: number;
  unitsByPower: number | null; // null when the SKU has no standalone power rating
  installedMwh: number;
  deliveredMwh: number;
  perUnitDeliveredMwh: number;
  powerCheck: 'ok' | 'not-applicable' | 'none-requested';
}

/** Depth of discharge per product: Aqua 100 % (Aditya, 19.12.26), else the sizer's 95 %. */
export function dodOf(p?: Pick<Product, 'family'> | null): number {
  return p?.family === 'Aqua' ? 1 : DOD;
}

export function usableFactor(basis: Basis, p?: Pick<Product, 'family'> | null): number {
  return basis === 'delivered' ? dodOf(p) * RTE : 1;
}

/**
 * Power per battery unit. Cabinets carry their own rating; an Ultima container
 * has none on its own: it gets 2,500 kW with one PCSHV 2500 each (1:1, 0.5C,
 * 2 h) or 1,250 kW when two containers share one PCS (2:1, 0.25C, 4 h).
 */
export type Coupling = '1:1' | '2:1';
export const PCS_KW = 2500; // UESS PCSHV2500 datasheet, via products.json pcs_hv_2500

export function unitPowerKw(p: Product, coupling: Coupling): number | null {
  if (p.kind === 'container20') return coupling === '1:1' ? PCS_KW : PCS_KW / 2;
  return typeof p.power_kw === 'number' && p.power_kw > 0 ? p.power_kw : null;
}

export function sizeFleet(p: Product, input: SizingInput, coupling: Coupling = '1:1'): SizingResult {
  const e = p.energy_mwh;
  if (typeof e !== 'number' || e <= 0) throw new Error(`${p.label} has no energy rating in the catalogue`);
  if (!(input.requiredMwh > 0)) throw new Error('Required energy must be positive');
  const perUnit = e * usableFactor(input.basis, p);
  const unitsByEnergy = Math.ceil(input.requiredMwh / perUnit - 1e-9);
  let unitsByPower: number | null = null;
  let powerCheck: SizingResult['powerCheck'] = 'none-requested';
  if (input.powerMw && input.powerMw > 0) {
    const kw = unitPowerKw(p, coupling);
    if (kw) {
      unitsByPower = Math.ceil((input.powerMw * 1000) / kw - 1e-9);
      powerCheck = 'ok';
    } else {
      powerCheck = 'not-applicable';
    }
  }
  const units = Math.max(unitsByEnergy, unitsByPower ?? 0);
  return {
    units,
    unitsByEnergy,
    unitsByPower,
    installedMwh: units * e,
    deliveredMwh: units * e * dodOf(p) * RTE,
    perUnitDeliveredMwh: e * dodOf(p) * RTE,
    powerCheck,
  };
}
