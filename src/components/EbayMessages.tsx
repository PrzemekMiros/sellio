import { Alert, Badge, Button, Card, Empty, List, Pagination, Select, Space, Spin, Typography } from 'antd';
import { PaperClipOutlined, ReloadOutlined } from '@ant-design/icons';
import { useEffect, useState } from 'react';
import { authenticatedFetch } from '../lib/auth';
import type { EbayConversation, EbayMessagePage } from '../lib/ebay-messages';

const date = (value: string) => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' }) : '';
async function read(query: URLSearchParams, signal: AbortSignal): Promise<EbayMessagePage> {
  const response = await authenticatedFetch(`/v1/admin/ebay/messages?${query}`, { signal });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || 'Nie udało się pobrać wiadomości eBay.');
  if (!data || !Number.isSafeInteger(data.total)) throw new Error('Nieprawidłowa odpowiedź serwera.');
  return data;
}

export default function EbayMessages({ onUnreadChange }: { onUnreadChange?: (count: number | null) => void }) {
  const [type, setType] = useState('FROM_MEMBERS'), [status, setStatus] = useState('ACTIVE');
  const [page, setPage] = useState(1), [messagePage, setMessagePage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [list, setList] = useState<EbayMessagePage | null>(null);
  const [selected, setSelected] = useState<EbayConversation | null>(null);
  const [detail, setDetail] = useState<EbayMessagePage | null>(null);
  const [loading, setLoading] = useState(true), [reading, setReading] = useState(false);
  const [error, setError] = useState(''), [detailError, setDetailError] = useState('');

  useEffect(() => {
    const controller = new AbortController(); let active = true;
    onUnreadChange?.(null);
    setLoading(true); setError(''); setList(null); setSelected(null); setDetail(null); setMessagePage(1);
    void read(new URLSearchParams({ type, status, offset: String((page - 1) * 25) }), controller.signal)
      .then(data => { if (active) { setList(data); onUnreadChange?.((data.conversations || []).filter(item => item.unread > 0).length); } })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'Nie udało się pobrać rozmów.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [type, status, page, revision, onUnreadChange]);

  useEffect(() => {
    setDetail(null); setDetailError('');
    if (!selected) { setReading(false); return; }
    const controller = new AbortController(); let active = true;
    setReading(true);
    void read(new URLSearchParams({ type, conversationId: selected.id, offset: String((messagePage - 1) * 25) }), controller.signal)
      .then(data => { if (active) setDetail(data); })
      .catch(cause => { if (active) setDetailError(cause instanceof Error ? cause.message : 'Nie udało się pobrać rozmowy.'); })
      .finally(() => { if (active) setReading(false); });
    return () => { active = false; controller.abort(); };
  }, [selected, type, messagePage]);

  return <section aria-label="Wiadomości eBay" className="flex min-w-0 flex-col gap-4">
    <Space wrap>
      <Select aria-label="Źródło rozmów eBay" value={type} onChange={value => { setType(value); setPage(1); }} options={[{ value: 'FROM_MEMBERS', label: 'Wiadomości od użytkowników' }, { value: 'FROM_EBAY', label: 'Wiadomości od eBay' }]} />
      <Select aria-label="Status rozmów eBay" value={status} onChange={value => { setStatus(value); setPage(1); }} options={[{ value: 'ACTIVE', label: 'Aktywne' }, { value: 'UNREAD', label: 'Nieprzeczytane' }, { value: 'READ', label: 'Przeczytane' }, { value: 'ARCHIVED', label: 'Archiwum' }]} />
      <Button icon={<ReloadOutlined />} loading={loading} onClick={() => setRevision(value => value + 1)}>Odśwież wiadomości</Button>
      {list && <Typography.Text type="secondary">Konto: {list.account.username || list.account.id}</Typography.Text>}
    </Space>
    {error && <Alert type="error" showIcon message={error} action={<Button href="/admin/integracje#ebay-connection">Integracje eBay</Button>} />}
    <div className="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-3">
      <Card title="Rozmowy" className="min-w-0">
        <List loading={loading} dataSource={list?.conversations || []} rowKey="id" locale={{ emptyText: error ? 'Lista rozmów jest niedostępna.' : 'Brak rozmów dla wybranych filtrów.' }} renderItem={conversation => <List.Item>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Button type={selected?.id === conversation.id ? 'primary' : 'text'} block className="h-auto whitespace-normal text-left" aria-pressed={selected?.id === conversation.id} onClick={() => { setMessagePage(1); setSelected(conversation); }}><span className="min-w-0 break-words">{conversation.title}</span></Button>
            <Space wrap><Typography.Text type="secondary">{conversation.latest.sender}</Typography.Text>{conversation.unread > 0 && <Badge count={conversation.unread} title={`${conversation.unread} nieprzeczytanych`} />}</Space>
            <Typography.Paragraph ellipsis={{ rows: 2 }} className="m-0 break-words">{conversation.latest.text}</Typography.Paragraph>
            <Typography.Text type="secondary">{date(conversation.latest.createdAt)}</Typography.Text>
          </div>
        </List.Item>} />
        {list && list.total > 25 && <Pagination simple current={page} pageSize={25} total={list.total} showSizeChanger={false} onChange={setPage} />}
      </Card>
      <Card title={<span className="whitespace-normal break-words">{selected?.title || 'Treść rozmowy'}</span>} className="min-w-0 lg:col-span-2">
        {detailError && <Alert type="error" showIcon message={detailError} action={<Button onClick={() => setSelected(value => value ? { ...value } : null)}>Ponów</Button>} />}
        {reading ? <div className="flex justify-center p-8"><Spin aria-label="Pobieranie wiadomości" /></div> : !selected ? <Empty description="Wybierz rozmowę z listy" /> : detail && <>
          <List dataSource={detail.messages || []} rowKey="id" locale={{ emptyText: 'Brak wiadomości w tej rozmowie.' }} renderItem={message => <List.Item>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Space wrap><Typography.Text strong>{message.sender || 'Uczestnik rozmowy'}</Typography.Text><Typography.Text type="secondary">{date(message.createdAt)}</Typography.Text></Space>
              <Typography.Paragraph className="m-0 whitespace-pre-wrap break-words">{message.text}</Typography.Paragraph>
              <Space wrap>{message.attachments.map((file, index) => <Button key={`${file.url}:${index}`} type="link" icon={<PaperClipOutlined />} href={file.url} target="_blank" rel="noopener noreferrer" className="h-auto whitespace-normal break-all">{file.name}</Button>)}</Space>
            </div>
          </List.Item>} />
          {detail.total > 25 && <Pagination simple current={messagePage} pageSize={25} total={detail.total} showSizeChanger={false} onChange={setMessagePage} />}
        </>}
        <Typography.Paragraph type="secondary" className="mb-0 mt-4">Tryb odczytu. Otwarcie rozmowy nie zmienia jej statusu w eBay. Wysyłanie odpowiedzi nie jest jeszcze dostępne.</Typography.Paragraph>
      </Card>
    </div>
  </section>;
}
