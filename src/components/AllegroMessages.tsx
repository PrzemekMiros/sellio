import { useEffect, useRef, useState } from 'react';
import { authenticatedFetch, isLocalPreview } from '../lib/auth';
import '../styles/allegro-messages.css';
type Thread = { id: string; interlocutor: { login: string }; read: boolean };
type Message = { id: string; text: string; createdAt: string; author: { login?: string }; attachments?: { fileName: string }[] };
export default function AllegroMessages() {
  const [threads, setThreads] = useState<Thread[]>([]), [messages, setMessages] = useState<Message[]>([]);
  const [selected, select] = useState<Thread | null>(null), [offset, setOffset] = useState(0), [messageOffset, setMessageOffset] = useState(0);
  const [busy, setBusy] = useState(true), [feedback, setFeedback] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const compose = useRef<HTMLDialogElement>(null), sendingNew = useRef(false);
  const [newLogin, setNewLogin] = useState(''), [orderId, setOrderId] = useState(''), [newText, setNewText] = useState(''), [newError, setNewError] = useState('');
  const [buyerName, setBuyerName] = useState(''), [lookingUp, setLookingUp] = useState(false);
  useEffect(() => {
    setNewLogin(''); setBuyerName(''); setLookingUp(false);
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(orderId)) return;
    let active = true;
    const controller = new AbortController();
    setLookingUp(true); setNewError('');
    void (async () => {
      try {
        if (isLocalPreview()) throw new Error('Dane kupującego są dostępne po zalogowaniu do panelu z podłączonym kontem Allegro.');
        const response = await authenticatedFetch(`/v1/admin/allegro/messaging/recipient?orderId=${encodeURIComponent(orderId)}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]) });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.login) throw new Error(data?.error || 'Nie udało się pobrać odbiorcy. Wpisz ponownie numer zamówienia, aby spróbować jeszcze raz.');
        if (active) { setNewLogin(data.login); setBuyerName(data.name || ''); }
      } catch (error) { if (active) setNewError((error as Error).message); }
      finally { if (active) setLookingUp(false); }
    })();
    return () => { active = false; controller.abort(); };
  }, [orderId]);
  const [query, setQuery] = useState(''), [unread, setUnread] = useState(false), [loaded, setLoaded] = useState(false);
  const text = selected ? drafts[selected.id] || '' : '';
  const setText = (value: string) => { if (selected) setDrafts(previous => ({ ...previous, [selected.id]: value })); };
  async function api(path: string, init?: RequestInit) {
    const response = await authenticatedFetch('/v1/admin/allegro/messaging/' + (path === 'new' ? 'messages' : 'threads' + path), { ...init, signal: AbortSignal.timeout(30000) });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new Error(data?.error || 'Nie udało się połączyć z Allegro. Spróbuj ponownie.');
    return data;
  }
  async function load(page = 0, thread: Thread | null = null) {
    setBusy(true); setFeedback('Pobieranie wiadomości…');
    try {
      if (isLocalPreview()) throw new Error('Tryb demo nie łączy się z kontem Allegro. Otwórz panel i połącz konto w Integracjach, aby pobierać prawdziwe wiadomości klientów.');
      const data = await api(thread ? `/${encodeURIComponent(thread.id)}/messages?offset=${page}` : `?offset=${page}`);
      if (!Array.isArray(thread ? data.messages : data.threads)) throw new Error('Nieprawidłowa odpowiedź Allegro. Spróbuj ponownie.');
      if (thread) { setMessages(data.messages); setMessageOffset(page); select(thread); }
      else { setThreads(data.threads); setOffset(page); setLoaded(true); }
      setFeedback((thread ? data.messages : data.threads).length ? '' : 'Brak wiadomości.');
    } catch (error) { setFeedback((error as Error).message); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, []);
  const visible = threads.filter(thread => (!unread || !thread.read) && (thread.interlocutor?.login || '').toLocaleLowerCase('pl').includes(query.toLocaleLowerCase('pl')));
  return <section className={`am-page ${selected ? 'am-reading' : ''}`} aria-label="Wiadomości klientów Allegro">
    <header className="am-heading"><div className="am-actions"><button className="button button-primary" disabled={busy} onClick={() => { setNewError(''); compose.current?.showModal(); }}>Nowa wiadomość</button><a className="button" href="/admin/integracje">Ustawienia połączenia</a><button className="button" disabled={busy} onClick={() => void load(offset)}>Odśwież listę</button></div></header>
    <dialog className="am-new-dialog" ref={compose} aria-labelledby="am-new-title" onCancel={event => { if (sendingNew.current) event.preventDefault(); }}>
      <form onSubmit={async event => {
        event.preventDefault(); if (sendingNew.current || lookingUp || !newLogin) return;
        if (isLocalPreview()) { setNewError('Wysyłanie jest dostępne w zalogowanym panelu z podłączonym kontem Allegro.'); return; }
        sendingNew.current = true; setBusy(true); setNewError('');
        try {
          const result = await api('new', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: newLogin, orderId, text: newText }) });
          const threadId = result.thread?.id;
          const recipient = newLogin.trim();
          setNewText(''); setNewLogin(''); setOrderId(''); compose.current?.close();
          setQuery(''); setUnread(false);
          await load(0);
          if (typeof threadId === 'string' && threadId) await load(0, { id: threadId, interlocutor: { login: recipient }, read: true });
          setFeedback(previous => `Wiadomość została przekazana do Allegro.${previous ? ' ' + previous : ''}`);
        } catch (error) { setNewError(`${(error as Error).message} Jeśli wynik wysyłki jest niepewny, sprawdź listę rozmów przed ponowieniem.`); }
        finally { sendingNew.current = false; setBusy(false); }
      }}>
        <h2 id="am-new-title">Nowa wiadomość do kupującego</h2>
        <p>Wklej identyfikator zamówienia — kupującego znajdziemy automatycznie.</p>
        <label>Identyfikator zamówienia Allegro<input autoFocus required pattern="[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}" disabled={busy} value={orderId} onChange={event => { setNewLogin(''); setBuyerName(''); setNewError(''); setOrderId(event.target.value.trim()); }} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" /><small>Skopiuj pełny identyfikator zamówienia Allegro, nie numer oferty.</small></label>
        <p role="status" aria-live="polite">{lookingUp ? 'Szukamy kupującego…' : newLogin ? <>Odbiorca: <strong>{buyerName || newLogin}</strong>{buyerName && ` (${newLogin})`}</> : 'Odbiorca pojawi się po podaniu numeru zamówienia.'}</p>
        <label>Wiadomość<textarea required rows={6} maxLength={2000} disabled={busy} value={newText} onChange={event => setNewText(event.target.value)} placeholder="Napisz wiadomość…" /></label><small>{newText.length}/2000 znaków</small>
        {newError && <p role="alert">{newError}</p>}
        <footer><button type="button" className="button" disabled={busy} onClick={() => compose.current?.close()}>Anuluj</button><button className="button button-primary" disabled={busy || lookingUp || !newText.trim() || !newLogin.trim() || !orderId.trim()}>{busy ? 'Wysyłanie…' : 'Wyślij wiadomość'}</button></footer>
      </form>
    </dialog>
    <p className="am-feedback" role="status" aria-live="polite">{feedback}</p>
    <div className="am-workspace" aria-busy={busy}>
      <aside className="am-inbox" aria-label="Rozmowy">
        <div className="am-filters"><h2>Rozmowy <small>{visible.length}</small></h2><label>Szukaj rozmówcy na tej stronie<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Login kupującego…" /></label><label className="am-unread"><input type="checkbox" checked={unread} onChange={event => setUnread(event.target.checked)} /> Tylko nieprzeczytane</label></div>
        <div className="am-thread-list">{visible.map(thread => <button key={thread.id} className="am-thread" disabled={busy} aria-pressed={selected?.id === thread.id} onClick={() => void load(0, thread)}><span className="am-avatar" aria-hidden="true">{(thread.interlocutor?.login || '?').slice(0, 2).toLocaleUpperCase('pl')}</span><span><strong>{thread.interlocutor?.login || 'Rozmówca Allegro'}</strong><small>{!thread.read ? 'Nieprzeczytana' : 'Rozmowa Allegro'}{drafts[thread.id] ? ' · Szkic' : ''}</small></span><span aria-hidden="true">›</span></button>)}
        {!visible.length && <div className="am-empty"><strong>{busy ? 'Pobieranie rozmów…' : query || unread ? 'Brak pasujących rozmów' : loaded ? 'Skrzynka jest pusta' : 'Nie wczytano rozmów'}</strong><p>{query || unread ? 'Zmień wyszukiwanie lub wyłącz filtr.' : 'Tutaj pojawią się wiadomości od klientów Allegro.'}</p></div>}</div>
        <nav className="am-pagination" aria-label="Strony rozmów"><button className="button" disabled={busy || !offset} onClick={() => void load(offset - 20)}>Poprzednia</button><span>{offset / 20 + 1}</span><button className="button" disabled={busy || threads.length < 20} onClick={() => void load(offset + 20)}>Następna</button></nav>
      </aside>
      {!selected && <div className="am-welcome"><span aria-hidden="true">✉</span><h2>Wybierz rozmowę</h2><p>Otwórz wiadomości kupującego, aby przeczytać historię i wysłać odpowiedź.</p></div>}
      {selected && <article className="am-reader">
        <header className="am-reader-heading"><div><button className="button am-back" disabled={busy} onClick={() => select(null)}>‹ Rozmowy</button><h2>{selected.interlocutor?.login || 'Rozmówca Allegro'}</h2><small>Centrum wiadomości Allegro</small></div><button className="button" disabled={busy} onClick={() => void load(0, selected)}>Odśwież rozmowę</button></header>
        <div className="am-history"><nav className="am-pagination" aria-label="Strony historii"><button className="button" disabled={busy || messages.length < 20} onClick={() => void load(messageOffset + 20, selected)}>Starsze wiadomości</button><button className="button" disabled={busy || !messageOffset} onClick={() => void load(messageOffset - 20, selected)}>Nowsze wiadomości</button></nav>
        {messages.slice().reverse().map(message => <div className="am-message" key={message.id}><div className="am-message-meta"><strong>{message.author?.login || 'Uczestnik rozmowy'}</strong><time>{new Date(message.createdAt).toLocaleString('pl-PL')}</time></div><p>{message.text}</p>{message.attachments?.map((a, i) => <small className="am-attachment" key={i}>Załącznik: {a.fileName}</small>)}</div>)}
        {!messages.length && <p className="am-empty">Brak wiadomości w tej rozmowie.</p>}</div>
        <form onSubmit={async event => {
          event.preventDefault(); if (busy || !text.trim()) return;
          setBusy(true); setFeedback('Wysyłanie…');
          try {
            await api(`/${encodeURIComponent(selected.id)}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
            setText(''); setFeedback('Odpowiedź wysłana.');
            try {
              const data = await api(`/${encodeURIComponent(selected.id)}/messages?offset=0`);
              if (!Array.isArray(data.messages)) throw new Error();
              setMessages(data.messages); setMessageOffset(0);
            } catch { setFeedback('Odpowiedź wysłana, ale nie udało się odświeżyć historii. Kliknij „Odśwież rozmowę”.'); }
          } catch (error) { setFeedback(`${(error as Error).message} Przed ponowną wysyłką odśwież rozmowę i sprawdź, czy odpowiedź dotarła.`); }
          finally { setBusy(false); }
        }}>
          <label>Odpowiedź do {selected.interlocutor?.login || 'kupującego'}<textarea rows={4} required maxLength={2000} disabled={busy} value={text} placeholder="Napisz odpowiedź…" aria-describedby="am-draft-note" onChange={event => setText(event.target.value)} /></label>
          <div className="am-composer-footer"><small id="am-draft-note">{text.length}/2000 · Szkic zachowany do opuszczenia strony</small><button className="button button-primary" disabled={busy || !text.trim()}>Wyślij odpowiedź</button></div>
        </form>
      </article>}
    </div>
  </section>;
}
