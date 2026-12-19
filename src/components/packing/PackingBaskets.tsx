import { useState } from 'react';
import { Alert, Button, Input, Modal, Popconfirm, Space, Switch, Table, Tag, Typography } from 'antd';
import type { PackingBoard, PackingCommand } from '../../lib/packing';
export default function PackingBaskets({ board, busy, error, onClose, onSave }: { board: PackingBoard; busy: boolean; error: string; onClose: () => void; onSave: (command: PackingCommand) => Promise<boolean> }) {
  const [name, setName] = useState('');
  return <Modal title="Koszyki" open onCancel={onClose} footer={<Button onClick={onClose}>Zamknij</Button>} width={720}>
    <div className="packing-stack grid gap-4 min-w-0">
      <Typography.Paragraph>Jeden koszyk mieści jedno zamówienie. Po spakowaniu zwalnia się automatycznie. Kod koszyka: KOSZ-NAZWA.</Typography.Paragraph>
      {error && <Alert type="error" showIcon message={error} />}
      <Space.Compact className="packing-full w-full min-w-0"><Input aria-label="Nazwa koszyka" placeholder="Nazwa, np. A lub W12" maxLength={8} value={name} onChange={event => setName(event.target.value.toUpperCase())} /><Button loading={busy} disabled={!/^[A-Z0-9]{1,8}$/.test(name)} onClick={async () => { if (await onSave({ action: 'addBasket', name })) setName(''); }}>Dodaj koszyk</Button></Space.Compact>
      <Space><Switch aria-label="Wymagaj skanu koszyka" checked={board.state.requireBasket} disabled={busy} onChange={enabled => void onSave({ action: 'settings', enabled })} /><span>Wymagaj skanu koszyka przed zakończeniem</span></Space>
      <Table rowKey="name" size="small" pagination={{ pageSize: 10 }} scroll={{ x: 470 }} dataSource={Object.entries(board.state.baskets).map(([name, id]) => ({ name, id }))} locale={{ emptyText: 'Dodaj pierwszy koszyk.' }} columns={[
        { title: 'Koszyk / kod', render: (_, row) => <><strong>{row.name}</strong><br /><Typography.Text type="secondary">KOSZ-{row.name}</Typography.Text></> },
        { title: 'Zamówienie', render: (_, row) => row.id ? `#${board.orders.find(order => order.id === row.id)?.number || row.id}` : <Tag color="success">Wolny</Tag> },
        { title: 'Działania', render: (_, row) => <Popconfirm title={row.id ? 'Zwolnić koszyk?' : 'Usunąć koszyk?'} okText="Tak" cancelText="Anuluj" onConfirm={() => onSave({ action: row.id ? 'freeBasket' : 'deleteBasket', name: row.name })}><Button disabled={busy} danger={!row.id}>{row.id ? 'Zwolnij' : 'Usuń'}</Button></Popconfirm> },
      ]} />
    </div>
  </Modal>;
}
