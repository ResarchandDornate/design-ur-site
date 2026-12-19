/**
 * Auxiliary consumption of one UnityESS Ultima DC block (the 20-ft battery container alone) over a
 * year, from the site's monthly mean ambient temperature (Aditya, 31.10.26).
 *
 * Data: the manufacturer's auxiliary-consumption tables shared by Aditya on 31.10.26, "estimated
 * values for customer reference":
 *  - 0.5C: per-component kW by ambient temperature, 0–45 °C in 5 °C steps, plus idling. Totals
 *    follow the table's own Total row (the dehumidifier is humidity-driven, rated 0.2 kW, and is
 *    not in those totals; the FSS is taken at its normal 0.04 kW, not the 0.33 kW alarm draw).
 *  - 0.25C: average charge / discharge / standby kW per container in 5 °C bands, 0–55 °C.
 * Daily duty at 1 cycle a day: 0.5C = 2 h charge + 2 h discharge + 20 h idle;
 * 0.25C = 4 h charge + 4 h discharge + 16 h standby.
 * Temperatures outside a table's range use its nearest column and are flagged.
 */

export type CRate = '0.5C' | '0.25C';
export const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** 0.5C operating table, kW per container, at 0, 5, … 45 °C */
const T05 = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45];
export const AUX_05C = {
  temps: T05,
  operating: {
    'Liquid cooling (chiller)': [25, 26, 26.6, 27.5, 28.1, 28.5, 29.5, 30, 30.5, 31],
    HVAC: T05.map(() => 0.67),
    Lighting: T05.map(() => 0.06),
    'BMS / EMS': T05.map(() => 0.05),
    'Fire suppression': T05.map(() => 0.04),
  } as Record<string, number[]>,
  idle: { 'Liquid cooling (chiller)': 0.15, HVAC: 0.05, Lighting: 0.06, Dehumidifier: 0.01, 'BMS / EMS': 0.05, 'Fire suppression': 0.04 } as Record<string, number>,
};

/** 0.25C table, kW per container, by 5 °C band starting at 0 °C */
export const AUX_025C = {
  bands: [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50], // lower edge; each band is 5 °C wide
  charge: [8.62, 8.54, 9.12, 10.46, 11.45, 12.34, 15.88, 18.87, 20.83, 23.12, 26.45],
  discharge: [6.41, 6.88, 7.02, 7.46, 8.89, 9.54, 11.33, 13.02, 14.35, 16.37, 19.65],
  standby: [2.87, 2.85, 2.98, 3.01, 3.16, 3.24, 3.47, 3.88, 4.2, 4.65, 4.98],
};

export const DUTY: Record<CRate, { charge: number; discharge: number; idle: number }> = {
  '0.5C': { charge: 2, discharge: 2, idle: 20 },
  '0.25C': { charge: 4, discharge: 4, idle: 16 },
};

export interface MonthAux {
  month: number; // 0..11
  tempC: number;
  outOfRange: boolean;
  /** kW per block while charging / discharging / idle at this temperature */
  kwCharge: number;
  kwDischarge: number;
  kwIdle: number;
  /** kWh per block per day and per month */
  kwhDay: number;
  kwhMonth: number;
  /** kWh per block per month split by state */
  kwhOperating: number;
  kwhIdle: number;
  /** kWh per block per month by component (0.5C only) */
  components: Record<string, number> | null;
}

export interface AuxYear {
  rate: CRate;
  months: MonthAux[];
  blockKwhYear: number;
  blocks: number;
  systemKwhYear: number;
  /** yearly kWh per block by component (0.5C only) */
  components: Record<string, number> | null;
  operatingKwhYear: number;
  idleKwhYear: number;
  anyOutOfRange: boolean;
}

const lerp = (xs: number[], ys: number[], x: number) => {
  if (x <= xs[0]!) return ys[0]!;
  if (x >= xs[xs.length - 1]!) return ys[ys.length - 1]!;
  const k = xs.findIndex((v) => v > x) - 1;
  const t = (x - xs[k]!) / (xs[k + 1]! - xs[k]!);
  return ys[k]! + t * (ys[k + 1]! - ys[k]!);
};

export function rateOf(coupling: string): CRate {
  return coupling === '2:1' ? '0.25C' : '0.5C';
}

/** One block's auxiliary draw in one month. */
export function monthAux(rate: CRate, month: number, tempC: number): MonthAux {
  const d = DUTY[rate];
  const days = MONTH_DAYS[month]!;
  if (rate === '0.5C') {
    const outOfRange = tempC < T05[0]! || tempC > T05[T05.length - 1]!;
    const op: Record<string, number> = {};
    for (const [k, ys] of Object.entries(AUX_05C.operating)) op[k] = lerp(T05, ys, tempC);
    const kwOp = Object.values(op).reduce((a, b) => a + b, 0);
    const kwIdle = Object.values(AUX_05C.idle).reduce((a, b) => a + b, 0);
    const opH = d.charge + d.discharge;
    const components: Record<string, number> = {};
    for (const k of new Set([...Object.keys(op), ...Object.keys(AUX_05C.idle)])) components[k] = days * ((op[k] ?? 0) * opH + (AUX_05C.idle[k] ?? 0) * d.idle);
    const kwhDay = kwOp * opH + kwIdle * d.idle;
    return { month, tempC, outOfRange, kwCharge: kwOp, kwDischarge: kwOp, kwIdle, kwhDay, kwhMonth: kwhDay * days, kwhOperating: kwOp * opH * days, kwhIdle: kwIdle * d.idle * days, components };
  }
  const b = AUX_025C.bands;
  const outOfRange = tempC < b[0]! || tempC >= b[b.length - 1]! + 5;
  const k = Math.max(0, Math.min(b.length - 1, Math.floor((tempC - b[0]!) / 5)));
  const kwCharge = AUX_025C.charge[k]!;
  const kwDischarge = AUX_025C.discharge[k]!;
  const kwIdle = AUX_025C.standby[k]!;
  const op = kwCharge * d.charge + kwDischarge * d.discharge;
  const kwhDay = op + kwIdle * d.idle;
  return { month, tempC, outOfRange, kwCharge, kwDischarge, kwIdle, kwhDay, kwhMonth: kwhDay * days, kwhOperating: op * days, kwhIdle: kwIdle * d.idle * days, components: null };
}

