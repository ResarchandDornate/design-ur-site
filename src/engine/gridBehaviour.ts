/**
 * Grid behaviour of the Unity-approved central PCS (PCSHV 2500) and a first grid screening at the
 * point of connection (Aditya, 11.11.26). Never name the PCS maker in anything a customer sees.
 *
 * Basis (kept here, never printed in the report):
 *  - The PCS maker's PSS(R)E / PSCAD model package V3 (15.04.26): ride-through logic, protection
 *    settings and droop settings. The quasi-steady ride-through law below reproduces 34 of the 36
 *    three-phase field tests in their benchmarking report within 0.05 pu.
 *  - PCS datasheet (UNITY FIRST MAIL DOCS/UESS PCSHV2500 Datasheet.pdf): 2,500 kW at 50 °C,
 *    2,750 kW at 45 °C, 690 V ±10 %, PF −1 to +1, 47–53 Hz.
 *  - Fault level at the transformer LV bus: the method of the WTS fault level calculator Aditya
 *    uses (transformer full-load current over the sum of the per-unit source and transformer
 *    impedances; peak factor and standard switchboard ratings from IEC 61439-1), plus the PCS
 *    contribution at its 1.2 pu current limit.
 */

export const PCS = {
  mva: 2.5, // rated, at 50 °C
  maxMva: 2.75, // at 45 °C
  kv: 0.69,
  iMax: 1.2, // dynamic current limit, pu
  kIq: 2, // reactive current gain during a voltage event
  iqCap: 1.0, // reactive current ceiling, pu
  ipHold: 0.7, // active current kept during a dip, share of the pre-fault value
  lvrtIn: 0.9,
  lvrtOut: 0.95,
  hvrtIn: 1.11,
  hvrtOut: 1.06,
  vCont: [0.9, 1.1] as const, // continuous voltage range, pu
  fCont: [47.5, 52] as const, // continuous frequency range tested at full power, Hz
};

/** Stay-connected limits: below (or above) `v` for longer than `t` seconds trips the PCS. */
export const RIDE_THROUGH = {
  low: [
    { v: 0.85, t: 10 },
    { v: 0.5, t: 3 },
    { v: 0.15, t: 1.65 },
  ],
  high: [
    { v: 1.2, t: 10 },
    { v: 1.25, t: 1 },
    { v: 1.3, t: 0.5 },
  ],
  /** voltage events the PCS was tested through in the field, pu */
  tested: [0.15, 0.5, 0.85, 1.1, 1.2, 1.3],
  /** low-voltage test profile, pu and seconds */
  testProfile: [
    { v: 0.15, t: 0.3 },
    { v: 0.5, t: 1.65 },
    { v: 0.85, t: 3 },
  ],
};

export const FREQ = {
  nominal: 50,
  overStart: 50.05, // droop starts above this
  underStart: 49.9, // and below this
  overDroop: 0.03, // 3 %: full power change over 1.5 Hz
  underDroop: 0.05, // 5 %: over 2.5 Hz
  overEnd: 52,
  underEnd: 47.5,
  tripHigh: 52.05,
  tripLow: 47.45,
  tripS: 0.15,
};

/** How long the PCS stays connected at voltage `v` (pu); Infinity inside the continuous range. */
export function rideThroughSeconds(v: number): number {
  if (v >= PCS.vCont[0] && v <= PCS.vCont[1]) return Infinity;
  if (v < 1) {
    let t = Infinity;
    for (const r of RIDE_THROUGH.low) if (v < r.v) t = Math.min(t, r.t);
    return t;
  }
  let t = Infinity;
  for (const r of RIDE_THROUGH.high) if (v > r.v) t = Math.min(t, r.t);
  return t === Infinity && v > PCS.vCont[1] ? 10 : t;
}

export interface FrtState {
  mode: 'normal' | 'low' | 'high';
  ip: number; // active current, pu (+ discharging)
  iq: number; // reactive current, pu (+ supplying, capacitive)
  p: number; // active power, pu of 2.5 MVA
  q: number;
}

/**
 * Quasi-steady response of one PCS during a voltage event. `p0` is the power before the event in pu
 * (positive discharging, negative charging); `u` the voltage during it; `u0` before it.
 */
