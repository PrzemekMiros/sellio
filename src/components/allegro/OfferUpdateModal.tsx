import { useEffect, useState } from 'react';
import { Alert, Button, List, Modal, Space, Typography, theme } from 'antd';
import AdminAntProvider from '../ui/AdminAntProvider';

type State = { title: string; summary: string; progress: string; results: { text: string; state: string }[] };
const initial: State = { title: 'Aktualizacja ofert', summary: '', progress: '', results: [] };

function Content() {
  const { token } = theme.useToken();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState(initial);
  useEffect(() => {
    const source = document.querySelector<HTMLElement>('[data-update-popup]');
    if (!source) return;
    const sync = () => {
      setOpen(source.dataset.open === 'true');
      const read = (key: string) => source.querySelector<HTMLElement>(`[data-${key}]`);
      const progress = read('update-live-progress');
      setState({ title: read('update-title')?.textContent || initial.title, summary: read('update-summary')?.textContent || '', progress: progress && !progress.hidden ? progress.textContent || '' : '', results: Array.from(source.querySelectorAll<HTMLElement>('[data-update-popup-results] li')).map(row => ({ text: row.textContent || '', state: row.dataset.state || '' })) });
    };
    const show = () => { sync(); setOpen(true); };
    const hide = () => setOpen(false);
    const observer = new MutationObserver(sync);
    observer.observe(source, { childList: true, subtree: true, characterData: true, attributes: true });
    sync();
    window.addEventListener('offer-update:open', show);
    window.addEventListener('offer-update:close', hide); window.dispatchEvent(new Event('offer-update:open:ready'));
    return () => { observer.disconnect(); window.removeEventListener('offer-update:open', show); window.removeEventListener('offer-update:close', hide); };
  }, []);
  const action = (name: string) => document.querySelector<HTMLButtonElement>(`[data-update-${name}]`)?.click();
  return <Modal open={open} title={state.title} onCancel={() => action('dismiss')} width={640} destroyOnHidden
    className="offer-update-ant-modal" getContainer={() => document.body}
    styles={{ content: { maxHeight: `calc(100dvh - ${token.marginLG * 2}px)`, display: 'flex', flexDirection: 'column', overflow: 'hidden' }, header: { flexShrink: 0 }, body: { minHeight: 0, overflowY: 'auto' }, footer: { flexShrink: 0 } }}
    footer={<Space wrap><Button onClick={() => action('details')}>Zobacz szczegóły</Button><Button type="primary" onClick={() => action('dismiss')}>Rozumiem</Button></Space>}>
    <Space direction="vertical" size={token.margin} style={{ width: '100%' }}>
      {state.summary && <Typography.Paragraph style={{ margin: 0 }}>{state.summary}</Typography.Paragraph>}
      {state.progress && <Typography.Text strong role="status" aria-live="polite">{state.progress}</Typography.Text>}
      {!!state.results.length && <List dataSource={state.results} renderItem={item => <List.Item style={{ paddingBlock: 0, paddingInline: 0 }}><Alert style={{ width: '100%', padding: 0 }} showIcon type={item.state === 'error' ? 'error' : item.state === 'done' ? 'success' : item.state === 'unknown' ? 'warning' : 'info'} message={item.text} /></List.Item>} />}
      <Typography.Text type="secondary">Szczegółowe wyniki znajdziesz pod tabelą ofert.</Typography.Text>
    </Space>
  </Modal>;
}

export default function OfferUpdateModal() { return <AdminAntProvider><Content /></AdminAntProvider>; }
