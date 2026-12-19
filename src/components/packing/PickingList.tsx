import { Button, Checkbox, Drawer, Space, Table, Typography } from 'antd';
import { useState } from 'react';
import { pickingList, type PackingOrder, type PackingState } from '../../lib/packing';
export default function PickingList({ orders, state, busy, onClose, onAssign, onPack, onPrint }: { orders: PackingOrder[]; state: PackingState; busy: boolean; onClose: () => void; onAssign: () => void; onPack: () => void; onPrint: () => void }) {
  const [collected, setCollected] = useState<string[]>([]);
  const rows = pickingList(orders, state);
  return <Drawer title={`Lista zbierania · ${orders.length} zamówień`} open onClose={onClose} width={920} extra={<Button onClick={onPrint}>Drukuj listę</Button>}>
    <div className="packing-stack grid gap-4 min-w-0">
      <Typography.Paragraph>Produkty ułożone według półek, z sumą sztuk i podziałem na koszyki. Odhaczenia służą do zbierania; na stanowisku ponownie sprawdzisz zawartość każdej paczki.</Typography.Paragraph>
      <Space wrap><Button disabled={busy} onClick={onAssign}>Przypisz wolne koszyki</Button><Button type="primary" disabled={busy} onClick={onPack}>Pakuj te zamówienia</Button><Typography.Text type="secondary">Zebrano {collected.length} / {rows.length} pozycji</Typography.Text></Space>
      <Table rowKey="key" pagination={false} scroll={{ x: 660 }} dataSource={rows} columns={[
        { title: 'Zebrano', width: 85, render: (_, row) => <Checkbox aria-label={`Zebrano ${row.item.name}`} checked={collected.includes(row.key)} onChange={event => setCollected(previous => event.target.checked ? [...previous, row.key] : previous.filter(key => key !== row.key))} /> },
        { title: 'Półka', dataIndex: ['item', 'shelf'], render: value => value || '—', width: 90 },
        { title: 'Produkt', render: (_, row) => <><Typography.Text strong>{row.item.name}</Typography.Text><br /><Typography.Text type="secondary">{row.item.sku} {row.item.variant}</Typography.Text></> },
        { title: 'Szt.', dataIndex: 'quantity', width: 60 },
        { title: 'Rozdziel do', render: (_, row) => row.destinations.join(', ') },
      ]} />
    </div>
  </Drawer>;
}
