import type { ReactNode } from 'react';

export default function CatalogFiltersLayout({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-3 border-b border-[var(--border)] px-3 py-3 md:grid-cols-2 xl:grid-cols-[minmax(0,2.4fr)_minmax(0,1.55fr)_minmax(0,1fr)_minmax(0,1fr)]" data-products-filters>{children}</div>;
}
