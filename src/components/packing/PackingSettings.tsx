import { useState } from 'react';
import { Alert, Modal, Select, Typography } from 'antd';
import { blockedPackingStatuses, defaultPackingStatuses, type PackingBoard } from '../../lib/packing';
export default function PackingSettings({ board, busy, error, onClose, onSave }: { board: PackingBoard; busy: boolean; error: string; onClose: () => void; onSave: (statuses: string[]) => Promise<boolean> }) {
  const [statuses, setStatuses] = useState(board.state.readyStatuses || defaultPackingStatuses);
  const labels: Record<string, string> = { processing: 'W realizacji', new: 'Nowe', ready_for_shipment: 'Gotowe do wysyłki', ready_for_pickup: 'Gotowe do odbioru' };
  const available = new Map(defaultPackingStatuses.map(status => [status, labels[status]]));
  board.orders.forEach(order => { if (!blockedPackingStatuses.includes(order.sourceStatus)) available.set(order.sourceStatus, labels[order.sourceStatus] || order.sourceStatusLabel); });
  statuses.forEach(status => { if (!available.has(status)) available.set(status, status); });
  return <Modal title="Statusy do pakowania" open onCancel={() => !busy && onClose()} okText="Zapisz statusy" cancelText="Anuluj" confirmLoading={busy} onOk={async () => { if (await onSave(statuses)) onClose(); }}>
    <div className="packing-stack grid gap-4 min-w-0">
      <Typography.Paragraph>Wybierz statusy oznaczające gotowość do realizacji w tym sklepie lub koncie. Ustawienie dotyczy tylko wybranego źródła. Nie zmienia statusów w sklepie.</Typography.Paragraph>
      {error && <Alert type="error" showIcon message={error} />}
      <Select mode="multiple" aria-label="Statusy do pakowania" value={statuses} onChange={setStatuses} options={[...available].map(([value, label]) => ({ value, label: `${label} (${value})` }))} className="packing-full w-full min-w-0" placeholder="Wybierz statusy" />
      <Typography.Text type="secondary">Własne statusy pojawiają się po odebraniu zamówień. W PrestaShop wybierz właściwy status przygotowania zamówienia; same numery statusów nie określają jego znaczenia.</Typography.Text>
    </div>
  </Modal>;
}
