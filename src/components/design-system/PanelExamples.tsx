import { SettingsCard, SettingsProvider, settingsTextarea, promptItemClasses } from '../ui/SettingsUI';
import { useState } from 'react';
import { Alert, Button, Card, Collapse, Form, Input, Modal, Progress, Select, Space, Tag, Typography } from 'antd';
import { DeleteOutlined, FilterOutlined, LockOutlined, PlusOutlined, ReloadOutlined, SaveOutlined } from '@ant-design/icons';

export function FormExamples() {
  const [saved, setSaved] = useState(false);
  const [prompt, setPrompt] = useState('Korzystaj wyłącznie z danych produktu. Pisz po polsku, stosuj krótkie akapity i nie dodawaj niepotwierdzonych informacji.');
  return <Space direction="vertical" size={24} className="design-ant-full w-full">
    <SettingsProvider account><section className="account-ant grid gap-6 min-w-0"><div className="account-ant-grid grid grid-cols-[repeat(2,_minmax(0,_1fr))] gap-6 [@media(max-width:800px)]:grid-cols-[minmax(0,_1fr)]">
      <SettingsCard account title="Dane konta"><Typography.Paragraph type="secondary">Przykład z ustawień konta. Dane nie są zapisywane.</Typography.Paragraph><Form layout="vertical" requiredMark={false} initialValues={{ email: 'jan@example.com', name: 'Jan Kowalski' }} onFinish={() => setSaved(true)}>
        <Form.Item label="Adres e-mail" name="email"><Input readOnly /></Form.Item>
        <Form.Item label="Imię i nazwisko" name="name" rules={[{ required: true, whitespace: true, min: 2, message: 'Podaj imię i nazwisko (minimum 2 znaki).' }]}><Input /></Form.Item>
        <Button type="primary" htmlType="submit" icon={<SaveOutlined />}>Zapisz dane</Button>
      </Form></SettingsCard>
      <SettingsCard account title="Zmiana hasła"><Typography.Paragraph type="secondary">Pola 48 px, pojedyncza ramka i walidacja formularza.</Typography.Paragraph><Form layout="vertical" requiredMark={false} onFinish={() => setSaved(true)}>
        <Form.Item label="Nowe hasło" name="password" rules={[{ required: true, min: 8, message: 'Hasło musi mieć minimum 8 znaków.' }]}><Input.Password autoComplete="new-password" /></Form.Item>
        <Form.Item label="Powtórz hasło" name="confirm" dependencies={['password']} rules={[{ required: true, message: 'Powtórz nowe hasło.' }, ({ getFieldValue }) => ({ validator: (_, value) => !value || value === getFieldValue('password') ? Promise.resolve() : Promise.reject(new Error('Hasła muszą być takie same.')) })]}><Input.Password autoComplete="new-password" /></Form.Item>
        <Button htmlType="submit" icon={<LockOutlined />}>Zmień hasło</Button>
      </Form></SettingsCard>
    </div></section></SettingsProvider>
    {saved && <Alert showIcon type="success" message="Przykład zatwierdzony — dane konta nie zostały zmienione." />}
    <SettingsProvider><div className="ai-settings-app w-full max-w-[1360px] min-w-0"><SettingsCard prompts className="ai-settings-card ai-prompts-card h-auto" title="Zapisane prompty"><Collapse defaultActiveKey={['prompt']} items={[{ key: 'prompt', classNames: promptItemClasses, label: 'Zawieszenie Tough Dog', children: <Form layout="vertical" className="saved-prompt-fields grid gap-5">
      <Form.Item label="Nazwa promptu"><Input defaultValue="Zawieszenie Tough Dog" /></Form.Item>
      <Form.Item label="Treść promptu"><Input.TextArea classNames={{ textarea: settingsTextarea }} value={prompt} onChange={event => setPrompt(event.target.value)} autoSize={{ minRows: 6, maxRows: 12 }} showCount maxLength={20000} /></Form.Item>
    </Form> }]} /></SettingsCard></div></SettingsProvider>
    <Card title="Wybór roli użytkownika"><div className="team-ant min-w-0"><Form layout="vertical"><Form.Item label="Rola" extra="Administrator może zapraszać użytkowników."><Select defaultValue="member" options={[{ value: 'member', label: 'Współpracownik' }, { value: 'admin', label: 'Administrator' }]} /></Form.Item></Form></div></Card>
  </Space>;
}

