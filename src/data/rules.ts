/**
 * Spacing / clearance rule sets. Every value carries its source so the UI can
 * show where it came from. All values are screening (indicative) — the final
 * design follows the fire design, UL 9540A data and the local authority.
 */
export interface RuleDef {
  key: RuleKey;
  label: string;
  unit: string;
  source: string;
  confirmed: boolean; // false = placeholder awaiting Aditya's sign-off
}

export type RuleKey =
  | 'boundary_setback_m'
  | 'battery_gap_container_m'
  | 'battery_gap_cabinet_m'
  | 'cabinet_front_clear_m'
  | 'cabinet_back_clear_m'
  | 'cabinet_side_gap_m'
  | 'trf_to_battery_m'
  | 'trf_to_battery_with_wall_m'
  | 'trf_to_trf_m'
  | 'road_min_width_m'
  | 'road_container_width_m'
  | 'lt_front_clearance_m'
  | 'battery_to_pcs_m'
  | 'exposure_m'
  | 'perimeter_road_gap_m';

export type RuleValues = Record<RuleKey, number>;

const SKILL = 'unityess-3d-layout · validate.py DEFAULT_RULES (04.10.26)';

export const RULE_DEFS: RuleDef[] = [
  { key: 'boundary_setback_m', label: 'Setback from plot boundary', unit: 'm', confirmed: true,
    source: 'NFPA 855:2023 §9.5.2.6.1: 3 m to lot lines (skill nfpa_exposure_m)' },
  { key: 'battery_gap_container_m', label: 'Container ↔ container gap', unit: 'm', confirmed: true, source: SKILL },
  { key: 'battery_gap_cabinet_m', label: 'Cabinet ↔ cabinet gap (in a row)', unit: 'm', confirmed: true,
    source: 'Aqua 4 user manual §3.1.3 (≥ 1200 mm maintenance side), as drawn in the skill example aqua_ci_6x261_lt' },
  { key: 'battery_to_pcs_m', label: 'Container fan end ↔ PCS', unit: 'm', confirmed: true,
    source: 'Skill example suryalata_option2_piers.json (2.0 m each side of the PCSHV 2500)' },
  { key: 'exposure_m', label: 'Battery ↔ buildings / substation / parking', unit: 'm', confirmed: true,
    source: 'NFPA 855:2023 §9.5.2.6.1 near exposures (skill nfpa_exposure_m)' },
  { key: 'cabinet_front_clear_m', label: 'Cabinet front clearance / aisle', unit: 'm', confirmed: true,
    source: 'Aqua 4 user manual §3.1.2 (front ≥ 2000 mm), via products.json' },
  { key: 'cabinet_back_clear_m', label: 'Aqua 4 rear clearance', unit: 'm', confirmed: true, source: 'Aditya, 19.12.26 (Aqua 4: ≥ 1.2 m behind)' },
  { key: 'cabinet_side_gap_m', label: 'Aqua 4 side gap (side by side)', unit: 'm', confirmed: true, source: 'Aditya, 19.12.26 (Aqua 4: ≥ 0.3 m at the sides)' },
  { key: 'trf_to_battery_m', label: 'Transformer ↔ battery (no fire wall)', unit: 'm', confirmed: true, source: SKILL },
  { key: 'trf_to_battery_with_wall_m', label: 'Transformer ↔ battery (with fire wall)', unit: 'm', confirmed: true, source: SKILL },
  { key: 'trf_to_trf_m', label: 'Transformer ↔ transformer', unit: 'm', confirmed: true, source: `${SKILL}; IEC 61936-1, 1–2 kL oil` },
  { key: 'road_min_width_m', label: 'Internal road, minimum', unit: 'm', confirmed: true, source: SKILL },
  { key: 'road_container_width_m', label: 'Road for container crane access', unit: 'm', confirmed: true, source: SKILL },
  { key: 'perimeter_road_gap_m', label: 'Equipment ↔ perimeter road', unit: 'm', confirmed: false,
    source: 'Placeholder 2 m (15.10.26): roads run only around the whole system, never between rows. Awaiting Aditya’s value.' },
  { key: 'lt_front_clearance_m', label: 'LT panel front clearance', unit: 'm', confirmed: true, source: `${SKILL}; CEA safety regs` },
];

export const UNITYESS_STANDARD: RuleValues = {
  boundary_setback_m: 3.0,
  battery_gap_container_m: 3.0,
  battery_gap_cabinet_m: 1.2,
  cabinet_front_clear_m: 2.0,
  cabinet_back_clear_m: 1.2,
  cabinet_side_gap_m: 0.3,
  trf_to_battery_m: 7.5,
  trf_to_battery_with_wall_m: 3.0,
  trf_to_trf_m: 3.0,
  road_min_width_m: 4.0,
  road_container_width_m: 6.0,
  lt_front_clearance_m: 1.0,
  battery_to_pcs_m: 2.0,
  exposure_m: 3.0,
  perimeter_road_gap_m: 2.0,
};

export interface RulePreset {
  id: string;
  label: string;
  values: RuleValues;
  note: string;
}

export const PRESETS: RulePreset[] = [
  { id: 'unityess', label: 'UnityESS standard', values: UNITYESS_STANDARD,
    note: 'From the unityess-3d-layout skill (validate.py + NFPA 855 notes + Aqua 4 manual).' },
  {
    id: 'restack',
    label: 'RE STACK reference',
    // Observed public defaults (REA static read, 13.10.26 — docs/RESTACK_FINDINGS.md).
    // RE STACK models no fire separation or setback; keys it has no value for keep the UnityESS figure.
    values: {
      ...UNITYESS_STANDARD,
      boundary_setback_m: 0, // settings.boundary_offset default 0
      battery_gap_container_m: 1.5, // block preset row gap 1.5 m (column gap 0: paired containers touch)
      road_container_width_m: 10.1, // tour screenshot: road width 10.1 m
    },
    note: 'Observed RE STACK defaults: 1.5 m row gap, 0 m boundary offset, 10.1 m roads. No fire rules; others fall back to UnityESS.',
  },
];
