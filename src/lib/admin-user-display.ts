export type UserDisplay = { name: string; initials: string; avatar?: string };
const initial: UserDisplay = { name: 'Moja przestrzeń', initials: 'PM' };
let current = initial;
const listeners = new Set<() => void>();
export const getServerUserDisplay = () => initial;
export const getUserDisplay = () => current;
export const subscribeUserDisplay = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
/** Display-only state; never stores session credentials or mutates React-owned DOM. */
export function updateUserDisplay(value: Partial<UserDisplay>) {
  if (typeof window === 'undefined') return;
  current = { ...current, ...value };
  for (const listener of listeners) listener();
}
