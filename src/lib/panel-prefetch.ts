export function prefetchPanelAssets(sidebar: HTMLElement) {
  const manifest = document.body.dataset.panelAssets;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (!manifest || connection?.saveData || /2g/.test(connection?.effectiveType ?? '')) return;
  const assets: Record<string, string[]> = JSON.parse(manifest);
  const visited = new Set<string>();
  const route = (path: string) => path.replace(/^\/(?:admin|demo)\//, '').replace(/\/$/, '');
  const current = route(location.pathname);
  let timer: number;
  const cancel = () => window.clearTimeout(timer);
  const schedule = (event: Event) => {
    cancel();
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
    if (!link || link.origin !== location.origin || visited.size >= 2) return;
    const key = route(link.pathname);
    if (key === current || !Object.hasOwn(assets, key) || visited.has(key)) return;
    timer = window.setTimeout(() => {
      visited.add(key);
      for (const href of assets[key]) {
        if (document.querySelector('link[href="' + href + '"]') || performance.getEntriesByName(location.origin + href).length) continue;
        const hint = document.createElement('link');
        hint.rel = 'prefetch';
        hint.href = href;
        document.head.append(hint);
      }
    }, 140);
  };
  sidebar.addEventListener('pointerover', schedule);
  sidebar.addEventListener('pointerout', cancel);
  sidebar.addEventListener('focusin', schedule);
  sidebar.addEventListener('focusout', cancel);
}
