import { Alert, Badge, Button, Card, Drawer, Empty, Flex, Input, List, Pagination, Space, Spin, Tooltip, Typography } from 'antd';
import { LeftOutlined, PaperClipOutlined, ReloadOutlined, RightOutlined } from '@ant-design/icons';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { createPortal } from 'react-dom';
import type { MessageActions } from './AllegroMessages';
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

export default function EbayMessages({ onUnreadChange, actionsRef, toolbarTarget }: { onUnreadChange?: (count: number | null) => void; actionsRef?: Ref<MessageActions>; toolbarTarget?: HTMLElement | null }) {
  const type = 'FROM_MEMBERS', status = 'ACTIVE';
  const [listOpen, setListOpen] = useState(false);
  const pendingSelection = useRef<string | 'first' | 'last'>('first');
  useImperativeHandle(actionsRef, () => ({ openList: () => setListOpen(true), openCompose: () => {} }), []);
  const [page, setPage] = useState(1), [messagePage, setMessagePage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [list, setList] = useState<EbayMessagePage | null>(null);
  const [selected, setSelected] = useState<EbayConversation | null>(null);
  const [detail, setDetail] = useState<EbayMessagePage | null>(null);
  const [loading, setLoading] = useState(true), [reading, setReading] = useState(false);
  const [error, setError] = useState(''), [detailError, setDetailError] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [notice, setNotice] = useState<{ id: string; type: 'success' | 'error'; text: string } | null>(null);
  const draft = selected ? drafts[selected.id] || '' : '';
  const sendReply = async () => {
    if (!selected || !detail || sendingRef.current || !draft.trim() || draft.length > 2000) return;
    const id = selected.id;
    sendingRef.current = true; setSending(true); setNotice(null);
    try {
      const response = await authenticatedFetch('/v1/admin/ebay/messages', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId: id, text: draft }), signal: AbortSignal.timeout(45000),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || 'Nie udało się potwierdzić wysłania. Sprawdź rozmowę w eBay przed ponowną próbą.');
      if (!data?.messageId) throw new Error('Nie udało się potwierdzić wysłania. Sprawdź rozmowę w eBay przed ponowną próbą.');
      setDrafts(values => { const next = { ...values }; delete next[id]; return next; });
      setNotice({ id, type: 'success', text: 'Odpowiedź została wysłana do eBay.' });
      setMessagePage(1); setSelected(value => value?.id === id ? { ...value } : value);
    } catch (cause) {
      setNotice({ id, type: 'error', text: cause instanceof Error && cause.name === 'Error' ? cause.message : 'Nie udało się potwierdzić wysłania. Odśwież rozmowę i sprawdź wiadomości w eBay przed ponowną próbą.' });
    } finally { sendingRef.current = false; setSending(false); }
  };

  useEffect(() => {
    const controller = new AbortController(); let active = true;
    onUnreadChange?.(null);
    setLoading(true); setError(''); setList(null); setSelected(null); setDetail(null); setMessagePage(1);
    void read(new URLSearchParams({ type, status, offset: String((page - 1) * 25) }), controller.signal)
      .then(data => { if (active) { setList(data); const rows = data.conversations || []; setSelected(pendingSelection.current === 'last' ? rows.at(-1) || null : rows.find(item => item.id === pendingSelection.current) || rows[0] || null); pendingSelection.current = 'first'; onUnreadChange?.((data.conversations || []).filter(item => item.unread > 0).length); } })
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

  const selectedIndex = list?.conversations?.findIndex(item => item.id === selected?.id) ?? -1;
  const navigate = (direction: -1 | 1) => {
    if (sendingRef.current) return;
    const rows = list?.conversations || [];
    const next = rows[selectedIndex + direction];
    if (next) { setMessagePage(1); setSelected(next); }
    else if (direction === -1 && page > 1) { pendingSelection.current = 'last'; setPage(value => value - 1); }
    else if (direction === 1 && list && page * 25 < list.total) { pendingSelection.current = 'first'; setPage(value => value + 1); }
  };
  return <section aria-label="Wiadomości eBay" className="flex min-w-0 flex-col gap-4">
    {toolbarTarget && createPortal(<Flex gap={8} align="center">
      <Tooltip title="Poprzednia rozmowa"><Button aria-label="Poprzednia rozmowa" icon={<LeftOutlined />} disabled={loading || reading || !list || (selectedIndex <= 0 && page === 1)} onClick={() => navigate(-1)} /></Tooltip>
      <Button icon={<RightOutlined aria-hidden="true" />} disabled={loading || reading || !list?.conversations?.length || (selectedIndex >= list.conversations.length - 1 && page * 25 >= list.total)} onClick={() => navigate(1)}>Następna rozmowa</Button>
      <Tooltip title="Odśwież rozmowę"><Button type="text" aria-label="Odśwież rozmowę" icon={<ReloadOutlined />} disabled={sending} loading={loading || reading} onClick={() => { pendingSelection.current = selected?.id || 'first'; setRevision(value => value + 1); }} /></Tooltip>
    </Flex>, toolbarTarget)}
    {error && <Alert type="error" showIcon message={error} action={<Button href="/admin/integracje#ebay-connection">Integracje eBay</Button>} />}
    <Drawer title="Wybierz rozmowę eBay" open={listOpen} onClose={() => setListOpen(false)} width={420} styles={{ wrapper: { maxWidth: '100vw' } }}>
        <List loading={loading} dataSource={list?.conversations || []} rowKey="id" locale={{ emptyText: error ? 'Lista rozmów jest niedostępna.' : 'Brak rozmów dla wybranych filtrów.' }} renderItem={conversation => <List.Item>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Button disabled={sending} type={selected?.id === conversation.id ? 'primary' : 'text'} block className="h-auto whitespace-normal text-left" aria-pressed={selected?.id === conversation.id} onClick={() => { setMessagePage(1); setSelected(conversation); setListOpen(false); }}><span className="min-w-0 break-words">{conversation.title}</span></Button>
            <Space wrap><Typography.Text type="secondary">{conversation.latest.sender}</Typography.Text>{conversation.unread > 0 && <Badge count={conversation.unread} title={`${conversation.unread} nieprzeczytanych`} />}</Space>
            <Typography.Paragraph ellipsis={{ rows: 2 }} className="m-0 break-words">{conversation.latest.text}</Typography.Paragraph>
            <Typography.Text type="secondary">{date(conversation.latest.createdAt)}</Typography.Text>
          </div>
        </List.Item>} />
        {list && list.total > 25 && <Pagination disabled={sending} simple current={page} pageSize={25} total={list.total} showSizeChanger={false} onChange={value => { pendingSelection.current = 'first'; setPage(value); }} />}
    </Drawer>
      <Card title={<span className="whitespace-normal break-words">{selected?.title || 'Treść rozmowy'}</span>} className="min-w-0">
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
        {notice?.id === selected?.id && notice && <Alert className="mt-4" type={notice.type} showIcon message={notice.text} />}
        {selected && <form className="mt-4 flex flex-col gap-3" onSubmit={event => { event.preventDefault(); void sendReply(); }}>
          <label htmlFor="ebay-reply">Odpowiedź w rozmowie: {selected.title}</label>
          <Input.TextArea id="ebay-reply" value={draft} disabled={sending} maxLength={2000} showCount autoSize={{ minRows: 3, maxRows: 10 }} placeholder="Wpisz odpowiedź do klienta…" onChange={event => { const value = event.target.value; setDrafts(values => ({ ...values, [selected.id]: value })); }} />
          <Button className="self-start" type="primary" htmlType="submit" loading={sending} disabled={!detail || reading || !draft.trim() || draft.length > 2000}>Wyślij odpowiedź</Button>
        </form>}
        <Typography.Paragraph type="secondary" className="mb-0 mt-4">Otwarcie rozmowy nie zmienia jej statusu w eBay. Szkic odpowiedzi jest przechowywany tylko do zamknięcia lub przeładowania panelu.</Typography.Paragraph>
      </Card>
  </section>;
}
