/**
 * Project file = `unityess.layout/1` with optional keys added (the skill's
 * app blueprint: extend, never fork). `equipment` holds every placed item
 * (generated blocks and added components).
 */
import { useProject } from '../store/project';

export function exportProject(): void {
  const s = useProject.getState();
  const doc = {
    schema: 'unityess.layout/1',
    project: { name: s.projectName, customer: s.customer, contact: s.contact },
    // Placed items in metres around `site.origin_lnglat` (x east, y north); rot in degrees anticlockwise.
    equipment: s.items,
    site: {
      boundary_lnglat: s.boundaryClosed ? s.boundary : [],
      view: s.view,
      origin_lnglat: s.origin,
      photo: s.photo ? { name: s.photo.name, w: s.photo.w, h: s.photo.h, placement: s.photo.placement } : null,
    },
    sizing: {
      family: s.family, product: s.skuKey, required_mwh: s.requiredMwh, power_mw: s.powerMw, basis: s.basis,
      coupling: s.coupling, cabinets_per_group: s.groupSize,
    },
    rules: { preset: s.presetId, ...s.rules },
    _note: 'UnitySYST (UnityESS site designer) sandbox S1. Indicative only. The photo image is not embedded.',
  };
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(s.projectName || 'site').replace(/[^\w.-]+/g, '_')}.layout.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export async function importProject(file: File): Promise<void> {
  const doc = JSON.parse(await file.text());
  if (doc.schema !== 'unityess.layout/1') throw new Error('Not a unityess.layout/1 file');
  const s = useProject.getState();
  const b = doc.site?.boundary_lnglat ?? [];
  const { preset, ...rules } = doc.rules ?? {};
  s.set({
    projectName: doc.project?.name ?? 'Imported site',
    customer: doc.project?.customer ?? '',
    contact: doc.project?.contact ?? s.contact,
    boundary: b,
    boundaryClosed: b.length >= 3,
    family: doc.sizing?.family ?? s.family,
    skuKey: doc.sizing?.product ?? s.skuKey,
    requiredMwh: doc.sizing?.required_mwh ?? s.requiredMwh,
    powerMw: doc.sizing?.power_mw ?? null,
    basis: doc.sizing?.basis ?? 'delivered',
    coupling: doc.sizing?.coupling ?? '1:1',
    groupSize: doc.sizing?.cabinets_per_group ?? 6,
    items: Array.isArray(doc.equipment) ? doc.equipment : [],
    origin: doc.site?.origin_lnglat ?? null,
    options: [],
    optionId: null,
    selected: null,
    multi: [],
    presetId: preset ?? 'custom',
    rules: { ...s.rules, ...rules },
    mode: 'idle',
  });
  if (doc.site?.view) s.fly(doc.site.view.center, doc.site.view.zoom);
}
