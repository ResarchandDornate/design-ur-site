/**
 * Typed access to the UnityESS layout catalogue.
 *
 * `products.json` is a verbatim snapshot (13.10.26) of the unityess-3d-layout
 * skill's references/products.json. Do not edit numbers there: update the
 * skill's file and re-copy. Items the skill does not have yet live in EXTRA
 * below, each with its datasheet citation.
 */
import raw from './products.json';

export type Family = 'Ultima' | 'Aqua' | 'Aura';

export interface Product {
  key: string;
  family?: Family;
  kind: string;
  label: string;
  l: number;
  w: number;
  h: number;
  plinth_h?: number;
  energy_mwh?: number | null;
  power_kw?: number | null;
  ac_mva?: number;
  mva?: number;
  ac_v?: number;
  aux_kw_operating?: number;
  dc_inputs?: number;
  source?: string;
  verify?: boolean;
  verify_note?: string;
  clearance?: string;
}

const EXTRA: Record<string, Omit<Product, 'key'>> = {
  aqua_8_418: {
    family: 'Aqua',
    kind: 'cabinet',
    label: 'UnityESS Aqua 8 (418 kWh)',
    l: 1.69,
    w: 1.35,
    h: 2.4,
    plinth_h: 0.2,
    energy_mwh: 0.418,
    power_kw: 215,
    ac_v: 800,
    aux_kw_operating: 5.32,
    source: 'UNITY FIRST MAIL DOCS/UnityESS, AQUA Series Datasheet.pdf (Aqua 8, 418 kWh: 215 kW, 800 V, 1690 x 1350 x 2400 mm, 3800 kg)',
    verify: false,
  },
};

const products = { ...(raw as { products: Record<string, Omit<Product, 'key'>> }).products, ...EXTRA };

export const CATALOG: Product[] = Object.entries(products).map(([key, p]) => ({ key, ...p }));

/** S1 scope (Aditya, 13.10.26): Ultima 5.16, Aqua 4 261 and Aqua 8 418 only; no Aura plotting yet. */
export const S1_BATTERIES = ['ultima_350', 'aqua_4_261', 'aqua_8_418'];

export const FAMILIES: Family[] = ['Ultima', 'Aqua'];

export function batteriesOf(family: Family): Product[] {
  return CATALOG.filter((p) => p.family === family && S1_BATTERIES.includes(p.key));
}

export function product(key: string): Product {
  const p = CATALOG.find((x) => x.key === key);
  if (!p) throw new Error(`Unknown product ${key}`);
  return p;
}
