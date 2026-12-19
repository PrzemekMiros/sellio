import { Card, Col, Row, Space, Tabs, Typography } from 'antd';
import CatalogExample from './design-system/CatalogExample';
import { ButtonExamples, FormExamples, DialogExamples, StatusExamples } from './design-system/PanelExamples';
import AdminAntProvider from './ui/AdminAntProvider';

const colors = [['Tło strony','var(--page-background)'],['Karty i panele','var(--surface)'],['Tekst','var(--text)'],['Pomocniczy','var(--muted)'],['Obramowania','var(--border)'],['Akcent','var(--accent)'],['Sukces','var(--success)'],['Ostrzeżenie','var(--warning)'],['Błąd','var(--danger)']];

function DesignContent() {
  return <main className="design-ant [&>.ant-tabs]:min-w-0 [&>.ant-tabs]:max-w-full [&_.ant-card-head-title]:!whitespace-normal [&_.ant-col_.ant-typography]:block [&_.ant-col_.ant-typography]:[overflow-wrap:anywhere] [&_.ant-table-wrapper]:min-w-0 [&_.ant-tabs-content-holder]:min-w-0 [&_.ant-tabs-tabpane]:min-w-0 [&_.ant-space-item]:min-w-0 max-[520px]:[&_.ant-card-body]:!p-4 grid grid-cols-[minmax(0,_1fr)] gap-[var(--space-4)] w-full min-w-0" aria-label="Design system Sellnexo">
    <Tabs type="card" defaultActiveKey="colors" items={[
      { key: 'colors', label: 'Kolorystyka', children: <Card title="Kolorystyka"><Typography.Paragraph type="secondary">Tokeny kolorów panelu.</Typography.Paragraph><Row gutter={[16,16]}>{colors.map(([label, color]) => <Col xs={12} sm={8} lg={6} key={label}><div className="design-ant-color border border-[var(--border)] rounded-[var(--radius-card)] h-14 mb-2" style={{ background: color }} /><Typography.Text strong>{label}</Typography.Text><Typography.Text type="secondary" code>{color}</Typography.Text></Col>)}</Row></Card> },
      { key: 'typography', label: 'Typografia', children: <Card title="Typografia"><Space direction="vertical"><Typography.Paragraph type="secondary">Hierarchia tekstu używana w panelu.</Typography.Paragraph><Typography.Title level={1}>Nagłówek strony</Typography.Title><Typography.Title level={3}>Nagłówek sekcji</Typography.Title><Typography.Text>Treść panelu i komunikaty dla użytkownika.</Typography.Text><Typography.Text type="secondary">Tekst pomocniczy i opis pola.</Typography.Text></Space></Card> },
      { key: 'buttons', label: 'Przyciski', children: <ButtonExamples /> },
      { key: 'forms', label: 'Formularze', children: <FormExamples /> },
      { key: 'table', label: 'Tabela', children: <CatalogExample /> },
      { key: 'states', label: 'Statusy i loading', children: <StatusExamples /> },
      { key: 'dialogs', label: 'Dialogi', children: <DialogExamples /> },
    ]} />
  </main>;
}
export default function DesignSystemApp() { return <AdminAntProvider><DesignContent /></AdminAntProvider>; }
