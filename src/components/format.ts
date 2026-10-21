export const nf = (n: number, d = 0) =>
  n.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });

export function fmtArea(m2: number): string {
  if (m2 >= 10000) return `${nf(m2)} m² · ${nf(m2 / 10000, 2)} ha · ${nf(m2 / 4046.86, 2)} acre`;
  return `${nf(m2)} m²`;
}

export const fmtM = (m: number) => `${nf(m, m < 100 ? 1 : 0)} m`;

export function fmtMwh(mwh: number): string {
  return mwh < 1 ? `${nf(mwh * 1000, 0)} kWh` : `${nf(mwh, 2)} MWh`;
}
