import ReplyInput from './messages/ReplyInput';
import { ebayMessaging } from '../lib/ebay-messaging-adapter';
import { decodeMessageText } from '../lib/message-text';
import { messageLayout } from './ui/allegro-messages-layout';
import { createPortal } from 'react-dom';
import { Fragment, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { Alert, Avatar, Badge, Button, Drawer, Empty, Flex, Form, Input, Modal, Segmented, Skeleton, Spin, Tag, Tooltip, Typography, theme } from 'antd';
import { BulbOutlined, CheckCircleOutlined, ClockCircleOutlined, DownOutlined, LeftOutlined, PaperClipOutlined, ReloadOutlined, RightOutlined, SearchOutlined, SendOutlined } from '@ant-design/icons';
import { authenticatedFetch, isLocalPreview } from '../lib/auth';
import { isLocalAIEnvironment } from '../lib/local-ai';
import { useTranslation } from './messages/useTranslation';
import { useReplyStatus } from './messages/useReplyStatus';
import { pendingReplies } from '../lib/inbox-reply-count';
import { messageNeedsReply } from '../lib/message-reply-status';
import { createMessageListCache } from '../lib/message-list-cache';
import { createFilteredMessagePager } from '../lib/filtered-message-pages';
import { messageRequest } from '../lib/message-attachments';
import AllegroAttachment from './messages/AllegroAttachment';
import MessageAttachments from './messages/MessageAttachments';
import MessageCommerceContext from './messages/MessageCommerceContext';
import TranslatedMessage from './messages/TranslatedMessage';
import { LanguageControls, ReplyTranslation } from './messages/TranslationControls';
import { replyTemplates } from './messages/reply-templates';

const useHistoryLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type Thread = { id: string; closed?: boolean; conversationOffset?: number; title?: string; latestMessageId?: string; lastMessageDateTime?: string; lastMessageText?: string; needsReply?: boolean; interlocutor: { login: string }; read: boolean };
type Message = { id: string; text: string; createdAt: string; author: { login?: string }; attachments?: { fileName: string; url?: string; status?: string }[] };
const demoThreads: Thread[] = [
  { id: 'demo-1', interlocutor: { login: 'anna_kowalska' }, read: false },
  { id: 'demo-2', interlocutor: { login: 'marek_nowak' }, read: false },
  { id: 'demo-3', interlocutor: { login: 'kasia_85' }, read: true },
  { id: 'demo-4', interlocutor: { login: 'alex_uk' }, read: false },
  { id: 'demo-5', interlocutor: { login: 'ogrod_marzen' }, read: true },
  { id: 'demo-6', interlocutor: { login: 'piotr_tarasy' }, read: false },
];
const allegroEnglishExample = {
  login: 'alex_uk',
  messages: [
    ['buyer', 'Hello! Does the GardenPro 40V lawn mower include a battery and charger?'],
    ['shop', 'Hello! Yes, this set includes one 40V battery and a charger.'],
    ['buyer', 'Thank you! Can you also tell me the estimated delivery time to the UK?'],
  ],
};
const demoQuestions = ['Dzień dobry! Czy zamówienie zostanie wysłane jeszcze dzisiaj?', 'Czy ten produkt jest dostępny również w innym kolorze?', 'Dziękuję za pomoc. Przesyłka już dotarła!'];
const allegroExamples: Record<string, { login: string; messages: string[][] }> = {
  'demo-4': allegroEnglishExample,
  'demo-5': { login: 'ogrod_marzen', messages: [
    ['buyer', 'Dzień dobry, gdzie znajdę instrukcję montażu pergoli?'],
    ['shop', 'Dzień dobry! Instrukcja znajduje się w kieszeni pokrowca. Przesłaliśmy też jej kopię na adres e-mail z zamówienia.'],
  ] },
  'demo-6': { login: 'piotr_tarasy', messages: [
    ['buyer', 'Czy mogę odebrać zamówione donice osobiście w piątek?'],
    ['shop', 'Tak, donice będą gotowe do odbioru w piątek od godziny 10:00. Zapraszamy!'],
  ] },
};
const ebayExamples = [
  { login: 'garden_fan_uk', read: false, messages: [
    ['buyer', 'Hello! Does the GardenPro 40V lawn mower include a battery and charger?'],
    ['shop', 'Hello! Yes, this set includes one 40V battery and a charger.'],
    ['buyer', 'Thank you! Can you also tell me the estimated delivery time to the UK?'],
  ] },
  { login: 'patio_home_de', read: false, messages: [
    ['buyer', 'Guten Tag! Ist das Gartenmöbel-Set Verona auch in Grau erhältlich?'],
    ['shop', 'Guten Tag! Ja, das Set ist in Grau verfügbar.'],
    ['buyer', 'Vielen Dank. Kann ich zwei Sets zusammen bestellen?'],
  ] },
  { login: 'outdoor_weekend', read: false, messages: [
    ['buyer', 'Hi, I received the garden gazebo, but I cannot find the assembly instructions.'],
    ['shop', 'Hi! Please check the small pocket inside the cover bag. The instructions are usually packed there.'],
    ['buyer', 'I checked the bag, but the pocket is empty. Could you send me the instructions?'],
  ] },
  { login: 'anna_garden_pl', read: true, messages: [
    ['buyer', 'Dzień dobry, czy mogę otrzymać fakturę do zamówienia donic tarasowych?'],
    ['shop', 'Dzień dobry! Tak, proszę przesłać dane do faktury w odpowiedzi na tę wiadomość.'],
    ['buyer', 'Dziękuję, prześlę dane po potwierdzeniu zamówienia.'],
  ] },
  { login: 'green_corner_fr', read: true, messages: [
    ['buyer', 'Bonjour, le tuyau de jardin est arrivé, mais il manque un raccord.'],
    ['shop', 'Bonjour ! Vérifiez le petit carton au fond de la boîte. Le second raccord est emballé séparément.'],
    ['buyer', 'Je l’ai trouvé ! Tout est complet. Merci pour votre réponse rapide.'],
    ['shop', 'Avec plaisir ! Profitez bien de votre nouvel équipement de jardin.'],
  ] },
  { login: 'balcony_plants', read: false, messages: [
    ['buyer', 'Hello, can I collect my planters on Friday?'],
    ['shop', 'Hello! Your planters will be ready for collection on Friday from 10 am. See you then!'],
  ] },
];
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const noFiles: File[] = [];
const conversationAvatarStyle = { fontSize: 14, color: 'var(--text)', backgroundColor: 'color-mix(in srgb,var(--accent) 10%,var(--surface))', border: '1px solid color-mix(in srgb,var(--accent) 20%,var(--border))' };

export type MessageActions = { openList: () => void; openCompose: () => void };
const readerLayout = "flex flex-col min-w-0 min-h-0 [@media(min-width:1100px)]:grid [@media(min-width:1100px)]:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] [@media(min-width:1100px)]:grid-rows-[minmax(0,1fr)]";
const composerLayout = `${messageLayout["am-composer"]} [flex-shrink:1] p-[12px_24px_16px] max-h-[65%] min-h-0 overflow-auto [@media(min-width:1100px)]:[grid-column:2] [@media(min-width:1100px)]:[grid-row:1] [@media(min-width:1100px)]:min-w-0 [@media(min-width:1100px)]:min-h-0 [@media(min-width:1100px)]:h-full [@media(min-width:1100px)]:max-h-[none] [@media(min-width:1100px)]:p-4 [@media(max-width:1200px)]:p-[12px_16px] [@media(max-width:700px)]:max-h-[70%]`;

function ReaderSkeleton({ isEbay, label = 'Wczytywanie historii rozmowy' }: { isEbay: boolean; label?: string }) {
  return <div className={`${readerLayout} overflow-hidden bg-[var(--surface)]`}>
    <div role="status" aria-label={label}
      className="flex min-h-[120px] min-w-0 flex-1 flex-col gap-4 overflow-hidden px-6 py-4 max-[1200px]:px-4 max-[1100px]:gap-2 max-[1100px]:py-3 max-[1100px]:[&_.ant-skeleton-paragraph]:!hidden max-[1100px]:[&_.ant-skeleton-title]:!my-0">
      <Skeleton active avatar={{ size: 40 }} title={{ width: '32%' }} paragraph={{ rows: 1, width: '45%' }} />
      {['self-start w-4/5', 'self-end w-3/4', 'self-start w-3/5 max-[1100px]:hidden'].map((side, index) => (
        <div key={side} className={`${side} shrink-0 rounded-xl border border-[var(--border)] p-4 max-[1100px]:p-3`}>
          <Skeleton active title={{ width: '35%' }} paragraph={{ rows: 3 - index, width: ['100%', '65%', '45%'].slice(0, 3 - index) }} />
        </div>
      ))}
    </div>
    <div role="status" aria-label="Wczytywanie formularza odpowiedzi" className={`${composerLayout} !overflow-hidden`}>
      <div className={`${messageLayout['am-composer-box']} grid min-w-0 content-start gap-3 p-3 min-[1100px]:min-h-full`}>
        <Skeleton.Button active block style={{ height: 48 }} />
        {!isEbay && <Skeleton.Button active style={{ width: '42%', height: 20 }} />}
        <Skeleton.Button active style={{ width: '48%', height: 32 }} />
        <Skeleton.Button active block style={{ height: isEbay ? 88 : 180 }} />
        <div className="grid grid-cols-[40px_1fr_1.3fr_1.7fr] gap-2 pt-2">
          {[0, 1, 2, 3].map(key => <Skeleton.Button key={key} active block style={{ minWidth: 0, height: 40 }} />)}
        </div>
      </div>
    </div>
  </div>;
}

export default function AllegroMessages({ active = true, initialPreview = false, marketplace = 'allegro', actionsRef, onBusyChange, onReplyCountChange, onBackgroundCountChange, toolbarTarget }: { active?: boolean; initialPreview?: boolean; marketplace?: 'allegro' | 'ebay'; actionsRef?: Ref<MessageActions>; onBusyChange?: (busy: boolean) => void; onReplyCountChange?: (count: number | null) => void; onBackgroundCountChange?: (count: number | null) => void; toolbarTarget?: HTMLElement | null }) {
  const isEbay = marketplace === 'ebay';
  const marketplaceName = isEbay ? 'eBay' : 'Allegro';
  const replyId = isEbay ? 'ebay-reply' : 'am-reply';
  const { token } = theme.useToken();
  const replyRequiredTag = <Tag className={`am-reader-status ${messageLayout['am-reply-status']}`} icon={<ClockCircleOutlined aria-hidden="true" />} style={{ color: 'color-mix(in srgb, var(--danger) 30%, var(--text))', backgroundColor: 'color-mix(in srgb, var(--danger) 12%, var(--surface))', borderColor: 'color-mix(in srgb, var(--danger) 30%, var(--surface))' }}>Wymaga odpowiedzi</Tag>;
  const repliedTag = (label: string) => <Tag className={`am-replied ${messageLayout['am-reply-status']}`} icon={<CheckCircleOutlined aria-hidden="true" />} style={{ color: 'color-mix(in srgb, var(--success) 30%, var(--text))', backgroundColor: 'color-mix(in srgb, var(--success) 12%, var(--surface))', borderColor: 'color-mix(in srgb, var(--success) 30%, var(--surface))' }}>{label}</Tag>;
  const [savingClosure, setSavingClosure] = useState(false);
  const [threads, setThreads] = useState<Thread[]>([]), [messages, setMessages] = useState<Message[]>([]);
  const [selected, select] = useState<Thread | null>(null), [offset, setOffset] = useState(0), [messageOffset, setMessageOffset] = useState(0);
  const [historyLoad, setHistoryLoad] = useState<'auto' | 'manual' | null>('auto'), [sending, setSending] = useState(false), [aiGenerating, setAiGenerating] = useState(false), [loaded, setLoaded] = useState(false), [preview, setPreview] = useState(initialPreview);
  const [notice, setNotice] = useState<{ type: 'error' | 'success' | 'warning'; text: string } | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const pageSize = isEbay && !preview ? 25 : 20;
  const [hasNextPage, setHasNextPage] = useState(false);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const knownTotals = useRef(new Map<string, number>());
  function rememberTotal(key: string, total: number) {
    knownTotals.current.set(key, total);
    setTotalPages(total);
  }
  const requestsController = useRef(new AbortController());
  useEffect(() => { onBackgroundCountChange?.(null); }, [onBackgroundCountChange]);
  const [backgroundError, setBackgroundError] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [draftFiles, setDraftFiles] = useState<Record<string, File[]>>({});
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const attachmentInput = useRef<HTMLInputElement>(null);
  const [compose, setCompose] = useState(false), [newLogin, setNewLogin] = useState(''), [orderId, setOrderId] = useState(''), [newText, setNewText] = useState(''), [newError, setNewError] = useState('');
  const [buyerName, setBuyerName] = useState(''), [lookingUp, setLookingUp] = useState(false), [lookupRevision, setLookupRevision] = useState(0);
  const [query, setQuery] = useState(''), [filter, setFilter] = useState('all');
  const filteredPagers = useRef(new Map<string, ReturnType<typeof createFilteredMessagePager<Thread>>>());
  const listCache = useRef(createMessageListCache<any>());
  const cacheStarted = useRef(Date.now());
  const listRevision = useRef(0);
  const historyRevision = useRef(0);
  const [pendingFilter, setPendingFilter] = useState<string | null>(null);
  const readLatest = useCallback((id: string) => api(`/${encodeURIComponent(id)}/messages?offset=0&limit=1`), [preview, isEbay]);
  const [countRevision, refreshCount] = useState(0);
  const pendingIds = useRef<Set<string> | null>(null);
  const answeredDuringScan = useRef<Set<string> | null>(null);
  function invalidateList(recount = true) {
    if (recount) refreshCount(n => n + 1);
    listRevision.current++;
    setPendingFilter(null);
    setPartialThreads([]);
    listCache.current.clear();
    filteredPagers.current.clear();
    knownTotals.current.clear();
    cacheStarted.current = Date.now();
    replyStatus.reset();
  }
  const [partialThreads, setPartialThreads] = useState<Thread[]>([]);
  const [listOpen, setListOpen] = useState(false);
  const [drawerReady, setDrawerReady] = useState(false);
  useEffect(() => { setDrawerReady(true); }, []);
  const [olderBusy, setOlderBusy] = useState(false), [hasOlder, setHasOlder] = useState(false), [awayFromLatest, setAwayFromLatest] = useState(false);
  const sendingRef = useRef(false), history = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const scrollRestore = useRef<{ height: number; top: number } | null>(null);
  const olderPending = useRef(false);
  const demoHistory = useRef<Record<string, Message[]>>({});
  const demoList = useRef(isEbay ? ebayExamples.map((example, index) => ({ id: `ebay-demo-${index + 1}`, interlocutor: { login: example.login }, read: example.read })) : demoThreads.map(thread => ({ ...thread })));
  const text = selected ? drafts[selected.id] || '' : '';
  const files = selected ? draftFiles[selected.id] || noFiles : noFiles;
  const setFiles = (value: File[]) => { if (selected) setDraftFiles(previous => ({ ...previous, [selected.id]: value })); };
  const hasDraft = (id: string) => !!drafts[id]?.trim() || !!draftFiles[id]?.length;
  const setText = (value: string) => { if (selected) setDrafts(previous => ({ ...previous, [selected.id]: value })); };
  const busy = historyLoad !== null;
  const listBusy = pendingFilter !== null;
  const rowLocked = savingClosure || historyLoad === 'manual' || sending || aiGenerating || olderBusy;
  const locked = busy || rowLocked;
  const listLocked = listBusy || locked;
  useImperativeHandle(actionsRef, () => ({ openList: () => setListOpen(true), openCompose: () => { if (!locked) setCompose(true); } }), [locked]);
  useEffect(() => { onBusyChange?.(locked); }, [locked, onBusyChange]);
  const latestBuyer = messages.find(message => message.author.login === selected?.interlocutor.login && message.text.trim());
  const translation = useTranslation({ threadId: selected?.id || '', marketplace, demo: preview, source: text, latestBuyerText: latestBuyer?.text || '' });
  const replyStatus = useReplyStatus(threads, selected, messages, !listBusy && !busy && !isEbay && !preview && !isLocalPreview(), readLatest);


  const matchesFilter = (thread: Thread) => filter === 'all' || replyStatus.needsReply(thread) === true;

  async function api(path: string, init?: RequestInit) {
    if (init?.method && init.method !== 'GET') {
      const result = await rawApi(path, init);
      invalidateList(false);
      return result;
    }
    if (path.startsWith('?') || path.includes('limit=1')) {
      const result = await listCache.current.read(path, () => rawApi(path, init));
      if (result.warning) listCache.current.delete(path);
      return result;
    }
    const result = await rawApi(path, init);
    if (path.endsWith('/messages?offset=0') && Array.isArray(result.messages)) {
      listCache.current.set(`${path}&limit=1`, { messages: result.messages.slice(0, 1) });
    }
    return result;
  }
  const demoClosureKey = (id: string) => 'sellnexo:demo:closed:' + marketplace + ':' + id;
  async function rawApi(path: string, init?: RequestInit) {
    // Demo messages remain in component memory; no marketplace requests or writes.
    if (preview || isLocalPreview()) {
      const input = init?.method === 'POST' ? init.body instanceof FormData ? Object.fromEntries(init.body.entries()) : JSON.parse(String(init.body)) : null;
      const attachments = init?.body instanceof FormData ? (init.body.getAll('files') as File[]).map(file => ({ fileName: file.name })) : [];
      if (path === 'new') {
        const body = input;
        const thread = { id: `demo-${Date.now()}`, interlocutor: { login: body.login }, read: true };
        demoList.current = [thread, ...demoList.current];
        demoHistory.current[thread.id] = [{ id: `${Date.now()}`, text: body.text, attachments, createdAt: new Date().toISOString(), author: { login: 'Twój sklep' } }];
        return { thread };
      }
      const id = path.match(/^\/([^/]+)\/messages/)?.[1];
      const page = Number(new URLSearchParams(path.split('?')[1]).get('offset') || 0);
      if (!id) return { threads: demoList.current.slice(page, page + 20).map(thread => {
        const example = isEbay ? ebayExamples[Number(thread.id.replace('ebay-demo-', '')) - 1] : allegroExamples[thread.id];
        const latest = demoHistory.current[thread.id]?.[0];
        const lastMessageDateTime = latest?.createdAt || `2026-12-18T${String(9 + (example ? example.messages.length - 1 : 0)).padStart(2, '0')}:30:00Z`;
        let closed = false;
        try { closed = localStorage.getItem(demoClosureKey(thread.id)) === String(Date.parse(lastMessageDateTime)); } catch { /* Optional demo storage. */ }
        return {
          ...thread, closed, lastMessageDateTime,
          lastMessageText: latest?.text ?? example?.messages.at(-1)?.[1] ?? demoQuestions[demoThreads.findIndex(item => item.id === thread.id)],
          needsReply: demoHistory.current[thread.id] ? messageNeedsReply(demoHistory.current[thread.id], thread.interlocutor.login) : example ? example.messages.at(-1)?.[0] === 'buyer' : true,
        };
      }) };
      if (!demoHistory.current[id]) {
        const index = demoThreads.findIndex(thread => thread.id === id);
        const example = isEbay ? ebayExamples[Number(id.replace('ebay-demo-', '')) - 1] : allegroExamples[id];
        demoHistory.current[id] = example ? example.messages.map(([author, text], itemIndex) => ({ id: `${id}-${itemIndex + 1}`, text, createdAt: `2026-12-18T${String(9 + itemIndex).padStart(2, '0')}:30:00Z`, author: { login: author === 'shop' ? 'Twój sklep' : example.login } })).reverse() : [{ id: `${id}-1`, text: demoQuestions[index] || 'Dzień dobry!', createdAt: '2026-12-18T09:30:00Z', author: { login: demoList.current.find(thread => thread.id === id)?.interlocutor.login } }];
      }
      if (init?.method === 'POST') demoHistory.current[id].unshift({ id: String(Date.now()), text: input.text, attachments, createdAt: new Date().toISOString(), author: { login: 'Twój sklep' } });
      return { messages: demoHistory.current[id].slice(page, page + 20) };
    }
    if (isEbay) return ebayMessaging(path, init);
    const response = await authenticatedFetch('/v1/admin/allegro/messaging/' + (path === 'new' ? 'messages' : 'threads' + path), { ...init, signal: AbortSignal.any([requestsController.current.signal, AbortSignal.timeout(init?.body instanceof FormData ? 150000 : 30000)]) });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw Object.assign(new Error(data?.error || 'Nie udało się połączyć z Allegro. Spróbuj ponownie.'), { status: response.status });
    if (!init?.method || init.method === 'GET') {
      const field = path.includes('/messages') ? 'messages' : 'threads';
      if (!Array.isArray(data[field]) || data[field].length > 20 || data[field].some((item: Thread | Message) => !item?.id)) throw new Error('Allegro zwróciło nieprawidłową stronę wiadomości.');
    }
    return Array.isArray(data.messages)
      ? { ...data, messages: data.messages.map((message: Message) => ({ ...message, text: decodeMessageText(message.text) })) }
      : data;
  }
  function updateThreadSummary(thread: Thread, history: Message[]) {
    const latest = history.filter(message => Number.isFinite(Date.parse(message.createdAt)))
      .reduce<Message | undefined>((newest, message) => !newest || Date.parse(message.createdAt) > Date.parse(newest.createdAt) ? message : newest, undefined);
    if (!latest || Date.parse(latest.createdAt) < Date.parse(thread.lastMessageDateTime || '')) return thread;
    const sameVersion = isEbay && !preview ? thread.latestMessageId === latest.id
      : Date.parse(thread.lastMessageDateTime || '') === Date.parse(latest.createdAt);
    const updated = { ...thread, closed: sameVersion && thread.closed, latestMessageId: latest.id,
      lastMessageDateTime: latest.createdAt, lastMessageText: latest.text || (latest.attachments?.length ? 'Załącznik' : ''),
      needsReply: messageNeedsReply(history, thread.interlocutor.login) };
    setThreads(previous => previous.map(item => item.id === thread.id ? updated : item));
    return updated;
  }
  async function resolveReplyStatus(item: Thread) {
    if (item.closed) return false;
    if (typeof item.needsReply === 'boolean') return item.needsReply;
    const latest = await readLatest(item.id);
    const status = messageNeedsReply(latest.messages, item.interlocutor.login);
    if (status === undefined) throw new Error('Nie udało się ustalić statusu rozmowy. Ponów pobieranie listy.');
    return status;
  }

  async function load(page = 0, thread: Thread | null = null, openFirst = false, direction: 'first' | 'last' | 'unread' = 'first', sentMessageId?: string, requestedFilter = filter) {
    if (!thread && Date.now() - cacheStarted.current >= 60_000) invalidateList();
    // Opening a visible row must not cancel an in-progress scan or wait for its next page.
    const request = thread ? historyRevision : listRevision;
    const revision = ++request.current;
    const cancelled = () => revision !== request.current || requestsController.current.signal.aborted;
    const initialHistory = historyRevision.current;
    let readingConversation = !!thread;
    if (!thread) {
      if (page === 0 || requestedFilter !== filter) setTotalPages(knownTotals.current.get(requestedFilter) ?? null);
      setPendingFilter(requestedFilter);
      setPartialThreads([]);
      setBackgroundError('');
    }
    if (thread || openFirst) setHistoryLoad(thread ? 'manual' : 'auto');
    setNotice(null);
    try {
      let data;
      if (!thread && requestedFilter !== 'all' && !preview && !isLocalPreview()) {
        if (!filteredPagers.current.has(requestedFilter)) {
          filteredPagers.current.set(requestedFilter, createFilteredMessagePager<Thread>(pageSize, async providerOffset => {
            const batch = await api(`?offset=${providerOffset}`);
            if (batch.warning) throw new Error(batch.warning);
            return { items: batch.threads.map((item: Thread) => ({ ...item })), nextOffset: batch.nextOffset ?? providerOffset + batch.threads.length, hasMore: batch.hasMore ?? batch.threads.length === pageSize };
          }, async item => {
            item.needsReply = await resolveReplyStatus(item);
            return item.needsReply;
          }, 3));
        }
        data = await filteredPagers.current.get(requestedFilter)!(page / pageSize, cancelled, setPartialThreads);
      } else {
        data = await api(thread ? `/${encodeURIComponent(thread.id)}/messages?offset=${page}` : `?offset=${page}`);
      }
      if (cancelled()) return false;
      if (!Array.isArray(thread ? data.messages : data.threads)) throw new Error(`Nieprawidłowa odpowiedź ${marketplaceName}. Spróbuj ponownie.`);
      if (thread) { select(updateThreadSummary(thread, data.messages)); scrollRestore.current = null; setMessages(data.messages); setMessageOffset(data.nextOffset ?? page + data.messages.length); setHasOlder(data.hasMore ?? data.messages.length === pageSize); }
      else {
        setThreads(data.threads); setOffset(page); setFilter(requestedFilter); setLoaded(true); setHasNextPage(data.hasMore ?? data.threads.length === pageSize);
        if (Number.isSafeInteger(data.totalPages)) rememberTotal(requestedFilter, data.totalPages);
        if (!(data.hasMore ?? data.threads.length === pageSize)) rememberTotal(requestedFilter, page / pageSize + (data.threads.length ? 1 : 0));
        if ('warning' in data && typeof data.warning === 'string') setBackgroundError(data.warning);
        if (sentMessageId && !data.threads.some((item: Thread) => item.latestMessageId === sentMessageId)) { select(null); setMessages([]); setListOpen(true); return false; }
        if (openFirst && initialHistory === historyRevision.current && data.threads.length) {
          const matches = data.threads.filter((item: Thread) => sentMessageId ? item.latestMessageId === sentMessageId : matchesFilter(item) && item.interlocutor.login.toLocaleLowerCase('pl').includes(query.toLocaleLowerCase('pl')));
          const first = direction === 'last' ? matches.at(-1) : direction === 'unread' ? matches.find((item: Thread) => !item.read) || matches[0] : matches[0];
          if (!first) { setListOpen(true); return true; }
          readingConversation = true;
          const conversation = await api(`/${encodeURIComponent(first.id)}/messages?offset=0`);
          if (!Array.isArray(conversation.messages)) throw new Error('Nie udało się odczytać rozmowy. Wybierz ją ponownie.');
          if (cancelled() || initialHistory !== historyRevision.current) return false;
          select(updateThreadSummary(first, conversation.messages));
          scrollRestore.current = null; setMessages(conversation.messages); setMessageOffset(conversation.nextOffset ?? conversation.messages.length); setHasOlder(conversation.hasMore ?? conversation.messages.length === pageSize);
        }
      }
      return true;
    } catch (error) {
      if (cancelled() || (openFirst && initialHistory !== historyRevision.current)) return false;
      const accessDenied = [401, 403, 409].includes((error as { status?: number }).status || 0);
      if (accessDenied) { answeredDuringScan.current = null; pendingIds.current = null; onReplyCountChange?.(null); }
      if (isEbay && !preview && (readingConversation || accessDenied || !loaded)) {
        select(null); setMessages([]);
        // A broken conversation must not erase the successfully loaded inbox.
        // Access failures still clear account data, as before.
        if (!readingConversation || accessDenied) { setThreads([]); setLoaded(false); setHasNextPage(false); }
      }
      setNotice({ type: 'error', text: (error as Error).message }); return false;
    }
    finally {
      if (!cancelled()) {
        if (!thread) { setPendingFilter(null); setPartialThreads([]); }
        if (thread || (openFirst && initialHistory === historyRevision.current)) setHistoryLoad(null);
      }
    }
  }
  const opened = useRef(false);
  useEffect(() => {
    requestsController.current = new AbortController();
    setPreview(initialPreview || isLocalPreview());
    return () => {
      opened.current = false;
      listRevision.current++;
      historyRevision.current++;
      requestsController.current.abort();
      listCache.current.clear();
      filteredPagers.current.clear();
    };
  }, []);
  useEffect(() => {
    if (!active || opened.current) return;
    opened.current = true;
    void load(0, null, true, 'unread');
  }, [active]);

  useEffect(() => {
    if (!onReplyCountChange) return;
    const answered = new Set<string>();
    answeredDuringScan.current = answered;
    const cancelled = () => answeredDuringScan.current !== answered;
    const size = isEbay && !initialPreview && !isLocalPreview() ? 25 : 20;
    void pendingReplies<Thread>(size, offset => api(`?offset=${offset}`), resolveReplyStatus, cancelled)
      .then(ids => {
        if (!ids || cancelled()) return;
        for (const id of answered) ids.delete(id);
        pendingIds.current = ids;
        onReplyCountChange(ids.size);
      })
      .catch(() => { /* Keep the last complete count when a provider fails. */ });
    return () => { answeredDuringScan.current = null; };
  }, [countRevision, onReplyCountChange]);

  useHistoryLayoutEffect(() => {
    const element = history.current;
    if (!element) return;
    const position = scrollRestore.current;
    element.scrollTop = position ? position.top + element.scrollHeight - position.height : element.scrollHeight;
    scrollRestore.current = null;
    followLatest.current = element.scrollHeight - element.scrollTop - element.clientHeight <= 80;
    setAwayFromLatest(element.scrollHeight - element.scrollTop - element.clientHeight > 80);
  }, [messages]);
  useEffect(() => {
    const element = history.current;
    if (!element) return;
    // Keep the first visible message in place when a translation above it changes height.
    const rows = Array.from(element.querySelectorAll<HTMLElement>('.am-message'));
    let anchor: HTMLElement | undefined;
    let top = 0;
    const remember = () => {
      if (followLatest.current) return;
      const edge = element.getBoundingClientRect().top;
      anchor = rows.find(row => row.getBoundingClientRect().bottom > edge);
      if (anchor) top = anchor.getBoundingClientRect().top - edge;
    };
    remember();
    element.addEventListener('scroll', remember, { passive: true });
    const observer = new ResizeObserver(() => {
      if (followLatest.current) {
        element.scrollTop = element.scrollHeight;
      } else if (anchor) {
        const shift = anchor.getBoundingClientRect().top - element.getBoundingClientRect().top - top;
        if (Math.abs(shift) >= 1) element.scrollTop += shift;
      }
    });
    observer.observe(element);
    rows.forEach(row => observer.observe(row));
    return () => { observer.disconnect(); element.removeEventListener('scroll', remember); };
  }, [messages]);

  async function loadOlder() {
    if (!selected || locked || !hasOlder || olderPending.current) return;
    olderPending.current = true; setOlderBusy(true); setNotice(null);
    try {
      const data = await api(`/${encodeURIComponent(selected.id)}/messages?offset=${messageOffset}`);
      if (!Array.isArray(data.messages)) throw new Error('Nie udało się odczytać starszych wiadomości.');
      const element = history.current;
      scrollRestore.current = element ? { height: element.scrollHeight, top: element.scrollTop } : null;
      setMessages(previous => [...previous, ...data.messages.filter((item: Message) => !previous.some(existing => existing.id === item.id))]);
      setMessageOffset(previous => data.nextOffset ?? previous + data.messages.length); setHasOlder(data.hasMore ?? data.messages.length === pageSize);
    } catch (error) { setNotice({ type: 'error', text: (error as Error).message }); }
    finally { olderPending.current = false; setOlderBusy(false); }
  }
  useEffect(() => {
    if (isEbay) return;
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
  }, [orderId, lookupRevision, isEbay]);

  async function sendNew() {
    if (sendingRef.current || lookingUp || !newLogin.trim() || (!isEbay && !uuid.test(orderId)) || !newText.trim() || newText.length > 2000) return;
    sendingRef.current = true; setSending(true); setNewError('');
    try {
      const result = await api('new', messageRequest({ login: newLogin, orderId, text: newText }, newFiles));
      const recipient = newLogin;
      setNewText(''); setNewFiles([]); setNewLogin(''); setOrderId(''); setCompose(false); setQuery(''); setFilter('all'); setListOpen(false);
      const liveEbay = isEbay && !preview;
      const listOk = await load(0, null, liveEbay, 'first', liveEbay ? result.messageId : undefined, 'all');
      const threadOk = typeof result.thread?.id === 'string' ? await load(0, { id: result.thread.id, interlocutor: { login: recipient }, read: true }) : true;
      setNotice({ type: listOk && threadOk ? 'success' : 'warning', text: preview ? 'Wiadomość dodana w demo. Nie została wysłana do klienta.' : listOk && threadOk ? `Wiadomość wysłana do ${marketplaceName}.` : 'Wiadomość wysłana. Rozmowa nie jest jeszcze widoczna — odśwież listę rozmów. Nie wysyłaj tej wiadomości ponownie.' });
    } catch (error) { setNewError(`${(error as Error).message} Sprawdź rozmowy przed ponowną wysyłką — wynik może być niepewny.`); }
    finally { sendingRef.current = false; setSending(false); }
  }
  async function sendReply() {
    if (!selected || locked || aiGenerating || sendingRef.current || !text.trim() || !translation.canSend) return;
    sendingRef.current = true; setSending(true); setNotice(null);
    try {
      await api(`/${encodeURIComponent(selected.id)}/messages`, messageRequest({ text: translation.outgoing }, files));
      replyStatus.markAnswered(selected);
      answeredDuringScan.current?.add(selected.id);
      if (pendingIds.current?.delete(selected.id)) onReplyCountChange?.(pendingIds.current.size);
      setText('');
      setFiles([]);
      translation.clearReply();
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
      if (preview && !isLocalAIEnvironment()) setText('Dziękuję za wiadomość. Sprawdzę szczegóły i wrócę do Ciebie z konkretną informacją.');
      else {
        const response = await authenticatedFetch('/v1/admin/ai/message-replies', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recipient: selected.interlocutor.login, messages: context, marketplace, threadId: selected.id, conversationOffset: selected.conversationOffset ?? 0 }), signal: AbortSignal.timeout(120000) });
        const data = await response.json().catch(() => null);
        if (!response.ok || typeof data?.reply !== 'string') throw new Error(data?.error || 'Nie udało się przygotować odpowiedzi AI.');
        setText(data.reply);
      }
      setNotice({ type: 'success', text: 'AI przygotowało szkic. Sprawdź treść przed wysłaniem.' });
    } catch (error) { setNotice({ type: 'error', text: (error as Error).message }); }
    finally { setAiGenerating(false); }
  }
  const matchesQuery = (thread: Thread) => thread.interlocutor?.login?.toLocaleLowerCase('pl').includes(query.toLocaleLowerCase('pl'));
  async function toggleClosure(thread: Thread) {
    if (locked || listBusy) return;
    const closed = !thread.closed;
    const demo = preview || isLocalPreview();
    const version = isEbay && !demo ? thread.latestMessageId : String(Date.parse(thread.lastMessageDateTime || ''));
    setSavingClosure(true);
    try {
      if (!version || version === 'NaN') throw new Error();
      if (demo) {
        if (closed) localStorage.setItem(demoClosureKey(thread.id), version);
        else localStorage.removeItem(demoClosureKey(thread.id));
      } else {
        const response = await authenticatedFetch(`/v1/admin/${marketplace}/conversation-closure`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ threadId: thread.id, version, closed }),
        });
        if (!response.ok || (await response.json()).closed !== closed) throw new Error();
      }
      const updated = { ...thread, closed, needsReply: true };
      select(updated);
      setThreads(rows => rows.map(row => row.id === thread.id ? updated : row));
      if (closed) {
        answeredDuringScan.current?.add(thread.id);
        pendingIds.current?.delete(thread.id);
      } else {
        answeredDuringScan.current?.delete(thread.id);
        pendingIds.current?.add(thread.id);
      }
      if (pendingIds.current) onReplyCountChange?.(pendingIds.current.size);
      invalidateList(!pendingIds.current);
      if (filter === 'reply' && !demo) await load(0);
    } catch {
      setNotice({ type: 'error', text: 'Nie udało się zmienić statusu rozmowy. Spróbuj ponownie.' });
    } finally { setSavingClosure(false); }
  }

  const threadLabel = (thread: Thread) => thread.closed ? 'Zakończona'
    : replyStatus.needsReply(thread) === true ? 'Wymaga odpowiedzi'
    : replyStatus.needsReply(thread) === false ? 'Odpowiedziano' : 'Status odpowiedzi nieznany';
  const visible = threads.filter(thread => matchesFilter(thread) && matchesQuery(thread));
  const filteringReplies = pendingFilter === 'reply';
  const changingFilter = pendingFilter !== null && pendingFilter !== filter;
  const showListSpinner = filteringReplies || changingFilter || (busy && !loaded);
  const drawerThreads = filteringReplies ? partialThreads.filter(thread => replyStatus.needsReply(thread) === true && matchesQuery(thread)) : changingFilter ? [] : visible;
  const loadingRows = (busy || listBusy) && (!loaded || changingFilter || filteringReplies) && !drawerThreads.length;
  const selectedIndex = visible.findIndex(thread => thread.id === selected?.id);
  const previousThread = selectedIndex > 0 ? visible[selectedIndex - 1] : undefined;
  const nextThread = visible[selectedIndex + 1];
  const navigate = (direction: -1 | 1) => {
    const target = direction === 1 ? nextThread : previousThread;
    if (target) void load(0, target);
    else void load(Math.max(0, offset + direction * pageSize), null, true, direction === 1 ? 'first' : 'last');
  };
  const chronological = messages.slice().reverse();
  const dayLabel = (date: string) => new Date(date).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Warsaw' });
  if (!active && !loaded) return null;
  return <section className={`am-page ${messageLayout["am-page"]} ${selected ? 'am-reading' : ''} ${preview ? messageLayout["am-demo"] + " am-demo" : ''}`} aria-label={`Wiadomości klientów ${marketplaceName}`}>
    {backgroundError && <Alert showIcon type="warning" message={backgroundError} action={<Button onClick={() => { invalidateList(); void load(0); }} disabled={locked}>Ponów pobieranie</Button>} />}
    {notice && notice.type !== 'success' && <Alert showIcon type={notice.type} message={notice.text} closable onClose={() => setNotice(null)} />}
    <div className={`am-workspace ${messageLayout["am-workspace"]} grid grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] h-[max(640px,calc(100dvh_-_210px))] overflow-hidden`} aria-busy={locked}>
      {!selected && busy ? <ReaderSkeleton isEbay={isEbay} label={`Ładowanie wiadomości ${marketplaceName}`} /> : !selected ? (
        <div className="grid place-items-center p-6">
          {!loaded ? (
            <Button icon={<ReloadOutlined />} onClick={() => void load(0, null, true, 'unread')}>Ponów ładowanie rozmów</Button>
          ) : threads.length ? (
            <Button onClick={() => setListOpen(true)}>Otwórz listę rozmów</Button>
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Brak rozmów" />
          )}
        </div>
      ) : <article className={`am-reader relative ${readerLayout}`}>
        <div className={`am-history ${messageLayout["am-history"]} flex-1 min-h-[120px] overflow-auto [overflow-anchor:none] flex flex-col gap-4 p-[16px_24px] [@media(min-width:1100px)]:[grid-column:1] [@media(min-width:1100px)]:[grid-row:1] [@media(min-width:1100px)]:min-w-0 [@media(min-width:1100px)]:min-h-0 [@media(max-width:1200px)]:p-[12px_16px]`} ref={history} onWheel={() => { followLatest.current = false; }} onTouchMove={() => { followLatest.current = false; }} onPointerDown={() => { followLatest.current = false; }} onKeyDown={() => { followLatest.current = false; }} onScroll={event => { const el = event.currentTarget; const away = el.scrollHeight - el.scrollTop - el.clientHeight > 80; followLatest.current = !away; setAwayFromLatest(away); }}>
          <header className={`am-reader-heading ${messageLayout["am-reader-heading"]} flex shrink-0 items-center gap-3 [@media(max-width:1200px)]:p-[12px_16px] [@media(max-width:700px)]:flex-wrap [@media(max-width:700px)]:gap-2`}>
            <Avatar className={`am-avatar ${messageLayout["am-avatar"]} am-reader-avatar`} style={conversationAvatarStyle} size={40}>{selected.interlocutor.login.slice(0, 2).toUpperCase()}</Avatar>
            <div className="am-reader-identity min-w-0 flex-1 flex flex-col gap-[5px]">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
                <Typography.Text strong className={`am-reader-name ${messageLayout["am-reader-name"]}`}>{selected.interlocutor.login}</Typography.Text>
              </div>
              {selected.title && <Typography.Text type="secondary">{selected.title}</Typography.Text>}
              <div className={`am-reader-subtitle ${messageLayout["am-reader-subtitle"]} flex items-center gap-[6px]`}>
                {selected.closed || replyStatus.needsReply(selected) === true ? (
                  <Tooltip placement="bottom" arrow={false} trigger={['hover', 'focus']} mouseEnterDelay={0.25}
                    classNames={{ root: 'am-status-tooltip' }}
                    title={<span className="flex items-center gap-2 px-0.5 py-0.5 text-left">
                      {selected.closed
                        ? <ClockCircleOutlined aria-hidden="true" className="!text-[var(--danger)]" />
                        : <CheckCircleOutlined aria-hidden="true" className="!text-[var(--success)]" />}
                      {selected.closed ? 'Przywróć do odpowiedzi' : 'Oznacz jako zakończona'}
                    </span>}>
                    <button type="button" className="inline-flex cursor-pointer rounded-md border-0 bg-transparent p-0 disabled:cursor-wait"
                      disabled={locked || listBusy} aria-busy={savingClosure} onClick={() => void toggleClosure(selected)}>
                      {selected.closed ? repliedTag('Zakończona') : replyRequiredTag}
                    </button>
                  </Tooltip>
                ) : replyStatus.needsReply(selected) === false ? repliedTag('Odpowiedziano') : <Typography.Text type="secondary">Status odpowiedzi nieznany</Typography.Text>}
              </div>
            </div>
          </header>
          {hasOlder && <div className={`am-history-more ${messageLayout["am-history-more"]} shrink-0`}><Button loading={olderBusy} disabled={locked} onClick={() => void loadOlder()}>Wczytaj starsze wiadomości</Button></div>}
          {chronological.map((message, index) => <Fragment key={selected.id + '/' + message.id}>
            {(!index || dayLabel(chronological[index - 1].createdAt) !== dayLabel(message.createdAt)) && <div className={`am-day ${messageLayout["am-day"]} flex items-center gap-4 shrink-0`}><span>{dayLabel(message.createdAt)}</span></div>}
            <div className={`am-message ${messageLayout["am-message"]} ${message.author.login && message.author.login !== selected.interlocutor.login ? messageLayout["am-message-own"] + " am-message-own" : ''}`}><div className={`am-message-meta ${messageLayout["am-message-meta"]} flex [align-items:baseline] flex-wrap gap-[6px_24px] justify-between m-[0_2px_8px]`}><span>{message.author.login || 'Uczestnik rozmowy'}</span><time dateTime={message.createdAt} title={new Date(message.createdAt).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' })}>{new Date(message.createdAt).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Warsaw' })}</time></div><div className={`am-message-body ${messageLayout["am-message-body"]} p-[12px_16px]`}><TranslatedMessage text={message.text} enabled eager={message.id === latestBuyer?.id} translate={translation.translate} />{message.attachments?.map((attachment, index) => !isEbay && !preview ? <AllegroAttachment key={attachment.url || index} {...attachment} /> : <Tag icon={<PaperClipOutlined />} key={index}>{isEbay && attachment.url?.startsWith('https://') ? <a href={attachment.url} target="_blank" rel="noopener noreferrer">{attachment.fileName}</a> : attachment.fileName}</Tag>)}</div></div>
          </Fragment>)}
          {!messages.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Brak wiadomości w tej rozmowie" />}
        </div>
        {busy && !sending && <div className="absolute inset-0 z-[2] grid min-h-0 grid-rows-[minmax(0,1fr)]">
          <ReaderSkeleton isEbay={isEbay} />
        </div>}
        {awayFromLatest && <div className={`am-latest ${messageLayout["am-latest"]} relative h-0 [z-index:1] flex justify-center [@media(min-width:1100px)]:[grid-column:1] [@media(min-width:1100px)]:[grid-row:1] [@media(min-width:1100px)]:[align-self:end]`}><Button size="small" icon={<DownOutlined aria-hidden="true" />} onClick={() => history.current?.scrollTo({ top: history.current.scrollHeight, behavior: 'smooth' })}>Do najnowszej wiadomości</Button></div>}
        <form className={`am-composer ${composerLayout}`} onSubmit={event => { event.preventDefault(); void sendReply(); }}>
          <div className={`am-composer-box ${messageLayout["am-composer-box"]} grid [align-content:start] gap-3 p-3 [@media(min-width:1100px)]:min-h-[100%]`}>
            <MessageCommerceContext key={`${marketplace}:${selected.id}`} marketplace={marketplace} threadId={selected.id} conversationOffset={selected.conversationOffset} demo={preview || isLocalPreview()} />
            {!isEbay && <label className={`am-reply-label ${messageLayout["am-reply-label"]}`} htmlFor={replyId}>Odpowiedź do {selected.interlocutor.login}</label>}
            <LanguageControls state={translation} disabled={locked} />
            <ReplyInput className={replyId === "am-reply" ? "!min-h-[180px] !max-h-[260px]" : undefined} id={replyId} aria-label={isEbay ? `Odpowiedź do ${selected.interlocutor.login}` : undefined} autoSize={{ minRows: 3, maxRows: 8 }} maxLength={2000} disabled={locked} value={text} onChange={event => setText(event.target.value)} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void sendReply(); } }} placeholder="Wpisz odpowiedź" />
            <ReplyTranslation state={translation} source={text} disabled={locked} setSource={setText} />
            <MessageAttachments allowPdf={!isEbay} files={files} onChange={setFiles} disabled={locked} inputRef={attachmentInput} hideButton />
            <Flex className={`am-composer-footer ${messageLayout["am-composer-footer"]} mt-auto p-[8px_0_0]`} justify="space-between" align="center" gap={12} wrap><Flex gap={8} wrap><Button size="middle" htmlType="button" aria-label="Załącz plik" title={isEbay ? "Załącz plik" : "Załącz plik JPG, PNG lub PDF (do 2 MB)"} icon={<PaperClipOutlined />} disabled={locked || files.length >= 5} onClick={() => attachmentInput.current?.click()} /><Button size="middle" htmlType="button" disabled={locked} onClick={() => setTemplatesOpen(true)}>Wstaw</Button><Button size="middle" htmlType="button" icon={<BulbOutlined aria-hidden="true" />} loading={aiGenerating} disabled={locked || !messages.length} onClick={() => void generateAIReply()}>Napisz z AI</Button><Button size="middle" type="primary" htmlType="submit" icon={<SendOutlined aria-hidden="true" />} loading={sending} disabled={locked || !text.trim() || !translation.canSend}>{translation.needsTranslation ? (preview ? `Dodaj ${translation.targetLabel} w demo` : `Wyślij ${translation.targetLabel}`) : preview ? 'Dodaj odpowiedź w demo' : 'Wyślij odpowiedź'}</Button></Flex></Flex>
            <Modal centered wrapClassName="min-[901px]:!left-[var(--sidebar-width)]" title="Wybierz gotową odpowiedź" open={templatesOpen} onCancel={() => setTemplatesOpen(false)} footer={<Button onClick={() => setTemplatesOpen(false)}>Anuluj</Button>} width={640} destroyOnHidden><Typography.Paragraph type="secondary">Wybierz odpowiedź i dopasuj ją przed wysłaniem.{text.trim() ? ' Wybrana odpowiedź zastąpi obecną treść.' : ''}</Typography.Paragraph><div className="grid gap-3 max-h-[60vh] overflow-y-auto p-1">{replyTemplates.map(template => <Button key={template.id} block disabled={locked} className="!h-auto !whitespace-normal !items-start !justify-start !text-left !px-4 !py-3" onClick={() => { setText(template.text); setTemplatesOpen(false); }}><span className="block min-w-0"><span className="block font-semibold mb-1">{template.title}</span><span className="block text-[var(--muted)] text-[13px] leading-normal">{template.text}</span></span></Button>)}</div></Modal>
          </div>
        </form>
        {toolbarTarget && createPortal(<Flex className="am-conversation-controls" role="group" aria-label="Nawigacja rozmów" gap={0}><Button type="text" size="middle" aria-label="Poprzednia rozmowa" icon={<LeftOutlined />} disabled={listLocked || (!previousThread && !offset)} onClick={() => navigate(-1)} /><Button type="text" size="middle" aria-label="Następna rozmowa" icon={<RightOutlined aria-hidden="true" />} disabled={listLocked || (!nextThread && !hasNextPage)} onClick={() => navigate(1)} /><Button type="text" icon={<ReloadOutlined />} aria-label="Odśwież rozmowę" loading={busy} disabled={listLocked} onClick={() => { invalidateList(); void load(0, selected); }} /></Flex>, toolbarTarget)}
      </article>}
    </div>
    <Drawer title={
      <Flex align="center" gap={10}>
        <span>Rozmowy</span>
        <Tag aria-hidden="true" bordered={false} className="!m-0 !font-normal">{marketplaceName}</Tag>
        {showListSpinner && (
          <span className="inline-flex shrink-0 items-center" aria-hidden="true">
            <Spin size="small" />
          </span>
        )}
      </Flex>
    } aria-label="Rozmowy" closable={{ placement: 'end' }} extra={<Tooltip title="Odśwież listę rozmów"><Button type="text" icon={<ReloadOutlined />} aria-label="Odśwież listę rozmów" loading={listBusy} disabled={listLocked} onClick={() => { invalidateList(); void load(0); }} /></Tooltip>} className={`am-conversations-drawer ${messageLayout["am-conversations-drawer"]}`} rootClassName="am-conversations-overlay" forceRender={drawerReady} motion={{ motionName: 'am-drawer-slide', motionAppear: true, motionEnter: true, motionLeave: true, motionDeadline: 450 }} width="min(520px, 100vw)" open={listOpen} onClose={() => setListOpen(false)} footer={!loaded ? null : <nav className={`am-pagination ${messageLayout["am-pagination"]} flex flex-wrap items-center justify-between gap-2 p-[12px_16px]`} aria-label="Strony rozmów"><Button size="middle" disabled={listLocked || !offset} onClick={() => void load(0)}>Pierwsza</Button><Flex gap={8} align="center"><Button size="middle" icon={<LeftOutlined />} aria-label="Poprzednia strona rozmów" disabled={listLocked || !offset} onClick={() => void load(offset - pageSize)} /><Typography.Text className="whitespace-nowrap" aria-live="polite">{changingFilter || filteringReplies ? '…' : <>Strona {offset / pageSize + 1} z {totalPages === null ? '?' : Math.max(1, totalPages)}</>}</Typography.Text><Button size="middle" icon={<RightOutlined aria-hidden="true" />} aria-label="Następna strona rozmów" disabled={listLocked || !hasNextPage} onClick={() => void load(offset + pageSize)} /></Flex></nav>}>
      <div className={`am-filters ${messageLayout["am-filters"]} grid shrink-0 gap-3 p-4`}>
        {backgroundError && <Alert showIcon type="warning" message={backgroundError} />}
        {notice?.type === 'error' && <Alert type="error" showIcon message={notice.text} />}
        <Input data-filter-selected={!!query.trim()} size="middle" allowClear prefix={<SearchOutlined />} aria-label="Szukaj rozmówcy na tej stronie" placeholder="Szukaj na tej stronie…" value={query} onChange={event => setQuery(event.target.value)} />
        <Segmented block size="middle" className="[&_.ant-segmented-item-label]:!px-2 max-[380px]:[&_.ant-segmented-item-label]:!px-1 max-[380px]:[&_.ant-segmented-item-label]:!text-[11px]" aria-label="Filtr rozmów" value={pendingFilter ?? filter} disabled={locked} onChange={value => { if (preview || isLocalPreview()) setFilter(String(value)); else void load(0, null, false, 'first', undefined, String(value)); }} options={[{ value: 'all', label: 'Wszystkie' }, { value: 'reply', label: 'Odpowiedz' }]} />
        {showListSpinner && <span className="sr-only" role="status" aria-label={filteringReplies ? 'Wyszukiwanie rozmów wymagających odpowiedzi' : 'Pobieranie listy rozmów'} />}
        {loaded && !showListSpinner && <Typography.Text type="secondary" role="status">{visible.length} z {threads.length} rozmów na tej stronie</Typography.Text>}
      </div>
      <div className={`am-thread-list ${messageLayout["am-thread-list"]} flex flex-1 flex-col gap-2 min-h-0 overflow-auto p-3`} aria-busy={busy || listBusy}>
        {loadingRows ? <div className={`am-loading ${messageLayout["am-loading"]} p-[24px_12px] grid gap-6`} role="status" aria-label="Ładowanie rozmów"><Skeleton active avatar paragraph={{ rows: 2 }} /><Skeleton active avatar paragraph={{ rows: 2 }} /></div> : drawerThreads.map(thread => <button key={thread.id} className={`am-thread ${messageLayout["am-thread"]} relative flex shrink-0 w-full items-center gap-3 px-4 py-3`} disabled={rowLocked} aria-pressed={selected?.id === thread.id} onClick={async () => { if (await load(0, thread)) setListOpen(false); }}>
          <Avatar className={`am-avatar ${messageLayout["am-avatar"]}`} style={conversationAvatarStyle} size={40}>{thread.interlocutor.login.slice(0, 2).toUpperCase()}</Avatar><span className={`am-thread-copy ${messageLayout["am-thread-copy"]} grid gap-1.5 flex-1 min-w-0`}><strong title={thread.interlocutor.login}>{thread.interlocutor.login}</strong>
            <span className="am-thread-meta flex items-center gap-2">
              {thread.lastMessageDateTime && Number.isFinite(Date.parse(thread.lastMessageDateTime)) && <time className="am-thread-date shrink-0 text-[11px] text-muted" dateTime={thread.lastMessageDateTime} title="Ostatnia wiadomość">{new Date(thread.lastMessageDateTime).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Warsaw' })}</time>}
              <Tooltip title={threadLabel(thread)}>
                <span className="am-thread-status inline-flex min-w-0 items-center gap-1 text-[11px] font-semibold" data-status={thread.closed ? 'closed' : replyStatus.needsReply(thread) === true ? 'pending' : replyStatus.needsReply(thread) === false ? 'replied' : 'unknown'}>
                  {replyStatus.needsReply(thread) === false ? <CheckCircleOutlined aria-hidden="true" /> : <ClockCircleOutlined aria-hidden="true" />}
                  <span className="truncate max-[480px]:sr-only">{threadLabel(thread)}</span>
                </span>
              </Tooltip>
            </span>
            {thread.title && <span title={thread.title}>{thread.title}</span>}
            {thread.lastMessageText && <span className="am-thread-preview" title={thread.lastMessageText}>{thread.lastMessageText}</span>}
            {hasDraft(thread.id) && <span>Szkic odpowiedzi</span>}</span>{!thread.read && <Tooltip title="Nieprzeczytana wiadomość"><Badge color={token.colorPrimary} aria-label="Nieprzeczytana wiadomość" /></Tooltip>}<RightOutlined aria-hidden="true" className="text-xs text-muted" />
        </button>)}
        {!busy && !listBusy && !visible.length && <div className={`am-empty ${messageLayout["am-empty"]} p-[24px_12px]`}><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={query || filter !== 'all' ? 'Brak pasujących rozmów na tej stronie' : loaded ? 'Brak rozmów na tej stronie' : 'Nie udało się wczytać rozmów'} />{query || filter !== 'all' ? <Button onClick={() => { setQuery(''); if (preview || isLocalPreview()) setFilter('all'); else void load(0, null, false, 'first', undefined, 'all'); }}>Wyczyść filtry</Button> : !loaded && <Button onClick={() => void load(offset)}>Spróbuj ponownie</Button>}{hasNextPage && <Button onClick={() => void load(offset + pageSize)}>Sprawdź kolejną stronę</Button>}</div>}
      </div>
    </Drawer>
    <Modal title="Nowa wiadomość do kupującego" className={messageLayout['am-compose-modal']} open={compose} onCancel={() => { if (!sending) setCompose(false); }} footer={null} maskClosable={!sending} closable={!sending} keyboard={!sending} width={600}>
      <Form layout="vertical" onFinish={() => void sendNew()} className="!mt-4 [&_.ant-form-item]:!mb-4 [&_.ant-form-item-extra]:!mt-1.5">
        {preview && <Alert type="info" showIcon message="Wiadomość demonstracyjna — bez wysyłki do klienta" style={{ marginBottom: token.margin }} />}
        {isEbay ? <Form.Item label="Login kupującego eBay" htmlFor="ebay-new-login" required><Input id="ebay-new-login" value={newLogin} disabled={sending} onChange={event => setNewLogin(event.target.value.trim())} placeholder="Login kupującego" /></Form.Item> : <Form.Item label="Identyfikator zamówienia Allegro" htmlFor="am-order" required extra={preview ? 'Przykładowy numer pozwoli przetestować formularz.' : 'Wklej pełny identyfikator zamówienia. Automatycznie znajdziemy kupującego.'} validateStatus={orderId && !uuid.test(orderId) ? 'error' : undefined} help={orderId && !uuid.test(orderId) ? 'Wpisz pełny identyfikator w formacie UUID.' : undefined}>
          <Input id="am-order" size="large" value={orderId} disabled={sending} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" onChange={event => { setNewLogin(''); setOrderId(event.target.value.trim()); setNewError(''); }} />
          {preview && <Button type="link" style={{ padding: 0 }} disabled={sending} onClick={() => setOrderId('5e2a4f40-a5a6-11ef-9992-73b2635ee427')}>Użyj przykładowego zamówienia</Button>}
        </Form.Item>}
        {!isEbay && <div role="status" aria-live="polite" className="mb-4">{lookingUp ? <Typography.Text type="secondary">Szukamy kupującego…</Typography.Text> : newLogin ? <Tag color="success">Odbiorca: {buyerName || newLogin}</Tag> : <Typography.Text type="secondary">Odbiorca pojawi się po podaniu zamówienia.</Typography.Text>}</div>}
        <Form.Item label="Wiadomość" htmlFor="am-new-text" required><Input.TextArea id="am-new-text" autoSize={{ minRows: 5, maxRows: 9 }} showCount maxLength={2000} disabled={sending} value={newText} onChange={event => setNewText(event.target.value)} placeholder="Napisz wiadomość…" /></Form.Item>
        {newError && <Alert type="error" showIcon message={newError} action={!newLogin && uuid.test(orderId) ? <Button onClick={() => setLookupRevision(value => value + 1)}>Ponów</Button> : undefined} style={{ marginBottom: token.margin }} />}
        <div className="pt-2"><MessageAttachments allowPdf={!isEbay} files={newFiles} onChange={setNewFiles} disabled={sending} /></div>
        <Flex className="!mt-5 border-t border-border !pt-4 max-[480px]:!flex-col-reverse max-[480px]:[&_.ant-btn]:!w-full" justify="flex-end" wrap gap={8}><Button disabled={sending} onClick={() => setCompose(false)}>Anuluj</Button><Button type="primary" htmlType="submit" icon={<SendOutlined aria-hidden="true" />} loading={sending} disabled={lookingUp || !newLogin || !newText.trim()}>{preview ? 'Dodaj wiadomość w demo' : 'Wyślij wiadomość'}</Button></Flex>
      </Form>
    </Modal>
    {notice?.type === 'success' && <Alert showIcon type="success" message={notice.text} closable onClose={() => setNotice(null)} />}
  </section>;
}