/** The year, from 12 monthly mean temperatures, for `blocks` containers. */
export function auxYear(rate: CRate, monthlyMeanC: number[], blocks: number): AuxYear {
  const months = monthlyMeanC.map((t, m) => monthAux(rate, m, Number.isFinite(t) ? t : 25));
  const blockKwhYear = months.reduce((a, m) => a + m.kwhMonth, 0);
  let components: Record<string, number> | null = null;
  if (rate === '0.5C') {
    components = {};
    for (const m of months) for (const [k, v] of Object.entries(m.components!)) components[k] = (components[k] ?? 0) + v;
  }
  return {
    rate,
    months,
    blockKwhYear,
    blocks,
    systemKwhYear: blockKwhYear * blocks,
    components,
    operatingKwhYear: months.reduce((a, m) => a + m.kwhOperating, 0),
    idleKwhYear: months.reduce((a, m) => a + m.kwhIdle, 0),
    anyOutOfRange: months.some((m) => m.outOfRange),
  };
}

/** Site notes inferred from altitude and climate, for the analysis and the report. */
export function auxNotes(a: AuxYear, elevationM: number | null, monthlyMaxC: number[], monthlyMinC: number[]): string[] {
  const out: string[] = [];
  const temps = a.months.map((m) => m.tempC);
  const hot = a.months.reduce((x, m) => (m.kwhMonth / MONTH_DAYS[m.month]! > x.kwhMonth / MONTH_DAYS[x.month]! ? m : x));
  const cool = a.months.reduce((x, m) => (m.kwhMonth / MONTH_DAYS[m.month]! < x.kwhMonth / MONTH_DAYS[x.month]! ? m : x));
  const name = (m: number) => ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m]!;
  const perDay = (m: MonthAux) => m.kwhMonth / MONTH_DAYS[m.month]!;
  const swing = perDay(cool) > 0 ? (perDay(hot) / perDay(cool) - 1) * 100 : 0;
  if (swing >= 3)
    out.push(`Auxiliary draw follows the weather: a day in ${name(hot.month)} (${hot.tempC.toFixed(1)} °C average) uses about ${Math.round(swing)}% more than a day in ${name(cool.month)} (${cool.tempC.toFixed(1)} °C), mostly for the liquid cooling.`);
  else out.push('The climate is even through the year, so the auxiliary draw changes little from month to month.');
  const maxHigh = Math.max(...monthlyMaxC.filter(Number.isFinite));
  if (maxHigh >= 38)
    out.push(`Afternoon highs reach about ${maxHigh.toFixed(0)} °C on average in the hottest month. Schedule the discharge late in the evening, after the heat of the day, so the cooling works against a cooler ambient; charging in the early morning helps in the same way.`);
  if (elevationM !== null && elevationM >= 2000)
    out.push(`The site is at about ${Math.round(elevationM).toLocaleString('en-IN')} m. Above 2,000 m the air is thinner and colder, and the container derates its output to protect itself. Run the system preferably while the sun is out, when the ambient is warmest.`);
  else if (elevationM !== null && elevationM >= 1000)
    out.push(`The site is at about ${Math.round(elevationM).toLocaleString('en-IN')} m. Altitude is not a concern below 2,000 m, but nights are cooler; daytime operation keeps the cells in their preferred range.`);
  const minLow = Math.min(...monthlyMinC.filter(Number.isFinite));
  if (minLow < 5)
    out.push(`Night lows fall to about ${minLow.toFixed(0)} °C on average in the coldest month. Cold cells charge more slowly; plan charging for the warmer part of the day in winter.`);
  if (a.anyOutOfRange) {
    const lo = Math.min(...temps);
    const hi = Math.max(...temps);
    out.push(`Some monthly averages (${lo.toFixed(1)} to ${hi.toFixed(1)} °C) fall outside the usual operating range; their figures are estimated at the nearest band.`);
  }
  return out;
}

/** Thermal colour for a temperature: dark blue (cold) through blue, yellow and orange to red (hot). */
const STOPS: [number, [number, number, number]][] = [
  [0, [27, 52, 128]],
  [12, [61, 127, 217]],
  [24, [244, 208, 63]],
  [32, [240, 140, 40]],
  [40, [214, 48, 39]],
];
export function thermalRgb(tC: number): [number, number, number] {
  if (tC <= STOPS[0]![0]) return STOPS[0]![1];
  for (let k = 1; k < STOPS.length; k++) {
    const [t1, c1] = STOPS[k]!;
    const [t0, c0] = STOPS[k - 1]!;
    if (tC <= t1) {
      const f = (tC - t0) / (t1 - t0);
      return [0, 1, 2].map((i) => Math.round(c0[i]! + f * (c1[i]! - c0[i]!))) as [number, number, number];
    }
  }
  return STOPS[STOPS.length - 1]![1];
}
export const thermal = (tC: number) => `rgb(${thermalRgb(tC).join(',')})`;
