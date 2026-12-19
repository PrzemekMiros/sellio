import { Avatar, Button, Card, Space, Table, Tag, Typography } from 'antd';
import { InboxOutlined } from '@ant-design/icons';
import { basketFor, type PackingOrder, type PackingState } from '../../lib/packing';
type Props = { orders: PackingOrder[]; state: PackingState; selected: string[]; busy: boolean; onSelect: (ids: string[]) => void; onPack: (ids: string[]) => void; onResume: (id: string) => void };
export default function PackingQueue({ orders, state, selected, busy, onSelect, onPack, onResume }: Props) {
  const carriers = [...new Set(orders.map(order => order.carrier))].sort((a, b) => a.localeCompare(b, 'pl'));
  return <div className="packing-stack">{carriers.map(carrier => {
    const group = orders.filter(order => order.carrier === carrier);
    const ready = group.filter(order => !['packed', 'held'].includes(state.records[order.id]?.status));
    return <Card key={carrier} className="packing-carrier" title={<Space wrap><InboxOutlined aria-hidden="true" /><span>{carrier}</span><Tag>{group.length} zam.</Tag></Space>}
      extra={ready.length > 0 && <Button disabled={busy} onClick={() => onPack(ready.map(order => order.id))}>Pakuj kolejno ({ready.length})</Button>}>
      <Table<PackingOrder> rowKey="id" size="middle" pagination={{ pageSize: 10, hideOnSinglePage: true }} scroll={{ x: 780 }} dataSource={group}
        rowSelection={{ selectedRowKeys: selected, preserveSelectedRowKeys: true, onChange: keys => onSelect(keys.map(String)), getCheckboxProps: order => ({ disabled: busy || ['packed', 'held'].includes(state.records[order.id]?.status) }) }}
        columns={[
          { title: 'Zamówienie', width: 170, render: (_, order) => <div className="packing-stack-tight"><Typography.Text strong>#{order.number}</Typography.Text><Typography.Text type="secondary">{order.createdAt ? new Date(order.createdAt).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : 'Brak daty'}</Typography.Text>{order.note && <Tag color="warning">Uwagi do pakowania</Tag>}</div> },
          { title: 'Produkty', render: (_, order) => <div className="packing-stack-tight">{order.items.map(item => <div className="packing-queue-product" key={item.id}><Avatar shape="square" src={/^https?:\/\//.test(item.image) ? item.image : undefined} icon={<InboxOutlined aria-hidden="true" />} /><div><Typography.Text>{item.name} <strong>× {item.quantity}</strong></Typography.Text><br /><Typography.Text type="secondary">{item.sku || 'Bez SKU'}{item.variant ? ` · ${item.variant}` : ''} · Półka: {item.shelf || '—'}</Typography.Text></div></div>)}</div> },
          { title: 'Koszyk / status', width: 170, render: (_, order) => { const record = state.records[order.id]; return <div className="packing-stack-tight"><span>{basketFor(state, order.id) ? `Koszyk ${basketFor(state, order.id)}` : 'Bez koszyka'}</span><Tag color={record?.status === 'packed' ? 'success' : record?.status === 'held' ? 'warning' : 'default'}>{record?.status === 'packed' ? 'Spakowane' : record?.status === 'held' ? 'Do wyjaśnienia' : record?.status === 'packing' ? 'Na stanowisku' : 'Do spakowania'}</Tag>{record?.note && <Typography.Text type="secondary">{record.note}</Typography.Text>}</div>; } },
          { title: 'Działania', width: 115, render: (_, order) => state.records[order.id]?.status === 'packed' ? <Typography.Text type="secondary">Zakończono</Typography.Text> : state.records[order.id]?.status === 'held' ? <Button disabled={busy} onClick={() => onResume(order.id)}>Przywróć</Button> : <Button type="primary" disabled={busy} onClick={() => onPack([order.id])}>Pakuj</Button> },
        ]} />
    </Card>;
  })}</div>;
}
