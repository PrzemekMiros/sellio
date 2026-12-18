import type { ClientDirective } from 'astro';

/** Load dialog code only on demand; replay events after React installs listeners. */
const eventDirective: ClientDirective = (load, options, element) => {
  const events = String(options.value).split(',');
  const opening = events[0];
  let pending: { name: string; detail: unknown }[] = [];
  let loading = false;
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  const ready = () => {
    events.forEach(name => window.removeEventListener(name, capture));
    window.removeEventListener(`${opening}:ready`, ready);
    status.remove();
    const queued = pending;
    pending = [];
    queued.forEach(event => window.dispatchEvent(new CustomEvent(event.name, { detail: event.detail })));
  };
  const capture = (event: Event) => {
    if (!loading && event.type !== opening) return;
    pending.push({ name: event.type, detail: (event as CustomEvent).detail });
    if (loading) return;
    loading = true;
    status.textContent = 'Wczytywanie okna…';
    element.after(status);
    void load().then(hydrate => hydrate()).catch(() => {
      loading = false;
      pending = [];
      status.textContent = 'Nie udało się wczytać okna. Kliknij ponownie, aby spróbować jeszcze raz.';
    });
  };
  window.addEventListener(`${opening}:ready`, ready);
  events.forEach(name => window.addEventListener(name, capture));
};
export default eventDirective;
