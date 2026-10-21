/** Open (or bring forward) one of UnitySYST's pop-out tabs, live-linked to this one. */
export type TabView = 'inputs' | 'cables' | 'sections' | 'transformers';
const NAME: Record<TabView, string> = { inputs: 'Inputs', cables: 'Cable layout', sections: 'Section view', transformers: 'Transformer view' };

export function openTab(view: TabView) {
  const w = window.open(`${location.pathname}?view=${view}`, `unityess-${view}`);
  if (w) w.focus();
  else alert(`The browser blocked the ${NAME[view]} tab. Allow pop-ups for localhost and try again.`);
}
