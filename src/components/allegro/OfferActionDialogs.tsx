import { useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Input, Modal, type InputRef } from 'antd';
import AdminAntProvider from '../ui/AdminAntProvider';

type Options = { kind: 'source'; sku: string } | { kind: 'update'; count: number };

function OfferActionDialog({ options, finish }: { options: Options; finish: (value: string | null) => void }) {
  const [open, setOpen] = useState(true);
  const [sku, setSku] = useState(options.kind === 'source' ? options.sku : '');
  const answer = useRef<string | null>(null);
  const input = useRef<InputRef>(null);
  const measure = () => {
    const rect = document.querySelector('.page-shell')?.getBoundingClientRect();
    return { left: Math.max(0, rect?.left ?? 0), right: Math.max(0, document.documentElement.clientWidth - (rect?.right ?? document.documentElement.clientWidth)), width: 'auto' };
  };
  const [bounds, setBounds] = useState(measure);
  useLayoutEffect(() => {
    const shell = document.querySelector('.page-shell');
    const update = () => setBounds(measure());
    const observer = new ResizeObserver(update);
    if (shell) observer.observe(shell);
    window.addEventListener('resize', update);
    return () => { observer.disconnect(); window.removeEventListener('resize', update); };
  }, []);
  const close = (value: string | null) => { answer.current = value; setOpen(false); };
  const submit = () => {
    if (options.kind === 'source' && !sku.trim()) return;
    close(options.kind === 'source' ? sku.trim() : 'confirmed');
  };
  return <AdminAntProvider><Modal
    open={open} centered width={560} styles={{ wrapper: { ...bounds, alignItems: 'center' } }}
    title={options.kind === 'source' ? 'Powiąż z produktem Sellnexo' : 'Zaktualizować oferty na Allegro?'}
    okText={options.kind === 'source' ? 'Zapisz powiązanie' : 'Aktualizuj opis i zdjęcia'}
    cancelText="Anuluj" maskClosable={false}
    okButtonProps={{ disabled: options.kind === 'source' && !sku.trim() }}
    onOk={submit} onCancel={() => close(null)}
    afterOpenChange={visible => { if (visible) input.current?.focus({ cursor: 'all' }); }}
    afterClose={() => finish(answer.current)}
  >
    {options.kind === 'source' ? <>
      <p style={{ marginBottom: 16 }}>Wpisz dokładne SKU produktu Sellnexo, który odpowiada tej ofercie. Powiązanie zostanie zapisane tylko wtedy, gdy SKU wskazuje jeden produkt.</p>
      <label htmlFor="offer-source-sku" style={{ display: 'block', marginBottom: 8 }}>SKU produktu</label>
      <Input ref={input} id="offer-source-sku" value={sku} maxLength={100}
        onChange={event => setSku(event.target.value)} onPressEnter={submit} />
    </> : <>
      <p style={{ marginBottom: 12 }}>Zaktualizować opis i zdjęcia w {options.count} ofertach na Allegro danymi produktów Sellnexo?</p>
      <p>Obecna treść zostanie zastąpiona. Cena i ilość nie zmienią się.</p>
    </>}
  </Modal></AdminAntProvider>;
}

// The controllers are not React components; keep the dialog and its theme in a short-lived root.
function showDialog(options: Options): Promise<string | null> {
  const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  return new Promise(resolve => {
    root.render(<OfferActionDialog options={options} finish={value => {
      queueMicrotask(() => {
        root.unmount(); host.remove();
        if (trigger?.isConnected) trigger.focus({ preventScroll: true });
        resolve(value);
      });
    }} />);
  });
}

export const promptOfferSource = (sku: string) => showDialog({ kind: 'source', sku });
export const confirmOfferUpdate = async (count: number) => (await showDialog({ kind: 'update', count })) !== null;
