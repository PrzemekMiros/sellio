import { Fragment, useEffect, useRef, useState } from 'react';
import { Alert, Avatar, Badge, Button, Empty, Flex, Form, Input, Modal, Segmented, Skeleton, Tag, Tooltip, Typography, theme } from 'antd';
import { ArrowLeftOutlined, BulbOutlined, LeftOutlined, MailOutlined, PaperClipOutlined, PlusOutlined, ReloadOutlined, RightOutlined, SearchOutlined, SendOutlined } from '@ant-design/icons';
import { authenticatedFetch, isLocalPreview } from '../lib/auth';
import '../styles/allegro-messages.css';

type Thread = { id: string; interlocutor: { login: string }; read: boolean };
type Message = { id: string; text: string; createdAt: string; author: { login?: string }; attachments?: { fileName: string }[] };
const demoThreads: Thread[] = [
  { id: 'demo-1', interlocutor: { login: 'anna_kowalska' }, read: false },
  { id: 'demo-2', interlocutor: { login: 'marek_nowak' }, read: false },
  { id: 'demo-3', interlocutor: { login: 'kasia_85' }, read: true },
];
const demoQuestions = ['Dzień dobry! Czy zamówienie zostanie wysłane jeszcze dzisiaj?', 'Czy ten produkt jest dostępny również w innym kolorze?', 'Dziękuję za pomoc. Przesyłka już dotarła!'];
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export default function AllegroMessages({ initialPreview = false }: { initialPreview?: boolean }) {
  const { token } = theme.useToken();
  const [threads, setThreads] = useState<Thread[]>([]), [messages, setMessages] = useState<Message[]>([]);
  const [selected, select] = useState<Thread | null>(null), [offset, setOffset] = useState(0), [messageOffset, setMessageOffset] = useState(0);
  const [busy, setBusy] = useState(true), [sending, setSending] = useState(false), [aiGenerating, setAiGenerating] = useState(false), [loaded, setLoaded] = useState(false), [preview, setPreview] = useState(initialPreview);
  const [notice, setNotice] = useState<{ type: 'error' | 'success' | 'warning'; text: string } | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [compose, setCompose] = useState(false), [newLogin, setNewLogin] = useState(''), [orderId, setOrderId] = useState(''), [newText, setNewText] = useState(''), [newError, setNewError] = useState('');
  const [buyerName, setBuyerName] = useState(''), [lookingUp, setLookingUp] = useState(false), [lookupRevision, setLookupRevision] = useState(0);
  const [query, setQuery] = useState(''), [unread, setUnread] = useState(false);
  const sendingRef = useRef(false), history = useRef<HTMLDivElement>(null);
  const demoHistory = useRef<Record<string, Message[]>>({});
  const demoList = useRef(demoThreads.map(thread => ({ ...thread })));
  const text = selected ? drafts[selected.id] || '' : '';
  const setText = (value: string) => { if (selected) setDrafts(previous => ({ ...previous, [selected.id]: value })); };
  const locked = busy || sending;

  async function api(path: string, init?: RequestInit) {
    // Demo messages remain in component memory; no marketplace requests or writes.
    if (isLocalPreview()) {
      if (path === 'new') {
        const body = JSON.parse(String(init?.body));
        const thread = { id: `demo-${Date.now()}`, interlocutor: { login: body.login }, read: true };
        demoList.current = [thread, ...demoList.current];
        demoHistory.current[thread.id] = [{ id: `${Date.now()}`, text: body.text, createdAt: new Date().toISOString(), author: { login: 'Twój sklep' } }];
        return { thread };
      }
      const id = path.match(/^\/([^/]+)\/messages/)?.[1];
      if (!id) return { threads: demoList.current };
      if (!demoHistory.current[id]) {
        const index = demoThreads.findIndex(thread => thread.id === id);
        demoHistory.current[id] = [{ id: `${id}-1`, text: demoQuestions[index] || 'Dzień dobry!', createdAt: '2026-12-18T09:30:00Z', author: { login: demoList.current.find(thread => thread.id === id)?.interlocutor.login } }];
      }
      if (init?.method === 'POST') demoHistory.current[id].unshift({ id: String(Date.now()), text: JSON.parse(String(init.body)).text, createdAt: new Date().toISOString(), author: { login: 'Twój sklep' } });
      return { messages: [...demoHistory.current[id]] };
    }
    const response = await authenticatedFetch('/v1/admin/allegro/messaging/' + (path === 'new' ? 'messages' : 'threads' + path), { ...init, signal: AbortSignal.timeout(30000) });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new Error(data?.error || 'Nie udało się połączyć z Allegro. Spróbuj ponownie.');
    return data;
  }
  async function load(page = 0, thread: Thread | null = null) {
    setBusy(true); setNotice(null);
    try {
      const data = await api(thread ? `/${encodeURIComponent(thread.id)}/messages?offset=${page}` : `?offset=${page}`);
      if (!Array.isArray(thread ? data.messages : data.threads)) throw new Error('Nieprawidłowa odpowiedź Allegro. Spróbuj ponownie.');
      if (thread) { setMessages(data.messages); setMessageOffset(page); select(thread); }
      else { setThreads(data.threads); setOffset(page); setLoaded(true); }
      return true;
    } catch (error) { setNotice({ type: 'error', text: (error as Error).message }); return false; }
    finally { setBusy(false); }
  }
  useEffect(() => { setPreview(isLocalPreview()); void load(); }, []);
  useEffect(() => { if (history.current) history.current.scrollTop = history.current.scrollHeight; }, [messages]);
  useEffect(() => {
    setNewLogin(''); setBuyerName(''); setLookingUp(false);
    if (!uuid.test(orderId)) return;
    let active = true;
    const controller = new AbortController();
    setLookingUp(true); setNewError('');
    void (async () => {
      try {
        if (isLocalPreview()) { setNewLogin('klient_demo'); setBuyerName('Klient demonstracyjny'); return; }
        const response = await authenticatedFetch(`/v1/admin/allegro/messaging/recipient?orderId=${encodeURIComponent(orderId)}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]) });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.login) throw new Error(data?.error || 'Nie udało się pobrać odbiorcy. Spróbuj ponownie.');
        if (active) { setNewLogin(data.login); setBuyerName(data.name || ''); }
      } catch (error) { if (active) setNewError((error as Error).message); }
      finally { if (active) setLookingUp(false); }
    })();
    return () => { active = false; controller.abort(); };
  }, [orderId, lookupRevision]);

  async function sendNew() {
    if (sendingRef.current || lookingUp || !newLogin || !uuid.test(orderId) || !newText.trim()) return;
    sendingRef.current = true; setSending(true); setNewError('');
    try {
      const result = await api('new', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: newLogin, orderId, text: newText }) });
      const recipient = newLogin;
      setNewText(''); setNewLogin(''); setOrderId(''); setCompose(false); setQuery(''); setUnread(false);
      const listOk = await load();
      const threadOk = typeof result.thread?.id === 'string' ? await load(0, { id: result.thread.id, interlocutor: { login: recipient }, read: true }) : true;
      setNotice({ type: listOk && threadOk ? 'success' : 'warning', text: preview ? 'Wiadomość dodana w demo. Nie została wysłana do klienta.' : listOk && threadOk ? 'Wiadomość wysłana do Allegro.' : 'Wiadomość wysłana. Nie udało się odświeżyć rozmów.' });
    } catch (error) { setNewError(`${(error as Error).message} Sprawdź rozmowy przed ponowną wysyłką — wynik może być niepewny.`); }
    finally { sendingRef.current = false; setSending(false); }
  }
  async function sendReply() {
    if (!selected || locked || aiGenerating || sendingRef.current || !text.trim()) return;
    sendingRef.current = true; setSending(true); setNotice(null);
    try {
      await api(`/${encodeURIComponent(selected.id)}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
      setText('');
      const refreshed = await load(0, selected);
      setNotice({ type: refreshed ? 'success' : 'warning', text: preview ? 'Odpowiedź dodana w demo. Nie została wysłana do klienta.' : refreshed ? 'Odpowiedź wysłana.' : 'Odpowiedź wysłana. Odśwież rozmowę, aby zobaczyć aktualną historię.' });
    } catch (error) { setNotice({ type: 'error', text: `${(error as Error).message} Przed ponowną wysyłką odśwież rozmowę i sprawdź, czy odpowiedź dotarła.` }); }
    finally { sendingRef.current = false; setSending(false); }
  }
  async function generateAIReply() {
    if (!selected || locked || aiGenerating || !messages.length) return;
    setAiGenerating(true); setNotice(null);
    try {
      const context = messages.slice().reverse().slice(-20).map(message => ({ author: message.author.login || 'Uczestnik rozmowy', text: message.text }));
      if (preview) setText('Dziękuję za wiadomość. Sprawdzę szczegóły i wrócę do Ciebie z konkretną informacją.');
      else {
        const response = await authenticatedFetch('/v1/admin/ai/message-replies', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recipient: selected.interlocutor.login, messages: context }), signal: AbortSignal.timeout(65000) });
        const data = await response.json().catch(() => null);
        if (!response.ok || typeof data?.reply !== 'string') throw new Error(data?.error || 'Nie udało się przygotować odpowiedzi AI.');
        setText(data.reply);
      }
      setNotice({ type: 'success', text: 'AI przygotowało szkic. Sprawdź treść przed wysłaniem.' });
    } catch (error) { setNotice({ type: 'error', text: (error as Error).message }); }
    finally { setAiGenerating(false); }
  }
  const visible = threads.filter(thread => (!unread || !thread.read) && thread.interlocutor?.login?.toLocaleLowerCase('pl').includes(query.toLocaleLowerCase('pl')));
  const chronological = messages.slice().reverse();
  const dayLabel = (date: string) => new Date(date).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Warsaw' });
  return <section className={`am-page ${selected ? 'am-reading' : ''} ${preview ? 'am-demo' : ''}`} aria-label="Wiadomości klientów Allegro">
    {preview && <div className="am-demo-note"><Tag bordered={false}>Demo</Tag><Typography.Text type="secondary">Przykładowe rozmowy. Odpowiedzi nie są wysyłane do klientów.</Typography.Text></div>}
    {notice && <Alert showIcon type={notice.type} message={notice.text} closable onClose={() => setNotice(null)} />}
    <div className="am-workspace" aria-busy={locked}>
      <aside className="am-inbox" aria-label="Rozmowy">
        <div className="am-filters">
          <Flex justify="space-between" align="center" gap={8}><Flex align="center" gap={8}><Typography.Title level={5} style={{ margin: 0 }}>Rozmowy</Typography.Title><span className="am-count">{visible.length}</span></Flex><Tooltip title="Nowa wiadomość"><Button size="middle" icon={<PlusOutlined />} aria-label="Nowa wiadomość" disabled={locked} onClick={() => setCompose(true)}>Nowa</Button></Tooltip></Flex>
          <Input size="middle" allowClear prefix={<SearchOutlined />} aria-label="Szukaj rozmówcy na tej stronie" placeholder="Szukaj rozmówcy…" value={query} onChange={event => setQuery(event.target.value)} />
          <Segmented block size="middle" aria-label="Filtr rozmów" value={unread ? 'unread' : 'all'} onChange={value => setUnread(value === 'unread')} options={[{ value: 'all', label: 'Wszystkie' }, { value: 'unread', label: 'Nieprzeczytane' }]} />
        </div>
        <div className="am-thread-list">
          {busy && !loaded ? <div className="am-loading" role="status" aria-label="Ładowanie rozmów"><Skeleton active avatar paragraph={{ rows: 2 }} /><Skeleton active avatar paragraph={{ rows: 2 }} /></div> : visible.map(thread => <button key={thread.id} className="am-thread" disabled={locked} aria-pressed={selected?.id === thread.id} onClick={() => void load(0, thread)}>
            <Avatar className="am-avatar" size={32}>{thread.interlocutor.login.slice(0, 2).toUpperCase()}</Avatar>
            <span className="am-thread-copy"><strong>{thread.interlocutor.login}</strong><span>{drafts[thread.id] ? 'Szkic odpowiedzi' : thread.read ? 'Rozmowa Allegro' : 'Nieprzeczytana wiadomość'}</span></span>
            {!thread.read && <Badge color={token.colorPrimary} />}
          </button>)}
          {!busy && !visible.length && <div className="am-empty"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={query || unread ? 'Brak pasujących rozmów' : loaded ? 'Nie masz jeszcze rozmów' : 'Nie udało się wczytać rozmów'} />{query || unread ? <Button onClick={() => { setQuery(''); setUnread(false); }}>Wyczyść filtry</Button> : !loaded && <Button onClick={() => void load(offset)}>Spróbuj ponownie</Button>}</div>}
        </div>
        {(offset > 0 || threads.length >= 20) && <nav className="am-pagination" aria-label="Strony rozmów"><Button icon={<LeftOutlined />} aria-label="Poprzednia strona rozmów" disabled={locked || !offset} onClick={() => void load(offset - 20)} /><Typography.Text type="secondary">Strona {offset / 20 + 1}</Typography.Text><Button icon={<RightOutlined />} aria-label="Następna strona rozmów" disabled={locked || threads.length < 20} onClick={() => void load(offset + 20)} /></nav>}
      </aside>
      {!selected ? <div className="am-welcome"><MailOutlined style={{ fontSize: 36, color: token.colorPrimary }} /><Typography.Title level={4}>Wybierz rozmowę</Typography.Title><Typography.Paragraph type="secondary">Wybierz klienta z listy, aby przeczytać wiadomości i odpowiedzieć.</Typography.Paragraph></div> : <article className="am-reader">
        <header className="am-reader-heading"><Flex gap={12} align="center"><Button type="text" className="am-back" icon={<ArrowLeftOutlined />} aria-label="Wróć do rozmów" disabled={locked} onClick={() => select(null)} /><Avatar className="am-avatar" size={32}>{selected.interlocutor.login.slice(0, 2).toUpperCase()}</Avatar><div><Typography.Text strong>{selected.interlocutor.login}</Typography.Text><div className="am-reader-subtitle">Allegro · wiadomości klienta</div></div></Flex><Tooltip title="Odśwież rozmowę"><Button type="text" icon={<ReloadOutlined />} aria-label="Odśwież rozmowę" loading={busy} disabled={sending} onClick={() => void load(messageOffset, selected)} /></Tooltip></header>
        <div className="am-history" ref={history}>
          {(messageOffset > 0 || messages.length >= 20) && <nav className="am-pagination" aria-label="Strony historii"><Button disabled={locked || messages.length < 20} onClick={() => void load(messageOffset + 20, selected)}>Starsze wiadomości</Button><Button disabled={locked || !messageOffset} onClick={() => void load(messageOffset - 20, selected)}>Nowsze wiadomości</Button></nav>}
          {chronological.map((message, index) => <Fragment key={message.id}>
            {(!index || dayLabel(chronological[index - 1].createdAt) !== dayLabel(message.createdAt)) && <div className="am-day"><span>{dayLabel(message.createdAt)}</span></div>}
            <div className={`am-message ${message.author.login && message.author.login !== selected.interlocutor.login ? 'am-message-own' : ''}`}><div className="am-message-meta"><span>{message.author.login || 'Uczestnik rozmowy'}</span><time dateTime={message.createdAt} title={new Date(message.createdAt).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' })}>{new Date(message.createdAt).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Warsaw' })}</time></div><div className="am-message-body"><p>{message.text}</p>{message.attachments?.map((attachment, index) => <Tag icon={<PaperClipOutlined />} key={index}>{attachment.fileName}</Tag>)}</div></div>
          </Fragment>)}
          {!messages.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Brak wiadomości w tej rozmowie" />}
        </div>
        <form className="am-composer" onSubmit={event => { event.preventDefault(); void sendReply(); }}>
          <div className="am-composer-box">
            <label className="sr-only" htmlFor="am-reply">Odpowiedź do {selected.interlocutor.login}</label>
            <Input.TextArea id="am-reply" variant="borderless" autoSize={{ minRows: 2, maxRows: 6 }} maxLength={2000} disabled={locked} value={text} onChange={event => setText(event.target.value)} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void sendReply(); } }} placeholder={`Odpowiedz do ${selected.interlocutor.login}…`} />
            <Flex className="am-composer-footer" justify="space-between" align="center" gap={12} wrap><Tooltip title="Szkic pozostaje dostępny do opuszczenia strony"><Typography.Text type="secondary">{text.length}/2000<span className="am-keyboard-hint"> · Ctrl + Enter</span></Typography.Text></Tooltip><Flex gap={8} wrap><Button size="middle" htmlType="button" icon={<BulbOutlined />} loading={aiGenerating} disabled={locked || !messages.length} onClick={() => void generateAIReply()}>Przygotuj szkic AI</Button><Button size="middle" type="primary" htmlType="submit" icon={<SendOutlined />} loading={sending} disabled={busy || aiGenerating || !text.trim()}>{preview ? 'Dodaj odpowiedź w demo' : 'Wyślij odpowiedź'}</Button></Flex></Flex>
          </div>
        </form>
      </article>}
    </div>
    <Modal title="Nowa wiadomość do kupującego" open={compose} onCancel={() => { if (!sending) setCompose(false); }} footer={null} maskClosable={!sending} closable={!sending} keyboard={!sending} width={560}>
      <Form layout="vertical" onFinish={() => void sendNew()} style={{ marginTop: token.marginLG }}>
        {preview && <Alert type="info" showIcon message="Wiadomość demonstracyjna — bez wysyłki do klienta" style={{ marginBottom: token.margin }} />}
        <Form.Item label="Identyfikator zamówienia Allegro" htmlFor="am-order" required extra={preview ? 'Przykładowy numer pozwoli przetestować formularz.' : 'Wklej pełny identyfikator zamówienia. Automatycznie znajdziemy kupującego.'} validateStatus={orderId && !uuid.test(orderId) ? 'error' : undefined} help={orderId && !uuid.test(orderId) ? 'Wpisz pełny identyfikator w formacie UUID.' : undefined}>
          <Input id="am-order" size="large" value={orderId} disabled={sending} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" onChange={event => { setNewLogin(''); setOrderId(event.target.value.trim()); setNewError(''); }} />
          {preview && <Button type="link" style={{ padding: 0 }} disabled={sending} onClick={() => setOrderId('5e2a4f40-a5a6-11ef-9992-73b2635ee427')}>Użyj przykładowego zamówienia</Button>}
        </Form.Item>
        <div role="status" aria-live="polite" style={{ marginBottom: token.margin }}>{lookingUp ? <Typography.Text type="secondary">Szukamy kupującego…</Typography.Text> : newLogin ? <Tag color="success">Odbiorca: {buyerName || newLogin}</Tag> : <Typography.Text type="secondary">Odbiorca pojawi się po podaniu zamówienia.</Typography.Text>}</div>
        <Form.Item label="Wiadomość" htmlFor="am-new-text" required><Input.TextArea id="am-new-text" autoSize={{ minRows: 5, maxRows: 9 }} showCount maxLength={2000} disabled={sending} value={newText} onChange={event => setNewText(event.target.value)} placeholder="Napisz wiadomość…" /></Form.Item>
        {newError && <Alert type="error" showIcon message={newError} action={!newLogin && uuid.test(orderId) ? <Button onClick={() => setLookupRevision(value => value + 1)}>Ponów</Button> : undefined} style={{ marginBottom: token.margin }} />}
        <Flex justify="flex-end" wrap gap={8}><Button size="large" disabled={sending} onClick={() => setCompose(false)}>Anuluj</Button><Button size="large" type="primary" htmlType="submit" loading={sending} disabled={lookingUp || !newLogin || !newText.trim()}>{preview ? 'Dodaj wiadomość w demo' : 'Wyślij wiadomość'}</Button></Flex>
      </Form>
    </Modal>
  </section>;
}
