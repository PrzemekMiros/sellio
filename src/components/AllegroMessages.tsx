import { useEffect, useState } from 'react';
import { authenticatedFetch, isLocalPreview } from '../lib/auth';
type Thread = { id: string; interlocutor: { login: string }; read: boolean };
type Message = { id: string; text: string; createdAt: string; author: { login?: string }; attachments?: { fileName: string }[] };
export default function AllegroMessages() {
  const [threads, setThreads] = useState<Thread[]>([]), [messages, setMessages] = useState<Message[]>([]);
  const [selected, select] = useState<Thread | null>(null), [offset, setOffset] = useState(0), [messageOffset, setMessageOffset] = useState(0);
  const [busy, setBusy] = useState(false), [feedback, setFeedback] = useState(''), [text, setText] = useState('');
  async function api(path: string, init?: RequestInit) {
    const response = await authenticatedFetch('/v1/admin/allegro/messaging/threads' + path, init);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Błąd pobierania wiadomości.');
    return data;
  }
  async function load(page = 0, thread: Thread | null = null) {
    setBusy(true); setFeedback('Pobieranie wiadomości…');
    try {
      if (isLocalPreview()) throw new Error('Tryb demo nie łączy się z kontem Allegro. Otwórz panel i połącz konto w Integracjach, aby pobierać prawdziwe wiadomości klientów.');
      const data = await api(thread ? `/${encodeURIComponent(thread.id)}/messages?offset=${page}` : `?offset=${page}`);
      if (thread) { setMessages(data.messages); setMessageOffset(page); select(thread); }
      else { setThreads(data.threads); setOffset(page); select(null); setMessages([]); }
      setFeedback((thread ? data.messages : data.threads).length ? '' : 'Brak wiadomości.');
    } catch (error) { setFeedback((error as Error).message); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, []);
  return <section aria-label="Wiadomości klientów Allegro">
    <button className="button" disabled={busy} onClick={() => void load()}>Pobierz wiadomości z Allegro</button>
    <a className="button" href="/admin/integracje">Integracje Allegro</a>
    <p role="status">{feedback}</p>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24 }}>
      <aside style={{ flex: '1 1 240px' }} aria-label="Rozmowy">
        {threads.map(thread => <p key={thread.id}><button className="button" disabled={busy} aria-pressed={selected?.id === thread.id} onClick={() => { setText(''); void load(0, thread); }}>{thread.interlocutor.login}{!thread.read && ' · Nieprzeczytana'}</button></p>)}
        <button className="button" disabled={busy || !offset} onClick={() => void load(offset - 20)}>Poprzednie rozmowy</button>
        <button className="button" disabled={busy || threads.length < 20} onClick={() => void load(offset + 20)}>Kolejne rozmowy</button>
      </aside>
      {selected && <article style={{ flex: '3 1 320px', minWidth: 0 }}>
        <h2>{selected.interlocutor.login}</h2>
        {messages.slice().reverse().map(message => <div key={message.id} style={{ padding: 16, borderBottom: '1px solid var(--border)', overflowWrap: 'anywhere' }}><strong>{message.author.login || 'Uczestnik rozmowy'}</strong> · <time>{new Date(message.createdAt).toLocaleString('pl-PL')}</time><p style={{ whiteSpace: 'pre-wrap' }}>{message.text}</p>{message.attachments?.map((a, i) => <p key={i}>Załącznik: {a.fileName}</p>)}</div>)}
        <button className="button" disabled={busy || !messageOffset} onClick={() => void load(messageOffset - 20, selected)}>Nowsze wiadomości</button>
        <button className="button" disabled={busy || messages.length < 20} onClick={() => void load(messageOffset + 20, selected)}>Starsze wiadomości</button>
        <form onSubmit={async event => { event.preventDefault(); if (busy) return; setBusy(true); setFeedback('Wysyłanie…'); try { await api(`/${encodeURIComponent(selected.id)}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }); setText(''); await load(0, selected); setFeedback('Odpowiedź wysłana.'); } catch (error) { setFeedback(`${(error as Error).message} Przed ponowną wysyłką odśwież rozmowę i sprawdź, czy odpowiedź dotarła.`); } finally { setBusy(false); } }}>
          <label>Odpowiedź<textarea style={{ display: 'block', width: '100%', boxSizing: 'border-box' }} rows={5} required maxLength={2000} disabled={busy} value={text} onChange={event => setText(event.target.value)} /></label>
          <button className="button button-primary" disabled={busy || !text.trim()}>Wyślij odpowiedź</button>
          <button type="button" className="button" disabled={busy} onClick={() => void load(0, selected)}>Odśwież rozmowę</button>
        </form>
      </article>}
    </div>
  </section>;
}