export function ButtonExamples() {
  const [feedback, setFeedback] = useState('');
  const demo = () => setFeedback('Przykład działania przycisku. Dane panelu nie zostały zmienione.');
  return <Space direction="vertical" size={24} className="design-ant-full w-full">
    <SettingsProvider account><section className="account-ant grid gap-6 min-w-0"><div className="account-ant-grid grid grid-cols-[repeat(2,_minmax(0,_1fr))] gap-6 [@media(max-width:800px)]:grid-cols-[minmax(0,_1fr)]"><SettingsCard account title="Akcje formularzy"><Form onFinish={demo}><Button type="primary" htmlType="submit" icon={<SaveOutlined />}>Zapisz dane</Button></Form></SettingsCard><SettingsCard account title="Akcja drugorzędna"><Form><Button icon={<LockOutlined />} onClick={demo}>Zmień hasło</Button></Form></SettingsCard></div><SettingsCard account title="Akcja nieodwracalna"><div className="account-ant-danger-footer flex items-center justify-between gap-6 my-[24px_0] pt-5 [@media(max-width:800px)]:flex-col [@media(max-width:800px)]:items-stretch"><Typography.Text>Usuwanie konta</Typography.Text><Button danger icon={<DeleteOutlined />} onClick={demo}>Przejdź do usuwania konta</Button></div></SettingsCard></section></SettingsProvider>
    <Card title="Akcje list i pasków narzędzi"><Space wrap><Button icon={<FilterOutlined />} onClick={demo}>Filtry</Button><Button icon={<ReloadOutlined />} onClick={demo}>Odśwież</Button><Button icon={<PlusOutlined />} onClick={demo}>Dodaj prompt</Button><Button aria-label="Więcej akcji" onClick={demo}>•••</Button><Button type="primary" disabled>Wyślij zaproszenie</Button><Button loading>Zapisywanie…</Button></Space></Card>
    {feedback && <Alert type="info" showIcon message={feedback} />}
  </Space>;
}

export function DialogExamples() {
  const [dialog, setDialog] = useState('');
  return <Card title="Dialogi używane w panelu"><Space wrap><Button icon={<SaveOutlined />} onClick={() => setDialog('save')}>Zapisywanie produktu</Button><Button icon={<DeleteOutlined />} danger onClick={() => setDialog('delete')}>Usuwanie produktu</Button></Space>
    <Modal title={dialog === 'save' ? 'Zapisywanie produktu' : 'Usunąć produkt z katalogu?'} open={!!dialog} centered width={720}
      className="product-save-ant-modal" wrapClassName="product-save-ant-modal-wrap" getContainer={() => document.querySelector<HTMLElement>('.page-shell') || document.body}
      onCancel={() => setDialog('')} footer={<Space>{dialog === 'delete' && <Button onClick={() => setDialog('')}>Anuluj</Button>}<Button type="primary" danger={dialog === 'delete'} onClick={() => setDialog('')}>{dialog === 'save' ? 'Gotowe' : 'Usuń produkt'}</Button></Space>}>
      {dialog === 'save' ? <Space direction="vertical" size={24} className="design-ant-full w-full"><Typography.Text type="secondary">Produkt: Donica tarasowa z włókna szklanego</Typography.Text><div><Typography.Text>Zapis zakończony.</Typography.Text><Progress percent={100} showInfo={false} /></div><Alert showIcon type="success" message="Przykład potwierdzenia zapisu w katalogu Sellnexo." /></Space> : <Alert showIcon type="warning" message="Produkt zostanie usunięty z katalogu" description="To demonstracja potwierdzenia. Żaden produkt nie zostanie usunięty." />}
    </Modal>
  </Card>;
}

export function StatusExamples() {
  return <Card title="Statusy i komunikaty panelu"><Space direction="vertical" size={24} className="design-ant-full w-full">
    <Space wrap><Tag color="success">Opublikowany</Tag><Tag>Szkic</Tag><Tag color="success">Aktywny</Tag><Tag color="warning">Zaproszony</Tag><Tag color="orange">Właściciel</Tag></Space>
    <Alert showIcon type="success" message="Dane konta zostały zapisane." />
    <Alert showIcon type="warning" message="Opisy zostaną zastąpione" description="Nowe treści zastąpią krótki i pełny opis zaznaczonych produktów w katalogu Sellnexo. Generowanie może zużywać płatne tokeny." />
    <Alert showIcon type="error" message="Nie udało się zapisać zmian." />
    <Alert showIcon type="info" message="To wersja demonstracyjna. Dane nie są zapisywane." />
    <div><Typography.Text>Generowanie opisów: 18 / 25</Typography.Text><Progress percent={72} status="active" /></div>
    <Typography.Text type="secondary">Skeleton listy produktów i brak wyników sprawdzisz w zakładce Tabela, zmieniając „Stan tabeli”.</Typography.Text>
  </Space></Card>;
}
