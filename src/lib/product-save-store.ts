type SaveState = { open: boolean; name: string; phase: 'saving' | 'done' | 'error'; error?: string; warning?: string };
const initial: SaveState = { open: false, name: '', phase: 'saving' };
let state = initial;
const listeners = new Set<() => void>();
const update = (next: SaveState) => { state = next; listeners.forEach(listener => listener()); };
export const productSave = {
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  snapshot: () => state,
  serverSnapshot: () => initial,
  start(name: string) { update({ open: true, name, phase: 'saving' }); },
  finish(name: string, error?: string, warning?: string) { update({ open: true, name, phase: error ? 'error' : 'done', error, warning }); },
  close() { if (state.phase !== 'saving') update({ ...state, open: false }); },
};