export function frtResponse(p0: number, u: number, u0 = 1): FrtState {
  const ip0 = p0 / u0;
  const cap = (iq: number, ip: number) => Math.sign(ip) * Math.min(Math.abs(ip), Math.sqrt(Math.max(0, PCS.iMax ** 2 - iq ** 2)));
  if (u < PCS.lvrtIn) {
    const iq = Math.min(PCS.kIq * (u0 - u), PCS.iqCap);
    const ip = cap(iq, ip0 * PCS.ipHold);
    return { mode: 'low', ip, iq, p: u * ip, q: u * iq };
  }
  if (u > PCS.hvrtIn) {
    const iq = -Math.min(PCS.kIq * (u - u0), PCS.iqCap);
    const ip = cap(iq, p0 / u); // active power held
    return { mode: 'high', ip, iq, p: u * ip, q: u * iq };
  }
  const ip = p0 / u;
  return { mode: 'normal', ip, iq: 0, p: p0, q: 0 };
}

/** Plant active power (pu of rated) after the frequency moves to `f`, from a set point `p0`. */
export function droopPower(f: number, p0: number, limit = 1): number {
  let p = p0;
  if (f > FREQ.overStart) p = p0 - (Math.min(f, FREQ.overEnd) - FREQ.overStart) / (FREQ.nominal * FREQ.overDroop);
  else if (f < FREQ.underStart) p = p0 + (FREQ.underStart - Math.max(f, FREQ.underEnd)) / (FREQ.nominal * FREQ.underDroop);
  return Math.max(-limit, Math.min(limit, p));
}

/** Apparent power limit of one PCS (MVA) at terminal voltage `v` pu: current-limited below 1 pu. */
export function sMax(v: number, hot = false): number {
  return (hot ? PCS.mva : PCS.maxMva) * Math.min(1, v);
}

// ---------------------------------------------------------------- grid screening

export interface GridSettings {
  faultMva: number; // grid fault level at the point of connection, without the plant
  xr: number; // grid X/R at the point of connection
  poiKv: number; // connection voltage
  zPct: number | null; // step-up transformer impedance HV to each LV winding, % on the winding base; null = typical
}

/** multi-winding step-up transformer (see TRF_* in engine/layout/transformers.ts) */
const WINDINGS_MAX = 4;
const WINDING_Z = 8;

export const DEFAULT_GRID: GridSettings = { faultMva: 500, xr: 10, poiKv: 33, zPct: null };

/** Typical impedance by rating (IS 2026-1 / CBIP practice), %. */
export function typicalZ(mva: number): number {
  const kva = mva * 1000;
  if (kva <= 630) return 4.5;
  if (kva <= 1250) return 5;
  if (kva <= 3150) return 6.25;
  if (kva <= 5000) return 7.15;
  if (kva <= 10000) return 8.35;
  return 10;
}

/** IEC 61439-1 peak factor n for a prospective short-circuit current in kA. */
export function peakFactor(ka: number): number {
  if (ka <= 5) return 1.5;
  if (ka <= 10) return 1.7;
  if (ka <= 20) return 2.0;
  if (ka <= 50) return 2.1;
  return 2.2;
}

const ICW = [25, 36, 50, 65, 80, 100];
/** Next standard switchboard short-time rating (kA, 1 s); null above 100 kA. */
export function icwRating(ka: number): number | null {
  return ICW.find((r) => r >= ka) ?? null;
}

export interface TrfFault {
  mva: number;
  count: number;
  pcs: number; // PCS on each transformer
  windings: number; // LV windings, one per PCS (multi-winding transformer)
  windingMva: number;
  zPct: number;
  gridKa: number; // from the grid through the transformer
  pcsKa: number; // from the PCS on that bus
  totalKa: number;
  peakKa: number;
  icw: number | null;
}

export interface GridScreen {
  plantMw: number;
  pcsCount: number;
  scr: number;
  strength: 'strong' | 'moderate' | 'weak';
  poiMvaGrid: number;
  poiMvaTotal: number; // with the plant's contribution
  poiKa: number;
  plantFaultMva: number;
  trf: TrfFault[];
  /** voltage change at the connection point, % */
  dvFullP: number; // full output change at unity power factor
  dvFullQ: number; // full reactive output
  /** reactive power available at the connection point at full active power, MVAr */
  qExport: number;
  qImport: number;
  pfAtFullP: number; // lowest power factor reachable at full active power, at the connection point
}

/**
 * First screening at the point of connection. `trfs` lists each step-up transformer's rating and
 * the PCS it serves.
 */
