/**
 * Open-data facts about the site for the free report. Every lookup is optional and fails soft
 * (the report then says "not available"). Sources:
 *  - elevation and climate: Open-Meteo (elevation API; ERA5 archive averaged over the last
 *    CLIMATE_YEARS full years, so one mild year does not set the picture);
 *  - address: OpenStreetMap Nominatim reverse geocoding;
 *  - things on or next to the plot (trees, water, roads, buildings, power lines, rail):
 *    OpenStreetMap via the Overpass API.
 * The site's coordinates are sent to these public services when the report is generated.
 */
import type { LngLat } from '../engine/geo';

export interface Obstruction {
  kind: string; // e.g. "Trees / woodland"
  count: number;
  names: string[];
}

export interface SiteInfo {
  elevationM: number | null;
  climate: {
    fromYear: number;
    toYear: number;
    meanC: number;
    hottestMonthMaxC: number;
    coldestMonthMinC: number;
    /** hottest single day in the period */
    recordMaxC: number;
    /** per month (Jan..Dec), over all years: mean of daily mean, mean of daily max, mean of daily
     *  min, and the hottest day recorded in that month */
    monthly: { mean: number[]; max: number[]; min: number[]; record: number[]; rainMm: number[] };
    /** mean yearly rainfall, mm */
    annualRainMm: number;
    timezone: string | null;
    utcOffsetH: number | null;
  } | null;
  address: string | null;
  obstructions: Obstruction[] | null; // null = lookup failed
}

async function getJson<T>(url: string, init?: RequestInit, ms = 12000): Promise<T | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export async function elevation(lat: number, lon: number) {
  const j = await getJson<{ elevation?: number[] }>(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`);
  return j?.elevation?.[0] ?? null;
}

/** Full years of history the climate figures are averaged over (Aditya, 28.10.26). */
export const CLIMATE_YEARS = 10;

export async function climate(lat: number, lon: number) {
  const toYear = new Date().getFullYear() - 1;
  const fromYear = toYear - CLIMATE_YEARS + 1;
  const j = await getJson<{ timezone?: string; utc_offset_seconds?: number; daily?: { time: string[]; temperature_2m_mean: (number | null)[]; temperature_2m_max: (number | null)[]; temperature_2m_min: (number | null)[]; precipitation_sum?: (number | null)[] } }>(
    `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${fromYear}-01-01&end_date=${toYear}-12-31&daily=temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`,
    undefined,
    25000,
  );
  const d = j?.daily;
  if (!d?.time?.length) return null;
  const nums = (a: (number | null)[]) => a.filter((x): x is number => typeof x === 'number');
  const mean = (a: (number | null)[]) => {
    const v = nums(a);
    return v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN;
  };
  const top = (a: (number | null)[]) => {
    const v = nums(a);
    return v.length ? Math.max(...v) : NaN;
  };
  const month = d.time.map((t) => Number(t.slice(5, 7)) - 1);
  const byMonth = (a: (number | null)[], f: (v: (number | null)[]) => number) =>
    Array.from({ length: 12 }, (_, m) => f(a.filter((_, i) => month[i] === m)));
  const years = Number(d.time[d.time.length - 1]!.slice(0, 4)) - Number(d.time[0]!.slice(0, 4)) + 1;
  const meanC = mean(d.temperature_2m_mean);
  if (!Number.isFinite(meanC)) return null;
  const monthly = {
    mean: byMonth(d.temperature_2m_mean, mean),
    max: byMonth(d.temperature_2m_max, mean),
    min: byMonth(d.temperature_2m_min, mean),
    record: byMonth(d.temperature_2m_max, top),
    // average monthly total: all the month's rain over the period ÷ the number of years
    rainMm: byMonth(d.precipitation_sum ?? [], (a) => nums(a).reduce((s, x) => s + x, 0) / years),
  };
  return {
    fromYear: Number(d.time[0]!.slice(0, 4)),
    toYear: Number(d.time[d.time.length - 1]!.slice(0, 4)),
    meanC,
    hottestMonthMaxC: Math.max(...monthly.max.filter(Number.isFinite)),
    coldestMonthMinC: Math.min(...monthly.min.filter(Number.isFinite)),
    recordMaxC: Math.max(...monthly.record.filter(Number.isFinite)),
    monthly,
    annualRainMm: monthly.rainMm.reduce((s, x) => s + x, 0),
    timezone: j?.timezone ?? null,
    utcOffsetH: typeof j?.utc_offset_seconds === 'number' ? j.utc_offset_seconds / 3600 : null,
  };
}

async function address(lat: number, lon: number) {
  const j = await getJson<{ display_name?: string }>(
    `https://nominatim.openstreetmap.org/reverse?format=json&zoom=14&lat=${lat}&lon=${lon}`,
    { headers: { 'Accept-Language': 'en' } },
  );
  return j?.display_name ?? null;
}

