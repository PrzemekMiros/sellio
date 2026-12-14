export function tableSkeletonRowCount() {
  if (typeof window === 'undefined') return 12;
  return Math.max(8, Math.ceil((window.innerHeight - 260) / 65) + 1);
}