export function gridScreen(g: GridSettings, pcsCount: number, trfs: { mva: number; pcs: number }[]): GridScreen {
  const plantMw = pcsCount * PCS.mva;
  const scr = plantMw > 0 ? g.faultMva / plantMw : Infinity;
  const plantFaultMva = pcsCount * PCS.mva * PCS.iMax;
  const poiMvaTotal = g.faultMva + plantFaultMva;
  const ilv = (mva: number) => mva / (Math.sqrt(3) * PCS.kv); // kA
  const groups = new Map<string, TrfFault>();
  for (const t of trfs) {
    const key = `${t.mva}|${t.pcs}`;
    const f = groups.get(key);
    if (f) {
      f.count++;
      continue;
    }
    // each PCS sits on its own LV winding (11.11.26): a fault on one 690 V switchboard sees the grid
    // through that winding, and that winding's PCS; the others feed it only through the high LV-LV impedance
    const windings = Math.max(1, Math.min(t.pcs, WINDINGS_MAX));
    const windingMva = t.mva / windings;
    const zPct = g.zPct ?? (windings > 1 ? WINDING_Z : typicalZ(t.mva));
    const zpu = zPct / 100 + windingMva / g.faultMva; // winding + source, on the winding base
    const gridKa = ilv(windingMva) / zpu;
    const pcsKa = Math.ceil(t.pcs / windings) * PCS.iMax * ilv(PCS.mva);
    const totalKa = gridKa + pcsKa;
    groups.set(key, { mva: t.mva, count: 1, pcs: t.pcs, windings, windingMva, zPct, gridKa, pcsKa, totalKa, peakKa: totalKa * peakFactor(totalKa), icw: icwRating(totalKa) });
  }
  const zr = 1 / Math.sqrt(1 + g.xr * g.xr); // R / Z
  const zx = g.xr * zr; // X / Z
  // reactive power: each PCS at full active power, less what the transformers absorb
  const pAt = Math.min(PCS.mva, PCS.maxMva);
  const qPcs = Math.sqrt(Math.max(0, PCS.maxMva ** 2 - pAt ** 2));
  let qAbs = 0;
  for (const t of trfs) {
    const z = (g.zPct ?? (Math.min(t.pcs, WINDINGS_MAX) > 1 ? WINDING_Z : typicalZ(t.mva))) / 100;
    const s = Math.min(t.pcs * PCS.maxMva, t.mva * 1.1);
    qAbs += z * (s * s) / t.mva;
  }
  const qExport = Math.max(0, pcsCount * qPcs - qAbs);
  const qImport = pcsCount * qPcs + qAbs;
  const pfAtFullP = plantMw > 0 ? plantMw / Math.hypot(plantMw, Math.max(qExport, qImport)) : 1;
  return {
    plantMw,
    pcsCount,
    scr,
    strength: scr >= 5 ? 'strong' : scr >= 3 ? 'moderate' : 'weak',
    poiMvaGrid: g.faultMva,
    poiMvaTotal,
    poiKa: poiMvaTotal / (Math.sqrt(3) * g.poiKv),
    plantFaultMva,
    trf: [...groups.values()].sort((a, b) => b.mva - a.mva),
    dvFullP: g.faultMva > 0 ? (100 * plantMw * zr) / g.faultMva : 0,
    dvFullQ: g.faultMva > 0 ? (100 * qExport * zx) / g.faultMva : 0,
    qExport,
    qImport,
    pfAtFullP,
  };
}

export const P0_CHOICES: [string, number][] = [
  ['Charging 100%', -1],
  ['Charging 50%', -0.5],
  ['Idle', 0],
  ['Discharging 50%', 0.5],
  ['Discharging 100%', 1],
];

/** The plant's transformers and PCS, as the screening needs them. */
export function plantOf(items: { kind: string; id: string; mva?: number; serves?: string[] }[]) {
  const pcs = items.filter((i) => i.kind === 'pcs');
  const ids = new Set(pcs.map((p) => p.id));
  const trfs = items
    .filter((i) => i.kind === 'transformer')
    .map((t) => ({ mva: t.mva ?? 0, pcs: (t.serves ?? []).filter((x) => ids.has(x)).length }))
    .filter((t) => t.mva > 0 && t.pcs > 0);
  return { pcsCount: pcs.length, trfs };
}
