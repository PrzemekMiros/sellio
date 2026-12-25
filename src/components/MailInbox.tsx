import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Alert, Avatar, Button, Checkbox, Collapse, Drawer, Empty, Flex, Input, Select, Segmented, Skeleton, Tag, Tooltip, Typography } from 'antd';
import { ClockCircleOutlined, CheckCircleOutlined, LeftOutlined, ReloadOutlined, RightOutlined, SearchOutlined, SettingOutlined, UnorderedListOutlined } from '@ant-design/icons';
import { mail, type MailBody, type MailRow } from '../lib/mail-client';
import { authenticatedFetch } from '../lib/auth';
import { messageLayout as ui } from './ui/allegro-messages-layout';
import ReplyComposer, { readerLayout, historyLayout, workspaceLayout } from './messages/ReplyComposer';
import { useTranslation } from './messages/useTranslation';

function needsReply(row: MailRow, account?: string | null) {
  return row.from.toLowerCase() !== account?.toLowerCase() && row.answered === false;
}

function ReplyStatus({ answered, compact = false }: { answered: boolean; compact?: boolean }) {
  const label = answered ? 'Odpowiedziano' : 'Wymaga odpowiedzi';
  const icon = answered ? <CheckCircleOutlined aria-hidden="true" /> : <ClockCircleOutlined aria-hidden="true" />;
  if (compact) return <Tooltip title={label}>
    <span className="am-thread-status inline-flex min-w-0 items-center gap-1 text-[11px] font-semibold" data-status={answered ? 'replied' : 'pending'}>
      {icon}<span className="truncate max-[480px]:sr-only">{label}</span>
    </span>
  </Tooltip>;
  const tone = answered ? 'var(--success)' : 'var(--danger)';
  return <Tag className={`${answered ? 'am-replied' : 'am-reader-status'} ${ui['am-reply-status']}`} icon={icon}
    style={{ color: `color-mix(in srgb, ${tone} 30%, var(--text))`, backgroundColor: `color-mix(in srgb, ${tone} 12%, var(--surface))`, borderColor: `color-mix(in srgb, ${tone} 30%, var(--surface))` }}>{label}</Tag>;
}

