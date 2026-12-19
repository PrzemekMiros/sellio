import type { OrderRow } from '../components/orders/OrderCells';

type Details = OrderRow & { onSave: (status: string) => Promise<string>; onClose: () => void };
type State = { open: boolean; details: Details | null };
const initial: State = { open: false, details: null };
let state = initial;
const listeners = new Set<() => void>();
const publish = (next: State) => { state = next; listeners.forEach(listener => listener()); };

export const orderDetails = {
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  snapshot: () => state,
  serverSnapshot: () => initial,
  open(details: Details) { publish({ open: true, details }); },
  refresh(order: Record<string, any>) {
    if (state.details?.order === order) publish({ ...state, details: { ...state.details, order } });
  },
  close() { state.details?.onClose(); publish({ ...state, open: false }); },
};
