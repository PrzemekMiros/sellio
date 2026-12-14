import { initCatalogTable } from './table';
import { initCatalogEditor } from './editor';

export function initDesignCatalog() {
  const root=document.querySelector<HTMLElement>('[data-design-catalog]');
  if (!root || root.dataset.initialized) return;
  root.dataset.initialized='true';
  const catalogTabs=Array.from(root.querySelectorAll<HTMLAnchorElement>('.ds-catalog-nav [role=tab]'));
  const catalogSections=catalogTabs.map(tab => root.querySelector<HTMLElement>(tab.getAttribute('href') || '')).filter((section): section is HTMLElement => !!section);
  const selectCatalogTab=(tab: HTMLAnchorElement, updateHash=true) => {
    catalogTabs.forEach(item => { const active=item===tab; item.setAttribute('aria-selected',String(active)); item.tabIndex=active ? 0 : -1; });
    catalogSections.forEach(section => { section.hidden=section.id !== tab.getAttribute('aria-controls'); });
    if (updateHash) history.replaceState(null,'',tab.hash);
  };
  catalogTabs.forEach((tab,index) => {
    tab.addEventListener('click',event => { event.preventDefault(); selectCatalogTab(tab); });
    tab.addEventListener('keydown',event => {
      const next=event.key==='ArrowRight' ? (index+1)%catalogTabs.length : event.key==='ArrowLeft' ? (index-1+catalogTabs.length)%catalogTabs.length : event.key==='Home' ? 0 : event.key==='End' ? catalogTabs.length-1 : -1;
      if (next<0) return; event.preventDefault(); selectCatalogTab(catalogTabs[next]); catalogTabs[next].focus();
    });
  });
  const initialTab=catalogTabs.find(tab => tab.hash===location.hash) || catalogTabs[0];
  if (initialTab) selectCatalogTab(initialTab,false);
  root.addEventListener('submit',event => {
    // Prevent implicit Enter submissions in all preview-only forms.
    if ((event.target as HTMLFormElement).method !== 'dialog') event.preventDefault();
  });
  const toast=root.querySelector<HTMLElement>('[data-ds-toast]')!;
  let timer: ReturnType<typeof setTimeout>;
  const notify=(message: string) => {
    clearTimeout(timer); toast.textContent=message;
    timer=setTimeout(() => { toast.textContent=''; },7000);
  };
  root.querySelectorAll<HTMLDialogElement>('dialog').forEach(dialog => {
    dialog.addEventListener('click',event => {
      if ((event.target as Element).closest('[data-ds-close]')) dialog.close('cancel');
    });
  });
  root.addEventListener('click',event => {
    const target=(event.target as Element).closest<HTMLElement>('[data-ds-message],[data-ds-open]');
    if (!target) return;
    if (target.dataset.dsMessage) {
      notify(target.dataset.dsMessage);
      const popover=target.closest<HTMLElement>('[popover]');
      if (popover?.matches(':popover-open')) popover.hidePopover();
    }
    if (target.dataset.dsOpen) {
      const dialog=root.querySelector<HTMLDialogElement>(`#${target.dataset.dsOpen}`);
      if (!dialog) return;
      dialog.querySelector<HTMLFormElement>('form')?.reset();
      dialog.returnValue='';
      if (dialog.id==='ds-confirm') root.querySelector<HTMLButtonElement>('[data-ds-confirm-submit]')!.disabled=true;
      dialog.showModal();
    }
  });
  root.querySelectorAll<HTMLElement>('[data-ds-tabs]').forEach(group => {
    const tabs=Array.from(group.querySelectorAll<HTMLButtonElement>('[role=tab]'));
    const select=(tab: HTMLButtonElement) => {
      tabs.forEach(item => {
        const active=item===tab;
        item.setAttribute('aria-selected',String(active)); item.tabIndex=active ? 0 : -1;
        group.querySelector<HTMLElement>(`#${item.getAttribute('aria-controls')}`)!.hidden=!active;
      });
      tab.focus();
    };
    tabs.forEach((tab,index) => {
      tab.addEventListener('click',() => select(tab));
      tab.addEventListener('keydown',event => {
        const next=event.key==='ArrowRight' ? (index+1)%tabs.length : event.key==='ArrowLeft' ? (index-1+tabs.length)%tabs.length : event.key==='Home' ? 0 : event.key==='End' ? tabs.length-1 : -1;
        if (next<0) return; event.preventDefault(); select(tabs[next]);
      });
    });
  });
  root.querySelector<HTMLFormElement>('[data-ds-form]')?.addEventListener('submit',event => {
    event.preventDefault(); root.querySelector('[data-ds-form-status]')!.textContent='Formularz poprawny. To przykład — nic nie zostało wysłane.';
  });
  root.querySelector<HTMLFormElement>('[data-ds-connection-form]')?.addEventListener('submit',event => {
    event.preventDefault(); root.querySelector<HTMLDialogElement>('#ds-connection')?.close(); notify('Formularz poprawny. Połączenie nie zostało zapisane.');
  });
  const confirmCheck=root.querySelector<HTMLInputElement>('[data-ds-confirm-check]');
  confirmCheck?.addEventListener('change',() => { const submit=root.querySelector<HTMLButtonElement>('[data-ds-confirm-submit]'); if (submit) submit.disabled=!confirmCheck.checked; });
  root.querySelector<HTMLDialogElement>('#ds-confirm')?.addEventListener('close',event => {
    if ((event.target as HTMLDialogElement).returnValue==='confirm') notify('Potwierdzono operację demonstracyjną. Żadne dane nie zostały usunięte.');
  });
  root.querySelectorAll<HTMLInputElement>('[data-ds-file]').forEach(input => input.addEventListener('change',() => {
    input.parentElement!.querySelector('[data-ds-file-name]')!.textContent=input.files?.[0] ? `Wybrano: ${input.files[0].name}. Plik nie jest wysyłany.` : 'Nie wybrano pliku.';
  }));
  if (root.querySelector('[data-ds-table]')) initCatalogTable(root,notify);
  if (root.querySelector('[data-ds-editor]')) initCatalogEditor(root);
  root.querySelectorAll<HTMLButtonElement>('[data-ds-offer-status] button').forEach(button => button.addEventListener('click',() => {
    root.querySelectorAll('[data-ds-offer-status] button').forEach(item => item.setAttribute('aria-pressed',String(item===button)));
    root.querySelector('[data-ds-offer-feedback]')!.textContent=`Przykład filtra statusów: ${button.childNodes[0].textContent}. Bez pobierania danych Allegro.`;
  }));
}
