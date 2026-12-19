import { useState } from 'react';
import { Alert, Avatar, Button, Checkbox, Input, Modal, Progress, Space, Tag, Typography } from 'antd';
import { BarcodeOutlined, CheckOutlined, MinusOutlined, PlusOutlined, InboxOutlined } from '@ant-design/icons';
import { basketFor, type PackingOrder, type PackingState, type PackingCommand } from '../../lib/packing';

type Props = { order: PackingOrder; state: PackingState; busy: boolean; error: string; remaining: number; onClose: () => void; onSave: (command: PackingCommand) => Promise<boolean> };
export default function PackingStation({ order, state, busy, error, remaining, onClose, onSave }: Props) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [notesRead, setNotesRead] = useState(false);
  const [basketScanned, setBasketScanned] = useState(false);
  const [code, setCode] = useState('');
  const [scanMessage, setScanMessage] = useState('');
  const [hold, setHold] = useState(false);
  const [reason, setReason] = useState('');
  const basket = basketFor(state, order.id);
  const total = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const done = order.items.reduce((sum, item) => sum + (counts[item.id] || 0), 0);
  const ready = total > 0 && done === total && (!order.note || notesRead) && (!state.requireBasket || !basket || basketScanned);
  const scan = () => {
    const value = code.trim(); setCode('');
    if (!value) return;
    if (basket && value.toUpperCase() === `KOSZ-${basket}`) { setBasketScanned(true); setScanMessage('Koszyk potwierdzony.'); return; }
    const matches = order.items.filter(item => item.ean === value || item.sku === value);
    if (matches.length !== 1) { setScanMessage(matches.length ? 'Kod pasuje do kilku pozycji. Potwierdź właściwy wariant przy produkcie.' : 'Ten kod nie należy do produktów ani koszyka tego zamówienia.'); return; }
    const item = matches[0];
    if ((counts[item.id] || 0) >= item.quantity) { setScanMessage('Wszystkie sztuki tego produktu są już potwierdzone.'); return; }
    setCounts(previous => ({ ...previous, [item.id]: (previous[item.id] || 0) + 1 })); setScanMessage(`Dodano: ${item.name}.`);
  };
  return <Modal className="packing-station !top-0 !pb-0 !max-w-full" wrapClassName="packing-station-wrap !left-[var(--sidebar-width)] px-6 max-[900px]:!left-0 max-[900px]:px-4 max-[600px]:px-2" classNames={{ content: "flex flex-col max-h-[calc(100dvh-48px)] max-[600px]:max-h-[calc(100dvh-16px)]", body: "overflow-y-auto min-h-0", header: "shrink-0", footer: "shrink-0" }} centered title={<Space wrap><span>Pakowanie #{order.number}</span><Tag>{order.carrier}</Tag>{basket && <Tag>Koszyk {basket}</Tag>}</Space>}
    open width={980} onCancel={() => !busy && onClose()} maskClosable={false} keyboard={!busy} closable={!busy} footer={<div className="packing-station-footer flex items-center justify-between gap-4 flex-wrap [@media(max-width:600px)]:items-stretch">
      <Button disabled={busy} onClick={() => setHold(true)}>Do wyjaśnienia</Button>
      <Space wrap><Button disabled={busy} onClick={onClose}>Odłóż zamówienie</Button><Button type="primary" loading={busy} disabled={!ready} icon={<CheckOutlined aria-hidden="true" />}
        onClick={() => void onSave({ action: 'complete', orderId: order.id, snapshot: order.snapshot, counts, notesRead, basketScanned })}>Spakowano{remaining > 1 ? ' i następne' : ''}</Button></Space>
    </div>}>
    <div className="packing-stack grid gap-4 min-w-0">
      <Typography.Text type="secondary">Potwierdź każdą sztukę skanerem EAN/SKU lub przyciskami przy produkcie. Pozostało zamówień: {remaining}.</Typography.Text>
      {error && <Alert type="error" showIcon message={error} />}
      <Input.Search autoFocus aria-label="Skan produktu lub koszyka" prefix={<BarcodeOutlined aria-hidden="true" />} placeholder="Zeskanuj EAN, SKU lub koszyk i naciśnij Enter" value={code} disabled={busy} onChange={event => setCode(event.target.value)} onSearch={scan} enterButton="Potwierdź kod" />
      {scanMessage && <div role="status" className="packing-scan-message p-[8px_12px] text-[var(--text)] border-l-[3px] border-[var(--accent)] bg-[var(--control-background)]">{scanMessage}</div>}
      <div><Typography.Text strong>{done} / {total} szt. potwierdzonych</Typography.Text><Progress percent={Math.round(done / Math.max(1, total) * 100)} showInfo={false} /></div>
      <div className="packing-products grid gap-4 min-w-0">{order.items.map(item => <div key={item.id} className="packing-product flex items-center gap-4 p-4 [@media(max-width:600px)]:flex-wrap [@media(max-width:600px)]:p-3 border border-[var(--border)] rounded-md [&>.ant-avatar]:shrink-0">
        <Avatar shape="square" size={48} src={/^https?:\/\//.test(item.image) ? item.image : undefined} icon={<InboxOutlined aria-hidden="true" />} />
        <div className="packing-product-description flex-1 min-w-0 grid gap-1 [@media(max-width:600px)]:basis-[calc(100%_-_64px)] [overflow-wrap:anywhere] [&>.ant-tag]:w-fit"><Typography.Text strong>{item.name}</Typography.Text><Typography.Text type="secondary">SKU: {item.sku || '—'} · EAN: {item.ean || '—'}</Typography.Text>{item.variant && <Typography.Text>{item.variant}</Typography.Text>}<Tag>Półka: {item.shelf || 'Nie przypisano'}</Tag></div>
        <div className="packing-counter flex items-center gap-2 shrink-0 [@media(max-width:600px)]:flex-wrap [&>strong]:min-w-12 [&>strong]:text-center"><Button aria-label={`Odejmij ${item.name}`} icon={<MinusOutlined />} disabled={busy || !counts[item.id]} onClick={() => setCounts(previous => ({ ...previous, [item.id]: Math.max(0, (previous[item.id] || 0) - 1) }))} />
          <strong aria-label={`Ilość ${item.name}`}>{counts[item.id] || 0} / {item.quantity}</strong>
          <Button aria-label={`Dodaj ${item.name}`} icon={<PlusOutlined />} disabled={busy || counts[item.id] === item.quantity} onClick={() => setCounts(previous => ({ ...previous, [item.id]: Math.min(item.quantity, (previous[item.id] || 0) + 1) }))} />
          <Button aria-label={`Potwierdź wszystkie ${item.name}`} icon={<CheckOutlined aria-hidden="true" />} disabled={busy || counts[item.id] === item.quantity} onClick={() => setCounts(previous => ({ ...previous, [item.id]: item.quantity }))} />
        </div>
      </div>)}</div>
      {order.note && <Alert type="warning" showIcon message="Uwagi do zamówienia" description={<div className="packing-stack grid gap-4 min-w-0"><span>{order.note}</span><Checkbox checked={notesRead} disabled={busy} onChange={event => setNotesRead(event.target.checked)}>Przeczytane i zrobione</Checkbox></div>} />}
      {state.requireBasket && basket && <Alert type={basketScanned ? 'success' : 'info'} showIcon message={basketScanned ? `Koszyk ${basket} potwierdzony` : `Zeskanuj KOSZ-${basket} przed zakończeniem`} />}
      <Typography.Text type="secondary">Zapis dotyczy pakowania w Sellnexo. Status w kanale sprzedaży, stan magazynowy i etykieta nie są zmieniane.</Typography.Text>
    </div>
    <Modal title="Odłóż do wyjaśnienia" open={hold} onCancel={() => !busy && setHold(false)} okText="Zapisz i odłóż" cancelText="Anuluj" confirmLoading={busy} okButtonProps={{ disabled: !reason.trim() }} onOk={() => void onSave({ action: 'hold', orderId: order.id, note: reason })}>
      {error && <Alert type="error" showIcon message={error} />}
      <Typography.Paragraph>Opisz brak towaru lub problem, który trzeba rozwiązać przed spakowaniem.</Typography.Paragraph>
      <Input.TextArea aria-label="Powód odłożenia" value={reason} maxLength={1000} showCount onChange={event => setReason(event.target.value)} />
    </Modal>
  </Modal>;
}
