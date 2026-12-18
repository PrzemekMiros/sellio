import { useEffect, useState } from 'react';
import { authenticatedFetch, isLocalPreview } from '../lib/auth';
import '../styles/allegro-messages.css';
type Thread = { id: string; interlocutor: { login: string }; read: boolean };
type Message = { id: string; text: string; createdAt: string; author: { login?: string }; attachments?: { fileName: string }[] };
export default function AllegroMessages() {
  const [threads, setThreads] = useState<Thread[]>([]), [messages, setMessages] = useState<Message[]>([]);
  const [selected, select] = useState<Thread | null>(null), [offset, setOffset] = useState(0), [messageOffset, setMessageOffset] = useState(0);
  const [busy, setBusy] = useState(true), [feedback, setFeedback] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [query, setQuery] = useState(''), [unread, setUnread] = useState(false), [loaded, setLoaded] = useState(false);
  const text = selected ? drafts[selected.id] || '' : '';
  const setText = (value: string) => { if (selected) setDrafts(previous => ({ ...previous, [selected.id]: value })); };
  async function api(path: string, init?: RequestInit) {
    const response = await authenticatedFetch('/v1/admin/allegro/messaging/threads' + path, { ...init, signal: AbortSignal.timeout(30000) });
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
    <header className="am-heading"><div><small>ALLEGRO · OBSŁUGA KLIENTA</small><h1>Wiadomości</h1><p>Rozmowy z kupującymi i odpowiedzi w jednym miejscu.</p></div><div className="am-actions"><a className="button" href="/admin/integracje">Ustawienia połączenia</a><button className="button" disabled={busy} onClick={() => void load(offset)}>Odśwież listę</button></div></header>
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