export default function MailInbox({ settings, preview, toolbar, onPendingChange }: { onPendingChange: (count: number | null) => void; settings: string; preview: boolean; toolbar: HTMLElement | null }) {
  const [open, setOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [attachments, setAttachments] = useState<Record<string, File[]>>({});
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const history = useRef<HTMLDivElement>(null);
  const last = useRef<string>('');
  const [account, setAccount] = useState<string | null>();
  const [folders, setFolders] = useState<{ value: string; label: string }[]>([]);
  const [folder, setFolder] = useState('INBOX');
  const [rows, setRows] = useState<MailRow[]>([]);
  const [selection, setSelected] = useState<MailRow>();
  const selected = rows.find(row => row.id === selection?.id);
  const [body, setBody] = useState<MailBody>();
  const [query, setQuery] = useState('');
  const [replyOnly, setReplyOnly] = useState(false);
  const [unread, setUnread] = useState(false);
  const [revision, refresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [posting, setPosting] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const key = JSON.stringify([account, folder, selected?.id]);
  const reply = drafts[key] || '';

  const files = attachments[key] || [];
  const locked = posting || generating;
  const setText = (value: string) => { setSent(false); setDrafts(old => ({ ...old, [key]: value })); };
  const translation = useTranslation({ marketplace: 'email', threadId: selected ? folder + ':' + selected.id : '', demo: preview, source: reply, latestBuyerText: body?.text.slice(0, 2000) || '' });
  function select(row?: MailRow) {
    last.current = row?.id || '';
    setSelected(row && { ...row }); setBody(undefined); setError(''); setSent(false);
  }
  useEffect(() => { if (sent && history.current) history.current.scrollTop = history.current.scrollHeight; }, [sent]);
  useEffect(() => {
    let active = true;
    setError(''); setLoading(true); setSelected(undefined); setBody(undefined); setRows([]);
    async function load() {
      const config = await mail.config();
      if (!active) return;
      setAccount(config?.email ?? null);
      if (!config) { onPendingChange(null); return; }
      const [list, messages] = await Promise.all([mail.folders(), mail.messages(folder)]);
      if (!active) return;
      setFolders(list.map(item => ({ label: item.name, value: item.path })));
      if (folder === 'INBOX') onPendingChange(messages.filter(row => needsReply(row, config.email)).length);
      setRows(messages);
      select(messages.find(m => m.id === last.current) || messages[0]);
    }
    load().catch(e => active && setError(e.message)).finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [folder, revision, onPendingChange]);

  useEffect(() => {
    if (!selection) return;
    let active = true;
    mail.read(folder, selection.id).then(result => active && setBody(result)).catch(e => active && setError(e.message));
    return () => { active = false; };
  }, [selection, folder]);

  async function send() {
    if (!selected || !body || !translation.canSend || locked) return;
    setPosting(true); setError(''); setSent(false);
    try {
      const outgoing = translation.outgoing.trim();
      const result = await mail.reply(folder, selected.id, outgoing, files);
      if (folder === 'INBOX') {
        const updated = rows.map(row => row.id === selected.id ? { ...row, answered: true } : row);
        setRows(updated);
        onPendingChange(updated.filter(row => needsReply(row, account)).length);
        if (result.statusSaved === false) setError('Odpowiedź wysłana. Serwer IMAP nie zapisał statusu odpowiedzi.');
      }
      setAnswers(old => ({ ...old, [key]: [...(old[key] || []), outgoing] }));
      setAttachments(old => ({ ...old, [key]: [] }));
      translation.clearReply();
      setDrafts(old => ({ ...old, [key]: '' }));
      setSent(true);
    } catch (e) {
      setError((e as Error).message + ' Sprawdź pocztę przed ponowną próbą.');
    } finally { setPosting(false); }
  }
  const visible = rows.filter(m => (!replyOnly || needsReply(m, account)) && (!unread || m.unread) && (m.from + ' ' + m.subject).toLocaleLowerCase('pl').includes(query.trim().toLocaleLowerCase('pl')));
  const index = visible.findIndex(m => m.id === selected?.id);
  async function generate() {
    if (!selected || !body || locked) return;
    setGenerating(true); setError('');
    try {
      if (preview) return setText('Dziękuję za wiadomość. Sprawdzę szczegóły i wrócę z odpowiedzią.');
      const result = await authenticatedFetch('/v1/admin/ai/message-replies', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ marketplace: 'email', recipient: selected.from,
          messages: [{ author: selected.from, text: body.text.slice(0, 4000) }] }),
        signal: AbortSignal.timeout(120000),
      });
      const data = await result.json();
      if (!result.ok || !data.reply) throw new Error(data.error || 'Nie udało się przygotować odpowiedzi.');
      setText(data.reply);
    } catch (e) { setError((e as Error).message); } finally { setGenerating(false); }
  }
  function bubble(author: string, text: string, own: boolean, date?: string | null) {
    return <div className={`am-message ${ui['am-message']} ${own ? 'am-message-own ' + ui['am-message-own'] : ''}`}>
      <div className={`am-message-meta ${ui['am-message-meta']} flex flex-wrap gap-2 justify-between m-[0_2px_8px] break-all`}>
        <span>{author}</span>{date && <time dateTime={date}>{new Date(date).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}</time>}
      </div>
      <div className={`am-message-body ${ui['am-message-body']} p-[12px_16px] whitespace-pre-wrap [overflow-wrap:anywhere]`}>{text}</div>
    </div>;
  }
  return <section className={`am-page [--accent:color-mix(in_srgb,var(--success)_70%,var(--text))] ${ui['am-page']} ${selected ? 'am-reading' : ''} ${preview ? ui['am-demo'] + ' am-demo' : ''}`} aria-label="Wiadomości e-mail">
    {toolbar && createPortal(<>
      <Button color="primary" variant="filled" className="am-select-conversation !text-[color:color-mix(in_srgb,var(--success)_62%,var(--text))]" icon={<UnorderedListOutlined aria-hidden="true" />} disabled={!account} onClick={() => setOpen(true)}>Wybierz rozmowę</Button>
      <Flex className="am-conversation-controls" role="group" aria-label="Nawigacja rozmów" gap={0}>
        <Button type="text" aria-label="Poprzednia rozmowa" icon={<LeftOutlined />} disabled={locked || index <= 0} onClick={() => select(visible[index - 1])} />
        <Button type="text" aria-label="Następna rozmowa" icon={<RightOutlined />} disabled={locked || !visible[index + 1]} onClick={() => select(visible[index + 1])} />
        <Button type="text" aria-label="Odśwież rozmowę" icon={<ReloadOutlined />} loading={loading} disabled={locked} onClick={() => refresh(n => n + 1)} />
      </Flex>
      <Button href={settings} icon={<SettingOutlined aria-hidden="true" />} aria-label="Ustawienia skrzynki" title="Ustawienia skrzynki" />
    </>, toolbar)}
    {error && <Alert showIcon type="error" message={error} />}
    <div className={workspaceLayout} aria-busy={loading}>
      {account === null ? <Empty className="self-center" description="Podłącz skrzynkę pocztową w Email responderze."><Button type="primary" href={settings}>Podłącz skrzynkę</Button></Empty>
        : !selected && !loading ? <Empty className="self-center" description="Brak wiadomości w folderze" /> :
        <article className={`am-reader relative ${readerLayout}`}>
          <div className={historyLayout} ref={history}>
            {!selected ? <Skeleton active avatar /> : <>
              <header className={`am-reader-heading ${ui['am-reader-heading']} flex shrink-0 items-center gap-3`}>
                <Avatar className={`am-avatar ${ui['am-avatar']} am-reader-avatar`} size={40}>{selected.from.slice(0, 2).toUpperCase()}</Avatar>
                <div className="am-reader-identity min-w-0 flex-1 flex flex-col gap-[5px]">
                  <Typography.Text strong className={`am-reader-name ${ui['am-reader-name']}`}>{selected.from}</Typography.Text>
                  <div className={`am-reader-subtitle ${ui['am-reader-subtitle']}`}>{selected.subject}</div>
                  {folder === 'INBOX' && selected.from !== account && selected.answered !== undefined && <div><ReplyStatus answered={selected.answered} /></div>}
                </div>
              </header>
              {selected.date && <div className={`am-day ${ui['am-day']} flex items-center gap-4 shrink-0`}><span>{new Date(selected.date).toLocaleDateString('pl-PL', { dateStyle: 'long' })}</span></div>}
              {body ? bubble(selected.from, body.text || 'Brak tekstu do wyświetlenia.', selected.from === account, selected.date) : !error && <Skeleton active />}
              {body?.attachments.map((a, i) => <Tag key={i}>{a.filename}</Tag>)}
              {answers[key]?.map((answer, i) => <div key={i} className="contents">{bubble(account!, answer, true)}</div>)}
            </>}
          </div>
          {selected && selected.from === account ? <div className={`am-composer ${ui['am-composer']} p-4 break-all`}>Do {body?.to}</div> :
          <ReplyComposer key={key} replyId="email-reply" replyLabel={selected ? 'Odpowiedź do ' + selected.from : 'Odpowiedź'}
            preview={preview} locked={locked || !body} sending={posting} aiGenerating={generating} canGenerate={!!body?.text}
            text={reply} setText={setText} files={files} setFiles={value => setAttachments(old => ({ ...old, [key]: value }))}
            translation={translation} sendReply={send} generateAIReply={generate}>
            <Collapse size="small" className="!overflow-hidden !rounded-lg !border !border-solid !border-[var(--border)] [&_.ant-collapse-header]:!bg-[var(--surface)] [&_.ant-collapse-header]:!p-3 [&_.ant-collapse-content]:!bg-[var(--surface)]" items={[{ key: 'details', label: 'Szczegóły wiadomości', children:
              <div className="grid gap-1 [overflow-wrap:anywhere]"><strong>{selected?.subject}</strong><span>Od {selected?.from}</span><span>Do {body?.to || account}</span></div> }]} />
            {sent && <Alert type="success" showIcon message={preview ? 'Odpowiedź dodana do folderu Wysłane w demo.' : 'Serwer SMTP przyjął odpowiedź.'} />}
          </ReplyComposer>}
        </article>}
    </div>
    <Drawer title={<Flex align="center" gap="small" className="min-w-0">
      <span>Rozmowy</span>
      {account && <Typography.Text type="secondary" ellipsis={{ tooltip: account }} className="min-w-0 !text-xs !font-normal">{account}</Typography.Text>}
    </Flex>} aria-label="Rozmowy" closable={{ placement: 'end' }}
      extra={<Button type="text" icon={<ReloadOutlined />} aria-label="Odśwież listę rozmów" loading={loading} disabled={locked} onClick={() => refresh(n => n + 1)} />}
      className={`am-conversations-drawer ${ui['am-conversations-drawer']}`} rootClassName="am-conversations-overlay [--accent:color-mix(in_srgb,var(--success)_70%,var(--text))]"
      motion={{ motionName: 'am-drawer-slide', motionAppear: true, motionEnter: true, motionLeave: true, motionDeadline: 450 }}
      width="min(520px, 100vw)" open={open && !!toolbar} onClose={() => setOpen(false)} footer={<div className="px-4 py-3">Do 30 najnowszych wiadomości w folderze</div>}>
      <div className={`am-filters ${ui['am-filters']} grid shrink-0 gap-3 p-4`}>
        <Select aria-label="Folder poczty" disabled={loading || locked} options={folders} value={folder} onChange={value => {
          select(); setFolder(value); setQuery(''); setUnread(false); setReplyOnly(false);
        }} />
        <Input allowClear prefix={<SearchOutlined />} placeholder="Szukaj nadawcy lub tematu" aria-label="Szukaj w poczcie" value={query} onChange={e => setQuery(e.target.value)} />
        {folder === 'INBOX' && <Segmented block aria-label="Filtr rozmów" value={replyOnly ? 'reply' : 'all'}
          onChange={value => setReplyOnly(value === 'reply')} options={[{ value: 'all', label: 'Wszystkie' }, { value: 'reply', label: 'Odpowiedz' }]} />}
        <Checkbox checked={unread} onChange={e => setUnread(e.target.checked)}>Tylko nieprzeczytane</Checkbox>
      </div>
      <div className={`am-thread-list ${ui['am-thread-list']} flex flex-1 flex-col gap-2 min-h-0 overflow-auto p-3`}>
        {loading ? <Skeleton active avatar /> : !visible.length ? <Empty description="Brak wiadomości" /> : visible.map(row =>
          <button key={row.id} type="button" disabled={locked} aria-pressed={selected?.id === row.id}
            className={`am-thread ${ui['am-thread']} relative flex shrink-0 w-full items-center gap-3 px-4 py-3`}
            onClick={() => { select(row); setOpen(false); }}>
            <Avatar className={`am-avatar ${ui['am-avatar']}`} size={40}>{row.from.slice(0, 2).toUpperCase()}</Avatar>
            <span className={`am-thread-copy ${ui['am-thread-copy']} grid gap-1.5 flex-1 min-w-0`}><strong>{row.from}</strong>
              <span className="am-thread-meta flex items-center gap-2">
                {row.date && <time className="am-thread-date shrink-0 text-[11px] text-muted" dateTime={row.date}>{new Date(row.date).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })}</time>}
                {folder === 'INBOX' && row.from !== account && row.answered !== undefined && <ReplyStatus compact answered={row.answered} />}
                {row.unread && <Tag color="success">Nowa</Tag>}
              </span>
              <span>{row.subject}</span></span>
          </button>)}
      </div>
    </Drawer>
  </section>;
}
