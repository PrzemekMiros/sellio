import { useEffect, useState } from 'react';
import { Alert, Button, Card, Checkbox, Empty, Flex, Input, Select, Spin, Tag, Typography } from 'antd';
import { ReloadOutlined, SearchOutlined, SendOutlined } from '@ant-design/icons';
import { mail, type MailBody, type MailRow } from '../lib/mail-client';

export default function MailInbox({ settings, preview }: { settings: string; preview: boolean }) {
  const [account, setAccount] = useState<string | null>();
  const [folders, setFolders] = useState<{ value: string; label: string }[]>([]);
  const [folder, setFolder] = useState('INBOX');
  const [rows, setRows] = useState<MailRow[]>([]);
  const [selected, setSelected] = useState<MailRow>();
  const [body, setBody] = useState<MailBody>();
  const [query, setQuery] = useState('');
  const [unread, setUnread] = useState(false);
  const [revision, refresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [posting, setPosting] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const key = JSON.stringify([account, folder, selected?.id]);
  const reply = drafts[key] || '';

  useEffect(() => {
    let active = true;
    setError(''); setLoading(true); setSelected(undefined); setRows([]);
    async function load() {
      const config = await mail.config();
      if (!active) return;
      setAccount(config?.email ?? null);
      if (!config) return;
      const [list, messages] = await Promise.all([mail.folders(), mail.messages(folder)]);
      if (!active) return;
      setFolders(list.map(item => ({ label: item.name, value: item.path })));
      setRows(messages);
    }
    load().catch(e => active && setError(e.message)).finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [folder, revision]);

  useEffect(() => {
    if (!selected) return;
    let active = true;
    mail.read(folder, selected.id).then(result => active && setBody(result)).catch(e => active && setError(e.message));
    return () => { active = false; };
  }, [selected, folder]);

  async function send() {
    if (!selected || !reply.trim() || posting) return;
    setPosting(true); setError(''); setSent(false);
    try {
      await mail.reply(folder, selected.id, reply.trim());
      setDrafts(old => ({ ...old, [key]: '' }));
      setSent(true);
    } catch (e) {
      setError((e as Error).message + ' Sprawdź pocztę przed ponowną próbą.');
    } finally { setPosting(false); }
  }
  const visible = rows.filter(m => (!unread || m.unread) && (m.from + ' ' + m.subject).toLocaleLowerCase('pl').includes(query.trim().toLocaleLowerCase('pl')));
  if (account === null) return <Card><Empty description="Podłącz skrzynkę pocztową w Email responderze."><Button type="primary" href={settings}>Podłącz skrzynkę</Button></Empty></Card>;
  return <div className="grid min-w-0 gap-3">
    {error && <Alert showIcon type="error" message={error} />}
    <div className="grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(300px,34%)_minmax(0,1fr)]">
      <Card className="min-w-0" classNames={{ body: '!p-4' }}>
        <Flex vertical gap="middle">
          <Flex align="center" justify="space-between" gap="small">
            <Typography.Text strong className="min-w-0 break-all">{account || 'Skrzynka pocztowa'}</Typography.Text>
            <Button icon={<ReloadOutlined />} aria-label="Odśwież pocztę" disabled={posting} loading={loading} onClick={() => refresh(n => n + 1)} />
          </Flex>
          <Select aria-label="Folder poczty" disabled={loading || posting} options={folders} value={folder} onChange={value => {
            setFolder(value); setSelected(undefined); setQuery(''); setUnread(false);
          }} />
          <Input allowClear prefix={<SearchOutlined />} placeholder="Szukaj nadawcy lub tematu" aria-label="Szukaj w poczcie" value={query} onChange={e => setQuery(e.target.value)} />
          <Checkbox checked={unread} onChange={e => setUnread(e.target.checked)}>Tylko nieprzeczytane</Checkbox>
          <div className="grid max-h-[34dvh] min-w-0 gap-1 overflow-y-auto lg:max-h-[54dvh]">
            {loading ? <Spin /> : !visible.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Brak wiadomości" /> : visible.map(row =>
              <button key={row.id} type="button" disabled={posting} aria-pressed={selected?.id === row.id}
                className="grid min-w-0 cursor-pointer gap-1 rounded-lg border-0 bg-transparent p-3 text-left text-[var(--text)] hover:bg-[var(--surface)] aria-pressed:bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]"
                onClick={() => { setSelected({ ...row }); setBody(undefined); setError(''); setSent(false); }}>
                <Flex gap="small" align="center"><Typography.Text ellipsis strong={row.unread}>{row.from}</Typography.Text>
                  {row.unread && <Tag color="processing">Nowa</Tag>}</Flex>
                <Typography.Text ellipsis>{row.subject}</Typography.Text>
                <Typography.Text type="secondary" className="!text-xs">{row.date && new Date(row.date).toLocaleString('pl-PL')}</Typography.Text>
              </button>)}
          </div>
          <Typography.Text type="secondary">Do 30 najnowszych wiadomości w folderze</Typography.Text>
        </Flex>
      </Card>
      <Card className="min-w-0 [overflow-wrap:anywhere]">
        {!selected ? <Empty className="!my-16" description="Wybierz wiadomość" /> : !body ? !error && <Spin /> :
          <Flex vertical gap="middle">
            <Typography.Title level={4} className="!mb-0">{selected.subject}</Typography.Title>
            <div><Typography.Text strong>Od {selected.from}</Typography.Text><br /><Typography.Text type="secondary">Do {body.to || account}</Typography.Text></div>
            <div className="max-h-[42dvh] overflow-auto whitespace-pre-wrap">{body.text || 'Brak tekstu do wyświetlenia.'}</div>
            {body.attachments.length > 0 && <Typography.Text type="secondary">Załączniki u dostawcy poczty · {body.attachments.map(a => a.filename).join(', ')}</Typography.Text>}
            {sent && <Alert type="success" showIcon message={preview ? 'Odpowiedź dodana do folderu Wysłane w demo.' : 'Serwer SMTP przyjął odpowiedź.'} />}
            {selected.from !== account && <>
              <Input.TextArea aria-label="Treść odpowiedzi" placeholder="Wpisz odpowiedź" autoSize={{ minRows: 5, maxRows: 12 }} maxLength={100000}
                disabled={posting} value={reply} onChange={e => { setSent(false); setDrafts({ ...drafts, [key]: e.target.value }); }} />
              <Flex justify="end"><Button type="primary" icon={<SendOutlined aria-hidden="true" />} loading={posting} disabled={!reply.trim()} onClick={send}>{preview ? 'Dodaj odpowiedź w demo' : 'Wyślij odpowiedź'}</Button></Flex>
            </>}
          </Flex>}
      </Card>
    </div>
  </div>;
}
