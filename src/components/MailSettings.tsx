import { useEffect, useState } from 'react';
import { Alert, Button, Flex, Form, Input, Popconfirm, Select, Spin, Tag, Typography } from 'antd';
import { MailOutlined } from '@ant-design/icons';
import { SettingsCard } from './ui/SettingsUI';
import { mail } from '../lib/mail-client';
import { providers, type MailConfig, type Provider } from '../lib/mail-providers';
import { isDemo, isLocalPreview } from '../lib/auth';

const defaults = { provider: 'custom', imapPort: 993, smtpPort: 465 };
const required = { required: true, message: 'Uzupełnij pole.' };
export default function MailSettings() {
  const [form] = Form.useForm<MailConfig & { password?: string }>();
  const [current, setCurrent] = useState<MailConfig | null>();
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; message: string }>();
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    let active = true;
    setPreview(isLocalPreview());
    mail.config().then(value => {
      if (!active) return;
      setCurrent(value);
      if (value) form.setFieldsValue(value);
    }).catch(error => {
      if (!active) return;
      if ((error as Error & { mailboxNeedsReconfiguration?: boolean }).mailboxNeedsReconfiguration) setCurrent(null);
      setNotice({ type: 'error', message: (error as Error).message });
    });
    return () => { active = false; };
  }, [form]);
  async function run(action: string, task: () => Promise<void>, message: string) {
    setBusy(action);
    setNotice(undefined);
    try {
      await task();
      setNotice({ type: 'success', message });
    } catch (error) {
      setNotice({ type: 'error', message: (error as Error).message });
    } finally { setBusy(''); }
  }
  return <section id="skrzynka" className="mb-4 scroll-mt-24">
    <SettingsCard title={<Flex align="center" gap="small"><MailOutlined />Skrzynka pocztowa</Flex>}
      extra={current !== undefined && <Tag color={current ? 'success' : 'default'}>{current ? preview ? 'Demo' : 'Podłączona' : 'Niepodłączona'}</Tag>}>
      <Typography.Paragraph type="secondary">{preview ? 'Demo działa lokalnie. Użyj przykładowych danych. Nie łączymy się z serwerami poczty.' : 'Prywatna skrzynka Twojego konta. Przed zapisem sprawdzimy odbiór IMAP i wysyłkę SMTP bez wysyłania wiadomości.'}</Typography.Paragraph>
      {notice && <Alert className="!mb-4" showIcon {...notice} />}
      {current === undefined && !notice && <Spin />}
      <Form hidden={current === undefined} name="mailbox" form={form} initialValues={defaults} layout="vertical" disabled={!!busy}
        onFinish={values => run('save', async () => {
          const saved = await mail.save(values);
          setCurrent(saved);
          form.setFieldsValue({ ...saved, password: '' });
        }, preview ? 'Zapisano skrzynkę demo.' : 'Sprawdzono IMAP i SMTP. Zapisano skrzynkę.')}>
        <div className="grid gap-x-4 md:grid-cols-2">
          <Form.Item name="provider" label="Dostawca poczty"><Select options={Object.entries(providers).map(([value, p]) => ({ value, label: p.label }))}
            onChange={(value: Provider) => {
              const { imapHost, smtpHost } = providers[value];
              form.setFieldsValue({ imapHost, smtpHost, password: '' });
            }} /></Form.Item>
          <Form.Item name="email" label="Adres e-mail skrzynki" rules={[required, { type: 'email', message: 'Wpisz poprawny adres e-mail.' }]}><Input autoComplete="off" /></Form.Item>
          {(['imap', 'smtp'] as const).map(protocol => <div key={protocol} className="grid min-w-0 gap-x-3 sm:grid-cols-[minmax(0,1fr)_160px]">
            <Form.Item name={protocol + 'Host'} label={'Serwer ' + protocol.toUpperCase()} rules={[required, { pattern: /^[\w.-]+\.[a-z]{2,}$/i, message: 'Podaj nazwę serwera bez protokołu.' }]}><Input /></Form.Item>
            <Form.Item name={protocol + 'Port'} label={'Port ' + protocol.toUpperCase()}><Select options={(protocol === 'imap' ? [993, 143] : [465, 587]).map((value, i) => ({ value, label: value + (i ? ' STARTTLS' : ' TLS') }))} /></Form.Item>
          </div>)}
          {!preview && current !== undefined && <Form.Item name="password" label="Hasło do poczty lub hasło aplikacji" rules={[required]}><Input.Password autoComplete="new-password" /></Form.Item>}
        </div>
        <Flex wrap gap="small">
          <Button type="primary" htmlType="submit" loading={busy === 'save'}>{preview ? 'Zapisz skrzynkę demo' : 'Sprawdź i zapisz skrzynkę'}</Button>
          {current && <>
            <Button href={(isDemo() ? '/demo' : '/admin') + '/wiadomosci/email'}>Otwórz skrzynkę</Button>
            {!preview && <Button loading={busy === 'test'} onClick={() => run('test', mail.test, 'Połączenia IMAP i SMTP działają.')}>Sprawdź zapisane połączenie</Button>}
            <Popconfirm title="Odłączyć skrzynkę?" description="Wiadomości na serwerze pocztowym pozostaną bez zmian." okText="Odłącz" cancelText="Anuluj"
              onConfirm={() => run('delete', async () => { await mail.disconnect(); setCurrent(null); form.resetFields(); }, 'Odłączono skrzynkę.')}>
              <Button danger loading={busy === 'delete'}>Odłącz skrzynkę</Button>
            </Popconfirm>
          </>}
        </Flex>
      </Form>
    </SettingsCard>
  </section>;
}
