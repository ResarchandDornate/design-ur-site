/**
 * Live link between the designer tab and the pop-out Inputs tab (same browser).
 * Every store change is broadcast as a patch of the fields that changed; the other
 * tab applies it. Tab-local fields (photo object URL, undo stacks, map view,
 * selection, drag state) are never sent.
 */
import { useProject } from '../store/project';

const LOCAL = new Set(['photoUrl', 'past', 'future', 'dragging', 'modelFail', 'view', 'flyTo', 'selected', 'multi', 'spinSeq', 'notice', 'auxRun', 'gridRun']);

type Msg = { t: 'hello' } | { t: 'patch'; patch: Record<string, unknown> };

/** Only the designer tab answers "hello": a stale pop-out must never seed a new tab with old state. */
const isDesigner = () => !new URLSearchParams(location.search).get('view');

export function startTabSync(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const ch = new BroadcastChannel('unityess-site-designer/sync');
  let applying = false;
  const shared = (s: object, prev?: object) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(s)) {
      if (typeof v === 'function' || LOCAL.has(k)) continue;
      if (prev && (prev as Record<string, unknown>)[k] === v) continue;
      out[k] = v;
    }
    return out;
  };
  useProject.subscribe((s, prev) => {
    if (applying) return;
    const patch = shared(s, prev);
    if (Object.keys(patch).length) ch.postMessage({ t: 'patch', patch } satisfies Msg);
  });
  ch.onmessage = (e: MessageEvent<Msg>) => {
    if (e.data.t === 'hello') {
      if (!isDesigner()) return;
      ch.postMessage({ t: 'patch', patch: shared(useProject.getState()) } satisfies Msg);
    } else if (e.data.t === 'patch') {
      applying = true;
      try {
        useProject.setState(e.data.patch);
      } finally {
        applying = false;
      }
    }
  };
  ch.postMessage({ t: 'hello' } satisfies Msg); // ask an open tab for its current state
}
