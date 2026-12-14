import { useEffect, useState } from 'react';
import { Alert, Button, Form, Input, List, Modal, Progress, Space, Tag, Typography } from 'antd';
import AdminAntProvider from '../ui/AdminAntProvider';

type BulkResult = { state?: 'success' | 'error'; text: string };
type BulkState = {
  summary: string;
  prompt: string;
  promptDisabled: boolean;
  status: string;
  count: string;
  progress: number;
  max: number;
  empty: boolean;
  results: BulkResult[];
  startDisabled: boolean;
  stopDisabled: boolean;
  running: boolean;
};

const initialState: BulkState = {
  summary: '', prompt: '', promptDisabled: true, status: '', count: '0 / 0', progress: 0, max: 1,
  empty: true, results: [], startDisabled: true, stopDisabled: true, running: false,
};

function dispatch(name: string, detail?: unknown) {
  window.dispatchEvent(new CustomEvent(`bulk-ai:${name}`, { detail }));
}

export default function BulkAIDescriptionModal() {
  return <AdminAntProvider><BulkAIDescriptionModalContent /></AdminAntProvider>;
}

function BulkAIDescriptionModalContent() {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState(initialState);

  useEffect(() => {
    const handleOpen = (event: Event) => {
      setState({ ...initialState, ...(event as CustomEvent<Partial<BulkState>>).detail });
      setOpen(true);
    };
    const handleUpdate = (event: Event) => setState(current => ({ ...current, ...(event as CustomEvent<Partial<BulkState>>).detail }));
    const handleClose = () => setOpen(false);
    window.addEventListener('bulk-ai:open', handleOpen);
    window.addEventListener('bulk-ai:update', handleUpdate);
    window.addEventListener('bulk-ai:close', handleClose);
    return () => {
      window.removeEventListener('bulk-ai:open', handleOpen);
      window.removeEventListener('bulk-ai:update', handleUpdate);
      window.removeEventListener('bulk-ai:close', handleClose);
    };
  }, []);

  return <Modal
    open={open}
    title={<div><Typography.Title level={3} style={{ margin: 0 }}>Generuj opisy z AI</Typography.Title><Typography.Text type="secondary">{state.summary}</Typography.Text></div>}
    width={980}
    centered
    getContainer={() => document.querySelector<HTMLElement>('.page-shell') || document.body}
    wrapClassName="bulk-ai-modal-wrap"
    className="bulk-ai-modal"
    onCancel={() => dispatch('close-request')}
    closable
    maskClosable={!state.running}
    footer={<Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
      <Button danger={!state.running} disabled={state.stopDisabled} onClick={() => dispatch('stop')}>Zatrzymaj po bieżącym produkcie</Button>
      <Button type="primary" disabled={state.startDisabled} onClick={() => dispatch('start', { prompt: state.prompt })}>Generuj i zapisz opisy</Button>
    </Space>}
  >
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <Alert type="warning" showIcon message="Opisy zostaną zastąpione" description="Nowe treści zastąpią krótki i pełny opis zaznaczonych produktów w katalogu Sellnexo. Generowanie może zużywać płatne tokeny." />
      <Form layout="vertical">
        <Form.Item label="Prompt dla zaznaczonych produktów" extra={<span>Ten sam prompt zostanie użyty dla każdego produktu, wraz z jego danymi. Zmiany dotyczą tylko tej partii i nie zmieniają <a href="/admin/model-opisow-ai">konfiguracji AI</a>. Puste pole użyje zapisanego promptu.</span>}>
          <Input.TextArea id="bulk-ai-prompt" value={state.prompt} disabled={state.promptDisabled || state.running} rows={7} maxLength={20000} showCount placeholder="Np. pisz językiem korzyści, stosuj krótkie akapity i nie dodawaj niepotwierdzonych informacji." onChange={event => setState(current => ({ ...current, prompt: event.target.value }))} />
        </Form.Item>
      </Form>
      <section aria-label="Postęp generowania">
        <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 8 }} align="start">
          <Typography.Text type={state.status.startsWith('Błąd') ? 'danger' : 'secondary'} role="status" aria-live="polite">{state.status}</Typography.Text>
          <Tag>{state.count}</Tag>
        </Space>
        <Progress percent={state.max ? Math.round((state.progress / state.max) * 100) : 0} showInfo={false} />
        {state.empty && <Typography.Paragraph type="secondary" style={{ margin: '12px 0 0' }}>Po rozpoczęciu pojawią się tutaj wyniki generowania i zapisu.</Typography.Paragraph>}
        {!state.empty && <List size="small" dataSource={state.results} renderItem={item => <List.Item><Typography.Text type={item.state === 'error' ? 'danger' : undefined}>{item.text}</Typography.Text></List.Item>} />}
      </section>
    </Space>
  </Modal>;
}