const CATS: [string, (t: Record<string, string>) => boolean][] = [
  ['Trees / woodland', (t) => t.natural === 'tree' || t.natural === 'wood' || t.landuse === 'forest' || t.natural === 'tree_row' || t.natural === 'scrub'],
  ['Water bodies / waterways', (t) => !!t.waterway || t.natural === 'water' || t.landuse === 'reservoir'],
  ['Roads / tracks', (t) => !!t.highway],
  ['Buildings', (t) => !!t.building],
  ['Power lines / poles', (t) => t.power === 'line' || t.power === 'minor_line' || t.power === 'tower' || t.power === 'pole'],
  ['Railway', (t) => !!t.railway],
];

/** OpenStreetMap features inside the plot or within `bufferM` of it. */
async function obstructions(boundary: LngLat[], bufferM = 30): Promise<Obstruction[] | null> {
  const lat0 = boundary.reduce((a, p) => a + p[1], 0) / boundary.length;
  const dLat = bufferM / 110540;
  const dLon = bufferM / (111320 * Math.cos((lat0 * Math.PI) / 180));
  const s = Math.min(...boundary.map((p) => p[1])) - dLat;
  const n = Math.max(...boundary.map((p) => p[1])) + dLat;
  const w = Math.min(...boundary.map((p) => p[0])) - dLon;
  const e = Math.max(...boundary.map((p) => p[0])) + dLon;
  const bb = `${s},${w},${n},${e}`;
  const q = `[out:json][timeout:20];(
    node["natural"="tree"](${bb}); way["natural"~"wood|tree_row|scrub|water"](${bb}); way["landuse"~"forest|reservoir"](${bb});
    way["waterway"](${bb}); way["highway"](${bb}); way["building"](${bb});
    way["power"~"line|minor_line"](${bb}); node["power"~"tower|pole"](${bb}); way["railway"](${bb});
  );out tags;`;
  // public Overpass servers are often busy: ask three at once, take the first answer
  type R = { elements?: { tags?: Record<string, string> }[] };
  const servers = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
  const j = await new Promise<R | null>((resolve) => {
    let left = servers.length;
    for (const u of servers)
      getJson<R>(`${u}?data=${encodeURIComponent(q)}`, undefined, 15000).then((r) => {
        if (r?.elements) resolve(r);
        else if (--left === 0) resolve(null);
      });
  });
  if (!j?.elements) return null;
  const out: Obstruction[] = [];
  for (const [kind, test] of CATS) {
    const hits = j.elements.filter((el) => el.tags && test(el.tags));
    if (!hits.length) continue;
    const names = [...new Set(hits.map((h) => h.tags!.name).filter((x): x is string => !!x))].slice(0, 3);
    out.push({ kind, count: hits.length, names });
  }
  return out;
}

export async function siteInfo(centre: LngLat, boundary: LngLat[]): Promise<SiteInfo> {
  const [lon, lat] = centre;
  const [el, cl, ad, ob] = await Promise.all([elevation(lat, lon), climate(lat, lon), address(lat, lon), obstructions(boundary)]);
  return { elevationM: el, climate: cl, address: ad, obstructions: ob };
}

/**
 * Climate and elevation for the Auxiliary analysis, cached in this browser per site centre so the
 * designer can fetch them during the run on the map and the analysis tab opens on the results.
 */
export async function auxSiteData(lat: number, lon: number): Promise<{ climate: SiteInfo['climate']; elevationM: number | null }> {
  const key = `unitysyst/aux-site2:${lat.toFixed(3)},${lon.toFixed(3)}`;
  try {
    const hit = localStorage.getItem(key);
    if (hit) return JSON.parse(hit);
  } catch {
    /* no storage: fetch */
  }
  const [c, e] = await Promise.all([climate(lat, lon), elevation(lat, lon)]);
  const out = { climate: c, elevationM: e };
  try {
    if (c) localStorage.setItem(key, JSON.stringify(out));
  } catch {
    /* not cached */
  }
  return out;
}
