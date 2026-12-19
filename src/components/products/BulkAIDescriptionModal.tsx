import { panelModalWrapper, panelModalDialog, panelModalSlots } from '../ui/panel-modal-layout';
import { useEffect, useState } from 'react';
import { Alert, Button, Form, Input, List, Modal, Progress, Select, Space, Tag, Typography, theme } from 'antd';
import AdminAntProvider from '../ui/AdminAntProvider';

type BulkResult = { state?: 'success' | 'error'; text: string };
type BulkState = {
  summary: string;
  prompt: string;
  defaultPrompt: string;
  prompts: { id: string; name: string; prompt: string }[];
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
  summary: '', prompt: '', defaultPrompt: '', prompts: [], promptDisabled: true, status: '', count: '0 / 0', progress: 0, max: 1,
  empty: true, results: [], startDisabled: true, stopDisabled: true, running: false,
};

function dispatch(name: string, detail?: unknown) {
  window.dispatchEvent(new CustomEvent(`bulk-ai:${name}`, { detail }));
}

export default function BulkAIDescriptionModal() {
  return <AdminAntProvider><BulkAIDescriptionModalContent /></AdminAntProvider>;
}

function BulkAIDescriptionModalContent() {
  const { token } = theme.useToken();
  const [selectedPrompt, setSelectedPrompt] = useState('');
  const [open, setOpen] = useState(false);
  const [state, setState] = useState(initialState);

  useEffect(() => {
    const handleOpen = (event: Event) => {
      setSelectedPrompt('');
      setState({ ...initialState, ...(event as CustomEvent<Partial<BulkState>>).detail });
      setOpen(true);
    };
    const handleUpdate = (event: Event) => setState(current => ({ ...current, ...(event as CustomEvent<Partial<BulkState>>).detail }));
    const handleClose = () => setOpen(false);
    window.addEventListener('bulk-ai:open', handleOpen);
    window.addEventListener('bulk-ai:update', handleUpdate);
    window.addEventListener('bulk-ai:close', handleClose); window.dispatchEvent(new Event('bulk-ai:open:ready'));
    return () => {
      window.removeEventListener('bulk-ai:open', handleOpen);
      window.removeEventListener('bulk-ai:update', handleUpdate);
      window.removeEventListener('bulk-ai:close', handleClose);
    };
  }, []);

  return <Modal
    open={open}
    title={<div><Typography.Text strong style={{ fontSize: token.fontSizeLG }}>Generuj opisy z AI</Typography.Text><div><Typography.Text type="secondary" style={{ fontWeight: 400 }}>{state.summary}</Typography.Text></div></div>}
    styles={{ content: { padding: token.paddingLG }, header: { padding: 0, marginBottom: token.marginLG }, body: { padding: 0 }, footer: { padding: 0, marginTop: token.marginLG } }}
    width={980}
    centered
    getContainer={() => document.querySelector<HTMLElement>('.page-shell') || document.body}
    wrapClassName={`bulk-ai-modal-wrap ${panelModalWrapper}`}
    classNames={panelModalSlots} className={`bulk-ai-modal ${panelModalDialog} !w-[min(980px,100%)]`}
    onCancel={() => dispatch('close-request')}
    closable
    maskClosable={!state.running}
    footer={<Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
      <Button disabled={state.stopDisabled} onClick={() => dispatch('stop')}>Zatrzymaj po bieżącym produkcie</Button>
      <Button type="primary" disabled={state.startDisabled} onClick={() => dispatch('start', { prompt: state.prompt })}>Generuj i zapisz opisy</Button>
    </Space>}
  >
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <Alert type="warning" showIcon message="Opisy zostaną zastąpione" description="Nowe treści zastąpią krótki i pełny opis zaznaczonych produktów w katalogu Sellnexo. Generowanie może zużywać płatne tokeny." />
      <Form layout="vertical">
        <Form.Item label="Wybierz zapisany prompt" htmlFor="bulk-ai-prompt-select">
          <Select id="bulk-ai-prompt-select" size="middle" value={selectedPrompt} disabled={state.promptDisabled || state.running} options={[{ value: '', label: 'Domyślny prompt' }, ...state.prompts.map(item => ({ value: item.id, label: item.name }))]} onChange={value => {
            setSelectedPrompt(value);
            setState(current => ({ ...current, prompt: value ? current.prompts.find(item => item.id === value)?.prompt || '' : current.defaultPrompt }));
          }} />
        </Form.Item>
        <Form.Item label="Prompt dla zaznaczonych produktów" htmlFor="bulk-ai-prompt" style={{ marginBottom: 0 }} extra={<div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 pt-2"><span className="min-w-0 grow basis-64">Ten sam prompt zostanie użyty dla każdego produktu, wraz z jego danymi. Zmiany dotyczą tylko tej partii i nie zmieniają <a href="/admin/model-opisow-ai">konfiguracji AI</a>. Puste pole użyje domyślnego promptu.</span><span id="bulk-ai-prompt-count" className="ml-auto whitespace-nowrap">{state.prompt.length.toLocaleString('pl-PL')} / 20 000 znaków</span></div>}>
          <Input.TextArea id="bulk-ai-prompt" aria-describedby="bulk-ai-prompt-count" value={state.prompt} disabled={state.promptDisabled || state.running} rows={7} maxLength={20000} placeholder="Np. pisz językiem korzyści, stosuj krótkie akapity i nie dodawaj niepotwierdzonych informacji." onChange={event => setState(current => ({ ...current, prompt: event.target.value }))} />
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
