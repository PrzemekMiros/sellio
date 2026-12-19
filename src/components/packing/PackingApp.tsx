import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, ConfigProvider, Empty, Input, Select, Skeleton, Space, Statistic, Tabs, Tag, Typography } from 'antd';
import { BarcodeOutlined, InboxOutlined, PrinterOutlined, ReloadOutlined, UnorderedListOutlined } from '@ant-design/icons';
import AdminAntProvider from '../ui/AdminAntProvider';
import { basketFor, initialPackingState, pickingList, type PackingBoard, type PackingCommand, type PackingOrder } from '../../lib/packing';
import { packingRequest, packingSources, type PackingSource } from './data';
import PackingQueue from './PackingQueue';
import PackingStation from './PackingStation';
import PackingBaskets from './PackingBaskets';
import PickingList from './PickingList';
import PackingSettings from './PackingSettings';

type PackingAppProps = { demo?: boolean };

function PackingContent({ demo = false }: PackingAppProps) {
  const [sources, setSources] = useState<PackingSource[]>([]);
  const [source, setSource] = useState<PackingSource>();
  const [board, setBoard] = useState<PackingBoard>({ orders: [], state: initialPackingState() });
  const [loading, setLoading] = useState(true);
  const [saving, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const busy = saving || refreshing;
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [carrier, setCarrier] = useState('all');
  const [tab, setTab] = useState('queue');
  const [selected, setSelected] = useState<string[]>([]);
  const [station, setStation] = useState<string[]>([]);
  const [stationOrder, setStationOrder] = useState<PackingOrder>();
  const [baskets, setBaskets] = useState(false);
  const [settings, setSettings] = useState(false);
  const [picking, setPicking] = useState(false);
  const [scanCode, setScanCode] = useState('');
  const [printMode, setPrintMode] = useState<'cards' | 'list'>('cards');
  const [notice, setNotice] = useState('');
  const session = useRef('');
  const pending = useRef(false);
  const boardRef = useRef(board);
  const update = (value: PackingBoard) => { boardRef.current = value; setBoard(value); };
  const initialize = async () => {
    setLoading(true); setError('');
    try { const available = await packingSources(); setSources(available); setSource(available[0]); if (!available.length) setLoading(false); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Błąd połączenia.'); setLoading(false); }
  };
  useEffect(() => { session.current = crypto.randomUUID(); void initialize(); }, []);
  useEffect(() => {
    if (!source) return;
    let active = true;
    setLoading(true); setError(''); setSelected([]); setStation([]); setSearch(''); setCarrier('all');
    update({ orders: [], state: initialPackingState() });
    void packingRequest(source).then(value => { if (active) update(value); }).catch(reason => { if (active) setError(reason.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [source]);
  const refresh = async () => {
    if (!source) { await initialize(); return; }
    setRefreshing(true); setError('');
    try { update(await packingRequest(source)); setSelected([]); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Błąd odczytu.'); }
    finally { setRefreshing(false); }
  };
  const save = async (command: PackingCommand): Promise<boolean> => {
    if (!source || pending.current) return false;
    pending.current = true; setBusy(true); setError('');
    try { update(await packingRequest(source, { ...command, revision: boardRef.current.state.revision, session: session.current })); return true; }
    catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Zapis nie powiódł się. Odśwież kolejkę.');
      // Reconcile after conflicts/timeouts; never repeat a mutation automatically.
      try { update(await packingRequest(source)); } catch { /* Keep the error and last known board. */ }
      return false;
    } finally { pending.current = false; setBusy(false); }
  };
  const start = async (ids: string[]) => {
    if (!ids.length) return;
    if (await save({ action: 'claim', orderId: ids[0] })) { setStation(ids); setStationOrder(boardRef.current.orders.find(order => order.id === ids[0])); setPicking(false); setNotice(''); }
  };
  const closeStation = async () => {
    await save({ action: 'release', orderId: station[0] });
    setStation([]);
  };
  const finish = async (command: PackingCommand) => {
    if (!await save(command)) return false;
    const remaining = station.slice(1).filter(id => boardRef.current.orders.some(order => order.id === id && order.eligible) && !['packed', 'held'].includes(boardRef.current.state.records[id]?.status));
    setStation([]); setSelected(previous => previous.filter(id => id !== command.orderId));
    setNotice(command.action === 'complete' ? 'Zamówienie spakowane. Koszyk został zwolniony.' : 'Zamówienie odłożone do wyjaśnienia.');
    if (remaining.length) await start(remaining);
    return true;
  };
  const scanOrder = (raw = scanCode) => {
    const value = raw.trim(); setScanCode('');
    const basketId = board.state.baskets[value.toUpperCase().replace(/^KOSZ-/, '')];
    const matches = board.orders.filter(order => value.toUpperCase().startsWith('KOSZ-') ? order.id === basketId : order.number === value || order.id === value);
    if (matches.length !== 1) { setError(matches.length ? 'Kod wskazuje kilka zamówień. Wybierz zamówienie z kolejki.' : 'Nie znaleziono zamówienia dla tego kodu.'); return; }
    void start([matches[0].id]);
  };
  const scanRef = useRef(scanOrder);
  scanRef.current = scanOrder;
  useEffect(() => {
    if (station.length || baskets || settings || picking || loading || busy) return;
    let buffer = '', last = 0, started = 0;
    const listener = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement)?.closest('input, textarea, select, [contenteditable="true"], [role="combobox"]') || event.ctrlKey || event.altKey || event.metaKey) return;
      const now = performance.now();
      if (event.key === 'Enter') { if (buffer.length >= 3 && now - last < 100 && now - started < buffer.length * 80) { event.preventDefault(); scanRef.current(buffer); } buffer = ''; return; }
      if (event.key.length !== 1) return;
      if (now - last > 100) { buffer = ''; started = now; }
      buffer = (buffer + event.key).slice(-200); last = now;
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [station.length, baskets, settings, picking, loading, busy]);
  const activeOrders = board.orders.filter(order => order.eligible || board.state.records[order.id]?.status === 'packed');
  const statusOf = (id: string) => board.state.records[id]?.status === 'packed' ? 'packed' : board.state.records[id]?.status === 'held' ? 'held' : 'queue';
  const visible = activeOrders.filter(order => statusOf(order.id) === tab && (carrier === 'all' || order.carrier === carrier)
    && `${order.number} ${basketFor(board.state, order.id) || ''} ${order.items.map(item => `${item.name} ${item.sku} ${item.ean}`).join(' ')}`.toLocaleLowerCase('pl').includes(search.toLocaleLowerCase('pl'))).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const chosen = activeOrders.filter(order => selected.includes(order.id) && statusOf(order.id) === 'queue');
  const current = stationOrder?.id === station[0] ? stationOrder : undefined;
  const print = (mode: 'cards' | 'list') => { setPrintMode(mode); setTimeout(() => window.print(), 100); };
  return <section className="packing-app grid gap-4 min-w-0 text-[var(--text)] [&_.ant-card]:min-w-0 [&_.ant-card-body]:min-w-0 [&_.ant-table-wrapper]:min-w-0 [&_.ant-table-cell]:[overflow-wrap:anywhere] [&_.ant-table-measure-row]:!hidden" aria-label="Pakowanie zamówień" aria-busy={loading || refreshing}>

    {demo && <Alert type="info" showIcon message="Tryb demonstracyjny" description="Przykładowe zamówienia. Postęp jest zapisywany tylko w tej przeglądarce." />}
    {error && <Alert type="error" showIcon message={error} action={<Button size="small" disabled={busy || !!current} onClick={() => void refresh()}>Odśwież</Button>} />}
    {notice && <Alert type="success" showIcon message={notice} closable onClose={() => setNotice('')} />}
    <div className="packing-summary grid grid-cols-[repeat(4,_minmax(0,_1fr))] gap-3 [@media(max-width:600px)]:grid-cols-[repeat(2,_minmax(0,_1fr))]">{[['queue', 'Do spakowania'], ['packed', 'Spakowane'], ['held', 'Do wyjaśnienia']].map(([key, label]) => <Card key={key} size="small"><Statistic title={label} value={loading ? '—' : activeOrders.filter(order => statusOf(order.id) === key).length} /></Card>)}<Card size="small"><Statistic title="Wolne koszyki" value={loading ? '—' : Object.values(board.state.baskets).filter(id => !id).length} /></Card></div>
    <Card className="packing-workspace" classNames={{ body: "max-[600px]:!p-3" }}>
      <div className="packing-filters grid grid-cols-[minmax(160px,_1fr)_minmax(180px,_1.4fr)_minmax(180px,_1fr)_auto] items-center gap-3 [@media(max-width:1200px)]:grid-cols-[minmax(0,_1fr)_minmax(0,_1fr)] [@media(max-width:600px)]:grid-cols-[minmax(0,_1fr)] [&>*]:w-full [&>*]:min-w-0"><Select aria-label="Źródło zamówień" placeholder="Wybierz sklep" value={source?.id} disabled={loading || busy} options={sources.map(item => ({ label: item.name, value: item.id }))} onChange={id => setSource(sources.find(item => item.id === id))} />
        <Input data-filter-selected={!!search.trim()} aria-label="Szukaj w kolejce" allowClear placeholder="Numer zamówienia, produkt, SKU…" value={search} onChange={event => { setSearch(event.target.value); setSelected([]); }} />
        <Select data-filter-selected={carrier !== 'all'} aria-label="Przewoźnik" value={carrier} options={[{ value: 'all', label: 'Wszyscy przewoźnicy' }, ...[...new Set(activeOrders.map(order => order.carrier))].map(value => ({ value, label: value }))]} onChange={value => { setCarrier(value); setSelected([]); }} />
        <Space className="packing-toolbar justify-end [@media(max-width:600px)]:justify-start" wrap><Button icon={<InboxOutlined aria-hidden="true" />} disabled={loading || !source || busy} onClick={() => setBaskets(true)}>Koszyki</Button><Button icon={<ReloadOutlined aria-hidden="true" />} loading={refreshing} disabled={loading || busy} onClick={() => void refresh()}>Odśwież</Button><Button type="primary" disabled={loading || busy || !visible.some(order => statusOf(order.id) === 'queue')} onClick={() => void start(visible.filter(order => statusOf(order.id) === 'queue').map(order => order.id))}>Otwórz stanowisko</Button></Space>
      </div>
      <Tabs activeKey={tab} onChange={value => { setTab(value); setSelected([]); }} items={[{ key: 'queue', label: 'Do spakowania' }, { key: 'packed', label: 'Spakowane' }, { key: 'held', label: 'Do wyjaśnienia' }]} />
      <div className="packing-actions flex items-center justify-between gap-4 flex-wrap mb-4 [&>.ant-input-search]:max-w-[360px] max-[600px]:[&>.ant-input-search]:w-full max-[600px]:[&>.ant-input-search]:max-w-none"><Space wrap><Tag>{chosen.length} zaznaczonych</Tag><Button icon={<UnorderedListOutlined aria-hidden="true" />} disabled={!chosen.length || chosen.length > 100 || busy} onClick={() => setPicking(true)}>Lista zbierania</Button><Button icon={<PrinterOutlined aria-hidden="true" />} disabled={!chosen.length || busy} onClick={() => print('cards')}>Drukuj karty</Button></Space>
        <Input.Search aria-label="Kod zamówienia lub koszyka" prefix={<BarcodeOutlined aria-hidden="true" />} placeholder="Numer zamówienia / KOSZ-A" value={scanCode} disabled={busy || loading || !source} onChange={event => setScanCode(event.target.value)} onSearch={scanOrder} enterButton="Otwórz" />
      </div>
      {loading ? <Skeleton active paragraph={{ rows: 8 }} /> : !source ? <Empty description="Podłącz sklep lub Allegro, aby rozpocząć pakowanie."><Button href="/admin/integracje">Przejdź do integracji</Button></Empty> : !visible.length ? <Empty description="Brak zamówień spełniających filtry." /> : <PackingQueue orders={visible} state={board.state} selected={selected} busy={busy} onSelect={setSelected} onPack={ids => void start(ids)} onResume={id => void save({ action: 'resume', orderId: id })} />}
      <div className="packing-heading packing-footnote flex items-center justify-between gap-4 flex-wrap m-[16px_0_0] max-[600px]:[&>.ant-space]:w-full text-xs"><Typography.Text type="secondary">Kolejka obejmuje wybrane statusy zamówień z poprawnymi pozycjami. Zapis „Spakowano” dotyczy Sellnexo.</Typography.Text><Button disabled={!source || busy || loading} onClick={() => setSettings(true)}>Statusy do pakowania</Button></div>
    </Card>
    {current && <PackingStation key={current.id} order={current} state={board.state} busy={busy} error={error} remaining={station.length} onClose={() => void closeStation()} onSave={finish} />}
    {baskets && <PackingBaskets board={board} busy={busy} error={error} onClose={() => setBaskets(false)} onSave={save} />}
    {settings && <PackingSettings board={board} busy={busy} error={error} onClose={() => setSettings(false)} onSave={statuses => save({ action: 'statuses', statuses })} />}
    {picking && <PickingList orders={chosen} state={board.state} busy={busy} onClose={() => setPicking(false)} onAssign={() => void save({ action: 'assign', orderIds: chosen.map(order => order.id) })} onPack={() => void start(chosen.map(order => order.id))} onPrint={() => print('list')} />}
    <div className="packing-print hidden print:!block print:absolute print:inset-0 print:p-4 print:!visible print:!text-black print:!bg-white print:[&_*]:!visible print:[&_*]:!text-black print:[&_*]:!bg-white print:[&_article]:break-after-page print:[&_article:last-child]:break-after-auto print:[&_table]:w-full print:[&_table]:border-collapse print:[&_th]:border print:[&_th]:border-[#999] print:[&_th]:p-2 print:[&_th]:text-left print:[&_td]:border print:[&_td]:border-[#999] print:[&_td]:p-2 print:[&_td]:text-left">{printMode === 'list' ? <><h1>Lista zbierania</h1><table><thead><tr><th>Półka</th><th>Produkt / SKU</th><th>Szt.</th><th>Koszyki / zamówienia</th></tr></thead><tbody>{pickingList(chosen, board.state).map(row => <tr key={row.key}><td>{row.item.shelf || '—'}</td><td>{row.item.name} / {row.item.sku} {row.item.variant}</td><td>{row.quantity}</td><td>{row.destinations.join(', ')}</td></tr>)}</tbody></table></> : chosen.map(order => <article key={order.id}><h1>Karta pakowania #{order.number}</h1><p>{order.carrier} · {basketFor(board.state, order.id) ? `Koszyk ${basketFor(board.state, order.id)}` : 'Bez koszyka'}</p><ul>{order.items.map(item => <li key={item.id}>{item.shelf || 'Bez półki'} · {item.name} {item.variant} · SKU {item.sku || '—'} · {item.quantity} szt.</li>)}</ul>{order.note && <p>Uwagi: {order.note}</p>}</article>)}</div>
  </section>;
}
export default function PackingApp(props: PackingAppProps) { return <AdminAntProvider><ConfigProvider componentSize="middle" theme={{ token: { controlHeight: 42 } }}><PackingContent {...props} /></ConfigProvider></AdminAntProvider>; }
