import { useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Modal, Typography } from 'antd';
import AdminAntProvider from '../ui/AdminAntProvider';

type Options = { title: string; description: string };
let active = false;

function Confirmation({ title, description, finish }: Options & { finish: (confirmed: boolean) => void }) {
  const [open, setOpen] = useState(true);
  const confirmed = useRef(false);
  const measure = () => {
    const rect = document.querySelector('.page-shell')?.getBoundingClientRect();
    return {
      left: Math.max(0, rect?.left ?? 0),
      right: Math.max(0, document.documentElement.clientWidth - (rect?.right ?? document.documentElement.clientWidth)),
      top: Math.max(0, rect?.top ?? 0),
      bottom: Math.max(0, window.innerHeight - (rect?.bottom ?? window.innerHeight)),
      width: 'auto',
    };
  };
  const [bounds, setBounds] = useState(measure);
  useLayoutEffect(() => {
    const update = () => setBounds(measure());
    const observer = new ResizeObserver(update);
    const shell = document.querySelector('.page-shell');
    if (shell) observer.observe(shell);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => { observer.disconnect(); window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); };
  }, []);
  return <AdminAntProvider><Modal open={open} centered width={560}
    title="Usunąć z katalogu Sellio?" styles={{ wrapper: bounds, body: { overflowWrap: 'anywhere' } }}
    okText="Usuń z katalogu" cancelText="Anuluj" okButtonProps={{ danger: true }} cancelButtonProps={{ autoFocus: true }}
    maskClosable={false} onCancel={() => setOpen(false)}
    onOk={() => { confirmed.current = true; setOpen(false); }} afterClose={() => finish(confirmed.current)}>
    <Typography.Paragraph strong>{title}</Typography.Paragraph>
    <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>{description}</Typography.Paragraph>
  </Modal></AdminAntProvider>;
}

export function confirmProductDeletion(options: Options): Promise<boolean> {
  if (active) return Promise.resolve(false);
  active = true;
  const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  return new Promise(resolve => {
    root.render(<Confirmation {...options} finish={confirmed => {
      queueMicrotask(() => {
        root.unmount(); host.remove(); active = false;
        if (trigger?.isConnected) trigger.focus({ preventScroll: true });
        resolve(confirmed);
      });
    }} />);
  });
}
