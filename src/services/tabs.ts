/** Open (or bring forward) one of UnitySYST's pop-out tabs, live-linked to this one. */
export type TabView = 'inputs' | 'cables' | 'sections' | 'transformers' | 'aux' | 'grid';
const NAME: Record<TabView, string> = { inputs: 'Inputs', cables: 'Cable layout', sections: 'Section view', transformers: 'Transformer view', aux: 'Auxiliary analysis', grid: 'Grid behaviour' };

export function openTab(view: TabView, quiet = false): boolean {
  const w = window.open(`${location.pathname}?view=${view}`, `unityess-${view}`);
  if (w) w.focus();
  else if (!quiet) alert(`The browser blocked the ${NAME[view]} tab. Allow pop-ups for localhost and try again.`);
  return !!w;
}
